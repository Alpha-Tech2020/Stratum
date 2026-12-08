# STRATUM

A geospatial intelligence, global-systems analysis and scenario-simulation platform. The
3D globe is the primary analytical workspace. Every dataset carries source, licence,
retrieval time and an explicit data class (observed, estimated, reference or simulated).

**Status: Phase 1 (foundation).** Interactive ion-free globe, Natural Earth country
entities, search, inspection, layer controls, validated data catalogue, minimal API. See
[ROADMAP.md](ROADMAP.md).

![Phase 1: Japan selected, inspector open](docs/img/phase1-japan.png)

## Requirements

| Tool | Version | Notes |
|---|---|---|
| Node.js | ≥ 22.12 (see `.nvmrc`) | Vite 8 requirement |
| pnpm | 10.x | `corepack enable` |
| Python | ≥ 3.12 (developed on 3.13) | |
| uv | ≥ 0.5 | Python env + lockfile |

No API keys, accounts or paid services are needed.

## Quick start

```bash
pnpm bootstrap        # pnpm install + uv sync
pnpm dev:web          # http://localhost:5173
pnpm dev:api          # optional, http://127.0.0.1:8000 (status bar shows "API online")
```

The processed country data is committed, so the app runs without network access to
data providers. To rebuild it from upstream (downloads ~3 MB from GitHub):

```bash
pnpm data:build       # fetch -> raw cache -> transform -> processed + manifests + index
pnpm data:validate    # schemas, registers, cross-references, index freshness
```

## Deploy (static, no backend)

The frontend deploys to Vercel as a static site with no keys or backend:
`vercel.json` at the root configures it. See **[DEPLOYMENT.md](DEPLOYMENT.md)**, which
includes step-by-step instructions using only an iPad.

## Tests and build

```bash
pnpm test             # catalogue validation + pytest + vitest
pnpm build            # typecheck + production build (apps/web/dist)
pnpm test:e2e         # Playwright browser tests (builds first)
```

Browser test projects: `desktop`, plus `ipad-portrait` and `ipad-landscape`, which use
Chromium with touch emulation. These test touch handling and layout, **not** Safari.
Set `STRATUM_E2E_URL` to test an already-running static server. Browser tests need Chromium: `pnpm --filter @stratum/web exec playwright install chromium`,
or point `PLAYWRIGHT_CHROME_PATH` at an existing Chrome. They use software WebGL
(SwiftShader), so no GPU is needed.

## Using the app

- **Touch (iPad):** one-finger drag rotates, pinch zooms, two-finger drag tilts, tap selects, double-tap flies to the country. Portrait uses a bottom-sheet inspector; landscape docks the panels. The app can be added to the Home Screen as a standalone web app.
- **Navigate:** drag to rotate, scroll to zoom, right-drag or ctrl-drag to tilt. The globe icon at the bottom of the rail returns to planetary view.
- **Inspect:** hover to highlight a country, click to select, double-click to fly to it, `Esc` to clear.
- **Search:** press `/`, type a name, alternative name or ISO code (`BR`, `JPN`), then `Enter`.
- **Layers:** use the left panel to toggle layers, set opacity, or expand a row for source, licence, time coverage and access mode.
- **Sources & licences:** the second rail button opens the source register and the licence register.
- **Timeline:** the status-bar button shows each dataset's reference dates. There are no time-series layers yet.

## Repository layout

```
apps/web/                 React + TypeScript + Vite + CesiumJS client
  src/globe/              GlobeEngine (imperative Cesium core) + layer renderers
  src/data/               schema validation (Ajv) + DataClient
  src/ui/                 rail, panels, inspector, search, status bar, timeline
  e2e/                    Playwright browser tests
services/api/             FastAPI service (stratum_api)
pipelines/                ingestion pipelines + `stratum-data` CLI (stratum_pipelines)
packages/stratum-core/    shared Python: schema validation, entity IDs, paths
schema/                   JSON Schemas — the single source of truth for the data model
data/registry/            source register + licence register
data/catalog/             layer manifests + generated index.json
data/processed/           pipeline outputs (committed)
data/raw/                 upstream downloads (git-ignored, hash-pinned)
```

## Documentation

[ARCHITECTURE.md](ARCHITECTURE.md) · [DECISIONS.md](DECISIONS.md) · [DATA_SOURCES.md](DATA_SOURCES.md) ·
[ROADMAP.md](ROADMAP.md) · [DEPLOYMENT.md](DEPLOYMENT.md) · [CLAUDE.md](CLAUDE.md) (working rules for AI-assisted sessions)

## Licence

Project licence not yet chosen. All dependencies and datasets in use are commercially
compatible; see [DATA_SOURCES.md](DATA_SOURCES.md).
