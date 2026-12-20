import { useMemo } from "react";
import { COMPARE_COLORS } from "../../analysis/scale";
import type { Series } from "../../analysis/series";
import { histogram, summarise } from "../../analysis/statistics";
import { useCountries, useEntityName, useSeriesList, useSeries } from "../../data/runtime";
import { download, fileSlug, toCsv } from "../../files";
import { formatDifference, formatPercentChange, formatValue } from "../../format";
import { getEngine } from "../../globe/GlobeEngine";
import { allowsLog, associate, associationRows, changeOverTime, readingNotes } from "../../research/analysis";
import { newId } from "../../research/project";
import { INDICATOR_LAYER, useStratum } from "../../state/store";
import { Histogram } from "../charts/Histogram";
import { LineChart } from "../charts/LineChart";
import { ScatterPlot } from "../charts/ScatterPlot";
import { DataClassTag } from "../DataClassTag";
import { VariableSelect, type TabProps } from "./fields";

/** Six lines need six colours: the comparison slots, plus two neutral steps that also differ in lightness. */
const LINES = [...COMPARE_COLORS, "#e2e5ea", "#8a929e"];

export function AnalysisTab({ p, set }: TabProps) {
  return p.method === "association" ? <AssociationStudy p={p} set={set} /> : <ChangeStudy p={p} set={set} />;
}

function useRelease() {
  return useStratum((s) => s.catalog?.manifests.find((m) => m.id === INDICATOR_LAYER)?.provenance?.source_version ?? "unknown release");
}

function Failed({ id }: { id: string }) {
  const { series, state } = useSeries(id);
  if (series) return null;
  return state?.status === "error" ? <p className="note rs-warn" role="alert">Data for {id} failed to load: {state.message}</p> : <p className="note">Loading {id}…</p>;
}

function Meta({ s, axis }: { s: Series; axis: string }) {
  const v = s.variable;
  return <p className="note"><b>{axis}</b> {v.label} <DataClassTag value={v.data_class} /> World Bank WDI, {v.source_code}.{v.notes?.length ? ` ${v.notes.join(" ")}` : ""}</p>;
}

