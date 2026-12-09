"""JSON Schema validation against the shared schemas in ``/schema``."""

from __future__ import annotations

import json
from functools import cache, lru_cache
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


def _inline(node: Any, doc_url: str, stack: tuple[str, ...] = ()) -> Any:
    """Return ``node`` with every resolvable, non-recursive ``$ref`` replaced by its target.

    Validating hundreds of thousands of bundled records spent most of its time resolving
    ``$ref`` through the registry on every field. Inlining once per schema gives the same
    result (a ``$ref`` with sibling keywords becomes ``allOf``, as in 2020-12); a recursive
    reference is left as ``$ref`` and still resolved by the registry."""
    if isinstance(node, list):
        return [_inline(x, doc_url, stack) for x in node]
    if not isinstance(node, dict):
        return node
    out = {k: _inline(v, doc_url, stack) for k, v in node.items() if k != "$ref"}
    ref = node.get("$ref")
    if not isinstance(ref, str):
        return out
    target_doc, _, pointer = ref.partition("#")
    url = BASE + target_doc if target_doc else doc_url
    key = f"{url}#{pointer}"
    if key in stack:
        out["$ref"] = url + ("#" + pointer if pointer else "")
        return out
    target: Any = _registry().get_or_retrieve(url).value.contents
    for part in filter(None, pointer.split("/")):
        target = target[part.replace("~1", "/").replace("~0", "~")]
    resolved = _inline({k: v for k, v in target.items() if k not in ("$id", "$schema")}, url, stack + (key,))
    if not out:
        return resolved
    out.setdefault("allOf", []).append(resolved)
    return out


@cache
def _validator(name: str) -> Draft202012Validator:
    schema = _registry().get_or_retrieve(BASE + name).value.contents
    inlined = _inline(schema, BASE + name)
    inlined["$id"] = BASE + name
    return Draft202012Validator(inlined, registry=_registry(), format_checker=FormatChecker())


def schema_errors(instance: Any, schema: str) -> list[str]:
    """Readable JSON Schema errors for ``instance`` (empty if valid)."""
    v = _validator(schema)
    if v.is_valid(instance):
        return []
    errors = sorted(v.iter_errors(instance), key=lambda e: list(e.absolute_path))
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


def _flat_object_schema(schema: dict[str, Any]) -> bool:
    """True if a schema's only object-level constraints are type, properties, required and
    additionalProperties: false (no allOf/if/oneOf etc. linking properties)."""
    meta = {"$id", "$schema", "title", "description", "type", "properties", "required", "additionalProperties"}
    return schema.get("type") == "object" and schema.get("additionalProperties") is False and set(schema) <= meta


def records_schema_errors(records: list[Any], schema: str) -> dict[int, str]:
    """First schema error of each invalid record, keyed by index (empty if all are valid).

    Equivalent to running :func:`schema_errors` on every record, but for schemas whose
    top level is a flat object (see ``_flat_object_schema``) each distinct property value is
    validated once: bundled columnar partitions repeat the same values across hundreds of
    thousands of records. Other schemas fall back to per-record validation."""
    v = _validator(schema)
    top = v.schema
    if not _flat_object_schema(top):
        out = {}
        for i, r in enumerate(records):
            errs = schema_errors(r, schema)
            if errs:
                out[i] = errs[0]
        return out
    props: dict[str, Any] = top.get("properties", {})
    required = top.get("required", [])
    prop_validators = {k: v.evolve(schema=s) for k, s in props.items()}
    cache: dict[str, dict[Any, str | None]] = {k: {} for k in props}
    out: dict[int, str] = {}
    for i, r in enumerate(records):
        if not isinstance(r, dict):
            out[i] = schema_errors(r, schema)[0]
            continue
        missing = [k for k in required if k not in r]
        if missing:
            out[i] = f"/: {missing[0]!r} is a required property"
            continue
        extra = sorted(k for k in r if k not in props)
        if extra:
            out[i] = f"/: Additional properties are not allowed ({extra[0]!r} was unexpected)"
            continue
        for k in sorted(r):
            val = r[k]
            key = (type(val).__name__, val) if isinstance(val, (str, int, float, bool)) or val is None \
                else json.dumps(val, sort_keys=True)
            c = cache[k]
            if key not in c:
                pv = prop_validators[k]
                if pv.is_valid(val):
                    c[key] = None
                else:
                    e = sorted(pv.iter_errors(val), key=lambda e: list(e.absolute_path))[0]
                    c[key] = f"/{'/'.join(map(str, [k, *e.absolute_path]))}: {e.message}"
            if c[key] is not None:
                out[i] = c[key]  # type: ignore[assignment]
                break
    return out
