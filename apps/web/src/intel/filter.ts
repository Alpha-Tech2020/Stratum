import type { EvidenceStatus, GeoPrecision, IntelEvent, LayerManifest } from "../data/types";
import { intervalOf, overlaps, type Interval } from "./time";

/**
 * Filters shared by the globe layer, the feed and the investigation workspace. Event
 * datasets (sources) are selected by showing their layers; everything else is here.
 * An empty list means "no restriction".
 */
export interface IntelFilter {
  categories: string[];
  /** Location country of the record (where it happened), by entity id. */
  countries: string[];
  evidence: EvidenceStatus[];
  /** Any linked entity (actor, organisation, country in any role). */
  entity: string | null;
  query: string;
}

export const EMPTY_FILTER: IntelFilter = { categories: [], countries: [], evidence: [], entity: null, query: "" };

export const EVIDENCE_LABEL: Record<EvidenceStatus, string> = {
  documented: "Documented",
  preliminary: "Preliminary",
  reported: "Reported",
  disputed: "Disputed",
  inferred: "Inferred",
};
export const EVIDENCE_NOTE: Record<EvidenceStatus, string> = {
  documented: "Coded by a research programme from cited sources and published as a final dataset.",
  preliminary: "Coded from sources but released as preliminary; may be revised or removed.",
  reported: "Machine-coded from news reports; not verified.",
  disputed: "Sources conflict on whether or how it happened.",
  inferred: "Derived by a method, not stated by a source.",
};

export const PRECISION_LABEL: Record<GeoPrecision, string> = {
  exact: "Exact location",
  near: "Near (within ~25 km)",
  settlement: "Town or city",
  adm2: "District (second-level division)",
  adm1: "Province or state (first-level division)",
  approximate: "Approximate area",
  country: "Country only",
  international: "International waters or airspace",
  unknown: "Unknown",
};

/** Precise enough to draw as a filled point. */
export const POINT_PRECISIONS = new Set<GeoPrecision>(["exact", "near", "settlement"]);
/** Drawn as a hollow ring: only an area is known; the point is representative. */
export const AREA_PRECISIONS = new Set<GeoPrecision>(["adm2", "adm1", "approximate", "international"]);

export function filterActive(f: IntelFilter): boolean {
  return f.categories.length > 0 || f.countries.length > 0 || f.evidence.length > 0 || !!f.entity || f.query.trim() !== "";
}

const cache = new WeakMap<IntelEvent, Interval | null>();
export function occurredInterval(e: IntelEvent): Interval | null {
  let iv = cache.get(e);
  if (iv === undefined) {
    iv = intervalOf(e.occurred);
    cache.set(e, iv);
  }
  return iv;
}

export function eventCountry(e: IntelEvent): string | null {
  return e.location.country_id ?? null;
}

/** True if `e` passes `f` and overlaps `window` (null = no time restriction). */
export function matchesIntel(e: IntelEvent, f: IntelFilter, window: Interval | null): boolean {
  if (window) {
    const iv = occurredInterval(e);
    if (!iv || !overlaps(iv, window)) return false;
  }
  if (f.categories.length && !f.categories.includes(e.category)) return false;
  if (f.evidence.length && !f.evidence.includes(e.evidence_status)) return false;
  if (f.countries.length) {
    const c = eventCountry(e);
    if (!c || !f.countries.includes(c)) return false;
  }
  if (f.entity && !(e.entities ?? []).some((x) => x.id === f.entity) && e.location.country_id !== f.entity) return false;
  const q = f.query.trim().toLowerCase();
  if (q) {
    const hay = `${e.title} ${e.summary ?? ""} ${e.location.name ?? ""} ${e.id} ${e.source_classification.label ?? ""}`.toLowerCase();
    if (!q.split(/\s+/).every((t) => hay.includes(t))) return false;
  }
  return true;
}

/** Chronological order (occurrence start, then first seen, then id), newest first. */
export function compareNewestFirst(a: IntelEvent, b: IntelEvent): number {
  const ia = occurredInterval(a)?.start ?? 0;
  const ib = occurredInterval(b)?.start ?? 0;
  if (ia !== ib) return ib - ia;
  const fa = a.first_seen ?? "";
  const fb = b.first_seen ?? "";
  if (fa !== fb) return fa < fb ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export const isIntelLayer = (m: LayerManifest) => m.encoding.format === "stratum-intel-events";

/** Category definitions across the given intel layers (same id = same STRATUM category). */
export function categoriesOf(manifests: LayerManifest[]): { id: string; label: string; layers: string[] }[] {
  const out = new Map<string, { id: string; label: string; layers: string[] }>();
  for (const m of manifests) {
    for (const c of m.encoding.event_categories ?? []) {
      const cur = out.get(c.id) ?? { id: c.id, label: c.label, layers: [] };
      cur.layers.push(m.id);
      out.set(c.id, cur);
    }
  }
  return [...out.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Category colours. Not ordered by severity; conflict hues are not brighter or larger.
 * Orange stays reserved for indicator choropleths (ADR-022).
 */
const CATEGORY_COLORS: Record<string, string> = {
  "organised-violence": "#d0705f",
  "conflict-security": "#d0705f",
  protest: "#a9c25b", // kept clear of the champagne interface accent (ADR-039)
  diplomatic: "#7cc4d8",
  cooperation: "#6fb38a",
  agreements: "#9887ef",
  sanctions: "#c58ad6",
  humanitarian: "#59b3a0",
  political: "#98a4b0",
};
export function categoryColor(id: string): string {
  return CATEGORY_COLORS[id] ?? "#cdd5dd";
}
