# Proposal: UK Spatial Intelligence (Phase 4B)

Status: **proposal for founder review, 2026-12-21. Nothing here is implemented.** Implementation
starts only after the founder approves the architecture, and each milestone (section 9) has its
own acceptance gate.

Scope: subnational geography for the United Kingdom, built so that another country can be added
by data, not by code. Phase 4A's economic engine, research workspace and the entity registry
(ADR-043) are the foundation; nothing here replaces them.

How the facts were established: every figure marked *measured* was obtained on 2026-12-21 from the
ONS Open Geography Portal services or the Nomis API by the author of this proposal. Statements about
releases and licences cite the publisher's page (section 13). Anything not confirmed from a primary
page is marked **unverified**; milestone M0 must confirm it before any data is integrated.

---

## 1. Summary

| Decision | Proposal |
|---|---|
| Geography model | A data-driven *geography scheme* register: levels, codes, vintages and lookups per country. The UK is the first scheme |
| Identifiers | Official GSS / NRS / NISRA codes inside the existing `<kind>:<authority>:<code>` form; the boundary vintage lives in the layer manifest, never in the ID |
| Levels | Nation → (English region) → local authority → intermediate zone → small area, each nation with its own statistical geography |
| Geometry | Static, pre-simplified per scale; national layers for the upper levels, per-local-authority partitions for small areas, loaded by camera height and viewport |
| Data | Official sources only (ONS, Nomis, MHCLG, Welsh Government, Scottish Government, NRS, NISRA, DfT), pinned per ADR-020 |
| Comparability | Statistics only within one level and, where measures differ, within one nation. Deprivation indices are never put on one UK-wide scale |
| Research | Same workspace and statistics; projects gain a geography scope (project format version 2, version 1 still read) |
| Backend | None. Static files and the browser, as ADR-018 requires |
| Demonstration | Brighton and Hove neighbourhoods (section 10) |

---

## 2. Geographical architecture

### 2.1 Geography schemes, levels and hierarchy

A new register, `data/registry/geographies.json` (schema `schema/geography-scheme.schema.json`),
declares for each country the levels it publishes, how they nest and which vintages exist. Code
reads the register; nothing in the app names a UK level.

```jsonc
{
  "id": "uk-ons",
  "country": "adm0:ne:GBR",
  "levels": [
    { "id": "nation",   "kind": "adm1", "label": "Nation" },
    { "id": "region",   "kind": "grouping", "label": "Region (England)", "covers": ["E"] },
    { "id": "lad",      "kind": "adm2", "label": "Local authority" },
    { "id": "intermediate", "kind": "stat_area", "label": "Intermediate zone",
      "per_nation": { "E": "MSOA 2021", "W": "MSOA 2021", "S": "Intermediate Zone 2022", "N": "Super Data Zone 2021" } },
    { "id": "small",    "kind": "stat_area", "label": "Neighbourhood",
      "per_nation": { "E": "LSOA 2021", "W": "LSOA 2021", "S": "Data Zone 2022", "N": "Data Zone 2021" } }
  ],
  "nesting": "exact within a nation from small area to local authority; regions exist in England only"
}
```

- **Entity kinds.** `adm1` and `adm2` already exist (`data/types.ts`). One new kind, `stat_area`,
  covers statistical neighbourhoods, which are not administrative units. ADR needed (schema change).
- **Parents.** Each record has `parent_ids` up the hierarchy. A local authority points to its nation,
  and in England also to its region. The UK points to nothing new: `adm0:ne:GBR` stays the country.
- **Other countries.** A second scheme, for example Eurostat NUTS or another national office, is a new
  register entry, pipeline and crosswalk. Renderers, statistics and the research workspace do not change.

### 2.2 The four nations' statistical geographies

| Nation | Small area | Intermediate | Local authority | Source of boundaries |
|---|---|---|---|---|
| England | LSOA 2021 (33,755 used by IoD 2025) | MSOA 2021 | LAD | ONS |
| Wales | LSOA 2021 (1,917 ranked by WIMD 2025) | MSOA 2021 | LAD (unitary) | ONS |
| Scotland | Data Zone 2022 (7,392) | Intermediate Zone 2022 | Council area | Scottish Government / NRS |
| Northern Ireland | Data Zone 2021 (3,780) | Super Data Zone 2021 (850) | Local Government District (11) | NISRA |

