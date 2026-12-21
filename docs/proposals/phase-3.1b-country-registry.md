# Proposal: country entities in the shared registry (Phase 3.1B)

Status: **stages 0 to 4 in production since 2026-12-20; stage 5 merged 2026-12-21 (PR #9) and verified in production. Complete: `EntityRegistry` is the sole owner of entity records (ADR-043).**
Architecture approved by the founder on 2026-12-14. Stage 5 was authorised after stage 4 had run in
production and the founder had approved its verification (section 7). Section 1 describes the
state before the migration.

Scope is ownership of records in the browser. No data file, schema, entity ID, dataset, visual
design or analytical feature changes. WebKit compatibility and real-device performance are
separate tracks (last section); neither blocks this one or is blocked by it.

## 1. Today

| Fact (checked on `1f9cdd6`) | Consequence |
|---|---|
| 242 `adm0:ne:*` records live in the Zustand map `entities`, added when the country layer loads | country records are React state, against ADR-025 |
| 1,081 ports and 8 chokepoints join the same map when their layers load | the same deviation |
| `EntityRegistry` holds 3,255 other entities and reads countries from the store through a callback | two owners; names are written `entities.get(id)?.name ?? registry.name(id)` in several components |
| `useRegistry()` downloads the registry partitions (about 1.3 MB of JSON) on first use | a reader moved to it carelessly would break "startup loads no registry data" |
| The store also derives `entityLayer`, `searchIndex` and `observations`, and clears selection and comparison when a layer is released | these must keep working when the map goes |
| 242 of 242 countries have a Wikidata ID and 236 an ISO alpha-3 code; neither has duplicates. No entity ID is shared by two layers. No crosswalk target or registry parent is dangling | the migration starts from consistent data |

## 2. Canonical ownership

`EntityRegistry` becomes the only owner of entity records in the browser. Layers *contribute*
records and *withdraw* them; nothing else writes.

```ts
contribute(layerId, entities): void   // replaces store.addEntities
withdraw(layerId): string[]           // replaces store.removeEntities; returns the ids removed
get(id) / name(id)                    // unchanged
ownerOf(id): string | undefined       // replaces store.entityLayer
placeIndex(): EntitySearchIndex       // replaces store.searchIndex; rebuilt on contribution
```

- **One canonical file.** `data/processed/ne-admin0-countries/entities.json` stays the source.
  Copying countries into a new registry partition was considered and rejected: two artefacts
  could disagree, and provenance would have to be stated twice.
- **Loading is unchanged.** The country layer still fetches its three files at startup and
  contributes the entities. The large registry partitions stay lazy.
- **Two React hooks.** `useEntity(id)` and `useCountries()` only read and never start a
  download. `useRegistry()` keeps its present loading behaviour. All re-render through the
  existing `registryVersion`.
- **Changes are announced at once**, in the same task, as ADR-042 requires of the event store.
- **Collisions are refused.** Today the last writer silently wins. A second layer contributing
  an existing ID keeps the first record and logs an error. There are no such cases now; a data
  check will keep it so.
- **Search rows stay apart.** The minimal port and chokepoint rows of ADR-037 are not complete
  records and are never contributed.
- **Observations stay out of entities.** They remain in the store, keyed by entity ID; on
  withdrawal the store drops those of the returned IDs. Moving them is not proposed.
- **Selection** (`selectedId`, `hoveredId`, `compare`) stays in the store, as IDs. Pruning on
  withdrawal moves from `removeEntities` to the code that calls `withdraw`.

## 3. Identifiers, provenance and crosswalks

- **Identifiers:** `adm0:ne:<code>` is unchanged and stays the join key for series, events,
  relationships and counts. ISO codes stay in `identifiers`; six units have none and must
  keep working.
- **Provenance:** every record keeps `source_id`. The manifest comes from `ownerOf(id)`, so the
  profile's Sources section shows the same source, licence and dates as now. Countries remain
  attributed to Natural Earth, not to the registry layer. Data classes are untouched.
- **Crosswalks:** FIPS 10-4, Gleditsch-Ward, Correlates of War and CAMEO are unchanged, with
  their ambiguous and unmatched lists. They resolve to IDs whether or not the country layer has
  loaded; a name is then the ID until the record arrives, never a guess. A new check asserts
  that every mapping, ambiguous candidate and parent exists.

## 4. Backwards compatibility

- No change to data files, schemas, URLs, stored preferences or the optional API.
- `registry.get` and `registry.name` keep their signatures.
- During migration the store's `entities`, `entityLayer` and `searchIndex` remain as a read-only
  mirror, fed only by the registry, so moved and unmoved readers agree.
- `childrenOf` and `ofKind` exclude countries, ports and chokepoints today and the app does not
  call them. Their new meaning is fixed by a test before anyone uses them.

## 5. Stages

Each stage is its own pull request, passes `ci-ok`, ships on its own and can be reverted alone.

| Stage | Change | Done when |
|---|---|---|
| 0 | Characterisation tests only (section 6) | they pass on unchanged code |
| 1 | Registry gains `contribute`, `withdraw`, `ownerOf`, `placeIndex`; the engine calls them; the store becomes a mirror; the callback to the store goes | a test shows registry and mirror agree after every contribution and withdrawal |
| 2 | Non-React readers: engine (label points, fly-to), tooltip, search, feed actions | no direct read of `entities` in `globe/`, `search/` or `intel/` |
| 3 | Inspector, country profile, legend, infrastructure and event inspectors | both lookups with a fallback are gone from these files |
| 4 | Comparison, Investigate, event filters | no component reads the mirror |
| 5 | Remove the mirror, `addEntities` and `removeEntities`; amend ADR-025; add ADR-043 | a source check fails if entity records return to the store |

## 6. Regression tests

Written first, in stage 0, against current behaviour:
- **Startup:** no registry partition is requested (exists; must stay green at every stage).
- **Search:** name, alternative name and ISO code; a unit without an ISO code; ports with their layer off.
- **Selection:** by globe, search and link from an event; kept when the country layer is hidden.
- **Profile:** Sources shows Natural Earth's source, licence and version; values keep their class and year.
- **Comparison and Investigate:** names, colours and order for two to four countries.
- **Country-level event counts** are placed at the same label points, including when the event
  layer loads before the country layer.
- **Failure:** the country layer fails, then is retried; names show IDs in between, then resolve.
- **Release:** a port is selected and its layer released: selection and comparison are pruned.
- **Unit:** collision refused; withdrawal returns exactly the contributed IDs; one notification per change.
- **Data:** IDs unique across layers; crosswalk targets and parents exist.

Stages 1 and 5 also compare the full list of IDs, names and owners before and after.

## 7. Rollback

- Until stage 5 the mirror exists, so any stage is undone by reverting its pull request.
- Stage 5 removes the mirror. It waits until stage 4 has run in production and the founder has
  checked it; reverting it restores the mirror.
- No data migration and no stored state, so a rollback never involves user data. Vercel can also
  promote the previous deployment while a revert goes through CI.
- **Stop conditions:** a changed ID, name, owner, source or licence; a registry download at
  startup; or a measurable rise in startup long tasks.

## 8. Risks

| Risk | Mitigation |
|---|---|
| Components re-render more often, because every contribution raises `registryVersion` | hooks select one record; measured in stage 1 |
| An event layer draws before countries arrive and leaves counts unplaced | covered by a stage 0 test. Any defect found is reported before it is fixed |
| A reader triggers the large download | separate hooks plus the startup test |

## 9. Decisions (founder, 2026-12-14)

1. One canonical country data file is kept.
2. The entity registry is the sole owner of entity records in the browser.
3. Ports and chokepoints are part of the eventual migration.
4. Observations stay separate from entity ownership.
5. Existing identifiers, crosswalks, provenance, data files and behaviour are preserved.
6. WebKit compatibility and device performance stay separate tracks.
7. Stage 0 is approved in principle, to start only after the founder has reviewed
   this proposal. Stages 1 to 5 are not authorised.

## Separate tracks, not part of this migration

- **3.1-W, WebKit compatibility:** a Playwright WebKit project, non-blocking and reported apart
  from `ci-ok`, plus the owner's iPad checks in DEPLOYMENT.md. Playwright's WebKit is not Safari.
- **3.1-P, real-device performance:** measure the first-marker shader compilation and frame
  times on an iPad Air M3 and a Mac. Measurement first; any change is a separate proposal.
