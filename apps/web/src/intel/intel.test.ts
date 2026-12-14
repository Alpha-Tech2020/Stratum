import { describe, expect, it, vi } from "vitest";
import type { GeoEntity, IntelEvent, LayerManifest, Partition } from "../data/types";
import { IntelEventStore } from "./eventStore";
import { EMPTY_FILTER, compareNewestFirst, matchesIntel } from "./filter";
import { EntityRegistry } from "./registry";
import { windowInterval } from "./time";

/** Synthetic records and manifests below are test fixtures, not real data. */
function ev(id: string, occurred: IntelEvent["occurred"], extra: Partial<IntelEvent> = {}): IntelEvent {
  return {
    schema_version: "intel-event/1.0", id: `test:${id}`, provider_id: "test", provider_event_id: id, category: "protest",
    source_classification: { scheme: "test", code: "1" }, title: `Event ${id}`, occurred,
    location: { precision: "settlement", point: [0, 0], country_id: "adm0:ne:FRA" }, evidence_status: "reported",
    revision_status: "final", sources: [], data_class: "estimated", license_id: "x", attribution: "test", ...extra,
  };
}

const part = (key: string, start: string, end: string): Partition => ({ key, path: `p/${key}.json`, role: "intel-events", start, end });
const manifest = {
  id: "test-events",
  encoding: { format: "stratum-intel-events", partitions: [part("2024-01", "2024-01-01", "2024-01-31"), part("2024-02", "2024-02-01", "2024-02-29"), part("2024-03", "2024-03-01", "2024-03-31")] },
} as unknown as LayerManifest;

describe("intel filter", () => {
  const a = ev("a", { instant: "2024-01-10", precision: "day" });
  const b = ev("b", { instant: "2024-01-01", precision: "month" }, { category: "diplomatic", evidence_status: "documented" });
  it("filters by window, category, evidence, country, entity and text", () => {
    const jan10 = windowInterval({ from: "2024-01-10", to: "2024-01-11" });
    expect(matchesIntel(a, EMPTY_FILTER, jan10)).toBe(true);
    expect(matchesIntel(b, EMPTY_FILTER, jan10)).toBe(true); // month-precision overlaps the day
    expect(matchesIntel(a, { ...EMPTY_FILTER, categories: ["diplomatic"] }, null)).toBe(false);
    expect(matchesIntel(b, { ...EMPTY_FILTER, evidence: ["documented"] }, null)).toBe(true);
    expect(matchesIntel(a, { ...EMPTY_FILTER, countries: ["adm0:ne:DEU"] }, null)).toBe(false);
    expect(matchesIntel(a, { ...EMPTY_FILTER, entity: "adm0:ne:FRA" }, null)).toBe(true);
    expect(matchesIntel(a, { ...EMPTY_FILTER, query: "event A" }, null)).toBe(true);
    expect(matchesIntel(a, { ...EMPTY_FILTER, query: "zzz" }, null)).toBe(false);
  });
  it("orders newest first", () => {
    expect([b, a].sort(compareNewestFirst).map((e) => e.provider_event_id)).toEqual(["a", "b"]);
  });
});

describe("IntelEventStore", () => {
  it("loads only partitions in the window, cancels stale loads and reports coverage", async () => {
    const signals: Record<string, AbortSignal> = {};
    const loadIntelEvents = vi.fn((_m: LayerManifest, p: Partition, signal?: AbortSignal) => {
      signals[p.key] = signal!;
      return new Promise<IntelEvent[]>((resolve, reject) => {
        if (p.key === "2024-01") resolve([ev("a", { instant: "2024-01-10", precision: "day" })]);
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        if (p.key === "2024-03") setTimeout(() => resolve([ev("c", { instant: "2024-03-02", precision: "day" })]), 5);
      });
    });
    const store = new IntelEventStore({ loadIntelEvents });
    const pending = store.ensure(manifest, { from: "2024-02-01", to: "2024-03-01" }); // February: never resolves
    expect(store.status(manifest)).toMatchObject({ wanted: 1, loading: 1 });
    await store.ensure(manifest, { from: "2024-03-01", to: "2024-04-01" });
    expect(signals["2024-02"]!.aborted).toBe(true); // stale request cancelled
    await pending;
    expect(store.events("test-events").map((e) => e.provider_event_id)).toEqual(["c"]);
    expect(store.held("test-events")).toEqual(["2024-03"]);
    await store.ensure(manifest, { from: "2025-01-01", to: "2025-02-01" });
    expect(store.status(manifest).outOfCoverage).toBe(true);
    expect(store.events("test-events")).toEqual([]);
  });

  it("records failures per partition and retries them", async () => {
    let fail = true;
    const store = new IntelEventStore({
      loadIntelEvents: async () => {
        if (fail) throw new Error("HTTP 500");
        return [ev("a", { instant: "2024-01-10", precision: "day" })];
      },
    });
    const w = { from: "2024-01-01", to: "2024-02-01" };
    await store.ensure(manifest, w);
    expect(store.status(manifest).failed).toEqual([{ key: "2024-01", error: "HTTP 500" }]);
    fail = false;
    await store.ensure(manifest, w);
    expect(store.status(manifest)).toMatchObject({ ready: 1, failed: [] });
  });

  it("rejects when the caller aborts", async () => {
    const store = new IntelEventStore({ loadIntelEvents: () => new Promise(() => undefined) });
    const c = new AbortController();
    const p = store.ensure(manifest, { from: "2024-01-01", to: "2024-02-01" }, c.signal);
    c.abort(new Error("hidden"));
    await expect(p).rejects.toThrow("hidden");
  });
});

