import { describe, expect, it } from "vitest";
import { padBBox } from "./camera";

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
