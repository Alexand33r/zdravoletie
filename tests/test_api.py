"""Contract tests for the API over the demo population."""

from __future__ import annotations

import math

import numpy as np
import pytest

from api.ratelimit import RateLimiter
from core import manual_entry, study
from tests.conftest import scan_payload


@pytest.fixture(scope="module")
def first_scan(client) -> dict:
    summary = client.get("/clients").json()[0]
    return client.get(f"/clients/{summary['client_id']}").json()["scans"][0]


def test_healthz(client) -> None:
    assert client.get("/healthz").json() == {"status": "ok"}


def test_meta_reports_the_deployed_model_not_the_thesis_headline(client) -> None:
    meta = client.get("/meta").json()
    assert meta["model"]["name"] == "RandomForestRegressor"
    assert meta["model"]["n_estimators"] == 100
    assert meta["model"]["n_features"] == 88
    assert meta["model"]["sentinel_fix"] is False
    assert meta["heldout"]["mae"]["mean"] == pytest.approx(2.5104)
    assert meta["heldout"]["mae"]["mean"] == study.heldout_metrics()["MAE"].mean
    assert meta["heldout"]["r2"]["mean"] < 0
    assert meta["study"] == {"n_scans": 158, "n_groups": 53, "n_rows_without_client_id": 103}
    assert meta["dataset"] == {"kind": "synthetic_demo", "n_scans": 158, "n_clients": 53, "in_training_set": False}


def test_meta_features_cover_the_model_and_carry_both_languages(client) -> None:
    features = client.get("/meta").json()["features"]
    assert len(features) == 88
    by_name = {f["name"]: f for f in features}
    assert by_name["wc"]["label"] == {"en": "Waist-to-hip ratio", "bg": "Съотношение талия/ханш"}
    assert by_name["wc"]["unit"] == ""
    assert by_name["fat"]["unit"] == "%"
    assert by_name["upperBody"]["unit"] == "cm"
    for feature in features:
        assert feature["label"]["en"] and feature["label"]["bg"], feature["name"]
        assert feature["label"]["en"] != feature["name"], feature["name"]
        if feature["derived"]:
            assert feature["range"] is None and not feature["editable"]
        else:
            r = feature["range"]
            assert r is not None and r["min"] < r["max"] and r["min"] <= r["default"] <= r["max"], feature["name"]
    assert not by_name["wc"]["editable"] and not by_name["bmi"]["editable"]
    assert by_name["waist"]["linked"] == ["wc"]


def test_meta_ranges_come_from_the_manual_entry_definition(client) -> None:
    by_name = {f["name"]: f for f in client.get("/meta").json()["features"]}
    for name, field in manual_entry.FIELDS.items():
        if name == "age":
            continue
        assert by_name[name]["range"] == {
            "min": field.minimum, "max": field.maximum, "step": field.step,
            "default": field.default, "integer": field.integer,
        }


def test_population(client) -> None:
    population = client.get("/population").json()
    assert population["summary"]["count"] == 158
    assert sum(b["count"] for b in population["histogram"]) == 158
    assert len(population["points"]) == 158
    assert all(p["reported_gap"] is None for p in population["points"])
    ranking = [row["feature"] for row in population["global_importance"]]
    assert ranking[:5] == ["wc", "aerobicGoal", "agility", "inFat", "r20LeftLeg"]


def test_population_feature_column(client) -> None:
    column = client.get("/population/features/wc").json()
    points = client.get("/population").json()["points"]
    assert column["scan_ids"] == [p["scan_id"] for p in points]
    assert all(v is None or 0.5 < v < 1.5 for v in column["values"])
    assert client.get("/population/features/email").status_code == 404


