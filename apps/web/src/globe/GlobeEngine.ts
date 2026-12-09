import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  Color,
  Ion,
  Math as CMath,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Viewer,
} from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { COMPARE_COLORS } from "../analysis/scale";
import type { DataClient } from "../data/client";
import { intelStore, seriesStore } from "../data/runtime";
import type { BBox, LayerManifest } from "../data/types";
import { useStratum, type SelectedEvent } from "../state/store";
import { flyHome, flyToBBox, HOME, flyToPoint } from "./camera";
import { LayerManager } from "./layers/LayerManager";
import { createRenderer } from "./layers/registry";
import { EntityPolygonLayerRenderer } from "./layers/EntityPolygonLayerRenderer";
import { IntelEventLayerRenderer } from "./layers/IntelEventLayerRenderer";
import { isAnalysisRenderer, isEntityRenderer, isEventRenderer, isIntelRenderer, type AnalysisSync, type IntelPick } from "./layers/types";
import { CanvasInput } from "./pointerInput";

// STRATUM runs without Cesium ion. Clear the default token so nothing is requested from ion.
Ion.defaultAccessToken = "";

/**
 * Owns the Cesium Viewer and all layer renderers. React components talk to it via the
 * store and the small imperative API below; Cesium never re-renders through React.
 */
export class GlobeEngine {
  readonly viewer: Viewer;
  private readonly handler: ScreenSpaceEventHandler;
  /** Loads, shows, hides and releases layer renderers (lazy: only visible layers load). */
  readonly layers: LayerManager;
  private readonly unsub: (() => void)[] = [];
  private pendingMove?: Cartesian2;
  private rafId = 0;
  /** Canvas DOM input: pointer type (touch has no hover), leave and context-loss handling. */
  private readonly input: CanvasInput;
  private lastTap: { id: string; t: number } | null = null;
  private resizeObserver?: ResizeObserver;

