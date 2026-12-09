import { Series } from "../analysis/series";
import type { DataClient } from "./client";
import type { LayerManifest, Variable } from "./types";

/**
 * Lazily loaded series, kept outside React state (ARCHITECTURE §8.6): a variable's
 * partition is fetched the first time something needs it (choropleth, inspector,
 * comparison) and then cached. Concurrent requests share one fetch. Nothing is loaded
 * at startup.
 *
 * Listeners are notified when a series finishes loading, so the store can bump a
 * version counter instead of holding the data itself.
 */
export type SeriesState = { status: "loading" } | { status: "ready"; series: Series } | { status: "error"; message: string };

export class SeriesStore {
  private readonly states = new Map<string, SeriesState>();
  private readonly pending = new Map<string, Promise<Series>>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly client: Pick<DataClient, "loadSeries">,
    private readonly lookup: () => { manifests: LayerManifest[]; variables: Variable[] } | undefined,
  ) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  state(variableId: string): SeriesState | undefined {
    return this.states.get(variableId);
  }

  get(variableId: string): Series | undefined {
    const s = this.states.get(variableId);
    return s?.status === "ready" ? s.series : undefined;
  }

  /** Number of variables currently held in memory. */
  get size(): number {
    return [...this.states.values()].filter((s) => s.status === "ready").length;
  }

  /** Load (once) and return a variable's series. Rejects on network or validation errors; a later call retries. */
  load(variableId: string): Promise<Series> {
    const ready = this.get(variableId);
    if (ready) return Promise.resolve(ready);
    const pending = this.pending.get(variableId);
    if (pending) return pending;
    const cat = this.lookup();
    const variable = cat?.variables.find((v) => v.id === variableId);
    const manifest = cat?.manifests.find((m) => m.encoding.variables?.includes(variableId));
    const partition = manifest?.encoding.partitions?.find((p) => p.variable === variableId);
    if (!variable || !manifest || !partition) return Promise.reject(new Error(`no series partition for ${variableId}`));
    this.states.set(variableId, { status: "loading" });
    this.emit();
    const p = this.client
      .loadSeries(manifest, partition)
      .then((doc) => {
        const series = new Series(doc, variable);
        this.states.set(variableId, { status: "ready", series });
        return series;
      })
      .catch((e: unknown) => {
        this.states.set(variableId, { status: "error", message: (e as Error).message });
        throw e;
      })
      .finally(() => {
        this.pending.delete(variableId);
        this.emit();
      });
    this.pending.set(variableId, p);
    return p;
  }

  /** Load several; resolves when all attempts end (failures are recorded in `state`). */
  loadAll(variableIds: string[]): Promise<void> {
    return Promise.allSettled(variableIds.map((v) => this.load(v))).then(() => undefined);
  }
}
