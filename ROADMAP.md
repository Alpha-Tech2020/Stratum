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

## Phase 2: Global Data Intelligence ✅ (2026-12-09, PR #2)
Static-first (ADR-018); design in ARCHITECTURE.md §8, ADR-019 to ADR-024.
- [x] Provider adapters (World Bank, USGS), hash-pinned responses with explicit `--update-pins`, identifier crosswalk with overrides and recorded unmatched codes
- [x] Variable register (`data/registry/variables.json`) and columnar series partitions; event partitions by decade; integrity check covers both
- [x] World Bank WDI: 12 indicators, 1990–2025, 85,134 observations for 215 economies; licence verified (CC BY 4.0)
- [x] Choropleth by recolouring country geometry; linear/log scales fixed across years; opacity; legend with unit, data class, source, coverage; tooltips; explicit no-data
- [x] Shared temporal cursor (annual) across globe, legend, timeline, profile and comparison; previous/next observation; playback 0.5×–4×
- [x] Country profiles (Overview, Economy, Demographics, Environment, Trends, Sources) with labelled calculated metrics
- [x] Comparison of 2–4 countries: values, differences (pp for rates), multi-series and indexed charts, coverage notes, globe outlines
- [x] USGS earthquakes: cached M6+ snapshot (5,540 events) and live M4.5+ 30-day feed; magnitude and time filters; event inspector; live/cached/unavailable states
- [x] Searchable catalogue: definitions, units, coverage, sources, licences, freshness, limitations
- [x] Lazy loading: no historical data at startup (tested)
- Tests: pytest 76, vitest 65, Playwright 27 (desktop 17, iPad portrait 5, iPad landscape 5); CI green on PR #2

