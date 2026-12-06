"""Limits and refusals: oversized bodies, malformed numbers, overflow, a busy
model, rate limits, and the salt a private population needs."""

from __future__ import annotations

import asyncio
import inspect
import json
import threading
import tomllib
from collections.abc import Iterator
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from starlette.requests import Request

from api import routes, settings
from api.engine import EngineBusy
from api.errors import MAX_LOCATION_PART_CHARS, MAX_REPORTED_ERRORS
from api.limits import BodySizeLimitMiddleware
from api.main import create_app
from api.meta import REQUIRED_INPUTS
from api.ratelimit import OVERFLOW_KEY, RateLimiter, address_bucket, client_key
from api.schemas import MAX_ABSOLUTE_VALUE, MAX_FEATURE_NAME_CHARS
from core import paths
from tests.conftest import scan_payload

MODEL_ROUTES = ("/predict", "/what-if", "/export-pdf")
JSON = {"Content-Type": "application/json"}


@pytest.fixture(scope="module")
def first_scan(client) -> dict:
    summary = client.get("/clients").json()[0]
    return client.get(f"/clients/{summary['client_id']}").json()["scans"][0]


@pytest.fixture
def body(first_scan) -> dict:
    payload = scan_payload(first_scan)
    return {**payload, "features": dict(payload["features"])}


# ── request body size ─────────────────────────────────────────────────────────

def test_declared_body_above_the_limit_is_refused(client) -> None:
    oversized = b'{"sex":"F","features":{"' + b"a" * settings.MAX_BODY_BYTES + b'":1}}'
    for route in (*MODEL_ROUTES, "/uploads/check"):
        response = client.post(route, content=oversized, headers=JSON)
        assert response.status_code == 413, route
        assert str(settings.MAX_BODY_BYTES) in response.json()["detail"]
        # The refusal does not hand the body back.
        assert len(response.content) < 200


def test_streamed_body_without_a_length_is_cut_off(client) -> None:
    def chunks() -> Iterator[bytes]:
        yield b'{"columns":["'
        for _ in range(40):
            yield b"a" * 8192
        yield b'"]}'

    response = client.post("/uploads/check", content=chunks(), headers=JSON)
    assert "content-length" not in response.request.headers
    assert response.status_code == 413


def test_body_at_the_limit_still_reaches_the_application(client) -> None:
    padding = settings.MAX_BODY_BYTES - len(b'{"columns":[""]}')
    exact = b'{"columns":["' + b"a" * padding + b'"]}'
    assert len(exact) == settings.MAX_BODY_BYTES
    # Parsed and then rejected by the schema, which is the application's answer.
    assert client.post("/uploads/check", content=exact, headers=JSON).status_code == 422


def test_refusal_is_readable_across_origins(client) -> None:
    headers = {**JSON, "Origin": "http://localhost:3000"}
    response = client.post("/predict", content=b"x" * (settings.MAX_BODY_BYTES + 1), headers=headers)
    assert response.status_code == 413
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"


def run_middleware(chunks: list[bytes], max_bytes: int, declared: int | None = None) -> tuple[list[dict], list[bytes]]:
    """Drive the middleware with a body in `chunks`. Returns what was sent to
    the client and what the application managed to read."""
    read: list[bytes] = []
    sent: list[dict] = []
    pending = list(chunks)

    async def application(scope, receive, send) -> None:
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                raise ConnectionError("client went away")
            read.append(message.get("body", b""))
            if not message.get("more_body"):
                break
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    async def receive() -> dict:
        chunk = pending.pop(0)
        return {"type": "http.request", "body": chunk, "more_body": bool(pending)}

    async def send(message: dict) -> None:
        sent.append(message)

    headers = [] if declared is None else [(b"content-length", str(declared).encode())]
    scope = {"type": "http", "method": "POST", "path": "/", "headers": headers}
    asyncio.run(BodySizeLimitMiddleware(application, max_bytes)(scope, receive, send))
    return sent, read


