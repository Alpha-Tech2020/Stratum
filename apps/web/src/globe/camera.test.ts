import { describe, expect, it } from "vitest";
import { bboxCentre, ensureSpan, insetScale, padBBox, selectionIntent } from "./camera";

describe("padBBox", () => {
  it("pads a normal box", () => {
    const [w, s, e, n] = padBBox([0, 0, 10, 10], 0.1);
    expect([w, s, e, n]).toEqual([-1, -1, 11, 11]);
  });
  it("keeps antimeridian-crossing boxes crossing", () => {
    const [w, , e] = padBBox([170, -20, -170, -10], 0.1);
    expect(w).toBeGreaterThan(e);
    expect(w).toBeCloseTo(168);
    expect(e).toBeCloseTo(-168);
  });
  it("clamps near-global boxes", () => expect(padBBox([-180, -90, 180, -60])).toEqual([-180, -90, 180, -55.5]));
});

describe("ensureSpan", () => {
  it("leaves boxes of at least the minimum alone", () => expect(ensureSpan([0, 0, 10, 10])).toEqual([0, 0, 10, 10]));
  it("grows a city-state about its centre to the minimum", () => {
    const [w, s, e, n] = ensureSpan([12.44, 41.9, 12.46, 41.91], 3);
    expect(e - w).toBeCloseTo(3);
    expect(n - s).toBeCloseTo(3);
    expect((w + e) / 2).toBeCloseTo(12.45);
    expect((s + n) / 2).toBeCloseTo(41.905);
  });
  it("stays antimeridian-safe", () => {
    const [w, , e] = ensureSpan([179.5, -1, 179.9, 1], 3);
    expect(w).toBeCloseTo(178.2);
    expect(e).toBeCloseTo(-178.8);
  });
});

describe("selectionIntent: one camera rule for every way of selecting", () => {
  const isCountry = (id: string) => id.startsWith("adm0:");
  const st = (selectedId: string | null, extra: Partial<{ selectedEvent: unknown; selectedIntel: unknown }> = {}) => ({ selectedId, selectedEvent: null, selectedIntel: null, ...extra });
  it("frames a newly selected country", () => expect(selectionIntent(st(null), st("adm0:ne:FRA"), isCountry)).toEqual({ kind: "frame", id: "adm0:ne:FRA" }));
  it("goes from one country straight to the next, not via the planetary view", () =>
    expect(selectionIntent(st("adm0:ne:FRA"), st("adm0:ne:JPN"), isCountry)).toEqual({ kind: "frame", id: "adm0:ne:JPN" }));
  it("returns to the planetary view when a country is deselected", () => expect(selectionIntent(st("adm0:ne:FRA"), st(null), isCountry)).toEqual({ kind: "home" }));
  it("does nothing when the selection did not change (hover and other updates)", () => expect(selectionIntent(st("adm0:ne:FRA"), st("adm0:ne:FRA"), isCountry)).toBeNull());
  it("leaves ports and chokepoints as they were", () => {
    expect(selectionIntent(st(null), st("port:wpi:1"), isCountry)).toBeNull();
    expect(selectionIntent(st("port:wpi:1"), st(null), isCountry)).toBeNull();
    expect(selectionIntent(st("adm0:ne:NLD"), st("port:wpi:1"), isCountry)).toBeNull();
  });
  it("does not go home when an event took over the selection", () => {
    expect(selectionIntent(st("adm0:ne:FRA"), st(null, { selectedEvent: {} }), isCountry)).toBeNull();
    expect(selectionIntent(st("adm0:ne:FRA"), st(null, { selectedIntel: {} }), isCountry)).toBeNull();
  });
});

describe("wide extents", () => {
  it("finds the centre of an antimeridian-crossing box", () => {
    expect(bboxCentre([170, -20, -170, 0])).toMatchObject({ lon: -180, lat: -10, width: 20 });
    expect(bboxCentre([27.35, 41.2, 180, 77.73]).lon).toBeCloseTo(103.675, 3);
  });
  it("raises the camera by the share of the canvas covered by panels", () => {
    expect(insetScale({ top: 0, right: 0, bottom: 0, left: 0 }, { width: 1600, height: 900 })).toBe(1);
    expect(insetScale({ top: 90, right: 400, bottom: 0, left: 400 }, { width: 1600, height: 900 })).toBeCloseTo(2);
  });
});
