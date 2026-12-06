"""Model loading, prediction and SHAP attribution."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import shap

from core import paths
from core.features import preprocess_input


@dataclass(frozen=True)
class ModelAssets:
    model: Any
    scaler: Any
    features: list[str]
    medians: dict[str, float]


def load_assets(models_dir: Path | None = None) -> ModelAssets:
    """Load the model, scaler, feature list and stored training medians.

    medians is empty when training_medians.json is absent; callers then fall
    back to core.population.get_training_medians().
    """
    base = Path(models_dir) if models_dir is not None else paths.MODELS_DIR
    model  = joblib.load(base / paths.MODEL_PATH.name)
    scaler = joblib.load(base / paths.SCALER_PATH.name)
    with open(base / paths.MODEL_FEATURES_PATH.name) as f:
        features = json.load(f)
    try:
        with open(base / paths.TRAINING_MEDIANS_PATH.name) as f:
            medians = json.load(f)
    except FileNotFoundError:
        # Fall back to population medians computed at runtime
        medians = {}
    return ModelAssets(model=model, scaler=scaler, features=features, medians=medians)


def build_explainer(model: Any) -> shap.TreeExplainer:
    return shap.TreeExplainer(model)


def predict_and_explain(
    df_raw: pd.DataFrame,
    model,
    scaler,
    features: list,
    medians: dict,
    explainer,
):
    """Returns (gap: float, shap_vals_1d: ndarray, X_scaled_1d: ndarray)."""
    df_proc  = preprocess_input(df_raw, features, medians)
    X_scaled = scaler.transform(df_proc)
    gap      = float(model.predict(X_scaled)[0])
    sv       = explainer.shap_values(X_scaled)
    # TreeExplainer returns shape (n_samples, n_features) for regressors
    shap_vals = sv[0] if sv.ndim == 2 else sv
    return gap, shap_vals, X_scaled[0]


def tree_spread(model: Any, x_scaled_1d: np.ndarray) -> tuple[float, float, float] | None:
    """10th, 50th and 90th percentile of the per-tree predictions for one row.

    A measure of how much the forest's trees disagree. It is not a prediction
    interval. Returns None for models without an estimators_ attribute.
    """
    estimators = getattr(model, "estimators_", None)
    if estimators is None:
        return None
    # The low-level tree API skips per-call input validation. It takes float32,
    # which is what RandomForestRegressor.predict converts to internally.
    row = np.asarray(x_scaled_1d, dtype=np.float32).reshape(1, -1)
    per_tree = np.array([float(tree.tree_.predict(row)[0, 0]) for tree in estimators])
    p10, p50, p90 = np.percentile(per_tree, [10, 50, 90])
    return float(p10), float(p50), float(p90)