def test_middleware_stops_reading_a_stream_at_the_limit() -> None:
    sent, read = run_middleware([b"a" * 60, b"b" * 60, b"c" * 60, b"d" * 60], max_bytes=100)
    assert [message["type"] for message in sent] == ["http.response.start", "http.response.body"]
    assert sent[0]["status"] == 413
    assert read == [b"a" * 60]


def test_middleware_refuses_a_declared_length_without_reading() -> None:
    sent, read = run_middleware([b"a" * 500], max_bytes=100, declared=500)
    assert sent[0]["status"] == 413 and read == []


def test_middleware_leaves_small_bodies_alone() -> None:
    sent, read = run_middleware([b"a" * 40, b"b" * 40], max_bytes=100, declared=80)
    assert sent[0]["status"] == 200 and b"".join(read) == b"a" * 40 + b"b" * 40


def test_feature_names_have_a_bounded_length(client, body) -> None:
    body["features"]["x" * (MAX_FEATURE_NAME_CHARS + 1)] = 1.0
    assert client.post("/predict", json=body).status_code == 422
    scenario = {**scan_payload({"sex": "F", "age": None, "features": {}}), "changes": {"y" * 500: 1.0}}
    assert client.post("/what-if", json=scenario).status_code == 422


# ── validation errors ─────────────────────────────────────────────────────────

NON_FINITE_BODIES = [
    ("/predict", '{"sex":"F","features":{"fat":NaN}}'),
    ("/predict", '{"sex":"F","features":{"fat":Infinity}}'),
    ("/predict", '{"sex":"F","features":{"waist":-Infinity}}'),
    ("/predict", '{"sex":"F","features":{"fat":1e400}}'),
    ("/predict", '{"sex":"F","age":NaN,"features":{}}'),
    ("/predict", '{"sex":"F","age":Infinity,"features":{}}'),
    ("/predict", '{"sex":"F","features":{},"extra":NaN}'),
    ("/what-if", '{"sex":"F","features":{},"changes":{"weight":NaN}}'),
    ("/what-if", '{"sex":"F","features":{},"changes":{"weight":-Infinity}}'),
    ("/export-pdf", '{"sex":"F","label":NaN,"features":{}}'),
    ("/export-pdf", '{"sex":"F","locale":Infinity,"features":{}}'),
    ("/uploads/check", '{"columns":[NaN]}'),
    ("/uploads/check", "NaN"),
]


@pytest.mark.parametrize(("route", "raw"), NON_FINITE_BODIES)
def test_non_finite_numbers_are_a_validation_error_not_a_crash(client, route, raw) -> None:
    response = client.post(route, content=raw.encode(), headers=JSON)
    assert response.status_code == 422, response.text
    errors = response.json()["detail"]
    assert errors and all(set(error) == {"loc", "msg", "type"} for error in errors)


def test_validation_errors_do_not_echo_the_request(client) -> None:
    marker = "echo-marker-" + "z" * 40
    response = client.post("/predict", json={"sex": marker, "features": {"fat": marker}, "label": [marker] * 50})
    assert response.status_code == 422
    assert marker not in response.text
    locations = {tuple(error["loc"]) for error in response.json()["detail"]}
    assert locations == {("body", "sex"), ("body", "features", "fat"), ("body", "label")}


def test_validation_answer_stays_small_for_many_long_field_names(client) -> None:
    unknown = {f"{index:03d}" + "k" * 1000: 1 for index in range(200)}
    response = client.post("/uploads/check", json={"columns": [], **unknown})
    assert response.status_code == 422
    errors = response.json()["detail"]
    assert len(errors) == MAX_REPORTED_ERRORS
    assert all(len(str(part)) <= MAX_LOCATION_PART_CHARS for error in errors for part in error["loc"])


def test_malformed_json_is_a_validation_error(client) -> None:
    response = client.post("/predict", content=b'{"sex":', headers=JSON)
    assert response.status_code == 422
    assert response.json()["detail"][0]["type"] == "json_invalid"


