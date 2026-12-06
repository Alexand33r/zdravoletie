"""Validation of uploaded scan tables."""

from __future__ import annotations

import pandas as pd

from core.features import DERIVED_FEATURES, UPLOAD_REQUIRED_COLS


def validate_upload(df: pd.DataFrame, features: list) -> tuple[bool, list, list]:
    """Returns (ok, missing_required, imputed_features).
    ok is False only if core derivation columns are absent.
    """
    missing_required = [c for c in UPLOAD_REQUIRED_COLS if c not in df.columns]
    derived = DERIVED_FEATURES
    raw_model_feats  = [f for f in features if f not in derived]
    imputed_features = [f for f in raw_model_feats if f not in df.columns]
    ok = len(missing_required) == 0
    return ok, missing_required, imputed_features
