"""UCDP Georeferenced Event Dataset -> three STRATUM layers.

* ``ucdp-ged-events``: GED 26.1 events in the detail window (DETAIL_START onwards), as
  ``intel-event`` records in monthly columnar partitions. Evidence status ``documented``.
* ``ucdp-ged-counts``: number of GED 26.1 events per country, month and type of violence for
  the whole dataset (1989-2025). Counts of records, not a measure of intensity.
* ``ucdp-candidate-events``: UCDP Candidate Events for 2026 (monthly preliminary releases),
  evidence status ``preliminary``; records re-issued in a later release are ``revised``.

Country attribution (ADR-027): the event's coded point is located in present-day Natural
Earth polygons. Events coded only to a country (where_prec 6), or whose point falls outside
every polygon (e.g. on a coastline), fall back to UCDP's own Gleditsch-Ward country code
through a reviewed crosswalk that is valid only where the GW state matches the present-day
unit on that date. Anything else is listed in ``unresolved`` with the reason.

``transform`` functions are pure (no clock, no network)."""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from stratum_core import validate

from .intel import PolygonLocator, month_bounds, write_partitions
from .io import artefact, remove_stale, write_json
from .pins import Pins
from .providers import ucdp

GED_LAYER = "ucdp-ged-events"
COUNTS_LAYER = "ucdp-ged-counts"
CANDIDATE_LAYER = "ucdp-candidate-events"
GED_SOURCE = "ucdp-ged"
CANDIDATE_SOURCE = "ucdp-candidate"
LICENSE_ID = "ucdp-cc-by-4-0"
DETAIL_START = "2024-01-01"  # size budget: see DATA_SOURCES.md (GED detail window)
GED_END = "2025-12-31"
CANDIDATE_FILES = (  # oldest release first; a later release supersedes the same event id
    ("26.0.1-9", "https://ucdp.uu.se/downloads/candidateged/GEDEvent_v26_01_26_09.csv"),
    ("26.0.10", ucdp.CANDIDATE_URL),
)
GED_ATTRIBUTION = "UCDP Georeferenced Event Dataset (GED) Global version 26.1, Uppsala Conflict Data Program (CC BY 4.0)"
CANDIDATE_ATTRIBUTION = "UCDP Candidate Events Dataset 2026 (preliminary), Uppsala Conflict Data Program (CC BY 4.0)"
CATEGORY = {"id": "organised-violence", "label": "Organised violence",
            "derivation": "Every UCDP event: an incident of organised violence with at least one death (UCDP definition). "
                          "Subcategory is UCDP type_of_violence (state-based, non-state, one-sided)."}
CIVILIANS_ACTOR = "1"  # UCDP actor id for 'Civilians' (side B of one-sided violence); not an organisation

LIMITATIONS = [
    "UCDP records organised violence with at least one death; it does not record protests, diplomacy or other events.",
    "Coverage depends on news and NGO reporting available to UCDP coders; areas with little reporting are under-represented.",
    "Fatality figures are UCDP's best, low and high estimates from the cited sources, not verified counts.",
    "Event counts measure how many incidents UCDP coded, not the severity of a conflict or the stability of a country.",
    "Countries are assigned by locating the coded point in present-day Natural Earth boundaries (see DATA_SOURCES.md), "
    "which can differ from UCDP's own country field (e.g. Gaza and the West Bank, coded by UCDP under Israel).",
]
CANDIDATE_LIMITATIONS = [
    "Candidate events are preliminary monthly releases: UCDP revises, merges or removes them before the annual GED release.",
    "code_status other than 'Clear' marks events UCDP is still checking (dyad, deaths, geography, type of violence, sources).",
] + LIMITATIONS[:4]


def _country(ev: dict[str, Any], locator: PolygonLocator | None) -> tuple[str | None, str, str | None]:
    """(entity id, method, reason-if-none)."""
    if ev["where_prec"] in ("1", "2", "3", "4", "5") and locator is not None:
        hits = locator.locate(ev["lon"], ev["lat"])
        if len(hits) == 1:
            return hits[0], "point in present-day Natural Earth polygon", None
        if len(hits) > 1:
            return None, "", f"coded point falls in {len(hits)} overlapping polygons ({', '.join(hits)})"
    if ev["where_prec"] == "7":
        return None, "", "international waters or airspace (UCDP where_prec 7)"
    eid, reason = ucdp.gw_entity(ev["country_gw"], ev["start"])
    if eid:
        return eid, "UCDP country code (GW) via reviewed crosswalk", None
    return None, "", reason


