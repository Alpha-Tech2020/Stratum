import { useMemo } from "react";
import type { LayerManifest, Variable } from "../data/types";
import { INDICATOR_LAYER, useStratum } from "../state/store";
import type { Series } from "../analysis/series";
import { formatValue } from "../format";

export const TOPICS: [Variable["topic"], string][] = [
  ["economy", "Economy"],
  ["demographics", "Demographics"],
  ["environment", "Environment"],
];

/** The indicator variables published by the WDI layer, in register order. */
export function useIndicatorVariables(): { manifest?: LayerManifest; variables: Variable[] } {
  const catalog = useStratum((s) => s.catalog);
  return useMemo(() => {
    const manifest = catalog?.manifests.find((m) => m.id === INDICATOR_LAYER);
    const ids = manifest?.encoding.variables ?? [];
    return { manifest, variables: (catalog?.variables ?? []).filter((v) => ids.includes(v.id)) };
  }, [catalog]);
}

export const fmt = (v: Variable, compact = false) => (x: number) => formatValue(x, v.format, { compact });

/**
 * Value shown for an entity at the cursor year. `exact` is the observation for that year;
 * when there is none, `latest` is the most recent earlier observation, which the UI must
 * label with its own year (it is never presented as the cursor year's value).
 */
export interface YearValue {
  year: number | null;
  exact: number | null;
  latest: { value: number; year: number } | null;
}

export function valueAt(series: Series | undefined, entityId: string, year: number | null): YearValue {
  if (!series) return { year, exact: null, latest: null };
  if (year === null) return { year, exact: null, latest: series.latest(entityId) };
  const exact = series.value(entityId, year);
  return { year, exact, latest: exact === null ? series.latestAtOrBefore(entityId, year) : null };
}

/** Observation coverage of one entity: count, first and last year, and gap years inside that span. */
export function entityCoverage(series: Series, entityId: string): { count: number; first?: number; last?: number; gaps: number[] } {
  const years = series.entityYears(entityId);
  if (!years.length) return { count: 0, gaps: [] };
  const first = years[0]!;
  const last = years.at(-1)!;
  const have = new Set(years);
  const gaps = series.years.filter((y) => y > first && y < last && !have.has(y));
  return { count: years.length, first, last, gaps };
}

/** Compress years into ranges: [1991, 1992, 1993, 1997] -> "1991–1993, 1997". */
export function yearRanges(years: number[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < years.length) {
    let j = i;
    while (j + 1 < years.length && years[j + 1] === years[j]! + 1) j++;
    out.push(i === j ? `${years[i]}` : `${years[i]}–${years[j]}`);
    i = j + 1;
  }
  return out.join(", ");
}
