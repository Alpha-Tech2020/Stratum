"""GDELT 2.0 events -> ``gdelt-events-7d`` (reported events, fixed seven-day snapshot).

Selection (all documented in the manifest's ``encoding.filter``):
* every 15-minute export with DATEADDED in [WINDOW_START, WINDOW_END) (UTC);
* root events only (IsRootEvent = 1: the event appears in an article's lead paragraph);
* NumSources >= MIN_SOURCES (GDELT: information sources with at least one mention in the 15-minute
  update); a volume threshold to keep the snapshot small, not a reliability test;
* SQLDATE (GDELT's occurrence date) inside the window: older dates are usually references to
  past events and are dropped (counted in the manifest).

De-duplication: GDELT emits one record per article cluster and coding, so one real-world
report often yields several records. Records with the same occurrence date, actor codes,
CAMEO base code and action location (feature id, else country) are merged as duplicate
reports. The kept record has the most sources; the merged GDELT ids and their first-seen
article URLs are kept. NumSources is NOT summed (syndicated copies are not independent
corroboration): the record carries the largest single value.

Evidence status is ``reported``: machine-coded from news text, not verified."""

from __future__ import annotations

import json
import urllib.error
from collections import Counter, defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from stratum_core import validate

from .intel import day_bounds, load_country_entities, write_partitions
from .io import write_json
from .pins import Pins
from .providers import gdelt

LAYER_ID = "gdelt-events-7d"
SOURCE_ID = "gdelt-events"
LICENSE_ID = "gdelt-terms"
WINDOW_START = datetime(2026, 12, 2, tzinfo=UTC)
WINDOW_END = datetime(2026, 12, 9, tzinfo=UTC)  # exclusive
MIN_SOURCES = 3  # 97.6% of in-window root events have NumSources = 1 (measured 2026-12-09)
MAX_URLS = 5
ATTRIBUTION = "GDELT Project (https://www.gdeltproject.org/): GDELT 2.0 Event Database"

LIMITATIONS = [
    "GDELT records are machine-coded from news articles: actors, event types and locations are extracted automatically "
    "and are often wrong (misread actors, wrong place names, opinion pieces coded as events).",
    "A record is a report that something happened, not confirmation that it did. Evidence status is 'reported'.",
    "Coverage follows news attention: places and topics covered by English-language and online media dominate. Counts "
    "measure reporting intensity, not how often things happen, and not risk or stability.",
    "Country-level records carry the country's centroid in GDELT; STRATUM drops that point and shows them as country-level.",
    "Several records can describe one story; STRATUM merges exact duplicates (see dedup) but cannot merge differently "
    "coded reports of the same event.",
    "Linked articles are the first article in which GDELT found each record; they may be syndicated copies of one "
    "report, and links can break.",
    "GDELT does not correct or retract records after publication.",
]


def dedup_key(r: dict[str, str]) -> str:
    place = r["ActionGeo_FeatureID"].strip() or f"country:{r['ActionGeo_CountryCode'].strip()}"
    return "|".join([r["SQLDATE"], r["Actor1Code"].strip(), r["Actor2Code"].strip(), r["EventBaseCode"], place])


