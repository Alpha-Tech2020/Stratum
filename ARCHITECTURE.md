# STRATUM architecture

Status: Phases 1, 1.1, 2 and 3 (geopolitical intelligence, §9) implemented. Sections marked
*(planned)* or *(proposed)* describe intended structure, not code that exists yet.

The platform is **static-first** (ADR-018): everything the browser shows comes from
validated files built by the pipelines and served as static assets. A backend is an
optional future accelerator, never a requirement.

## 1. System overview

```
                ┌──────────────────────────── apps/web (browser) ────────────────────────────┐
                │ React UI (rail, panels, inspector, search, status, timeline)               │
                │        │ Zustand store (layer state, selection, camera, entities)          │
                │        ▼                                                                   │
                │ GlobeEngine ── LayerManager (lazy) ── Raster / EntityPolygon renderers     │
                │        │            ▲                                                      │
                │     CesiumJS        │ DataClient (StaticDataClient now, ApiDataClient next)│
                └─────────────────────┼──────────────────────────────────────────────────────┘
                                      │ validated JSON (Ajv, /schema)
        ┌─────────────────────────────┴──────────────────────────────┐
        │ data/catalog + data/registry + data/processed (static)     │◄── stratum-data build
        └─────────────────────────────┬──────────────────────────────┘        (pipelines)
                                      │ same files, validated (jsonschema)
             services/api (FastAPI, optional, not deployed): /health, /v1/catalog, /v1/registry
```

The six engines (World, Geopolitical, Economic, Environmental, Scenario Simulation, AI
Analytical) are planned as modules that share one data model and one globe workspace,
not as separate pages. Phase 1 builds the World Engine foundation everything else plugs
into.

## 2. Data model (`/schema`)

The JSON Schemas (draft 2020-12) are the single source of truth. Python validates them
with `jsonschema` and the browser with Ajv, so both sides agree on the contract.

| Record | Schema | Purpose |
|---|---|---|
| Entity | `entity.schema.json` | A geographic thing with identity: country, region, city, port, cable, maritime zone… |
| Observation | `observation.schema.json` | A value of a variable for an entity at a time (instant or period), with data class and source |
| Event | `event.schema.json` | A dated occurrence, linked to entities and/or a location |
| Relationship | `relationship.schema.json` | A typed edge between entities, optionally time-bounded and weighted (trade, borders, membership) |
| Simulation output | `simulation-output.schema.json` | One scenario run: model and version, explicit assumptions, inputs; observations forced to `simulated` |
| Layer manifest | `layer-manifest.schema.json` | How a dataset is represented, encoded, accessed, licensed and dated |
| Registers | `sources.schema.json`, `licenses.schema.json` | Provenance and licence terms, including verification status |

**Data classes:** `observed` (measured), `estimated` (modelled or estimated by the
source), `reference` (curated reference geography), `simulated` (STRATUM scenario
output). Every layer and observation declares one, and the UI shows it as a tag.

**Entity identity:** each entity ID is `<kind>:<authority>:<code>`, e.g. `adm0:ne:FRA`,
`adm0:ne:KOS`, and later `locality:wd:Q90` or `maritime_zone:mr:8444`. External codes
(ISO 3166-1, Wikidata, Natural Earth) live in `identifiers`, and political status in
`status`. This handles entities without ISO codes (Kosovo, Somaliland, Siachen) and
non-administrative kinds. See ADR-004.

**Time:** layers declare a `temporal` extent (`static | snapshot | period | series`),
and observations carry a `time` instant or period with precision. Entities have
optional `valid_from`/`valid_to` for boundary history. Three dates are kept apart
(ADR-013):

| Date | Where | Meaning |
|---|---|---|
| Observation time | `observation.time` | When the value applies (e.g. reference year 2019) |
| Publication date | `manifest.provenance.source_published` | Release date of the upstream dataset version |
| Retrieval time | `manifest.provenance.retrieved_at`, `inputs[].retrieved_at` | When the pipeline fetched the input (ingestion metadata) |

Bundled canonical records never carry ingestion timestamps, so re-ingesting identical
upstream bytes reproduces every artefact byte for byte.

