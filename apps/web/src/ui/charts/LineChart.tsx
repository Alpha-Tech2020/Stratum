import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { niceTicks, segments } from "./ticks";

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  values: (number | null)[];
}

interface Props {
  years: number[];
  series: ChartSeries[];
  format(v: number): string;
  /** Shared temporal cursor. */
  cursorYear?: number | null;
  /** Tapping or clicking the chart moves the shared cursor to that year. */
  onYear?(year: number): void;
  height?: number;
  /** Draw a reference line (e.g. 0 for growth, 100 for an index). */
  reference?: number;
  title: string;
  compact?: boolean;
}

const PAD = { l: 56, r: 14, t: 8, b: 18 };

/**
 * Multi-series annual line chart (SVG). Lines break at missing years; an observation
 * with no neighbour is drawn as a point. Pointer or touch over the plot shows the values
 * of the nearest year; releasing (or a click/tap) moves the shared time cursor there.
 */
export function LineChart({ years, series, format, cursorYear, onYear, height = 150, reference, title, compact }: Props) {
  const clip = useId();
  const svg = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  // Draw at the container's real pixel width, so text and strokes keep their size on
  // wide sheets (compact layout) instead of scaling with a fixed viewBox.
  const [W, setW] = useState(320);
  const all = useMemo(() => series.flatMap((s) => s.values.filter((v): v is number => v !== null)), [series]);
  const drawn = years.length > 0 && all.length > 0;
  // Measure before the first paint (no frame drawn at the default width and scaled up),
  // then follow container resizes.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const w0 = Math.round(el.getBoundingClientRect().width);
    if (w0 > 0) setW(w0);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e!.contentRect.width);
      if (w > 0) setW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawn]);
  const H = height;
  const pad = compact ? { l: 4, r: 4, t: 4, b: 4 } : PAD;
  if (!years.length) return null;
  if (!all.length) return <div className="chart-empty">No observations to chart.</div>;
  const step = W < 260 ? 10 : 5;
  let lo = Math.min(...all, ...(reference !== undefined ? [reference] : []));
  let hi = Math.max(...all, ...(reference !== undefined ? [reference] : []));
  const ticks = compact ? [] : niceTicks(lo, hi, 4);
  if (ticks.length) {
    lo = ticks[0]!;
    hi = ticks.at(-1)!;
  } else if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const x = (i: number) => pad.l + (i / Math.max(1, years.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const yearTicks = years.filter((yr) => yr % step === 0);
  const cursorIdx = cursorYear != null ? years.indexOf(cursorYear) : -1;

  const idxFromEvent = (clientX: number) => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return null;
    const px = ((clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (years.length - 1));
    return Math.min(years.length - 1, Math.max(0, i));
  };
  const hi2 = hover ?? null;

  return (
    <figure className={`chart ${compact ? "compact" : ""}`} ref={box}>
      <svg
        ref={svg}
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={title}
        onPointerMove={(e) => !compact && setHover(idxFromEvent(e.clientX))}
        onPointerDown={(e) => {
          if (compact) return;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          setHover(idxFromEvent(e.clientX));
        }}
        onPointerUp={(e) => {
          const i = idxFromEvent(e.clientX);
          if (i !== null && onYear) onYear(years[i]!);
          if (e.pointerType !== "mouse") setHover(null);
        }}
        onPointerLeave={() => setHover(null)}
        style={{ touchAction: compact ? "auto" : "pan-y" }}
      >
        <defs>
          <clipPath id={clip}><rect x={pad.l} y={0} width={W - pad.l - pad.r} height={H} /></clipPath>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 4} y={y(t) + 3} className="tick" textAnchor="end">{format(t)}</text>
          </g>
        ))}
        {!compact && yearTicks.map((yr) => (
          <text key={yr} x={x(years.indexOf(yr))} y={H - 4} className="tick" textAnchor="middle">{yr}</text>
        ))}
        {reference !== undefined && <line x1={pad.l} x2={W - pad.r} y1={y(reference)} y2={y(reference)} className="ref" />}
        {cursorIdx >= 0 && <line x1={x(cursorIdx)} x2={x(cursorIdx)} y1={pad.t} y2={H - pad.b} className="cursor" />}
        <g clipPath={`url(#${clip})`}>
          {series.map((s) =>
            segments(s.values).map((seg) =>
              seg.values.length === 1 ? (
                <circle key={`${s.id}-${seg.start}`} cx={x(seg.start)} cy={y(seg.values[0]!)} r={2.5} fill={s.color} />
              ) : (
                <polyline
                  key={`${s.id}-${seg.start}`}
                  points={seg.values.map((v, k) => `${x(seg.start + k).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}
                  fill="none" stroke={s.color} strokeWidth={compact ? 1.5 : 2} strokeLinejoin="round" strokeLinecap="round"
                />
              ),
            ),
          )}
          {series.map((s) => cursorIdx >= 0 && s.values[cursorIdx] != null && (
            <circle key={`c-${s.id}`} cx={x(cursorIdx)} cy={y(s.values[cursorIdx]!)} r={3.5} fill={s.color} stroke="#05070a" strokeWidth={1.5} />
          ))}
        </g>
        {hi2 !== null && <line x1={x(hi2)} x2={x(hi2)} y1={pad.t} y2={H - pad.b} className="hover" />}
      </svg>
      {hi2 !== null && (
        <div className="chart-readout" data-testid="chart-readout">
          <span className="mono">{years[hi2]}</span>
          {series.map((s) => (
            <span key={s.id}>
              <i style={{ background: s.color }} />
              {series.length > 1 ? `${s.label} ` : ""}
              <b className="mono">{s.values[hi2] != null ? format(s.values[hi2]!) : "no observation"}</b>
            </span>
          ))}
        </div>
      )}
    </figure>
  );
}
