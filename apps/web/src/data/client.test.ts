import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DataLoadError, StaticDataClient } from "./client";
import { SchemaError, validateAs } from "./validation";

const dataRoot = resolve(__dirname, "../../../../data") + "/";

/** fetch that serves the repository's real data directory. */
const fsFetch = (async (input: string) => {
  const path = input.replace(/^\/data\//, "");
  try {
    const body = readFileSync(dataRoot + path, "utf8");
    return new Response(body, { status: 200 });
  } catch {
    return new Response("not found", { status: 404 });
  }
}) as unknown as typeof fetch;

describe("StaticDataClient against the committed catalogue", () => {
  const client = new StaticDataClient("/data", fsFetch);

  it("loads and validates the catalogue", async () => {
    const cat = await client.loadCatalog();
    expect(cat.manifests.map((m) => m.id).sort()).toEqual([
      "eia-oil-chokepoints", "gdelt-events-7d", "landsat-weld-2000", "nasa-black-marble", "nasa-blue-marble", "nasa-blue-marble-bathymetry", "natural-earth-ii", "ne-admin0-countries", "ne-ports",
      "stratum-entity-registry", "ucdp-candidate-events", "ucdp-ged-counts", "ucdp-ged-events", "unga-vote-agreement",
      "usgs-earthquakes-live", "usgs-earthquakes-m6", "wdi-indicators", "wikidata-igo-membership",
    ]);
    expect(cat.licenses.every((l) => l.verification.status)).toBe(true);
  });

  it("loads the country entity layer", async () => {
    const cat = await client.loadCatalog();
    const m = cat.manifests.find((x) => x.id === "ne-admin0-countries")!;
    const data = await client.loadEntityLayer(m);
    expect(data.entities).toHaveLength(242);
    expect(data.geometry.features).toHaveLength(242);
    const fra = data.entities.find((e) => e.id === "adm0:ne:FRA")!;
    expect(fra.identifiers.iso3166_1_alpha2).toBe("FR");
    expect(data.observations.every((o) => o.data_class === "estimated")).toBe(true);
  });

  it("stops loading an entity layer when aborted", async () => {
    const cat = await client.loadCatalog();
    const m = cat.manifests.find((x) => x.id === "ne-admin0-countries")!;
    const ctrl = new AbortController();
    ctrl.abort(new DOMException("cancelled", "AbortError"));
    await expect(client.loadEntityLayer(m, ctrl.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("reports HTTP failures as DataLoadError", async () => {
    await expect(new StaticDataClient("/nowhere", fsFetch).loadCatalog()).rejects.toBeInstanceOf(DataLoadError);
  });
});

describe("schema validation", () => {
  it("rejects a manifest with an unknown data class", () => {
    const m = JSON.parse(readFileSync(dataRoot + "catalog/layers/natural-earth-ii.manifest.json", "utf8"));
    m.data_class = "vibes";
    expect(() => validateAs("layer-manifest", m, "test")).toThrow(SchemaError);
  });
  it("rejects malformed entity ids", () => {
    expect(() =>
      validateAs("entity", { id: "France", kind: "adm0", name: "France", identifiers: {}, source_id: "x" }, "test"),
    ).toThrow(SchemaError);
  });
});

describe("Phase 2 partitions against the committed catalogue", () => {
  const client = new StaticDataClient("/data", fsFetch);

  it("loads a WDI series partition lazily and reads real observations", async () => {
    const { SeriesStore } = await import("./seriesStore");
    const cat = await client.loadCatalog();
    const store = new SeriesStore(client, () => cat);
    expect(store.size).toBe(0); // nothing loaded up front
    const s = await store.load("wdi.sp.pop.totl");
    expect(store.size).toBe(1);
    expect(s.variable.source_code).toBe("SP.POP.TOTL");
    expect(s.years[0]).toBe(1990);
    expect(s.value("adm0:ne:FRA", 2020)).toBeGreaterThan(60_000_000);
    expect(await store.load("wdi.sp.pop.totl")).toBe(s); // cached
    await expect(store.load("wdi.nope")).rejects.toThrow(/no series partition/);
  });

  it("loads one earthquake decade partition", async () => {
    const cat = await client.loadCatalog();
    const m = cat.manifests.find((x) => x.id === "usgs-earthquakes-m6")!;
    const doc = await client.loadEvents(m, m.encoding.partitions![2]!);
    expect(doc.key).toBe("2010s");
    expect(doc.events.every((e) => (e.attributes?.magnitude as number) >= 6)).toBe(true);
  });
});

describe("Phase 3 partitions against the committed catalogue", () => {
  const client = new StaticDataClient("/data", fsFetch);
  const manifest = async (id: string) => (await client.loadCatalog()).manifests.find((x) => x.id === id)!;

  it("expands and validates a GDELT columnar partition", async () => {
    const m = await manifest("gdelt-events-7d");
    const p = m.encoding.partitions![0]!;
    const events = await client.loadIntelEvents(m, p);
    expect(events).toHaveLength(p.records!);
    expect(events.every((e) => e.evidence_status === "reported" && e.data_class === "estimated")).toBe(true);
    // Country-level records carry no point.
    expect(events.filter((e) => e.location.precision === "country").every((e) => !e.location.point)).toBe(true);
    expect(events.every((e) => !("retrieved_at" in e))).toBe(true);
  });

  it("loads a UCDP month with documented, final records", async () => {
    const m = await manifest("ucdp-ged-events");
    const events = await client.loadIntelEvents(m, m.encoding.partitions![0]!);
    expect(events[0]!.category).toBe("organised-violence");
    expect(new Set(events.map((e) => e.evidence_status))).toEqual(new Set(["documented"]));
  });

  it("loads registry crosswalks, counts and one UN voting partition", async () => {
    const reg = await manifest("stratum-entity-registry");
    const cw = await client.loadRegistryPartition(reg, reg.encoding.partitions!.find((p) => p.role === "crosswalks")!);
    expect(cw.crosswalks!.map((c) => c.scheme).sort()).toEqual(["cameo_country", "cow", "fips_10_4", "gleditsch_ward"]);
    const counts = await manifest("ucdp-ged-counts");
    const doc = await client.loadEventCounts(counts, counts.encoding.partitions![0]!);
    expect(doc.resolution).toBe("month");
    const vote = await manifest("unga-vote-agreement");
    const fra = vote.encoding.partitions!.find((p) => p.subject_id === "adm0:ne:FRA")!;
    const rels = await client.loadRelationships(vote, fra);
    expect(rels.every((r) => r.subject_id === "adm0:ne:FRA" && r.weight! >= 0 && r.weight! <= 1)).toBe(true);
    expect(vote.encoding.relationship_types![0]!.not_to_be_read_as).toMatch(/not an alliance/);
  });

  it("rejects a columnar partition from another layer", async () => {
    const m = await manifest("gdelt-events-7d");
    const other = await manifest("ucdp-ged-events");
    await expect(client.loadIntelEvents(other, { ...m.encoding.partitions![0]!, role: "intel-events" })).rejects.toThrow(/does not belong/);
  });
});

describe("Phase 3.V: attribution and asset search over the committed catalogue", () => {
  const client = new StaticDataClient("/data", fsFetch);

  it("gives every layer an attribution, a registered source and a registered licence (correction 1)", async () => {
    const cat = await client.loadCatalog();
    for (const m of cat.manifests) {
      expect(m.attribution.trim(), m.id).not.toBe("");
      for (const s of m.source_ids) expect(cat.sources.some((x) => x.id === s), `${m.id} source ${s}`).toBe(true);
      for (const l of m.license_ids) expect(cat.licenses.some((x) => x.id === l), `${m.id} licence ${l}`).toBe(true);
    }
    const { attributions } = await import("../ui/SourcesPanel");
    const listed = attributions(cat.manifests).flatMap(([, layers]) => layers);
    expect(listed.sort()).toEqual(cat.manifests.map((m) => m.title).sort());
  });

  it("finds ports and chokepoints without their layers being loaded (search metadata)", async () => {
    const { loadAssetIndex, resetAssetIndex } = await import("../search/assetIndex");
    resetAssetIndex();
    const cat = await client.loadCatalog();
    const { index, layerOf } = await loadAssetIndex(cat, client);
    const suez = index.search("suez", 5).map((h) => h.entity);
    expect(suez[0]?.id).toBe("infrastructure:eia:suez-canal-sumed");
    expect(layerOf.get(suez[0]!.id)).toBe("eia-oil-chokepoints");
    const rotterdam = index.search("rotterdam", 3)[0]?.entity;
    expect(rotterdam?.attributes?.category).toBe("port");
    expect(layerOf.get(rotterdam!.id)).toBe("ne-ports");
    expect(rotterdam?.parent_ids).toEqual(["adm0:ne:NLD"]);
  });
});
