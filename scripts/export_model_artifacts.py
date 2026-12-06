"""Derive the aggregate artifacts in models/ from the centre records.

    python scripts/export_model_artifacts.py           write the three files
    python scripts/export_model_artifacts.py --check   fail if a committed file is stale

Needs data/private/Anovator_Biological_Master.csv, which is not distributed.
The outputs contain no row-level values, only aggregates:

    training_medians.json        per-feature median, used for imputation
    global_shap_importance.json  mean |SHAP| per feature over all records
    feature_statistics.json      per-feature quantiles and missing rates, and for
                                 inputs with few distinct values the share of
                                 each level

A level is published only if at least MIN_LEVEL_SCANS scans carry it. Rarer
values are counted under the nearest published level and never appear.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

import core  # noqa: E402
from core import paths  # noqa: E402
from core.features import DERIVED_FEATURES  # noqa: E402

CENTRE_CSV = paths.DATA_DIR / "private" / "Anovator_Biological_Master.csv"
GROUP_COLUMN = "name"
UNIDENTIFIED = "Unknown"
QUANTILES = {"p01": 0.01, "p05": 0.05, "p25": 0.25, "median": 0.5, "p75": 0.75, "p95": 0.95, "p99": 0.99}
EXTRA_COLUMNS = ["age", "bodyAge", "age_gap"]
MAX_LEVELS = 10
MIN_LEVEL_SCANS = 3


def training_medians(population: pd.DataFrame, features: list[str]) -> dict[str, float]:
    return core.get_training_medians(population, tuple(features))


def global_shap_importance(population: pd.DataFrame, assets: core.ModelAssets, medians: dict[str, float]) -> dict[str, Any]:
    explainer = core.build_explainer(assets.model)
    rows = [
        core.predict_and_explain(population.iloc[[i]], assets.model, assets.scaler, assets.features, medians, explainer)[1]
        for i in range(len(population))
    ]
    importance = np.abs(np.vstack(rows)).mean(axis=0)
    order = np.argsort(-importance)
    return {
        "description": "Mean absolute SHAP value per feature over the 158 study records "
                       "(TreeExplainer on the deployed model). Aggregate only.",
        "n_records": len(population),
        "base_value": float(np.atleast_1d(explainer.expected_value)[0]),
        "ranking": [{"feature": assets.features[i], "mean_abs_shap": float(importance[i])} for i in order],
    }


def level_shares(present: pd.Series) -> list[dict[str, float]]:
    """Share of the non-missing scans at each value, with rare values merged into the nearest common one."""
    counts = present.value_counts().sort_index()
    kept = counts[counts >= MIN_LEVEL_SCANS].copy()
    if kept.empty:
        return []
    for value, count in counts[counts < MIN_LEVEL_SCANS].items():
        # The index is ascending, so a value halfway between two levels goes to the lower one.
        nearest = kept.index[int(np.argmin(np.abs(kept.index.to_numpy(dtype=float) - value)))]
        kept[nearest] += count
    return [{"value": float(value), "share": round(float(count / len(present)), 4)} for value, count in kept.items()]


def feature_statistics(population: pd.DataFrame, features: list[str]) -> dict[str, Any]:
    derived = core.add_derived_features(population)
    statistics: dict[str, Any] = {}
    for column in [*features, *EXTRA_COLUMNS]:
        if column not in derived.columns:
            continue
        series = pd.to_numeric(derived[column], errors="coerce")
        present = series.dropna()
        if present.empty:
            statistics[column] = {"missing_rate": 1.0}
            continue
        entry = {"missing_rate": round(float(series.isna().mean()), 4)}
        entry.update({key: float(present.quantile(q)) for key, q in QUANTILES.items()})
        entry.update(
            mean=float(present.mean()), std=float(present.std()),
            is_integer=bool(np.allclose(present, present.round())), n_distinct=int(present.nunique()),
        )
        if column not in {*EXTRA_COLUMNS, *DERIVED_FEATURES} and entry["n_distinct"] <= MAX_LEVELS:
            levels = level_shares(present)
            if levels:
                entry["levels"] = levels
        statistics[column] = entry
    groups = population[GROUP_COLUMN].astype(str)
    return {
        "description": "Per-feature aggregate statistics of the 158 study records: quantiles, and for inputs with "
                       "few distinct values the share of each level. Aggregate levels with at least 3 scans each, "
                       "no row-level values.",
        "n_records": len(population),
        "n_groups": int(groups.nunique()),
        "n_rows_without_client_id": int((groups == UNIDENTIFIED).sum()),
        "features": statistics,
    }


def build_all() -> dict[Path, Any]:
    if not CENTRE_CSV.exists():
        raise SystemExit(f"{CENTRE_CSV.relative_to(REPO_ROOT)} not found; the centre records are not distributed")
    assets = core.load_assets()
    population = core.load_population(CENTRE_CSV)
    medians = training_medians(population, assets.features)
    return {
        paths.TRAINING_MEDIANS_PATH: medians,
        paths.GLOBAL_SHAP_PATH: global_shap_importance(population, assets, medians),
        paths.FEATURE_STATISTICS_PATH: feature_statistics(population, assets.features),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--check", action="store_true", help="exit 1 if a committed artifact differs from a fresh export")
    args = parser.parse_args()
    stale = []
    for path, content in build_all().items():
        if args.check:
            if json.loads(path.read_text(encoding="utf-8")) != content:
                stale.append(path.name)
        else:
            sort_keys = path == paths.TRAINING_MEDIANS_PATH
            path.write_text(json.dumps(content, indent=1, sort_keys=sort_keys) + "\n", encoding="utf-8")
            print(f"wrote {path.relative_to(REPO_ROOT)}")
    if stale:
        print(f"stale: {', '.join(stale)}", file=sys.stderr)
        return 1
    if args.check:
        print("model artifacts are up to date")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
