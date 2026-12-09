"""Shared output helpers: deterministic JSON writing and artefact records for manifests."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .fetch import sha256_file


def write_json(path: Path, obj: Any, *, compact: bool = False) -> None:
    """Write JSON deterministically (key order as given, UTF-8, trailing newline)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, ensure_ascii=False, separators=(",", ":")) if compact else \
        json.dumps(obj, ensure_ascii=False, indent=2)
    path.write_text(text + "\n", encoding="utf-8")


def artefact(data_root: Path, rel: str, role: str) -> dict[str, Any]:
    path = data_root / rel
    return {"path": rel, "sha256": sha256_file(path), "bytes": path.stat().st_size, "role": role}


def remove_stale(directory: Path, keep: set[str], pattern: str = "*.json") -> None:
    """Delete outputs from a previous build that this build no longer produces."""
    if not directory.is_dir():
        return
    for p in directory.glob(pattern):
        if p.name not in keep:
            p.unlink()
