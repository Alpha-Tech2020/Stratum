import { useMemo, useState } from "react";
import { COMPARE_COLORS } from "../analysis/scale";
import { intelStore, useRegistry, useSeries } from "../data/runtime";
import { formatValue } from "../format";
import { isIntelLayer } from "../intel/filter";
import { COUNTS_LAYER, loadCounts, useAsync, yearlyCounts } from "../intel/reference";
import { windowLabel } from "../intel/time";
import { useActiveIntelLayers } from "../intel/useIntelEngine";
import { MAX_COMPARE, useStratum } from "../state/store";
import { LineChart } from "./charts/LineChart";
import { DataClassTag } from "./DataClassTag";
import { VIOLENCE_COLORS } from "./GeopoliticsTab";
import { useIndicatorVariables } from "./indicators";

const nf = (n: number) => n.toLocaleString("en-GB");
const FEED_DEFAULT = ["ucdp-candidate-events", "gdelt-events-7d"];

/**
 * Investigation workspace: compare up to four countries (the comparison set shared with
 * the Compare workspace) on recorded event counts over time, records per dataset in the
 * event window, and World Bank indicators shown as context. Every chart has its unit,
 * source and data class; tables carry the exact numbers; missing values stay missing.
 */
export function InvestigatePanel() {
  const compare = useStratum((s) => s.compare);
  return (
    <div className="panel-body investigate" data-testid="investigate-panel">
      <Countries />
      {compare.length === 0 ? (
        <p className="panel-empty">Add one or more countries to compare their recorded events and indicators.</p>
      ) : (
        <>
          <CountsOverTime />
          <WindowCoverage />
          <IndicatorContext />
        </>
      )}
    </div>
  );
}

function useColors() {
  const slots = useStratum((s) => s.compareSlots);
  return (id: string) => COMPARE_COLORS[slots[id] ?? 0]!;
}

