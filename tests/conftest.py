"""Shared fixtures.

Two populations can be exercised:

demo     data/demo_population.csv, synthetic, always present.
private  data/private/Anovator_Biological_Master.csv, the 158 centre records the
         model was trained on. Never tracked; tests marked private_data are
         skipped where it is absent (CI) and run where it exists.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

os.environ.setdefault("MPLBACKEND", "Agg")
# The parity test posts every scan from one client address.
os.environ["RATE_LIMIT_PER_MINUTE"] = "0"
os.environ["PDF_RATE_LIMIT_PER_MINUTE"] = "0"

import core
from core import paths
from tests import legacy_reference as legacy

PRIVATE_CSV = paths.DATA_DIR / "private" / "Anovator_Biological_Master.csv"
PRIVATE_GOLDEN = paths.DATA_DIR / "private" / "golden_real_158.npz"


def population_params() -> list:
    return [
        pytest.param(paths.DEMO_POPULATION_CSV, id="demo"),
        pytest.param(PRIVATE_CSV, id="private", marks=pytest.mark.private_data),
    ]


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    if PRIVATE_CSV.exists():
        return
    skip = pytest.mark.skip(reason="centre exports not present in data/private")
    for item in items:
        if "private_data" in item.keywords:
            item.add_marker(skip)


@pytest.fixture(scope="session")
def assets() -> core.ModelAssets:
    return core.load_assets()


@pytest.fixture(scope="session")
def explainer(assets: core.ModelAssets):
    return core.build_explainer(assets.model)


@pytest.fixture(scope="session", params=population_params())
def population_path(request: pytest.FixtureRequest) -> Path:
    return request.param


@pytest.fixture(scope="session")
def legacy_population(population_path: Path):
    return legacy.load_population(str(population_path))


@pytest.fixture(scope="session")
def client():
    """API client over the bundled demo population."""
    from fastapi.testclient import TestClient

    from api.main import create_app

    previous = os.environ.pop(paths.POPULATION_CSV_ENV, None)
    try:
        with TestClient(create_app()) as test_client:
            yield test_client
    finally:
        if previous is not None:
            os.environ[paths.POPULATION_CSV_ENV] = previous


# Any value other than the public demo salt; the API refuses to serve a
# non-demo population without one.
TEST_SALT = "test-only-salt"


def scan_payload(scan: dict) -> dict:
    """Body for POST /predict that resubmits a scan returned by GET /clients/{id}."""
    return {"sex": scan["sex"], "age": scan["age"], "features": scan["features"]}
