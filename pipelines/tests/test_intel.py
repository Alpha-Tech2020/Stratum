"""Phase 3 pipeline units: GDELT selection and de-duplication, UCDP country attribution and
source parsing, UN voting relationships, the columnar encoding and fast record validation.

All rows below are synthetic test fixtures built for these tests, not real records."""

from __future__ import annotations

import copy
import json

import pytest
from stratum_core.columnar import ColumnarError, encode, expand
from stratum_core.paths import data_dir
from stratum_core.validation import records_schema_errors, schema_errors
from stratum_pipelines import gdelt_events, un_voting
from stratum_pipelines.providers import gdelt, ucdp

FIPS = {"mappings": {"FR": "adm0:ne:FRA", "UP": "adm0:ne:UKR"}, "ambiguous": [{"code": "XX", "candidates": ["adm0:ne:A", "adm0:ne:B"]}],
        "unmatched": []}
CAMEO = {"mappings": {"FRA": "adm0:ne:FRA", "UKR": "adm0:ne:UKR"}, "ambiguous": [], "unmatched": []}
CODES = {"042": "Make a visit", "04": "CONSULT", "190": "Use conventional military force", "19": "FIGHT"}


def row(eid: str, **kw: str) -> dict[str, str]:
    """A synthetic GDELT export row (test fixture)."""
    r = {c: "" for c in gdelt.COLUMNS}
    r.update({"GLOBALEVENTID": eid, "SQLDATE": "20261203", "Actor1Code": "FRAGOV", "Actor1Name": "FRANCE",
              "Actor1CountryCode": "FRA", "Actor2Code": "UKR", "Actor2Name": "UKRAINE", "Actor2CountryCode": "UKR",
              "IsRootEvent": "1", "EventCode": "042", "EventBaseCode": "042", "EventRootCode": "04", "QuadClass": "1",
              "NumMentions": "8", "NumSources": "3", "NumArticles": "8", "ActionGeo_Type": "4",
              "ActionGeo_FullName": "Kyiv, Ukraine", "ActionGeo_CountryCode": "UP", "ActionGeo_Lat": "50.45",
              "ActionGeo_Long": "30.5233", "ActionGeo_FeatureID": "-1044367", "DATEADDED": "20261203101500",
              "SOURCEURL": f"https://example.org/{eid}"})
    r.update(kw)
    return r


def run(rows):
    return gdelt_events.transform([("20261203101500", rows)], CODES, FIPS, CAMEO)


def records(out):
    return [r for recs in out["groups"].values() for r in recs]


def test_gdelt_filters_are_counted():
    out = run([row("1"), row("2", IsRootEvent="0"), row("3", NumSources="2"), row("4", SQLDATE="20250101")])
    st = out["stats"]
    assert (st["rows"], st["not_root"], st["below_min_sources"], st["occurrence_outside_window"], st["selected"]) == (4, 1, 1, 1, 1)


def test_gdelt_dedup_keeps_most_sourced_and_does_not_sum():
    out = run([row("10", NumSources="3"), row("11", NumSources="7", DATEADDED="20261203103000"), row("12", NumSources="7")])
    [rec] = records(out)
    assert rec["provider_event_id"] == "11"            # most sources; tie broken by lowest id
    assert rec["reported_source_count"] == 7            # the maximum, not 17
    assert rec["dedup"]["merged"] == ["10", "12"]
    assert rec["first_seen"] == "2026-12-03T10:15:00Z"  # earliest of the merged records
    assert len(rec["sources"]) == 3
    assert out["stats"]["merged_duplicates"] == 2


