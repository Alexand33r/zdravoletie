"""HTTP routes.

`public` serves aggregates and metadata. `records` serves row-level scans and
runs the model. Staff authentication, when it is added, attaches to the
`records` router as a dependency; nothing else has to move.
"""

from __future__ import annotations

import math
from typing import Annotated, Any

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from api.engine import Engine, StoredScan
from api.meta import REQUIRED_INPUTS, build_meta, dataset_meta
from api.ratelimit import RateLimiter, client_key
from api.schemas import (
    MAX_ABSOLUTE_VALUE,
    Attribution,
    ClientDetail,
    ClientSummary,
    ColumnCheck,
    ColumnCheckRequest,
    Experiment,
    Experiments,
    FeatureColumn,
    Health,
    HistogramBin,
    Importance,
    Meta,
    PdfRequest,
    Population,
    PopulationPoint,
    Prediction,
    PredictionInterval,
    PredictResponse,
    RangeWarning,
    Scan,
    ScanInput,
    ScenarioRequest,
    ScenarioResponse,
    Summary,
)
from core import simulation, study
from core.features import DERIVED_FEATURES
from core.intervals import interval_around
from core.scan import Explanation, frame_from_values

CACHE_HEADER = "public, max-age=300"
UNPROCESSABLE = 422
# What a scan must carry, as published by GET /meta and enforced by POST /predict.
REQUIRED_COLUMNS: tuple[str, ...] = ("sex", *REQUIRED_INPUTS)
# Answers shared by the endpoints that run the model.
MODEL_RESPONSES: dict[int | str, dict[str, Any]] = {
    429: {"description": "Too many requests from this address. Retry-After says when to try again."},
    503: {"description": "The model is busy. Retry-After says when to try again."},
}


def get_engine(request: Request) -> Engine:
    return request.app.state.engine


def cached(response: Response) -> None:
    response.headers["Cache-Control"] = CACHE_HEADER


def _count_request(request: Request, limiter: RateLimiter) -> None:
    limiter.check(client_key(request, trust_fly_client_ip=request.app.state.settings.trust_fly_client_ip))


# Both run on the event loop, not in the worker pool, so a client over its
# limit is turned away even while every worker thread is busy.
async def rate_limited(request: Request) -> None:
    _count_request(request, request.app.state.rate_limiter)


async def pdf_rate_limited(request: Request) -> None:
    _count_request(request, request.app.state.pdf_rate_limiter)


EngineDep = Annotated[Engine, Depends(get_engine)]

public = APIRouter(tags=["public"])
records = APIRouter(tags=["records"])


# ── helpers ───────────────────────────────────────────────────────────────────

def unprocessable(message: str) -> HTTPException:
    return HTTPException(status_code=UNPROCESSABLE, detail=message)


def to_interval(engine: Engine, gap: float, age: float | None) -> PredictionInterval:
    calibration = engine.calibration
    interval = interval_around(gap, calibration.half_width, calibration.level)
    return PredictionInterval(
        level=interval.level,
        age_gap_low=interval.low,
        age_gap_high=interval.high,
        body_age_low=None if age is None else age + interval.low,
        body_age_high=None if age is None else age + interval.high,
    )


def to_prediction(engine: Engine, explanation: Explanation, age: float | None) -> Prediction:
    imputed = set(explanation.imputed)
    return Prediction(
        age_gap=explanation.gap,
        body_age=None if age is None else age + explanation.gap,
        base_value=explanation.base_value,
        percentile=engine.percentile(explanation.gap),
        tree_p10=explanation.tree_p10,
        tree_p90=explanation.tree_p90,
        interval=to_interval(engine, explanation.gap, age),
        attributions=[
            Attribution(feature=name, value=float(value), shap=float(contribution), imputed=name in imputed)
            for name, value, contribution in zip(engine.features, explanation.inputs, explanation.shap_values, strict=True)
        ],
        imputed=explanation.imputed,
    )


def frame_from_request(engine: Engine, payload: ScanInput) -> tuple[pd.DataFrame, list[str]]:
    derived = sorted(name for name in payload.features if name in DERIVED_FEATURES)
    if derived:
        raise unprocessable(f"Engineered features are computed by the service and cannot be sent: {', '.join(derived)}")
    unknown = sorted(name for name in payload.features if name not in engine.raw_features)
    if unknown:
        raise unprocessable(f"Unknown features: {', '.join(unknown)}")
    missing = [name for name in REQUIRED_INPUTS if payload.features.get(name) is None]
    if missing:
        raise unprocessable(f"Missing required inputs: {', '.join(missing)}")
    frame, completed = simulation.complete_identities(frame_from_values(payload.features, payload.sex, engine.features))
    reject_out_of_range(engine, frame)
    return frame, completed


