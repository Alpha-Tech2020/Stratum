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
from stratum_core.integrity import catalog_index, sha256_file
from stratum_core.paths import data_dir

LAYER = "ne-admin0-countries"
MANIFEST = f"catalog/layers/{LAYER}.manifest.json"
ENTITIES = f"processed/{LAYER}/entities.json"
GEOMETRY = f"processed/{LAYER}/geometry.geojson"
OBSERVATIONS = f"processed/{LAYER}/observations.json"


# The largest bundled layers take most of a full check (hundreds of thousands of records).
# test_committed_catalogue_passes_every_check covers them in full; the damaged copies used
# by the other tests leave them out (and rebuild the index to match) so each test stays fast.
HEAVY_LAYERS = ("ucdp-ged-events", "ucdp-candidate-events", "unga-vote-agreement")


def copy_catalogue(dst: Path, *, omit: tuple[str, ...] = HEAVY_LAYERS) -> Path:
    for part in ("catalog", "registry", "processed"):
        shutil.copytree(data_dir() / part, dst / part,
                        ignore=lambda d, names: [n for n in names if n in omit or n.removesuffix(".manifest.json") in omit])
    manifests = [json.loads(p.read_text(encoding="utf-8")) for p in sorted((dst / "catalog/layers").glob("*.manifest.json"))]
    (dst / "catalog/index.json").write_text(json.dumps(catalog_index(manifests), indent=2) + "\n", encoding="utf-8")
    return dst


@pytest.fixture()
def root(tmp_path: Path) -> Path:
    return copy_catalogue(tmp_path / "data")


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
    assert report.stats["entities"] == 242 + 1081 + 8          # countries, ports, chokepoints
    assert report.stats["artefacts_verified"] == 266  # incl. the two infrastructure search indexes
    assert report.stats["intel_events"] > 70_000
    assert report.stats["relationships"] > 300_000
    assert report.stats["registry_entities"] > 3_000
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
    errors = err.value.errors  # every problem, not only the first ten shown in the message
    assert any("missing" in e for e in errors) and any("sources.schema.json" in e for e in errors)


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


# -- Phase 3: intelligence events, registry, relationships, counts (columnar/1) ----------
from stratum_core.columnar import encode, expand  # noqa: E402

GDELT_MANIFEST = "catalog/layers/gdelt-events-7d.manifest.json"
MEMBERSHIP_MANIFEST = "catalog/layers/wikidata-igo-membership.manifest.json"
COUNTS_MANIFEST = "catalog/layers/ucdp-ged-counts.manifest.json"
REGISTRY_MANIFEST = "catalog/layers/stratum-entity-registry.manifest.json"
EVENT_NESTED = ("location", "source_classification", "occurred", "relation_keys", "attributes")


def edit_events(root: Path, edit) -> str:
    """Apply ``edit(records)`` to the first GDELT partition, re-encode it, rehash; returns its path."""
    part = read(root, GDELT_MANIFEST)["encoding"]["partitions"][0]
    doc = read(root, part["path"])
    records = expand(doc)
    edit(records)
    write(root, part["path"], encode(doc["layer_id"], doc["key"], "intel-event", records, nested=EVENT_NESTED,
                                     item_dict_fields=("sources",)))
    m = read(root, GDELT_MANIFEST)
    m["encoding"]["partitions"][0]["records"] = len(records)
    write(root, GDELT_MANIFEST, m)
    rehash_layer(root, GDELT_MANIFEST)
    return part["path"]


def assert_problems(root: Path, *groups: tuple[str, ...]) -> None:
    """Like assert_problem for several expected problems, running the check once."""
    found = problems(root)
    for fragments in groups:
        assert any(all(f in p for f in fragments) for p in found), f"{fragments} not in {found}"


def test_reduced_copy_is_valid(root):
    assert problems(root) == []


def test_intel_event_schema_violation_detected(root):
    rel = edit_events(root, lambda rs: rs[0]["location"].__setitem__("precision", "street"))
    assert_problem(root, rel, "intel-event.schema.json", "precision")


def test_intel_event_rules_detected(root):
    def edit(rs):
        country = next(r for r in rs if r["location"]["precision"] == "country")
        country["location"]["point"] = [2.0, 48.0]          # country-level report given a point
        rs[1]["category"] = "made-up-category"              # not among event_categories
        rs[2]["retrieved_at"] = "2026-12-09T00:00:00Z"      # ingestion time in a bundled record
        rs[3]["id"] = "gdelt-events:0"                      # id differs from provider_event_id
        rs[4]["entities"] = [{"id": "adm0:ne:ZZZ", "role": "location_country"}]
        rs[5]["occurred"] = {"instant": "2001-01-01", "precision": "day"}
        rs.append(dict(rs[6]))                              # duplicate id
    rel = edit_events(root, edit)
    assert_problems(root, *[(rel, f) for f in ("country-level precision must not carry a point", "made-up-category",
                                               "retrieved_at", "must be '<provider_id>:<provider_event_id>'",
                                               "outside partition", "duplicate event id")], ("adm0:ne:ZZZ",))


