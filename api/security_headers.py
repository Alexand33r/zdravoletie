"""Security headers on every response.

The API answers with JSON and PDFs, never with a page of its own, so its
content security policy allows nothing to load and nothing to frame it. A
browser that is sent straight to an API address therefore cannot be made to
run anything from it.

The interactive documentation FastAPI serves at /docs and /redoc is the
exception: those pages are HTML that loads Swagger UI and ReDoc from a CDN
and runs an inline script, so they are left without the policy and keep
working. They show the public OpenAPI document and nothing else.
"""

from __future__ import annotations

from starlette.types import ASGIApp, Message, Receive, Scope, Send

CONTENT_SECURITY_POLICY = b"default-src 'none'; frame-ancestors 'none'"
# FastAPI's defaults for docs_url, its OAuth redirect page, and redoc_url.
DOCUMENTATION_PATHS = frozenset({"/docs", "/docs/oauth2-redirect", "/redoc"})

# Two years, for this host only: no includeSubDomains (the host is a fly.dev subdomain) and no preload.
STRICT_TRANSPORT_SECURITY = b"max-age=63072000"

HEADERS = (
    (b"x-content-type-options", b"nosniff"),
    (b"referrer-policy", b"no-referrer"),
    (b"strict-transport-security", STRICT_TRANSPORT_SECURITY),
)


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        added = HEADERS if scope["path"] in DOCUMENTATION_PATHS else (*HEADERS, (b"content-security-policy", CONTENT_SECURITY_POLICY))

        async def stamped(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = message.setdefault("headers", [])
                present = {name.lower() for name, _ in headers}
                headers.extend(header for header in added if header[0] not in present)
            await send(message)

        await self.app(scope, receive, stamped)
