"""Catalogue index generation. The index is the entry point clients read."""

from __future__ import annotations

import json
from pathlib import Path

from stratum_core import catalog_index, validate, validate_catalog


def build_index(data_root: Path) -> dict:
    # Everything except index freshness must already hold: the index is being rebuilt.
    result = validate_catalog(data_root, check_index=False)
    index = catalog_index(result["manifests"])
    validate(index, "catalog-index.schema.json")
    return index


def write_index(data_root: Path) -> Path:
    path = data_root / "catalog" / "index.json"
    path.write_text(json.dumps(build_index(data_root), indent=2) + "\n")
    return path