def test_columnar_shell_corruption_detected(root):
    part = read(root, GDELT_MANIFEST)["encoding"]["partitions"][0]
    doc = read(root, part["path"])
    field = next(iter(doc["columns"]))
    doc["columns"][field] = doc["columns"][field][:-1]
    write(root, part["path"], doc)
    rehash_layer(root, GDELT_MANIFEST)
    assert_problem(root, part["path"], "column")


def test_relationship_rules_detected(root):
    m = read(root, MEMBERSHIP_MANIFEST)
    path = m["encoding"]["partitions"][0]["path"]
    doc = read(root, path)
    recs = expand(doc)
    recs[0]["predicate"] = "allied_with"
    recs[1]["object_id"] = "organisation:wd:Q0"
    recs.append(dict(recs[2]))
    write(root, path, encode(doc["layer_id"], doc["key"], "relationship", recs, nested=("attributes",)))
    m["encoding"]["partitions"][0]["records"] = len(recs)
    write(root, MEMBERSHIP_MANIFEST, m)
    rehash_layer(root, MEMBERSHIP_MANIFEST)
    assert_problems(root, (path, "allied_with", "relationship_types"), (path, "duplicate relationship"),
                    ("organisation:wd:Q0",))


def test_counts_rules_detected(root):
    path = read(root, COUNTS_MANIFEST)["encoding"]["partitions"][0]["path"]
    doc = read(root, path)
    eid = next(iter(doc["counts"]))
    doc["counts"][eid].append([len(doc["times"]) + 5, 0, 1])   # time index out of range
    doc["counts"]["adm0:ne:ZZZ"] = [[0, 0, 1]]
    write(root, path, doc)
    rehash_layer(root, COUNTS_MANIFEST)
    assert_problems(root, (path, eid), ("adm0:ne:ZZZ",))


def test_crosswalk_code_both_mapped_and_unmatched_detected(root):
    parts = read(root, REGISTRY_MANIFEST)["encoding"]["partitions"]
    path = next(p["path"] for p in parts if p["role"] == "crosswalks")
    doc = read(root, path)
    cw = doc["crosswalks"][0]
    code = next(iter(cw["mappings"]))
    cw["unmatched"].append({"code": code, "reason": "synthetic test"})
    cw["mappings"]["ZZ-TEST"] = "adm0:ne:ZZZ"
    write(root, path, doc)
    rehash_layer(root, REGISTRY_MANIFEST)
    assert_problems(root, (path, code), ("adm0:ne:ZZZ",))


def test_search_index_must_repeat_entity_fields_only(root):
    """Synthetic fixture: a search row whose name differs from its entity is reported."""
    rel = "processed/eia-oil-chokepoints/search.json"
    idx = read(root, rel)
    idx["rows"][0][1] = "Invented name"
    write(root, rel, idx)
    m = read(root, "catalog/layers/eia-oil-chokepoints.manifest.json")
    for art in m["provenance"]["artefacts"]:
        p = root / art["path"]
        art["sha256"], art["bytes"] = sha256_file(p), p.stat().st_size
    write(root, "catalog/layers/eia-oil-chokepoints.manifest.json", m)
    assert_problem(root, "search.json", "does not match its entity")


def test_suez_sumed_row_does_not_claim_the_canal_identifier():
    """The combined EIA row (canal + pipeline) must not assert identity with Wikidata Q899."""
    ents = json.loads((data_dir() / "processed/eia-oil-chokepoints/entities.json").read_text(encoding="utf-8"))["entities"]
    suez = next(e for e in ents if e["id"] == "infrastructure:eia:suez-canal-sumed")
    assert "wikidata" not in suez["identifiers"]
    assert [c["name"] for c in suez["attributes"]["components"]] == ["Suez Canal", "SUMED pipeline"]


def test_port_countries_are_marked_inferred():
    ents = json.loads((data_dir() / "processed/ne-ports/entities.json").read_text(encoding="utf-8"))["entities"]
    assert all(e["attributes"]["country_inferred"] is True for e in ents)
    assert all(e["attributes"]["country_method"] for e in ents)
