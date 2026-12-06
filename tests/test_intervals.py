"""Prediction intervals: the conformal maths, the committed calibration, and its export script."""

from __future__ import annotations

import json
import math

import numpy as np
import pytest

from core import paths
from core.intervals import SERVED_LEVEL, conformal_half_width, conformal_rank, interval_around, load_calibration
from tests.test_data_artifacts import load_script


def test_rank_follows_the_finite_sample_formula() -> None:
    assert conformal_rank(158, 0.9) == 144  # ceil(159 * 0.9) = ceil(143.1)
    assert conformal_rank(158, 0.8) == 128  # ceil(159 * 0.8) = ceil(127.2)
    assert conformal_rank(9, 0.9) == 9  # (9 + 1) * 0.9 is exactly 9, not rounded up past it
    with pytest.raises(ValueError):
        conformal_rank(0, 0.9)
    with pytest.raises(ValueError):
        conformal_rank(10, 1.0)


def test_half_width_is_an_order_statistic_and_infinite_when_too_few_scores() -> None:
    scores = np.arange(1.0, 11.0)  # 1 .. 10
    assert conformal_half_width(scores, 0.8) == 9.0  # rank ceil(11 * 0.8) = 9
    assert conformal_half_width(scores[::-1], 0.8) == 9.0  # order of the input does not matter
    assert math.isinf(conformal_half_width(scores[:5], 0.9))  # rank 6 of 5
    with pytest.raises(ValueError):
        conformal_half_width(np.array([1.0, -0.5]), 0.5)


def test_half_width_grows_with_the_level() -> None:
    scores = np.abs(np.random.default_rng(0).normal(size=200))
    widths = [conformal_half_width(scores, level) for level in (0.5, 0.8, 0.9, 0.95)]
    assert widths == sorted(widths)


def test_split_conformal_covers_new_draws_at_the_nominal_rate() -> None:
    """On exchangeable data the quantile rule covers at least the nominal share, on average."""
    rng = np.random.default_rng(1)
    hits = []
    for _ in range(400):
        calibration, new = np.abs(rng.standard_t(4, size=60)), np.abs(rng.standard_t(4, size=200))
        hits.append(np.mean(new <= conformal_half_width(calibration, 0.9)))
    assert 0.9 <= np.mean(hits) <= 0.93


def test_interval_contains_the_estimate_and_is_symmetric() -> None:
    interval = interval_around(1.5, 4.0, 0.9)
    assert (interval.low, interval.high, interval.level) == (-2.5, 5.5, 0.9)
    assert interval.low <= 1.5 <= interval.high


@pytest.fixture(scope="module")
def committed() -> dict:
    return json.loads(paths.PREDICTION_INTERVALS_PATH.read_text(encoding="utf-8"))


def test_committed_calibration_has_the_expected_shape(committed: dict) -> None:
    assert committed["served_level"] == SERVED_LEVEL
    levels = {entry["nominal"]: entry for entry in committed["levels"]}
    assert set(levels) == {0.8, 0.9}
    assert 0 < levels[0.8]["half_width"] < levels[0.9]["half_width"]
    for entry in levels.values():
        measured = entry["measured"]
        low, high = measured["coverage_ci95"]
        assert 0 <= low <= measured["coverage"] <= high <= 1
        low, high = measured["coverage_coded_clients_ci95"]
        assert 0 <= low <= measured["coverage_coded_clients"] <= high <= 1
        assert measured["coverage_per_fold"]["min"] <= measured["coverage_per_fold"]["max"]
        # The interval is the estimate plus and minus one half-width, so every interval is this wide.
        assert measured["mean_width"] == pytest.approx(2 * entry["half_width"], rel=0.1)
    data = committed["data"]
    assert data["n_scans"] == data["n_coded_scans"] + data["n_unidentified_scans"] == 158
    assert data["n_coded_clients"] == 52
    assert "per scan" in committed["method"]["conformity_score"] and "n = 158" in committed["method"]["conformity_score"]
    assert committed["method"]["forest"]["n_estimators"] == 100


def test_committed_calibration_is_aggregate_only(committed: dict) -> None:
    """No row, identifier or residual list: every list is a short pair or a list of level summaries."""

    def walk(value, path: str) -> None:
        if isinstance(value, dict):
            for key, item in value.items():
                walk(item, f"{path}.{key}")
        elif isinstance(value, list):
            assert len(value) <= 2, path
            for index, item in enumerate(value):
                walk(item, f"{path}[{index}]")
        elif isinstance(value, str):
            assert "Unknown" not in value and "unidentified-" not in value, path

    walk(committed, "")
    assert len(paths.PREDICTION_INTERVALS_PATH.read_bytes()) < 8000


def test_served_calibration_loads_the_ninety_percent_half_width(committed: dict) -> None:
    calibration = load_calibration()
    assert calibration.level == 0.9
    assert calibration.half_width == next(entry["half_width"] for entry in committed["levels"] if entry["nominal"] == 0.9)
    with pytest.raises(RuntimeError):
        load_calibration(level=0.95)


def test_check_ignores_only_the_date_and_commit() -> None:
    exporter = load_script("export_prediction_intervals")
    content = {"levels": [{"nominal": 0.9, "half_width": 4.7}], "date": "2026-11-28", "git_sha": "abc1234"}
    assert exporter.without_provenance(content) == exporter.without_provenance({**content, "date": "2027-01-01", "git_sha": "fff"})
    assert exporter.without_provenance(content) != exporter.without_provenance({**content, "levels": [{"nominal": 0.9, "half_width": 4.8}]})


def test_groups_keep_coded_clients_together_and_split_unidentified_scans() -> None:
    import pandas as pd

    exporter = load_script("export_prediction_intervals")
    groups = exporter.groups_of(pd.Series(["Unknown", "A", "Unknown", "A", "B"]))
    assert groups[1] == groups[3] == "A" and groups[4] == "B"
    assert groups[0] != groups[2] and len(set(groups)) == 4


@pytest.mark.slow
@pytest.mark.private_data
def test_committed_calibration_matches_a_fresh_run(committed: dict) -> None:
    exporter = load_script("export_prediction_intervals")
    assert exporter.without_provenance(committed) == exporter.without_provenance(exporter.build())
