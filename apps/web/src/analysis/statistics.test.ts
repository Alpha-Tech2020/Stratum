/**
 * Statistics against independent reference values: Anscombe's first quartet (published) and
 * results computed with SciPy 1.x on the same inputs. Series below are SYNTHETIC fixtures.
 */
import { describe, expect, it } from "vitest";
import type { SeriesDoc, Variable } from "../data/types";
import { classBreaks, classOf, parseBreaks } from "./classify";
import { aggregateRegions, rankCountries, sharesOfTotal } from "./economy";
import { classify, colorFor, computeScale, DIVERGING, scaleForSeries } from "./scale";
import { Series } from "./series";
import { bestCommonYear, histogram, linearRegression, outliers, pairByYear, pearson, ranks, spearman, summarise, tCritical95, tTwoSidedP } from "./statistics";

const X = [10, 8, 13, 9, 11, 14, 6, 4, 12, 7, 5];
const Y = [8.04, 6.95, 7.58, 8.81, 8.33, 9.96, 7.24, 4.26, 10.84, 4.82, 5.68];
const unwrap = <T,>(r: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};

describe("reference values", () => {
  it("Pearson and least squares match SciPy on Anscombe's first quartet", () => {
    expect(unwrap(pearson(X, Y))).toMatchObject({ n: 11, r: expect.closeTo(0.8164205163, 9), p: expect.closeTo(0.0021696289, 9) });
    const f = unwrap(linearRegression(X, Y));
    expect(f.slope).toBeCloseTo(0.5000909091, 9);
    expect(f.intercept).toBeCloseTo(3.0000909091, 9);
    expect(f.r2).toBeCloseTo(0.6665424595, 9);
    expect(f.slopeSE).toBeCloseTo(0.1179055006, 9);
    expect(f.slopeCI[0]).toBeCloseTo(0.2333701364, 7);
    expect(f.slopeCI[1]).toBeCloseTo(0.7668116818, 7);
    expect(f.p).toBeCloseTo(0.0021696289, 9);
  });
  it("Spearman handles ties like SciPy", () => {
    const a = [1, 2, 2, 3, 5, 8, 8, 9, 10, 12];
    const b = [2, 1, 4, 4, 3, 9, 7, 7, 12, 10];
    expect(ranks([5, 1, 5])).toEqual([2.5, 1, 2.5]);
    expect(unwrap(spearman(a, b))).toMatchObject({ r: expect.closeTo(0.8895705521, 9), p: expect.closeTo(0.0005682946, 9) });
    expect(unwrap(pearson(a, b)).r).toBeCloseTo(0.9046391622, 9);
  });
  it("Student's t matches SciPy", () => {
    for (const [df, t] of [[1, 12.7062047362], [3, 3.1824463053], [10, 2.2281388520], [200, 1.9718962236]] as const) expect(tCritical95(df)).toBeCloseTo(t, 7);
    expect(tTwoSidedP(2.5, 7)).toBeCloseTo(0.0409922186, 9);
    expect(tTwoSidedP(30, 180)).toBeLessThan(1e-60);
  });
  it("summary: sample SD, quartiles and skewness", () => {
    const s = unwrap(summarise(Y));
    expect(s.sd).toBeCloseTo(2.0315681359, 9);
    expect([s.q1, s.median, s.q3].map((v) => +v.toFixed(3))).toEqual([6.315, 7.58, 8.57]);
    expect(s.skewness).toBeCloseTo(-0.0650355481, 9);
  });
});

describe("refusals: a reason instead of a misleading number", () => {
  it("small samples and zero variance", () => {
    for (const f of [pearson, spearman, linearRegression]) {
      expect(f([1, 2, 3, 4], [1, 2, 3, 4])).toMatchObject({ ok: false, reason: expect.stringContaining("at least 5") });
      expect(f([2, 2, 2, 2, 2], [1, 2, 3, 4, 5])).toMatchObject({ ok: false, reason: expect.stringContaining("x variable does not vary") });
      expect(f([1, 2, 3, 4, 5], [2, 2, 2, 2, 2])).toMatchObject({ ok: false, reason: expect.stringContaining("y variable does not vary") });
    }
    expect(summarise([])).toMatchObject({ ok: false });
    expect(unwrap(summarise([3]))).toMatchObject({ sd: null, skewness: null, median: 3 });
    expect(outliers([1, 2, 3, 100], (v) => v)).toMatchObject({ ok: false });
  });
  it("a perfect fit gives r = 1 and p = 0, not NaN", () => {
    const x = [1, 2, 3, 4, 5];
    expect(unwrap(pearson(x, x.map((v) => 2 * v))).r).toBeCloseTo(1, 12);
    const f = unwrap(linearRegression(x, x.map((v) => 2 * v)));
    expect(f.p).toBe(0);
    expect(f.r2).toBe(1);
  });
});

it("outliers use Tukey's fences; the histogram loses no value", () => {
  const v = [1, 2, 3, 4, 5, 6, 7, 8, 100];
  expect(unwrap(outliers(v, (x) => x)).items).toEqual([100]);
  expect(histogram(v).reduce((s, b) => s + b.count, 0)).toBe(v.length);
  expect(histogram([4, 4])).toEqual([{ from: 4, to: 4, count: 2 }]);
});

