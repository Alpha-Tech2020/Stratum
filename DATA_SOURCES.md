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
| `nasa-blue-marble` | NASA Blue Marble Shaded Relief & Bathymetry via GIBS | NASA ESDIS data use policy (CC0 unless marked) | Permitted; acknowledge NASA; no implied endorsement | **Interim:** fetched by browser (loading confirmed on device, 2026-12-08) | observed | Static composite |
| `wdi-indicators` | World Bank World Development Indicators (12 series), release 2026-11-11 | CC BY 4.0 (World Bank dataset terms) | Permitted with attribution | Bundled (pipeline snapshot, one partition per indicator) | observed / estimated per indicator | Annual, 1990–2025 |
| `usgs-earthquakes-m6` | USGS ANSS ComCat, M ≥ 6.0 | U.S. public domain (**unverified**) | Expected permitted; credit USGS | Bundled (pipeline snapshot, partitioned by decade) | observed | 1990-01-01 – 2026-11-30 |
| `usgs-earthquakes-live` | USGS real-time GeoJSON feed, M ≥ 4.5, past 30 days | U.S. public domain (**unverified**) | Expected permitted; credit USGS | **Interim:** fetched by browser | observed | Rolling 30 days |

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

### NASA GIBS Blue Marble
- Tile template (Web Mercator, levels 0–8):
  `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg`.
  The `default` time value follows the GIBS access documentation.
- **Confirmed by the owner on a device:** Blue Marble imagery loaded on a physical iPad
  Air M3 from the Vercel preview of PR #1, 2026-12-08. The build environment's network
  still blocks `gibs.earthdata.nasa.gov`, so automated tests cannot reach it; there the
  layer correctly reports *Unavailable* and the bundled basemap remains. If tiles ever
  fail in a normal browser, confirm the layer identifier and tile-matrix set against the
  GIBS GetCapabilities document.
- **Licence:** NASA ESDIS Data Use Policy (earthdata.nasa.gov), checked 2026-12-08.
  NASA-mission data is CC0 unless marked; NASA should be acknowledged; material must not
  imply NASA endorsement. The licence of this specific product was not separately
  verified (recorded as a note in the register).
- **Target:** proxied and cached by the STRATUM API (ADR-006).

## Software dependencies

Licences below come from installed package metadata on 2026-12-08 (`httpx2`: PyPI
metadata, pydantic/httpx2, checked 2026-12-08). This is not a legal review.

| Package | Version | Licence |
|---|---|---|
| cesium | 1.148.1 | Apache-2.0 (its LICENSE.md lists bundled third-party components; review before redistribution) |
| react, react-dom | 19.3.x | MIT |
| zustand | 5.1.x | MIT |
| ajv, ajv-formats | 8.20 / 3.0 | MIT |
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
  Release used: WDI 2026-11-11 (the API's `lastupdated`); retrieved 2026-12-08.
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
  `License_Type` in the API metadata (CC BY 4.0 for all 12). The pipeline refuses any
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

No copyleft or non-commercial licences are in use.

## Candidate sources (not integrated; licences to be verified before use)

| Domain | Candidate | Expected terms (unverified) |
|---|---|---|
| Trade | CEPII BACI | Check terms; academic origin |
| Conflict | UCDP GED | CC BY 4.0 |
| Subnational | geoBoundaries | Mostly CC BY 4.0; varies per country |
| Maritime | Marine Regions (VLIZ) EEZ | CC BY 4.0; **commercial terms to check** |
| Climate | Copernicus ERA5 | Copernicus licence; attribution |
| Imagery | EOX Sentinel-2 cloudless | 2016 edition CC BY 4.0; later years CC BY-NC-SA (**non-commercial**) |
| Terrain | Open elevation (e.g. Copernicus GLO-30 derived tiles) | To be evaluated |

Avoid by default: Cesium ion assets, Bing/Google tiles, and ACLED (registration and
usage terms).
