# Data sources, licences and dependencies

The machine-readable registers are `data/registry/sources.json` and
`data/registry/licenses.json`. They are what the app shows under **Sources &
licences**. This file adds context. If the two disagree, the registers are
authoritative; fix this file.

## Datasets in use

| Layer | Source | Licence | Commercial use | Access | Data class | Time |
|---|---|---|---|---|---|---|
| `ne-admin0-countries` | Natural Earth 1:50m Admin-0 Countries v5.1.2 | Public domain | Permitted, no attribution required | Bundled (processed by pipeline) | reference (+ `estimated` attributes) | Snapshot 2022-05-13 |
| `natural-earth-ii` | Natural Earth II shaded relief (tiles shipped in `cesium` npm package) | Public domain | Permitted | Bundled | reference | Static |
| `nasa-blue-marble` | NASA Blue Marble: Next Generation (MODIS, 2004) via GIBS | NASA ESDIS data use policy (CC0 unless marked) | Permitted; acknowledge NASA; no implied endorsement | **Interim:** fetched by browser, CORS-enabled (checked from the build environment 2026-12-10) | observed | Static composite (2004) |
| `nasa-blue-marble-bathymetry` | NASA Blue Marble: Shaded Relief and Bathymetry via GIBS (ocean only) | NASA ESDIS data use policy | Permitted; acknowledge NASA | **Interim:** fetched by browser, CORS-enabled | reference (cartographic depiction of seafloor depth) | Static |
| `landsat-weld-2000` | Landsat WELD annual true-colour mosaic, 2000 (Landsat 7, v3.1) via GIBS | NASA ESDIS data use policy (product page not read, see below) | Permitted; acknowledge NASA | **Interim:** fetched by browser, only at regional zoom | observed | 2000 annual composite (not current) |
| `wdi-indicators` | World Bank World Development Indicators (24 series), release 2026-12-16 | CC BY 4.0 (World Bank dataset terms) | Permitted with attribution | Bundled (pipeline snapshot, one partition per indicator) | observed / estimated per indicator | Annual, 1990–2025 |
| `usgs-earthquakes-m6` | USGS ANSS ComCat, M ≥ 6.0 | U.S. public domain (**unverified**) | Expected permitted; credit USGS | Bundled (pipeline snapshot, partitioned by decade) | observed | 1990-01-01 – 2026-11-30 |
| `usgs-earthquakes-live` | USGS real-time GeoJSON feed, M ≥ 4.5, past 30 days | U.S. public domain (**unverified**) | Expected permitted; credit USGS | **Interim:** fetched by browser | observed | Rolling 30 days |
| `ucdp-ged-events` | UCDP Georeferenced Event Dataset (GED) Global 26.1 | CC BY 4.0 (verified) | Permitted with attribution | Bundled, 24 monthly partitions | observed | 2024-01-01 – 2025-12-31 |
| `ucdp-candidate-events` | UCDP Candidate Events Dataset, 2026 monthly releases (preliminary) | CC BY 4.0 (verified) | Permitted with attribution | Bundled, 10 monthly partitions | observed (evidence: preliminary) | 2026-01-01 – 2026-10-31 |
| `ucdp-ged-counts` | Derived from UCDP GED 26.1 (all years) | CC BY 4.0 (verified) | Permitted with attribution | Bundled, one file | observed (counts of records) | Monthly, 1989–2025 |
| `gdelt-events-7d` | GDELT 2.0 Event Database, 15-minute export files | GDELT terms of use (verified) | Permitted; cite GDELT and link gdeltproject.org | Bundled snapshot, 7 daily partitions | estimated (evidence: reported) | 2026-12-02 – 2026-12-08 |
| `unga-vote-agreement` | Voeten, UNGA Ideal Points: dyadic agreement scores (Dataverse v39.0) | CC0 1.0 (verified) | Permitted | Bundled, one partition per country (193) | observed | UNGA sessions 70–79 (Sep 2015 – Aug 2025) |
| `wikidata-igo-membership` | Wikidata P463 statements for 19 curated organisations | CC0 1.0 (verified) | Permitted | Bundled, one file | reference | As stated per statement |
| `stratum-entity-registry` | Registry: Natural Earth countries, UCDP actors, Wikidata organisations and places, crosswalks | Per source above | Permitted | Bundled, 4 partitions | reference | Snapshot |
| `ne-ports` | Natural Earth 1:10m ports v5.1.2 | Public domain | Permitted | Bundled | reference | Static |
| `nasa-black-marble` | NASA Black Marble 2016 night lights (VIIRS) via GIBS | NASA ESDIS data use policy | Permitted; acknowledge NASA | **Optional:** fetched by browser only in Night mode, or in Cinematic when the user turns night lights on (tiles checked 2026-12-10) | observed | 2016 annual composite (not live) |
| `eia-oil-chokepoints` | U.S. EIA, World Oil Transit Chokepoints (Table 1), coordinates from Wikidata | Public domain (EIA, verified); CC0 (Wikidata) | Permitted; acknowledge EIA | Bundled | estimated | Annual 2020–2024 and 1H 2025 |