function AssociationStudy({ p, set }: TabProps) {
  const countries = useCountries();
  const name = useEntityName();
  const release = useRelease();
  const selectedId = useStratum((s) => s.selectedId);
  const setSelected = useStratum((s) => s.setSelected);
  const series = useSeriesList([p.x, p.y]);
  const x = series.get(p.x);
  const y = series.get(p.y);
  const a = useMemo(() => (x && y && countries.length ? associate(p, x, y, countries) : null), [p, x, y, countries]);
  const points = useMemo(() => a?.pairing.pairs.map((q) => ({ ...q, label: name(q.id) })) ?? [], [a, name]);
  const years = useMemo(() => (x && y ? x.observationYears().filter((v) => y.observationYears().includes(v)) : []), [x, y]);

  const controls = (
    <section className="group pad">
      <VariableSelect label="Horizontal (x): explanatory variable" value={p.x} onChange={(v) => set({ x: v, year: null })} />
      <VariableSelect label="Vertical (y): outcome" value={p.y} onChange={(v) => set({ y: v, year: null })} />
      <div className="rs-inline">
        <label className="field inline"><span>Year</span>
          <select value={p.year ?? "auto"} aria-label="Observation year" onChange={(e) => set({ year: e.target.value === "auto" ? null : Number(e.target.value) })}>
            <option value="auto">Latest well covered{a && p.year === null ? ` (${a.pairing.year})` : ""}</option>
            {[...years].reverse().map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
        {x && allowsLog(x) && <label className="rs-check"><input type="checkbox" checked={p.logX} onChange={(e) => set({ logX: e.target.checked })} /> Log x</label>}
        {y && allowsLog(y) && <label className="rs-check"><input type="checkbox" checked={p.logY} onChange={(e) => set({ logY: e.target.checked })} /> Log y</label>}
      </div>
    </section>
  );
  if (p.x === p.y) return <>{controls}<p className="panel-empty">Choose two different variables.</p></>;
  if (!x || !y) return <>{controls}<div className="pad"><Failed id={p.x} /><Failed id={p.y} /></div></>;
  if (!a) return <>{controls}<p className="panel-empty">No year has both values for any country in the study area.</p></>;

  const rows = associationRows(a, x, y);
  const onGlobe = (s: Series) => {
    const st = useStratum.getState();
    st.setIndicator(s.variable.id);
    st.setYear(a.pairing.year);
    st.setStudyArea(p.area.kind === "world" ? null : a.ids);
  };
  const title = `${y.variable.short_label} against ${x.variable.short_label}, ${a.pairing.year}`;
  const csv = () => download(`stratum-${fileSlug(p.title)}-${a.pairing.year}.csv`, toCsv([
    ["entity_id", "country", "year", x.variable.source_code, y.variable.source_code],
    ...points.map((q) => [q.id, q.label, a.pairing.year, q.x, q.y]),
  ]), "text/csv");
  return (
    <>
      {controls}
      <section className="group pad">
        <h3>Scatter plot</h3>
        <ScatterPlot
          title={`${title}, ${points.length} countries`}
          points={points} selectedId={selectedId} marked={new Set(a.unusual.slice(0, 5).map((u) => u.id))}
          x={{ label: x.variable.short_label, log: a.log.x, format: (v) => formatValue(v, x.variable.format, { compact: true }) }}
          y={{ label: y.variable.short_label, log: a.log.y, format: (v) => formatValue(v, y.variable.format, { compact: true }) }}
          line={a.fit.ok ? a.fit.value : undefined}
          onSelect={(id) => { setSelected(id); getEngine()?.flyToEntity(id); }}
        />
        <div className="rs-actions">
          <button className="chip" onClick={() => onGlobe(x)}>Map x</button>
          <button className="chip" onClick={() => onGlobe(y)}>Map y</button>
          <button className="chip" onClick={csv} disabled={!points.length}>Data (CSV)</button>
        </div>
        <Meta axis="x:" s={x} />
        <Meta axis="y:" s={y} />
      </section>
      <section className="group pad">
        <h3>Statistics <span className="calc">Calc.</span></h3>
        <table className="kv" data-testid="statistics"><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
        <div className="rs-actions">
          <button className="chip on" onClick={() => set({ results: [...p.results, { id: newId(), at: new Date().toISOString(), title, release, rows }] })}>Record result</button>
          {p.results.length > 0 && <span className="note">{p.results.length} recorded (see Write-up)</span>}
        </div>
        <h4>Reading this result</h4>
        <ul className="rs-notes">{readingNotes(a).map((n) => <li key={n}>{n}</li>)}</ul>
        {a.unusual.length > 0 && (
          <>
            <h4>Countries far from the line</h4>
            <p className="note">Residuals outside 1.5 interquartile ranges: {a.unusual.map((u) => name(u.id)).join(", ")}. They may be errors, special cases or the most informative observations; none is removed.</p>
          </>
        )}
      </section>
      <Distribution s={x} values={a.pairing.pairs.map((q) => q.x)} year={a.pairing.year} />
      <Distribution s={y} values={a.pairing.pairs.map((q) => q.y)} year={a.pairing.year} />
      <section className="group pad">
        <details className="defn">
          <summary>Data table ({points.length} countries)</summary>
          <table className="cmp-table eco-table">
            <thead><tr><th>Country</th><th>{x.variable.short_label}</th><th>{y.variable.short_label}</th></tr></thead>
            <tbody>{[...points].sort((m, n) => m.label.localeCompare(n.label)).map((q) => <tr key={q.id}><th>{q.label}</th><td className="mono">{formatValue(q.x, x.variable.format)}</td><td className="mono">{formatValue(q.y, y.variable.format)}</td></tr>)}</tbody>
          </table>
        </details>
      </section>
    </>
  );
}

function Distribution({ s, values, year }: { s: Series; values: number[]; year: number }) {
  const r = summarise(values);
  if (!r.ok) return null;
  const v = s.variable;
  const f = (n: number) => formatValue(n, v.format, { compact: true });
  const d = r.value;
  return (
    <section className="group pad">
      <h3>Distribution: {v.short_label}</h3>
      <Histogram bins={histogram(values)} format={f} title={`Distribution of ${v.short_label} in ${year}, ${d.n} countries`} />
      <table className="kv num rs-stats">
        <thead><tr><th>Mean</th><th>Median</th><th>Std dev</th><th>Quartiles</th><th>Skew</th></tr></thead>
        <tbody><tr><td className="mono">{f(d.mean)}</td><td className="mono">{f(d.median)}</td><td className="mono">{d.sd === null ? "n/a" : f(d.sd)}</td><td className="mono">{f(d.q1)} to {f(d.q3)}</td><td className="mono">{d.skewness?.toFixed(2) ?? "n/a"}</td></tr></tbody>
      </table>
      <p className="note">{v.unit}. Each country counts once, whatever its population; the mean is not a world average.</p>
    </section>
  );
}

function ChangeStudy({ p, set }: TabProps) {
  const name = useEntityName();
  const release = useRelease();
  const cursor = useStratum((s) => s.time.year);
  const setYear = useStratum((s) => s.setYear);
  const { series: s } = useSeries(p.x);
  const c = useMemo(() => (s ? changeOverTime(p, s) : null), [p, s]);
  const years = s?.observationYears() ?? [];
  const pick = (k: "from" | "to", label: string) => (
    <label className="field inline"><span>{label}</span>
      <select value={p[k]} aria-label={label} onChange={(e) => set({ [k]: Number(e.target.value) })}>
        {[...new Set([...years, p[k]])].sort((a, b) => a - b).filter((y) => (k === "from" ? y < p.to : y > p.from)).map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </label>
  );
  const controls = (
    <section className="group pad">
      <VariableSelect label="Variable" value={p.x} onChange={(x) => set({ x })} />
      <div className="rs-inline">{pick("from", "From")}{pick("to", "To")}</div>
    </section>
  );
  if (!p.countries.length) return <>{controls}<p className="panel-empty">Choose the countries to follow in Design.</p></>;
  if (!s || !c) return <>{controls}<div className="pad"><Failed id={p.x} /></div></>;
  const v = s.variable;
  const colour = (id: string) => LINES[p.countries.indexOf(id) % LINES.length]!;
  const f = (n: number) => formatValue(n, v.format, { compact: true });
  const axis = (n: number) => f(n).replace("US$", "$"); // the unit is stated under the chart; the axis is narrow
  const pct = (n: number | null) => (n === null ? "n/a" : `${n.toFixed(1)}%`);
  const span = s.years.filter((y) => y >= p.from && y <= p.to);
  const changeText = (r: (typeof c.rows)[number]) => (r.percent !== null ? formatPercentChange(r.percent) : r.absolute !== null ? formatDifference(r.absolute, v.format, v.comparison.difference) : "n/a");
  const rows: [string, string][] = c.rows.map((r) => [name(r.id), `${r.start ? f(r.start.value) : "no observation"} (${c.from}) to ${r.end ? f(r.end.value) : "no observation"} (${c.to}); change ${changeText(r)}${r.cagr !== null ? `, ${formatPercentChange(r.cagr)} a year` : ""}${c.shares ? `; share ${pct(r.shareStart)} to ${pct(r.shareEnd)}` : ""}`]);
  const legend = <ul className="chart-legend rs-legend">{p.countries.map((id) => <li key={id}><i style={{ background: colour(id) }} /><span>{name(id)}</span></li>)}</ul>;
  return (
    <>
      {controls}
      {c.shares && (
        <section className="group pad">
          <h3>Share of the observed total <span className="calc">Calc.</span></h3>
          <LineChart years={c.shares.years} cursorYear={cursor} onYear={setYear} height={200} title={`Share of ${v.short_label}, ${p.countries.map(name).join(", ")}`}
            format={(n) => `${n.toFixed(1)}%`} series={p.countries.map((id) => ({ id, label: name(id), color: colour(id), values: c.shares!.shares.get(id)! }))} />
          {legend}
          <p className="note">Percent of the sum over all countries with an observation that year: {c.shares.denominators[0]} countries in {c.from}, {c.shares.denominators.at(-1)} in {c.to}. Part of any change comes from countries entering or leaving the sum.</p>
        </section>
      )}
      <section className="group pad">
        <h3>{v.short_label}</h3>
        <LineChart years={span} cursorYear={cursor} onYear={setYear} height={200} title={`${v.short_label}, ${p.countries.map(name).join(", ")}`} format={axis}
          series={p.countries.map((id) => ({ id, label: name(id), color: colour(id), values: span.map((y) => s.value(id, y)) }))} />
        {!c.shares && legend}
        <Meta axis="" s={s} />
      </section>
      <section className="group pad">
        <h3>Change {c.from} to {c.to} <span className="calc">Calc.</span></h3>
        <div className="cmp-matrix-wrap">
          <table className="cmp-table eco-table" data-testid="change-table">
            <thead><tr><th>Country</th><th>{c.from}</th><th>{c.to}</th><th>Change</th><th>A year</th>{c.shares && <th>Share</th>}</tr></thead>
            <tbody>
              {c.rows.map((r) => (
                <tr key={r.id}>
                  <th><i className="swatch" style={{ background: colour(r.id) }} />{name(r.id)}</th>
                  <td className="mono">{r.start ? f(r.start.value) : "none"}</td><td className="mono">{r.end ? f(r.end.value) : "none"}</td>
                  <td className="mono">{changeText(r)}</td><td className="mono">{r.cagr === null ? "n/a" : formatPercentChange(r.cagr)}</td>
                  {c.shares && <td className="mono">{pct(r.shareStart)} → {pct(r.shareEnd)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note">Between the observations of exactly {c.from} and {c.to}. “A year” is compound annual growth. {c.common.length} years have an observation for every country.</p>
        <div className="rs-actions">
          <button className="chip on" onClick={() => set({ results: [...p.results, { id: newId(), at: new Date().toISOString(), title: `${v.label}, ${c.from} to ${c.to}`, release, rows }] })}>Record result</button>
          <button className="chip" onClick={() => { const st = useStratum.getState(); st.setIndicator(v.id); st.setYear(c.to); }}>Map {c.to}</button>
          {p.results.length > 0 && <span className="note">{p.results.length} recorded (see Write-up)</span>}
        </div>
      </section>
    </>
  );
}
