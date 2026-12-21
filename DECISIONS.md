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

## ADR-008 Defer PostgreSQL/PostGIS to Phase 2 (2026-12-08) — *superseded by ADR-018*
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

## ADR-013 Keep observation time, publication date and ingestion time apart (2026-12-08)
**Context.** Every bundled observation carried `retrieved_at`. Raw downloads are not
committed, so any rebuild from a fresh clone re-fetched the (hash-identical) input and
rewrote all 477 observation records, changing `observations.json`'s hash and the manifest.
Three different dates were also easy to confuse.
**Decision.**
- `observation.time`: the time the value describes (e.g. reference year 2019).
- `provenance.source_published` (new, optional): release date of the upstream version.
- `provenance.retrieved_at` and `inputs[].retrieved_at`: ingestion metadata, only in the manifest.
- Bundled observations must omit `retrieved_at`; the field stays in the schema for live
  records served by a future API. Pipeline `transform` functions are pure functions of
  the hash-pinned input (no clock).
**Consequences.** Re-ingesting identical upstream bytes reproduces every artefact byte
for byte (verified with `stratum-data build --refresh`); only the manifest's retrieval
time moves, which is accurate. The integrity check rejects bundled observations that
carry `retrieved_at`.

## ADR-014 One integrity check for the whole catalogue (2026-12-08)
**Context.** `stratum-data validate` checked register and manifest schemas and file
existence. Artefact hashes were re-checked only by pytest, and record contents,
references and duplicates not at all.
**Decision.** `stratum_core.integrity.check_catalog` collects every problem (bounded per
file): schemas for registers, index, manifests, entities and observations; manifest
naming, unique ids, register references, safe relative paths, artefacts listed with
roles; artefact byte size and SHA-256; entity, geometry, parent and observation
references; duplicate layer, source, licence, entity, feature and observation identities;
required provenance and licence evidence; `simulated` data only in simulation layers;
index freshness. The CLI, `pnpm test`, CI, `stratum-data build` and the API's `/health`
all use it.
**Consequences.** A corrupted or inconsistent dataset fails fast with a readable list. The
full check hashes every artefact, which is cheap now (2.5 MB) but should move to
per-partition hashes once data is partitioned (§8.3 of ARCHITECTURE.md).

## ADR-015 Lazy layer lifecycle (2026-12-08)
**Context.** Every manifest was loaded at startup whether visible or not. Phase 2 adds
many optional layers, and iPadOS Safari evicts WebGL contexts under memory pressure.
**Decision.** `LayerManager` (no Cesium dependency) owns loading. Layers visible by default
load at start; the others stay `idle` (nothing fetched) until shown or requested with
`GlobeEngine.requestLayer`. Concurrent requests share one load. Hiding a loading layer
aborts its fetches, destroys anything built and releases entities it contributed.
Renderers declare `releaseWhenHidden`: imagery is destroyed when hidden (tile textures
freed, cheap to recreate); entity polygons are kept (seconds to rebuild on a tablet, and
they feed search and the inspector). Failures leave nothing behind and can be retried.
The entity renderer drops its parsed GeoJSON once GPU geometry is built.
**Consequences.** Startup cost is bounded by the default-visible set. A hidden imagery
layer re-requests tiles when shown again (the browser HTTP cache usually serves them).

## ADR-016 Test instrumentation only in dev and e2e builds (2026-12-08)
**Context.** `window.__stratum` (the engine and store) shipped in production.
**Decision.** The hook is installed only when the build-time constant
`__STRATUM_TEST_HOOKS__` is true: `vite` dev, vitest and `vite build --mode e2e` (output
`dist-e2e/`). Production builds set it to `false`, so the minifier removes the code, and
`scripts/check-production-build.mjs` (run by every `pnpm build`, including on Vercel)
fails if the hook name or flag appears in the bundle.
**Consequences.** Browser tests run against an e2e build that differs from production only
by this hook. Testing an external URL (`STRATUM_E2E_URL`) requires serving an e2e build.

## ADR-017 Browser tests on Playwright's default headless shell; PR-only CI on branches (2026-12-08)
**Context.** CI failed on `main` while local runs passed: local runs used the full Chrome
binary via `PLAYWRIGHT_CHROME_PATH`, CI used Playwright's default
`chromium-headless-shell`, and only the latter emits the post-tap boundary events that
exposed a real bug. CI also ran twice for every push to a branch with an open PR.
**Decision.** Local and CI browser tests use the default headless shell; the config warns
if `PLAYWRIGHT_CHROME_PATH` points elsewhere. CI runs on pull requests, on pushes to
`main` and on demand, cancels superseded PR runs, caches uv and the Playwright browser,
and uploads test results when it fails.
**Consequences.** Local results predict CI. Branches without a PR are not tested by CI.
Neither browser is WebKit: Safari behaviour still needs a device.

## ADR-018 Static-first data platform; backend optional (2026-12-08)
**Context.** STRATUM is a personal research and portfolio project with possible future
commercial use. The owner decided: keep the static Vercel deployment, no paid backend
hosting, no mandatory database. ADR-008 had planned PostgreSQL/PostGIS for Phase 2.
**Decision.** All core viewing and Phase 2 analysis work from validated static files
produced by the pipelines. A backend (FastAPI, and PostGIS if ever needed) remains an
optional accelerator behind the `DataClient` seam, never a requirement. Data refreshes
are produced by running pipelines (locally or in a scheduled CI job that opens a pull
request), not by a server. See ARCHITECTURE.md §8.
**Consequences.** No hosting cost and no credentials. Heavy or frequently updated
datasets must be partitioned and size-budgeted, and analysis that needs server-side
queries must be precomputed by pipelines. Live third-party feeds are either snapshotted
by pipelines or fetched by the browser as flagged interim `remote_client` layers.

