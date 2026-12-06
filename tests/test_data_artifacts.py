"""The committed demo population and model artifacts are reproducible and clean."""

from __future__ import annotations

import importlib.util
import json
import sys
from types import ModuleType

import numpy as np
import pandas as pd
import pytest

from core import paths
from core.features import DERIVED_FEATURES

IDENTIFYING_COLUMNS = {
    "email", "phone", "ip", "original_url", "bodyImage", "bodyImgOriginal", "bodyDetect", "sideImage",
    "sideImgOriginal", "sideBodyDetect", "customerId", "faceUserId", "gymId", "gymName", "opinion",
}


def load_script(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, paths.REPO_ROOT / "scripts" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def demo() -> pd.DataFrame:
    return pd.read_csv(paths.DEMO_POPULATION_CSV)


def test_demo_population_is_reproducible() -> None:
    builder = load_script("build_demo_population")
    assert builder.to_csv_text(builder.build()) == paths.DEMO_POPULATION_CSV.read_text(encoding="utf-8")


def test_demo_population_shape_and_columns(demo: pd.DataFrame, assets) -> None:
    assert len(demo) == 158
    assert demo["name"].nunique() == 53
    assert demo["name"].str.fullmatch(r"Demo client \d{3}").all()
    assert demo["id"].is_unique
    assert not IDENTIFYING_COLUMNS & set(demo.columns)
    raw = [name for name in assets.features if name not in DERIVED_FEATURES]
    assert set(demo.columns) == {"id", "name", "date_created", "age", "sex", "bodyAge", "age_gap", *raw}


def test_demo_population_is_physically_consistent(demo: pd.DataFrame) -> None:
    assert np.allclose(demo["bmi"], demo["weight"] / (demo["height"] / 100) ** 2)
    assert np.allclose(demo["wc"], demo["waist"] / demo["hips"])
    for column in ["fat", "muscle", "weight", "height", "waist", "hips", "fatTrunk", "aerobicGoal"]:
        assert (demo[column] > 0).all(), column
    assert demo["age"].between(18, 70).all()
    assert set(demo["sex"]) <= {"F", "M"}
    composition = demo["fat"] + demo["water"] + demo["protein"] + demo["bone"]
    assert composition.between(90, 110).all()


def test_demo_population_stays_inside_the_study_ranges(demo: pd.DataFrame) -> None:
    statistics = json.loads(paths.FEATURE_STATISTICS_PATH.read_text())["features"]
    first_scans = demo.groupby("name").head(1)
    for name in ["fat", "muscle", "weight", "height", "waist", "hips", "aerobicGoal", "inFat", "agility"]:
        low, high = statistics[name]["p01"], statistics[name]["p99"]
        values = first_scans[name].dropna()
        assert values.between(low - 1e-9, high + 1e-9).all(), name


def test_scan_dates_ascend_within_each_client(demo: pd.DataFrame) -> None:
    for _, scans in demo.groupby("name"):
        assert scans["date_created"].is_monotonic_increasing


def test_artifacts_are_aggregates(assets) -> None:
    ranking = json.loads(paths.GLOBAL_SHAP_PATH.read_text())["ranking"]
    assert [row["feature"] for row in ranking[:5]] == ["wc", "aerobicGoal", "agility", "inFat", "r20LeftLeg"]
    assert len(ranking) == len(assets.features)
    statistics = json.loads(paths.FEATURE_STATISTICS_PATH.read_text())
    assert statistics["n_records"] == 158 and statistics["n_groups"] == 53
    assert set(assets.medians) == set(assets.features)


def study_statistics() -> dict:
    return json.loads(paths.FEATURE_STATISTICS_PATH.read_text())


def levelled() -> dict[str, list[dict[str, float]]]:
    return {name: entry["levels"] for name, entry in study_statistics()["features"].items() if "levels" in entry}


def test_levels_are_aggregates_of_at_least_three_scans() -> None:
    statistics = study_statistics()
    assert {"bloodOxygen", "heartFun", "balance", "postureRisk", "sportLevel", "sportSafeRisk"} <= set(levelled())
    assert not {"age", "bodyAge", "age_gap"} & set(levelled())
    assert not DERIVED_FEATURES & set(levelled())
    for name, levels in levelled().items():
        entry = statistics["features"][name]
        assert entry["n_distinct"] <= 10, name
        values = [level["value"] for level in levels]
        assert values == sorted(set(values)), name
        assert sum(level["share"] for level in levels) == pytest.approx(1, abs=1e-3), name
        # Shares are over the scans that have a value, so that is the count behind each level.
        present = statistics["n_records"] * (1 - entry["missing_rate"])
        for level in levels:
            assert level["share"] * present >= 3 - 0.01, (name, level)


def test_demo_discrete_inputs_take_only_study_values(demo: pd.DataFrame) -> None:
    for name, levels in levelled().items():
        if name in demo.columns:
            assert set(demo[name].dropna()) <= {level["value"] for level in levels}, name
    assert demo["bloodOxygen"].dropna().map(lambda value: value == 0 or 90 <= value <= 100).all()


@pytest.mark.parametrize("name", ["sportLevel", "sportSafeRisk"])
def test_demo_not_computed_share_follows_the_study(demo: pd.DataFrame, name: str) -> None:
    expected = sum(level["share"] for level in levelled()[name] if level["value"] == -1)
    first_scans = demo.groupby("name").head(1)
    assert (first_scans[name] == -1).mean() == pytest.approx(expected, abs=0.15)


@pytest.mark.parametrize("block", ["HEART_BLOCK", "SIDE_VIEW_BLOCK", "BALANCE_BLOCK"])
def test_demo_blocks_are_missing_together_for_the_study_share_of_clients(demo: pd.DataFrame, block: str) -> None:
    builder = load_script("build_demo_population")
    columns = getattr(builder, block)
    hidden = demo[columns].isna()
    assert (hidden.all(axis=1) == hidden.any(axis=1)).all()
    by_client = hidden.all(axis=1).groupby(demo["name"])
    assert (by_client.all() == by_client.any()).all()
    rate = study_statistics()["features"][columns[0]]["missing_rate"]
    assert by_client.all().sum() == round(rate * builder.N_CLIENTS)


@pytest.mark.private_data
def test_artifacts_match_a_fresh_export_from_the_clinic_records() -> None:
    exporter = load_script("export_model_artifacts")
    for path, content in exporter.build_all().items():
        assert json.loads(path.read_text(encoding="utf-8")) == content, path.name


def test_committed_openapi_schema_is_current() -> None:
    exporter = load_script("export_openapi")
    assert exporter.TARGET.read_text(encoding="utf-8") == exporter.render()
