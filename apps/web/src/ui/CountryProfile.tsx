import { useEffect, useMemo, useState } from "react";
import { getEngine } from "../globe/GlobeEngine";
import { formatDateTime, formatNumber, formatTimeRef, formatValue } from "../format";
import { MAX_COMPARE, useStratum } from "../state/store";
import { entityRegistry, useSeriesList } from "../data/runtime";
import type { GeoEntity, Observation, Variable } from "../data/types";
import type { Series } from "../analysis/series";
import { SERIES_LINE } from "../analysis/scale";
import { GeopoliticsTab } from "./GeopoliticsTab";
import { DataClassTag } from "./DataClassTag";
import { IconClose, IconExtent, IconFrame } from "./icons";
import { IndicatorBlock } from "./IndicatorBlock";
import { Facts, Flag, HeroStats, RecentEvents, Silhouette } from "./InspectorParts";
import { LineChart } from "./charts/LineChart";
import { TOPICS, entityCoverage, fmt, useIndicatorVariables, valueAt, yearRanges } from "./indicators";

const ID_LABELS: [string, string][] = [
  ["iso3166_1_alpha2", "ISO 3166-1 alpha-2"],
  ["iso3166_1_alpha3", "ISO 3166-1 alpha-3"],
  ["iso3166_1_numeric", "ISO 3166-1 numeric"],
  ["ne_adm0_a3", "Natural Earth ADM0_A3"],
  ["ne_sov_a3", "Natural Earth sovereign"],
];
const CLASS_LABELS: [string, string][] = [
  ["continent", "Continent"],
  ["region_un", "UN region"],
  ["subregion", "UN subregion"],
  ["region_wb", "World Bank region"],
  ["economy_ne", "Economy group"],
  ["income_group_ne", "Income group"],
];

type Tab = "overview" | Variable["topic"] | "trends" | "geopolitics" | "sources";
const TABS: [Tab, string][] = [
  ["overview", "Overview"],
  ["economy", "Economy"],
  ["demographics", "Demographics"],
  ["environment", "Environment"],
  ["trends", "Trends"],
  ["geopolitics", "Geopolitics"],
  ["sources", "Sources"],
];
const OVERVIEW_VARS = ["wdi.sp.pop.totl", "wdi.ny.gdp.mktp.cd", "wdi.ny.gdp.pcap.cd", "wdi.sp.urb.totl.in.zs"];
const CO2 = "wdi.en.ghg.co2.mt.ce.ar5";
const POP = "wdi.sp.pop.totl";
const EMPTY: never[] = [];