def actor_id(code: str) -> str:
    return f"actor:ucdp:{code}"


def to_record(ev: dict[str, Any], locator: PolygonLocator | None, *, provider: str, evidence: str, revision: str,
              attribution: str) -> dict[str, Any]:
    slug, label = ucdp.VIOLENCE_TYPES[ev["violence"]]
    precision, precision_basis = ucdp.WHERE_PREC[ev["where_prec"]]
    tprec, tbasis = ucdp.DATE_PREC[ev["date_prec"]]
    location: dict[str, Any] = {"precision": precision, "precision_basis": precision_basis}
    if precision != "country":
        location["point"] = [ev["lon"], ev["lat"]]
    if ev["where"]:
        location["name"] = ev["where"]
    country, method, reason = _country(ev, locator)
    entities: list[dict[str, str]] = []
    unresolved: list[dict[str, str]] = []
    if country:
        location["country_id"] = country
        entities.append({"id": country, "role": "location_country"})
    else:
        unresolved.append({"scheme": "location", "code": ev["country_gw"], "name": ev["country"], "role": "location_country",
                           "reason": reason or "not attributable"})
    entities.append({"id": actor_id(ev["side_a_id"]), "role": "side_a"})
    if ev["side_b_id"] != CIVILIANS_ACTOR:
        entities.append({"id": actor_id(ev["side_b_id"]), "role": "side_b"})
    published = min((s["published"] for s in ev["sources"] if s.get("published")), default=None)
    attrs: dict[str, Any] = {"conflict_name": ev["conflict_name"], "ucdp_country": ev["country"], "ucdp_country_gw": ev["country_gw"]}
    if country:
        attrs["country_method"] = method
    for k_out, k_in in (("deaths_best", "best"), ("deaths_low", "low"), ("deaths_high", "high"), ("deaths_side_a", "deaths_a"),
                        ("deaths_side_b", "deaths_b"), ("deaths_civilians", "deaths_civilians"), ("deaths_unknown", "deaths_unknown")):
        if ev[k_in] is not None:
            attrs[k_out] = ev[k_in]
    if ev["clarity"] in ucdp.EVENT_CLARITY:
        attrs["event_clarity"] = ucdp.EVENT_CLARITY[ev["clarity"]]
    if ev["adm_1"]:
        attrs["adm_1"] = ev["adm_1"]
    if ev["region"]:
        attrs["region"] = ev["region"]
    if ev["source_original"]:
        attrs["source_original"] = ev["source_original"]
    if ev["code_status"] and provider == CANDIDATE_SOURCE:
        attrs["code_status"] = ev["code_status"]
    rec: dict[str, Any] = {
        "schema_version": "intel-event/1.0",
        "id": f"{provider}:{ev['id']}",
        "provider_id": provider,
        "provider_event_id": ev["id"],
        "category": CATEGORY["id"],
        "subcategory": slug,
        "source_classification": {"scheme": "UCDP type_of_violence", "code": ev["violence"], "label": label},
        "title": ev["dyad_name"],
        "occurred": {"start": ev["start"], "end": ev["end"], "precision": tprec},
        "occurred_basis": tbasis,
    }
    if published:
        rec["published"] = published
    rec["location"] = location
    rec["entities"] = entities
    if unresolved:
        rec["unresolved"] = unresolved
    rec.update({"evidence_status": evidence, "revision_status": revision, "sources": ev["sources"]})
    if ev["number_of_sources"] is not None and ev["number_of_sources"] >= 0:
        rec["reported_source_count"] = ev["number_of_sources"]
    rec["relation_keys"] = {"ucdp_conflict": ev["conflict_id"], "ucdp_dyad": ev["dyad_id"]}
    rec.update({"data_class": "observed", "license_id": LICENSE_ID, "attribution": attribution, "attributes": attrs})
    return rec


def collect_actors(events: Iterable[dict[str, Any]], into: dict[str, dict[str, Any]]) -> None:
    """Actor names and GW codes as they appear in GED (latest name wins for display; all kept as aliases)."""
    for ev in events:
        for side in ("a", "b"):
            code, name, gw = ev[f"side_{side}_id"], ev[f"side_{side}"], ev[f"gwno{side}"]
            if code == CIVILIANS_ACTOR or not code or code == "-1":
                continue
            a = into.setdefault(code, {"names": [], "gw": set(), "first": ev["start"], "last": ev["start"]})
            if name not in a["names"]:
                a["names"].append(name)
            if gw:
                a["gw"].update(x.strip() for x in gw.replace(";", ",").split(",") if x.strip())
            a["first"] = min(a["first"], ev["start"])
            a["last"] = max(a["last"], ev["start"])


