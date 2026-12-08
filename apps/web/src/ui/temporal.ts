import { useEffect, useMemo } from "react";
import { PLAYBACK_SPEEDS, stepYear, unionYears } from "../analysis/time";
import { seriesStore, useSeries } from "../data/runtime";
import type { LayerManifest } from "../data/types";
import { INDICATOR_LAYER, useStratum } from "../state/store";

/** Whole years covered by a bundled event layer's period (live feeds are not on the timeline). */
export function eventLayerYears(m: LayerManifest): number[] {
  if (m.temporal.type !== "period" || !m.temporal.start) return [];
  const a = Number(m.temporal.start.slice(0, 4));
  const b = Number((m.temporal.end ?? m.temporal.start).slice(0, 4));
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

export interface TemporalSource {
  id: string;
  label: string;
  years: number[];
  /** Years with observations (indicators) or the period covered (events). */
  kind: "observations" | "period";
}

/**
 * Temporal layers currently driving the cursor: the selected indicator (its observation
 * years) and visible bundled event layers (their period). The cursor steps through the
 * union of these years.
 */
export function useTemporalSources(): { sources: TemporalSource[]; years: number[] } {
  const catalog = useStratum((s) => s.catalog);
  const layers = useStratum((s) => s.layers);
  const indicator = useStratum((s) => s.indicator);
  const { series } = useSeries(indicator);
  return useMemo(() => {
    const sources: TemporalSource[] = [];
    if (series && layers[INDICATOR_LAYER]?.visible) {
      sources.push({ id: series.variable.id, label: series.variable.short_label, years: series.observationYears(), kind: "observations" });
    }
    for (const m of catalog?.manifests ?? []) {
      if (m.category === "events" && m.access.mode === "bundled" && layers[m.id]?.visible) {
        sources.push({ id: m.id, label: m.title, years: eventLayerYears(m), kind: "period" });
      }
    }
    return { sources, years: unionYears(...sources.map((s) => s.years)) };
  }, [catalog, layers, series]);
}

/**
 * The shared temporal engine (mounted once in App):
 * - gives the cursor a sensible year when a temporal layer first needs one (the selected
 *   indicator's latest well-covered year, or an event layer's last year);
 * - runs playback, one whole year per tick at the chosen speed, stopping at the end.
 */
export function useTemporalEngine() {
  const { years } = useTemporalSources();
  const year = useStratum((s) => s.time.year);
  const playing = useStratum((s) => s.time.playing);
  const speed = useStratum((s) => s.time.speed);
  const indicator = useStratum((s) => s.indicator);
  const seriesVersion = useStratum((s) => s.seriesVersion);

  useEffect(() => {
    if (year !== null || !years.length) return;
    const series = indicator ? seriesStore.get(indicator) : undefined;
    useStratum.getState().setYear(series?.latestWellCoveredYear() ?? years.at(-1)!);
  }, [year, years, indicator, seriesVersion]);

  useEffect(() => {
    if (!playing) return;
    const ms = PLAYBACK_SPEEDS[speed]?.ms ?? 1200;
    const t = setInterval(() => {
      const st = useStratum.getState();
      const next = stepYear(years, st.time.year, 1);
      if (next === null) st.setPlaying(false);
      else st.setYear(next);
    }, ms);
    return () => clearInterval(t);
  }, [playing, speed, years]);

  useEffect(() => {
    if (playing && years.length === 0) useStratum.getState().setPlaying(false);
  }, [playing, years]);
}
