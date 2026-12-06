"""Staff sign-in and the routes that sit behind it.

The public site shows synthetic clients only. Reading a real person's scan
from an Anovator link is for the centre's staff, so it needs a session.

One shared password, set in STAFF_PASSWORD. A session is a cookie holding an
expiry time and its HMAC under a key derived from that password, so there is
nothing to store, a restart keeps people signed in, and changing the password
signs everyone out.
"""

from __future__ import annotations

import hashlib
import hmac
import time

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from api.ratelimit import client_key
from api.routes import (
    MODEL_RESPONSES,
    EngineDep,
    frame_from_request,
    range_warnings,
    rate_limited,
    to_prediction,
    unprocessable,
)
from api.schemas import LinkedScanResponse, LinkRequest, Scan, ScanInput, StaffLogin, StaffSession
from core import anovator, study

COOKIE = "staff_session"
SIGNATURE_CHARS = hashlib.sha256().digest_size * 2
HEX_DIGITS = frozenset("0123456789abcdef")
NOT_CONFIGURED = "Staff access is not set up on this server."
BAD_GATEWAY = 502

staff = APIRouter(prefix="/staff", tags=["staff"])


def _signature(key: bytes, expires: int) -> str:
    return hmac.new(key, str(expires).encode(), hashlib.sha256).hexdigest()


def issue_token(key: bytes, lifetime_seconds: float, now: float | None = None) -> tuple[str, int]:
    expires = int((time.time() if now is None else now) + lifetime_seconds)
    return f"{expires}.{_signature(key, expires)}", expires


def token_is_valid(key: bytes, token: str | None, now: float | None = None) -> bool:
    if not token or token.count(".") != 1:
        return False
    expires_text, signature = token.split(".")
    if not expires_text.isascii() or not expires_text.isdigit() or len(expires_text) > 12:
        return False
    # The cookie is the client's. Anything but the expected hex digest is refused before comparing,
    # because compare_digest raises on a str with characters beyond ASCII.
    if len(signature) != SIGNATURE_CHARS or not set(signature) <= HEX_DIGITS:
        return False
    expires = int(expires_text)
    if not hmac.compare_digest(signature, _signature(key, expires)):
        return False
    return expires > (time.time() if now is None else now)


def _signed_in(request: Request) -> bool:
    return token_is_valid(request.app.state.staff_key, request.cookies.get(COOKIE))


def _enabled(request: Request) -> bool:
    return bool(request.app.state.settings.staff_password)


async def require_staff(request: Request) -> None:
    if not _enabled(request):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=NOT_CONFIGURED)
    if not _signed_in(request):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to continue.")


# Every wrong password, whoever sent it, is counted under this one key.
ALL_CLIENTS = "all"


async def login_rate_limited(request: Request) -> None:
    """Sign-in attempts per client address, right or wrong.

    Behind the site's /api rewrite on Vercel every client reaches the API from
    the proxy's address and shares one bucket, so this does not bound guessing.
    The cap on wrong passwords from all clients together (login) does.
    """
    request.app.state.login_rate_limiter.check(
        client_key(request, trust_fly_client_ip=request.app.state.settings.trust_fly_client_ip)
    )


def _private(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


@staff.get("/session", response_model=StaffSession, summary="Whether staff access exists here and this browser is signed in")
def session(request: Request, response: Response) -> StaffSession:
    _private(response)
    enabled = _enabled(request)
    return StaffSession(enabled=enabled, signed_in=enabled and _signed_in(request))


@staff.post(
    "/login", response_model=StaffSession, dependencies=[Depends(login_rate_limited)], summary="Start a staff session",
    responses={401: {"description": "Wrong password"}, 429: MODEL_RESPONSES[429], 503: {"description": NOT_CONFIGURED}},
)
def login(payload: StaffLogin, request: Request, response: Response) -> StaffSession:
    settings = request.app.state.settings
    if not settings.staff_password:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=NOT_CONFIGURED)
    # Checked before the password, so once the cap is reached even the right one
    # is refused until the window ends and nothing more can be learned.
    failures = request.app.state.login_failure_limiter
    failures.refuse_when_full(ALL_CLIENTS)
    # Digests have one length whatever the password's, so the comparison time says nothing about it.
    given, expected = (hashlib.sha256(text.encode()).digest() for text in (payload.password, settings.staff_password))
    if not hmac.compare_digest(given, expected):
        failures.record(ALL_CLIENTS)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Wrong password.")
    lifetime = settings.staff_session_hours * 3600
    token, _ = issue_token(request.app.state.staff_key, lifetime)
    # Strict: the cookie is not sent on requests that start on another site.
    response.set_cookie(
        COOKIE, token, max_age=int(lifetime), httponly=True, secure=settings.staff_cookie_secure, samesite="strict", path="/",
    )
    _private(response)
    return StaffSession(enabled=True, signed_in=True)


@staff.post("/logout", response_model=StaffSession, summary="End the staff session")
def logout(request: Request, response: Response) -> StaffSession:
    response.delete_cookie(COOKIE, path="/")
    _private(response)
    return StaffSession(enabled=_enabled(request), signed_in=False)


@staff.post(
    "/scan-from-link", response_model=LinkedScanResponse, dependencies=[Depends(require_staff), Depends(rate_limited)],
    summary="Read a scan from an Anovator report link and explain it",
    responses={
        401: {"description": "Not signed in"},
        404: {"description": "Anovator has no scan under this id"},
        502: {"description": "Anovator did not answer, or answered with something that is not a scan"},
        **MODEL_RESPONSES,
    },
)
def scan_from_link(payload: LinkRequest, request: Request, response: Response, engine: EngineDep) -> LinkedScanResponse:
    """Nothing is stored and nothing that identifies the person is returned."""
    _private(response)
    try:
        linked = anovator.read_link(payload.link, engine.raw_features, request.app.state.report_fetcher)
    except anovator.AnovatorError as error:
        if error.kind == "bad_link":
            raise unprocessable(str(error)) from None
        if error.kind == "not_found":
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from None
        raise HTTPException(status_code=BAD_GATEWAY, detail=str(error)) from None
    if linked.sex is None:
        raise unprocessable("The scan does not say whether the person is female or male, which the model needs.")
    age = linked.age if linked.age is not None and 0 <= linked.age <= 120 else None
    try:
        scan_input = ScanInput(sex=linked.sex, age=age, features=linked.features)
    except ValueError:
        raise unprocessable("The scan holds a value outside what the model accepts.") from None
    frame, completed = frame_from_request(engine, scan_input)
    explanation = engine.explain(frame)
    reported_gap = None if age is None or linked.body_age is None else linked.body_age - age
    return LinkedScanResponse(
        scan=Scan(
            scan_id="link", scanned_on=linked.scanned_on, age=age, sex=linked.sex, features=linked.features,
            reported_gap=reported_gap, prediction=to_prediction(engine, explanation, age),
        ),
        reported_body_age=linked.body_age,
        # An undated scan cannot be ruled out.
        may_be_in_training=linked.scanned_on is None or linked.scanned_on <= study.LAST_TRAINING_SCAN,
        completed=completed,
        warnings=range_warnings(engine, frame),
    )
