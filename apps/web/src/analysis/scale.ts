import type { ScaleKind, Variable } from "../data/types";
import { classBreaks, classOf, CONTINUOUS, type Classification } from "./classify";
import { quantileSorted } from "./statistics";

/**
 * Colour scales for choropleths and legends.
 *
 * The domain is computed once over every entity and every year of a series, so a colour
 * means the same value in every year. Unbounded variables use the 2nd-98th percentile
 * so a handful of extremes (e.g. hyperinflation) do not flatten everything else; values
 * beyond the domain take the end colour and the legend marks those ends as "≤" / "≥".
 * Bounded shares use their fixed domain (0-100). Diverging scales are symmetric about
 * their centre (e.g. 0 % growth). Log scales are offered only for positive quantities.
 */
export interface ColorScale {
  kind: ScaleKind;
  palette: "sequential" | "diverging";
  min: number;
  max: number;
  center?: number;
  /** Some observed values lie below `min` / above `max` and are drawn with the end colour. */
  clampedLow: boolean;
  clampedHigh: boolean;
  /** Log scales: observed values ≤ 0 (cannot be placed on a log axis; drawn with the low end colour). */
  nonPositive: number;
  /** Classed map: interior limits (ascending) and one colour per class. */
  classes?: { breaks: number[]; colors: string[] };
}

/**
 * Sequential ramp for a dark surface (Phase 3.V.2): one blue-green hue family with
 * monotonically rising lightness, so order reads without colour vision (low values recede
 * into the dark, high values are pale). Neither gold (reserved for selection) nor a hue that
 * competes with event markers; Blue Marble's open ocean is near-black, and in the Analytical
 * mode the surface is grey, so the ramp does not read as water.
 */
export const SEQUENTIAL = ["#1b3a3d", "#1f5154", "#236868", "#2e817b", "#4d9c8b", "#82b99f", "#c6dfbf"];
/**
 * Diverging around a meaningful centre: blue below, neutral grey at the centre, red-orange
 * above; both arms rise in lightness towards the extremes at matched steps.
 */
export const DIVERGING = ["#a9cdec", "#5a98cc", "#2f5f8c", "#4a4f57", "#9c4632", "#d4694c", "#f2b29b"];
/** Countries without an observation for the selected year (distinct from every ramp colour). */
/**
 * Missing data: a neutral grey veil (zero chroma, unlike every ramp step, which stays
 * chromatic for normal and simulated protan/deutan/tritan vision), translucent so the
 * imagery under it shows: "nothing measured here", not a low value. Verified in
 * analysis.test.ts (palette accessibility).
 */
export const NO_DATA = "#939495";
export const NO_DATA_ALPHA = 0.42;

export function quantile(sorted: number[], q: number): number {
  return sorted.length ? quantileSorted(sorted, q) : Number.NaN;
}

export function computeScale(values: number[], variable: Variable, kind: ScaleKind): ColorScale {
  const { palette, domain, center } = variable.display;
  if (!variable.display.scales.includes(kind)) kind = variable.display.default_scale;
  const finite = values.filter(Number.isFinite);
  const lo = finite.length ? Math.min(...finite) : 0;
  const hi = finite.length ? Math.max(...finite) : 1;
  if (kind === "log") {
    const positive = finite.filter((v) => v > 0).sort((a, b) => a - b);
    const nonPositive = finite.length - positive.length;
    if (!positive.length) return computeScale(values, { ...variable, display: { ...variable.display, scales: ["linear"], default_scale: "linear" } }, "linear");
    let min = quantile(positive, 0.02);
    let max = quantile(positive, 0.98);
    if (min === max) max = min * 10;
    min = Math.max(min, Number.MIN_VALUE);
    return { kind, palette: "sequential", min, max, clampedLow: positive[0]! < min || nonPositive > 0, clampedHigh: positive.at(-1)! > max, nonPositive };
  }
  if (domain) {
    return { kind, palette, min: domain[0], max: domain[1], center, clampedLow: lo < domain[0], clampedHigh: hi > domain[1], nonPositive: 0 };
  }
  const sorted = [...finite].sort((a, b) => a - b);
  let min = quantile(sorted, 0.02);
  let max = quantile(sorted, 0.98);
  if (palette === "diverging") {
    const c = center ?? 0;
    const half = Math.max(Math.abs(min - c), Math.abs(max - c)) || 1;
    min = c - half;
    max = c + half;
  } else if (min === max) {
    max = min + 1;
  }
  return { kind, palette, min, max, center, clampedLow: lo < min, clampedHigh: hi > max, nonPositive: 0 };
}

