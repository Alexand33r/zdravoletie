"""Calibrate the prediction intervals and measure their coverage on unseen clients.

    python scripts/export_prediction_intervals.py           write models/prediction_intervals.json
    python scripts/export_prediction_intervals.py --check   fail if the committed file is stale

Needs data/private/Anovator_Biological_Master.csv, which is not distributed.
The output holds aggregates only: half-widths, coverage, widths and counts.

The method and the measurement are described in core/interval_calibration.py.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

from core import paths  # noqa: E402
from core.interval_calibration import build, groups_of, without_provenance  # noqa: E402

__all__ = ["build", "groups_of", "main", "without_provenance"]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--check", action="store_true", help="exit 1 if the committed file differs from a fresh run")
    args = parser.parse_args()
    content = build()
    target = paths.PREDICTION_INTERVALS_PATH
    if args.check:
        committed = json.loads(target.read_text(encoding="utf-8"))
        if without_provenance(committed) != without_provenance(content):
            print(f"stale: {target.name}", file=sys.stderr)
            return 1
        print("prediction intervals are up to date")
        return 0
    target.write_text(json.dumps(content, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {target.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
