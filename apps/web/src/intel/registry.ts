import type { DataClient } from "../data/client";
import type { Crosswalk, EntityKind, GeoEntity, LayerManifest } from "../data/types";

export const REGISTRY_LAYER = "stratum-entity-registry";

export type CodeResolution =
  | { status: "mapped"; id: string }
  | { status: "ambiguous"; candidates: string[]; reason: string }
  | { status: "unmatched"; reason: string }
  | { status: "unknown" };

/**
 * Client-side entity registry (ADR-025), independent of the Zustand store: actors,
 * international organisations and places from the bundled registry layer, plus the
 * country entities the globe already loaded (passed in by `countries`). External codes
 * resolve only through the published crosswalks: a code is mapped, ambiguous (with its
 * candidates), unmatched (with the reason) or unknown. Names are never used to merge
 * entities; aliases are only for search.
 */
export class EntityRegistry {
  private readonly entities = new Map<string, GeoEntity>();
  private readonly crosswalks = new Map<string, Crosswalk>();
  private loading?: Promise<void>;
  private _state: "idle" | "loading" | "ready" | "error" = "idle";
  private _error?: string;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly client: Pick<DataClient, "loadRegistryPartition">,
    private readonly manifest: () => LayerManifest | undefined,
    private readonly countries: () => Map<string, GeoEntity>,
  ) {}

  get state() {
    return this._state;
  }
  get error() {
    return this._error;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Load every registry partition once (about 1 MB); later calls share the same promise. */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    const m = this.manifest();
    if (!m) return Promise.reject(new Error(`${REGISTRY_LAYER} is not in the catalogue`));
    this._state = "loading";
    this.loading = Promise.all(
      (m.encoding.partitions ?? []).map(async (p) => {
        const doc = await this.client.loadRegistryPartition(m, p);
        for (const e of doc.entities ?? []) this.entities.set(e.id, e);
        for (const c of doc.crosswalks ?? []) this.crosswalks.set(c.scheme, c);
      }),
    ).then(
      () => {
        this._state = "ready";
        this.listeners.forEach((f) => f());
      },
      (e: unknown) => {
        this._state = "error";
        this._error = (e as Error).message;
        this.loading = undefined; // allow a retry
        this.listeners.forEach((f) => f());
        throw e;
      },
    );
    return this.loading;
  }

  get(id: string): GeoEntity | undefined {
    return this.entities.get(id) ?? this.countries().get(id);
  }

  /** Display name, or the id itself when the entity is not known (never a guess). */
  name(id: string): string {
    return this.get(id)?.name ?? id;
  }

  ofKind(kind: EntityKind): GeoEntity[] {
    return [...this.entities.values()].filter((e) => e.kind === kind);
  }

  /** Registry entities whose parent is `id` (e.g. places in a country). */
  childrenOf(id: string): GeoEntity[] {
    return [...this.entities.values()].filter((e) => e.parent_ids?.includes(id));
  }

  crosswalk(scheme: string): Crosswalk | undefined {
    return this.crosswalks.get(scheme);
  }

  schemes(): Crosswalk[] {
    return [...this.crosswalks.values()];
  }

  resolve(scheme: string, code: string): CodeResolution {
    const cw = this.crosswalks.get(scheme);
    if (!cw) return { status: "unknown" };
    const id = cw.mappings[code];
    if (id) return { status: "mapped", id };
    const amb = cw.ambiguous.find((a) => a.code === code);
    if (amb) return { status: "ambiguous", candidates: amb.candidates, reason: amb.reason };
    const un = cw.unmatched.find((u) => u.code === code);
    if (un) return { status: "unmatched", reason: un.reason };
    return { status: "unknown" };
  }

  /** Search names and aliases (case-insensitive substring); for lookup only, never merging. */
  search(q: string, limit = 20): GeoEntity[] {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    const out: GeoEntity[] = [];
    for (const e of [...this.countries().values(), ...this.entities.values()]) {
      if (e.name.toLowerCase().includes(t) || e.aliases?.some((a) => a.toLowerCase().includes(t))) out.push(e);
      if (out.length >= limit) break;
    }
    return out;
  }
}
