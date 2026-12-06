"""Model state held for the lifetime of the process.

Everything is loaded once at startup. Inference runs under a single lock: the
pinned numpy/pandas/pyarrow combination exists because of a thread-safety crash
on a background thread, so concurrent model calls stay serialised until that
reproduction has been re-run with higher concurrency.

The lock is never waited on without bound. A request takes one of a fixed
number of queue slots and then waits a limited time for the lock; when either
runs out it is refused with EngineBusy (HTTP 503). That keeps most of the
worker threads free for the endpoints that only read stored results.
"""

from __future__ import annotations

import threading
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date
from typing import Any, Literal

import numpy as np
import pandas as pd

import core
from api.pseudonyms import pseudonym
from core import paths, pdf_report, study
from core.intervals import Calibration, load_calibration
from core.scan import Explanation, explain, raw_features

HISTOGRAM_BINS = 25
UNIDENTIFIED_NAMES = {"", "unknown", "nan", "none"}
DEFAULT_QUEUE_SIZE = 16
DEFAULT_WAIT_SECONDS = 5.0
RETRY_AFTER_SECONDS = 2


class EngineBusy(RuntimeError):
    """The inference queue is full, or the lock did not come free in time."""

    def __init__(self, retry_after_seconds: int = RETRY_AFTER_SECONDS) -> None:
        super().__init__("the model is busy")
        self.retry_after_seconds = retry_after_seconds


@dataclass(frozen=True)
class StoredScan:
    scan_id: str
    client_id: str
    scanned_on: date | None
    age: float | None
    sex: str | None
    frame: pd.DataFrame
    explanation: Explanation
    reported_gap: float | None


def _optional_float(value: Any) -> float | None:
    number = pd.to_numeric(value, errors="coerce")
    return None if pd.isna(number) else float(number)


def _scan_date(value: Any) -> date | None:
    stamp = pd.to_datetime(value, errors="coerce")
    return None if pd.isna(stamp) else stamp.date()