## ADR-019 Phase 2 data and rendering design (accepted with amendments, 2026-12-08)
**Status.** Proposed with Phase 1.1; accepted and implemented in Phase 2. See
ARCHITECTURE.md §8.
**Decision.** Variable register plus columnar series files per variable; one shared
temporal cursor; choropleths that recolour the existing country geometry; batched point
primitives for events; partitioned lazy delivery with per-partition hashes; identifier
crosswalks for entity matching.
**Amendments to the proposal.**
- The cursor is a whole year (`number | null`), not `{mode, cursor}`: all Phase 2 data
  is annual or instantaneous. The globe shows exact-year values only; the profile may
  show the latest earlier observation, always labelled with its year. No staleness
  window is applied on the globe.
- Colour scales are continuous ramps with a domain fixed across all years, computed in
  the client from the series (2nd–98th percentile, or a fixed domain for shares), not
  class breaks written by the pipeline. This keeps the scale switch (linear/log)
  client-side and the series files free of display decisions.
- Partitions are listed directly in the manifest (`encoding.partitions`); there is no
  separate partition index file.
- The entity registry outside the store is deferred (242 entities do not need it).
**Consequences.** Adding an annual indicator is a register entry plus a pipeline row;
sub-annual data will need the cursor generalised (a period type rather than a year).

## ADR-020 Hash-pinned provider responses; explicit pin updates (2026-12-08)
**Context.** API responses (WDI, USGS FDSN) have no versioned file to pin, unlike the
Natural Earth archive. Silent upstream changes would make builds irreproducible.
**Decision.** Each provider has a pins file (`pipelines/.../pins/<provider>.json`) mapping
every fetched URL to the SHA-256 of its response. A mismatch fails the build; a refresh
is an explicit `stratum-data build --update-pins`, reviewed as a diff in a pull request.
Unused pins are dropped on save. Query parameters are fixed (date ranges, paging,
ordering) so responses are deterministic.
**Consequences.** Byte-reproducible builds from cache; a data refresh is always a
visible, reviewable change. The USGS snapshot ends at a fixed date (2026-12-01) so its
query stays stable; revised events appear only after a deliberate refresh.

## ADR-021 Choropleth by recolouring, highlight on borders (2026-12-08)
**Context.** Rebuilding country geometry per year or indicator would allocate and
upload ~242 polygons each time and stall playback on iPad.
**Decision.** The choropleth renderer owns no geometry. It sets a thematic fill on the
existing batched country primitive (per-instance colour attributes); hover, selection and
comparison move to the border primitive. The choropleth renderer is released when the
indicator is switched off, which clears the thematic fill.
**Consequences.** Year changes and playback cost only attribute writes. The country
layer must be loaded for the choropleth (it is a dependency, resolved by the engine).

## ADR-022 Indicator colour ramps (2026-12-08)
**Context.** A blue sequential ramp read as ocean on the globe, and "no data" must not
look like a low value.
**Decision.** Sequential: one-hue orange, dark to light. Diverging (rates centred on 0):
purple – neutral grey – orange. No data: a very faint neutral fill. Comparison slots:
blue, orange, green, amber (validated for colour-vision deficiency on the dark panel
surface). Text never uses series colours.
**Consequences.** Orange is reserved for data on the globe; selection uses the accent
colour on borders.

## ADR-023 Cached versus live events; colour follows the compared entity (2026-12-08)
**Decision.** Event layers declare whether they are a bundled snapshot (`bundled`,
reproducible, shown as "Cached snapshot" with its retrieval date) or a browser-fetched
feed (`remote_client`, shown as "Live" with fetch and feed-generation times). A failed
live fetch shows "Unavailable" with the reason and a retry; it never falls back to the
snapshot silently. In comparisons each country keeps a colour slot for as long as it
stays compared, so removing one country never repaints the others.
**Consequences.** The live layer depends on USGS CORS and availability; it stays
interim under ADR-006 until a pipeline or backend snapshots it.

## ADR-024 Variable register as the indicator contract (2026-12-08)
**Decision.** Indicator metadata (units, definitions, methodology, limitations, data
class with rationale, display and comparison rules) lives once in
`data/registry/variables.json`, generated by the pipeline from source metadata plus a
reviewed curated table, and validated against `schema/variables.schema.json`. Series
files carry only the values. The UI reads units, formats and rules from the register;
comparison arithmetic refuses meaningless results (percent differences of rates,
indices of growth rates, ratios to non-positive bases).
**Consequences.** One place to review an indicator. Substituting an indicator (e.g. the
archived `EN.ATM.CO2E.KT` replaced by `EN.GHG.CO2.MT.CE.AR5`) is a visible register
change with a note.

