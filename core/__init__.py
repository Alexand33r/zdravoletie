"""Framework-free inference core behind the FastAPI service.

Nothing in this package imports a web framework. The inference functions were
taken from the original Streamlit application without changing their bodies;
tests/test_parity_core.py holds them to that implementation on every scan in
the population.
"""

from core.features import (
    DERIVED_FEATURES,
    LIMB_FAT_COLS,
    POSTURAL_COLS,
    SENTINEL_MISSING_COLS,
    UPLOAD_REQUIRED_COLS,
    USE_SENTINEL_FIX,
    add_derived_features,
    fix_sentinel_missingness,
    preprocess_input,
)
from core.inference import ModelAssets, build_explainer, load_assets, predict_and_explain
from core.labels import FEATURE_LABELS
from core.population import get_training_medians, load_population
from core.validation import validate_upload

__all__ = [
    "DERIVED_FEATURES",
    "FEATURE_LABELS",
    "LIMB_FAT_COLS",
    "POSTURAL_COLS",
    "SENTINEL_MISSING_COLS",
    "UPLOAD_REQUIRED_COLS",
    "USE_SENTINEL_FIX",
    "ModelAssets",
    "add_derived_features",
    "build_explainer",
    "fix_sentinel_missingness",
    "get_training_medians",
    "load_assets",
    "load_population",
    "predict_and_explain",
    "preprocess_input",
    "validate_upload",
]
