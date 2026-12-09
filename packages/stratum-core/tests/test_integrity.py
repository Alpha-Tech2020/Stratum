"""Integrity checks against deliberately invalid or corrupted datasets.

Each test copies the committed catalogue into a temporary directory and damages it in
one way. The damaged copies are synthetic test fixtures, never written back to ``data/``.
``rehash`` refreshes the manifest's artefact hashes after an edit so a test can isolate a
content problem from the (separately tested) hash mismatch it would otherwise also cause.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from stratum_core import check_catalog, validate_catalog
from stratum_core.integrity import sha256_file
from stratum_core.paths import data_dir

LAYER = "ne-admin0-countries"
MANIFEST = f"catalog/layers/{LAYER}.manifest.json"
ENTITIES = f"processed/{LAYER}/entities.json"
GEOMETRY = f"processed/{LAYER}/geometry.geojson"
OBSERVATIONS = f"processed/{LAYER}/observations.json"


@pytest.fixture()
def root(tmp_path: Path) -> Path:
    dst = tmp_path / "data"
    for part in ("catalog", "registry", "processed"):
        shutil.copytree(data_dir() / part, dst / part)
    return dst


def read(root: Path, rel: str):
    return json.loads((root / rel).read_text(encoding="utf-8"))


def write(root: Path, rel: str, obj) -> None:
    (root / rel).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def rehash(root: Path) -> None:
    m = read(root, MANIFEST)
    for art in m["provenance"]["artefacts"]:
        p = root / art["path"]
        if p.is_file():
            art["sha256"], art["bytes"] = sha256_file(p), p.stat().st_size
    write(root, MANIFEST, m)


def problems(root: Path) -> list[str]:
    return check_catalog(root).problems


def assert_problem(root: Path, *fragments: str) -> None:
    found = problems(root)
    assert any(all(f in p for f in fragments) for p in found), f"{fragments} not in {found}"


def test_committed_catalogue_passes_every_check():
    report = check_catalog(data_dir())
    assert report.problems == []
    assert report.stats["entities"] == 242
    assert report.stats["artefacts_verified"] == 19
    assert report.stats["series_observations"] > 80_000
    assert report.stats["events"] > 5_000


def test_clean_copy_passes(root):
    assert problems(root) == []


# -- file hashes and corruption ------------------------------------------------------
def test_corrupted_artefact_byte_is_detected(root):
    path = root / GEOMETRY
    data = bytearray(path.read_bytes())
    data[1000] = ord("7") if data[1000] != ord("7") else ord("8")
    path.write_bytes(bytes(data))
    assert_problem(root, GEOMETRY, "sha256", "does not match")


def test_truncated_file_is_detected(root):
    path = root / ENTITIES
    path.write_bytes(path.read_bytes()[:5000])
    found = problems(root)
    assert any(ENTITIES in p and "invalid JSON" in p for p in found)
    assert any(ENTITIES in p and "bytes, manifest records" in p for p in found)


def test_missing_artefact_is_detected(root):
    (root / OBSERVATIONS).unlink()
    assert_problem(root, f"artefact {OBSERVATIONS} missing")


def test_artefact_path_traversal_is_rejected(root):
    m = read(root, MANIFEST)
    m["provenance"]["artefacts"][0]["path"] = "../../etc/passwd"
    write(root, MANIFEST, m)
    assert_problem(root, "must be relative to the data root")


# -- schema compliance -----------------------------------------------------------------
def test_invalid_manifest_json_is_reported(root):
    (root / MANIFEST).write_text("{ not json")
    assert_problem(root, MANIFEST, "invalid JSON")


def test_schema_invalid_entity_is_reported(root):
    doc = read(root, ENTITIES)
    doc["entities"][0]["id"] = "France"
    write(root, ENTITIES, doc)
    rehash(root)
    assert_problem(root, f"{ENTITIES}[0]", "entity.schema.json")


def test_schema_invalid_observation_is_reported(root):
    doc = read(root, OBSERVATIONS)
    doc["observations"][0]["data_class"] = "vibes"
    write(root, OBSERVATIONS, doc)
    rehash(root)
    assert_problem(root, f"{OBSERVATIONS}[0]", "observation.schema.json")


def test_mass_corruption_report_is_bounded(root):
    doc = read(root, OBSERVATIONS)
    for o in doc["observations"]:
        o["value"] = {"nested": True}
    write(root, OBSERVATIONS, doc)
    rehash(root)
    found = problems(root)
    assert len(found) < 60
    assert any("more observation problems" in p for p in found)


# -- references -------------------------------------------------------------------------
def test_observation_with_unknown_entity_is_reported(root):
    doc = read(root, OBSERVATIONS)
    doc["observations"][0]["entity_id"] = "adm0:ne:ZZZ"
    write(root, OBSERVATIONS, doc)
    rehash(root)
    assert_problem(root, OBSERVATIONS, "unknown entities", "adm0:ne:ZZZ")


def test_geometry_for_unknown_entity_and_entity_without_geometry(root):
    fc = read(root, GEOMETRY)
    fc["features"][0]["id"] = fc["features"][0]["properties"]["entity_id"] = "adm0:ne:ZZZ"
    write(root, GEOMETRY, fc)
    rehash(root)
    assert_problem(root, GEOMETRY, "feature adm0:ne:ZZZ does not reference an entity")
    assert_problem(root, GEOMETRY, "1 entities have no geometry")


def test_unknown_parent_is_reported(root):
    doc = read(root, ENTITIES)
    doc["entities"][0]["parent_ids"] = ["grouping:test:NOWHERE"]
    write(root, ENTITIES, doc)
    rehash(root)
    assert_problem(root, "unknown parent grouping:test:NOWHERE")


def test_unknown_source_and_licence_in_manifest(root):
    m = read(root, MANIFEST)
    m["source_ids"] = ["no-such-source"]
    m["license_ids"] = ["no-such-licence"]
    write(root, MANIFEST, m)
    assert_problem(root, MANIFEST, "unknown source no-such-source")
    assert_problem(root, MANIFEST, "unknown licence no-such-licence")


def test_entity_kind_must_match_layer(root):
    doc = read(root, ENTITIES)
    e = doc["entities"][0]
    e["kind"] = "adm1"
    e["id"] = e["id"].replace("adm0:", "adm1:", 1)
    write(root, ENTITIES, doc)
    rehash(root)
    assert_problem(root, "differs from layer entity_kind")


# -- duplicates --------------------------------------------------------------------------
def test_duplicate_entity_id(root):
    doc = read(root, ENTITIES)
    doc["entities"][1]["id"] = doc["entities"][0]["id"]
    write(root, ENTITIES, doc)
    rehash(root)
    assert_problem(root, "duplicate entity id", doc["entities"][0]["id"])


def test_duplicate_observation(root):
    doc = read(root, OBSERVATIONS)
    doc["observations"].append(doc["observations"][0])
    write(root, OBSERVATIONS, doc)
    rehash(root)
    assert_problem(root, "duplicate observation of")


def test_duplicate_feature_id(root):
    fc = read(root, GEOMETRY)
    fc["features"].append(fc["features"][0])
    write(root, GEOMETRY, fc)
    rehash(root)
    assert_problem(root, GEOMETRY, "duplicate feature id")


def test_duplicate_register_ids(root):
    reg = read(root, "registry/licenses.json")
    reg["licenses"].append(reg["licenses"][0])
    write(root, "registry/licenses.json", reg)
    src = read(root, "registry/sources.json")
    src["sources"].append(src["sources"][0])
    write(root, "registry/sources.json", src)
    assert_problem(root, "duplicate licence id")
    assert_problem(root, "duplicate source id")


def test_duplicate_layer_id(root):
    m = read(root, MANIFEST)
    write(root, "catalog/layers/copy.manifest.json", m)
    assert_problem(root, "duplicate layer id")
    assert_problem(root, "copy.manifest.json", "file name must be <id>.manifest.json")


# -- required metadata -----------------------------------------------------------------
def test_pipeline_layer_requires_provenance(root):
    m = read(root, MANIFEST)
    del m["provenance"]
    write(root, MANIFEST, m)
    for key in ("pipeline", "retrieved_at", "source_version", "inputs", "artefacts"):
        assert_problem(root, f"provenance.{key} is required")


def test_encoding_paths_must_be_listed_artefacts(root):
    m = read(root, MANIFEST)
    m["provenance"]["artefacts"] = [a for a in m["provenance"]["artefacts"] if a["role"] != "observations"]
    write(root, MANIFEST, m)
    assert_problem(root, "encoding.observations_path", "not listed in provenance.artefacts")


def test_bundled_observations_must_not_carry_retrieval_time(root):
    doc = read(root, OBSERVATIONS)
    doc["observations"][0]["retrieved_at"] = "2026-12-08T00:00:00Z"
    write(root, OBSERVATIONS, doc)
    rehash(root)
    assert_problem(root, "must not carry retrieved_at")


def test_simulated_values_only_in_simulation_layers(root):
    doc = read(root, OBSERVATIONS)
    doc["observations"][0]["data_class"] = "simulated"
    write(root, OBSERVATIONS, doc)
    rehash(root)
    assert_problem(root, "'simulated' observation in a non-simulation layer")


def test_verified_licence_requires_evidence(root):
    reg = read(root, "registry/licenses.json")
    del reg["licenses"][0]["verification"]["evidence_url"]
    write(root, "registry/licenses.json", reg)
    assert_problem(root, "marked verified without evidence_url")


def test_attribution_required_by_licence(root):
    m = read(root, "catalog/layers/nasa-blue-marble.manifest.json")
    m["attribution"] = " "
    write(root, "catalog/layers/nasa-blue-marble.manifest.json", m)
    assert_problem(root, "requires attribution")


def test_remote_layers_must_use_https(root):
    m = read(root, "catalog/layers/nasa-blue-marble.manifest.json")
    m["encoding"]["url"] = m["encoding"]["url"].replace("https://", "http://")
    write(root, "catalog/layers/nasa-blue-marble.manifest.json", m)
    assert_problem(root, "must use an https:// url")


# -- index -------------------------------------------------------------------------------
def test_stale_index_is_reported(root):
    idx = read(root, "catalog/index.json")
    idx["layers"].pop()
    write(root, "catalog/index.json", idx)
    assert_problem(root, "catalog/index.json", "stale")
    assert check_catalog(root, check_index=False).problems == []


def test_validate_catalog_raises_with_all_problems(root):
    (root / OBSERVATIONS).unlink()
    write(root, "registry/sources.json", {"sources": "nope"})
    with pytest.raises(ValueError) as err:
        validate_catalog(root)
    assert "missing" in str(err.value) and "sources.schema.json" in str(err.value)


# -- partitioned layers (series, events) ------------------------------------------------
WDI_MANIFEST = "catalog/layers/wdi-indicators.manifest.json"
EQ_MANIFEST = "catalog/layers/usgs-earthquakes-m6.manifest.json"


def rehash_layer(root: Path, manifest_rel: str) -> None:
    m = read(root, manifest_rel)
    for art in m["provenance"]["artefacts"]:
        p = root / art["path"]
        art["sha256"], art["bytes"] = sha256_file(p), p.stat().st_size
    write(root, manifest_rel, m)


def first_series(root: Path) -> str:
    return read(root, WDI_MANIFEST)["encoding"]["partitions"][0]["path"]


def test_series_value_count_mismatch_is_detected(root):
    rel = first_series(root)
    doc = read(root, rel)
    eid = next(iter(doc["values"]))
    doc["values"][eid] = doc["values"][eid][:-1]
    write(root, rel, doc)
    rehash_layer(root, WDI_MANIFEST)
    assert_problem(root, rel, eid, "values for")


def test_series_unknown_entity_is_detected(root):
    rel = first_series(root)
    doc = read(root, rel)
    doc["values"]["adm0:ne:ZZZ"] = doc["values"][next(iter(doc["values"]))]
    write(root, rel, doc)
    rehash_layer(root, WDI_MANIFEST)
    assert_problem(root, rel, "unknown entities", "adm0:ne:ZZZ")


def test_series_duplicate_period_and_register_drift_detected(root):
    rel = first_series(root)
    doc = read(root, rel)
    doc["times"][1] = doc["times"][0]
    doc["unit"] = "made-up unit"
    write(root, rel, doc)
    rehash_layer(root, WDI_MANIFEST)
    assert_problem(root, rel, "strictly increasing")
    assert_problem(root, rel, "differs from the variable register")


def test_series_partition_must_be_hash_listed(root):
    m = read(root, WDI_MANIFEST)
    m["provenance"]["artefacts"] = m["provenance"]["artefacts"][1:]
    write(root, WDI_MANIFEST, m)
    assert_problem(root, WDI_MANIFEST, "not listed in provenance.artefacts")


def test_series_record_count_mismatch_detected(root):
    m = read(root, WDI_MANIFEST)
    m["encoding"]["partitions"][0]["records"] += 1
    write(root, WDI_MANIFEST, m)
    assert_problem(root, "partition records")


def test_unknown_variable_and_geometry_layer_detected(root):
    reg = read(root, "registry/variables.json")
    removed = reg["variables"].pop(0)["id"]
    write(root, "registry/variables.json", reg)
    m = read(root, WDI_MANIFEST)
    m["encoding"]["geometry_layer"] = "no-such-layer"
    write(root, WDI_MANIFEST, m)
    assert_problem(root, removed, "not in registry/variables.json")
    assert_problem(root, "geometry_layer no-such-layer")


def test_duplicate_and_misplaced_events_detected(root):
    parts = read(root, EQ_MANIFEST)["encoding"]["partitions"]
    a, b = read(root, parts[0]["path"]), read(root, parts[1]["path"])
    b["events"].append(a["events"][0])  # duplicate id, and a 1990s event in the 2000s partition
    b["events"].append({**a["events"][1], "entity_ids": ["adm0:ne:ZZZ"], "id": "synthetic-test-id"})
    write(root, parts[1]["path"], b)
    m = read(root, EQ_MANIFEST)
    m["encoding"]["partitions"][1]["records"] = len(b["events"])
    write(root, EQ_MANIFEST, m)
    rehash_layer(root, EQ_MANIFEST)
    assert_problem(root, parts[1]["path"], "duplicate event id")
    assert_problem(root, parts[1]["path"], "outside partition")
    assert_problem(root, parts[1]["path"], "unknown entities")


def test_invalid_event_record_detected(root):
    rel = read(root, EQ_MANIFEST)["encoding"]["partitions"][0]["path"]
    doc = read(root, rel)
    del doc["events"][0]["time"]
    write(root, rel, doc)
    rehash_layer(root, EQ_MANIFEST)
    assert_problem(root, rel, "event.schema.json")