### Natural Earth Admin-0 (v5.1.2)
- **Retrieved from:** `raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_countries.geojson`,
  sha256 `3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb`, on 2026-12-08.
- **Release date:** 2022-05-13, from the CHANGELOG at the tag.
- **Contents:** 242 features (185 sovereign countries, 19 countries, 28 dependencies,
  4 disputed, 4 indeterminate, 2 sovereignty units).
- **Boundaries:** Natural Earth shows de facto control. STRATUM shows them as
  published and does not endorse any claim.
- **Estimates:** `POP_EST`/`POP_YEAR` and `GDP_MD`/`GDP_YEAR` become `estimated`
  observations with their reference years (2003–2020 depending on the country). The
  dataset does not specify the underlying series or price basis. The UI labels them
  "Estimate" and warns they are not authoritative. Two features lack population and
  five lack GDP; these are omitted, not filled.
- **ISO codes:** `ISO_A3` is `-99` for France, Norway and some others. Natural Earth's
  `*_EH` fallback is used only when that code isn't already another feature's primary
  ISO code. This prevents, for example, the Indian Ocean Territories receiving `AUS`.
  Fallback codes are flagged in the inspector.
- **Dates:** observation `time` is the attribute's reference year; the manifest's
  `source_published` (2022-05-13) is the release date; `retrieved_at` is when the
  pipeline last fetched the pinned file. Observation records do not carry the retrieval
  time, so re-ingestion reproduces them byte for byte (ADR-013).
- **Licence verification:** naturalearthdata.com/about/terms-of-use, checked 2026-12-08.
  All versions are public domain; commercial use is invited; crediting is unnecessary.

### Imagery stack (Phase 3.V.2, ADR-040)
Drawn bottom to top, each layer a fallback for the one above it:

| z | Layer | Resolution | Drawn | If it fails |
|---|---|---|---|---|
| 0 | `natural-earth-ii` (bundled with CesiumJS) | ~20 km/px (TMS level 2) | always | — (bundled, works offline) |
| 1 | `nasa-blue-marble-bathymetry` (ocean depth) | ~2.4 km/px (capped at level 6; source has 8) | only where Blue Marble NG has its flat deep-ocean fill; darkened per mode | Natural Earth II shows |
| 2 | `nasa-blue-marble` (Blue Marble NG) | ~500 m/px (level 8) | always; deep-ocean fill #020514 keyed transparent | ocean depth / Natural Earth II shows |
| 3 | `landsat-weld-2000` (Landsat WELD) | ~40 m/px (level 12) | land, globe tile level ≥ 6 | Blue Marble shows |
| 4 | `nasa-black-marble` (night lights) | ~500 m/px (level 8) | Night mode; Cinematic on request | darkened surface |

Nothing is upscaled, generated or sharpened: past each source's native level the GPU
magnifies the last real tile, which looks soft and is the honest limit.

**Evaluated and not adopted:**
- *Blue Marble Shaded Relief & Bathymetry as the planetary layer* (before 2026-12-10):
  its baked hillshade and bright bathymetry fight the scene lighting and read as an
  atlas. Since the final refinement it returns only as the darkened ocean-depth layer
  beneath Blue Marble NG's flat deep-ocean fill (z1 above). Landsat WELD's water is a
  multi-date scene mosaic and shows rectangular seams on shelf seas at continental zoom
  (observed data; a land mask is deferred).