def test_gdelt_record_shape_and_country_precision():
    out = run([row("20"), row("21", ActionGeo_Type="1", ActionGeo_FeatureID="", ActionGeo_FullName="Ukraine",
                              EventCode="190", EventBaseCode="190", EventRootCode="19")])
    by_id = {r["provider_event_id"]: r for r in records(out)}
    city, country = by_id["20"], by_id["21"]
    assert city["location"]["point"] == [30.5233, 50.45] and city["location"]["precision"] == "settlement"
    assert "point" not in country["location"] and country["location"]["precision"] == "country"
    assert country["category"] == "conflict-security" and city["category"] == "diplomatic"
    assert city["evidence_status"] == "reported" and city["data_class"] == "estimated"
    assert {(e["id"], e["role"]) for e in city["entities"]} == {
        ("adm0:ne:UKR", "location_country"), ("adm0:ne:FRA", "actor1_country"), ("adm0:ne:UKR", "actor2_country")}
    assert "GoldsteinScale" not in json.dumps(city) and "retrieved_at" not in city
    for r in records(out):
        assert schema_errors(r, "intel-event.schema.json") == []


def test_gdelt_unresolved_codes_are_recorded_not_guessed():
    [rec] = records(run([row("30", ActionGeo_CountryCode="XX", Actor2CountryCode="AFR")]))
    reasons = {u["code"]: u["reason"] for u in rec["unresolved"]}
    assert reasons["XX"].startswith("ambiguous") and "AFR" in reasons
    assert "country_id" not in rec["location"]


def test_gdelt_transform_is_pure():
    rows = [row("40"), row("41", NumSources="5")]
    assert run(copy.deepcopy(rows)) == run(copy.deepcopy(rows))


def test_cameo_category_rules():
    assert gdelt.category_for("0571") == "agreements" and gdelt.category_for("057") == "agreements"
    assert gdelt.category_for("1631") == "sanctions" and gdelt.category_for("164") == "political"
    assert gdelt.category_for("073") == "humanitarian" and gdelt.category_for("074") == "cooperation"
    assert gdelt.category_for("145") == "protest" and gdelt.category_for("204") == "conflict-security"
    with pytest.raises(ValueError):
        gdelt.category_for("999")


def test_gdelt_url_cleaning():
    assert gdelt.clean_url("https://example.org/a?b=1") == "https://example.org/a?b=1"
    assert gdelt.clean_url("not a url") is None and gdelt.clean_url("https://exa mple.org") is None


# -- UCDP --------------------------------------------------------------------------------
def test_gw_attribution_respects_territorial_change():
    assert ucdp.gw_entity("260", "1990-10-03") == ("adm0:ne:DEU", None)
    assert ucdp.gw_entity("260", "1989-01-01")[0] is None          # West Germany is not present-day Germany
    assert ucdp.gw_entity("625", "2010-01-01")[0] is None          # Sudan before South Sudan's independence
    assert ucdp.gw_entity("626", "2015-01-01") == ("adm0:ne:SDS", None)
    assert ucdp.gw_entity("666", "2025-01-01")[0] is None          # GW 666 also codes Gaza and the West Bank
    assert ucdp.gw_entity("99999", "2025-01-01")[1].startswith("GW code 99999")


def test_ucdp_sources_split_and_placeholder_date_dropped():
    refs = ucdp.split_sources({"source_office": "Agency A;Agency B", "source_date": "2025-03-01;1753-01-01",
                               "source_headline": "Headline one;Headline two", "source_article": "combined"})
    assert refs == [{"publisher": "Agency A", "published": "2025-03-01", "title": "Headline one"},
                    {"publisher": "Agency B", "title": "Headline two"}]
    assert ucdp.split_sources({"source_article": "Only a citation"}) == [{"citation": "Only a citation"}]


# -- UN voting ---------------------------------------------------------------------------
VOTES = ('"","session.x","ccode1","ccode2","agree","year","IdealPointFP.x","NVotesFP.x","IdealPointFP.y","NVotesFP.y",'
         '"IdealPointDistance"\n'
         '"1",69,2,220,0.5,2014,1,1,1,1,0\n'
         '"2",79,2,220,0.61234567,2024,1,1,1,1,0\n'
         '"3",79,220,2,0.61234567,2024,1,1,1,1,0\n'
         '"4",79,2,999,0.9,2024,1,1,1,1,0\n')
