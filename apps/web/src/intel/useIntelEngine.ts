import { useEffect, useMemo } from "react";
import { PLAYBACK_SPEEDS } from "../analysis/time";
import { intelStore } from "../data/runtime";
import type { IntelEvent, LayerManifest } from "../data/types";
import { useStratum } from "../state/store";
import { compareNewestFirst, EMPTY_FILTER, isIntelLayer, matchesIntel, type IntelFilter } from "./filter";
import { extentWindow, latestWindow, stepWindow, unionWindow, utc, windowInterval, type TimeWindow } from "./time";

/** Intelligence event layers currently shown (each dataset is one layer). */
export function useActiveIntelLayers(): LayerManifest[] {
  const catalog = useStratum((s) => s.catalog);
  // Depend on which intel layers are visible, not on every layer-state change (status
  // reports from any renderer would otherwise produce a new list and re-run effects).
  const key = useStratum((s) =>
    (s.catalog?.manifests ?? []).filter((m) => isIntelLayer(m) && s.layers[m.id]?.visible).map((m) => m.id).join("|"),
  );
  return useMemo(() => {
    const ids = new Set(key ? key.split("|") : []);
    return (catalog?.manifests ?? []).filter((m) => ids.has(m.id));
  }, [catalog, key]);
}

/** Combined coverage of the given layers (their temporal extents). */
export function coverageOf(ms: LayerManifest[]): TimeWindow | null {
  return unionWindow(ms.map((m) => extentWindow(m.temporal)));
}

/**
 * Drives intelligence data (mounted once in App):
 * - in "latest" mode, keeps the window on the most recent period of the shown datasets;
 * - loads the partitions the window needs for each shown dataset (stale loads are
 *   cancelled by the store) and releases datasets that are switched off;
 * - plays the window forward one step per tick, stopping at the end of coverage.
 */
export function useIntelEngine() {
  const active = useActiveIntelLayers();
  const { window, resolution, followLatest, playing, speed } = useStratum((s) => s.intelTime);
  const catalog = useStratum((s) => s.catalog);
  const coverage = useMemo(() => coverageOf(active), [active]);

  // Latest mode (and first use): put the window on the most recent data.
  useEffect(() => {
    if (!coverage) return;
    if (followLatest || !window) {
      const w = latestWindow(coverage, resolution);
      const cur = useStratum.getState().intelTime.window;
      if (!cur || cur.from !== w.from || cur.to !== w.to) useStratum.getState().setIntelWindow(w, { followLatest: true });
    }
  }, [coverage, followLatest, resolution, window]);

  // Load what the window needs; release datasets that are no longer shown.
  useEffect(() => {
    if (!window) return;
    for (const m of active) intelStore.ensure(m, window).catch(() => undefined); // failures are kept per partition
  }, [active, window]);
  useEffect(() => {
    const shown = new Set(active.map((m) => m.id));
    for (const m of catalog?.manifests ?? []) if (isIntelLayer(m) && !shown.has(m.id)) intelStore.release(m.id);
  }, [active, catalog]);

  useEffect(() => {
    if (!playing) return;
    const ms = PLAYBACK_SPEEDS[speed]?.ms ?? 1200;
    const t = setInterval(() => {
      const st = useStratum.getState();
      const cur = st.intelTime.window;
      const cov = coverageOf((st.catalog?.manifests ?? []).filter((m) => isIntelLayer(m) && st.layers[m.id]?.visible));
      if (!cur || !cov) return st.setIntelPlaying(false);
      const next = stepWindow(cur, st.intelTime.resolution, 1);
      if (utc(next.from) >= utc(cov.to)) st.setIntelPlaying(false);
      else st.setIntelWindow(next);
    }, ms);
    return () => clearInterval(t);
  }, [playing, speed]);

  useEffect(() => {
    if (playing && !active.length) useStratum.getState().setIntelPlaying(false);
  }, [playing, active.length]);
}

export interface IntelRow {
  layerId: string;
  event: IntelEvent;
}

/**
 * Loaded events of the shown datasets in the current window that pass the filter,
 * newest first. `ignore` drops one filter dimension (so a facet can count its own
 * options). Recomputed only when data, window, filter or the shown datasets change.
 */
export function useIntelResults(ignore?: keyof IntelFilter): { rows: IntelRow[]; inWindow: IntelRow[] } {
  const active = useActiveIntelLayers();
  const window = useStratum((s) => s.intelTime.window);
  const filter = useStratum((s) => s.intelFilter);
  const version = useStratum((s) => s.intelVersion);
  return useMemo(() => {
    void version;
    if (!window) return { rows: [], inWindow: [] };
    const iv = windowInterval(window);
    const f = ignore ? { ...filter, [ignore]: EMPTY_FILTER[ignore] } : filter;
    const inWindow: IntelRow[] = [];
    const rows: IntelRow[] = [];
    for (const m of active) {
      for (const event of intelStore.events(m.id)) {
        if (!matchesIntel(event, EMPTY_FILTER, iv)) continue;
        const r = { layerId: m.id, event };
        inWindow.push(r);
        if (matchesIntel(event, f, null)) rows.push(r);
      }
    }
    rows.sort((a, b) => compareNewestFirst(a.event, b.event));
    return { rows, inWindow };
  }, [active, window, filter, version, ignore]);
}
