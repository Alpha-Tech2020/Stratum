import { PLAYBACK_SPEEDS, stepYear } from "../analysis/time";
import { useSeries } from "../data/runtime";
import { INDICATOR_LAYER, useStratum } from "../state/store";
import { useTemporalSources } from "./temporal";
import { IconNext, IconPause, IconPlay, IconPrev } from "./icons";

/**
 * Time cursor: one shared year for the globe, legend, inspector and comparison. Steps
 * move between years that have observations; playback advances one whole year at a
 * time. Annual observations are discrete, so nothing is shown between years.
 */
export function Timeline() {
  const open = useStratum((s) => s.timelineOpen);
  const catalog = useStratum((s) => s.catalog);
  const time = useStratum((s) => s.time);
  const setYear = useStratum((s) => s.setYear);
  const setPlaying = useStratum((s) => s.setPlaying);
  const setSpeed = useStratum((s) => s.setSpeed);
  const indicator = useStratum((s) => (s.layers[INDICATOR_LAYER]?.visible ? s.indicator : null));
  const { series } = useSeries(indicator);
  const { sources, years } = useTemporalSources();
  if (!open || !catalog) return null;

  const year = time.year;
  const min = years[0];
  const max = years.at(-1);
  const prev = stepYear(years, year, -1);
  const next = stepYear(years, year, 1);
  const span = min !== undefined && max !== undefined ? Math.max(1, max - min) : 1;
  const pos = (y: number) => `${((y - (min ?? 0)) / span) * 100}%`;
  const maxCov = series ? Math.max(1, ...series.years.map((y) => series.coverage(y))) : 1;
  const others = catalog.manifests.filter((m) => !sources.some((s) => s.id === m.id) && m.id !== INDICATOR_LAYER);

  return (
    <section className="timeline" aria-label="Timeline" data-testid="timeline">
      <div className="tl-head">
        <span>Annual time</span>
        {years.length ? (
          <>
            <div className="tl-controls">
              <button onClick={() => prev !== null && setYear(prev)} disabled={prev === null} aria-label="Previous observation year"><IconPrev /> Prev</button>
              <span className="tl-year mono" data-testid="timeline-year">{year ?? "—"}</span>
              <button onClick={() => next !== null && setYear(next)} disabled={next === null} aria-label="Next observation year">Next <IconNext /></button>
              <button className={time.playing ? "on" : ""} onClick={() => {
                if (!time.playing && next === null && min !== undefined) setYear(min);
                setPlaying(!time.playing);
              }} aria-pressed={time.playing} data-testid="play">
                {time.playing ? <><IconPause /> Pause</> : <><IconPlay /> Play</>}
              </button>
              <select value={time.speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed">
                {PLAYBACK_SPEEDS.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
              </select>
            </div>
            <span className="tl-hint">Annual observations: each step is one calendar year, not a continuous measurement. Event datasets use their own window (Intelligence panel), not this year.</span>
          </>
        ) : (
          <span className="tl-hint">Select an indicator or a cached event layer (Analysis panel) to use the time cursor.</span>
        )}
      </div>
      {years.length > 0 && min !== undefined && max !== undefined && (
        <div className="tl-grid">
          <div className="tl-axis">
            <input
              type="range" className="tl-scrub" min={min} max={max} step={1} value={year ?? max}
              onChange={(e) => {
                setPlaying(false);
                setYear(Number(e.target.value));
              }}
              aria-label="Observation year"
            />
          </div>
          {sources.map((s) => (
            <div className="tl-row" key={s.id}>
              <span className="tl-label" title={s.label}>{s.label}</span>
              <div className="tl-track">
                {s.kind === "observations" && series && s.id === series.variable.id
                  ? series.years.map((y) => {
                    const c = series.coverage(y);
                    return c ? (
                      <span key={y} className={`tl-bar ${y === year ? "cur" : ""}`} style={{ left: pos(y), height: `${Math.max(12, (c / maxCov) * 100)}%` }} title={`${y}: ${c} countries`} />
                    ) : null;
                  })
                  : <span className="tl-span" style={{ left: pos(s.years[0]!), width: `calc(${pos(s.years.at(-1)!)} - ${pos(s.years[0]!)})` }} title={`${s.years[0]}–${s.years.at(-1)}`} />}
                {year !== null && <span className="tl-cursor" style={{ left: pos(year) }} />}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="tl-others">
        {others.map((m) => (
          <span key={m.id}>
            {m.title}: {m.temporal.type === "rolling" ? `rolling ${m.temporal.window?.replace("P", "").replace("D", " days")} (live, not on the timeline)` : m.temporal.type === "snapshot" ? `snapshot ${m.temporal.reference_date}` : m.temporal.type === "static" ? "no time dimension" : `${m.temporal.start} – ${m.temporal.end ?? "present"} (not shown)`}
          </span>
        ))}
      </div>
    </section>
  );
}
