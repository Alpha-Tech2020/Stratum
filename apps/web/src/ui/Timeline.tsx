import { useLayoutEffect, useRef, useState } from "react";
import { PLAYBACK_SPEEDS, nearestYear, stepYear } from "../analysis/time";
import { useSeries } from "../data/runtime";
import { lastDay, RESOLUTIONS, stepWindow, utc, windowAt, windowLabel, type Resolution, type TimeWindow } from "../intel/time";
import { coverageOf, useActiveIntelLayers } from "../intel/useIntelEngine";
import { INDICATOR_LAYER, useStratum } from "../state/store";
import { useTemporalSources } from "./temporal";
import { IconLatest, IconNext, IconPause, IconPlay, IconPrev } from "./icons";

const RES_LABEL: Record<Resolution, string> = { day: "Day", week: "Week", month: "Month", year: "Year" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86_400_000;

type Mode = "annual" | "events";

/**
 * The timeline: one floating control for whichever time the open work uses (ADR-031,
 * ADR-039). Two clocks exist and are never linked:
 * - annual: the indicator/year cursor (`time.year`), stepping between years that have
 *   observations; nothing is drawn between them;
 * - events: the intelligence window (`intelTime`, UTC) at day, week, month or year.
 * The Intelligence workspace shows the event window; elsewhere the annual cursor. When
 * both have data a switch makes the choice explicit. "Latest" is the newest bundled data,
 * never "now". With nothing dated on screen the timeline is hidden and the map controls and
 * legends drop to the bottom edge.
 */
export function Timeline() {
  const workspace = useStratum((s) => s.workspace);
  const catalog = useStratum((s) => s.catalog);
  const { years } = useTemporalSources();
  const active = useActiveIntelLayers();
  const window = useStratum((s) => s.intelTime.window);
  const cov = coverageOf(active);
  const hasEvents = !!cov && !!window;
  const hasYears = years.length > 0;
  const [choice, setChoice] = useState<Mode | null>(null);
  const auto: Mode | null = workspace === "intel" ? (hasEvents ? "events" : hasYears ? "annual" : null) : hasYears ? "annual" : hasEvents ? "events" : null;
  const mode: Mode | null = choice === "events" && hasEvents ? "events" : choice === "annual" && hasYears ? "annual" : auto;
  if (!catalog) return null;

  return (
    // Nothing dated on screen: the timeline is not drawn at all (no placeholder); it
    // reveals itself when an indicator or an event layer gives it something to show.
    <section className="timeline glass" aria-label="Timeline" data-testid="timeline" data-mode={mode ?? "none"} hidden={!mode}>
      {mode === "annual" && <AnnualTimeline years={years} />}
      {mode === "events" && <EventTimeline cov={cov!} window={window!} />}
      {hasEvents && hasYears && (
        <div className="tl-mode seg mini" role="group" aria-label="Timeline shows">
          <button className={mode === "events" ? "on" : ""} aria-pressed={mode === "events"} onClick={() => setChoice("events")}>Events</button>
          <button className={mode === "annual" ? "on" : ""} aria-pressed={mode === "annual"} onClick={() => setChoice("annual")}>Annual</button>
        </div>
      )}
    </section>
  );
}

function PlayButton({ playing, onToggle, disabled }: { playing: boolean; onToggle(): void; disabled?: boolean }) {
  return (
    <button className={`tl-play ${playing ? "on" : ""}`} onClick={onToggle} aria-pressed={playing} aria-label={playing ? "Pause" : "Play"} disabled={disabled} data-testid="play">
      {playing ? <IconPause /> : <IconPlay />}
    </button>
  );
}

function SpeedButton({ speed, onSpeed }: { speed: number; onSpeed(i: number): void }) {
  return (
    <button className="tl-speed mono" onClick={() => onSpeed((speed + 1) % PLAYBACK_SPEEDS.length)} aria-label={`Playback speed ${PLAYBACK_SPEEDS[speed]!.label}`} title="Playback speed">
      {PLAYBACK_SPEEDS[speed]!.label}
    </button>
  );
}

/** Annual cursor: ticks only at years with observations (or covered by a shown event period). */
/** Width of the tick axis in pixels, so tick labels can be thinned to what fits. */
function useAxisWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Indices of labels to draw: at least `gap` px apart and clear of the handle capsule. */
function visibleLabels(pcts: number[], width: number, handlePct: number, gap = 76, clear = 46): Set<number> {
  const keep = new Set<number>();
  if (!width) return keep;
  let last = -Infinity;
  pcts.forEach((p, i) => {
    const x = (p / 100) * width;
    if (x - last < gap) return;
    if (Math.abs(x - (handlePct / 100) * width) < clear) return;
    keep.add(i);
    last = x;
  });
  return keep;
}

function AnnualTimeline({ years }: { years: number[] }) {
  const time = useStratum((s) => s.time);
  const setYear = useStratum((s) => s.setYear);
  const setPlaying = useStratum((s) => s.setPlaying);
  const setSpeed = useStratum((s) => s.setSpeed);
  const indicator = useStratum((s) => (s.layers[INDICATOR_LAYER]?.visible ? s.indicator : null));
  const { series } = useSeries(indicator);
  const min = years[0]!;
  const max = years.at(-1)!;
  const year = time.year ?? max;
  const prev = stepYear(years, time.year, -1);
  const next = stepYear(years, time.year, 1);
  const span = Math.max(1, max - min);
  const pct = (y: number) => ((y - min) / span) * 100;
  const every = span > 40 ? 10 : span > 16 ? 5 : span > 6 ? 2 : 1;
  const maxCov = series ? Math.max(1, ...series.years.map((y) => series.coverage(y))) : 1;
  const what = series ? series.variable.short_label : "Event periods";
  const [axisRef, axisW] = useAxisWidth();
  const labelled = years.map((y, i) => (y % every === 0 ? i : -1)).filter((i) => i >= 0);
  const shownA = visibleLabels(labelled.map((i) => pct(years[i]!)), axisW, pct(year));
  const showYear = new Set(labelled.filter((_, k) => shownA.has(k)).map((i) => years[i]));
  return (
    <>
      <PlayButton
        playing={time.playing}
        onToggle={() => {
          if (!time.playing && next === null) setYear(min);
          setPlaying(!time.playing);
        }}
      />
      {/* annual data has one resolution: shown as a label, not a control */}
      <div className="seg tl-res" title="Annual observations: one step is one calendar year">
        <span className="seg-static on">Year</span>
      </div>
      <div className="tl-main">
        <div className="tl-caption"><span>Annual</span> · {what}</div>
        <div className="tl-row">
          <button className="tl-step" onClick={() => prev !== null && setYear(prev)} disabled={prev === null} aria-label="Previous observation year"><IconPrev /></button>
          <div className="tl-axis" ref={axisRef}>
            <div className="tl-ticks" aria-hidden>
              {years.map((y) => {
                const c = series?.coverage(y);
                return (
                  <span key={y} className={`tl-tick ${y % every === 0 ? "major" : ""} ${y === year ? "cur" : ""}`} style={{ left: `${pct(y)}%`, height: series ? `${4 + Math.round(((c ?? 0) / maxCov) * 8)}px` : undefined }}>
                    {showYear.has(y) && <i className="mono">{y}</i>}
                  </span>
                );
              })}
            </div>
            <div className="tl-handle" style={{ left: `${pct(year)}%` }} aria-hidden>
              <span className="tl-knob" />
              <span className="tl-capsule mono" data-testid="timeline-year">{time.year ?? "—"}</span>
            </div>
            <input
              type="range" className="tl-scrub" min={min} max={max} step={1} value={year}
              onChange={(e) => {
                setPlaying(false);
                const y = nearestYear(years, Number(e.target.value));
                if (y !== null) setYear(y);
              }}
              aria-label="Observation year" aria-valuetext={String(year)}
            />
          </div>
          <button className="tl-step" onClick={() => next !== null && setYear(next)} disabled={next === null} aria-label="Next observation year"><IconNext /></button>
        </div>
      </div>
      <SpeedButton speed={time.speed} onSpeed={setSpeed} />
      <button className={`tl-latest glass-btn ${time.year === max ? "on" : ""}`} onClick={() => { setPlaying(false); setYear(max); }} aria-label="Latest" title={`Most recent year with data: ${max}`}>
        <IconLatest /> <span>Latest</span> <span className="tl-latest-date mono">{max}</span>
      </button>
    </>
  );
}

/** Ticks for the event axis: months (or years over long spans), labelled sparsely. */
function eventTicks(from: number, to: number): { t: number; label: string | null; major: boolean }[] {
  const out: { t: number; label: string | null; major: boolean }[] = [];
  const months = (to - from) / (30 * DAY);
  const d0 = new Date(from);
  if (months > 48) {
    for (let y = d0.getUTCFullYear() + (d0.getUTCMonth() || d0.getUTCDate() > 1 ? 1 : 0); Date.UTC(y, 0, 1) < to; y++) {
      out.push({ t: Date.UTC(y, 0, 1), label: String(y), major: true });
    }
    return out;
  }
  const labelEvery = months > 24 ? 6 : months > 12 ? 3 : months > 6 ? 2 : 1;
  let m = d0.getUTCMonth() + (d0.getUTCDate() > 1 ? 1 : 0);
  let y = d0.getUTCFullYear();
  for (let t = Date.UTC(y, m, 1); t < to; t = Date.UTC(y, ++m, 1)) {
    const d = new Date(t);
    const show = d.getUTCMonth() % labelEvery === 0;
    out.push({ t, label: show ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : null, major: show });
    if (m > 11) { y += Math.floor(m / 12); m %= 12; }
  }
  // short spans (days): label the ends instead
  if (!out.length) out.push({ t: from, label: new Date(from).toISOString().slice(0, 10), major: true });
  return out;
}

/** Event window: resolution, scrubbing by day, previous/next window, Latest (newest bundled data). */
function EventTimeline({ cov, window }: { cov: TimeWindow; window: TimeWindow }) {
  const t = useStratum((s) => s.intelTime);
  const setWindow = useStratum((s) => s.setIntelWindow);
  const setPlaying = useStratum((s) => s.setIntelPlaying);
  const setSpeed = useStratum((s) => s.setIntelSpeed);
  const from = utc(cov.from);
  const to = utc(cov.to);
  const span = Math.max(DAY, to - from);
  const at = utc(window.from);
  const mid = Math.min(to, (utc(window.from) + utc(window.to)) / 2);
  const pct = (ms: number) => Math.min(100, Math.max(0, ((ms - from) / span) * 100));
  const prev = stepWindow(window, t.resolution, -1);
  const next = stepWindow(window, t.resolution, 1);
  const canPrev = utc(prev.to) > from;
  const canNext = utc(next.from) < to;
  const ticks = eventTicks(from, to);
  const [axisRef, axisW] = useAxisWidth();
  const lab = ticks.map((k, i) => (k.label ? i : -1)).filter((i) => i >= 0);
  const shownE = visibleLabels(lab.map((i) => pct(ticks[i]!.t)), axisW, pct(mid));
  const showTick = new Set(lab.filter((_, k) => shownE.has(k)));
  return (
    <>
      <PlayButton playing={t.playing} onToggle={() => setPlaying(!t.playing)} disabled={!canNext && !t.playing} />
      <div className="seg tl-res" role="group" aria-label="Window resolution">
        {RESOLUTIONS.map((r) => (
          <button key={r} className={t.resolution === r ? "on" : ""} aria-pressed={t.resolution === r}
            onClick={() => setWindow(windowAt(at, r), { resolution: r, followLatest: t.followLatest })}>
            {RES_LABEL[r]}
          </button>
        ))}
      </div>
      <div className="tl-main">
        <div className="tl-caption"><span>Event window</span> · UTC · data {cov.from} – {lastDay(cov)}</div>
        <div className="tl-row">
          <button className="tl-step" onClick={() => setWindow(prev)} disabled={!canPrev} aria-label="Previous window"><IconPrev /></button>
          <div className="tl-axis" ref={axisRef}>
            <div className="tl-ticks" aria-hidden>
              {ticks.map((k, i) => (
                <span key={k.t} className={`tl-tick ${k.major ? "major" : ""}`} style={{ left: `${pct(k.t)}%` }}>
                  {k.label && showTick.has(i) && <i className="mono">{k.label}</i>}
                </span>
              ))}
            </div>
            <div className="tl-span" style={{ left: `${pct(at)}%`, width: `${Math.max(0.6, pct(utc(window.to)) - pct(at))}%` }} aria-hidden />
            <div className="tl-handle" style={{ left: `${pct(mid)}%` }} aria-hidden>
              <span className="tl-knob" />
              <span className="tl-capsule mono" data-testid="intel-window-label">{windowLabel(window, t.resolution)}</span>
            </div>
            <input
              type="range" className="tl-scrub" min={from} max={to - 1} step={DAY} value={Math.min(at, to - 1)}
              onChange={(e) => {
                setPlaying(false);
                setWindow(windowAt(Number(e.target.value), t.resolution));
              }}
              aria-label="Event window" aria-valuetext={windowLabel(window, t.resolution)}
            />
          </div>
          <button className="tl-step" onClick={() => setWindow(next)} disabled={!canNext} aria-label="Next window"><IconNext /></button>
        </div>
      </div>
      <SpeedButton speed={t.speed} onSpeed={setSpeed} />
      <div className="tl-latest-wrap">
        <button className={`tl-latest glass-btn ${t.followLatest ? "on" : ""}`} aria-pressed={t.followLatest} onClick={() => setWindow(null, { followLatest: true })}
          aria-label="Latest" title="Follow the newest data in the bundled snapshots (not live)">
          <IconLatest /> <span>Latest</span> <span className="tl-latest-date mono">{lastDay(cov)}</span>
        </button>
        {t.followLatest && <span className="tl-note" data-testid="latest-note">Newest bundled data · not a live feed</span>}
      </div>
    </>
  );
}
