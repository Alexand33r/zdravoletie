"""No API response may contain identifying data.

The API is pointed at a population that carries the identifying columns of a
real Anovator export, filled with marker values. Every GET endpoint and every
client record is then fetched and searched for the markers.
"""

from __future__ import annotations

import os
from dataclasses import replace

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from api.settings import load_settings
from core import paths
from tests.conftest import TEST_SALT

MARKERS = {
    "email": "person{n}@clinic-marker.example",
    "ip": "203.0.113.{n}",
    "original_url": "https://scanner-marker.example/report?id={n}",
    "bodyImage": "2025-01-01/marker-body-{n}.jpg",
    "bodyImgOriginal": "2025-01-01/marker-original-{n}.jpg",
    "sideImage": "2025-01-01/marker-side-{n}.jpg",
    "phone": "phone-marker-{n}",
    "customerId": "customer-marker-{n}",
    "faceUserId": "face-marker-{n}",
    "gymName": "Marker Gym",
}
FORBIDDEN_FRAGMENTS = ["clinic-marker", "203.0.113.", "scanner-marker", "marker-body", "marker-original",
                       "marker-side", "phone-marker", "customer-marker", "face-marker", "Marker Gym", "Marker Person"]


@pytest.fixture(scope="module")
def identified_api(tmp_path_factory: pytest.TempPathFactory):
    frame = pd.read_csv(paths.DEMO_POPULATION_CSV)
    frame["name"] = [f"Marker Person {n % 40}" if n % 3 else "Unknown" for n in range(len(frame))]
    for column, template in MARKERS.items():
        frame[column] = [template.format(n=n) for n in range(len(frame))]
    path = tmp_path_factory.mktemp("population") / "identified.csv"
    frame.to_csv(path, index=False)

    previous = os.environ.get(paths.POPULATION_CSV_ENV)
    os.environ[paths.POPULATION_CSV_ENV] = str(path)
    try:
        with TestClient(create_app(replace(load_settings(), client_id_salt=TEST_SALT))) as api:
            yield api
    finally:
        if previous is None:
            os.environ.pop(paths.POPULATION_CSV_ENV, None)
        else:
            os.environ[paths.POPULATION_CSV_ENV] = previous


def every_response_body(api: TestClient) -> list[str]:
    bodies = [api.get(route).text for route in ("/meta", "/population", "/experiments", "/clients", "/openapi.json")]
    bodies.append(api.get("/population/features/wc").text)
    for summary in api.get("/clients").json():
        bodies.append(api.get(f"/clients/{summary['client_id']}").text)
    return bodies


def test_no_identifying_value_in_any_response(identified_api: TestClient) -> None:
    for body in every_response_body(identified_api):
        for fragment in FORBIDDEN_FRAGMENTS:
            assert fragment not in body


def test_scan_records_expose_only_model_inputs(identified_api: TestClient) -> None:
    engine = identified_api.app.state.engine
    summary = identified_api.get("/clients").json()[0]
    scan = identified_api.get(f"/clients/{summary['client_id']}").json()["scans"][0]
    assert set(scan) == {"scan_id", "scanned_on", "age", "sex", "features", "reported_gap", "prediction"}
    assert set(scan["features"]) == set(engine.raw_features)


def test_rows_without_a_client_id_are_not_merged_into_one_client(identified_api: TestClient) -> None:
    engine = identified_api.app.state.engine
    clients = identified_api.get("/clients").json()
    unknown_rows = len(range(0, len(engine.scans), 3))
    identified = len({n % 40 for n in range(len(engine.scans)) if n % 3})
    assert len(clients) == unknown_rows + identified


def test_client_ids_are_stable_and_salted(identified_api: TestClient) -> None:
    from api.pseudonyms import pseudonym

    assert pseudonym("c", "name:Someone", "salt-a") == pseudonym("c", "name:Someone", "salt-a")
    assert pseudonym("c", "name:Someone", "salt-a") != pseudonym("c", "name:Someone", "salt-b")
    assert "Someone" not in pseudonym("c", "name:Someone", "salt-a")


def test_served_population_reports_as_private(identified_api: TestClient) -> None:
    dataset = identified_api.get("/meta").json()["dataset"]
    assert dataset["kind"] == "private" and dataset["in_training_set"] is True
