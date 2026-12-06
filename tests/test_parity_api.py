"""Parity gate: POST /predict must match the original Streamlit code path.

For every scan in the population the raw inputs are read back from the API,
posted to /predict as JSON, and compared with tests/legacy_reference.py run on
the same row of the CSV. Predictions within 1e-9, SHAP vectors within 1e-6.
"""

from __future__ import annotations

import os
from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from api.settings import load_settings
from core import paths
from tests import legacy_reference as legacy
from tests.conftest import TEST_SALT, population_params, scan_payload

GAP_TOLERANCE = 1e-9
SHAP_TOLERANCE = 1e-6
EXPECTED_SCANS = 158


@pytest.fixture(scope="module", params=population_params())
def served(request: pytest.FixtureRequest):
    """An API instance serving one population, plus that population's CSV path."""
    previous = os.environ.get(paths.POPULATION_CSV_ENV)
    os.environ[paths.POPULATION_CSV_ENV] = str(request.param)
    try:
        with TestClient(create_app(replace(load_settings(), client_id_salt=TEST_SALT))) as api:
            yield api, request.param
    finally:
        if previous is None:
            os.environ.pop(paths.POPULATION_CSV_ENV, None)
        else:
            os.environ[paths.POPULATION_CSV_ENV] = previous


def test_predict_matches_streamlit_path_for_every_scan(served, assets, explainer) -> None:
    api, csv_path = served
    reference = legacy.load_population(str(csv_path))
    engine = api.app.state.engine
    assert len(reference) == len(engine.scans) == EXPECTED_SCANS

    scans_by_id = {}
    for summary in api.get("/clients").json():
        for scan in api.get(f"/clients/{summary['client_id']}").json()["scans"]:
            scans_by_id[scan["scan_id"]] = scan
    assert len(scans_by_id) == EXPECTED_SCANS

    worst_gap = worst_shap = 0.0
    for position, stored in enumerate(engine.scans):
        expected_gap, expected_shap, _ = legacy.predict_and_explain(
            reference.iloc[[position]], assets.model, assets.scaler, assets.features, assets.medians, explainer
        )
        response = api.post("/predict", json=scan_payload(scans_by_id[stored.scan_id]))
        assert response.status_code == 200, response.text
        prediction = response.json()["prediction"]
        assert [a["feature"] for a in prediction["attributions"]] == assets.features
        shap_values = np.array([a["shap"] for a in prediction["attributions"]])
        worst_gap = max(worst_gap, abs(prediction["age_gap"] - expected_gap))
        worst_shap = max(worst_shap, float(np.max(np.abs(shap_values - expected_shap))))
        # The stored prediction served by GET /clients/{id} is the same number.
        assert scans_by_id[stored.scan_id]["prediction"]["age_gap"] == prediction["age_gap"]

    assert worst_gap <= GAP_TOLERANCE
    assert worst_shap <= SHAP_TOLERANCE


def test_shap_values_sum_to_the_prediction(served) -> None:
    api, _ = served
    summary = api.get("/clients").json()[0]
    for scan in api.get(f"/clients/{summary['client_id']}").json()["scans"]:
        prediction = scan["prediction"]
        total = prediction["base_value"] + sum(a["shap"] for a in prediction["attributions"])
        assert total == pytest.approx(prediction["age_gap"], abs=1e-6)
