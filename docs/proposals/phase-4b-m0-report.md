# Phase 4B, milestone M0: verification report

Status: **for founder review, 2026-12-21.** M0 was authorised on 2026-12-21. It produced this report,
the revised architecture (`phase-4b-uk-spatial-intelligence.md`, revision 2) and the scripts and raw
results in `phase-4b-m0/`. **Nothing in the application, schemas, registers or data pipelines has changed.**
M1 starts only after the founder approves this report.

How to read the statuses: **confirmed** means checked on the publisher's own page, metadata or live
service on 2026-12-21. **Measured** means computed by the scripts in `phase-4b-m0/scripts` from data
downloaded from the publisher on that day. **Unverified** means it could not be confirmed and must not
be relied on until it is.

---

## 1. Summary of findings

1. **Every boundary needed for England and Wales is available from ONS under OGL v3.0**, at four
   resolutions, including the coastline-clipped full-resolution (BFC) LSOAs that the first proposal could
   not locate. They are on ONS's newer Open Geography service, released 19 May 2026.
2. **ONS's own 20 m generalised boundaries (BGC) are topologically coherent** (no gaps, no overlaps) and
   accurate enough for neighbourhood maps (median area error 0.58%). STRATUM does not need to simplify
   boundaries itself for M1–M5. That removes a processing step and a source of error.
3. **When simplification is needed, it must be done on one shared topology across partition borders.**
   Simplifying each local authority separately left 66 gaps at authority borders. Simplifying each
   polygon separately left 1,190 gaps.
4. **TopoJSON (quantised) is the smallest format after compression** for every partition measured (about
   25–55% smaller than GeoJSON gzip). Decoding takes under 6 ms for every format, so decode time does not
   decide.
5. **Per-local-authority partitions are small.** All 35,672 LSOAs split into 318 partitions: median
   16 kB compressed, largest 97 kB (Cornwall). The whole national LSOA layer is 6.2 MB compressed (17.6 MB
   uncompressed), but a user only ever loads the few partitions they view.
6. **Building geometry does not block the page.** On the MacBook's GPU, a partition is ready in
   155–470 ms after the first. Eight of the heaviest partitions together (228,280 vertices) cost 22 MB
   of JavaScript heap. Input delay during attachment stayed at or below 117 ms after start-up.
