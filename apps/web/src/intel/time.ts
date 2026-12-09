import type { TemporalExtent, TimePrecision, TimeRef } from "../data/types";

/**
 * Temporal engine for dated records (events, monthly counts), separate from the annual
 * indicator cursor (`time.year`, analysis/time.ts), so moving through event dates never
 * changes which indicator year is shown, and vice versa.
 *
 * Everything is UTC. Intervals are half-open [start, end) in epoch milliseconds. A date
 * with day precision covers the whole UTC day; month and year precision cover the whole
 * month or year; week precision covers seven days. Nothing is interpolated: a record whose
 * date is only known to the month overlaps every window inside that month, and the UI
 * says so instead of placing it on a day.
 */
export type Resolution = "day" | "week" | "month" | "year";
export const RESOLUTIONS: Resolution[] = ["day", "week", "month", "year"];

/** A UTC window [from, to): ISO dates (YYYY-MM-DD) at midnight UTC; `to` is exclusive. */
export interface TimeWindow {
  from: string;
  to: string;
}

export interface Interval {
  start: number;
  end: number;
}

const DAY = 86_400_000;

/** Parse a date or date-time as UTC (a bare date is midnight UTC). NaN if invalid. */
export function utc(s: string): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(`${s}T00:00:00Z`);
  if (/^\d{4}-\d{2}$/.test(s)) return Date.parse(`${s}-01T00:00:00Z`);
  if (/^\d{4}$/.test(s)) return Date.parse(`${s}-01-01T00:00:00Z`);
  // Date-times without an offset are UTC by convention in STRATUM data.
  return Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`);
}

export function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
}

/** End (exclusive) of the period of `precision` that starts at or contains `ms`. */
function periodEnd(ms: number, precision: TimePrecision | undefined, hasTime: boolean): number {
  const d = new Date(ms);
  switch (precision) {
    case "year": return Date.UTC(d.getUTCFullYear() + 1, 0, 1);
    case "month": return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    case "week": return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 7);
    case "second": return ms + 1000;
    case "day": return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
    default: return hasTime ? ms + 1 : Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  }
}

/** Start of the period of `precision` containing `ms` (a month-precision instant may be written as its 1st). */
function periodStart(ms: number, precision: TimePrecision | undefined): number {
  const d = new Date(ms);
  if (precision === "year") return Date.UTC(d.getUTCFullYear(), 0, 1);
  if (precision === "month") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return ms;
}

/** The interval a TimeRef covers, honouring its precision. Null if unparseable. */
export function intervalOf(t: TimeRef): Interval | null {
  if ("instant" in t) {
    const ms = utc(t.instant);
    if (Number.isNaN(ms)) return null;
    const start = periodStart(ms, t.precision);
    return { start, end: periodEnd(start, t.precision, t.instant.length > 10) };
  }
  const a = utc(t.start);
  const b = utc(t.end);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  // A range's end date is inclusive (a whole day) unless it carries a time of day.
  const end = t.end.length > 10 ? b + 1 : b + DAY;
  return { start: periodStart(a, t.precision), end: Math.max(end, a + 1) };
}

export function windowInterval(w: TimeWindow): Interval {
  return { start: utc(w.from), end: utc(w.to) };
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/** True if the interval lies wholly inside the window (precise enough to place in it). */
export function within(a: Interval, w: Interval): boolean {
  return a.start >= w.start && a.end <= w.end;
}

/** The window of `res` containing `ms` (ISO weeks start on Monday). */
export function windowAt(ms: number, res: Resolution): TimeWindow {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  let start: number;
  let end: number;
  if (res === "year") {
    start = Date.UTC(y, 0, 1);
    end = Date.UTC(y + 1, 0, 1);
  } else if (res === "month") {
    start = Date.UTC(y, m, 1);
    end = addMonths(start, 1);
  } else if (res === "week") {
    const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
    start = Date.UTC(y, m, d.getUTCDate() - dow);
    end = start + 7 * DAY;
  } else {
    start = Date.UTC(y, m, d.getUTCDate());
    end = start + DAY;
  }
  return { from: isoDate(start), to: isoDate(end) };
}

/** The adjacent window of the same resolution. */
export function stepWindow(w: TimeWindow, res: Resolution, dir: 1 | -1): TimeWindow {
  const start = utc(w.from);
  const anchor =
    res === "year" ? Date.UTC(new Date(start).getUTCFullYear() + dir, 0, 1)
      : res === "month" ? addMonths(start, dir)
        : res === "week" ? start + dir * 7 * DAY
          : start + dir * DAY;
  return windowAt(anchor, res);
}

/** Whole period a manifest's temporal extent covers, as a window (null for static/rolling layers). */
export function extentWindow(t: TemporalExtent): TimeWindow | null {
  if ((t.type === "period" || t.type === "series") && t.start) {
    const end = t.end ?? t.start;
    return { from: t.start.slice(0, 10), to: isoDate(utc(end.slice(0, 10)) + DAY) };
  }
  return null;
}

/** Smallest window covering all of `ws`. */
export function unionWindow(ws: (TimeWindow | null)[]): TimeWindow | null {
  const xs = ws.filter((w): w is TimeWindow => !!w);
  if (!xs.length) return null;
  return { from: xs.map((w) => w.from).sort()[0]!, to: xs.map((w) => w.to).sort().at(-1)! };
}

/** The latest window of `res` that overlaps `extent` (the "latest" mode). */
export function latestWindow(extent: TimeWindow, res: Resolution): TimeWindow {
  return windowAt(utc(extent.to) - 1, res);
}

/** Last inclusive day of a window, for display. */
export function lastDay(w: TimeWindow): string {
  return isoDate(utc(w.to) - DAY);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Human label of a window at its resolution, always marked UTC by the caller. */
export function windowLabel(w: TimeWindow, res: Resolution): string {
  const d = new Date(utc(w.from));
  const y = d.getUTCFullYear();
  if (res === "year") return String(y);
  if (res === "month") return `${MONTHS[d.getUTCMonth()]} ${y}`;
  if (res === "day") return w.from;
  return `${w.from} – ${lastDay(w)}`;
}

/** Consecutive windows of `res` covering `range` (for histograms). Capped to avoid runaway loops. */
export function bucketsOf(range: TimeWindow, res: Resolution, max = 600): TimeWindow[] {
  const out: TimeWindow[] = [];
  let w = windowAt(utc(range.from), res);
  const end = utc(range.to);
  while (utc(w.from) < end && out.length < max) {
    out.push(w);
    w = stepWindow(w, res, 1);
  }
  return out;
}

/** Precision of a TimeRef, for "known to the month" style notes. */
export function precisionOf(t: TimeRef): TimePrecision | undefined {
  return t.precision;
}

/** Display a TimeRef with its precision (no false day precision for month-level dates). */
export function formatOccurred(t: TimeRef): string {
  if ("instant" in t) {
    if (t.precision === "year") return t.instant.slice(0, 4);
    if (t.precision === "month") return t.instant.slice(0, 7);
    return t.instant.length > 10 ? `${t.instant.slice(0, 16).replace("T", " ")} UTC` : t.instant;
  }
  if (t.start === t.end) return t.start;
  return `${t.start} – ${t.end}`;
}
