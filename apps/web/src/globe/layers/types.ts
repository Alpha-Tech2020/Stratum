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
  /** Drawn on the globe (its own layer visible, or recoloured by a thematic layer). */
  isShown(): boolean;
}

/** Renderers that follow analysis state (indicator, time cursor, filters). */
export interface AnalysisSync {
  indicator: string | null;
  scale: import("../../data/types").ScaleKind | null;
  classification: import("../../analysis/classify").Classification;
  studyArea: string[] | null;
  year: number | null;
  seriesVersion: number;
  seismic: import("../../state/store").SeismicFilter;
  compare: string[];
  selectedEventId: string | null;
  hoveredEventId: string | null;
  intelWindow: import("../../intel/time").TimeWindow | null;
  intelFilter: import("../../intel/filter").IntelFilter;
  intelVersion: number;
  selectedIntelId: string | null;
  hoveredIntelId: string | null;
}

export interface AnalysisRenderer extends LayerRenderer {
  sync(state: AnalysisSync): void;
}

export function isAnalysisRenderer(r: LayerRenderer): r is AnalysisRenderer {
  return typeof (r as AnalysisRenderer).sync === "function";
}

/** Renderers whose features are pickable events (points). */
export interface EventLayerRenderer extends LayerRenderer {
  readonly eventPickable: true;
  eventFromPick(picked: unknown): import("../../data/types").StratumEvent | null;
}

export function isEventRenderer(r: LayerRenderer): r is EventLayerRenderer {
  return (r as EventLayerRenderer).eventPickable === true;
}

export function isEntityRenderer(r: LayerRenderer): r is EntityLayerRenderer {
  return (r as EntityLayerRenderer).pickable === true;
}

/** What a pick on an intelligence layer hit. */
export type IntelPick =
  | { kind: "event"; event: import("../../data/types").IntelEvent }
  | { kind: "cluster"; count: number; mixed: boolean; bbox: [number, number, number, number] }
  | { kind: "country"; countryId: string; count: number };

/** Renderers of intelligence events: pickable records, clusters and country-level counts. */
export interface IntelLayerRenderer extends LayerRenderer {
  readonly intelPickable: true;
  intelFromPick(picked: unknown): IntelPick | null;
  /** Re-cluster for a new camera height (metres). */
  onCamera(height: number, settled?: boolean): void;
}

export function isIntelRenderer(r: LayerRenderer): r is IntelLayerRenderer {
  return (r as IntelLayerRenderer).intelPickable === true;
}