# ── overflow ──────────────────────────────────────────────────────────────────

def test_scenario_changes_are_bounded_like_features(client, body) -> None:
    for value in (1e300, -1e300, MAX_ABSOLUTE_VALUE * 2):
        response = client.post("/what-if", json={**body, "changes": {"weight": value}})
        assert response.status_code == 422, value
        assert "weight must be a finite number" in response.text


def test_identity_that_overflows_is_refused(client, body) -> None:
    del body["features"]["bmi"]
    body["features"].update(weight=1e6, height=1e-15)
    response = client.post("/predict", json=body)
    assert response.status_code == 422
    assert response.json()["detail"].startswith("bmi would be 1e+40")
    assert client.post("/export-pdf", json=body).status_code == 422


def test_linked_input_scaled_out_of_range_is_refused(client, body) -> None:
    body["features"]["muscle"] = 1e-300
    response = client.post("/what-if", json={**body, "changes": {"muscle": 45.0}})
    assert response.status_code == 422
    assert "muscle" in response.json()["detail"]


def test_extreme_but_allowed_inputs_still_predict(client, body) -> None:
    edges = [
        {name: MAX_ABSOLUTE_VALUE for name in body["features"]},
        {name: -MAX_ABSOLUTE_VALUE for name in body["features"]},
        {name: 0.0 for name in body["features"]},
        {**body["features"], "fat": -0.09999999999999999, "muscle": MAX_ABSOLUTE_VALUE},
        {**body["features"], "fat": -0.1},
    ]
    for features in edges:
        assert client.post("/predict", json={"sex": "F", "features": features}).status_code == 200


# ── liveness and saturation ───────────────────────────────────────────────────

def test_healthz_does_not_use_the_worker_pool() -> None:
    assert inspect.iscoroutinefunction(routes.healthz)
    assert inspect.iscoroutinefunction(routes.rate_limited) and inspect.iscoroutinefunction(routes.pdf_rate_limited)


def test_busy_model_answers_503_and_healthz_still_answers(client, body, monkeypatch) -> None:
    engine = client.app.state.engine
    monkeypatch.setattr(engine, "wait_seconds", 0.05)
    assert engine._lock.acquire(timeout=5)
    try:
        for route in MODEL_ROUTES:
            payload = {**body, "changes": {"weight": 70.0}} if route == "/what-if" else body
            response = client.post(route, json=payload)
            assert response.status_code == 503, route
            assert int(response.headers["retry-after"]) >= 1
        assert client.get("/healthz").json() == {"status": "ok"}
        assert client.get("/clients").status_code == 200
    finally:
        engine._lock.release()
    assert client.post("/predict", json=body).status_code == 200


def test_full_queue_is_refused_without_waiting(client, body, monkeypatch) -> None:
    engine = client.app.state.engine
    monkeypatch.setattr(engine, "_slots", threading.BoundedSemaphore(1))
    monkeypatch.setattr(engine, "wait_seconds", 60.0)
    assert engine._slots.acquire(blocking=False)
    try:
        with pytest.raises(EngineBusy), engine._inference():
            pytest.fail("entered inference with no free slot")
        assert client.post("/predict", json=body).status_code == 503
    finally:
        engine._slots.release()
    assert client.post("/predict", json=body).status_code == 200


def test_queue_slot_is_returned_after_a_timeout(client, monkeypatch) -> None:
    engine = client.app.state.engine
    monkeypatch.setattr(engine, "_slots", threading.BoundedSemaphore(1))
    monkeypatch.setattr(engine, "wait_seconds", 0.01)
    assert engine._lock.acquire(timeout=5)
    try:
        for _ in range(3):
            with pytest.raises(EngineBusy), engine._inference():
                pytest.fail("entered inference while the lock was held")
    finally:
        engine._lock.release()
    with engine._inference():
        pass


# ── rate limiting ─────────────────────────────────────────────────────────────