// ---- series-based (SYNTHETIC) ---------------------------------------------
const base: Variable = {
  id: "t.level", label: "Synthetic", short_label: "Synthetic", unit: "u", topic: "economy", source_id: "s", source_code: "S", license_id: "l",
  data_class: "observed", periodicity: "annual", definition: "Synthetic.", aggregation_method: "Sum", format: { kind: "number" },
  display: { palette: "sequential", scales: ["log", "linear"], default_scale: "linear" }, comparison: { difference: "absolute_and_percent", indexable: true },
};
const rate: Variable = { ...base, id: "t.rate", aggregation_method: "Weighted average", comparison: { difference: "percentage_points", indexable: false } };
const mk = (v: Variable, values: SeriesDoc["values"]) =>
  new Series({ layer_id: "t", variable: v.id, unit: "u", data_class: "observed", source_id: "s", precision: "year", times: ["2000", "2001", "2002"], values }, v);
const L = mk(base, { a: [100, null, 121], b: [50, 60, 121], c: [null, 10, 30], z: [0, 5, -5] });
const R = mk(rate, { a: [1, 2, 3], b: [4, 5, 6], c: [null, 8, 9], z: [1, 1, 1] });
const IDS = ["a", "b", "c", "z", "none"];

describe("pairing", () => {
  it("uses exactly one year and accounts for every entity", () => {
    const p = pairByYear(L, R, 2000, IDS, { x: true, y: false });
    expect(p.pairs).toEqual([{ id: "a", x: 100, y: 1 }, { id: "b", x: 50, y: 4 }]);
    expect(p).toMatchObject({ missingBoth: ["c", "none"], nonPositive: ["z"], missingX: [], missingY: [] });
    expect(pairByYear(L, R, 2001, IDS, { x: false, y: false }).missingX).toEqual(["a"]); // 2000 and 2002 exist: not borrowed
    expect(pairByYear(L, R, 1950, IDS, { x: false, y: false }).pairs).toEqual([]);
  });
  it("finds the latest well-covered common year", () => {
    expect(bestCommonYear(L, R, IDS)).toBe(2002);
    expect(bestCommonYear(L, R, ["none"])).toBeNull();
  });
});

describe("rankings, regions and shares", () => {
  it("ranks ties together and computes change only from a real base observation", () => {
    const r = rankCountries(L, 2002, 2000, IDS);
    expect(r.map((x) => [x.id, x.rank])).toEqual([["a", 1], ["b", 1], ["c", 3], ["z", 4]]);
    expect(r[0]).toMatchObject({ change: 21, percent: expect.closeTo(21, 9), cagr: expect.closeTo(10, 9) });
    expect(r[2]).toMatchObject({ change: null, percent: null, cagr: null });
    expect(r[3]).toMatchObject({ change: -5, percent: null, cagr: null }); // base 0
    expect(rankCountries(R, 2002, 2000, ["a"])[0]).toMatchObject({ change: 2, percent: null, cagr: null }); // a rate
  });
  it("sums additive variables, takes the median of rates, and counts coverage", () => {
    const g = new Map([["North", ["a", "b", "c", "none"]], ["South", ["z"]], ["Empty", ["none"]]]);
    expect(aggregateRegions(L, 2001, g)).toEqual([
      expect.objectContaining({ region: "North", value: 70, n: 2, covered: 3 }),
      expect.objectContaining({ region: "South", value: 5, n: 1, covered: 1 }),
    ]);
    expect(aggregateRegions(R, 2001, g)[0]).toMatchObject({ region: "North", value: 5, n: 3 });
  });
  it("shares state their changing denominator and refuse rates", () => {
    const s = sharesOfTotal(L, ["a", "b"], 2000, 2001);
    expect(s.denominators).toEqual([3, 3]);
    expect(s.shares.get("a")![0]).toBeCloseTo(66.6667, 3);
    expect(s.shares.get("a")![1]).toBeNull();
    expect(() => sharesOfTotal(R, ["a"], 2000, 2001)).toThrow(/not additive/);
  });
});

describe("map classification", () => {
  const lin = { kind: "linear" as const, min: 0, max: 100 };
  it("equal intervals, in log units on a log scale", () => {
    expect(classBreaks({ method: "equal", classes: 4 }, [1], lin)).toEqual([25, 50, 75]);
    const b = classBreaks({ method: "equal", classes: 3 }, [1], { kind: "log", min: 1, max: 1000 });
    expect(b.map((v) => Math.round(v))).toEqual([10, 100]);
  });
  it("quantiles collapse ties instead of making empty classes", () => {
    expect(classBreaks({ method: "quantile", classes: 4 }, [1, 2, 3, 4, 5], lin)).toEqual([2, 3, 4]);
    expect(classBreaks({ method: "quantile", classes: 4 }, [1, 1, 1, 1, 9], lin)).toEqual([1]);
  });
  it("a value on a limit belongs to the class above", () => {
    expect([9, 10, 19, 20].map((v) => classOf(v, [10, 20]))).toEqual([0, 1, 1, 2]);
  });
  it("custom limits are validated", () => {
    expect(parseBreaks("1000; 100, 100")).toEqual({ breaks: [100, 1000] });
    expect(parseBreaks("10")).toMatchObject({ error: expect.stringContaining("2 to 6") });
    expect(parseBreaks("10, abc")).toMatchObject({ error: expect.stringContaining("abc") });
  });
  it("the globe's colours are the legend's class colours, distinct, with grey at a diverging centre", () => {
    const s = scaleForSeries(L, "linear", { method: "custom", breaks: [20, 80] });
    expect(new Set(s.classes!.colors).size).toBe(3);
    expect(colorFor(20, s)).toBe(s.classes!.colors[1]);
    expect(scaleForSeries(L, "linear").classes).toBeUndefined();
    const dv = { ...rate, display: { palette: "diverging" as const, scales: ["linear" as const], default_scale: "linear" as const, center: 0 } };
    const values = [-10, -5, 0, 5, 10];
    expect(classify(computeScale(values, dv, "linear"), values, { method: "equal", classes: 5 }).classes!.colors[2]).toBe(DIVERGING[3]);
  });
});
