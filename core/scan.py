"""Build model-ready scan frames from plain values and explain a prediction."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from core.features import DERIVED_FEATURES, add_derived_features, preprocess_input
from core.inference import ModelAssets, predict_and_explain, tree_spread


def raw_features(features: list[str]) -> list[str]:
    """Model inputs that come straight from a scan (everything not engineered)."""
    return [f for f in features if f not in DERIVED_FEATURES]


def frame_from_values(values: Mapping[str, float | None], sex: str | None, features: list[str]) -> pd.DataFrame:
    """One-row frame with every raw model feature as a float column (NaN when
    absent) and the sex column the feature pipeline expects."""
    row: dict[str, Any] = {}
    for name in raw_features(features):
        value = values.get(name)
        row[name] = np.nan if value is None else float(value)
    frame = pd.DataFrame([row], columns=raw_features(features)).astype("float64")
    frame["sex"] = sex
    return frame


@dataclass(frozen=True)
class Explanation:
    gap: float
    shap_values: np.ndarray
    base_value: float
    inputs: np.ndarray            # model inputs after imputation, before scaling
    imputed: list[str]            # features filled from training medians
    tree_p10: float | None
    tree_p90: float | None


def explain(scan: pd.DataFrame, assets: ModelAssets, explainer: Any) -> Explanation:
    """Predict one scan through the shared code path and collect what a report needs."""
    gap, shap_values, x_scaled = predict_and_explain(
        scan, assets.model, assets.scaler, assets.features, assets.medians, explainer
    )
    before_imputation = add_derived_features(scan).reindex(columns=assets.features).iloc[0]
    imputed = [name for name in assets.features if pd.isna(before_imputation[name])]
    inputs = preprocess_input(scan, assets.features, assets.medians).iloc[0].to_numpy(dtype=float)
    spread = tree_spread(assets.model, x_scaled)
    return Explanation(
        gap=gap,
        shap_values=np.asarray(shap_values, dtype=float),
        base_value=float(np.atleast_1d(explainer.expected_value)[0]),
        inputs=inputs,
        imputed=imputed,
        tree_p10=spread[0] if spread else None,
        tree_p90=spread[2] if spread else None,
    )
