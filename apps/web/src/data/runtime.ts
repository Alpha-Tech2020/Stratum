import { useEffect } from "react";
import { useStratum } from "../state/store";
import { StaticDataClient } from "./client";
import { SeriesStore, type SeriesState } from "./seriesStore";
import type { Series } from "../analysis/series";

/**
 * Process-wide data services. The data client reads the static catalogue; the series
 * store loads indicator partitions on demand and caches them outside React state.
 */
export const dataClient = new StaticDataClient();
export const seriesStore = new SeriesStore(dataClient, () => useStratum.getState().catalog);
seriesStore.subscribe(() => useStratum.getState().bumpSeries());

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
