import { useState } from "react";
import type { LayerManifest } from "../data/types";
import { formatDateTime } from "../format";
import { getEngine } from "../globe/GlobeEngine";
import { canRender } from "../globe/layers/registry";
import { useStratum } from "../state/store";
import { DataClassTag } from "./DataClassTag";
import { IconChevron } from "./icons";
import { LAYER_SECTIONS, layerCopy } from "./layerCopy";
const ACCESS_LABEL = { bundled: "Bundled with app", api: "STRATUM API", remote_client: "Interim: fetched live by browser" };

function temporalText(m: LayerManifest): string {
  const t = m.temporal;
  if (t.type === "snapshot") return `Snapshot · ${t.reference_date}`;
  if (t.type === "static") return "No time dimension";
  if (t.type === "rolling") return `Live, rolling ${t.window} window`;
  return `${t.type} · ${t.start ?? "?"} – ${t.end ?? "present"}`;
}

function LayerRow({ m }: { m: LayerManifest }) {
  const ls = useStratum((s) => s.layers[m.id]);
  const setLayer = useStratum((s) => s.setLayer);
  const catalog = useStratum((s) => s.catalog);
  const sources = catalog?.sources ?? [];
  const licenses = catalog?.licenses ?? [];
  const [open, setOpen] = useState(false);
  if (!ls) return null;
  const statusText =
    ls.status === "loading" ? "Loading"
      : ls.status === "error" ? "Unavailable"
        : ls.status === "degraded" ? "Partial"
          : ls.status === "ready" && ls.visible && ls.message ? "Shown"
              : null;
  const copy = layerCopy(m);
  return (
    <li className={`layer ${ls.visible ? "" : "off"} ${open ? "open" : ""}`} data-layer-id={m.id} data-status={ls.status}>
      <div className="layer-head">
        <span className="layer-icon" aria-hidden><copy.Icon /></span>
        <button className="layer-title" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${copy.name} details`} title={m.title}>
          <span className="layer-name">{copy.name}</span>
          <span className="layer-sub">{copy.sub}</span>
        </button>
        <IconChevron open={open} />
        <label className="check switch">
          <input type="checkbox" checked={ls.visible} onChange={(e) => setLayer(m.id, { visible: e.target.checked })} aria-label={`Show ${m.title}`} />
          <span />
        </label>
      </div>
      {statusText && (
        <div className={`layer-status st-${ls.status}`} title={ls.message}>
          {statusText}
          {ls.message ? ` — ${ls.message}` : ""}
          {ls.status === "error" && ls.visible && (
            <button className="layer-retry" onClick={() => void getEngine()?.requestLayer(m.id)}>Retry</button>
          )}
        </div>
      )}
      {open && (
        <div className="layer-detail">
        <div className="layer-opacity">
          <span className="lo-label">Opacity</span>
          <input
            type="range" min={0} max={100} step={1} value={Math.round(ls.opacity * 100)} disabled={!ls.visible}
            onChange={(e) => setLayer(m.id, { opacity: Number(e.target.value) / 100 })} aria-label={`${m.title} opacity`}
          />
          <span className="mono">{Math.round(ls.opacity * 100)}%</span>
        </div>
        <dl className="layer-meta">
          <dt>Layer</dt>
          <dd>{m.title}</dd>
          <dt>Status</dt>
          <dd className="layer-state">{ls.status === "idle" ? (ls.visible ? "Waiting" : "Not loaded") : ls.status === "ready" ? (ls.visible ? "Shown" : "Loaded, hidden") : ls.status === "loading" ? "Loading" : ls.status === "degraded" ? "Partial" : "Unavailable"}</dd>
          <dt>Data class</dt>
          <dd>
            {m.encoding.format === "stratum-series"
              ? <span className="dc-tag dc-reference" title="Data class is set per indicator (see Analysis or Catalogue)">Per indicator</span>
              : <DataClassTag value={m.data_class} />}
          </dd>
          {m.description && <dd className="desc">{m.description}</dd>}
          <dt>Source</dt>
          <dd>{m.source_ids.map((id) => sources.find((s) => s.id === id)?.name ?? id).join(", ")}</dd>
          <dt>Licence</dt>
          <dd>
            {m.license_ids.map((id) => {
              const l = licenses.find((x) => x.id === id);
              return l ? (
                <a key={id} href={l.url} target="_blank" rel="noreferrer">{l.name}</a>
              ) : id;
            })}
          </dd>
          <dt>Time</dt>
          <dd>{temporalText(m)}</dd>
          <dt>Access</dt>
          <dd>{ACCESS_LABEL[m.access.mode]}</dd>
          {m.provenance?.source_version && (<><dt>Version</dt><dd>{m.provenance.source_version}</dd></>)}
          {m.provenance?.source_published && (<><dt>Published</dt><dd className="mono">{m.provenance.source_published}</dd></>)}
          {m.provenance?.retrieved_at && (<><dt>Retrieved</dt><dd className="mono">{formatDateTime(m.provenance.retrieved_at)}</dd></>)}
          <dt>Layer ID</dt>
          <dd className="mono">{m.id}</dd>
        </dl>
        </div>
      )}
    </li>
  );
}

export function LayerPanel() {
  const catalog = useStratum((s) => s.catalog);
  const status = useStratum((s) => s.catalogStatus);
  const error = useStratum((s) => s.catalogError);
  if (status === "loading") return <div className="panel-empty">Loading catalogue…</div>;
  if (status === "error") return <div className="panel-empty err">Catalogue failed to load: {error}</div>;
  const groups = new Map<string, LayerManifest[]>();
  // Only layers the globe can draw get a toggle; tabular datasets (registry, relationships,
  // counts) are reached through the Catalogue, profiles and the intelligence workspace.
  for (const m of [...(catalog?.manifests ?? [])].filter(canRender).sort((a, b) => b.display.z_index - a.display.z_index)) {
    groups.set(m.category, [...(groups.get(m.category) ?? []), m]);
  }
  return (
    <div className="panel-body layers-panel">
      {[...LAYER_SECTIONS, { label: "Other", categories: [...groups.keys()].filter((c) => !LAYER_SECTIONS.some((x) => x.categories.includes(c))) }].map((sec) => {
        const ms = sec.categories.flatMap((c) => groups.get(c) ?? []);
        if (!ms.length) return null;
        return (
          <section key={sec.label} className="group">
            <h3>{sec.label}</h3>
            <ul>{ms.map((m) => <LayerRow key={m.id} m={m} />)}</ul>
          </section>
        );
      })}
    </div>
  );
}
