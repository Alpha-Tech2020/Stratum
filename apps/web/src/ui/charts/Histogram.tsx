import { useState } from "react";
import { SERIES_LINE } from "../../analysis/scale";
import type { Bin } from "../../analysis/statistics";

/** Distribution of one variable: equal-width bins, count on the vertical axis from zero. */
export function Histogram({ bins, format, title }: { bins: Bin[]; format(v: number): string; title: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!bins.length) return null;
  const W = 300;
  const H = 74;
  const top = Math.max(...bins.map((b) => b.count));
  const w = W / bins.length;
  const b = hover !== null ? bins[hover] : undefined;
  return (
    <figure className="chart hist">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} onPointerLeave={() => setHover(null)}>
        {bins.map((x, i) => {
          const h = (x.count / top) * (H - 2);
          return (
            <g key={i} onPointerMove={() => setHover(i)}>
              <rect x={i * w} y={0} width={w} height={H} fill="transparent" />
              <rect x={i * w + 1} y={H - h} width={w - 2} height={h} fill={SERIES_LINE} opacity={hover === null || hover === i ? 0.9 : 0.5} />
            </g>
          );
        })}
      </svg>
      <div className="hist-axis mono">
        <span>{format(bins[0]!.from)}</span>
        <span>{b ? `${format(b.from)} to ${format(b.to)}: ${b.count}` : `tallest bin: ${top}`}</span>
        <span>{format(bins.at(-1)!.to)}</span>
      </div>
    </figure>
  );
}
