import type { ScaleKind } from "../data/types";
import { quantileSorted as quantile } from "./statistics";

/**
 * Map classification. "continuous" is an unclassed ramp; the others cut the values into
 * classes. Class limits are computed from every year of the series, like the continuous
 * scale, so a colour means the same value in every year.
 */
export type Classification =
  | { method: "continuous" }
  | { method: "quantile" | "equal"; classes: number }
  | { method: "custom"; breaks: number[] };

export const CONTINUOUS: Classification = { method: "continuous" };
export const MIN_CLASSES = 3;
export const MAX_CLASSES = 7;

/**
 * Interior class limits, ascending and distinct (k classes have k − 1). Equal intervals
 * divide the scale's domain (2nd to 98th percentile, or the fixed domain of a share), in
 * log units on a log scale; the outer classes are open-ended.
 */
export function classBreaks(c: Classification, values: readonly number[], scale: { kind: ScaleKind; min: number; max: number }): number[] {
  if (c.method === "continuous" || !values.length) return [];
  let b: number[];
  if (c.method === "custom") b = [...c.breaks].sort((x, y) => x - y);
  else if (c.method === "quantile") {
    const s = [...values].sort((x, y) => x - y);
    b = Array.from({ length: c.classes - 1 }, (_, i) => quantile(s, (i + 1) / c.classes));
  } else {
    const log = scale.kind === "log";
    const lo = log ? Math.log10(scale.min) : scale.min;
    const hi = log ? Math.log10(scale.max) : scale.max;
    b = Array.from({ length: c.classes - 1 }, (_, i) => lo + ((hi - lo) * (i + 1)) / c.classes).map((v) => (log ? 10 ** v : v));
  }
  return b.filter((v, i) => i === 0 || v !== b[i - 1]); // ties collapse: fewer classes, never empty ones
}

/** Class of a value: 0 is below the first limit; a value equal to a limit belongs to the class above it. */
export function classOf(value: number, breaks: readonly number[]): number {
  let i = 0;
  while (i < breaks.length && value >= breaks[i]!) i++;
  return i;
}

/** Parse "100, 1000, 10000" typed by a user. */
export function parseBreaks(text: string): { breaks: number[] } | { error: string } {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  const nums = parts.map(Number);
  const bad = parts.find((_, i) => !Number.isFinite(nums[i]));
  if (bad !== undefined) return { error: `“${bad}” is not a number. Separate limits with commas and write 1000, not 1,000.` };
  const breaks = [...new Set(nums)].sort((a, b) => a - b);
  if (breaks.length < MIN_CLASSES - 1 || breaks.length > MAX_CLASSES - 1) return { error: `Enter ${MIN_CLASSES - 1} to ${MAX_CLASSES - 1} different limits (you entered ${breaks.length}).` };
  return { breaks };
}
