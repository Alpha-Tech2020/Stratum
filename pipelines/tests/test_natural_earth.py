"""Pipeline tests. Fixtures below are synthetic test inputs, not real-world data."""

import json

from stratum_core import validate_catalog
from stratum_core.paths import data_dir
from stratum_pipelines.catalog import build_index
from stratum_pipelines.fetch import sha256_file
from stratum_pipelines.geometry import bbox_antimeridian, focus_bbox
from stratum_pipelines.natural_earth import transform


def _feature(adm0, iso_a3, iso_a3_eh, ftype="Sovereign country", pop=100, pop_year=2019, gdp=-99, gdp_year=2019,
             coords=None):
    props = {k: None for k in ("NAME_LONG", "FORMAL_EN", "SOVEREIGNT", "NAME_ALT", "NAME_SORT", "NAME_FR", "NAME_ES",
                               "NAME_DE", "NAME_AR", "NAME_ZH", "NAME_RU", "NOTE_ADM0", "CONTINENT", "REGION_UN",
                               "SUBREGION", "REGION_WB", "ECONOMY", "INCOME_GRP")}
    props.update({"ADM0_A3": adm0, "NAME": f"Test {adm0}", "TYPE": ftype, "ISO_A3": iso_a3, "ISO_A2": "-99",
                  "ISO_N3": "-99", "ISO_A3_EH": iso_a3_eh, "ISO_A2_EH": "-99", "ISO_N3_EH": "-99",
                  "WIKIDATAID": "Q1", "SOV_A3": adm0, "LABEL_X": 0.5, "LABEL_Y": 0.5,
                  "POP_EST": pop, "POP_YEAR": pop_year, "GDP_MD": gdp, "GDP_YEAR": gdp_year})
    coords = coords or [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]
    return {"type": "Feature", "properties": props, "geometry": {"type": "Polygon", "coordinates": coords}}


def test_eh_fallback_only_when_code_unclaimed():
    raw = {"features": [_feature("AAA", "AAA", "AAA"), _feature("AAT", "-99", "AAA"), _feature("BBB", "-99", "BBB")]}
    _, entities, _, _ = transform(raw, retrieved_at="2026-12-08T00:00:00Z")
    by_id = {e["id"]: e for e in entities}
    assert by_id["adm0:ne:AAA"]["identifiers"]["iso3166_1_alpha3"] == "AAA"
    assert "iso3166_1_alpha3" not in by_id["adm0:ne:AAT"]["identifiers"]  # AAA already claimed
    assert by_id["adm0:ne:BBB"]["identifiers"]["iso_source"] == "natural_earth_eh"


def test_observations_are_estimates_and_missing_values_skipped():
    raw = {"features": [_feature("AAA", "AAA", "AAA", pop=500, gdp=-99)]}
    _, _, obs, stats = transform(raw, retrieved_at="2026-12-08T00:00:00Z")
    assert [o["variable"] for o in obs] == ["population.estimate"]
    assert obs[0]["data_class"] == "estimated"
    assert obs[0]["time"] == {"start": "2019-01-01", "end": "2019-12-31", "precision": "year"}
    assert stats["missing:gdp.estimate_usd_million"] == 1


def test_bbox_crosses_antimeridian():
    geom = {"type": "MultiPolygon", "coordinates": [
        [[[178, -18], [180, -18], [180, -16], [178, -16], [178, -18]]],
        [[[-180, -18], [-179, -18], [-179, -16], [-180, -16], [-180, -18]]]]}
    assert bbox_antimeridian(geom) == [178.0, -18.0, -179.0, -16.0]
    assert focus_bbox(geom) == [178.0, -18.0, 180.0, -16.0]


def test_bbox_normal_and_global():
    assert bbox_antimeridian({"type": "Polygon", "coordinates": [[[-5, 40], [8, 40], [8, 51], [-5, 51], [-5, 40]]]}) \
        == [-5.0, 40.0, 8.0, 51.0]
    ring = [[lon, -70] for lon in range(-180, 181, 5)] + [[180, -90], [-180, -90], [-180, -70]]
    assert bbox_antimeridian({"type": "Polygon", "coordinates": [ring]})[::2] == [-180.0, 180.0]


def test_committed_artefacts_match_manifest_hashes():
    root = data_dir()
    manifest = json.loads((root / "catalog/layers/ne-admin0-countries.manifest.json").read_text())
    for art in manifest["provenance"]["artefacts"]:
        assert sha256_file(root / art["path"]) == art["sha256"], art["path"]


def test_processed_layer_integrity():
    root = data_dir()
    entities = json.loads((root / "processed/ne-admin0-countries/entities.json").read_text())["entities"]
    geometry = json.loads((root / "processed/ne-admin0-countries/geometry.geojson").read_text())
    assert len(entities) == len(geometry["features"]) == 242
    assert {e["id"] for e in entities} == {f["id"] for f in geometry["features"]}
    obs = json.loads((root / "processed/ne-admin0-countries/observations.json").read_text())["observations"]
    assert all(o["data_class"] == "estimated" for o in obs)


def test_catalog_index_up_to_date():
    root = data_dir()
    validate_catalog(root)
    assert json.loads((root / "catalog/index.json").read_text()) == build_index(root)