class Engine:
    def __init__(
        self, salt: str, queue_size: int = DEFAULT_QUEUE_SIZE, wait_seconds: float = DEFAULT_WAIT_SECONDS
    ) -> None:
        if queue_size < 1:
            raise ValueError("queue_size must be at least 1")
        self.wait_seconds = wait_seconds
        self._slots = threading.BoundedSemaphore(queue_size)
        self.assets = core.load_assets()
        if not self.assets.medians:
            raise RuntimeError(
                f"{paths.TRAINING_MEDIANS_PATH.name} is missing. The API does not derive "
                "imputation medians from whatever population it happens to serve."
            )
        self.explainer = core.build_explainer(self.assets.model)
        self.calibration: Calibration = load_calibration()
        self.features: list[str] = list(self.assets.features)
        self.raw_features: list[str] = raw_features(self.features)
        self.is_demo: bool = paths.is_demo_population()
        self.dataset_kind: Literal["synthetic_demo", "private"] = "synthetic_demo" if self.is_demo else "private"
        self._lock = threading.Lock()
        self._population = core.load_population()
        self.scans: list[StoredScan] = self._index_population(salt)
        self.by_id: dict[str, StoredScan] = {scan.scan_id: scan for scan in self.scans}
        self.by_client: dict[str, list[StoredScan]] = {}
        for scan in self.scans:
            self.by_client.setdefault(scan.client_id, []).append(scan)
        for scans in self.by_client.values():
            scans.sort(key=lambda s: (s.scanned_on or date.min, s.scan_id))
        self.client_numbers: dict[str, int] = {cid: n for n, cid in enumerate(sorted(self.by_client), start=1)}
        # Demo scans have no Anovator score, so the reference distribution is
        # the model's own estimates. With centre records it is the reported gap,
        # as in the Streamlit population view.
        reported = [s.reported_gap for s in self.scans if s.reported_gap is not None]
        self.reference_source: pdf_report.GapSource
        if self.is_demo or not reported:
            self.reference_gaps = np.array([s.explanation.gap for s in self.scans], dtype=float)
            self.reference_source = "estimated"
        else:
            self.reference_gaps = np.array(reported, dtype=float)
            self.reference_source = "reported"

    # ── construction ──────────────────────────────────────────────────────────

    def _index_population(self, salt: str) -> list[StoredScan]:
        population = self._population
        scans: list[StoredScan] = []
        for position in range(len(population)):
            frame = population.iloc[[position]]
            row = frame.iloc[0]
            row_key = str(row["id"]) if "id" in population.columns else str(position)
            name = str(row["name"]).strip() if "name" in population.columns else ""
            identified = name.lower() not in UNIDENTIFIED_NAMES
            client_key = f"name:{name}" if identified else f"row:{row_key}"
            reported = None if self.is_demo else _optional_float(row.get("age_gap"))
            sex = row.get("sex")
            scans.append(
                StoredScan(
                    scan_id=pseudonym("s", row_key, salt),
                    client_id=pseudonym("c", client_key, salt),
                    scanned_on=_scan_date(row.get("date_created")),
                    age=_optional_float(row.get("age")),
                    sex=sex if sex in ("F", "M") else None,
                    frame=frame,
                    explanation=explain(frame, self.assets, self.explainer),
                    reported_gap=reported,
                )
            )
        return scans

    # ── inference ─────────────────────────────────────────────────────────────

    @contextmanager
    def _inference(self) -> Iterator[None]:
        """Hold the inference lock, or raise EngineBusy instead of queueing without bound."""
        if not self._slots.acquire(blocking=False):
            raise EngineBusy
        try:
            if not self._lock.acquire(timeout=self.wait_seconds):
                raise EngineBusy
            try:
                yield
            finally:
                self._lock.release()
        finally:
            self._slots.release()

    def explain(self, frame: pd.DataFrame) -> Explanation:
        with self._inference():
            return explain(frame, self.assets, self.explainer)

    def explain_all(self, frames: Sequence[pd.DataFrame]) -> list[Explanation]:
        """Explain several scans under one hold of the lock, so a request that
        needs them all is admitted or refused as a whole."""
        with self._inference():
            return [explain(frame, self.assets, self.explainer) for frame in frames]

    def render_pdf(
        self,
        frame: pd.DataFrame,
        *,
        label: str,
        locale: pdf_report.Locale,
        sex: str | None,
        age: float | None,
        scanned_on: date | None,
    ) -> bytes:
        """One-page report of a scan against the served population.

        Prediction and rendering share one hold of the lock: matplotlib's
        settings and font caches are process-global, and a request should not
        be refused after its prediction has already been computed.
        """
        with self._inference():
            explanation = explain(frame, self.assets, self.explainer)
            report = self._report(explanation, label=label, locale=locale, sex=sex, age=age, scanned_on=scanned_on)
            return pdf_report.render_pdf(report)

    def _report(
        self,
        explanation: Explanation,
        *,
        label: str,
        locale: pdf_report.Locale,
        sex: str | None,
        age: float | None,
        scanned_on: date | None,
    ) -> pdf_report.ReportInput:
        imputed = set(explanation.imputed)
        return pdf_report.ReportInput(
            label=label,
            locale=locale,
            sex=sex,
            age=age,
            scanned_on=scanned_on,
            gap=explanation.gap,
            base_value=explanation.base_value,
            percentile=self.percentile(explanation.gap),
            contributions=[
                pdf_report.Contribution(feature=name, value=float(value), shap=float(contribution), imputed=name in imputed)
                for name, value, contribution in zip(self.features, explanation.inputs, explanation.shap_values, strict=True)
            ],
            population_gaps=self.reference_gaps,
            population_kind=self.dataset_kind,
            gap_source=self.reference_source,
            typical_error=study.heldout_metrics()["MAE"].mean,
            model_name=type(self.assets.model).__name__,
            generated_on=date.today(),
        )

    # ── population statistics ─────────────────────────────────────────────────

    def percentile(self, gap: float) -> float:
        """Share of the reference population with a lower age gap, in percent."""
        return float(np.mean(self.reference_gaps < gap) * 100)

    def histogram(self) -> tuple[np.ndarray, np.ndarray]:
        counts, edges = np.histogram(self.reference_gaps, bins=HISTOGRAM_BINS)
        return counts, edges

    def feature_values(self, name: str) -> list[float | None]:
        """Value of one model input for every scan, in population order. Missing
        raw measurements stay None instead of showing the imputed median."""
        index = self.features.index(name)
        values: list[float | None] = []
        for scan in self.scans:
            values.append(None if name in scan.explanation.imputed else float(scan.explanation.inputs[index]))
        return values
