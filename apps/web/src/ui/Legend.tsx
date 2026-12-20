import { legendTicks, NO_DATA, NO_DATA_ALPHA, rampFor, scaleForSeries } from "../analysis/scale";
import { classOf } from "../analysis/classify";
import { stepYear } from "../analysis/time";
import { useEntity, useSeries } from "../data/runtime";
import { formatValue } from "../format";
import { INDICATOR_LAYER, useStratum } from "../state/store";
import { ClassControls } from "./ClassControls";
import { classLabels } from "./classLabels";
import { DataClassTag } from "./DataClassTag";
import { useTemporalSources } from "./temporal";

/**
 * Choropleth legend: indicator, cursor year, unit, data class, source, colour scale with
 * clamped ends marked, the no-data style, and how many countries have an observation in
 * the cursor year. Uses the same memoised scale as the globe.
 */
export function Legend() {
  const visible = useStratum((s) => s.layers[INDICATOR_LAYER]?.visible ?? false);
  const status = useStratum((s) => s.layers[INDICATOR_LAYER]);
  const indicator = useStratum((s) => s.indicator);
  const scaleKind = useStratum((s) => s.scale);
  const setScale = useStratum((s) => s.setScale);
  const year = useStratum((s) => s.time.year);
  const classification = useStratum((s) => s.classification);
  const studyArea = useStratum((s) => s.studyArea);
  const setYear = useStratum((s) => s.setYear);
  const catalog = useStratum((s) => s.catalog);
  const selectedId = useStratum((s) => s.selectedId);
  const selected = useEntity(selectedId);
  const { series, state } = useSeries(visible ? indicator : null);
  const { years } = useTemporalSources();
  if (!visible || !indicator) return null;
  const variable = catalog?.variables.find((v) => v.id === indicator);
  if (!variable) return null;
  const source = catalog?.sources.find((s) => s.id === variable.source_id);

  let body: React.ReactNode;
  if (!series) {
    body = state?.status === "error"
      ? <div className="lg-err" role="alert">Indicator data failed to load: {state.message}</div>
      : <div className="lg-muted">Loading {variable.short_label}…</div>;
  } else {
    const scale = scaleForSeries(series, scaleKind, classification);
    const ramp = rampFor(scale);
    const ticks = legendTicks(scale, 3);
    const ids = studyArea ?? series.entityIds;
    const values = year !== null ? ids.map((id) => series.value(id, year)).filter((v): v is number => v !== null) : [];
    const covered = values.length;
    const cls = scale.classes;
    const sel = selectedId && year !== null ? series.value(selectedId, year) : null;
    const latest = selectedId && year !== null && sel === null ? series.latestAtOrBefore(selectedId, year) : null;
    body = (
      <>
        {cls ? (
          <ul className="lg-classes" data-testid="legend-classes">
            {classLabels(cls.breaks, variable).map((l, i) => (
              <li key={l}>
                <i style={{ background: cls.colors[i] }} aria-hidden />
                <span className="mono">{l}</span>
                <span className="mono lg-cov" title={`Countries in this class in ${year}`}>{values.filter((v) => classOf(v, cls.breaks) === i).length}</span>
              </li>
            ))}
          </ul>
        ) : (<>
        <div className="lg-ramp" style={{ background: `linear-gradient(to right, ${ramp.join(", ")})` }} aria-hidden />
        <div className="lg-ticks mono">
          {ticks.map((t, i) => (
            <span key={i} style={{ left: `${t.t * 100}%` }}>
              {i === 0 && scale.clampedLow ? "≤" : i === ticks.length - 1 && scale.clampedHigh ? "≥" : ""}
              {formatValue(t.value, variable.format, { compact: true })}
            </span>
          ))}
        </div>
        </>)}
        <div className="lg-row">
          <span className="lg-nodata" style={{ borderColor: NO_DATA, background: hexAlpha(NO_DATA, NO_DATA_ALPHA) }} aria-hidden /> No observation for {year ?? "—"}
          <span className="lg-cov mono" data-testid="legend-coverage">{covered}/{ids.length} countries</span>
        </div>
        <div className="lg-row lg-muted">
          {scale.kind === "log" ? "Logarithmic" : "Linear"} scale{cls ? " and class limits" : ""} fixed across {series.years[0]}–{series.years.at(-1)}
          {!cls && (scale.clampedLow || scale.clampedHigh) ? "; ends include values beyond the range" : ""}
          {scale.nonPositive ? `; ${scale.nonPositive} values ≤ 0 shown at the low end` : ""}
          . Present-day boundaries are used for every year.
        </div>
        {selected && year !== null && (
          <div className="lg-sel" data-testid="legend-selected">
            <span>{selected.name}</span>
            <span className="mono">
              {sel !== null ? formatValue(sel, variable.format) : latest ? `no ${year} obs. · ${latest.year}: ${formatValue(latest.value, variable.format)}` : "no data"}
            </span>
          </div>
        )}
      </>
    );
  }

  const prev = stepYear(years, year, -1);
  const next = stepYear(years, year, 1);
  return (
    <section className="legend" aria-label="Indicator legend" data-testid="legend">
      <div className="lg-head">
        <div className="lg-title">
          <span className="lg-name">{variable.short_label}</span>
          <DataClassTag value={variable.data_class} />
        </div>
        <div className="lg-year">
          <button className="lg-step" onClick={() => prev !== null && setYear(prev)} disabled={prev === null} aria-label="Previous year">‹</button>
          <span className="mono" data-testid="legend-year" title="Annual observation year (not a real-time measurement)">{year ?? "—"}</span>
          <button className="lg-step" onClick={() => next !== null && setYear(next)} disabled={next === null} aria-label="Next year">›</button>
        </div>
      </div>
      <div className="lg-sub">{variable.label}</div>
      <div className="lg-unit">Unit: {variable.unit} · Annual · {source?.name ?? variable.source_id}</div>
      {body}
      {status?.status === "error" && <div className="lg-err">{status.message}</div>}
      {variable.display.scales.length > 1 && (
        <div className="seg" role="group" aria-label="Colour scale">
          {variable.display.scales.map((k) => (
            <button key={k} className={(scaleKind ?? variable.display.default_scale) === k ? "on" : ""} onClick={() => setScale(k)} aria-pressed={(scaleKind ?? variable.display.default_scale) === k}>
              {k === "log" ? "Log" : "Linear"}
            </button>
          ))}
        </div>
      )}
      <ClassControls title={variable.short_label} ready={!!series && year !== null} />
    </section>
  );
}

/** The globe's no-data fill as a CSS colour, so the legend swatch matches the map. */
function hexAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