def transform(files: list[tuple[str, list[dict[str, str]]]], codes: dict[str, str], fips: dict[str, Any],
              cameo: dict[str, Any]) -> dict[str, Any]:
    """files: (DATEADDED stamp, rows) in time order. Pure function of its inputs."""
    start_d, end_d = WINDOW_START.strftime("%Y%m%d"), (WINDOW_END.date().toordinal() - 1)
    end_s = datetime.fromordinal(end_d).strftime("%Y%m%d")
    stats = Counter()
    clusters: dict[str, list[dict[str, str]]] = defaultdict(list)
    for _stamp, rows in files:
        for r in rows:
            stats["rows"] += 1
            if r["IsRootEvent"] != "1":
                stats["not_root"] += 1
                continue
            if gdelt.num(r["NumSources"]) < MIN_SOURCES:
                stats["below_min_sources"] += 1
                continue
            if not (start_d <= r["SQLDATE"] <= end_s):
                stats["occurrence_outside_window"] += 1
                continue
            stats["selected"] += 1
            clusters[dedup_key(r)].append(r)
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    unresolved_n = 0
    for key, rows in clusters.items():
        rows.sort(key=lambda r: (-gdelt.num(r["NumSources"]), int(r["GLOBALEVENTID"])))
        rec = to_record(rows[0], rows[1:], key, codes, fips, cameo)
        unresolved_n += bool(rec.get("unresolved"))
        groups[rec["occurred"]["instant"]].append(rec)
    for recs in groups.values():
        recs.sort(key=lambda r: (r["first_seen"], int(r["provider_event_id"])))
    stats["after_dedup"] = sum(len(v) for v in groups.values())
    stats["merged_duplicates"] = stats["selected"] - stats["after_dedup"]
    return {"groups": dict(groups), "stats": dict(stats), "unresolved": unresolved_n}


def to_record(r: dict[str, str], dups: list[dict[str, str]], key: str, codes: dict[str, str], fips: dict[str, Any],
              cameo: dict[str, Any]) -> dict[str, Any]:
    code = r["EventCode"]
    a1, a2 = gdelt.actor(r, 1), gdelt.actor(r, 2)
    label = codes.get(code) or codes.get(r["EventBaseCode"]) or f"CAMEO {code}"
    parts = [a1["Name"] or "(actor not identified)", label]
    if a2["Name"]:
        parts.append(a2["Name"])
    geo_type = r["ActionGeo_Type"].strip()
    location: dict[str, Any]
    if geo_type in gdelt.GEO_TYPE:
        precision, basis = gdelt.GEO_TYPE[geo_type]
        location = {"precision": precision, "precision_basis": basis}
        lon, lat = gdelt.coord(r["ActionGeo_Long"]), gdelt.coord(r["ActionGeo_Lat"])
        if precision != "country" and lon is not None and lat is not None:
            location["point"] = [lon, lat]
        elif precision != "country":
            location = {"precision": "unknown", "precision_basis": "GDELT gave a place without coordinates"}
    else:
        location = {"precision": "unknown", "precision_basis": "GDELT geo type 0: no location extracted"}
    if r["ActionGeo_FullName"].strip():
        location["name"] = r["ActionGeo_FullName"].strip()
    entities: list[dict[str, str]] = []
    unresolved: list[dict[str, str]] = []
    cc = r["ActionGeo_CountryCode"].strip()
    if cc:
        if cc in fips["mappings"]:
            location["country_id"] = fips["mappings"][cc]
            entities.append({"id": fips["mappings"][cc], "role": "location_country"})
        else:
            amb = next((a for a in fips["ambiguous"] if a["code"] == cc), None)
            unresolved.append({"scheme": "fips_10_4", "code": cc, "role": "location_country",
                               "reason": f"ambiguous: {', '.join(amb['candidates'])}" if amb else "FIPS code not in the crosswalk"})
    for n, a in ((1, a1), (2, a2)):
        c = a["CountryCode"]
        if not c:
            continue
        if c in cameo["mappings"]:
            if not any(e["id"] == cameo["mappings"][c] and e["role"] == f"actor{n}_country" for e in entities):
                entities.append({"id": cameo["mappings"][c], "role": f"actor{n}_country"})
        else:
            unresolved.append({"scheme": "cameo_country", "code": c, "role": f"actor{n}_country",
                               "reason": "CAMEO code is not a Natural Earth country (region, group or other code)"})
    urls: list[str] = []
    for x in [r, *dups]:
        u = gdelt.clean_url(x["SOURCEURL"])
        if u and u not in urls:
            urls.append(u)
    first_seen = min(gdelt.stamp_iso(x["DATEADDED"]) for x in [r, *dups])
    attrs: dict[str, Any] = {
        "cameo_event_code": code, "cameo_base_code": r["EventBaseCode"], "cameo_root_code": r["EventRootCode"],
        "quad_class": gdelt.QUAD_CLASS.get(r["QuadClass"], r["QuadClass"]),
        "num_mentions": gdelt.num(r["NumMentions"]), "num_articles": gdelt.num(r["NumArticles"]),
    }
    for n, a in ((1, a1), (2, a2)):
        if a["Code"]:
            attrs[f"actor{n}_code"] = a["Code"]
        if a["Name"]:
            attrs[f"actor{n}_name"] = a["Name"]
    if r["ActionGeo_FeatureID"].strip():
        attrs["action_geo_feature_id"] = r["ActionGeo_FeatureID"].strip()
    if len(urls) > MAX_URLS:
        attrs["additional_source_urls_not_kept"] = len(urls) - MAX_URLS
    rec: dict[str, Any] = {
        "schema_version": "intel-event/1.0",
        "id": f"{SOURCE_ID}:{r['GLOBALEVENTID']}",
        "provider_id": SOURCE_ID,
        "provider_event_id": r["GLOBALEVENTID"],
        "category": gdelt.category_for(code),
        "subcategory": codes.get(r["EventRootCode"], r["EventRootCode"]),
        "source_classification": {"scheme": "CAMEO event code", "code": code, "label": label},
        "title": " · ".join(parts),
        "occurred": {"instant": gdelt.sqldate_iso(r["SQLDATE"]), "precision": "day"},
        "occurred_basis": "GDELT SQLDATE: the date GDELT attributes to the event from the article text (day precision)",
        "first_seen": first_seen,
        "location": location,
        "entities": entities,
    }
    if unresolved:
        rec["unresolved"] = unresolved
    rec.update({
        "evidence_status": "reported", "revision_status": "final",
        "sources": [{"url": u} for u in urls[:MAX_URLS]],
        "reported_source_count": max(gdelt.num(x["NumSources"]) for x in [r, *dups]),
    })
    if dups:
        rec["dedup"] = {"method": "same SQLDATE, actor codes, CAMEO base code and action location", "key": key,
                        "merged": sorted((x["GLOBALEVENTID"] for x in dups), key=int)}
    rec.update({"data_class": "estimated", "license_id": LICENSE_ID, "attribution": ATTRIBUTION, "attributes": attrs})
    return rec


