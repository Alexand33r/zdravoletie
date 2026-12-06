"""Assemble GET /meta: model facts, held-out accuracy, feature catalog, ranges."""

from __future__ import annotations

import hashlib
import math
from functools import lru_cache
from typing import Any

import sklearn

from api import __version__
from api.engine import Engine
from api.schemas import (
    DatasetMeta,
    FeatureMeta,
    FormGroup,
    HeldOut,
    HeldOutBaseline,
    InputRange,
    IntervalLevel,
    IntervalsMeta,
    Localized,
    Meta,
    MetricSummary,
    ModelMeta,
    StudyMeta,
    StudyRange,
)
from core import features as core_features
from core import manual_entry, paths, simulation, study
from core.catalog import feature_info
from core.features import DERIVED_FEATURES, LIMB_FAT_COLS

# Inputs a scan must carry: the ones the engineered ratios are built from and
# that every study record has. Posture grades and segment lengths are optional
# because a third of the study scans lack them.
REQUIRED_INPUTS: tuple[str, ...] = ("fat", "muscle", "fatTrunk", *LIMB_FAT_COLS)
RANGE_PADDING = 0.25
STEPS_ACROSS_RANGE = 100


@lru_cache(maxsize=1)
def artifact_sha256() -> str:
    return hashlib.sha256(paths.MODEL_PATH.read_bytes()).hexdigest()


def nice_step(span: float) -> float:
    """A 1, 2 or 5 times a power of ten step giving about a hundred stops."""
    if span <= 0:
        return 1.0
    raw = span / STEPS_ACROSS_RANGE
    magnitude = 10 ** math.floor(math.log10(raw))
    for multiple in (1, 2, 5, 10):
        if raw <= multiple * magnitude:
            return float(multiple * magnitude)
    return float(10 * magnitude)


def _round_to(value: float, step: float, *, up: bool) -> float:
    scaled = value / step
    snapped = (math.ceil(scaled - 1e-9) if up else math.floor(scaled + 1e-9)) * step
    return round(snapped, 10)


def input_range(name: str, stats: dict[str, Any] | None) -> InputRange | None:
    field = manual_entry.FIELDS.get(name)
    if field is not None:
        return InputRange(min=field.minimum, max=field.maximum, step=field.step, default=field.default, integer=field.integer)
    if not stats or "p01" not in stats:
        return None
    low, high = float(stats["p01"]), float(stats["p99"])
    span = max(high - low, 1e-9)
    integer = bool(stats["is_integer"])
    step = 1.0 if integer else nice_step(span * (1 + 2 * RANGE_PADDING))
    minimum = low - RANGE_PADDING * span
    if low >= 0:
        minimum = max(0.0, minimum)
    minimum = _round_to(minimum, step, up=False)
    maximum = _round_to(high + RANGE_PADDING * span, step, up=True)
    default = _round_to(float(stats["median"]), step, up=False)
    return InputRange(min=minimum, max=maximum, step=step, default=min(max(default, minimum), maximum), integer=integer)


def study_range(stats: dict[str, Any] | None) -> StudyRange | None:
    if not stats or "p05" not in stats:
        return None
    return StudyRange(p05=stats["p05"], median=stats["median"], p95=stats["p95"], missing_rate=stats["missing_rate"])


def feature_meta(name: str, editable: set[str]) -> FeatureMeta:
    info = feature_info(name)
    stats = study.feature_statistics()["features"].get(name)
    derived = name in DERIVED_FEATURES
    note = Localized(en=info.note_en, bg=info.note_bg) if info.note_en else None
    return FeatureMeta(
        name=name,
        label=Localized(en=info.en, bg=info.bg),
        unit=info.unit,
        group=info.group,
        region=info.region,
        origin=info.origin,
        note=note,
        derived=derived,
        required=name in REQUIRED_INPUTS,
        editable=name in editable,
        linked=simulation.LINKED.get(name, []),
        range=None if derived else input_range(name, stats),
        study=study_range(stats),
    )