- *Natural Earth II at higher resolution* (naciscdn.org, public domain): an artistic
  land-cover rendering, not imagery; bundling a level 4–5 tile pyramid would grow the static bundle for a
  fallback. Kept at the CesiumJS-bundled level 2.
- *EOX Sentinel-2 cloudless*: the 2016 edition is CC BY 4.0 but later editions are
  CC BY-NC-SA (non-commercial), and the tile service has its own terms of use; not
  adopted (prefer commercially compatible licences).
- *ASTER GDEM shaded relief* (GIBS, level 12): greyscale hillshade, not colour imagery;
  candidate for a future Analytical relief overlay.
- *GIBS daily cloud and corrected-reflectance products*: daily science layers with
  swath gaps; using one as "the clouds" would present a single day as typical weather.
  No static true-colour cloud composite exists in GIBS, so clouds are deferred.

### NASA GIBS (all remote imagery)
- **CORS and reachability:** tile requests return HTTP 200 with
  `access-control-allow-origin: *` (checked from the build environment, 2026-12-10,
  after the environment's network allowlist was extended). The "blocked" status recorded
  earlier was that environment's network policy, not an application defect. A Chromium
  load of the Vercel preview of PR #4 fetched 57 GIBS tiles with no failures.
- **Owner-verified:** the previous Blue Marble layer loaded on a physical iPad Air M3
  (Vercel preview of PR #1, 2026-12-08). The Next Generation and Landsat layers come
  from the same service but have not yet been seen on a device (DEPLOYMENT.md).
- **Licence:** NASA ESDIS Data Use Policy (CC0 unless marked; acknowledge NASA; no
  implied endorsement), plus the GIBS documentation's "Data Use Guidance and
  Acknowledgements" (nasa-gibs.github.io/gibs-api-docs, read 2026-12-10): "NASA promotes
  full and open sharing of data", with an acknowledgement requested. Product pages for
  Blue Marble NG (Earth Observatory) and Landsat WELD (LP DAAC) could not be read from
  the build environment (redirect without policy text; HTTP 403); recorded in the
  register.
- **Redistribution:** STRATUM does not bundle or re-host GIBS tiles; browsers fetch them
  from NASA. Bundling would need the product pages checked first.
- **Target:** proxied and cached by the STRATUM API (ADR-006).

### Blue Marble: Next Generation
- `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg`
- MODIS true-colour composite of 2004 observations. Open ocean is dark, as seen from
  orbit. Static, not current.

### Landsat WELD 2000
- `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual/default/2000-12-01/GoogleMapsCompatible_Level12/{z}/{y}/{x}.jpg`
- Web-Enabled Landsat Data v3.1, annual surface-reflectance composite for 2000 (the
  newest year GIBS serves; others are 1984–86 and 1989–91). Land only: open ocean is
  black no-data, drawn transparent. Scene seams and occasional gaps (dark rectangles)
  are part of the source and stay visible. Labelled with its year wherever it is listed.

### NASA GIBS Black Marble (night lights, Phase 3.V)
- Tile template: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`.
- A 2016 annual composite of night-time lights. The interface calls it a composite and
  never live imagery. In Night mode it covers the whole globe; in Cinematic it is opt-in
  (Display) and drawn only on the night side of the light's terminator.
- Graded pale and near-neutral (saturation 0.08) so lights read as light, not as a gold
  data layer, and stay distinct from event markers.

### Starfield (presentation asset)
- `apps/web/public/sky/stars_*.jpg`, derived by `apps/web/scripts/derive-starfield.py`
  from the Tycho-2 sky box that ships with CesiumJS (Apache 2.0): only the brightest
  catalogue stars are kept; no star is added or moved. Not data, carries no values.

## Software dependencies

Licences below come from installed package metadata on 2026-12-08 (`httpx2`: PyPI
metadata, pydantic/httpx2, checked 2026-12-08). This is not a legal review.

| Package | Version | Licence |
|---|---|---|
| cesium | 1.148.1 | Apache-2.0 (its LICENSE.md lists bundled third-party components; review before redistribution) |
| react, react-dom | 19.3.x | MIT |
| zustand | 5.1.x | MIT |
| ajv, ajv-formats | 8.20 / 3.0 | MIT |
| lucide-react | 1.89 | ISC (icons; Phase 3.V) |
| vite, @vitejs/plugin-react, vite-plugin-static-copy, vitest | 8.4 / 6.3 / 4.1 / 5.1 | MIT |
| typescript | 5.9 | Apache-2.0 |
| @playwright/test | 1.63 | Apache-2.0 |
| fastapi / starlette / pydantic | 0.165 / 1.10 / 2.14 | MIT / BSD-3-Clause / MIT |
| uvicorn | 0.56 | BSD-3-Clause |
| shapely | 2.2 | BSD-3-Clause |
| jsonschema / referencing | 4.26 / 0.37 | MIT |
| httpx2, pytest (dev) | 2.18 / 9.2 | BSD-3-Clause / MIT |

### World Bank World Development Indicators
- **Access:** World Bank Indicators API v2 (`api.worldbank.org/v2`, source 2 = WDI),
  1990–2025, plus the series metadata and economy list endpoints. Every response is
  hash-pinned (`pipelines/src/stratum_pipelines/pins/world-bank-wdi.json`, ADR-020).
  Release used: WDI 2026-12-16 (the API's `lastupdated`). It replaced 2026-11-11 on
  purpose, with `--update-pins`; what changed is listed under *Release change*.
- **Indicators** (codes, units and classes are in `data/registry/variables.json`):

  | Code | Indicator | Display unit | Data class |
  |---|---|---|---|
  | `NY.GDP.MKTP.CD` | GDP | current US$ | observed |
  | `NY.GDP.PCAP.CD` | GDP per capita | current US$ per person | observed |
  | `NY.GDP.MKTP.KD.ZG` | Real GDP growth | % per year | observed |
  | `FP.CPI.TOTL.ZG` | Inflation, consumer prices | % per year | observed |
  | `SL.UEM.TOTL.ZS` | Unemployment (ILO modelled estimate) | % of total labour force | estimated |
  | `NE.TRD.GNFS.ZS` | Trade | % of GDP | observed |
  | `SP.POP.TOTL` | Population | persons | estimated |
  | `SP.POP.GROW` | Population growth | % per year | estimated |
  | `EN.POP.DNST` | Population density | people per km² of land area | estimated |
  | `SP.URB.TOTL.IN.ZS` | Urban population | % of total population | estimated |
  | `EN.GHG.CO2.MT.CE.AR5` | CO2 emissions excluding LULUCF | Mt CO2e | estimated |
  | `EG.FEC.RNEW.ZS` | Renewable energy consumption | % of total final energy consumption | observed |

  Added in Phase 4 (units and classes in the register): `NY.GDP.MKTP.KD`,
  `NY.GDP.PCAP.KD`, `NY.GDP.PCAP.PP.KD`, `NV.AGR.TOTL.ZS`, `NV.IND.TOTL.ZS`,
  `NV.SRV.TOTL.ZS`, `NE.EXP.GNFS.ZS`, `NE.IMP.GNFS.ZS`, `BX.KLT.DINV.WD.GD.ZS`,
  `SI.POV.GINI`, `EG.USE.PCAP.KG.OE`, `EN.GHG.CO2.PC.CE.AR5`.

- **Release change 2026-11-11 to 2026-12-16** (original 12 series): observations revised,
  and how many of them by more than 5%: GDP growth 1,849 / 327; GDP per capita 1,190 / 196;
  GDP 1,138 / 205; trade 987 / 158; CPI inflation 305 / 12; population growth 169 / 118;
  population 161 / 16 (largest: Qatar 2023, 15%); density 116 / 15. Renewables, total CO2,
  unemployment and urban share did not change. Figures noted from the earlier release can
  therefore differ from what the app shows now.
- **Implausible source values:** CO2 per person for some very small territories (2024:
  Palau 82.8 t, Faroe Islands 0.04 t, Marshall Islands 0.003 t). They equal WDI's own total
  divided by its population, so this is not a STRATUM error. Shown as published, with a note.
- **World shares** divide by the sum of the countries with an observation, not by WDI's
  world total. Checked for six years from 1990 to 2024: that sum is 99% of WDI's world
  figure for GDP, 99.6 to 99.7% for population and 95.5 to 96.4% for CO2.
- **Considered, not included:** central government debt (`GC.DOD.TOTL.GD.ZS`; about 40 to
  60 reporting units a year, aggregates included), the Human Development Index (UNDP) and
  UK regional accounts (ONS). The last two need their own source, licence check and pipeline.

- **Substitution, stated plainly:** the long-standing CO2 series `EN.ATM.CO2E.KT`
  (kt) is archived in WDI and no longer in the current database. STRATUM uses the
  current WDI series `EN.GHG.CO2.MT.CE.AR5` (EDGAR, Mt CO2e). They are different series
  and are not interchangeable; the register notes this.
- **Matching:** WDI ISO3 codes are joined to `adm0:ne:*` through the country layer's
  identifiers. 215 economies matched; 79 aggregates (regions, income groups) excluded.
  Override: `XKX` → `adm0:ne:KOS` (Kosovo has no ISO code). **Unmatched:** `CHI`
  (Channel Islands, a WDI aggregate of Jersey and Guernsey, which Natural Earth maps
  separately; values are not split) and `GIB` (Gibraltar has no Natural Earth 1:50m
  unit). Countries Natural Earth has but WDI does not report show "no data".
- **Missing values** are kept as missing: no interpolation, gap filling or
  carry-forward. Recent years are incomplete for many economies, and WDI revises
  history in later releases; a refresh is a new pinned build.
- **Licence:** verified 2026-12-08 against the World Bank dataset terms
  (worldbank.org/ext/en/legal/terms-conditions/datasets) and each indicator's
  `License_Type` in the API metadata (CC BY 4.0 for all 24; the 12 added in Phase 4 were checked in their API metadata). The pipeline refuses any
  indicator whose metadata is not CC BY 4.0. The terms also include a dispute
  mediation/arbitration clause. Attribution: "Source: World Bank, World Development
  Indicators".

### USGS earthquakes
- **Cached snapshot (`usgs-earthquakes-m6`):** FDSN event service
  (`earthquake.usgs.gov/fdsnws/event/1/query`), `eventtype=earthquake`, M ≥ 6.0,
  1990-01-01 to 2026-12-01 (exclusive), ordered by time, one hash-pinned query per
  decade. 5,540 events. The unfiltered count is 5,546; the difference is non-earthquake
  event types (e.g. explosions). Deleted events are dropped; identical duplicates
  collapse. Each event keeps the USGS ID, magnitude and type, depth, origin time (UTC),
  place, review status, network, tsunami flag, significance, PAGER alert, last update
  and event page URL. 1,209 epicentres fall inside a Natural Earth country polygon
  (point-in-polygon in the pipeline); the rest are offshore.
- **Live feed (`usgs-earthquakes-live`):** `earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson`,
  fetched by the browser (CORS `*`, checked 2026-12-08), 20-second timeout. Not stored
  or validated by a pipeline; features are converted and validated in the browser and
  invalid ones skipped. Shown as "Live" with fetch and feed-generation times, or
  "Unavailable" with the reason. Recent events are often preliminary ("automatic").
- **Licence: NOT verified.** The USGS copyrights page refused the build environment's
  automated client (HTTP 403), so the register records the expected terms (U.S. public
  domain, credit requested) as `unverified`. Confirm in a browser before any commercial
  use.

## Phase 3 sources (geopolitical intelligence)

Sizes are of the bundled files (gzip as served by a static host, measured 2026-12-09).
Nothing here is fetched by the browser from a third party: all of it is static.

| Layer | Records | Raw | Gzip | Largest partition (gzip) |
|---|---|---|---|---|
| `ucdp-ged-events` | 55,836 events | 18.6 MB | 4.0 MB | 212 KB |
| `ucdp-candidate-events` | 19,027 events | 7.7 MB | 1.8 MB | 211 KB |
| `ucdp-ged-counts` | 417,578 events counted | 0.27 MB | 0.07 MB | 74 KB |
| `gdelt-events-7d` | 2,652 events | 0.83 MB | 0.19 MB | 32 KB |
| `unga-vote-agreement` | 369,002 relationships | 6.0 MB | 1.2 MB | 6 KB |
| `wikidata-igo-membership` | 831 relationships | 0.11 MB | 0.05 MB | 47 KB |
| `stratum-entity-registry` | 4,029 entities and crosswalks | 1.3 MB | 0.10 MB | 53 KB |
| `ne-ports`, `eia-oil-chokepoints` | 1,081 ports; 8 chokepoints, 48 observations | 0.7 MB | 0.07 MB | 39 KB |

Total Phase 3 data: about 35 MB raw, 7.4 MB gzip. Only the partitions a view needs are
fetched (one month of events, one country's voting rows); startup fetches none of it.

### Provider assessment

| Provider | Why used | Evidence status shown | Main limits |
|---|---|---|---|
| UCDP GED 26.1 | Research-grade, coded from cited sources, open licence, stable IDs | `documented` | Organised violence with ≥ 1 death only; reporting bias; fatalities are estimates |
| UCDP Candidate 2026 | Most recent UCDP coding (monthly) | `preliminary` | May be revised or removed in the annual release |
| GDELT 2.0 | Broad near-real-time coverage of diplomatic and political events, free, no key | `reported` | Machine-coded, often wrong; follows media attention; no corrections |
| Voeten UNGA | Standard, documented agreement scores; CC0 | n/a (relationships) | Final-passage votes only; absence handling unverified (below) |
| Wikidata | Open membership statements with dates; CC0 | n/a (reference) | Community-edited; incomplete dates |
| Natural Earth ports | Public domain, already the boundary source | n/a | A cartographic selection; no capacity or traffic |
| EIA chokepoints | Authoritative, public domain | n/a (estimates) | A few periods; Panama Canal on a fiscal-year basis |

Not used: **ACLED** (registration and usage terms), the **UCDP API** (needs a token),
**GDELT GKG/DOC APIs** (not needed for events; a live feed would add a runtime
dependency), any paid or keyed service.

### UCDP GED 26.1 and Candidate Events
- **Retrieved from:** `ucdp.uu.se/downloads/` bulk CSV (`ged261-csv.zip`) and the 2026
  candidate monthly files; hash-pinned (`pins/ucdp.json`). The API is not used (token).
- **Selection:** events from 2024 onwards are bundled as records (monthly partitions);
  all years (1989–2025) contribute to `ucdp-ged-counts`. Candidate events: 2026 releases
  to October.
- **Mapping:** type of violence → category `organised-violence` with subcategory
  state-based / non-state / one-sided. Sides A and B become `actor:ucdp:<id>` registry
  entities. `where_prec` → location precision (1 exact, 2 near ≤ 25 km, 3 adm2, 4 adm1,
  5 approximate, 6 country, 7 international); `date_prec` → time precision.
- **Country attribution (ADR-027):** the coded point is located in present-day Natural
  Earth boundaries; country-precision events use UCDP's Gleditsch–Ward code through a
  reviewed crosswalk that respects territorial change (e.g. code 666 never assigns
  Palestine; pre-independence codes are not mapped to successor states). Unattributed
  events are counted by reason in the manifest.
- **Licence:** CC BY 4.0, verified on the downloads page 2026-12-09. Cite as the GED
  codebook requires.

### GDELT 2.0 Event Database
- **Retrieved from:** the 15-minute export files (`data.gdeltproject.org/gdeltv2/*.export.CSV.zip`)
  for 2026-12-02 00:00 to 2026-12-09 00:00 UTC (672 files, none missing), hash-pinned in
  `pins/gdelt.json`.
- **Selection:** root events only; at least 3 sources (`NumSources`) — at 10 only 137
  events remained for the week, which left most countries empty; 3 keeps 2,884, of
  which 232 merge as exact duplicates (same date, actors, CAMEO base code and place).
  The manifest records rows read and excluded at each step.
- **Source counts are not corroboration (Phase 3 correction 2):** `NumSources` counts
  the articles that mention an event during the first 15 minutes it is seen. Articles
  often repeat one wire report or one another, so "at least 3 sources" is a filter on
  media attention, not independent confirmation, and the events remain `reported`. The
  event inspector states this next to the source list.
- **Freshness (correction 7):** the bundle is a snapshot; the Intelligence panel and the
  event inspector show its retrieval time and age against the viewer's clock, and mark
  it stale after 7 days. "Latest" means the newest bundled data, never a live feed.
- **Mapping:** CAMEO root codes → eight STRATUM categories (rules in the manifest).
  Titles are built from GDELT's own actor names and CAMEO labels; no text is generated.
- **Location:** GDELT geo type → precision. Country-level records (geo type 1) carry
  the country centroid in GDELT; STRATUM drops it and shows them as per-country counts,
  never as points. Countries come from `ActionGeo_CountryCode` (FIPS 10-4) through the
  registry crosswalk. Natural Earth leaves FIPS blank for Norway, Israel, Palestine and
  South Sudan; the crosswalk adds the FIPS codes for those units (NO, IS, WE/GZ, OD) as
  reviewed overrides. Codes Natural Earth has no unit for (e.g. Réunion, oceans) stay
  unattributed, and such records are listed in the feed but not drawn.
- **Licence:** GDELT terms of use (unrestricted use with citation and link), verified
  2026-12-09. Linked articles belong to their publishers; only URLs are stored.

### UN General Assembly voting agreement (Voeten)
- **Retrieved from:** Harvard Dataverse `doi:10.7910/DVN/LEJUQZ`, version 39.0,
  `AgreementScores.csv`, hash-pinned. Sessions 70–79.
- **Definition:** Lijphart's index as stated by the source (1 same vote, 0.5 one
  abstains, 0 opposite; mean over votes). Values are published values rounded to 4
  decimals; STRATUM does not recompute them.
- **Unverified:** the treatment of absences and of two abstentions is taken from the
  published definition, not from the source's code or the raw votes (UNGA-DM was not
  reachable from the build environment). The app says so wherever the scores appear.
- **Not an alliance:** the app states that similarity is not alliance or shared interest.
- **Licence:** CC0 1.0 (Dataverse licence field, read 2026-12-09).

### Wikidata (memberships and registry)
- **Retrieved from:** the Wikidata Query Service with fixed SPARQL queries, responses
  hash-pinned (`pins/entity-registry.json`). Memberships: P463 statements to 19 curated
  organisations, with P580/P582 dates at their stated precision. Members that are not
  Natural Earth units (historical states, people, the EU) are listed as unmatched in
  the manifest. Also: labels and aliases for organisations and UCDP place entities.
- **Licence:** CC0 1.0, verified 2026-12-09.

### Infrastructure
- **Ports:** Natural Earth 1:10m ports v5.1.2 (public domain). Country by point in
  polygon (667), else the nearest country within 0.2° (411), else none (3). No capacity,
  throughput or ranking: Natural Earth's scale rank is a map-display priority.
  Natural Earth does not state a port's country, so every assignment is marked
  `country_inferred: true` and shown as **inferred** with its method (correction 5).
- **Search metadata (ADR-037):** both layers also write `search.json` (id, name,
  category, point, parent) so search finds them before their layers load.
- **Chokepoints:** the EIA's eight World Oil Transit Chokepoints and Table 1 volumes
  (million barrels per day, `estimated`, with the EIA's method text). Coordinates are
  Wikidata P625 points for each strait or canal (representative points). Chokepoints are
  shared waterways and are not assigned to a country. EIA does not state the basis of
  the Panama Canal 1H 2025 figure; the app shows the note.
- **Suez Canal and SUMED (correction 4):** EIA reports them as one row whose volumes
  cannot be split. The record no longer carries the Suez Canal's Wikidata identifier as
  if it identified the row; it lists two components instead: the Suez Canal (Q899,
  drawn as the representative point) and the SUMED pipeline (Ain Sukhna on the Gulf of
  Suez to Sidi Kerir on the Mediterranean; not drawn, no geometry bundled).

No copyleft or non-commercial licences are in use.

## Candidate sources (not integrated; licences to be verified before use)

| Domain | Candidate | Expected terms (unverified) |
|---|---|---|
| Trade | CEPII BACI | Check terms; academic origin |
| Subnational | geoBoundaries | Mostly CC BY 4.0; varies per country |
| Maritime | Marine Regions (VLIZ) EEZ | CC BY 4.0; **commercial terms to check** |
| Climate | Copernicus ERA5 | Copernicus licence; attribution |
| Imagery | EOX Sentinel-2 cloudless | 2016 edition CC BY 4.0; later years CC BY-NC-SA (**non-commercial**) |
| Terrain | Open elevation (e.g. Copernicus GLO-30 derived tiles) | To be evaluated |

Avoid by default: Cesium ion assets, Bing/Google tiles, and ACLED (registration and
usage terms).
