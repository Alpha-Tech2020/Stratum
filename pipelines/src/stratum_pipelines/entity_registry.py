"""Entity registry and documented institutional relationships.

Layer ``stratum-entity-registry`` (format ``stratum-entity-registry``), loaded lazily by kind:

* ``crosswalks``    external country codes -> existing ``adm0:ne:*`` ids: FIPS 10-4 (GDELT
  locations, from Natural Earth's FIPS_10 column), Gleditsch-Ward (UCDP, reviewed table),
  Correlates of War (UN voting data, via the source's own ISO3 column), CAMEO country codes
  (GDELT actors, equal to ISO 3166-1 alpha-3 only where they coincide).
* ``actors``        UCDP actors (governments and organised non-state groups) seen in GED 26.1
  and the 2026 candidate releases. Names used for the same UCDP id become aliases.
* ``organisations`` international organisations (Wikidata, curated QID list).
* ``localities``    Natural Earth 1:50m populated places.

Layer ``wikidata-igo-membership`` (format ``stratum-relationships``): ``member_of``
statements (Wikidata P463 with P580/P582 qualifiers) from countries to those organisations.

Entities are never merged on similar names; a code that resolves to more than one entity is
listed as ambiguous, and one that resolves to none as unmatched (ADR-025)."""

from __future__ import annotations

import csv
import io
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from stratum_core import validate

from . import natural_earth, ucdp_ged
from .fetch import fetch_to_cache
from .intel import load_country_entities, write_columnar
from .io import artefact, remove_stale, write_json
from .pins import Pins
from .providers import ucdp, wikidata

LAYER_ID = "stratum-entity-registry"
MEMBERSHIP_LAYER = "wikidata-igo-membership"
NE_PLACES_URL = ("https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/"
                 "ne_50m_populated_places_simple.geojson")
VOETEN_IDEAL_POINTS_URL = "https://dataverse.harvard.edu/api/access/datafile/14098429"  # IdealpointestimatesFP_2026FP.csv
CAMEO_COUNTRY_URL = "https://gdeltproject.org/data/lookups/CAMEO.country.txt"
COW_FROM_YEAR = 2000  # COW->ISO3 rows used for the crosswalk (present-day states)


def _ne_raw(data_root: Path) -> dict[str, Any]:
    path = data_root / "raw" / "natural-earth" / f"v{natural_earth.VERSION}" / "ne_50m_admin_0_countries.geojson"
    art = fetch_to_cache(natural_earth.URL, path, expected_sha256=natural_earth.SHA256)
    return json.loads(art.path.read_text(encoding="utf-8"))


def _clean(v: Any) -> str | None:
    if v is None:
        return None
    s = str(v).strip()
    return None if s in ("", "-99", "-099") else s


# Reviewed FIPS 10-4 codes for units whose Natural Earth FIPS_10 is blank (-99). Only
# codes defined in FIPS 10-4 (and its successor, the NGA GEC list) for the same territory
# are added; a unit with no FIPS code of its own (e.g. Somaliland, N. Cyprus) stays unmatched.
FIPS_OVERRIDES: dict[str, list[str]] = {
    "NOR": ["NO"],        # Norway
    "ISR": ["IS"],        # Israel
    "PSX": ["WE", "GZ"],  # West Bank, Gaza Strip: two FIPS codes, one Natural Earth unit (Palestine)
    "SDS": ["OD"],        # South Sudan (code added in 2011)
}


