"""English display labels from the original Streamlit application.

Kept unchanged because the parity tests compare them with the original. The
API serves core.catalog instead, which covers every model feature in English
and Bulgarian and corrects the units this table gets wrong.
"""

FEATURE_LABELS = {
    # Body composition
    "fat":                      "Total fat mass (kg)",
    "muscle":                   "Total muscle mass (kg)",
    "upperBody":                "Upper body muscle (kg)",
    "lowerBody":                "Lower body muscle (kg)",
    "fatTrunk":                 "Trunk fat mass (kg)",
    "fatLeftArm":               "Left arm fat (kg)",
    "fatRightArm":              "Right arm fat (kg)",
    "fatLeftLeg":               "Left leg fat (kg)",
    "fatRightLeg":              "Right leg fat (kg)",
    "bmi":                      "BMI",
    "weight":                   "Body weight (kg)",
    "height":                   "Height (cm)",
    "wc":                       "Waist-to-hip ratio",  # NOTE: stored range is 0.7-1.1, not cm -- this is WHR, mislabeled as circumference until this fix
    "bodyFat":                  "Body fat %",
    "trunkFat":                 "Trunk fat %",
    "muscleMass":               "Muscle mass",
    "visceralFat":              "Visceral fat level",
    "boneMass":                 "Bone mass (kg)",
    "metabolicAge":             "Metabolic age",
    # Bioimpedance — R20
    "r20LeftLeg":               "Left leg resistance R20 (Ω)",
    "r20RightLeg":              "Right leg resistance R20 (Ω)",
    "r20LeftArm":               "Left arm resistance R20 (Ω)",
    "r20RightArm":              "Right arm resistance R20 (Ω)",
    "r20Trunk":                 "Trunk resistance R20 (Ω)",
    # Bioimpedance — R100
    "r100LeftLeg":              "Left leg resistance R100 (Ω)",
    "r100RightLeg":             "Right leg resistance R100 (Ω)",
    "r100LeftArm":              "Left arm resistance R100 (Ω)",
    "r100RightArm":             "Right arm resistance R100 (Ω)",
    "r100Trunk":                "Trunk resistance R100 (Ω)",
    "phaseAngle":               "Bioimpedance phase angle (°)",
    # Postural risk scores
    "humpbackRisk":             "Humpback risk score",
    "spineRisk":                "Spine alignment risk",
    "pelvisRisk":               "Pelvis alignment risk",
    "postureRisk":              "Overall posture risk",
    "kneeRisk":                 "Knee alignment risk",
    "frontHeadRisk":            "Forward head posture risk",
    # Derived / engineered features
    "sex_encoded":              "Sex (F=0, M=1)",
    "muscle_fat_ratio":         "Muscle-to-fat ratio",
    "upper_lower_muscle_ratio": "Upper/lower muscle ratio",
    "trunk_limb_fat_ratio":     "Trunk-to-limb fat ratio",
    "aggregated_postural_index":"Composite postural risk",
    # Other numeric inputs
    "age":                      "Chronological age (years)",
    "aerobicGoal":              "Aerobic fitness goal",
    "sportSafeRisk":            "Sport safety risk",
    "sportLevel":               "Sport activity level",
    "sportSafeRisk_missing":    "Sport safety risk not computed (indicator)",
    "sportLevel_missing":       "Sport activity level not computed (indicator)",
    "leftVision":               "Left eye vision",
    "rightVision":              "Right eye vision",
    "bloodMaxPressure":         "Systolic blood pressure",
    "bloodMinPressure":         "Diastolic blood pressure",
    "restingHeartRate":         "Resting heart rate (bpm)",
    "weightControl":            "Weight control score",
    "fatControl":               "Fat control score",
    "agility":                  "Agility score",
    "inFat":                    "Internal fat level",
    "bodyShape":                "Body shape score",
    "hips":                     "Hip circumference (cm)",
}