function Countries() {
  const compare = useStratum((s) => s.compare);
  const toggle = useStratum((s) => s.toggleCompare);
  const entities = useStratum((s) => s.entities);
  const selectedId = useStratum((s) => s.selectedId);
  const color = useColors();
  const options = useMemo(
    () => [...entities.values()].filter((e) => e.kind === "adm0").sort((a, b) => a.name.localeCompare(b.name)),
    [entities],
  );
  const full = compare.length >= MAX_COMPARE;
  const sel = selectedId ? entities.get(selectedId) : undefined;
  return (
    <div className="group" data-testid="investigate-countries">
      <h3>Countries <span className="h-src">{compare.length} of {MAX_COMPARE}</span></h3>
      <div className="chip-row">
        {compare.map((id) => (
          <button key={id} className="chip on" onClick={() => toggle(id)} aria-label={`Remove ${entities.get(id)?.name ?? id}`}>
            <i className="swatch" style={{ background: color(id) }} />{entities.get(id)?.name ?? id} <span aria-hidden>×</span>
          </button>
        ))}
        {!full && sel?.kind === "adm0" && !compare.includes(sel.id) && (
          <button className="chip" onClick={() => toggle(sel.id)}>+ {sel.name}</button>
        )}
        {!full && (
          <select value="" onChange={(e) => e.target.value && toggle(e.target.value)} aria-label="Add country">
            <option value="">+ Country</option>
            {options.filter((e) => !compare.includes(e.id)).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}
      </div>
      <p className="note">The same set is used by the Compare workspace in the inspector.</p>
    </div>
  );
}

function CountsOverTime() {
  const compare = useStratum((s) => s.compare);
  const entities = useStratum((s) => s.entities);
  const year = useStratum((s) => s.time.year);
  const setYear = useStratum((s) => s.setYear);
  const color = useColors();
  const counts = useAsync(COUNTS_LAYER, loadCounts);
  const [off, setOff] = useState<string[]>([]);
  if (counts.state !== "ready")
    return (
      <div className="group">
        <h3>Recorded organised violence per year</h3>
        <p className="note">
          {counts.state === "loading" ? "Loading counts…" : <>Counts could not be loaded ({counts.error}). <button className="link-btn" onClick={counts.retry}>Retry</button></>}
        </p>
      </div>
    );
  const doc = counts.value;
  const cats = doc.categories.map((c, i) => ({ ...c, i })).filter((c) => !off.includes(c.id));
  const per = compare.map((id) => {
    const y = yearlyCounts(doc, id);
    return { id, years: y.years, values: y.years.map((_, k) => cats.reduce((s, c) => s + y.byCat[c.i]![k]!, 0)) };
  });
  const years = per[0]?.years ?? [];
  const name = (id: string) => entities.get(id)?.name ?? id;
  return (
    <div className="group" data-testid="investigate-counts">
      <h3>Recorded organised violence per year <span className="h-src">UCDP GED</span></h3>
      <div className="chip-row" role="group" aria-label="Types of violence">
        {doc.categories.map((c, i) => (
          <button key={c.id} className={`chip ${off.includes(c.id) ? "" : "on"}`} aria-pressed={!off.includes(c.id)}
            onClick={() => setOff(off.includes(c.id) ? off.filter((x) => x !== c.id) : [...off, c.id])}>
            <i className="swatch" style={{ background: VIOLENCE_COLORS[i] }} />{c.label}
          </button>
        ))}
      </div>
      <div className="pad">
        <LineChart
          title="UCDP GED event records per year"
          years={years}
          series={per.map((p) => ({ id: p.id, label: name(p.id), color: color(p.id), values: p.values }))}
          format={(v) => nf(Math.round(v))}
          cursorYear={year}
          onYear={setYear}
        />
        <p className="note">Unit: event records per year ({cats.map((c) => c.label).join(", ") || "no type selected"}). <DataClassTag value={doc.data_class} /> {doc.definition}</p>
        <details className="defn">
          <summary>Table</summary>
          <div className="table-scroll">
            <table className="kv num">
              <thead><tr><th>Year</th>{per.map((p) => <th key={p.id}>{name(p.id)}</th>)}</tr></thead>
              <tbody>
                {[...years].reverse().map((y, k) => {
                  const i = years.length - 1 - k;
                  return <tr key={y}><th className="mono">{y}</th>{per.map((p) => <td key={p.id} className="mono">{nf(p.values[i]!)}</td>)}</tr>;
                })}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </div>
  );
}

function WindowCoverage() {
  const compare = useStratum((s) => s.compare);
  const entities = useStratum((s) => s.entities);
  const catalog = useStratum((s) => s.catalog);
  const t = useStratum((s) => s.intelTime);
  const version = useStratum((s) => s.intelVersion);
  const setLayer = useStratum((s) => s.setLayer);
  const active = useActiveIntelLayers();
  const registry = useRegistry();
  const table = useMemo(() => {
    void version;
    return active.map((m) => {
      const n = new Map<string, number>();
      const st = intelStore.status(m);
      for (const e of intelStore.events(m.id)) {
        const c = e.location.country_id;
        if (c && compare.includes(c)) n.set(c, (n.get(c) ?? 0) + 1);
      }
      return { m, n, st };
    });
  }, [active, compare, version]);
  const all = (catalog?.manifests ?? []).filter(isIntelLayer);
  return (
    <div className="group" data-testid="investigate-window">
      <h3>Records per dataset {t.window && <span className="h-src mono">{windowLabel(t.window, t.resolution)} UTC</span>}</h3>
      {!active.length ? (
        <p className="note pad">
          No event dataset is shown.{" "}
          <button className="link-btn" onClick={() => FEED_DEFAULT.forEach((id) => setLayer(id, { visible: true }))}>Show the 2026 datasets</button>{" "}
          or choose datasets in the Intelligence panel.
        </p>
      ) : (
        <div className="pad table-scroll">
          <table className="kv num">
            <thead><tr><th>Dataset</th>{compare.map((id) => <th key={id}>{entities.get(id)?.name ?? registry.name(id)}</th>)}</tr></thead>
            <tbody>
              {table.map(({ m, n, st }) => (
                <tr key={m.id}>
                  <th>{m.title}</th>
                  {compare.map((id) => (
                    <td key={id} className="mono">
                      {st.outOfCoverage ? "not covered" : st.loading ? "…" : st.failed.length ? "unavailable" : nf(n.get(id) ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="note pad">
        Records located in each country in the window (step it in the Intelligence panel). Datasets differ in scope and method — UCDP codes
        deadly organised violence from cited sources; GDELT machine-codes news reports — so their counts are not comparable with each other,
        and none measures severity.
      </p>
      <table className="kv pad-table">
        <tbody>
          {all.map((m) => <tr key={m.id}><th>{m.title}</th><td className="mono">{m.temporal.start?.slice(0, 10)} – {m.temporal.end?.slice(0, 10)}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

function IndicatorContext() {
  const compare = useStratum((s) => s.compare);
  const entities = useStratum((s) => s.entities);
  const catalog = useStratum((s) => s.catalog);
  const year = useStratum((s) => s.time.year);
  const setYear = useStratum((s) => s.setYear);
  const color = useColors();
  const { variables } = useIndicatorVariables();
  const [id, setId] = useState("wdi.ny.gdp.pcap.cd");
  const variable = variables.find((v) => v.id === id) ?? variables[0];
  const { series, state } = useSeries(variable?.id);
  if (!variable) return null;
  const source = catalog?.sources.find((s) => s.id === variable.source_id);
  const years = series?.years ?? [];
  const rows = compare.map((c) => ({ id: c, values: years.map((y) => series?.value(c, y) ?? null) }));
  const missing = rows.map((r) => ({ id: r.id, n: r.values.filter((v) => v === null).length }));
  return (
    <div className="group" data-testid="investigate-context">
      <h3>Context indicator <span className="h-src">{source?.name ?? variable.source_id}</span></h3>
      <div className="pad">
        <label className="field">
          Indicator
          <select value={variable.id} onChange={(e) => setId(e.target.value)} aria-label="Context indicator">
            {variables.map((v) => <option key={v.id} value={v.id}>{v.short_label}</option>)}
          </select>
        </label>
        {!series ? (
          <p className="note">{state?.status === "error" ? "The indicator could not be loaded." : "Loading…"}</p>
        ) : (
          <>
            <LineChart
              title={variable.label}
              years={years}
              series={rows.map((r) => ({ id: r.id, label: entities.get(r.id)?.name ?? r.id, color: color(r.id), values: r.values }))}
              format={(v) => formatValue(v, variable.format, { compact: true })}
              cursorYear={year}
              onYear={setYear}
            />
            <p className="note">
              Unit: {variable.unit}. <DataClassTag value={variable.data_class} /> Missing years are gaps in the line; no value is filled or
              interpolated
              {missing.some((m) => m.n) ? ` (${missing.filter((m) => m.n).map((m) => `${entities.get(m.id)?.name ?? m.id}: ${m.n} missing`).join("; ")})` : ""}.
            </p>
            <p className="note"><b>Context, not causation.</b> The indicator is shown alongside the event counts for orientation; moving together does not mean one explains the other.</p>
          </>
        )}
      </div>
    </div>
  );
}