def fips_crosswalk(raw_ne: dict[str, Any], known: set[str]) -> dict[str, Any]:
    by_code: dict[str, list[str]] = defaultdict(list)
    names: dict[str, str] = {}
    unmatched = []
    for f in raw_ne["features"]:
        p = f["properties"]
        eid = f"adm0:ne:{p['ADM0_A3']}"
        code = _clean(p.get("FIPS_10"))
        if eid not in known:
            continue
        if code is None and p["ADM0_A3"] in FIPS_OVERRIDES:
            for c in FIPS_OVERRIDES[p["ADM0_A3"]]:
                by_code[c].append(eid)
                names[c] = p["NAME"]
            continue
        if code is None:
            unmatched.append({"code": p["ADM0_A3"], "name": p["NAME"], "reason": "Natural Earth gives no FIPS 10-4 code for this unit"})
            continue
        by_code[code].append(eid)
        names[code] = p["NAME"]
    mappings, ambiguous = {}, []
    for code, ids in sorted(by_code.items()):
        if len(ids) == 1:
            mappings[code] = ids[0]
        else:
            ambiguous.append({"code": code, "name": names[code], "candidates": sorted(ids),
                              "reason": "Natural Earth assigns this FIPS code to more than one unit"})
    return {"scheme": "fips_10_4", "label": "FIPS 10-4 country code (used by GDELT for event locations)",
            "source_id": "natural-earth-vector",
            "method": ("Natural Earth v5.1.2 FIPS_10 column of each Admin-0 unit, plus reviewed FIPS 10-4 codes where Natural Earth "
                       "leaves it blank (NO Norway, IS Israel, WE/GZ Palestine, OD South Sudan). Codes assigned to several units are ambiguous."),
            "mappings": mappings, "ambiguous": ambiguous, "unmatched": sorted(unmatched, key=lambda u: u["code"])}


def gw_crosswalk(known: set[str]) -> dict[str, Any]:
    mappings, unmatched, notes = {}, [], []
    for code, m in sorted(ucdp.GW_TO_NE.items(), key=lambda kv: int(kv[0])):
        if m.valid_from >= "9999":
            unmatched.append({"code": code, "reason": m.note})
            continue
        if m.entity_id not in known:
            raise ValueError(f"GW {code} -> {m.entity_id}: entity does not exist")
        mappings[code] = m.entity_id
        if m.valid_from > "1946-01-01":
            notes.append(f"{code} only from {m.valid_from} ({m.note})")
    return {"scheme": "gleditsch_ward", "label": "Gleditsch-Ward state number (used by UCDP)", "source_id": "ucdp-ged",
            "method": ("Reviewed table of every GW code in UCDP GED 26.1, matched by hand to the present-day Natural "
                       "Earth unit (names are not used to match). Valid for dates after territorial changes only: "
                       + "; ".join(notes) + "."),
            "mappings": mappings, "ambiguous": [], "unmatched": unmatched}


def cow_crosswalk(text: str, iso3_index: dict[str, str]) -> dict[str, Any]:
    rows = list(csv.DictReader(io.StringIO(text)))
    codes: dict[str, set[str]] = defaultdict(set)
    names: dict[str, str] = {}
    for r in rows:
        if int(r["year"]) < COW_FROM_YEAR:
            continue
        codes[r["ccode"]].add(r["iso3c"])
        names[r["ccode"]] = r["Countryname"]
    mappings, ambiguous, unmatched = {}, [], []
    for code in sorted(codes, key=int):
        targets = {iso3_index[i] for i in codes[code] if i in iso3_index}
        if len(targets) == 1:
            mappings[code] = next(iter(targets))
        elif len(targets) > 1:
            ambiguous.append({"code": code, "name": names[code], "candidates": sorted(targets),
                              "reason": "the source lists several ISO3 codes for this COW code"})
        else:
            unmatched.append({"code": code, "name": names[code],
                              "reason": f"ISO3 {', '.join(sorted(codes[code]))} has no Natural Earth unit with that code"})
    return {"scheme": "cow", "label": "Correlates of War state number (used in the UN voting data)",
            "source_id": "voeten-unga",
            "method": (f"The source's own ccode-iso3c pairs for {COW_FROM_YEAR} onwards, joined to Natural Earth through "
                       "ISO 3166-1 alpha-3."),
            "mappings": mappings, "ambiguous": ambiguous, "unmatched": unmatched}