def request_from(peer: str, headers: dict[str, str] | None = None) -> Request:
    raw = [(name.lower().encode(), value.encode()) for name, value in (headers or {}).items()]
    return Request({"type": "http", "method": "POST", "path": "/", "headers": raw, "client": (peer, 40000)})


def test_ipv6_addresses_share_a_bucket_per_64() -> None:
    assert address_bucket("203.0.113.9") == "203.0.113.9"
    assert address_bucket("2001:db8:1:2:aaaa::1") == address_bucket("2001:db8:1:2:ffff:ffff:ffff:ffff") == "2001:db8:1:2::/64"
    assert address_bucket("2001:db8:1:3::1") != address_bucket("2001:db8:1:2::1")
    assert address_bucket("::ffff:203.0.113.9") == "203.0.113.9"
    assert address_bucket("not an address") is None and address_bucket("") is None


def test_forwarded_for_never_chooses_the_bucket() -> None:
    request = request_from("198.51.100.4", {"X-Forwarded-For": "10.0.0.1, 10.0.0.2", "Forwarded": "for=10.0.0.3"})
    assert client_key(request, trust_fly_client_ip=True) == "198.51.100.4"
    assert client_key(request, trust_fly_client_ip=False) == "198.51.100.4"


def test_fly_client_ip_is_used_only_behind_fly() -> None:
    request = request_from("172.16.0.2", {"Fly-Client-IP": "2001:db8:5:6::77"})
    assert client_key(request, trust_fly_client_ip=True) == "2001:db8:5:6::/64"
    assert client_key(request, trust_fly_client_ip=False) == "172.16.0.2"
    garbage = request_from("172.16.0.2", {"Fly-Client-IP": "x" * 5000})
    assert client_key(garbage, trust_fly_client_ip=True) == "172.16.0.2"
    assert client_key(Request({"type": "http", "headers": []}), trust_fly_client_ip=True) == "unknown"


def test_limiter_drops_every_counter_when_the_window_turns() -> None:
    limiter = RateLimiter(limit_per_minute=1)
    for index in range(500):
        limiter.check(f"key-{index}", now=30.0)
    assert limiter.tracked_keys() == 500
    limiter.check("key-0", now=61.0)
    assert limiter.tracked_keys() == 1


def test_limiter_table_is_bounded() -> None:
    from fastapi import HTTPException

    limiter = RateLimiter(limit_per_minute=1, max_keys=2)
    limiter.check("a", now=10.0)
    limiter.check("b", now=10.0)
    limiter.check("c", now=10.0)
    assert limiter.tracked_keys() == 3 and OVERFLOW_KEY in limiter._counts
    with pytest.raises(HTTPException) as blocked:
        limiter.check("d", now=10.0)
    assert blocked.value.status_code == 429 and blocked.value.headers == {"Retry-After": "50"}
    for index in range(100):
        with pytest.raises(HTTPException):
            limiter.check(f"new-{index}", now=11.0)
    assert limiter.tracked_keys() == 3


@pytest.fixture
def limited(client, monkeypatch):
    """The shared client with a general limit of two requests a minute."""
    monkeypatch.setattr(client.app.state, "rate_limiter", RateLimiter(limit_per_minute=2))
    return client


def test_spoofed_headers_do_not_reset_the_limit(limited) -> None:
    codes = [
        limited.post("/predict", json={}, headers={"X-Forwarded-For": f"10.9.8.{n}", "Fly-Client-IP": f"10.7.7.{n}"}).status_code
        for n in range(5)
    ]
    assert codes == [422, 422, 429, 429, 429]


def test_fly_client_ip_separates_clients_behind_fly(limited, monkeypatch) -> None:
    state = limited.app.state
    monkeypatch.setattr(state, "settings", replace(state.settings, trust_fly_client_ip=True))
    codes = [limited.post("/predict", json={}, headers={"Fly-Client-IP": f"10.7.7.{n}"}).status_code for n in range(5)]
    assert codes == [422] * 5
    same = [limited.post("/predict", json={}, headers={"Fly-Client-IP": "10.7.7.200"}).status_code for _ in range(3)]
    assert same == [422, 422, 429]


