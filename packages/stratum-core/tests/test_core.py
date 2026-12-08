import json

import pytest

from stratum_core import SchemaValidationError, make_entity_id, parse_entity_id, validate, validate_catalog
from stratum_core.paths import repo_root


def test_entity_id_roundtrip():
    eid = make_entity_id("adm0", "ne", "FRA")
    assert eid == "adm0:ne:FRA"
    parsed = parse_entity_id(eid)
    assert (parsed.kind, parsed.authority, parsed.code) == ("adm0", "ne", "FRA")


@pytest.mark.parametrize("bad", ["adm0:ne", "country:ne:FRA", "adm0:NE:FRA", "adm0:ne:F R A", "a:b:c:d"])
def test_entity_id_rejects_invalid(bad):
    with pytest.raises(ValueError):
        parse_entity_id(bad)


def test_catalog_is_valid():
    result = validate_catalog()
    assert {m["id"] for m in result["manifests"]} >= {"natural-earth-ii", "nasa-blue-marble"}


def _manifest(name):
    return json.loads((repo_root() / "data/catalog/layers" / name).read_text())


def test_remote_client_requires_notes():
    m = _manifest("nasa-blue-marble.manifest.json")
    del m["access"]["notes"]
    with pytest.raises(SchemaValidationError):
        validate(m, "layer-manifest.schema.json")


def test_raster_format_must_be_raster_representation():
    m = _manifest("natural-earth-ii.manifest.json")
    m["representation"] = {"type": "vector", "geometry": "polygon"}
    with pytest.raises(SchemaValidationError):
        validate(m, "layer-manifest.schema.json")


def test_snapshot_requires_reference_date():
    m = _manifest("natural-earth-ii.manifest.json")
    m["temporal"] = {"type": "snapshot"}
    with pytest.raises(SchemaValidationError):
        validate(m, "layer-manifest.schema.json")


def test_simulation_output_must_be_simulated():
    out = {
        "run_id": "r1", "scenario_id": "s1", "model": {"id": "m", "version": "0"},
        "assumptions": [], "generated_at": "2026-12-08T00:00:00Z",
        "observations": [{"entity_id": "adm0:ne:FRA", "variable": "x", "value": 1,
                          "time": {"instant": "2030-01-01"}, "data_class": "observed", "source_id": "stratum-sim"}],
    }
    with pytest.raises(SchemaValidationError):
        validate(out, "simulation-output.schema.json")
    out["observations"][0]["data_class"] = "simulated"
    validate(out, "simulation-output.schema.json")


def test_observation_and_relationship_schemas():
    validate({"entity_id": "adm0:ne:FRA", "variable": "population.estimate", "value": 67059887, "unit": "persons",
              "time": {"instant": "2019", "precision": "year"} | {"instant": "2019-01-01"},
              "data_class": "estimated", "source_id": "natural-earth-vector"}, "observation.schema.json")
    validate({"subject_id": "adm0:ne:FRA", "predicate": "borders", "object_id": "adm0:ne:ESP",
              "data_class": "reference", "source_id": "natural-earth-vector"}, "relationship.schema.json")
