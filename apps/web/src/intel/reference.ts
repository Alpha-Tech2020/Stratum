import { useEffect, useState } from "react";
import type { EntityLayerData } from "../data/client";
import { dataClient } from "../data/runtime";
import type { EventCountsDoc, LayerManifest, Relationship } from "../data/types";
import { useStratum } from "../state/store";

/**
 * Lazily loaded reference datasets used by profiles and the investigation workspace
 * (event counts, memberships, voting agreement, infrastructure). Each is fetched on
 * first use, cached for the session, and retried after a failure.
 */
export const COUNTS_LAYER = "ucdp-ged-counts";
export const MEMBERSHIP_LAYER = "wikidata-igo-membership";
export const VOTING_LAYER = "unga-vote-agreement";
export const INFRA_LAYERS = ["ne-ports", "eia-oil-chokepoints"];

const cache = new Map<string, Promise<unknown>>();

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = load();
    cache.set(key, p);
    p.catch(() => cache.delete(key)); // allow a retry
  }
  return p;
}

function manifest(id: string): LayerManifest {
  const m = useStratum.getState().catalog?.manifests.find((x) => x.id === id);
  if (!m) throw new Error(`${id} is not in the catalogue`);
  return m;
}

export function loadCounts(): Promise<EventCountsDoc> {
  return cached(COUNTS_LAYER, async () => {
    const m = manifest(COUNTS_LAYER);
    const p = m.encoding.partitions?.[0];
    if (!p) throw new Error(`${COUNTS_LAYER}: no partition`);
    return dataClient.loadEventCounts(m, p);
  });
}

export function loadMemberships(): Promise<Relationship[]> {
  return cached(MEMBERSHIP_LAYER, async () => {
    const m = manifest(MEMBERSHIP_LAYER);
    const all = await Promise.all((m.encoding.partitions ?? []).map((p) => dataClient.loadRelationships(m, p)));
    return all.flat();
  });
}

/** Voting agreement rows of one country (its own partition); null if it has none. */
export function loadVoting(countryId: string): Promise<Relationship[] | null> {
  return cached(`${VOTING_LAYER}/${countryId}`, async () => {
    const m = manifest(VOTING_LAYER);
    const p = (m.encoding.partitions ?? []).find((x) => x.subject_id === countryId);
    return p ? dataClient.loadRelationships(m, p) : null;
  });
}

export function loadInfrastructure(id: string): Promise<EntityLayerData> {
  return cached(`infra/${id}`, () => dataClient.loadEntityLayer(manifest(id)));
}

export type Async<T> = { state: "loading" } | { state: "ready"; value: T } | { state: "error"; error: string; retry(): void };

/** Subscribe a component to one of the loaders above. `key` changes restart it. */
export function useAsync<T>(key: string | null, load: () => Promise<T>): Async<T> {
  const ready = useStratum((s) => s.catalogStatus === "ready");
  const [res, setRes] = useState<{ key: string | null; v: Async<T> }>({ key: null, v: { state: "loading" } });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key || !ready) return;
    let alive = true;
    setRes({ key, v: { state: "loading" } });
    load().then(
      (value) => alive && setRes({ key, v: { state: "ready", value } }),
      (e: unknown) => alive && setRes({ key, v: { state: "error", error: (e as Error).message, retry: () => setAttempt((n) => n + 1) } }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, attempt]);
  return res.key === key ? res.v : { state: "loading" };
}

/** Yearly totals per category from a monthly counts doc for one entity. */
export function yearlyCounts(doc: EventCountsDoc, entityId: string): { years: number[]; byCat: number[][]; total: number[] } {
  const y0 = Number(doc.times[0]!.slice(0, 4));
  const y1 = Number(doc.times.at(-1)!.slice(0, 4));
  const years = Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i);
  const byCat = doc.categories.map(() => years.map(() => 0));
  for (const [t, c, n] of doc.counts[entityId] ?? []) {
    const yi = Number(doc.times[t]!.slice(0, 4)) - y0;
    byCat[c]![yi]! += n;
  }
  const total = years.map((_, i) => byCat.reduce((s, row) => s + row[i]!, 0));
  return { years, byCat, total };
}