  constructor(container: HTMLElement, creditContainer: HTMLElement, private readonly client: DataClient) {
    this.viewer = new Viewer(container, {
      baseLayer: false,
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      scene3DOnly: true,
      creditContainer,
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
      skyBox: false,
    });
    const { scene, camera } = this.viewer;
    scene.backgroundColor = Color.fromCssColorString("#05070a");
    scene.globe.baseColor = Color.fromCssColorString("#0b1118");
    scene.globe.showGroundAtmosphere = true;
    if (scene.skyAtmosphere) scene.skyAtmosphere.brightnessShift = -0.35;
    scene.screenSpaceCameraController.minimumZoomDistance = 2_000;
    scene.screenSpaceCameraController.maximumZoomDistance = 45_000_000;
    this.viewer.cesiumWidget.screenSpaceEventHandler.removeInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
    camera.setView({ destination: Cartesian3.fromDegrees(HOME.lon, HOME.lat, HOME.height) });
    camera.percentageChanged = 0.01;

    // Sharp rendering on high-density displays (e.g. iPad, 2x) without exceeding 2x.
    this.viewer.useBrowserRecommendedResolution = false;
    const dpr = window.devicePixelRatio || 1;
    this.viewer.resolutionScale = dpr > 2 ? 2 / dpr : 1;

    this.input = new CanvasInput(scene.canvas, {
      // Only a mouse or pen leaving the globe clears hover and cursor; a finger lifting
      // must not erase the coordinates of the tap it just made.
      onHoverLeave: () => {
        useStratum.getState().setHovered(null);
        useStratum.getState().setHoveredEvent(null);
        useStratum.getState().setPointer(null);
        useStratum.getState().setCursor(null);
      },
      // GPU memory pressure (common on mobile Safari) can drop the WebGL context. Report
      // it instead of leaving a frozen canvas.
      onContextLost: () =>
        useStratum.getState().setRenderError("The 3D graphics context was lost (often caused by memory pressure)."),
    });
    // Panels and orientation changes resize the globe container; re-render immediately.
    this.resizeObserver = new ResizeObserver(() => {
      if (this.viewer.isDestroyed()) return;
      this.viewer.resize();
      scene.requestRender();
    });
    this.resizeObserver.observe(container);

    this.handler = new ScreenSpaceEventHandler(scene.canvas);
    this.handler.setInputAction((m: { endPosition: Cartesian2 }) => {
      this.pendingMove = m.endPosition;
      if (!this.rafId) this.rafId = requestAnimationFrame(() => this.processMove());
    }, ScreenSpaceEventType.MOUSE_MOVE);
    this.handler.setInputAction((m: { position: Cartesian2 }) => this.handleClick(m.position), ScreenSpaceEventType.LEFT_CLICK);
    this.handler.setInputAction((m: { position: Cartesian2 }) => {
      const id = this.pickEntity(m.position);
      if (id) this.flyToEntity(id);
    }, ScreenSpaceEventType.LEFT_DOUBLE_CLICK);

    const reportCamera = () => {
      const h = camera.positionCartographic.height;
      useStratum.getState().setCameraHeight(h);
      for (const [, r] of this.layers?.loaded() ?? []) if (isIntelRenderer(r)) r.onCamera(h);
    };
    camera.changed.addEventListener(reportCamera);
    camera.moveEnd.addEventListener(reportCamera);
    reportCamera();

    const store = useStratum.getState;
    this.layers = new LayerManager({
      create: (m, signal) =>
        createRenderer(
          m,
          {
            client: this.client,
            onEntities: (layerId, data) => store().addEntities(layerId, data.entities, data.observations),
            series: seriesStore,
            polygons: (layerId, signal) => this.polygonRenderer(layerId, signal),
            state: () => analysisState(),
            onEventInfo: (layerId, info) => store().setEventInfo(layerId, info),
            intel: intelStore,
            entityPoint: (id) => store().entities.get(id)?.label_point,
            cameraHeight: () => camera.positionCartographic.height,
          },
          signal,
        ),
      attach: async (r, onStatus, signal) => {
        await r.attach(this.viewer, onStatus, signal);
        if (isEntityRenderer(r)) {
          r.setHighlight(store().hoveredId, store().selectedId);
          if (r instanceof EntityPolygonLayerRenderer) r.setCompared(compareColors());
        }
      },
      report: (id, status, message) => store().setLayer(id, { status, message }),
      current: (id) => store().layers[id],
      onRelease: (id) => {
        store().removeEntities(id);
        if (!this.viewer.isDestroyed()) scene.requestRender();
      },
    });

    // Keep renderers in sync with store state (visibility, opacity, highlight). Showing a
    // layer that is not loaded starts its load; hiding a loading layer cancels it.
    this.unsub.push(
      useStratum.subscribe((s, prev) => {
        if (s.layers !== prev.layers) {
          for (const [id, ls] of Object.entries(s.layers)) {
            const p = prev.layers[id];
            if (!p || !this.layers.has(id)) continue; // initial state: handled by start()
            if (p.visible !== ls.visible) {
              if (ls.visible) void this.layers.show(id);
              else this.layers.hide(id);
            }
            if (p.opacity !== ls.opacity) this.layers.setOpacity(id, ls.opacity);
          }
        }
        if (s.hoveredId !== prev.hoveredId || s.selectedId !== prev.selectedId) {
          for (const [, r] of this.layers.loaded()) if (isEntityRenderer(r)) r.setHighlight(s.hoveredId, s.selectedId);
        }
        if (s.hoveredId !== prev.hoveredId || s.hoveredEvent !== prev.hoveredEvent || s.hoveredIntel !== prev.hoveredIntel) {
          scene.canvas.style.cursor = s.hoveredId || s.hoveredEvent || s.hoveredIntel ? "pointer" : "";
        }
        if (s.compare !== prev.compare) {
          const colors = compareColors();
          for (const [, r] of this.layers.loaded()) if (r instanceof EntityPolygonLayerRenderer) r.setCompared(colors);
        }
        if (
          s.indicator !== prev.indicator || s.scale !== prev.scale || s.time.year !== prev.time.year ||
          s.seriesVersion !== prev.seriesVersion || s.seismic !== prev.seismic || s.compare !== prev.compare ||
          s.selectedEvent !== prev.selectedEvent || s.hoveredEvent !== prev.hoveredEvent ||
          s.intelTime.window !== prev.intelTime.window || s.intelFilter !== prev.intelFilter || s.intelVersion !== prev.intelVersion ||
          s.selectedIntel !== prev.selectedIntel || s.hoveredIntel !== prev.hoveredIntel
        ) {
          const a = analysisState();
          for (const [, r] of this.layers.loaded()) if (isAnalysisRenderer(r)) r.sync(a);
          scene.requestRender();
        }
      }),
    );
  }

