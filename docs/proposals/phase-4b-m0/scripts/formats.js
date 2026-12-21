// Encode one partition in each candidate format and report sizes (raw, gzip -9, brotli q11).
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const { topology } = require("topojson-server");
const { quantize } = require("topojson-client");
const geobuf = require("geobuf"), Pbf = require("pbf");
const fgb = require("flatgeobuf/geojson");
const [, , input, outDir, label] = process.argv;
const fc = JSON.parse(fs.readFileSync(input, "utf8"));
const round = (c, d) => Array.isArray(c[0]) ? c.map((x) => round(x, d)) : [+c[0].toFixed(d), +c[1].toFixed(d)];
const slim = (d) => ({ type: "FeatureCollection", features: fc.features.map((f) => ({ type: "Feature", properties: { c: f.properties.CODE }, geometry: { type: f.geometry.type, coordinates: round(f.geometry.coordinates, d) } })) });
const g5 = slim(5);
let verts = 0; const walk = (c) => Array.isArray(c[0]) ? c.forEach(walk) : verts++; g5.features.forEach((f) => walk(f.geometry.coordinates));
const out = {
  "geojson-5dp": Buffer.from(JSON.stringify(g5)),
  "geojson-6dp": Buffer.from(JSON.stringify(slim(6))),
  "topojson-q1e5": Buffer.from(JSON.stringify(quantize(topology({ a: slim(6) }), 1e5))),
  "topojson-q1e4": Buffer.from(JSON.stringify(quantize(topology({ a: slim(6) }), 1e4))),
  "geobuf-6dp": Buffer.from(geobuf.encode(slim(6), new Pbf(), 6)),
  "flatgeobuf": Buffer.from(fgb.serialize(slim(6))),
};
const rows = [];
for (const [k, b] of Object.entries(out)) {
  fs.writeFileSync(path.join(outDir, `${label}.${k}`), b);
  rows.push({ label, format: k, features: fc.features.length, vertices: verts, raw: b.length, gzip: zlib.gzipSync(b, { level: 9 }).length,
    brotli: zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length });
}
console.log(JSON.stringify(rows));
