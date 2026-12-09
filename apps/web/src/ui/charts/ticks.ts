/** "Nice" axis ticks (1, 2, 2.5, 5 × 10^n steps) covering [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) {
    const d = Math.abs(min) || 1;
    min -= d / 2;
    max += d / 2;
  }
  const raw = (max - min) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.floor(min / step) * step;
  const out: number[] = [];
  for (let v = start; v <= max + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  if (out[0]! > min) out.unshift(Number((start - step).toPrecision(12)));
  if (out.at(-1)! < max) out.push(Number((out.at(-1)! + step).toPrecision(12)));
  return out;
}

/** Split a series into runs of consecutive non-null values (gaps are never bridged). */
export function segments(values: (number | null)[]): { start: number; values: number[] }[] {
  const out: { start: number; values: number[] }[] = [];
  let cur: { start: number; values: number[] } | null = null;
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      cur = null;
      return;
    }
    if (!cur) out.push((cur = { start: i, values: [] }));
    cur.values.push(v);
  });
  return out;
}