COW = {"mappings": {"2": "adm0:ne:USA", "220": "adm0:ne:FRA"}, "ambiguous": [], "unmatched": []}


def test_un_voting_transform():
    out = un_voting.transform(VOTES, COW)
    assert out["sessions"] == [79] and out["unmatched"] == {"999": 1}
    [usa] = out["by_subject"]["adm0:ne:USA"]
    assert usa["object_id"] == "adm0:ne:FRA" and usa["weight"] == 0.6123
    assert usa["valid_time"] == {"start": "2024-09-01", "end": "2025-08-31", "precision": "year"}
    assert schema_errors(usa, "relationship.schema.json") == []
    assert set(un_voting.AGREEMENT_TYPE) >= {"denominator", "missing", "not_to_be_read_as", "methodology"}


def test_un_voting_rejects_unexpected_session_labels():
    with pytest.raises(ValueError):
        un_voting.transform(VOTES.replace("79,2,220,0.61234567,2024", "79,2,220,0.61234567,2023"), COW)


# -- columnar/1 and validation ----------------------------------------------------------
def test_columnar_round_trip_and_corruption():
    recs = [{"id": "a", "k": "same", "loc": {"p": "x", "n": 1}, "tags": [{"u": 1}, {"u": 2}]},
            {"id": "b", "k": "same", "loc": {"p": "y"}, "tags": [{"u": 2}]},
            {"id": "c", "k": "same", "loc": {"p": "x", "n": 3}}]
    doc = encode("layer", "key", "intel-event", recs, nested=("loc",), dict_fields=("loc.p",), item_dict_fields=("tags",))
    assert doc["constants"] == {"k": "same"} and doc["item_dicts"] == ["tags"]
    assert expand(doc) == recs
    bad = copy.deepcopy(doc)
    bad["columns"]["loc.p"][0] = 99
    with pytest.raises(ColumnarError):
        expand(bad)


def test_fast_record_validation_matches_per_record():
    m = json.loads((data_dir() / "catalog/layers/gdelt-events-7d.manifest.json").read_text())
    recs = expand(json.loads((data_dir() / m["encoding"]["partitions"][0]["path"]).read_text()))[:200]
    recs[3]["location"]["precision"] = "street"
    recs[7].pop("title")
    recs[9]["extra"] = 1
    recs[11]["sources"] = [{"url": "not a uri"}]
    fast = records_schema_errors(recs, "intel-event.schema.json")
    slow = {i: e[0] for i, r in enumerate(recs) if (e := schema_errors(r, "intel-event.schema.json"))}
    assert sorted(fast) == sorted(slow) == [3, 7, 9, 11]
    assert all(fast[i] == slow[i] for i in fast)


# -- infrastructure ----------------------------------------------------------------------
from stratum_pipelines import infrastructure


def eia_page(skip: str = "") -> str:
    """A synthetic page shaped like EIA's Table 1 (test fixture; values are not EIA's)."""
    head = "".join(f"<th>{p}</th>" for p in ("2020", "2021", "2022", "2023", "2024", "1H25"))
    rows = "".join(f"<tr><td>{label}{'<sup>a</sup>' if i == 4 else ''}</td>"
                   + "".join(f"<td>{i}.{k}</td>" for k in range(6)) + "</tr>"
                   for i, label in enumerate(infrastructure.CHOKEPOINTS) if label != skip)
    return (f"<strong>Last Updated:</strong> March 3, 2026<p>Table 1. Volume</p><table><tr>{head}</tr>{rows}</table>"
            "<p>Data source: EIA</p>")


