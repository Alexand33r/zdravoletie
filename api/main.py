"""Application factory.

    uvicorn api.main:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import os
import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from functools import partial

os.environ.setdefault("MPLBACKEND", "Agg")

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from api import __version__
from api.engine import Engine, EngineBusy
from api.errors import engine_busy_response, validation_error_response
from api.limits import BodySizeLimitMiddleware
from api.origin import OriginHeaderMiddleware
from api.ratelimit import RateLimiter
from api.routes import public, records
from api.security_headers import SecurityHeadersMiddleware
from api.settings import Settings, load_settings, require_private_salt, require_strong_staff_password
from api.staff import staff
from core import anovator, paths

logger = logging.getLogger("zdravoletie.api")

DESCRIPTION = """
Serves a surrogate model of Anovator's proprietary bodyAge score.

The model approximates a third-party score. It is not a validated measure of
biological age. On clients it has not seen, its typical error is lower than
that of the average for everyone (the training data's mean age gap) on most
grouped cross-validation splits, but it explains little of the variation (R2
about 0.2 against that average). Treat every prediction and attribution as a
description of how the score behaves.

No response contains a name, an email address or an image link.

The routes under /staff need a session. They read one scan from an Anovator
report link, keep the model inputs and discard everything else.
"""


def staff_session_key(settings: Settings) -> bytes:
    """The key staff sessions are signed with.

    Derived from the staff password and the pseudonym salt, so a session
    survives a restart (the machine stops when idle) and ends when either
    secret changes. Without a password there are no sessions and the key is
    random.
    """
    if not settings.staff_password:
        return secrets.token_bytes(32)
    return hmac.new(settings.client_id_salt.encode(), b"staff-session:" + settings.staff_password.encode(), hashlib.sha256).digest()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        require_private_salt(settings, is_demo_population=paths.is_demo_population())
        require_strong_staff_password(settings)
        engine = Engine(
            salt=settings.client_id_salt,
            queue_size=settings.inference_queue_size,
            wait_seconds=settings.inference_wait_seconds,
        )
        app.state.engine = engine
        logger.info("loaded %d scans (%s), %d features", len(engine.scans), engine.dataset_kind, len(engine.features))
        yield

    app = FastAPI(
        title="Zdravoletie API",
        version=__version__,
        description=DESCRIPTION,
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.rate_limiter = RateLimiter(settings.rate_limit_per_minute)
    app.state.pdf_rate_limiter = RateLimiter(settings.pdf_rate_limit_per_minute)
    app.state.login_rate_limiter = RateLimiter(settings.staff_login_per_minute)
    app.state.login_failure_limiter = RateLimiter(settings.staff_login_failures_per_minute)
    app.state.staff_key = staff_session_key(settings)
    app.state.report_fetcher = (
        partial(anovator.fetch_report, endpoint=settings.anovator_endpoint)
        if settings.anovator_endpoint else anovator.fetch_report
    )
    app.add_exception_handler(RequestValidationError, validation_error_response)
    app.add_exception_handler(EngineBusy, engine_busy_response)
    # The middleware added last runs first. The size limit sits inside CORS so
    # that a browser can read the 413, and outside everything that reads a body.
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_body_bytes)
    # Outermost but for CORS, so refusals from the layers inside carry the mark too.
    app.add_middleware(OriginHeaderMiddleware, version=__version__)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_allow_origins),
        allow_origin_regex=settings.cors_allow_origin_regex,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
        max_age=600,
    )
    # Outermost, so every answer carries them, CORS preflights included.
    app.add_middleware(SecurityHeadersMiddleware)
    app.include_router(public)
    app.include_router(records)
    app.include_router(staff)
    return app


app = create_app()
