"""STRATUM API.

Phase 1 scope: health check and read-only access to the validated data catalogue. The
web client currently reads the same catalogue as static files; this service is the
seam through which server-side fetching, caching and scheduled refresh will be exposed."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from functools import lru_cache
from importlib.metadata import version
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from stratum_core import SchemaValidationError, validate_catalog
from stratum_core.paths import data_dir

app = FastAPI(title="STRATUM API", version=version("stratum-api"))
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173"],
    allow_methods=["GET"],
)


@lru_cache(maxsize=1)
def _catalog() -> dict[str, Any]:
    return validate_catalog(data_dir())


@app.get("/health")
def health() -> dict[str, Any]:
    checks: dict[str, Any] = {}
    try:
        cat = _catalog()
        checks["catalog"] = {"status": "ok", "layers": len(cat["manifests"])}
    except (SchemaValidationError, OSError, json.JSONDecodeError) as exc:
        checks["catalog"] = {"status": "error", "detail": str(exc)[:500]}
    ok = all(c["status"] == "ok" for c in checks.values())
    return {
        "status": "ok" if ok else "degraded",
        "service": "stratum-api",
        "version": app.version,
        "time": datetime.now(UTC).isoformat(),
        "checks": checks,
    }


@app.get("/v1/catalog/layers")
def list_layers() -> list[dict[str, Any]]:
    return [
        {"id": m["id"], "title": m["title"], "category": m["category"], "data_class": m["data_class"]}
        for m in sorted(_catalog()["manifests"], key=lambda m: m["display"]["z_index"])
    ]


@app.get("/v1/catalog/layers/{layer_id}")
def get_layer(layer_id: str) -> dict[str, Any]:
    for m in _catalog()["manifests"]:
        if m["id"] == layer_id:
            return m
    raise HTTPException(status_code=404, detail=f"unknown layer {layer_id}")


@app.get("/v1/registry/sources")
def sources() -> dict[str, Any]:
    return _catalog()["sources"]


@app.get("/v1/registry/licenses")
def licenses() -> dict[str, Any]:
    return _catalog()["licenses"]


@app.get("/v1/registry/variables")
def variables() -> dict[str, Any]:
    return _catalog()["variables"] or {"variables": []}
