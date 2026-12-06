"""Fixed-window rate limits: per client address for the endpoints that run the model, and across
all clients for wrong staff passwords."""

from __future__ import annotations

import ipaddress
import math
import threading
import time
from collections.abc import Callable

from fastapi import HTTPException, Request, status

WINDOW_SECONDS = 60.0
# Upper bound on tracked addresses within one window. Past it, addresses not
# seen yet in the window share one bucket, so memory stays bounded.
MAX_TRACKED_KEYS = 50_000
OVERFLOW_KEY = "overflow"
UNKNOWN_KEY = "unknown"
IPV6_BUCKET_PREFIX = 64
FLY_CLIENT_IP_HEADER = "fly-client-ip"


class RateLimiter:
    """Counts requests per key in windows of WINDOW_SECONDS shared by all keys.

    All counters are dropped together when a new window starts, so there is no
    per-key expiry and nothing ever scans the table.
    """

    def __init__(
        self, limit_per_minute: int, max_keys: int = MAX_TRACKED_KEYS, clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.limit = limit_per_minute
        self.max_keys = max_keys
        self._clock = clock
        self._lock = threading.Lock()
        self._window = -1
        self._counts: dict[str, int] = {}

    def check(self, key: str, now: float | None = None) -> None:
        """Count one request for `key`. Raises 429 when the window is full."""
        if self.limit <= 0:
            return
        moment, window = self._moment(now)
        if self._add(key, window) > self.limit:
            raise self._refusal(window, moment)

    def refuse_when_full(self, key: str, now: float | None = None) -> None:
        """Raise 429 when `key` has used up the window, without counting anything."""
        if self.limit <= 0:
            return
        moment, window = self._moment(now)
        with self._lock:
            self._roll(window)
            count = self._counts.get(key, 0)
        if count >= self.limit:
            raise self._refusal(window, moment)

    def record(self, key: str, now: float | None = None) -> None:
        """Count one event for `key` without refusing it; refuse_when_full refuses the next."""
        if self.limit <= 0:
            return
        _, window = self._moment(now)
        self._add(key, window)

    def _moment(self, now: float | None) -> tuple[float, int]:
        moment = self._clock() if now is None else now
        return moment, math.floor(moment / WINDOW_SECONDS)

    def _roll(self, window: int) -> None:
        if window != self._window:
            self._window = window
            self._counts = {}

    def _add(self, key: str, window: int) -> int:
        with self._lock:
            self._roll(window)
            if key not in self._counts and len(self._counts) >= self.max_keys:
                key = OVERFLOW_KEY
            count = self._counts.get(key, 0) + 1
            self._counts[key] = count
        return count

    @staticmethod
    def _refusal(window: int, moment: float) -> HTTPException:
        retry_after = max(1, math.ceil((window + 1) * WINDOW_SECONDS - moment))
        return HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Try again shortly.",
            headers={"Retry-After": str(retry_after)},
        )

    def tracked_keys(self) -> int:
        with self._lock:
            return len(self._counts)


def address_bucket(address: str) -> str | None:
    """The rate-limit bucket of an IP address, or None when it is not one.

    An IPv6 customer is routinely handed a whole /64, so single addresses
    would give one client an unlimited supply of buckets.
    """
    try:
        parsed = ipaddress.ip_address(address.strip())
    except ValueError:
        return None
    if isinstance(parsed, ipaddress.IPv4Address):
        return str(parsed)
    if parsed.ipv4_mapped is not None:
        return str(parsed.ipv4_mapped)
    network = ipaddress.ip_network((parsed, IPV6_BUCKET_PREFIX), strict=False)
    return f"{network.network_address}/{IPV6_BUCKET_PREFIX}"


def client_key(request: Request, *, trust_fly_client_ip: bool) -> str:
    """Whom to count a request against.

    Fly-Client-IP when the API runs behind Fly's proxy, which sets it on every
    request, otherwise the address of the socket peer. X-Forwarded-For is never
    read: its first entry is whatever the client chose to send.
    """
    if trust_fly_client_ip:
        bucket = address_bucket(request.headers.get(FLY_CLIENT_IP_HEADER, ""))
        if bucket is not None:
            return bucket
    peer = request.client.host if request.client else ""
    return address_bucket(peer) or peer or UNKNOWN_KEY
