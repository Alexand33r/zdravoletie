"""Read one scan from an Anovator report link.

A report link carries the scan's id. The report page loads its data with one
request to the vendor's site, and this module makes the same request. Only the
model inputs, sex, age, the scan date and the printed bodyAge are kept. Names,
contact details and image links are discarded here and never leave this
module.

The endpoint is not a documented interface. It can change without notice, so
every step fails with a reason a person can act on.
"""

from __future__ import annotations

import json
import math
import re
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any
from urllib.parse import parse_qs, urlsplit

REPORT_HOSTS = frozenset({"anovator.com", "www.anovator.com"})
ENDPOINT = "https://www.anovator.com/BodyExamAction!getById.msg?id={report_id}"
REPORT_ID = re.compile(r"\d{6,20}")
TIMEOUT_SECONDS = 10.0
MAX_RESPONSE_BYTES = 512 * 1024
MAX_LINK_CHARS = 300

# Engineered from the two pose blocks, which arrive as JSON text inside the scan.
FRONT_POSE = {"front_shoulder_angle": "shoulderAngle", "front_left_leg_angle": "leftLegAngle",
              "front_right_leg_angle": "rightLegAngle"}
SIDE_POSE = {"side_hunchback_risk": "humpbackRisk", "side_left_leg_angle": "leftLegAngle",
             "side_right_leg_angle": "rightLegAngle"}


class AnovatorError(Exception):
    """Why a link could not be turned into a scan. `kind` is stable for callers."""

    def __init__(self, kind: str, message: str) -> None:
        super().__init__(message)
        self.kind = kind


@dataclass(frozen=True)
class LinkedScan:
    sex: str | None
    age: float | None
    body_age: float | None
    scanned_on: date | None
    features: dict[str, float | None]


Fetcher = Callable[[str], Mapping[str, Any]]


def parse_report_id(link: str) -> str:
    """The scan id from a report link, or from the id typed on its own.

    Nothing else from the link is used, so it cannot point the request at
    another host or path.
    """
    text = link.strip()
    if len(text) > MAX_LINK_CHARS:
        raise AnovatorError("bad_link", "The link is too long to be an Anovator report link.")
    if REPORT_ID.fullmatch(text):
        return text
    parts = urlsplit(text if "//" in text else f"https://{text}")
    if parts.scheme not in ("http", "https") or (parts.hostname or "").lower() not in REPORT_HOSTS:
        raise AnovatorError("bad_link", "This is not an Anovator report link.")
    candidates = parse_qs(parts.query).get("id", [])
    if len(candidates) != 1 or not REPORT_ID.fullmatch(candidates[0]):
        raise AnovatorError("bad_link", "The link has no scan id.")
    return candidates[0]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def fetch_report(report_id: str, endpoint: str = ENDPOINT) -> Mapping[str, Any]:
    """The scan record for an id, as the vendor's site returns it.

    `endpoint` exists so tests can point at a local stand-in.
    """
    if not REPORT_ID.fullmatch(report_id):
        raise AnovatorError("bad_link", "The link has no scan id.")
    request = urllib.request.Request(
        endpoint.format(report_id=report_id), data=b"", method="POST",
        headers={"User-Agent": "Mozilla/5.0 (compatible; zdravoletie)", "Accept": "application/json"},
    )
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read(MAX_RESPONSE_BYTES + 1)
    except urllib.error.HTTPError as error:
        raise AnovatorError("unreachable", f"Anovator answered with status {error.code}.") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise AnovatorError("unreachable", "Anovator did not answer.") from None
    if len(body) > MAX_RESPONSE_BYTES:
        raise AnovatorError("malformed", "Anovator's answer is larger than a scan record.")
    try:
        payload = json.loads(body)
    except ValueError:
        raise AnovatorError("malformed", "Anovator's answer is not a scan record.") from None
    record = payload.get("DATA") if isinstance(payload, dict) else None
    if not isinstance(record, dict) or not record:
        raise AnovatorError("not_found", "Anovator has no scan under this id.")
    return record


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, str):
        value = value.strip()
        if not value:
            return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _pose(record: Mapping[str, Any], key: str) -> Mapping[str, Any]:
    block = record.get(key)
    if isinstance(block, str) and block.strip():
        try:
            block = json.loads(block)
        except ValueError:
            return {}
    return block if isinstance(block, dict) else {}


def _scan_date(record: Mapping[str, Any]) -> date | None:
    created = _number(record.get("gmtCreate"))
    if created is None or created <= 0:
        return None
    try:
        return datetime.fromtimestamp(created / 1000, tz=UTC).date()
    except (OverflowError, OSError, ValueError):
        return None


def extract_scan(record: Mapping[str, Any], raw_features: list[str]) -> LinkedScan:
    """Keep the model inputs and the four facts a report shows. Drop the rest."""
    front, side = _pose(record, "bodyDetect"), _pose(record, "sideBodyDetect")
    features: dict[str, float | None] = {}
    for name in raw_features:
        if name in FRONT_POSE:
            features[name] = _number(front.get(FRONT_POSE[name]))
        elif name in SIDE_POSE:
            features[name] = _number(side.get(SIDE_POSE[name]))
        else:
            features[name] = _number(record.get(name))
    sex = record.get("sex")
    return LinkedScan(
        sex=sex if sex in ("F", "M") else None,
        age=_number(record.get("age")),
        body_age=_number(record.get("bodyAge")),
        scanned_on=_scan_date(record),
        features=features,
    )


def read_link(link: str, raw_features: list[str], fetch: Fetcher = fetch_report) -> LinkedScan:
    return extract_scan(fetch(parse_report_id(link)), raw_features)
