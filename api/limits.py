"""Request body size limit, as ASGI middleware.

The framework reads and parses a whole JSON body before it validates anything,
so the limit has to sit in front of it. A scan with every input is a few
kilobytes; nothing this API accepts comes near the limit.
"""

from __future__ import annotations

import json
from dataclasses import dataclass

from starlette.types import ASGIApp, Message, Receive, Scope, Send

PAYLOAD_TOO_LARGE = 413


@dataclass
class _Exchange:
    """What has happened on one request so far."""

    received: int = 0
    rejected: bool = False
    response_started: bool = False
    refusal_sent: bool = False


def declared_length(scope: Scope) -> int | None:
    """The Content-Length header as a number, or None when absent or malformed."""
    for name, value in scope.get("headers", []):
        if name == b"content-length":
            try:
                return int(value)
            except ValueError:
                return None
    return None


class BodySizeLimitMiddleware:
    """Answers 413 to a body above `max_bytes`.

    A request that declares its length is refused before any of it is read. A
    streamed body without Content-Length is counted as it arrives and cut off
    at the limit, so at most `max_bytes` plus one chunk is ever held.
    """

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        declared = declared_length(scope)
        if declared is not None and declared > self.max_bytes:
            await self._refuse(send)
            return

        exchange = _Exchange()

        async def counting_receive() -> Message:
            message = await receive()
            if message["type"] == "http.request":
                exchange.received += len(message.get("body", b""))
                if exchange.received > self.max_bytes:
                    exchange.rejected = True
                    # The application sees the client going away and stops reading.
                    return {"type": "http.disconnect"}
            return message

        async def guarded_send(message: Message) -> None:
            if exchange.rejected and not exchange.response_started:
                # Whatever the application answers to the cut-off body is
                # replaced by the refusal. A response already under way
                # cannot change its status and is left to finish.
                await self._refuse_once(exchange, send)
                return
            if message["type"] == "http.response.start":
                exchange.response_started = True
            await send(message)

        try:
            await self.app(scope, counting_receive, guarded_send)
        except Exception:
            if not exchange.rejected:
                raise
        if exchange.rejected:
            await self._refuse_once(exchange, send)

    async def _refuse_once(self, exchange: _Exchange, send: Send) -> None:
        if exchange.refusal_sent or exchange.response_started:
            return
        exchange.refusal_sent = True
        await self._refuse(send)

    async def _refuse(self, send: Send) -> None:
        body = json.dumps({"detail": f"Request body too large. The limit is {self.max_bytes} bytes."}).encode("utf-8")
        await send({
            "type": "http.response.start",
            "status": PAYLOAD_TOO_LARGE,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode("ascii")),
                (b"connection", b"close"),
            ],
        })
        await send({"type": "http.response.body", "body": body})
