"""Strategic infrastructure reference layers (Phase 3, Increment 6).

``ne-ports``: Natural Earth 1:10m ports (public domain), 1,081 points with names. Natural
Earth carries no capacity, traffic or status: none is added. ``scalerank`` is kept only as
Natural Earth's cartographic display rank (the zoom at which a map would show the point),
never as a measure of size or importance.

``eia-oil-chokepoints``: the chokepoints analysed in EIA's "World Oil Transit Chokepoints"
(public domain, U.S. federal government), with EIA's Table 1 oil volumes as observations
(estimated: EIA analysis of tanker tracking and canal authority data). Locations come from
Wikidata coordinates (CC0) of curated items whose English labels are asserted at build time.
EIA lists the Cape of Good Hope as a major route, not a chokepoint; it is kept with that
category. Volumes are not a ranking and say nothing about current disruption.

Both layers are reference geometry for future trade and flow analysis; no routing, capacity
or trade modelling is implemented (Phase 3 scope)."""

from __future__ import annotations

import html
import json
import re
from pathlib import Path
from typing import Any

from shapely.geometry import Point
from stratum_core import validate

from .intel import PolygonLocator
from .io import write_json
from .pins import Pins
from .providers import wikidata

PORTS_LAYER = "ne-ports"
CHOKE_LAYER = "eia-oil-chokepoints"
NE_PORTS_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_ports.geojson"
EIA_URL = "https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints"
COAST_TOLERANCE_DEG = 0.2  # ports on the coastline often fall just outside the 1:50m polygons

# EIA Table 1 row label -> (slug, Wikidata item, expected English label, category, note)
CHOKEPOINTS: dict[str, tuple[str, str, str, str, str]] = {
    "Strait of Malacca": ("strait-of-malacca", "Q48359", "Strait of Malacca", "chokepoint", ""),
    "Strait of Hormuz": ("strait-of-hormuz", "Q79883", "Strait of Hormuz", "chokepoint", ""),
    "Suez Canal and SUMED Pipeline": ("suez-canal-sumed", "Q899", "Suez Canal", "chokepoint",
                                      "EIA reports the Suez Canal and the SUMED pipeline as one combined row; its volumes "
                                      "cannot be split between them. The point is the Suez Canal's Wikidata coordinate. "
                                      "The SUMED pipeline is a separate route (Ain Sukhna on the Gulf of Suez to Sidi Kerir "
                                      "on the Mediterranean) and is not drawn."),
    "Bab el-Mandeb": ("bab-el-mandeb", "Q83318", "Bab-el-Mandeb", "chokepoint", ""),
    "Danish Straits": ("danish-straits", "Q816210", "Danish straits", "chokepoint",
                       "EIA: the Danish Straits volumes do not include flows through the Kiel Canal."),
    "Turkish Straits (Dardanelles)": ("turkish-straits", "Q1051401", "Turkish straits", "chokepoint",
                                      "The Bosporus and the Dardanelles; the point is Wikidata's coordinate for the "
                                      "Turkish Straits item."),
    "Panama Canal": ("panama-canal", "Q7350", "Panama Canal", "chokepoint",
                     "EIA: Panama Canal data are by fiscal year (1 October to 30 September)."),
    "Cape of Good Hope": ("cape-of-good-hope", "Q4092", "Cape of Good Hope", "route",
                          "EIA: not a chokepoint but a major trade route and alternative to other chokepoints."),
}
# EIA rows that cover more than one asset: the Wikidata item locates one component only.
COMBINED_ROWS: dict[str, list[dict[str, str]]] = {
    "Q899": [
        {"name": "Suez Canal", "wikidata": "Q899", "drawn": "yes (representative point)"},
        {"name": "SUMED pipeline", "drawn": "no: Ain Sukhna (Gulf of Suez) to Sidi Kerir (Mediterranean); no geometry is bundled"},
    ],
}
COORD_QUERY = """SELECT ?item ?label ?coord WHERE {
  VALUES ?item { %s }
  ?item rdfs:label ?label FILTER(lang(?label) = "en")
  ?item wdt:P625 ?coord .
} ORDER BY ?item ?coord""" % " ".join(f"wd:{q}" for _s, q, *_ in sorted(CHOKEPOINTS.values(), key=lambda v: v[1]))