def test_clients_and_history(client) -> None:
    clients = client.get("/clients").json()
    assert len(clients) == 53
    assert [c["number"] for c in clients] == list(range(1, 54))
    assert sum(c["n_scans"] for c in clients) == 158
    multi = next(c for c in clients if c["n_scans"] >= 3)
    detail = client.get(f"/clients/{multi['client_id']}").json()
    dates = [s["scanned_on"] for s in detail["scans"]]
    assert dates == sorted(dates)
    assert multi["change"] == pytest.approx(
        detail["scans"][-1]["prediction"]["age_gap"] - detail["scans"][0]["prediction"]["age_gap"]
    )
    assert multi["history"] == [s["prediction"]["age_gap"] for s in detail["scans"]]
    assert client.get("/clients/c_doesnotexist").status_code == 404


def test_predict_reports_imputation_and_percentile(client, first_scan) -> None:
    body = scan_payload(first_scan)
    body["features"] = {k: v for k, v in body["features"].items() if k != "agility"}
    result = client.post("/predict", json=body).json()
    prediction = result["prediction"]
    assert "agility" in prediction["imputed"]
    assert 0 <= prediction["percentile"] <= 100
    assert prediction["body_age"] == pytest.approx(body["age"] + prediction["age_gap"])
    assert prediction["tree_p10"] <= prediction["tree_p90"]


def assert_interval(prediction: dict, age: float | None, half_width: float) -> None:
    interval = prediction["interval"]
    gap = prediction["age_gap"]
    assert interval["level"] == 0.9
    assert interval["age_gap_low"] <= gap <= interval["age_gap_high"]
    assert interval["age_gap_high"] - interval["age_gap_low"] == pytest.approx(2 * half_width)
    assert gap - interval["age_gap_low"] == pytest.approx(interval["age_gap_high"] - gap)
    if age is None:
        assert interval["body_age_low"] is None and interval["body_age_high"] is None
    else:
        assert interval["body_age_low"] == pytest.approx(age + interval["age_gap_low"])
        assert interval["body_age_high"] == pytest.approx(age + interval["age_gap_high"])
        assert interval["body_age_low"] <= prediction["body_age"] <= interval["body_age_high"]


def test_every_prediction_carries_the_calibrated_interval(client, first_scan) -> None:
    half_width = client.app.state.engine.calibration.half_width
    assert 3 < half_width < 7

    body = scan_payload(first_scan)
    assert_interval(client.post("/predict", json=body).json()["prediction"], body["age"], half_width)
    without_age = {key: value for key, value in body.items() if key != "age"}
    assert_interval(client.post("/predict", json=without_age).json()["prediction"], None, half_width)

    scenario = client.post("/what-if", json={**body, "changes": {"waist": body["features"]["waist"] - 6}}).json()
    assert_interval(scenario["baseline"], body["age"], half_width)
    assert_interval(scenario["scenario"], body["age"], half_width)

    client_id = client.get("/clients").json()[0]["client_id"]
    for scan in client.get(f"/clients/{client_id}").json()["scans"]:
        assert_interval(scan["prediction"], scan["age"], half_width)


def test_meta_reports_the_measured_coverage_of_the_intervals(client) -> None:
    intervals = client.get("/meta").json()["intervals"]
    committed = client.app.state.engine.calibration.summary
    assert intervals["served_level"] == 0.9
    levels = {entry["nominal"]: entry for entry in intervals["levels"]}
    assert set(levels) == {0.8, 0.9}
    served = levels[0.9]
    assert served["half_width"] == client.app.state.engine.calibration.half_width
    assert served["coverage_low"] <= served["coverage"] <= served["coverage_high"]
    assert served["coverage_coded_clients_low"] <= served["coverage_coded_clients"] <= served["coverage_coded_clients_high"]
    assert levels[0.8]["half_width"] < served["half_width"]
    assert intervals["n_scans"] == committed["data"]["n_scans"] == 158
    assert intervals["average_for_everyone_width"] > served["mean_width"]