def build(data_root: Path, *, refresh: bool = False, update_pins: bool = False) -> dict[str, Any]:
    pins = Pins.load("gdelt", update=update_pins)
    codes_art = pins.fetch(gdelt.EVENTCODES_URL, data_root / "raw" / "gdelt" / "CAMEO.eventcodes.txt", refresh=refresh)
    files, inputs, missing = [], [], []
    for stamp, url in gdelt.interval_urls(WINDOW_START, WINDOW_END):
        try:
            art = pins.fetch(url, data_root / "raw" / "gdelt" / "v2" / f"{stamp}.export.CSV.zip", refresh=refresh)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                missing.append(stamp)
                continue
            raise
        files.append((stamp, list(gdelt.read_export(art.path))))
        inputs.append(art)
    pins.save()
    registry = data_root / "processed" / "stratum-entity-registry" / "crosswalks.json"
    cws = {c["scheme"]: c for c in json.loads(registry.read_text(encoding="utf-8"))["crosswalks"]}
    out = transform(files, gdelt.read_eventcodes(codes_art.path.read_text(encoding="utf-8")), cws["fips_10_4"], cws["cameo_country"])
    load_country_entities(data_root)  # the country layer must exist (crosswalk targets)
    dict_fields = ("subcategory", "category", "source_classification.code", "source_classification.label", "occurred_basis",
                   "location.precision", "location.precision_basis", "location.country_id", "location.name", "entities",
                   "unresolved", "attributes.cameo_event_code", "attributes.cameo_base_code", "attributes.cameo_root_code",
                   "attributes.quad_class", "attributes.actor1_code", "attributes.actor2_code", "attributes.actor1_name",
                   "attributes.actor2_name", "first_seen", "title")
    parts, arts = write_partitions(data_root, LAYER_ID, out["groups"], bounds=day_bounds, dict_fields=dict_fields)
    st = out["stats"]
    retrieved = max(a.retrieved_at for a in inputs)
    cats = [{"id": c, "label": gdelt.CATEGORY_LABELS[c], "derivation": d} for c, _p, d in gdelt.CATEGORY_RULES]
    last_day = (WINDOW_END.date().toordinal() - 1)
    manifest = {
        "schema_version": "1.0", "id": LAYER_ID, "title": "Reported events, 2–8 Dec 2026 (GDELT, machine-coded news)",
        "description": (f"{st['after_dedup']} reported events machine-coded by GDELT from online news first seen between "
                        f"{WINDOW_START:%Y-%m-%d} and {datetime.fromordinal(last_day):%Y-%m-%d} (UTC): root events carried by at "
                        f"least {MIN_SOURCES} sources, after merging {st['merged_duplicates']} duplicate records. A fixed "
                        "snapshot, not a live feed. Reports, not verified events; counts reflect news coverage."),
        "category": "geopolitics", "data_class": "estimated",
        "representation": {"type": "vector", "geometry": "point"},
        "encoding": {"format": "stratum-intel-events", "partitions": parts, "event_categories": cats,
                     "limitations": LIMITATIONS + ([f"{len(missing)} 15-minute files were not published by GDELT: "
                                                    + ", ".join(missing)] if missing else []),
                     "dedup": {"method": "same SQLDATE, actor codes, CAMEO base code and action location; keep the record "
                                         "with most sources; NumSources is the maximum, not the sum",
                               "input_records": st["selected"], "output_records": st["after_dedup"]},
                     "filter": {"dateadded_from": WINDOW_START.isoformat().replace("+00:00", "Z"),
                                "dateadded_to_exclusive": WINDOW_END.isoformat().replace("+00:00", "Z"),
                                "is_root_event": True, "min_num_sources": MIN_SOURCES,
                                "rows_read": st["rows"], "excluded_not_root": st.get("not_root", 0),
                                "excluded_below_min_sources": st.get("below_min_sources", 0),
                                "excluded_occurrence_outside_window": st.get("occurrence_outside_window", 0),
                                "files_read": len(files), "files_missing": len(missing)}},
        "access": {"mode": "bundled", "notes": "Fixed snapshot built by stratum-pipelines from GDELT's 15-minute export "
                                               "files; not live and not refreshed automatically."},
        "source_ids": [SOURCE_ID], "license_ids": [LICENSE_ID],
        "temporal": {"type": "period", "start": WINDOW_START.strftime("%Y-%m-%d"),
                     "end": datetime.fromordinal(last_day).strftime("%Y-%m-%d"), "resolution": "P1D",
                     "notes": "Occurrence dates are GDELT's estimate (day precision); first-seen times are the 15-minute "
                              "interval in which GDELT first found the report (UTC)."},
        "provenance": {"retrieved_at": retrieved, "source_version": f"GDELT 2.0 exports {WINDOW_START:%Y-%m-%d} to "
                       f"{datetime.fromordinal(last_day):%Y-%m-%d}", "source_url": gdelt.BASE,
                       "pipeline": "stratum_pipelines.gdelt_events",
                       "query": {"dateadded_from": WINDOW_START.isoformat(), "min_num_sources": MIN_SOURCES},
                       "inputs": [{"url": a.url, "sha256": a.sha256, "bytes": a.bytes, "retrieved_at": a.retrieved_at}
                                  for a in [codes_art, *inputs]],
                       "artefacts": arts},
        "display": {"default_visible": False, "default_opacity": 0.9, "z_index": 42},
        "attribution": ATTRIBUTION,
    }
    validate(manifest, "layer-manifest.schema.json", LAYER_ID)
    write_json(data_root / "catalog" / "layers" / f"{LAYER_ID}.manifest.json", manifest)
    return {"layer": LAYER_ID, **st, "unresolved": out["unresolved"], "files": len(files), "missing": missing}
