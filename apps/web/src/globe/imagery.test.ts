import { Color } from "cesium";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { LayerManifest } from "../data/types";
import { rasterLayerOptions } from "./layers/RasterLayerRenderer";
import { labelTier, MODES, NIGHT_LIGHTS_GRADE, presentationLightDirection, QUALITY } from "./presentation";

const layer = (id: string): LayerManifest =>
  JSON.parse(readFileSync(resolve(__dirname, `../../../../data/catalog/layers/${id}.manifest.json`), "utf8"));

describe("imagery stack (ADR-040)", () => {
  it("draws planetary Blue Marble, then regional Landsat over it, above the bundled fallback", () => {
    const ne = layer("natural-earth-ii");
    const depth = layer("nasa-blue-marble-bathymetry");
    const bm = layer("nasa-blue-marble");
    const weld = layer("landsat-weld-2000");
    const night = layer("nasa-black-marble");
    expect(ne.access.mode).toBe("bundled"); // the globe never depends on a remote service
    expect([ne, depth, bm, weld, night].map((m) => m.display.z_index)).toEqual([0, 1, 2, 3, 4]);
    expect(weld.encoding.tiling?.max_level).toBeGreaterThan(bm.encoding.tiling!.max_level);
    for (const m of [depth, bm, weld, night]) {
      expect(m.encoding.url).toMatch(/^https:\/\/gibs\.earthdata\.nasa\.gov\//);
      expect(m.attribution).toMatch(/NASA GIBS/);
    }
    // historical, dated: never presented as current
    expect(weld.temporal).toMatchObject({ type: "snapshot", reference_date: "2000-12-01" });
  });

  it("turns imagery hints into layer options: regional take-over level and transparent no-data", () => {
    const o = rasterLayerOptions(layer("landsat-weld-2000"));
    expect(o.minimumTerrainLevel).toBe(6);
    expect(Color.equals(o.colorToAlpha!, Color.BLACK)).toBe(true);
    expect(o.colorToAlphaThreshold).toBeGreaterThan(0);
    expect(rasterLayerOptions(layer("nasa-blue-marble-bathymetry"))).toEqual({});
  });

  it("keys only Blue Marble's flat deep-ocean fill, so measured depth shows beneath real coastal water", () => {
    const o = rasterLayerOptions(layer("nasa-blue-marble"));
    expect(o.colorToAlpha!.toCssHexString()).toBe("#020514");
    expect(o.colorToAlphaThreshold).toBeLessThanOrEqual(0.05); // a narrow key: lit coastal water stays opaque
    expect(o.minimumTerrainLevel).toBeUndefined();
  });

  it("grades the ocean-depth layer separately and more quietly than land", () => {
    for (const m of Object.values(MODES)) {
      expect(m.ocean.brightness).toBeLessThan(m.imagery.brightness + 1e-9);
      expect(m.ocean.saturation).toBeLessThanOrEqual(1);
    }
  });
});

describe("presentation lighting and modes", () => {
  it("lights the visible side: the key light travels away from the viewer", () => {
    // camera over (lon 0, lat 0): position on +X, screen right is +Y, screen up is +Z
    const d = presentationLightDirection({ x: 1.2e7, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 });
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 6);
    expect(d.x).toBeLessThan(-0.7); // mostly from behind the viewer towards the Earth
    expect(d.y).toBeGreaterThan(0); // from the left, so the terminator falls past the right limb
    expect(d.z).toBeLessThan(0); // and from a little above
  });

  it("keeps the three modes distinct and night lights neutral", () => {
    const { cinematic, analytical, night } = MODES;
    expect(cinematic.lighting && !analytical.lighting && !night.lighting).toBe(true);
    expect(new Set([cinematic.nightLights, analytical.nightLights, night.nightLights]).size).toBe(3);
    expect(analytical.imagery.saturation).toBeLessThan(0.3);
    expect(NIGHT_LIGHTS_GRADE.saturation).toBeLessThan(0.15); // pale light, not gold
  });

  it("gives each quality setting a different cost", () => {
    const qs = [QUALITY.performance, QUALITY.balanced, QUALITY.high];
    expect(qs.map((q) => q.maxPixelRatio)).toEqual([1, 1.5, 2]);
    expect(qs.map((q) => q.tileCacheSize)).toEqual([...qs.map((q) => q.tileCacheSize)].sort((a, b) => a - b));
    expect(qs[0]!.maximumScreenSpaceError).toBeGreaterThan(qs[2]!.maximumScreenSpaceError);
  });

  it("names large countries from further away than small ones", () => {
    expect(labelTier(1000).far).toBeGreaterThan(labelTier(50).far);
    expect(labelTier(50).far).toBeGreaterThan(labelTier(1).far);
  });
});