*Measured:* England and Wales have 35,672 LSOAs and 7,264 MSOAs (2021). The UK local authority
layer for May 2026 has 361 units.

The levels have the same *role* in each nation, but they are **not the same units**: the
populations they are designed around and their reference years (Census 2021 in England, Wales and
Northern Ireland; Census 2022 in Scotland) differ. The UI must say so wherever two nations meet in
one view (section 5.6).

### 2.3 Identifiers, vintages and lookup tables

- **IDs** use the official code, which the statistical offices change when a boundary changes:
  `adm2:ons:E06000043` (Brighton and Hove), `stat_area:ons:E01016874`, `stat_area:nrs:S01…`,
  `stat_area:nisra:N20…`. Identifiers that cross schemes (for example ITL codes) go in `identifiers`,
  as for countries today.
- **Vintage** is a property of the *layer*: `temporal.boundary_vintage` in the manifest (for example
  `LAD 2026-05`, `LSOA 2021`). One layer holds one vintage. If two vintages are needed, they are two
  layers, and the entity registry's collision rule (one owner per ID) keeps them apart. A code that
  appears in two vintages with the same boundary is the same unit and the same ID.
- **Lookups** are their own records (`schema/geography-lookup.schema.json`): `from`, `to`, `method`
  (`exact`, `best_fit`, or `split`/`merge`/`complex` for LSOA 2011 → 2021), and weights where the
  publisher gives them. The pipeline keeps the published lookups unchanged. Every join and
  aggregation names the lookup and method it used, and the UI shows the method.
- **Crosswalk to data.** Values arrive keyed by official code, so the join is exact. Unknown or
  retired codes are recorded as unmatched (ADR-024 rule), never guessed.

### 2.4 Progressive geometry loading

Geometry is the cost. Measurements of the official generalised files (*measured* 2026-12-21; the
trimmed size keeps only codes and names, with coordinates rounded to about 1 m):

| Layer | Features | Vertices | Trimmed | Gzip |
|---|---|---|---|---|
| Countries, Dec 2025, UK, ultra generalised (BUC) | 4 | 34,855 | 0.69 MB | 0.22 MB |
| Regions, Dec 2025, England, generalised (BGC) | 9 | 139,239 | 2.71 MB | 0.76 MB |
| Local authorities, May 2026, UK, BUC | 361 | 25,075 | 0.55 MB | 0.16 MB |
| Local authorities, May 2026, UK, BGC | 361 | 525,210 | 10.38 MB | 2.96 MB |
| MSOA 2021, E+W, super generalised (BSC) | 7,264 | 164,523 | 4.77 MB | 0.91 MB |
| LSOA 2021, E+W, BSC | 35,672 | 421,309 | 15.89 MB | 2.37 MB |
| Brighton and Hove LSOAs, BSC | 165 | 1,370 | 0.06 MB | 0.01 MB |
| Brighton and Hove LSOAs, full resolution (BFE) | 165 | 96,706 | 1.95 MB | 0.35 MB |

What follows from these figures:
- The super-generalised LSOAs average 8 vertices per neighbourhood in Brighton and Hove: too coarse
  to recognise a street-scale neighbourhood. Full resolution is 70 times heavier. STRATUM therefore
  simplifies the full-resolution, coastline-clipped boundaries itself, per scale, preserving shared
  borders (topology-aware), and records the tolerance in the manifest.
- The BFE files extend to the limit of the realm, into the sea. Coastal places such as Brighton need
  the coastline-clipped (BFC) version. Its service was not found in the portal listing on 2026-12-21;
  M0 confirms the download route (**unverified**).
- Loading all 35,672 LSOAs at once would cost about 2.4 MB gzip even at the coarsest resolution, and
  far more vertices than the country layer the globe already builds (about 1.9 MB of GeoJSON). It is
  not proposed.