## ADR-025 Entity registry and crosswalks, separate from the store (2026-12-09)
**Context.** Phase 3 joins providers that each use their own codes (GDELT FIPS 10-4 and
CAMEO, UCDP Gleditsch-Ward, UN voting Correlates of War, Wikidata QIDs) and names actors
and organisations that are not countries.
**Decision.** A bundled layer `stratum-entity-registry` holds non-country entities
(UCDP actors, curated international organisations from Wikidata, Natural Earth places)
and one crosswalk per external scheme. Each crosswalk lists `mappings`, `ambiguous`
codes with their candidates, and `unmatched` codes with a reason. Joins never merge by
name: a code is either mapped, or recorded as ambiguous or unmatched and shown as such.
New entity kinds `organisation` and `actor`; entities gain `aliases` (never used for
merging), `location_precision` and source `attributes`. In the browser the registry is
a plain class loaded on demand, not Zustand state.
**Consequences.** Unresolved codes are visible in records (`unresolved`) and manifests
instead of being guessed. A wrong curated identifier fails the build (Wikidata labels
are asserted).
**Amendment (2026-12-10, Phase 3 correction 9): recorded deviation.** The registry
covers actors, organisations and places, but *country* entities (`adm0:ne:*`) still
live in the Zustand store's `entities` map, loaded with the country polygon layer, and
ports and chokepoints join that map when their layers load. This departs from
"registry separate from the store": country names, codes and parents are read from two
places (`useRegistry().name()` falls back to the store). Moving countries into the
registry touches selection, the choropleth, comparison and every inspector, so Phase
3.V does not do it; it is listed in ROADMAP.md as a Phase 4 prerequisite. Until then,
nothing new may put entity records in React state, and search reads ports and
chokepoints from compact per-layer search indexes (ADR-037) instead of loading their
layers into the store.
**Resolved:** by ADR-043 (stages 0 to 4 on 2026-12-20; the store mirror removed in stage 5 on 2026-12-21). Entity records are no longer in the Zustand store.

## ADR-026 Intelligence events: one versioned schema, columnar partitions (2026-12-09)
**Decision.** `schema/intel-event.schema.json` (`intel-event/1.0`) is the single record
shape for reported, documented and preliminary events from any provider. It keeps
occurrence (`occurred`, with precision), publication (`published`), first-seen and
provider-update times apart; `retrieved_at` is allowed only for live records. It
carries `evidence_status` (documented, preliminary, reported, disputed, inferred) and
`revision_status`, explicit `location.precision` (a country-level record has no point),
source references (never article text), `reported_source_count` and `dedup` metadata.
There is no numerical confidence or severity field. Bundled partitions use
`columnar/1` (`schema/columnar-partition.schema.json`): constants, per-field columns and
dictionaries, per-item dictionaries for repeated list items; dotted names rebuild nested
objects. The encoder asserts a lossless round trip and the integrity check expands and
validates every record.
**Consequences.** UCDP GED 2024–2025 shrinks from 31 MB of plain JSON to 18 MB (4 MB
gzip) and loads per month. A new provider adds an adapter and a category mapping, not a
new schema.

## ADR-027 Country attribution for events (2026-12-09)
**Decision.** A UCDP event belongs to the present-day Natural Earth country whose
polygon contains its coded point when UCDP's location precision is 1–5; otherwise
through a reviewed Gleditsch-Ward table with `valid_from` dates for territorial changes
(Germany before 1990-10-03, Sudan before 2011-07-09, Russia before 1991-12-26, etc.).
GW 666 is never used, because UCDP codes Gaza and the West Bank under it. GDELT action
locations use the FIPS crosswalk. Anything else is unresolved, with the reason.
Infrastructure on shared waterways (straits, canals) gets no parent country.
**Consequences.** Country counts are of events located in today's borders; 390 of
418k GED events are unassigned and counted as such.

## ADR-028 Bundled intelligence snapshots and size budget (2026-12-09)
**Decision.** Phase 3 ships fixed, pinned snapshots, not live feeds and no scheduled
jobs: UCDP GED 26.1 event detail for 2024–2025 (monthly partitions) plus monthly counts
by country and violence type for 1989–2025; UCDP Candidate 2026 releases (preliminary);
GDELT 2.0 events first seen 2–8 Dec 2026 (root events, NumSources ≥ 3, de-duplicated);
Voeten UNGA agreement scores for sessions 70–79 (one partition per country). Budget:
about 35 MB raw / 7 MB gzip of Phase 3 data, all lazily loaded per partition. Refresh is
`stratum-data build --refresh --update-pins` reviewed by a person; activating scheduled
refresh needs founder approval (it would be recurring infrastructure).
**Consequences.** Every view states its snapshot window. GDELT's window is one week
because the full stream is ~115k events a day.

## ADR-029 Relationships carry their methodology (2026-12-09)
**Decision.** Relationship layers (`stratum-relationships`) must define each predicate
in `encoding.relationship_types`: definition, methodology, directedness, unit,
denominator, missing-value treatment and what it must not be read as. UN voting
agreement is taken as published (Lijphart index); STRATUM does not recompute it, and
its unverified points (absences, double abstentions) are stated. IGO membership is
Wikidata P463 with stated date precision.
**Consequences.** The profile shows the definition next to every relationship value;
voting similarity is never labelled alignment or alliance.

