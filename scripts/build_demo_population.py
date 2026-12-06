"""Build data/demo_population.csv: synthetic scans only, no centre rows.

    python scripts/build_demo_population.py           write the file
    python scripts/build_demo_population.py --check   fail if the committed file is stale

Source rows come from the Gaussian-mixture population generated for Experiment 2
(data/Anovator_Synthetic_Population_1000.csv). A Gaussian mixture can emit
values no scanner would (negative fat, fractional risk grades), so candidate
rows are filtered and repaired against aggregate quantiles of the study data
(models/feature_statistics.json), and the two identities that hold exactly in
Anovator exports are re-imposed:

    bmi = weight / (height / 100) ** 2
    wc  = waist / hips

Inputs the scanner records on a few values only (grades, blood oxygen) carry
"levels" in feature_statistics.json: each value's share of the study scans.
The 53 base rows are moved onto those values by rank, so the shares match the
study and a row's order against the others, and with it the correlations,
is kept. Follow-up scans do not change these inputs.

Whole blocks of inputs are missing for as many clients as the study's missing
rate gives, rounded, chosen at random for each block on its own: side view,
heart (blood oxygen, heart function) and balance. Vitals are hidden
for about nine clients in ten. The front view is always kept, because the
upper to lower body ratio is built from it.

Follow-up scans are simulated with a simple per-client trend so that the scan
history views have something to show. They illustrate the interface and are not
a physiological model.

The age gap stored for each demo scan is the deployed surrogate model's own
estimate, because no Anovator bodyAge exists for a synthetic person.

Deterministic: fixed seeds, no wall-clock input. Floats are rounded to
FLOAT_DECIMALS before the age gaps are predicted, so the last-bit differences
between platforms do not reach the file and the stored gaps are those of the
stored inputs.
"""

from __future__ import annotations

import argparse
import io
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

import core  # noqa: E402
from core import paths  # noqa: E402
from core.features import DERIVED_FEATURES  # noqa: E402
from core.simulation import FAT_SEGMENTS, MUSCLE_SEGMENTS  # noqa: E402

SEED = 42
FLOAT_DECIMALS = 6
SYNTHETIC_CSV = paths.DATA_DIR / "Anovator_Synthetic_Population_1000.csv"
N_CLIENTS = 53
SCANS_PER_CLIENT = [1] * 8 + [2] * 14 + [3] * 13 + [4] * 10 + [5] * 5 + [6] * 3  # 53 clients, 158 scans
IMPEDANCE = [f"r{frequency}{part}" for frequency in (20, 100) for part in ("LeftArm", "RightArm", "LeftLeg", "RightLeg", "Trunk")]
VITALS_RARELY_RECORDED = ["leftVision", "rightVision", "bloodMaxPressure", "bloodMinPressure", "restingHeartRate"]
HEART_BLOCK = ["bloodOxygen", "heartFun"]
BALANCE_BLOCK = ["balance", "balanceAngle"]
SIDE_VIEW_BLOCK = [
    "footLength", "frontHeadRisk", "humpbackRisk", "kneeRisk", "pelvisRisk",
    "side_hunchback_risk", "side_left_leg_angle", "side_right_leg_angle",
]
MAX_OUT_OF_RANGE = 4
ADULT_AGE = (18, 70)
LAST_SCAN_WINDOW = (datetime(2025, 6, 2), datetime(2026, 1, 26))
# Change per interval between scans: (mean, standard deviation).
# fat and muscle are shares of body weight in percentage points, weight is kg.
TRENDS = {
    "improving": {"share": 0.42, "fat": (-1.0, 0.40), "muscle": (0.50, 0.25), "weight": (-1.1, 0.6)},
    "steady":    {"share": 0.35, "fat": (0.0, 0.30),  "muscle": (0.00, 0.20), "weight": (0.0, 0.5)},
    "slipping":  {"share": 0.23, "fat": (0.8, 0.35),  "muscle": (-0.30, 0.20), "weight": (0.9, 0.5)},
}
LEAD_COLUMNS = ["id", "name", "date_created", "age", "sex"]


def impose_identities(row: pd.Series) -> pd.Series:
    row["bmi"] = float(row["weight"] / (row["height"] / 100.0) ** 2)
    row["wc"] = float(row["waist"] / row["hips"])
    row["weightControl"] = float(row["fatControl"] + row["muscleControl"])
    return row


