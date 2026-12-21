"""Boundary coherence of a set of neighbouring polygons. Planar metres from a local equirectangular
projection about the sample's mean latitude (adequate for a few tens of km)."""
import json, sys, math
import shapely
from shapely.geometry import shape
from shapely.ops import unary_union
from shapely import transform as _t
transform = lambda f, g: _t(g, lambda a: __import__("numpy").column_stack([a[:,0]*f.k, a[:,1]*110_574]))

def load(p):
    fc = json.load(open(p)); return {f["properties"]["CODE"]: shape(f["geometry"]) for f in fc["features"]}
def proj(geoms):
    lat0 = sum(g.centroid.y for g in geoms.values()) / len(geoms)
    k = math.cos(math.radians(lat0))
    f = type("F", (), {"k": 111_320 * k})
    return {c: transform(f, g) for c, g in geoms.items()}
def verts(g): return int(shapely.get_num_coordinates(g))
def holes(u):
    polys = getattr(u, "geoms", [u])
    return [shapely.Polygon(r) for p in polys for r in p.interiors]
def metrics(ref, s):
    a = {c: g.area for c, g in s.items()}
    u = unary_union(list(s.values()))
    overlap = sum(a.values()) - u.area
    # interior gaps: holes in the simplified union that do not overlap holes in the reference union
    ru = unary_union(list(ref.values()))
    rh = unary_union(holes(ru)) if holes(ru) else shapely.Polygon()
    gaps = [h for h in holes(u) if h.difference(rh).area > 1.0]
    gap_area = sum(h.difference(rh).area for h in gaps)
    err = sorted(abs(s[c].area - ref[c].area) / ref[c].area for c in ref if c in s)
    invalid = sum(not g.is_valid for g in s.values())
    return dict(features=len(s), vertices=sum(verts(g) for g in s.values()), overlap_m2=round(overlap), gaps=len(gaps),
                gap_m2=round(gap_area), area_err_median_pct=round(100 * err[len(err)//2], 2), area_err_max_pct=round(100 * err[-1], 2), invalid=invalid)
def naive(ref_deg, metres):
    # control: each polygon simplified on its own (Douglas-Peucker, no shared topology)
    tol = metres / 90_000
    return {c: g.simplify(tol, preserve_topology=True) for c, g in ref_deg.items()}

ref_path, *rest = sys.argv[1:]
ref_deg = load(ref_path); ref = proj(ref_deg)
print(json.dumps({"label": "reference " + ref_path.split('/')[-1], **metrics(ref, ref)}))
for item in rest:
    if item.startswith("naive:"):
        m = float(item[6:]); s = proj(naive(ref_deg, m)); label = f"naive per-polygon {m:g} m"
    else:
        s = proj(load(item)); label = item.split('/')[-1]
    print(json.dumps({"label": label, **metrics(ref, s)}), flush=True)
