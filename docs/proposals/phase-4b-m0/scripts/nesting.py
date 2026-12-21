"""How the ONS levels nest, from ONS's own lookup tables."""
import json, urllib.request, urllib.parse, collections, concurrent.futures as cf
B = "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/"
def get(u):
    for _ in range(4):
        try:
            with urllib.request.urlopen(u, timeout=180) as r: return json.load(r)
        except Exception as e: err = e
    raise err
def rows(svc, fields):
    base = B + svc + "/FeatureServer/0/query?"
    n = get(base + "where=1%3D1&returnCountOnly=true&f=json")["count"]
    q = lambda o: get(base + urllib.parse.urlencode({"where": "1=1", "outFields": fields, "returnGeometry": "false", "f": "json", "resultOffset": o, "resultRecordCount": 1000, "orderByFields": "ObjectId"}))["features"]
    with cf.ThreadPoolExecutor(4) as ex: return [f["attributes"] for p in ex.map(q, range(0, n, 1000)) for f in p]
oa = rows("OA_LSOA_MSOA_EW_DEC_2021_LU_v3", "OA21CD,LSOA21CD,MSOA21CD,LAD22CD")
print("check", len(oa))
wd = rows("LSOA21_WD26_LAD26_EW_LU", "LSOA21CD,WD26CD,LAD26CD")
# 1. Exact-fit 2021 chain: does every LSOA sit in one MSOA, every MSOA in one LAD?
l2m = collections.defaultdict(set); m2l = collections.defaultdict(set)
for r in oa: l2m[r["LSOA21CD"]].add(r["MSOA21CD"]); m2l[r["MSOA21CD"]].add(r["LAD22CD"])
print("OA rows", len(oa), "| LSOAs", len(l2m), "in >1 MSOA:", sum(len(v) > 1 for v in l2m.values()), "| MSOAs", len(m2l), "in >1 LAD22:", sum(len(v) > 1 for v in m2l.values()))
# 2. LAD changes since 2021: does each 2021-era LAD map to exactly one LAD 2026 (whole-unit merges only)?
lsoa_lad22 = {r["LSOA21CD"]: r["LAD22CD"] for r in oa}
lad22_26 = collections.defaultdict(set); changed = 0
for r in wd:
    a = lsoa_lad22.get(r["LSOA21CD"]); lad22_26[a].add(r["LAD26CD"]); changed += a != r["LAD26CD"]
split = {k: v for k, v in lad22_26.items() if len(v) > 1}
print("LSOA21 rows in LAD26 lookup", len(wd), "| LAD22", len(lad22_26), "-> LAD26", len({r['LAD26CD'] for r in wd}), "| LSOAs whose LAD code changed:", changed, "| LAD22 split across LAD26:", len(split), list(split.items())[:3])
# 3. Wards against MSOAs (ward is a best fit of LSOAs; MSOA is exact): are they nested either way?
m_w = collections.defaultdict(set); w_m = collections.defaultdict(set)
l2msoa = {r["LSOA21CD"]: r["MSOA21CD"] for r in oa}
for r in wd: m_w[l2msoa[r["LSOA21CD"]]].add(r["WD26CD"]); w_m[r["WD26CD"]].add(l2msoa[r["LSOA21CD"]])
print("MSOAs spanning >1 ward (best fit):", sum(len(v) > 1 for v in m_w.values()), "of", len(m_w), "| wards spanning >1 MSOA:", sum(len(v) > 1 for v in w_m.values()), "of", len(w_m))
bh = [r for r in wd if r["LAD26CD"] == "E06000043"]
print("Brighton and Hove (LAD26):", len(bh), "LSOAs,", len({l2msoa[r['LSOA21CD']] for r in bh}), "MSOAs,", len({r['WD26CD'] for r in bh}), "wards (2026, best fit)")
