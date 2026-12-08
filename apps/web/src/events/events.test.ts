/** USGS feed adapter and event filters. Features below are SYNTHETIC test fixtures. */
import { describe, expect, it } from "vitest";
import { depthClass, partitionsInWindow, passes, pixelSize } from "./filter";
import { featureToEvent, fetchLiveFeed, parseFeed } from "./usgsFeed";

const feature = (id: string, time: number, mag: number | null, extra: Record<string, unknown> = {}) => ({
  type: "Feature", id, geometry: { type: "Point", coordinates: [142.4, 38.3, 29] },
  properties: { mag, magType: "mww", place: "Synthetic place", time, updated: time, url: `https://example.test/${id}`, status: "reviewed", net: "us", tsunami: 0, sig: 500, type: "earthquake", ...extra },
});

describe("USGS feed adapter", () => {
  it("converts features to schema-valid events with the snapshot's attribute names", () => {
    const ev = featureToEvent(feature("x1", 0, 6.2))!;
    expect(ev.time).toEqual({ instant: "1970-01-01T00:00:00.000Z", precision: "second" });
    expect(ev.location).toEqual([142.4, 38.3]);
    expect(ev.attributes).toMatchObject({ magnitude: 6.2, depth_km: 29, review_status: "reviewed" });
  });
  it("skips invalid or deleted features instead of repairing them", () => {
    const r = parseFeed({ type: "FeatureCollection", metadata: { generated: 1000 }, features: [
      feature("ok", 2000, 5), feature("del", 1000, 5, { status: "deleted" }), { id: "bad" },
    ] }, "2030-01-01T00:00:00.000Z");
    expect(r.events.map((e) => e.id)).toEqual(["ok"]);
    expect(r.skipped).toBe(2);
    expect(r.generated).toBe("1970-01-01T00:00:01.000Z");
    expect(() => parseFeed({ nope: true }, "")).toThrow(/FeatureCollection/);
  });
  it("reports network failures and honours cancellation", async () => {
    const failing = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await expect(fetchLiveFeed("https://x.test", new AbortController().signal, failing)).rejects.toThrow(/Network error/);
    const ctrl = new AbortController();
    const hanging = ((_u: string, init?: RequestInit) =>
      new Promise((_, rej) => init?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))))) as unknown as typeof fetch;
    const p = fetchLiveFeed("https://x.test", ctrl.signal, hanging);
    ctrl.abort(new DOMException("cancelled", "AbortError"));
    await expect(p).rejects.toThrow(/cancelled/);
    await expect(fetchLiveFeed("https://x.test", new AbortController().signal, hanging, 20)).rejects.toThrow(/did not respond/);
  });
});

describe("event filters", () => {
  const ev = featureToEvent(feature("e", Date.UTC(2011, 2, 11), 9.1))!;
  it("filters by magnitude and half-open time window", () => {
    expect(passes(ev, { minMagnitude: 9, from: null, to: null })).toBe(true);
    expect(passes(ev, { minMagnitude: 9.2, from: null, to: null })).toBe(false);
    expect(passes(ev, { minMagnitude: 0, from: "2011-01-01T00:00:00Z", to: "2012-01-01T00:00:00Z" })).toBe(true);
    expect(passes(ev, { minMagnitude: 0, from: "2012-01-01T00:00:00Z", to: null })).toBe(false);
  });
  it("classifies depth, sizes symbols and selects partitions", () => {
    expect([depthClass(10), depthClass(70), depthClass(301), depthClass(null)]).toEqual(["shallow", "intermediate", "deep", "unknown"]);
    expect(pixelSize(9.5)).toBe(20);
    expect(pixelSize(1)).toBe(4);
    const parts = [{ key: "1990s", start: "1990-01-01", end: "1999-12-31" }, { key: "2000s", start: "2000-01-01", end: "2009-12-31" }];
    expect(partitionsInWindow(parts, "2000-01-01T00:00:00Z", "2001-01-01T00:00:00Z").map((p) => p.key)).toEqual(["2000s"]);
    expect(partitionsInWindow(parts, null, null)).toHaveLength(2);
  });
});
