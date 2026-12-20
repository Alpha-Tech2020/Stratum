import { useMemo, useState } from "react";
import type { LayerManifest, License, Partition, Variable } from "../data/types";
import { formatDateTime } from "../format";
import { useStratum, type LayerState } from "../state/store";
import { DataClassTag } from "./DataClassTag";
import { IconChevron } from "./icons";

const ACCESS = {
  bundled: "Bundled with the app (static file)",
  api: "STRATUM API",
  remote_client: "Interim: fetched live by the browser",
} as const;

function norm(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function availability(m: LayerManifest, ls?: LayerState): { text: string; cls: string } {
  if (!ls) return { text: "—", cls: "" };
  if (ls.status === "error") return { text: `Unavailable: ${ls.message ?? "failed to load"}`, cls: "st-error" };
  if (ls.status === "loading") return { text: "Loading", cls: "st-loading" };
  if (ls.status === "degraded") return { text: `Partial: ${ls.message ?? ""}`, cls: "st-loading" };
  if (ls.status === "ready") return { text: m.access.mode === "remote_client" ? "Loaded (live fetch succeeded)" : "Loaded", cls: "st-ok" };
  return { text: m.access.mode === "remote_client" ? "Not fetched yet (loads when shown)" : "Available, not loaded (loads when needed)", cls: "" };
}

function freshness(m: LayerManifest): string {
  const p = m.provenance;
  if (m.access.mode === "remote_client") return m.temporal.type === "rolling" ? `Live; rolling ${m.temporal.window} window at fetch time` : "Fetched on demand";
  const parts = [];
  if (p?.source_published) parts.push(`published ${p.source_published}`);
  if (p?.source_version) parts.push(p.source_version);
  if (p?.retrieved_at) parts.push(`retrieved ${formatDateTime(p.retrieved_at)}`);
  return parts.join(" · ") || "—";
}

function temporalText(m: LayerManifest): string {
  const t = m.temporal;
  if (t.type === "snapshot") return `Snapshot ${t.reference_date}`;
  if (t.type === "static") return "No time dimension";
  if (t.type === "rolling") return `Rolling window ${t.window}`;
  return `${t.start} – ${t.end ?? "present"}${t.resolution === "P1Y" ? ", annual" : ""}`;
}

/** Share of country-years with an observation, between the first and last observed year. */
function completeness(p?: Partition): string {
  if (!p?.records || !p.entities || !p.first_observation || !p.last_observation) return "";
  const years = Number(p.last_observation) - Number(p.first_observation) + 1;
  return `, ${Math.round((p.records / (p.entities * years)) * 100)}% complete`;
}

function LicenceLine({ lic }: { lic?: License }) {
  if (!lic) return <>—</>;
  return (
    <>
      <a href={lic.url} target="_blank" rel="noreferrer">{lic.name}</a>
      {" · "}
      <span className={lic.verification.status === "verified" ? "cu-permitted" : "cu-unknown"}>
        {lic.verification.status === "verified" ? `verified ${lic.verification.checked_at}` : "NOT verified"}
      </span>
      {" · commercial use "}{lic.commercial_use}
    </>
  );
}

function VariableEntry({ v, part, lic, sourceName }: { v: Variable; part?: Partition; lic?: License; sourceName: string }) {
  const [open, setOpen] = useState(false);
  const setIndicator = useStratum((s) => s.setIndicator);
  return (
    <li className="cat-item" data-variable={v.id}>
      <button className="cat-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <IconChevron open={open} />
        <span className="cat-title">{v.label}</span>
        <DataClassTag value={v.data_class} />
      </button>
      <div className="cat-sub mono">{v.source_code} · {v.unit}</div>
      <div className="cat-sub">
        Coverage: {part?.first_observation}–{part?.last_observation}, {part?.entities} countries, {part?.records?.toLocaleString("en-GB")} observations{completeness(part)}
      </div>
      {open && (
        <dl className="cat-meta">
          <dt>Definition</dt><dd>{v.definition}</dd>
          <dt>Source</dt><dd>{sourceName}{v.source_url && <> · <a href={v.source_url} target="_blank" rel="noreferrer">indicator page</a></>}</dd>
          {v.source_organization && (<><dt>Producer</dt><dd>{v.source_organization}</dd></>)}
          <dt>Data class</dt><dd>{v.data_class}{v.data_class_rationale ? `: ${v.data_class_rationale}` : ""}</dd>
          <dt>Licence</dt><dd><LicenceLine lic={lic} /></dd>
          <dt>Periodicity</dt><dd>Annual; years without an observation are left empty (no interpolation)</dd>
          {v.aggregation_method && (<><dt>Aggregation</dt><dd>{v.aggregation_method} (WDI aggregates are not used; countries only)</dd></>)}
          {v.notes?.length ? (<><dt>STRATUM notes</dt><dd>{v.notes.map((n) => <p key={n}>{n}</p>)}</dd></>) : null}
          {v.limitations && (<><dt>Limitations</dt><dd className="long">{v.limitations}</dd></>)}
          {v.methodology && (<><dt>Methodology</dt><dd className="long">{v.methodology}</dd></>)}
          {v.source_unit && v.source_unit !== v.unit && (<><dt>Source unit field</dt><dd>{v.source_unit}</dd></>)}
          <dd className="cat-actions"><button onClick={() => setIndicator(v.id)}>Show on globe</button></dd>
        </dl>
      )}
    </li>
  );
}

function LayerEntry({ m }: { m: LayerManifest }) {
  const [open, setOpen] = useState(false);
  const ls = useStratum((s) => s.layers[m.id]);
  const catalog = useStratum((s) => s.catalog)!;
  const av = availability(m, ls);
  const match = m.provenance?.entity_matching;
  return (
    <li className="cat-item" data-layer-id={m.id}>
      <button className="cat-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <IconChevron open={open} />
        <span className="cat-title">{m.title}</span>
        {m.encoding.format === "stratum-series" ? <span className="dc-tag dc-reference" title="Data class is set per indicator">Per indicator</span> : <DataClassTag value={m.data_class} />}
      </button>
      <div className="cat-sub">{temporalText(m)} · <span className={av.cls}>{av.text}</span></div>
      {open && (
        <dl className="cat-meta">
          {m.description && <dd className="desc">{m.description}</dd>}
          <dt>Sources</dt><dd>{m.source_ids.map((id) => catalog.sources.find((s) => s.id === id)?.name ?? id).join(", ")}</dd>
          <dt>Licence</dt><dd>{m.license_ids.map((id) => <LicenceLine key={id} lic={catalog.licenses.find((l) => l.id === id)} />)}</dd>
          <dt>Access</dt><dd>{ACCESS[m.access.mode]}{m.access.notes ? `. ${m.access.notes}` : ""}</dd>
          <dt>Freshness</dt><dd>{freshness(m)}</dd>
          {m.temporal.notes && (<><dt>Time</dt><dd>{m.temporal.notes}</dd></>)}
          {m.encoding.partitions && (<><dt>Partitions</dt><dd>{m.encoding.partitions.length} (loaded individually when needed)</dd></>)}
          {match && (
            <>
              <dt>Entity matching</dt>
              <dd>
                {match.method}. {match.matched} matched{match.excluded_aggregates ? `, ${match.excluded_aggregates} regional/income aggregates excluded` : ""}.
                {match.overrides?.map((o) => <p key={o.code}>Override {o.code} → <span className="mono">{o.entity_id}</span>: {o.reason}</p>)}
                {match.unmatched.map((u) => <p key={u.code}>Unmatched {u.code} ({u.name}): {u.reason}</p>)}
              </dd>
            </>
          )}
          <dt>Attribution</dt><dd>{m.attribution}</dd>
          <dt>Layer ID</dt><dd className="mono">{m.id}</dd>
        </dl>
      )}
    </li>
  );
}

/**
 * Intelligence catalogue: every layer and indicator with definitions, units, coverage,
 * source organisations, licences (and whether they were verified), freshness,
 * availability and documented limitations. Searchable.
 */
export function CataloguePanel() {
  const catalog = useStratum((s) => s.catalog);
  const [q, setQ] = useState("");
  const parts = useMemo(() => {
    const out = new Map<string, Partition>();
    for (const m of catalog?.manifests ?? []) for (const p of m.encoding.partitions ?? []) if (p.variable) out.set(p.variable, p);
    return out;
  }, [catalog]);
  if (!catalog) return <div className="panel-empty">Loading catalogue…</div>;
  const terms = norm(q).split(/\s+/).filter(Boolean);
  const hit = (text: string) => terms.every((t) => norm(text).includes(t));
  const sourceName = (id: string) => catalog.sources.find((s) => s.id === id)?.name ?? id;
  const vars = catalog.variables.filter((v) =>
    hit([v.label, v.short_label, v.source_code, v.unit, v.topic, v.definition, v.source_organization ?? "", sourceName(v.source_id), v.data_class].join(" ")));
  const layers = catalog.manifests.filter((m) =>
    hit([m.title, m.description ?? "", m.category, m.id, m.data_class, ...m.source_ids.map(sourceName)].join(" ")));
  return (
    <div className="panel-body">
      <div className="cat-search">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search indicators, codes, sources…" aria-label="Search the catalogue" />
      </div>
      <section className="group">
        <h3>Indicators ({vars.length})</h3>
        <ul>
          {vars.map((v) => (
            <VariableEntry key={v.id} v={v} part={parts.get(v.id)} lic={catalog.licenses.find((l) => l.id === v.license_id)} sourceName={sourceName(v.source_id)} />
          ))}
        </ul>
      </section>
      <section className="group">
        <h3>Layers ({layers.length})</h3>
        <ul>{layers.map((m) => <LayerEntry key={m.id} m={m} />)}</ul>
      </section>
      {!vars.length && !layers.length && <div className="panel-empty">Nothing matches “{q}”.</div>}
    </div>
  );
}