def test_predict_fills_bmi_and_wc_for_manual_scans(client, first_scan) -> None:
    body = scan_payload(first_scan)
    explicit = client.post("/predict", json=body).json()
    body["features"] = {k: v for k, v in body["features"].items() if k not in ("bmi", "wc")}
    filled = client.post("/predict", json=body).json()
    assert sorted(filled["completed"]) == ["bmi", "wc"]
    assert filled["prediction"]["age_gap"] == pytest.approx(explicit["prediction"]["age_gap"], abs=1e-6)


@pytest.mark.parametrize(
    ("mutate", "fragment"),
    [
        (lambda b: b["features"].pop("fat"), "Missing required inputs: fat"),
        (lambda b: b["features"].update(email=1.0), "Unknown features: email"),
        (lambda b: b["features"].update(muscle_fat_ratio=3.0), "Engineered features"),
    ],
)
def test_predict_rejects_bad_scans(client, first_scan, mutate, fragment) -> None:
    body = scan_payload(first_scan)
    body["features"] = dict(body["features"])
    mutate(body)
    response = client.post("/predict", json=body)
    assert response.status_code == 422
    assert fragment in response.json()["detail"]


def test_predict_rejects_non_finite_and_unexpected_fields(client, first_scan) -> None:
    body = scan_payload(first_scan)
    assert client.post("/predict", json={**body, "name": "someone"}).status_code == 422
    assert client.post("/predict", json={**body, "sex": "X"}).status_code == 422
    huge = {**body, "features": {**body["features"], "weight": 1e9}}
    assert client.post("/predict", json=huge).status_code == 422


def test_predict_warns_outside_the_study_range(client, first_scan) -> None:
    body = scan_payload(first_scan)
    body["features"] = {**body["features"], "waist": 148.0}
    warnings = client.post("/predict", json=body).json()["warnings"]
    assert "waist" in [w["feature"] for w in warnings]


def test_scenario_keeps_identities_consistent(client, first_scan) -> None:
    body = scan_payload(first_scan)
    features = body["features"]
    changes = {"waist": features["waist"] - 6, "weight": features["weight"] - 5, "fat": features["fat"] * 0.8}
    result = client.post("/what-if", json={**body, "changes": changes}).json()
    applied = result["applied"]
    assert applied["wc"] == pytest.approx(changes["waist"] / features["hips"])
    assert applied["bmi"] == pytest.approx(changes["weight"] / (features["height"] / 100) ** 2)
    assert applied["fatTrunk"] == pytest.approx(features["fatTrunk"] * 0.8)
    assert applied["subFat"] == pytest.approx(features["subFat"] * 0.8)
    assert "hips" not in applied and "aerobicGoal" not in applied
    assert result["delta"] == pytest.approx(result["scenario"]["age_gap"] - result["baseline"]["age_gap"])


def test_scenario_without_effect_equals_baseline(client, first_scan) -> None:
    body = scan_payload(first_scan)
    result = client.post("/what-if", json={**body, "changes": {"waist": body["features"]["waist"]}}).json()
    assert result["applied"] == {}
    assert result["delta"] == 0.0


def test_scenario_rejects_identities_and_unknown_inputs(client, first_scan) -> None:
    body = scan_payload(first_scan)
    for changes, fragment in (({"wc": 0.7}, "computed from waist and hips"), ({"bmi": 20}, "computed from weight and height"),
                              ({"sex_encoded": 1}, "not an input"), ({"nonsense": 1}, "not an input")):
        response = client.post("/what-if", json={**body, "changes": changes})
        assert response.status_code == 422 and fragment in response.json()["detail"]


def test_export_pdf(client, first_scan) -> None:
    response = client.post("/export-pdf", json={**scan_payload(first_scan), "label": "Client 001"})
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.content.startswith(b"%PDF-")
    assert response.headers["cache-control"] == "no-store"


def test_upload_column_check(client) -> None:
    result = client.post("/uploads/check", json={"columns": ["sex", "fat", "muscle", "name", "email"]}).json()
    assert result["ok"] is False
    assert result["missing_required"] == ["fatTrunk", "fatLeftArm", "fatRightArm", "fatLeftLeg", "fatRightLeg"]
    assert result["ignored"] == ["name", "email"]
    assert result["recognised"] == ["sex", "fat", "muscle"]


