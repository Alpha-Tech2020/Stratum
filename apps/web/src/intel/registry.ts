import type { DataClient } from "../data/client";
import type { Crosswalk, EntityKind, GeoEntity, LayerManifest } from "../data/types";
import { EntitySearchIndex } from "../search/searchIndex";

export const REGISTRY_LAYER = "stratum-entity-registry";

export type CodeResolution =
  | { status: "mapped"; id: string }
  | { status: "ambiguous"; candidates: string[]; reason: string }
  | { status: "unmatched"; reason: string }
  | { status: "unknown" };

/**
 * Client-side entity registry (ADR-025, ADR-043): the only owner of entity records in the
 * browser. Globe layers contribute the records they load (countries, ports, chokepoints)
 * and withdraw them when released; actors, organisations and places come from the bundled
 * registry layer, downloaded only when `load()` is called. Every change is announced once,
 * in the same task. External codes resolve only through the published crosswalks: a code is
 * mapped, ambiguous (with its candidates), unmatched (with the reason) or unknown. Names
 * are never used to merge entities; aliases are only for search.
 */
export class EntityRegistry {
  private readonly entities = new Map<string, GeoEntity>();
  /** Records contributed by globe layers, and the layer that contributed each. */
  private readonly contributed = new Map<string, GeoEntity>();
  private readonly owners = new Map<string, string>();
  private index?: EntitySearchIndex;
  private countryList?: GeoEntity[];
  private readonly crosswalks = new Map<string, Crosswalk>();
  private loading?: Promise<void>;
  private _state: "idle" | "loading" | "ready" | "error" = "idle";
  private _error?: string;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly client: Pick<DataClient, "loadRegistryPartition">,
    private readonly manifest: () => LayerManifest | undefined,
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

  private announce() {
    this.listeners.forEach((f) => f());
  }

  private changed() {
    this.index = undefined;
    this.countryList = undefined;
    this.announce();
  }

  /**
   * Add the records a layer loaded. An id that another layer (or the registry itself) already
   * holds keeps its first record: a silent overwrite would change names and provenance.
   */
  contribute(layerId: string, entities: GeoEntity[]): void {
    for (const e of entities) {
      const owner = this.owners.get(e.id) ?? (this.entities.has(e.id) ? REGISTRY_LAYER : undefined);
      if (owner && owner !== layerId) {
        console.error(`[stratum] entity ${e.id} from ${layerId} refused: already provided by ${owner}`);
        continue;
      }
      this.contributed.set(e.id, e);
      this.owners.set(e.id, layerId);
    }
    this.changed();
  }

  /** Drop what a layer contributed (released or cancelled); returns the ids removed. */
  withdraw(layerId: string): string[] {
    const ids = [...this.owners].filter(([, l]) => l === layerId).map(([id]) => id);
    if (!ids.length) return [];
    for (const id of ids) {
      this.contributed.delete(id);
      this.owners.delete(id);
    }
    this.changed();
    return ids;
  }

  /** The layer an entity's record (and so its provenance) comes from. */
  ownerOf(id: string): string | undefined {
    return this.owners.get(id) ?? (this.entities.has(id) ? REGISTRY_LAYER : undefined);
  }

  /** Records contributed by layers, by id. Read-only: only contribute and withdraw change it. */
  places(): ReadonlyMap<string, GeoEntity> {
    return this.contributed;
  }

  /** Ranked search over the contributed records (rebuilt after a change, on first use). */
  placeIndex(): EntitySearchIndex {
    return (this.index ??= new EntitySearchIndex([...this.contributed.values()]));
  }

  /** Country units, by name. The same array until the registry changes. */
  countries(): GeoEntity[] {
    return (this.countryList ??= [...this.contributed.values()].filter((e) => e.kind === "adm0").sort((a, b) => a.name.localeCompare(b.name)));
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
        for (const e of doc.entities ?? []) {
          if (this.owners.has(e.id)) console.error(`[stratum] registry entity ${e.id} refused: already provided by ${this.owners.get(e.id)}`);
          else this.entities.set(e.id, e);
        }
        for (const c of doc.crosswalks ?? []) this.crosswalks.set(c.scheme, c);
      }),
    ).then(
      () => {
        this._state = "ready";
        this.announce();
      },
      (e: unknown) => {
        this._state = "error";
        this._error = (e as Error).message;
        this.loading = undefined; // allow a retry
        this.announce();
        throw e;
      },
    );
    return this.loading;
  }

  get(id: string): GeoEntity | undefined {
    return this.entities.get(id) ?? this.contributed.get(id);
  }

  /** Display name, or the id itself when the entity is not known (never a guess). */
  name(id: string): string {
    return this.get(id)?.name ?? id;
  }

  private all(): GeoEntity[] {
    return [...this.contributed.values(), ...this.entities.values()];
  }

  /** Every known entity of a kind, contributed records included. */
  ofKind(kind: EntityKind): GeoEntity[] {
    return this.all().filter((e) => e.kind === kind);
  }

  /** Known entities whose parent is `id` (e.g. places, and the ports of a loaded port layer, in a country). */
  childrenOf(id: string): GeoEntity[] {
    return this.all().filter((e) => e.parent_ids?.includes(id));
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
    for (const e of this.all()) {
      if (e.name.toLowerCase().includes(t) || e.aliases?.some((a) => a.toLowerCase().includes(t))) out.push(e);
      if (out.length >= limit) break;
    }
    return out;
  }
}