def transform_ged(rows: Iterable[dict[str, str]], locator: PolygonLocator | None) -> dict[str, Any]:
    """GED rows -> detail-window records grouped by month, counts over the whole dataset, actor list."""
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    counts: dict[str, Counter] = defaultdict(Counter)  # entity -> (month, type) -> n
    unassigned = Counter()
    months: set[str] = set()
    seen: set[str] = set()
    n = 0
    for row in rows:
        ev = ucdp.parse_row(row)
        if ev["id"] in seen:
            raise ValueError(f"GED event id {ev['id']} appears twice")
        seen.add(ev["id"])
        n += 1
        month = ev["start"][:7]
        months.add(month)
        country, _m, reason = _country(ev, locator)
        if country:
            counts[country][(month, ev["violence"])] += 1
        else:
            unassigned[reason or "not attributable"] += 1
        if ev["start"] >= DETAIL_START:
            groups[month].append(to_record(ev, locator, provider=GED_SOURCE, evidence="documented", revision="final",
                                           attribution=GED_ATTRIBUTION))
    for recs in groups.values():
        recs.sort(key=lambda r: (r["occurred"]["start"], int(r["provider_event_id"])))
    return {"groups": dict(groups), "counts": counts, "unassigned": unassigned, "months": sorted(months),
            "events": n}


def transform_candidates(releases: list[tuple[str, list[dict[str, str]]]], locator: PolygonLocator | None) -> dict[str, Any]:
    """Candidate releases, oldest first. A later release replaces an earlier record with the same id."""
    latest: dict[str, tuple[str, dict[str, Any]]] = {}
    revised: set[str] = set()
    for version, rows in releases:
        in_release: set[str] = set()
        for row in rows:
            ev = ucdp.parse_row(row)
            if ev["id"] in in_release:
                raise ValueError(f"candidate release {version}: event {ev['id']} appears twice")
            in_release.add(ev["id"])
            if ev["id"] in latest and latest[ev["id"]][1] != ev:
                revised.add(ev["id"])
            latest[ev["id"]] = (version, ev)
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for eid, (version, ev) in latest.items():
        status = "revised" if eid in revised else ("preliminary" if ev["code_status"] == "Clear" else "under_review")
        rec = to_record(ev, locator, provider=CANDIDATE_SOURCE, evidence="preliminary", revision=status,
                        attribution=CANDIDATE_ATTRIBUTION)
        rec["attributes"]["candidate_release"] = version
        groups[ev["start"][:7]].append(rec)
    for recs in groups.values():
        recs.sort(key=lambda r: (r["occurred"]["start"], int(r["provider_event_id"])))
    return {"groups": dict(groups), "revised": len(revised), "events": len(latest)}


def inputs(data_root: Path, pins: Pins, *, refresh: bool = False):
    """Fetch (or reuse) the pinned GED archive and candidate releases."""
    ged = pins.fetch(ucdp.GED_URL, data_root / "raw" / "ucdp" / "ged261-csv.zip", refresh=refresh, timeout=600)
    cand = [(v, pins.fetch(u, data_root / "raw" / "ucdp" / Path(u).name, refresh=refresh)) for v, u in CANDIDATE_FILES]
    return ged, cand


def actors_from_inputs(ged_path: Path, cand_paths: list[Path]) -> dict[str, dict[str, Any]]:
    """Every actor in GED 26.1 and the candidate releases, with the names and GW codes used for it."""
    actors: dict[str, dict[str, Any]] = {}
    collect_actors((ucdp.parse_row(r) for r in ucdp.read_ged_zip(ged_path)), actors)
    for p in cand_paths:
        collect_actors((ucdp.parse_row(r) for r in ucdp.read_csv_bytes(p.read_bytes())), actors)
    return actors


