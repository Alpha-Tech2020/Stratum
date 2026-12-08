# Roadmap

Phases have acceptance criteria and finish only when those are met with real data.
Each phase keeps the globe as the workspace.

## Phase 1: Foundation ✅ (2026-12-08)
- [x] Monorepo (pnpm + uv), docs, CI workflow
- [x] JSON Schema data model: entity, observation, event, relationship, simulation output, layer manifest, registers
- [x] Source and licence registers with verification status
- [x] Ingestion framework: hash-pinned raw cache → processed artefacts → manifests → catalogue index
- [x] Natural Earth Admin-0 countries (242 entities, 477 estimated observations)
- [x] Ion-free Cesium globe; bundled Natural Earth II basemap; NASA Blue Marble (interim browser fetch)
- [x] Hover, selection, search (names and codes), fly-to (main landmass / full extent), inspector
- [x] Layer visibility and opacity; per-layer status; source and licence panel; timeline shell
- [x] FastAPI `/health` + read-only catalogue endpoints
- [x] Tests: pytest (21), vitest (19), Playwright browser smoke tests (5)

### Phase 1.1: Deployment & tablet support ✅ (2026-12-08)
- [x] Static Vercel deployment (no backend, no keys), `vercel.json` + `.vercelignore`
- [x] Static mode when no API is configured
- [x] Touch input (tap select, double-tap frame, no hover on touch), 2× rendering, context-loss handling
- [x] Compact portrait layout (overlay catalogue, bottom-sheet inspector), ≥44 px touch targets
- [x] Home Screen web app (manifest, icons, safe areas)
- [x] Tests: emulated iPad portrait and landscape (Chromium + touch), 8 passing
- [ ] **Confirm on a real iPad in Safari and as a Home Screen app** (see DEPLOYMENT.md checklist)

**Carried forward:**
- Verify Blue Marble tiles in a normal network environment.
- Scale smoke test on a real GPU.

## Phase 2: Data platform
- PostgreSQL + PostGIS (docker-compose); load entities, observations and relationships; validity periods
- API: entity, observation and search endpoints; `ApiDataClient`; tile proxy and cache for remote imagery
- Scheduled server-side ingestion (job runner) with run logs and freshness indicators in the UI
- Open terrain source evaluation; higher-resolution open imagery
- Second and third datasets: USGS earthquakes (`events`, observed, live), World Bank WDI indicators (`observations`, time series)
- Point / event renderer; time cursor wired to the timeline (filter events and observations by time)
- Wikidata crosswalk for entity linking; Admin-1 entities (geoBoundaries) with parent links

## Phase 3: Geopolitical Intelligence Engine
- Disputed areas and boundary lines (Natural Earth point-of-view variants), memberships (relationships), conflict events (UCDP)
- Country dossiers assembled from observations, events and relationships, every item cited
- Comparison of two entities; regional aggregation

## Phase 4: Economic Engine
- Bilateral trade flows (relationships, time-bounded), network renderer (arcs), concentration metrics
- Supply-chain graph prototypes (NetworkX), with documented methodology

## Phase 5: Environmental Engine
- Hazard and climate layers (raster time series), exposure overlays with entities and infrastructure

## Phase 6: Scenario Simulation Engine
- Scenario definitions (explicit assumptions), reproducible runs (model version + inputs), outputs as `simulated`
- Side-by-side baseline vs scenario on the globe and timeline

## Phase 7: AI Analytical Intelligence Engine
- Retrieval over the catalogue with mandatory citations to sources, observations and runs
- Needs a model API (paid), so it **requires approval** before starting

## Cross-cutting backlog
- Generate TS types from schemas (remove hand-mirroring)
- Code-split Cesium (initial JS bundle is ~4.6 MB, ~1.25 MB gzip)
- Accessibility pass (keyboard globe navigation, screen-reader summaries of selection)
- ESLint/Ruff configuration
- Project licence choice
