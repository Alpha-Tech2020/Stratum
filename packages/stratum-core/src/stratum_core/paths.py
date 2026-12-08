"""Repository path resolution.

The schema and data directories live at the repository root and are shared with the
web client. ``STRATUM_ROOT`` overrides discovery (e.g. in containers)."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def repo_root() -> Path:
    env = os.environ.get("STRATUM_ROOT")
    if env:
        return Path(env).resolve()
    here = Path(__file__).resolve()
    for parent in here.parents:
        if (parent / "schema" / "common.schema.json").is_file() and (parent / "data").is_dir():
            return parent
    raise RuntimeError("Cannot locate STRATUM repository root; set STRATUM_ROOT.")


def schema_dir() -> Path:
    return repo_root() / "schema"


def data_dir() -> Path:
    return repo_root() / "data"