def out_of_range_count(row: pd.Series, stats: dict, features: list[str]) -> int:
    count = 0
    for name in features:
        s = stats.get(name)
        if name in DERIVED_FEATURES or not s or "p01" not in s:
            continue
        span = max(s["p99"] - s["p01"], 1e-9)
        if row[name] < s["p01"] - 0.05 * span or row[name] > s["p99"] + 0.05 * span:
            count += 1
    return count


def repair(row: pd.Series, stats: dict, features: list[str]) -> pd.Series:
    row = row.copy()
    for name in features:
        s = stats.get(name)
        if name in DERIVED_FEATURES or not s or "p01" not in s:
            continue
        row[name] = float(np.clip(row[name], s["p01"], s["p99"]))
        if s["is_integer"]:
            row[name] = float(np.round(row[name]))
    return impose_identities(row)


def match_levels(rows: list[pd.Series], stats: dict, features: list[str]) -> list[pd.Series]:
    """Move each discrete input of the base rows onto the study's values, keeping the rows' order."""
    rows = [row.copy() for row in rows]
    for name in features:
        levels = stats.get(name, {}).get("levels")
        if not levels:
            continue
        order = np.argsort([row[name] for row in rows], kind="stable")
        positions = (np.arange(len(rows)) + 0.5) / len(rows)
        # The first level whose cumulative share reaches the position; rounded shares may stop just short of 1.
        chosen = np.searchsorted(np.cumsum([level["share"] for level in levels]), positions)
        for row_index, level_index in zip(order, np.minimum(chosen, len(levels) - 1), strict=True):
            rows[row_index][name] = levels[level_index]["value"]
    return rows


def follow_up(previous: pd.Series, trend: dict, rng: np.random.Generator, stats: dict) -> pd.Series:
    row = previous.copy()
    fat = float(np.clip(row["fat"] + rng.normal(*trend["fat"]), stats["fat"]["p01"], stats["fat"]["p99"]))
    muscle = float(np.clip(row["muscle"] + rng.normal(*trend["muscle"]), stats["muscle"]["p01"], stats["muscle"]["p99"]))
    weight_change = float(rng.normal(*trend["weight"]))
    fat_ratio, muscle_ratio = fat / row["fat"], muscle / row["muscle"]
    fat_mass_before = row["fat"] * row["weight"] / 100.0

    for column in [*FAT_SEGMENTS, "subFat", "inFat"]:
        row[column] = round(float(row[column] * fat_ratio), 3)
    for column in MUSCLE_SEGMENTS:
        row[column] = round(float(row[column] * muscle_ratio), 3)
    # Body water and protein take up the share that fat gives back.
    fat_points = fat - row["fat"]
    row["water"] = round(float(row["water"] - 0.75 * fat_points), 2)
    row["protein"] = round(float(row["protein"] - 0.20 * fat_points), 2)
    row["fat"], row["muscle"] = round(fat, 2), round(muscle, 2)
    row["weight"] = round(float(row["weight"] + weight_change), 2)
    row["waist"] = round(float(row["waist"] + 0.8 * weight_change + rng.normal(0, 0.3)), 2)
    fat_mass_after = row["fat"] * row["weight"] / 100.0
    row["fatControl"] = round(float(row["fatControl"] - (fat_mass_after - fat_mass_before)), 2)
    for column in IMPEDANCE:
        row[column] = round(float(row[column] * (1 + rng.normal(0, 0.008))), 1)
    row["agility"] = float(np.round(row["agility"] * (1 + rng.normal(0, 0.01))))
    return impose_identities(row)


