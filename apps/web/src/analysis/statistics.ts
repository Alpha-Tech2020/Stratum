/**
 * Statistics for the research workspace (ADR-045). Pure functions over plain numbers: no
 * data access, no rounding and no filling. A method that cannot be computed honestly
 * returns `{ ok: false, reason }` instead of a number, so the interface can say why.
 */
import type { Series } from "./series";

export type Result<T> = { ok: true; value: T } | { ok: false; reason: string };
const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });

/** Smallest sample for which a correlation or regression is reported. */
export const MIN_PAIRS = 5;
/** Below this many pairs results are shown with a small-sample warning. */
export const SMALL_SAMPLE = 30;

// ---- pairing ---------------------------------------------------------------

export interface Pair {
  id: string;
  x: number;
  y: number;
}

export interface Pairing {
  year: number;
  pairs: Pair[];
  /** Entities in the study area left out, by reason. Nothing is dropped silently. */
  missingX: string[];
  missingY: string[];
  missingBoth: string[];
  /** Left out because the value is ≤ 0 and that axis is logarithmic. */
  nonPositive: string[];
}

/** Same-entity, same-year pairs. A missing value is never replaced by another year's. */
export function pairByYear(x: Series, y: Series, year: number, ids: readonly string[], log: { x: boolean; y: boolean }): Pairing {
  const out: Pairing = { year, pairs: [], missingX: [], missingY: [], missingBoth: [], nonPositive: [] };
  for (const id of ids) {
    const a = x.value(id, year);
    const b = y.value(id, year);
    if (a === null && b === null) out.missingBoth.push(id);
    else if (a === null) out.missingX.push(id);
    else if (b === null) out.missingY.push(id);
    else if ((log.x && a <= 0) || (log.y && b <= 0)) out.nonPositive.push(id);
    else out.pairs.push({ id, x: a, y: b });
  }
  return out;
}

/** The latest year with the most complete pairs within 95 % of the best year's count, or null if none has any. */
export function bestCommonYear(x: Series, y: Series, ids: readonly string[]): number | null {
  const counts = x.years.map((yr) => [yr, ids.reduce((n, id) => n + (x.value(id, yr) !== null && y.value(id, yr) !== null ? 1 : 0), 0)] as const);
  const max = Math.max(0, ...counts.map(([, n]) => n));
  if (!max) return null;
  return counts.filter(([, n]) => n >= max * 0.95).at(-1)![0];
}

// ---- one variable ----------------------------------------------------------

export function mean(v: readonly number[]): number {
  return v.reduce((s, x) => s + x, 0) / v.length;
}

/** Quantile with linear interpolation between order statistics (R type 7). `sorted` must be ascending. */
export function quantileSorted(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export interface Summary {
  n: number;
  mean: number;
  median: number;
  /** Sample standard deviation (n − 1); null for a single value. */
  sd: number | null;
  min: number;
  max: number;
  q1: number;
  q3: number;
  /** Adjusted Fisher–Pearson skewness; null when n < 3 or there is no variation. */
  skewness: number | null;
}

export function summarise(values: readonly number[]): Result<Summary> {
  const n = values.length;
  if (!n) return fail("No observations.");
  const s = [...values].sort((a, b) => a - b);
  const m = mean(s);
  const ss = s.reduce((t, x) => t + (x - m) ** 2, 0);
  const sd = n > 1 ? Math.sqrt(ss / (n - 1)) : null;
  const varies = s[0] !== s[n - 1];
  const skewness = n > 2 && varies ? ((s.reduce((t, x) => t + (x - m) ** 3, 0) / n) / (ss / n) ** 1.5) * (Math.sqrt(n * (n - 1)) / (n - 2)) : null;
  return ok({ n, mean: m, median: quantileSorted(s, 0.5), sd, min: s[0]!, max: s[n - 1]!, q1: quantileSorted(s, 0.25), q3: quantileSorted(s, 0.75), skewness });
}

export interface Bin {
  from: number;
  to: number;
  count: number;
}

/** Equal-width histogram with Sturges' bin count. The last bin includes its upper limit. */
export function histogram(values: readonly number[]): Bin[] {
  if (!values.length) return [];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  if (lo === hi) return [{ from: lo, to: hi, count: values.length }];
  const k = Math.ceil(Math.log2(values.length)) + 1;
  const w = (hi - lo) / k;
  const bins = Array.from({ length: k }, (_, i) => ({ from: lo + i * w, to: i === k - 1 ? hi : lo + (i + 1) * w, count: 0 }));
  for (const v of values) bins[Math.min(k - 1, Math.floor((v - lo) / w))]!.count++;
  return bins;
}

/** Tukey's fences: values beyond 1.5 interquartile ranges from the quartiles. Needs at least 5 values. */
export function outliers<T>(items: readonly T[], value: (t: T) => number): Result<{ low: number; high: number; items: T[] }> {
  if (items.length < 5) return fail("Outliers need at least 5 observations.");
  const s = items.map(value).sort((a, b) => a - b);
  const q1 = quantileSorted(s, 0.25);
  const q3 = quantileSorted(s, 0.75);
  const low = q1 - 1.5 * (q3 - q1);
  const high = q3 + 1.5 * (q3 - q1);
  return ok({ low, high, items: items.filter((t) => value(t) < low || value(t) > high) });
}

// ---- two variables ---------------------------------------------------------

export interface Correlation {
  r: number;
  n: number;
  /** Two-sided p-value from Student's t with n − 2 degrees of freedom. */
  p: number;
}

function checkPairs(x: readonly number[], y: readonly number[]): string | null {
  if (x.length !== y.length) throw new Error("x and y differ in length");
  if (x.length < MIN_PAIRS) return `Only ${x.length} complete pair${x.length === 1 ? "" : "s"}; at least ${MIN_PAIRS} are needed.`;
  if (x.every((v) => v === x[0])) return "The x variable does not vary, so no relationship can be measured.";
  if (y.every((v) => v === y[0])) return "The y variable does not vary, so no relationship can be measured.";
  return null;
}

function correlate(x: readonly number[], y: readonly number[]): Correlation {
  const n = x.length;
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i]! - mx) * (y[i]! - my);
    sxx += (x[i]! - mx) ** 2;
    syy += (y[i]! - my) ** 2;
  }
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  return { r, n, p: correlationP(r, n) };
}

