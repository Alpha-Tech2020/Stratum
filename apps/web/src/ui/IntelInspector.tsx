import { useMemo } from "react";
import { intelStore, useRegistry } from "../data/runtime";
import { formatDateTime } from "../format";
import { getEngine } from "../globe/GlobeEngine";
import { categoryColor, compareNewestFirst, EVIDENCE_LABEL, EVIDENCE_NOTE, PRECISION_LABEL } from "../intel/filter";
import { formatOccurred } from "../intel/time";
import { useStratum, type SelectedIntel } from "../state/store";
import { DataClassTag } from "./DataClassTag";
import { IconClose } from "./icons";
import { openIntel } from "./intel/IntelFeed";
import { SnapshotAge } from "./intel/SnapshotAge";

const ROLE_LABEL: Record<string, string> = {
  location_country: "Location (country)",
  side_a: "Side A",
  side_b: "Side B",
  actor1: "Actor 1",
  actor2: "Actor 2",
  actor1_country: "Actor 1 country",
  actor2_country: "Actor 2 country",
};
const RELATION_LABEL: Record<string, string> = {
  ucdp_conflict: "same UCDP conflict",
  ucdp_dyad: "same UCDP dyad (pair of sides)",
};
const REVISION_LABEL: Record<string, string> = {
  final: "Final release",
  preliminary: "Preliminary: may be revised or removed in the final dataset",
  revised: "Revised by the provider",
  retracted: "Retracted by the provider",
};
const MAX_RELATED = 8;

const scalar = (v: unknown) => typeof v === "string" || typeof v === "number" || typeof v === "boolean";
const humanKey = (k: string) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/**
 * Inspector for one intelligence event: what the provider recorded, with how precisely
 * the time and place are known, the evidence and revision status, linked entities, the
 * sources it cites, duplicates merged into it and other records that share a provider
 * grouping key (related, not the same event). Nothing here is generated or scored.
 */
