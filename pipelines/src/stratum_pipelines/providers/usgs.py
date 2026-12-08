"""USGS earthquake services adapter (FDSN event web service, GeoJSON).

Feature properties used (documented at earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php):
``mag``, ``magType``, ``place``, ``time`` (ms since epoch, UTC), ``updated``, ``url``,
``status`` (automatic | reviewed | deleted), ``tsunami``, ``sig``, ``net``, ``alert``,
``type``; geometry coordinates are [longitude, latitude, depth in km]."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

FDSN = "https://earthquake.usgs.gov/fdsnws/event/1/query"


def query_url(start: str, end: str, min_magnitude: float, event_type: str = "earthquake") -> str:
    # orderby=time-asc makes the response order deterministic.
    return (f"{FDSN}?format=geojson&starttime={start}&endtime={end}&minmagnitude={min_magnitude}"
            f"&eventtype={event_type}&orderby=time-asc&limit=20000")


class UsgsFormatError(ValueError):
    pass


def iso_ms(epoch_ms: int) -> str:
    return datetime.fromtimestamp(epoch_ms / 1000, UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_feature(f: dict[str, Any]) -> dict[str, Any]:
    """One GeoJSON feature -> normalised dict (not yet a STRATUM event)."""
    p, g = f.get("properties") or {}, f.get("geometry") or {}
    coords = g.get("coordinates") or []
    if not f.get("id") or len(coords) < 2 or p.get("time") is None:
        raise UsgsFormatError(f"incomplete feature {str(f)[:160]}")
    lon, lat = float(coords[0]), float(coords[1])
    depth = float(coords[2]) if len(coords) > 2 and coords[2] is not None else None
    return {
        "id": str(f["id"]), "time": iso_ms(int(p["time"])), "lon": lon, "lat": lat, "depth_km": depth,
        "mag": None if p.get("mag") is None else float(p["mag"]), "mag_type": p.get("magType"),
        "place": p.get("place"), "url": p.get("url"), "status": p.get("status"), "net": p.get("net"),
        "tsunami": int(p.get("tsunami") or 0), "sig": p.get("sig"), "alert": p.get("alert"),
        "type": p.get("type") or "earthquake", "updated": iso_ms(int(p["updated"])) if p.get("updated") else None,
    }


def parse_collection(raw: Any) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    if not isinstance(raw, dict) or raw.get("type") != "FeatureCollection":
        raise UsgsFormatError("not a GeoJSON FeatureCollection")
    meta = raw.get("metadata") or {}
    features = raw.get("features") or []
    limit = meta.get("limit")
    if limit is not None and len(features) >= int(limit):
        raise UsgsFormatError(f"{len(features)} features reached the query limit {limit}; narrow the query")
    return meta, [parse_feature(f) for f in features]
