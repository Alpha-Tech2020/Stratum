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


def validate(instance: Any, schema: str, where: str = "") -> None:
    """Raise SchemaValidationError if ``instance`` does not satisfy ``schema`` (file name)."""
    errors = sorted(_validator(schema).iter_errors(instance), key=lambda e: list(e.absolute_path))
    if errors:
        raise SchemaValidationError(
            schema, [f"/{'/'.join(map(str, e.absolute_path))}: {e.message}" for e in errors], where
        )


def _load(path: Path) -> Any:
    return json.loads(path.read_text())


def validate_catalog(root: Path | None = None) -> dict[str, Any]:
    """Validate registers, every layer manifest and their cross-references.

    Returns ``{"sources": ..., "licenses": ..., "manifests": [...]}`` on success."""
    root = root or data_dir()
    sources = _load(root / "registry" / "sources.json")
    licenses = _load(root / "registry" / "licenses.json")
    validate(sources, "sources.schema.json", "registry/sources.json")
    validate(licenses, "licenses.schema.json", "registry/licenses.json")
    license_ids = {lic["id"] for lic in licenses["licenses"]}
    source_ids = {src["id"] for src in sources["sources"]}
    problems: list[str] = []
    for src in sources["sources"]:
        if src["license_id"] not in license_ids:
            problems.append(f"source {src['id']} references unknown licence {src['license_id']}")

    manifests = []
    seen: set[str] = set()
    for path in sorted((root / "catalog" / "layers").glob("*.manifest.json")):
        manifest = _load(path)
        rel = path.relative_to(root).as_posix()
        validate(manifest, "layer-manifest.schema.json", rel)
        if manifest["id"] in seen:
            problems.append(f"duplicate layer id {manifest['id']}")
        seen.add(manifest["id"])
        if path.name != f"{manifest['id']}.manifest.json":
            problems.append(f"{rel}: file name must be <id>.manifest.json")
        for sid in manifest["source_ids"]:
            if sid not in source_ids:
                problems.append(f"{rel}: unknown source {sid}")
        for lid in manifest["license_ids"]:
            if lid not in license_ids:
                problems.append(f"{rel}: unknown licence {lid}")
        if manifest["access"]["mode"] != "remote_client":
            for key in ("geometry_path", "entities_path", "observations_path"):
                rel_path = manifest["encoding"].get(key)
                if rel_path and not (root / rel_path).is_file():
                    problems.append(f"{rel}: {key} {rel_path} does not exist")
        for art in manifest.get("provenance", {}).get("artefacts", []):
            if not (root / art["path"]).is_file():
                problems.append(f"{rel}: artefact {art['path']} missing")
        manifests.append(manifest)
    if problems:
        raise SchemaValidationError("catalog", problems)
    return {"sources": sources, "licenses": licenses, "manifests": manifests}
