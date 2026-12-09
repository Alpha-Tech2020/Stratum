import { useMemo, useState } from "react";
import { COMPARE_COLORS } from "../analysis/scale";
import { commonYears, difference, indexRow } from "../analysis/compare";
import type { Series } from "../analysis/series";
import { useSeriesList } from "../data/runtime";
import type { Variable } from "../data/types";
import { formatDifference, formatPercentChange, formatValue } from "../format";
import { getEngine } from "../globe/GlobeEngine";
import { MAX_COMPARE, useStratum } from "../state/store";
import { LineChart } from "./charts/LineChart";
import { DataClassTag } from "./DataClassTag";
import { IconClose } from "./icons";
import { TOPICS, fmt, useIndicatorVariables, yearRanges } from "./indicators";

type Mode = "values" | "indexed";

/**
 * Comparison of 2-4 countries: values at the cursor year with calculated differences,
 * a multi-series chart (or an index to a chosen base year), and a matrix of every
 * indicator. Each country keeps its colour slot for as long as it stays compared, and the
 * same colour outlines it on the globe.
 */
export function CompareWorkspace() {
  const compare = useStratum((s) => s.compare);
  const slots = useStratum((s) => s.compareSlots);
  const entities = useStratum((s) => s.entities);
  const year = useStratum((s) => s.time.year);
  const setYear = useStratum((s) => s.setYear);
  const indicator = useStratum((s) => s.indicator);
  const baseYearPref = useStratum((s) => s.compareBaseYear);
  const setBaseYear = useStratum((s) => s.setCompareBaseYear);
  const { removeCompare, clearCompare, setRightPanel, setSelected } = useStratum.getState();
  const { variables } = useIndicatorVariables();
  const [varId, setVarId] = useState<string>(() => indicator ?? "wdi.ny.gdp.pcap.cd");
  const [mode, setMode] = useState<Mode>("values");
  const ids = useMemo(() => variables.map((v) => v.id), [variables]);
  const series = useSeriesList(ids);
  const v = variables.find((x) => x.id === varId) ?? variables[0];
  const s = v ? series.get(v.id) : undefined;
  const color = (id: string) => COMPARE_COLORS[slots[id] ?? 0]!;
  const name = (id: string) => entities.get(id)?.name ?? id;
  const enough = compare.length >= 2;

  const common = s ? commonYears(s, compare) : [];
  const indexable = !!v?.comparison.indexable;
  const effMode: Mode = indexable ? mode : "values";
  const baseYear = baseYearPref !== null && common.includes(baseYearPref) ? baseYearPref : common[0] ?? null;
  // Table year: the cursor when set, otherwise the latest year every country has.
  const tableYear = year ?? common.at(-1) ?? null;

  return (
    <aside className="inspector compare" aria-label="Comparison">
      <header>
        <div>
          <div className="eyebrow">Comparison · {compare.length} of {MAX_COMPARE}</div>
          <h2>Compare countries</h2>
        </div>
        <button className="icon-btn" onClick={() => setRightPanel("inspector")} aria-label="Close comparison" title="Close (keeps the selection)">
          <IconClose />
        </button>
      </header>
      <ul className="cmp-list">
        {compare.map((id) => (
          <li key={id} data-entity={id}>
            <i className="swatch" style={{ background: color(id) }} />
            <button className="link" onClick={() => { setSelected(id); getEngine()?.flyToEntity(id); }}>{name(id)}</button>
            <button className="icon-btn sm" onClick={() => removeCompare(id)} aria-label={`Remove ${name(id)} from comparison`}><IconClose /></button>
          </li>
        ))}
      </ul>
      <div className="cmp-actions">
        <button onClick={clearCompare}>Clear all</button>
      </div>
      <div className="insp-body">
        {!enough && (
          <p className="note">Add at least one more country: open a country (globe or search) and choose <b>Compare</b>. Up to {MAX_COMPARE}.</p>
        )}
        {enough && v && (
          <>
            <section>
              <label className="field">
                <span>Indicator</span>
                <select value={v.id} onChange={(e) => setVarId(e.target.value)} aria-label="Comparison indicator">
                  {TOPICS.map(([t, label]) => (
                    <optgroup key={t} label={label}>
                      {variables.filter((x) => x.topic === t).map((x) => <option key={x.id} value={x.id}>{x.short_label}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <div className="trend-head"><span>{v.label}</span><DataClassTag value={v.data_class} /></div>
              <div className="note">{effMode === "indexed" ? `Index, ${baseYear} = 100 (calculated)` : v.unit}</div>
              <div className="seg" role="group" aria-label="Chart mode">
                <button className={effMode === "values" ? "on" : ""} aria-pressed={effMode === "values"} onClick={() => setMode("values")}>Values</button>
                <button
                  className={effMode === "indexed" ? "on" : ""}
                  aria-pressed={effMode === "indexed"}
                  disabled={!indexable || common.length === 0}
                  title={!indexable ? "Rates and shares are compared directly, not indexed" : common.length === 0 ? "No year with observations for every country" : undefined}
                  onClick={() => setMode("indexed")}
                >
                  Indexed
                </button>
              </div>
              {effMode === "indexed" && baseYear !== null && (
                <label className="field inline">
                  <span>Base year</span>
                  <select value={baseYear} onChange={(e) => setBaseYear(Number(e.target.value))} aria-label="Index base year">
                    {common.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </label>
              )}
            </section>
            {!s ? <p className="ib-loading">Loading series…</p> : (
              <>
                <CompareChart s={s} v={v} ids={compare} color={color} name={name} mode={effMode} baseYear={baseYear} year={year} onYear={setYear} />
                <CoverageNote s={s} ids={compare} common={common} name={name} />
                <ValueTable s={s} v={v} ids={compare} color={color} name={name} year={tableYear} cursorSet={year !== null} />
              </>
            )}
            <Matrix variables={variables} series={series} ids={compare} color={color} name={name} year={tableYear} />
            <p className="note">
              Values are World Bank observations for the same year; a missing year stays empty and is never filled. Differences,
              percent changes and indices are calculated by STRATUM. Rates and shares are differenced in percentage points.
            </p>
          </>
        )}
      </div>
    </aside>
  );
}

function CompareChart({ s, v, ids, color, name, mode, baseYear, year, onYear }: {
  s: Series; v: Variable; ids: string[]; color(id: string): string; name(id: string): string;
  mode: Mode; baseYear: number | null; year: number | null; onYear(y: number): void;
}) {
  const lines = ids.map((id) => ({
    id,
    label: name(id),
    color: color(id),
    values: mode === "indexed" && baseYear !== null ? indexRow(s, id, baseYear) : s.row(id) ?? s.years.map(() => null),
  }));
  const f = mode === "indexed" ? (x: number) => x.toFixed(0) : fmt(v, true);
  const reference = mode === "indexed" ? 100 : v.display.palette === "diverging" ? v.display.center ?? 0 : undefined;
  return (
    <section>
      <LineChart
        years={s.years}
        series={lines}
        format={f}
        cursorYear={year}
        onYear={onYear}
        reference={reference}
        height={170}
        title={`${v.short_label}: ${lines.map((l) => l.label).join(", ")}`}
      />
      <ul className="chart-legend">
        {lines.map((l) => {
          const last = [...l.values].reverse().findIndex((x) => x !== null);
          const lastIdx = last < 0 ? -1 : l.values.length - 1 - last;
          return (
            <li key={l.id}>
              <i style={{ background: l.color }} />
              <span>{l.label}</span>
              {lastIdx >= 0 && <span className="mono muted">{s.years[lastIdx]}: {f(l.values[lastIdx]!)}</span>}
              {lastIdx < 0 && <span className="muted">{mode === "indexed" ? "no base-year observation" : "no observations"}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function CoverageNote({ s, ids, common, name }: { s: Series; ids: string[]; common: number[]; name(id: string): string }) {
  const missing = ids.filter((id) => s.entityYears(id).length === 0);
  return (
    <p className="note cmp-cov">
      {common.length
        ? <>Common observation years: <span className="mono">{common.length}</span> ({yearRanges(common)}).</>
        : <>No year has an observation for every country; values cannot be compared for the same year.</>}
      {missing.length > 0 && <> No observations at all: {missing.map(name).join(", ")}.</>}
    </p>
  );
}

function ValueTable({ s, v, ids, color, name, year, cursorSet }: {
  s: Series; v: Variable; ids: string[]; color(id: string): string; name(id: string): string; year: number | null; cursorSet: boolean;
}) {
  if (year === null) return null;
  const ref = ids[0]!;
  const refVal = s.value(ref, year);
  return (
    <section>
      <h3>{year} <span className="h-src">{cursorSet ? "timeline year" : "latest common year"} · vs {name(ref)}</span></h3>
      <table className="cmp-table">
        <thead>
          <tr><th>Country</th><th>Value</th><th>Difference <span className="calc">Calc.</span></th></tr>
        </thead>
        <tbody>
          {ids.map((id, i) => {
            const val = s.value(id, year);
            const d = i > 0 && val !== null && refVal !== null ? difference(val, refVal, v) : null;
            return (
              <tr key={id}>
                <th><i className="swatch" style={{ background: color(id) }} />{name(id)}</th>
                <td className="mono">{val !== null ? formatValue(val, v.format, { compact: true }) : <span className="muted">no observation</span>}</td>
                <td className="mono">
                  {i === 0 ? <span className="muted">reference</span>
                    : d ? <>{formatDifference(d.absolute, v.format, d.mode)}{d.percent !== null && <span className="muted"> ({formatPercentChange(d.percent)})</span>}</>
                    : <span className="muted">n/a</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Matrix({ variables, series, ids, color, name, year }: {
  variables: Variable[]; series: Map<string, Series>; ids: string[]; color(id: string): string; name(id: string): string; year: number | null;
}) {
  const entities = useStratum((st) => st.entities);
  const code = (id: string) => entities.get(id)?.identifiers.iso3166_1_alpha3 ?? name(id).slice(0, 3).toUpperCase();
  if (year === null) return null;
  return (
    <section>
      <h3>All indicators, {year}</h3>
      <div className="cmp-matrix-wrap">
        <table className="cmp-table cmp-matrix">
          <thead>
            <tr>
              <th>Indicator</th>
              {ids.map((id) => (
                <th key={id} title={name(id)} className="mono"><i className="swatch" style={{ background: color(id) }} />{code(id)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {TOPICS.flatMap(([t]) => variables.filter((x) => x.topic === t)).map((v) => {
              const s = series.get(v.id);
              return (
                <tr key={v.id}>
                  <th title={`${v.label} (${v.unit})`}>{v.short_label}</th>
                  {ids.map((id) => {
                    if (!s) return <td key={id} className="mono">…</td>;
                    const val = s.value(id, year);
                    const earlier = val === null ? s.latestAtOrBefore(id, year) : null;
                    return (
                      <td key={id} className="mono">
                        {val !== null ? formatValue(val, v.format, { compact: true })
                          : earlier ? <span className="muted" title={`No ${year} observation; latest earlier is ${earlier.year}`}>{formatValue(earlier.value, v.format, { compact: true })}<sup>{earlier.year}</sup></span>
                          : <span className="muted">—</span>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note">
        Grey values with a superscript year have no {year} observation: they are the latest earlier observation, for context
        only, and are not comparable with {year} values. “—” means no observation in or before {year}.
      </p>
    </section>
  );
}
