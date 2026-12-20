import { create } from "zustand";
import { CONTINUOUS, type Classification } from "../analysis/classify";
import type { Catalog } from "../data/client";
import type { GeoEntity, IntelEvent, LayerManifest, Observation, ScaleKind, StratumEvent } from "../data/types";
import type { EntityRegistry } from "../intel/registry";
import { EMPTY_FILTER, type IntelFilter } from "../intel/filter";
import type { Resolution, TimeWindow } from "../intel/time";
import { EntitySearchIndex } from "../search/searchIndex";
import type { EventLayerInfo } from "../globe/layers/EventPointLayerRenderer";
import { applyMotionAttr, applyQualityAttr, loadPrefs, savePrefs, type DisplayPrefs, type GraphicsQuality, type MotionPref, type Sunlight, type VisualMode } from "../design/preferences";

/** `idle` = not loaded (nothing fetched or held); layers load when shown. */
export type LayerStatus = "idle" | "loading" | "ready" | "degraded" | "error";

export interface LayerState {
  visible: boolean;
  opacity: number;
  status: LayerStatus;
  message?: string;
}

export type LeftPanel = "layers" | "analysis" | "intel" | "investigate" | "research" | "catalogue" | "sources" | "display" | null;
/** Compact layout: height of the bottom sheet (compact peek, medium, expanded). */
export type SheetDetent = "peek" | "half" | "full";
/**
 * Workspaces (top navigation). Explore is the globe with layers and profiles; the others
 * open their own panel. The tool rail opens tools (layers, catalogue, sources) within any
 * workspace, so the two never offer the same destination.
 */
export type Workspace = "explore" | "intel" | "analysis" | "investigate" | "research";
export const WORKSPACE_PANELS = ["intel", "analysis", "investigate", "research"] as const;
export type RightPanel = "inspector" | "compare";

/** The layer that renders WDI indicators as a choropleth. */
export const INDICATOR_LAYER = "wdi-indicators";
export const MAX_COMPARE = 4;

export interface TimeState {
  /** Shared temporal cursor: a whole year (annual observations), or null until a temporal layer sets it. */
  year: number | null;
  playing: boolean;
  /** Index into PLAYBACK_SPEEDS. */
  speed: number;
}

export interface SeismicFilter {
  minMagnitude: number;
  /** "year": events in the timeline year; "all": the layer's whole period. */
  window: "year" | "all";
}

export interface SelectedEvent {
  layerId: string;
  event: StratumEvent;
}

/** An intelligence event selected in the feed, on the globe or in a profile. */
export interface SelectedIntel {
  layerId: string;
  event: IntelEvent;
}

/** What the pointer is over on an intelligence layer (for the tooltip). */
export type HoveredIntel =
  | { kind: "event"; layerId: string; event: IntelEvent }
  | { kind: "cluster"; layerId: string; count: number; mixed: boolean }
  | { kind: "country"; layerId: string; countryId: string; count: number };

/**
 * Event-window state (UTC), independent of the annual indicator cursor `time.year`:
 * moving through event dates never changes the indicator year and vice versa.
 */
export interface IntelTimeState {
  /** [from, to) in ISO dates; null until an intelligence layer is shown. */
  window: TimeWindow | null;
  resolution: Resolution;
  /** "Latest" mode: the window follows the most recent data of the shown datasets. */
  followLatest: boolean;
  playing: boolean;
  /** Index into PLAYBACK_SPEEDS. */
  speed: number;
}

interface StratumState {
  catalogStatus: "loading" | "ready" | "error";
  catalogError?: string;
  catalog?: Catalog;
  layers: Record<string, LayerState>;

  /**
   * Read-only mirror of the records layers contributed to EntityRegistry, fed only by
   * `syncRegistry`. Nothing in the app reads it (use the registry hooks); it exists so the
   * migration can be rolled back, and goes in stage 5 (ADR-043).
   */
  entities: ReadonlyMap<string, GeoEntity>;
  /** Mirror, as above. */
  searchIndex: EntitySearchIndex;
  /** Observations bundled with entity layers, by entity id (never part of the entity record). */
  observations: Map<string, Observation[]>;

