import type { DataClient } from "../data/client";
import type { IntelEvent, LayerManifest, Partition } from "../data/types";
import { overlaps, utc, type Interval, type TimeWindow } from "./time";

export type PartState = "loading" | "ready" | "error";

interface Part {
  key: string;
  state: PartState;
  events?: IntelEvent[];
  error?: string;
  controller?: AbortController;
  lastUsed: number;
}

export interface LayerLoadStatus {
  /** Partitions overlapping the current window. */
  wanted: number;
  loading: number;
  ready: number;
  failed: { key: string; error: string }[];
  /** True when the window lies wholly outside the layer's partitions. */
  outOfCoverage: boolean;
}

/** Partitions kept in memory per layer beyond those in the current window (LRU). */
const KEEP_EXTRA = 4;

function partInterval(p: Partition): Interval | null {
  if (!p.start || !p.end) return null;
  return { start: utc(p.start), end: utc(p.end) + 86_400_000 };
}

/**
 * Lazily loads intelligence-event partitions (columnar/1) for a time window and keeps
 * them outside React state. Moving the window aborts loads that are no longer wanted
 * (stale requests) and evicts old partitions beyond a small LRU allowance, so memory
 * follows what is on screen rather than everything ever viewed.
 *
 * Whatever `events()` or `status()` would newly return is announced in the same task: when
 * the window changes and as each partition arrives or fails (the store bumps
 * `intelVersion`). The feed reads on a notification and the globe also on camera moves and
 * hover, so an unannounced change would make them show different records.
 */
export class IntelEventStore {
  private readonly layers = new Map<string, Map<string, Part>>();
  private readonly wanted = new Map<string, Set<string>>();
  private readonly listeners = new Set<() => void>();
  private clock = 0;

  constructor(private readonly client: Pick<DataClient, "loadIntelEvents">) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  private partsOf(id: string) {
    let m = this.layers.get(id);
    if (!m) this.layers.set(id, (m = new Map()));
    return m;
  }

  /** Partitions of `m` overlapping `w`. */
  static partitionsFor(m: LayerManifest, w: TimeWindow): Partition[] {
    const iv = { start: utc(w.from), end: utc(w.to) };
    return (m.encoding.partitions ?? []).filter((p) => p.role === "intel-events" && (() => {
      const pi = partInterval(p);
      return !pi || overlaps(pi, iv);
    })());
  }

  /**
   * Make the partitions of `m` that overlap `w` available. Resolves when they have
   * loaded or failed (failures are recorded, not thrown, unless `signal` aborts).
   */
  async ensure(m: LayerManifest, w: TimeWindow, signal?: AbortSignal): Promise<void> {
    const parts = this.partsOf(m.id);
    const want = IntelEventStore.partitionsFor(m, w);
    const keys = new Set(want.map((p) => p.key));
    this.wanted.set(m.id, keys);
    // Cancel loads for partitions that left the window (stale requests).
    for (const [k, p] of parts) {
      if (p.state === "loading" && !keys.has(k)) {
        p.controller?.abort();
        parts.delete(k);
      }
    }
    const pending: Promise<void>[] = [];
    for (const p of want) {
      const cur = parts.get(p.key);
      if (cur && cur.state !== "error") {
        cur.lastUsed = ++this.clock;
        continue;
      }
      const controller = new AbortController();
      const entry: Part = { key: p.key, state: "loading", controller, lastUsed: ++this.clock };
      parts.set(p.key, entry);
      pending.push(
        this.client.loadIntelEvents(m, p, controller.signal).then(
          (events) => {
            if (parts.get(p.key) !== entry) return;
            entry.state = "ready";
            entry.events = events;
            entry.controller = undefined;
            this.emit();
          },
          (e: unknown) => {
            if (controller.signal.aborted || parts.get(p.key) !== entry) return;
            entry.state = "error";
            entry.error = (e as Error).message;
            entry.controller = undefined;
            this.emit();
          },
        ),
      );
    }
    this.evict(m.id);
    this.emit();
    const all = Promise.all(pending).then(() => undefined);
    if (!signal) return all;
    signal.throwIfAborted();
    await Promise.race([
      all,
      new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })),
    ]);
  }

  private evict(id: string) {
    const parts = this.partsOf(id);
    const keep = this.wanted.get(id) ?? new Set();
    const others = [...parts.values()].filter((p) => !keep.has(p.key) && p.state !== "loading").sort((a, b) => b.lastUsed - a.lastUsed);
    for (const p of others.slice(KEEP_EXTRA)) parts.delete(p.key);
  }

  /** Loaded events of `id` from partitions in the current window (unfiltered). */
  events(id: string): IntelEvent[] {
    const parts = this.layers.get(id);
    const keys = this.wanted.get(id);
    if (!parts || !keys) return [];
    const out: IntelEvent[] = [];
    for (const k of [...keys].sort()) {
      const p = parts.get(k);
      if (p?.events) for (const e of p.events) out.push(e);
    }
    return out;
  }

  status(m: LayerManifest): LayerLoadStatus {
    const keys = this.wanted.get(m.id) ?? new Set<string>();
    const parts = this.layers.get(m.id) ?? new Map<string, Part>();
    let loading = 0;
    let ready = 0;
    const failed: { key: string; error: string }[] = [];
    for (const k of keys) {
      const p = parts.get(k);
      if (!p || p.state === "loading") loading++;
      else if (p.state === "ready") ready++;
      else failed.push({ key: k, error: p.error ?? "failed" });
    }
    return { wanted: keys.size, loading, ready, failed, outOfCoverage: this.wanted.has(m.id) && keys.size === 0 };
  }

  /** Forget a layer's window and data (e.g. dataset switched off); aborts its loads. */
  release(id: string) {
    if (!this.layers.has(id) && !this.wanted.has(id)) return; // nothing held: no notification
    for (const p of this.layers.get(id)?.values() ?? []) p.controller?.abort();
    this.layers.delete(id);
    this.wanted.delete(id);
    this.emit();
  }

  /** Partition keys held in memory (diagnostics and tests). */
  held(id: string): string[] {
    return [...(this.layers.get(id)?.keys() ?? [])].sort();
  }
}
