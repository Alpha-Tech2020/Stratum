import { useLayoutEffect, useRef, useState } from "react";
import { SERIES_LINE } from "../../analysis/scale";
import { niceTicks } from "./ticks";

export interface ScatterPoint {
  id: string;
  label: string;
  x: number;
  y: number;
}

export interface Axis {
  label: string;
  log: boolean;
  format(v: number): string;
}

const PAD = { l: 58, r: 12, t: 10, b: 36 };
const t = (v: number, log: boolean) => (log ? Math.log10(v) : v);
const inv = (v: number, log: boolean) => (log ? 10 ** v : v);

/** Axis range and ticks in plot units (log10 on a logarithmic axis). */
export function axisTicks(values: number[], log: boolean): { lo: number; hi: number; ticks: number[] } {
  if (!log) {
    const ticks = niceTicks(Math.min(...values), Math.max(...values), 4);
    return { lo: ticks[0]!, hi: ticks.at(-1)!, ticks };
  }
  const v = values.map(Math.log10);
  const pad = (Math.max(...v) - Math.min(...v)) * 0.04 || 0.5;
  const lo = Math.min(...v) - pad;
  const hi = Math.max(...v) + pad;
  const inRange = (m: number[]) => {
    const out: number[] = [];
    for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) for (const k of m) out.push(e + Math.log10(k));
    return out.filter((x) => x >= lo && x <= hi);
  };
  const decades = inRange([1]);
  return { lo, hi, ticks: decades.length >= 3 ? decades : inRange([1, 2, 5]) };
}

/**
 * Scatter plot of same-year pairs, one mark per country. The fitted line is drawn only
 * across the observed range of x (no extrapolation). Pointer or touch names the nearest
 * point; a click or tap selects that country on the globe. The exact numbers are in the
 * table beside it.
 */
export function ScatterPlot({ points, x, y, line, selectedId, marked, onSelect, title, height = 290 }: {
  points: ScatterPoint[];
  x: Axis;
  y: Axis;
  /** Regression in plot units (log10 where the axis is logarithmic). */
  line?: { slope: number; intercept: number };
  selectedId?: string | null;
  /** Points to name directly (e.g. the largest residuals). */
  marked?: ReadonlySet<string>;
  onSelect?(id: string): void;
  title: string;
  height?: number;
}) {
  const box = useRef<HTMLElement>(null);
  const [W, setW] = useState(380);
  const [hover, setHover] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setW(w);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (!points.length) return <div className="chart-empty">No complete pairs to plot.</div>;
  const H = height;
  const ax = axisTicks(points.map((p) => p.x), x.log);
  const ay = axisTicks(points.map((p) => p.y), y.log);
  const px = (v: number) => PAD.l + ((v - ax.lo) / (ax.hi - ax.lo)) * (W - PAD.l - PAD.r);
  const py = (v: number) => PAD.t + (1 - (v - ay.lo) / (ay.hi - ay.lo)) * (H - PAD.t - PAD.b);
  const placed = points.map((p) => ({ ...p, cx: px(t(p.x, x.log)), cy: py(t(p.y, y.log)) }));
  const nearest = (e: React.PointerEvent<SVGSVGElement>): string | null => {
    const r = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    let best: string | null = null;
    let d = e.pointerType === "mouse" ? 22 : 34;
    for (const p of placed) {
      const k = Math.hypot(p.cx - mx, p.cy - my);
      if (k < d) {
        d = k;
        best = p.id;
      }
    }
    return best;
  };
  const focus = placed.find((p) => p.id === (hover ?? selectedId));
  const xs = points.map((p) => t(p.x, x.log));
  const ends = line && [Math.min(...xs), Math.max(...xs)].map((v) => [px(v), py(line.intercept + line.slope * v)] as const);
  const named = placed.filter((p) => p.id === selectedId || marked?.has(p.id));
  // Names are skipped, not overlapped, when they would collide.
  const shown: typeof named = [];
  for (const p of named) if (!shown.some((q) => Math.abs(q.cy - p.cy) < 12 && Math.abs(q.cx - p.cx) < 90)) shown.push(p);
  return (
    <figure className="chart scatter" ref={box}>
      <div className="chart-readout" data-testid="scatter-readout">
        {focus ? (
          <>
            <b>{focus.label}</b>
            <span className="mono">{x.format(focus.x)}</span>
            <span className="mono">{y.format(focus.y)}</span>
          </>
        ) : <span>Point at a country for its values; select it to open its profile.</span>}
      </div>
      <svg
        width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} style={{ touchAction: "pan-y", cursor: hover ? "pointer" : undefined }}
        onPointerMove={(e) => setHover(nearest(e))}
        onPointerLeave={() => setHover(null)}
        onPointerUp={(e) => {
          const id = nearest(e);
          if (id) onSelect?.(id);
        }}
      >
        {ay.ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={py(v)} y2={py(v)} className="grid" />
            <text x={PAD.l - 5} y={py(v) + 3} className="tick" textAnchor="end">{y.format(inv(v, y.log))}</text>
          </g>
        ))}
        {ax.ticks.map((v) => (
          <text key={v} x={px(v)} y={H - 20} className="tick" textAnchor="middle">{x.format(inv(v, x.log))}</text>
        ))}
        <text x={PAD.l + (W - PAD.l - PAD.r) / 2} y={H - 5} className="axis-label" textAnchor="middle">{x.label}{x.log ? " (log)" : ""}</text>
        <clipPath id="scatter-plot"><rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} /></clipPath>
        {placed.map((p) => <circle key={p.id} cx={p.cx} cy={p.cy} r={4} fill={SERIES_LINE} className="dot" />)}
        {ends && <line x1={ends[0]![0]} y1={ends[0]![1]} x2={ends[1]![0]} y2={ends[1]![1]} className="fit" clipPath="url(#scatter-plot)" />}
        {focus && <circle cx={focus.cx} cy={focus.cy} r={6} fill={SERIES_LINE} className="dot-focus" />}
        {shown.map((p) => {
          const right = p.cx < W - 110;
          return <text key={p.id} x={p.cx + (right ? 8 : -8)} y={p.cy + 3} textAnchor={right ? "start" : "end"} className="dot-label">{p.label}</text>;
        })}
      </svg>
      <figcaption className="axis-label">Vertical: {y.label}{y.log ? " (log)" : ""}</figcaption>
    </figure>
  );
}
