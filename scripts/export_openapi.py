"""Write api/openapi.json from the application.

    python scripts/export_openapi.py           write the file
    python scripts/export_openapi.py --check   fail if the committed file is stale

The web client's TypeScript types are generated from this file.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

from api.main import create_app  # noqa: E402

TARGET = REPO_ROOT / "api" / "openapi.json"


def render() -> str:
    return json.dumps(create_app().openapi(), indent=2, ensure_ascii=False, sort_keys=True) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    text = render()
    if args.check:
        if TARGET.read_text(encoding="utf-8") != text:
            print("api/openapi.json is stale; run scripts/export_openapi.py", file=sys.stderr)
            return 1
        print("api/openapi.json is up to date")
        return 0
    TARGET.write_text(text, encoding="utf-8")
    print(f"wrote {TARGET.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
