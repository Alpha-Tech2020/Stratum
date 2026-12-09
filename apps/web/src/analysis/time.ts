/**
 * Temporal cursor helpers. Annual series are discrete: the cursor is a whole year and
 * moves between years that have observations; nothing is presented as continuous.
 */

/** Next (+1) or previous (-1) year in `years` (sorted) relative to `current`, or null at the end. */
export function stepYear(years: number[], current: number | null, dir: 1 | -1): number | null {
  if (!years.length) return null;
  if (current === null) return dir === 1 ? years[0]! : years.at(-1)!;
  if (dir === 1) return years.find((y) => y > current) ?? null;
  for (let i = years.length - 1; i >= 0; i--) if (years[i]! < current) return years[i]!;
  return null;
}

/** Clamp a year into the available range (nearest available year if not present). */
export function nearestYear(years: number[], year: number): number | null {
  if (!years.length) return null;
  let best = years[0]!;
  for (const y of years) if (Math.abs(y - year) < Math.abs(best - year)) best = y;
  return best;
}

/** Playback speeds: milliseconds each year is shown. */
export const PLAYBACK_SPEEDS = [
  { label: "0.5×", ms: 2400 },
  { label: "1×", ms: 1200 },
  { label: "2×", ms: 600 },
  { label: "4×", ms: 300 },
] as const;

/** Union of year lists, sorted and de-duplicated. */
export function unionYears(...lists: number[][]): number[] {
  return [...new Set(lists.flat())].sort((a, b) => a - b);
}

/** Calendar-year window for an event filter, as ISO bounds [start, end). */
export function yearWindow(from: number, to: number): [string, string] {
  return [`${String(from).padStart(4, "0")}-01-01T00:00:00Z`, `${String(to + 1).padStart(4, "0")}-01-01T00:00:00Z`];
}
