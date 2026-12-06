"""Runtime configuration, read once from the environment."""

from __future__ import annotations

import os
from dataclasses import dataclass

DEFAULT_ORIGINS = ("http://localhost:3000", "http://127.0.0.1:3000")
# Used only to derive opaque ids for the bundled synthetic clients. A deployment
# that serves centre records must set CLIENT_ID_SALT to a secret value; the
# application refuses to start otherwise (see require_private_salt).
DEMO_SALT = "zdravoletie-demo"

# Requests per minute and client address. Behind the site's /api rewrite every
# visitor reaches the API from the proxy's address and shares one bucket, so
# the general limit has to cover several people dragging what-if sliders at
# once (each sends a few requests per second). It stops a runaway client;
# overload is handled by the 503 path in api/engine.py, not by this number.
DEFAULT_RATE_LIMIT_PER_MINUTE = 600
# A PDF costs several times a prediction and nobody needs many of them.
DEFAULT_PDF_RATE_LIMIT_PER_MINUTE = 20

MAX_BODY_BYTES = 256 * 1024
DEFAULT_INFERENCE_QUEUE_SIZE = 16
DEFAULT_INFERENCE_WAIT_SECONDS = 5.0
# Sign-in attempts per minute and client address. Low, because the password is
# shared and guessing it is the only way in.
DEFAULT_STAFF_LOGIN_PER_MINUTE = 10
# Wrong passwords per minute from everyone together. Past it, sign-in answers
# 429 to all until the minute ends. Behind the site's /api rewrite every client
# shares one address, so this, not the limit per address, is what bounds
# guessing: at most 20 guesses a minute, about 10 million a year.
DEFAULT_STAFF_LOGIN_FAILURES_PER_MINUTE = 20
# A random password of this length cannot be guessed at that rate.
MIN_STAFF_PASSWORD_LENGTH = 20
DEFAULT_STAFF_SESSION_HOURS = 12.0


@dataclass(frozen=True)
class Settings:
    cors_allow_origins: tuple[str, ...]
    cors_allow_origin_regex: str | None
    client_id_salt: str
    git_sha: str
    rate_limit_per_minute: int
    pdf_rate_limit_per_minute: int = DEFAULT_PDF_RATE_LIMIT_PER_MINUTE
    # Fly's proxy overwrites Fly-Client-IP on every request. Anywhere else the
    # header comes from the client and must not choose the rate-limit bucket.
    trust_fly_client_ip: bool = False
    max_body_bytes: int = MAX_BODY_BYTES
    inference_queue_size: int = DEFAULT_INFERENCE_QUEUE_SIZE
    inference_wait_seconds: float = DEFAULT_INFERENCE_WAIT_SECONDS
    # Unset means the staff routes answer 503 and the site offers no sign-in.
    staff_password: str | None = None
    staff_session_hours: float = DEFAULT_STAFF_SESSION_HOURS
    staff_login_per_minute: int = DEFAULT_STAFF_LOGIN_PER_MINUTE
    staff_login_failures_per_minute: int = DEFAULT_STAFF_LOGIN_FAILURES_PER_MINUTE
    # Off only for plain-http development on an address other than localhost.
    staff_cookie_secure: bool = True
    # Where scans are read from. Overridden only by tests, which use a local stand-in.
    anovator_endpoint: str | None = None


def _split(value: str) -> tuple[str, ...]:
    return tuple(part.strip().rstrip("/") for part in value.split(",") if part.strip())


def _flag(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None or not value.strip():
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def load_settings() -> Settings:
    origins = os.environ.get("CORS_ALLOW_ORIGINS")
    return Settings(
        cors_allow_origins=_split(origins) if origins else DEFAULT_ORIGINS,
        cors_allow_origin_regex=os.environ.get("CORS_ALLOW_ORIGIN_REGEX") or None,
        client_id_salt=os.environ.get("CLIENT_ID_SALT") or DEMO_SALT,
        git_sha=os.environ.get("GIT_SHA", "unknown"),
        rate_limit_per_minute=int(os.environ.get("RATE_LIMIT_PER_MINUTE", DEFAULT_RATE_LIMIT_PER_MINUTE)),
        pdf_rate_limit_per_minute=int(os.environ.get("PDF_RATE_LIMIT_PER_MINUTE", DEFAULT_PDF_RATE_LIMIT_PER_MINUTE)),
        # FLY_APP_NAME is set by the platform on every Fly machine.
        trust_fly_client_ip=_flag("TRUST_FLY_CLIENT_IP", default=bool(os.environ.get("FLY_APP_NAME"))),
        inference_queue_size=int(os.environ.get("INFERENCE_QUEUE_SIZE", DEFAULT_INFERENCE_QUEUE_SIZE)),
        inference_wait_seconds=float(os.environ.get("INFERENCE_WAIT_SECONDS", DEFAULT_INFERENCE_WAIT_SECONDS)),
        staff_password=os.environ.get("STAFF_PASSWORD") or None,
        staff_session_hours=float(os.environ.get("STAFF_SESSION_HOURS", DEFAULT_STAFF_SESSION_HOURS)),
        staff_login_per_minute=int(os.environ.get("STAFF_LOGIN_PER_MINUTE", DEFAULT_STAFF_LOGIN_PER_MINUTE)),
        staff_login_failures_per_minute=int(
            os.environ.get("STAFF_LOGIN_FAILURES_PER_MINUTE", DEFAULT_STAFF_LOGIN_FAILURES_PER_MINUTE)
        ),
        staff_cookie_secure=_flag("STAFF_COOKIE_SECURE", default=True),
        anovator_endpoint=os.environ.get("ANOVATOR_ENDPOINT") or None,
    )


def require_private_salt(settings: Settings, *, is_demo_population: bool) -> None:
    """Refuse to serve centre records under the public demo salt.

    Client ids are keyed digests of the client's name. With the salt that is
    printed in this repository anyone could compute the id of a named person
    and read that person's scans.
    """
    if is_demo_population or settings.client_id_salt != DEMO_SALT:
        return
    raise RuntimeError(
        "CLIENT_ID_SALT is not set (or is the public demo salt) while serving a population other than the "
        "bundled demo. Set CLIENT_ID_SALT to a secret value before starting the API."
    )


def require_strong_staff_password(settings: Settings) -> None:
    """Refuse a staff password short enough to be guessed.

    It is shared and is all that stands between the public and real scans.
    Unset is fine: staff access is then off.
    """
    if not settings.staff_password or len(settings.staff_password) >= MIN_STAFF_PASSWORD_LENGTH:
        return
    raise RuntimeError(
        f"STAFF_PASSWORD is shorter than {MIN_STAFF_PASSWORD_LENGTH} characters. Set it to a random value of at least "
        f"{MIN_STAFF_PASSWORD_LENGTH} characters, or leave it unset to switch staff access off."
    )
