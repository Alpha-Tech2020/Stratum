import { useState } from "react";
import { useSeries } from "../data/runtime";
import type { Variable } from "../data/types";
import { formatDateTime } from "../format";
import { getEngine } from "../globe/GlobeEngine";
import { INDICATOR_LAYER, useStratum } from "../state/store";
import { DataClassTag } from "./DataClassTag";
import { Rankings, Regions } from "./EconomyTables";

const TOPICS: [Variable["topic"], string][] = [["economy", "Economy"], ["demographics", "Demographics"], ["environment", "Environment"]];

function IndicatorList() {
  const catalog = useStratum((s) => s.catalog);
  const indicator = useStratum((s) => s.indicator);
  const setIndicator = useStratum((s) => s.setIndicator);
  const layer = useStratum((s) => s.layers[INDICATOR_LAYER]);
  const setLayer = useStratum((s) => s.setLayer);
  const manifest = catalog?.manifests.find((m) => m.id === INDICATOR_LAYER);
  if (!catalog || !manifest || !layer) return null;
  const parts = new Map((manifest.encoding.partitions ?? []).map((p) => [p.variable, p]));
  const vars = catalog.variables.filter((v) => manifest.encoding.variables?.includes(v.id));
  const active = layer.visible ? indicator : null;
  return (
    <>
      <section className="group">
        <h3>Indicator on globe</h3>
        <div className="ind-off">
          <label className="radio">
            <input type="radio" name="indicator" checked={active === null} onChange={() => setIndicator(null)} />
            <span>None</span>
          </label>
          {layer.status === "error" && <span className="layer-status st-error">{layer.message}</span>}
        </div>
        {active && (
          <div className="layer-opacity ind-opacity">
            <span className="lbl">Opacity</span>
            <input type="range" min={10} max={100} value={Math.round(layer.opacity * 100)} onChange={(e) => setLayer(INDICATOR_LAYER, { opacity: Number(e.target.value) / 100 })} aria-label="Indicator opacity" />
            <span className="mono">{Math.round(layer.opacity * 100)}%</span>
          </div>
        )}
      </section>
      {TOPICS.map(([topic, label]) => (
        <section className="group" key={topic}>
          <h3>{label}</h3>
          <ul className="ind-list">
            {vars.filter((v) => v.topic === topic).map((v) => {
              const p = parts.get(v.id);
              return (
                <li key={v.id} className={active === v.id ? "on" : ""}>
                  <label className="radio">
                    <input type="radio" name="indicator" checked={active === v.id} onChange={() => setIndicator(v.id)} data-variable={v.id} />
                    <span className="ind-name">{v.short_label}</span>
                  </label>
                  <DataClassTag value={v.data_class} />
                  <div className="ind-meta">
                    <span>{v.unit}</span>
                    <span className="mono">{p?.first_observation}–{p?.last_observation} · {p?.entities} countries</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="note panel-note">
        Source: World Bank WDI, release {manifest.provenance?.source_published}. Annual values; a year without an observation
        is shown as no data, never filled from another year. Definitions and limitations: Catalogue.
      </p>
    </>
  );
}

function SeismicControls() {
  const catalog = useStratum((s) => s.catalog);
  const layers = useStratum((s) => s.layers);
  const setLayer = useStratum((s) => s.setLayer);
  const seismic = useStratum((s) => s.seismic);
  const setSeismic = useStratum((s) => s.setSeismic);
  const info = useStratum((s) => s.eventInfo);
  const year = useStratum((s) => s.time.year);
  const eventLayers = (catalog?.manifests ?? []).filter((m) => m.category === "events");
  if (!eventLayers.length) return null;
  return (
    <section className="group">
      <h3>Seismic events</h3>
      <ul className="ev-layers">
        {eventLayers.map((m) => {
          const ls = layers[m.id];
          if (!ls) return null;
          const live = m.access.mode === "remote_client";
          const inf = info[m.id];
          const state =
            ls.status === "error" ? <span className="st st-error">Unavailable</span>
              : ls.status === "loading" ? <span className="st st-loading">Loading</span>
                : !ls.visible ? <span className="st">Off</span>
                  : live ? <span className="st st-live">Live</span>
                    : <span className="st st-cached">Cached snapshot</span>;
          return (
            <li key={m.id} data-layer-id={m.id}>
              <label className="check-row">
                <span className="check">
                  <input type="checkbox" checked={ls.visible} onChange={(e) => setLayer(m.id, { visible: e.target.checked })} aria-label={`Show ${m.title}`} />
                  <span />
                </span>
                <span className="ev-title">{m.title}</span>
              </label>
              <div className="ev-status" data-testid={`event-status-${m.id}`}>
                {state}
                {ls.visible && inf && <span className="mono"> {inf.shown.toLocaleString("en-GB")} shown / {inf.loaded.toLocaleString("en-GB")} loaded</span>}
                {live && inf?.fetchedAt && <span className="ev-fresh"> · fetched {formatDateTime(inf.fetchedAt)}{inf.generated ? `; feed generated ${formatDateTime(inf.generated)}` : ""}</span>}
                {!live && ls.visible && m.provenance?.retrieved_at && <span className="ev-fresh"> · retrieved {formatDateTime(m.provenance.retrieved_at)}</span>}
                {ls.status === "error" && (
                  <>
                    <div className="layer-status st-error">{ls.message}</div>
                    <button className="layer-retry" onClick={() => void getEngine()?.requestLayer(m.id)}>Retry</button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="ev-filter">
        <label htmlFor="minmag">Minimum magnitude</label>
        <div className="layer-opacity">
          <input id="minmag" type="range" min={4.5} max={8.5} step={0.1} value={seismic.minMagnitude} onChange={(e) => setSeismic({ minMagnitude: Number(e.target.value) })} />
          <span className="mono">M{seismic.minMagnitude.toFixed(1)}</span>
        </div>
        <div className="seg" role="group" aria-label="Event time window">
          <button className={seismic.window === "year" ? "on" : ""} aria-pressed={seismic.window === "year"} onClick={() => setSeismic({ window: "year" })}>
            Timeline year{year !== null ? ` (${year})` : ""}
          </button>
          <button className={seismic.window === "all" ? "on" : ""} aria-pressed={seismic.window === "all"} onClick={() => setSeismic({ window: "all" })}>All years</button>
        </div>
        <p className="note">
          The cached snapshot holds M6.0+ events from 1990; the live feed holds M4.5+ events from the past 30 days and ignores the
          timeline. Symbol size: magnitude. Colour: depth (<span className="sw" style={{ background: "#f2a600" }} /> &lt;70 km,{" "}
          <span className="sw" style={{ background: "#00a888" }} /> 70–300 km, <span className="sw" style={{ background: "#9887ef" }} /> &gt;300 km).
        </p>
      </div>
    </section>
  );
}

type View = "indicators" | "rankings" | "regions";

/** Rankings and regions follow the indicator on the globe and the shared time cursor. */
function IndicatorTables({ view }: { view: "rankings" | "regions" }) {
  const visible = useStratum((s) => s.layers[INDICATOR_LAYER]?.visible ?? false);
  const indicator = useStratum((s) => s.indicator);
  const year = useStratum((s) => s.time.year);
  const { series, state } = useSeries(visible ? indicator : null);
  if (!visible || !indicator) return <p className="panel-empty">Choose an indicator first: {view} use the indicator on the globe and the timeline year.</p>;
  if (state?.status === "error") return <p className="panel-empty err">Indicator data failed to load: {state.message}</p>;
  if (!series || year === null) return <p className="panel-empty">Loading…</p>;
  if (!series.coverage(year)) return <p className="panel-empty">No country has an observation for {year}.</p>;
  return view === "rankings" ? <Rankings s={series} year={year} /> : <Regions s={series} year={year} />;
}

export function AnalysisPanel() {
  const status = useStratum((s) => s.catalogStatus);
  const [view, setView] = useState<View>("indicators");
  if (status !== "ready") return <div className="panel-empty">Loading catalogue…</div>;
  return (
    <div className="panel-body">
      <div className="pad">
        <div className="seg" role="group" aria-label="Analysis view">
          {([["indicators", "Indicators"], ["rankings", "Rankings"], ["regions", "Regions"]] as [View, string][]).map(([id, label]) => (
            <button key={id} className={view === id ? "on" : ""} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
          ))}
        </div>
      </div>
      {view === "indicators" ? (
        <>
          <IndicatorList />
          <SeismicControls />
        </>
      ) : <IndicatorTables view={view} />}
    </div>
  );
}