  /**
   * Register the catalogue. Layers visible by default load now, each isolated from the
   * others' failures; the rest load when first shown (or via `requestLayer`).
   */
  loadLayers(manifests: LayerManifest[]): Promise<void> {
    return this.layers.start(manifests);
  }

  /** Explicitly load a layer (e.g. retry after a failure) without changing its visibility. */
  requestLayer(id: string): Promise<void> {
    return this.layers.ensure(id);
  }

  /** Load (if needed) a polygon layer, e.g. the geometry a choropleth recolours. */
  /** Summary of an intelligence layer's last draw (tests and diagnostics), or null if not loaded. */
  intelSummary(layerId: string): IntelEventLayerRenderer["summary"] | null {
    for (const [id, r] of this.layers.loaded()) if (id === layerId && r instanceof IntelEventLayerRenderer) return { ...r.summary };
    return null;
  }

  private async polygonRenderer(layerId: string, signal?: AbortSignal): Promise<EntityPolygonLayerRenderer> {
    await this.layers.ensure(layerId);
    signal?.throwIfAborted();
    for (const [id, r] of this.layers.loaded()) if (id === layerId && r instanceof EntityPolygonLayerRenderer) return r;
    throw new Error(`geometry layer ${layerId} is not available`);
  }

  private pick(pos: Cartesian2): Hit {
    const none: Hit = { entity: null, event: null, intel: null };
    const picked = this.viewer.scene.pick(pos);
    if (!picked) return none;
    const visible = useStratum.getState().layers;
    for (const [id, r] of this.layers.loaded()) {
      if (isIntelRenderer(r) && visible[id]?.visible) {
        const hit = r.intelFromPick(picked);
        if (hit) return { ...none, intel: { layerId: id, hit } };
      }
      if (isEventRenderer(r) && visible[id]?.visible) {
        const ev = r.eventFromPick(picked);
        if (ev) return { ...none, event: { layerId: id, event: ev } };
      }
    }
    // Point entities (infrastructure) sit above country polygons: check them first.
    const entityRenderers = [...this.layers.loaded()].filter(([, r]) => isEntityRenderer(r) && r.isShown())
      .sort(([, a], [, b]) => b.manifest.display.z_index - a.manifest.display.z_index);
    for (const [, r] of entityRenderers) {
      if (!isEntityRenderer(r)) continue;
      const eid = r.entityIdFromPick(picked);
      if (eid) return { ...none, entity: eid };
    }
    return none;
  }

  private pickEntity(pos: Cartesian2): string | null {
    return this.pick(pos).entity;
  }

  private processMove() {
    this.rafId = 0;
    const pos = this.pendingMove;
    if (!pos || this.viewer.isDestroyed()) return;
    const store = useStratum.getState();
    // Touch drags rotate the globe; there is no hover state on touch screens.
    if (this.input.isTouch) return;
    const cart = this.viewer.camera.pickEllipsoid(pos, this.viewer.scene.globe.ellipsoid);
    if (cart) {
      const c = Cartographic.fromCartesian(cart);
      store.setCursor({ lon: CMath.toDegrees(c.longitude), lat: CMath.toDegrees(c.latitude) });
    } else store.setCursor(null);
    const hit: Hit = cart ? this.pick(pos) : { entity: null, event: null, intel: null };
    store.setHoveredEvent(hit.event);
    store.setHoveredIntel(hit.intel ? toHovered(hit.intel.layerId, hit.intel.hit) : null);
    store.setHovered(hit.event || hit.intel ? null : hit.entity);
    store.setPointer(hit.entity || hit.event || hit.intel ? { x: pos.x, y: pos.y } : null);
  }

