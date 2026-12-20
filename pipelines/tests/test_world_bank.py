"""World Bank adapter, crosswalk, series builder and WDI transform.

Every fixture in this file is a SYNTHETIC test input shaped like the API's responses;
none of the numbers are real statistics."""

import json

import pytest

from stratum_core import schema_errors
from stratum_core.paths import data_dir
from stratum_pipelines import world_bank_wdi as wdi
from stratum_pipelines.crosswalk import AmbiguousCode, Crosswalk
from stratum_pipelines.pins import PinMismatch, Pins
from stratum_pipelines.providers import world_bank as wb
from stratum_pipelines.series import ConflictingDuplicate, build_series, expand_observations

ENTITIES = [
    {"id": "adm0:ne:AAA", "identifiers": {"iso3166_1_alpha3": "AAA"}},
    {"id": "adm0:ne:BBB", "identifiers": {"iso3166_1_alpha3": "BBB"}},
    {"id": "adm0:ne:KOS", "identifiers": {}},
]


def _rows(code, data):
    """data: list of (iso3, year, value). Synthetic."""
    rows = [{"indicator": {"id": code, "value": code}, "country": {"id": iso[:2], "value": f"Name {iso}"},
             "countryiso3code": iso if iso != "AGG" else "", "date": str(y), "value": v, "unit": "", "obs_status": "",
             "decimal": 0} for iso, y, v in data]
    return [{"page": 1, "pages": 1, "per_page": 20000, "total": len(rows), "sourceid": "2", "lastupdated": "2030-01-01"}, rows]


def _economies():
    rows = [{"id": c, "iso2Code": c[:2], "name": f"Name {c}", "region": {"id": "XX"}} for c in ("AAA", "BBB", "XKX", "ZZZ")]
    rows.append({"id": "AGG", "iso2Code": "AG", "name": "Aggregate", "region": {"id": "NA"}})
    return [{"page": 1, "pages": 1, "per_page": "400", "total": len(rows)}, rows]


def _metadata(code):
    meta = [{"id": "IndicatorName", "value": f"Name of {code}"}, {"id": "Longdefinition", "value": "Synthetic definition."},
            {"id": "License_Type", "value": "CC BY-4.0"}, {"id": "Unitofmeasure", "value": "Unit"},
            {"id": "Source", "value": "Synthetic producer"}]
    return {"source": [{"concept": [{"variable": [{"id": code, "metatype": meta}]}]}]}


def test_parse_indicator_keeps_nulls_and_rejects_multipage():
    raw = _rows("X.Y", [("AAA", 1990, 1.5), ("AAA", 1991, None)])
    last, rows = wb.parse_indicator(raw, "X.Y")
    assert last == "2030-01-01"
    assert [r.value for r in rows] == [1.5, None]
    raw[0]["pages"] = 2
    with pytest.raises(wb.WorldBankFormatError, match="pages"):
        wb.parse_indicator(raw, "X.Y")
    with pytest.raises(wb.WorldBankFormatError):
        wb.parse_indicator([{"message": [{"id": "120", "value": "Invalid value"}]}], "X.Y")


def test_economy_lookup_indexes_aggregate_two_letter_ids():
    lookup = wb.economy_lookup(wb.parse_economies(_economies()))
    assert lookup["AG"].is_aggregate and lookup["AGG"].is_aggregate
    assert not lookup["AAA"].is_aggregate


def test_crosswalk_ambiguous_code_fails():
    with pytest.raises(AmbiguousCode):
        Crosswalk.from_entities(ENTITIES + [{"id": "adm0:ne:AA2", "identifiers": {"iso3166_1_alpha3": "AAA"}}],
                                "iso3166_1_alpha3")


def test_crosswalk_override_must_target_existing_entity():
    with pytest.raises(ValueError, match="does not exist"):
        Crosswalk.from_entities(ENTITIES, "iso3166_1_alpha3", {"XKX": ("adm0:ne:NOPE", "test")})
    cw = Crosswalk.from_entities(ENTITIES, "iso3166_1_alpha3", {"XKX": ("adm0:ne:KOS", "test")})
    assert cw.match("XKX") == "adm0:ne:KOS" and cw.match("AAA") == "adm0:ne:AAA" and cw.match("ZZZ") is None


def test_series_missing_stays_missing_no_interpolation():
    doc, cov = build_series(layer_id="l", variable="v.x", unit="u", data_class="observed", source_id="s",
                            years=[2000, 2001, 2002], triples=[("adm0:ne:AAA", 2000, 1.0), ("adm0:ne:AAA", 2002, 3.0),
                                                               ("adm0:ne:BBB", 2001, None)])
    assert doc["values"] == {"adm0:ne:AAA": [1, None, 3]}  # 2001 not filled; BBB (no data) omitted
    assert cov == {"records": 2, "entities": 1, "duplicates_collapsed": 0, "first_observation": "2000",
                   "last_observation": "2002"}
    assert [o["time"]["start"] for o in expand_observations(doc, "adm0:ne:AAA")] == ["2000-01-01", "2002-01-01"]
    assert not schema_errors(doc, "series.schema.json")


