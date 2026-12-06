"""Error responses that do not depend on what the client sent."""

from __future__ import annotations

from typing import Any

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from api.engine import EngineBusy

UNPROCESSABLE = 422
SERVICE_UNAVAILABLE = 503
# A location names the field at fault, and field names come from the client.
MAX_LOCATION_PART_CHARS = 80
MAX_REPORTED_ERRORS = 50


def _location(parts: tuple[Any, ...]) -> list[int | str]:
    return [part if isinstance(part, int) else str(part)[:MAX_LOCATION_PART_CHARS] for part in parts]


def validation_errors(error: RequestValidationError) -> list[dict[str, Any]]:
    """Location, message and type of the validation errors.

    The framework's default answer also echoes the offending input and a
    context object. A body may carry NaN or Infinity, which cannot be written
    as JSON, and an echoed input can be as large as the request, so both are
    left out and the answer stays small whatever was sent.
    """
    return [
        {"loc": _location(tuple(item.get("loc", ()))), "msg": str(item.get("msg", "")), "type": str(item.get("type", ""))}
        for item in error.errors()[:MAX_REPORTED_ERRORS]
    ]


async def validation_error_response(request: Request, error: RequestValidationError) -> JSONResponse:
    return JSONResponse(status_code=UNPROCESSABLE, content={"detail": validation_errors(error)})


async def engine_busy_response(request: Request, error: EngineBusy) -> JSONResponse:
    return JSONResponse(
        status_code=SERVICE_UNAVAILABLE,
        content={"detail": "The model is busy. Try again shortly."},
        headers={"Retry-After": str(error.retry_after_seconds)},
    )
