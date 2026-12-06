"""Facts about the thesis study and its experiment results, read from the
committed result files so the API never hard-codes an accuracy number.

Intervals and tests are recomputed here from the per-split scores
(results/*_scores.csv). The experiment scripts treated the 30 splits as
independent: a t interval with s / sqrt(J) and paired Wilcoxon tests. The
splits are repeated random splits of one data set, so their training parts
overlap and their scores are correlated; both understate the uncertainty. The
served figures use the corrected resampled t of Nadeau and Bengio (2003)
instead. The thesis' Wilcoxon results are kept next to them for reference.

    C. Nadeau and Y. Bengio (2003). Inference for the generalization error.
    Machine Learning 52, 239-281.
"""

from __future__ import annotations

import csv
import json
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
from scipy import stats
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from core import paths

# Name the deployed artifact goes by in results/experiment_1_*.csv.
DEPLOYED_MODEL_KEY = "RandomForest"

N_CV_SPLITS = 30
TEST_SIZE = 0.20
# Real scans in the study. The splits divide these between training and test;
# the centre records themselves (data/private) are not in the repository.
N_SCANS = 158
# Family-wise error rate. Adjusted p-values are Bonferroni-adjusted (multiplied
# by the number of comparisons in their family), so they are compared with this
# value directly.
ALPHA = 0.05
CONFIDENCE_LEVEL = 0.95
# The model was trained on every scan the centre had exported up to this date.
# A scan read from a link on or before it may be one of them.
LAST_TRAINING_SCAN = date(2026, 1, 29)


@dataclass(frozen=True)
class MetricSummary:
    mean: float
    std: float
    ci_lower: float
    ci_upper: float