def test_series_duplicates_collapse_or_conflict():
    base = dict(layer_id="l", variable="v.x", unit="u", data_class="observed", source_id="s", years=[2000])
    _, cov = build_series(**base, triples=[("adm0:ne:AAA", 2000, 2.0), ("adm0:ne:AAA", 2000, 2.0)])
    assert cov["duplicates_collapsed"] == 1
    with pytest.raises(ConflictingDuplicate):
        build_series(**base, triples=[("adm0:ne:AAA", 2000, 2.0), ("adm0:ne:AAA", 2000, 2.5)])
    with pytest.raises(ValueError, match="outside"):
        build_series(**base, triples=[("adm0:ne:AAA", 1999, 2.0)])


def _wdi_inputs(monkeypatch, data):
    ind = wdi.INDICATORS[0]
    monkeypatch.setattr(wdi, "INDICATORS", (ind,))
    monkeypatch.setattr(wdi, "YEARS", [1990, 1991])
    cw = Crosswalk.from_entities(ENTITIES, "iso3166_1_alpha3", wdi.OVERRIDES)
    return ind, {ind.code: _rows(ind.code, data)}, {ind.code: _metadata(ind.code)}, _economies(), cw


def test_wdi_transform_matches_excludes_aggregates_and_reports_unmatched(monkeypatch):
    ind, rows, meta, econ, cw = _wdi_inputs(monkeypatch, [
        ("AAA", 1990, 10.0), ("AAA", 1991, None), ("XKX", 1990, 5.0), ("ZZZ", 1990, 7.0), ("AGG", 1990, 99.0)])
    out = wdi.transform(rows, meta, econ, cw)
    doc = out["series"][ind.variable]
    assert doc["values"] == {"adm0:ne:AAA": [10, None], "adm0:ne:KOS": [5, None]}
    assert doc["unit"] == ind.unit and doc["data_class"] == ind.data_class
    m = out["matching"]
    assert m["excluded_aggregates"] == 1 and m["matched"] == 2
    assert [u["code"] for u in m["unmatched"]] == ["ZZZ"]  # never silently dropped
    var = out["variables"][0]
    assert var["definition"] == "Synthetic definition." and var["source_unit"] == "Unit"
    assert out["releases"] == ["2030-01-01"]
    assert wdi.transform(rows, meta, econ, cw) == out  # pure


def test_wdi_transform_refuses_non_cc_by_indicator(monkeypatch):
    ind, rows, meta, econ, cw = _wdi_inputs(monkeypatch, [("AAA", 1990, 1.0)])
    meta[ind.code]["source"][0]["concept"][0]["variable"][0]["metatype"][2]["value"] = "Custom license"
    with pytest.raises(ValueError, match="not CC BY 4.0"):
        wdi.transform(rows, meta, econ, cw)


def test_pins_refuse_changed_upstream(tmp_path, monkeypatch):
    from stratum_pipelines import pins as pins_mod
    from stratum_pipelines.fetch import RawArtefact

    def fake_fetch(url, dest, refresh=False, timeout=0):
        return RawArtefact(dest, url, "2030-01-01T00:00:00Z", "b" * 64, 1)

    monkeypatch.setattr(pins_mod, "fetch_to_cache", fake_fetch)
    monkeypatch.setattr(pins_mod, "PIN_DIR", tmp_path)
    p = Pins("t", update=False, pins={"https://x": "a" * 64})
    with pytest.raises(PinMismatch, match="does not match pin"):
        p.fetch("https://x", tmp_path / "x")
    with pytest.raises(PinMismatch, match="has no pin"):
        p.fetch("https://y", tmp_path / "y")
    p = Pins("t", update=True, pins={"https://x": "a" * 64, "https://retired": "c" * 64})
    p.fetch("https://x", tmp_path / "x")
    p.save()
    assert json.loads((tmp_path / "t.json").read_text()) == {"https://x": "b" * 64}


def test_committed_wdi_layer():
    root = data_dir()
    m = json.loads((root / "catalog/layers/wdi-indicators.manifest.json").read_text())
    assert m["encoding"]["geometry_layer"] == "ne-admin0-countries"
    assert len(m["encoding"]["partitions"]) == 24
    variables = {v["id"]: v for v in json.loads((root / "registry/variables.json").read_text())["variables"]}
    codes = {variables[v]["source_code"] for v in m["encoding"]["variables"]}
    assert codes == {"NY.GDP.MKTP.CD", "NY.GDP.PCAP.CD", "NY.GDP.MKTP.KD.ZG", "FP.CPI.TOTL.ZG", "SL.UEM.TOTL.ZS",
                     "NE.TRD.GNFS.ZS", "SP.POP.TOTL", "SP.POP.GROW", "EN.POP.DNST", "SP.URB.TOTL.IN.ZS",
                     "EN.GHG.CO2.MT.CE.AR5", "EG.FEC.RNEW.ZS", "NY.GDP.MKTP.KD", "NY.GDP.PCAP.KD", "NY.GDP.PCAP.PP.KD",
                     "SI.POV.GINI", "BX.KLT.DINV.WD.GD.ZS", "NE.EXP.GNFS.ZS", "NE.IMP.GNFS.ZS", "NV.AGR.TOTL.ZS",
                     "NV.IND.TOTL.ZS", "NV.SRV.TOTL.ZS", "EG.USE.PCAP.KG.OE", "EN.GHG.CO2.PC.CE.AR5"}
    assert all(v["license_id"] == "world-bank-cc-by-4-0" for v in variables.values())
    for part in m["encoding"]["partitions"]:
        doc = json.loads((root / part["path"]).read_text())
        assert doc["times"][0] == "1990" and "retrieved_at" not in doc