/** Position of a value on the scale, clamped to [0, 1]. */
export function scalePosition(value: number, s: ColorScale): number {
  let t: number;
  if (s.kind === "log") {
    if (value <= 0) return 0;
    t = (Math.log10(value) - Math.log10(s.min)) / (Math.log10(s.max) - Math.log10(s.min));
  } else {
    t = (value - s.min) / (s.max - s.min);
  }
  return Math.min(1, Math.max(0, t));
}

/** Inverse of scalePosition (for legend tick labels). */
export function scaleValue(t: number, s: ColorScale): number {
  if (s.kind === "log") return 10 ** (Math.log10(s.min) + t * (Math.log10(s.max) - Math.log10(s.min)));
  return s.min + t * (s.max - s.min);
}

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

/** Colour at position t of a ramp (piecewise-linear between stops). */
export function rampColor(stops: string[], t: number): string {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2);
  const f = x - i;
  const a = hexToRgb(stops[i]!);
  const b = hexToRgb(stops[i + 1]!);
  return rgbToHex([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
}

export function rampFor(s: ColorScale): string[] {
  return s.palette === "diverging" ? DIVERGING : SEQUENTIAL;
}

/**
 * Cut a scale into classes. Sequential classes take evenly spaced ramp steps; diverging
 * classes are coloured by where their middle lies, so the neutral colour stays at the centre.
 */
export function classify(s: ColorScale, values: readonly number[], c: Classification): ColorScale {
  const breaks = classBreaks(c, values, s);
  if (!breaks.length) return s;
  const k = breaks.length + 1;
  const ramp = rampFor(s);
  const colors = Array.from({ length: k }, (_, i) => {
    if (s.palette !== "diverging") return rampColor(ramp, i / (k - 1));
    const lo = i === 0 ? Math.min(s.min, breaks[0]!) : breaks[i - 1]!;
    const hi = i === k - 1 ? Math.max(s.max, breaks.at(-1)!) : breaks[i]!;
    return rampColor(ramp, scalePosition((lo + hi) / 2, s));
  });
  return { ...s, classes: { breaks, colors } };
}

export function colorFor(value: number, s: ColorScale): string {
  if (s.classes) return s.classes.colors[classOf(value, s.classes.breaks)]!;
  return rampColor(rampFor(s), scalePosition(value, s));
}

/** Evenly spaced legend ticks (in scale space), with their values. */
export function legendTicks(s: ColorScale, count = 5): { t: number; value: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    return { t, value: scaleValue(t, s) };
  });
}

const scaleCache = new WeakMap<object, Map<string, ColorScale>>();

/**
 * The colour scale for a loaded series, memoised per series, scale kind and classification.
 * The globe, the legend and map export all call this, so they always agree.
 */
export function scaleForSeries(series: { allValues(): number[]; variable: Variable }, kind: ScaleKind | null, classification: Classification = CONTINUOUS): ColorScale {
  const k = kind && series.variable.display.scales.includes(kind) ? kind : series.variable.display.default_scale;
  let cached = scaleCache.get(series);
  if (!cached) scaleCache.set(series, (cached = new Map()));
  const key = `${k}|${JSON.stringify(classification)}`;
  let s = cached.get(key);
  if (!s) cached.set(key, (s = classify(computeScale(series.allValues(), series.variable, k), series.allValues(), classification)));
  return s;
}

/** Comparison series colours (validated categorical slots 1-4 for the dark surface). */
export const COMPARE_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05"];

/** Line colour for a single indicator series in charts: the ramp's upper-middle step. */
export const SERIES_LINE = SEQUENTIAL[5]!;
