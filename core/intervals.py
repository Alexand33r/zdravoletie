"""Prediction intervals for the age gap, from a committed conformal calibration.

The calibration (scripts/export_prediction_intervals.py) measures how far the
served pipeline's estimates land from the score on clients it was not trained
on, and stores one half-width per level. An interval is the estimate plus and
minus that half-width, so every scan's range has the same width; only its
centre moves. The measured coverage of exactly this procedure is stored next
to the half-width and is the only coverage the application may claim.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from core import paths

# The level the application serves. Others are calibrated and reported only.
SERVED_LEVEL = 0.9


def conformal_rank(n: int, level: float) -> int:
    """1-based rank of the conformity score that bounds `level` of new cases: ceil((n + 1) * level)."""
    if n < 1 or not 0 < level < 1:
        raise ValueError("need at least one score and a level between 0 and 1")
    # The small tolerance keeps (n + 1) * level from rounding up past an exact integer.
    return math.ceil((n + 1) * level - 1e-9)


def conformal_half_width(scores: np.ndarray, level: float) -> float:
    """The split-conformal quantile of absolute residuals. Infinite when there are too few scores for the level."""
    values = np.sort(np.asarray(scores, dtype=float))
    if values.ndim != 1 or not np.all(np.isfinite(values)) or np.any(values < 0):
        raise ValueError("scores must be finite, non-negative and one-dimensional")
    rank = conformal_rank(len(values), level)
    return math.inf if rank > len(values) else float(values[rank - 1])


@dataclass(frozen=True)
class Interval:
    level: float
    low: float
    high: float


def interval_around(estimate: float, half_width: float, level: float) -> Interval:
    return Interval(level=level, low=estimate - half_width, high=estimate + half_width)


@dataclass(frozen=True)
class Calibration:
    level: float
    half_width: float
    summary: dict


def load_calibration(path: Path | None = None, level: float = SERVED_LEVEL) -> Calibration:
    """The committed half-width for `level`, and the calibration summary it belongs to."""
    with open(path or paths.PREDICTION_INTERVALS_PATH, encoding="utf-8") as handle:
        summary = json.load(handle)
    for entry in summary["levels"]:
        if math.isclose(entry["nominal"], level):
            return Calibration(level=level, half_width=float(entry["half_width"]), summary=summary)
    raise RuntimeError(f"prediction_intervals.json has no calibration for level {level}")
