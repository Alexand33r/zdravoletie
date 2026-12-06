"""Calibration of the prediction intervals and measurement of their coverage on unseen clients.

Run through scripts/export_prediction_intervals.py; it lives in core so the
parallel workers can import it. The output holds aggregates only.

Method: grouped cross-conformal around the served model.

    1. Groups. A coded client is one group. A scan without a client code is its
       own group: the unidentified scans are an export category, not one person.
    2. Conformity score. The served pipeline (training-fold medians, standard
       scaler, the served random forest's settings) is refitted in grouped
       10-fold cross-validation, repeated 10 times. Each scan's score is its
       absolute out-of-fold residual, averaged over the 10 repeats, so there is
       one score per scan (n = 158), not one per fit.
    3. Half-width. The ceil((n + 1) * level)-th smallest score.
    4. Interval. The unchanged served model's estimate plus and minus the half-width.

Steps 1 to 4 are measured end to end with an outer grouped 10-fold
cross-validation, repeated 5 times. Each outer training part runs steps 1 to 3
on its own, with the identical rule; the outer test scans are never used to
calibrate the interval they are scored with.
"""

from __future__ import annotations

import subprocess
from dataclasses import dataclass
from datetime import date
from typing import Any

import numpy as np
import pandas as pd
import sklearn
from joblib import Parallel, delayed
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import GroupKFold
from sklearn.preprocessing import StandardScaler

import core
from core import paths
from core.intervals import SERVED_LEVEL, conformal_half_width

CENTRE_CSV = paths.DATA_DIR / "private" / "Anovator_Biological_Master.csv"
GROUP_COLUMN = "name"
UNIDENTIFIED = "Unknown"
TARGET = "age_gap"

LEVELS = (0.8, 0.9)
FOLDS = 10
CALIBRATION_REPEATS = 10
OUTER_REPEATS = 5
CALIBRATION_SEED = 1000
OUTER_SEED = 0
BOOTSTRAP_RESAMPLES = 4000
BOOTSTRAP_SEED = 7
PROVENANCE_KEYS = ("date", "git_sha")


def served_forest(model: Any) -> dict[str, Any]:
    """The served forest's settings, read from the artifact so the calibration refits the same model."""
    keys = ("n_estimators", "max_depth", "max_features", "min_samples_leaf", "min_samples_split", "bootstrap", "random_state")
    params = model.get_params()
    return {key: params[key] for key in keys}


def groups_of(names: pd.Series) -> np.ndarray:
    """One group per coded client, and one per scan that carries no client code."""
    names = names.astype(str).reset_index(drop=True)
    return np.where(names == UNIDENTIFIED, [f"unidentified-{i}" for i in range(len(names))], names)


@dataclass(frozen=True)
class Data:
    frame: pd.DataFrame
    target: np.ndarray
    groups: np.ndarray
    coded: np.ndarray
    features: list[str]
    forest: dict[str, Any]