## 3. Data pipeline (`pipelines/`, `packages/stratum-core`)

```
fetch_to_cache(url, pinned sha256) → data/raw/<src>/<ver>/ (+ .meta.json: url, retrieved_at, sha256)
      → transform (validate every entity/observation) → data/processed/<layer>/
      → manifest (provenance: inputs + artefact hashes) → catalog/index.json
```

- Pipelines are plain Python functions registered in `stratum_pipelines.cli`. Their
  `transform` step is a pure function of the raw input (no clock, no environment).
- Raw inputs are hash-pinned. A changed upstream file fails the build rather than
  silently changing data.
- `stratum-data validate [--data-root PATH]` runs `stratum_core.integrity.check_catalog`
  (ADR-014) and reports **every** problem: JSON Schema compliance (registers, index,
  manifests, every entity and observation), manifest integrity (naming, unique ids,
  register references, paths confined to the data root, encoding paths listed as
  artefacts), artefact byte sizes and SHA-256 hashes, entity references (observations,
  geometry features, `parent_ids`), duplicate identifiers (layers, sources, licences,
  entities, features, observations), required metadata (provenance for pipeline-built
  layers, licence evidence, attribution where a licence requires it, no ingestion
  timestamps in bundled records, `simulated` only in simulation layers) and index
  freshness. `stratum-data build` runs it after writing. Tests corrupt copies of the
  catalogue to prove each check fires.
- **Target architecture *(planned)*:** the same pipeline functions run server-side on a
  schedule (worker + cron), write to PostGIS and object storage, and the API serves
  them. Browser-side fetching of third-party data (`access.mode = remote_client`) is
  interim only and is flagged in the UI. See ADR-006.

## 4. Web client (`apps/web`)

- **GlobeEngine** (`src/globe/GlobeEngine.ts`) owns the Cesium `Viewer`, picking, hover,
  camera reporting and fly-to, and runs in `requestRenderMode` (renders only on change).
  React never holds Cesium objects.
- **Canvas input** (`src/globe/pointerInput.ts`) tracks the last pointer type and owns
  every DOM listener on the canvas, removing them all on destroy. Only a hover-capable
  pointer (mouse, pen) leaving the canvas clears hover and cursor state: browsers emit
  boundary events after a touch ends, which used to erase the tapped coordinates.
- **LayerManager** (`src/globe/layers/LayerManager.ts`, ADR-015) owns the layer lifecycle:

  ```
  idle ──show/request──► loading ──► ready | degraded
    ▲                      │  │
    └──── hide (abort) ────┘  └──► error ──show/Retry──► loading
    ▲
    └──── hide, if renderer.releaseWhenHidden (imagery) ── ready
  ```

  Only default-visible layers load at start. Loads are de-duplicated and cancellable
  (`AbortSignal` reaches `fetch` and geometry building). Imagery is destroyed when hidden;
  entity polygon layers stay built but hidden. A cancelled or failed load also releases
  the entities it contributed to the store.
- **Layer renderers** (`src/globe/layers/`) implement `LayerRenderer` (attach,
  visibility, opacity, destroy, status reporting). `registry.ts` maps
  representation/encoding to a renderer:
  - `RasterLayerRenderer`: TMS/XYZ imagery. It instruments tile requests to report
    `ready / degraded / error` honestly.
  - `EntityPolygonLayerRenderer`: batched `Primitive` fills plus a
    `GroundPolylinePrimitive` for borders. Per-instance colours drive hover and
    selection, and picks resolve to entity IDs.
  - *(planned)* point, line/network (arcs), time-series and vector-tile renderers
    implement the same interface.
- **State** is a Zustand store holding catalogue, per-layer UI state, entities,
  observations, hover/selection, cursor, camera height and API status. The engine
  subscribes to it and applies changes to renderers.
- **DataClient** is an interface. `StaticDataClient` reads the committed catalogue and
  honours an `AbortSignal`; an `ApiDataClient` could read the same contract from an
  optional API (§8.9).
- **Test hooks** (`src/testHooks.ts`, ADR-016): `window.__stratum` exists only in the dev
  server, unit tests and the e2e build; production builds are checked to exclude it.
