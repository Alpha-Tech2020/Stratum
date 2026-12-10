import { useMemo, useState } from "react";
import { intelStore, useRegistry } from "../data/runtime";
import type { GeoEntity, Relationship } from "../data/types";
import { categoryColor, compareNewestFirst, isIntelLayer } from "../intel/filter";
import {
  COUNTS_LAYER, INFRA_LAYERS, loadCounts, loadInfrastructure, loadMemberships, loadVoting, MEMBERSHIP_LAYER, useAsync, VOTING_LAYER,
  yearlyCounts, type Async,
} from "../intel/reference";
import { formatOccurred, windowLabel } from "../intel/time";
import { useActiveIntelLayers } from "../intel/useIntelEngine";
import { useStratum } from "../state/store";
import { LineChart } from "./charts/LineChart";
import { DataClassTag } from "./DataClassTag";
import { openIntel } from "./intel/IntelFeed";
import { openFeedFor, showAsset } from "./intel/actions";

/** Colours for UCDP's three types of violence: distinct hues, none brighter (not severity). */
export const VIOLENCE_COLORS = ["#d0705f", "#5fb2c9", "#9887ef"];
const FEED_DEFAULT = ["ucdp-candidate-events", "gdelt-events-7d"];
const nf = (n: number) => n.toLocaleString("en-GB");

function Pending<T>({ a, what, children }: { a: Async<T>; what: string; children: (v: T) => React.ReactNode }) {
  if (a.state === "loading") return <p className="note">Loading {what}…</p>;
  if (a.state === "error")
    return <p className="note st-error">{what} could not be loaded ({a.error}). <button className="link-btn" onClick={a.retry}>Retry</button></p>;
  return <>{children(a.value)}</>;
}

/**
 * Country geopolitics: recorded events (counts, not severity), recent records from the
 * shown datasets, organisation memberships, UN General Assembly voting agreement,
 * infrastructure and which datasets cover the country. No scores are derived.
 */
export function GeopoliticsTab({ entity }: { entity: GeoEntity }) {
  return (
    <div data-testid="geopolitics-tab">
      <RecordedEvents entity={entity} />
      <RecentRecords entity={entity} />
      <Memberships entity={entity} />
      <Voting entity={entity} />
      <Infrastructure entity={entity} />
      <Coverage entity={entity} />
    </div>
  );
}

