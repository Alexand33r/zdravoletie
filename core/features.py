"""Feature engineering and preprocessing for the surrogate age-gap model."""

from __future__ import annotations

import numpy as np
import pandas as pd

# ── Sentinel value fix feature flag ───────────────────────────────────────────
# The sentinel-encoding fix for sportSafeRisk/sportLevel (see
# fix_sentinel_missingness below) is implemented and tested, but the currently
# deployed model (models/anovator_age_gap_model.joblib) was trained on the
# ORIGINAL, unfixed encoding, where -1 passes straight through as a literal
# numeric value. Activating the fix here without retraining would feed that live
# model inputs it never saw during training (median-imputed values instead of
# raw -1), silently changing its effective predictions without a retrain.
# Set to True only after a model trained with corrected sentinel encoding is
# deployed. Until then, keep False so live inference stays consistent with the
# deployed model artifact.
USE_SENTINEL_FIX = False

DERIVED_FEATURES = {
    "sex_encoded", "muscle_fat_ratio",
    "upper_lower_muscle_ratio", "trunk_limb_fat_ratio",
    "aggregated_postural_index",
    "sportSafeRisk_missing", "sportLevel_missing",
}

LIMB_FAT_COLS   = ["fatLeftArm", "fatRightArm", "fatLeftLeg", "fatRightLeg"]
POSTURAL_COLS   = ["humpbackRisk", "spineRisk", "pelvisRisk",
                   "postureRisk", "kneeRisk", "frontHeadRisk"]
SENTINEL_MISSING_COLS = ["sportSafeRisk", "sportLevel"]

# Minimum raw columns needed to derive the 5 engineered features
UPLOAD_REQUIRED_COLS = [
    "sex", "fat", "muscle", "upperBody", "lowerBody",
    "fatTrunk", *LIMB_FAT_COLS, *POSTURAL_COLS,
]


def fix_sentinel_missingness(df: pd.DataFrame) -> pd.DataFrame:
    """sportSafeRisk and sportLevel use -1 to mean "not computed", not a real
    low score. Replace with NaN and add a missingness indicator per column so
    downstream median imputation and the model can treat it correctly. Safe to
    call more than once on the same dataframe (idempotent): once a column's
    values are NaN, re-running finds no remaining -1 and leaves it unchanged.
    """
    df = df.copy()
    for col in SENTINEL_MISSING_COLS:
        if col not in df.columns:
            continue
        indicator_col = f"{col}_missing"
        if indicator_col not in df.columns:
            df[indicator_col] = (df[col] == -1).astype(int)
        df[col] = df[col].replace(-1, np.nan)
    return df


def add_derived_features(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    if "sex" in df.columns and "sex_encoded" not in df.columns:
        df["sex_encoded"] = df["sex"].map({"F": 0, "M": 1})
    df["muscle_fat_ratio"]        = df["muscle"] / (df["fat"] + 0.1)
    df["upper_lower_muscle_ratio"]= df["upperBody"] / (df["lowerBody"] + 0.1)
    df["trunk_limb_fat_ratio"]    = df["fatTrunk"] / (df[LIMB_FAT_COLS].sum(axis=1) + 0.1)
    df["aggregated_postural_index"]= df[POSTURAL_COLS].mean(axis=1)
    df.replace([np.inf, -np.inf], np.nan, inplace=True)
    if USE_SENTINEL_FIX:
        df = fix_sentinel_missingness(df)
    return df


def preprocess_input(
    df_raw: pd.DataFrame,
    features: list,
    medians: dict,
) -> pd.DataFrame:
    df = add_derived_features(df_raw)
    df = df.reindex(columns=features)
    df = df.fillna(medians).fillna(0)
    return df