  private cursorAt(pos: Cartesian2) {
    const cart = this.viewer.camera.pickEllipsoid(pos, this.viewer.scene.globe.ellipsoid);
    if (!cart) return null;
    const c = Cartographic.fromCartesian(cart);
    return { lon: CMath.toDegrees(c.longitude), lat: CMath.toDegrees(c.latitude) };
  }

  private handleClick(pos: Cartesian2) {
    const hit = this.pick(pos);
    const store = useStratum.getState();
    if (hit.intel) {
      if (this.input.isTouch) store.setCursor(this.cursorAt(pos));
      const { layerId, hit: h } = hit.intel;
      if (h.kind === "event") store.setSelectedIntel({ layerId, event: h.event });
      else if (h.kind === "cluster") flyToBBox(this.viewer, h.bbox);
      else {
        // A country-level count opens the feed for that country (records have no point to show).
        store.setIntelFilter({ countries: [h.countryId] });
        store.setLeftPanel("intel");
      }
      return;
    }
    if (hit.event) {
      if (this.input.isTouch) store.setCursor(this.cursorAt(pos));
      store.setSelectedEvent(hit.event);
      return;
    }
    const id = hit.entity;
    if (this.input.isTouch) {
      // On touch, the status bar shows the tapped location, and a double tap on the
      // same entity frames it (mirrors double-click on desktop).
      store.setCursor(this.cursorAt(pos));
      store.setHovered(null);
      const now = performance.now();
      if (id && this.lastTap && this.lastTap.id === id && now - this.lastTap.t < 350) {
        this.flyToEntity(id);
        this.lastTap = null;
      } else {
        this.lastTap = id ? { id, t: now } : null;
      }
    }
    store.setSelected(id);
  }

  flyToEntity(id: string, mode: "focus" | "extent" = "focus") {
    const e = useStratum.getState().entities.get(id);
    const box = (mode === "focus" ? e?.focus_bbox ?? e?.bbox : e?.bbox) as BBox | undefined;
    if (box) flyToBBox(this.viewer, box);
    else if (e?.label_point) flyToPoint(this.viewer, e.label_point[0], e.label_point[1]); // point entities (ports, chokepoints)
  }

  flyToLocation(lon: number, lat: number) {
    flyToPoint(this.viewer, lon, lat);
  }

  home() {
    flyHome(this.viewer);
  }

  destroy() {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.input.dispose();
    this.unsub.forEach((u) => u());
    this.layers.destroy();
    this.handler.destroy();
    if (!this.viewer.isDestroyed()) this.viewer.destroy();
  }
}

interface Hit {
  entity: string | null;
  event: SelectedEvent | null;
  intel: { layerId: string; hit: IntelPick } | null;
}

function toHovered(layerId: string, h: IntelPick): import("../state/store").HoveredIntel {
  if (h.kind === "event") return { kind: "event", layerId, event: h.event };
  if (h.kind === "cluster") return { kind: "cluster", layerId, count: h.count, mixed: h.mixed };
  return { kind: "country", layerId, countryId: h.countryId, count: h.count };
}

/** Snapshot of the state analysis renderers follow. */
function analysisState(): AnalysisSync {
  const s = useStratum.getState();
  return {
    indicator: s.indicator, scale: s.scale, year: s.time.year, seriesVersion: s.seriesVersion, seismic: s.seismic,
    compare: s.compare, selectedEventId: s.selectedEvent?.event.id ?? null, hoveredEventId: s.hoveredEvent?.event.id ?? null,
    intelWindow: s.intelTime.window, intelFilter: s.intelFilter, intelVersion: s.intelVersion,
    selectedIntelId: s.selectedIntel?.event.id ?? null,
    hoveredIntelId: s.hoveredIntel?.kind === "event" ? s.hoveredIntel.event.id : null,
  };
}

/** Border colours of countries in the comparison workspace (by their stable slot). */
function compareColors(): Map<string, string> {
  const { compare, compareSlots } = useStratum.getState();
  return new Map(compare.map((id) => [id, COMPARE_COLORS[compareSlots[id] ?? 0]!]));
}

let engine: GlobeEngine | null = null;
export const getEngine = () => engine;
export const setEngine = (e: GlobeEngine | null) => {
  engine = e;
};
