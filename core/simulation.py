"""What-if scenarios: change some inputs of a scan and keep the row consistent.

The surrogate model has 88 inputs and several of them are tied together in
every Anovator export. Moving one without the others would hand the model a
row no scanner could produce. apply_changes() sets the requested values and
then re-imposes what is known:

    bmi = weight / (height / 100) ** 2       exact in the study data
    wc  = waist / hips                       exact in the study data
    segmental fat and subcutaneous fat scale with total body fat
    segmental muscle scales with total muscle

When one side of an identity is missing from the scan the other side can still
move it exactly: with height unknown, bmi scales with weight; with hips
unknown, wc scales with waist; and the same for the inverse cases. Where no
exact update exists the scenario is refused instead of leaving a stale value.

Everything else is held fixed. That includes the targets Anovator computes
itself (aerobicGoal, weightControl, fatControl and so on), whose formulas are
not public, even though they are among the model's strongest inputs. A scenario
is therefore a statement about the surrogate model's sensitivity, not a
forecast of what the scanner would report after a real change.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

import numpy as np
import pandas as pd

from core.features import DERIVED_FEATURES

FAT_SEGMENTS = ["fatLeftArm", "fatRightArm", "fatLeftLeg", "fatRightLeg", "fatTrunk"]
MUSCLE_SEGMENTS = ["muscleLeftArm", "muscleRightArm", "muscleLeftLeg", "muscleRightLeg", "muscleTrunk"]

# feature -> features that move with it
LINKED: dict[str, list[str]] = {
    "weight": ["bmi"],
    "height": ["bmi"],
    "waist": ["wc"],
    "hips": ["wc"],
    "fat": ["subFat", *FAT_SEGMENTS],
    "muscle": MUSCLE_SEGMENTS,
}

# Identities. They cannot be set directly, only through their inputs.
IDENTITIES: dict[str, tuple[str, str]] = {"bmi": ("weight", "height"), "wc": ("waist", "hips")}
# Power the denominator is raised to: bmi falls with height squared, wc with hips.
DENOMINATOR_POWER: dict[str, int] = {"bmi": 2, "wc": 1}
# Inputs an identity divides by. A scenario cannot set them to zero or below.
DENOMINATORS: frozenset[str] = frozenset(denominator for _, denominator in IDENTITIES.values())

# Default sliders offered by the report page, in display order.
DEFAULT_CONTROLS: tuple[str, ...] = ("weight", "fat", "muscle", "waist")


class ScenarioError(ValueError):
    """A requested change cannot be applied."""


def _value(scan: pd.DataFrame, column: str) -> float:
    if column not in scan.columns:
        return float("nan")
    return float(pd.to_numeric(scan[column], errors="coerce").iloc[0])


def _same(before: float, after: float) -> bool:
    return bool(np.isfinite(before) and np.isclose(before, after, rtol=1e-9, atol=1e-12))


def editable_features(features: list[str]) -> list[str]:
    """Raw model inputs a scenario may set directly."""
    return [f for f in features if f not in DERIVED_FEATURES and f not in IDENTITIES]


def _scale_factor(target: str, original: pd.DataFrame, scan: pd.DataFrame, moved: str, missing: str) -> float:
    """Factor an identity changes by when `moved` changes and `missing` is unknown.

    Exact because the unknown operand is held fixed: the target is proportional
    to its numerator and inversely proportional to a power of its denominator.
    """
    numerator, _ = IDENTITIES[target]
    old, new = _value(original, moved), _value(scan, moved)
    if not np.isfinite(old) or old <= 0:
        raise ScenarioError(
            f"{target} cannot be updated for a change of {moved}: the scan has no {missing} "
            f"and no positive {moved} to scale from. Add {missing} to the scan or leave {moved} unchanged"
        )
    if moved == numerator:
        return new / old
    return (old / new) ** DENOMINATOR_POWER[target]


def reconcile_identities(original: pd.DataFrame, scan: pd.DataFrame, changed: Iterable[str]) -> pd.DataFrame:
    """Bring bmi and wc in line with the inputs a scenario changed.

    An identity whose inputs were not touched keeps the exact figure the scan
    came with. One whose inputs are both known is recomputed. One with a
    missing input is scaled from its current value, which is exact while the
    missing input stays fixed. Raises ScenarioError when neither is possible.
    """
    scan = scan.copy()
    touched = set(changed)
    for target, (numerator, denominator) in IDENTITIES.items():
        if not touched & {numerator, denominator}:
            continue
        top, bottom = _value(scan, numerator), _value(scan, denominator)
        if np.isfinite(top) and np.isfinite(bottom):
            if bottom <= 0:
                raise ScenarioError(f"{target} cannot be recomputed because {denominator} is not greater than zero")
            scan[target] = _identity(target, top, bottom)
            continue
        current = _value(original, target)
        if not np.isfinite(current):
            # The scan carries no value for this identity, so nothing known can
            # go stale: the model imputes it in the baseline and in the scenario.
            continue
        # A changed input is always finite, so the known operand is the one that moved.
        moved, missing = (numerator, denominator) if np.isfinite(top) else (denominator, numerator)
        scan[target] = current * _scale_factor(target, original, scan, moved, missing)
    return scan


def _identity(target: str, top: float, bottom: float) -> float:
    return top / (bottom / 100.0) ** 2 if target == "bmi" else top / bottom


def complete_identities(scan: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    """Fill bmi and wc only where they are missing and their inputs are known.

    Used for manually entered scans, which carry weight and height but no bmi.
    Returns the frame and the names that were filled.
    """
    filled: list[str] = []
    scan = scan.copy()
    for target, (numerator, denominator) in IDENTITIES.items():
        if np.isfinite(_value(scan, target)):
            continue
        top, bottom = _value(scan, numerator), _value(scan, denominator)
        if not (np.isfinite(top) and np.isfinite(bottom) and bottom > 0):
            continue
        scan[target] = _identity(target, top, bottom)
        filled.append(target)
    return scan, filled


def apply_changes(scan: pd.DataFrame, changes: Mapping[str, float], features: list[str]) -> tuple[pd.DataFrame, dict[str, float]]:
    """Return a copy of a one-row scan with `changes` applied and linked inputs
    updated, plus every input whose value differs from the original."""
    if len(scan) != 1:
        raise ScenarioError("a scenario applies to exactly one scan")
    allowed = set(editable_features(features))
    for name, value in changes.items():
        if name in IDENTITIES:
            numerator, denominator = IDENTITIES[name]
            raise ScenarioError(f"{name} is computed from {numerator} and {denominator}; change those instead")
        if name not in allowed:
            raise ScenarioError(f"{name} is not an input a scenario can change")
        if not np.isfinite(value):
            raise ScenarioError(f"{name} must be a finite number")
        if name in DENOMINATORS and value <= 0:
            raise ScenarioError(f"{name} must be greater than zero")

    original = scan
    scan = scan.copy()
    # A requested value equal to the current one is not a change; skipping it
    # keeps linked inputs at the exact figures the scan came with.
    changes = {name: value for name, value in changes.items() if not _same(_value(scan, name), value)}
    for name, value in changes.items():
        old = _value(scan, name)
        scan[name] = float(value)
        linked = LINKED.get(name, [])
        if name in ("fat", "muscle") and np.isfinite(old) and old > 0:
            ratio = float(value) / old
            for column in linked:
                if column in scan.columns and column not in changes:
                    scan[column] = _value(scan, column) * ratio
    scan = reconcile_identities(original, scan, changed=changes)

    applied: dict[str, float] = {}
    for column in features:
        if column in DERIVED_FEATURES or column not in scan.columns:
            continue
        before, after = _value(original, column), _value(scan, column)
        if np.isfinite(before) and not np.isfinite(after):
            # Scaling a linked input from a near-zero baseline overflows.
            raise ScenarioError(f"{column} is no longer a finite number after the change")
        if np.isfinite(after) and not _same(before, after):
            applied[column] = after
    return scan, applied
