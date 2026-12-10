"""Validation equivalence (ADR-030, corrected in Phase 3.V).

Two claims are tested here, on records taken from the committed catalogue and damaged in
deterministic, seeded ways (synthetic test fixtures; nothing is written back to ``data/``):

1. The fast columnar validator ``records_schema_errors`` accepts and rejects exactly the
   records that per-record JSON Schema validation does, with the same first error, for
   every record schema used by bundled partitions.
2. The browser's validator (Ajv, ``apps/web/src/data/validation.ts``) reaches the same
   verdicts as the Python validator. The shared cases live in
   ``schema/tests/validation-equivalence.json``; this test checks the Python side and the
   vitest ``validation.equivalence.test.ts`` checks the browser side against the same file.
   Regenerate the file with ``STRATUM_REGEN_VALIDATION_CASES=1 uv run pytest -k equivalence``.
"""

from __future__ import annotations

import copy
import json
import os
import random
from pathlib import Path
from typing import Any

import pytest

from stratum_core.columnar import expand
from stratum_core.paths import data_dir, repo_root
from stratum_core.validation import records_schema_errors, schema_errors

CASES = repo_root() / "schema" / "tests" / "validation-equivalence.json"


def _manifest(layer: str) -> dict[str, Any]:
    return json.loads((data_dir() / f"catalog/layers/{layer}.manifest.json").read_text(encoding="utf-8"))


def _intel(layer: str, n: int) -> list[dict[str, Any]]:
    m = _manifest(layer)
    part = m["encoding"]["partitions"][0]["path"]
    return expand(json.loads((data_dir() / part).read_text(encoding="utf-8")))[:n]


def _seismic(n: int) -> list[dict[str, Any]]:
    m = _manifest("usgs-earthquakes-m6")
    doc = json.loads((data_dir() / m["encoding"]["partitions"][-1]["path"]).read_text(encoding="utf-8"))
    return doc["events"][:n]


def _observations(n: int) -> list[dict[str, Any]]:
    doc = json.loads((data_dir() / "processed/eia-oil-chokepoints/observations.json").read_text(encoding="utf-8"))
    return doc["observations"][:n]


def _mutations(rec: dict[str, Any], schema: dict[str, Any], rng: random.Random) -> list[tuple[str, dict[str, Any]]]:
    """A spread of damage: missing/extra properties, wrong types, enum and format violations,
    nested damage, and bool/int/float confusions (the cases a value cache could conflate)."""
    out: list[tuple[str, dict[str, Any]]] = []

    def m(label: str, fn) -> None:
        r = copy.deepcopy(rec)
        fn(r)
        out.append((label, r))

    props = schema["properties"]
    req = list(schema.get("required", []))
    if req:
        k = rng.choice(req)
        m(f"drop required {k}", lambda r: r.pop(k, None))
    m("extra top-level property", lambda r: r.__setitem__("unexpected_field", 1))
    for k in rng.sample(sorted(rec), min(4, len(rec))):
        v = rec[k]
        if isinstance(v, bool):
            m(f"{k}: bool -> int", lambda r, k=k: r.__setitem__(k, int(r[k])))
        elif isinstance(v, int):
            m(f"{k}: int -> bool", lambda r, k=k: r.__setitem__(k, True))
            m(f"{k}: int -> float", lambda r, k=k: r.__setitem__(k, float(r[k]) + 0.5))
            m(f"{k}: int -> str", lambda r, k=k: r.__setitem__(k, str(r[k])))
        elif isinstance(v, float):
            m(f"{k}: float -> str", lambda r, k=k: r.__setitem__(k, str(r[k])))
        elif isinstance(v, str):
            m(f"{k}: str -> int", lambda r, k=k: r.__setitem__(k, 7))
            m(f"{k}: str -> empty", lambda r, k=k: r.__setitem__(k, ""))
            m(f"{k}: str -> unknown enum-like", lambda r, k=k: r.__setitem__(k, "zz-not-a-value"))
        elif isinstance(v, dict) and v:
            sub = rng.choice(sorted(v))
            m(f"{k}.{sub}: removed", lambda r, k=k, sub=sub: r[k].pop(sub))
            m(f"{k}: extra nested property", lambda r, k=k: r[k].__setitem__("unexpected_nested", "x"))
            m(f"{k}: null", lambda r, k=k: r.__setitem__(k, None))
        elif isinstance(v, list):
            m(f"{k}: not a list", lambda r, k=k: r.__setitem__(k, {"a": 1}))
            if v and isinstance(v[0], dict):
                m(f"{k}[0]: extra nested property", lambda r, k=k: r[k][0].__setitem__("unexpected_item", 1))
    if "location" in rec and isinstance(rec["location"], dict) and rec["location"].get("point"):
        m("location.point: three numbers", lambda r: r["location"].__setitem__("point", [1.0, 2.0, 3.0]))
        m("location.point: latitude out of range", lambda r: r["location"].__setitem__("point", [10.0, 95.0]))
    for k in ("occurred", "time"):
        if isinstance(rec.get(k), dict) and "start" in rec[k]:
            m(f"{k}.start: not a date", lambda r, k=k: r[k].__setitem__("start", "2026-13-45"))
    if rec.get("sources"):
        m("sources[0].url: not a URI", lambda r: r["sources"][0].__setitem__("url", "not a uri"))
    if "unexpected_field" not in props:
        out.append(("unchanged", copy.deepcopy(rec)))
    return out


