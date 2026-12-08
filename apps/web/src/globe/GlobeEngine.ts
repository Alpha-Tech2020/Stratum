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
import type { DataClient } from "../data/client";
import type { BBox, LayerManifest } from "../data/types";
import { useStratum } from "../state/store";
import { flyHome, flyToBBox, HOME } from "./camera";
import { LayerManager } from "./layers/LayerManager";
import { createRenderer } from "./layers/registry";
import { isEntityRenderer } from "./layers/types";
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

    const reportCamera = () => useStratum.getState().setCameraHeight(camera.positionCartographic.height);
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
          },
          signal,
        ),
      attach: async (r, onStatus, signal) => {
        await r.attach(this.viewer, onStatus, signal);
        if (isEntityRenderer(r)) r.setHighlight(store().hoveredId, store().selectedId);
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
          scene.canvas.style.cursor = s.hoveredId ? "pointer" : "";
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

  private pickEntity(pos: Cartesian2): string | null {
    const picked = this.viewer.scene.pick(pos);
    if (!picked) return null;
    const visible = useStratum.getState().layers;
    for (const [id, r] of this.layers.loaded()) {
      if (isEntityRenderer(r) && visible[id]?.visible) {
        const eid = r.entityIdFromPick(picked);
        if (eid) return eid;
      }
    }
    return null;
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
    store.setHovered(cart ? this.pickEntity(pos) : null);
  }

  private cursorAt(pos: Cartesian2) {
    const cart = this.viewer.camera.pickEllipsoid(pos, this.viewer.scene.globe.ellipsoid);
    if (!cart) return null;
    const c = Cartographic.fromCartesian(cart);
    return { lon: CMath.toDegrees(c.longitude), lat: CMath.toDegrees(c.latitude) };
  }

  private handleClick(pos: Cartesian2) {
    const id = this.pickEntity(pos);
    const store = useStratum.getState();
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

let engine: GlobeEngine | null = null;
export const getEngine = () => engine;
export const setEngine = (e: GlobeEngine | null) => {
  engine = e;
};
