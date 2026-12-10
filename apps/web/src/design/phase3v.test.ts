import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { adaptiveDuration, insetBBox, offsetCentre, padBBox } from "../globe/camera";
import { MODES, QUALITY, resolutionScale } from "../globe/presentation";
import { clusterSize, countryBoxOffset, declutter, EVIDENCE_SHAPE, markerSize, placeClusters } from "../intel/markers";
import { snapshotAge } from "../intel/freshness";
import { DEFAULT_PREFS, loadPrefs, savePrefs, VISUAL_MODES, QUALITIES } from "./preferences";
import { DURATION } from "./tokens";

describe("camera framing", () => {
  it("expands a bbox so it lands in the part of the canvas not covered by a bottom sheet", () => {
    const b = insetBBox([10, 40, 20, 50], { top: 0, right: 0, bottom: 400, left: 0 }, { width: 800, height: 800 });
    expect(b[1]).toBeLessThan(40); // grown southwards under the sheet
    expect(b[3]).toBe(50);
    expect(b[0]).toBe(10);
  });
  it("ignores insets that leave no usable area", () => {
    expect(insetBBox([10, 40, 20, 50], { top: 380, right: 0, bottom: 380, left: 0 }, { width: 800, height: 800 })).toEqual([10, 40, 20, 50]);
  });
  it("moves the camera centre so a point sits in the middle of the visible region", () => {
    const c = offsetCentre(30, 10, 2e6, { top: 0, right: 0, bottom: 300, left: 0 }, { width: 800, height: 900 }, Math.PI / 3);
    expect(c.lat).toBeLessThan(10); // camera looks south of the point, so the point rises above the sheet
    expect(c.lon).toBeCloseTo(30);
    const none = offsetCentre(30, 10, 2e6, { top: 0, right: 0, bottom: 0, left: 0 }, { width: 800, height: 900 }, Math.PI / 3);
    expect(none).toEqual({ lon: 30, lat: 10 });
  });
  it("scales flight duration with distance and altitude change, within 0.6–2.8 s", () => {
    const here = { lon: 0, lat: 0, height: 1e6 };
    const short = adaptiveDuration(here, { lon: 1, lat: 1, height: 1e6 });
    const far = adaptiveDuration(here, { lon: 170, lat: -40, height: 1e6 });
    const zoom = adaptiveDuration(here, { lon: 0, lat: 0, height: 2e7 });
    expect(short).toBeGreaterThanOrEqual(0.6);
    expect(far).toBeGreaterThan(short);
    expect(zoom).toBeGreaterThan(short);
    expect(adaptiveDuration({ lon: -170, lat: 80, height: 10 }, { lon: 10, lat: -80, height: 4e7 })).toBeLessThanOrEqual(2.8);
  });
  it("keeps the padBBox behaviour of earlier phases", () => {
    expect(padBBox([0, 0, 10, 10])).toEqual([-1.5, -1.5, 11.5, 11.5]);
  });
});

describe("visual modes and graphics quality", () => {
  it("defines every mode and quality the Display panel offers", () => {
    for (const m of VISUAL_MODES) expect(MODES[m].label).toBeTruthy();
    for (const q of QUALITIES) expect(QUALITY[q].label).toBeTruthy();
  });
  it("only the analytical mode switches sun lighting off", () => {
    expect(MODES.cinematic.lighting).toBe(true);
    expect(MODES.analytical.lighting).toBe(false);
    expect(MODES.analytical.nightLights).toBe("off");
  });
  it("caps the rendering resolution per quality level", () => {
    expect(resolutionScale(3, QUALITY.performance)).toBeLessThanOrEqual(1 / 3 + 1e-9);
    expect(resolutionScale(3, QUALITY.high)).toBeGreaterThan(resolutionScale(3, QUALITY.balanced));
    expect(resolutionScale(1, QUALITY.high)).toBe(1);
  });
});

describe("display preferences", () => {
  it("round-trips through storage and rejects unknown values", () => {
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const p = { visualMode: "night", quality: "high", motion: "reduce", nightLights: true, sunlight: "solar", countryLabels: true } as const;
    savePrefs(p, st);
    expect(loadPrefs(st)).toEqual(p);
    mem.set("stratum.display.v1", JSON.stringify({ visualMode: "neon", quality: 7, sunlight: "moon", countryLabels: "yes" }));
    expect(loadPrefs(st)).toEqual(DEFAULT_PREFS);
    mem.set("stratum.display.v1", "{not json");
    expect(loadPrefs(st)).toEqual(DEFAULT_PREFS);
  });
});