/** Country intelligence profile: identity, indicators by topic, history and sources. */
export function CountryProfile({ entity }: { entity: GeoEntity }) {
  const [tab, setTab] = useState<Tab>("overview");
  const [trend, setTrend] = useState<string>("wdi.ny.gdp.pcap.cd");
  const observations = useStratum((s) => s.observations.get(entity.id)) ?? EMPTY;
  const setSelected = useStratum((s) => s.setSelected);
  const compare = useStratum((s) => s.compare);
  const toggleCompare = useStratum((s) => s.toggleCompare);
  const setRightPanel = useStratum((s) => s.setRightPanel);
  const { variables } = useIndicatorVariables();
  const ids = useMemo(() => variables.map((v) => v.id), [variables]);
  // The profile is the only consumer of the full set: series load when a country is
  // opened, not at startup, and stay cached for other countries.
  const series = useSeriesList(ids);
  const hasIndicators = variables.length > 0 && ids.some((id) => series.get(id)?.row(entity.id));
  const inCompare = compare.includes(entity.id);

  useEffect(() => {
    if (!hasIndicators && ["economy", "demographics", "environment", "trends"].includes(tab) && series.size === ids.length) setTab("overview");
  }, [hasIndicators, tab, series.size, ids.length]);

  const openTrend = (id: string) => {
    setTrend(id);
    setTab("trends");
  };

  return (
    <aside className="inspector" aria-label="Inspector">
      <header className="insp-head">
        <Flag alpha2={entity.identifiers.iso3166_1_alpha2 ?? undefined} />
        <div className="insp-id">
          <h2>{entity.name}</h2>
          <div className="sub">
            {entity.kind === "adm0" ? (entity.status && entity.status !== "Sovereign country" ? entity.status : "Country") : entity.kind}
            {(entity.classification?.subregion ?? entity.classification?.continent) && <> · {entity.classification?.subregion ?? entity.classification?.continent}</>}
          </div>
          {entity.names?.formal && entity.names.formal !== entity.name && <div className="formal">{entity.names.formal}</div>}
        </div>
        <button className="icon-btn" onClick={() => setSelected(null)} aria-label="Close inspector" title="Close (Esc)">
          <IconClose />
        </button>
      </header>
      <div className="insp-actions">
        <button onClick={() => getEngine()?.flyToEntity(entity.id, "focus")}><IconFrame /> Frame</button>
        <button onClick={() => getEngine()?.flyToEntity(entity.id, "extent")}><IconExtent /> Full extent</button>
        {entity.kind === "adm0" && (
          <button
            className={inCompare ? "on" : ""}
            aria-pressed={inCompare}
            disabled={!inCompare && compare.length >= MAX_COMPARE}
            title={!inCompare && compare.length >= MAX_COMPARE ? `At most ${MAX_COMPARE} countries` : undefined}
            onClick={() => toggleCompare(entity.id)}
          >
            {inCompare ? "In comparison" : "Compare"}
          </button>
        )}
        {compare.length > 0 && (
          <button onClick={() => setRightPanel("compare")}>Comparison ({compare.length})</button>
        )}
      </div>
      <nav className="insp-tabs" role="tablist" aria-label="Profile sections">
        {TABS.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </nav>
      <div className="insp-body" role="tabpanel" aria-label={TABS.find(([t]) => t === tab)![1]}>
        {tab === "overview" && <Overview entity={entity} observations={observations} variables={variables} series={series} onTrend={openTrend} />}
        {(tab === "economy" || tab === "demographics" || tab === "environment") && (
          <TopicSection topic={tab} entity={entity} variables={variables} series={series} onTrend={openTrend} />
        )}
        {tab === "trends" && <Trends entity={entity} variables={variables} series={series} variableId={trend} onVariable={setTrend} />}
        {tab === "geopolitics" && <GeopoliticsTab entity={entity} />}
        {tab === "sources" && <Sources entity={entity} variables={variables} />}
      </div>
    </aside>
  );
}

function Overview({ entity, observations, variables, series, onTrend }: {
  entity: GeoEntity;
  observations: Observation[];
  variables: Variable[];
  series: Map<string, Series>;
  onTrend(id: string): void;
}) {
  const ids = entity.identifiers;
  const key = variables.filter((v) => OVERVIEW_VARS.includes(v.id));
  return (
    <>
      <section className="ov-top">
        <HeroStats entityId={entity.id} variables={variables} series={series} />
        <div className="ov-identity">
          <Silhouette id={entity.id} />
          <Facts entity={entity} />
        </div>
      </section>
      {entity.kind === "adm0" && <RecentEvents entity={entity} />}
      {key.length > 0 && (
        <section>
          <h3>Key indicators <span className="h-src">World Bank WDI</span></h3>
          <YearNote />
          {key.map((v) => <IndicatorBlock key={v.id} variable={v} series={series.get(v.id)} entityId={entity.id} onTrend={onTrend} />)}
        </section>
      )}
      <section>
        <h3>Identity</h3>
        <table className="kv">
          <tbody>
            <tr><th>STRATUM ID</th><td className="mono">{entity.id}</td></tr>
            {entity.status && <tr><th>Status (Natural Earth)</th><td>{entity.status}</td></tr>}
            {entity.names?.sovereign && entity.names.sovereign !== entity.name && (
              <tr><th>Sovereign</th><td>{entity.names.sovereign}</td></tr>
            )}
            {ID_LABELS.filter(([k]) => ids[k]).map(([k, label]) => (
              <tr key={k}><th>{label}</th><td className="mono">{ids[k]}{k.startsWith("iso") && ids.iso_source ? " *" : ""}</td></tr>
            ))}
            {ids.wikidata && (
              <tr><th>Wikidata</th><td className="mono"><a href={`https://www.wikidata.org/wiki/${ids.wikidata}`} target="_blank" rel="noreferrer">{ids.wikidata}</a></td></tr>
            )}
          </tbody>
        </table>
        {ids.iso_source && <p className="note">* ISO code mapped via Natural Earth's adjusted (EH) columns.</p>}
      </section>

      {entity.classification && (
        <section>
          <h3>Classification <span className="h-src">Natural Earth</span></h3>
          <table className="kv">
            <tbody>
              {CLASS_LABELS.filter(([k]) => entity.classification?.[k]).map(([k, label]) => (
                <tr key={k}><th>{label}</th><td>{entity.classification![k]}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {observations.length > 0 && (
        <section>
          <h3>Attributes <span className="h-src">Natural Earth</span></h3>
          <table className="kv obs">
            <tbody>
              {observations.map((o) => (
                <tr key={o.variable} title={o.method}>
                  <th>{o.label ?? o.variable}<span className="ref-year">{formatTimeRef(o.time)}</span></th>
                  <td>
                    <span className="mono">{typeof o.value === "number" ? formatNumber(o.value, o.unit) : String(o.value)}</span>
                    <DataClassTag value={o.data_class} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {observations[0]?.notes && <p className="note">{observations[0].notes}</p>}
        </section>
      )}

      {entity.notes && (
        <section>
          <h3>Notes</h3>
          <p className="note">{entity.notes}</p>
        </section>
      )}
    </>
  );
}

function YearNote() {
  const year = useStratum((s) => s.time.year);
  return (
    <p className="note">
      {year !== null
        ? <>Values for <b className="mono">{year}</b> (timeline). Where {year} has no observation, the latest earlier one is shown with its own year.</>
        : <>Latest available observation per indicator, each with its own year. Select an indicator or tap a chart to set the timeline year.</>}
    </p>
  );
}

function TopicSection({ topic, entity, variables, series, onTrend }: {
  topic: Variable["topic"];
  entity: GeoEntity;
  variables: Variable[];
  series: Map<string, Series>;
  onTrend(id: string): void;
}) {
  const vars = variables.filter((v) => v.topic === topic);
  const label = TOPICS.find(([t]) => t === topic)![1];
  return (
    <section>
      <h3>{label} <span className="h-src">World Bank WDI</span></h3>
      <YearNote />
      {vars.map((v) => <IndicatorBlock key={v.id} variable={v} series={series.get(v.id)} entityId={entity.id} onTrend={onTrend} />)}
      {topic === "environment" && <Co2PerCapita entityId={entity.id} series={series} variables={variables} />}
    </section>
  );
}

/** CO2e per person: a STRATUM calculation from two source series, same year only. */
function Co2PerCapita({ entityId, series, variables }: { entityId: string; series: Map<string, Series>; variables: Variable[] }) {
  const year = useStratum((s) => s.time.year);
  const co2 = series.get(CO2);
  const pop = series.get(POP);
  if (!co2 || !pop || !variables.some((v) => v.id === CO2)) return null;
  const perCap = (y: number) => {
    const c = co2.value(entityId, y);
    const p = pop.value(entityId, y);
    return c !== null && p !== null && p > 0 ? (c * 1e6) / p : null;
  };
  // Exact cursor year, else the latest year where both series have an observation.
  let y = year !== null && perCap(year) !== null ? year : null;
  if (y === null) {
    const upper = year ?? Number.POSITIVE_INFINITY;
    y = [...co2.years].reverse().find((yr) => yr <= upper && perCap(yr) !== null) ?? null;
  }
  return (
    <div className="ind-block calc-block">
      <div className="ib-head">
        <span className="ib-name">GHG (CO2e) per person</span>
        <span className="dc-tag dc-calc" title="Calculated by STRATUM; not a World Bank series">Calculated</span>
      </div>
      <div className="ib-value">
        {y !== null ? (
          <>
            <b className="mono">{formatValue(perCap(y)!, { kind: "number", decimals: 2 })}</b>
            <span className="ib-year mono">{y}</span>
            {year !== null && y !== year && <span className="ib-latest">no {year} pair; latest earlier year shown</span>}
          </>
        ) : (
          <span className="ib-none">No year with both observations</span>
        )}
        <span className="ib-unit">t CO2e per person</span>
      </div>
      <p className="note">
        CO2 emissions excl. LULUCF (Mt CO2e) × 10⁶ ÷ population, using the same year from both series. Inherits the
        estimate status and caveats of both inputs.
      </p>
    </div>
  );
}

function Trends({ entity, variables, series, variableId, onVariable }: {
  entity: GeoEntity;
  variables: Variable[];
  series: Map<string, Series>;
  variableId: string;
  onVariable(id: string): void;
}) {
  const year = useStratum((s) => s.time.year);
  const setYear = useStratum((s) => s.setYear);
  const setIndicator = useStratum((s) => s.setIndicator);
  const indicator = useStratum((s) => s.indicator);
  const indicatorVisible = useStratum((s) => s.layers["wdi-indicators"]?.visible);
  const v = variables.find((x) => x.id === variableId) ?? variables[0];
  if (!v) return <p className="note">No indicators in the catalogue.</p>;
  const s = series.get(v.id);
  const row = s?.row(entity.id);
  const cov = s ? entityCoverage(s, entity.id) : null;
  const reference = v.display.palette === "diverging" ? v.display.center ?? 0 : undefined;
  return (
    <section>
      <h3>Historical trend</h3>
      <label className="field">
        <span>Indicator</span>
        <select value={v.id} onChange={(e) => onVariable(e.target.value)} aria-label="Trend indicator">
          {TOPICS.map(([t, label]) => (
            <optgroup key={t} label={label}>
              {variables.filter((x) => x.topic === t).map((x) => <option key={x.id} value={x.id}>{x.short_label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="trend-head">
        <span>{v.label}</span>
        <DataClassTag value={v.data_class} />
      </div>
      <div className="note">{v.unit}</div>
      {!s ? (
        <p className="ib-loading">Loading series…</p>
      ) : !row || cov?.count === 0 ? (
        <p className="ib-none">No observations for {entity.name}.</p>
      ) : (
        <>
          <LineChart
            years={s.years}
            series={[{ id: v.id, label: v.short_label, color: SERIES_LINE, values: row }]}
            format={fmt(v, true)}
            cursorYear={year}
            onYear={setYear}
            reference={reference}
            title={`${v.short_label}, ${entity.name}`}
          />
          <p className="note">
            Annual observations; lines break where a year has no observation and are never interpolated. Tap or click
            the chart to move the timeline cursor.
          </p>
          <table className="kv">
            <tbody>
              <tr><th>Observations</th><td className="mono">{cov!.count} of {s.years.length} years</td></tr>
              <tr><th>First / last</th><td className="mono">{cov!.first} / {cov!.last}</td></tr>
              <tr><th>Missing within span</th><td className="mono">{cov!.gaps.length ? yearRanges(cov!.gaps) : "none"}</td></tr>
              {(() => {
                const at = valueAt(s, entity.id, year);
                return year !== null && (
                  <tr><th>Value {year}</th><td className="mono">{at.exact !== null ? fmt(v)(at.exact) : "no observation"}</td></tr>
                );
              })()}
            </tbody>
          </table>
        </>
      )}
      <div className="cmp-actions">
        <button
          onClick={() => setIndicator(v.id)}
          disabled={indicator === v.id && !!indicatorVisible}
        >
          {indicator === v.id && indicatorVisible ? "Shown on globe" : "Show on globe"}
        </button>
      </div>
      <details className="defn">
        <summary>Definition and caveats</summary>
        <p>{v.definition}</p>
        {v.limitations && <p><b>Limitations.</b> {v.limitations}</p>}
        {v.notes?.map((n) => <p key={n}>{n}</p>)}
        {v.data_class_rationale && <p><b>Data class.</b> {v.data_class_rationale}</p>}
      </details>
    </section>
  );
}

function Sources({ entity, variables }: { entity: GeoEntity; variables: Variable[] }) {
  const catalog = useStratum((s) => s.catalog);
  const layerId = entityRegistry.ownerOf(entity.id);
  const manifest = catalog?.manifests.find((m) => m.id === layerId);
  const source = catalog?.sources.find((s) => s.id === entity.source_id);
  const license = catalog?.licenses.find((l) => l.id === source?.license_id);
  const wdi = catalog?.manifests.find((m) => m.id === "wdi-indicators");
  const wdiSource = catalog?.sources.find((s) => s.id === wdi?.source_ids[0]);
  const wdiLicense = catalog?.licenses.find((l) => l.id === wdi?.license_ids[0]);
  const unmatched = wdi?.provenance?.entity_matching?.unmatched ?? [];
  return (
    <>
      <section>
        <h3>Boundaries and identity</h3>
        <table className="kv">
          <tbody>
            <tr><th>Source</th><td>{source ? <a href={source.homepage} target="_blank" rel="noreferrer">{source.name}</a> : entity.source_id}</td></tr>
            {source?.version && <tr><th>Version</th><td className="mono">{source.version}</td></tr>}
            <tr><th>Licence</th><td>{license ? <a href={license.url} target="_blank" rel="noreferrer">{license.name}</a> : "—"}</td></tr>
            {manifest?.temporal.reference_date && <tr><th>Boundary date</th><td className="mono">{manifest.temporal.reference_date}</td></tr>}
            {manifest?.provenance?.source_published && <tr><th>Published</th><td className="mono">{manifest.provenance.source_published}</td></tr>}
            {manifest?.provenance?.retrieved_at && <tr><th>Retrieved</th><td className="mono">{formatDateTime(manifest.provenance.retrieved_at)}</td></tr>}
            {manifest && <tr><th>Layer</th><td className="mono">{manifest.id}</td></tr>}
          </tbody>
        </table>
        {source?.notes && <p className="note">{source.notes}</p>}
      </section>
      {wdi && (
        <section>
          <h3>Indicators</h3>
          <table className="kv">
            <tbody>
              <tr><th>Source</th><td>{wdiSource ? <a href={wdiSource.homepage} target="_blank" rel="noreferrer">{wdiSource.name}</a> : wdi.source_ids[0]}</td></tr>
              <tr><th>Licence</th><td>{wdiLicense ? <a href={wdiLicense.url} target="_blank" rel="noreferrer">{wdiLicense.name}</a> : wdi.license_ids[0]}</td></tr>
              {wdi.provenance?.source_published && <tr><th>WDI release</th><td className="mono">{wdi.provenance.source_published}</td></tr>}
              {wdi.provenance?.retrieved_at && <tr><th>Retrieved</th><td className="mono">{formatDateTime(wdi.provenance.retrieved_at)}</td></tr>}
              <tr><th>Matched to</th><td className="mono">{entity.identifiers.iso3166_1_alpha3 ?? "—"} (ISO 3166-1 alpha-3)</td></tr>
            </tbody>
          </table>
          <table className="kv src-vars">
            <tbody>
              {variables.map((v) => (
                <tr key={v.id}>
                  <th>{v.short_label}</th>
                  <td>
                    {v.source_url ? <a className="mono" href={v.source_url} target="_blank" rel="noreferrer">{v.source_code}</a> : <span className="mono">{v.source_code}</span>}
                    <DataClassTag value={v.data_class} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            Values are as published by the World Bank, without interpolation or gap filling. Economies the source does not
            report (or that could not be matched{unmatched.length ? `: ${unmatched.map((u) => u.code).join(", ")}` : ""}) show no data.
          </p>
        </section>
      )}
    </>
  );
}
