/**
 * Analysis functions. All series below are SYNTHETIC test fixtures, not real statistics.
 */
import { describe, expect, it } from "vitest";
import type { SeriesDoc, Variable } from "../data/types";
import { cagr, commonYears, difference, indexRow } from "./compare";
import { colorFor, computeScale, DIVERGING, legendTicks, quantile, scalePosition, SEQUENTIAL } from "./scale";
import { Series } from "./series";
import { nearestYear, stepYear, unionYears, yearWindow } from "./time";

const level: Variable = {
  id: "test.level", label: "Synthetic level", short_label: "Level", unit: "units", topic: "economy", source_id: "s",
  source_code: "T.L", license_id: "l", data_class: "observed", periodicity: "annual", definition: "Synthetic.",
  format: { kind: "number" }, display: { palette: "sequential", scales: ["log", "linear"], default_scale: "log" },
  comparison: { difference: "absolute_and_percent", indexable: true },
};
const rate: Variable = {
  ...level, id: "test.rate", format: { kind: "percent", decimals: 1 },
  display: { palette: "diverging", scales: ["linear"], default_scale: "linear", center: 0 },
  comparison: { difference: "percentage_points", indexable: false },
};
const share: Variable = { ...rate, id: "test.share", display: { palette: "sequential", scales: ["linear"], default_scale: "linear", domain: [0, 100] } };

const doc = (variable: string, values: SeriesDoc["values"]): SeriesDoc => ({
  layer_id: "t", variable, unit: "units", data_class: "observed", source_id: "s", precision: "year",
  times: ["2000", "2001", "2002", "2003"], values,
});

const S = new Series(doc("test.level", {
  "adm0:t:A": [100, null, 150, 200],
  "adm0:t:B": [50, 60, null, null],
  "adm0:t:C": [null, null, null, 10],
}), level);

describe("Series", () => {
  it("returns exact-year values and never interpolates", () => {
    expect(S.value("adm0:t:A", 2000)).toBe(100);
    expect(S.value("adm0:t:A", 2001)).toBeNull(); // between 100 and 150, still missing
    expect(S.value("adm0:t:A", 1999)).toBeNull();
    expect(S.value("adm0:t:Z", 2000)).toBeNull();
  });
  it("labels latest-available values with their own year", () => {
    expect(S.latestAtOrBefore("adm0:t:B", 2003)).toEqual({ value: 60, year: 2001 });
    expect(S.latest("adm0:t:A")).toEqual({ value: 200, year: 2003 });
    expect(S.previous("adm0:t:A", 2002)).toEqual({ value: 100, year: 2000 });
    expect(S.latestAtOrBefore("adm0:t:C", 2002)).toBeNull();
  });
  it("reports coverage per year and picks a well-covered year", () => {
    expect(S.observationYears()).toEqual([2000, 2001, 2002, 2003]);
    expect(S.coverage(2003)).toBe(2);
    expect(S.entityYears("adm0:t:B")).toEqual([2000, 2001]);
    expect(S.latestWellCoveredYear(0.6)).toBe(2003);
    expect(S.latestWellCoveredYear(0.9)).toBe(2003); // none reaches 90%: latest year with the most coverage
    const sparse = new Series(doc("test.level", { "adm0:t:A": [1, 2, null, null], "adm0:t:B": [1, 2, 3, null], "adm0:t:C": [1, null, null, 4] }), level);
    expect(sparse.latestWellCoveredYear(1)).toBe(2000);
  });
});