class Pipeline:
    """The served pipeline refitted on a subset: training-subset medians, scaler, forest."""

    def __init__(self, data: Data, rows: np.ndarray) -> None:
        self.data = data
        subset = data.frame.iloc[rows]
        self.medians = core.get_training_medians(subset, tuple(data.features))
        inputs = core.preprocess_input(subset, data.features, self.medians)
        self.scaler = StandardScaler().fit(inputs)
        self.model = RandomForestRegressor(**data.forest).fit(self.scaler.transform(inputs), data.target[rows])

    def predict(self, rows: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Estimates, and the spread of the per-tree estimates (90th minus 10th percentile)."""
        inputs = self.scaler.transform(core.preprocess_input(self.data.frame.iloc[rows], self.data.features, self.medians))
        per_tree = np.stack([tree.predict(inputs.astype(np.float32)) for tree in self.model.estimators_], axis=1)
        low, high = np.percentile(per_tree, [10, 90], axis=1)
        return self.model.predict(inputs), high - low


def out_of_fold(data: Data, rows: np.ndarray, seed: int) -> dict[str, np.ndarray]:
    """Per-scan conformity scores on `rows`, each averaged over the repeats of grouped cross-validation."""
    residual = np.zeros(len(rows))
    spread = np.zeros(len(rows))
    baseline = np.zeros(len(rows))
    for repeat in range(CALIBRATION_REPEATS):
        splitter = GroupKFold(n_splits=FOLDS, shuffle=True, random_state=seed + repeat)
        for fit_part, held_part in splitter.split(rows, groups=data.groups[rows]):
            estimate, tree_spread = Pipeline(data, rows[fit_part]).predict(rows[held_part])
            truth = data.target[rows[held_part]]
            residual[held_part] += np.abs(truth - estimate)
            spread[held_part] += tree_spread
            baseline[held_part] += np.abs(truth - data.target[rows[fit_part]].mean())
    return {name: values / CALIBRATION_REPEATS for name, values in
            (("residual", residual), ("spread", spread), ("baseline", baseline))}


def calibrate(data: Data, rows: np.ndarray, seed: int) -> dict[str, Any]:
    """Half-widths for each level from `rows` alone: plain, scaled by tree spread, and around the average."""
    scores = out_of_fold(data, rows, seed)
    offset = float(np.median(scores["spread"]))  # keeps the scale away from zero
    scaled = scores["residual"] / (scores["spread"] + offset)
    return {
        "offset": offset,
        "plain": {level: conformal_half_width(scores["residual"], level) for level in LEVELS},
        "scaled": {level: conformal_half_width(scaled, level) for level in LEVELS},
        "baseline": {level: conformal_half_width(scores["baseline"], level) for level in LEVELS},
    }


def evaluate_fold(data: Data, train: np.ndarray, test: np.ndarray, seed: int) -> dict[str, Any]:
    """Calibrate on the outer training part, fit on all of it, and score the outer test scans."""
    calibration = calibrate(data, train, seed)
    estimate, tree_spread = Pipeline(data, train).predict(test)
    truth = data.target[test]
    average = data.target[train].mean()
    hits: dict[tuple[str, float], np.ndarray] = {}
    widths: dict[tuple[str, float], np.ndarray] = {}
    for level in LEVELS:
        half = {
            "plain": np.full(len(test), calibration["plain"][level]),
            "scaled": calibration["scaled"][level] * (tree_spread + calibration["offset"]),
            "baseline": np.full(len(test), calibration["baseline"][level]),
        }
        for variant, width in half.items():
            centre = np.full(len(test), average) if variant == "baseline" else estimate
            hits[(variant, level)] = np.abs(truth - centre) <= width
            widths[(variant, level)] = 2 * width
    return {"test": test, "hits": hits, "widths": widths}


def cluster_interval(covered: np.ndarray, groups: np.ndarray, rows: np.ndarray) -> list[float]:
    """95% bootstrap interval of mean coverage over `rows`, resampling whole groups so a client's scans stay together."""
    rng = np.random.default_rng(BOOTSTRAP_SEED)
    clusters = list(pd.Series(rows).groupby(groups[rows]).apply(list))
    means = [covered[np.concatenate([clusters[i] for i in rng.integers(0, len(clusters), len(clusters))])].mean()
             for _ in range(BOOTSTRAP_RESAMPLES)]
    return [round(float(value), 4) for value in np.percentile(means, [2.5, 97.5])]


def evaluate(data: Data) -> dict[tuple[str, float], dict[str, Any]]:
    """Coverage and width of each variant on unseen clients."""
    tasks = []
    for repeat in range(OUTER_REPEATS):
        splitter = GroupKFold(n_splits=FOLDS, shuffle=True, random_state=OUTER_SEED + repeat)
        for train, test in splitter.split(data.frame, groups=data.groups):
            tasks.append((train, test, CALIBRATION_SEED + 100 * (repeat + 1)))
    folds = Parallel(n_jobs=-1)(delayed(evaluate_fold)(data, train, test, seed) for train, test, seed in tasks)

    n = len(data.target)
    everyone = np.arange(n)
    results = {}
    for key in folds[0]["hits"]:
        covered = np.zeros(n)
        seen = np.zeros(n)
        for fold in folds:
            covered[fold["test"]] += fold["hits"][key]
            seen[fold["test"]] += 1
        # Each scan is tested once per outer repeat; its coverage is the share of repeats it fell inside.
        per_scan = covered / seen
        per_fold = [float(fold["hits"][key].mean()) for fold in folds]
        width = np.concatenate([fold["widths"][key] for fold in folds])
        coded = everyone[data.coded]
        results[key] = {
            "coverage": round(float(per_scan.mean()), 4),
            "coverage_ci95": cluster_interval(per_scan, data.groups, everyone),
            "coverage_per_fold": {"min": round(min(per_fold), 4), "median": round(float(np.median(per_fold)), 4),
                                  "max": round(max(per_fold), 4), "n_folds": len(per_fold)},
            "coverage_coded_clients": round(float(per_scan[coded].mean()), 4),
            "coverage_coded_clients_ci95": cluster_interval(per_scan, data.groups, coded),
            "coverage_unidentified_scans": round(float(per_scan[~data.coded].mean()), 4),
            "mean_width": round(float(width.mean()), 4),
        }
    return results


def load_data() -> tuple[Data, Any]:
    if not CENTRE_CSV.exists():
        raise SystemExit(f"{CENTRE_CSV.relative_to(paths.REPO_ROOT)} not found; the centre records are not distributed")
    assets = core.load_assets()
    frame = core.load_population(CENTRE_CSV).reset_index(drop=True)
    names = frame[GROUP_COLUMN].astype(str)
    data = Data(frame=frame, target=frame[TARGET].to_numpy(dtype=float), groups=groups_of(names),
                coded=(names != UNIDENTIFIED).to_numpy(), features=assets.features, forest=served_forest(assets.model))
    return data, assets


def build() -> dict[str, Any]:
    data, _ = load_data()
    final = calibrate(data, np.arange(len(data.target)), CALIBRATION_SEED)
    measured = evaluate(data)
    n = len(data.target)
    return {
        "description": "Conformal prediction intervals for the age gap around the served model's estimate, "
                       "and their coverage measured on clients the calibration never saw. Aggregates only.",
        "method": {
            "name": "grouped cross-conformal, absolute residuals",
            "served_interval": "served estimate plus and minus half_width; the same width for every scan",
            "groups": "one group per coded client; one group per scan without a client code",
            "conformity_score": "absolute out-of-fold residual of the refitted served pipeline, "
                                f"averaged per scan over {CALIBRATION_REPEATS} repeats of grouped {FOLDS}-fold "
                                f"cross-validation: one score per scan, n = {n}",
            "quantile": "the ceil((n + 1) * level)-th smallest score",
            "evaluation": f"outer grouped {FOLDS}-fold cross-validation repeated {OUTER_REPEATS} times; each outer "
                          "training part is calibrated with the identical rule and never sees the scans it is scored on",
            "coverage_ci95": f"bootstrap over groups, {BOOTSTRAP_RESAMPLES} resamples",
            "pipeline": "training-fold medians, standard scaler, random forest with the served settings",
            "forest": data.forest,
            "n_features": len(data.features),
            "folds": FOLDS,
            "calibration_repeats": CALIBRATION_REPEATS,
            "outer_repeats": OUTER_REPEATS,
            "seeds": {"calibration": CALIBRATION_SEED, "outer": OUTER_SEED, "bootstrap": BOOTSTRAP_SEED},
        },
        "served_level": SERVED_LEVEL,
        "levels": [
            {
                "nominal": level,
                "half_width": round(final["plain"][level], 4),
                "measured": measured[("plain", level)],
            }
            for level in LEVELS
        ],
        "considered": {
            "scaled_by_tree_spread": {
                "description": "residual divided by the tree spread plus its median; not served, "
                               "because it is barely narrower at the same coverage",
                "levels": [{"nominal": level, "measured": measured[("scaled", level)]} for level in LEVELS],
            },
            "average_for_everyone": {
                "description": "the same procedure around the mean age gap of the training part, without the model",
                "levels": [{"nominal": level, "half_width": round(final["baseline"][level], 4),
                            "measured": measured[("baseline", level)]} for level in LEVELS],
            },
        },
        "data": {
            "n_scans": n,
            "n_coded_clients": len(set(data.frame[GROUP_COLUMN].astype(str)) - {UNIDENTIFIED}),
            "n_coded_scans": int(data.coded.sum()),
            "n_unidentified_scans": int((~data.coded).sum()),
            "age_gap_sd": round(float(np.std(data.target, ddof=1)), 4),
        },
        "scikit_learn": sklearn.__version__,
        "date": date.today().isoformat(),
        "git_sha": git_sha(),
    }


def git_sha() -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=paths.REPO_ROOT, capture_output=True, text=True,
                              check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def without_provenance(content: dict[str, Any]) -> dict[str, Any]:
    """The content --check compares: everything but when and from which commit it was made."""
    return {key: value for key, value in content.items() if key not in PROVENANCE_KEYS}
