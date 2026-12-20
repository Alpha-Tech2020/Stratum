import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  Color,
  DirectionalLight,
  Ion,
  Math as CMath,
  JulianDate,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  SkyBox,
  SunLight,
  Viewer,
} from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { COMPARE_COLORS } from "../analysis/scale";
import type { DataClient } from "../data/client";
import { entityRegistry, intelStore, seriesStore } from "../data/runtime";
import type { BBox, LayerManifest } from "../data/types";
import { useStratum, type SelectedEvent } from "../state/store";
import { flyHome, flyToBBox, HOME, flyToPoint, NO_INSETS, selectionIntent, type FlightOptions, type Insets } from "./camera";
import { LIGHTING_FADE_IN, LIGHTING_FADE_OUT, MODES, NIGHT_LIGHTS_GRADE, presentationLightDirection, QUALITY, resolutionScale } from "./presentation";
import { RasterLayerRenderer } from "./layers/RasterLayerRenderer";
import { GLOBE_COLORS, prefersReducedMotion } from "../design/tokens";
import { LayerManager } from "./layers/LayerManager";
import { createRenderer } from "./layers/registry";
import { EntityPolygonLayerRenderer } from "./layers/EntityPolygonLayerRenderer";
import { IntelEventLayerRenderer } from "./layers/IntelEventLayerRenderer";
import { isAnalysisRenderer, isEntityRenderer, isEventRenderer, isIntelRenderer, type AnalysisSync, type IntelPick } from "./layers/types";
import { CanvasInput } from "./pointerInput";

// STRATUM runs without Cesium ion. Clear the default token so nothing is requested from ion.
Ion.defaultAccessToken = "";

/** Night-lights imagery layer, shown by the Cinematic (night side) and Night visual modes. */
export const NIGHT_LAYER = "nasa-black-marble";
/** Ocean-depth layer, graded separately (it shows only under Blue Marble NG's deep-ocean fill). */
export const OCEAN_LAYER = "nasa-blue-marble-bathymetry";

