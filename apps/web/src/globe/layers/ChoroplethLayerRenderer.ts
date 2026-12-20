import type { Viewer } from "cesium";
import { colorFor, NO_DATA, NO_DATA_ALPHA, scaleForSeries } from "../../analysis/scale";
import type { SeriesStore } from "../../data/seriesStore";
import type { LayerManifest } from "../../data/types";
import type { EntityPolygonLayerRenderer } from "./EntityPolygonLayerRenderer";
import type { AnalysisRenderer, AnalysisSync, StatusSink } from "./types";

export interface ChoroplethDeps {
  series: SeriesStore;
  /** Load (if needed) and return the polygon renderer of the manifest's geometry layer. */
  polygons(layerId: string, signal?: AbortSignal): Promise<EntityPolygonLayerRenderer>;
  state(): AnalysisSync;
}

/**
 * Choropleth for `stratum-series` layers (ARCHITECTURE §8.3). It owns no geometry: it
 * recolours the per-instance fill colours of the referenced country layer, so changing
 * the indicator, year or scale rewrites a few hundred colour attributes and never
 * rebuilds geometry. Each country shows the observation for exactly the cursor year;
 * a country without one is drawn as "no data" (never a neighbouring year's value).
 */
export class ChoroplethLayerRenderer implements AnalysisRenderer {
  /** Cheap to recreate (series stay cached in SeriesStore), so hiding releases it. */
  readonly releaseWhenHidden = true;
  private polygons?: EntityPolygonLayerRenderer;
  private viewer?: Viewer;
  private opacity: number;
  private visible = true;
  private last?: AnalysisSync;
  private onStatus?: StatusSink;
  private destroyed = false;

  constructor(readonly manifest: LayerManifest, private readonly deps: ChoroplethDeps) {
    this.opacity = manifest.display.default_opacity;
  }

  async attach(viewer: Viewer, onStatus: StatusSink, signal?: AbortSignal): Promise<void> {
    const geometryLayer = this.manifest.encoding.geometry_layer;
    if (!geometryLayer) throw new Error(`${this.manifest.id}: no geometry_layer`);
    this.viewer = viewer;
    onStatus("loading");
    const polygons = await this.deps.polygons(geometryLayer, signal);
    signal?.throwIfAborted();
    this.polygons = polygons;
    this.onStatus = onStatus;
    const state = this.deps.state();
    if (state.indicator) {
      try {
        await this.deps.series.load(state.indicator);
      } catch (e) {
        onStatus("error", `Indicator data failed to load: ${(e as Error).message}`);
        throw e;
      }
      signal?.throwIfAborted();
    }
    this.sync(this.deps.state());
  }

  sync(state: AnalysisSync) {
    this.last = state;
    this.apply();
  }

  private apply() {
    const p = this.polygons;
    const s = this.last;
    if (!p || !s || this.destroyed) return;
    if (!this.visible || !s.indicator) {
      p.setThematic(null);
      this.onStatus?.("ready");
      return;
    }
    const series = this.deps.series.get(s.indicator);
    const st = this.deps.series.state(s.indicator);
    if (!series) {
      if (st?.status === "error") this.onStatus?.("error", `Indicator data failed to load: ${st.message}`);
      else {
        this.onStatus?.("loading");
        this.deps.series.load(s.indicator).catch(() => undefined); // completion arrives via sync()
      }
      return;
    }
    const scale = scaleForSeries(series, s.scale, s.classification);
    const colors = new Map<string, string>();
    if (s.year !== null) {
      for (const eid of series.entityIds) {
        const v = series.value(eid, s.year);
        if (v !== null) colors.set(eid, colorFor(v, scale));
      }
    }
    p.setThematic({ colors, noData: NO_DATA, noDataAlpha: NO_DATA_ALPHA, opacity: Math.max(0.15, this.opacity), only: s.studyArea ? new Set(s.studyArea) : undefined });
    this.onStatus?.("ready");
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.apply();
  }

  setOpacity(opacity: number) {
    this.opacity = opacity;
    this.apply();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.polygons && this.viewer && !this.viewer.isDestroyed()) this.polygons.setThematic(null);
    this.polygons = undefined;
    this.onStatus = undefined;
  }
}
