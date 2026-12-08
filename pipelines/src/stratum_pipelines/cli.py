"""``stratum-data`` command line.

    stratum-data build [--refresh]   run all pipelines, then rebuild the catalogue index
    stratum-data validate            validate registers, manifests and the index
"""

from __future__ import annotations

import argparse
import json
import sys

from stratum_core.paths import data_dir

from . import natural_earth
from .catalog import build_index, write_index

PIPELINES = {"natural-earth": natural_earth.build}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="stratum-data")
    sub = parser.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("--refresh", action="store_true", help="re-download raw inputs")
    b.add_argument("--only", choices=sorted(PIPELINES))
    sub.add_parser("validate")
    args = parser.parse_args(argv)
    root = data_dir()
    if args.cmd == "build":
        for name, fn in PIPELINES.items():
            if args.only and name != args.only:
                continue
            print(json.dumps(fn(root, refresh=args.refresh), indent=2))
        print(f"wrote {write_index(root)}")
        return 0
    index = build_index(root)
    on_disk = json.loads((root / "catalog" / "index.json").read_text())
    if on_disk != index:
        print("catalog/index.json is stale; run `stratum-data build`", file=sys.stderr)
        return 1
    print(f"catalogue valid: {len(index['layers'])} layers")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
