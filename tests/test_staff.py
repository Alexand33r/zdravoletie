"""Staff sign-in and reading a scan from an Anovator report link."""

from __future__ import annotations

import json
import time

import pytest
from fastapi.testclient import TestClient

from api import staff as staff_module
from api.main import create_app
from api.ratelimit import WINDOW_SECONDS, RateLimiter
from api.settings import MIN_STAFF_PASSWORD_LENGTH, load_settings
from core import anovator
from tests.vendor_stand_in import FAKE_REPORT_ID

PASSWORD = "correct horse battery staple"
LINK = f"https://www.anovator.com/report/index.html?id={FAKE_REPORT_ID}&lang=en_EN"


def vendor_record(**overrides: object) -> dict[str, object]:
    """Shaped like the vendor's answer: model inputs next to fields that identify a person."""
    record: dict[str, object] = {
        "id": int(FAKE_REPORT_ID), "name": "Private Person", "email": "private@example.org", "phone": "0888123456",
        "ip": "203.0.113.7", "bodyImage": "https://img.example.org/front.jpg", "sideImage": "https://img.example.org/side.jpg",
        "gymName": "Some Centre", "customerId": 4711, "faceUserId": "face-1",
        "sex": "F", "age": 34, "bodyAge": 36, "gmtCreate": 1736942400000,
        "fat": 22.5, "muscle": 41.0, "fatTrunk": 6.1, "fatLeftArm": 0.6, "fatRightArm": 0.6, "fatLeftLeg": 1.9,
        "fatRightLeg": 1.9, "weight": 64.0, "height": 168.0, "waist": 74.0, "hips": 98.0, "upperBody": 88, "lowerBody": 86,
        "humpbackRisk": 2, "sportLevel": -1, "bloodOxygen": None, "agility": "",
        "bodyDetect": json.dumps({"shoulderAngle": 1.5, "leftLegAngle": 178.2, "rightLegAngle": 179.0, "points": [1, 2, 3]}),
        "sideBodyDetect": json.dumps({"humpbackRisk": 3, "leftLegAngle": 176.0, "rightLegAngle": 177.5}),
    }
    record.update(overrides)
    return record


