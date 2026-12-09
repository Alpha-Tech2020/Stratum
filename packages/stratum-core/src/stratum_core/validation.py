"""JSON Schema validation against the shared schemas in ``/schema``."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource

from .paths import data_dir, schema_dir

BASE = "https://stratum.local/schema/"


class SchemaValidationError(ValueError):
    def __init__(self, schema: str, errors: list[str], where: str = "") -> None:
        self.schema = schema
        self.errors = errors
        loc = f" ({where})" if where else ""
        super().__init__(f"{schema}{loc}: " + "; ".join(errors[:10]))


@lru_cache(maxsize=1)
def _registry() -> Registry:
    resources = []
    for path in sorted(schema_dir().glob("*.schema.json")):
        doc = json.loads(path.read_text())
        resources.append((doc["$id"], Resource.from_contents(doc)))
    return Registry().with_resources(resources)


@lru_cache(maxsize=None)
def _validator(name: str) -> Draft202012Validator:
    schema = _registry().get_or_retrieve(BASE + name).value.contents
    return Draft202012Validator(schema, registry=_registry(), format_checker=FormatChecker())


def schema_errors(instance: Any, schema: str) -> list[str]:
    """Readable JSON Schema errors for ``instance`` (empty if valid)."""
    errors = sorted(_validator(schema).iter_errors(instance), key=lambda e: list(e.absolute_path))
    return [f"/{'/'.join(map(str, e.absolute_path))}: {e.message}" for e in errors]


def validate(instance: Any, schema: str, where: str = "") -> None:
    """Raise SchemaValidationError if ``instance`` does not satisfy ``schema`` (file name)."""
    errors = schema_errors(instance, schema)
    if errors:
        raise SchemaValidationError(schema, errors, where)


def validate_catalog(root: Path | None = None, *, check_index: bool = True) -> dict[str, Any]:
    """Run every integrity check (see ``stratum_core.integrity``) and raise on any problem.

    Returns ``{"sources": ..., "licenses": ..., "manifests": [...], "stats": {...}}``."""
    from .integrity import check_catalog

    report = check_catalog(root or data_dir(), check_index=check_index)
    if report.problems:
        raise SchemaValidationError("catalog", report.problems)
    return {"sources": report.sources, "licenses": report.licenses, "variables": report.variables,
            "manifests": report.manifests,
            "stats": report.stats}