describe("colour scales", () => {
  it("computes percentiles", () => {
    expect(quantile([0, 10], 0.5)).toBe(5);
    expect(quantile([1, 2, 3, 4, 5], 1)).toBe(5);
  });
  it("uses the whole series so colours mean the same value every year", () => {
    const s = computeScale(S.allValues(), level, "linear");
    expect(s.min).toBeGreaterThanOrEqual(10);
    expect(s.max).toBeLessThanOrEqual(200);
    expect(scalePosition(-1e9, s)).toBe(0);
    expect(scalePosition(1e9, s)).toBe(1);
  });
  it("flags clamped extremes instead of hiding them", () => {
    const values = [...Array.from({ length: 100 }, (_, i) => i), 100_000];
    const s = computeScale(values, rate, "linear");
    expect(s.clampedHigh).toBe(true);
    expect(s.min).toBe(-s.max); // diverging: symmetric about 0
  });
  it("log scale ignores non-positive values and records them", () => {
    const s = computeScale([0, -5, 10, 100, 1000], level, "log");
    expect(s.kind).toBe("log");
    expect(s.nonPositive).toBe(2);
    expect(s.clampedLow).toBe(true);
    expect(scalePosition(0, s)).toBe(0);
    const mid = scalePosition(Math.sqrt(s.min * s.max), s);
    expect(mid).toBeCloseTo(0.5, 6);
  });
  it("falls back to an allowed scale", () => {
    expect(computeScale([1, 2], rate, "log").kind).toBe("linear");
  });
  it("uses fixed domains for bounded shares", () => {
    const s = computeScale([20, 40], share, "linear");
    expect([s.min, s.max, s.clampedLow, s.clampedHigh]).toEqual([0, 100, false, false]);
  });
  it("maps ends to ramp ends and builds ticks", () => {
    const s = computeScale([0, 100], share, "linear");
    expect(colorFor(0, s)).toBe(SEQUENTIAL[0]);
    expect(colorFor(100, s)).toBe(SEQUENTIAL.at(-1));
    expect(legendTicks(s, 3).map((t) => t.value)).toEqual([0, 50, 100]);
    const d = computeScale([-5, 5], rate, "linear");
    expect(colorFor(0, d)).toBe(DIVERGING[3]);
  });
});

describe("temporal stepping", () => {
  const years = [1990, 1995, 2000];
  it("steps between observation years only", () => {
    expect(stepYear(years, 1995, 1)).toBe(2000);
    expect(stepYear(years, 1996, -1)).toBe(1995);
    expect(stepYear(years, 2000, 1)).toBeNull();
    expect(stepYear(years, null, -1)).toBe(2000);
    expect(stepYear([], 2000, 1)).toBeNull();
  });
  it("finds nearest years, unions and windows", () => {
    expect(nearestYear(years, 1993)).toBe(1995);
    expect(unionYears([2, 1], [3, 2])).toEqual([1, 2, 3]);
    expect(yearWindow(2011, 2011)).toEqual(["2011-01-01T00:00:00Z", "2012-01-01T00:00:00Z"]);
  });
});

describe("comparisons", () => {
  it("uses percentage points for rates and percent only where meaningful", () => {
    expect(difference(5, 3, rate)).toEqual({ absolute: 2, percent: null, mode: "percentage_points" });
    expect(difference(150, 100, level).percent).toBe(50);
    expect(difference(150, 0, level).percent).toBeNull();
    expect(difference(150, -10, level).percent).toBeNull();
  });
  it("indexes to a base year and refuses missing or invalid bases", () => {
    expect(indexRow(S, "adm0:t:A", 2000)).toEqual([100, null, 150, 200]);
    expect(indexRow(S, "adm0:t:A", 2001)).toEqual([null, null, null, null]);
    const R = new Series(doc("test.rate", { "adm0:t:A": [1, 2, 3, 4] }), rate);
    expect(indexRow(R, "adm0:t:A", 2000)).toEqual([null, null, null, null]); // growth rates are not indexable
  });
  it("finds common coverage", () => {
    expect(commonYears(S, ["adm0:t:A", "adm0:t:B"])).toEqual([2000]);
    expect(commonYears(S, [])).toEqual([]);
  });
  it("computes CAGR only for positive levels", () => {
    expect(cagr({ value: 100, year: 2000 }, { value: 121, year: 2002 })).toBeCloseTo(10, 6);
    expect(cagr({ value: 0, year: 2000 }, { value: 1, year: 2002 })).toBeNull();
  });
});
