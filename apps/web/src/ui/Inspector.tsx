import { getEngine } from "../globe/GlobeEngine";
import { formatDateTime, formatNumber, formatTimeRef } from "../format";
import { useStratum } from "../state/store";
import { DataClassTag } from "./DataClassTag";
import { IconClose } from "./icons";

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

const EMPTY: never[] = [];

export function Inspector() {
  const id = useStratum((s) => s.selectedId);
  const entity = useStratum((s) => (id ? s.entities.get(id) : undefined));
  const observations = useStratum((s) => (id ? s.observations.get(id) : undefined)) ?? EMPTY;
  const layerId = useStratum((s) => (id ? s.entityLayer.get(id) : undefined));
  const catalog = useStratum((s) => s.catalog);
  const setSelected = useStratum((s) => s.setSelected);
  if (!id || !entity) return null;
  const manifest = catalog?.manifests.find((m) => m.id === layerId);
  const source = catalog?.sources.find((s) => s.id === entity.source_id);
  const license = catalog?.licenses.find((l) => l.id === source?.license_id);
  const ids = entity.identifiers;

  return (
    <aside className="inspector" aria-label="Inspector">
      <header>
        <div>
          <div className="eyebrow">{entity.kind === "adm0" ? "Country / territory" : entity.kind}</div>
          <h2>{entity.name}</h2>
          {entity.names?.formal && entity.names.formal !== entity.name && <div className="sub">{entity.names.formal}</div>}
        </div>
        <button className="icon-btn" onClick={() => setSelected(null)} aria-label="Close inspector" title="Close (Esc)">
          <IconClose />
        </button>
      </header>
      <div className="insp-actions">
        <button onClick={() => getEngine()?.flyToEntity(entity.id, "focus")}>Frame</button>
        <button onClick={() => getEngine()?.flyToEntity(entity.id, "extent")}>Full extent</button>
      </div>
      <div className="insp-body">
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
            <h3>Attributes</h3>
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

        <section>
          <h3>Provenance</h3>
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
      </div>
    </aside>
  );
}
