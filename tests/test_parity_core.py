"""core/ must reproduce the original app_utils.py inference path exactly.

tests/legacy_reference.py is that original code, extracted without edits.
Every scan in the population goes through both implementations.
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

import core
from core import paths
from tests import legacy_reference as legacy
from tests.conftest import PRIVATE_CSV, PRIVATE_GOLDEN

GAP_TOLERANCE = 1e-9
SHAP_TOLERANCE = 1e-6


def test_constants_match_legacy() -> None:
    assert core.USE_SENTINEL_FIX is False
    assert legacy.USE_SENTINEL_FIX is False
    assert core.DERIVED_FEATURES == legacy.DERIVED_FEATURES
    assert core.UPLOAD_REQUIRED_COLS == legacy.UPLOAD_REQUIRED_COLS
    assert core.FEATURE_LABELS == legacy.FEATURE_LABELS


def test_population_loads_identically(population_path, legacy_population) -> None:
    pd.testing.assert_frame_equal(core.load_population(population_path), legacy_population)


def test_every_scan_matches_legacy(population_path, legacy_population, assets, explainer) -> None:
    population = core.load_population(population_path)
    assert len(population) == 158
    worst_gap = worst_shap = 0.0
    for index in range(len(population)):
        expected_gap, expected_shap, expected_x = legacy.predict_and_explain(
            legacy_population.iloc[[index]], assets.model, assets.scaler, assets.features, assets.medians, explainer
        )
        gap, shap_values, x_scaled = core.predict_and_explain(
            population.iloc[[index]], assets.model, assets.scaler, assets.features, assets.medians, explainer
        )
        worst_gap = max(worst_gap, abs(gap - expected_gap))
        worst_shap = max(worst_shap, float(np.max(np.abs(shap_values - expected_shap))))
        np.testing.assert_array_equal(x_scaled, expected_x)
    assert worst_gap <= GAP_TOLERANCE
    assert worst_shap <= SHAP_TOLERANCE


def test_preprocessing_matches_legacy(population_path, legacy_population, assets) -> None:
    expected = legacy.preprocess_input(legacy_population, assets.features, assets.medians)
    actual = core.preprocess_input(core.load_population(population_path), assets.features, assets.medians)
    pd.testing.assert_frame_equal(actual, expected)


def test_validate_upload_matches_legacy(legacy_population, assets) -> None:
    for frame in (legacy_population, legacy_population[["sex", "fat", "muscle"]], legacy_population.drop(columns=["wc"])):
        assert core.validate_upload(frame, assets.features) == legacy.validate_upload(frame, assets.features)


@pytest.mark.private_data
def test_stored_medians_equal_medians_computed_from_clinic_records(assets) -> None:
    """models/training_medians.json replaces a runtime computation over the centre
    CSV. It must hold exactly the values that computation produced."""
    computed = legacy.get_training_medians(legacy.load_population(str(PRIVATE_CSV)), tuple(assets.features))
    stored = json.loads(paths.TRAINING_MEDIANS_PATH.read_text())
    assert stored == computed
    assert assets.medians == computed


@pytest.mark.private_data
def test_clinic_records_match_golden_outputs_of_the_original_app(assets, explainer) -> None:
    """golden_real_158.npz was written by the unmodified app_utils.py before the
    refactor, with medians computed from the CSV at runtime."""
    golden = np.load(PRIVATE_GOLDEN)
    population = core.load_population(PRIVATE_CSV)
    gaps, shap_rows = [], []
    for index in range(len(population)):
        gap, shap_values, _ = core.predict_and_explain(
            population.iloc[[index]], assets.model, assets.scaler, assets.features, assets.medians, explainer
        )
        gaps.append(gap)
        shap_rows.append(shap_values)
    assert np.max(np.abs(np.array(gaps) - golden["gap"])) <= GAP_TOLERANCE
    assert np.max(np.abs(np.vstack(shap_rows) - golden["shap"])) <= SHAP_TOLERANCE
