"""Scenario identities when one side of bmi or wc is missing from the scan."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from core import simulation
from tests.conftest import scan_payload

FEATURES = ["weight", "height", "bmi", "waist", "hips", "wc", "fat", "muscle", "subFat", "fatTrunk", "muscleTrunk"]


def scan(**values: float) -> pd.DataFrame:
    """One-row scan with the given inputs and every other feature missing."""
    return pd.DataFrame([{name: values.get(name, np.nan) for name in FEATURES}]).astype("float64")


def applied(frame: pd.DataFrame, changes: dict[str, float]) -> dict[str, float]:
    return simulation.apply_changes(frame, changes, FEATURES)[1]


def test_bmi_scales_with_weight_when_height_is_missing() -> None:
    result = applied(scan(weight=80.0, bmi=25.0), {"weight": 88.0})
    assert result == {"weight": 88.0, "bmi": pytest.approx(27.5)}


def test_wc_scales_with_waist_when_hips_is_missing() -> None:
    result = applied(scan(waist=90.0, wc=0.9), {"waist": 99.0})
    assert result == {"waist": 99.0, "wc": pytest.approx(0.99)}


def test_bmi_scales_with_the_inverse_square_of_height_when_weight_is_missing() -> None:
    result = applied(scan(height=180.0, bmi=25.0), {"height": 90.0})
    assert result == {"height": 90.0, "bmi": pytest.approx(100.0)}


def test_wc_scales_inversely_with_hips_when_waist_is_missing() -> None:
    result = applied(scan(hips=100.0, wc=0.9), {"hips": 50.0})
    assert result == {"hips": 50.0, "wc": pytest.approx(1.8)}


def test_scaling_agrees_with_the_identity_it_stands_in_for() -> None:
    complete = scan(weight=80.0, height=180.0, bmi=80.0 / 1.8**2, waist=90.0, hips=100.0, wc=0.9)
    partial = scan(weight=80.0, bmi=80.0 / 1.8**2, waist=90.0, wc=0.9)
    changes = {"weight": 71.5, "waist": 84.0}
    exact, scaled = applied(complete, changes), applied(partial, changes)
    assert scaled["bmi"] == pytest.approx(exact["bmi"])
    assert scaled["wc"] == pytest.approx(exact["wc"])


@pytest.mark.parametrize(
    ("frame", "changes", "fragment"),
    [
        (scan(bmi=25.0), {"weight": 80.0}, "bmi cannot be updated for a change of weight"),
        (scan(wc=0.9), {"hips": 100.0}, "wc cannot be updated for a change of hips"),
        (scan(wc=0.9, waist=0.0), {"waist": 90.0}, "no positive waist to scale from"),
        (scan(weight=80.0, height=0.0, bmi=25.0), {"weight": 90.0}, "height is not greater than zero"),
    ],
)
def test_scenario_is_refused_when_no_exact_update_exists(frame, changes, fragment) -> None:
    with pytest.raises(simulation.ScenarioError, match=fragment):
        simulation.apply_changes(frame, changes, FEATURES)


@pytest.mark.parametrize(("name", "value"), [("height", 0.0), ("height", -170.0), ("hips", 0.0), ("hips", -1.0)])
def test_denominators_must_be_positive(name: str, value: float) -> None:
    frame = scan(weight=80.0, height=180.0, bmi=24.7, waist=90.0, hips=100.0, wc=0.9)
    with pytest.raises(simulation.ScenarioError, match=f"{name} must be greater than zero"):
        simulation.apply_changes(frame, {name: value}, FEATURES)


def test_an_identity_the_scan_does_not_carry_stays_missing() -> None:
    changed, result = simulation.apply_changes(scan(fat=20.0), {"weight": 80.0}, FEATURES)
    assert result == {"weight": 80.0}
    assert np.isnan(changed["bmi"].iloc[0])


def test_untouched_identities_keep_the_figure_the_scan_came_with() -> None:
    frame = scan(weight=80.0, height=180.0, bmi=99.0, fat=20.0)
    assert applied(frame, {"fat": 22.0}) == {"fat": 22.0}


def test_overflow_from_a_near_zero_baseline_is_refused() -> None:
    frame = scan(muscle=5e-324, muscleTrunk=30.0)
    with pytest.raises(simulation.ScenarioError, match="muscleTrunk is no longer a finite number"):
        simulation.apply_changes(frame, {"muscle": 45.0}, FEATURES)


@pytest.fixture(scope="module")
def first_scan(client) -> dict:
    summary = client.get("/clients").json()[0]
    return client.get(f"/clients/{summary['client_id']}").json()["scans"][0]


def test_what_if_scales_wc_for_a_scan_without_hips(client, first_scan) -> None:
    body = scan_payload(first_scan)
    features = {name: value for name, value in body["features"].items() if name != "hips"}
    changes = {"waist": features["waist"] * 1.5}
    result = client.post("/what-if", json={**body, "features": features, "changes": changes})
    assert result.status_code == 200, result.text
    assert result.json()["applied"]["wc"] == pytest.approx(features["wc"] * 1.5)


def test_what_if_scales_bmi_for_a_scan_without_height(client, first_scan) -> None:
    body = scan_payload(first_scan)
    features = {name: value for name, value in body["features"].items() if name != "height"}
    changes = {"weight": features["weight"] * 1.1}
    result = client.post("/what-if", json={**body, "features": features, "changes": changes})
    assert result.status_code == 200, result.text
    assert result.json()["applied"]["bmi"] == pytest.approx(features["bmi"] * 1.1)


def test_what_if_refuses_what_it_cannot_keep_consistent(client, first_scan) -> None:
    body = scan_payload(first_scan)
    features = {name: value for name, value in body["features"].items() if name not in ("waist", "hips")}
    response = client.post("/what-if", json={**body, "features": features, "changes": {"waist": 120.0}})
    assert response.status_code == 422
    assert "wc cannot be updated for a change of waist" in response.json()["detail"]
    for changes in ({"height": 0}, {"hips": -5}):
        refused = client.post("/what-if", json={**body, "changes": changes})
        assert refused.status_code == 422 and "must be greater than zero" in refused.json()["detail"]
