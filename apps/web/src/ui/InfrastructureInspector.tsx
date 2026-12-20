import type { GeoEntity, Observation } from "../data/types";
import { formatDateTime } from "../format";
import { getEngine } from "../globe/GlobeEngine";
import { entityRegistry, useRegistry } from "../data/runtime";
import { useStratum } from "../state/store";
import { DataClassTag } from "./DataClassTag";
import { IconClose } from "./icons";
import { openFeedFor } from "./intel/actions";

const EMPTY: Observation[] = [];
const PRECISION: Record<string, string> = {
  exact: "Exact", near: "Near the stated point", approximate: "Representative point of a larger feature",
};
const LABELS: Record<string, string> = {
  ne_id: "Natural Earth ID", ne_scalerank: "Natural Earth scale rank", country_method: "Country assigned by",
  eia_name: "Name in EIA table", coordinate_source: "Coordinates from",
};
const humanKey = (k: string) => LABELS[k] ?? k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const HIDDEN = new Set(["category", "country_method"]);

/**
 * Inspector for an infrastructure asset (port, chokepoint). Shows what the source
 * records and nothing more: there is no capacity, traffic or risk data for ports, and
 * chokepoint volumes are EIA estimates for stated periods.
 */
export function InfrastructureInspector({ entity }: { entity: GeoEntity }) {
  const setSelected = useStratum((s) => s.setSelected);
  const observations = useStratum((s) => s.observations.get(entity.id)) ?? EMPTY;
  const layerId = entityRegistry.ownerOf(entity.id);
  const catalog = useStratum((s) => s.catalog);
  const registry = useRegistry();
  const manifest = catalog?.manifests.find((m) => m.id === layerId);
  const source = catalog?.sources.find((s) => s.id === entity.source_id);
  const license = catalog?.licenses.find((l) => l.id === source?.license_id);
  const a = entity.attributes ?? {};
  const category = String(a.category ?? "infrastructure");
  const parents = entity.parent_ids ?? [];
  const obs = [...observations].sort((x, y) => (("start" in x.time ? x.time.start : x.time.instant) < ("start" in y.time ? y.time.start : y.time.instant) ? 1 : -1));
  return (
    <aside className="inspector" aria-label="Inspector" data-testid="infra-inspector">
      <header>
        <div>
          <div className="eyebrow">{humanKey(category)}</div>
          <h2>{entity.name}</h2>
          <div className="sub mono">{entity.id}</div>
        </div>
        <button className="icon-btn" onClick={() => setSelected(null)} aria-label="Close inspector" title="Close (Esc)"><IconClose /></button>
      </header>
      <div className="insp-actions">
        {entity.label_point && <button onClick={() => getEngine()?.flyToLocation(entity.label_point![0], entity.label_point![1])}>Frame</button>}
        {parents[0] && <button onClick={() => setSelected(parents[0]!)}>Country profile</button>}
        {parents[0] && <button onClick={() => openFeedFor(parents[0]!, ["ucdp-candidate-events", "gdelt-events-7d"])}>Events in {registry.name(parents[0])}</button>}
      </div>
      <div className="insp-body">
        <section>
          <h3>Asset <span className="h-src">{source?.name ?? entity.source_id}</span></h3>
          <table className="kv">
            <tbody>
              <tr><th>Category</th><td>{humanKey(category)}</td></tr>
              {entity.label_point && <tr><th>Point</th><td className="mono">{entity.label_point[1].toFixed(3)}°, {entity.label_point[0].toFixed(3)}°</td></tr>}
              {entity.location_precision && <tr><th>Location precision</th><td>{PRECISION[entity.location_precision] ?? entity.location_precision}</td></tr>}
              <tr>
                <th>Country</th>
                <td>
                  {parents.length
                    ? parents.map((p) => <button key={p} className="link-btn" onClick={() => setSelected(p)}>{registry.name(p)}</button>)
                    : category === "port" ? "Not attributed (outside every Natural Earth country polygon)" : "Shared waterway: not attributed to a country"}
                  {parents.length > 0 && a.country_inferred === true && (
                    <span className="inferred" title="Not stated by the source: STRATUM assigned the country from the port's location" data-testid="country-inferred">inferred</span>
                  )}
                  {parents.length > 0 && a.country_inferred === true && (
                    <span className="dd-note">Natural Earth does not give a port's country. STRATUM assigned it from the port's location (method: {String(a.country_method ?? "not recorded")}); near borders, coasts, enclaves or disputed areas this can be wrong.</span>
                  )}
                </td>
              </tr>
              {Object.entries(entity.identifiers ?? {}).map(([k, v]) => (
                <tr key={k}>
                  <th>{k === "wikidata" ? "Wikidata" : humanKey(k)}</th>
                  <td className="mono">{k === "wikidata" ? <a href={`https://www.wikidata.org/wiki/${v}`} target="_blank" rel="noreferrer">{v}</a> : String(v)}</td>
                </tr>
              ))}
              {Object.entries(a).filter(([k, v]) => !HIDDEN.has(k) && !(k === "note" && Array.isArray(a.components)) && (typeof v === "string" || typeof v === "number")).map(([k, v]) => (
                <tr key={k}><th>{humanKey(k)}</th><td className={typeof v === "number" ? "mono" : ""}>{String(v)}</td></tr>
              ))}
            </tbody>
          </table>
          {Array.isArray(a.components) && (
            <div className="components" data-testid="infra-components">
              <p className="caveat"><b>Combined source row.</b> {String(a.note ?? "")}</p>
              <table className="kv">
                <caption>Components of this row</caption>
                <tbody>
                  {(a.components as Record<string, string>[]).map((c) => (
                    <tr key={c.name}>
                      <th>{c.name}{c.wikidata && <> <a className="mono" href={`https://www.wikidata.org/wiki/${c.wikidata}`} target="_blank" rel="noreferrer">{c.wikidata}</a></>}</th>
                      <td>On the globe: {c.drawn}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {category === "port" && (
            <p className="note">Natural Earth gives a port's name and location only. STRATUM has no capacity, throughput or traffic data for ports and does not rank them. Scale rank is Natural Earth's map-display priority, not a measure of size or importance.</p>
          )}
        </section>
        {obs.length > 0 && (
          <section data-testid="infra-observations">
            <h3>Observations</h3>
            <table className="kv num">
              <thead><tr><th>Period</th><th>{obs[0]!.label ?? obs[0]!.variable}</th></tr></thead>
              <tbody>
                {obs.map((o, i) => (
                  <tr key={i}>
                    <th className="mono">{"start" in o.time ? (o.time.precision === "year" ? o.time.start.slice(0, 4) : `${o.time.start} – ${o.time.end}`) : o.time.instant}</th>
                    <td className="mono">{o.value === null ? "—" : String(o.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="note">Unit: {obs[0]!.unit}. <DataClassTag value={obs[0]!.data_class} /> {obs[0]!.notes}</p>
            {obs[0]!.method && <p className="note">Method: {obs[0]!.method}</p>}
          </section>
        )}
        <section>
          <h3>Provenance</h3>
          <table className="kv">
            <tbody>
              <tr><th>Source</th><td>{source ? <a href={source.homepage} target="_blank" rel="noreferrer">{source.name}</a> : entity.source_id}</td></tr>
              <tr>
                <th>Licence</th>
                <td>
                  {license ? <a href={license.url} target="_blank" rel="noreferrer">{license.name}</a> : "—"}
                  {license?.verification?.status === "unverified" && <span className="unverified"> (unverified)</span>}
                </td>
              </tr>
              {manifest?.provenance?.retrieved_at && <tr><th>Retrieved</th><td className="mono">{formatDateTime(manifest.provenance.retrieved_at)}</td></tr>}
              {manifest && <tr><th>Layer</th><td className="mono">{manifest.id}</td></tr>}
            </tbody>
          </table>
        </section>
        {(manifest?.encoding.limitations ?? []).length > 0 && (
          <section>
            <h3>Limitations</h3>
            <ul className="lim-list">{manifest!.encoding.limitations!.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </section>
        )}
      </div>
    </aside>
  );
}
