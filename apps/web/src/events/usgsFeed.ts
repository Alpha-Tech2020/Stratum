import { DataLoadError, getJson } from "../data/client";
import type { StratumEvent } from "../data/types";
import { validateAs } from "../data/validation";

/**
 * Adapter for the USGS real-time GeoJSON summary feeds (interim browser fetch, ADR-006).
 * Converts each feature to a STRATUM event with the same attribute names as the pipeline
 * snapshot (stratum_pipelines.usgs_earthquakes) and validates it against event.schema.json.
 * Invalid features are counted and skipped, not repaired.
 */
export interface LiveFeedResult {
  events: StratumEvent[];
  /** When USGS generated the feed (from its metadata), ISO 8601. */
  generated: string | null;
  /** When this browser fetched it. */
  fetchedAt: string;
  skipped: number;
}

const SOURCE_ID = "usgs-comcat";

function isoMs(ms: number): string {
  return new Date(ms).toISOString();
}

export function featureToEvent(f: unknown): StratumEvent | null {
  const feat = f as { id?: unknown; geometry?: { coordinates?: unknown[] }; properties?: Record<string, unknown> };
  const p = feat?.properties ?? {};
  const c = feat?.geometry?.coordinates;
  if (typeof feat?.id !== "string" || !Array.isArray(c) || c.length < 2 || typeof p.time !== "number") return null;
  const [lon, lat, depth] = c as [unknown, unknown, unknown];
  if (typeof lon !== "number" || typeof lat !== "number") return null;
  if (p.status === "deleted") return null;
  const attrs: Record<string, unknown> = {
    magnitude: p.mag, magnitude_type: p.magType, depth_km: typeof depth === "number" ? depth : undefined, place: p.place,
    url: p.url, review_status: p.status, network: p.net, tsunami_flag: p.tsunami, significance: p.sig, pager_alert: p.alert,
    updated: typeof p.updated === "number" ? isoMs(p.updated) : undefined,
  };
  for (const k of Object.keys(attrs)) if (attrs[k] === undefined || attrs[k] === null) delete attrs[k];
  return {
    id: feat.id, type: typeof p.type === "string" ? p.type : "earthquake",
    time: { instant: isoMs(p.time), precision: "second" }, location: [lon, lat],
    data_class: "observed", source_id: SOURCE_ID, attributes: attrs,
  };
}

export function parseFeed(raw: unknown, fetchedAt: string): LiveFeedResult {
  const fc = raw as { type?: string; metadata?: { generated?: number }; features?: unknown[] };
  if (fc?.type !== "FeatureCollection" || !Array.isArray(fc.features)) throw new Error("USGS feed is not a GeoJSON FeatureCollection");
  const events: StratumEvent[] = [];
  let skipped = 0;
  for (const f of fc.features) {
    const ev = featureToEvent(f);
    if (!ev) {
      skipped++;
      continue;
    }
    try {
      events.push(validateAs<StratumEvent>("event", ev, `feed feature ${ev.id}`));
    } catch {
      skipped++;
    }
  }
  events.sort((a, b) => eventTime(a).localeCompare(eventTime(b)));
  const generated = typeof fc.metadata?.generated === "number" ? isoMs(fc.metadata.generated) : null;
  return { events, generated, fetchedAt, skipped };
}

export async function fetchLiveFeed(url: string, signal: AbortSignal, fetchImpl: typeof fetch = fetch.bind(globalThis), timeoutMs = 20_000): Promise<LiveFeedResult> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(new DataLoadError(`USGS feed did not respond within ${timeoutMs / 1000} s`, url)), timeoutMs);
  const onAbort = () => timeout.abort(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    const raw = await getJson(url, fetchImpl, timeout.signal);
    return parseFeed(raw, new Date().toISOString());
  } catch (e) {
    signal.throwIfAborted();
    if (timeout.signal.aborted && timeout.signal.reason instanceof Error) throw timeout.signal.reason;
    throw e;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

export function eventTime(e: StratumEvent): string {
  return "instant" in e.time ? e.time.instant : e.time.start;
}
