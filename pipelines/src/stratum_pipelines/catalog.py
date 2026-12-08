"""Catalogue index generation. The index is the entry point clients read."""

from __future__ import annotations

import json
from pathlib import Path

from stratum_core import validate, validate_catalog


def build_index(data_root: Path) -> dict:
    result = validate_catalog(data_root)
    manifests = sorted(result["manifests"], key=lambda m: (m["display"]["z_index"], m["id"]))
    index = {
        "schema_version": "1.0",
        "generated_by": "stratum_pipelines.catalog",
        "layers": [{"id": m["id"], "manifest": f"catalog/layers/{m['id']}.manifest.json"} for m in manifests],
    }
    validate(index, "catalog-index.schema.json")
    return index


def write_index(data_root: Path) -> Path:
    path = data_root / "catalog" / "index.json"
    path.write_text(json.dumps(build_index(data_root), indent=2) + "\n")
    return path