## ADR-030 Fast record validation for bundled partitions (2026-12-09)
**Context.** Full validation of ~450k new records took about two minutes, mostly in
jsonschema `$ref` resolution.
**Decision.** Validators are built from schemas with non-recursive `$ref`s inlined, and
records whose schema is a flat object (`properties`, `required`,
`additionalProperties: false`) are validated per distinct property value
(`records_schema_errors`), which is equivalent to per-record validation (tested on
damaged records). The integrity tests damage a copy of the catalogue that leaves out the
three largest layers; the committed catalogue is still checked in full.
**Consequences.** `stratum-data validate` takes ~16 s for the full catalogue.
**Amendment (2026-12-10, Phase 3 correction 6).** Equivalence is now a test, not a
claim: `test_validation_equivalence.py` applies seeded mutations (wrong types, missing
and extra properties, out-of-range values, bad enums and formats) to real GDELT, UCDP
and USGS records and EIA observations and asserts that `records_schema_errors` and
per-record validation flag exactly the same records. The same 686 cases are written to
`schema/tests/validation-equivalence.json`, and `validation.equivalence.test.ts` checks
that the browser's Ajv validators return the same verdicts as Python.

## ADR-031 Event window independent of the annual cursor (2026-12-09)
**Context.** Phase 2 has one annual cursor (`time.year`) shared by indicators, profiles
and comparison. Event data is daily and comes in datasets with very different spans
(seven days of GDELT, ten months of UCDP candidates, two years of GED).
**Decision.** A second, explicit time state `intelTime`: a half-open UTC window
`[from, to)` at day, ISO week (Monday start), month or year resolution, with a *latest*
mode that follows the most recent data of the shown datasets, stepping, and playback
that stops at the end of coverage. Records match a window when their occurrence
interval (from `occurred` and its precision: a month-precision date covers the month)
overlaps it. The annual cursor is untouched; the two are never silently linked.
Partitions are loaded per window by `IntelEventStore` (outside React state): moving
the window aborts loads that are no longer wanted and keeps at most four other
partitions per dataset (LRU).
**Consequences.** Events never pretend to be annual observations, and one month of
UCDP is one ~200 KB request. A window outside a dataset's coverage says so instead of
showing an empty map.

## ADR-032 Event display: categories, clusters and country-level counts; no scores (2026-12-09)
**Decision.** One globe renderer for every `stratum-intel-events` layer. Colour is the
STRATUM category (no ordering by severity, conflict not brighter or larger). Exact,
near and settlement locations are filled points; district, province, approximate and
international locations are hollow rings (the point is representative). Country-level
records are never drawn as points: they appear as a count label per country, and
clicking it opens the feed filtered to that country. Records with no placeable location
are listed in the feed only and counted in the layer status. Nearby points merge into
neutral count clusters on a screen-scale grid (cell size follows camera height); a
cluster's size is a record count. The feed is chronological (newest first) and
virtualised (fixed 62 px rows, only visible rows in the DOM). Filters (category,
evidence status, location country, linked entity, text) are shared by the globe, feed
and workspace. Counts are always labelled as records, never as risk, severity or
stability, and no numerical confidence or score is computed anywhere.
**Consequences.** Uncertain locations cannot be mistaken for precise ones, and a
year of records stays responsive. Clusters hide individual categories when zoomed out
(the tooltip says when a cluster is mixed).

## ADR-033 Profiles and investigation read reference datasets lazily (2026-12-09)
**Decision.** The country Geopolitics tab and the Investigate workspace read the
bundled reference datasets (UCDP monthly counts, memberships, one country's voting
partition, ports) through small cached loaders (`intel/reference.ts`) on first use,
with retry after failure; nothing is fetched at startup. The Investigate workspace
uses the existing comparison set (up to four countries) rather than a second
selection, so Compare and Investigate always agree. World Bank indicators appear there
as *context* with an explicit "context, not causation" note; datasets with different
scope (UCDP, GDELT) are shown side by side but never summed or ranked against each
other. Infrastructure is selectable and inspectable as entities (ports, chokepoints)
with no invented capacity or ranking.
**Consequences.** Opening a profile costs at most ~80 KB of extra data. The FIPS 10-4
crosswalk adds reviewed codes where Natural Earth leaves FIPS blank (Norway, Israel,
Palestine, South Sudan), following the WDI `XKX` precedent (ADR-025); units with no FIPS
code of their own stay unmatched.

## ADR-034 Design system and the amended UI convention (2026-12-10)
**Context.** Phase 3.V asks for a premium, restrained visual identity. Earlier phases
used ad-hoc values in one stylesheet and the rule "square corners, no gradients, glows
or decorative animation".
**Decision.** `apps/web/src/styles/tokens.css` is the single source of colours
(obsidian and graphite surfaces, ice-blue accent, teal for the time cursor; amber, red
and green only for meaning), type sizes and weights, a 4 px spacing scale, radii,
elevation, motion durations and easings, z-index layers and layout sizes;
`src/design/tokens.ts` mirrors what TypeScript needs. The convention is amended, not
dropped: data surfaces (tables, charts, layer rows, choropleth ramps) stay square;
controls get a 3 px radius and floating surfaces 6–10 px; floating surfaces over the
globe may use a soft shadow and backdrop blur. Still no gradients, glows or decorative
animation. Motion is functional only (transform and opacity; 140/220/340/440 ms), is
zero under `prefers-reduced-motion` or the user's Display choice, and never blocks
input. Icons come from Lucide (ISC), imported only through `ui/icons.tsx`. Numbers use
tabular figures.
**Consequences.** Restyling is a token change. Component rules written before the
tokens use aliases (`--panel`, `--line`, `--muted`) that point at tokens.