export function IntelInspector({ selected }: { selected: SelectedIntel }) {
  const { event: e, layerId } = selected;
  const setSelectedIntel = useStratum((s) => s.setSelectedIntel);
  const setFilter = useStratum((s) => s.setIntelFilter);
  const setLeftPanel = useStratum((s) => s.setLeftPanel);
  const setSelected = useStratum((s) => s.setSelected);
  const catalog = useStratum((s) => s.catalog);
  const entities = useStratum((s) => s.entities);
  const version = useStratum((s) => s.intelVersion);
  const registry = useRegistry();
  const manifest = catalog?.manifests.find((m) => m.id === layerId);
  const license = catalog?.licenses.find((l) => l.id === e.license_id);
  const source = catalog?.sources.find((s) => s.id === manifest?.source_ids[0]);
  const category = manifest?.encoding.event_categories?.find((c) => c.id === e.category);
  const loc = e.location;
  const country = loc.country_id;

  // Related: other loaded records sharing a provider grouping key (same conflict / dyad).
  const related = useMemo(() => {
    void version;
    const keys = Object.entries(e.relation_keys ?? {});
    if (!keys.length) return [];
    return keys.map(([k, v]) => {
      const rows = intelStore.events(layerId).filter((x) => x.id !== e.id && x.relation_keys?.[k] === v).sort(compareNewestFirst);
      return { key: k, value: v, total: rows.length, rows: rows.slice(0, MAX_RELATED) };
    });
  }, [e, layerId, version]);

  const attrs = Object.entries(e.attributes ?? {}).filter(([, v]) => scalar(v));
  return (
    <aside className="inspector" aria-label="Inspector" data-testid="intel-inspector">
      <header>
        <div>
          <div className="eyebrow">
            <i className="swatch" style={{ background: categoryColor(e.category) }} /> {category?.label ?? e.category}
          </div>
          <h2>{e.title}</h2>
          <div className="sub mono">{formatOccurred(e.occurred)}</div>
        </div>
        <button className="icon-btn" onClick={() => setSelectedIntel(null)} aria-label="Close inspector" title="Close (Esc)">
          <IconClose />
        </button>
      </header>
      <div className="insp-actions">
        <button onClick={() => openIntel({ layerId, event: e })}>Frame</button>
        {country && <button onClick={() => { setSelected(country); getEngine()?.flyToEntity(country); }}>Country profile</button>}
        {country && <button onClick={() => { setFilter({ countries: [country] }); setLeftPanel("intel"); }}>Feed for {registry.name(country)}</button>}
      </div>
      <div className="insp-body">
        {e.summary && <section><p className="insp-summary">{e.summary}</p></section>}
        <section>
          <h3>Record <span className="h-src">{source?.name ?? e.provider_id}</span></h3>
          <table className="kv">
            <tbody>
              <tr><th>Record ID</th><td className="mono">{e.id}</td></tr>
              <tr><th>Category</th><td>{category?.label ?? e.category}{e.subcategory ? ` · ${e.subcategory}` : ""}</td></tr>
              <tr>
                <th>Provider code</th>
                <td>{e.source_classification.scheme} <span className="mono">{e.source_classification.code}</span>{e.source_classification.label ? ` — ${e.source_classification.label}` : ""}</td>
              </tr>
              <tr><th>Occurred</th><td><span className="mono">{formatOccurred(e.occurred)}</span>{e.occurred.precision ? ` (${e.occurred.precision} precision)` : ""}</td></tr>
              {e.occurred_basis && <tr><th>Date basis</th><td className="muted">{e.occurred_basis}</td></tr>}
              {e.published && <tr><th>First reported</th><td className="mono">{e.published}</td></tr>}
              {e.first_seen && <tr><th>First seen by provider</th><td className="mono">{formatDateTime(e.first_seen)}</td></tr>}
              {e.provider_updated && <tr><th>Provider updated</th><td className="mono">{formatDateTime(e.provider_updated)}</td></tr>}
              <tr><th>Evidence</th><td><b>{EVIDENCE_LABEL[e.evidence_status]}</b> — {EVIDENCE_NOTE[e.evidence_status]}</td></tr>
              <tr><th>Revision</th><td>{REVISION_LABEL[e.revision_status] ?? e.revision_status}</td></tr>
              <tr><th>Data class</th><td><DataClassTag value={e.data_class} /></td></tr>
            </tbody>
          </table>
        </section>
        <section>
          <h3>Location</h3>
          <table className="kv">
            <tbody>
              {loc.name && <tr><th>Place</th><td>{loc.name}</td></tr>}
              <tr><th>Precision</th><td>{PRECISION_LABEL[loc.precision]}</td></tr>
              {loc.precision_basis && <tr><th>Basis</th><td className="muted">{loc.precision_basis}</td></tr>}
              {loc.point && loc.precision !== "country" && (
                <tr><th>{loc.precision === "exact" || loc.precision === "near" || loc.precision === "settlement" ? "Coordinates" : "Representative point"}</th>
                  <td className="mono">{loc.point[1].toFixed(3)}°, {loc.point[0].toFixed(3)}°</td></tr>
              )}
              <tr>
                <th>Country</th>
                <td>{country ? <button className="link-btn" onClick={() => setSelected(country)}>{entities.get(country)?.name ?? registry.name(country)}</button> : "Not attributed"}</td>
              </tr>
            </tbody>
          </table>
          {loc.precision === "country" && <p className="note">Only the country is known; the event is not drawn as a point.</p>}
        </section>
        {((e.entities ?? []).length > 0 || (e.unresolved ?? []).length > 0) && (
          <section>
            <h3>Entities</h3>
            <ul className="ent-list">
              {(e.entities ?? []).map((x) => (
                <li key={`${x.role}/${x.id}`}>
                  <span className="muted">{ROLE_LABEL[x.role] ?? humanKey(x.role)}</span>{" "}
                  <button className="link-btn" title="Show events involving this entity" onClick={() => { setFilter({ entity: x.id }); setLeftPanel("intel"); }}>
                    {entities.get(x.id)?.name ?? registry.name(x.id)}
                  </button>{" "}
                  <span className="mono dim">{x.id}</span>
                </li>
              ))}
              {(e.unresolved ?? []).map((u, i) => (
                <li key={`u${i}`}>
                  <span className="muted">{u.role ? ROLE_LABEL[u.role] ?? humanKey(u.role) : "Unresolved"}</span> {u.name ?? ""}{" "}
                  <span className="mono dim">{u.scheme} {u.code}</span> — not linked: {u.reason}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h3>Sources{e.reported_source_count ? <span className="h-src">provider counted {e.reported_source_count}</span> : null}</h3>
          {e.sources.length ? (
            <ul className="src-list">
              {e.sources.map((s, i) => (
                <li key={i}>
                  {s.url ? <a href={s.url} target="_blank" rel="noreferrer noopener">{s.title ?? hostOf(s.url)}</a> : <span>{s.title ?? s.citation ?? "Untitled source"}</span>}
                  {(s.publisher || s.published) && <span className="muted"> · {[s.publisher, s.published].filter(Boolean).join(" · ")}</span>}
                </li>
              ))}
            </ul>
          ) : <p className="note">The provider lists no sources for this record.</p>}
          {e.evidence_status === "reported" && (
            <p className="caveat" data-testid="corroboration-caveat">
              <b>Source counts are not corroboration.</b> The provider counts the articles that mention this event. Many
              articles repeat one wire report or one another, so a higher count does not mean independent confirmation,
              and the event itself has not been verified.
            </p>
          )}
        </section>
        {e.dedup && (
          <section>
            <h3>Duplicates merged</h3>
            <p className="note">{e.dedup.merged.length} other record{e.dedup.merged.length === 1 ? "" : "s"} described the same event and were merged into this one ({e.dedup.method}).</p>
            <p className="mono dim small">{e.dedup.merged.join(", ")}</p>
          </section>
        )}
        {related.length > 0 && (
          <section data-testid="intel-related">
            <h3>Related records <span className="h-src">loaded window</span></h3>
            <p className="note">Other events that share a provider grouping. These are separate events, not duplicates.</p>
            {related.map((g) => (
              <div key={g.key}>
                <div className="rel-head">{RELATION_LABEL[g.key] ?? humanKey(g.key)} <span className="mono dim">{g.value}</span> · <span className="mono">{g.total}</span></div>
                <ul className="rel-list">
                  {g.rows.map((x) => (
                    <li key={x.id}><button className="link-btn" onClick={() => openIntel({ layerId, event: x })}><span className="mono">{formatOccurred(x.occurred)}</span> {x.location.name ?? x.title}</button></li>
                  ))}
                  {g.total > g.rows.length && <li className="muted">and {g.total - g.rows.length} more in this window</li>}
                </ul>
              </div>
            ))}
          </section>
        )}
        {attrs.length > 0 && (
          <section>
            <h3>Provider fields</h3>
            <table className="kv">
              <tbody>
                {attrs.map(([k, v]) => <tr key={k}><th>{humanKey(k)}</th><td className={typeof v === "number" ? "mono" : ""}>{String(v)}</td></tr>)}
              </tbody>
            </table>
            {"deaths_best" in (e.attributes ?? {}) && <p className="note">Fatalities are the provider's estimates from its sources, not verified counts.</p>}
          </section>
        )}
        <section>
          <h3>Provenance</h3>
          <table className="kv">
            <tbody>
              <tr><th>Attribution</th><td>{e.attribution}</td></tr>
              <tr><th>Source</th><td>{source ? <a href={source.homepage} target="_blank" rel="noreferrer">{source.name}</a> : "—"}</td></tr>
              <tr>
                <th>Licence</th>
                <td>
                  {license ? <a href={license.url} target="_blank" rel="noreferrer">{license.name}</a> : e.license_id}
                  {license?.verification?.status === "unverified" && <span className="unverified"> (unverified)</span>}
                </td>
              </tr>
              {manifest?.provenance?.retrieved_at && (
                <tr>
                  <th>Snapshot retrieved</th>
                  <td>
                    <span className="mono">{formatDateTime(manifest.provenance.retrieved_at)}</span>
                    <SnapshotAge iso={manifest.provenance.retrieved_at} staleAfterDays={layerId.startsWith("gdelt") ? 7 : 45} />
                  </td>
                </tr>
              )}
              <tr><th>Layer</th><td className="mono">{layerId}</td></tr>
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

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
