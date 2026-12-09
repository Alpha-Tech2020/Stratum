"""USGS ComCat earthquakes (M6.0+, 1990 onwards) -> STRATUM event partitions by decade.

Outputs:
* ``data/processed/usgs-earthquakes-m6/<decade>.json``   events-partition documents
* ``data/catalog/layers/usgs-earthquakes-m6.manifest.json``

This is the *cached* (bundled snapshot) seismic layer. The *live* layer
(``usgs-earthquakes-live``) is a separate, browser-fetched manifest.

Event time is the origin time (UTC). The query has a fixed end date, so the snapshot
does not move with the clock; ComCat still revises events (magnitudes, review status),
which changes the input hash and requires an explicit pin update to adopt."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from shapely import STRtree
from shapely.geometry import Point, shape

from stratum_core import validate

from .io import artefact, remove_stale, write_json
from .pins import Pins
from .providers import usgs

LAYER_ID = "usgs-earthquakes-m6"
SOURCE_ID = "usgs-comcat"
LICENSE_ID = "usgs-public-domain"
COUNTRY_LAYER = "ne-admin0-countries"
START, END = "1990-01-01", "2026-12-01"  # END is exclusive in the FDSN query
MIN_MAGNITUDE = 6.0
DECADES = (1990, 2000, 2010, 2020)


class CountryLocator:
    """Point-in-polygon lookup against reference country polygons (pipeline-side only)."""

    def __init__(self, geometry: dict[str, Any]) -> None:
        self.ids = [f["id"] for f in geometry["features"]]
        self.shapes = [shape(f["geometry"]) for f in geometry["features"]]
        self.tree = STRtree(self.shapes)

    def locate(self, lon: float, lat: float) -> list[str]:
        p = Point(lon, lat)
        return sorted(self.ids[i] for i in self.tree.query(p, predicate="intersects"))


def decade_key(iso: str) -> int:
    y = int(iso[:4])
    return y - y % 10


def to_event(e: dict[str, Any], locator: CountryLocator | None) -> dict[str, Any]:
    attrs = {k: v for k, v in {
        "magnitude": e["mag"], "magnitude_type": e["mag_type"], "depth_km": e["depth_km"], "place": e["place"],
        "url": e["url"], "review_status": e["status"], "network": e["net"], "tsunami_flag": e["tsunami"],
        "significance": e["sig"], "pager_alert": e["alert"], "updated": e["updated"],
    }.items() if v is not None}
    ev = {"id": e["id"], "type": e["type"], "time": {"instant": e["time"], "precision": "second"},
          "location": [e["lon"], e["lat"]], "data_class": "observed", "source_id": SOURCE_ID, "attributes": attrs}
    if locator and (ids := locator.locate(e["lon"], e["lat"])):
        ev["entity_ids"] = ids
    return ev


def transform(raw: dict[str, Any], locator: CountryLocator | None) -> dict[str, Any]:
    """Pure function of the pinned query response and the reference polygons."""
    _meta, parsed = usgs.parse_collection(raw)
    seen: dict[str, dict[str, Any]] = {}
    duplicates = 0
    for e in parsed:
        if e["status"] == "deleted":
            continue
        if e["id"] in seen:
            duplicates += 1
            if seen[e["id"]] != e:
                raise ValueError(f"event {e['id']} appears twice with different content")
            continue
        seen[e["id"]] = e
    events = sorted((to_event(e, locator) for e in seen.values()), key=lambda ev: (ev["time"]["instant"], ev["id"]))
    parts: dict[int, list[dict[str, Any]]] = {d: [] for d in DECADES}
    for ev in events:
        validate(ev, "event.schema.json", ev["id"])
        d = decade_key(ev["time"]["instant"])
        if d not in parts:
            raise ValueError(f"event {ev['id']} at {ev['time']['instant']} outside {DECADES}")
        parts[d].append(ev)
    return {"partitions": parts, "duplicates_collapsed": duplicates,
            "located": sum(1 for ev in events if ev.get("entity_ids")), "events": len(events)}


def build(data_root: Path, *, refresh: bool = False, update_pins: bool = False) -> dict[str, Any]:
    pins = Pins.load("usgs-earthquakes", update=update_pins)
    url = usgs.query_url(START, END, MIN_MAGNITUDE)
    art = pins.fetch(url, data_root / "raw" / "usgs-comcat" / f"m{MIN_MAGNITUDE}_{START}_{END}.geojson", refresh=refresh)
    raw = json.loads(art.path.read_text(encoding="utf-8"))
    geometry = json.loads((data_root / "processed" / COUNTRY_LAYER / "geometry.geojson").read_text(encoding="utf-8"))
    out = transform(raw, CountryLocator(geometry))
    pins.save()

    rel_dir = f"processed/{LAYER_ID}"
    remove_stale(data_root / rel_dir, {f"{d}s.json" for d in DECADES})
    partitions, artefacts = [], []
    for d, events in out["partitions"].items():
        key = f"{d}s"
        rel = f"{rel_dir}/{key}.json"
        doc = {"layer_id": LAYER_ID, "key": key, "events": events}
        validate(doc, "events-partition.schema.json", rel)
        write_json(data_root / rel, doc, compact=True)
        start = max(f"{d}-01-01", START)
        end = min(f"{d + 9}-12-31", "2026-11-30")
        partitions.append({"key": key, "path": rel, "role": "events", "start": start, "end": end, "records": len(events)})
        artefacts.append(artefact(data_root, rel, "events"))

    manifest = {
        "schema_version": "1.0",
        "id": LAYER_ID,
        "title": "Earthquakes M6+ since 1990 (USGS)",
        "description": (f"{out['events']} earthquakes of magnitude {MIN_MAGNITUDE} or greater from the USGS ANSS "
                        f"Comprehensive Catalog, {START} to 2026-11-30 (UTC origin times), as a bundled snapshot. "
                        f"{out['located']} epicentres fall inside a Natural Earth country polygon (computed by the "
                        "pipeline); the rest are offshore or outside any polygon. Partitioned by decade; only the "
                        "decades in the selected time window are loaded."),
        "category": "events",
        "data_class": "observed",
        "representation": {"type": "vector", "geometry": "point"},
        "encoding": {"format": "stratum-events", "partitions": partitions},
        "access": {"mode": "bundled", "notes": "Cached snapshot: retrieved by stratum-pipelines from the USGS FDSN "
                                               "event service and shipped as static files. Not live."},
        "source_ids": [SOURCE_ID],
        "license_ids": [LICENSE_ID],
        "temporal": {"type": "period", "start": START, "end": "2026-11-30",
                     "notes": "Events are instants (origin time). Magnitudes and review status can be revised by USGS "
                              "after this snapshot."},
        "provenance": {
            "retrieved_at": art.retrieved_at, "source_version": f"ComCat query snapshot retrieved {art.retrieved_at[:10]}",
            "source_url": url, "pipeline": "stratum_pipelines.usgs_earthquakes",
            "query": {"starttime": START, "endtime_exclusive": END, "minmagnitude": MIN_MAGNITUDE, "eventtype": "earthquake"},
            "inputs": [{"url": art.url, "sha256": art.sha256, "bytes": art.bytes, "retrieved_at": art.retrieved_at}],
            "artefacts": artefacts,
        },
        "display": {"default_visible": False, "default_opacity": 0.9, "z_index": 30},
        "attribution": "Earthquakes: U.S. Geological Survey, ANSS ComCat",
    }
    validate(manifest, "layer-manifest.schema.json", LAYER_ID)
    write_json(data_root / "catalog" / "layers" / f"{LAYER_ID}.manifest.json", manifest)
    return {"layer": LAYER_ID, "events": out["events"], "located": out["located"],
            "duplicates_collapsed": out["duplicates_collapsed"]}
