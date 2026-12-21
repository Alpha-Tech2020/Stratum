import json, gzip, sys, urllib.request, urllib.parse, concurrent.futures as cf
def get(url):
    for _ in range(4):
        try:
            with urllib.request.urlopen(url, timeout=180) as r: return json.load(r)
        except Exception as e: err = e
    raise err
def fetch(svc, layer, fields):
    base = f"https://services-eu1.arcgis.com/6BsumkdKnml1ntNV/arcgis/rest/services/{svc}/FeatureServer/{layer}/query?"
    ids = sorted(get(base + "where=1%3D1&returnIdsOnly=true&f=json")["objectIds"])
    chunks = [ids[i:i+150] for i in range(0, len(ids), 150)]
    pg = lambda ch: get(base + urllib.parse.urlencode({"objectIds": ",".join(map(str, ch)), "outFields": fields, "outSR": 4326, "f": "geojson", "geometryPrecision": 6}))["features"]
    with cf.ThreadPoolExecutor(3) as ex: return [f for p in ex.map(pg, chunks) for f in p]
for svc, layer, name in (("2021_LSOA_Boundary", 2, "lsoa_bgc"), ("2021_MSOA_Boundary", 2, "msoa_bgc")):
    feats = fetch(svc, layer, "CODE")
    fc = {"type": "FeatureCollection", "features": feats}
    open(f"{sys.argv[1]}/{name}_national.geojson", "w").write(json.dumps(fc, separators=(",", ":")))
    print(name, len(feats), flush=True)
