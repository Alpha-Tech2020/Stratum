import type { DataClient } from "../../data/client";
import type { LayerManifest } from "../../data/types";
import { EntityPolygonLayerRenderer } from "./EntityPolygonLayerRenderer";
import { RasterLayerRenderer } from "./RasterLayerRenderer";
import type { LayerRenderer } from "./types";

export interface RendererContext {
  client: DataClient;
  onEntities(layerId: string, data: Awaited<ReturnType<DataClient["loadEntityLayer"]>>): void;
}

type Factory = (m: LayerManifest, ctx: RendererContext, signal: AbortSignal) => Promise<LayerRenderer>;

/**
 * Maps (representation, encoding) to a renderer factory. Adding a data type
 * (points, networks, time series, WMTS, vector tiles) means registering here.
 */
const factories: { match: (m: LayerManifest) => boolean; create: Factory }[] = [
  {
    match: (m) => m.representation.type === "raster" && (m.encoding.format === "tms" || m.encoding.format === "xyz"),
    create: async (m) => new RasterLayerRenderer(m),
  },
  {
    match: (m) => m.encoding.format === "stratum-entities" && m.representation.geometry === "polygon",
    create: async (m, ctx, signal) => {
      const data = await ctx.client.loadEntityLayer(m, signal);
      signal.throwIfAborted();
      ctx.onEntities(m.id, data);
      return new EntityPolygonLayerRenderer(m, data);
    },
  },
];

export function canRender(m: LayerManifest): boolean {
  return factories.some((f) => f.match(m));
}

export async function createRenderer(m: LayerManifest, ctx: RendererContext, signal: AbortSignal): Promise<LayerRenderer> {
  const f = factories.find((x) => x.match(m));
  if (!f) throw new Error(`No renderer for ${m.representation.type}/${m.encoding.format}`);
  return f.create(m, ctx, signal);
}