**Loading rule.** Each level has a camera-height band and a partitioning:

| Level | Shown when the camera is | Delivery |
|---|---|---|
| Nations, regions | below about 3,000 km over the UK | one national file each (BUC) |
| Local authorities | below about 1,500 km | one UK file (BUC) |
| Intermediate zones | below about 250 km | one partition per local authority |
| Small areas | below about 80 km | one partition per local authority, simplified for that band |

- Partitions load for the local authorities that intersect the view, through `LayerManager` with
  `AbortSignal`, an LRU of resident partitions and `releaseWhenHidden` (ADR-015). An index file
  (codes, bounding boxes, partition hashes) is the only thing loaded on entry.
- Hysteresis on the height thresholds prevents loading and unloading while the user zooms.
- A selected unit's partition stays resident while it is selected.
- The thresholds are starting points. M2 measures them on the founder's MacBook and iPad and fixes them.

### 2.5 Integration with the entity registry, framing, search and selection

- **Registry.** Each partition *contributes* its records as it loads and *withdraws* them when it is
  released (ADR-043). Upper levels contribute their whole layer. The store stays free of entity records,
  and the existing source checks keep it so.
- **Selection and framing.** `selectionIntent` (ADR-046) treats `adm1`, `adm2` and `stat_area` like
  countries: select → frame the unit's bbox; deselect → return to the parent unit's frame in UK
  mode, or the planetary view otherwise. The 3° minimum span is a country-scale rule. A per-level
  minimum (for example 2 km for a small area) comes from the scheme register.
- **Search.** A compact UK search index (code, name, level, bbox, parent: no geometry), like the port
  and chokepoint indexes (ADR-037), so that searching "Brighton" works before any UK geometry has
  loaded. Selecting a result loads the partition that holds it, then selects and frames it.
- **Breadcrumb.** The inspector shows the parent chain (UK › England › South East › Brighton and Hove ›
  neighbourhood) for moving up and down a level.

---

## 3. Data priorities and sources

Status meanings: **confirmed** = checked on a primary page or the live API on 2026-12-21;
**unverified** = M0 must confirm. Licence: every row expects the Open Government Licence v3.0 (OGL),
which permits commercial reuse with attribution. Each source and licence must enter `data/registry/`
with evidence before integration (CLAUDE.md).

| # | Priority | Proposed source | Geography | Coverage | Status and notes |
|---|---|---|---|---|---|
| 1 | Population and demographics | Census 2021 via Nomis: TS007 age by single year (`NM_2027_1`). ONS small-area population estimates (mid-2022 to mid-2025) | LSOA, MSOA, LAD | E+W | Nomis datasets **confirmed** in the API. Small-area estimates: the mid-2025 release revises mid-2022 to mid-2024; its LSOA release date **unverified** (listed as 1 December 2026). Scotland (NRS) and NI (NISRA) estimates: **unverified** |
| 2 | Deprivation | English IoD 2025 (MHCLG, 30 Oct 2025, LSOA 2021); WIMD 2025 (Welsh Government, LSOA 2021); SIMD 2020 (Scottish Government, Data Zone 2011); NIMDM 2017 (NISRA, older Super Output Areas) | Small area | Each nation separately | IoD 2025 and WIMD 2025 **confirmed**. SIMD 2026, on 2022 Data Zones, is planned for late 2026; publication **unverified**. NIMDM 2017 is the current NI measure and uses superseded geography; NISRA has no confirmed update date. **Never combined on one scale** (section 5.6) |
| 3 | Employment and industry | BRES open access (`NM_189_1`); Annual Population Survey (`NM_17_5`); Census 2021 industry tables | LSOA / MSOA (BRES), LAD (APS) | GB (BRES), UK (APS) | Datasets **confirmed** in the Nomis API. Small-area BRES disclosure rules and rounding: **unverified** |
| 4 | Regional output and productivity | ONS regional GVA (balanced), by local authority and ITL3; GVA per head | LAD, ITL1–3 | UK | **Confirmed**, last release 23 Sep 2026. ONS reported on 1 Dec 2026 an error in chained-volume (real) estimates at ITL3 and local authority level, to be corrected by end of December 2026: **use current prices only until the correction is published**. ITL boundaries were revised (ITL 2025), so ITL vintage must be explicit |
| 5 | Housing and affordability | ONS housing affordability ratio (median house price ÷ median workplace earnings), 2025 bulletin | LAD (MSOA prices in a separate article) | E+W only | **Confirmed**. No equivalent series for Scotland and NI in this source: shown as no data there, not substituted |
| 6 | Educational attainment | Census 2021 TS067 highest qualification (`NM_2084_1`) | LSOA, MSOA, LAD | E+W | **Confirmed** in the Nomis API. Scotland's Census 2022 and NI Census 2021 use different classifications: **unverified** whether a harmonised measure exists |
| 7 | Migration | Census 2021 TS019 migrant indicator (`NM_2039_1`); ONS internal migration estimates | LSOA–LAD | E+W | TS019 **confirmed**; ONS internal migration tables **unverified** |
| 8 | Transport accessibility | DfT journey time statistics (time to key services by mode) | LSOA 2011 | England only | Latest release found: 2019 data, published November 2021 (**stale**). Uses 2011 LSOAs, so it needs the LSOA 2011 → 2021 lookup and its `split`/`merge` categories. Recommend deferring unless a newer release is found |

