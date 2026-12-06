"""Population loading and training-median computation."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from core import paths
from core.features import USE_SENTINEL_FIX, add_derived_features, fix_sentinel_missingness

# Columns pandas reads with mixed types in Anovator exports.
MIXED_TYPE_COLS = [
    "bodyDetect", "bodyImage", "bodyImgOriginal", "email",
    "legRisk", "sideBodyDetect", "sideImage", "sideImgOriginal", "opinion"
]


def load_population(path: str | Path | None = None) -> pd.DataFrame:
    df = pd.read_csv(path if path is not None else paths.population_csv_path())
    for col in MIXED_TYPE_COLS:
        if col in df.columns:
            df[col] = df[col].fillna("").astype(str)
    if USE_SENTINEL_FIX:
        df = fix_sentinel_missingness(df)
    return df


def get_training_medians(df: pd.DataFrame, features: tuple) -> dict:
    """Compute feature medians from a population frame. Fallback for when
    training_medians.json is absent."""
    # Apply derived features before computing medians
    df = add_derived_features(df)
    result = {}
    for feat in features:
        if feat in df.columns:
            val = df[feat].median()
            if pd.notna(val):
                result[feat] = float(val)
    return result
