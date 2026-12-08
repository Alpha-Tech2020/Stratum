# STRATUM architecture

Status: Phase 1 and Phase 1.1 (foundation hardening) implemented. Sections marked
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
  optional API (§8.7).
- **Test hooks** (`src/testHooks.ts`, ADR-016): `window.__stratum` exists only in the dev
  server, unit tests and the e2e build; production builds are checked to exclude it.
- **UI:** a nav rail, a collapsible left panel (layers / sources & licences), a
  right-hand inspector that appears on selection, a status bar (cursor, altitude, data
  status, API status, timeline toggle, attributions) and a timeline drawer.

## 5. API (`services/api`)

FastAPI exposes `/health` (including the full catalogue integrity check),
`/v1/catalog/layers`, `/v1/catalog/layers/{id}` and `/v1/registry/{sources,licenses}`. The
Vite dev and preview servers proxy `/api/*` to it. It is **optional and not deployed**:
the deployed app runs in static mode. The catalogue is loaded once per process (restart
to pick up rebuilt data). Any future endpoints must serve the same schemas as the static
files (§8.7).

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

## 8. Phase 2 architecture *(proposed, not implemented)*

These designs prepare Phase 2 (Global Data Intelligence) within the static-first
constraint (ADR-018). They are recorded as ADR-019 (proposed) and will be confirmed or
amended against the Phase 2 specification. Nothing in this section exists in code yet.

### 8.1 Historical time-series observations
- **Canonical form stays the `observation` record** (entity, variable, time, value,
  data class, source). Pipelines, validation and any future API use it.
- **Variable register** `data/registry/variables.json` (new schema): id, label, unit,
  value type, description, source id, default data class, and methodology notes. Labels,
  units and methods then live in one place instead of being repeated in every record.
- **Delivery form: columnar series files**, one per variable (or per variable and time
  partition, §8.5), declared by a new encoding `stratum-series`:

  ```json
  { "variable": "wdi.NY.GDP.MKTP.CD", "unit": "current US$", "data_class": "observed",
    "times": ["2000", "2001", "…"], "precision": "year",
    "values": { "adm0:ne:FRA": [1.36e12, null, "…"] } }
  ```

  Missing values are `null`, never filled or interpolated. The integrity check expands
  series to observations to validate them, so the two forms cannot drift.
- **Revisions and vintages:** sources revise history. The manifest records the
  `source_version` and `source_published` of the vintage used; a new vintage is a new
  build, and the previous artefact hashes remain in git history. Values from different
  sources are never merged into one series.
- **Inspector:** groups observations by variable, shows the value resolved at the
  temporal cursor (§8.2) with its own date, data class and source, plus the full series
  on demand. A value from a different year than the cursor is labelled as such.

### 8.2 Shared temporal cursor
- **Store state:** `time = { mode: "latest" | "at", cursor: ISO date }`. `latest` (the
  default) shows each layer's most recent data, so the globe is never blank by default.
- **Resolution rule ("as of"):** for a cursor `t`, a series yields the observation whose
  period contains `t`. If none does, it yields the latest observation ending before `t`
  only within the layer's staleness limit (from `temporal.resolution`, e.g. one period),
  and the UI labels that value with its actual date. No interpolation, no silent
  carry-forward, no future values.
- **Precision-aware comparison:** a year-precision observation matches any cursor within
  that year.
- **Renderer contract:** temporal renderers implement `setTime(time)`; the engine
  forwards cursor changes (throttled to animation frames while scrubbing) and calls
  `scene.requestRender()`. Event layers filter to a window ending at the cursor.
- **Timeline UI:** the existing drawer becomes a scrubber bounded by the union of loaded
  layers' temporal extents, with keyboard and touch input (44 px targets).

### 8.3 Choropleth rendering
- A choropleth layer **references an existing geometry layer** (e.g.
  `encoding.geometry_layer: "ne-admin0-countries"`) instead of duplicating geometry, and
  loads only its series file.
- **Recolour, don't rebuild:** country fills are already per-instance colour attributes
  on one batched primitive, so a time or variable change only rewrites ~242 colour
  attributes. No geometry is rebuilt and no memory is allocated per frame.
- **Classification** is declared in the manifest (`display.classification`: method,
  breaks, palette) and computed by the pipeline over the whole series, so colours mean
  the same thing in every year. Palettes are colour-blind safe (sequential or diverging).
  "No data" is visually distinct from zero.
