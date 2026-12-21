# Phase 4B M0: measurement scripts and raw results

These scripts produced the figures in `../phase-4b-m0-report.md`. They are research tools. They are not part
of the application, the data build or CI, and they add no dependency to any `package.json` in this
repository. They download from ONS when run, so results can drift if ONS republishes; the files in
`results/` are the outputs from 2026-12-21.

## Requirements

Run in a scratch folder outside the repository:

- Node 22, with mapshaper 0.6.121, topojson-server 3.0.1, topojson-client 3.1.0, flatgeobuf 4.8.0,
  geobuf 3.0.2, pbf 3.3.0 and esbuild 0.25.
- Python 3.13 with shapely 2.2.0 (the pipelines environment: `uv run --project pipelines`).
- Playwright from `apps/web` (headless Chromium).

## Steps

1. `download.py OUT`: LSOA 2021 boundaries (BFC, BGC, BSC, BFE) for the seven sample authorities.
2. mapshaper simplification: `-simplify dp interval=<5|10|25|50> keep-shapes`, once on the four Sussex
   authorities together and once per authority. The commands are in the report, section 4.1.
3. `coherence.py REF CANDIDATES… [naive:<metres>]`: overlaps, interior gaps and area error.
4. `formats.js INPUT OUTDIR LABEL`: GeoJSON, TopoJSON, Geobuf and FlatGeobuf sizes.
5. `national.py OUT`, then `partitions.js`: national BGC layers and per-authority partitions.
   The lookup comes from `LSOA21_WD26_LAD26_EW_LU` and `MSOA21_WD26_LAD26_EW_LU`.
6. `nesting.py`: nesting of the ONS levels.
7. Bundle `decoders.entry.js` with esbuild into `decoders.js` next to `bench.html`. Link Cesium's
   `Build/Cesium` as `/Cesium` and the encoded files as `/fmt`. Serve the folder on 127.0.0.1:8765.
8. Browser runs, with nothing else running at the same time:
   - `bench.cjs`: decode, and one partition per fresh page;
   - `stress2.cjs swiftshader|gpu`: build, render, pick and heap as partitions accumulate;
   - `stress.cjs [gpu]`: input during attachment.

   `gpu` uses the Mac's GPU through ANGLE/Metal. The default is CI's SwiftShader. SwiftShader frame and
   interaction figures are not device performance (ADR-035).
