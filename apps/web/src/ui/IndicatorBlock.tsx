import type { Series } from "../analysis/series";
import { cagr, difference } from "../analysis/compare";
import { SERIES_LINE } from "../analysis/scale";
import type { Variable } from "../data/types";
import { formatDifference, formatPercentChange } from "../format";
import { useStratum } from "../state/store";
import { LineChart } from "./charts/LineChart";
import { DataClassTag } from "./DataClassTag";
import { entityCoverage, fmt, valueAt, yearRanges } from "./indicators";

const LINE = SERIES_LINE;

/**
 * One indicator in a country profile: the observation at the cursor year (or, labelled,
 * the latest earlier one), the change since the previous observation (calculated), a
 * sparkline with the cursor, and coverage. Never interpolates.
 */
export function IndicatorBlock({ variable, series, entityId, onTrend }: {
  variable: Variable;
  series?: Series;
  entityId: string;
  onTrend(variableId: string): void;
}) {
  const year = useStratum((s) => s.time.year);
  const f = fmt(variable);
  if (!series) {
    return (
      <div className="ind-block" data-variable={variable.id}>
        <div className="ib-head"><span className="ib-name">{variable.short_label}</span></div>
        <div className="ib-loading">Loading series…</div>
      </div>
    );
  }
  const v = valueAt(series, entityId, year);
  const cov = entityCoverage(series, entityId);
  const shown = v.exact !== null ? { value: v.exact, year: v.year! } : v.latest;
  const prev = shown ? series.previous(entityId, shown.year) : null;
  const diff = shown && prev ? difference(shown.value, prev.value, variable) : null;
  const growth = variable.comparison.indexable && cov.first !== undefined && cov.last !== undefined && cov.first !== cov.last
    ? cagr({ value: series.value(entityId, cov.first)!, year: cov.first }, { value: series.value(entityId, cov.last)!, year: cov.last })
    : null;
  return (
    <div className="ind-block" data-variable={variable.id}>
      <div className="ib-head">
        <span className="ib-name" title={variable.label}>{variable.short_label}</span>
        <DataClassTag value={variable.data_class} />
      </div>
      <div className="ib-main">
        <div className="ib-value">
          {v.exact !== null ? (
            <>
              <b className="mono">{f(v.exact)}</b>
              <span className="ib-year mono">{v.year}</span>
            </>
          ) : (
            <>
              <span className="ib-none">{cov.count === 0 ? "No observations" : year !== null ? `No observation for ${year}` : "—"}</span>
              {v.latest && (
                <span className="ib-latest">
                  {year !== null ? "Latest earlier: " : "Latest: "}
                  <b className="mono">{f(v.latest.value)}</b> <span className="mono">({v.latest.year})</span>
                </span>
              )}
            </>
          )}
          <span className="ib-unit">{variable.unit}</span>
        </div>
        {cov.count > 0 && (
          <button className="ib-spark" onClick={() => onTrend(variable.id)} aria-label={`${variable.short_label}: open historical trend`}>
            <LineChart
              compact
              height={34}
              years={series.years}
              series={[{ id: variable.id, label: variable.short_label, color: LINE, values: series.row(entityId) ?? [] }]}
              format={f}
              cursorYear={year}
              title={`${variable.short_label} history`}
            />
          </button>
        )}
      </div>
      {(diff || growth !== null || cov.count > 0) && (
        <div className="ib-meta">
          {diff && prev && (
            <span title="Calculated by STRATUM from two source observations">
              <span className="calc">Calc.</span> vs {prev.year}: <b className="mono">{formatDifference(diff.absolute, variable.format, diff.mode)}</b>
              {diff.percent !== null && <span className="mono"> ({formatPercentChange(diff.percent)})</span>}
            </span>
          )}
          {growth !== null && (
            <span title="Compound annual growth rate between the first and last observation, calculated by STRATUM">
              <span className="calc">Calc.</span> CAGR {cov.first}–{cov.last}: <b className="mono">{formatPercentChange(growth)}</b>/yr
            </span>
          )}
          {cov.count > 0 && (
            <span className="ib-cov mono" title={cov.gaps.length ? `No observation in ${yearRanges(cov.gaps)}` : "No gaps between first and last observation"}>
              {cov.count} obs · {cov.first}–{cov.last}{cov.gaps.length ? ` · ${cov.gaps.length} gap yr` : ""}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
