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
      "nasa-blue-marble", "natural-earth-ii", "ne-admin0-countries", "usgs-earthquakes-live", "usgs-earthquakes-m6", "wdi-indicators",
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