function RecordedEvents({ entity }: { entity: GeoEntity }) {
  const counts = useAsync(COUNTS_LAYER, loadCounts);
  const year = useStratum((s) => s.time.year);
  const setYear = useStratum((s) => s.setYear);
  return (
    <section data-testid="geo-counts">
      <h3>Recorded organised violence <span className="h-src">UCDP GED</span></h3>
      <Pending a={counts} what="Event counts">
        {(doc) => {
          if (!doc.counts[entity.id])
            return (
              <p className="note">
                UCDP GED attributes no event to {entity.name} between {doc.times[0]} and {doc.times.at(-1)}. UCDP records only organised
                violence with at least one death, so this is not a statement about other kinds of events.
              </p>
            );
          const y = yearlyCounts(doc, entity.id);
          const recent = y.years.map((yr, i) => ({ yr, i })).slice(-5).reverse();
          return (
            <>
              <LineChart
                title={`UCDP GED events per year, ${entity.name}`}
                years={y.years}
                series={doc.categories.map((c, i) => ({ id: c.id, label: c.label, color: VIOLENCE_COLORS[i] ?? "#cdd5dd", values: y.byCat[i]! }))}
                format={(v) => nf(Math.round(v))}
                cursorYear={year}
                onYear={setYear}
              />
              <table className="kv num" aria-label="Recent years">
                <thead><tr><th>Year</th>{doc.categories.map((c) => <th key={c.id}>{c.label}</th>)}<th>All</th></tr></thead>
                <tbody>
                  {recent.map(({ yr, i }) => (
                    <tr key={yr}><th className="mono">{yr}</th>{doc.categories.map((c, k) => <td key={c.id} className="mono">{nf(y.byCat[k]![i]!)}</td>)}<td className="mono">{nf(y.total[i]!)}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="note">{doc.definition} <DataClassTag value={doc.data_class} /></p>
            </>
          );
        }}
      </Pending>
    </section>
  );
}

function RecentRecords({ entity }: { entity: GeoEntity }) {
  const active = useActiveIntelLayers();
  const window = useStratum((s) => s.intelTime.window);
  const res = useStratum((s) => s.intelTime.resolution);
  const version = useStratum((s) => s.intelVersion);
  const catalog = useStratum((s) => s.catalog);
  const { rows, byCat } = useMemo(() => {
    void version;
    const rows = active.flatMap((m) =>
      intelStore.events(m.id).filter((e) => e.location.country_id === entity.id).map((event) => ({ layerId: m.id, event })),
    );
    rows.sort((a, b) => compareNewestFirst(a.event, b.event));
    const byCat = new Map<string, number>();
    for (const r of rows) byCat.set(r.event.category, (byCat.get(r.event.category) ?? 0) + 1);
    return { rows, byCat };
  }, [active, entity.id, version]);
  const labels = new Map((catalog?.manifests ?? []).filter(isIntelLayer).flatMap((m) => (m.encoding.event_categories ?? []).map((c) => [c.id, c.label] as const)));
  const max = Math.max(1, ...byCat.values());
  return (
    <section data-testid="geo-recent">
      <h3>Records in the event window{window ? <span className="h-src mono">{windowLabel(window, res)} UTC</span> : null}</h3>
      {!active.length ? (
        <p className="note">
          No event dataset is shown.{" "}
          <button className="link-btn" onClick={() => openFeedFor(entity.id, FEED_DEFAULT)}>Show recent events for {entity.name}</button>
        </p>
      ) : (
        <>
          <p className="note">
            <span className="mono">{nf(rows.length)}</span> records located in {entity.name} from the shown datasets in the loaded partitions.{" "}
            <button className="link-btn" onClick={() => openFeedFor(entity.id)}>Open in feed</button>
          </p>
          {byCat.size > 0 && (
            <table className="kv bars" aria-label="Records by category">
              <tbody>
                {[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => (
                  <tr key={c}>
                    <th><i className="swatch" style={{ background: categoryColor(c) }} />{labels.get(c) ?? c}</th>
                    <td><span className="bar" style={{ width: `${(100 * n) / max}%`, background: categoryColor(c) }} /><span className="mono">{nf(n)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <ul className="rel-list">
            {rows.slice(0, 6).map((r) => (
              <li key={`${r.layerId}/${r.event.id}`}>
                <button className="link-btn" onClick={() => openIntel(r)}><span className="mono">{formatOccurred(r.event.occurred)}</span> {r.event.title}</button>
              </li>
            ))}
          </ul>
          <p className="note">Counts are records, which follow reporting and coding coverage; they do not measure severity or stability.</p>
        </>
      )}
    </section>
  );
}

function Memberships({ entity }: { entity: GeoEntity }) {
  const rels = useAsync(MEMBERSHIP_LAYER, loadMemberships);
  const registry = useRegistry();
  const type = useStratum((s) => s.catalog?.manifests.find((m) => m.id === MEMBERSHIP_LAYER)?.encoding.relationship_types?.[0]);
  return (
    <section data-testid="geo-memberships">
      <h3>International organisations <span className="h-src">Wikidata</span></h3>
      <Pending a={rels} what="Memberships">
        {(all) => {
          const mine = all.filter((r) => r.subject_id === entity.id);
          if (!mine.length) return <p className="note">Wikidata lists no membership of the curated organisations for {entity.name}.</p>;
          const date = (r: Relationship, k: "start" | "end") => {
            const v = r.attributes?.[k];
            const p = r.attributes?.[`${k}_precision`];
            return typeof v === "string" ? (p === "year" ? v.slice(0, 4) : p === "month" ? v.slice(0, 7) : v) : null;
          };
          const rows = mine
            .map((r) => ({ r, name: registry.name(r.object_id), start: date(r, "start"), end: date(r, "end") }))
            .sort((a, b) => Number(!!a.end) - Number(!!b.end) || a.name.localeCompare(b.name));
          return (
            <>
              <table className="kv">
                <tbody>
                  {rows.map(({ r, name, start, end }) => (
                    <tr key={r.id ?? `${r.object_id}/${start}`}>
                      <th>{name}</th>
                      <td className="mono">{start ?? "start not given"} – {end ?? (start ? "no end given" : "")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {type && <p className="note">{type.definition} {type.missing} {type.not_to_be_read_as}</p>}
            </>
          );
        }}
      </Pending>
    </section>
  );
}

function Voting({ entity }: { entity: GeoEntity }) {
  const rows = useAsync(`${VOTING_LAYER}/${entity.id}`, () => loadVoting(entity.id));
  const registry = useRegistry();
  const setSelected = useStratum((s) => s.setSelected);
  const type = useStratum((s) => s.catalog?.manifests.find((m) => m.id === VOTING_LAYER)?.encoding.relationship_types?.[0]);
  const [session, setSession] = useState<number | null>(null);
  return (
    <section data-testid="geo-voting">
      <h3>UN General Assembly voting agreement <span className="h-src">Voeten et al.</span></h3>
      <Pending a={rows} what="Voting agreement">
        {(rs) => {
          if (!rs?.length) return <p className="note">No UNGA voting agreement is published for {entity.name} in the bundled sessions (e.g. not a UN member).</p>;
          const sessions = [...new Set(rs.map((r) => Number(r.attributes?.session)))].sort((a, b) => b - a);
          const s = session !== null && sessions.includes(session) ? session : sessions[0]!;
          const inSession = rs.filter((r) => Number(r.attributes?.session) === s && typeof r.weight === "number")
            .map((r) => ({ id: r.object_id, w: r.weight!, time: r.valid_time }))
            .sort((a, b) => b.w - a.w);
          const top = inSession.slice(0, 5);
          const bottom = inSession.slice(-5).reverse();
          const row = (x: { id: string; w: number }) => (
            <tr key={x.id}><th><button className="link-btn" onClick={() => setSelected(x.id)}>{registry.name(x.id)}</button></th><td className="mono">{x.w.toFixed(3)}</td></tr>
          );
          const vt = inSession[0]?.time;
          return (
            <>
              <label className="field inline">
                Session
                <select value={s} onChange={(e) => setSession(Number(e.target.value))} aria-label="UNGA session">
                  {sessions.map((x) => <option key={x} value={x}>{x} ({x + 1945}–{String(x + 1946).slice(2)})</option>)}
                </select>
              </label>
              {vt && "start" in vt && <p className="note mono">{vt.start} – {vt.end}</p>}
              <div className="two-col">
                <table className="kv"><caption>Highest agreement</caption><tbody>{top.map(row)}</tbody></table>
                <table className="kv"><caption>Lowest agreement</caption><tbody>{bottom.map(row)}</tbody></table>
              </div>
              <p className="note">
                Index from 0 (always opposite) to 1 (always the same), over {nf(inSession.length)} partner countries this session.{" "}
                {type?.definition}
              </p>
              {type && <p className="note"><b>{type.not_to_be_read_as}</b> {type.missing}</p>}
            </>
          );
        }}
      </Pending>
    </section>
  );
}

function Infrastructure({ entity }: { entity: GeoEntity }) {
  const ports = useAsync("infra/ne-ports", () => loadInfrastructure("ne-ports"));
  return (
    <section data-testid="geo-infrastructure">
      <h3>Ports <span className="h-src">Natural Earth</span></h3>
      <Pending a={ports} what="Ports">
        {(d) => {
          const mine = d.entities.filter((e) => e.parent_ids?.includes(entity.id)).sort((a, b) => a.name.localeCompare(b.name));
          if (!mine.length) return <p className="note">Natural Earth lists no port in {entity.name} (its port layer is selective, not complete).</p>;
          return (
            <>
              <p className="note"><span className="mono">{mine.length}</span> ports in Natural Earth's selection. No capacity or traffic data is available, so ports are not ranked.</p>
              <ul className="chip-row flush">
                {mine.slice(0, 40).map((p) => (
                  <li key={p.id}><button className="chip" onClick={() => showAsset("ne-ports", p)}>{p.name}</button></li>
                ))}
                {mine.length > 40 && <li className="muted">and {mine.length - 40} more on the globe</li>}
              </ul>
            </>
          );
        }}
      </Pending>
    </section>
  );
}

function Coverage({ entity }: { entity: GeoEntity }) {
  const catalog = useStratum((s) => s.catalog);
  const counts = useAsync(COUNTS_LAYER, loadCounts);
  const voting = useAsync(`${VOTING_LAYER}/${entity.id}`, () => loadVoting(entity.id));
  const rels = useAsync(MEMBERSHIP_LAYER, loadMemberships);
  const ports = useAsync("infra/ne-ports", () => loadInfrastructure("ne-ports"));
  const has = <T,>(a: Async<T>, f: (v: T) => string) => (a.state === "ready" ? f(a.value) : a.state === "error" ? "unavailable" : "…");
  const rows: [string, string][] = [
    [COUNTS_LAYER, has(counts, (d) => (d.counts[entity.id] ? `${nf(d.counts[entity.id]!.reduce((s, x) => s + x[2], 0))} events` : "none attributed"))],
    [MEMBERSHIP_LAYER, has(rels, (r) => `${r.filter((x) => x.subject_id === entity.id).length} statements`)],
    [VOTING_LAYER, has(voting, (v) => (v ? `${new Set(v.map((x) => x.attributes?.session)).size} sessions` : "not covered"))],
    ["ne-ports", has(ports, (d) => `${d.entities.filter((e) => e.parent_ids?.includes(entity.id)).length} ports`)],
  ];
  return (
    <section data-testid="geo-coverage">
      <h3>Source coverage</h3>
      <table className="kv">
        <tbody>
          {rows.map(([id, v]) => {
            const m = catalog?.manifests.find((x) => x.id === id);
            return <tr key={id}><th>{m?.title ?? id}</th><td>{v}</td></tr>;
          })}
          {(catalog?.manifests ?? []).filter(isIntelLayer).map((m) => (
            <tr key={m.id}><th>{m.title}</th><td className="mono">{m.temporal.start?.slice(0, 10)} – {m.temporal.end?.slice(0, 10)}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="note">Event datasets are loaded per time window; use the Intelligence panel to see their records for this country.</p>
      {INFRA_LAYERS.length > 1 && <p className="note">Oil chokepoints are shared waterways and are not attributed to any country.</p>}
    </section>
  );
}