/** The last automated framing, so it can be repeated when panels change the visible area. */
type Framing = { kind: "entity"; id: string; mode: "focus" | "extent" } | { kind: "point"; lon: number; lat: number; height: number } | { kind: "home" };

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
  private insets: Insets = NO_INSETS;
  private framing: Framing | null = null;
  /** The user moved the camera since the last automated framing: do not re-frame for them. */
  private userMoved = false;
  /** Scene time for sun lighting: the moment the app loaded (shown in Display), not a live feed. */
  sunTime = JulianDate.now();
  private readonly skyBox: SkyBox;
  /** Real Sun position at `sunTime` (Sunlight "solar"). */
  private readonly solarLight = new SunLight();
  /** Key light that follows the camera (Sunlight "presentation", ADR-040). */
  private readonly keyLight = new DirectionalLight({ direction: new Cartesian3(0, 0, -1) });
  private readonly onUserInput = () => {
    this.userMoved = true;
    // User interaction always wins over automated camera movement. The flight state is
    // cleared here rather than left to Cesium's cancel callback, so it is never stale.
    const st = useStratum.getState();
    if (st.cameraFlying) this.cancelFlight();
    if (st.autoRotate) st.setAutoRotate(false);
  };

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
    scene.backgroundColor = Color.fromCssColorString(GLOBE_COLORS.space);
    scene.globe.baseColor = Color.fromCssColorString("#0b1118");
    // Sun lighting uses the scene clock, frozen at load time (requestRenderMode, no animation).
    this.viewer.clock.currentTime = this.sunTime;
    this.viewer.clock.shouldAnimate = false;
    scene.globe.lightingFadeOutDistance = LIGHTING_FADE_OUT;
    scene.globe.lightingFadeInDistance = LIGHTING_FADE_IN;
    scene.globe.dynamicAtmosphereLighting = true;
    // Sparse starfield: only the brightest stars of CesiumJS's Tycho-2 sky box
    // (scripts/derive-starfield.py). No sun disc or moon is drawn; the light needs neither.
    const sky = (face: string) => `${import.meta.env.BASE_URL}sky/stars_${face}.jpg`;
    this.skyBox = new SkyBox({
      sources: { positiveX: sky("px"), negativeX: sky("mx"), positiveY: sky("py"), negativeY: sky("my"), positiveZ: sky("pz"), negativeZ: sky("mz") },
    });
    // The key light is re-aimed before each rendered frame (only frames that render anyway).
    scene.preRender.addEventListener(() => {
      if (scene.light !== this.keyLight) return;
      const d = presentationLightDirection(camera.positionWC, camera.rightWC, camera.upWC);
      Cartesian3.fromElements(d.x, d.y, d.z, this.keyLight.direction);
    });
    scene.screenSpaceCameraController.minimumZoomDistance = 2_000;
    scene.screenSpaceCameraController.maximumZoomDistance = 45_000_000;
    this.viewer.cesiumWidget.screenSpaceEventHandler.removeInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
    camera.setView({ destination: Cartesian3.fromDegrees(HOME.lon, HOME.lat, HOME.height) });
    camera.percentageChanged = 0.01;

    // Pixel density follows the graphics quality setting (applyPresentation).
    this.viewer.useBrowserRecommendedResolution = false;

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
    for (const t of ["pointerdown", "wheel", "touchstart"] as const) scene.canvas.addEventListener(t, this.onUserInput, { passive: true });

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

    const reportCamera = (settled: boolean) => {
      const h = camera.positionCartographic.height;
      useStratum.getState().setCameraHeight(h);
      useStratum.getState().setCameraHeading(Math.round(CMath.toDegrees(camera.heading)) % 360);
      for (const [, r] of this.layers?.loaded() ?? []) {
        if (isIntelRenderer(r)) r.onCamera(h, settled);
        else if (settled && r instanceof EntityPolygonLayerRenderer) r.setCameraHeight(h);
      }
    };
    camera.changed.addEventListener(() => reportCamera(false));
    camera.moveEnd.addEventListener(() => reportCamera(true));
    reportCamera(false);

    const store = useStratum.getState;
    this.layers = new LayerManager({
      create: (m, signal) =>
        createRenderer(
          m,
          {
            client: this.client,
            onEntities: (layerId, data) => {
              store().addObservations(data.observations);
              entityRegistry.contribute(layerId, data.entities);
            },
            series: seriesStore,
            polygons: (layerId, signal) => this.polygonRenderer(layerId, signal),
            state: () => analysisState(),
            onEventInfo: (layerId, info) => store().setEventInfo(layerId, info),
            intel: intelStore,
            entityPoint: (id) => entityRegistry.get(id)?.label_point,
            cameraHeight: () => camera.positionCartographic.height,
          },
          signal,
        ),
      attach: async (r, onStatus, signal) => {
        await r.attach(this.viewer, onStatus, signal);
        this.styleRenderer(r);
        if (isEntityRenderer(r)) {
          r.setHighlight(store().hoveredId, store().selectedId);
          if (r instanceof EntityPolygonLayerRenderer) r.setCompared(compareColors());
        }
      },
      report: (id, status, message) => store().setLayer(id, { status, message }),
      current: (id) => store().layers[id],
      onRelease: (id) => {
        store().forgetEntities(entityRegistry.withdraw(id));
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
        // The one place where selection moves the camera (hover never does).
        const intent = selectionIntent(prev, s, (id) => (entityRegistry.get(id)?.kind ?? id.split(":")[0]) === "adm0");
        if (intent?.kind === "frame") this.flyToEntity(intent.id, "focus");
        else if (intent?.kind === "home") this.home();
        if (s.hoveredId !== prev.hoveredId || s.selectedId !== prev.selectedId) {
          for (const [, r] of this.layers.loaded()) if (isEntityRenderer(r)) r.setHighlight(s.hoveredId, s.selectedId);
        }
        if (s.hoveredId !== prev.hoveredId || s.hoveredEvent !== prev.hoveredEvent || s.hoveredIntel !== prev.hoveredIntel) {
          scene.canvas.style.cursor = s.hoveredId || s.hoveredEvent || s.hoveredIntel ? "pointer" : "";
        }
        if (
          s.visualMode !== prev.visualMode || s.quality !== prev.quality || s.nightLights !== prev.nightLights ||
          s.sunlight !== prev.sunlight || s.countryLabels !== prev.countryLabels
        ) this.applyPresentation();
        if (s.autoRotate !== prev.autoRotate) this.setRotation(s.autoRotate);
        if (s.compare !== prev.compare) {
          const colors = compareColors();
          for (const [, r] of this.layers.loaded()) if (r instanceof EntityPolygonLayerRenderer) r.setCompared(colors);
        }
        if (
          s.indicator !== prev.indicator || s.scale !== prev.scale || s.classification !== prev.classification || s.studyArea !== prev.studyArea || s.time.year !== prev.time.year ||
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
    this.applyPresentation();
  }

  /** Apply the visual mode and graphics quality (presentation only; data and layers are untouched). */
  applyPresentation() {
    const { visualMode, quality, sunlight } = useStratum.getState();
    const mode = MODES[visualMode];
    const q = QUALITY[quality];
    const { scene } = this.viewer;
    const globe = scene.globe;
    scene.backgroundColor = Color.fromCssColorString(mode.background);
    globe.baseColor = Color.fromCssColorString(mode.globeBase);
    globe.enableLighting = mode.lighting;
    // Light source: the camera-following key light, or the real Sun at sunTime (ADR-040).
    const solar = sunlight === "solar";
    scene.light = solar ? this.solarLight : this.keyLight;
    globe.dynamicAtmosphereLightingFromSun = solar;
    globe.showGroundAtmosphere = mode.groundAtmosphere;
    scene.fog.enabled = mode.fog;
    scene.skyBox = mode.stars ? this.skyBox : (undefined as unknown as SkyBox);
    if (scene.skyAtmosphere) {
      scene.skyAtmosphere.show = mode.sky.show;
      scene.skyAtmosphere.brightnessShift = mode.sky.brightnessShift;
      scene.skyAtmosphere.saturationShift = mode.sky.saturationShift;
      scene.skyAtmosphere.hueShift = mode.sky.hueShift;
      scene.skyAtmosphere.atmosphereLightIntensity = mode.atmosphereLightIntensity;
      scene.skyAtmosphere.perFragmentAtmosphere = q.perFragmentAtmosphere;
    }
    // ground haze follows the sky grading, so the limb and the surface agree
    globe.atmosphereSaturationShift = mode.sky.saturationShift;
    globe.atmosphereBrightnessShift = mode.sky.brightnessShift * 0.5;
    this.viewer.resolutionScale = resolutionScale(window.devicePixelRatio || 1, q);
    scene.postProcessStages.fxaa.enabled = q.fxaa;
    try {
      scene.msaaSamples = (scene as unknown as { context?: { webgl2?: boolean } }).context?.webgl2 ? q.msaa : 1;
    } catch {
      /* MSAA unsupported: keep the default */
    }
    globe.maximumScreenSpaceError = q.maximumScreenSpaceError;
    globe.tileCacheSize = q.tileCacheSize;
    // Night lights: the modes that use them show the layer; Analytical hides it.
    const night = useStratum.getState().layers[NIGHT_LAYER];
    // Night mode is an explicit choice of night lights; in Cinematic they are opt-in.
    const wantNight = mode.nightLights === "full" || (mode.nightLights === "night-side" && useStratum.getState().nightLights);
    if (night && night.visible !== wantNight) useStratum.getState().setLayer(NIGHT_LAYER, { visible: wantNight });
    for (const [, r] of this.layers?.loaded() ?? []) this.styleRenderer(r);
    scene.requestRender();
  }

  /** Mode-dependent styling of one renderer (imagery grading, borders, labels). */
  private styleRenderer(r: import("./layers/types").LayerRenderer) {
    const mode = MODES[useStratum.getState().visualMode];
    if (r instanceof RasterLayerRenderer) {
      if (r.manifest.id === NIGHT_LAYER) {
        r.setGrade(NIGHT_LIGHTS_GRADE, mode.nightLights === "night-side" ? "night-side" : "full");
      } else r.setGrade(r.manifest.id === OCEAN_LAYER ? mode.ocean : mode.imagery);
    } else if (r instanceof EntityPolygonLayerRenderer) {
      r.setStyle({
        stroke: mode.borders.stroke, alpha: mode.borders.alpha, fillAlpha: mode.borders.fillAlpha,
      });
      r.setCameraHeight(this.viewer.camera.positionCartographic.height);
      r.setLabels(useStratum.getState().countryLabels);
    }
  }

  /** Screen margins covered by floating UI (sheets, search): automated framing avoids them. */
  setInsets(insets: Insets) {
    const prev = this.insets;
    if (prev.top === insets.top && prev.right === insets.right && prev.bottom === insets.bottom && prev.left === insets.left) return;
    this.insets = insets;
    // Keep the selection in view when a panel or sheet changes the visible area, unless the
    // user has moved the camera themselves since it was framed.
    const f = this.framing;
    const st = useStratum.getState();
    if (!f || this.userMoved) return;
    const stillSelected = f.kind === "home" || (f.kind === "entity" ? st.selectedId === f.id : !!st.selectedIntel || !!st.selectedEvent || !!st.selectedId);
    if (!stillSelected) return;
    // A flight under way is retargeted (it continues from where the camera is now).
    this.reframe(f, st.cameraFlying ? undefined : 0.5);
  }

  getInsets(): Insets {
    return this.insets;
  }

  private flightSeq = 0;

  private flight(extra: Partial<FlightOptions> = {}): FlightOptions {
    // Starting a flight cancels the previous one; only the latest flight's end clears the flag.
    const seq = ++this.flightSeq;
    const done = () => seq === this.flightSeq && useStratum.getState().setCameraFlying(false);
    this.userMoved = false;
    useStratum.getState().setCameraFlying(true);
    return { insets: this.insets, instant: prefersReducedMotion(), onComplete: done, onCancel: done, ...extra };
  }

  private reframe(f: Framing, duration?: number) {
    if (f.kind === "entity") this.flyToEntity(f.id, f.mode, duration);
    else if (f.kind === "home") this.home(duration);
    else this.flyToLocation(f.lon, f.lat, f.height, duration);
  }

  /** Stop an automated flight where it is (also happens on any user input on the globe). */
  cancelFlight() {
    this.flightSeq++;
    this.viewer.camera.cancelFlight();
    useStratum.getState().setCameraFlying(false);
  }

  /**
   * Register the catalogue. Layers visible by default load now, each isolated from the
   * others' failures; the rest load when first shown (or via `requestLayer`).
   */
  loadLayers(manifests: LayerManifest[]): Promise<void> {
    this.applyPresentation(); // the mode decides whether night-lights imagery starts visible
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
      else if (h.kind === "cluster") {
        this.framing = null;
        flyToBBox(this.viewer, h.bbox, this.flight());
      }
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

  flyToEntity(id: string, mode: "focus" | "extent" = "focus", duration?: number) {
    const e = entityRegistry.get(id);
    const box = (mode === "focus" ? e?.focus_bbox ?? e?.bbox : e?.bbox) as BBox | undefined;
    if (box) {
      flyToBBox(this.viewer, box, this.flight({ duration }));
      this.framing = { kind: "entity", id, mode };
    } else if (e?.label_point) {
      // point entities (ports, chokepoints)
      flyToPoint(this.viewer, e.label_point[0], e.label_point[1], 1_200_000, this.flight({ duration }));
      this.framing = { kind: "point", lon: e.label_point[0], lat: e.label_point[1], height: 1_200_000 };
    }
  }

  flyToLocation(lon: number, lat: number, height = 1_800_000, duration?: number) {
    flyToPoint(this.viewer, lon, lat, height, this.flight({ duration }));
    this.framing = { kind: "point", lon, lat, height };
  }

  /** The planetary view (start-up position, north up, looking down), centred in the visible area. */
  home(duration?: number) {
    flyHome(this.viewer, this.flight({ duration }));
    this.framing = { kind: "home" };
  }

  /**
   * Zoom along the view direction by a factor of the camera height (< 1 in, > 1 out), as a
   * short flight that any input interrupts. It is the user's own move: no reframing after.
   */
  zoomBy(factor: number) {
    const cam = this.viewer.camera;
    const h = cam.positionCartographic.height;
    const target = Math.min(45_000_000, Math.max(2_000, h * factor));
    const step = Cartesian3.multiplyByScalar(cam.direction, h - target, new Cartesian3());
    const destination = Cartesian3.add(cam.position, step, new Cartesian3());
    this.framing = null;
    const opts = this.flight({ duration: 0.45 });
    this.userMoved = true;
    cam.cancelFlight();
    cam.flyTo({
      destination,
      orientation: { heading: cam.heading, pitch: cam.pitch, roll: cam.roll },
      duration: opts.instant ? 0 : 0.45,
      complete: opts.onComplete,
      cancel: opts.onCancel,
    });
  }

  /** Turn the view back to north up (compass), keeping position and tilt. */
  resetNorth() {
    const cam = this.viewer.camera;
    const opts = this.flight({ duration: 0.5 });
    this.userMoved = true;
    cam.cancelFlight();
    cam.flyTo({
      destination: Cartesian3.clone(cam.position),
      orientation: { heading: 0, pitch: cam.pitch, roll: 0 },
      duration: opts.instant ? 0 : 0.5,
      complete: opts.onComplete,
      cancel: opts.onCancel,
    });
  }

  /** Outer rings of an entity (from whichever country layer holds it), for the inspector silhouette. */
  entityOutline(id: string): Float64Array[] | undefined {
    for (const [, r] of this.layers?.loaded() ?? []) {
      if (r instanceof EntityPolygonLayerRenderer) {
        const o = r.outline(id);
        if (o) return o;
      }
    }
    return undefined;
  }

  /** No imagery tile is waiting to load for the current view. */
  imagerySettled(): boolean {
    return this.viewer.scene.globe.tilesLoaded;
  }

  /** The current view, so a saved map can return to it. */
  viewpoint(): { lon: number; lat: number; height: number } {
    const c = this.viewer.camera.positionCartographic;
    return { lon: CMath.toDegrees(c.longitude), lat: CMath.toDegrees(c.latitude), height: c.height };
  }

  /**
   * Render one frame and copy it. The copy happens in the same task as the render, because the
   * WebGL drawing buffer is cleared afterwards. Throws if a remote image tainted the canvas.
   */
  capture(): HTMLCanvasElement {
    const { scene } = this.viewer;
    scene.render();
    const out = document.createElement("canvas");
    out.width = scene.canvas.width;
    out.height = scene.canvas.height;
    const ctx = out.getContext("2d");
    if (!ctx) throw new Error("2D canvas is unavailable");
    ctx.drawImage(scene.canvas, 0, 0);
    return out;
  }

  private rotateRaf = 0;
  /**
   * Slow planetary rotation (immersive mode only): about one turn in four minutes around
   * the Earth's axis. Never runs under reduced motion; any input stops it (onUserInput).
   */
  private setRotation(on: boolean) {
    cancelAnimationFrame(this.rotateRaf);
    this.rotateRaf = 0;
    if (!on || prefersReducedMotion()) {
      if (on) useStratum.getState().setAutoRotate(false);
      return;
    }
    this.cancelFlight();
    let last = performance.now();
    const tick = (t: number) => {
      if (this.viewer.isDestroyed() || !useStratum.getState().autoRotate) return;
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      this.viewer.camera.rotate(Cartesian3.UNIT_Z, -CMath.toRadians(1.5) * dt);
      this.viewer.scene.requestRender();
      this.rotateRaf = requestAnimationFrame(tick);
    };
    this.rotateRaf = requestAnimationFrame(tick);
  }

  destroy() {
    cancelAnimationFrame(this.rafId);
    cancelAnimationFrame(this.rotateRaf);
    this.resizeObserver?.disconnect();
    for (const t of ["pointerdown", "wheel", "touchstart"] as const) this.viewer.scene.canvas.removeEventListener(t, this.onUserInput);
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
    indicator: s.indicator, scale: s.scale, classification: s.classification, studyArea: s.studyArea, year: s.time.year, seriesVersion: s.seriesVersion, seismic: s.seismic,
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
