import { Cartesian3, Color, PointPrimitiveCollection, type PointPrimitive, type Viewer } from "cesium";
import type { DataClient } from "../../data/client";
import type { LayerManifest, Partition, StratumEvent } from "../../data/types";
import { DEPTH_COLORS, depthClass, depthOf, magnitudeOf, partitionsInWindow, passes, pixelSize, type EventFilter } from "../../events/filter";
import { fetchLiveFeed, type LiveFeedResult } from "../../events/usgsFeed";
import { yearWindow } from "../../analysis/time";
import type { AnalysisRenderer, AnalysisSync, EventLayerRenderer, StatusSink } from "./types";

/** What the UI shows about an event layer (counts and freshness). */
export interface EventLayerInfo {
  mode: "cached" | "live";
  loaded: number;
  shown: number;
  /** Partition keys held in memory (cached mode). */
  partitions: string[];
  fetchedAt?: string;
  generated?: string | null;
  skipped?: number;
}

export interface EventDeps {
  client: Pick<DataClient, "loadEvents">;
  state(): AnalysisSync;
  onInfo(layerId: string, info: EventLayerInfo | null): void;
  fetchImpl?: typeof fetch;
}

/**
 * Point events (earthquakes) as one GPU-batched PointPrimitiveCollection (ARCHITECTURE
 * §8.4), not Cesium Entities. Symbol size follows magnitude (capped, in screen pixels),
 * colour follows USGS depth class. Filtering by magnitude and time toggles each point's
 * `show`; points are only added when a new partition (decade) loads.
 *
 * Two sources: `stratum-events` partitions bundled with the app (cached snapshot), or a
 * browser-fetched USGS feed (live, `remote_client`). The live feed has a rolling window
 * and ignores the annual time cursor.
 */
export class EventPointLayerRenderer implements AnalysisRenderer, EventLayerRenderer {
  readonly eventPickable = true as const;
  /** Points are cheap to rebuild and partitions are re-fetched from the HTTP cache. */
  readonly releaseWhenHidden = true;
  private viewer?: Viewer;
  private points?: PointPrimitiveCollection;
  private readonly events: StratumEvent[] = [];
  private readonly prims: PointPrimitive[] = [];
  private readonly loadedParts = new Set<string>();
  private readonly loading = new Map<string, Promise<void>>();
  private opacity: number;
  private visible = true;
  private last?: AnalysisSync;
  private live?: LiveFeedResult;
  private controller = new AbortController();
  private onStatus?: StatusSink;
  private destroyed = false;

  constructor(readonly manifest: LayerManifest, private readonly deps: EventDeps) {
    this.opacity = manifest.display.default_opacity;
  }

  get isLive(): boolean {
    return this.manifest.access.mode === "remote_client";
  }

  async attach(viewer: Viewer, onStatus: StatusSink, signal?: AbortSignal): Promise<void> {
    this.viewer = viewer;
    this.onStatus = onStatus;
    signal?.addEventListener("abort", () => this.controller.abort(signal.reason), { once: true });
    onStatus("loading");
    this.points = viewer.scene.primitives.add(new PointPrimitiveCollection()) as PointPrimitiveCollection;
    this.last = this.deps.state();
    if (this.isLive) {
      const url = this.manifest.encoding.url;
      if (!url) throw new Error(`${this.manifest.id}: no feed url`);
      try {
        this.live = await fetchLiveFeed(url, this.controller.signal, this.deps.fetchImpl);
      } catch (e) {
        this.controller.signal.throwIfAborted();
        const msg = `Live feed unavailable: ${(e as Error).message}`;
        onStatus("error", msg);
        throw new Error(msg);
      }
      this.addEvents(this.live.events);
    } else {
      await this.ensurePartitions(this.wantedPartitions());
    }
    this.controller.signal.throwIfAborted();
    this.applyFilter();
  }

  private filter(): EventFilter {
    const s = this.last ?? this.deps.state();
    if (this.isLive || s.seismic.window === "all" || s.year === null) {
      return { minMagnitude: s.seismic.minMagnitude, from: null, to: null };
    }
    const [from, to] = yearWindow(s.year, s.year);
    return { minMagnitude: s.seismic.minMagnitude, from, to };
  }

