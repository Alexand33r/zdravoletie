"""A local stand-in for the scanner vendor's site, used by the end-to-end tests.

    python tests/vendor_stand_in.py 8765

Answers every POST with one invented scan record in the vendor's shape,
including the kind of fields that identify a person, so the tests can check
that none of them come out of the API.
"""

from __future__ import annotations

import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# Invented: the report id every staff test uses.
FAKE_REPORT_ID = "100000000000001"

RECORD = {
    "id": int(FAKE_REPORT_ID), "name": "Private Person", "email": "private@example.org", "phone": "0888123456",
    "ip": "203.0.113.7", "bodyImage": "https://img.example.org/front.jpg", "gymName": "Some Centre",
    "sex": "F", "age": 34, "bodyAge": 36, "gmtCreate": 1736942400000,
    "fat": 22.5, "muscle": 41.0, "fatTrunk": 6.1, "fatLeftArm": 0.6, "fatRightArm": 0.6, "fatLeftLeg": 1.9,
    "fatRightLeg": 1.9, "weight": 64.0, "height": 168.0, "waist": 74.0, "hips": 98.0, "upperBody": 88, "lowerBody": 86,
    "bodyDetect": json.dumps({"shoulderAngle": 1.5, "leftLegAngle": 178.2, "rightLegAngle": 179.0}),
    "sideBodyDetect": json.dumps({"humpbackRisk": 3, "leftLegAngle": 176.0, "rightLegAngle": 177.5}),
}


class Handler(BaseHTTPRequestHandler):
    def _send(self, payload: dict[str, object]) -> None:
        body = json.dumps(payload).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        self._send({"status": "ok"})

    def do_POST(self) -> None:
        self._send({"DATA": RECORD})

    def log_message(self, *args: object) -> None:
        return


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
