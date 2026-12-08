"""Geometry helpers (antimeridian-aware bounding boxes, coordinate rounding)."""

from __future__ import annotations

from typing import Any


def _iter_lonlat(geom: dict[str, Any]):
    t = geom["type"]
    if t == "Polygon":
        polys = [geom["coordinates"]]
    elif t == "MultiPolygon":
        polys = geom["coordinates"]
    else:
        raise ValueError(f"unsupported geometry type {t}")
    for poly in polys:
        for ring in poly:
            for lon, lat, *_ in ring:
                yield lon, lat


def bbox_antimeridian(geom: dict[str, Any]) -> list[float]:
    """Smallest [west, south, east, north] box enclosing the geometry.

    The box is the complement of the largest longitudinal gap between vertices. If that
    gap is not the one spanning the antimeridian, the box crosses it and west > east
    (RFC 7946 §5.2). Near-global extents (e.g. Antarctica) return [-180, s, 180, n]."""
    lons, lats = zip(*_iter_lonlat(geom))
    south, north = min(lats), max(lats)
    s = sorted(set(round(x, 6) for x in lons))
    west, east = s[0], s[-1]
    best_gap, crossing = (s[0] + 360.0) - s[-1], None  # wrap gap
    for a, b in zip(s, s[1:]):
        if b - a > best_gap:
            best_gap, crossing = b - a, (b, a)
    if 360.0 - best_gap >= 350.0:
        west, east = -180.0, 180.0
    elif crossing:
        west, east = crossing
    return [round(west, 4), round(south, 4), round(east, 4), round(north, 4)]


def round_coords(geom: dict[str, Any], ndigits: int = 4) -> dict[str, Any]:
    def r(obj):
        if isinstance(obj, (int, float)):
            return round(float(obj), ndigits)
        return [r(o) for o in obj]

    return {"type": geom["type"], "coordinates": r(geom["coordinates"])}


def focus_bbox(geom: dict[str, Any]) -> list[float]:
    """Box of the largest part (cos-latitude-weighted area): the region a camera should
    frame, e.g. metropolitan France rather than France plus its overseas regions."""
    from math import cos, radians

    from shapely.geometry import shape

    shp = shape(geom)
    parts = list(shp.geoms) if shp.geom_type == "MultiPolygon" else [shp]
    main = max(parts, key=lambda g: g.area * cos(radians(g.representative_point().y)))
    return bbox_antimeridian({"type": "Polygon", "coordinates": [list(main.exterior.coords)]})
