import type { DataClient } from "../../data/client";
import type { SeriesStore } from "../../data/seriesStore";
import type { LayerManifest } from "../../data/types";
import { ChoroplethLayerRenderer } from "./ChoroplethLayerRenderer";
import { EntityPolygonLayerRenderer } from "./EntityPolygonLayerRenderer";
import { EventPointLayerRenderer, type EventLayerInfo } from "./EventPointLayerRenderer";
import { InfrastructurePointLayerRenderer } from "./InfrastructurePointLayerRenderer";
import { IntelEventLayerRenderer } from "./IntelEventLayerRenderer";
import type { IntelEventStore } from "../../intel/eventStore";
import { RasterLayerRenderer } from "./RasterLayerRenderer";
import type { AnalysisSync, LayerRenderer } from "./types";

export interface RendererContext {
  client: DataClient;
  onEntities(layerId: string, data: Awaited<ReturnType<DataClient["loadEntityLayer"]>>): void;
  series: SeriesStore;
  /** Load (if needed) and return another layer's polygon renderer (choropleths recolour it). */
  polygons(layerId: string, signal?: AbortSignal): Promise<EntityPolygonLayerRenderer>;
  state(): AnalysisSync;
  onEventInfo(layerId: string, info: EventLayerInfo | null): void;
  intel: Pick<IntelEventStore, "ensure" | "events" | "status">;
  entityPoint(id: string): [number, number] | undefined;
  cameraHeight(): number;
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
  {
    match: (m) => m.encoding.format === "stratum-series" && !!m.encoding.geometry_layer,
    create: async (m, ctx) => new ChoroplethLayerRenderer(m, { series: ctx.series, polygons: ctx.polygons, state: ctx.state }),
  },
  {
    match: (m) =>
      m.representation.geometry === "point" &&
      (m.encoding.format === "stratum-events" || (m.encoding.format === "geojson" && m.encoding.adapter === "usgs-earthquake-geojson")),
    create: async (m, ctx) => new EventPointLayerRenderer(m, { client: ctx.client, state: ctx.state, onInfo: ctx.onEventInfo }),
  },
  {
    match: (m) => m.encoding.format === "stratum-intel-events" && m.representation.geometry === "point",
    create: async (m, ctx) =>
      new IntelEventLayerRenderer(m, { store: ctx.intel, state: ctx.state, entityPoint: ctx.entityPoint, cameraHeight: ctx.cameraHeight }),
  },
  {
    match: (m) => m.encoding.format === "stratum-entities" && m.representation.geometry === "point",
    create: async (m, ctx, signal) => {
      const data = await ctx.client.loadEntityLayer(m, signal);
      signal.throwIfAborted();
      ctx.onEntities(m.id, data);
      return new InfrastructurePointLayerRenderer(m, data);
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
