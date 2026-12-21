const fs = require("fs"); const { topology } = require("topojson-server"); const { quantize } = require("topojson-client");
const [, , input, lookup, outDir, ...lads] = process.argv;
const fc = JSON.parse(fs.readFileSync(input)); const lad = JSON.parse(fs.readFileSync(lookup));
for (const l of lads) { const feats = fc.features.filter((f) => lad[f.properties.CODE] === l).map((f) => ({ type: "Feature", properties: { c: f.properties.CODE }, geometry: f.geometry }));
  fs.writeFileSync(`${outDir}/nat_${l}.topojson-q1e5`, JSON.stringify(quantize(topology({ a: { type: "FeatureCollection", features: feats } }), 1e5))); }
