# CLAUDE.md — working rules for STRATUM sessions

Read this first, then ARCHITECTURE.md, DECISIONS.md and ROADMAP.md. Keep all four
current. When an architectural choice is made, add an ADR to DECISIONS.md in the same
change.

## Non-negotiables
- **Never fabricate data or results.** No placeholder statistics, mock metrics or
  illustrative numbers in the UI. Synthetic fixtures belong in tests only and must be
  labelled as such.
- **Every datum has provenance.** Each layer needs a manifest with `source_ids`,
  `license_ids`, `temporal` and `data_class`, and each source and licence must be in
  `data/registry/`. The UI must show data class and source wherever values appear.
- **Data classes are distinct:** `observed`, `estimated`, `reference`, `simulated`.
  Simulation outputs are always `simulated` (enforced by schema).
- **No paid services or credentials** without explicit approval. CesiumJS runs ion-free;
  never set an ion access token or add Bing/Google tiles (the engine clears `Ion.defaultAccessToken`).
- **Prefer commercially compatible licences.** Record each licence in the register with
  a verification status and evidence URL. Mark anything not verified as `unverified`.
- **No non-functional controls.** If a button exists, it does something real.
- **Secrets** never go in client code or the repo (`.env` is git-ignored).

## Data model
- The schemas in `/schema` are the source of truth. TypeScript types in
  `apps/web/src/data/types.ts` mirror them, and both sides validate at runtime.
- Entity IDs take the form `<kind>:<authority>:<code>` (e.g. `adm0:ne:FRA`), with
  cross-scheme codes in `identifiers`. Don't put ISO codes in IDs; ISO doesn't cover
  disputed units, infrastructure or maritime zones.
- Keep entities, observations, events, relationships and simulation outputs as
  separate records. Never fold an observation into entity attributes.
- Time is explicit: observations carry `time` (instant or period); layers carry
  `temporal`.

## Adding a dataset
1. Add a source (and licence, if new) to `data/registry/` and verify the licence.
2. Write a pipeline module in `pipelines/src/stratum_pipelines/` that fetches through
   `fetch_to_cache` (with a pinned sha256), transforms, validates and writes
   `data/processed/<layer>/` plus its manifest. API responses are pinned per provider
   in `pins/<provider>.json` via `Pins` (ADR-020); accept upstream changes only with
   `--update-pins`. Remote-API code goes in `providers/`; join external codes through
   `Crosswalk` and record unmatched codes. Indicators go in the variable register
   (ADR-024); never interpolate, fill or substitute series silently.
3. Keep `transform` a pure function of the raw input. Never write retrieval times into
   bundled records: they belong in `manifest.provenance` (ADR-013). Register the
   pipeline in `cli.py`, then run `pnpm data:build` and `pnpm test`.
   `stratum-data validate` must report no problems.
4. If no existing renderer fits, add one in `apps/web/src/globe/layers/` and register
   it in `registry.ts`. Renderers must honour the `AbortSignal` passed to `attach`, make
   `destroy()` idempotent, and declare `releaseWhenHidden` (ADR-015).
5. Update DATA_SOURCES.md.

## Commands
`pnpm bootstrap` · `pnpm dev:web` · `pnpm dev:api` · `pnpm data:build` · `pnpm test` ·
`pnpm build` · `pnpm test:e2e`

Browser tests must run on Playwright's default headless shell (the CI browser). Don't
point `PLAYWRIGHT_CHROME_PATH` at a full Chrome to make tests pass. Specs import `test` from
`e2e/fixtures.ts` (failure artefacts). No retries and no longer timeouts to hide a flaky test:
software rendering blocks the page for seconds, so compare related values in one
`page.evaluate` and record short-lived events inside the page (ADR-041).

## Deployment
- The frontend must stay deployable as static files (DEPLOYMENT.md). Never make the
  backend mandatory for core viewing or analysis (ADR-018: static-first; no paid hosting
  or mandatory database without approval).
- Never push to `main`. Work on a branch and open a pull request; CI must pass.
- Test instrumentation goes through `src/testHooks.ts` and `__STRATUM_TEST_HOOKS__`.
  Never expose debug globals in production (the build check enforces it).
- Keep touch parity: anything that works with a mouse must have a touch path, and
  compact layout must be checked (`ipad-portrait` test project).
- Don't claim Safari/iPadOS behaviour is verified unless it was tested on real WebKit
  or a device. DEPLOYMENT.md lists the owner's device-verified checks (iPad Air M3,
  2026-12-08) and what is still unconfirmed; only the owner's reports move items
  between those lists.

## Intelligence data (Phase 3)
- Events use `intel-event/1.0` with explicit `evidence_status`, time and location
  precision. Never add confidence, risk, severity or stability scores, and never generate
  summaries or relationships with a model. Country-level records are never drawn as points.
- Join provider codes only through registry crosswalks; record ambiguous and unmatched
  codes. Overrides need a stated basis (see `FIPS_OVERRIDES`, WDI `XKX`).
- Event time is the `intelTime` window (ADR-031); do not link it silently to the annual
  `time.year` cursor. Event data lives in `IntelEventStore`, not in React state; the store
  announces every change in what it returns at once, so feed and globe agree (ADR-042).
- Relationship layers must describe their method in `relationship_types`, including what
  not to read into them (e.g. voting similarity is not an alliance).

## Analysis and research (Phase 4)
- Sum only variables whose register `aggregation_method` is a sum; never average rates into a
  regional figure. Shares state how many countries are in the total (ADR-044).
- Statistics are pure functions that return a value or a reason, with reference values from an
  independent tool in their tests. Count missing observations; never fill them (ADR-045).
- Templates give a question and a method, never a finding. If verified data is missing, list
  the template as unavailable with the reason. Methods that exist only as types stay out of the UI.

## Conventions
- `EntityRegistry` is the only owner of entity records (ADR-043): layers `contribute` and
  `withdraw`; read with `useEntity`, `useEntityName` or `useCountries`. The store holds no entity records;
  tests use `__stratum.registry`.
- Cesium objects never go into React state. GlobeEngine owns the viewer, and React
  talks to it through the Zustand store and `getEngine()`.
- `requestRenderMode` is on, so call `scene.requestRender()` after changing anything
  visual.
- UI: dark, restrained, spatial (ADR-039): smoked-glass surfaces float over a full-bleed
  globe, with an opaque fallback; no gradients, shimmer or decorative animation, and the
  only glow is the narrow halo under a selected country. Champagne gold is reserved for
  selection, focus and the primary action, never for data. Take every colour,
  size, radius, duration and z-index from `styles/tokens.css` (ADR-034): data surfaces stay
  square, controls and floating surfaces use the radius tokens. Motion is functional only
  (transform/opacity, token durations) and must respect reduced motion. Icons come from
  `ui/icons.tsx` (Lucide). Dense but legible; monospace and tabular figures for
  identifiers and numbers.
- Visual modes and graphics quality are presentation only (ADR-035): they never change
  layers, selection or time. Never switch quality automatically and never present
  SwiftShader frame rates as device performance.
- Report limitations honestly. If something could not be verified (e.g. a remote tile
  service unreachable from the build environment), say so in the docs.
