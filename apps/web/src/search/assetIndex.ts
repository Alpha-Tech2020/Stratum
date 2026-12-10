import type { Catalog, DataClient } from "../data/client";
import type { GeoEntity } from "../data/types";
import { EntitySearchIndex } from "./searchIndex";

/**
 * Search over infrastructure (ports, chokepoints) without loading or showing their layers:
 * the compact `search_path` index of each layer is fetched once, on first use of search.
 * Rows become minimal entities (name, point, category, parent) for ranking and fly-to;
 * the full record loads with its layer when one is chosen.
 */
export interface AssetHit {
  layerId: string;
  entity: GeoEntity;
}

let pending: Promise<{ index: EntitySearchIndex; layerOf: Map<string, string> }> | null = null;

export function loadAssetIndex(catalog: Catalog, client: DataClient) {
  pending ??= (async () => {
    const layerOf = new Map<string, string>();
    const entities: GeoEntity[] = [];
    const ms = catalog.manifests.filter((m) => m.encoding.search_path);
    const docs = await Promise.all(ms.map((m) => client.loadSearchIndex(m).catch(() => null)));
    docs.forEach((doc, i) => {
      if (!doc) return;
      for (const [id, name, category, lon, lat, parent] of doc.rows) {
        layerOf.set(id, ms[i]!.id);
        entities.push({
          id, name, kind: "infrastructure", identifiers: {}, label_point: [lon, lat], source_id: ms[i]!.source_ids[0]!,
          attributes: { category }, ...(parent ? { parent_ids: [parent] } : {}),
        } as GeoEntity);
      }
    });
    if (!entities.length) pending = null; // nothing loaded (offline?): try again next time
    return { index: new EntitySearchIndex(entities), layerOf };
  })();
  return pending;
}

/** Test hook: forget the cached index. */
export function resetAssetIndex() {
  pending = null;
}