def test_pdf_export_has_its_own_lower_limit(client, body, monkeypatch) -> None:
    monkeypatch.setattr(client.app.state, "pdf_rate_limiter", RateLimiter(limit_per_minute=1))
    assert [client.post("/export-pdf", json=body).status_code for _ in range(3)] == [200, 429, 429]
    # Predictions are counted separately.
    assert client.post("/predict", json=body).status_code == 200


def test_limiter_can_refuse_without_counting_and_count_without_refusing() -> None:
    """How sign-in counts wrong passwords only: check first, count the failures."""
    from fastapi import HTTPException

    limiter = RateLimiter(limit_per_minute=2)
    for _ in range(5):
        limiter.refuse_when_full("all", now=60.0)
    limiter.record("all", now=60.5)
    limiter.refuse_when_full("all", now=61.0)
    limiter.record("all", now=61.5)
    with pytest.raises(HTTPException) as caught:
        limiter.refuse_when_full("all", now=62.0)
    assert caught.value.status_code == 429 and caught.value.headers == {"Retry-After": "58"}
    limiter.record("all", now=119.0)
    limiter.refuse_when_full("all", now=120.0)


def test_default_limits_and_deployment_files_agree(monkeypatch) -> None:
    for name in ("RATE_LIMIT_PER_MINUTE", "PDF_RATE_LIMIT_PER_MINUTE", "TRUST_FLY_CLIENT_IP", "FLY_APP_NAME",
                 "STAFF_LOGIN_PER_MINUTE", "STAFF_LOGIN_FAILURES_PER_MINUTE"):
        monkeypatch.delenv(name, raising=False)
    defaults = settings.load_settings()
    assert (defaults.rate_limit_per_minute, defaults.pdf_rate_limit_per_minute) == (600, 20)
    assert (defaults.staff_login_per_minute, defaults.staff_login_failures_per_minute) == (10, 20)
    assert defaults.trust_fly_client_ip is False
    monkeypatch.setenv("FLY_APP_NAME", "zdravoletie-api")
    assert settings.load_settings().trust_fly_client_ip is True

    environment = tomllib.loads((paths.REPO_ROOT / "fly.toml").read_text(encoding="utf-8"))["env"]
    assert environment["RATE_LIMIT_PER_MINUTE"] == "600" and environment["PDF_RATE_LIMIT_PER_MINUTE"] == "20"

    dockerfile = (paths.REPO_ROOT / "api" / "Dockerfile").read_text(encoding="utf-8")
    command = json.loads(next(line for line in dockerfile.splitlines() if line.startswith("CMD ")).removeprefix("CMD "))
    assert "--forwarded-allow-ips" not in command and "--proxy-headers" not in command
    assert "--no-proxy-headers" in command


# ── security headers ──────────────────────────────────────────────────────────

API_CSP = "default-src 'none'; frame-ancestors 'none'"
# Two years, for this host only: a fly.dev subdomain, so no includeSubDomains and no preload.
HSTS = "max-age=63072000"


def assert_security_headers(response, *, csp: bool = True) -> None:
    assert response.headers["x-content-type-options"] == "nosniff", response.url
    assert response.headers["referrer-policy"] == "no-referrer", response.url
    assert response.headers["strict-transport-security"] == HSTS, response.url
    assert len(response.headers.get_list("strict-transport-security")) == 1, response.url
    if csp:
        assert response.headers["content-security-policy"] == API_CSP, response.url
    else:
        assert "content-security-policy" not in response.headers, response.url


