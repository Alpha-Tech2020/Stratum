// Split a national layer into one TopoJSON partition per local authority; report the size distribution.
const fs = require("fs"), zlib = require("zlib");
const { topology } = require("topojson-server"); const { quantize } = require("topojson-client");
const [, , input, lookup, label] = process.argv;
const fc = JSON.parse(fs.readFileSync(input)); const lad = JSON.parse(fs.readFileSync(lookup));
const round = (c) => Array.isArray(c[0]) ? c.map(round) : [+c[0].toFixed(6), +c[1].toFixed(6)];
const by = {}; let verts = 0, missing = 0;
const walk = (c) => Array.isArray(c[0]) ? c.forEach(walk) : verts++;
for (const f of fc.features) { const l = lad[f.properties.CODE]; if (!l) { missing++; continue; } walk(f.geometry.coordinates);
  (by[l] ??= []).push({ type: "Feature", properties: { c: f.properties.CODE }, geometry: { type: f.geometry.type, coordinates: round(f.geometry.coordinates) } }); }
const sizes = []; let pv = [];
for (const [l, feats] of Object.entries(by)) {
  let v = 0; const w = (c) => Array.isArray(c[0]) ? c.forEach(w) : v++; feats.forEach((f) => w(f.geometry.coordinates));
  const t = Buffer.from(JSON.stringify(quantize(topology({ a: { type: "FeatureCollection", features: feats } }), 1e5)));
  sizes.push({ lad: l, n: feats.length, v, raw: t.length, gz: zlib.gzipSync(t, { level: 9 }).length });
}
const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
const gz = sizes.map((s) => s.gz), vv = sizes.map((s) => s.v);
const top = sizes.sort((a, b) => b.gz - a.gz).slice(0, 5).map((s) => `${s.lad} n=${s.n} v=${s.v} ${(s.gz / 1e3).toFixed(0)}kB`);
console.log(JSON.stringify({ label, features: fc.features.length, missing, partitions: sizes.length, vertices: verts,
  total_raw_mb: +(sizes.reduce((a, s) => a + s.raw, 0) / 1e6).toFixed(1), total_gz_mb: +(gz.reduce((a, b) => a + b, 0) / 1e6).toFixed(2),
  gz_kb_median: +(q(gz, .5) / 1e3).toFixed(0), gz_kb_p95: +(q(gz, .95) / 1e3).toFixed(0), gz_kb_max: +(Math.max(...gz) / 1e3).toFixed(0),
  vertices_median: q(vv, .5), vertices_p95: q(vv, .95), vertices_max: Math.max(...vv), largest: top }));