def country_of(locator: PolygonLocator, lon: float, lat: float) -> tuple[str | None, str]:
    hits = locator.locate(lon, lat)
    if len(hits) == 1:
        return hits[0], "point in Natural Earth 1:50m Admin-0 polygon"
    if len(hits) > 1:
        return None, f"point in {len(hits)} overlapping polygons"
    p = Point(lon, lat)
    i = locator.tree.nearest(p)
    if i is not None and locator.shapes[i].distance(p) <= COAST_TOLERANCE_DEG:
        return locator.ids[i], (f"nearest Natural Earth 1:50m Admin-0 polygon (point lies within {COAST_TOLERANCE_DEG}° "
                                "of its generalised coastline)")
    return None, "no Natural Earth polygon within tolerance"


def transform_ports(raw: dict[str, Any], locator: PolygonLocator) -> tuple[list[dict], dict[str, Any], list[str]]:
    entities, features, unlocated = [], [], []
    for f in raw["features"]:
        p = f["properties"]
        lon, lat = (round(c, 5) for c in f["geometry"]["coordinates"])
        eid = f"infrastructure:ne:{p['ne_id']}"
        country, method = country_of(locator, lon, lat)
        # Natural Earth gives no country for a port. STRATUM infers one geometrically; the
        # record says so (``country_inferred``) so no view can present it as provider data.
        attrs: dict[str, Any] = {"category": "port", "ne_scalerank": p["scalerank"], "country_method": method,
                                 "country_inferred": True}
        if p.get("website"):
            attrs["website"] = p["website"]
        ent: dict[str, Any] = {"id": eid, "kind": "infrastructure", "name": p["name"], "identifiers": {"ne_id": str(p["ne_id"])},
                               "label_point": [lon, lat], "location_precision": "near", "source_id": "natural-earth-vector",
                               "attributes": attrs}
        if country:
            ent["parent_ids"] = [country]
        else:
            unlocated.append(eid)
        entities.append(ent)
        features.append({"type": "Feature", "id": eid, "properties": {"entity_id": eid, "name": p["name"], "category": "port"},
                         "geometry": {"type": "Point", "coordinates": [lon, lat]}})
    entities.sort(key=lambda e: e["id"])
    features.sort(key=lambda f: f["id"])
    return entities, {"type": "FeatureCollection", "features": features}, unlocated