- **UI:** a nav rail, a collapsible left panel (layers / analysis / catalogue / sources
  and licences), a right-hand panel that appears on selection (country profile,
  earthquake inspector or comparison workspace; a bottom sheet in compact layout), a
  legend and tooltip over the globe, a status bar (cursor, altitude, data status, API
  status, timeline toggle, attributions) and the timeline (§8.4).

## 5. API (`services/api`)

FastAPI exposes `/health` (including the full catalogue integrity check),
`/v1/catalog/layers`, `/v1/catalog/layers/{id}` and `/v1/registry/{sources,licenses}`. The
Vite dev and preview servers proxy `/api/*` to it. It is **optional and not deployed**:
the deployed app runs in static mode. The catalogue is loaded once per process (restart
to pick up rebuilt data). Any future endpoints must serve the same schemas as the static
files (§8.9).

## 6. Deployment

The frontend builds to static files (`apps/web/dist`): app bundle, Cesium runtime
assets, the validated `data/` catalogue, manifest and icons. Vercel serves them
(`vercel.json`). Without `VITE_STRATUM_API_URL` the client runs in static mode and never
contacts an API. Input handling distinguishes mouse from touch (ADR-012), and layout
switches to compact overlays on portrait tablets. Every `pnpm build` (including Vercel's)
ends with a check that the bundle contains no test hooks and that the static data is
present. The owner's acceptance test on a physical iPad Air M3 passed all seven reported
checks, including touch selection, coordinates after tapping and NASA Blue Marble
loading; what remains unconfirmed on device is listed in DEPLOYMENT.md.

## 7. Testing and CI

| Layer | Tool | What it covers |
|---|---|---|
| Catalogue integrity | `stratum-data validate` | Every check in §3, on the committed data |
| Python | pytest | ID rules, schemas, every integrity check against corrupted copies, pipeline transforms and reproducibility, CLI exit codes, API |
| Web unit | vitest (jsdom) | Data client (incl. abort), validation, search, formatting, camera maths, canvas input (touch vs mouse leave, listener removal), LayerManager lifecycle |
| Browser | Playwright | Desktop (mouse), emulated iPad portrait/landscape (touch), layer lifecycle |
| Build | `scripts/check-production-build.mjs` | No test hooks in production bundles; static data present |

Browser tests run Playwright's default `chromium-headless-shell` with SwiftShader, both
locally and in CI (ADR-017), against the e2e build. They do **not** exercise WebKit;
Safari behaviour is confirmed only on devices. CI runs on pull requests, pushes to `main`
and manual dispatch.

CI has three kinds of job (ADR-041): `verify` (data, pytest, vitest, production build),
four `e2e` shards with one worker each, and `ci-ok`, which fails unless all of them
succeeded, every shard reported, and every skipped test states its reason. There are no
retries. Every shard uploads `apps/web/test-results/` (`results.json`; on failure also a
screenshot, trace, browser log and application state, from `e2e/fixtures.ts`).

Software rendering can block the page's main thread for seconds, so a test must not infer
application behaviour from how soon a poll is answered. Read values that belong together in
one `page.evaluate`, and record short-lived events inside the page.

## 8. Phase 2 architecture *(implemented, 2026-12-08)*

Phase 2 (Global Data Intelligence) runs entirely from validated static files (ADR-018).
ADR-019 records the design as accepted and lists where it departs from the earlier
proposal; ADR-020 to ADR-024 cover the decisions made while building it.

### 8.1 Provider adapters, pins and reproducible builds
- **Adapters** (`pipelines/src/stratum_pipelines/providers/`) hold everything specific
  to a remote API: URL builders and parsers for World Bank WDI (`world_bank.py`) and the
  USGS FDSN event service (`usgs.py`). Dataset modules (`world_bank_wdi.py`,
  `usgs_earthquakes.py`) call them, then `transform` (pure) and `build` (writes).
- **Pinned downloads** (`pins.py`, ADR-020): every URL a pipeline fetches has a SHA-256
  in `pipelines/src/stratum_pipelines/pins/<provider>.json`. A changed response fails
  the build with `PinMismatch`; `stratum-data build --update-pins` refreshes pins
  deliberately, and the diff shows which responses changed. Builds from the cache are
  byte-reproducible.
- **Entity matching** (`crosswalk.py`): external codes are joined to entity ids through
  the identifiers of an existing entity layer (WDI ISO3 → `adm0:ne:*`). Ambiguous codes
  fail the build; overrides (e.g. `XKX` → `adm0:ne:KOS`) must point at existing
  entities; aggregates are excluded; unmatched codes are written to
  `manifest.provenance.entity_matching` with a reason, never dropped silently.
- **Missing data and duplicates** (`series.py`): source nulls stay `null`; entities with
  no observation are omitted; identical duplicate rows collapse; conflicting duplicates
  fail the build (`ConflictingDuplicate`).
- **Timestamps:** observation time lives in each record (`times`, event `time`);
  publication (`provenance.source_published`, e.g. WDI release date) and retrieval
  (`provenance.retrieved_at`) live only in the manifest (ADR-013).

### 8.2 Variable register and series files
- `data/registry/variables.json` (`schema/variables.schema.json`, ADR-024) defines each
  indicator once: label, display unit and source unit, topic, source code and URL,
  licence, data class with rationale, definition, methodology and limitations (taken
  from WDI metadata), display (`palette`, allowed `scales`, `default_scale`, optional
  `domain`/`center`) and comparison rules (`difference`: absolute and percent, or
  percentage points; `indexable`).
- **Series files** (`schema/series.schema.json`, encoding `stratum-series`): one per
  variable, `{ times: ["1990", …], values: { entity_id: [number | null, …] } }`.
  `null` is "no observation" and is never filled or interpolated. The integrity check
  verifies them against the register, the manifest's partition listing (hashes, counts,
  extents) and the entity layer, and expands them to `observation` records to validate.
