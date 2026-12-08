# STRATUM architecture

Status: Phase 1 implemented. Sections marked *(planned)* describe intended structure,
not code that exists yet.

## 1. System overview

```
                ┌──────────────────────────── apps/web (browser) ────────────────────────────┐
                │ React UI (rail, panels, inspector, search, status, timeline)               │
                │        │ Zustand store (layer state, selection, camera, entities)          │
                │        ▼                                                                   │
                │ GlobeEngine ── LayerRenderer registry ── Raster / EntityPolygon renderers  │
                │        │            ▲                                                      │
                │     CesiumJS        │ DataClient (StaticDataClient now, ApiDataClient next)│
                └─────────────────────┼──────────────────────────────────────────────────────┘
                                      │ validated JSON (Ajv, /schema)
        ┌─────────────────────────────┴──────────────────────────────┐
        │ data/catalog + data/registry + data/processed (static)     │◄── stratum-data build
        └─────────────────────────────┬──────────────────────────────┘        (pipelines)
                                      │ same files, validated (jsonschema)
                         services/api (FastAPI): /health, /v1/catalog, /v1/registry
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
optional `valid_from`/`valid_to` for boundary history.

## 3. Data pipeline (`pipelines/`, `packages/stratum-core`)

```
fetch_to_cache(url, pinned sha256) → data/raw/<src>/<ver>/ (+ .meta.json: url, retrieved_at, sha256)
      → transform (validate every entity/observation) → data/processed/<layer>/
      → manifest (provenance: inputs + artefact hashes) → catalog/index.json
```

- Pipelines are plain Python functions registered in `stratum_pipelines.cli`.
- Raw inputs are hash-pinned. A changed upstream file fails the build rather than
  silently changing data.
- `stratum-data validate` checks schemas, register cross-references, artefact existence
  and index freshness. Tests also re-hash the committed artefacts.
- **Target architecture *(planned)*:** the same pipeline functions run server-side on a
  schedule (worker + cron), write to PostGIS and object storage, and the API serves
  them. Browser-side fetching of third-party data (`access.mode = remote_client`) is
  interim only and is flagged in the UI. See ADR-006.

## 4. Web client (`apps/web`)

- **GlobeEngine** (`src/globe/GlobeEngine.ts`) owns the Cesium `Viewer`, picking, hover,
  camera reporting and fly-to, and runs in `requestRenderMode` (renders only on change).
  React never holds Cesium objects.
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
- **DataClient** is an interface. `StaticDataClient` reads the committed catalogue; an
  `ApiDataClient` will read the same contract from the API.
- **UI:** a nav rail, a collapsible left panel (layers / sources & licences), a
  right-hand inspector that appears on selection, a status bar (cursor, altitude, data
  status, API status, timeline toggle, attributions) and a timeline drawer.

## 5. API (`services/api`)

FastAPI exposes `/health` (including a catalogue validation check), `/v1/catalog/layers`,
`/v1/catalog/layers/{id}` and `/v1/registry/{sources,licenses}`. The Vite dev and preview
servers proxy `/api/*` to it. *(Planned:)* entity, observation and relationship queries,
tile proxy and cache, and simulation job submission.

## 6. Deployment

The frontend builds to static files (`apps/web/dist`): app bundle, Cesium runtime
assets, the validated `data/` catalogue, manifest and icons. Vercel serves them
(`vercel.json`). Without `VITE_STRATUM_API_URL` the client runs in static mode and never
contacts an API. Input handling distinguishes mouse from touch (ADR-012), and layout
switches to compact overlays on portrait tablets. See DEPLOYMENT.md.

## 7. Planned infrastructure *(not implemented)*
- PostgreSQL 16 + PostGIS for entities, geometries (with validity periods),
  observations and relationships. Introduced when the first spatial or temporal queries
  are needed (ADR-008).
- Job runner for scheduled ingestion and long-running simulations, off the request path.
- Graph analysis with NetworkX for prototyping; rustworkx if graphs exceed ~10⁵ edges.
- Tile cache/proxy for remote imagery, so attribution and availability are controlled
  server-side.