def counts_doc(counts: dict[str, Counter], months: list[str]) -> dict[str, Any]:
    t_index = {m: i for i, m in enumerate(months)}
    cats = [{"id": slug, "label": label} for _code, (slug, label) in sorted(ucdp.VIOLENCE_TYPES.items())]
    c_index = {code: i for i, code in enumerate(sorted(ucdp.VIOLENCE_TYPES))}
    out = {}
    for eid in sorted(counts):
        triples = sorted([t_index[m], c_index[v], n] for (m, v), n in counts[eid].items())
        out[eid] = triples
    return {
        "layer_id": COUNTS_LAYER, "key": "monthly", "resolution": "month", "times": months, "categories": cats, "counts": out,
        "data_class": "observed", "source_id": GED_SOURCE,
        "definition": ("Number of UCDP GED 26.1 event records per month (by date_start) and type of violence, by "
                       "present-day Natural Earth country. A month with no record is zero recorded events in UCDP's scope "
                       "(organised violence with at least one death), not missing data. Counts of coded incidents are not a "
                       "measure of conflict intensity."),
    }


def _manifest_common(layer_id: str, title: str, description: str, source: str, inputs: list, retrieved: str,
                     artefacts: list, partitions: list, temporal: dict, *, version: str, url: str, fmt: str,
                     extra_encoding: dict | None = None, z: int = 40, data_class: str = "observed") -> dict[str, Any]:
    enc: dict[str, Any] = {"format": fmt, "partitions": partitions}
    enc.update(extra_encoding or {})
    return {
        "schema_version": "1.0", "id": layer_id, "title": title, "description": description,
        "category": "geopolitics", "data_class": data_class,
        "representation": {"type": "vector", "geometry": "point"} if fmt == "stratum-intel-events" else {"type": "timeseries"},
        "encoding": enc,
        "access": {"mode": "bundled", "notes": "Cached snapshot built by stratum-pipelines from the provider's bulk download; not live."},
        "source_ids": [source], "license_ids": [LICENSE_ID], "temporal": temporal,
        "provenance": {"retrieved_at": retrieved, "source_version": version, "source_url": url,
                       "pipeline": "stratum_pipelines.ucdp_ged", "inputs": inputs, "artefacts": artefacts},
        "display": {"default_visible": False, "default_opacity": 0.9, "z_index": z},
        "attribution": GED_ATTRIBUTION if source == GED_SOURCE else CANDIDATE_ATTRIBUTION,
    }


