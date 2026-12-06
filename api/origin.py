"""Marks every response as coming from this application.

The machine stops when idle. While it starts, the hosting proxy answers in its
place with a 502 or 503, and the site retries those. The API has answers of
its own with the same status codes (the model is busy, the scanner vendor did
not answer), which must not be retried as if nothing had been listening. This
header is how the site tells the two apart.
"""

from __future__ import annotations

from starlette.types import ASGIApp, Message, Receive, Scope, Send

HEADER = b"x-zdravoletie-api"


class OriginHeaderMiddleware:
    def __init__(self, app: ASGIApp, version: str) -> None:
        self.app = app
        self.value = version.encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def stamped(message: Message) -> None:
            if message["type"] == "http.response.start":
                message.setdefault("headers", []).append((HEADER, self.value))
            await send(message)

        await self.app(scope, receive, stamped)