  hoveredId: string | null;
  selectedId: string | null;
  cursor: { lon: number; lat: number } | null;
  cameraHeight: number;
  apiStatus: "unknown" | "online" | "offline" | "disabled";
  renderError: string | null;
  compact: boolean;

  leftPanel: LeftPanel;
  rightPanel: RightPanel;
  searchFocusNonce: number;

  /** Selected indicator (variable id) shown by the choropleth, and its scale. */
  indicator: string | null;
  scale: ScaleKind | null;
  /** How the choropleth cuts values into classes. */
  classification: Classification;
  /** Countries the choropleth colours; null = every country. */
  studyArea: string[] | null;
  time: TimeState;
  /** Bumped when a lazily loaded series arrives (the data itself lives in SeriesStore). */
  seriesVersion: number;
  /** Countries in the comparison workspace (2-4 for a comparison). */
  compare: string[];
  /** Colour slot per compared country, kept while it stays in the comparison (colour follows the country). */
  compareSlots: Record<string, number>;
  compareBaseYear: number | null;
  seismic: SeismicFilter;
  selectedEvent: SelectedEvent | null;
  hoveredEvent: SelectedEvent | null;
  /** Counts and freshness of loaded event layers. */
  eventInfo: Record<string, EventLayerInfo>;
  /** Pointer position over the globe (mouse/pen only), for tooltips. */
  pointer: { x: number; y: number } | null;
  intelTime: IntelTimeState;
  intelFilter: IntelFilter;
  selectedIntel: SelectedIntel | null;
  hoveredIntel: HoveredIntel | null;
  /** Bumped when intelligence partitions arrive or fail (data lives in IntelEventStore). */
  intelVersion: number;
  /** Bumped when the entity registry changes (records live in EntityRegistry). */
  registryVersion: number;
  /** Presentation only (ADR-035): never changes data, layers, selection or time. */
  visualMode: VisualMode;
  nightLights: boolean;
  sunlight: Sunlight;
  countryLabels: boolean;
  quality: GraphicsQuality;
  motion: MotionPref;
  sheetDetent: SheetDetent;
  workspace: Workspace;
  /** Immersive mode: interface chrome hidden except exit, navigation and attribution. Presentation only. */
  immersive: boolean;
  /** Slow planetary rotation, offered only in immersive mode; stops on any input. */
  autoRotate: boolean;
  /** Camera heading in degrees (0 = north up), for the compass. */
  cameraHeading: number;
  /** An automated camera flight is in progress (user input cancels it). */
  cameraFlying: boolean;

  setCatalog(c: Catalog): void;
  setCatalogError(msg: string): void;
  setLayer(id: string, patch: Partial<LayerState>): void;
  /** Follow a change in EntityRegistry (called only by data/runtime.ts). */
  syncRegistry(registry: Pick<EntityRegistry, "places" | "placeIndex">): void;
  addObservations(observations: Observation[]): void;
  /** Drop observations, selection and comparison of entities the registry no longer holds. */
  forgetEntities(ids: string[]): void;
  setHovered(id: string | null): void;
  setSelected(id: string | null): void;
  setCursor(c: { lon: number; lat: number } | null): void;
  setCameraHeight(h: number): void;
  setCameraHeading(deg: number): void;
  setWorkspace(w: Workspace): void;
  setImmersive(on: boolean): void;
  setAutoRotate(on: boolean): void;
  setApiStatus(s: "online" | "offline" | "disabled"): void;
  setRenderError(msg: string | null): void;
  setCompact(c: boolean): void;
  setLeftPanel(p: LeftPanel): void;
  focusSearch(): void;
  setRightPanel(p: RightPanel): void;
  setIndicator(id: string | null): void;
  setScale(s: ScaleKind | null): void;
  setClassification(c: Classification): void;
  setStudyArea(ids: string[] | null): void;
  setYear(y: number | null): void;
  setPlaying(p: boolean): void;
  setSpeed(i: number): void;
  bumpSeries(): void;
  toggleCompare(id: string): void;
  removeCompare(id: string): void;
  clearCompare(): void;
  setCompareBaseYear(y: number | null): void;
  setSeismic(patch: Partial<SeismicFilter>): void;
  setSelectedEvent(e: SelectedEvent | null): void;
  setHoveredEvent(e: SelectedEvent | null): void;
  setPointer(p: { x: number; y: number } | null): void;
  setEventInfo(layerId: string, info: EventLayerInfo | null): void;
  setIntelWindow(window: TimeWindow | null, opts?: { followLatest?: boolean; resolution?: Resolution }): void;
  setIntelResolution(r: Resolution): void;
  setIntelPlaying(p: boolean): void;
  setIntelSpeed(i: number): void;
  setIntelFilter(patch: Partial<IntelFilter>): void;
  resetIntelFilter(): void;
  setSelectedIntel(e: SelectedIntel | null): void;
  setHoveredIntel(h: HoveredIntel | null): void;
  bumpIntel(): void;
  setVisualMode(m: VisualMode): void;
  setNightLights(on: boolean): void;
  setSunlight(s: Sunlight): void;
  setCountryLabels(on: boolean): void;
  setQuality(q: GraphicsQuality): void;
  setMotion(m: MotionPref): void;
  setSheetDetent(d: SheetDetent): void;
  setCameraFlying(f: boolean): void;
}