def build(data_root: Path, *, refresh: bool = False, update_pins: bool = False) -> dict[str, Any]:
    pins = Pins.load("ucdp", update=update_pins)
    ged, cand = inputs(data_root, pins, refresh=refresh)
    pins.save()
    locator = PolygonLocator(data_root)
    out = transform_ged(ucdp.read_ged_zip(ged.path), locator)
    cout = transform_candidates([(v, list(ucdp.read_csv_bytes(a.path.read_bytes()))) for v, a in cand], locator)

    # Detail layer.
    dict_fields = ("title", "subcategory", "source_classification.code", "source_classification.label", "occurred_basis",
                   "location.precision", "location.precision_basis", "location.country_id", "location.name",
                   "relation_keys.ucdp_conflict", "relation_keys.ucdp_dyad", "attributes.conflict_name",
                   "attributes.ucdp_country", "attributes.ucdp_country_gw", "attributes.country_method",
                   "attributes.event_clarity", "attributes.adm_1", "attributes.region", "attributes.source_original",
                   "attributes.code_status", "attributes.candidate_release", "evidence_status", "revision_status",
                   "entities", "unresolved", "occurred.precision")
    parts, arts = write_partitions(data_root, GED_LAYER, out["groups"], bounds=month_bounds, dict_fields=dict_fields)
    ged_input = [{"url": ged.url, "sha256": ged.sha256, "bytes": ged.bytes, "retrieved_at": ged.retrieved_at}]
    n_detail = sum(len(v) for v in out["groups"].values())
    n_unres = sum(1 for v in out["groups"].values() for r in v if r.get("unresolved"))
    m = _manifest_common(
        GED_LAYER, "Organised violence events, 2024–2025 (UCDP GED 26.1)",
        (f"{n_detail} UCDP GED 26.1 events with a start date from {DETAIL_START} to {GED_END}: incidents of organised "
         "violence with at least one death, coded by UCDP from news and NGO sources (state-based, non-state and one-sided "
         f"violence). {n_unres} events could not be attributed to one present-day country and say why. Earlier years "
         "are available as monthly counts (ucdp-ged-counts). Partitioned by month."),
        GED_SOURCE, ged_input, ged.retrieved_at, arts, parts,
        {"type": "period", "start": DETAIL_START, "end": GED_END, "resolution": "P1D",
         "notes": "Occurrence dates are UTC calendar dates with UCDP's date precision; publication dates of source reports "
                  "can be months later. GED is released annually; this is version 26.1."},
        version=f"GED {ucdp.GED_VERSION}", url=ucdp.GED_URL, fmt="stratum-intel-events",
        extra_encoding={"event_categories": [CATEGORY], "limitations": LIMITATIONS,
                        "filter": {"date_start_from": DETAIL_START, "date_start_to": GED_END}},
    )
    validate(m, "layer-manifest.schema.json", GED_LAYER)
    write_json(data_root / "catalog" / "layers" / f"{GED_LAYER}.manifest.json", m)

    # Counts layer (whole dataset).
    doc = counts_doc(out["counts"], out["months"])
    validate(doc, "event-counts.schema.json", COUNTS_LAYER)
    rel = f"processed/{COUNTS_LAYER}/monthly.json"
    remove_stale(data_root / "processed" / COUNTS_LAYER, {"monthly.json"})
    write_json(data_root / rel, doc, compact=True)
    total = sum(sum(c.values()) for c in out["counts"].values())
    unassigned_total = sum(out["unassigned"].values())
    mc = _manifest_common(
        COUNTS_LAYER, "Organised violence event counts by country and month, 1989–2025 (UCDP GED 26.1)",
        (f"Monthly number of UCDP GED 26.1 event records per present-day country and type of violence, computed by the "
         f"pipeline from all {out['events']} GED events. {total} are attributed to a country; {unassigned_total} are not "
         "(international waters, territorial changes, or no single polygon) and are listed by reason in the manifest. "
         "These are counts of coded incidents, not a measure of intensity, severity or stability."),
        GED_SOURCE, ged_input, ged.retrieved_at, [artefact(data_root, rel, "counts")],
        [{"key": "monthly", "path": rel, "role": "counts", "start": f"{out['months'][0]}-01",
          "end": month_bounds(out["months"][-1])[1], "records": total, "entities": len(out["counts"])}],
        {"type": "series", "start": f"{out['months'][0]}-01", "end": month_bounds(out["months"][-1])[1], "resolution": "P1M"},
        version=f"GED {ucdp.GED_VERSION}", url=ucdp.GED_URL, fmt="stratum-event-counts",
        extra_encoding={"limitations": LIMITATIONS + [
            "Unattributed events by reason: " + "; ".join(f"{k} ({v})" for k, v in out["unassigned"].most_common())]},
    )
    validate(mc, "layer-manifest.schema.json", COUNTS_LAYER)
    write_json(data_root / "catalog" / "layers" / f"{COUNTS_LAYER}.manifest.json", mc)

    # Candidate layer.
    cparts, carts = write_partitions(data_root, CANDIDATE_LAYER, cout["groups"], bounds=month_bounds, dict_fields=dict_fields)
    c_inputs = [{"url": a.url, "sha256": a.sha256, "bytes": a.bytes, "retrieved_at": a.retrieved_at} for _v, a in cand]
    first, last = min(cout["groups"]), max(cout["groups"])
    mcand = _manifest_common(
        CANDIDATE_LAYER, "Organised violence events, 2026 preliminary (UCDP Candidate)",
        (f"{cout['events']} UCDP Candidate events from the monthly preliminary releases for 2026 "
         f"({', '.join(v for v, _ in CANDIDATE_FILES)}). {cout['revised']} were re-issued with changes in a later "
         "release and are marked revised. Preliminary: UCDP revises candidate events before the annual GED release."),
        CANDIDATE_SOURCE, c_inputs, max(a.retrieved_at for _v, a in cand), carts, cparts,
        {"type": "period", "start": f"{first}-01", "end": month_bounds(last)[1], "resolution": "P1D",
         "notes": "Preliminary monthly releases; later releases supersede earlier ones."},
        version=f"Candidate {ucdp.CANDIDATE_VERSION}", url=ucdp.CANDIDATE_URL, fmt="stratum-intel-events",
        extra_encoding={"event_categories": [CATEGORY], "limitations": CANDIDATE_LIMITATIONS}, z=41,
    )
    validate(mcand, "layer-manifest.schema.json", CANDIDATE_LAYER)
    write_json(data_root / "catalog" / "layers" / f"{CANDIDATE_LAYER}.manifest.json", mcand)

    return {"layers": [GED_LAYER, COUNTS_LAYER, CANDIDATE_LAYER], "ged_events": out["events"], "detail_events": n_detail,
            "unresolved_detail": n_unres, "counted": total, "unassigned": unassigned_total,
            "candidate_events": cout["events"], "candidate_revised": cout["revised"]}