def build_cases() -> list[dict[str, Any]]:
    rng = random.Random(20261210)
    groups = [
        ("intel-event.schema.json", _intel("gdelt-events-7d", 12)),
        ("intel-event.schema.json", _intel("ucdp-candidate-events", 12)),
        ("event.schema.json", _seismic(10)),
        ("observation.schema.json", _observations(8)),
    ]
    cases = []
    for schema_name, records in groups:
        schema = json.loads((repo_root() / "schema" / schema_name).read_text(encoding="utf-8"))
        for rec in records:
            for label, r in _mutations(rec, schema, rng):
                cases.append({"schema": schema_name.removesuffix(".schema.json"), "mutation": label, "record": r})
    return cases


@pytest.fixture(scope="module")
def cases() -> list[dict[str, Any]]:
    return build_cases()


def test_fast_validator_matches_per_record_validation_on_seeded_damage(cases):
    by_schema: dict[str, list[dict[str, Any]]] = {}
    for c in cases:
        by_schema.setdefault(c["schema"], []).append(c["record"])
    for schema, records in by_schema.items():
        fast = records_schema_errors(records, f"{schema}.schema.json")
        slow = {i: e[0] for i, r in enumerate(records) if (e := schema_errors(r, f"{schema}.schema.json"))}
        assert set(fast) == set(slow), f"{schema}: verdicts differ for records {sorted(set(fast) ^ set(slow))[:10]}"
        assert all(fast[i] == slow[i] for i in fast), f"{schema}: first errors differ"
        # The cases must exercise both outcomes.
        assert 0 < len(slow) < len(records)


def test_shared_case_file_matches_python_verdicts(cases):
    """The browser test reads this file; it must reflect the Python validator exactly."""
    expected = [{**c, "valid": not schema_errors(c["record"], f"{c['schema']}.schema.json")} for c in cases]
    if os.environ.get("STRATUM_REGEN_VALIDATION_CASES") == "1":
        CASES.parent.mkdir(parents=True, exist_ok=True)
        CASES.write_text(json.dumps({
            "description": "SYNTHETIC TEST FIXTURE. Records from the committed catalogue, deliberately damaged; "
                           "'valid' is the Python jsonschema verdict. Used to check that the browser (Ajv) and "
                           "pipeline (jsonschema) validators agree. Regenerate with STRATUM_REGEN_VALIDATION_CASES=1.",
            "cases": expected,
        }, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    stored = json.loads(CASES.read_text(encoding="utf-8"))["cases"]
    assert stored == expected, "schema/tests/validation-equivalence.json is stale: regenerate it"