**Boundaries.** ONS Open Geography Portal (LAD May 2026, regions and countries Dec 2025, LSOA and MSOA
2021, lookups); Scottish Government / NRS (2022 Data Zones and Intermediate Zones); NISRA (2021 Data
Zones and Super Data Zones, published 21 Feb 2023). ONS boundary files state OGL v3.0 and contain OS
data, so attribution includes both ONS and Ordnance Survey (exact wording **unverified**: take it from
ons.gov.uk/methodology/geography/licences in M0). The Scottish Data Zone licence field is inconsistent
across catalogue records (**unverified**).

**Access.** Nomis limits concurrent API requests, so the pipeline fetches one dataset at a time into the
raw cache and pins every response (ADR-020); the browser never calls Nomis or ONS.

---

## 4. Research capabilities

1. **Subnational choropleths.** The existing `ChoroplethLayerRenderer` already takes its geometry from
   `encoding.geometry_layer`. UK series files use the same `stratum-series` format keyed by the new IDs,
   with one series file per variable and level. Classes, study areas, legend and map export work unchanged.
2. **Comparisons.** Up to four units of the *same level* in the comparison workspace. Mixing a local
   authority with a neighbourhood is refused, with a message giving the reason.
3. **Consistent scale.** An analysis has one level, one vintage and, for nation-specific measures, one
   nation. The research workspace offers only variables published at the chosen level.
4. **Aggregation.** Counts are summed through `exact` lookups (for example LSOA → LAD in 2021). Rates
   are recomputed from summed numerators and denominators, never averaged. Indices and ranks are never
   aggregated; only the publisher's own higher-level summaries are shown (for example the IoD 2025
   local authority summaries). `best_fit` aggregations are labelled as approximate.
5. **Research projects.** Format version 2 adds `geography: { scheme, level, vintage, nation? }` to
   project and saved map. Version 1 projects still load as world-scale projects (a tested migration).
6. **Reproducible outputs.** Recorded results keep data release, boundary vintage, level and lookup
   method. Exported maps print the vintage and the "boundaries as of" statement. Citations are built
   from the registers, as now.
7. **Boundary changes and missing data.** A value without a unit in the shown vintage is listed as
   unmatched, never moved. Different vintages are never mixed silently. Missing values stay missing.

---

## 5. Methodological limitations (stated in the product, not only here)

1. **Ecological fallacy.** Neighbourhood figures describe places, not the people in them.
2. **Modifiable areal unit problem.** Results change with the level and the boundaries. Results at
   two levels are shown separately, never merged.
3. **Spatial dependence.** Neighbouring small areas resemble each other, so p-values from the existing
   tests are too optimistic. The existing caution applies with more force. Spatial statistics remain
   contracts only (`research/methods.ts`) until a separate decision.
