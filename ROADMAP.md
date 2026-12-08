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

### Deployment & tablet support ✅ (2026-12-08)
- [x] Static Vercel deployment (no backend, no keys), `vercel.json` + `.vercelignore`
- [x] Static mode when no API is configured
- [x] Touch input (tap select, double-tap frame, no hover on touch), 2× rendering, context-loss handling
- [x] Compact portrait layout (overlay catalogue, bottom-sheet inspector), ≥44 px touch targets
- [x] Home Screen web app (manifest, icons, safe areas)
- [x] Tests: emulated iPad portrait and landscape (Chromium + touch)
- [x] **Deployed to Vercel and tested by the owner on a physical iPad Air M3** (reported 2026-12-08)
- [x] **Device acceptance test passed** on the iPad Air M3 (Vercel preview of PR #1, 2026-12-08): globe rendering, pinch-to-zoom, country selection, coordinates kept after tapping, layer controls, NASA Blue Marble imagery, portrait and landscape layouts
- [ ] Not yet reported on device: Home Screen web app mode, two-finger tilt, double-tap framing, search with the on-screen keyboard

## Phase 1.1: Foundation hardening ✅ (2026-12-08, PR #1)
- [x] CI restored: touch-generated leave events no longer clear tapped coordinates; mouse/pen leave still clears hover; all canvas listeners removed on destroy
- [x] Browser tests run on Playwright's default headless shell, the same browser as CI
- [x] Reproducible artefacts: observation time, source publication date and retrieval time separated; re-ingestion is byte-identical
- [x] `stratum-data validate`: schemas, manifest integrity, hashes, references, duplicates, required metadata; tests with corrupted datasets
- [x] Lazy layer lifecycle: load on show or request, de-duplicated, cancellable, failures retryable, imagery released when hidden
- [x] `window.__stratum` removed from production builds (checked on every build)
- [x] CI: PR-only on branches, superseded runs cancelled, uv and Playwright caches, failure artefacts
- [x] Starlette test client on `httpx2` (deprecation resolved)
- [x] Phase 2 architecture documented (ARCHITECTURE.md §8, ADR-019 proposed)
- [x] GitHub CI green on PR #1; owner's device acceptance test passed on the PR preview (7/7 checks)
- Tests: pytest 53, vitest 37, Playwright 17

**Carried forward:**
- ~~Verify Blue Marble tiles in a normal network environment~~: confirmed on device, 2026-12-08.
- Scale smoke test on a real GPU.

## Phase 2: Global Data Intelligence *(static-first; awaiting specification)*
Constraint (ADR-018): runs entirely from validated static files on the existing Vercel
deployment. No paid hosting, no mandatory database. Design in ARCHITECTURE.md §8.
- Variable register and columnar series encoding for historical observations
- Shared temporal cursor ("as of" resolution, no interpolation) wired to the timeline and inspector
- Choropleth renderer recolouring existing country geometry; legends with data class and source
- Point-event renderer (batched primitives) with time-window filtering
- Partitioned delivery (by variable, time, parent entity, level of detail) with per-partition hashes
- Entity registry with identifier crosswalks (ISO, Wikidata); incremental search
- Candidate datasets (licences to verify first): World Bank WDI indicators (series), USGS earthquakes (events, pipeline snapshot), geoBoundaries Admin-1 (partitioned per country)
- Scheduled data refresh as a CI job that opens a pull request (not a direct push)
- Open terrain and higher-resolution open imagery evaluation (static or browser-fetched)

### Optional, not required: backend
- FastAPI `ApiDataClient` serving the same schemas; PostGIS only if a query cannot be precomputed
- Tile proxy and cache for remote imagery
- Would need a hosting decision (and approval if paid) before any work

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
- Move entities out of the reactive store into an entity registry (ARCHITECTURE.md §8.6)
- Code-split Cesium (initial JS bundle is ~4.6 MB, ~1.25 MB gzip)
- Accessibility pass (keyboard globe navigation, screen-reader summaries of selection)
- ESLint/Ruff configuration
- Project licence choice (deferred by the owner, 2026-12-08)