def parse_eia_table(page: str) -> tuple[list[str], dict[str, list[float | None]], str]:
    """EIA Table 1 -> (period labels, {row label: values}, last-updated text). Raises if the layout changed."""
    i = page.find("Table 1.")
    j = page.find("Data source:", i)
    if i < 0 or j < 0:
        raise ValueError("EIA page layout changed: Table 1 not found")
    cells = [html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", c))).strip()
             for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", page[i:j], flags=re.DOTALL)]
    cells = [c for c in cells if c]
    periods = [c for c in cells if re.fullmatch(r"20\d\d|1H\d\d", c)]
    if periods[:6] != ["2020", "2021", "2022", "2023", "2024", "1H25"]:
        raise ValueError(f"EIA Table 1 periods changed: {periods[:8]}")
    periods = periods[:6]
    rows: dict[str, list[float | None]] = {}
    k = 0
    while k < len(cells):
        label = cells[k]
        if label not in CHOKEPOINTS and label[:-1].rstrip() in CHOKEPOINTS and label[-1] in "ab":
            label = label[:-1].rstrip()  # footnote marker attached to the row label
        if label in CHOKEPOINTS:
            vals = [c for c in cells[k + 1:k + 10] if re.fullmatch(r"\d+(\.\d+)?", c)][:6]
            if len(vals) != 6:
                raise ValueError(f"EIA Table 1 row {label!r} has {len(vals)} values")
            rows[label] = [float(v) for v in vals]
        k += 1
    if set(rows) != set(CHOKEPOINTS):
        raise ValueError(f"EIA Table 1 rows changed: missing {sorted(set(CHOKEPOINTS) - set(rows))}")
    m = re.search(r"Last Updated:</strong>\s*([A-Za-z]+ \d{1,2}, \d{4})", page)
    return periods, rows, m.group(1) if m else ""


def period_time(period: str, fiscal: bool) -> dict[str, str]:
    if period.startswith("1H"):
        y = 2000 + int(period[2:])
        return {"start": f"{y}-01-01", "end": f"{y}-06-30", "precision": "month"}
    y = int(period)
    if fiscal:
        return {"start": f"{y - 1}-10-01", "end": f"{y}-09-30", "precision": "month"}
    return {"start": f"{y}-01-01", "end": f"{y}-12-31", "precision": "year"}


def transform_chokepoints(page: str, coords: list[dict[str, Any]]):
    periods, rows, updated = parse_eia_table(page)
    by_q: dict[str, tuple[str, float, float]] = {}
    for b in coords:
        q = wikidata.qid(b["item"])
        lon, lat = (float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", b["coord"])[:2])
        by_q.setdefault(q, (b["label"], lon, lat))  # first coordinate in query order if several
    entities, features, observations = [], [], []
    for label, (slug, q, expected, category, note) in CHOKEPOINTS.items():
        if q not in by_q:
            raise ValueError(f"Wikidata {q} ({expected}) has no coordinate")
        wd_label, lon, lat = by_q[q]
        if wd_label != expected:
            raise ValueError(f"Wikidata {q} is labelled {wd_label!r}, expected {expected!r}: review the curated list")
        eid = f"infrastructure:eia:{slug}"
        # No parent country: straits and canals are shared or international waterways, and a
        # point-in-polygon test on a representative point would assign them to one side.
        attrs: dict[str, Any] = {"category": category, "eia_name": label, "coordinate_source": f"Wikidata {q} (P625)"}
        if note:
            attrs["note"] = note
        # A Wikidata identifier asserts that the record IS that item. For a combined EIA row
        # (Suez Canal + SUMED) the item names only one component, so it is recorded as the
        # source of the point, not as the record's identifier.
        combined = q in COMBINED_ROWS
        if combined:
            attrs["components"] = COMBINED_ROWS[q]
            attrs["point_reference"] = f"Wikidata {q} ({expected}), one component of this combined row"
        ent: dict[str, Any] = {"id": eid, "kind": "infrastructure", "name": label,
                               "identifiers": {} if combined else {"wikidata": q},
                               "label_point": [round(lon, 4), round(lat, 4)], "location_precision": "approximate",
                               "source_id": "eia-chokepoints", "attributes": attrs}
        entities.append(ent)
        features.append({"type": "Feature", "id": eid, "properties": {"entity_id": eid, "name": label, "category": category},
                         "geometry": {"type": "Point", "coordinates": ent["label_point"]}})
        for period, value in zip(periods, rows[label]):
            observations.append({
                "entity_id": eid, "variable": "eia.oil_transit_volume", "label": "Crude oil and petroleum liquids transported",
                "value": value, "unit": "million barrels per day",
                "time": period_time(period, fiscal=slug == "panama-canal"),
                "data_class": "estimated", "source_id": "eia-chokepoints",
                "method": ("EIA Table 1 (EIA Short-Term Energy Outlook, February 2026, and EIA analysis based on Vortexa "
                           "tanker tracking and Panama Canal Authority data)."),
                "notes": "Average daily volume over the period. Not a ranking, and not an indicator of current disruption."
                         + (f" {note}" if note else "")
                         + (" EIA does not state whether 1H25 is a calendar or fiscal half-year for the Panama Canal; shown as "
                            "January–June 2025." if slug == "panama-canal" and period.startswith("1H") else ""),
            })
    entities.sort(key=lambda e: e["id"])
    features.sort(key=lambda f: f["id"])
    observations.sort(key=lambda o: (o["entity_id"], o["time"]["start"]))
    return entities, {"type": "FeatureCollection", "features": features}, observations, updated


def search_index(layer_id: str, entities: list[dict[str, Any]]) -> dict[str, Any]:
    """Compact name index so search can find assets without loading (or showing) the layer.

    Columns only: id, name, category, lon, lat, parent country (or null). It repeats fields
    of ``entities.json``; nothing is added."""
    rows = [[e["id"], e["name"], e["attributes"]["category"], e["label_point"][0], e["label_point"][1],
             (e.get("parent_ids") or [None])[0]] for e in entities]
    return {"layer_id": layer_id, "columns": ["id", "name", "category", "lon", "lat", "parent_id"], "rows": rows}


def _inp(a) -> dict[str, Any]:
    return {"url": a.url, "sha256": a.sha256, "bytes": a.bytes, "retrieved_at": a.retrieved_at}


def build(data_root: Path, *, refresh: bool = False, update_pins: bool = False) -> dict[str, Any]:
    from .io import artefact

    pins = Pins.load("infrastructure", update=update_pins)
    ports_art = pins.fetch(NE_PORTS_URL, data_root / "raw" / "natural-earth" / "v5.1.2" / "ne_10m_ports.geojson", refresh=refresh)
    eia_art = pins.fetch(EIA_URL, data_root / "raw" / "eia" / "World_Oil_Transit_Chokepoints.html", refresh=refresh)
    wd_art = pins.fetch(wikidata.query_url(COORD_QUERY), data_root / "raw" / "wikidata" / "chokepoint-coordinates.json", refresh=refresh)
    pins.save()
    locator = PolygonLocator(data_root)

    ents, geo, unlocated = transform_ports(json.loads(ports_art.path.read_text(encoding="utf-8")), locator)
    out = data_root / "processed" / PORTS_LAYER
    write_json(out / "entities.json", {"layer_id": PORTS_LAYER, "entities": ents}, compact=True)
    write_json(out / "geometry.geojson", geo, compact=True)
    write_json(out / "search.json", search_index(PORTS_LAYER, ents), compact=True)
    arts = [artefact(data_root, f"processed/{PORTS_LAYER}/entities.json", "entities"),
            artefact(data_root, f"processed/{PORTS_LAYER}/geometry.geojson", "geometry"),
            artefact(data_root, f"processed/{PORTS_LAYER}/search.json", "search")]
    ports_manifest = {
        "schema_version": "1.0", "id": PORTS_LAYER, "title": "Ports (Natural Earth)",
        "description": (f"{len(ents)} ports from Natural Earth 1:10m cultural vectors (version 5.1.2): names and locations "
                        "only. Natural Earth gives no capacity, traffic, ownership or operating status, and STRATUM adds none."),
        "category": "infrastructure", "data_class": "reference", "entity_kind": "infrastructure",
        "representation": {"type": "vector", "geometry": "point"},
        "encoding": {"format": "stratum-entities", "geometry_path": f"processed/{PORTS_LAYER}/geometry.geojson",
                     "entities_path": f"processed/{PORTS_LAYER}/entities.json",
                     "search_path": f"processed/{PORTS_LAYER}/search.json"},
        "access": {"mode": "bundled", "notes": "Processed by stratum-pipelines from the pinned Natural Earth GeoJSON."},
        "source_ids": ["natural-earth-vector"], "license_ids": ["natural-earth-public-domain"],
        "temporal": {"type": "snapshot", "reference_date": "2022-05-13",
                     "notes": "Natural Earth 5.1.2 release date; the port list itself is undated and may be out of date."},
        "provenance": {"retrieved_at": ports_art.retrieved_at, "source_version": "Natural Earth 5.1.2 (ne_10m_ports)",
                       "source_published": "2022-05-13", "source_url": NE_PORTS_URL, "pipeline": "stratum_pipelines.infrastructure",
                       "inputs": [_inp(ports_art)], "artefacts": arts},
        "display": {"default_visible": False, "default_opacity": 1, "z_index": 44},
        "attribution": "Made with Natural Earth (public domain)",
    }
    validate(ports_manifest, "layer-manifest.schema.json", PORTS_LAYER)
    write_json(data_root / "catalog" / "layers" / f"{PORTS_LAYER}.manifest.json", ports_manifest)

    cents, cgeo, cobs, updated = transform_chokepoints(eia_art.path.read_text(encoding="utf-8"),
                                                       wikidata.bindings(json.loads(wd_art.path.read_text(encoding="utf-8"))))
    cout = data_root / "processed" / CHOKE_LAYER
    write_json(cout / "entities.json", {"layer_id": CHOKE_LAYER, "entities": cents})
    write_json(cout / "geometry.geojson", cgeo)
    write_json(cout / "observations.json", {"layer_id": CHOKE_LAYER, "observations": cobs})
    write_json(cout / "search.json", search_index(CHOKE_LAYER, cents), compact=True)
    carts = [artefact(data_root, f"processed/{CHOKE_LAYER}/{n}", r)
             for n, r in (("entities.json", "entities"), ("geometry.geojson", "geometry"), ("observations.json", "observations"),
                          ("search.json", "search"))]
    choke_manifest = {
        "schema_version": "1.0", "id": CHOKE_LAYER, "title": "World oil transit chokepoints (EIA)",
        "description": ("The seven chokepoints and the Cape of Good Hope route analysed by the U.S. Energy Information "
                        "Administration, with EIA's estimates of crude oil and petroleum liquids volumes, 2020 to the first "
                        "half of 2025. Points are representative locations of straits and canals, not exact positions."),
        "category": "infrastructure", "data_class": "estimated", "entity_kind": "infrastructure",
        "representation": {"type": "vector", "geometry": "point"},
        "encoding": {"format": "stratum-entities", "geometry_path": f"processed/{CHOKE_LAYER}/geometry.geojson",
                     "entities_path": f"processed/{CHOKE_LAYER}/entities.json",
                     "observations_path": f"processed/{CHOKE_LAYER}/observations.json",
                     "search_path": f"processed/{CHOKE_LAYER}/search.json"},
        "access": {"mode": "bundled", "notes": "EIA page and Wikidata coordinates pinned by stratum-pipelines."},
        "source_ids": ["eia-chokepoints", "wikidata"], "license_ids": ["eia-public-domain", "cc0-1-0"],
        "temporal": {"type": "period", "start": "2020-01-01", "end": "2025-06-30", "resolution": "P1Y",
                     "notes": "Annual averages 2020–2024 and the first half of 2025; Panama Canal by fiscal year (Oct–Sep)."},
        "provenance": {"retrieved_at": eia_art.retrieved_at, "source_version": f"EIA page last updated {updated}",
                       "source_url": EIA_URL, "pipeline": "stratum_pipelines.infrastructure",
                       "inputs": [_inp(eia_art), _inp(wd_art)], "artefacts": carts},
        "display": {"default_visible": False, "default_opacity": 1, "z_index": 45},
        "attribution": f"Source: U.S. Energy Information Administration ({updated}), World Oil Transit Chokepoints; locations: Wikidata (CC0)",
    }
    validate(choke_manifest, "layer-manifest.schema.json", CHOKE_LAYER)
    write_json(data_root / "catalog" / "layers" / f"{CHOKE_LAYER}.manifest.json", choke_manifest)
    return {"layers": [PORTS_LAYER, CHOKE_LAYER], "ports": len(ents), "ports_without_country": len(unlocated),
            "chokepoints": len(cents), "chokepoint_observations": len(cobs), "eia_last_updated": updated}
