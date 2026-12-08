"""``stratum-data`` command line.

    stratum-data build [--refresh] [--only NAME]   run pipelines, rebuild the index, then validate
    stratum-data validate [--data-root PATH]       run every integrity check (exit 1 on any problem)

``validate`` checks JSON Schema compliance, manifest integrity, artefact sizes and
SHA-256 hashes, entity references, duplicate identifiers, required metadata and index
freshness (see ``stratum_core.integrity``)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from stratum_core import check_catalog
from stratum_core.paths import data_dir

from . import natural_earth
from .catalog import write_index

PIPELINES = {"natural-earth": natural_earth.build}


def _validate(root: Path) -> int:
    report = check_catalog(root)
    if report.problems:
        print(f"catalogue INVALID: {len(report.problems)} problem(s) in {root}", file=sys.stderr)
        for p in report.problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    s = report.stats
    print(f"catalogue valid: {s.get('layers', 0)} layers, {s.get('entities', 0)} entities, "
          f"{s.get('observations', 0)} observations, {s.get('artefacts_verified', 0)} artefact hashes verified")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="stratum-data")
    parser.add_argument("--data-root", type=Path, default=None, help="data directory (default: <repo>/data)")
    sub = parser.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("--refresh", action="store_true", help="re-download raw inputs")
    b.add_argument("--only", choices=sorted(PIPELINES))
    sub.add_parser("validate")
    args = parser.parse_args(argv)
    root = (args.data_root or data_dir()).resolve()
    if args.cmd == "build":
        for name, fn in PIPELINES.items():
            if args.only and name != args.only:
                continue
            print(json.dumps(fn(root, refresh=args.refresh), indent=2))
        print(f"wrote {write_index(root)}")
    return _validate(root)


if __name__ == "__main__":
    raise SystemExit(main())