describe("EntityRegistry", () => {
  const country: GeoEntity = { id: "adm0:ne:FRA", kind: "adm0", name: "France", identifiers: {}, source_id: "ne" };
  const reg = new EntityRegistry(
    {
      loadRegistryPartition: async (_m, p) =>
        p.key === "crosswalks"
          ? {
            layer_id: "r", key: "crosswalks",
            crosswalks: [{ scheme: "fips_10_4", label: "FIPS", source_id: "s", method: "m", mappings: { FR: "adm0:ne:FRA" },
              ambiguous: [{ code: "XX", candidates: ["adm0:ne:A", "adm0:ne:B"], reason: "two units" }], unmatched: [{ code: "YY", reason: "no unit" }] }],
          }
          : { layer_id: "r", key: "actors", entities: [{ id: "actor:ucdp:3", kind: "actor", name: "Government of X", aliases: ["X govt"], identifiers: {}, source_id: "ucdp" }] },
    },
    () => ({ id: "r", encoding: { partitions: [{ key: "crosswalks", path: "c", role: "crosswalks" }, { key: "actors", path: "a", role: "entities" }] } }) as unknown as LayerManifest,
    () => new Map([[country.id, country]]),
  );
  it("resolves codes only through crosswalks and never guesses names", async () => {
    await reg.load();
    expect(reg.resolve("fips_10_4", "FR")).toEqual({ status: "mapped", id: "adm0:ne:FRA" });
    expect(reg.resolve("fips_10_4", "XX")).toMatchObject({ status: "ambiguous", candidates: ["adm0:ne:A", "adm0:ne:B"] });
    expect(reg.resolve("fips_10_4", "YY")).toMatchObject({ status: "unmatched" });
    expect(reg.resolve("fips_10_4", "ZZ")).toEqual({ status: "unknown" });
    expect(reg.name("adm0:ne:FRA")).toBe("France");
    expect(reg.name("actor:ucdp:999")).toBe("actor:ucdp:999");
    expect(reg.search("x govt").map((e) => e.id)).toEqual(["actor:ucdp:3"]);
  });
});

describe("yearlyCounts", () => {
  it("sums monthly counts by year and category, keeping zero years", async () => {
    const { yearlyCounts } = await import("./reference");
    const doc = {
      layer_id: "x", key: "monthly", resolution: "month" as const,
      times: ["2020-01", "2020-02", "2021-01", "2022-12"],
      categories: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      counts: { "adm0:ne:AAA": [[0, 0, 2], [1, 0, 3], [1, 1, 1], [3, 1, 4]] as [number, number, number][] },
      data_class: "observed" as const, source_id: "s", definition: "d",
    };
    const y = yearlyCounts(doc, "adm0:ne:AAA");
    expect(y.years).toEqual([2020, 2021, 2022]);
    expect(y.byCat).toEqual([[5, 0, 0], [1, 0, 4]]);
    expect(y.total).toEqual([6, 0, 4]);
    expect(yearlyCounts(doc, "adm0:ne:ZZZ").total).toEqual([0, 0, 0]);
  });
});

describe("IntelEventStore.release", () => {
  it("does not notify when nothing is held (avoids update loops)", () => {
    const store = new IntelEventStore({ loadIntelEvents: vi.fn() });
    const fn = vi.fn();
    store.subscribe(fn);
    store.release("not-loaded");
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("IntelEventStore notifications (feed and globe read the same records)", () => {
  it("never exposes records or failures that subscribers have not been told about", async () => {
    // Regression (Phase 3.1A): in a window of several partitions, each one became readable
    // as it arrived but subscribers were told only after the slowest. A camera move then
    // redrew the globe with records the feed did not list.
    const settle: Record<string, { ok(): void; fail(): void }> = {};
    const store = new IntelEventStore({
      loadIntelEvents: (_m, p) =>
        new Promise((resolve, reject) => {
          settle[p.key] = {
            ok: () => resolve([ev(p.key, { instant: `${p.key}-10`, precision: "day" })]),
            fail: () => reject(new Error("HTTP 500")),
          };
        }),
    });
    const read = () => ({ events: store.events("test-events").map((e) => e.provider_event_id), status: store.status(manifest) });
    let told = read(); // what a subscriber that reads on every notification (the feed) shows
    store.subscribe(() => (told = read()));
    const flush = () => new Promise((r) => setTimeout(r, 0));

    const all = store.ensure(manifest, { from: "2024-01-01", to: "2024-04-01" });
    expect(told).toEqual(read());
    settle["2024-02"]!.ok();
    await flush();
    expect(read().events).toEqual(["2024-02"]);
    expect(told).toEqual(read());
    settle["2024-03"]!.fail();
    await flush();
    expect(read().status).toMatchObject({ loading: 1, ready: 1, failed: [{ key: "2024-03" }] });
    expect(told).toEqual(read());
    settle["2024-01"]!.ok();
    await all;
    expect(told.events).toEqual(["2024-01", "2024-02"]);

    // A window whose partitions are already held changes what is readable without any load.
    void store.ensure(manifest, { from: "2024-01-01", to: "2024-02-01" });
    expect(read().events).toEqual(["2024-01"]);
    expect(told).toEqual(read());
  });
});