@pytest.fixture
def app_client(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("STAFF_PASSWORD", PASSWORD)
    monkeypatch.setenv("STAFF_LOGIN_PER_MINUTE", "5")
    app = create_app(load_settings())
    asked: list[str] = []

    def fetch(report_id: str) -> dict[str, object]:
        asked.append(report_id)
        return vendor_record()

    # https, because the session cookie is marked Secure.
    with TestClient(app, base_url="https://testserver") as client:
        app.state.report_fetcher = fetch
        client.asked = asked  # type: ignore[attr-defined]
        yield client


def sign_in(client: TestClient) -> None:
    assert client.post("/staff/login", json={"password": PASSWORD}).status_code == 200


# ── link parsing ──────────────────────────────────────────────────────────────

@pytest.mark.parametrize(
    "link",
    [LINK, FAKE_REPORT_ID, f"  {FAKE_REPORT_ID} ", f"www.anovator.com/report/index.html?id={FAKE_REPORT_ID}",
     f"http://anovator.com/report/index.html?lang=bg_BG&id={FAKE_REPORT_ID}"],
)
def test_report_id_is_read_from_a_link_or_a_bare_id(link: str) -> None:
    assert anovator.parse_report_id(link) == FAKE_REPORT_ID


@pytest.mark.parametrize(
    "link",
    [f"https://evil.example/report/index.html?id={FAKE_REPORT_ID}", f"https://www.anovator.com.evil.example/?id={FAKE_REPORT_ID}",
     f"https://www.anovator.com@evil.example/?id={FAKE_REPORT_ID}", "https://www.anovator.com/report/index.html",
     "https://www.anovator.com/report/index.html?id=12ab", f"https://www.anovator.com/report/index.html?id=1&id={FAKE_REPORT_ID}",
     f"file:///etc/passwd?id={FAKE_REPORT_ID}", f"ftp://www.anovator.com/?id={FAKE_REPORT_ID}", "12345", f"id={FAKE_REPORT_ID}&x=" + "a" * 400],
)
def test_other_hosts_schemes_and_ids_are_refused(link: str) -> None:
    with pytest.raises(anovator.AnovatorError) as caught:
        anovator.parse_report_id(link)
    assert caught.value.kind == "bad_link"


def test_fetch_refuses_anything_but_digits() -> None:
    with pytest.raises(anovator.AnovatorError):
        anovator.fetch_report("1/../../admin")


# ── extraction ────────────────────────────────────────────────────────────────

def test_extraction_keeps_model_inputs_and_drops_everything_else(assets) -> None:
    from core.scan import raw_features

    names = raw_features(assets.features)
    scan = anovator.extract_scan(vendor_record(), names)
    assert set(scan.features) == set(names)
    assert scan.features["fat"] == 22.5
    assert scan.features["front_shoulder_angle"] == 1.5
    assert scan.features["side_hunchback_risk"] == 3
    assert scan.features["side_left_leg_angle"] == 176.0
    # Empty strings and nulls are missing values, not zeros.
    assert scan.features["agility"] is None
    assert scan.features["bloodOxygen"] is None
    assert (scan.sex, scan.age, scan.body_age) == ("F", 34, 36)
    assert scan.scanned_on is not None and scan.scanned_on.isoformat() == "2025-01-15"
    assert not hasattr(scan, "name")


def test_extraction_survives_a_broken_record(assets) -> None:
    from core.scan import raw_features

    scan = anovator.extract_scan(
        {"sex": "x", "age": "old", "bodyAge": float("inf"), "gmtCreate": "never", "fat": "NaN", "muscle": True,
         "bodyDetect": "{not json", "sideBodyDetect": 7},
        raw_features(assets.features),
    )
    assert scan.sex is None and scan.age is None and scan.body_age is None and scan.scanned_on is None
    assert all(value is None for value in scan.features.values())


# ── sessions ──────────────────────────────────────────────────────────────────

def test_tokens_expire_and_cannot_be_forged() -> None:
    key = b"k" * 32
    token, expires = staff_module.issue_token(key, 60, now=1000)
    assert staff_module.token_is_valid(key, token, now=1059)
    assert not staff_module.token_is_valid(key, token, now=1060)
    assert not staff_module.token_is_valid(b"other" * 8, token, now=1000)
    assert not staff_module.token_is_valid(key, f"{expires + 3600}.{token.split('.')[1]}", now=1000)
    for junk in (None, "", "abc", "1.2.3", f"{expires}.", "x" * 500):
        assert not staff_module.token_is_valid(key, junk, now=1000)


def test_staff_routes_are_off_without_a_password(client) -> None:
    assert client.get("/staff/session").json() == {"enabled": False, "signed_in": False}
    assert client.post("/staff/login", json={"password": "anything"}).status_code == 503
    assert client.post("/staff/scan-from-link", json={"link": LINK}).status_code == 503


def test_link_route_needs_a_session(app_client) -> None:
    assert app_client.get("/staff/session").json() == {"enabled": True, "signed_in": False}
    assert app_client.post("/staff/scan-from-link", json={"link": LINK}).status_code == 401
    assert app_client.asked == []


def test_wrong_password_is_refused_and_attempts_are_limited(app_client) -> None:
    statuses = [app_client.post("/staff/login", json={"password": f"guess {n}"}).status_code for n in range(7)]
    assert statuses[:5] == [401] * 5
    assert statuses[5:] == [429, 429]
    assert app_client.get("/staff/session").json()["signed_in"] is False


class Clock:
    """Stands in for time.monotonic, so a test chooses where in the window it is."""

    def __init__(self, start: float) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def capped(monkeypatch: pytest.MonkeyPatch):
    """Sign-in with a cap of three wrong passwords and each request from its own address."""
    monkeypatch.setenv("STAFF_PASSWORD", PASSWORD)
    monkeypatch.setenv("STAFF_LOGIN_FAILURES_PER_MINUTE", "3")
    monkeypatch.setenv("TRUST_FLY_CLIENT_IP", "1")
    app = create_app(load_settings())
    clock = Clock(start=100 * WINDOW_SECONDS + 1)
    app.state.login_failure_limiter = RateLimiter(3, clock=clock)
    addresses = iter(f"198.51.100.{n}" for n in range(1, 255))

    def attempt(password: str):
        return client.post("/staff/login", json={"password": password}, headers={"Fly-Client-IP": next(addresses)})

    with TestClient(app, base_url="https://testserver") as client:
        yield attempt, clock


def test_a_short_staff_password_is_refused_at_startup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("STAFF_PASSWORD", "x" * (MIN_STAFF_PASSWORD_LENGTH - 1))
    with pytest.raises(RuntimeError, match="STAFF_PASSWORD is shorter than 20 characters"), TestClient(create_app(load_settings())):
        pass
    monkeypatch.setenv("STAFF_PASSWORD", "x" * MIN_STAFF_PASSWORD_LENGTH)
    with TestClient(create_app(load_settings())) as client:
        assert client.get("/staff/session").json()["enabled"] is True


def test_wrong_passwords_from_all_clients_close_sign_in_until_the_window_ends(capped) -> None:
    attempt, clock = capped
    assert [attempt(f"guess {n}").status_code for n in range(3)] == [401] * 3
    refused = attempt(PASSWORD)
    assert refused.status_code == 429
    assert refused.headers["retry-after"] == str(int(WINDOW_SECONDS) - 1)
    assert "set-cookie" not in refused.headers
    clock.now += WINDOW_SECONDS - 1.5
    assert attempt(PASSWORD).status_code == 429
    clock.now += 1
    assert attempt(PASSWORD).status_code == 200


def test_successful_sign_ins_do_not_count_towards_the_cap(capped) -> None:
    attempt, _ = capped
    statuses = [attempt(password).status_code for password in ("guess 1", PASSWORD, PASSWORD, PASSWORD, "guess 2", PASSWORD)]
    assert statuses == [401, 200, 200, 200, 401, 200]
    assert attempt("guess 3").status_code == 401
    assert attempt("guess 4").status_code == 429


def test_session_cookie_is_locked_down_and_logout_ends_it(app_client) -> None:
    response = app_client.post("/staff/login", json={"password": PASSWORD})
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "secure" in cookie and "samesite=strict" in cookie
    assert response.headers["cache-control"] == "no-store"
    assert app_client.get("/staff/session").json() == {"enabled": True, "signed_in": True}
    app_client.post("/staff/logout")
    assert app_client.get("/staff/session").json()["signed_in"] is False


def test_a_cookie_from_another_process_is_not_accepted(app_client) -> None:
    forged, _ = staff_module.issue_token(b"z" * 32, 3600, now=time.time())
    app_client.cookies.set(staff_module.COOKIE, forged)
    assert app_client.post("/staff/scan-from-link", json={"link": LINK}).status_code == 401


def odd_signatures(key: bytes) -> list[str]:
    """Cookie signatures a client can send that are not the expected hex digest."""
    expires = int(time.time()) + 3600
    good = staff_module._signature(key, expires)
    return [
        "",                          # empty
        "é" * 64,                    # non-ASCII, right length
        "é" * 10,                    # non-ASCII, short
        "z" * 64,                    # ASCII but not hex
        good[:-1] + "g",             # one character off hex
        good[:-1],                   # one character short
        good + "0",                  # one character long
        good.upper(),                # hex digits, but not the lowercase form issued
    ]


def test_odd_signatures_are_invalid_not_a_crash() -> None:
    key = b"k" * 32
    expires = int(time.time()) + 3600
    for signature in odd_signatures(key):
        assert staff_module.token_is_valid(key, f"{expires}.{signature}") is False
    # An expiry with non-ASCII digits is refused too: str.isdigit() accepts them.
    assert staff_module.token_is_valid(key, f"٣٣٣.{staff_module._signature(key, 333)}") is False


def test_a_malformed_session_cookie_is_a_401_never_a_500(app_client) -> None:
    key = app_client.app.state.staff_key
    expires = int(time.time()) + 3600
    tokens = [f"{expires}.{signature}" for signature in odd_signatures(key)] + [f"{expires}.{'é' * 64}"]
    for token in tokens:
        # Set on the request itself: a cookie jar would refuse some of these values.
        # As bytes in latin-1, which is how the server reads a header: it reaches the check as a str, whatever it holds.
        headers = {"Cookie": f"{staff_module.COOKIE}={token}".encode("latin-1", errors="replace")}
        session = app_client.get("/staff/session", headers=headers)
        assert session.status_code == 200 and session.json() == {"enabled": True, "signed_in": False}, token
        scan = app_client.post("/staff/scan-from-link", json={"link": LINK}, headers=headers)
        assert scan.status_code == 401, token
    assert app_client.asked == []


def test_the_right_password_signs_in_and_wrong_ones_of_any_length_do_not(app_client) -> None:
    # Out of the way of the cap per address, which has its own tests.
    app_client.app.state.login_rate_limiter = RateLimiter(100)
    assert app_client.post("/staff/login", json={"password": PASSWORD}).json() == {"enabled": True, "signed_in": True}
    app_client.post("/staff/logout")
    for wrong in ("x", PASSWORD[:-1], PASSWORD + "x", PASSWORD.upper(), "y" * 200, "é" * 20):
        response = app_client.post("/staff/login", json={"password": wrong})
        assert response.status_code == 401, wrong
    assert app_client.get("/staff/session").json()["signed_in"] is False


def test_the_password_comparison_does_not_depend_on_length(app_client, monkeypatch: pytest.MonkeyPatch) -> None:
    """The values compared are digests, so they are the same length for any password."""
    lengths: list[int] = []
    original = staff_module.hmac.compare_digest

    def spy(a, b):
        lengths.append(len(a) + len(b))
        return original(a, b)

    monkeypatch.setattr(staff_module.hmac, "compare_digest", spy)
    for password in ("x", PASSWORD, "y" * 200):
        app_client.post("/staff/login", json={"password": password})
    assert lengths == [64] * 3


# ── the link route ────────────────────────────────────────────────────────────

def test_a_link_becomes_a_report_without_anything_that_identifies_the_person(app_client) -> None:
    sign_in(app_client)
    response = app_client.post("/staff/scan-from-link", json={"link": LINK})
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert app_client.asked == [FAKE_REPORT_ID]
    body = response.json()
    assert body["reported_body_age"] == 36
    assert body["scan"]["reported_gap"] == 2
    assert body["scan"]["scanned_on"] == "2025-01-15"
    assert body["may_be_in_training"] is True
    assert body["scan"]["features"]["fat"] == 22.5
    assert len(body["scan"]["prediction"]["attributions"]) == 88
    assert set(body["completed"]) == {"bmi", "wc"}
    text = response.text
    for private in ("Private Person", "example.org", "0888123456", "203.0.113.7", "Some Centre", "4711", "face-1", FAKE_REPORT_ID):
        assert private not in text


def test_the_estimate_equals_predict_on_the_same_inputs(app_client) -> None:
    sign_in(app_client)
    linked = app_client.post("/staff/scan-from-link", json={"link": LINK}).json()["scan"]
    direct = app_client.post("/predict", json={"sex": linked["sex"], "age": linked["age"], "features": linked["features"]}).json()
    assert direct["prediction"]["age_gap"] == pytest.approx(linked["prediction"]["age_gap"], abs=1e-12)


@pytest.mark.parametrize(
    ("failure", "expected"),
    [(anovator.AnovatorError("not_found", "Anovator has no scan under this id."), 404),
     (anovator.AnovatorError("unreachable", "Anovator did not answer."), 502),
     (anovator.AnovatorError("malformed", "Anovator's answer is not a scan record."), 502)],
)
def test_vendor_failures_are_reported_as_such(app_client, failure: anovator.AnovatorError, expected: int) -> None:
    sign_in(app_client)

    def fetch(report_id: str) -> dict[str, object]:
        raise failure

    app_client.app.state.report_fetcher = fetch
    response = app_client.post("/staff/scan-from-link", json={"link": LINK})
    assert response.status_code == expected
    assert response.json()["detail"] == str(failure)


@pytest.mark.parametrize(
    ("overrides", "fragment"),
    [({"sex": None}, "female or male"), ({"fat": None}, "Missing required inputs: fat"), ({"weight": 1e12}, "outside what the model accepts")],
)
def test_an_unusable_scan_is_refused_with_the_reason(app_client, overrides: dict[str, object], fragment: str) -> None:
    sign_in(app_client)
    app_client.app.state.report_fetcher = lambda report_id: vendor_record(**overrides)
    response = app_client.post("/staff/scan-from-link", json={"link": LINK})
    assert response.status_code == 422
    assert fragment in response.json()["detail"]


def test_a_link_to_another_host_never_reaches_the_fetcher(app_client) -> None:
    sign_in(app_client)
    response = app_client.post("/staff/scan-from-link", json={"link": f"https://evil.example/?id={FAKE_REPORT_ID}"})
    assert response.status_code == 422
    assert app_client.asked == []


# ── restarts and the proxy in front ───────────────────────────────────────────

def test_a_session_survives_a_restart_and_ends_with_the_password(monkeypatch: pytest.MonkeyPatch) -> None:
    from api.main import staff_session_key

    monkeypatch.setenv("STAFF_PASSWORD", PASSWORD)
    first, second = staff_session_key(load_settings()), staff_session_key(load_settings())
    assert first == second and len(first) == 32
    token, _ = staff_module.issue_token(first, 3600)
    assert staff_module.token_is_valid(second, token)
    monkeypatch.setenv("STAFF_PASSWORD", PASSWORD + "!")
    assert not staff_module.token_is_valid(staff_session_key(load_settings()), token)
    monkeypatch.delenv("STAFF_PASSWORD")
    assert staff_session_key(load_settings()) != staff_session_key(load_settings())


def test_every_answer_is_marked_as_the_apis_own(app_client) -> None:
    """The site retries a 502 or 503 from the hosting proxy, and must not retry these."""
    sign_in(app_client)

    def fetch(report_id: str) -> dict[str, object]:
        raise anovator.AnovatorError("unreachable", "Anovator did not answer.")

    app_client.app.state.report_fetcher = fetch
    vendor_down = app_client.post("/staff/scan-from-link", json={"link": LINK})
    assert vendor_down.status_code == 502
    for response in (vendor_down, app_client.get("/healthz"), app_client.get("/nothing-here"),
                     app_client.post("/predict", content=b"x" * 400_000, headers={"Content-Type": "application/json"})):
        assert response.headers["x-zdravoletie-api"] == "2.0.0", response.status_code


@pytest.mark.parametrize(
    ("created", "expected"),
    [(1736942400000, True), (1769644800000, True), (1769731200000, False), (None, True)],
)
def test_scans_from_the_training_period_are_flagged(app_client, created: int | None, expected: bool) -> None:
    """2025-01-15 and 2026-01-29 are inside the period, 2026-01-30 is after it, and no date cannot be ruled out."""
    sign_in(app_client)
    app_client.app.state.report_fetcher = lambda report_id: vendor_record(gmtCreate=created)
    assert app_client.post("/staff/scan-from-link", json={"link": LINK}).json()["may_be_in_training"] is expected
