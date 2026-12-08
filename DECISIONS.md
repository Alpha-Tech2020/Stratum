# Architectural decision record

Format: context → decision → consequences. Newest last. Dates are when the decision was made.

## ADR-001 CesiumJS as the sole planetary renderer (2026-12-08)
**Context.** The proposed stack paired CesiumJS with Deck.gl. Deck.gl has no maintained
CesiumJS integration: each library owns its own WebGL context and camera, and syncing
them is fragile. Deck.gl's globe work targets MapLibre instead.
**Decision.** CesiumJS (Apache-2.0) is the only globe renderer. Data layers use Cesium
primitives through STRATUM's own `LayerRenderer` abstraction. Deck.gl is deferred.
**Consequences.** One camera and one depth buffer, so picking and occlusion stay
consistent. High-volume layers will need custom primitive batching rather than
Deck.gl's GPU aggregation. This can be revisited for a 2D analytical view.

## ADR-002 Ion-free operation (2026-12-08)
**Context.** Cesium ion's free Community tier covers personal and non-commercial use;
commercial use needs a paid plan. Its default imagery and terrain come through ion.
**Decision.** No ion token or assets. The base surface is Natural Earth II tiles bundled
in the `cesium` package. Optional higher-resolution imagery is NASA GIBS Blue Marble.
Terrain is the WGS84 ellipsoid.
**Consequences.** No credentials and no usage costs. Imagery is coarse at regional
zoom (Natural Earth II stops at TMS level 2; Blue Marble at ~500 m) and there is no 3D
terrain. An open terrain source is a Phase 2 roadmap item.

## ADR-003 JSON Schema as the single data contract (2026-12-08)
**Decision.** `/schema/*.schema.json` (draft 2020-12) defines every record type. Python
(`jsonschema`) and TypeScript (Ajv) validate at runtime. TS types are hand-mirrored,
and tests guard drift by validating the committed data on both sides.
**Consequences.** Language-neutral and checkable in CI. The duplicated TS types must be
updated alongside schema changes (generation is a possible future step).

## ADR-004 Entity identifiers `<kind>:<authority>:<code>` (2026-12-08)
**Context.** ISO 3166 has no codes for several de facto units (Kosovo, Somaliland,
N. Cyprus, Siachen), and none for cities, infrastructure or maritime zones. Natural
Earth's fallback ISO columns can even map a territory to its sovereign's code.
**Decision.** Canonical IDs name the issuing authority, e.g. `adm0:ne:KOS`. External
codes go in an `identifiers` map. ISO codes come from `ISO_*` columns, or from Natural
Earth's `*_EH` columns only when that code is not already another feature's primary ISO
code (flagged `iso_source: natural_earth_eh`).
**Consequences.** IDs are stable per source. Cross-source equivalence is explicit data,
not an assumption. Linking different authorities' entities will need a crosswalk table
(Wikidata QIDs are the planned pivot).

## ADR-005 Separate entities, observations, events, relationships, simulation outputs (2026-12-08)
**Decision.** Natural Earth's population and GDP attributes are emitted as
`observations` (data class `estimated`, with reference year), not stored on entities.
Simulation outputs are schema-forced to `simulated`.
**Consequences.** Values carry time, source and class independently of identity, which
enables historical series and side-by-side comparison of sources later.

## ADR-006 Server-side ingestion is the target; browser fetch is interim (2026-12-08)
**Decision.** Pipelines fetch to a hash-pinned raw cache and emit validated processed
artefacts plus manifests. Clients consume the catalogue, not upstream APIs. Layers that
the browser still fetches directly declare `access.mode = remote_client` with a
mandatory note, and the UI labels them "Interim: fetched by browser".
**Consequences.** Reproducible builds with an audit trail (input hashes, artefact
hashes, retrieval time). The same functions can run on a schedule later.

## ADR-007 Commit processed data, ignore raw downloads (2026-12-08)
**Decision.** `data/processed` (~2.5 MB) is committed. `data/raw` is git-ignored but
hash-pinned in code and manifests.
**Consequences.** The app runs from a fresh clone with no network access to providers.
Large future datasets will move to object storage or the API rather than git.

## ADR-008 Defer PostgreSQL/PostGIS to Phase 2 (2026-12-08)
**Context.** The build environment has no PostgreSQL server, and Phase 1 needs no
spatial queries.
**Decision.** Phase 1 serves static validated files. The API's `/health` checks the
catalogue. PostGIS arrives with the first query-driven feature.
**Consequences.** Simpler setup now. The schemas were designed with relational and
PostGIS mapping in mind.

## ADR-009 Imperative globe engine outside React (2026-12-08)
**Decision.** `GlobeEngine` owns Cesium. React reads and writes a Zustand store, and
the engine subscribes to it. Cesium runs in `requestRenderMode`. Resium is not used.
**Consequences.** No React re-renders per frame, and Cesium upgrades aren't coupled to
a wrapper library. Changes must explicitly call `scene.requestRender()`.

## ADR-010 Tooling versions (2026-12-08)
**Decision.** TypeScript is pinned to 5.9 rather than the new 7.x (native compiler)
until editor and tooling support is confirmed. The rest of the stack: Vite 8, React 19,
Zustand 5, Ajv 8, CesiumJS 1.148.1 (exact pin, since Cesium ships monthly), Python 3.13
via uv, FastAPI, Shapely 2. GeoPandas is not used yet (Shapely suffices, and avoids an
untested pandas 3 combination).

## ADR-011 Static frontend deployment; backend optional (2026-12-08)
**Context.** The app must be reachable from an iPad without running the Python service.
**Decision.** Production builds are fully static (Vercel, configured by the root
`vercel.json`, root directory = repo root so `data/` and `schema/` are reachable). The
API base URL is build-time configuration (`VITE_STRATUM_API_URL`). When it is unset,
production runs in *static mode*: no API requests, labelled in the status bar. Dev mode
keeps the `/api` proxy. `.vercelignore` excludes Python code so Vercel does not detect a
Python project.
**Consequences.** Free hosting, no secrets. Vercel Hobby is non-commercial, so a
commercial launch needs a paid plan or another static host. Remote imagery remains a
browser fetch until the API tile proxy exists (ADR-006).

## ADR-012 Touch and tablet support (2026-12-08)
**Decision.**
- The engine tracks the last pointer type. Touch input gets no hover picking (avoids
  picks during drags), a tap selects and records the tapped coordinates, and a
  double-tap frames the entity.
- Cesium renders at the device pixel ratio, capped at 2×.
- WebGL context loss shows a reload banner, and a ResizeObserver handles orientation
  and panel changes.
- Layout: a JS-driven `compact` mode (portrait ≤1100 px or width ≤760 px) overlays the
  catalogue and turns the inspector into a bottom sheet. Coarse pointers get ≥44 px
  targets and a 16 px search font (no iOS focus zoom).
- Safe-area insets support the standalone Home Screen web app, with a manifest and
  Apple meta tags.
- No service worker: offline support was not required, and caching ~15 MB of Cesium
  assets would complicate updates.

**Consequences.** Touch behaviour is tested with Chromium touch emulation only. Real
iPadOS Safari behaviour must be confirmed on a device.
