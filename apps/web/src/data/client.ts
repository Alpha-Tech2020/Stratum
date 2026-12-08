import type { CatalogIndex, GeoEntity, LayerManifest, License, Observation, Source } from "./types";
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
}

export class DataLoadError extends Error {
  constructor(message: string, public readonly url: string) {
    super(message);
    this.name = "DataLoadError";
  }
}

async function getJson(url: string, fetchImpl: typeof fetch, signal?: AbortSignal): Promise<unknown> {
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
    const [sources, licenses, manifests] = await Promise.all([
      getJson(this.url("registry/sources.json"), this.fetchImpl).then((d) =>
        validateAs<{ sources: Source[] }>("sources", d, "registry/sources.json"),
      ),
      getJson(this.url("registry/licenses.json"), this.fetchImpl).then((d) =>
        validateAs<{ licenses: License[] }>("licenses", d, "registry/licenses.json"),
      ),
      Promise.all(
        index.layers.map(async (l) => validateAs<LayerManifest>("layer-manifest", await getJson(this.url(l.manifest), this.fetchImpl), l.manifest)),
      ),
    ]);
    const sourceIds = new Set(sources.sources.map((s) => s.id));
    const licenseIds = new Set(licenses.licenses.map((l) => l.id));
    for (const m of manifests) {
      for (const s of m.source_ids) if (!sourceIds.has(s)) throw new Error(`${m.id}: unknown source ${s}`);
      for (const l of m.license_ids) if (!licenseIds.has(l)) throw new Error(`${m.id}: unknown licence ${l}`);
    }
    return { manifests, sources: sources.sources, licenses: licenses.licenses };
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
}
