"""Feature catalog served by the v2 API: label (EN, BG), unit, group, body
region and origin for every model feature.

Units were checked against the study data, not copied from the earlier column
review, because three identities hold in the Anovator exports:

    fat + water + protein + bone  ~ 100     (median 99.6, 5th to 95th pct 95.8 to 103.6)
    wc  == waist / hips                      (exact)
    bmi == weight / (height / 100) ** 2      (exact)

So fat, water, protein and bone are percentages of body weight, not kilograms,
and wc is the waist-to-hip ratio. muscle and subFat track those percentages
(r 0.96 and 1.00) and are percentages too. The segmental fat and muscle columns
are in kilograms. upperBody and lowerBody range from 72 to 100 with total muscle
at 35 to 55, so they are segment lengths in centimetres, which is also what the
centre's column review says.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Group = Literal[
    "composition", "segmental_fat", "segmental_muscle", "dimensions",
    "bioimpedance", "posture", "fitness", "vitals", "anovator_targets", "engineered",
]
Region = Literal[
    "whole", "head", "shoulders", "arms", "left_arm", "right_arm",
    "trunk", "waist", "hips", "legs", "left_leg", "right_leg",
]
Origin = Literal["measured", "anovator_computed", "engineered"]


@dataclass(frozen=True)
class FeatureInfo:
    name: str
    en: str
    bg: str
    unit: str
    group: Group
    region: Region
    origin: Origin = "measured"
    note_en: str = ""
    note_bg: str = ""


_GRADE_EN = "grade"
_SENTINEL_EN = "-1 means the scanner did not compute it. The deployed model reads -1 as a number."
_SENTINEL_BG = "-1 означава, че скенерът не го е изчислил. Моделът чете -1 като число."

_ENTRIES: list[FeatureInfo] = [
    # Body composition (shares of body weight)
    FeatureInfo("weight", "Weight", "Тегло", "kg", "composition", "whole"),
    FeatureInfo("bmi", "Body mass index", "Индекс на телесна маса", "kg/m²", "composition", "whole",
                note_en="Always weight / height squared.", note_bg="Винаги тегло / височина на квадрат."),
    FeatureInfo("fat", "Body fat", "Телесни мазнини", "%", "composition", "whole"),
    FeatureInfo("subFat", "Subcutaneous fat", "Подкожни мазнини", "%", "composition", "whole"),
    FeatureInfo("inFat", "Visceral fat level", "Висцерални мазнини (ниво)", "", "composition", "waist"),
    FeatureInfo("muscle", "Muscle", "Мускулна маса", "%", "composition", "whole"),
    FeatureInfo("water", "Body water", "Телесна вода", "%", "composition", "whole"),
    FeatureInfo("protein", "Protein", "Протеини", "%", "composition", "whole"),
    FeatureInfo("bone", "Bone", "Костна маса", "%", "composition", "whole"),
    FeatureInfo("bodyShape", "Body shape class", "Форма на тялото (клас)", "", "composition", "whole"),
    FeatureInfo("bodyShapeRisk", "Body shape risk", "Риск от формата на тялото", _GRADE_EN, "composition", "whole"),
    # Segmental fat
    FeatureInfo("fatTrunk", "Trunk fat", "Мазнини, торс", "kg", "segmental_fat", "trunk"),
    FeatureInfo("fatLeftArm", "Left arm fat", "Мазнини, лява ръка", "kg", "segmental_fat", "left_arm"),
    FeatureInfo("fatRightArm", "Right arm fat", "Мазнини, дясна ръка", "kg", "segmental_fat", "right_arm"),
    FeatureInfo("fatLeftLeg", "Left leg fat", "Мазнини, ляв крак", "kg", "segmental_fat", "left_leg"),
    FeatureInfo("fatRightLeg", "Right leg fat", "Мазнини, десен крак", "kg", "segmental_fat", "right_leg"),
    # Segmental muscle
    FeatureInfo("muscleTrunk", "Trunk muscle", "Мускули, торс", "kg", "segmental_muscle", "trunk"),
    FeatureInfo("muscleLeftArm", "Left arm muscle", "Мускули, лява ръка", "kg", "segmental_muscle", "left_arm"),
    FeatureInfo("muscleRightArm", "Right arm muscle", "Мускули, дясна ръка", "kg", "segmental_muscle", "right_arm"),
    FeatureInfo("muscleLeftLeg", "Left leg muscle", "Мускули, ляв крак", "kg", "segmental_muscle", "left_leg"),
    FeatureInfo("muscleRightLeg", "Right leg muscle", "Мускули, десен крак", "kg", "segmental_muscle", "right_leg"),
    # Dimensions
    FeatureInfo("height", "Height", "Височина", "cm", "dimensions", "whole"),
    FeatureInfo("waist", "Waist circumference", "Обиколка на талията", "cm", "dimensions", "waist"),
    FeatureInfo("hips", "Hip circumference", "Обиколка на ханша", "cm", "dimensions", "hips"),
    FeatureInfo("wc", "Waist-to-hip ratio", "Съотношение талия/ханш", "", "dimensions", "waist",
                note_en="Always waist / hips. Not a circumference.", note_bg="Винаги талия / ханш. Не е обиколка."),
    FeatureInfo("upperBody", "Upper body length", "Дължина на горната част на тялото", "cm", "dimensions", "trunk"),
    FeatureInfo("lowerBody", "Lower body length", "Дължина на долната част на тялото", "cm", "dimensions", "legs"),
    FeatureInfo("shoulderWidth", "Shoulder width", "Ширина на раменете", "cm", "dimensions", "shoulders"),
    FeatureInfo("armDim", "Arm circumference", "Обиколка на ръката", "cm", "dimensions", "arms"),
    FeatureInfo("armSpan", "Arm span", "Размах на ръцете", "cm", "dimensions", "arms"),
    FeatureInfo("thighDim", "Thigh circumference", "Обиколка на бедрото", "cm", "dimensions", "legs"),
    FeatureInfo("thigh", "Thigh length", "Дължина на бедрото", "cm", "dimensions", "legs"),
    FeatureInfo("shank", "Lower leg length", "Дължина на подбедрицата", "cm", "dimensions", "legs"),
    FeatureInfo("footLength", "Foot length", "Дължина на стъпалото", "cm", "dimensions", "legs"),
    FeatureInfo("head", "Head measurement", "Размер на главата", "cm", "dimensions", "head"),
    FeatureInfo("occipitalSpace", "Occiput distance", "Разстояние до тила", "cm", "dimensions", "head"),
    # Bioimpedance
    *[
        FeatureInfo(f"r{freq}{part}", f"{en} impedance, {freq} kHz", f"Импеданс {freq} kHz, {bg}", "Ω", "bioimpedance", region)
        for freq in (20, 100)
        for part, en, bg, region in (
            ("LeftArm", "Left arm", "лява ръка", "left_arm"),
            ("RightArm", "Right arm", "дясна ръка", "right_arm"),
            ("LeftLeg", "Left leg", "ляв крак", "left_leg"),
            ("RightLeg", "Right leg", "десен крак", "right_leg"),
            ("Trunk", "Trunk", "торс", "trunk"),
        )
    ],
    # Posture
    FeatureInfo("postureRisk", "Overall posture risk", "Риск за стойката", _GRADE_EN, "posture", "trunk"),
    FeatureInfo("spineRisk", "Spine alignment risk", "Риск за гръбначния стълб", _GRADE_EN, "posture", "trunk"),
    FeatureInfo("humpbackRisk", "Rounded upper back, front view", "Риск от гърбица, преден изглед", _GRADE_EN, "posture", "shoulders"),
    FeatureInfo("side_hunchback_risk", "Rounded upper back, side view", "Риск от гърбица, страничен изглед", _GRADE_EN, "posture", "shoulders"),
    FeatureInfo("shoulderRisk", "Shoulder alignment risk", "Риск за раменете", _GRADE_EN, "posture", "shoulders"),
    FeatureInfo("headRisk", "Head posture risk", "Риск за стойката на главата", _GRADE_EN, "posture", "head"),
    FeatureInfo("frontHeadRisk", "Forward head posture", "Риск за позиция на главата", _GRADE_EN, "posture", "head"),
    FeatureInfo("pelvisRisk", "Pelvis alignment risk", "Риск за таза", _GRADE_EN, "posture", "hips"),
    FeatureInfo("kneeRisk", "Knee alignment risk", "Риск за коленете", _GRADE_EN, "posture", "legs"),
    FeatureInfo("front_shoulder_angle", "Shoulder tilt, front view", "Наклон на раменете, преден изглед", "°", "posture", "shoulders"),
    FeatureInfo("front_left_leg_angle", "Left leg angle, front view", "Ъгъл на левия крак, преден изглед", "°", "posture", "left_leg"),
    FeatureInfo("front_right_leg_angle", "Right leg angle, front view", "Ъгъл на десния крак, преден изглед", "°", "posture", "right_leg"),
    FeatureInfo("side_left_leg_angle", "Left leg angle, side view", "Ъгъл на левия крак, страничен изглед", "°", "posture", "left_leg"),
    FeatureInfo("side_right_leg_angle", "Right leg angle, side view", "Ъгъл на десния крак, страничен изглед", "°", "posture", "right_leg"),
    # Fitness tests
    FeatureInfo("agility", "Agility test time", "Пъргавина (време)", "ms", "fitness", "whole"),
    FeatureInfo("balance", "Balance grade", "Баланс (оценка)", _GRADE_EN, "fitness", "whole"),
    FeatureInfo("balanceAngle", "Balance angle", "Ъгъл на баланс", "°", "fitness", "whole"),
    FeatureInfo("vitalCapacity", "Vital capacity", "Витален капацитет", "ml", "fitness", "trunk"),
    FeatureInfo("heartFun", "Heart function grade", "Сърдечна функция (оценка)", _GRADE_EN, "fitness", "trunk"),
    FeatureInfo("sportLevel", "Sport level", "Спортно ниво", "", "fitness", "whole", note_en=_SENTINEL_EN, note_bg=_SENTINEL_BG),
    FeatureInfo("sportSafeRisk", "Exercise safety risk", "Риск при спортуване", _GRADE_EN, "fitness", "whole", note_en=_SENTINEL_EN, note_bg=_SENTINEL_BG),
    # Vitals, recorded for fewer than one scan in eight
    FeatureInfo("bloodOxygen", "Blood oxygen", "Кислород в кръвта", "%", "vitals", "whole",
                note_en="0 means not measured.", note_bg="0 означава, че не е измерено."),
    FeatureInfo("bloodMaxPressure", "Systolic blood pressure", "Систолно кръвно налягане", "mmHg", "vitals", "whole"),
    FeatureInfo("bloodMinPressure", "Diastolic blood pressure", "Диастолно кръвно налягане", "mmHg", "vitals", "whole"),
    FeatureInfo("restingHeartRate", "Resting heart rate", "Пулс в покой", "bpm", "vitals", "trunk"),
    FeatureInfo("leftVision", "Left eye vision", "Зрение, ляво око", "", "vitals", "head"),
    FeatureInfo("rightVision", "Right eye vision", "Зрение, дясно око", "", "vitals", "head"),
    # Targets Anovator computes from the other measurements
    FeatureInfo("aerobicGoal", "Aerobic exercise target", "Аеробна цел", "kcal", "anovator_targets", "whole", "anovator_computed"),
    FeatureInfo("anaGoal", "Anaerobic exercise target", "Анаеробна цел", "kcal", "anovator_targets", "whole", "anovator_computed"),
    FeatureInfo("enduGoal", "Endurance exercise target", "Цел за издръжливост", "kcal", "anovator_targets", "whole", "anovator_computed"),
    FeatureInfo("sportGoal", "Total exercise target", "Спортна цел", "kcal", "anovator_targets", "whole", "anovator_computed"),
    FeatureInfo("weightControl", "Weight adjustment target", "Контрол на теглото", "kg", "anovator_targets", "whole", "anovator_computed"),
    FeatureInfo("fatControl", "Fat adjustment target", "Контрол на мазнините", "kg", "anovator_targets", "whole", "anovator_computed"),
    FeatureInfo("muscleControl", "Muscle adjustment target", "Контрол на мускулите", "kg", "anovator_targets", "whole", "anovator_computed"),
    FeatureInfo("perfectWeight", "Target weight", "Идеално тегло", "kg", "anovator_targets", "whole", "anovator_computed"),
    FeatureInfo("bmr", "Basal metabolic rate", "Базален метаболизъм", "kcal", "anovator_targets", "whole", "anovator_computed"),
    FeatureInfo("caloriesInput", "Recommended calorie intake", "Препоръчителен прием на калории", "kcal", "anovator_targets", "whole", "anovator_computed"),
    # Engineered in the thesis pipeline
    FeatureInfo("muscle_fat_ratio", "Muscle-to-fat ratio", "Съотношение мускули/мазнини", "", "engineered", "whole", "engineered"),
    FeatureInfo("upper_lower_muscle_ratio", "Upper-to-lower body length ratio", "Съотношение горна/долна част на тялото", "", "engineered", "whole", "engineered",
                note_en="Named a muscle ratio in the model artifact. It divides two segment lengths.",
                note_bg="В модела е наречено мускулно съотношение. Дели две дължини на сегменти."),
    FeatureInfo("trunk_limb_fat_ratio", "Trunk-to-limb fat ratio", "Съотношение мазнини торс/крайници", "", "engineered", "trunk", "engineered"),
    FeatureInfo("aggregated_postural_index", "Composite posture risk", "Обобщен риск за стойката", "", "engineered", "trunk", "engineered"),
    FeatureInfo("sex_encoded", "Sex", "Пол", "", "engineered", "whole", "engineered"),
]

CATALOG: dict[str, FeatureInfo] = {entry.name: entry for entry in _ENTRIES}

if len(CATALOG) != len(_ENTRIES):
    raise RuntimeError("duplicate feature name in catalog")


def feature_info(name: str) -> FeatureInfo:
    """Catalog entry for a feature. Unknown names get a neutral entry so a new
    model feature shows up under its raw name instead of breaking the API."""
    return CATALOG.get(name) or FeatureInfo(name, name, name, "", "composition", "whole")