- Data classes per indicator follow WDI's own description: national-accounts and price
  series are `observed`; modelled ILO unemployment, UN population estimates and
  derived densities, urbanisation and EDGAR emissions are `estimated`.

### 8.3 Partitioning and lazy delivery
- Manifests list partitions in `encoding.partitions` (key, path, role, variable or time
  range, record and entity counts, first/last observation); each partition's SHA-256 is
  in the manifest's artefact hashes. There is no separate partition index file.
- WDI: one partition per indicator (~40–140 kB each, ~1.2 MB for all 12). USGS
  snapshot: one partition per decade. Nothing historical loads at startup (an e2e test
  enforces this). The choropleth loads only the selected indicator; a country profile
  or comparison loads the 12 indicators; the earthquake layer loads only the decades in
  the time window.
- `SeriesStore` (`apps/web/src/data/seriesStore.ts`) caches loaded series outside React
  state, de-duplicates concurrent loads, and bumps a `seriesVersion` counter in the
  store so components re-render.

### 8.4 Shared temporal cursor
- **State:** `time = { year: number | null, playing, speed }`. Annual data only, so the
  cursor is a whole year; `null` until a temporal layer needs one, when it becomes the
  selected indicator's latest well-covered year (≥ 60 % of countries).
- **Sources:** the visible indicator (its observation years) and visible bundled event
  layers (their period). The timeline steps through the union of those years: previous
  and next observation, a scrubber of discrete year ticks, and playback at 0.5×–4×
  (one year per step). The UI says it is annual; nothing is shown as continuous.
- **Resolution:** the globe and legend show exact-year values only. The profile shows
  the exact-year value, or, if there is none, the latest earlier observation labelled
  with its own year. The comparison table uses exact-year values only. There is no
  interpolation and no unlabelled carry-forward.
- The legend, timeline, profile charts and comparison charts all read and set the same
  cursor; clicking or tapping a chart moves it.
- The live USGS feed has a rolling 30-day window and ignores the annual cursor; it says
  so in the timeline and the analysis panel.

### 8.5 Choropleth
- `ChoroplethLayerRenderer` (format `stratum-series`) references the country layer via
  `encoding.geometry_layer` and never builds geometry. It asks the polygon renderer to
  apply a `ThematicFill` (per-instance colour attribute updates on the existing batched
  primitive, ADR-021); changing year, indicator, scale or opacity only rewrites ~242
  colours. Hover, selection and comparison move to the border primitive.