**Open items:**
- USGS licence page unverified (automated access refused); kept `unverified` by the owner's decision pending manual verification.
- [x] Owner's device acceptance test on the iPad Air M3 (PR #2 preview, reported 2026-12-09): 14 checks passed, including the WDI layer, indexed comparison, live earthquakes and both orientations (DEPLOYMENT.md)
- Scheduled data refresh deferred (owner's decision, 2026-12-09).
- Owner-approved: the replacement CO2 series `EN.GHG.CO2.MT.CE.AR5` with its methodological disclosure; the CHI and GIB exclusions; the four-minute limit on the portrait touch test (all assertions kept).
- Candidates not started: geoBoundaries Admin-1, open terrain, higher-resolution imagery.

### Optional, not required: backend
- FastAPI `ApiDataClient` serving the same schemas; PostGIS only if a query cannot be precomputed
- Tile proxy and cache for remote imagery
- Would need a hosting decision (and approval if paid) before any work

## Phase 3: Geopolitical Intelligence ✅ (2026-12-09, PR #3)
Design in ARCHITECTURE.md §9, ADR-025 to ADR-033.
- [x] Entity registry with crosswalks (FIPS 10-4, Gleditsch–Ward, CAMEO, Correlates of War); ambiguous and unmatched codes recorded, never guessed
- [x] Intelligence event schema (`intel-event/1.0`) with evidence and revision status, explicit time and location precision; columnar partitions
- [x] UCDP GED 26.1 (2024–2025, 55,836 events), UCDP Candidate 2026 (19,027, preliminary), GDELT 2.0 seven-day snapshot (2,652 reported events)
- [x] UCDP monthly counts 1989–2025; UNGA voting agreement (sessions 70–79); Wikidata memberships of 19 organisations
- [x] Ports (Natural Earth, 1,081) and oil chokepoints (EIA, 8, estimated volumes)
- [x] Event window (day/week/month/year, latest, playback) independent of the annual cursor; lazy windowed partitions
- [x] Event globe layer: categories, clusters, area rings, country-level counts (never points)
- [x] Intelligence panel: datasets, filters with counts, virtualised feed; event inspector with sources, duplicates vs related records, limitations
- [x] Country Geopolitics tab; infrastructure inspector; Investigate workspace (counts over time, dataset records, WDI context)
- Tests: see the PR (pytest, vitest, Playwright desktop and both iPad projects)

**Open items:**
- Owner's device check of the Phase 3 checklist (DEPLOYMENT.md, items 13–20).
- UNGA absence handling unverified against raw votes (UNGA-DM unreachable from the build environment).
- GDELT is a snapshot; a scheduled refresh needs the owner's approval.
- Not started: disputed-boundary variants, regional aggregation.

## Phase 3.V: Visual identity, graphics and experience ✅ (2026-12-10, PR #4, merged 2026-12-12)
Design in DESIGN.md and ARCHITECTURE.md §10, ADR-034 to ADR-038.
- [x] Design tokens (colour, type, spacing, radii, elevation, motion, layers); Lucide icons; reduced-motion support
- [x] Visual modes (Cinematic, Analytical, Night) and graphics quality (Performance, Balanced, High), user-chosen and stored locally
- [x] Sun lighting with a stated scene time; optional NASA Black Marble 2016 night lights (not live)
- [x] Camera: adaptive duration, north-up, interruptible by any input, panel-aware framing, instant under reduced motion
- [x] Shell: nav rail with tooltips, compact sheets with detents, workspaces kept mounted, splash naming what loads
- [x] Search grouped by countries, chokepoints and ports; ports and chokepoints found without their layers (compact search metadata)
- [x] Event markers: evidence by shape, precision by fill, category by colour; legend; decluttered clusters
- [x] Phase 3 corrections 1–9 and defects D1–D4, each with a regression test
- Tests: see the PR

**Open items:**
- Owner's device check of the Phase 3.V items in DEPLOYMENT.md (iPad sheets, orientation change, standalone mode, Safari backdrop blur).
- NASA GIBS (Blue Marble and Black Marble) unreachable from the build environment; night lights unverified in a browser.
- Countries still live in the Zustand store (ADR-025 amendment); moving them into the registry is a Phase 4 prerequisite, recommended for Phase 3.1B.

## Spatial design transformation ✅ (2026-12-10, part of PR #4)
Design in DESIGN.md, ARCHITECTURE.md §11 and ADR-039.
- [x] Glass material, champagne accent and type scale as tokens, with opaque fallbacks
- [x] Top bar with workspace switcher; contextual tool rail; floating panels aligned to one top line
- [x] Layers panel with sections, friendly names, switches and details on demand
- [x] Country inspector: flag, headline figures with dates and classes, silhouette, facts, recent events
- [x] One bottom timeline for both clocks with Latest; map controls; immersive mode with optional rotation
- [x] Globe: no country labels, distance-aware borders, gold selection with halo
- [x] Compact sheets with peek, half and full detents, interactive drag and swipe to dismiss

**Open items:**
- Owner's device check of DEPLOYMENT.md items 30–35 (glass cost and look in Safari, sheets, map controls).
- WebKit was not available in the build environment; no Safari behaviour is claimed.

## Phase 3.V.2: Planetary rendering and visual craftsmanship ✅ (2026-12-10, part of PR #4)
Design in ADR-040, ARCHITECTURE.md §12, DESIGN.md and DATA_SOURCES.md.
- [x] Rendering audit (imagery, lighting, sky, atmosphere, quality); GIBS block traced to the build environment's network policy
- [x] Progressive imagery: bundled Natural Earth II → Blue Marble NG → Landsat WELD 2000 at regional zoom
- [x] Presentation key light with an explicit Solar-time option; sparse real starfield; no sun disc; thinner rim
- [x] Neutral night lights; optional zoom-aware country names; larger planetary framing
- [x] Perceptual choropleth ramps; neutral glass; timeline hidden without dated data; quieter status line
- [x] Markers: champagne selection halo, dark keyline under hollow (imprecise) markers
- [x] Final refinement (2026-12-11): ocean depth beneath Blue Marble NG's flat ocean fill; faint blue Night rim; text-on-imagery contrast; inspector never overlaps map controls; measured palette and translucent no-data

**Deferred (with reasons in ADR-040):** static cloud layer (no legitimate static composite in GIBS),
terrain (no ion; no free global terrain service verified), a land mask for Landsat WELD (its multi-date
water scenes show rectangular seams on shelf seas).

**Open items:** owner's device check of DEPLOYMENT.md items 36–45.

## Phase 3.1: Engineering baseline (before any Phase 4 work)
Stabilisation only: no new datasets, analytics or visual features. Earlier ADRs keep their
numbers; this programme adds ADR-041 and ADR-042.

### Phase 3.1A: Baseline recovery ✅ (PR #5, merged 2026-12-14)
Started because CI run #33 failed on `main` after PR #4 was merged: two browser tests failed,
and the failure left no artefacts. Run #32 had passed on an identical tree.
- [x] Feed and globe read the same records while partitions are still arriving (ADR-042); the intelligence test compares feed, globe and an independent count in one instant
- [x] Camera interruption tested by where the camera goes, for wheel and pointer input
- [x] Failed browser tests keep a screenshot, trace, browser log and application state; CI uploads results on every run (ADR-041)
- [x] Browser suite split over four CI machines, same browser and same tests (ADR-041)
- [x] CI green twice on the pull request; reviewed and merged by authorisation of the founder, who accepted ADR-041 and ADR-042
- [x] Post-merge CI run #36 green on `main`; production serves the same files as a local build of the merge commit
- [x] Founder acceptance testing on a MacBook: nine manual checks, all passed (reported 2026-12-14). The checks were not listed, and this is not an iPad or Safari result
- [ ] Branch protection on `main`: configuration approved by the founder, who enables it (steps in DEPLOYMENT.md)

### Phase 3.1B: Country entities into the shared registry ✅ (completed 2026-12-21)
- [x] Stages 0 to 4 (ADR-043), implemented at the founder's request of December 2026 to finish 3.1B before the Economic Engine; merged with PR #7 and in production since 2026-12-20
- [x] Stage 5, removing the store mirror: authorised by the founder on 2026-12-21 after the production verification; PR #9, merged as e47baf6, production verified (same build as the accepted preview; smoke test 8 of 8)
- [x] Outcome: `EntityRegistry` is the sole authoritative owner of entity records in the browser; the Zustand store holds none, and checks fail if any return (ADR-043)

### Tracks 3.1-W (WebKit compatibility) and 3.1-P (real-device performance)
- Separate from the entity migration; neither blocks the other. Not started

### Tracked technical debt (from Phase 3.1A and its post-merge verification; tracking approved by the founder 2026-12-14)
| ID | Item | Evidence | Closed when |
|---|---|---|---|
| TD-1 | Moderate-load failure of the "partitions still arriving" browser test | M1 Pro with 10 load processes: 9 of 10 passed; this test timed out after 105 s without a frame, before its click. Made lighter since, stress run not repeated | the same stress run passes, or the stall is explained |
| TD-2 | Safari and WebKit compatibility unverified | iPad projects are Chromium with touch emulation | track 3.1-W reports on WebKit and on a device |
| TD-3 | Shader compilation hitch when event markers first appear | about 0.6 s once on an M1 Pro with Metal; 2 to 3 s in software rendering | track 3.1-P has measured an iPad and a decision is recorded |
| TD-4 | Unexplained duration of the iPad-landscape indicator, profile and comparison test | 3.6 min once locally against a 4 min limit; 0.7 min in another local run; 1.4 to 2.6 min in CI | the cause is known, or ten CI runs stay under 3 min |
| TD-5 | `IntelEventStore.ensure` called again for a window that is already loading resolves at once, though its comment says it waits | probe on PR #5 and on the version before it: same behaviour. No visible effect found: the layer keeps reporting "loading" and redraws as records arrive | a repeated call waits for the load in progress, with a test, or the comment states the real behaviour |
| TD-6 | Event markers are tinted by the country colour layer when both are shown | same view before and after PR #5 is identical, so it is older. Marker colour carries the category, so the tint weakens it | the founder decides whether markers must draw above the colour layer |
| TD-7 (closed 2026-12-20) | Four browser tests stalled in one full local run | 2026-12-20, M1 Pro: 70 passed, 5 failed (one outdated expectation, since corrected). The four others hit time limits or lost the browser session; a macOS Spotlight process was using a core late in the run. All five then passed twice each. Cause not established; closed by its criterion: the full suite passed in CI on PR #7, on c606d93 and ce17954. The local cause remains unexplained | a full CI run of this branch passes, or the stall is explained |

## Phase 4: Economic Engine and research
### Phase 4A: Economic Engine and research workspace ✅ (PR #7, merged 2026-12-20)
- [x] 24 World Bank indicators, WDI release 2026-12-16
- [x] Rankings, regional sums, shares, classed maps, study areas, map export (ADR-044)
- [x] Statistics and the research workspace: projects, saved maps, recorded results, report (ADR-045)
- [x] Templates: development and emissions, global economic power, globalisation and development. UK regional inequality is listed as unavailable until ONS data is integrated
- [x] Founder acceptance feedback: selecting a country frames it, deselecting returns to the planetary view (ADR-046)
- [x] CI green on the pull request (full suite, twice); founder acceptance approved; merged as fca9587
- [x] Post-merge CI on `main` (run 50693639744) green
- [x] Production serves the same build as the reviewed preview, with identical data files and no test hooks
- [x] Production smoke test through the interface (2026-12-20), 8 of 8 passed: loading, country framing (search and globe click), rankings against the data file, regions, quantile classes, map export, research statistics recomputed from the data, report, project import from the preview, catalogue, intelligence feed, geopolitics tab, port search; no console errors
- [x] Research projects: storage format version 1 unchanged since the first preview; a project exported from the preview imports into production intact. Projects are kept per web address, so moving them between preview, localhost and production needs export and import

### Phase 4B: UK Spatial Intelligence (direction approved in principle; M0 report in review)
- [x] Architecture proposal, revision 1 (PR #10); direction approved in principle by the founder, 2026-12-21
- [x] M0 verification: sources, licences, attribution, coverage, boundary vintages, nesting and geometry formats measured on real data. Report: docs/proposals/phase-4b-m0-report.md; architecture revision 2 adds explicit geographical scope, vintage-checked identity, research guards and performance acceptance criteria
- [ ] M1 scheme, identity and registers (waits for the founder's approval of the M0 report)
- [ ] M2 navigation and scope · M3 neighbourhood geometry (England and Wales) · M4 data (England and Wales) · M5 research integration · M6 Scotland and Northern Ireland

### Later in Phase 4
- UK regional accounts (ONS) with subnational boundaries, which enables the fourth template; HDI (UNDP) after a licence check
- Dataset import (CSV, GeoJSON) with declared source, unit and licence, kept apart from verified data
- Panel methods (several years at once) and population-weighted statistics; then spatial autocorrelation
- Proportional symbols for totals, which a filled map shows badly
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
- Sub-annual time series: generalise the year cursor to periods (ADR-019)
- Code-split Cesium (initial JS bundle is ~4.6 MB, ~1.25 MB gzip)
- Accessibility pass (keyboard globe navigation, screen-reader summaries of selection)
- ESLint/Ruff configuration
- Project licence choice (deferred by the owner, 2026-12-08)