4. **Relative indices.** IMD ranks are relative within one nation and one edition. They do not measure
   absolute deprivation or change over time; MHCLG states this for IoD 2025. Editions are not compared.
5. **Small numbers.** Census small-area tables are perturbed for disclosure control; rates from small
   counts are unstable. Counts under a threshold (set in M0 from ONS guidance) are flagged.
6. **Cross-nation comparability.** Different indices, reference years (2021 and 2022 censuses) and
   classifications. Cross-nation maps of deprivation are not produced; for other variables, a
   cross-nation view carries a notice.
7. **Census timing.** Census 2021 was taken during the pandemic. ONS has published guidance on its
   effect on some variables, such as students' addresses and labour market questions; it must be cited
   where relevant (guidance: **unverified**, M0).

---

## 6. Engineering requirements

### 6.1 Static-first
All geometry, lookups and series are built by pipelines, committed or published as static files, and
served from the same host. No tile server, database or API. ADR-018 is unchanged.

### 6.2 Performance budgets (to be confirmed by measurement in M2)

| Budget | Value | How it is checked |
|---|---|---|
| Start-up | No UK file requested until the camera is over the UK below 3,000 km or a UK unit is searched | browser test on requests (as for the registry) |
| Entering UK view | ≤ 0.5 MB gzip in total (index, nations, local authorities) | browser test on transferred bytes |
| One small-area partition | ≤ 150 kB gzip, ≤ 25,000 vertices | data check in `stratum-data validate` |
| Resident small-area geometry | ≤ 250,000 vertices; LRU evicts beyond | unit test of the cache, browser test |
| Main-thread work per partition attach | ≤ 50 ms long task on a MacBook (M1 Pro); measured on the iPad Air M3 by the founder | performance trace in M2 (Chromium), device report |
| Frame time while panning at small-area level | iPad: founder's report; never claimed from SwiftShader (ADR-035) | device check |
| Repository growth | ≤ 40 MB of processed data for the whole of Phase 4B; beyond that, a hosting decision comes back to the founder | CI size check |

### 6.3 MacBook and iPad
Touch parity for level navigation (breadcrumb taps, double-tap to go down a level), compact layout
checked in `ipad-portrait`, and no claim of Safari behaviour without the founder's device check
(TD-2). Building Cesium polygon geometry for many small polygons is the largest unknown. The
renderer stops at 60 s (`EntityPolygonLayerRenderer`), and the country layer hit that limit once on a
heavily loaded MacBook when the browser was started without the test suite's graphics settings. M2
must measure before M3 commits to small areas.

### 6.4 Testing requirements
- Unit: scheme register parsing, nesting validation, lookup application (exact, best-fit, split and
  merge), rate recomputation, level and nation guards, project v1 → v2 migration.
- Data: every code in a series exists in its vintage, every child has exactly one parent within a
  nation, lookup totals reconcile with published totals, partition budgets.
- Browser: progressive loading (requests and bytes by height), selection and framing at each level,
  search before geometry loads, withdrawal on release, no store records, and a Brighton and Hove
  end-to-end test with expected values recomputed from the data files.
- Production smoke test extended with one UK flow.

---

## 7. Alternatives considered

| Alternative | For | Against | Recommendation |
|---|---|---|---|
| Vector tiles (PMTiles on static hosting) | One file, HTTP range requests, mature tooling | Cesium has no native vector-tile renderer: needs a third-party provider or rasterised tiles, which loses per-unit picking, thematic colouring and the existing renderer | Not now; revisit if M2 budgets fail |
| Server-rendered tiles or an API | Light client | Backend, against ADR-018 | Rejected |
| TopoJSON instead of GeoJSON | Shared borders stored once, so usually smaller (not yet measured here) | Decoding cost; a second geometry format | Evaluate in M0 on Brighton and Hove; adopt only if smaller after gzip and faster to attach |
| FlatGeobuf | Spatial index, streaming | New dependency and reader | Not needed at these sizes |
| Use the official BSC/BUC files unchanged | No simplification step | Neighbourhoods unrecognisable (8 vertices) | Rejected for small areas; used for upper levels |
| Hexagon cartograms | Equal visual weight | Not geography; confuses framing | Optional later view, not the base map |