def test_eia_table_parsing_and_layout_check():
    periods, rows, updated = infrastructure.parse_eia_table(eia_page())
    assert periods[-1] == "1H25" and updated == "March 3, 2026"
    assert rows["Danish Straits"] == [4.0, 4.1, 4.2, 4.3, 4.4, 4.5]   # footnote marker stripped
    with pytest.raises(ValueError, match="rows changed"):
        infrastructure.parse_eia_table(eia_page(skip="Panama Canal"))


def test_chokepoint_periods_and_no_country_assignment():
    assert infrastructure.period_time("2021", fiscal=True) == {"start": "2020-10-01", "end": "2021-09-30", "precision": "month"}
    assert infrastructure.period_time("1H25", fiscal=False)["end"] == "2025-06-30"
    coords = [{"item": f"http://www.wikidata.org/entity/{q}", "label": lab, "coord": "Point(10.5 20.25)"}
              for _s, q, lab, *_ in infrastructure.CHOKEPOINTS.values()]
    ents, geo, obs, _ = infrastructure.transform_chokepoints(eia_page(), coords)
    assert len(ents) == 8 and len(obs) == 48 and all("parent_ids" not in e for e in ents)
    assert all(o["data_class"] == "estimated" for o in obs)
    cape = next(e for e in ents if e["id"].endswith("cape-of-good-hope"))
    assert cape["attributes"]["category"] == "route"
    coords[0]["label"] = "Somewhere else"
    with pytest.raises(ValueError, match="review the curated list"):
        infrastructure.transform_chokepoints(eia_page(), coords)


def test_fips_crosswalk_overrides_only_blank_codes():
    from stratum_pipelines.entity_registry import fips_crosswalk

    def f(a3: str, name: str, fips: str) -> dict:
        return {"properties": {"ADM0_A3": a3, "NAME": name, "FIPS_10": fips}}

    raw = {"features": [f("NOR", "Norway", "-99"), f("PSX", "Palestine", "-99"), f("FRA", "France", "FR"),
                        f("SOL", "Somaliland", "-99"), f("CUW", "Curaçao", "NT"), f("SXM", "Sint Maarten", "NT")]}
    known = {f"adm0:ne:{x}" for x in ("NOR", "PSX", "FRA", "SOL", "CUW", "SXM")}
    cw = fips_crosswalk(raw, known)
    assert cw["mappings"]["NO"] == "adm0:ne:NOR"
    assert cw["mappings"]["WE"] == cw["mappings"]["GZ"] == "adm0:ne:PSX"
    assert cw["mappings"]["FR"] == "adm0:ne:FRA"
    # a unit with no FIPS code of its own stays unmatched; shared codes stay ambiguous
    assert [u["code"] for u in cw["unmatched"]] == ["SOL"]
    assert [a["code"] for a in cw["ambiguous"]] == ["NT"]
    assert "reviewed" in cw["method"]


def test_committed_entity_ids_have_one_owner_and_links_resolve():
    """The browser registry keeps the first record of an id (ADR-043), so no id may have two."""
    from stratum_core.paths import data_dir

    root = data_dir()
    owner: dict[str, str] = {}
    crosswalks, parents = [], []
    for path in sorted((root / "catalog/layers").glob("*.manifest.json")):
        enc = json.loads(path.read_text())["encoding"]
        docs = [enc["entities_path"]] if enc.get("entities_path") else []
        docs += [p["path"] for p in enc.get("partitions", []) if p["role"] in {"entities", "crosswalks"}]
        for rel in docs:
            doc = json.loads((root / rel).read_text())
            crosswalks += doc.get("crosswalks", [])
            for e in doc.get("entities", []):
                assert e["id"] not in owner, f"{e['id']} in {rel} and {owner[e['id']]}"
                owner[e["id"]] = rel
                parents += e.get("parent_ids", [])
    assert len(owner) > 4000 and crosswalks
    assert not [p for p in parents if p not in owner]
    for cw in crosswalks:
        targets = [*cw["mappings"].values(), *(c for a in cw["ambiguous"] for c in a["candidates"])]
        assert not [t for t in targets if t not in owner], cw["scheme"]
