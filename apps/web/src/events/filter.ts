import type { StratumEvent } from "../data/types";
import { eventTime } from "./usgsFeed";

export interface EventFilter {
  minMagnitude: number;
  /** Inclusive start, exclusive end (ISO 8601 UTC); null = unbounded. */
  from: string | null;
  to: string | null;
}

export function magnitudeOf(e: StratumEvent): number | null {
  const m = e.attributes?.magnitude;
  return typeof m === "number" ? m : null;
}

export function depthOf(e: StratumEvent): number | null {
  const d = e.attributes?.depth_km;
  return typeof d === "number" ? d : null;
}

export function passes(e: StratumEvent, f: EventFilter): boolean {
  const m = magnitudeOf(e);
  if (m === null || m < f.minMagnitude) return false;
  const t = eventTime(e);
  if (f.from && t < f.from) return false;
  if (f.to && t >= f.to) return false;
  return true;
}

/** USGS depth classes: shallow < 70 km, intermediate 70-300 km, deep > 300 km. */
export type DepthClass = "shallow" | "intermediate" | "deep" | "unknown";
export function depthClass(depthKm: number | null): DepthClass {
  if (depthKm === null) return "unknown";
  if (depthKm < 70) return "shallow";
  if (depthKm <= 300) return "intermediate";
  return "deep";
}
export const DEPTH_COLORS: Record<DepthClass, string> = {
  shallow: "#f2a600",
  intermediate: "#00a888",
  deep: "#9887ef",
  unknown: "#98a4b0",
};

/** Symbol size in screen pixels: grows with magnitude, capped so dense regions stay legible. */
export function pixelSize(mag: number): number {
  return Math.min(22, Math.max(4, 4 + (mag - 4.5) * 3.2));
}

/** Partitions (with start/end dates) that overlap a [from, to) window. */
export function partitionsInWindow<T extends { start?: string; end?: string }>(parts: T[], from: string | null, to: string | null): T[] {
  return parts.filter((p) => (!to || !p.start || p.start < to) && (!from || !p.end || `${p.end}T23:59:59.999Z` >= from));
}
