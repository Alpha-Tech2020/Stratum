import { useStratum } from "../state/store";

/**
 * Temporal shell. Phase 1 has no time-series layers, so this shows the real temporal
 * extents of loaded layers and entity attributes. Later phases attach a time cursor
 * (shared store state) that layers and simulations subscribe to.
 */
export function Timeline() {
  const open = useStratum((s) => s.timelineOpen);
  const catalog = useStratum((s) => s.catalog);
  const observations = useStratum((s) => s.observations);
  if (!open || !catalog) return null;

  const years = new Set<number>();
  for (const list of observations.values()) {
    for (const o of list) years.add(Number(("instant" in o.time ? o.time.instant : o.time.start).slice(0, 4)));
  }
  const rows = catalog.manifests.map((m) => {
    const t = m.temporal;
    const d = t.reference_date ?? t.start;
    return { id: m.id, title: m.title, type: t.type, year: d ? Number(d.slice(0, 4)) : null, date: d, end: t.end };
  });
  const dated = [...rows.filter((r) => r.year).map((r) => r.year!), ...years];
  const min = dated.length ? Math.min(...dated) - 2 : 2000;
  const max = Math.max(dated.length ? Math.max(...dated) + 2 : 2030, new Date().getUTCFullYear());
  const pos = (y: number) => `${((y - min) / (max - min)) * 100}%`;
  const ticks: number[] = [];
  for (let y = Math.ceil(min / 5) * 5; y <= max; y += 5) ticks.push(y);
  const now = new Date().getUTCFullYear() + new Date().getUTCMonth() / 12;

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="tl-head">
        <span>Temporal extents</span>
        <span className="tl-hint">No time-series layers are loaded yet; markers show each dataset's reference date.</span>
      </div>
      <div className="tl-grid">
        <div className="tl-axis">
          {ticks.map((y) => <span key={y} className="tl-tick" style={{ left: pos(y) }}>{y}</span>)}
          <span className="tl-now" style={{ left: pos(now) }} title="Today" />
        </div>
        {rows.map((r) => (
          <div className="tl-row" key={r.id}>
            <span className="tl-label">{r.title}</span>
            <div className="tl-track">
              {r.year ? (
                <span className="tl-mark" style={{ left: pos(r.year) }} title={`${r.type}: ${r.date}`} />
              ) : (
                <span className="tl-static">static — no time dimension</span>
              )}
            </div>
          </div>
        ))}
        {years.size > 0 && (
          <div className="tl-row">
            <span className="tl-label">Country attributes</span>
            <div className="tl-track">
              {[...years].sort().map((y) => <span key={y} className="tl-mark alt" style={{ left: pos(y) }} title={`Reference year ${y}`} />)}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
