"""Opaque, stable identifiers for clients and scans.

The API never returns a name, an email address or a platform id. Identifiers
are keyed HMAC digests, so they are stable across restarts and cannot be
reversed or recomputed without the salt.
"""

from __future__ import annotations

import hashlib
import hmac

DIGEST_CHARS = 12


def pseudonym(prefix: str, value: str, salt: str) -> str:
    digest = hmac.new(salt.encode("utf-8"), value.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{prefix}_{digest[:DIGEST_CHARS]}"