def build_scans(synthetic: pd.DataFrame, stats: dict, features: list[str]) -> pd.DataFrame:
    rng = np.random.default_rng(SEED)
    adults = synthetic[(synthetic["age"] >= ADULT_AGE[0]) & (synthetic["age"] <= ADULT_AGE[1])]
    plausible = adults[[out_of_range_count(row, stats, features) <= MAX_OUT_OF_RANGE for _, row in adults.iterrows()]]
    if len(plausible) < N_CLIENTS:
        raise RuntimeError(f"only {len(plausible)} plausible synthetic rows, need {N_CLIENTS}")
    base = plausible.sample(n=N_CLIENTS, random_state=SEED).reset_index(drop=True)
    counts = rng.permutation(SCANS_PER_CLIENT)
    trend_names = list(TRENDS)
    trend_shares = [TRENDS[name]["share"] for name in trend_names]
    raw_columns = [name for name in features if name not in DERIVED_FEATURES]
    window_days = (LAST_SCAN_WINDOW[1] - LAST_SCAN_WINDOW[0]).days
    firsts = match_levels([repair(base.loc[client], stats, features) for client in range(N_CLIENTS)], stats, features)
    block_rng = np.random.default_rng([SEED, 1])
    hidden_blocks = [
        (block, set(block_rng.choice(N_CLIENTS, size=round(stats[block[0]]["missing_rate"] * N_CLIENTS), replace=False)))
        for block in (SIDE_VIEW_BLOCK, HEART_BLOCK, BALANCE_BLOCK)
    ]

    records = []
    for client in range(N_CLIENTS):
        first = firsts[client]
        trend = TRENDS[trend_names[rng.choice(len(trend_names), p=trend_shares)]]
        hide_vitals = rng.random() < 0.9
        last = LAST_SCAN_WINDOW[0] + timedelta(
            days=int(rng.integers(0, window_days)), hours=int(rng.integers(8, 19)), minutes=int(rng.integers(0, 60))
        )
        intervals = [int(rng.integers(60, 150)) for _ in range(counts[client] - 1)]
        dates = [last - timedelta(days=sum(intervals[k:])) for k in range(counts[client])]
        scans = [first]
        for _ in range(counts[client] - 1):
            scans.append(follow_up(scans[-1], trend, rng, stats))
        age_at_last = round(float(first["age"]))
        for when, scan in zip(dates, scans, strict=True):
            record = {column: scan[column] for column in raw_columns}
            for column in VITALS_RARELY_RECORDED if hide_vitals else []:
                record[column] = np.nan
            for column in [name for block, clients in hidden_blocks if client in clients for name in block]:
                record[column] = np.nan
            years_before_last = (last - when).days / 365.25
            record.update(
                name=f"Demo client {client + 1:03d}",
                date_created=when.strftime("%Y-%m-%d %H:%M:%S"),
                age=float(max(ADULT_AGE[0], int(age_at_last - years_before_last))),
                sex="M" if scan["sex_encoded"] >= 0.5 else "F",
            )
            records.append(record)
    frame = pd.DataFrame.from_records(records)
    frame.insert(0, "id", range(1, len(frame) + 1))
    return frame[LEAD_COLUMNS + [column for column in frame.columns if column not in LEAD_COLUMNS]]


def build() -> pd.DataFrame:
    assets = core.load_assets()
    explainer = core.build_explainer(assets.model)
    stats = json.loads(paths.FEATURE_STATISTICS_PATH.read_text())["features"]
    frame = build_scans(pd.read_csv(SYNTHETIC_CSV), stats, assets.features)
    floats = frame.select_dtypes("float").columns
    frame[floats] = frame[floats].round(FLOAT_DECIMALS)
    gaps = [
        core.predict_and_explain(frame.iloc[[i]], assets.model, assets.scaler, assets.features, assets.medians, explainer)[0]
        for i in range(len(frame))
    ]
    frame["age_gap"] = np.round(gaps, 2)
    frame["bodyAge"] = np.round(frame["age"] + frame["age_gap"]).astype(int)
    return frame


def to_csv_text(frame: pd.DataFrame) -> str:
    buffer = io.StringIO()
    frame.to_csv(buffer, index=False, lineterminator="\n")
    return buffer.getvalue()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--check", action="store_true", help="exit 1 if the committed file differs from a fresh build")
    args = parser.parse_args()
    text = to_csv_text(build())
    if args.check:
        current = paths.DEMO_POPULATION_CSV.read_text(encoding="utf-8")
        if current != text:
            print("data/demo_population.csv is stale; run scripts/build_demo_population.py", file=sys.stderr)
            return 1
        print("data/demo_population.csv is up to date")
        return 0
    paths.DEMO_POPULATION_CSV.write_text(text, encoding="utf-8")
    print(f"wrote {paths.DEMO_POPULATION_CSV.relative_to(REPO_ROOT)}: {text.count(chr(10)) - 1} scans")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