function correlationP(r: number, n: number): number {
  const rest = 1 - r * r;
  return rest <= 0 ? 0 : tTwoSidedP(r * Math.sqrt((n - 2) / rest), n - 2);
}

export function pearson(x: readonly number[], y: readonly number[]): Result<Correlation> {
  const bad = checkPairs(x, y);
  return bad ? fail(bad) : ok(correlate(x, y));
}

/** Ranks from 1; tied values share their average rank. */
export function ranks(v: readonly number[]): number[] {
  const order = v.map((_, i) => i).sort((a, b) => v[a]! - v[b]!);
  const out = new Array<number>(v.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && v[order[j + 1]!] === v[order[i]!]) j++;
    for (let k = i; k <= j; k++) out[order[k]!] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

/** Spearman's rank correlation: Pearson's on average ranks, which handles ties. */
export function spearman(x: readonly number[], y: readonly number[]): Result<Correlation> {
  const bad = checkPairs(x, y);
  return bad ? fail(bad) : ok(correlate(ranks(x), ranks(y)));
}

export interface Regression {
  slope: number;
  intercept: number;
  r2: number;
  n: number;
  slopeSE: number;
  /** 95 % confidence interval of the slope. */
  slopeCI: [number, number];
  p: number;
  /** Residual standard error. */
  residualSE: number;
}

/** Ordinary least squares of y on x. */
export function linearRegression(x: readonly number[], y: readonly number[]): Result<Regression> {
  const bad = checkPairs(x, y);
  if (bad) return fail(bad);
  const n = x.length;
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i]! - mx) * (y[i]! - my);
    sxx += (x[i]! - mx) ** 2;
    syy += (y[i]! - my) ** 2;
  }
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (y[i]! - intercept - slope * x[i]!) ** 2;
  const residualSE = Math.sqrt(sse / (n - 2));
  const slopeSE = residualSE / Math.sqrt(sxx);
  const half = tCritical95(n - 2) * slopeSE;
  return ok({
    slope, intercept, n, residualSE, slopeSE,
    r2: Math.max(0, 1 - sse / syy),
    slopeCI: [slope - half, slope + half],
    p: slopeSE === 0 ? 0 : tTwoSidedP(slope / slopeSE, n - 2),
  });
}

// ---- Student's t -----------------------------------------------------------

function logGamma(z: number): number {
  // Lanczos approximation (g = 7, 9 terms); relative error below 1e-14 for z > 0.5
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  const x = z - 1;
  let a = c[0]!;
  for (let i = 1; i < 9; i++) a += c[i]! / (x + i);
  const t = x + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularised incomplete beta function (continued fraction, Lentz's method). */
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(1 - x, b, a);
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) / a;
  const tiny = 1e-300;
  let f = 1;
  let c = 1;
  let d = 0;
  for (let i = 0; i <= 500; i++) {
    const m = i >> 1;
    const num = i === 0 ? 1 : i % 2 === 0 ? (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)) : (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 + num * d;
    d = 1 / (Math.abs(d) < tiny ? tiny : d);
    c = 1 + num / c;
    if (Math.abs(c) < tiny) c = tiny;
    f *= c * d;
    if (Math.abs(1 - c * d) < 1e-14) break;
  }
  return front * (f - 1);
}

/** Two-sided p-value of a t statistic with `df` degrees of freedom. */
export function tTwoSidedP(t: number, df: number): number {
  return incompleteBeta(df / (df + t * t), df / 2, 0.5);
}

/** The t value whose two-sided p is 0.05 (bisection). */
export function tCritical95(df: number): number {
  let lo = 0;
  let hi = 700; // above the value for df = 1 (12.7)
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (tTwoSidedP(mid, df) > 0.05) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function formatP(p: number): string {
  return p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`;
}
