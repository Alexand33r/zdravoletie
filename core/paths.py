"""Filesystem locations, resolved from the repository root so that callers do
not depend on the process working directory."""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

MODELS_DIR = REPO_ROOT / "models"
RESULTS_DIR = REPO_ROOT / "results"
DATA_DIR = REPO_ROOT / "data"

MODEL_PATH = MODELS_DIR / "anovator_age_gap_model.joblib"
SCALER_PATH = MODELS_DIR / "anovator_biological_scaler.joblib"
MODEL_FEATURES_PATH = MODELS_DIR / "model_features.json"
TRAINING_MEDIANS_PATH = MODELS_DIR / "training_medians.json"
GLOBAL_SHAP_PATH = MODELS_DIR / "global_shap_importance.json"
FEATURE_STATISTICS_PATH = MODELS_DIR / "feature_statistics.json"
PREDICTION_INTERVALS_PATH = MODELS_DIR / "prediction_intervals.json"

DEMO_POPULATION_CSV = DATA_DIR / "demo_population.csv"
POPULATION_CSV_ENV = "ZDRAVOLETIE_POPULATION_CSV"


def population_csv_path() -> Path:
    """The population file to serve.

    The repository ships a synthetic demo population. Centre records are never
    tracked; set ZDRAVOLETIE_POPULATION_CSV to a local export to use them.
    Relative values are resolved against the repository root.
    """
    override = os.environ.get(POPULATION_CSV_ENV)
    if not override:
        return DEMO_POPULATION_CSV
    path = Path(override)
    return path if path.is_absolute() else REPO_ROOT / path


def is_demo_population() -> bool:
    return population_csv_path().resolve() == DEMO_POPULATION_CSV.resolve()
