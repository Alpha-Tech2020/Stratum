import json, sys, urllib.request, urllib.parse, concurrent.futures as cf, os
B = "https://services-eu1.arcgis.com/6BsumkdKnml1ntNV/arcgis/rest/services/2021_LSOA_Boundary/FeatureServer"
LAYERS = {"bfc": 1, "bgc": 2, "bsc": 0, "bfe": 3}
AREAS = {"E06000043": "Brighton and Hove", "E07000063": "Lewes", "E07000223": "Adur", "E07000228": "Mid Sussex",
         "E08000025": "Birmingham", "E06000052": "Cornwall", "W06000023": "Powys"}
out = sys.argv[1]
def get(url):
    for i in range(4):
        try:
            with urllib.request.urlopen(url, timeout=180) as r: return json.load(r)
        except Exception as e: err = e
    raise err
def fetch(layer, lad, name):
    base = f"{B}/{LAYERS[layer]}/query?"
    where = f"NAME LIKE '{name} %'"
    ids = get(base + urllib.parse.urlencode({"where": where, "returnIdsOnly": "true", "f": "json"}))["objectIds"]
    feats = []
    for i in range(0, len(ids), 100):  # small pages: full-resolution polygons are large
        q = {"objectIds": ",".join(map(str, ids[i:i+100])), "outFields": "CODE,NAME", "outSR": 4326, "f": "geojson"}
        feats += get(base + urllib.parse.urlencode(q))["features"]
    for f in feats: f["properties"]["LAD"] = lad
    return feats
jobs = [(l, lad, n) for l in LAYERS for lad, n in AREAS.items()]
res = {}
with cf.ThreadPoolExecutor(3) as ex:
    for (l, lad, n), feats in zip(jobs, ex.map(lambda j: fetch(*j), jobs)):
        res.setdefault(l, {})[lad] = feats
for l, by in res.items():
    for lad, feats in by.items():
        json.dump({"type": "FeatureCollection", "features": feats}, open(os.path.join(out, f"{l}_{lad}.geojson"), "w"))
    print(l, {AREAS[k]: len(v) for k, v in by.items()}, flush=True)