## ADR-035 Visual modes and graphics quality are presentation only (2026-12-10)
**Decision.** Three visual modes (Cinematic, Analytical, Night) and three graphics
levels (Performance, Balanced, High) are tables in `globe/presentation.ts` applied by
`GlobeEngine.applyPresentation()`. A mode changes imagery grading, sun lighting,
atmosphere, fog, stars, border and label styling and night lights (NASA Black Marble
2016: always in Night mode; in Cinematic only on the night side and only if the user
turns them on, so no optional remote layer loads by default); it never changes which layers the user has on,
the selection, the annual cursor or the event window. Quality sets the resolution cap,
FXAA or MSAA, terrain/imagery screen-space error and per-fragment atmosphere. Both are
the user's choice, stored locally (`stratum.display.v1`); STRATUM never switches quality
by itself. Sun lighting uses the time the page was opened (frozen; "Update to now" in
Display) and the interface says the imagery is a composite, not live. Terrain stays
off: there is no free, keyless terrain service that meets the licence rules without
Cesium ion.
**Consequences.** Night lights add one optional remote layer (`nasa-black-marble`,
NASA GIBS, unverified from the build environment, failing to the darkened basemap).
Frame rates measured in CI are SwiftShader numbers and say nothing about a device's GPU.

## ADR-036 Event markers: shape for evidence, fill for precision, colour for category (2026-12-10)
**Context.** ADR-032 drew every event as a dot coloured by category, so evidence status
was invisible on the globe and approximate locations looked exact.
**Decision.** One vocabulary in `intel/markers.ts`, used by the renderer and the legend:
shape = evidence status (documented circle, preliminary diamond, reported triangle,
disputed square, inferred hexagon); filled = place known, hollow ring = only an area is
known; colour = category. Size encodes state (hover, selected) and, for clusters, the
record count on a capped logarithmic scale; it never encodes fatalities or severity.
Clusters show their category mix as a ring with the count inside; overlapping clusters
merge (`declutter`) and the selected event is drawn apart from clusters, so labels
never overprint (defect D4). Country-level records stay count boxes, never points.
**Consequences.** The globe distinguishes a preliminary UCDP candidate from a GDELT
report without colour. A legend (`EventLegend`) appears whenever an event layer is shown.

## ADR-037 Compact search metadata for infrastructure (2026-12-10)
**Context.** Ports and chokepoints could be found only after their layers were shown.
**Decision.** Infrastructure pipelines also write `search.json` (`search-index` schema:
id, name, category, lon, lat, parent) listed as `encoding.search_path` and as a
manifest artefact with role `search`; the integrity check requires each row to repeat
its entity's fields exactly. The browser loads these indexes on first use of search
(22 KB gzip for ports) and shows grouped results; choosing one shows the layer and
selects the record when it arrives. This is search metadata, not a second entity
registry (see the ADR-025 amendment).
**Consequences.** Search finds Rotterdam or the Strait of Hormuz with every layer off.

## ADR-038 Shell: workspaces, sheets and panel-aware framing (2026-12-10)
**Decision.** Wide layouts keep docked panels (the canvas narrows, so framing is
automatic). Compact layouts (portrait tablets, narrow windows) use bottom sheets with
half and full detents for both workspaces and the inspector; the search strip stays
above every sheet (defect D1) and imagery credits get their own row between the stage
and the status bar (defect D3). The Analysis, Intelligence and Investigate workspaces
stay mounted once opened, so switching keeps filters, scroll positions and tabs.
Floating UI that covers the canvas (search, timeline, sheets) is measured and passed to
`GlobeEngine.setInsets`; automated flights frame selections in the visible part and are
retargeted when a sheet opens. Any pointer, wheel or touch input on the globe cancels an
automated flight. Flight time adapts to distance (0.6–2.8 s), north stays up, and
reduced motion makes flights instant.
**Consequences.** The compact layout no longer covers search with a panel; Escape
closes the selection, then the comparison, then the workspace.


## ADR-039 Spatial design language (2026-12-10)
**Context.** The founder asked for a spatial, immersive interface in the spirit of
Apple's platform design, with a reference image: the globe full-bleed, floating glass
surfaces, a champagne accent, a single bottom timeline and no text on the globe. The
Phase 3.V shell docked panels beside a narrowed canvas and used an ice-blue accent.
**Decision.**
- *Composition.* The globe always fills the viewport. Surfaces float over it: a top bar
  (wordmark, workspace switcher, search, Display), a rail of contextual tools (Layers,
  Catalogue, Sources and licences; never workspaces), one contextual panel, the
  inspector, map controls, one timeline and a footer for status and attribution.
  Workspaces (Explore, Intelligence, Analysis, Investigate) live only in the top bar;
  Explore means "no workspace panel". The panel-aware framing of ADR-038 now measures
  floating surfaces instead of relying on a narrowed canvas.
- *Material.* Glass is graphite at 70–97% opacity with a 22 px backdrop blur; nested
  glass never blurs twice; an opaque fallback applies without `backdrop-filter`, under
  `prefers-reduced-transparency` and in Performance quality. ADR-034's "no glows" is
  amended for one case: a narrow translucent halo under the selected country's border.