---

## 8. Risks and dependencies

| Risk | Likelihood | Mitigation |
|---|---|---|
| Polygon build time on iPad and in CI's software rendering | High | M2 measurement gate; per-partition attach; simplification per band; vector tiles as fallback |
| Licence ambiguity (OS attribution wording, Scottish Data Zones) | Medium | M0 confirms each in the register with evidence; no integration while `unverified` |
| Source churn (LAD 2026, ITL 2025, SIMD 2026, ONS corrections) | High | Pins, explicit vintage, `--update-pins` reviewed per release |
| Misleading cross-nation comparison | Medium | Nation guard; notices; no UK-wide deprivation scale |
| Repository growth | Medium | Budget in 6.2; per-LA partitions; founder decision if exceeded |
| Overloading Nomis | Low | One request at a time; cache and pins |
| Scope creep into all eight priorities at once | High | Milestones below, each shippable |

**Dependencies.** ONS Open Geography Portal, Nomis (Durham University for ONS), gov.uk (MHCLG, DfT),
Welsh Government, Scottish Government and NRS, NISRA. Founder: architecture approval, device
measurements, and acceptance at each gate.

---

## 9. Milestones and acceptance gates

Each milestone is its own pull request, passes `ci-ok`, ships on its own and needs founder approval
before the next starts.

| Milestone | Content | Gate |
|---|---|---|
| M0 Verification | Sources and licences into the register with evidence; confirm BFC route, OS attribution wording, Scottish and NI licences, small-number guidance, SIMD 2026 status; prototype simplification and TopoJSON on Brighton and Hove (data only, no UI) | Founder accepts the verification report |
| M1 Scheme and hierarchy | Geography scheme register and schemas, UK nations and local authorities (BUC), lookups; entity kind `stat_area` (ADR) | `stratum-data validate` clean; nesting and lookup tests |
| M2 Progressive loading | Height and viewport loading, partition index, registry contribution and withdrawal, selection, framing and search for upper levels | Budgets 6.2 met on a MacBook; founder's iPad check |
| M3 Small areas, England and Wales | Simplified LSOA and MSOA partitions; choropleth at small-area level | Partition budgets; browser tests; founder's iPad check |
| M4 Data, England and Wales | Population, IoD 2025 and WIMD 2025 (each within its nation), qualifications, tenure, age, migrant indicator, affordability, GVA at current prices | Values recomputed from sources in tests; registers complete |
| M5 Research integration | Project v2, level and nation guards, aggregation through lookups, Brighton and Hove template | End-to-end browser test; v1 projects still load |
| M6 Scotland and Northern Ireland | Data Zones and intermediate zones, their own indices once confirmed current | M0 items resolved for both nations |

---

## 10. Demonstration: Brighton and Hove

**Unit.** Brighton and Hove, unitary authority `E06000043`, South East England. *Measured*: 165 LSOAs,
33 MSOAs and 23 electoral wards (2025 lookup).

**Question.** How is income deprivation distributed across Brighton and Hove's neighbourhoods, and how
does it relate to educational attainment, housing tenure and age structure?

**Hypothesis (to be written by the researcher before looking).** An example: neighbourhoods with higher
shares of social renting have higher income-deprivation scores.

**Data and method**
- Outcome: the IoD 2025 **income domain** score, not the overall IMD. The overall index includes an
  education domain, so correlating it with qualifications would partly correlate the index with itself.
- Explanatory: Census 2021 TS067 (share with level 4 qualifications or above), TS054 (share socially
  rented, share privately rented) and TS007 (age structure), all LSOA 2021.
- Level: LSOA, n = 165, one nation, one vintage (LSOA 2021). Spearman and Pearson correlations with the
  existing statistics. Residual map; outliers listed, never removed.
- Context at local authority level: housing affordability ratio and GVA per head (current prices) for
  Brighton and Hove against comparators **the researcher chooses**. STRATUM does not publish
  "statistical neighbours": the common ones are a licensed product.

