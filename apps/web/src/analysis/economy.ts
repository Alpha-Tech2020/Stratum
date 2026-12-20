/**
 * Rankings, change over time, regional aggregates and shares, calculated from published
 * country observations (ADR-044). Each function reports how many countries a figure rests
 * on; none fills a gap, and none uses a value from another year.
 */
import type { GeoEntity, Variable } from "../data/types";
import { cagr } from "./compare";
import type { Series } from "./series";
import { mean, quantileSorted } from "./statistics";

export interface RankRow {
  id: string;
  value: number;
  /** Competition ranking: equal values share a rank (1, 2, 2, 4). */
  rank: number;
  /** Change since the base year; null when the base year has no observation. */
  change: number | null;
  /** Percent change: levels with a positive base only (never for rates and shares). */
  percent: number | null;
  /** Compound annual growth in percent: levels only. */
  cagr: number | null;
}

/** Countries with an observation in `year`, highest first, with change since `baseYear`. */
export function rankCountries(series: Series, year: number, baseYear: number | null, ids: readonly string[]): RankRow[] {
  const level = series.variable.comparison.difference === "absolute_and_percent";
  const rows = ids.flatMap((id) => {
    const value = series.value(id, year);
    return value === null ? [] : [{ id, value }];
  }).sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  let rank = 0;
  return rows.map(({ id, value }, i) => {
    if (i === 0 || value !== rows[i - 1]!.value) rank = i + 1;
    const base = baseYear !== null && baseYear !== year ? series.value(id, baseYear) : null;
    return {
      id, value, rank,
      change: base === null ? null : value - base,
      percent: base !== null && level && base > 0 ? ((value - base) / base) * 100 : null,
      cagr: base !== null && level && baseYear! < year ? cagr({ value: base, year: baseYear! }, { value, year }) : null,
    };
  });
}

/** Whether the source itself adds this variable up across countries (register: aggregation method). */
export function isAdditive(v: Variable): boolean {
  return /^(sum|gap-filled total)$/i.test(v.aggregation_method ?? "");
}

/** Groupings carried by the country records (Natural Earth attributes). */
export const REGION_SCHEMES = [
  { id: "region_wb", label: "World Bank region" },
  { id: "region_un", label: "UN region" },
  { id: "subregion", label: "UN subregion" },
] as const;
export type RegionScheme = (typeof REGION_SCHEMES)[number]["id"];

export function regionsOf(scheme: RegionScheme, countries: readonly GeoEntity[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const c of countries) {
    const r = c.classification?.[scheme];
    if (!r) continue;
    const list = out.get(r);
    if (list) list.push(c.id);
    else out.set(r, [c.id]);
  }
  return new Map([...out].sort(([a], [b]) => a.localeCompare(b)));
}

export interface RegionRow {
  region: string;
  /** Sum of the observed countries (additive variables) or their unweighted median. */
  value: number;
  mean: number;
  min: number;
  max: number;
  /** Countries with an observation in the year, and countries in the region that the series covers in any year. */
  n: number;
  covered: number;
}

/**
 * One figure per region. Additive variables are summed over the countries that have an
 * observation. Ratios and rates are never summed or averaged as if countries were the same
 * size: they are summarised by the median country.
 */
export function aggregateRegions(series: Series, year: number, regions: Map<string, string[]>): RegionRow[] {
  const additive = isAdditive(series.variable);
  return [...regions].flatMap(([region, ids]) => {
    const v = ids.map((id) => series.value(id, year)).filter((x): x is number => x !== null).sort((a, b) => a - b);
    if (!v.length) return [];
    return [{
      region, n: v.length, covered: ids.filter((id) => series.row(id)).length,
      value: additive ? v.reduce((a, b) => a + b, 0) : quantileSorted(v, 0.5),
      mean: mean(v), min: v[0]!, max: v.at(-1)!,
    }];
  }).sort((a, b) => b.value - a.value);
}

export interface ShareSeries {
  years: number[];
  /** Percent of the sum of all observed countries, per requested country. */
  shares: Map<string, (number | null)[]>;
  /** Countries in the denominator each year: it changes, and the interface must show that. */
  denominators: number[];
}

/** Share of the observed total. Refuses variables the source does not add up across countries. */
export function sharesOfTotal(series: Series, ids: readonly string[], from: number, to: number): ShareSeries {
  if (!isAdditive(series.variable)) throw new Error(`${series.variable.id} is not additive: shares have no meaning`);
  const years = series.years.filter((y) => y >= from && y <= to);
  const totals = years.map((y) => {
    let sum = 0;
    let n = 0;
    for (const id of series.entityIds) {
      const v = series.value(id, y);
      if (v !== null) {
        sum += v;
        n++;
      }
    }
    return { sum, n };
  });
  return {
    years,
    denominators: totals.map((t) => t.n),
    shares: new Map(ids.map((id) => [id, years.map((y, i) => {
      const v = series.value(id, y);
      return v === null || totals[i]!.sum <= 0 ? null : (v / totals[i]!.sum) * 100;
    })])),
  };
}
