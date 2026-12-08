import { describe, expect, it } from "vitest";
import { niceTicks, segments } from "./ticks";

describe("chart helpers", () => {
  it("builds nice ticks that cover the range", () => {
    const t = niceTicks(3, 97, 4);
    expect(t[0]).toBeLessThanOrEqual(3);
    expect(t.at(-1)).toBeGreaterThanOrEqual(97);
    expect(t).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(-12, 8, 4)).toEqual([-15, -10, -5, 0, 5, 10]);
    expect(niceTicks(5, 5).length).toBeGreaterThan(1);
  });
  it("never bridges missing values", () => {
    expect(segments([1, 2, null, 4, null, null, 7, 8])).toEqual([
      { start: 0, values: [1, 2] }, { start: 3, values: [4] }, { start: 6, values: [7, 8] },
    ]);
    expect(segments([null, null])).toEqual([]);
  });
});