- **Highlight coexists with colour:** hover and selection move to the border primitive
  (outline weight and colour), so a selected country keeps its data colour.
- **Legend** shows the classes, unit, data class tag, source and resolved date, as the
  inspector does.

### 8.4 Point-event rendering
- **Batched primitives:** a `PointPrimitiveCollection` per layer (GPU-instanced, one
  draw call), not Cesium `Entity` objects, which cost far more memory per point. Picks
  resolve to event ids, as polygon picks resolve to entity ids.
- **Time filtering** toggles per-point `show` for the cursor window rather than
  rebuilding the collection. Collections are rebuilt only when a new time partition
  loads.
- **Scale:** symbol size and colour come from manifest-declared attributes (e.g.
  magnitude); sizes are in screen pixels with a cap, so dense regions stay legible.
  Clustering is added only if a layer exceeds ~10⁵ visible points (Cesium's clustering
  works only for `Entity` objects, so it would be a custom grid aggregation).
- **Event to entity links** (which country an event falls in) are computed in the
  pipeline with Shapely's STRtree and stored in `event.entity_ids`, not computed in the
  browser.
- **Live feeds without a backend:** a pipeline snapshot (bundled, reproducible) is the
  default. A browser-fetched live feed is allowed only as a flagged interim
  `remote_client` layer whose CORS and terms are verified first.

### 8.5 Dataset partitioning
- **Budget:** the default-visible set keeps today's startup cost. Each optional
  partition targets ≤ ~2 MB compressed for iPad memory and mobile networks.
- **Partition keys:** by variable (series), by time (e.g. events per month), by parent
  entity (e.g. Admin-1 per country, loaded on demand) and by level of detail (coarser
  geometry at global zoom).
- **Partition index:** a manifest declares `encoding.partitions` pointing to an index
  file that lists each partition's key, path, byte size, SHA-256 and extent (time range
  or bbox). The client fetches only partitions that intersect the view and cursor.
  `LayerManager` extends to partitions: de-duplicated, cancellable, released when out of
  view. The integrity check verifies every partition hash.
- **Repository and hosting limits:** processed data is committed (ADR-007). Before any
  dataset makes `data/processed` exceed tens of megabytes, review git size and Vercel's
  deployment limits (not yet checked against current plan terms). Vercel compresses
  JSON in transit; coordinates are rounded to 1e-4°, and quantised or TopoJSON geometry
  is an option if size demands it.

### 8.6 Efficient geographic entity lookup
- **Entity registry module** outside the reactive store: `Map<id, entity>`, per-kind
  indexes and an identifier crosswalk (`iso3166_1_alpha3`, `iso3166_1_alpha2`,
  `wikidata`, … → entity id). The store keeps only a version counter, so adding a layer
  no longer copies every map (it does today).
- **Pipelines join external datasets through the same crosswalk** (e.g. World Bank ISO3
  codes to `adm0:ne:*`). Ambiguous codes fail the build; unmatched codes are counted in
  the build report and manifest, never silently dropped. Aggregate codes (e.g. "World",
  income groups) are kept out of entity joins unless modelled as `grouping` entities.
- **Search index** built incrementally per layer; a prefix index once entities exceed
  ~10⁴ (Admin-1 for every country is ~4–5 × 10³).
- **Spatial lookup:** GPU picking for interaction; a client bbox grid index (or a small
  permissively licensed R-tree, if justified) for "entities in view"; point-in-polygon in
  pipelines only.

### 8.7 Static delivery with an optional backend
- `DataClient` is the seam. `StaticDataClient` serves everything from `/data`. A future
  `ApiDataClient` implements the same interface and schemas. It would be selected only
  when `VITE_STRATUM_API_URL` is set *and* `/health` is ok, falling back to static files
  for bundled layers.
- Layers with `access.mode = "api"` report **Unavailable: requires backend** in static
  mode instead of failing silently.
- **Refreshing data without a server:** a scheduled GitHub Actions workflow runs the
  pipelines, runs the integrity check and opens a **pull request** with the refreshed
  artefacts (never a direct push to `main`). Merging redeploys Vercel. GitHub Actions
  minutes are limited on private repositories, so schedules must be modest (check
  GitHub's current quota when the repository becomes private).
- If a backend is ever added (FastAPI, optionally PostGIS), it loads the same validated
  artefacts the pipelines produce; pipelines remain the single producer of data.