**Cautions the workspace will show**
- Two universities: student populations shape age, tenure and qualifications in several
  neighbourhoods, and Census 2021 took place during the pandemic.
- n = 165 neighbourhoods in one city: dependent observations; not generalisable to other places.
- Ecological fallacy; relative index; one edition only.

**Outputs.** LSOA choropleths of each variable with quantile classes and the boundary vintage printed;
a scatter plot; recorded results with data releases; a Markdown report with citations for MHCLG, ONS
Census 2021 via Nomis, and ONS boundaries with the OS attribution.

**What it proves.** Hierarchy navigation (UK → South East → Brighton and Hove → neighbourhood),
progressive loading at the small-area level, registry contribution, framing, search, a consistent level
and nation, source-traceable statistics and reproducible maps.

---

## 11. Not in Phase 4B

Spatial statistics (Moran's I, LISA), routing and travel-time modelling, user dataset import,
historical boundaries before 2021, and any paid or licensed data (for example OS MasterMap or CIPFA
comparators).

## 12. Decisions requested from the founder

1. The geography scheme register and the `stat_area` entity kind (section 2.1).
2. IDs from official codes with the vintage on the layer, not in the ID (2.3).
3. Self-simplified, per-local-authority partitions over vector tiles (2.4, 7).
4. The performance budgets and the repository growth limit (6.2).
5. England and Wales first; Scotland and Northern Ireland in M6 (9).
6. Transport accessibility deferred until a release newer than 2019 is found (3).
7. The Brighton and Hove investigation as the demonstration (10).

## 13. Sources consulted (2026-12-21)

- ONS, Open Geography Portal and ArcGIS services, owner `ONSGeography_data`: https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services (measurements in 2.2, 2.4 and 10)
- ONS geography licences: https://www.ons.gov.uk/methodology/geography/licences
- ONS statistical geographies: https://www.ons.gov.uk/methodology/geography/ukgeographies/statisticalgeographies
- LSOA 2021 boundaries (data.gov.uk): https://www.data.gov.uk/dataset/lower-layer-super-output-areas-december-2021-boundaries-ew-bfe-v10-and-rural-urban-classificati
- Nomis API: https://www.nomisweb.co.uk/api/v01/dataset/def.sdmx.json (dataset IDs in section 3); copyright: https://nmweb.dur.ac.uk/home/copyright.asp
- MHCLG, English indices of deprivation 2025: https://www.gov.uk/government/statistics/english-indices-of-deprivation-2025
- Welsh Government, WIMD 2025: https://www.gov.wales/welsh-index-multiple-deprivation-wimd-2025-technical-report/print
- Scottish Government, plans to update SIMD: https://blogs.gov.scot/statistics/2024/11/20/our-plans-to-update-the-scottish-index-of-multiple-deprivation/
- Scottish Government, Data Zone boundaries 2022: https://spatialdata.gov.scot/geonetwork/srv/api/records/f6656adf-b720-4612-ad5c-1d13eae94c8b
- NISRA, NIMDM 2017: https://www.nisra.gov.uk/statistics/deprivation-and-poverty/northern-ireland-multiple-deprivation-measure-2017-nimdm2017
- NISRA, Data Zones and Super Data Zones 2021: https://www.nisra.gov.uk/research-support/super-data-zones-census-2021
- ONS, regional GVA (balanced) by local authority: https://www.ons.gov.uk/economy/grossdomesticproductgdp/datasets/regionalgrossvalueaddedbalancedbyindustrylocalauthoritiesbyitl1region
- ONS, housing affordability in England and Wales 2025: https://www.ons.gov.uk/peoplepopulationandcommunity/housing/bulletins/housingaffordabilityinenglandandwales/2025
- ONS, small area population estimates: https://www.ons.gov.uk/peoplepopulationandcommunity/populationandmigration/populationestimates/bulletins/annualsmallareapopulationestimates/mid2025revisedmid2022tomid2024
- DfT, journey time statistics: https://www.gov.uk/government/collections/journey-time-statistics
