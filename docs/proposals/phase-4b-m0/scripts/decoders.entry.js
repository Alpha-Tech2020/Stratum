import * as topojson from "topojson-client";
import { deserialize } from "flatgeobuf/geojson";
import geobuf from "geobuf";
import Pbf from "pbf";
window.Decoders = {
  "geojson-5dp": (buf) => JSON.parse(new TextDecoder().decode(buf)),
  "topojson-q1e5": (buf) => { const t = JSON.parse(new TextDecoder().decode(buf)); return topojson.feature(t, t.objects.a); },
  "geobuf-6dp": (buf) => geobuf.decode(new Pbf(new Uint8Array(buf))),
  "flatgeobuf": async (buf) => { const r = deserialize(new Uint8Array(buf)); if (r.features) return r; const fs = []; for await (const f of r) fs.push(f); return { type: "FeatureCollection", features: fs }; },
};