def _read_csv(path: Path) -> list[dict[str, str]]:
    with open(path, newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def split_overlap(n_test: Sequence[int], n_scans: int = N_SCANS) -> float:
    """rho, the share of the data tested relative to the share trained on, per split.

    Nadeau and Bengio's correction uses n_test / n_train for one split. Here it
    is averaged over the splits, in scans: the splits set whole groups aside, and
    on 3 of the 30 the test part is the block of about 103 scans without a client
    code, so the test part is about a dozen scans on most splits and over a
    hundred on those three. The mean is about 0.33. The same splits (the same
    seed and groups) are used in all three experiments; the synthetic training
    rows of Experiment 2 are not counted, because the variance being corrected
    comes from resampling the real scans.
    """
    sizes = np.asarray(n_test, dtype=float)
    return float(np.mean(sizes / (n_scans - sizes)))


def corrected_interval(values: Sequence[float], rho: float) -> dict[str, float]:
    """Mean over J splits with the corrected resampled t interval (Nadeau and Bengio 2003).

    mean +- t(0.975, J - 1) * s * sqrt(1 / J + rho), s with ddof = 1. The naive
    interval leaves out rho, which accounts for the overlap between the splits'
    training parts. Rounded to 4 decimals, like the result files.
    """
    array = np.asarray(values, dtype=float)
    count = len(array)
    mean, std = float(array.mean()), float(array.std(ddof=1))
    half = float(stats.t.ppf((1 + CONFIDENCE_LEVEL) / 2, df=count - 1)) * std * float(np.sqrt(1 / count + rho))
    return {"mean": round(mean, 4), "std": round(std, 4), "ci_lower": round(mean - half, 4), "ci_upper": round(mean + half, 4)}


def corrected_paired_test(first: Sequence[float], second: Sequence[float], rho: float) -> tuple[float, float]:
    """The corrected resampled paired t-test (Nadeau and Bengio 2003): t statistic and two-sided p.

    d = first - second per split; t = mean(d) / (s_d * sqrt(1 / J + rho)) with
    J - 1 degrees of freedom. Undefined (nan) when every split has the same difference.
    """
    difference = np.asarray(first, dtype=float) - np.asarray(second, dtype=float)
    count = len(difference)
    spread = float(difference.std(ddof=1)) * float(np.sqrt(1 / count + rho))
    if spread == 0:
        return float("nan"), float("nan")
    statistic = float(difference.mean()) / spread
    return statistic, float(2 * stats.t.sf(abs(statistic), df=count - 1))


@lru_cache(maxsize=4)
def study_overlap(results_dir: Path | None = None) -> float:
    """rho for the study's 30 splits, from the test sizes in experiment_1_scores.csv."""
    base = results_dir or paths.RESULTS_DIR
    sizes: dict[int, int] = {}
    for row in _read_csv(base / "experiment_1_scores.csv"):
        sizes.setdefault(int(row["split"]), int(row["n_test"]))
    return split_overlap([sizes[split] for split in sorted(sizes)])


def heldout_metrics(results_dir: Path | None = None) -> dict[str, MetricSummary]:
    """Grouped cross-validation metrics of the deployed model: MAE, RMSE, R2, with corrected intervals."""
    rows = experiments(results_dir)["model_comparison"]["summary"]
    found = {row["metric"]: MetricSummary(row["mean"], row["std"], row["ci_lower"], row["ci_upper"])
             for row in rows if row["model"] == DEPLOYED_MODEL_KEY}
    missing = {"MAE", "RMSE", "R2"} - set(found)
    if missing:
        raise RuntimeError(f"experiment_1_scores.csv has no {sorted(missing)} scores for {DEPLOYED_MODEL_KEY}")
    return found


def training_mean_baseline(y_train: Any, y_test: Any) -> dict[str, float]:
    """Scores of the average for everyone: the mean age gap of the training part,
    given to every test scan. It uses no test label, so a model can be compared
    with it fairly. R2 is the usual one, against the test part's own mean."""
    truth = np.asarray(y_test, dtype=float)
    guess = np.full(len(truth), float(np.mean(np.asarray(y_train, dtype=float))))
    return {
        "mae": float(mean_absolute_error(truth, guess)),
        "rmse": float(np.sqrt(mean_squared_error(truth, guess))),
        "r2": float(r2_score(truth, guess)),
    }


def _baseline(path: Path, scores: list[dict[str, Any]], rho: float) -> dict[str, Any]:
    """The average for everyone per split, and each model measured against it.

    R2 against the baseline is 1 - SSE(model) / SSE(baseline) on the same test
    scans, which is 1 - (RMSE(model) / RMSE(baseline)) squared.
    """
    rows = [
        {"split": int(r["split"]), "unidentified_test": r["unidentified_test"].strip().lower() == "true",
         "n_test": int(r["n_test"]), "mae": float(r["baseline_mae"]), "rmse": float(r["baseline_rmse"]),
         "r2": float(r["baseline_r2"])}
        for r in _read_csv(path)
    ]
    by_split = {row["split"]: row for row in rows}
    summary = [{"metric": metric, **corrected_interval([row[metric.lower()] for row in rows], rho)} for metric in ("MAE", "RMSE", "R2")]
    comparison = []
    for model in dict.fromkeys(score["model"] for score in scores):
        own = [score for score in scores if score["model"] == model]
        if {score["split"] for score in own} != set(by_split):
            raise RuntimeError(f"experiment_1_baseline.csv and experiment_1_scores.csv cover different splits for {model}")
        comparison.append({
            "model": model,
            "splits": len(own),
            "splits_better_mae": sum(score["mae"] < by_split[score["split"]]["mae"] for score in own),
            "splits_better_rmse": sum(score["rmse"] < by_split[score["split"]]["rmse"] for score in own),
            "r2_vs_baseline": corrected_interval([1 - (score["rmse"] / by_split[score["split"]]["rmse"]) ** 2 for score in own], rho),
        })
    return {"scores": rows, "summary": summary, "comparison": comparison}


def _scores(path: Path, key: str) -> list[dict[str, Any]]:
    return [
        {"split": int(r["split"]), key: r[key], "mae": float(r["mae"]), "rmse": float(r["rmse"]), "r2": float(r["r2"]), "n_test": int(r["n_test"])}
        for r in _read_csv(path)
    ]


def _matching(scores: list[dict[str, str]], where: dict[str, str]) -> dict[int, dict[str, str]]:
    """The score rows of one model, regime or group, by split."""
    return {int(row["split"]): row for row in scores if all(row[key] == value for key, value in where.items())}


def _summaries(summary_path: Path, scores_path: Path, keys: tuple[str, ...], rho: float) -> list[dict[str, Any]]:
    """One row per row of the summary file, recomputed from the per-split scores with the corrected interval.

    The summary file gives the rows and their order. Its mean and std must come
    out the same from the scores; its interval, the naive one, is replaced.
    """
    scores = _read_csv(scores_path)
    out = []
    for r in _read_csv(summary_path):
        by_split = _matching(scores, {k: r[k] for k in keys if k != "n_features"})
        if len(by_split) != N_CV_SPLITS:
            raise RuntimeError(f"{scores_path.name} has {len(by_split)} splits for {[r[k] for k in keys]}, not {N_CV_SPLITS}")
        values = [float(by_split[split][r["metric"].lower()]) for split in sorted(by_split)]
        summary = corrected_interval(values, rho)
        if abs(summary["mean"] - float(r["mean"])) > 1e-4 or abs(summary["std"] - float(r["std"])) > 1e-4:
            raise RuntimeError(f"{scores_path.name} does not reproduce the mean and std in {summary_path.name} for {dict(r)}")
        item: dict[str, Any] = {k: (int(r[k]) if k == "n_features" else r[k]) for k in keys}
        item.update(metric=r["metric"], **summary)
        out.append(item)
    return out


def _family_size(rows: list[dict[str, str]]) -> int:
    """The Bonferroni factor the thesis applied in one family of comparisons.

    Read from p_adjusted / p_raw where neither is capped at 1 nor rounded to
    almost nothing; a family in which every p_adjusted reached 1 falls back to
    its number of comparisons, which is what the factor is in every other family.
    """
    ratios = [float(r["p_adjusted"]) / float(r["p_raw"]) for r in rows
              if float(r["p_adjusted"]) < 1 and float(r["p_raw"]) >= 1e-3]
    return round(float(np.median(ratios))) if ratios else len(rows)


def _significance(path: Path, scores_path: Path, key: str, a: str, b: str, rho: float,
                  extra: tuple[str, ...] = ()) -> list[dict[str, Any]]:
    """Pairwise tests of one experiment: the corrected resampled paired t-test, Bonferroni within each family.

    The comparisons and their families are those of the thesis' significance
    file: one family per metric, and per model as well where `extra` names it.
    `statistic`, `p_raw`, `p_adjusted` and `significant` are the corrected test.
    The thesis' Wilcoxon results stay as `thesis_statistic`, `thesis_p_adjusted`
    and `significant_in_thesis`; the scripts compared the adjusted p-value with
    alpha divided by the number of comparisons, which corrected twice.
    """
    rows = _read_csv(path)
    scores = _read_csv(scores_path)
    families: dict[tuple[str, ...], list[dict[str, str]]] = {}
    for r in rows:
        families.setdefault((r["metric"], *(r[k] for k in extra)), []).append(r)
    sizes = {family: _family_size(members) for family, members in families.items()}
    out = []
    for r in rows:
        where = {k: r[k] for k in extra}
        first = _matching(scores, {**where, key: r[a]})
        second = _matching(scores, {**where, key: r[b]})
        if set(first) != set(second) or len(first) != N_CV_SPLITS:
            raise RuntimeError(f"{scores_path.name} has no paired splits for {r[a]} and {r[b]} {where}")
        metric = r["metric"].lower()
        splits = sorted(first)
        statistic, p_raw = corrected_paired_test([float(first[s][metric]) for s in splits],
                                                 [float(second[s][metric]) for s in splits], rho)
        p_adjusted = min(1.0, p_raw * sizes[(r["metric"], *(r[k] for k in extra))])
        item: dict[str, Any] = dict(where)
        item.update(metric=r["metric"], a=r[a], b=r[b], statistic=round(statistic, 4), p_raw=round(p_raw, 6),
                    p_adjusted=round(p_adjusted, 6), significant=p_adjusted < ALPHA,
                    significant_in_thesis=r["significant"].strip().lower() == "true",
                    thesis_statistic=float(r["wilcoxon_stat"]), thesis_p_adjusted=float(r["p_adjusted"]))
        out.append(item)
    return out


@lru_cache(maxsize=4)
def experiments(results_dir: Path | None = None) -> dict[str, Any]:
    """The three thesis experiments as plain data, with corrected intervals and tests."""
    base = results_dir or paths.RESULTS_DIR
    rho = study_overlap(results_dir)
    scores = _scores(base / "experiment_1_scores.csv", "model")
    return {
        "model_comparison": {
            "summary": _summaries(base / "experiment_1_summary.csv", base / "experiment_1_scores.csv", ("model",), rho),
            "scores": scores,
            "significance": _significance(base / "experiment_1_significance.csv", base / "experiment_1_scores.csv",
                                          "model", "model_a", "model_b", rho),
            "baseline": _baseline(base / "experiment_1_baseline.csv", scores, rho),
        },
        "synthetic_ablation": {
            "summary": _summaries(base / "experiment_2_summary.csv", base / "experiment_2_scores.csv", ("regime", "model"), rho),
            "significance": _significance(base / "experiment_2_significance.csv", base / "experiment_2_scores.csv",
                                          "regime", "regime_a", "regime_b", rho, ("model",)),
        },
        "feature_ablation": {
            "summary": _summaries(base / "experiment_3_summary.csv", base / "experiment_3_scores.csv", ("group", "n_features"), rho),
            "scores": _scores(base / "experiment_3_scores.csv", "group"),
            "significance": _significance(base / "experiment_3_significance.csv", base / "experiment_3_scores.csv",
                                          "group", "group_a", "group_b", rho),
        },
    }


def deployed_baseline(results_dir: Path | None = None) -> dict[str, Any]:
    """The deployed model against the average for everyone, for the facts every page shows."""
    baseline = experiments(results_dir)["model_comparison"]["baseline"]
    row = next(item for item in baseline["comparison"] if item["model"] == DEPLOYED_MODEL_KEY)
    summary = {item["metric"]: {key: value for key, value in item.items() if key != "metric"} for item in baseline["summary"]}
    return {
        "mae": summary["MAE"],
        "rmse": summary["RMSE"],
        "r2_vs_baseline": row["r2_vs_baseline"],
        "splits": row["splits"],
        "splits_better_mae": row["splits_better_mae"],
        "splits_better_rmse": row["splits_better_rmse"],
        "unidentified_test_splits": sum(item["unidentified_test"] for item in baseline["scores"]),
    }


@lru_cache(maxsize=1)
def global_importance() -> dict[str, Any]:
    with open(paths.GLOBAL_SHAP_PATH, encoding="utf-8") as handle:
        return json.load(handle)


@lru_cache(maxsize=1)
def feature_statistics() -> dict[str, Any]:
    with open(paths.FEATURE_STATISTICS_PATH, encoding="utf-8") as handle:
        return json.load(handle)