def test_every_answer_carries_the_security_headers(client, body) -> None:
    preflight = client.options("/predict", headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "POST"})
    oversized = client.post("/predict", content=b"x" * (settings.MAX_BODY_BYTES + 1), headers=JSON)
    pdf = client.post("/export-pdf", json=body)
    assert pdf.headers["content-type"] == "application/pdf"
    responses = (client.get("/healthz"), client.get("/meta"), client.get("/openapi.json"), client.get("/nothing-here"),
                 client.post("/predict", json=body), client.post("/predict", json={}), oversized, preflight, pdf)
    assert [response.status_code for response in responses] == [200, 200, 200, 404, 200, 422, 413, 200, 200]
    for response in responses:
        assert_security_headers(response)
        assert len(response.headers.get_list("content-security-policy")) == 1


def test_hsts_is_on_data_errors_and_documentation_alike(client) -> None:
    """The documentation pages are exempt from the content security policy only, not from HSTS."""
    responses = (client.get("/meta"), client.get("/nothing-here"), client.post("/predict", json={}),
                 client.get("/docs"), client.get("/redoc"))
    assert [response.status_code for response in responses] == [200, 404, 422, 200, 200]
    for response in responses:
        assert response.headers["strict-transport-security"] == HSTS, response.url
        assert "includesubdomains" not in response.headers["strict-transport-security"].lower()
        assert "preload" not in response.headers["strict-transport-security"].lower()


def test_the_interactive_documentation_is_served_without_the_policy(client) -> None:
    """Swagger UI and ReDoc load from a CDN and run an inline script, which the API's policy forbids."""
    for path, marker in (("/docs", "swagger-ui"), ("/redoc", "redoc")):
        response = client.get(path)
        assert response.status_code == 200 and marker in response.text
        assert_security_headers(response, csp=False)


# ── salt ──────────────────────────────────────────────────────────────────────

def test_salt_guard_accepts_the_demo_and_any_private_salt() -> None:
    demo = replace(settings.load_settings(), client_id_salt=settings.DEMO_SALT)
    settings.require_private_salt(demo, is_demo_population=True)
    settings.require_private_salt(replace(demo, client_id_salt="a-secret"), is_demo_population=False)
    with pytest.raises(RuntimeError, match="CLIENT_ID_SALT"):
        settings.require_private_salt(demo, is_demo_population=False)


@pytest.mark.parametrize("salt", [None, "", settings.DEMO_SALT])
def test_api_refuses_to_start_on_a_private_population_without_a_salt(tmp_path, monkeypatch, salt) -> None:
    private = tmp_path / "clinic.csv"
    private.write_bytes(paths.DEMO_POPULATION_CSV.read_bytes())
    monkeypatch.setenv(paths.POPULATION_CSV_ENV, str(private))
    if salt is None:
        monkeypatch.delenv("CLIENT_ID_SALT", raising=False)
    else:
        monkeypatch.setenv("CLIENT_ID_SALT", salt)
    with pytest.raises(RuntimeError, match="CLIENT_ID_SALT"), TestClient(create_app()):
        pytest.fail("the API started with the public salt")


# ── column check ──────────────────────────────────────────────────────────────

def test_column_check_agrees_with_meta_and_predict(client) -> None:
    required = client.get("/meta").json()["required"]
    assert required == ["sex", *REQUIRED_INPUTS]
    check = client.post("/uploads/check", json={"columns": required}).json()
    assert check["ok"] is True and check["missing_required"] == []
    assert not set(check["imputed"]) & set(required)
    features = {"fat": 20, "muscle": 40, "fatTrunk": 8, "fatLeftArm": 0.8, "fatRightArm": 0.8, "fatLeftLeg": 2, "fatRightLeg": 2}
    assert set(features) == set(REQUIRED_INPUTS)
    assert client.post("/predict", json={"sex": "F", "features": features}).status_code == 200

    without_sex = client.post("/uploads/check", json={"columns": required[1:]}).json()
    assert without_sex["ok"] is False and without_sex["missing_required"] == ["sex"]
    assert set(client.post("/uploads/check", json={"columns": []}).json()["missing_required"]) == set(required)