- **Scale** (`analysis/scale.ts`): fixed across all years so colours mean the same thing
  in every year. Domain = 2nd–98th percentile of all observations (or the register's
  fixed domain for shares, 0–100 %); the legend marks clamped ends (≤/≥). Linear or log
  (log only for strictly positive quantities). Continuous ramps validated for colour
  vision deficiency on the dark surface: sequential orange (blue would read as ocean,
  ADR-022) and a diverging purple–grey–orange for growth and inflation centred on 0.
- **No data** is a very faint neutral fill plus a legend swatch, distinct from any value.
- **Legend:** indicator, data class, unit, source, year stepper, ramp with ticks,
  coverage ("186/213 countries"), the selected country's value and the scale switch.
  The tooltip shows the hovered country's exact-year value or "no observation".

### 8.6 Country profile and comparison
- **Profile** (`ui/CountryProfile.tsx`): tabs for Overview (key indicators, identity,
  classification, Natural Earth attributes), Economy, Demographics, Environment, Trends
  and Sources. Each indicator block shows the value, its year, unit, data class,
  coverage (observations, span, gaps) and a sparkline. Calculated metrics are tagged
  "Calc." / "Calculated": change since the previous observation (percentage points for
  rates), CAGR between first and last observation (levels only) and CO2e per person
  (same-year pair only). Trends draws the full series with the cursor and gap breaks.
- **Comparison** (`ui/CompareWorkspace.tsx`): 2–4 countries, each with a stable colour
  slot (colour follows the country, ADR-023) used in charts and as its globe outline.
  Values at the cursor year (or, labelled, the latest common year) with differences
  against the first country; percent differences only where meaningful
  (`analysis/compare.ts`). Indexed mode (base = 100) only for indexable level
  variables, with the base year chosen from the years all countries have. A coverage
  note lists common years and countries with no data. A matrix shows every indicator;
  values from an earlier year are greyed and carry their year.
- **Charts** (`ui/charts/LineChart.tsx`): SVG at the container's pixel width, one y-axis,
  lines broken at missing years (single observations drawn as points), pointer/touch
  readout, tap to set the cursor.

### 8.7 Point events
- `EventPointLayerRenderer` uses one `PointPrimitiveCollection` per layer. Size follows
  magnitude (4–22 px), colour follows the USGS depth class (< 70, 70–300, > 300 km).
  Magnitude and time filters toggle `show` per point; points are added only when a
  decade partition loads. Picks resolve to event ids, and events win over countries.
- **Cached snapshot** (`usgs-earthquakes-m6`, M ≥ 6.0 since 1990, bundled) and **live
  feed** (`usgs-earthquakes-live`, M ≥ 4.5 past 30 days, browser fetch from the CORS-open
  USGS summary feed, interim under ADR-006). Each layer reports its mode, counts and
  freshness; an unreachable feed shows **Unavailable** with the reason and a retry
  (ADR-023). Feed features are validated against `event.schema.json` after conversion;
  invalid ones are counted and skipped.
- Event-to-country links are computed in the pipeline (Shapely STRtree point-in-polygon)
  and stored in `entity_ids`.

