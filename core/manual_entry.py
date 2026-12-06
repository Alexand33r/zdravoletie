"""Definition of the guided manual-entry form: which fields it asks for, their
bounds, defaults and steps.

Single source for the input ranges the API publishes in GET /meta. The fields
are those of the original Streamlit form.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class NumberField:
    name: str
    minimum: float
    maximum: float
    default: float
    step: float
    widget: Literal["number", "slider"] = "number"

    @property
    def integer(self) -> bool:
        return self.widget == "slider"


@dataclass(frozen=True)
class FieldGroup:
    key: Literal["basic_info", "body_composition", "posture_risk"]
    # Rows mirror the column layout of the Streamlit form.
    rows: tuple[tuple[NumberField, ...], ...]

    @property
    def fields(self) -> tuple[NumberField, ...]:
        return tuple(field for row in self.rows for field in row)


SEX_OPTIONS: tuple[str, str] = ("F", "M")

BASIC_INFO = FieldGroup("basic_info", ((
    NumberField("age", 5.0, 100.0, 31.0, 1.0),
    NumberField("height", 100.0, 220.0, 176.6, 0.5),
    NumberField("weight", 20.0, 180.0, 76.0, 0.5),
),))

BODY_COMPOSITION = FieldGroup("body_composition", (
    (
        NumberField("fat", 2.0, 60.0, 14.5, 0.1),
        NumberField("muscle", 20.0, 70.0, 47.9, 0.1),
        NumberField("fatTrunk", 0.0, 35.0, 4.8, 0.1),
    ),
    (
        NumberField("upperBody", 60.0, 110.0, 90.7, 0.1),
        NumberField("lowerBody", 60.0, 110.0, 87.7, 0.1),
        NumberField("wc", 0.4, 1.4, 0.8, 0.01),
    ),
    (
        NumberField("fatLeftArm", 0.0, 5.0, 0.3, 0.05),
        NumberField("fatRightArm", 0.0, 5.0, 0.3, 0.05),
        NumberField("fatLeftLeg", 0.0, 7.0, 1.3, 0.05),
        NumberField("fatRightLeg", 0.0, 7.0, 1.3, 0.05),
    ),
))

POSTURE_RISK = FieldGroup("posture_risk", (
    (
        NumberField("humpbackRisk", 1, 5, 2, 1, "slider"),
        NumberField("spineRisk", 1, 2, 1, 1, "slider"),
        NumberField("pelvisRisk", -2, 5, 3, 1, "slider"),
    ),
    (
        NumberField("postureRisk", -1, 3, 2, 1, "slider"),
        NumberField("kneeRisk", 1, 5, 1, 1, "slider"),
        NumberField("frontHeadRisk", 1, 5, 5, 1, "slider"),
    ),
))

GROUPS: tuple[FieldGroup, ...] = (BASIC_INFO, BODY_COMPOSITION, POSTURE_RISK)
FIELDS: dict[str, NumberField] = {field.name: field for group in GROUPS for field in group.fields}
