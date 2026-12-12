import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DIVERGING, NO_DATA, NO_DATA_ALPHA, SEQUENTIAL } from "./scale";

/**
 * Palette accessibility (Phase 3.V.2): measured, not asserted by eye.
 * sRGB -> CIELAB (D65), colour-vision deficiency by the Machado et al. (2009) matrices at
 * full severity, and CIE76 differences between neighbouring steps.
 */
type RGB = [number, number, number];
const hex = (h: string): RGB => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255) as RGB; };
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const unlin = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const mul = (m: number[][], v: RGB): RGB => m.map((r) => r[0]! * v[0] + r[1]! * v[1] + r[2]! * v[2]) as RGB;
const CVD: Record<string, number[][]> = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function lab(rgb: RGB, cvd?: string): [number, number, number] {
  let l = rgb.map(lin) as RGB;
  if (cvd) l = mul(CVD[cvd]!, l).map((v) => Math.min(1, Math.max(0, v))) as RGB;
  void unlin;
  const [x, y, z] = mul([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]], l);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const [fx, fy, fz] = [f(x / 0.95047), f(y), f(z / 1.08883)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
const dE = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const chroma = (c: number[]) => Math.hypot(c[1]!, c[2]!);
const VISION = [undefined, "protan", "deutan", "tritan"];

describe("choropleth palette accessibility", () => {
  it("sequential: lightness rises at every step, for every vision type", () => {
    for (const v of VISION) {
      const L = SEQUENTIAL.map((c) => lab(hex(c), v)[0]);
      for (let i = 1; i < L.length; i++) expect(L[i]!, `${v ?? "normal"} step ${i}`).toBeGreaterThan(L[i - 1]! + 5);
    }
  });

  it("sequential and diverging: neighbouring steps stay distinguishable (ΔE ≥ 8) for every vision type", () => {
    for (const ramp of [SEQUENTIAL, DIVERGING]) {
      for (const v of VISION) {
        const labs = ramp.map((c) => lab(hex(c), v));
        for (let i = 1; i < labs.length; i++) expect(dE(labs[i]!, labs[i - 1]!), `${v ?? "normal"} ${ramp[i - 1]}→${ramp[i]}`).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it("diverging: both arms get lighter away from the neutral centre", () => {
    const L = DIVERGING.map((c) => lab(hex(c))[0]);
    const mid = (DIVERGING.length - 1) / 2;
    for (let i = 0; i < mid; i++) expect(L[i]!).toBeGreaterThan(L[i + 1]!);
    for (let i = mid + 1; i < L.length; i++) expect(L[i]!).toBeGreaterThan(L[i - 1]!);
  });

  it("missing data is neutral grey for every vision type", () => {
    for (const v of VISION) expect(chroma(lab(hex(NO_DATA), v)), v ?? "normal").toBeLessThan(4);
  });

  it("missing data differs clearly from every ramp step in colour for normal vision", () => {
    const nd = lab(hex(NO_DATA));
    for (const c of [...SEQUENTIAL, ...DIVERGING]) expect(dE(nd, lab(hex(c))), c).toBeGreaterThan(20);
  });

  it("missing data carries a non-colour cue: it is drawn far more translucent than data", () => {
    // Measured finding: under simulated protanopia and deuteranopia the mid sequential
    // steps lose most of their chroma and come within dE 4-6 of a neutral grey, so colour
    // alone cannot separate them for those readers. The redundant cue is translucency:
    // a no-data country shows the imagery beneath it, a data country does not.
    const nd = lab(hex(NO_DATA), "deutan");
    const near = SEQUENTIAL.map((c) => dE(nd, lab(hex(c), "deutan")));
    expect(Math.min(...near)).toBeLessThan(10); // documents the limitation the cue exists for
    const wdi = JSON.parse(readFileSync(resolve(__dirname, "../../../../data/catalog/layers/wdi-indicators.manifest.json"), "utf8"));
    expect(NO_DATA_ALPHA).toBeLessThanOrEqual(wdi.display.default_opacity / 2);
  });

  it("no ramp colour is near the champagne selection colour", () => {
    const gold = lab(hex("#d9b875"));
    for (const c of [...SEQUENTIAL, ...DIVERGING]) expect(dE(lab(hex(c)), gold), c).toBeGreaterThan(20);
  });
});
