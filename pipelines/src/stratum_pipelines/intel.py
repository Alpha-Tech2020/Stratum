"""Shared helpers for Phase 3 intelligence layers (events, counts, relationships, registry).

Event records follow ``schema/intel-event.schema.json`` and are bundled as columnar
partitions (``schema/columnar-partition.schema.json``); see ADR-026."""

from __future__ import annotations

import json
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

from shapely import STRtree
from shapely.geometry import Point, shape
from stratum_core import validate
from stratum_core.columnar import encode, expand

from .io import artefact, remove_stale, write_json

COUNTRY_LAYER = "ne-admin0-countries"
EVENT_SCHEMA_VERSION = "intel-event/1.0"

# Fields of an intel-event that hold nested objects split into dotted columns.
EVENT_NESTED = ("location", "source_classification", "occurred", "relation_keys", "attributes")


class PolygonLocator:
    """Point-in-polygon against present-day Natural Earth Admin-0 polygons (pipeline only).

    A point on or very near a coastline can fall outside the 1:50m polygons; callers treat
    'no polygon' as unknown and may fall back to a provider's own country code."""

    def __init__(self, data_root: Path) -> None:
        geometry = json.loads((data_root / "processed" / COUNTRY_LAYER / "geometry.geojson").read_text(encoding="utf-8"))
        self.ids = [f["id"] for f in geometry["features"]]
        self.shapes = [shape(f["geometry"]) for f in geometry["features"]]
        self.tree = STRtree(self.shapes)

    def locate(self, lon: float, lat: float) -> list[str]:
        return sorted(self.ids[i] for i in self.tree.query(Point(lon, lat), predicate="intersects"))


def load_country_entities(data_root: Path) -> list[dict[str, Any]]:
    doc = json.loads((data_root / "processed" / COUNTRY_LAYER / "entities.json").read_text(encoding="utf-8"))
    return doc["entities"]


def write_columnar(data_root: Path, layer_id: str, key: str, record_schema: str, records: list[dict[str, Any]], *,
                   nested: Iterable[str], dict_fields: Iterable[str], validate_with: str,
                   item_dict_fields: Iterable[str] = ()) -> tuple[str, dict[str, Any]]:
    """Validate every record, encode, check the round trip, write. Returns (relative path, artefact)."""
    for r in records:
        validate(r, validate_with, r.get("id", key))
    doc = encode(layer_id, key, record_schema, records, nested=nested, dict_fields=dict_fields,
                 item_dict_fields=item_dict_fields)
    validate(doc, "columnar-partition.schema.json", f"{layer_id}/{key}")
    if expand(doc) != records:  # the encoding must be lossless
        raise AssertionError(f"{layer_id}/{key}: columnar round trip changed the records")
    rel = f"processed/{layer_id}/{key}.json"
    write_json(data_root / rel, doc, compact=True)
    return rel, artefact(data_root, rel, "intel-events" if record_schema == "intel-event" else "relationships")


def write_partitions(data_root: Path, layer_id: str, groups: dict[str, list[dict[str, Any]]], *,
                     bounds: Callable[[str], tuple[str, str]], dict_fields: Iterable[str]) -> tuple[list[dict], list[dict]]:
    """Write one columnar intel-event partition per group key (sorted); returns (partitions, artefacts)."""
    remove_stale(data_root / "processed" / layer_id, {f"{k}.json" for k in groups})
    partitions, artefacts = [], []
    for key in sorted(groups):
        records = groups[key]
        rel, art = write_columnar(data_root, layer_id, key, "intel-event", records, nested=EVENT_NESTED,
                                  dict_fields=dict_fields, validate_with="intel-event.schema.json",
                                  item_dict_fields=("sources",))
        start, end = bounds(key)
        partitions.append({"key": key, "path": rel, "role": "intel-events", "start": start, "end": end, "records": len(records)})
        artefacts.append(art)
    return partitions, artefacts


def month_bounds(key: str) -> tuple[str, str]:
    """('YYYY-MM') -> first and last day of that month."""
    import calendar

    y, m = int(key[:4]), int(key[5:7])
    return f"{key}-01", f"{key}-{calendar.monthrange(y, m)[1]:02d}"


def day_bounds(key: str) -> tuple[str, str]:
    return key, key
