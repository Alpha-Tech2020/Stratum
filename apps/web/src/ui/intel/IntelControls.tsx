import { PLAYBACK_SPEEDS } from "../../analysis/time";
import { intelStore } from "../../data/runtime";
import type { LayerManifest } from "../../data/types";
import { categoriesOf, categoryColor, EVIDENCE_LABEL, EVIDENCE_NOTE, filterActive, isIntelLayer } from "../../intel/filter";
import { lastDay, RESOLUTIONS, stepWindow, utc, windowAt, windowLabel } from "../../intel/time";
import { coverageOf, useActiveIntelLayers, useIntelResults, type IntelRow } from "../../intel/useIntelEngine";
import { useRegistry } from "../../data/runtime";
import { useStratum } from "../../state/store";
import type { EvidenceStatus, IntelEvent } from "../../data/types";
import { SnapshotAge } from "./SnapshotAge";

function tally<K>(rows: IntelRow[], key: (e: IntelEvent) => K): Map<K, number> {
  const m = new Map<K, number>();
  for (const r of rows) {
    const k = key(r.event);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

const RES_LABEL = { day: "Day", week: "Week", month: "Month", year: "Year" } as const;

/** Event datasets: each is one layer; showing it is the source filter. */
export function IntelDatasets() {
  const catalog = useStratum((s) => s.catalog);
  const layers = useStratum((s) => s.layers);
  const setLayer = useStratum((s) => s.setLayer);
  useStratum((s) => s.intelVersion);
  const ms = (catalog?.manifests ?? []).filter(isIntelLayer);
  return (
    <div className="group" data-testid="intel-datasets">
      <h3>Event datasets</h3>
      <ul>
        {ms.map((m) => {
          const on = !!layers[m.id]?.visible;
          return (
            <li key={m.id} className={`layer ${on ? "" : "off"}`} data-layer-id={m.id}>
              <div className="layer-head">
                <label className="check">
                  <input type="checkbox" checked={on} onChange={(e) => setLayer(m.id, { visible: e.target.checked })} aria-label={`Show ${m.title}`} />
                  <span />
                </label>
                <span className="layer-title static"><span>{m.title}</span></span>
              </div>
              <div className="layer-status">
                <span className="mono">{m.temporal.start?.slice(0, 10)} – {m.temporal.end?.slice(0, 10)}</span>
                {on && <DatasetStatus m={m} />}
                {on && m.provenance?.retrieved_at && <SnapshotAge iso={m.provenance.retrieved_at} staleAfterDays={m.id.startsWith("gdelt") ? 7 : 45} />}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="note">
        Datasets are not merged with each other: a GDELT report and a UCDP event about the same incident appear as two
        records. Showing a dataset loads only the time partitions the window needs.
      </p>
    </div>
  );
}

function DatasetStatus({ m }: { m: LayerManifest }) {
  const window = useStratum((s) => s.intelTime.window);
  const message = useStratum((s) => (s.layers[m.id]?.status === "ready" ? s.layers[m.id]?.message : undefined));
  const st = intelStore.status(m);
  if (st.outOfCoverage) return <span className="st-muted"> · no data in this window</span>;
  if (st.failed.length)
    return (
      <span className="st-error">
        {" "}· {st.failed.length} of {st.wanted} partitions failed{" "}
        <button className="layer-retry" onClick={() => window && intelStore.ensure(m, window).catch(() => undefined)}>Retry</button>
      </span>
    );
  if (st.loading) return <span className="st-loading"> · loading {st.loading} of {st.wanted}</span>;
  return message ? <span className="st-muted"> · {message}</span> : null;
}

/** Event window: resolution, step, latest, play. Independent of the annual indicator year. */
export function IntelWindowControls() {
  const active = useActiveIntelLayers();
  const t = useStratum((s) => s.intelTime);
  const setWindow = useStratum((s) => s.setIntelWindow);
  const setPlaying = useStratum((s) => s.setIntelPlaying);
  const setSpeed = useStratum((s) => s.setIntelSpeed);
  const cov = coverageOf(active);
  if (!cov || !t.window) return null;
  const prev = stepWindow(t.window, t.resolution, -1);
  const next = stepWindow(t.window, t.resolution, 1);
  const canPrev = utc(prev.to) > utc(cov.from);
  const canNext = utc(next.from) < utc(cov.to);
  return (
    <div className="group intel-window" data-testid="intel-window">
      <h3>Window <span className="h-src">UTC</span></h3>
      <div className="seg" role="group" aria-label="Window resolution">
        {RESOLUTIONS.map((r) => (
          <button key={r} className={t.resolution === r ? "on" : ""} aria-pressed={t.resolution === r}
            onClick={() => setWindow(windowAt(utc(t.window!.from), r), { resolution: r, followLatest: t.followLatest })}>
            {RES_LABEL[r]}
          </button>
        ))}
      </div>
      <div className="tl-controls intel-step">
        <button onClick={() => setWindow(prev)} disabled={!canPrev} aria-label="Previous window">‹</button>
        <span className="mono intel-wlabel" data-testid="intel-window-label">{windowLabel(t.window, t.resolution)}</span>
        <button onClick={() => setWindow(next)} disabled={!canNext} aria-label="Next window">›</button>
        <button className={t.followLatest ? "on" : ""} aria-pressed={t.followLatest} onClick={() => setWindow(null, { followLatest: true })} title="Follow the newest data in the bundled snapshots (not live)">
          Latest
        </button>
        <button onClick={() => setPlaying(!t.playing)} aria-pressed={t.playing} disabled={!canNext && !t.playing}>{t.playing ? "Pause" : "Play"}</button>
        <select value={t.speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed">
          {PLAYBACK_SPEEDS.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
        </select>
      </div>
      <p className="note">Coverage of shown datasets: <span className="mono">{cov.from} – {lastDay(cov)}</span></p>
      {t.followLatest && <p className="note" data-testid="latest-note">Latest means the newest data in the bundled snapshots. It is not a live feed.</p>}
    </div>
  );
}

/** Category, evidence, country, entity and text filters, with record counts in the window. */
export function IntelFilters() {
  const active = useActiveIntelLayers();
  const f = useStratum((s) => s.intelFilter);
  const setFilter = useStratum((s) => s.setIntelFilter);
  const reset = useStratum((s) => s.resetIntelFilter);
  const entities = useStratum((s) => s.entities);
  const registry = useRegistry();
  const byCat = useIntelResults("categories").rows;
  const byEv = useIntelResults("evidence").rows;
  const byCountry = useIntelResults("countries").rows;
  const cats = categoriesOf(active);
  const catN = tally(byCat, (e) => e.category);
  const evN = tally(byEv, (e) => e.evidence_status);
  const ctyN = tally(byCountry, (e) => e.location.country_id ?? "");
  const evidences = (Object.keys(EVIDENCE_LABEL) as EvidenceStatus[]).filter((k) => evN.has(k) || f.evidence.includes(k));
  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const countryOptions = [...ctyN.entries()].filter(([k]) => k && !f.countries.includes(k))
    .map(([k, n]) => ({ id: k, name: entities.get(k)?.name ?? registry.name(k), n }))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!active.length) return null;
  return (
    <div className="group intel-filters" data-testid="intel-filters">
      <h3>
        Filters{" "}
        {filterActive(f) && <button className="link-btn" onClick={reset}>Clear all</button>}
      </h3>
      <input className="intel-search" type="search" placeholder="Search titles, places, codes" value={f.query}
        onChange={(e) => setFilter({ query: e.target.value })} aria-label="Search events" />
      <div className="chip-row" role="group" aria-label="Categories">
        {cats.map((c) => (
          <button key={c.id} className={`chip ${f.categories.includes(c.id) ? "on" : ""}`} aria-pressed={f.categories.includes(c.id)}
            onClick={() => setFilter({ categories: toggle(f.categories, c.id) })} data-category={c.id}>
            <i className="swatch" style={{ background: categoryColor(c.id) }} />{c.label} <span className="mono">{catN.get(c.id) ?? 0}</span>
          </button>
        ))}
      </div>
      {evidences.length > 0 && (
        <div className="chip-row" role="group" aria-label="Evidence status">
          {evidences.map((k) => (
            <button key={k} className={`chip ${f.evidence.includes(k) ? "on" : ""}`} aria-pressed={f.evidence.includes(k)} title={EVIDENCE_NOTE[k]}
              onClick={() => setFilter({ evidence: toggle(f.evidence, k) })}>
              {EVIDENCE_LABEL[k]} <span className="mono">{evN.get(k) ?? 0}</span>
            </button>
          ))}
        </div>
      )}
      <div className="chip-row" aria-label="Countries">
        {f.countries.map((id) => (
          <button key={id} className="chip on" onClick={() => setFilter({ countries: f.countries.filter((x) => x !== id) })} aria-label={`Remove ${registry.name(id)}`}>
            {entities.get(id)?.name ?? registry.name(id)} <span aria-hidden>×</span>
          </button>
        ))}
        {f.entity && (
          <button className="chip on" onClick={() => setFilter({ entity: null })} aria-label={`Remove ${registry.name(f.entity)}`}>
            Involves {registry.name(f.entity)} <span aria-hidden>×</span>
          </button>
        )}
        <select value="" onChange={(e) => e.target.value && setFilter({ countries: [...f.countries, e.target.value] })} aria-label="Add country filter">
          <option value="">+ Country (where it happened)</option>
          {countryOptions.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.n})</option>)}
        </select>
      </div>
      <p className="note">Numbers are records in the window, not a measure of severity or importance.</p>
    </div>
  );
}
