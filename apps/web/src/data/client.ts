import type {
  CatalogIndex, ColumnarDoc, EventCountsDoc, EventsPartitionDoc, GeoEntity, IntelEvent, LayerManifest, License, Observation, Partition,
  RegistryPartitionDoc, Relationship, SeriesDoc, Source, Variable,
} from "./types";
import { expandColumnar } from "./columnar";
import { validateAs } from "./validation";

/**
 * DataClient abstracts where catalogue data comes from. Phase 1 uses StaticDataClient
 * (validated files shipped with the app). An ApiDataClient backed by the STRATUM API
 * will implement the same interface once server-side ingestion is in place.
 */
export interface Catalog {
  manifests: LayerManifest[];
  sources: Source[];
  licenses: License[];
  /** Variable (indicator) register: definitions, units, methodology. */
  variables: Variable[];
}

export interface EntityLayerData {
  geometry: GeoJSON.FeatureCollection;
  entities: GeoEntity[];
  observations: Observation[];
}

export interface DataClient {
  loadCatalog(): Promise<Catalog>;
  /** Load one entity layer. Rejects with the signal's reason if it is aborted. */
  loadEntityLayer(manifest: LayerManifest, signal?: AbortSignal): Promise<EntityLayerData>;
  /** Load one series partition (one variable, all years). */
  loadSeries(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<SeriesDoc>;
  /** Load one event partition (e.g. one decade). */
  loadEvents(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<EventsPartitionDoc>;
  /** Load one intelligence-event partition (columnar/1), every record validated. */
  loadIntelEvents(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<IntelEvent[]>;
  /** Load one relationship partition (columnar/1), every record validated. */
  loadRelationships(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<Relationship[]>;
  /** Load one entity-registry partition (entities or crosswalks). */
  loadRegistryPartition(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<RegistryPartitionDoc>;
  /** Load one event-counts partition. */
  loadEventCounts(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<EventCountsDoc>;
  /** Load a layer's compact search index (names and points), without loading the layer. */
  loadSearchIndex(manifest: LayerManifest, signal?: AbortSignal): Promise<SearchIndexDoc>;
}

/** Compact search rows: [id, name, category, lon, lat, parent_id]. */
export interface SearchIndexDoc {
  layer_id: string;
  columns: ["id", "name", "category", "lon", "lat", "parent_id"];
  rows: [string, string, string, number, number, string | null][];
}

export class DataLoadError extends Error {
  constructor(message: string, public readonly url: string) {
    super(message);
    this.name = "DataLoadError";
  }
}

export async function getJson(url: string, fetchImpl: typeof fetch, signal?: AbortSignal): Promise<unknown> {
  signal?.throwIfAborted();
  let res: Response;
  try {
    res = await fetchImpl(url, signal ? { signal } : undefined);
  } catch (e) {
    signal?.throwIfAborted(); // cancellation is not a network error
    throw new DataLoadError(`Network error fetching ${url}: ${(e as Error).message}`, url);
  }
  if (!res.ok) throw new DataLoadError(`HTTP ${res.status} fetching ${url}`, url);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    signal?.throwIfAborted();
    throw new DataLoadError(`Invalid JSON at ${url}`, url);
  }
  signal?.throwIfAborted();
  return body;
}

export class StaticDataClient implements DataClient {
  constructor(private readonly root = "/data", private readonly fetchImpl: typeof fetch = fetch.bind(globalThis)) {}

  private url(path: string) {
    return `${this.root}/${path.replace(/^\/+/, "")}`;
  }

  async loadCatalog(): Promise<Catalog> {
    const index = validateAs<CatalogIndex>("catalog-index", await getJson(this.url("catalog/index.json"), this.fetchImpl), "catalog/index.json");
    const [sources, licenses, variables, manifests] = await Promise.all([
      getJson(this.url("registry/sources.json"), this.fetchImpl).then((d) =>
        validateAs<{ sources: Source[] }>("sources", d, "registry/sources.json"),
      ),
      getJson(this.url("registry/licenses.json"), this.fetchImpl).then((d) =>
        validateAs<{ licenses: License[] }>("licenses", d, "registry/licenses.json"),
      ),
      getJson(this.url("registry/variables.json"), this.fetchImpl).then((d) =>
        validateAs<{ variables: Variable[] }>("variables", d, "registry/variables.json"),
      ),
      Promise.all(
        index.layers.map(async (l) => validateAs<LayerManifest>("layer-manifest", await getJson(this.url(l.manifest), this.fetchImpl), l.manifest)),
      ),
    ]);
    const sourceIds = new Set(sources.sources.map((s) => s.id));
    const licenseIds = new Set(licenses.licenses.map((l) => l.id));
    const variableIds = new Set(variables.variables.map((v) => v.id));
    for (const m of manifests) {
      for (const s of m.source_ids) if (!sourceIds.has(s)) throw new Error(`${m.id}: unknown source ${s}`);
      for (const l of m.license_ids) if (!licenseIds.has(l)) throw new Error(`${m.id}: unknown licence ${l}`);
      for (const v of m.encoding.variables ?? []) if (!variableIds.has(v)) throw new Error(`${m.id}: unknown variable ${v}`);
    }
    return { manifests, sources: sources.sources, licenses: licenses.licenses, variables: variables.variables };
  }

  async loadSearchIndex(manifest: LayerManifest, signal?: AbortSignal): Promise<SearchIndexDoc> {
    const path = manifest.encoding.search_path;
    if (!path) throw new Error(`${manifest.id}: no search index`);
    const doc = validateAs<SearchIndexDoc>("search-index", await getJson(this.url(path), this.fetchImpl, signal), path);
    if (doc.layer_id !== manifest.id) throw new DataLoadError(`search index belongs to ${doc.layer_id}`, path);
    return doc;
  }

  async loadEntityLayer(manifest: LayerManifest, signal?: AbortSignal): Promise<EntityLayerData> {
    const { geometry_path, entities_path, observations_path } = manifest.encoding;
    if (!geometry_path || !entities_path) throw new Error(`${manifest.id}: not an entity layer`);
    const [geometry, entitiesDoc, obsDoc] = await Promise.all([
      getJson(this.url(geometry_path), this.fetchImpl, signal),
      getJson(this.url(entities_path), this.fetchImpl, signal),
      observations_path ? getJson(this.url(observations_path), this.fetchImpl, signal) : Promise.resolve({ observations: [] }),
    ]);
    signal?.throwIfAborted();
    const entities = (entitiesDoc as { entities: unknown[] }).entities.map((e, i) =>
      validateAs<GeoEntity>("entity", e, `${entities_path}[${i}]`),
    );
    const observations = ((obsDoc as { observations?: unknown[] }).observations ?? []).map((o, i) =>
      validateAs<Observation>("observation", o, `${observations_path}[${i}]`),
    );
    const fc = geometry as GeoJSON.FeatureCollection;
    if (fc?.type !== "FeatureCollection" || !Array.isArray(fc.features)) {
      throw new DataLoadError("geometry is not a GeoJSON FeatureCollection", geometry_path);
    }
    return { geometry: fc, entities, observations };
  }

  async loadSeries(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<SeriesDoc> {
    if (partition.role !== "series") throw new Error(`${manifest.id}/${partition.key}: not a series partition`);
    const doc = validateAs<SeriesDoc>("series", await getJson(this.url(partition.path), this.fetchImpl, signal), partition.path);
    if (doc.layer_id !== manifest.id || (partition.variable && doc.variable !== partition.variable)) {
      throw new DataLoadError(`${partition.path} does not belong to ${manifest.id}/${partition.key}`, partition.path);
    }
    for (const [eid, arr] of Object.entries(doc.values)) {
      if (arr.length !== doc.times.length) throw new DataLoadError(`${partition.path}: ${eid} has ${arr.length} values for ${doc.times.length} times`, partition.path);
    }
    return doc;
  }

  async loadEvents(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<EventsPartitionDoc> {
    if (partition.role !== "events") throw new Error(`${manifest.id}/${partition.key}: not an events partition`);
    const doc = validateAs<EventsPartitionDoc>("events-partition", await getJson(this.url(partition.path), this.fetchImpl, signal), partition.path);
    if (doc.layer_id !== manifest.id || doc.key !== partition.key) {
      throw new DataLoadError(`${partition.path} does not belong to ${manifest.id}/${partition.key}`, partition.path);
    }
    return doc;
  }

  private async columnar<T>(manifest: LayerManifest, partition: Partition, schema: "intel-event" | "relationship", signal?: AbortSignal): Promise<T[]> {
    const doc = validateAs<ColumnarDoc>("columnar-partition", await getJson(this.url(partition.path), this.fetchImpl, signal), partition.path);
    if (doc.layer_id !== manifest.id || doc.key !== partition.key || doc.record_schema !== schema) {
      throw new DataLoadError(`${partition.path} does not belong to ${manifest.id}/${partition.key}`, partition.path);
    }
    let records: T[];
    try {
      records = expandColumnar<T>(doc);
    } catch (e) {
      throw new DataLoadError(`${partition.path}: ${(e as Error).message}`, partition.path);
    }
    records.forEach((r, i) => validateAs<T>(schema, r, `${partition.path}[${i}]`));
    return records;
  }

  async loadIntelEvents(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<IntelEvent[]> {
    if (partition.role !== "intel-events") throw new Error(`${manifest.id}/${partition.key}: not an intel-events partition`);
    return this.columnar<IntelEvent>(manifest, partition, "intel-event", signal);
  }

  async loadRelationships(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<Relationship[]> {
    if (partition.role !== "relationships") throw new Error(`${manifest.id}/${partition.key}: not a relationships partition`);
    return this.columnar<Relationship>(manifest, partition, "relationship", signal);
  }

  async loadRegistryPartition(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<RegistryPartitionDoc> {
    if (partition.role !== "entities" && partition.role !== "crosswalks") throw new Error(`${manifest.id}/${partition.key}: not a registry partition`);
    const doc = validateAs<RegistryPartitionDoc>("entity-registry-partition", await getJson(this.url(partition.path), this.fetchImpl, signal), partition.path);
    if (doc.layer_id !== manifest.id || doc.key !== partition.key) {
      throw new DataLoadError(`${partition.path} does not belong to ${manifest.id}/${partition.key}`, partition.path);
    }
    return doc;
  }

  async loadEventCounts(manifest: LayerManifest, partition: Partition, signal?: AbortSignal): Promise<EventCountsDoc> {
    if (partition.role !== "counts") throw new Error(`${manifest.id}/${partition.key}: not a counts partition`);
    const doc = validateAs<EventCountsDoc>("event-counts", await getJson(this.url(partition.path), this.fetchImpl, signal), partition.path);
    if (doc.layer_id !== manifest.id || doc.key !== partition.key) {
      throw new DataLoadError(`${partition.path} does not belong to ${manifest.id}/${partition.key}`, partition.path);
    }
    return doc;
  }
}
