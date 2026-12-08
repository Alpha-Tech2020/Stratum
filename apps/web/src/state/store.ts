import { create } from "zustand";
import type { Catalog } from "../data/client";
import type { GeoEntity, LayerManifest, Observation } from "../data/types";
import { EntitySearchIndex } from "../search/searchIndex";

/** `idle` = not loaded (nothing fetched or held); layers load when shown. */
export type LayerStatus = "idle" | "loading" | "ready" | "degraded" | "error";

export interface LayerState {
  visible: boolean;
  opacity: number;
  status: LayerStatus;
  message?: string;
}

export type LeftPanel = "layers" | "sources" | null;

interface StratumState {
  catalogStatus: "loading" | "ready" | "error";
  catalogError?: string;
  catalog?: Catalog;
  layers: Record<string, LayerState>;

  entities: Map<string, GeoEntity>;
  entityLayer: Map<string, string>; // entity id -> layer id
  observations: Map<string, Observation[]>;
  searchIndex: EntitySearchIndex;

  hoveredId: string | null;
  selectedId: string | null;
  cursor: { lon: number; lat: number } | null;
  cameraHeight: number;
  apiStatus: "unknown" | "online" | "offline" | "disabled";
  renderError: string | null;
  compact: boolean;

  leftPanel: LeftPanel;
  timelineOpen: boolean;
  searchFocusNonce: number;

  setCatalog(c: Catalog): void;
  setCatalogError(msg: string): void;
  setLayer(id: string, patch: Partial<LayerState>): void;
  addEntities(layerId: string, entities: GeoEntity[], observations: Observation[]): void;
  /** Drop the entities (and their observations) a layer contributed, e.g. when its load is cancelled. */
  removeEntities(layerId: string): void;
  setHovered(id: string | null): void;
  setSelected(id: string | null): void;
  setCursor(c: { lon: number; lat: number } | null): void;
  setCameraHeight(h: number): void;
  setApiStatus(s: "online" | "offline" | "disabled"): void;
  setRenderError(msg: string | null): void;
  setCompact(c: boolean): void;
  setLeftPanel(p: LeftPanel): void;
  toggleTimeline(): void;
  focusSearch(): void;
}

export const useStratum = create<StratumState>((set, get) => ({
  catalogStatus: "loading",
  layers: {},
  entities: new Map(),
  entityLayer: new Map(),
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
  timelineOpen: false,
  searchFocusNonce: 0,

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
    set({ layers: { ...get().layers, [id]: { ...cur, ...patch } } });
  },
  addEntities: (layerId, entities, observations) => {
    const map = new Map(get().entities);
    const owner = new Map(get().entityLayer);
    for (const e of entities) {
      map.set(e.id, e);
      owner.set(e.id, layerId);
    }
    const obs = new Map(get().observations);
    for (const o of observations) obs.set(o.entity_id, [...(obs.get(o.entity_id) ?? []), o]);
    set({ entities: map, entityLayer: owner, observations: obs, searchIndex: new EntitySearchIndex([...map.values()]) });
  },
  removeEntities: (layerId) => {
    const owned = [...get().entityLayer].filter(([, l]) => l === layerId).map(([id]) => id);
    if (!owned.length) return;
    const map = new Map(get().entities);
    const owner = new Map(get().entityLayer);
    const obs = new Map(get().observations);
    for (const id of owned) {
      map.delete(id);
      owner.delete(id);
      obs.delete(id);
    }
    const { hoveredId, selectedId } = get();
    set({
      entities: map,
      entityLayer: owner,
      observations: obs,
      searchIndex: new EntitySearchIndex([...map.values()]),
      hoveredId: hoveredId && map.has(hoveredId) ? hoveredId : null,
      selectedId: selectedId && map.has(selectedId) ? selectedId : null,
    });
  },
  setHovered: (hoveredId) => get().hoveredId !== hoveredId && set({ hoveredId }),
  setSelected: (selectedId) => set({ selectedId }),
  setCursor: (cursor) => set({ cursor }),
  setCameraHeight: (cameraHeight) => set({ cameraHeight }),
  setApiStatus: (apiStatus) => set({ apiStatus }),
  setRenderError: (renderError) => set({ renderError }),
  setCompact: (compact) => set({ compact }),
  setLeftPanel: (leftPanel) => set({ leftPanel }),
  toggleTimeline: () => set({ timelineOpen: !get().timelineOpen }),
  focusSearch: () => set({ searchFocusNonce: get().searchFocusNonce + 1 }),
}));
