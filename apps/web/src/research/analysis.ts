import { commonYears } from "../analysis/compare";
import { isAdditive, sharesOfTotal, type ShareSeries } from "../analysis/economy";
import type { Series } from "../analysis/series";
import { bestCommonYear, formatP, linearRegression, outliers, pairByYear, pearson, SMALL_SAMPLE, spearman, type Pair, type Pairing, type Result, type Correlation, type Regression } from "../analysis/statistics";
import { cagr } from "../analysis/compare";
import type { GeoEntity } from "../data/types";
import { studyIds, type ResearchProject } from "./project";

export interface Association {
  pairing: Pairing;
  ids: string[];
  /** Whether each axis is really logarithmic: asked for, and offered by the variable. */
  log: { x: boolean; y: boolean };
  pearson: Result<Correlation>;
  spearman: Result<Correlation>;
  fit: Result<Regression>;
  /** Countries whose residual lies outside Tukey's fences, largest first. */
  unusual: (Pair & { residual: number })[];
}

export const allowsLog = (s: Series) => s.variable.display.scales.includes("log");

/** The whole association study as one pure calculation, so panel, saved result and report agree. */
export function associate(p: ResearchProject, x: Series, y: Series, countries: readonly GeoEntity[]): Association | null {
  const ids = studyIds(p.area, countries);
  const year = p.year ?? bestCommonYear(x, y, ids);
  if (year === null) return null;
  const log = { x: p.logX && allowsLog(x), y: p.logY && allowsLog(y) };
  const pairing = pairByYear(x, y, year, ids, log);
  const tx = pairing.pairs.map((q) => (log.x ? Math.log10(q.x) : q.x));
  const ty = pairing.pairs.map((q) => (log.y ? Math.log10(q.y) : q.y));
  const fit = linearRegression(tx, ty);
  let unusual: Association["unusual"] = [];
  if (fit.ok) {
    const res = pairing.pairs.map((q, i) => ({ ...q, residual: ty[i]! - fit.value.intercept - fit.value.slope * tx[i]! }));
    const o = outliers(res, (r) => r.residual);
    if (o.ok) unusual = o.value.items.sort((a, b) => Math.abs(b.residual) - Math.abs(a.residual));
  }
  return { pairing, ids, log, pearson: pearson(tx, ty), spearman: spearman(tx, ty), fit, unusual };
}

const sig = (v: number, d = 3) => Number(v.toPrecision(d)).toLocaleString("en-GB", { maximumSignificantDigits: d });

/** Labelled results, worded the same in the panel, in saved results and in the report. */
export function associationRows(a: Association, x: Series, y: Series): [string, string][] {
  const { pairing: g } = a;
  const left = [[g.missingBoth.length, "neither value"], [g.missingX.length, `no ${x.variable.short_label}`], [g.missingY.length, `no ${y.variable.short_label}`], [g.nonPositive.length, "zero or negative on a log axis"]] as const;
  const c = (r: Result<Correlation>) => (r.ok ? `${r.value.r.toFixed(3)} (${formatP(r.value.p)})` : `Not calculated: ${r.reason}`);
  const f = a.fit;
  return [
    ["Observation year", String(g.year)],
    ["Sample size", `n = ${g.pairs.length} of ${a.ids.length} countries and territories`],
    ["Left out", left.filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join("; ") || "none"],
    [`Pearson's r${a.log.x || a.log.y ? " (logged)" : ""}`, c(a.pearson)],
    ["Spearman's rank correlation", c(a.spearman)],
    ...(f.ok ? [
      ["Fitted line", `${a.log.y ? "log₁₀ y" : "y"} = ${sig(f.value.intercept)} ${f.value.slope < 0 ? "−" : "+"} ${sig(Math.abs(f.value.slope))} × ${a.log.x ? "log₁₀ x" : "x"}`],
      ["Slope, 95% interval", `${sig(f.value.slope)} (${sig(f.value.slopeCI[0])} to ${sig(f.value.slopeCI[1])})`],
      ["R²", f.value.r2.toFixed(3)],
    ] as [string, string][] : []),
  ];
}

/** A plain reading of the slope, and the cautions that apply to this sample. Fixed wording, no judgement. */
export function readingNotes(a: Association): string[] {
  const out: string[] = [];
  if (a.fit.ok) {
    const b = a.fit.value.slope;
    if (a.log.x && a.log.y) out.push(`On average across these countries, x higher by 10% goes with y ${b < 0 ? "lower" : "higher"} by about ${Math.abs((1.1 ** b - 1) * 100).toFixed(1)}%.`);
    out.push(`The line accounts for ${(a.fit.value.r2 * 100).toFixed(0)}% of the variation in y${a.log.y ? " (logged)" : ""}.`);
  }
  if (a.pairing.pairs.length < SMALL_SAMPLE) out.push(`Small sample (n < ${SMALL_SAMPLE}): one or two countries can change the result.`);
  if (a.pairing.pairs.length < a.ids.length / 2) out.push("Fewer than half of the study area has both values, so the sample may not represent it.");
  out.push("Correlation is not causation: a third factor, or influence in the other direction, can produce the same pattern.");
  out.push("The p-values assume independent observations. Neighbouring countries often resemble each other, so the real uncertainty is larger.");
  return out;
}

export interface ChangeRow {
  id: string;
  start: { year: number; value: number } | null;
  end: { year: number; value: number } | null;
  absolute: number | null;
  percent: number | null;
  cagr: number | null;
  shareStart: number | null;
  shareEnd: number | null;
}

export interface Change {
  from: number;
  to: number;
  rows: ChangeRow[];
  shares: ShareSeries | null;
  common: number[];
}

/** Change between the exact start and end years. A country without one of them gets no change figure. */
export function changeOverTime(p: ResearchProject, s: Series): Change {
  const { from, to } = p;
  const level = s.variable.comparison.difference === "absolute_and_percent";
  const shares = isAdditive(s.variable) ? sharesOfTotal(s, p.countries, from, to) : null;
  const rows = p.countries.map((id): ChangeRow => {
    const a = s.value(id, from);
    const b = s.value(id, to);
    const both = a !== null && b !== null;
    const row = shares?.shares.get(id);
    return {
      id,
      start: a === null ? null : { year: from, value: a },
      end: b === null ? null : { year: to, value: b },
      absolute: both ? b - a : null,
      percent: both && level && a > 0 ? ((b - a) / a) * 100 : null,
      cagr: both && level ? cagr({ value: a, year: from }, { value: b, year: to }) : null,
      shareStart: row?.[shares!.years.indexOf(from)] ?? null,
      shareEnd: row?.[shares!.years.indexOf(to)] ?? null,
    };
  });
  return { from, to, rows, shares, common: commonYears(s, p.countries).filter((y) => y >= from && y <= to) };
}