### 8.8 Catalogue
The catalogue panel searches indicators and layers by name, code, source, topic and
definition. Each entry shows the definition, units, methodology, limitations, coverage
(years, countries, observations), source organisation, licence and its verification
status, freshness (release and retrieval dates) and current availability ("Show on
globe").

### 8.9 Not done in Phase 2 (deliberately)
- Entities stayed in the reactive store (changed by ADR-043, section 13.1).
- No scheduled data refresh: a refresh workflow needs the owner's approval. Refreshing is
  `pnpm data:build` with `--update-pins` and a reviewed pull request.
- No backend. `DataClient` remains the seam for an optional `ApiDataClient`.

## 9. Phase 3 architecture *(implemented, 2026-12-09)*

Geopolitical intelligence on the same static-first pipeline (ADR-025 to ADR-033). No new
globe engine, no backend, no live third-party calls from the browser.

### 9.1 Records and formats
- **Intelligence events** (`intel-event/1.0`, ADR-026): one shape for UCDP GED (documented),
  UCDP Candidate (preliminary) and GDELT (reported). Occurrence, publication, first-seen
  and provider-update times are separate; location precision is explicit; there is no
  confidence or severity field.
- **Columnar partitions** (`columnar/1`): constants, per-field columns and dictionaries.
  `packages/stratum-core/columnar.py` encodes (asserting a lossless round trip) and
  `apps/web/src/data/columnar.ts` expands; both sides validate every record.
- **Relationships** carry their methodology in the manifest (`relationship_types`:
  definition, method, denominator, missing-value rule, what not to read into it;
  ADR-029): UNGA voting agreement (per-country partitions) and IGO memberships.
- **Event counts** (`stratum-event-counts`): UCDP records per month × type × country,
  1989–2025, a few hundred KB instead of every record.
- **Entity registry** (ADR-025): actors, organisations and places plus crosswalks
  (FIPS 10-4, Gleditsch–Ward, CAMEO country, Correlates of War) with mapped, ambiguous
  and unmatched codes.

### 9.2 Pipelines
`ucdp_ged.py`, `gdelt_events.py`, `un_voting.py`, `entity_registry.py`,
`infrastructure.py` with providers in `providers/` (UCDP, GDELT, Wikidata). Every response
is hash-pinned. Validation was made fast enough to check every record on every build
(ADR-030: `$ref`s inlined, flat schemas validated per distinct value).

### 9.3 Browser
```
 IntelEventStore (windowed partitions, abort, LRU) ──┐      EntityRegistry (lazy, crosswalks)
                                                     ▼                     │
 intelTime window / intelFilter (Zustand) ──► IntelEventLayerRenderer ◄────┘ names
            │                                (points, rings, clusters, country counts)
            ├──► Intelligence panel: datasets, window, filters, virtualised feed
            ├──► IntelInspector: precision, evidence, entities, sources, duplicates vs related
            ├──► CountryProfile ▸ Geopolitics: counts, records, memberships, voting, ports
            └──► Investigate: comparison set × counts over time, dataset records, WDI context
```
- **Event window** (`intel/time.ts`, ADR-031): `[from, to)` UTC at day/week/month/year,
  latest mode, playback; independent of the annual `time.year` cursor.
- **Store outside React** (`intel/eventStore.ts`): `ensure(manifest, window)` loads the
  partitions that overlap the window, aborts stale ones, retries failed ones and keeps
  four extra partitions per dataset. React re-renders through `intelVersion`. Every change
  in what the store would return is announced at once, partition by partition (ADR-042), so
  the feed and the globe never show different records.
- **Renderer** (`globe/layers/IntelEventLayerRenderer.ts`, ADR-032): point and label
  collections, redrawn only when data, window, filter, selection, cluster cell or
  opacity change; `releaseWhenHidden`; abort-aware `attach`; idempotent `destroy`.
  `InfrastructurePointLayerRenderer` draws ports and chokepoints as uniform marks.
- **Picking order:** intelligence and seismic events, then point entities by z-index,
  then country polygons.
- **Reference loaders** (`intel/reference.ts`, ADR-033): cached, lazy, retryable.

### 9.4 Not done in Phase 3 (deliberately)
- No live event feed: GDELT is a pinned seven-day snapshot; refreshing is a pipeline
  run with `--update-pins` and a reviewed pull request.
- No cross-dataset merging of events (a GDELT report and a UCDP event about the same
  incident stay two records), and no generated summaries.
- No disputed-boundary variants, maritime zones or trade networks (later phases or backlog).
- Country entities stayed in the Zustand store (changed by ADR-043, section 13.1).

## 10. Phase 3.V: visual identity and experience *(implemented, 2026-12-10)*
See DESIGN.md for the design language and ADR-034 to ADR-038 for the decisions.

### 10.1 Presentation pipeline
`design/preferences.ts` stores the visual mode, graphics quality and motion preference
(localStorage `stratum.display.v1`); the store exposes them and `GlobeEngine` subscribes.
`applyPresentation()` reads `MODES[mode]` and `QUALITY[quality]` from
`globe/presentation.ts` and sets imagery grading (`RasterLayerRenderer.setGrade`),
lighting and fade distances, atmosphere, fog, sky box, sun, resolution scale, FXAA/MSAA
and screen-space error, then restyles polygon layers (`EntityPolygonLayerRenderer.setStyle`:
borders; country labels were removed in ADR-039). Layer visibility, selection and both time
cursors are not touched. The night-lights layer (`NIGHT_LAYER`) is a normal raster layer
whose visibility the mode sets.

### 10.2 Camera
`globe/camera.ts` is pure where it can be: `insetBBox`, `offsetCentre` and
`adaptiveDuration` are unit-tested. `GlobeEngine.flight()` tags each flight with a
sequence number so only the latest flight's completion clears `cameraFlying`;
`onUserInput` (pointerdown, wheel, touchstart on the canvas) cancels a running flight and
marks the view as user-owned, after which inset changes no longer re-frame it.
`ui/useGlobeInsets.ts` measures floating UI with ResizeObserver/MutationObserver and calls
`setInsets`.

### 10.3 Shell
*Superseded in part by §11.* `App.tsx` renders the stage (globe) full-bleed and floats
the top bar, rail, workspace host (`aside.left`), inspector host (`.insp-host`), legends,
map controls, timeline, splash and footer over it.
`usePresence` keeps a panel mounted while it animates out. Workspaces with working state
stay mounted while hidden. In compact layouts both hosts become bottom sheets with
`data-detent` half/full and a `SheetGrabber`.

### 10.4 Event markers
`IntelEventLayerRenderer` draws everything with one `BillboardCollection`; images come from
`layers/markerImages.ts` (canvas, cached, drawn at 2×) using the shapes in
`intel/markers.ts`. Clusters are decluttered after gridding; the selected event is drawn
outside clusters.

### 10.5 Search
`SearchBox` merges the country index with `search/assetIndex.ts`, which loads
each manifest's `encoding.search_path` once on first focus.


## 11. Spatial design language *(implemented, 2026-12-10)*
See DESIGN.md and ADR-039.
- **Store.** `workspace` (`explore | intel | analysis | investigate`) is derived from and
  kept in step with `leftPanel` (`setWorkspace`, `setLeftPanel`); `immersive`,
  `autoRotate` and `cameraHeading` are presentation state. `quality` is mirrored to
  `<html data-quality>` so CSS can drop backdrop blur in Performance mode.
- **Components.** `ui/TopBar.tsx` (wordmark, `WorkspaceSwitcher` with a measured sliding
  capsule, search, Display), `ui/NavRail.tsx` (contextual tools), `ui/MapControls.tsx`
  (compass from `cameraHeading`, `GlobeEngine.zoomBy`, `resetNorth`, `home`, immersive and
  rotation toggles), `ui/Timeline.tsx` (annual and event modes; tick labels thinned to
  the measured axis width), `ui/InspectorParts.tsx` (flag, headline figures, silhouette,
  facts, recent events), `ui/layerCopy.ts` (friendly names, subtitles, icons, sections).
- **Engine.** `EntityPolygonLayerRenderer` keeps outer rings per entity
  (`outline(id)`, used for the silhouette), draws the selection halo as a wider ground
  polyline, and scales border opacity by camera height (`setCameraHeight`, called when
  the camera settles). Rotation is a `requestAnimationFrame` loop that any user input or
  leaving immersive mode stops.
- **Insets.** `useGlobeInsets` measures the top bar, timeline, rail and panels (sheets in
  compact layout) and ignores hidden, exiting and immersive-hidden surfaces.

## 12. Planetary rendering *(implemented, 2026-12-10)*
See ADR-040, DESIGN.md (Globe) and DATA_SOURCES.md (Imagery stack).
- **Imagery stack.** Five raster manifests, ordered by `display.z_index`:
  - z0 `natural-earth-ii`, bundled;
  - z1 `nasa-blue-marble-bathymetry`, GIBS shaded bathymetry (ocean depth), graded with
    the mode's `ocean` grade (`OCEAN_LAYER` in GlobeEngine) instead of `imagery`;
  - z2 `nasa-blue-marble`, GIBS Blue Marble NG, its flat deep-ocean fill keyed transparent
    so z1 shows only there;
  - z3 `landsat-weld-2000`, GIBS Landsat WELD;
  - z4 `nasa-black-marble`, night lights.

  `encoding.imagery` (schema) carries `min_display_level` and `no_data_color`/`tolerance`.
  `rasterLayerOptions()` maps them to Cesium's `minimumTerrainLevel` and `colorToAlpha`,
  so a regional layer requests no tiles until the camera is close and leaves ocean to the
  layer below. A regional layer reports *ready* when attached; tile failures still
  report degraded or error.
- **Lighting.** `GlobeEngine` holds two lights:
  - a `SunLight` at `sunTime`, used for Sunlight "solar";
  - a camera-following `DirectionalLight`, used for "presentation". `preRender`
    re-aims it each rendered frame from `presentationLightDirection()`.

  `applyPresentation()` selects `scene.light` and sets
  `dynamicAtmosphereLightingFromSun` to match. No `Sun` primitive is created.
- **Sky.** `SkyBox` faces from `public/sky/` (`scripts/derive-starfield.py`);
  `skyAtmosphere.atmosphereLightIntensity` comes from the mode table.
- **Preferences.** `DisplayPrefs` gains `sunlight` and `countryLabels`, persisted with
  the others and validated on load. Changing either re-runs `applyPresentation()` only.
- **Country names.** `EntityPolygonLayerRenderer.setLabels(on)` builds a
  `LabelCollection` on first use, from label points kept at attach time. Size tiers come
  from `labelTier()`, and labels are released in `destroy()`.
- **Quality.** `QualityStyle.tileCacheSize` bounds `globe.tileCacheSize` (60/100/160).
- **Timeline.** `ui/Timeline.tsx` renders `hidden` when nothing is dated; CSS sets
  `--timeline-h: 0` through `.app:has(.timeline[hidden])`, so the dock, legends and map
  controls close the gap.

## 13. Phase 4, first part: economic analysis and research *(implemented, 2026-12-20)*
Decisions: ADR-043 to ADR-045.

### 13.1 Entity ownership
`intel/registry.ts` owns all entity records. Layers call `contribute(layerId, records)` and
`withdraw(layerId)`; `data/runtime.ts` exposes the hooks. The store holds no entity records,
only `registryVersion`, raised once per registry change (stage 5, 2026-12-21).

### 13.2 Calculation (no React, no Cesium)
| Module | Does |
|---|---|
| `analysis/statistics.ts` | pairing by year, summary, histogram, outliers, Pearson, Spearman, linear regression |
| `analysis/economy.ts` | rankings, regional sums, shares of the observed total |
| `analysis/classify.ts`, `analysis/scale.ts` | class limits and colours |
| `research/analysis.ts` | one association or change study as a pure function; panel, saved result and report share its wording |

### 13.3 Research workspace
`ui/research/` is loaded when first opened (about 15 kB gzip). `research/store.ts` persists
projects, `research/templates.ts` and `themes.json` configure the starting points, and
`research/report.ts` writes the Markdown report. An investigation moves through Design,
Analysis, Maps and Write-up.

### 13.4 Map export
`ui/mapExport.ts` asks `GlobeEngine.capture()` for a frame and draws the header, legend and
source block around it on a canvas. A saved map is restored first; the export waits for its
data, its layer and the camera, and up to about 10 s for imagery.

### 13.5 Camera follows the selection (ADR-046)
`selectionIntent` in `globe/camera.ts` decides; `GlobeEngine` applies it from its store
subscription, framing with the insets measured by `ui/useGlobeInsets.ts`.

### 13.6 Not done (deliberately)
- No user dataset import: imported data would need its own provenance and licence path.
- No proportional symbols, spatial statistics, UK regional data or HDI.
- No new infrastructure or energy layers; ports and chokepoints (section 9) are unchanged.
- No historical boundaries: present-day boundaries are used for every year, and the legend
  and exported maps say so.