- *Colour.* Champagne (#D9B875 / #F0D396) replaces ice blue and is reserved for
  selection, focus and the primary action. Category colours that were close to gold
  (protest, GED state-based violence) moved away from it; estimates stay orange.
- *Globe.* Country name labels are removed: names appear in the tooltip, inspector and
  search. Borders thin out with distance; the selection gets a gold border, tint and
  halo. Cinematic grading is slightly deeper, with a softer atmosphere.
- *Timeline.* One surface for both clocks (ADR-031 unchanged): the Intelligence
  workspace drives the event window, other workspaces the annual cursor, with a switch
  when both are available. Resolutions appear only where the data supports them;
  **Latest** names the newest bundled date and is never called "Now".
- *Immersive mode* hides the chrome but keeps exit, attribution, map controls, layers
  and the selection. Slow rotation exists only there, is off by default, stops on any
  input and is unavailable under reduced motion.
- *Compact layout.* Sheets gain a peek detent, follow the finger while dragged and
  dismiss when dragged down from peek.
- *Not adopted from the reference:* a Systems workspace, notifications, window
  controls, Energy and Trade inspector tabs, and Capital and Area facts. STRATUM has no
  data or function behind them, and the non-negotiables forbid controls without
  function and invented values.
**Consequences.** The look is a token change plus a new shell; data, layers, analysis
and evidence handling are unchanged. Backdrop blur costs GPU time on tablets: it is
user-switchable through Graphics quality and unverified on a device (DEPLOYMENT.md
items 30–35). Tests that relied on the rail's workspace buttons now find them in the top
bar under the same test ids.

## ADR-040 Planetary rendering: progressive imagery, presentation lighting (2026-12-10)
**Context.** Phase 3.V.2 asked for a globe that reads like an orbital photograph. The
audit found the globe blurry, flat and dark. Most of that came from configuration, not
from source limits:
- In the build environment GIBS was blocked by network policy, so only Natural Earth II
  at TMS level 2 (about 20 km per pixel) showed. That was environment-only: the deployed
  preview loads GIBS with CORS.
- In browsers, the planetary layer was Blue Marble Shaded Relief & Bathymetry (level 8).
  Its baked hillshade and bright bathymetry looked like an atlas, and level 8 is soft at
  regional zoom.
- Lighting used the real Sun at page load, so the side facing the viewer was often at
  night.
- The Tycho-2 sky box and the sun sprite were noisy, and a +40% backdrop saturation
  tinted the glass with the terrain under it.

**Decision.**
- *Imagery stack.* Bundled Natural Earth II (z0), then Blue Marble: Next Generation via
  GIBS (z1, planetary), then Landsat WELD 2000 via GIBS (z2, about 40 m per pixel). The
  Landsat layer is drawn only on land and only at globe tile level 6 and above, with its
  black no-data drawn transparent. Night lights sit on top (z3).
  - The manifest schema gains `encoding.imagery` (`min_display_level`, `no_data_color`,
    `no_data_tolerance`). These are presentation hints that map to Cesium's
    `minimumTerrainLevel` and `colorToAlpha`.
  - Each layer falls back to the one beneath it, and the bundled layer means the globe is
    never blank. Nothing is upscaled or generated.
  - Every imagery source is dated and labelled; Landsat carries its year.
- *Lighting.* The default is a key light that follows the camera, from behind the viewer,
  up and to the left. The visible side is lit and the terminator falls past the right
  limb. Display labels it as presentation, "not where the Sun is". "Solar time" restores
  the real Sun at a stated instant (page load or "Update to now"). Analytical is evenly
  lit. No sun disc is drawn.
- *Space.* Near-black background with a sparse starfield. It is derived from the bundled
  Tycho-2 sky box by keeping only the brightest stars (`scripts/derive-starfield.py`).
- *Atmosphere.* Thinner and more neutral rim: atmosphere light intensity 16 (Cesium
  default 50), with brightness and saturation lowered.
- *Night lights.* Graded pale and near-neutral, not gold.
- *Country names* return as an optional Display setting, off by default. They are
  disclosed by country size with distance (ADR-039's "no text on the globe" becomes the
  default, not a rule).
- *Choropleth.* A perceptual blue-green sequential ramp and a blue/red diverging ramp,
  away from both gold and the ocean's navy.
- *Glass.* Neutral graphite with the backdrop desaturated to 55%, so terrain colour does
  not tint panels.
- *Timeline.* Hidden when nothing dated is shown (no placeholder); nothing reserves its
  height.
- *Quality.* The presets now also bound the tile cache (60/100/160). Balanced stays the
  default and is the suggested setting for an iPad Air (M3). Nothing switches
  automatically.

**Consequences.**
- Remote imagery stays browser-fetched (interim, ADR-006 target unchanged). Landsat
  requests start only at regional zoom.
- Landsat 2000 is 26 years old and shows scene seams; it is labelled as a historical
  mosaic.
- Clouds are deferred: GIBS offers only daily science products, and using one as typical
  weather would misrepresent it.
- Terrain is deferred: no ion, and no free global terrain service was verified.
- The Blue Marble NG and Landsat product pages could not be read from the build
  environment. The licence rests on the ESDIS policy and the GIBS data-use guidance,
  noted in the register.

**Addendum: final refinement (2026-12-11).** Founder review found the ocean flat and
uniformly navy and the Night rim grey.
- *Ocean.* Blue Marble NG's deep ocean is one constant fill (RGB 2, 5, 20), a mask rather
  than an observation; its coastal water does carry real colour. That fill is now keyed
  transparent (`no_data_color #020514`, tolerance 0.05), and a new z1 layer,
  `nasa-blue-marble-bathymetry` (the former planetary layer, `reference`), shows through
  only there. It has its own per-mode grade (`ModeStyle.ocean`, applied to
  `OCEAN_LAYER` in GlobeEngine): Cinematic brightness 0.4 and saturation 0.92, Analytical
  near-grey, Night almost black. Shelves, ridges and basins read as subtle depth while
  observed coastal colour (sediment, shallow seas) is untouched. Nothing is generated.
  Stack: NE II z0, ocean depth z1, Blue Marble NG z2, Landsat WELD z3, night lights z4.
  *Cost:* the depth layer adds one tile for each planetary Blue Marble tile, so GIBS
  requests at the default view roughly double (69 → 138, about 1 MB). It is capped at
  level 6 because it is drawn darkened, and it can be hidden in Layers ("Ocean depth").
- *Known limit.* Landsat WELD's water is a mosaic of scenes from different dates. Against
  the lighter ocean its darker shelf-sea scenes (North Sea, Black Sea shelf, Caspian) now
  show as rectangular patches at continental zoom. They are observed data with source
  seams, not a rendering fault. A colour key cannot remove them cleanly (the water varies
  scene by scene) and raising the take-over level to 7 changed nothing at that zoom, so
  WELD keeps level 6. A land mask for WELD would be the real fix (deferred).
- *Night rim.* Sky-atmosphere saturation shift -0.08 (was -0.5) and light intensity 7 (was
  5): a faint blue rim; city lights stay neutral and space black.
- *Text over imagery.* Tokens `--text-on-imagery` and `--shadow-on-imagery` (a tight dark
  outline, not a glow) for the wordmark and subtitle; the footer gets a `--footer-scrim`
  and `--text-2` text.
- *Inspector and map controls.* The inspector's maximum height subtracts the map-control
  row (`--map-ctl-h`, 48 px on touch), so the two never overlap; e2e asserts an 8 px gap on
  desktop and touch landscape.
- *Missing data.* Neutral grey #939495 at alpha 0.42, against data drawn at 0.85.
  `palette.test.ts` measures the ramps in CIELAB under simulated protan, deutan and tritan
  vision (Machado 2009). It confirms monotonic lightness, neighbouring steps ΔE ≥ 8 and no
  ramp colour near the selection gold. It also records that under protan and deutan the
  mid sequential steps come within ΔE 4–6 of the grey. For those readers the distinction
  rests on translucency (the imagery shows through no-data countries), which the test
  enforces as no-data alpha ≤ half the data opacity.

## ADR-041 CI evidence: sharded browser tests, results on every run, one required check (2026-12-14)
**Context.** Run #33 failed on `main` with the same tree that had passed as run #32. The two
failed tests left nothing to examine: no trace or screenshot was configured, and the upload
step looked for `e2e/.results`, a hidden folder that `actions/upload-artifact` skips. The
browser suite took 40 to 51 minutes in one job.
**Decision.**
- *Artefacts.* Output goes to `apps/web/test-results/` (not hidden). On failure: screenshot,
  trace, browser log and application state. `results.json` is written always and uploaded
  always, with `if-no-files-found: error`, so a green run also proves that the upload works.
  Traces leave out the screencast, which competes with software rendering.
- *Sharding.* Four machines, each with one worker, using Playwright's `--shard`. Same headless
  shell, same flags, same tests. More workers on one machine would not help, since
  SwiftShader already uses every core. Shards do not cancel each other.
- *No retries.* A flaky test fails.
- *`ci-ok`* needs every job and is the one name to require in branch protection. It also fails
  if a shard's report is missing or a skipped test gives no reason.
- *Actions* are pinned to commits and moved to releases that run on Node 24.
- *Test rule.* Software rendering can block the page: a wheel zoom reads the depth buffer back,
  and the first event markers wait for a shader to compile (2 to 3 s on an M1 Pro, 10 to 18 s
  with its cores busy). How soon a poll is answered therefore says nothing about the
  application. Values that belong together are read in one evaluation, short-lived events are
  recorded in the page, and a test waits for the state it depends on (a flight has ended, a
  panel has been measured), not for a value passed on the way there.
**Consequences.** Faster feedback for slightly more machine time, since setup repeats per shard.
In run #34 the shards' tests took 12 to 19 minutes and the whole run 20, against 51 minutes of
browser tests in run #33. The extra machine time matters if the repository becomes private (DEPLOYMENT.md). Extends ADR-017; its browser
choice is unchanged.

## ADR-042 The event store announces every change at once (2026-12-14)
**Context.** In a window of several partitions each one became readable on arrival, but
`IntelEventStore` told subscribers only after the slowest. The feed reads on a notification;
the globe also redraws on camera moves and hover. A camera move during loading therefore drew
records the feed did not list. With one partition of the 2026 year window held back, the feed
showed 2,389 records and the globe 16,972.
**Decision.** Whatever `events()` or `status()` would newly return is announced in the same
task: when the window changes, and as each partition arrives or fails. A renderer re-reads
filters and window after its own asynchronous load, because `sync()` reaches loaded renderers only.
**Alternatives.** Hiding partial data until all partitions arrive would also keep the two
in step, but it delays the first records and lets one failed partition hide the others.
**Consequences.** Both views fill in together, with "loading" shown until the window is
complete. More redraws: for the UCDP GED 2025 year window (M1 Pro, software rendering) the
first records appear after about 0.1 s instead of 0.4 s, and the complete set after about
0.9 s instead of 0.4 s. The longest main-thread task fell from 135 ms to 98 ms.

## ADR-043 The entity registry owns every entity record in the browser (2026-12-20)
**Context.** The deviation recorded in ADR-025: countries, ports and chokepoints lived in
the Zustand store and everything else in `EntityRegistry`, so names were read from two places.
**Decision.** Stages 0 to 4 of docs/proposals/phase-3.1b-country-registry.md. Layers
`contribute` and `withdraw` records; nothing else writes. A second layer claiming an ID is
refused and reported, not merged. Components read through `useEntity`, `useEntityName` and
`useCountries`. Contributed records need no registry download, so start-up loads none.
**Stage 5 (2026-12-21, authorised by the founder after stage 4 was verified in production).**
The store's read-only mirror (`entities`, `searchIndex`) and `syncRegistry` are removed. The
store keeps only `registryVersion`, which `bumpRegistry` raises once per registry change so the
hooks re-render. Tests reach the registry through the test hooks. Checks fail if `state/store.ts`
declares or imports entity records or their index, if app code or a browser test reads them
from the store, or if any record turns up in store state after contributions.
**Verification.** The full list of entity IDs, names, kinds and owners (1,331 records: 242
countries, 1,081 ports, 8 chokepoints) is identical before and after, and start-up still
requests no registry partition.
**Consequences.** One owner and one way to name a country. Reverting stage 5 restores the mirror.

## ADR-044 Rankings, regional sums and classed maps (2026-12-20)
**Context.** Phase 4 needs rankings, aggregation and cartographic control without figures
that look official but are not.
**Decision.**
- *Sums* only for variables whose register `aggregation_method` is a sum. Rates and ratios
  get no regional figure, because an unweighted mean of rates is not a regional rate.
- *Shares* divide by the sum over countries observed in that year; the count is shown.
- *Regions* use the country layer's own attributes (World Bank region, UN region, subregion).
- *Classes* (quantile, equal interval, custom limits; 3 to 7) are computed over all years,
  like the continuous scale (ADR-022), so a colour keeps its meaning when the year changes.
  Quantile classes therefore do not hold equal counts in any single year.
- *Study area* limits which countries are coloured. It never changes the scale.
- *Map export* is a PNG drawn in the browser with title, legend, unit, year, source, release,
  licence, data class, coverage and the present-day-boundaries statement. These cannot be
  switched off.
**Consequences.** Some expected tables are absent, for example regional GDP per capita.

## ADR-045 Statistics and research projects run and stay in the browser (2026-12-20)
**Context.** The research workspace needs statistics that can be trusted and projects that
persist, with no server, account or database (ADR-018).
**Decision.**
- *Statistics* are pure functions in `analysis/statistics.ts`, tested against SciPy reference
  values. Each returns a value or the reason there is none (fewer than 5 pairs, no variance).
  Pairs come from one year; missing values are left out and counted by cause. No dependency added.
- *Wording* is fixed: correlation is not causation, countries are not independent, and
  small-sample and low-coverage warnings. Outliers are listed, never removed. No text is generated.
- *Projects* live in `localStorage` (`stratum.research.v1`), validated on read. Unreadable
  entries are set aside, not deleted. Export and import as JSON; the report is Markdown with
  data citations built from the registers.
- *Recorded results* store their numbers and the data release, so a data update does not
  rewrite a finding. Saved maps store settings and are redrawn from current data.
- *Templates* supply a question and a method, never a finding. One that lacks verified data
  is listed as unavailable, with the reason, and cannot be started.
- *Spatial statistics* exist as type contracts only (`research/methods.ts`) and are not shown.
**Consequences.** Clearing browser data deletes projects that were not exported. No
collaboration. Adding a method means adding a function, its reference values and its cautions.

## ADR-046 Selecting a country frames it; deselecting returns to the planetary view (2026-12-20)
**Context.** Founder acceptance feedback on PR #7. Only some ways of selecting moved the camera
(search, rankings, the scatter plot, comparison links), each with its own call; a click on the
globe or a profile link did not, and closing a selection left the camera where it was.
**Decision.** One rule, in `selectionIntent` (`globe/camera.ts`), applied by `GlobeEngine` when
`selectedId` changes, whatever caused the change:
- A country selected: frame its `focus_bbox` (overseas territories left out), or `bbox`.
- Another country selected: fly straight there. Each flight cancels the previous one.
- A country cleared, with no event selected instead: fly to the start-up view, centred in the
  visible area. Layers, indicator, year, panels and projects are untouched.
- Ports, chokepoints, events and hover: no change from before.
Framing keeps the country inside the area not covered by panels, and follows that area as
panels open and close, until the user moves the camera. Extents are at least 3° across, so a
city-state keeps its surroundings. Extents over 60° (Russia, Canada, Antarctica) are framed
by centre and height, capped at the planetary view, because the degree-space adjustment for
panels does not hold at that size. Reduced motion makes every flight immediate.
**Consequences.** Components set the selection and never move the camera for a country
themselves. Fixes a defect older than this change: "Frame" on Russia, with panels open, aimed
the camera at the Arctic.
