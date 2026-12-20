import { useEffect } from "react";
import { useStratum } from "../state/store";
import { StaticDataClient } from "./client";
import { SeriesStore, type SeriesState } from "./seriesStore";
import type { Series } from "../analysis/series";
import type { GeoEntity } from "./types";
import { IntelEventStore } from "../intel/eventStore";
import { EntityRegistry, REGISTRY_LAYER } from "../intel/registry";

/**
 * Process-wide data services. The data client reads the static catalogue; the series
 * store loads indicator partitions on demand and caches them outside React state.
 */
export const dataClient = new StaticDataClient();
export const seriesStore = new SeriesStore(dataClient, () => useStratum.getState().catalog);
seriesStore.subscribe(() => useStratum.getState().bumpSeries());

/** Intelligence events (lazy, windowed partitions) and the entity registry, outside React state. */
export const intelStore = new IntelEventStore(dataClient);
intelStore.subscribe(() => useStratum.getState().bumpIntel());
export const entityRegistry = new EntityRegistry(
  dataClient,
  () => useStratum.getState().catalog?.manifests.find((m) => m.id === REGISTRY_LAYER),
);
// One store update per registry change: the version (what components follow) and the
// read-only mirror kept until stage 5 of the migration (ADR-043).
entityRegistry.subscribe(() => useStratum.getState().syncRegistry(entityRegistry));

/** One entity record, or undefined until its layer has loaded. Never starts a download. */
export function useEntity(id: string | null | undefined): GeoEntity | undefined {
  return useStratum(() => (id ? entityRegistry.get(id) : undefined));
}

/** Country units sorted by name (empty until the country layer has loaded). Never starts a download. */
export function useCountries(): GeoEntity[] {
  return useStratum(() => entityRegistry.countries());
}

/** Name lookup that follows the registry: the id itself until the record arrives, never a guess. Never starts a download. */
export function useEntityName(): (id: string) => string {
  useStratum((s) => s.registryVersion);
  return entityName;
}
const entityName = (id: string) => entityRegistry.name(id);

/** The registry, loading it on first use; components re-render when it is ready. */
export function useRegistry(): EntityRegistry {
  useStratum((s) => s.registryVersion);
  const ready = useStratum((s) => s.catalogStatus === "ready");
  useEffect(() => {
    if (ready && entityRegistry.state === "idle") entityRegistry.load().catch(() => undefined); // error kept on the registry
  }, [ready]);
  return entityRegistry;
}

/** Subscribe to one variable's series, loading it on first use. */
export function useSeries(variableId: string | null | undefined): { series?: Series; state?: SeriesState } {
  useStratum((s) => s.seriesVersion); // re-render when any series finishes loading
  const catalogReady = useStratum((s) => s.catalogStatus === "ready");
  useEffect(() => {
    if (variableId && catalogReady) seriesStore.load(variableId).catch(() => undefined); // error kept in state
  }, [variableId, catalogReady]);
  if (!variableId) return {};
  return { series: seriesStore.get(variableId), state: seriesStore.state(variableId) };
}

/** Subscribe to several series (inspector sections, comparisons). */
export function useSeriesList(variableIds: string[]): Map<string, Series> {
  useStratum((s) => s.seriesVersion);
  const catalogReady = useStratum((s) => s.catalogStatus === "ready");
  const key = variableIds.join("|");
  useEffect(() => {
    if (catalogReady && key) void seriesStore.loadAll(key.split("|"));
  }, [key, catalogReady]);
  const out = new Map<string, Series>();
  for (const id of variableIds) {
    const s = seriesStore.get(id);
    if (s) out.set(id, s);
  }
  return out;
}
