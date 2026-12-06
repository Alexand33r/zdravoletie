"""Request and response models. Field names are the public contract."""

from __future__ import annotations

import math
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from core.pdf_report import MAX_LABEL_CHARS

MAX_ABSOLUTE_VALUE = 1e6
# The longest model feature name has 25 characters.
MAX_FEATURE_NAME_CHARS = 64
Sex = Literal["F", "M"]
Locale = Literal["en", "bg"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ── shared ────────────────────────────────────────────────────────────────────

class Localized(Strict):
    en: str
    bg: str


class Health(Strict):
    status: Literal["ok"]


class ErrorDetail(Strict):
    detail: str


# ── /meta ─────────────────────────────────────────────────────────────────────

class InputRange(Strict):
    min: float
    max: float
    step: float
    default: float
    integer: bool


class StudyRange(Strict):
    """Quantiles of the feature in the 158 study records."""

    p05: float
    median: float
    p95: float
    missing_rate: float


class FeatureMeta(Strict):
    name: str
    label: Localized
    unit: str
    group: str
    region: str
    origin: Literal["measured", "anovator_computed", "engineered"]
    note: Localized | None
    derived: bool = Field(description="Engineered from other inputs; cannot be sent to POST /predict.")
    required: bool = Field(description="POST /predict rejects a scan without it.")
    editable: bool = Field(description="A scenario may set it directly.")
    linked: list[str] = Field(description="Inputs a scenario updates together with this one.")
    range: InputRange | None
    study: StudyRange | None


CI_DESCRIPTION = (
    "95% confidence interval of the mean over the splits: the corrected resampled t of Nadeau and Bengio (2003), "
    "mean +- t(0.975, J - 1) * std * sqrt(1 / J + rho), with rho the mean ratio of test to training scans per split. "
    "It allows for the overlap between the splits' training parts."
)


class MetricSummary(Strict):
    """Mean over the cross-validation splits, its standard deviation (ddof 1) and a corrected 95% interval."""

    mean: float
    std: float
    ci_lower: float = Field(description=CI_DESCRIPTION)
    ci_upper: float = Field(description=CI_DESCRIPTION)


class HeldOutBaseline(Strict):
    """The deployed model against the average for everyone: the mean age gap of each training fold, given to every test scan."""

    mae: MetricSummary = Field(description="MAE of the average for everyone over the same splits.")
    rmse: MetricSummary = Field(description="RMSE of the average for everyone over the same splits.")
    r2_vs_baseline: MetricSummary = Field(
        description="R2 of the deployed model measured against the average for everyone instead of each test fold's own mean."
    )
    splits: int
    splits_better_mae: int = Field(description="Splits on which the deployed model's MAE is below the baseline's.")
    splits_better_rmse: int
    unidentified_test_splits: int = Field(description="Splits whose test part is the group of scans without a client code.")


class HeldOut(Strict):
    """Grouped cross-validation of the deployed model on the study records."""

    mae: MetricSummary
    rmse: MetricSummary
    r2: MetricSummary = Field(description="R2 against each test fold's own mean, which uses the test labels.")
    n_splits: int
    test_size: float
    grouping: str
    baseline: HeldOutBaseline


class ModelMeta(Strict):
    name: str
    n_estimators: int | None
    n_features: int
    target: str
    base_value: float = Field(description="Mean model output over the training data; where every SHAP sum starts.")
    scikit_learn_version: str
    artifact_sha256: str
    sentinel_fix: bool


class StudyMeta(Strict):
    n_scans: int
    n_groups: int | None
    n_rows_without_client_id: int | None


class DatasetMeta(Strict):
    kind: Literal["synthetic_demo", "private"]
    n_scans: int
    n_clients: int
    in_training_set: bool = Field(description="True when the served scans are the ones the model was trained on.")


class FormGroup(Strict):
    key: str
    fields: list[str]


class IntervalLevel(Strict):
    """Coverage of the interval method on clients the calibration never saw, at one nominal level."""

    nominal: float
    half_width: float = Field(description="Years added to and taken from the estimate.")
    coverage: float = Field(description="Share of scans of unseen clients inside their interval, all scans.")
    coverage_low: float = Field(description="95% interval of coverage, bootstrap over clients.")
    coverage_high: float
    coverage_coded_clients: float = Field(description="Coverage on the scans of clients with a client code: the conservative figure.")
    coverage_coded_clients_low: float
    coverage_coded_clients_high: float
    coverage_fold_min: float = Field(description="Lowest coverage of a single outer fold of about 16 scans.")
    coverage_fold_max: float
    mean_width: float


class IntervalsMeta(Strict):
    """How the prediction intervals were calibrated, and how well they cover."""

    method: str
    served_level: float
    levels: list[IntervalLevel]
    average_for_everyone_width: float = Field(description="Mean width at the served level of a range built the same way around the average age gap, without the model.")
    n_scans: int
    n_coded_clients: int
    n_coded_scans: int
    n_unidentified_scans: int


class Meta(Strict):
    api_version: str
    git_sha: str
    model: ModelMeta
    heldout: HeldOut
    intervals: IntervalsMeta
    study: StudyMeta
    dataset: DatasetMeta
    features: list[FeatureMeta]
    required: list[str]
    form: list[FormGroup]
    scenario_controls: list[str]


# ── predictions ───────────────────────────────────────────────────────────────

class Attribution(Strict):
    feature: str
    value: float = Field(description="Model input after imputation, in the feature's own unit.")
    shap: float = Field(description="Contribution to the predicted age gap, in years.")
    imputed: bool


class PredictionInterval(Strict):
    level: float = Field(description="Nominal level; the measured coverage is in GET /meta under intervals.")
    age_gap_low: float
    age_gap_high: float
    body_age_low: float | None = Field(description="age + age_gap_low when age was supplied.")
    body_age_high: float | None


class Prediction(Strict):
    age_gap: float = Field(description="Predicted bodyAge minus chronological age, in years.")
    body_age: float | None = Field(description="age + age_gap when age was supplied.")
    base_value: float
    percentile: float = Field(description="Share of the reference population with a lower age gap, 0 to 100.")
    tree_p10: float | None = Field(description="10th percentile of the forest's per-tree outputs. Not a prediction interval.")
    tree_p90: float | None
    interval: PredictionInterval = Field(description="Conformal prediction interval at the served level, calibrated on unseen clients.")
    attributions: list[Attribution]
    imputed: list[str]


class RangeWarning(Strict):
    feature: str
    value: float
    study_p01: float
    study_p99: float


FeatureName = Annotated[str, Field(min_length=1, max_length=MAX_FEATURE_NAME_CHARS)]
FeatureValues = Annotated[dict[FeatureName, float | None], Field(max_length=200)]


def require_bounded(values: dict[str, float | None]) -> None:
    """Reject NaN, Infinity and magnitudes no measurement can have. Unbounded
    values overflow the model's 32-bit inputs further down."""
    for name, value in values.items():
        if value is None:
            continue
        if not math.isfinite(value) or abs(value) > MAX_ABSOLUTE_VALUE:
            raise ValueError(f"{name} must be a finite number below {MAX_ABSOLUTE_VALUE:g} in magnitude")


class ScanInput(Strict):
    sex: Sex
    age: Annotated[float, Field(ge=0, le=120)] | None = None
    features: FeatureValues

    @field_validator("features")
    @classmethod
    def finite_values(cls, values: dict[str, float | None]) -> dict[str, float | None]:
        require_bounded(values)
        return values


class PredictResponse(Strict):
    prediction: Prediction
    completed: list[str] = Field(description="Identities filled in from other inputs (bmi, wc).")
    warnings: list[RangeWarning]


class ScenarioRequest(ScanInput):
    changes: Annotated[dict[FeatureName, float], Field(min_length=1, max_length=50)]

    @field_validator("changes")
    @classmethod
    def finite_changes(cls, values: dict[str, float]) -> dict[str, float]:
        require_bounded(dict(values))
        return values


class ScenarioResponse(Strict):
    baseline: Prediction
    scenario: Prediction
    delta: float = Field(description="scenario.age_gap minus baseline.age_gap.")
    applied: dict[str, float] = Field(description="Every input that differs from the baseline, including linked ones.")
    warnings: list[RangeWarning]


class PdfRequest(ScanInput):
    label: Annotated[str, Field(min_length=1, max_length=MAX_LABEL_CHARS)] = "Scan"
    locale: Locale = Field(default="en", description="Language of the report.")
    scanned_on: date | None = Field(default=None, description="Scan date to print, when known.")


class ColumnCheckRequest(Strict):
    columns: Annotated[list[Annotated[str, Field(max_length=120)]], Field(max_length=500)]


class ColumnCheck(Strict):
    ok: bool
    missing_required: list[str]
    imputed: list[str]
    recognised: list[str]
    ignored: list[str]


# ── population and clients ────────────────────────────────────────────────────

class Summary(Strict):
    count: int
    mean: float
    std: float
    min: float
    p25: float
    median: float
    p75: float
    max: float


class HistogramBin(Strict):
    x0: float
    x1: float
    count: int


class PopulationPoint(Strict):
    scan_id: str
    client_id: str
    age: float | None
    sex: Sex | None
    predicted_gap: float
    reported_gap: float | None = Field(description="Anovator's own age gap. Null for synthetic scans.")


class Importance(Strict):
    feature: str
    mean_abs_shap: float


class Population(Strict):
    dataset: DatasetMeta
    summary: Summary
    histogram: list[HistogramBin]
    points: list[PopulationPoint]
    global_importance: list[Importance] = Field(description="Mean |SHAP| per feature over the study records.")


class FeatureColumn(Strict):
    feature: str
    scan_ids: list[str]
    values: list[float | None]


class ClientSummary(Strict):
    client_id: str
    number: int = Field(description="Display ordinal. Carries no information about the person.")
    sex: Sex | None
    age: float | None
    n_scans: int
    first_scan: date | None
    last_scan: date | None
    latest_gap: float
    change: float | None = Field(description="Latest minus first predicted gap, when there is more than one scan.")
    history: list[float] = Field(description="Predicted gap of every scan, oldest first.")


class Scan(Strict):
    scan_id: str
    scanned_on: date | None
    age: float | None
    sex: Sex | None
    features: dict[str, float | None]
    reported_gap: float | None
    prediction: Prediction


class ClientDetail(Strict):
    client_id: str
    number: int
    scans: list[Scan]


# ── experiments ───────────────────────────────────────────────────────────────

class ExperimentSummaryRow(Strict):
    metric: Literal["MAE", "RMSE", "R2"]
    mean: float
    std: float
    ci_lower: float = Field(description=CI_DESCRIPTION)
    ci_upper: float = Field(description=CI_DESCRIPTION)
    model: str | None = None
    regime: str | None = None
    group: str | None = None
    n_features: int | None = None


class ExperimentScoreRow(Strict):
    split: int
    mae: float
    rmse: float
    r2: float
    n_test: int
    model: str | None = None
    group: str | None = None


class SignificanceRow(Strict):
    """One pairwise comparison: the corrected resampled paired t-test (Nadeau and Bengio 2003) on the per-split differences."""

    metric: str
    a: str
    b: str
    statistic: float = Field(description="Corrected paired t: mean(d) / (std(d) * sqrt(1 / J + rho)), J - 1 degrees of freedom.")
    p_raw: float = Field(description="Two-sided p-value of the corrected paired t-test.")
    p_adjusted: float = Field(description="p_raw times the number of comparisons in its family (Bonferroni), capped at 1.")
    significant: bool = Field(description="Bonferroni-adjusted p-value of the corrected test below alpha")
    significant_in_thesis: bool = Field(description="Flag written by the experiment script (Wilcoxon), which corrected twice")
    thesis_statistic: float = Field(description="Wilcoxon signed-rank statistic the thesis reported, for reference.")
    thesis_p_adjusted: float = Field(description="Bonferroni-adjusted Wilcoxon p-value the thesis reported, for reference.")
    model: str | None = None


class BaselineScoreRow(Strict):
    split: int
    unidentified_test: bool = Field(description="The test part is the group of scans without a client code.")
    n_test: int
    mae: float
    rmse: float
    r2: float = Field(description="Against the test fold's own mean; at most zero for a single guess.")


class BaselineSummaryRow(Strict):
    metric: Literal["MAE", "RMSE", "R2"]
    mean: float
    std: float
    ci_lower: float = Field(description=CI_DESCRIPTION)
    ci_upper: float = Field(description=CI_DESCRIPTION)


class BaselineComparisonRow(Strict):
    model: str
    splits: int
    splits_better_mae: int
    splits_better_rmse: int
    r2_vs_baseline: MetricSummary = Field(
        description="1 - SSE(model) / SSE(baseline) per split, summarised over the splits with the corrected interval."
    )


class ExperimentBaseline(Strict):
    """The average for everyone: each training fold's mean age gap, given to every scan of its test fold."""

    scores: list[BaselineScoreRow]
    summary: list[BaselineSummaryRow]
    comparison: list[BaselineComparisonRow]


class Experiment(Strict):
    summary: list[ExperimentSummaryRow]
    scores: list[ExperimentScoreRow] = []
    significance: list[SignificanceRow]
    baseline: ExperimentBaseline | None = Field(
        default=None, description="Experiment 1 only: the average for everyone, measured on the same splits."
    )


class Experiments(Strict):
    model_comparison: Experiment
    synthetic_ablation: Experiment
    feature_ablation: Experiment
    deployed_model: str
    n_splits: int
    test_size: float
    alpha: float = Field(description="Family-wise error rate the adjusted p-values are compared with")


# ── staff ─────────────────────────────────────────────────────────────────────

class StaffLogin(Strict):
    password: Annotated[str, Field(min_length=1, max_length=200)]


class StaffSession(Strict):
    enabled: bool = Field(description="False when no staff password is configured on this server.")
    signed_in: bool


class LinkRequest(Strict):
    link: Annotated[str, Field(min_length=6, max_length=300, description="An Anovator report link, or the scan id on its own.")]


class LinkedScanResponse(Strict):
    scan: Scan = Field(description="Model inputs, sex, age and scan date. reported_gap is Anovator's bodyAge minus age.")
    reported_body_age: float | None = Field(description="The bodyAge Anovator printed for this scan.")
    may_be_in_training: bool = Field(
        description="True when the scan is not dated after the last scan the model was trained on, so it may be one of them."
    )
    completed: list[str]
    warnings: list[RangeWarning]
