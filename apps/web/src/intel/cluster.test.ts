import { describe, expect, it } from "vitest";
import { cellDegrees, clusterPoints } from "./cluster";

describe("grid clustering", () => {
  const pts = [{ lon: 10.1, lat: 50.1, idx: 0 }, { lon: 10.4, lat: 50.3, idx: 1 }, { lon: -70, lat: -30, idx: 2 }];
  it("merges nearby points when far away and separates them when close", () => {
    const far = clusterPoints(pts, cellDegrees(14_000_000));
    expect(far).toHaveLength(2);
    expect(far.find((c) => c.members.length === 2)!.bbox).toEqual([10.1, 50.1, 10.4, 50.3]);
    expect(clusterPoints(pts, cellDegrees(20_000))).toHaveLength(3);
    expect(cellDegrees(20_000)).toBe(0);
  });
  it("keeps every record exactly once", () => {
    const all = clusterPoints(pts, 5).flatMap((c) => c.members).sort();
    expect(all).toEqual([0, 1, 2]);
  });
});