def test_experiments(client) -> None:
    data = client.get("/experiments").json()
    assert data["deployed_model"] == "RandomForest"
    comparison = data["model_comparison"]
    assert len(comparison["scores"]) == 150
    assert data["alpha"] == 0.05
    rows = comparison["significance"]
    # The scripts corrected twice and flagged nothing. With the corrected resampled t-test and one Bonferroni
    # correction, nothing differs either; the single Wilcoxon correction would have flagged five pairs, all with SVR.
    assert not any(row["significant_in_thesis"] for row in rows)
    assert not any(row["significant"] for row in rows)
    assert {(row["metric"], row["a"], row["b"]) for row in rows if row["thesis_p_adjusted"] < 0.05} == {
        ("MAE", "SVR", "HistGradientBoosting"),
        ("RMSE", "RandomForest", "SVR"),
        ("RMSE", "SVR", "HistGradientBoosting"),
        ("R2", "RandomForest", "SVR"),
        ("R2", "SVR", "HistGradientBoosting"),
    }
    assert all(row["significant"] == (row["p_adjusted"] < 0.05) for row in rows)
    served_vs_best = next(row for row in rows if row["metric"] == "MAE" and {row["a"], row["b"]} == {"RandomForest", "HistGradientBoosting"})
    assert not served_vs_best["significant"]
    svr_vs_best = next(row for row in rows if row["metric"] == "MAE" and {row["a"], row["b"]} == {"SVR", "HistGradientBoosting"})
    assert svr_vs_best["thesis_p_adjusted"] == pytest.approx(0.043382) and svr_vs_best["p_adjusted"] == 1.0
    mae = {row["model"]: row["mean"] for row in comparison["summary"] if row["metric"] == "MAE"}
    assert mae["RandomForest"] == pytest.approx(2.5104) and mae["HistGradientBoosting"] == pytest.approx(2.4266)


def test_tree_spread_brackets_a_consistent_forest(client, assets) -> None:
    """The per-tree values come from the low-level tree API; their mean must be
    the forest prediction."""
    engine = client.app.state.engine
    scan = engine.scans[0]
    x_scaled = assets.scaler.transform(
        __import__("core").preprocess_input(scan.frame, assets.features, assets.medians)
    )[0]
    per_tree = [float(t.tree_.predict(np.asarray(x_scaled, dtype=np.float32).reshape(1, -1))[0, 0]) for t in assets.model.estimators_]
    assert math.isclose(float(np.mean(per_tree)), scan.explanation.gap, abs_tol=1e-9)


def test_cors_allows_only_listed_origins(client) -> None:
    allowed = client.get("/healthz", headers={"Origin": "http://localhost:3000"})
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:3000"
    denied = client.get("/healthz", headers={"Origin": "https://example.org"})
    assert "access-control-allow-origin" not in denied.headers


def test_rate_limiter_blocks_after_the_limit() -> None:
    from fastapi import HTTPException

    limiter = RateLimiter(limit_per_minute=3)
    for _ in range(3):
        limiter.check("a", now=100.0)
    with pytest.raises(HTTPException) as blocked:
        limiter.check("a", now=101.0)
    assert blocked.value.status_code == 429
    limiter.check("b", now=101.0)
    limiter.check("a", now=161.0)


def test_rate_limit_is_enforced_on_model_endpoints(first_scan) -> None:
    from dataclasses import replace

    from fastapi.testclient import TestClient

    from api.main import create_app
    from api.settings import load_settings

    with TestClient(create_app(replace(load_settings(), rate_limit_per_minute=2))) as limited:
        body = scan_payload(first_scan)
        assert [limited.post("/predict", json=body).status_code for _ in range(3)] == [200, 200, 429]
        assert limited.get("/meta").status_code == 200
