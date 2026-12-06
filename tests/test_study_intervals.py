"""Corrected resampled t intervals and tests for the overlapping cross-validation splits (Nadeau and Bengio 2003)."""

from __future__ import annotations

import csv
import math

import numpy as np
import pytest

from core import paths, study

VALUES = [2.0, 4.0, 3.0, 5.0, 1.0]  # mean 3, sample std sqrt(2.5)
T_975_DF4 = 2.7764451051977987


def _read(name: str) -> list[dict[str, str]]:
    with open(paths.RESULTS_DIR / name, newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def test_split_overlap_is_the_mean_ratio_of_test_to_training_scans() -> None:
    assert study.split_overlap([10, 20], n_scans=110) == pytest.approx((10 / 100 + 20 / 90) / 2)


def test_corrected_interval_matches_a_hand_computation() -> None:
    rho = 0.25
    half = T_975_DF4 * math.sqrt(2.5) * math.sqrt(1 / 5 + rho)
    summary = study.corrected_interval(VALUES, rho)
    assert summary == {"mean": 3.0, "std": round(math.sqrt(2.5), 4), "ci_lower": round(3 - half, 4), "ci_upper": round(3 + half, 4)}
    # rho = 0 gives back the naive interval, which is narrower.
    naive = study.corrected_interval(VALUES, 0.0)
    assert naive["ci_lower"] == round(3 - T_975_DF4 * math.sqrt(2.5) / math.sqrt(5), 4)
    assert naive["ci_upper"] - naive["ci_lower"] < summary["ci_upper"] - summary["ci_lower"]


def test_corrected_paired_test_matches_a_hand_computation() -> None:
    first = [3.0, 5.0, 4.0, 6.0, 2.0]
    second = [2.0, 2.0, 3.0, 3.0, 1.0]  # differences 1, 3, 1, 3, 1: mean 1.8, std sqrt(1.2)
    rho = 0.25
    statistic, p = study.corrected_paired_test(first, second, rho)
    expected = 1.8 / (math.sqrt(1.2) * math.sqrt(1 / 5 + rho))
    assert statistic == pytest.approx(expected)
    # Two-sided p from the t distribution with 4 degrees of freedom; scipy's own answer for the same t.
    from scipy import stats

    assert p == pytest.approx(2 * stats.t.sf(expected, 4))
    reverse = study.corrected_paired_test(second, first, rho)
    assert reverse[0] == pytest.approx(-expected) and reverse[1] == pytest.approx(p)
    assert all(math.isnan(value) for value in study.corrected_paired_test([1.0, 2.0], [0.0, 1.0], rho))


def test_rho_comes_from_the_test_sizes_and_is_the_same_split_structure_in_every_experiment() -> None:
    sizes: dict[str, dict[int, int]] = {}
    for name in ("experiment_1_scores.csv", "experiment_2_scores.csv", "experiment_3_scores.csv"):
        per_split: dict[int, set[int]] = {}
        for row in _read(name):
            per_split.setdefault(int(row["split"]), set()).add(int(row["n_test"]))
        assert all(len(found) == 1 for found in per_split.values()), name
        sizes[name] = {split: next(iter(found)) for split, found in per_split.items()}
    assert sizes["experiment_1_scores.csv"] == sizes["experiment_2_scores.csv"] == sizes["experiment_3_scores.csv"]
    n_test = list(sizes["experiment_1_scores.csv"].values())
    assert sorted(n_test)[-3:] == [113, 113, 116] and max(sorted(n_test)[:-3]) <= 13
    assert study.study_overlap() == pytest.approx(np.mean([n / (study.N_SCANS - n) for n in n_test]))
    assert study.study_overlap() == pytest.approx(0.331, abs=0.001)


def test_the_served_model_gets_the_corrected_intervals() -> None:
    held = study.heldout_metrics()
    assert held["MAE"].mean == pytest.approx(2.5104)
    assert (held["MAE"].ci_lower, held["MAE"].ci_upper) == pytest.approx((1.43, 3.59), abs=0.01)
    r2 = study.deployed_baseline()["r2_vs_baseline"]
    assert r2["mean"] == pytest.approx(0.2183)
    assert (r2["ci_lower"], r2["ci_upper"]) == pytest.approx((-0.16, 0.59), abs=0.01)


@pytest.mark.parametrize(
    ("experiment", "summary_file", "keys"),
    [
        ("model_comparison", "experiment_1_summary.csv", ("model",)),
        ("synthetic_ablation", "experiment_2_summary.csv", ("regime", "model")),
        ("feature_ablation", "experiment_3_summary.csv", ("group",)),
    ],
)
def test_served_means_and_stds_equal_the_summary_files_and_only_the_interval_widens(experiment, summary_file, keys) -> None:
    served = study.experiments()[experiment]["summary"]
    committed = _read(summary_file)
    assert len(served) == len(committed)
    for row, file_row in zip(served, committed, strict=True):
        assert tuple(row[k] for k in keys) == tuple(file_row[k] for k in keys) and row["metric"] == file_row["metric"]
        assert row["mean"] == float(file_row["mean"]) and row["std"] == float(file_row["std"])
        assert row["ci_lower"] < float(file_row["ci_lower"]) and row["ci_upper"] > float(file_row["ci_upper"])


@pytest.mark.parametrize(
    ("experiment", "file", "family"),
    [
        ("model_comparison", "experiment_1_significance.csv", ("metric",)),
        ("synthetic_ablation", "experiment_2_significance.csv", ("metric", "model")),
        ("feature_ablation", "experiment_3_significance.csv", ("metric",)),
    ],
)
def test_bonferroni_families_are_the_thesis_ones(experiment, file, family) -> None:
    committed = _read(file)
    groups: dict[tuple[str, ...], list[dict[str, str]]] = {}
    for row in committed:
        groups.setdefault(tuple(row[k] for k in family), []).append(row)
    # The factor read from the thesis' p-values is the number of comparisons in every family.
    for members in groups.values():
        assert study._family_size(members) == len(members)
    sizes = {len(members) for members in groups.values()}
    assert sizes == {"model_comparison": {10}, "synthetic_ablation": {3}, "feature_ablation": {6}}[experiment]
    served = study.experiments()[experiment]["significance"]
    for row in served:
        size = len(groups[tuple(row[k] for k in family)])
        assert row["p_adjusted"] == pytest.approx(min(1.0, row["p_raw"] * size), abs=1e-5)


def test_after_correction_no_comparison_is_significant_in_any_experiment() -> None:
    data = study.experiments()
    for name in ("model_comparison", "synthetic_ablation", "feature_ablation"):
        assert not any(row["significant"] for row in data[name]["significance"]), name
    thesis_single = {name: sum(row["thesis_p_adjusted"] < study.ALPHA for row in data[name]["significance"])
                     for name in data}
    assert thesis_single == {"model_comparison": 5, "synthetic_ablation": 18, "feature_ablation": 0}


def test_significance_is_recomputed_from_the_scores() -> None:
    rho = study.study_overlap()
    scores = _read("experiment_1_scores.csv")
    by = {(row["model"], int(row["split"])): float(row["mae"]) for row in scores}
    row = next(item for item in study.experiments()["model_comparison"]["significance"]
               if item["metric"] == "MAE" and item["a"] == "RandomForest" and item["b"] == "HistGradientBoosting")
    statistic, p = study.corrected_paired_test([by[("RandomForest", s)] for s in range(30)],
                                               [by[("HistGradientBoosting", s)] for s in range(30)], rho)
    assert row["statistic"] == pytest.approx(statistic, abs=1e-4) and row["p_raw"] == pytest.approx(p, abs=1e-6)
    assert row["thesis_statistic"] == 140.0 and row["thesis_p_adjusted"] == pytest.approx(0.576879)
