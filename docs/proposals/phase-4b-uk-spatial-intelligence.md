# Proposal: UK Spatial Intelligence (Phase 4B)

Status: **revision 2, 2026-12-21.**
- The founder approved the architectural direction in principle on 2026-12-21 and authorised milestone M0.
- This revision adds the founder's seven requirements (geographical navigation, boundary identity,
  research integrity, performance, user experience, the Brighton and Hove demonstration, M0 execution)
  and the evidence from M0 (`phase-4b-m0-report.md`).
- **Nothing is implemented.** M1 starts only after the founder approves the M0 report, and each
  milestone (section 10) has its own gate.

Scope: subnational geography for the United Kingdom, built so that another country can be added by
data, not by code. Phase 4A's economic engine, the research workspace and the entity registry (ADR-043)
are the foundation; nothing here replaces them.

Evidence: *measured* figures come from the M0 scripts (`phase-4b-m0/`). Release and licence statements
cite the publisher (M0 report, section 8). **Unverified** items are listed in the M0 report, section 7, and
nothing depends on them before they are confirmed.

Revision 1 (merged in PR #10) is in the git history. This revision changes:
- navigation and analytical scope (new section 3);
- boundary identity (2.3);
- nesting, which is no longer assumed (2.2);
- geometry (official BGC boundaries instead of in-house simplification; TopoJSON);
- data (single-year age, transport, GVA);
- performance acceptance criteria (section 7).

---

## 1. Summary

| Decision | Proposal |
|---|---|
| Geography model | A data-driven geography scheme register: levels, codes, vintages and lookups per country. The UK is the first scheme |
| Navigation | An explicit **geographical scope** (level + unit + vintage) set only by user actions: selection, breadcrumbs, level control. The camera follows the scope; **zooming never changes it** |
| Identity | Official codes stay the primary identifiers. Every geometry, observation, lookup and saved result also carries its **boundary vintage**, and joins require matching vintages |
| Hierarchy | Parent links come only from published lookups, each labelled `exact` or `best_fit`. Wards and MSOAs are separate hierarchies; nothing assumes perfect nesting |
| Geometry | ONS 20 m generalised boundaries (BGC), one quantised TopoJSON partition per local authority, loaded for the scope and the view; BUC outlines at overview scales |
| Data | Official sources only, pinned (ADR-020); England and Wales first |
| Research integrity | Explicit analytical geography, study area, dataset release and boundary vintage; guards against invalid aggregation, incompatible joins and mixing national deprivation indices; missing stays missing |
| Interface | Inside the existing STRATUM interface: search, inspector, choropleth, legend, comparison and research workspace, with the same visual identity |
| Backend | None (ADR-018) |
| Demonstration | Brighton and Hove (approved): income deprivation against qualifications, tenure and age; association, not causation |

---

## 2. Geographical architecture

### 2.1 Geography schemes and levels

A register, `data/registry/geographies.json` (schema `schema/geography-scheme.schema.json`), declares
each country's levels, vintages and lookups. Code reads the register; nothing in the app names a UK level.

```jsonc
{
  "id": "uk",
  "country": "adm0:ne:GBR",
  "levels": [
    { "id": "nation", "kind": "adm1", "label": "Nation", "min_span_km": 150 },
    { "id": "region", "kind": "grouping", "label": "Region (England)", "covers": ["E"], "min_span_km": 80 },
    { "id": "lad", "kind": "adm2", "label": "Local authority", "min_span_km": 10 },
    { "id": "intermediate", "kind": "stat_area", "label": "Intermediate zone", "min_span_km": 2,
      "per_nation": { "E": "msoa-2021", "W": "msoa-2021", "S": "iz-2022", "N": "sdz-2021" } },
    { "id": "small", "kind": "stat_area", "label": "Neighbourhood", "min_span_km": 1,
      "per_nation": { "E": "lsoa-2021", "W": "lsoa-2021", "S": "dz-2022", "N": "dz-2021" } }
  ],
  "vintages": {
    "lsoa-2021": { "source_id": "ons-lsoa-2021-bgc", "reference_date": "2021-03-21" },
    "lad-2026-05": { "source_id": "ons-lad-2026-05-buc", "reference_date": "2026-05-01" }
  },
  "lookups": ["ons-oa21-lsoa21-msoa21-lad22-exact", "ons-lsoa21-wd26-lad26-bestfit"]
}
```

- **Entity kinds.** `adm1` and `adm2` exist (`data/types.ts`). One new kind, `stat_area`, covers
  statistical neighbourhoods, which are not administrative units (schema change, ADR in M1).
- **Wards** are a separate hierarchy (best fit from LSOAs). They are not in the drill-down path in Phase 4B.
- **Other countries** are a new register entry, pipeline and crosswalk. Renderers, statistics and the
  research workspace stay unchanged.

### 2.2 Nesting is a property of a lookup, never assumed

Each parent link comes from a published lookup and keeps that lookup's method. M0 measured:

| Relationship | Lookup | Method | Measured |
|---|---|---|---|
| LSOA → MSOA → authority (2021) | ONS OA21–LSOA21–MSOA21–LAD22 | exact | No exceptions among 35,672 LSOAs and 7,264 MSOAs |
| LSOA 2021 → authority 2026 | ONS LSOA21–WD26–LAD26 | best fit, coinciding with whole-authority merges | 331 → 318 authorities, none split; 1,528 LSOAs changed authority code |
| LSOA → ward | as above | best fit | Approximate by definition |
| MSOA ↔ ward | derived | none | 4,774 of 7,264 MSOAs span wards; 4,348 of 7,552 wards span MSOAs: not nested either way |

Rules:
- Aggregation and "children of" lists use only `exact` links.
- `best_fit` links are labelled approximate wherever they are used.
- A pair with no published lookup has no relationship in STRATUM.
- Nesting is validated against the lookup in the data build (M1), not assumed in code.

### 2.3 Identity and boundary vintages

Official codes are the primary identifiers, in the existing form: `adm2:ons:E06000043`,
`stat_area:ons:E01016874`, `stat_area:sg:S01…` (Scotland), and NISRA's Data Zone codes for Northern Ireland. Codes usually change when a boundary
changes materially, but not always. So **identity for analysis is the pair (code, vintage)**, and
the vintage is explicit everywhere it matters:

| Record | Carries |
|---|---|
| Geometry layer manifest | `temporal.boundary_vintage` (e.g. `lsoa-2021`), source and content hash |
| Entity record contributed to the registry | `vintage` attribute; the registry refuses a second vintage of the same ID while one is resident (existing collision rule) |
| Observation and series file | `geography_vintage` on the series. The pipeline records which vintage the publisher used (IoD 2025: LSOA 2021) |
| Lookup | its own record: `from_vintage`, `to_vintage`, `method`, publisher release |
| Saved map, recorded result, exported project | the vintage and lookup releases used (section 4) |

- **Joins** of observations to geometry require equal vintages. A mismatch is refused with the reason,
  never coerced.
- **Different vintages** of the same level are never shown in one map. Comparison over boundary change
  requires a published lookup and is labelled as such.
- Retired or unknown codes are reported as unmatched (ADR-024), never guessed.

### 2.4 The four nations

| Nation | Neighbourhood | Intermediate | Local authority | Boundaries |
|---|---|---|---|---|
| England | LSOA 2021 (33,755) | MSOA 2021 | LAD 2026 | ONS |
| Wales | LSOA 2021 (1,917) | MSOA 2021 | LAD 2026 (unitary) | ONS |
| Scotland | Data Zone 2022 (7,392, *measured*) | Intermediate Zone 2022 (1,334, *measured*) | Council area | Scottish Government |
| Northern Ireland | Data Zone 2021 (3,780) | Super Data Zone 2021 (850) | Local Government District (11) | NISRA |

The levels play the same role in each nation but are not the same units. Reference years differ
(Census 2021; Census 2022 in Scotland), so wherever two nations meet in one view the interface says so.

---

## 3. Geographical navigation and analytical scope

### 3.1 Scope is explicit, and the camera follows it

The app gains one piece of state, the **geographical scope**:
`{ scheme, level, unitId | null, vintage }`, alongside today's selection.

- **Only user actions change the scope:**
  - selecting a unit;
  - tapping a breadcrumb;
  - choosing a level in the level control;
  - opening a research project with a stored scope.
- **The camera never changes the scope.**
  - Zooming, panning and tilting change only what is *drawn*, never the study area or the level of analysis.
  - Zooming out from a neighbourhood keeps the neighbourhood scope until the user moves up.
- **Every scope change frames automatically**, extending ADR-046:
  - the unit's bounding box, padded for the interface insets;
  - at least the level's `min_span_km`;
  - with reduced-motion durations;
  - moving up frames the parent.
- **Detail around the scope.** When the camera is close enough, neighbouring units of the same level
  are drawn muted for context. They are not part of the analysis, and the legend says so.

### 3.2 The drill-down path

The path is World → United Kingdom → nation → region (England only) → local authority → intermediate
zone → neighbourhood.

- **Breadcrumbs.** A persistent breadcrumb bar on the globe shows the path (for example "World › United
  Kingdom › England › South East › Brighton and Hove › Brighton and Hove 020B", LSOA E01016874). Each crumb moves the
  scope up and frames that unit. It sits within the existing glass surfaces and insets.
- **Level control.** A compact segmented control lists the levels available inside the current scope.
  Choosing one draws that level's units within the scope; it does not change the scope unit.
- **Selection.** Clicking or tapping a unit selects it and shows it in the inspector. A visible
  **"Go into"** action (inspector and keyboard) makes it the scope. Double-click is not used, because it
  already zooms the camera in Cesium.
- **Touch.** Every action is a tap target of the existing size tokens. No hover-only path.
- **Countries.** The existing country behaviour (ADR-046) is unchanged. For the United Kingdom,
  "Go into" starts the drill-down.

### 3.3 What loads

- **Entering UK scope** loads one index (codes, names, parents, bounding boxes, partition hashes) and
  the local authority (BUC, 0.16 MB compressed) and nation (BUC, 0.22 MB) outlines (*measured*).
  - English regions are dissolved in the pipeline from whole authorities through the ONS authority-to-region
    lookup, because the only 2025 region file found is BGC (0.76 MB).
  - The index size is measured in M1; the budget for the whole entry is 0.5 MB.
- **Inside an authority scope,** that authority's MSOA or LSOA partition loads, following the level
  control. Neighbouring partitions load only for muted context, if they intersect the view; they are
  released when hidden.
- **Caching.** Resident small-area geometry is capped by an LRU (section 7). The scoped partition and
  any selected unit's partition are never evicted.
- **Search.** A UK search index (no geometry) means "Brighton" is found before any UK geometry loads.
  Choosing a result loads its partition, sets the scope or selection, and frames it.
- **Registry.** Partitions contribute and withdraw their entity records (ADR-043); the store holds none.

---

## 4. Research integrity

1. **Analytical geography.** Every analysis declares `{ scheme, level, vintage }` and, for
   nation-specific measures, a nation. The workspace offers only variables published at that level
   and vintage.
2. **Study area.** A list of unit IDs or a parent unit (for example "LSOAs in E06000043"), stored with the
   project. It changes only by explicit edit, never by the camera.
3. **Dataset release.** Each variable keeps its source, release and the content hash of the pinned file.
4. **Guards**, each refusing with a stated reason:
   - **Joins:** variable vintage ≠ analysis vintage → refused.
   - **Aggregation:**
     - only through `exact` lookups;
     - only for variables whose register `aggregation_method` is a sum;
     - rates are recomputed from summed numerators and denominators;
     - ranks, scores and indices are never aggregated; only the publisher's own summaries are shown
       (for example IoD 2025 File 10).
   - **Deprivation indices:** each index carries a `comparability_group` (e.g. `iod-2025-england`,
     `wimd-2025-wales`). Two groups never appear in one map, correlation, ranking or comparison.
   - **Comparison:** units must share level and vintage.
5. **Missing data.** Missing observations stay null: counted, listed and drawn with the existing
   no-data pattern, never zero (ADR-045).
6. **Reproducible export.** Project format version 2 adds:
   - the analytical geography and study area;
   - per variable: source, release and file hash;
   - boundary vintage and lookup releases;
   - the app version.
   Version 1 projects still open, as world-scale projects (tested migration).
7. **Association, not causation.** Correlation outputs keep the existing wording and add the ecological
   caution at neighbourhood level.

## 5. Methodological limitations, shown in the product

1. **Ecological fallacy:** area figures describe places, not people.
2. **Modifiable areal unit problem:** results differ by level; levels are never merged.
3. **Spatial dependence:** neighbouring areas resemble each other, so p-values are optimistic.
   Spatial statistics stay contracts only.
4. **Relative indices:** IMD ranks are relative within one nation and edition, and do not measure
   absolute deprivation or change.
5. **Disclosure control:** Census 2021 uses record swapping and cell-key perturbation, so small counts
   carry noise and tables need not add exactly (ONS guidance).
6. **Census during the pandemic:** students and labour market topics were most affected (ONS guidance).
7. **Cross-nation differences:** different indices, censuses and classifications.

---

## 6. Data plan (verified in M0)

| Priority | Source | Level | Coverage | Plan |
|---|---|---|---|---|
| Population and age | Census 2021 TS007A five-year bands (`NM_2020_1`); ONS LSOA population estimates (released 1 Dec 2026) | LSOA | E+W | M4. Single-year age (TS007) is empty at LSOA level |
| Deprivation | IoD 2025 (England), WIMD 2025 (Wales) | LSOA | Each nation separately | M4, in separate comparability groups. SIMD 2026 when published; NIMDM 2017 excluded (superseded geography) |
| Qualifications | Census 2021 TS067 (`NM_2084_1`) | LSOA | E+W | M4 |
| Tenure | Census 2021 TS054 (`NM_2072_1`) | LSOA | E+W | M4 |
| Migration | Census 2021 TS019 (`NM_2039_1`) | LSOA | E+W | M4 |
| Output and productivity | ONS regional GVA (balanced); correction published 18 Dec 2026 | LAD, ITL | UK | M4, re-pinned after the correction; ITL vintage explicit |
| Housing affordability | ONS housing affordability 2025 | LAD | E+W | M4 once the release date is confirmed |
| Employment and industry | BRES open access (`NM_189_1`); APS (`NM_17_5`) | LAD first | GB / UK | After the small-area rounding base is confirmed |
| Transport accessibility | DfT transport connectivity metric 2025 (journey time statistics are discontinued) | OA–LAD | E+W | Later milestone; data class `estimated`, with its own method notes |

Every source and licence enters `data/registry/` with evidence in the milestone that integrates it.

---

## 7. Performance

### 7.1 Measured in M0 (M1 Pro MacBook; iPad not measured)

- **Partitions:**
  - all 318 LSOA partitions: median 16 kB, largest 97 kB compressed (largest 42,833 vertices);
  - MSOA partitions: at most 60 kB.
- **Build:** on the MacBook GPU, ready in 155–470 ms after the first. The first build in a session has a
  fixed Cesium start-up of 300–400 ms.
- **Eight heaviest partitions resident** (228,280 vertices):
  - 22 MB of JavaScript heap;
  - render 0.3–0.5 ms and pick 1.0–1.7 ms on the GPU;
  - input delay at most 117 ms while attaching.
- **CI's SwiftShader:** build times and long tasks without input are faithful; interaction is not
  (main-thread tasks up to 7.5 s).

### 7.2 Acceptance criteria (gates for M2 and M3)

| Criterion | Threshold | Where measured |
|---|---|---|
| Start-up | No UK file requested before UK scope or a UK search | CI browser test (requests) |
| Entering UK scope | ≤ 0.5 MB compressed transferred | CI browser test (bytes) |
| Partition size | ≤ 100 kB compressed and ≤ 45,000 vertices each | `stratum-data validate` |
| Resident small-area geometry | ≤ 250,000 vertices; LRU evicts beyond, never the scoped partition | unit test, CI browser test |
| Build-time main thread, no input | No long task over 50 ms after the first build; first build ≤ 400 ms | CI browser test (SwiftShader measures this faithfully) |
| Partition ready | ≤ 1.0 s after the first, ≤ 2.0 s for the first | MacBook GPU harness (`phase-4b-m0/scripts`), each geometry milestone |
| Input delay while attaching, at the resident cap | ≤ 150 ms (measured 117 ms) | MacBook GPU harness |
| JavaScript heap at the resident cap | ≤ 40 MB (measured 22 MB) | MacBook harness |
| iPad Air M3 | Drill-down to Brighton and Hove neighbourhoods, pan and zoom across authority borders, no reload or visible stall | Founder's device check, a gate for M3 |
| Repository growth | ≤ 40 MB uncompressed for Phase 4B (E+W LSOA and MSOA partitions: about 26 MB) | CI size check |

SwiftShader frame or interaction figures are never presented as device performance (ADR-035).

### 7.3 Geometry rules

1. ONS BGC for small areas.
   - **Coherence:** no gaps or overlaps (*measured*).
   - **Accuracy:** median area error 0.58%.
2. If STRATUM ever simplifies, it simplifies the complete national topology once and then partitions it.
   Per-partition simplification left 66 gaps at authority borders; per-polygon left 1,190 (*measured*).
3. Authority outlines at neighbourhood scale are dissolved from the LSOA partition, so edges coincide.
   They are labelled as derived.
4. Quantised TopoJSON. It was smallest after compression in every case; decoding takes under 6 ms in
   any format.

---

## 8. User experience

- **One application.** UK geography appears in the existing globe, search, inspector, legend, class
  controls, comparison workspace and research workspace. No separate UK mode or application.
- **Reused:**
  - `ChoroplethLayerRenderer`, keyed by geometry layer;
  - classes and study areas (ADR-044);
  - map export with the boundary vintage printed;
  - camera framing (ADR-046);
  - search indexes (ADR-037);
  - the registry (ADR-043).
- **New controls** are only the breadcrumb bar, the level control and the "Go into" action. All use
  existing tokens (ADR-034, ADR-039): smoked-glass surfaces, square data surfaces, champagne gold for
  selection and focus only, Lucide icons, tabular figures for codes.
- **Labels and attribution.**
  - The data class and source show wherever values appear.
  - Ordnance Survey and ONS attribution is shown with UK boundaries.
  - The Scottish Government attribution is added in M6.

---

## 9. Demonstration: Brighton and Hove (approved)

- **Unit:** `adm2:ons:E06000043`; 165 LSOAs, 33 MSOAs, 23 wards (2026 best fit) (*measured*).
- **Question:** How is income deprivation distributed across Brighton and Hove's neighbourhoods, and how is it
  **associated** with qualifications, housing tenure and age structure?
- **Outcome:** the IoD 2025 income domain score, not the overall IMD, which contains an education domain.
- **Explanatory variables:** TS067 (level 4+ share), TS054 (social and private renting shares), TS007A
  (age bands, for example the 20–24 share). All three are complete for 165 of 165 LSOAs (*measured*).
- **Analytical geography:** LSOA, vintage `lsoa-2021`, England only, study area "LSOAs in E06000043".
- **Method:** Pearson and Spearman correlations and scatter plots with the existing statistics; outliers
  listed, never removed.
- **Context:** at authority level, affordability and GVA per head against comparators the researcher
  chooses.
- **Cautions shown:**
  - association, not causation;
  - two universities and Census 2021 during the pandemic (students' addresses);
  - n = 165 dependent neighbourhoods in one city;
  - ecological fallacy;
  - one relative edition;
  - disclosure-control noise.
- **Outputs:** choropleths with vintage and attribution, scatter plots, recorded results with releases, and
  a reproducible project export.

## 10. Milestones and gates

| Milestone | Content | Gate |
|---|---|---|
| M0 Verification | **Done**: `phase-4b-m0-report.md` | Founder approves the report |
| M1 Scheme, identity and registers | Geography scheme register and schemas; `stat_area` kind; vintage fields on manifests, series and entities; lookup records; sources and licences in `data/registry/`; UK nations, regions and authorities (BUC); ADRs | `stratum-data validate` clean; nesting validated against lookups; vintage join tests |
| M2 Navigation and scope | Scope state, breadcrumbs, level control, "Go into", framing per level, UK search index, upper levels loaded by scope | Start-up and entry budgets in CI; framing and scope tests (desktop and iPad projects); zoom never changes scope (test) |
| M3 Neighbourhood geometry, England and Wales | LSOA and MSOA BGC partitions, LRU, muted context, derived authority outlines | Section 7.2 criteria (CI and MacBook harness); founder's iPad check |
| M4 Data, England and Wales | Section 6 sources marked M4 | Values recomputed from source files in tests; registers complete |
| M5 Research integration | Project version 2, guards, comparability groups, aggregation through exact lookups, Brighton and Hove template | End-to-end browser test; version 1 projects still load |
| M6 Scotland and Northern Ireland | Boundaries and data once the unverified items are resolved | M0 report section 7 items closed for both nations |

Each milestone is its own pull request, passes `ci-ok`, ships alone and waits for founder approval.

## 11. Alternatives considered

| Alternative | Result |
|---|---|
| Altitude-driven level switching | Rejected by founder requirement 1: it changes the study area unintentionally. Altitude now affects only drawn detail |
| Vector tiles (PMTiles) | Not needed at measured sizes. Cesium would need a third-party renderer and would lose per-unit picking |
| In-house simplification from full resolution | Not needed. ONS BGC is coherent and smaller than our 10 m output (17,909 against 23,702 vertices in the Sussex sample) |
| GeoJSON, Geobuf, FlatGeobuf | Larger than TopoJSON after compression (FlatGeobuf 2–4 times); decode differences under 6 ms |
| A separate UK application | Rejected by founder requirement 5 |
| Backend or tile server | Rejected (ADR-018) |

## 12. Risks

See the M0 report, section 7. The largest are:
- the iPad interaction budget, not yet measured;
- CI's inability to measure interaction;
- source churn ("Latest" ITL services, lookup corrections);
- missing current deprivation measures for Scotland and Northern Ireland.

## 13. Not in Phase 4B

Spatial statistics (Moran's I, LISA), wards as a navigation level, routing, user dataset import,
boundaries before 2021, and any paid or licensed data (OS MasterMap, CIPFA comparators).

## 14. Decisions requested with the M0 report

1. Explicit scope with breadcrumbs, level control and "Go into"; the camera never changes the scope (3).
2. Identity as (official code, vintage), with vintage-checked joins (2.3).
3. ONS BGC boundaries, per-authority TopoJSON partitions, derived authority outlines at fine scale (7.3).
4. The acceptance criteria in 7.2, including the MacBook harness and the iPad gate.
5. M1 scope as listed in section 10.
