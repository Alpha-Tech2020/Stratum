import { useMemo, useState } from "react";
import { aggregateRegions, isAdditive, rankCountries, regionsOf, REGION_SCHEMES, type RegionScheme } from "../analysis/economy";
import type { Series } from "../analysis/series";
import { useCountries, useEntityName } from "../data/runtime";
import { download, fileSlug, toCsv } from "../files";
import { formatDifference, formatPercentChange, formatValue } from "../format";
import { getEngine } from "../globe/GlobeEngine";
import { useStratum } from "../state/store";
import { DataClassTag } from "./DataClassTag";

function Head({ s, year }: { s: Series; year: number }) {
  const catalog = useStratum((st) => st.catalog);
  const v = s.variable;
  return (
    <>
      <div className="trend-head"><span>{v.label}, {year}</span><DataClassTag value={v.data_class} /></div>
      <p className="note">Unit: {v.unit}. Source: {catalog?.sources.find((x) => x.id === v.source_id)?.name ?? v.source_id}, {v.source_code}.</p>
    </>
  );
}

/** Countries ranked on the indicator in the cursor year, with change since a chosen base year. */
export function Rankings({ s, year }: { s: Series; year: number }) {
  const countries = useCountries();
  const name = useEntityName();
  const selectedId = useStratum((st) => st.selectedId);
  const setSelected = useStratum((st) => st.setSelected);
  const earlier = s.observationYears().filter((y) => y < year);
  const [basePref, setBase] = useState<number | null>(null);
  const base = basePref !== null && earlier.includes(basePref) ? basePref : earlier.find((y) => y === year - 10) ?? earlier[0] ?? null;
  const rows = useMemo(() => rankCountries(s, year, base, countries.map((c) => c.id)), [s, year, base, countries]);
  const v = s.variable;
  const level = v.comparison.difference === "absolute_and_percent";
  const csv = () => download(`stratum-ranking-${fileSlug(v.short_label)}-${year}.csv`, toCsv([
    ["rank", "entity_id", "country", `value_${year}`, `change_since_${base ?? "none"}`, "percent_change", "cagr_percent", "unit", "source", "data_class"],
    ...rows.map((r) => [r.rank, r.id, name(r.id), r.value, r.change, r.percent, r.cagr, v.unit, v.source_code, v.data_class]),
  ]), "text/csv");
  return (
    <section className="group pad eco" data-testid="rankings">
      <Head s={s} year={year} />
      <div className="eco-tools">
        {base !== null && (
          <label className="field inline"><span>Change since</span>
            <select value={base} onChange={(e) => setBase(Number(e.target.value))} aria-label="Base year">{earlier.map((y) => <option key={y} value={y}>{y}</option>)}</select>
          </label>
        )}
        <button className="chip" onClick={csv}>CSV</button>
      </div>
      <table className="cmp-table eco-table">
        <thead><tr><th>#</th><th>Country</th><th>{year}</th><th>{base !== null ? <>Since {base} <span className="calc">Calc.</span></> : ""}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.id === selectedId ? "on" : ""}>
              <td className="mono muted">{r.rank}</td>
              <th><button className="link-btn" onClick={() => { setSelected(r.id); getEngine()?.flyToEntity(r.id); }}>{name(r.id)}</button></th>
              <td className="mono">{formatValue(r.value, v.format, { compact: true })}</td>
              <td className="mono" title={r.cagr !== null ? `${formatPercentChange(r.cagr)} a year, compounded` : undefined}>
                {r.change === null ? <span className="muted">no {base}</span> : level && r.percent !== null ? formatPercentChange(r.percent) : formatDifference(r.change, v.format, v.comparison.difference)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">{rows.length} countries have an observation for {year}; the rest are not ranked. {level ? "Change is the percent change between the two years." : "Change is in percentage points."}</p>
    </section>
  );
}

/** The indicator summarised by region: sums only where the source itself adds countries up. */
export function Regions({ s, year }: { s: Series; year: number }) {
  const countries = useCountries();
  const [scheme, setScheme] = useState<RegionScheme>("region_wb");
  const setStudyArea = useStratum((st) => st.setStudyArea);
  const groups = useMemo(() => regionsOf(scheme, countries), [scheme, countries]);
  const rows = useMemo(() => aggregateRegions(s, year, groups), [s, year, groups]);
  const v = s.variable;
  const sum = isAdditive(v);
  const total = rows.reduce((a, r) => a + r.value, 0);
  const f = (x: number) => formatValue(x, v.format, { compact: true });
  return (
    <section className="group pad eco" data-testid="regions">
      <Head s={s} year={year} />
      <label className="field inline"><span>Group by</span>
        <select value={scheme} onChange={(e) => setScheme(e.target.value as RegionScheme)} aria-label="Region scheme">{REGION_SCHEMES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
      </label>
      <table className="cmp-table eco-table">
        <thead><tr><th>Region</th><th>{sum ? "Sum" : "Median country"} <span className="calc">Calc.</span></th><th>{sum ? "Share" : "Range"}</th><th>Countries</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.region}>
              <th><button className="link-btn" title="Show only this region on the globe" onClick={() => setStudyArea(groups.get(r.region)!)}>{r.region}</button></th>
              <td className="mono">{f(r.value)}</td>
              <td className="mono">{sum ? `${((r.value / total) * 100).toFixed(1)}%` : `${f(r.min)} to ${f(r.max)}`}</td>
              <td className="mono">{r.n}/{r.covered}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        {sum
          ? "Sums of the countries that have an observation, and their share of that sum. A missing country lowers its region's sum. These are not the World Bank's own regional aggregates, which fill gaps."
          : "The unweighted median country: each country counts once, whatever its size. This is not a regional average."}
        {" "}Countries: with an observation in {year} / covered by the indicator. Region names come from Natural Earth's country attributes, which can lag behind the current official groupings.
      </p>
    </section>
  );
}