def form_groups() -> list[FormGroup]:
    """The guided form. Same fields as the Streamlit form, except that the web
    form asks for waist and hips and lets the API derive wc from them."""
    groups: list[FormGroup] = []
    for group in manual_entry.GROUPS:
        names: list[str] = []
        for field in group.fields:
            names.extend(["waist", "hips"] if field.name == "wc" else [field.name])
        groups.append(FormGroup(key=group.key, fields=names))
    return groups


def dataset_meta(engine: Engine) -> DatasetMeta:
    return DatasetMeta(
        kind=engine.dataset_kind,
        n_scans=len(engine.scans),
        n_clients=len(engine.by_client),
        in_training_set=not engine.is_demo,
    )


def intervals_meta(engine: Engine) -> IntervalsMeta:
    """The calibration's measured coverage, as committed in models/prediction_intervals.json."""
    summary = engine.calibration.summary
    served = summary["served_level"]

    def level(entry: dict[str, Any]) -> IntervalLevel:
        measured = entry["measured"]
        return IntervalLevel(
            nominal=entry["nominal"],
            half_width=entry["half_width"],
            coverage=measured["coverage"],
            coverage_low=measured["coverage_ci95"][0],
            coverage_high=measured["coverage_ci95"][1],
            coverage_coded_clients=measured["coverage_coded_clients"],
            coverage_coded_clients_low=measured["coverage_coded_clients_ci95"][0],
            coverage_coded_clients_high=measured["coverage_coded_clients_ci95"][1],
            coverage_fold_min=measured["coverage_per_fold"]["min"],
            coverage_fold_max=measured["coverage_per_fold"]["max"],
            mean_width=measured["mean_width"],
        )

    average = next(entry for entry in summary["considered"]["average_for_everyone"]["levels"] if math.isclose(entry["nominal"], served))
    data = summary["data"]
    return IntervalsMeta(
        method=summary["method"]["name"],
        served_level=served,
        levels=[level(entry) for entry in summary["levels"]],
        average_for_everyone_width=average["measured"]["mean_width"],
        n_scans=data["n_scans"],
        n_coded_clients=data["n_coded_clients"],
        n_coded_scans=data["n_coded_scans"],
        n_unidentified_scans=data["n_unidentified_scans"],
    )


def build_meta(engine: Engine, git_sha: str) -> Meta:
    metrics = study.heldout_metrics()
    statistics = study.feature_statistics()
    editable = set(simulation.editable_features(engine.features))

    def summary(key: str) -> MetricSummary:
        m = metrics[key]
        return MetricSummary(mean=m.mean, std=m.std, ci_lower=m.ci_lower, ci_upper=m.ci_upper)

    model = engine.assets.model
    return Meta(
        api_version=__version__,
        git_sha=git_sha,
        model=ModelMeta(
            name=type(model).__name__,
            n_estimators=getattr(model, "n_estimators", None),
            n_features=len(engine.features),
            target="age_gap = bodyAge - chronological_age",
            base_value=engine.scans[0].explanation.base_value,
            scikit_learn_version=sklearn.__version__,
            artifact_sha256=artifact_sha256(),
            sentinel_fix=core_features.USE_SENTINEL_FIX,
        ),
        heldout=HeldOut(
            mae=summary("MAE"), rmse=summary("RMSE"), r2=summary("R2"),
            n_splits=study.N_CV_SPLITS, test_size=study.TEST_SIZE, grouping="client",
            baseline=HeldOutBaseline(**study.deployed_baseline()),
        ),
        intervals=intervals_meta(engine),
        study=StudyMeta(
            n_scans=statistics["n_records"],
            n_groups=statistics.get("n_groups"),
            n_rows_without_client_id=statistics.get("n_rows_without_client_id"),
        ),
        dataset=dataset_meta(engine),
        features=[feature_meta(name, editable) for name in engine.features],
        required=["sex", *REQUIRED_INPUTS],
        form=form_groups(),
        scenario_controls=list(simulation.DEFAULT_CONTROLS),
    )