  private wantedPartitions(): Partition[] {
    const parts = this.manifest.encoding.partitions ?? [];
    const f = this.filter();
    return partitionsInWindow(parts, f.from, f.to);
  }

  private ensurePartitions(parts: Partition[]): Promise<void> {
    return Promise.all(
      parts.map((p) => {
        if (this.loadedParts.has(p.key)) return Promise.resolve();
        let pending = this.loading.get(p.key);
        if (!pending) {
          pending = this.deps.client
            .loadEvents(this.manifest, p, this.controller.signal)
            .then((doc) => {
              if (this.destroyed) return;
              this.loadedParts.add(p.key);
              this.addEvents(doc.events);
            })
            .finally(() => this.loading.delete(p.key));
          this.loading.set(p.key, pending);
        }
        return pending;
      }),
    ).then(() => undefined);
  }

  private addEvents(events: StratumEvent[]) {
    if (!this.points) return;
    for (const ev of events) {
      if (!ev.location) continue;
      const mag = magnitudeOf(ev) ?? 0;
      const color = Color.fromCssColorString(DEPTH_COLORS[depthClass(depthOf(ev))]);
      const idx = this.events.length;
      this.events.push(ev);
      this.prims.push(
        this.points.add({
          position: Cartesian3.fromDegrees(ev.location[0], ev.location[1], 0),
          pixelSize: pixelSize(mag),
          color: color.withAlpha(0.75 * this.opacity),
          outlineColor: Color.fromCssColorString("#05070a").withAlpha(0.8 * this.opacity),
          outlineWidth: 1,
          id: idx,
        }),
      );
    }
  }

  private applyFilter() {
    if (!this.points || this.destroyed) return;
    const f = this.filter();
    const s = this.last;
    let shown = 0;
    this.prims.forEach((p, i) => {
      const ev = this.events[i]!;
      const show = this.visible && passes(ev, f);
      p.show = show;
      if (show) shown++;
      const sel = s && (ev.id === s.selectedEventId || ev.id === s.hoveredEventId);
      const base = Color.fromCssColorString(DEPTH_COLORS[depthClass(depthOf(ev))]);
      p.color = base.withAlpha((sel ? 1 : 0.75) * this.opacity);
      p.outlineColor = sel ? Color.WHITE : Color.fromCssColorString("#05070a").withAlpha(0.8 * this.opacity);
      p.outlineWidth = sel ? 2 : 1;
    });
    this.deps.onInfo(this.manifest.id, {
      mode: this.isLive ? "live" : "cached", loaded: this.events.length, shown, partitions: [...this.loadedParts].sort(),
      fetchedAt: this.live?.fetchedAt, generated: this.live?.generated, skipped: this.live?.skipped,
    });
    this.onStatus?.("ready", this.isLive && this.live ? `Live · fetched ${this.live.fetchedAt.slice(11, 16)} UTC` : undefined);
    this.viewer?.scene.requestRender();
  }

  sync(state: AnalysisSync) {
    this.last = state;
    if (!this.points) return;
    const missing = this.isLive ? [] : this.wantedPartitions().filter((p) => !this.loadedParts.has(p.key));
    if (missing.length) {
      this.onStatus?.("loading");
      this.ensurePartitions(missing)
        .then(() => this.applyFilter())
        .catch((e: unknown) => {
          if (!this.controller.signal.aborted) this.onStatus?.("degraded", `Some decades failed to load: ${(e as Error).message}`);
        });
    }
    this.applyFilter();
  }

  eventFromPick(picked: unknown): StratumEvent | null {
    const p = picked as { collection?: unknown; id?: unknown } | undefined;
    if (!p || !this.points || p.collection !== this.points || typeof p.id !== "number") return null;
    return this.events[p.id] ?? null;
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.applyFilter();
  }

  setOpacity(opacity: number) {
    this.opacity = opacity;
    this.applyFilter();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.controller.abort();
    if (this.points && this.viewer && !this.viewer.isDestroyed()) {
      this.viewer.scene.primitives.remove(this.points); // destroys the collection
      this.viewer.scene.requestRender();
    }
    this.points = undefined;
    this.events.length = 0;
    this.prims.length = 0;
    this.loadedParts.clear();
    this.deps.onInfo(this.manifest.id, null);
    this.onStatus = undefined;
  }
}