def reject_out_of_range(engine: Engine, frame: pd.DataFrame) -> None:
    """422 when a value the service derived left the range a request may carry.

    Requests are bounded on the way in, but bmi, wc and the inputs a scenario
    scales are computed here: a tiny height or a near-zero baseline produces
    values that overflow the model's 32-bit inputs.
    """
    for name in engine.raw_features:
        value = float(frame[name].iloc[0])
        if math.isnan(value):
            continue
        if math.isinf(value) or abs(value) > MAX_ABSOLUTE_VALUE:
            raise unprocessable(
                f"{name} would be {value:g}, beyond the {MAX_ABSOLUTE_VALUE:g} the model accepts. "
                "Check the inputs it is computed from."
            )


def range_warnings(engine: Engine, frame: pd.DataFrame) -> list[RangeWarning]:
    statistics = study.feature_statistics()["features"]
    warnings: list[RangeWarning] = []
    for name in engine.raw_features:
        value = float(frame[name].iloc[0])
        stats = statistics.get(name)
        if not np.isfinite(value) or not stats or "p01" not in stats:
            continue
        if value < stats["p01"] or value > stats["p99"]:
            warnings.append(RangeWarning(feature=name, value=value, study_p01=stats["p01"], study_p99=stats["p99"]))
    return warnings


def scan_features(engine: Engine, scan: StoredScan) -> dict[str, float | None]:
    values: dict[str, float | None] = {}
    for name in engine.raw_features:
        number = pd.to_numeric(scan.frame[name].iloc[0], errors="coerce") if name in scan.frame.columns else np.nan
        values[name] = None if pd.isna(number) else float(number)
    return values


def summarise(gaps: np.ndarray) -> Summary:
    return Summary(
        count=len(gaps), mean=float(gaps.mean()), std=float(gaps.std()), min=float(gaps.min()),
        p25=float(np.percentile(gaps, 25)), median=float(np.median(gaps)),
        p75=float(np.percentile(gaps, 75)), max=float(gaps.max()),
    )


# ── public ────────────────────────────────────────────────────────────────────

# A coroutine, so it is answered on the event loop and stays responsive when
# every worker thread is occupied by model requests.
@public.get("/healthz", response_model=Health, summary="Liveness check")
async def healthz() -> Health:
    return Health(status="ok")


@public.get("/meta", response_model=Meta, summary="Model, accuracy, feature catalog and input ranges")
def meta(request: Request, engine: EngineDep, response: Response) -> Meta:
    cached(response)
    return build_meta(engine, request.app.state.settings.git_sha)


@public.get("/population", response_model=Population, summary="Age-gap distribution and global feature importance")
def population(engine: EngineDep, response: Response) -> Population:
    cached(response)
    counts, edges = engine.histogram()
    return Population(
        dataset=dataset_meta(engine),
        summary=summarise(engine.reference_gaps),
        histogram=[
            HistogramBin(x0=float(edges[i]), x1=float(edges[i + 1]), count=int(counts[i])) for i in range(len(counts))
        ],
        points=[
            PopulationPoint(
                scan_id=scan.scan_id, client_id=scan.client_id, age=scan.age, sex=scan.sex,
                predicted_gap=scan.explanation.gap, reported_gap=scan.reported_gap,
            )
            for scan in engine.scans
        ],
        global_importance=[Importance(**row) for row in study.global_importance()["ranking"]],
    )


@public.get("/experiments", response_model=Experiments, summary="Results of the three thesis experiments")
def experiments(response: Response) -> Experiments:
    cached(response)
    data = study.experiments()
    return Experiments(
        model_comparison=Experiment(**data["model_comparison"]),
        synthetic_ablation=Experiment(**data["synthetic_ablation"]),
        feature_ablation=Experiment(**data["feature_ablation"]),
        deployed_model=study.DEPLOYED_MODEL_KEY,
        n_splits=study.N_CV_SPLITS,
        test_size=study.TEST_SIZE,
        alpha=study.ALPHA,
    )


# ── records ───────────────────────────────────────────────────────────────────

@records.get(
    "/population/features/{name}", response_model=FeatureColumn,
    summary="One model input for every scan, for colouring the population scatter",
    responses={404: {"description": "Not a model feature"}},
)
def population_feature(name: str, engine: EngineDep, response: Response) -> FeatureColumn:
    if name not in engine.features:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{name} is not a model feature")
    cached(response)
    return FeatureColumn(feature=name, scan_ids=[s.scan_id for s in engine.scans], values=engine.feature_values(name))


