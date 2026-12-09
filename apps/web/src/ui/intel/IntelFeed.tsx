import { useEffect, useRef, useState } from "react";
import { useRegistry } from "../../data/runtime";
import { getEngine } from "../../globe/GlobeEngine";
import { categoryColor, EVIDENCE_LABEL, PRECISION_LABEL } from "../../intel/filter";
import { formatOccurred } from "../../intel/time";
import { useActiveIntelLayers, useIntelResults, type IntelRow } from "../../intel/useIntelEngine";
import { intelStore } from "../../data/runtime";
import { useStratum } from "../../state/store";

const ROW = 62; // px; fixed so the list can be virtualised
const OVERSCAN = 6;

/** Select an event and frame it: a point if it has one, otherwise its country. */
export function openIntel(r: IntelRow) {
  const st = useStratum.getState();
  st.setSelectedIntel({ layerId: r.layerId, event: r.event });
  const eng = getEngine();
  const p = r.event.location.point;
  if (p && r.event.location.precision !== "country") eng?.flyToLocation(p[0], p[1]);
  else if (r.event.location.country_id) eng?.flyToEntity(r.event.location.country_id);
}

/**
 * Chronological feed (newest first) of the events in the window that pass the filters,
 * virtualised: only the rows in view are in the DOM, so a year of UCDP records stays
 * responsive. Rows open the inspector and frame the event on the globe.
 */
export function IntelFeed() {
  const active = useActiveIntelLayers();
  const { rows, inWindow } = useIntelResults();
  const selectedId = useStratum((s) => s.selectedIntel?.event.id ?? null);
  const setHovered = useStratum((s) => s.setHoveredIntel);
  const registry = useRegistry();
  const catalog = useStratum((s) => s.catalog);
  const sourceName = (layerId: string) => {
    const m = active.find((x) => x.id === layerId);
    const src = catalog?.sources.find((x) => x.id === m?.source_ids[0]);
    return src?.name ?? layerId;
  };
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 480 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ top: el.scrollTop, height: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    // New result set: back to the top (newest).
    ref.current?.scrollTo({ top: 0 });
  }, [rows.length === 0, active.length]);

  // Keep the selected row in view when selection comes from the globe.
  useEffect(() => {
    const el = ref.current;
    if (!el || !selectedId) return;
    const i = rows.findIndex((r) => r.event.id === selectedId);
    if (i < 0) return;
    const y = i * ROW;
    if (y < el.scrollTop || y + ROW > el.scrollTop + el.clientHeight) el.scrollTo({ top: Math.max(0, y - el.clientHeight / 3) });
  }, [selectedId, rows]);

  const statuses = active.map((m) => intelStore.status(m));
  const loading = statuses.some((s) => s.loading > 0);
  const failed = statuses.reduce((n, s) => n + s.failed.length, 0);
  const allOut = statuses.length > 0 && statuses.every((s) => s.outOfCoverage);

  let empty: string | null = null;
  if (!active.length) empty = "Show an event dataset above to list its records.";
  else if (allOut) empty = "No shown dataset covers this window. Step the window or choose Latest.";
  else if (!rows.length && loading) empty = "Loading…";
  else if (!rows.length && failed && !inWindow.length) empty = "The data for this window could not be loaded. Use Retry above.";
  else if (!rows.length && inWindow.length) empty = `No records match the filters (${inWindow.length.toLocaleString("en-GB")} in the window).`;
  else if (!rows.length) empty = "No records in this window.";

  const first = Math.max(0, Math.floor(view.top / ROW) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW) + OVERSCAN);
  return (
    <div className="intel-feed-wrap">
      <div className="feed-head" role="status" data-testid="intel-feed-status">
        <span className="mono">{rows.length.toLocaleString("en-GB")}</span> records
        {inWindow.length !== rows.length && <> of <span className="mono">{inWindow.length.toLocaleString("en-GB")}</span> in window</>}
        {loading && <span className="st-loading"> · loading</span>}
        {failed > 0 && <span className="st-error"> · {failed} partition{failed === 1 ? "" : "s"} unavailable</span>}
      </div>
      <div className="intel-feed" ref={ref} onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
        role="list" aria-label="Event feed" data-testid="intel-feed">
        {empty ? (
          <p className="empty">{empty}</p>
        ) : (
          <div style={{ height: rows.length * ROW, position: "relative" }}>
            {rows.slice(first, last).map((r, k) => {
              const e = r.event;
              const where = e.location.name ?? (e.location.country_id ? registry.name(e.location.country_id) : "Location unknown");
              return (
                <button key={`${r.layerId}/${e.id}`} role="listitem" className={`feed-row ${e.id === selectedId ? "on" : ""}`}
                  style={{ top: (first + k) * ROW, height: ROW }} onClick={() => openIntel(r)}
                  onPointerEnter={(ev) => { if (ev.pointerType !== "mouse") return; useStratum.getState().setPointer(null); setHovered({ kind: "event", layerId: r.layerId, event: e }); }}
                  onPointerLeave={() => setHovered(null)} data-event-id={e.id}>
                  <i className="cat-bar" style={{ background: categoryColor(e.category) }} />
                  <span className="feed-title">{e.title}</span>
                  <span className="feed-meta">
                    <span className="mono">{formatOccurred(e.occurred)}</span> · {where}
                    {e.location.precision === "country" || e.location.precision === "unknown" ? ` (${PRECISION_LABEL[e.location.precision].toLowerCase()})` : ""}
                  </span>
                  <span className="feed-meta">{EVIDENCE_LABEL[e.evidence_status]} · {sourceName(r.layerId)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
