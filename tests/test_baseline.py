"""Experiment 1 against the average for everyone: each training fold's mean age gap.

R2 in experiment_1_scores.csv is measured against each test fold's own mean,
which uses the test labels. The baseline here uses only the training fold.
"""

from __future__ import annotations

import csv
import sys

import numpy as np
import pandas as pd
import pytest

from core import paths, study
from tests.conftest import PRIVATE_CSV

BASELINE_CSV = paths.RESULTS_DIR / "experiment_1_baseline.csv"
COLUMNS = ["split", "unidentified_test", "n_test", "baseline_mae", "baseline_rmse", "baseline_r2"]


def _rows() -> list[dict[str, str]]:
    with open(BASELINE_CSV, newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def test_the_baseline_guess_comes_from_the_training_fold_only() -> None:
    train, test = [0.0, 1.0, 2.0, 3.0], [10.0, 12.0]
    scores = study.training_mean_baseline(train, test)
    # Every test scan gets the training mean, 1.5. The test fold's own mean (11) would score 1.
    assert scores["mae"] == pytest.approx(9.5)
    assert scores["rmse"] == pytest.approx(np.sqrt((8.5**2 + 10.5**2) / 2))
    # Against the test fold's own mean that guess is far below zero.
    assert scores["r2"] == pytest.approx(1 - (8.5**2 + 10.5**2) / 2)
    # Changing the test labels moves the error, never the guess.
    shifted = study.training_mean_baseline(train, [11.5, 11.5])
    assert shifted["mae"] == pytest.approx(10.0)


def test_baseline_csv_is_one_aggregate_row_per_split() -> None:
    rows = _rows()
    with open(BASELINE_CSV, newline="", encoding="utf-8") as handle:
        assert next(csv.reader(handle)) == COLUMNS
    assert [int(row["split"]) for row in rows] == list(range(study.N_CV_SPLITS))
    assert {row["unidentified_test"] for row in rows} <= {"True", "False"}
    assert sum(row["unidentified_test"] == "True" for row in rows) == 3
    scores = pd.read_csv(paths.RESULTS_DIR / "experiment_1_scores.csv")
    served = scores[scores["model"] == study.DEPLOYED_MODEL_KEY].sort_values("split")
    assert [int(row["n_test"]) for row in rows] == served["n_test"].tolist()
    # The unidentified block is the large test parts; every other test part is a dozen or so coded clients.
    for row in rows:
        assert (int(row["n_test"]) > 100) == (row["unidentified_test"] == "True")
        # A single guess cannot beat the test fold's own mean.
        assert float(row["baseline_r2"]) <= 0


def test_results_hold_aggregates_only() -> None:
    identifying = {"id", "name", "date_created", "member", "member_code", "client_id", "original_url", "phone", "email"}
    for path in sorted(paths.RESULTS_DIR.glob("*.csv")):
        with open(path, newline="", encoding="utf-8") as handle:
            header = {column.strip().lower() for column in next(csv.reader(handle))}
        assert not header & identifying, path.name


def test_the_served_forest_beats_the_baseline_on_25_of_30_splits() -> None:
    baseline = study.experiments()["model_comparison"]["baseline"]
    served = next(row for row in baseline["comparison"] if row["model"] == study.DEPLOYED_MODEL_KEY)
    assert served["splits"] == 30
    assert served["splits_better_mae"] == 25
    assert served["splits_better_rmse"] == 27
    assert served["r2_vs_baseline"]["mean"] == pytest.approx(0.2183, abs=1e-4)
    summary = {row["metric"]: row for row in baseline["summary"]}
    assert summary["MAE"]["mean"] == pytest.approx(2.7396, abs=1e-4)
    assert summary["RMSE"]["mean"] == pytest.approx(3.6476, abs=1e-4)
    # The forest's own figures, for comparison: lower on both.
    held = study.heldout_metrics()
    assert held["MAE"].mean == pytest.approx(2.5104) and held["MAE"].mean < summary["MAE"]["mean"]
    assert held["RMSE"].mean == pytest.approx(3.2037) and held["RMSE"].mean < summary["RMSE"]["mean"]


def test_the_unidentified_block_splits_are_the_ones_the_forest_loses_on_rmse() -> None:
    baseline = study.experiments()["model_comparison"]["baseline"]
    by_split = {row["split"]: row for row in baseline["scores"]}
    scores = [row for row in study.experiments()["model_comparison"]["scores"] if row["model"] == study.DEPLOYED_MODEL_KEY]
    lost = {row["split"] for row in scores if row["rmse"] >= by_split[row["split"]]["rmse"]}
    assert lost == {split for split, row in by_split.items() if row["unidentified_test"]}


def test_r2_against_the_baseline_follows_from_the_rmse_ratio() -> None:
    comparison = study.experiments()["model_comparison"]
    by_split = {row["split"]: row for row in comparison["baseline"]["scores"]}
    served = [row for row in comparison["scores"] if row["model"] == study.DEPLOYED_MODEL_KEY]
    per_split = [1 - (row["rmse"] / by_split[row["split"]]["rmse"]) ** 2 for row in served]
    row = next(item for item in comparison["baseline"]["comparison"] if item["model"] == study.DEPLOYED_MODEL_KEY)
    assert row["r2_vs_baseline"]["mean"] == pytest.approx(float(np.mean(per_split)), abs=1e-4)


def test_experiments_and_meta_serve_the_baseline(client) -> None:
    data = client.get("/experiments").json()
    baseline = data["model_comparison"]["baseline"]
    assert len(baseline["scores"]) == 30
    assert [row["metric"] for row in baseline["summary"]] == ["MAE", "RMSE", "R2"]
    assert {row["model"] for row in baseline["comparison"]} == {"RandomForest", "Ridge", "SVR", "GradientBoosting", "HistGradientBoosting"}
    # Only Experiment 1 has one; the others keep their shape.
    assert data["synthetic_ablation"]["baseline"] is None
    assert data["feature_ablation"]["baseline"] is None

    held = client.get("/meta").json()["heldout"]
    assert held["r2"]["mean"] < 0  # against each test fold's own mean, unchanged
    assert held["baseline"]["splits_better_mae"] == 25
    assert held["baseline"]["unidentified_test_splits"] == 3
    assert held["baseline"]["r2_vs_baseline"]["mean"] == pytest.approx(0.2183, abs=1e-4)


@pytest.mark.private_data
def test_committed_baseline_matches_the_experiment_splits() -> None:
    """The same 30 splits and grouping as research/Experiment_1.py, from the centre records."""
    sys.path.insert(0, str(paths.REPO_ROOT / "research"))
    import config
    from sklearn.model_selection import GroupShuffleSplit

    frame = pd.read_csv(PRIVATE_CSV)
    target, groups = frame["age_gap"], frame[config.GROUP_COLUMN]
    splitter = GroupShuffleSplit(n_splits=config.N_CV_SPLITS, test_size=config.TEST_SIZE, random_state=config.RANDOM_SEED)
    rows = _rows()
    for split, (train, test) in enumerate(splitter.split(frame, target, groups=groups)):
        expected = study.training_mean_baseline(target.iloc[train], target.iloc[test])
        row = rows[split]
        assert int(row["n_test"]) == len(test)
        assert (row["unidentified_test"] == "True") == bool((groups.iloc[test] == config.UNIDENTIFIED_NAME).any())
        for metric, value in expected.items():
            assert float(row[f"baseline_{metric}"]) == pytest.approx(value, abs=1e-12)
        # The test fold's own mean always has the smaller squared error: it uses the answers, so it is not the baseline.
        assert np.sqrt(((target.iloc[test] - target.iloc[test].mean()) ** 2).mean()) <= expected["rmse"] + 1e-12