@records.get("/clients", response_model=list[ClientSummary], summary="Clients under opaque ids")
def clients(engine: EngineDep, response: Response) -> list[ClientSummary]:
    cached(response)
    result = []
    for client_id, scans in engine.by_client.items():
        first, last = scans[0], scans[-1]
        result.append(
            ClientSummary(
                client_id=client_id, number=engine.client_numbers[client_id], sex=last.sex, age=last.age,
                n_scans=len(scans), first_scan=first.scanned_on, last_scan=last.scanned_on,
                latest_gap=last.explanation.gap,
                change=None if len(scans) < 2 else last.explanation.gap - first.explanation.gap,
                history=[scan.explanation.gap for scan in scans],
            )
        )
    return sorted(result, key=lambda c: c.number)


@records.get(
    "/clients/{client_id}", response_model=ClientDetail, summary="Scan history with prediction and SHAP per scan",
    responses={404: {"description": "Unknown client id"}},
)
def client(client_id: str, engine: EngineDep, response: Response) -> ClientDetail:
    scans = engine.by_client.get(client_id)
    if scans is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown client id")
    cached(response)
    return ClientDetail(
        client_id=client_id,
        number=engine.client_numbers[client_id],
        scans=[
            Scan(
                scan_id=scan.scan_id, scanned_on=scan.scanned_on, age=scan.age, sex=scan.sex,
                features=scan_features(engine, scan), reported_gap=scan.reported_gap,
                prediction=to_prediction(engine, scan.explanation, scan.age),
            )
            for scan in scans
        ],
    )


@records.post(
    "/predict", response_model=PredictResponse, dependencies=[Depends(rate_limited)],
    summary="Predict the age gap for one scan and attribute it to the inputs", responses=MODEL_RESPONSES,
)
def predict(payload: ScanInput, engine: EngineDep) -> PredictResponse:
    frame, completed = frame_from_request(engine, payload)
    explanation = engine.explain(frame)
    return PredictResponse(
        prediction=to_prediction(engine, explanation, payload.age),
        completed=completed,
        warnings=range_warnings(engine, frame),
    )


@records.post(
    "/what-if", response_model=ScenarioResponse, dependencies=[Depends(rate_limited)],
    summary="Change some inputs of a scan, keep linked inputs consistent, and compare", responses=MODEL_RESPONSES,
)
def what_if(payload: ScenarioRequest, engine: EngineDep) -> ScenarioResponse:
    frame, _ = frame_from_request(engine, payload)
    try:
        changed, applied = simulation.apply_changes(frame, payload.changes, engine.features)
    except simulation.ScenarioError as error:
        raise unprocessable(str(error)) from error
    reject_out_of_range(engine, changed)
    baseline, scenario = engine.explain_all([frame, changed])
    return ScenarioResponse(
        baseline=to_prediction(engine, baseline, payload.age),
        scenario=to_prediction(engine, scenario, payload.age),
        delta=scenario.gap - baseline.gap,
        applied=applied,
        warnings=range_warnings(engine, changed),
    )


@records.post(
    "/export-pdf", dependencies=[Depends(pdf_rate_limited)], summary="One-page PDF report for a scan",
    response_class=Response, responses={200: {"content": {"application/pdf": {}}}, **MODEL_RESPONSES},
)
def export_pdf(payload: PdfRequest, engine: EngineDep) -> Response:
    frame, _ = frame_from_request(engine, payload)
    pdf = engine.render_pdf(
        frame, label=payload.label, locale=payload.locale, sex=payload.sex, age=payload.age,
        scanned_on=payload.scanned_on,
    )
    return Response(
        content=pdf, media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="zdravoletie_report.pdf"', "Cache-Control": "no-store"},
    )


@records.post("/uploads/check", response_model=ColumnCheck, summary="Check the columns of a scan table before predicting")
def check_columns(payload: ColumnCheckRequest, engine: EngineDep) -> ColumnCheck:
    columns = list(dict.fromkeys(payload.columns))
    present = set(columns)
    usable = set(engine.raw_features) | {"sex", "age"}
    # The same required set as GET /meta and POST /predict, so a table this
    # check accepts is one the model endpoints accept.
    missing_required = [name for name in REQUIRED_COLUMNS if name not in present]
    return ColumnCheck(
        ok=not missing_required,
        missing_required=missing_required,
        imputed=[name for name in engine.raw_features if name not in present and name not in REQUIRED_COLUMNS],
        recognised=[name for name in columns if name in usable],
        ignored=[name for name in columns if name not in usable],
    )
