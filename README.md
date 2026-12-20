# STRATUM

A geospatial intelligence, global-systems analysis and scenario-simulation platform. The
3D globe is the primary analytical workspace. Every dataset carries source, licence,
retrieval time and an explicit data class (observed, estimated, reference or simulated).

**Status: first part of Phase 4 (economic analysis and research) implemented, in review.**
24 World Bank indicators with rankings, regional sums, classed maps and map export, and a
research workspace that takes an investigation from question to statistics, maps and a
written report. Projects are stored in the browser only; export them to keep a copy.
Phase 3 (Geopolitical Intelligence): conflict and
reported events (UCDP, GDELT) on a daily event window, an intelligence feed and event
inspector, country geopolitics (event counts, memberships, UN voting agreement), ports
and oil chokepoints, and an investigation workspace, all from static bundled data.
Phase 2 (Global Data Intelligence): interactive ion-free globe,
Natural Earth country entities, World Bank indicators (1990–2025) as choropleths with a
shared annual timeline, country profiles, 2–4 country comparison, USGS earthquakes
(cached snapshot and live feed), a searchable catalogue, a validated and reproducible
data catalogue, and a minimal optional API. Deployed as a static site on Vercel; the
owner's acceptance test on a physical iPad Air M3 passed (see DEPLOYMENT.md). Static-first: no backend is needed. See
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

The processed data is committed, so the app runs without network access to data
providers. To rebuild it from upstream (Natural Earth from GitHub, the World Bank
Indicators API and the USGS FDSN event service; every response is hash-pinned, and
`uv run stratum-data build --update-pins` is the deliberate way to accept changed
upstream data):

```bash
pnpm data:build       # fetch -> raw cache -> transform -> processed + manifests + index -> validate
pnpm data:validate    # schemas, hashes, references, duplicates, required metadata, index freshness
```

## Deploy (static, no backend)

The frontend deploys to Vercel as a static site with no keys or backend:
`vercel.json` at the root configures it. See **[DEPLOYMENT.md](DEPLOYMENT.md)**, which
includes step-by-step instructions using only an iPad.

## Tests and build

```bash
pnpm test             # catalogue integrity + pytest + vitest
pnpm build            # typecheck + production build (apps/web/dist) + no-test-hooks check
pnpm test:e2e         # e2e build (apps/web/dist-e2e) + Playwright browser tests
```

Browser test projects: `desktop` (smoke, layer lifecycle, Phase 2 analysis and Phase 3 intelligence), plus `ipad-portrait` and
`ipad-landscape`, which use Chromium with touch emulation. These test touch handling and
layout, **not** Safari. They run against a separate e2e build that includes the
`window.__stratum` test hook; production builds never do.

Install the browser once with `pnpm --filter @stratum/web exec playwright install --only-shell chromium`.
This is Playwright's default headless shell, the same browser CI uses. Avoid pointing
`PLAYWRIGHT_CHROME_PATH` at a full Chrome: it behaves differently and once hid a bug
that failed in CI. A failed test leaves its screenshot, trace, browser log and application
state in `apps/web/test-results/failures/` (open a trace with `playwright show-trace`); CI
uploads the same folder as `e2e-results-<shard>`. Set `STRATUM_E2E_URL` to test an already-running server that serves
an e2e build. Tests use software WebGL (SwiftShader), so no GPU is needed.

## Using the app

- **Touch (iPad):** one-finger drag rotates, pinch zooms, two-finger drag tilts, tap selects, double-tap flies to the country. Portrait uses a bottom-sheet inspector; landscape docks the panels. The app can be added to the Home Screen as a standalone web app.
- **Navigate:** drag to rotate, scroll to zoom, right-drag or ctrl-drag to tilt. The globe icon at the bottom of the rail returns to planetary view.
- **Inspect:** hover to highlight a country, click to select, double-click to fly to it, `Esc` to clear.
- **Search:** press `/`, type a name, alternative name or ISO code (`BR`, `JPN`), then `Enter`.
- **Layers:** use the left panel to toggle layers, set opacity, or expand a row for source, licence, publication and retrieval dates, time coverage and access mode. Layers that are off by default are not downloaded until you turn them on ("Not loaded"); hiding imagery frees its memory. A layer that fails shows **Retry**.
- **Analysis:** choose a World Bank indicator to colour countries (linear or log scale, opacity), and turn on earthquake layers with magnitude and time filters. The legend shows the year, unit, data class, source and coverage; countries without an observation for that year are shown as "no data".
- **Timeline:** one annual cursor shared by the globe, legend, profile and comparison. Step between observation years or play at 0.5×–4×. Values are never interpolated.
- **Country profile:** select a country for Overview, Economy, Demographics, Environment, Trends and Sources. Calculated figures (changes, growth rates, per-person values) are tagged as calculated.
- **Comparison:** **Compare** on two to four countries, then **Comparison** for side-by-side values, differences, multi-series or indexed charts; the countries are outlined on the globe.
- **Intelligence:** show an event dataset (UCDP GED, UCDP 2026 preliminary, GDELT reported events), pick a day, week, month or year window (UTC; **Latest** follows the newest data) and filter by category, evidence status, country, linked entity or text. The feed lists records newest first; a record opens the inspector with its dates and their precision, location precision, entities, sources, merged duplicates and related records. On the globe, filled points are precise locations, hollow rings are areas, numbered circles are clusters, and boxed numbers are records known only to the country.
- **Geopolitics (country profile):** UCDP event counts per year (records, not severity), records in the current window, organisation memberships, UN General Assembly voting agreement by session (not an alliance), ports and source coverage.
- **Investigate:** for up to four countries, UCDP counts over time with a table, records per dataset in the event window, and a World Bank indicator as context (not causation).
- **Catalogue:** search indicators and layers for definitions, units, coverage, licences and freshness.
- **Sources & licences:** the source register and the licence register.

## Repository layout

```
apps/web/                 React + TypeScript + Vite + CesiumJS client
  src/globe/              GlobeEngine (imperative Cesium core) + layer renderers
  src/data/               schema validation (Ajv) + DataClient + SeriesStore
  src/analysis/           series access, colour scales, comparison arithmetic, time steps
  src/events/             USGS live-feed adapter + event filters
  src/ui/                 rail, panels, inspector, search, status bar, timeline
  e2e/                    Playwright browser tests
services/api/             FastAPI service (stratum_api)
pipelines/                ingestion pipelines + `stratum-data` CLI (stratum_pipelines)
packages/stratum-core/    shared Python: schema validation, entity IDs, paths
schema/                   JSON Schemas — the single source of truth for the data model
data/registry/            source, licence and variable (indicator) registers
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