7. **CI's software renderer cannot measure interaction.** With the same eight partitions, SwiftShader
   produced main-thread tasks of up to 7.5 s during simulated input, against 117 ms on the real GPU.
   Interaction budgets must be measured on hardware (the MacBook harness here and the founder's iPad).
8. **Levels nest only partly.** OA → LSOA → MSOA → local authority (2021) nest exactly. The 2021 to 2026
   authority changes were whole-unit merges (331 → 318, none split). **Wards do not nest with MSOAs**
   (4,774 of 7,264 MSOAs straddle wards).
9. **Data availability changes several plans:**
   - Census 2021 single-year age is empty at LSOA level; five-year bands (TS007A) are complete.
   - DfT journey time statistics are discontinued; DfT's transport connectivity metric (2025) replaces them.
   - The ONS GVA error was corrected on 18 December 2026.
   - SIMD 2026 is not yet published.
   - Northern Ireland's deprivation measure is still NIMDM 2017, on superseded areas.

---

## 2. Geography sources

| Item | Publisher and identifier | Release / vintage | Licence and attribution | Download method | Coverage and measured facts | Status |
|---|---|---|---|---|---|---|
| LSOA 2021 boundaries | ONS, ArcGIS service `2021_LSOA_Boundary` (org `ONSGeography`, services-eu1); layers 0 BSC, 1 BFC, 2 BGC, 3 BFE; fields `CODE`, `NAME`, `WELSHNAME` | Census 2021 boundaries; service released 19 May 2026 | OGL v3.0. Attribution: "Source: Office for National Statistics licensed under the Open Government Licence v.3.0" and "Contains OS data © Crown copyright and database right [year]" | REST query, `f=geojson`, `outSR=4326`, paged by object ids (≤150 per request; longer id lists fail) | 35,672 LSOAs in England and Wales (*measured*) | Confirmed |
| MSOA 2021 boundaries | ONS, `2021_MSOA_Boundary`, same organisation and layers | As above | As above | As above | 7,264 MSOAs (*measured*) | Confirmed |
| Older LSOA/MSOA services | ONS, `LSOA_2021_EW_BFE_V10_RUC` (layer 3), `LSOA_2021_EW_BSC_V4_RUC` (org `ONSGeography_data`) | Same boundaries, with rural–urban classification | As above | REST | No BFC or BGC LSOA layer in this organisation | Confirmed; not recommended |
| Local authorities | ONS, `Local_Authority_Districts_May_2026_Boundaries_UK_{BUC,BSC,BGC,BFC,BFE}` | May 2026 | As above | REST | 361 UK; BUC 25,075 vertices, 0.16 MB gzip; BGC 525,210 vertices, 2.96 MB gzip (*measured*) | Confirmed |
| Countries, regions | ONS, `Countries_December_2025_Boundaries_UK_BUC`, `Regions_December_2025_Boundaries_EN_BGC` (BUC latest found: December 2024) | December 2025 | As above | REST | Countries BUC 0.22 MB gzip; regions BGC 0.76 MB gzip (*measured*) | Confirmed |
| ITL 2025 | ONS, `Latest_ITL1_Boundary`, `Latest_ITL2_Boundary`, `Latest_ITL3_Boundary` (BFC, BGC, BFE) | "Latest": the vintage can change in place | As above | REST | 182 ITL3 units (*measured*) | Confirmed; the service name carries no vintage, so the pipeline must pin by hash and record the vintage |
| 2021 lookups | ONS `OA_LSOA_MSOA_EW_DEC_2021_LU_v3` (exact fit) | December 2021 | OGL v3.0, "Source: Office for National Statistics licensed under the Open Government Licence v.3.0" | REST, paged at 1,000 rows (the service maximum; larger pages silently return half) | 188,880 OAs; no LSOA in two MSOAs; no MSOA in two authorities (*measured*) | Confirmed |
| Current authorities and wards | ONS `LSOA21_WD26_LAD26_EW_LU`, `MSOA21_WD26_LAD26_EW_LU` (best fit) | 2026 | As above | As above | 331 authorities (2022) → 318 (2026); 1,528 LSOAs changed authority code; no authority split (*measured*) | Confirmed |
| LSOA 2011 → 2021 | ONS `LSOA11_LSOA21_LAD22_EW_LU_v5` (exact fit, with change indicators) | 2022 | As above | As above | Needed only for 2011-based sources | Confirmed (not yet used) |
| Scotland Data Zones 2022 | Scottish Government, `maps.gov.scot/server/rest/services/ScotGov/StatisticalUnits/MapServer` layer 10; shapefile `maps.gov.scot/ATOM/shapefiles/SG_DataZoneBdry_2022.zip` | 2022 (Census 2022); metadata stamped 4 Dec 2026 | OGL. Attribution: "Copyright Scottish Government, contains Ordnance Survey data © Crown copyright and database right 2024" (spatialdata.gov.scot record) | REST or shapefile | 7,392 Data Zones (*measured*) | Confirmed |
| Scotland Intermediate Zones 2022 | Same service, layer 12 | 2022 | As above | As above | 1,334 Intermediate Zones (*measured*) | Confirmed |
| Northern Ireland Data Zones and Super Data Zones 2021 | NISRA publication pages (shapefile, GeoJSON 26 MB zip, geodatabase) | Published 21 Feb 2023 | "Contains Ordnance Survey of Northern Ireland information licensed under the Open Government Licence v3.0" (stated for the Super Data Zone download; the Data Zone wording was not separately found) | File download | 3,780 Data Zones within 850 Super Data Zones (publisher) | Super Data Zones confirmed; Data Zone licence wording **unverified** (needed in M6) |

---

## 3. Data sources

| Priority | Source and identifier | Release | Licence | Geography and coverage | Findings and limitations | Status |
|---|---|---|---|---|---|---|
| Deprivation, England | MHCLG English indices of deprivation 2025; File 7 (CSV: all ranks, scores, deciles, denominators), File 2 (domains), File 5 (scores), File 10 (authority summaries v2) | First published 30 Oct 2025; corrected 17 Nov 2025 (LSOA E01027305 allocated to West Northamptonshire, following an ONS lookup correction; Files 1–9 data unchanged; Files 10, 11 and 14 reissued as v2) | OGL v3.0 (GOV.UK site licence; no exemption shown) | 33,755 LSOAs (2021), England | Relative ranks within England for one edition; MHCLG states they cannot measure absolute deprivation or change over time | Confirmed |
| Deprivation, Wales | Welsh Government WIMD 2025; StatsWales "index and domain ranks and groups" table (`stats.gov.wales/en-GB/9706edd9-73ad-4902-bb12-7ccd7038626e`); scores spreadsheet on gov.wales | First published 27 Nov 2025 | OGL (Welsh Government copyright statement) | 1,917 LSOAs (2021), Wales | Ranks within Wales only; not comparable with WIMD 2019 or with IoD 2025 | Confirmed |
| Deprivation, Scotland | Scottish Government SIMD 2020 (Data Zones 2011); SIMD 2026 (Data Zones 2022) planned for late 2026 | SIMD 2026 not found published on 2026-12-21 | Expected OGL | Scotland | SIMD 2020 uses superseded Data Zones. Do not integrate until SIMD 2026 is published | SIMD 2026 **unverified** |
| Deprivation, Northern Ireland | NISRA NIMDM 2017 | 23 Nov 2017; no update date announced | Expected OGL | Super Output Areas (2001 basis), superseded by Data Zones 2021 | Cannot be mapped onto 2021 Data Zones without a method NISRA does not publish. Excluded | Confirmed (excluded) |
| Qualifications | Census 2021 TS067, Nomis `NM_2084_1` | Census 2021 | OGL v3.0 (Nomis/ONS copyright page) | LSOA 2021 (Nomis type 151, 35,672 codes); E+W | Brighton and Hove: 165 of 165 LSOAs, no missing values (*measured*) | Confirmed |
| Tenure | Census 2021 TS054, Nomis `NM_2072_1` | Census 2021 | As above | As above | 165 of 165, complete (*measured*) | Confirmed |
| Age | Census 2021 **TS007A five-year bands, `NM_2020_1`** (TS007B broad bands, `NM_2018_1`) | Census 2021 | As above | As above | TS007 single year (`NM_2027_1`) is **empty at LSOA level** (values exist at authority level). TS007A and TS007B: 165 of 165, complete (*measured*) | Confirmed |
| Migration | Census 2021 TS019 migrant indicator, Nomis `NM_2039_1` | Census 2021 | As above | As above | 165 of 165, complete (*measured*). ONS internal migration tables not checked | TS019 confirmed |
| Population estimates | ONS LSOA mid-year estimates ("Lower layer Super Output Area population estimates") | Released 1 Dec 2026 (mid-2025, revising mid-2022 to mid-2024) | OGL v3.0 | LSOA 2021, E+W | Revised annually; the release must be recorded with every value | Confirmed |
| Employment and industry | BRES open access, Nomis `NM_189_1`; APS `NM_17_5` | BRES updated 16 Dec 2026 (Nomis metadata) | OGL v3.0 | BRES: down to LSOA (type 151 available), GB. APS: authority level | Open-access BRES is rounded; the rounding base for small areas was not confirmed | Rounding **unverified** |
| Output and productivity | ONS regional GVA (balanced) by local authority and ITL | 23 Sep 2026; chained-volume correction published 18 Dec 2026 (mining and quarrying, public administration at ITL3 and authority level; current prices unaffected) | OGL v3.0 | Authority, ITL1–3, UK | The correction is published, so real-terms series may be used after re-pinning. ITL 2025 vintage must be explicit | Confirmed |
| Housing affordability | ONS housing affordability in England and Wales, 2025 | Release date **unverified** (sources say March or May 2026; ONS's data endpoint returned errors on 2026-12-21) | OGL v3.0 | Authority, E+W only | No Scotland or Northern Ireland equivalent in this series | Release date **unverified** |
| Transport accessibility | DfT journey time statistics: **discontinued** (DfT "Planned developments to official statistics", updated 18 Dec 2026). Replacement: DfT transport connectivity metric, `connectivity_metrics_2025.ods` | Connectivity metric guidance 29 Sep 2025 | OGL v3.0 (GOV.UK site licence) | OA, LSOA, authority, region; E+W | Modelled (data class `estimated`). Its methodology weights destinations by "proclivity", so it needs its own method notes. Proposed for a later milestone | Confirmed |
| Census disclosure control | ONS "Protecting personal data in Census 2021 results" | — | — | — | Targeted record swapping and cell-key perturbation: small counts carry noise, and tables need not add exactly. Shown as a caution; no fixed small-number threshold published as a single rule | Confirmed (guidance) |
| Census and the pandemic | ONS "Impact of the coronavirus (COVID-19) pandemic on England and Wales Census 2021 outputs" | — | — | — | Students (many not at term-time addresses) and the labour market are the most affected topics | Confirmed (guidance) |
| Scotland's Census 2022 tables | NRS, scotlandscensus.gov.uk Data Zone tables; NRS small-area population estimates (2022 Data Zones) | Various | Licence page not found (404) | Data Zone 2022 | Needed only for M6 | **Unverified** |
| NI Census 2021 tables | NISRA | — | Not checked | Data Zone 2021 | Needed only for M6 | **Unverified** |

---

## 4. Geometry measurements

Machine: MacBook Pro, Apple M1 Pro, 16 GB. Browser: Playwright's headless Chromium. Each run is labelled
with its renderer: **SwiftShader** (CI's software renderer; its frame and interaction figures are not device
performance, ADR-035) or **Metal** (the MacBook's own GPU). The iPad was not measured.

### 4.1 Simplification and boundary coherence

Sample: Brighton and Hove and its three neighbours (Lewes, Adur, Mid Sussex), 361 LSOAs, simplified as one
set. The reference is ONS full resolution, clipped (BFC): 268,352 vertices. "Gaps" are holes in the union
that are not in the reference union; overlaps are summed area minus union area. Script: `coherence.py`.

| Method | Vertices | Overlap | Interior gaps | Area error, median / max |
|---|---|---|---|---|
| ONS BGC (20 m, official) | 17,909 | 0 m² | 0 | 0.58% / 4.3% |
| ONS BSC (200 m, official) | 3,765 | 0 m² | 0 | 7.3% / 58.2% |
| Shared topology, 5 m | 33,815 | 0 m² | 0 | 0.13% / 1.48% |
| Shared topology, 10 m | 23,702 | 0 m² | 0 | 0.26% / 3.24% |
| Shared topology, 25 m | 13,717 | 0 m² | 0 | 0.73% / 9.79% |
| Shared topology, 50 m | 8,442 | 0 m² | 0 | 1.62% / 19.2% |
| Per authority, 10 m (topology inside each authority only) | 23,671 | 19,382 m² | 66 (21,982 m²) | 0.26% / 3.24% |
| Per authority, 25 m | 13,701 | 69,997 m² | 50 (91,583 m²) | 0.74% / 9.79% |
| Each polygon on its own, 10 m (control) | 23,264 | 295,428 m² | 1,190 (332,278 m²) | 0.29% / 4.04% |
| Each polygon on its own, 25 m (control) | 13,245 | 1,005,404 m² | 1,049 (1,030,404 m²) | 0.81% / 7.45% |

Simplification used mapshaper 0.6.121 (Douglas–Peucker, `keep-shapes`). The controls used shapely 2.2.0.
Areas come from a local equirectangular projection, adequate at this scale.

### 4.2 Formats (compressed sizes)

Script: `formats.js`. GeoJSON keeps codes only, coordinates at 5 decimals (about 1 m). TopoJSON is quantised
at 10⁵ steps across the partition's extent: about 0.2 m for Brighton and Hove, 1.6 m for Cornwall.

| Partition | Vertices | GeoJSON gzip / br | TopoJSON gzip / br | Geobuf gzip / br | FlatGeobuf gzip / br |
|---|---|---|---|---|---|
| Brighton and Hove, BGC (165 LSOAs) | 6,013 | 26 / 18 kB | 19 / 17 kB | 23 / 20 kB | 53 / 39 kB |
| Birmingham, BGC (659) | 24,419 | 106 / 73 kB | 72 / 62 kB | 91 / 79 kB | 219 / 134 kB |
| Cornwall, BGC (336) | 40,843 | 206 / 124 kB | 97 / 88 kB | 150 / 132 kB | 440 / 233 kB |
| Powys, BGC (79) | 17,516 | 100 / 54 kB | 39 / 35 kB | 66 / 58 kB | 211 / 109 kB |
| Brighton and Hove, full resolution BFC | 97,214 | 345 / 200 kB | 133 / 119 kB | 206 / 194 kB | 875 / 405 kB |

Decode time (median of 9, headless Chromium on the M1 Pro): at most 5.7 ms for any format and partition.
TopoJSON took 0.3–3.2 ms. FlatGeobuf decoded fastest (0.1–0.8 ms) but is 2–4 times larger compressed.
`results/formats.jsonl` and `results/bench*.json` hold every row.

### 4.3 National partitioning

Script: `partitions.js`. ONS BGC for England and Wales, one TopoJSON partition per 2026 local authority:

| Layer | Features | Partitions | Vertices | Total, raw / gzip | Per partition gzip, median / p95 / max | Vertices per partition, median / p95 / max |
|---|---|---|---|---|---|---|
| LSOA 2021 | 35,672 | 318 | 2,151,056 | 17.6 / 6.21 MB | 16 / 43 / 97 kB | 5,428 / 17,255 / 42,833 |
| MSOA 2021 | 7,264 | 318 | 1,041,044 | 8.1 / 3.06 MB | 8 / 25 / 60 kB | 2,535 / 8,985 / 24,595 |

The largest LSOA partitions are Cornwall (97 kB) and North Yorkshire (89 kB, 42,833 vertices). Every LSOA
was assigned to a partition.

### 4.4 Building, rendering, picking and memory

Script: `bench.html`. Geometry is built exactly as `EntityPolygonLayerRenderer` builds it: flat translucent
`PolygonGeometry` with rhumb lines, `GroundPolylinePrimitive` borders, asynchronous.

**One partition in a fresh page** (SwiftShader): ready in 1.17–1.79 s. The first build always has
2–3 long tasks of 306–390 ms; this is Cesium's start-up (workers, shaders), whatever the partition size.
JavaScript heap grows by 3.2–9.1 MB.

**Eight of the heaviest partitions attached one after another** (Cornwall, North Yorkshire, Birmingham,
Somerset, Leeds, Dorset, County Durham, Northumberland: 2,954 LSOAs, 228,280 vertices), camera at 900 km over
Wales:

| Renderer | Ready, after the first | Long tasks during build (after the first) | Render, one frame | Pick | JS heap, all eight |
|---|---|---|---|---|---|
| Metal (M1 Pro GPU) | 155–470 ms | none | 0.3–0.5 ms | 1.0–1.7 ms | 22.0 MB |
| SwiftShader (CI) | 1.6–4.7 s (grows with resident geometry) | none | 0.3–0.6 ms | 2.1–6.0 ms | 21.8 MB |

**Interaction while attaching** (pointer moves and clicks throughout each build):

| Renderer | Longest main-thread task | Longest input delay |
|---|---|---|
| Metal | 196 ms on the first partition (start-up), then 43–117 ms with all eight resident | 117 ms after start-up |
| SwiftShader | rising from 689 ms to 7,462 ms as partitions accumulate | 7,463 ms |

**What was not measured:**
- GPU memory. Chromium exposes no reliable figure; JavaScript heap is reported instead.
- Frame time during continuous camera motion.
- Safari and the iPad. These need the founder's device check (DEPLOYMENT.md).

---

## 5. How the levels nest (measured from ONS lookups)

| Relationship | Result | Consequence |
|---|---|---|
| OA → LSOA → MSOA → authority (2021) | Exact: no LSOA in two MSOAs, no MSOA in two authorities | Sums of counts through these lookups are exact |
| 2021-era authorities → 2026 authorities | 331 → 318; 1,528 LSOAs changed authority code; no authority split | LSOA 2021 nests in 2026 authorities through whole-unit merges. Lookups must still be applied by vintage, never assumed |
| LSOA → ward (2026) | Best fit only | Ward figures built from LSOAs are approximations and must be labelled so |
| MSOA ↔ ward | 4,774 of 7,264 MSOAs span more than one ward; 4,348 of 7,552 wards span more than one MSOA | Wards and MSOAs are separate hierarchies. Neither is a parent of the other |
| Brighton and Hove | 165 LSOAs, 33 MSOAs, 23 wards (2026, best fit) | Matches the figures in the first proposal |

---

## 6. Recommended implementation choices (for founder approval)

1. **Boundaries:** ONS BGC (20 m, clipped) for LSOA and MSOA partitions; ONS BUC for nations and
   authorities at overview scales, with English regions dissolved from whole authorities (the only 2025
   region file found is BGC, 0.76 MB). No in-house simplification in M1–M5. If a coarser band is needed later,
   simplify the complete national topology, then split it; never simplify per partition or per polygon.
2. **Authority outlines at neighbourhood scale** are dissolved from the LSOA partition, so they coincide
   exactly with the neighbourhood edges. They are labelled "outline derived from LSOA 2021"; the official
   BUC outline is used only at overview scales.
3. **Format:** quantised TopoJSON (10⁵), one file per authority and level, served as static `.json` with host
   compression. This adds one small runtime dependency, `topojson-client` (ISC licence); the ADR in M1 records it.
4. **Partitioning:** by 2026 local authority (318 in England and Wales), with an index of codes, names,
   parents, bounding boxes and content hashes. The index is the only file read on entry to UK mode.
5. **Performance gates:** measured on hardware, not in CI (section 7 of the architecture). CI checks bytes,
   requests, vertex counts and build-time long tasks without input, all of which SwiftShader measures
   faithfully.
6. **Data for M4:**
   - IoD 2025 income domain (File 5/7), WIMD 2025 (Wales, kept separate);
   - TS067, TS054, TS007A, TS019;
   - LSOA population estimates (release 1 Dec 2026);
   - GVA by authority, re-pinned after the 18 Dec 2026 correction;
   - affordability, once its release date is confirmed.
   Defer the transport connectivity metric, Scotland and Northern Ireland.

## 7. Unresolved risks and open items

| Item | Effect | Proposed handling |
|---|---|---|
| SIMD 2026 not yet published | No current Scottish deprivation on 2022 Data Zones | M6 waits; recheck before M6 |
| NIMDM 2017 on superseded geography | No current NI deprivation | Excluded; state the gap in the product |
| NI Data Zone licence wording; Scotland's Census 2022 and NI Census table licences | Cannot integrate M6 data | Verify at the start of M6 |
| Housing affordability release date | Cannot cite the release precisely | Confirm from the ONS release page in M4; no integration until confirmed |
| BRES open-access rounding at small areas | Small-area employment may be dominated by rounding | Confirm before any BRES integration; prefer authority level |
| ONS "Latest" ITL services change in place | A silent vintage change | Pin by hash (ADR-020); record the vintage in the manifest |
| ONS lookup corrections (precedent: E01027305, 2025) | A neighbourhood can move authority between releases | Pin lookups; show the lookup release with every aggregation |
| Interaction on iPad unknown | The budgets may not hold on the device | Founder's iPad check is a gate for M3 |
| CI cannot measure interaction | Regressions in responsiveness would pass CI | Keep the hardware harness in the repository; rerun at each geometry milestone |
| Repository growth | LSOA and MSOA partitions add about 26 MB uncompressed (about 9 MB compressed) | Within the 40 MB budget; Scotland and NI would add more, so recheck at M6 |
| ONS service URLs move (two organisations already host LSOA 2021) | Pipeline breakage | Pins detect changes; the source register records both |

---

## 8. Sources (all consulted 2026-12-21)

- ONS Open Geography services:
  - https://services-eu1.arcgis.com/6BsumkdKnml1ntNV/arcgis/rest/services (`2021_LSOA_Boundary`, `2021_MSOA_Boundary`, `Latest_ITL*_Boundary`)
  - https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services (authorities, countries, regions, lookups)
- ONS geography licences and attribution: https://www.ons.gov.uk/methodology/geography/licences
- Nomis and ONS copyright (OGL): https://www.nomisweb.co.uk/home/copyright.asp; Nomis API: https://www.nomisweb.co.uk/api/v01/dataset/def.sdmx.json
- MHCLG, English indices of deprivation 2025: https://www.gov.uk/government/statistics/english-indices-of-deprivation-2025
- GOV.UK terms (OGL): https://www.gov.uk/help/terms-conditions
- Welsh Government, WIMD 2025 ranks: https://stats.gov.wales/en-GB/9706edd9-73ad-4902-bb12-7ccd7038626e; copyright statement: https://www.gov.wales/copyright-statement; outputs: https://www.gov.wales/welsh-index-multiple-deprivation-wimd-2025-planned-and-published-outputs
- Scottish Government, SIMD update plans: https://blogs.gov.scot/statistics/2024/11/20/our-plans-to-update-the-scottish-index-of-multiple-deprivation/
- Scottish Government, Data Zone Boundaries 2022 metadata: https://spatialdata.gov.scot/geonetwork/srv/api/records/f6656adf-b720-4612-ad5c-1d13eae94c8b; service: https://maps.gov.scot/server/rest/services/ScotGov/StatisticalUnits/MapServer
- NISRA, Data Zone boundaries: https://www.nisra.gov.uk/publications/data-zone-boundaries-gis-format; NIMDM 2017: https://www.nisra.gov.uk/statistics/deprivation-and-poverty/northern-ireland-multiple-deprivation-measure-2017-nimdm2017
- ONS, LSOA population estimates: https://www.ons.gov.uk/peoplepopulationandcommunity/populationandmigration/populationestimates/datasets/lowersuperoutputareamidyearpopulationestimates
- ONS, regional GVA (balanced) by local authority: https://www.ons.gov.uk/economy/grossdomesticproductgdp/datasets/regionalgrossvalueaddedbalancedbyindustrylocalauthoritiesbyitl1region
- ONS, housing affordability: https://www.ons.gov.uk/peoplepopulationandcommunity/housing/bulletins/housingaffordabilityinenglandandwales/2025
- DfT, planned developments (JTS discontinued): https://www.gov.uk/guidance/planned-developments-to-official-statistics-at-dft; transport connectivity metric: https://www.gov.uk/government/publications/transport-connectivity-metric
- ONS, protecting personal data in Census 2021: https://www.ons.gov.uk/peoplepopulationandcommunity/populationandmigration/populationestimates/methodologies/protectingpersonaldataincensus2021results
- ONS, pandemic impact on Census 2021 outputs: https://www.ons.gov.uk/census/aboutcensus/census2021/impactofthecoronaviruscovid19pandemiconenglandandwalescensus2021outputs
- NRS, Scotland's Census 2022 Data Zone tables: https://www.scotlandscensus.gov.uk/documents/2022-data-zone-area-data
- Nomis, BRES access: https://nmweb.dur.ac.uk/articles/1027.aspx
