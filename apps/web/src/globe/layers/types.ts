import type { Viewer } from "cesium";
import type { LayerManifest } from "../../data/types";
import type { LayerStatus } from "../../state/store";

export interface StatusSink {
  (status: LayerStatus, message?: string): void;
}

/**
 * A LayerRenderer turns one validated manifest into something drawn on the globe.
 * Renderers are selected by encoding format (see registry.ts); new representations
 * (points, networks, time series) are added by registering new renderers.
 */
export interface LayerRenderer {
  readonly manifest: LayerManifest;
  /**
   * True when the renderer is cheap to rebuild, so the LayerManager destroys it while the
   * layer is hidden (freeing GPU memory) instead of keeping it around invisible.
   */
  readonly releaseWhenHidden: boolean;
  /** Add to the viewer. Rejects (and leaves nothing behind) if `signal` aborts first. */
  attach(viewer: Viewer, onStatus: StatusSink, signal?: AbortSignal): Promise<void>;
  setVisible(visible: boolean): void;
  setOpacity(opacity: number): void;
  /** Remove from the viewer and free resources. Safe to call more than once. */
  destroy(): void;
}

/** Renderers whose features are pickable STRATUM entities. */
export interface EntityLayerRenderer extends LayerRenderer {
  readonly pickable: true;
  entityIdFromPick(picked: unknown): string | null;
  setHighlight(hoveredId: string | null, selectedId: string | null): void;
}

export function isEntityRenderer(r: LayerRenderer): r is EntityLayerRenderer {
  return (r as EntityLayerRenderer).pickable === true;
}
