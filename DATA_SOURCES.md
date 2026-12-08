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

No copyleft or non-commercial licences are in use.

## Candidate sources (not integrated; licences to be verified before use)

| Domain | Candidate | Expected terms (unverified) |
|---|---|---|
| Events | USGS earthquake GeoJSON feeds | US public domain |
| Economy | World Bank WDI API | CC BY 4.0 |
| Trade | CEPII BACI | Check terms; academic origin |
| Conflict | UCDP GED | CC BY 4.0 |
| Subnational | geoBoundaries | Mostly CC BY 4.0; varies per country |
| Maritime | Marine Regions (VLIZ) EEZ | CC BY 4.0; **commercial terms to check** |
| Climate | Copernicus ERA5 | Copernicus licence; attribution |
| Imagery | EOX Sentinel-2 cloudless | 2016 edition CC BY 4.0; later years CC BY-NC-SA (**non-commercial**) |
| Terrain | Open elevation (e.g. Copernicus GLO-30 derived tiles) | To be evaluated |

Avoid by default: Cesium ion assets, Bing/Google tiles, and ACLED (registration and
usage terms).