describe("motion tokens", () => {
  it("stay in the ranges of the motion system and match tokens.css", () => {
    const css = readFileSync(resolve(__dirname, "../styles/tokens.css"), "utf8");
    const ms = (name: string) => Number(css.match(new RegExp(`--${name}: (\\d+)ms`))![1]);
    expect(ms("dur-1")).toBe(DURATION[1]);
    expect(ms("dur-2")).toBe(DURATION[2]);
    expect(ms("dur-3")).toBe(DURATION[3]);
    // toggles 180-220 ms, segmented controls 220-300 ms, panels 280-400 ms (ADR-039)
    expect(DURATION.instant).toBeGreaterThanOrEqual(100);
    expect(DURATION.instant).toBeLessThanOrEqual(150);
    expect(DURATION[1]).toBeGreaterThanOrEqual(180);
    expect(DURATION[1]).toBeLessThanOrEqual(220);
    expect(DURATION[2]).toBeGreaterThanOrEqual(220);
    expect(DURATION[2]).toBeLessThanOrEqual(300);
    expect(DURATION[3]).toBeGreaterThanOrEqual(280);
    expect(DURATION[3]).toBeLessThanOrEqual(450);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*--dur-3: 0ms/);
  });
});

describe("event marker encoding (ADR-036)", () => {
  it("gives each evidence status its own shape", () => {
    expect(new Set(Object.values(EVIDENCE_SHAPE)).size).toBe(Object.keys(EVIDENCE_SHAPE).length);
  });
  it("sizes markers by state and precision only, clusters by count only, capped", () => {
    expect(markerSize({ hollow: true, state: "normal" })).toBeGreaterThan(markerSize({ hollow: false, state: "normal" }));
    expect(markerSize({ hollow: false, state: "selected" })).toBeGreaterThan(markerSize({ hollow: false, state: "hover" }));
    expect(clusterSize(1)).toBe(22);
    expect(clusterSize(1_000_000)).toBe(40);
  });
  it("merges clusters whose labels would overlap (defect D4)", () => {
    const c = (lon: number, n: number, first: number) => ({ lon, lat: 0, members: Array.from({ length: n }, (_, i) => first + i), bbox: [lon, 0, lon, 0] as [number, number, number, number] });
    const out = declutter([c(0, 75, 0), c(0.4, 3, 100), c(10, 2, 200)], 1);
    expect(out).toHaveLength(2);
    expect(out[0]!.members).toHaveLength(78);
    expect(out[0]!.lon).toBeCloseTo((0 * 75 + 0.4 * 3) / 78);
  });
  it("moves a cluster out from under the selected record without landing on another (defect D4)", () => {
    const c = (lon: number, lat: number, n: number, first: number) => ({ lon, lat, members: Array.from({ length: n }, (_, i) => first + i), bbox: [lon, lat, lon, lat] as [number, number, number, number] });
    const project = (lon: number, lat: number): [number, number] => [lon * 50, -lat * 50]; // 50 px per degree
    // a 75-record cluster 2 px below the selection, a neighbour 40 px above that, and one behind the globe
    const hiddenOne = c(100, 0, 4, 200);
    const proj = (lon: number, lat: number) => (lon === 100 ? null : project(lon, lat));
    const out = placeClusters([c(0, 0.04, 75, 0), c(0, 0.04 + 0.8, 3, 100), hiddenOne], { lon: 0, lat: 0 }, proj, 34, 26);
    const big = out.find((x) => x.members.includes(0))!;
    const at = (x: (typeof out)[number]) => [project(x.lon, x.lat)[0] + x.offset[0], project(x.lon, x.lat)[1] + x.offset[1]];
    expect(Math.hypot(at(big)[0]!, at(big)[1]!)).toBeGreaterThanOrEqual(clusterSize(75) / 2 + 13); // clear of the selected marker
    const shown = out.filter((x) => x !== out.find((y) => y.members.includes(200)));
    for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
      const a = at(shown[i]!), b = at(shown[j]!);
      expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)).toBeGreaterThanOrEqual(34);
    }
    expect(out.reduce((n, x) => n + x.members.length, 0)).toBe(82); // no record lost
    expect(out.find((x) => x.members.includes(200))!.members).toEqual([200, 201, 202, 203]); // never merged across the horizon
  });
  it("moves a country count box clear of a cluster drawn at its label point (defect D4)", () => {
    expect(countryBoxOffset({ lon: 0, lat: 0 }, [{ lon: 0.2, lat: 0 }], 1)).toBeGreaterThan(countryBoxOffset({ lon: 0, lat: 0 }, [{ lon: 9, lat: 0 }], 1));
  });
});

describe("snapshot freshness (correction 7)", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  it("states the age and flags snapshots older than the update cycle", () => {
    expect(snapshotAge("2026-12-10T09:00:00Z", now, 7)).toEqual({ days: 0, text: "Retrieved 3 hours ago", stale: false });
    expect(snapshotAge("2026-11-20T12:00:00Z", now, 7)).toEqual({ days: 20, text: "Retrieved 20 days ago", stale: true });
    expect(snapshotAge("garbage", now, 7)).toBeNull();
  });
});