const prefs = loadPrefs();
const currentPrefs = (s: DisplayPrefs): DisplayPrefs =>
  ({ visualMode: s.visualMode, quality: s.quality, motion: s.motion, nightLights: s.nightLights, sunlight: s.sunlight, countryLabels: s.countryLabels });
applyMotionAttr(prefs.motion);
applyQualityAttr(prefs.quality);

export const useStratum = create<StratumState>((set, get) => ({
  catalogStatus: "loading",
  layers: {},
  entities: new Map(),
  observations: new Map(),
  searchIndex: new EntitySearchIndex([]),
  hoveredId: null,
  selectedId: null,
  cursor: null,
  cameraHeight: Number.NaN,
  apiStatus: "unknown",
  renderError: null,
  compact: false,
  leftPanel: "layers",
  rightPanel: "inspector",
  searchFocusNonce: 0,
  indicator: null,
  scale: null,
  classification: CONTINUOUS,
  studyArea: null,
  time: { year: null, playing: false, speed: 1 },
  seriesVersion: 0,
  compare: [],
  compareSlots: {},
  compareBaseYear: null,
  seismic: { minMagnitude: 4.5, window: "year" },
  selectedEvent: null,
  hoveredEvent: null,
  eventInfo: {},
  pointer: null,
  intelTime: { window: null, resolution: "month", followLatest: true, playing: false, speed: 1 },
  intelFilter: EMPTY_FILTER,
  selectedIntel: null,
  hoveredIntel: null,
  intelVersion: 0,
  registryVersion: 0,
  visualMode: prefs.visualMode,
  nightLights: prefs.nightLights,
  sunlight: prefs.sunlight,
  countryLabels: prefs.countryLabels,
  quality: prefs.quality,
  motion: prefs.motion,
  sheetDetent: "half",
  workspace: "explore",
  immersive: false,
  autoRotate: false,
  cameraHeading: 0,
  cameraFlying: false,

  setCatalog: (catalog) =>
    set({
      catalog,
      catalogStatus: "ready",
      layers: Object.fromEntries(
        catalog.manifests.map((m: LayerManifest) => [
          m.id,
          { visible: m.display.default_visible, opacity: m.display.default_opacity, status: "idle" as LayerStatus },
        ]),
      ),
    }),
  setCatalogError: (msg) => set({ catalogStatus: "error", catalogError: msg }),
  setLayer: (id, patch) => {
    const cur = get().layers[id];
    if (!cur) return;
    if ((Object.keys(patch) as (keyof LayerState)[]).every((k) => cur[k] === patch[k])) return; // unchanged: no update
    set({ layers: { ...get().layers, [id]: { ...cur, ...patch } } });
  },
  syncRegistry: (registry) =>
    set({
      registryVersion: get().registryVersion + 1,
      entities: new Map(registry.places()),
      searchIndex: registry.placeIndex(),
    }),
  addObservations: (observations) => {
    if (!observations.length) return;
    const obs = new Map(get().observations);
    for (const o of observations) obs.set(o.entity_id, [...(obs.get(o.entity_id) ?? []), o]);
    set({ observations: obs });
  },
  forgetEntities: (ids) => {
    if (!ids.length) return;
    const gone = new Set(ids);
    const obs = new Map(get().observations);
    for (const id of ids) obs.delete(id);
    const { hoveredId, selectedId } = get();
    set({
      observations: obs,
      hoveredId: hoveredId && gone.has(hoveredId) ? null : hoveredId,
      selectedId: selectedId && gone.has(selectedId) ? null : selectedId,
      compare: get().compare.filter((id) => !gone.has(id)),
      compareSlots: Object.fromEntries(Object.entries(get().compareSlots).filter(([id]) => !gone.has(id))),
    });
  },
  setHovered: (hoveredId) => get().hoveredId !== hoveredId && set({ hoveredId }),
  setSelected: (selectedId) =>
    set(selectedId ? { selectedId, selectedEvent: null, selectedIntel: null, rightPanel: "inspector" } : { selectedId }),
  setCursor: (cursor) => set({ cursor }),
  setCameraHeight: (cameraHeight) => set({ cameraHeight }),
  setCameraHeading: (cameraHeading) => get().cameraHeading !== cameraHeading && set({ cameraHeading }),
  setWorkspace: (workspace) => {
    // Explore puts a workspace panel away; the others open their own panel.
    const lp = get().leftPanel;
    if (workspace === "explore") set({ workspace, leftPanel: (WORKSPACE_PANELS as readonly string[]).includes(lp ?? "") ? null : lp });
    else set({ workspace, leftPanel: workspace });
  },
  setImmersive: (immersive) => set(immersive ? { immersive } : { immersive, autoRotate: false }),
  setAutoRotate: (autoRotate) => set({ autoRotate }),
  setApiStatus: (apiStatus) => set({ apiStatus }),
  setRenderError: (renderError) => set({ renderError }),
  setCompact: (compact) => set({ compact }),
  // The switcher always names what the panel shows: a workspace panel selects its
  // workspace; a tool panel (Layers, Catalogue, Sources, Display) or no panel is Explore.
  setLeftPanel: (leftPanel) =>
    set({ leftPanel, workspace: (WORKSPACE_PANELS as readonly string[]).includes(leftPanel ?? "") ? (leftPanel as Workspace) : "explore" }),
  focusSearch: () => set({ searchFocusNonce: get().searchFocusNonce + 1 }),
  setRightPanel: (rightPanel) => set({ rightPanel }),
  setIndicator: (indicator) => {
    const layer = get().layers[INDICATOR_LAYER];
    // Choosing an indicator shows the choropleth; choosing none hides it. The scale resets
    // to the new indicator's default.
    const custom = get().classification.method === "custom"; // typed limits belong to one indicator
    set({ indicator, scale: null, ...(custom && indicator !== get().indicator ? { classification: CONTINUOUS } : {}) });
    if (layer && layer.visible !== (indicator !== null)) get().setLayer(INDICATOR_LAYER, { visible: indicator !== null });
  },
  setScale: (scale) => set({ scale }),
  setClassification: (classification) => set({ classification }),
  setStudyArea: (studyArea) => set({ studyArea }),
  setYear: (year) => get().time.year !== year && set({ time: { ...get().time, year } }),
  setPlaying: (playing) => set({ time: { ...get().time, playing } }),
  setSpeed: (speed) => set({ time: { ...get().time, speed } }),
  bumpSeries: () => set({ seriesVersion: get().seriesVersion + 1 }),
  toggleCompare: (id) => {
    const cur = get().compare;
    if (cur.includes(id)) return get().removeCompare(id);
    if (cur.length >= MAX_COMPARE) return;
    const used = new Set(Object.values(get().compareSlots));
    let slot = 0;
    while (used.has(slot)) slot++;
    set({ compare: [...cur, id], compareSlots: { ...get().compareSlots, [id]: slot } });
  },
  removeCompare: (id) => {
    const slots = { ...get().compareSlots };
    delete slots[id];
    set({ compare: get().compare.filter((x) => x !== id), compareSlots: slots });
  },
  clearCompare: () => set({ compare: [], compareSlots: {}, rightPanel: "inspector" }),
  setCompareBaseYear: (compareBaseYear) => set({ compareBaseYear }),
  setSeismic: (patch) => set({ seismic: { ...get().seismic, ...patch } }),
  setSelectedEvent: (selectedEvent) =>
    set(selectedEvent ? { selectedEvent, selectedId: null, selectedIntel: null, rightPanel: "inspector" } : { selectedEvent }),
  setHoveredEvent: (hoveredEvent) => {
    const cur = get().hoveredEvent;
    if (cur?.event.id !== hoveredEvent?.event.id || cur?.layerId !== hoveredEvent?.layerId) set({ hoveredEvent });
  },
  setPointer: (pointer) => set({ pointer }),
  setEventInfo: (layerId, info) => {
    const next = { ...get().eventInfo };
    if (info) next[layerId] = info;
    else delete next[layerId];
    // A released layer's selected/hovered events no longer exist on the globe.
    const sel = get().selectedEvent;
    const hov = get().hoveredEvent;
    set({
      eventInfo: next,
      ...(info === null && sel?.layerId === layerId ? { selectedEvent: null } : {}),
      ...(info === null && hov?.layerId === layerId ? { hoveredEvent: null } : {}),
    });
  },
  setIntelWindow: (window, opts = {}) =>
    set({
      intelTime: {
        ...get().intelTime,
        window,
        ...(opts.resolution ? { resolution: opts.resolution } : {}),
        followLatest: opts.followLatest ?? false,
      },
    }),
  setIntelResolution: (resolution) => set({ intelTime: { ...get().intelTime, resolution } }),
  setIntelPlaying: (playing) => set({ intelTime: { ...get().intelTime, playing, ...(playing ? { followLatest: false } : {}) } }),
  setIntelSpeed: (speed) => set({ intelTime: { ...get().intelTime, speed } }),
  setIntelFilter: (patch) => set({ intelFilter: { ...get().intelFilter, ...patch } }),
  resetIntelFilter: () => set({ intelFilter: EMPTY_FILTER }),
  setSelectedIntel: (selectedIntel) =>
    set(selectedIntel ? { selectedIntel, selectedId: null, selectedEvent: null, rightPanel: "inspector" } : { selectedIntel }),
  setHoveredIntel: (hoveredIntel) => {
    const cur = get().hoveredIntel;
    const key = (h: HoveredIntel | null) =>
      !h ? "" : h.kind === "event" ? `e:${h.event.id}` : h.kind === "country" ? `c:${h.layerId}:${h.countryId}` : `k:${h.layerId}:${h.count}`;
    if (key(cur) !== key(hoveredIntel)) set({ hoveredIntel });
  },
  bumpIntel: () => set({ intelVersion: get().intelVersion + 1 }),
  setVisualMode: (visualMode) => {
    set({ visualMode });
    savePrefs(currentPrefs(get()));
  },
  setQuality: (quality) => {
    applyQualityAttr(quality);
    set({ quality });
    savePrefs(currentPrefs(get()));
  },
  setMotion: (motion) => {
    applyMotionAttr(motion);
    set({ motion });
    savePrefs(currentPrefs(get()));
  },
  setNightLights: (nightLights) => {
    set({ nightLights });
    savePrefs(currentPrefs(get()));
  },
  setSunlight: (sunlight) => {
    set({ sunlight });
    savePrefs(currentPrefs(get()));
  },
  setCountryLabels: (countryLabels) => {
    set({ countryLabels });
    savePrefs(currentPrefs(get()));
  },
  setSheetDetent: (sheetDetent) => set({ sheetDetent }),
  setCameraFlying: (cameraFlying) => get().cameraFlying !== cameraFlying && set({ cameraFlying }),
}));
