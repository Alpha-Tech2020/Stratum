import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { entityRegistry } from "../data/runtime";
import type { GeoEntity, LayerManifest } from "../data/types";
import { useStratum } from "../state/store";
import { EntityRegistry, REGISTRY_LAYER } from "./registry";

// SYNTHETIC entities: invented units for tests only.
const unit = (code: string, name: string, extra: Partial<GeoEntity> = {}): GeoEntity =>
  ({ id: `adm0:test:${code}`, kind: "adm0", name, identifiers: {}, source_id: "synthetic", ...extra });
const A = unit("A", "Testland", { identifiers: { iso3166_1_alpha3: "TST" } });
const B = unit("B", "Alphaland"); // no ISO code
const port = unit("P", "Testport", { id: "infrastructure:test:P", kind: "infrastructure", parent_ids: [A.id] });

describe("EntityRegistry ownership (ADR-043)", () => {
  const manifest = { id: REGISTRY_LAYER, encoding: { partitions: [{ key: "places", path: "p", role: "entities" }] } } as unknown as LayerManifest;
  const loaded = vi.fn(async () => ({ layer_id: REGISTRY_LAYER, key: "places", entities: [unit("C", "Registry place"), { ...A, name: "Impostor" }] }));
  let reg: EntityRegistry;
  beforeEach(() => {
    loaded.mockClear();
    reg = new EntityRegistry({ loadRegistryPartition: loaded as never }, () => manifest);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("announces each change once and returns exactly the withdrawn ids", () => {
    const heard = vi.fn();
    reg.subscribe(heard);
    reg.contribute("countries", [A, B]);
    reg.contribute("ports", [port]);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(reg.withdraw("ports")).toEqual([port.id]);
    expect(heard).toHaveBeenCalledTimes(3);
    expect(reg.withdraw("ports")).toEqual([]); // nothing left: no announcement
    expect(heard).toHaveBeenCalledTimes(3);
    expect(reg.get(port.id)).toBeUndefined();
    expect(reg.name(port.id)).toBe(port.id); // never a guess
    expect(reg.get(A.id)).toBe(A);
    expect(loaded).not.toHaveBeenCalled(); // contributing and reading never download
  });

  it("refuses a second owner, whichever arrives first", async () => {
    reg.contribute("countries", [A]);
    reg.contribute("other", [{ ...A, name: "Impostor" }, B]);
    expect(reg.name(A.id)).toBe("Testland");
    expect(reg.ownerOf(A.id)).toBe("countries");
    expect(reg.ownerOf(B.id)).toBe("other");
    await reg.load();
    expect(reg.name(A.id)).toBe("Testland");
    expect(reg.ownerOf("adm0:test:C")).toBe(REGISTRY_LAYER);
    reg.contribute("late", [unit("C", "Impostor")]);
    expect(reg.name("adm0:test:C")).toBe("Registry place");
    expect(console.error).toHaveBeenCalledTimes(3);
  });

  it("lists countries by name, finds children, and searches name, code and units without a code", () => {
    reg.contribute("countries", [A, B]);
    reg.contribute("ports", [port]);
    expect(reg.countries().map((e) => e.name)).toEqual(["Alphaland", "Testland"]);
    expect(reg.countries()).toBe(reg.countries()); // stable between changes
    expect(reg.childrenOf(A.id)).toEqual([port]);
    expect(reg.ofKind("infrastructure")).toEqual([port]);
    expect(reg.placeIndex().search("TST")[0]!.entity.id).toBe(A.id);
    expect(reg.placeIndex().search("alpha")[0]!.entity.id).toBe(B.id);
    reg.withdraw("countries");
    expect(reg.placeIndex().search("TST")).toEqual([]);
  });
});

describe("the store holds no entity records (ADR-043, stage 5)", () => {
  const s = () => useStratum.getState();
  afterEach(() => {
    for (const l of ["t-countries", "t-ports"]) s().forgetEntities(entityRegistry.withdraw(l));
  });
  /** Every value reachable from store state within a few levels, to find any copied record. */
  const reachable = (v: unknown, depth = 4, seen = new Set<unknown>()): unknown[] => {
    if (depth < 0 || v === null || typeof v !== "object" || seen.has(v)) return [];
    seen.add(v);
    const kids = v instanceof Map ? [...v.values(), ...v.keys()] : v instanceof Set ? [...v] : Array.isArray(v) ? v : Object.values(v);
    return [v, ...kids.flatMap((k) => reachable(k, depth - 1, seen))];
  };
  it("after contributions, no record, record copy or index is in store state; only the version moves", () => {
    const v0 = s().registryVersion;
    entityRegistry.contribute("t-countries", [A, B]);
    entityRegistry.contribute("t-ports", [port]);
    expect(s().registryVersion).toBe(v0 + 2); // one notification per change
    const state = s() as unknown as Record<string, unknown>;
    for (const k of ["entities", "searchIndex", "entityLayer", "syncRegistry", "addEntities", "removeEntities"]) expect(state).not.toHaveProperty(k);
    const values = reachable(Object.fromEntries(Object.entries(state).filter(([, x]) => typeof x !== "function")));
    const ids = new Set([A.id, B.id, port.id]);
    expect(values.filter((x) => [A, B, port].includes(x as GeoEntity))).toEqual([]);
    expect(values.filter((x) => typeof x === "object" && x !== null && ids.has((x as { id?: string }).id ?? "") && "kind" in x)).toEqual([]);
    expect(values.filter((x) => x === entityRegistry.placeIndex())).toEqual([]);
    s().forgetEntities(entityRegistry.withdraw("t-ports"));
    expect(s().registryVersion).toBe(v0 + 3);
  });
  it("releasing a layer prunes selection, comparison and observations of its entities only", () => {
    entityRegistry.contribute("t-countries", [A]);
    entityRegistry.contribute("t-ports", [port]);
    const ob = (entity_id: string) => ({ entity_id, variable: "v", value: 1, time: { instant: "2000-01-01" }, data_class: "observed" as const, source_id: "synthetic" });
    s().addObservations([ob(A.id), ob(port.id)]);
    s().setSelected(port.id);
    s().toggleCompare(A.id);
    s().toggleCompare(port.id);
    s().forgetEntities(entityRegistry.withdraw("t-ports"));
    expect(s().selectedId).toBeNull();
    expect(s().compare).toEqual([A.id]);
    expect([...s().observations.keys()]).toEqual([A.id]);
  });
});

describe("entity records cannot return to the store", () => {
  it("the store declares no entity record, index or copy of them", () => {
    // code only: comments may name the registry
    const src = readFileSync(join(__dirname, "../state/store.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(src).not.toMatch(/\b(entities|searchIndex|entityLayer)\s*[:?]/);
    expect(src).not.toMatch(/\b(GeoEntity|EntitySearchIndex|EntityRegistry)\b/);
    expect(src).not.toMatch(/\b(syncRegistry|addEntities|removeEntities)\b/);
  });
  it("browser tests read entity records from the registry, not the store", () => {
    const dir = join(__dirname, "../../e2e");
    const offenders = readdirSync(dir).filter((f) => f.endsWith(".ts"))
      .filter((f) => /getState\(\)[^;]*\.(entities|searchIndex|entityLayer)\b|\bs\.(entities|searchIndex|entityLayer)\b/.test(readFileSync(join(dir, f), "utf8")));
    expect(offenders).toEqual([]);
  });
  it("entity records are read only through the registry", () => {
    const root = join(__dirname, "..");
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
    const offenders = files(root)
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f) && !f.endsWith("state/store.ts"))
      .filter((f) => /\b(s|st|state|store\(\)|getState\(\))\.(entities|searchIndex|entityLayer)\b/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
