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
import { createRenderer } from "./layers/registry";
import { isEntityRenderer, type LayerRenderer } from "./layers/types";

// STRATUM runs without Cesium ion. Clear the default token so nothing is requested from ion.
Ion.defaultAccessToken = "";

/**
 * Owns the Cesium Viewer and all layer renderers. React components talk to it via the
 * store and the small imperative API below; Cesium never re-renders through React.
 */
export class GlobeEngine {
  readonly viewer: Viewer;
  private readonly handler: ScreenSpaceEventHandler;
  private readonly renderers = new Map<string, LayerRenderer>();
  private readonly unsub: (() => void)[] = [];
  private pendingMove?: Cartesian2;
  private rafId = 0;
  /** Last pointer type seen on the canvas: touch input has no hover, so it is handled differently. */
  private pointerType: string = "mouse";
  private lastTap: { id: string; t: number } | null = null;
  private resizeObserver?: ResizeObserver;
  private readonly domListeners: [EventTarget, string, EventListener][] = [];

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

    const canvas = scene.canvas;
    const listen = (target: EventTarget, type: string, fn: EventListener) => {
      target.addEventListener(type, fn, { passive: true } as AddEventListenerOptions);
      this.domListeners.push([target, type, fn]);
    };
    listen(canvas, "pointerdown", (e) => (this.pointerType = (e as PointerEvent).pointerType || "mouse"));
    listen(canvas, "pointermove", (e) => (this.pointerType = (e as PointerEvent).pointerType || "mouse"));
    // GPU memory pressure (common on mobile Safari) can drop the WebGL context. Report it
    // instead of leaving a frozen canvas.
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      useStratum.getState().setRenderError("The 3D graphics context was lost (often caused by memory pressure).");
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
    scene.canvas.addEventListener("mouseleave", () => {
      useStratum.getState().setHovered(null);
      useStratum.getState().setCursor(null);
    });

    const reportCamera = () => useStratum.getState().setCameraHeight(camera.positionCartographic.height);
    camera.changed.addEventListener(reportCamera);
    camera.moveEnd.addEventListener(reportCamera);
    reportCamera();

    // Keep renderers in sync with store state (visibility, opacity, highlight).
    this.unsub.push(
      useStratum.subscribe((s, prev) => {
        if (s.layers !== prev.layers) {
          for (const [id, ls] of Object.entries(s.layers)) {
            const p = prev.layers[id];
            const r = this.renderers.get(id);
            if (!r) continue;
            if (!p || p.visible !== ls.visible) r.setVisible(ls.visible);
            if (!p || p.opacity !== ls.opacity) r.setOpacity(ls.opacity);
          }
        }
        if (s.hoveredId !== prev.hoveredId || s.selectedId !== prev.selectedId) {
          for (const r of this.renderers.values()) if (isEntityRenderer(r)) r.setHighlight(s.hoveredId, s.selectedId);
          scene.canvas.style.cursor = s.hoveredId ? "pointer" : "";
        }
      }),
    );
  }

  /** Instantiate renderers for every manifest; failures are isolated per layer. */
  async loadLayers(manifests: LayerManifest[]) {
    const store = useStratum.getState;
    await Promise.all(
      [...manifests]
        .sort((a, b) => a.display.z_index - b.display.z_index)
        .map(async (m) => {
          store().setLayer(m.id, { status: "loading", message: undefined });
          try {
            const renderer = await createRenderer(m, {
              client: this.client,
              onEntities: (layerId, data) => store().addEntities(layerId, data.entities, data.observations),
            });
            if (this.viewer.isDestroyed()) return;
            this.renderers.set(m.id, renderer);
            const ls = store().layers[m.id];
            await renderer.attach(this.viewer, (status, message) => store().setLayer(m.id, { status, message }));
            if (ls) {
              renderer.setVisible(store().layers[m.id]?.visible ?? ls.visible);
              renderer.setOpacity(store().layers[m.id]?.opacity ?? ls.opacity);
            }
            if (isEntityRenderer(renderer)) renderer.setHighlight(store().hoveredId, store().selectedId);
          } catch (e) {
            console.error(`[stratum] layer ${m.id} failed`, e);
            store().setLayer(m.id, { status: "error", message: (e as Error).message });
          }
        }),
    );
  }

  private pickEntity(pos: Cartesian2): string | null {
    const picked = this.viewer.scene.pick(pos);
    if (!picked) return null;
    const visible = useStratum.getState().layers;
    for (const [id, r] of this.renderers) {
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
    if (this.pointerType === "touch") return;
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
    if (this.pointerType === "touch") {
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
    for (const [target, type, fn] of this.domListeners) target.removeEventListener(type, fn);
    this.unsub.forEach((u) => u());
    for (const r of this.renderers.values()) r.destroy();
    this.handler.destroy();
    if (!this.viewer.isDestroyed()) this.viewer.destroy();
  }
}

let engine: GlobeEngine | null = null;
export const getEngine = () => engine;
export const setEngine = (e: GlobeEngine | null) => {
  engine = e;
};