def cameo_crosswalk(text: str, iso3_index: dict[str, str]) -> dict[str, Any]:
    mappings, unmatched = {}, []
    lines = [ln.split("\t") for ln in text.splitlines()[1:] if ln.strip()]
    for parts in sorted(lines):
        code, label = parts[0].strip(), parts[1].strip() if len(parts) > 1 else ""
        if code in iso3_index:
            mappings[code] = iso3_index[code]
        else:
            unmatched.append({"code": code, "name": label,
                              "reason": "not an ISO 3166-1 alpha-3 code of a Natural Earth unit (region, city or other CAMEO code)"})
    return {"scheme": "cameo_country", "label": "CAMEO country code (GDELT actor country)", "source_id": "gdelt-events",
            "method": ("GDELT's CAMEO.country.txt lookup. A CAMEO code is mapped only where it equals the ISO 3166-1 "
                       "alpha-3 code of a Natural Earth unit; CAMEO regional and sub-national codes are unmatched."),
            "mappings": mappings, "ambiguous": [], "unmatched": unmatched}


def actor_entities(actors: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for code, a in sorted(actors.items(), key=lambda kv: int(kv[0])):
        names = a["names"]
        ent: dict[str, Any] = {"id": f"actor:ucdp:{code}", "kind": "actor", "name": names[-1]}
        if len(names) > 1:
            ent["aliases"] = names[:-1]
        ident = {"ucdp_actor_id": code}
        gw = sorted(a["gw"], key=int)
        if gw:
            ident["gleditsch_ward"] = ",".join(gw)
        ent["identifiers"] = ident
        cls: dict[str, str | None] = {"ucdp_side_type": "government of a state" if gw else "organised non-state actor"}
        if len(gw) == 1:
            eid, _ = ucdp.gw_entity(gw[0], a["last"])
            if eid:
                cls["state"] = eid
        ent["classification"] = cls
        ent["source_id"] = "ucdp-ged"
        ent["attributes"] = {"first_event_date": a["first"], "last_event_date": a["last"]}
        ent["notes"] = ("UCDP actor as named in GED events. Government actors carry the state's GW number; others are "
                        "organised armed groups as defined by UCDP. Inclusion is not a designation of any kind.")
        out.append(ent)
    return out


def organisation_entities(org_rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    by: dict[str, dict[str, Any]] = {}
    for r in org_rows:
        q = wikidata.qid(r["org"])
        expected = wikidata.ORGANISATIONS.get(q)
        if expected is None:
            raise ValueError(f"unexpected organisation {q} in response")
        if r["label"] != expected:
            raise ValueError(f"{q} is labelled {r['label']!r} on Wikidata, expected {expected!r}: check the QID")
        e = by.setdefault(q, {"label": r["label"], "aliases": [], "inception": None, "dissolved": None})
        if r.get("alias") and r["alias"] not in e["aliases"] and r["alias"] != r["label"]:
            e["aliases"].append(r["alias"])
        e["inception"] = e["inception"] or wikidata.wd_date(r.get("inception"))
        e["dissolved"] = e["dissolved"] or wikidata.wd_date(r.get("dissolved"))
    missing = set(wikidata.ORGANISATIONS) - set(by)
    if missing:
        raise ValueError(f"organisations missing from the Wikidata response: {sorted(missing)}")
    out = []
    for q in sorted(by, key=lambda x: int(x[1:])):
        e = by[q]
        ent: dict[str, Any] = {"id": f"organisation:wd:{q}", "kind": "organisation", "name": e["label"]}
        if e["aliases"]:
            ent["aliases"] = sorted(e["aliases"])
        ent["identifiers"] = {"wikidata": q}
        attrs = {}
        if e["inception"]:
            attrs["inception"] = e["inception"]
        if e["dissolved"]:
            attrs["dissolved"] = e["dissolved"]
        if attrs:
            ent["attributes"] = attrs
        ent["source_id"] = "wikidata"
        out.append(ent)
    return out


def locality_entities(places: dict[str, Any], known: set[str]) -> tuple[list[dict[str, Any]], int]:
    out, orphan = [], 0
    for f in places["features"]:
        p = f["properties"]
        ne_id = p.get("ne_id")
        lon, lat = f["geometry"]["coordinates"][:2]
        ent: dict[str, Any] = {"id": f"locality:ne:{ne_id}", "kind": "locality", "name": p["name"]}
        ident = {"ne_id": str(ne_id)}
        if _clean(p.get("wikidataid")):
            ident["wikidata"] = p["wikidataid"]
        ent["identifiers"] = ident
        parent = f"adm0:ne:{p['adm0_a3']}"
        if parent in known:
            ent["parent_ids"] = [parent]
        else:
            orphan += 1
        ent["classification"] = {"featurecla": _clean(p.get("featurecla")), "adm1": _clean(p.get("adm1name"))}
        ent["label_point"] = [round(lon, 4), round(lat, 4)]
        ent["location_precision"] = "settlement"
        ent["source_id"] = "natural-earth-vector"
        out.append(ent)
    out.sort(key=lambda e: e["id"])
    return out, orphan


def memberships(rows: list[dict[str, str]], wd_index: dict[str, str]) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    rels, unmatched = [], []
    seen: set[str] = set()
    for r in rows:
        stmt = r["statement"].rsplit("/", 1)[1]
        if stmt in seen:
            continue  # several start/end qualifiers produce one row each; keep the first in query order
        seen.add(stmt)
        org, member = wikidata.qid(r["org"]), wikidata.qid(r["member"])
        subject = wd_index.get(member)
        if subject is None:
            unmatched.append({"code": member, "name": r.get("memberLabel", ""), "org": org})
            continue
        rel: dict[str, Any] = {"id": f"wd-statement:{stmt}", "subject_id": subject, "predicate": "member_of",
                               "object_id": f"organisation:wd:{org}", "data_class": "reference", "source_id": "wikidata",
                               "method": "member_of"}
        attrs: dict[str, Any] = {"wikidata_statement": stmt}
        for k in ("start", "end"):
            d = wikidata.wd_date(r.get(k))
            if d:
                attrs[k] = d
                attrs[f"{k}_precision"] = wikidata.PRECISION.get(r.get(f"{k}Prec", ""), "unknown")
        rel["attributes"] = attrs
        rels.append(rel)
    rels.sort(key=lambda x: (x["object_id"], x["subject_id"], x["id"]))
    return rels, unmatched


MEMBERSHIP_TYPE = {
    "predicate": "member_of", "label": "Member of (international organisation)",
    "definition": "The country is or was a member of the organisation, as stated on Wikidata (property P463 'member of').",
    "methodology": ("Wikidata P463 statements on the member's item pointing at one of the curated organisations, with "
                    "start (P580) and end (P582) qualifiers where given, and their stated precision. Members that are not "
                    "Natural Earth Admin-0 units (e.g. the European Union in the G20, historical states) are listed as "
                    "unmatched in the manifest. Observer, partner and suspended status are not distinguished unless "
                    "Wikidata models them as separate statements."),
    "directed": True,
    "missing": "A missing start or end date means Wikidata gives none, not that membership is open-ended or began at founding.",
    "not_to_be_read_as": "Membership is an institutional fact; it does not imply alignment, alliance or shared policy.",
}


def build(data_root: Path, *, refresh: bool = False, update_pins: bool = False) -> dict[str, Any]:
    pins = Pins.load("entity-registry", update=update_pins)
    places_art = pins.fetch(NE_PLACES_URL, data_root / "raw" / "natural-earth" / "v5.1.2" / "ne_50m_populated_places_simple.geojson",
                            refresh=refresh)
    voeten_art = pins.fetch(VOETEN_IDEAL_POINTS_URL, data_root / "raw" / "voeten" / "IdealpointestimatesFP_2026FP.csv", refresh=refresh)
    cameo_art = pins.fetch(CAMEO_COUNTRY_URL, data_root / "raw" / "gdelt" / "CAMEO.country.txt", refresh=refresh)
    org_art = pins.fetch(wikidata.query_url(wikidata.ORG_QUERY), data_root / "raw" / "wikidata" / "organisations.json", refresh=refresh)
    mem_art = pins.fetch(wikidata.query_url(wikidata.MEMBERSHIP_QUERY), data_root / "raw" / "wikidata" / "memberships.json",
                         refresh=refresh)
    pins.save()
    upins = Pins.load("ucdp")  # same pinned inputs as the UCDP pipeline (never updated from here)
    ged, cand = ucdp_ged.inputs(data_root, upins, refresh=False)

    countries = load_country_entities(data_root)
    known = {e["id"] for e in countries}
    iso3 = {e["identifiers"]["iso3166_1_alpha3"]: e["id"] for e in countries if "iso3166_1_alpha3" in e["identifiers"]}
    wd_index = {e["identifiers"]["wikidata"]: e["id"] for e in countries if "wikidata" in e["identifiers"]}

    crosswalks = [fips_crosswalk(_ne_raw(data_root), known), gw_crosswalk(known),
                  cow_crosswalk(voeten_art.path.read_text(encoding="utf-8"), iso3),
                  cameo_crosswalk(cameo_art.path.read_text(encoding="utf-8"), iso3)]
    actors = actor_entities(ucdp_ged.actors_from_inputs(ged.path, [a.path for _v, a in cand]))
    orgs = organisation_entities(wikidata.bindings(json.loads(org_art.path.read_text(encoding="utf-8"))))
    localities, orphans = locality_entities(json.loads(places_art.path.read_text(encoding="utf-8")), known)

    rel_dir = f"processed/{LAYER_ID}"
    docs = {
        "crosswalks": ("crosswalks", None, {"crosswalks": crosswalks}),
        "actors": ("entities", "actor", {"entities": actors}),
        "organisations": ("entities", "organisation", {"entities": orgs}),
        "localities": ("entities", "locality", {"entities": localities}),
    }
    remove_stale(data_root / rel_dir, {f"{k}.json" for k in docs})
    partitions, artefacts = [], []
    for key, (role, kind, body) in docs.items():
        doc = {"layer_id": LAYER_ID, "key": key, **body}
        validate(doc, "entity-registry-partition.schema.json", key)
        for e in body.get("entities", []):
            validate(e, "entity.schema.json", e["id"])
        rel = f"{rel_dir}/{key}.json"
        write_json(data_root / rel, doc, compact=True)
        part: dict[str, Any] = {"key": key, "path": rel, "role": role,
                                "records": len(body["entities"]) if role == "entities" else sum(len(c["mappings"]) for c in crosswalks)}
        if kind:
            part["entity_kind"] = kind
        partitions.append(part)
        artefacts.append(artefact(data_root, rel, role))

    def inp(a):
        return {"url": a.url, "sha256": a.sha256, "bytes": a.bytes, "retrieved_at": a.retrieved_at}

    all_inputs = [places_art, voeten_art, cameo_art, org_art, mem_art, ged] + [a for _v, a in cand]
    retrieved = max(a.retrieved_at for a in all_inputs)
    manifest = {
        "schema_version": "1.0", "id": LAYER_ID, "title": "Entity registry (actors, organisations, settlements, code crosswalks)",
        "description": (f"Stable identifiers beyond countries: {len(actors)} UCDP actors, {len(orgs)} international "
                        f"organisations (Wikidata), {len(localities)} populated places (Natural Earth 1:50m), and "
                        "crosswalks from FIPS 10-4, Gleditsch-Ward, Correlates of War and CAMEO country codes to the "
                        "Natural Earth country ids. Ambiguous and unmatched codes are listed, never dropped. Entities are "
                        "never merged because their names are similar. Loaded on demand by kind."),
        "category": "reference", "data_class": "reference",
        "representation": {"type": "table"},
        "encoding": {"format": "stratum-entity-registry", "partitions": partitions,
                     "limitations": [
                         "UCDP actor names are those used in GED events; UCDP's separate actor dataset (with original-"
                         "language names) is not yet integrated.",
                         "Wikidata organisation data is community-edited and not independently verified.",
                         "Populated places are Natural Earth's cartographic selection at 1:50m, not a complete gazetteer; "
                         "they are reference points only and are not used to geolocate events.",
                         "Administrative regions (Admin-1) are not yet in the registry (geoBoundaries is a candidate).",
                     ]},
        "access": {"mode": "bundled", "notes": "Built by stratum-pipelines; loaded by the client only when needed."},
        "source_ids": ["ucdp-ged", "wikidata", "natural-earth-vector", "voeten-unga", "gdelt-events"],
        "license_ids": ["ucdp-cc-by-4-0", "cc0-1-0", "natural-earth-public-domain", "gdelt-terms"],
        "temporal": {"type": "snapshot", "reference_date": retrieved[:10],
                     "notes": "Identifiers are stable; attributes such as actor names reflect the source versions used."},
        "provenance": {"retrieved_at": retrieved, "source_version": "UCDP GED 26.1 + Candidate 26.0.10; Wikidata query "
                       f"{org_art.retrieved_at[:10]}; Natural Earth 5.1.2; UNGA ideal points FP 2026",
                       "pipeline": "stratum_pipelines.entity_registry", "inputs": [inp(a) for a in all_inputs],
                       "artefacts": artefacts},
        "display": {"default_visible": False, "default_opacity": 1, "z_index": 90},
        "attribution": "UCDP (CC BY 4.0); Wikidata (CC0); Natural Earth; GDELT Project (gdeltproject.org)",
    }
    validate(manifest, "layer-manifest.schema.json", LAYER_ID)
    write_json(data_root / "catalog" / "layers" / f"{LAYER_ID}.manifest.json", manifest)

    # Membership relationships.
    rels, unmatched = memberships(wikidata.bindings(json.loads(mem_art.path.read_text(encoding="utf-8"))), wd_index)
    remove_stale(data_root / f"processed/{MEMBERSHIP_LAYER}", {"memberships.json"})
    rel, art = write_columnar(data_root, MEMBERSHIP_LAYER, "memberships", "relationship", rels, nested=("attributes",),
                              dict_fields=("object_id", "subject_id", "attributes.start_precision", "attributes.end_precision"),
                              validate_with="relationship.schema.json")
    um_orgs = defaultdict(list)
    for u in unmatched:
        um_orgs[u["org"]].append(f"{u['name'] or u['code']} ({u['code']})")
    mm = {
        "schema_version": "1.0", "id": MEMBERSHIP_LAYER, "title": "International organisation memberships (Wikidata)",
        "description": (f"{len(rels)} membership statements linking Natural Earth countries to {len(orgs)} international "
                        f"organisations, from Wikidata. {len(unmatched)} statements name members that are not Natural Earth "
                        "countries (organisations, historical states) and are listed in the limitations."),
        "category": "geopolitics", "data_class": "reference", "representation": {"type": "network", "geometry": "mixed"},
        "encoding": {"format": "stratum-relationships",
                     "partitions": [{"key": "memberships", "path": rel, "role": "relationships", "records": len(rels)}],
                     "relationship_types": [MEMBERSHIP_TYPE],
                     "limitations": [
                         "Wikidata is community-edited: membership lists and dates can be incomplete or out of date.",
                         "Dates carry Wikidata's precision; a year-precision date is shown as a year only.",
                         "Unmatched members: " + "; ".join(f"organisation:wd:{o}: {', '.join(v)}" for o, v in sorted(um_orgs.items())),
                     ]},
        "access": {"mode": "bundled", "notes": "Pinned Wikidata Query Service response, processed by stratum-pipelines."},
        "source_ids": ["wikidata"], "license_ids": ["cc0-1-0"],
        "temporal": {"type": "snapshot", "reference_date": mem_art.retrieved_at[:10],
                     "notes": "Wikidata as queried on the reference date; membership start and end dates are per statement."},
        "provenance": {"retrieved_at": mem_art.retrieved_at, "source_version": f"Wikidata query of {mem_art.retrieved_at[:10]}",
                       "source_url": wikidata.ENDPOINT, "pipeline": "stratum_pipelines.entity_registry",
                       "inputs": [inp(mem_art), inp(org_art)], "artefacts": [art]},
        "display": {"default_visible": False, "default_opacity": 1, "z_index": 91},
        "attribution": "Wikidata (CC0)",
    }
    validate(mm, "layer-manifest.schema.json", MEMBERSHIP_LAYER)
    write_json(data_root / "catalog" / "layers" / f"{MEMBERSHIP_LAYER}.manifest.json", mm)
    return {"layers": [LAYER_ID, MEMBERSHIP_LAYER], "actors": len(actors), "organisations": len(orgs),
            "localities": len(localities), "localities_without_country": orphans,
            "crosswalks": {c["scheme"]: [len(c["mappings"]), len(c["ambiguous"]), len(c["unmatched"])] for c in crosswalks},
            "memberships": len(rels), "memberships_unmatched": len(unmatched)}
