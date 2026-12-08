import type { Variable } from "../data/types";
import type { Series } from "./series";

/**
 * Comparison arithmetic. These are STRATUM calculations on source observations, and the
 * UI labels them "Calculated". Each refuses to produce a number where it would mislead:
 * percent differences of rates (use percentage points instead), indices of growth rates,
 * or ratios involving zero or negative bases.
 */
export interface Difference {
  /** a - b, in the variable's unit (percentage points for rates and shares). */
  absolute: number;
  /** (a - b) / |b| × 100, only when meaningful. */
  percent: number | null;
  mode: Variable["comparison"]["difference"];
}

export function difference(a: number, b: number, variable: Variable): Difference {
  const mode = variable.comparison.difference;
  const percent = mode === "absolute_and_percent" && b > 0 && a >= 0 ? ((a - b) / b) * 100 : null;
  return { absolute: a - b, percent, mode };
}

/**
 * Index a row to a base year (base = 100). Returns null for every year when the base
 * year has no observation or a non-positive value, or the variable is not indexable.
 */
export function indexRow(series: Series, entityId: string, baseYear: number): (number | null)[] {
  const row = series.row(entityId);
  if (!row || !series.variable.comparison.indexable) return series.years.map(() => null);
  const base = series.value(entityId, baseYear);
  if (base === null || base <= 0) return series.years.map(() => null);
  return row.map((v) => (v === null ? null : (v / base) * 100));
}

/** Years in which every listed entity has an observation. */
export function commonYears(series: Series, entityIds: string[]): number[] {
  if (!entityIds.length) return [];
  return series.years.filter((y) => entityIds.every((id) => series.value(id, y) !== null));
}

/** Compound annual growth rate between two observations (levels only). */
export function cagr(from: { value: number; year: number }, to: { value: number; year: number }): number | null {
  const years = to.year - from.year;
  if (years <= 0 || from.value <= 0 || to.value <= 0) return null;
  return ((to.value / from.value) ** (1 / years) - 1) * 100;
}
