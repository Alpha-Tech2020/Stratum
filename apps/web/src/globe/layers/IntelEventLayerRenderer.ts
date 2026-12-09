import {
  Cartesian2, Cartesian3, Color, HorizontalOrigin, LabelCollection, LabelStyle, NearFarScalar, PointPrimitiveCollection,
  VerticalOrigin, type Viewer,
} from "cesium";
import type { IntelEvent, LayerManifest } from "../../data/types";
import { cellDegrees, clusterPoints } from "../../intel/cluster";
import type { IntelEventStore } from "../../intel/eventStore";
import { AREA_PRECISIONS, categoryColor, matchesIntel } from "../../intel/filter";
import { extentWindow, latestWindow, windowInterval, type TimeWindow } from "../../intel/time";
import type { AnalysisRenderer, AnalysisSync, IntelLayerRenderer, IntelPick, StatusSink } from "./types";
import type { LayerStatus } from "../../state/store";

export interface IntelDeps {
  store: Pick<IntelEventStore, "ensure" | "events" | "status">;
  state(): AnalysisSync;
  /** Representative point of an entity (country label point), for country-level counts. */
  entityPoint(id: string): [number, number] | undefined;
  cameraHeight(): number;
}

type PickId =
  | { k: "e"; i: number }
  | { k: "c"; members: number[]; bbox: [number, number, number, number] }
  | { k: "n"; countryId: string; count: number };

const DARK = Color.fromCssColorString("#05070a");
const NEUTRAL = Color.fromCssColorString("#cdd5dd");

/**
 * Intelligence events from one dataset (one layer) as GPU-batched primitives.
 *
 * Geographic uncertainty is explicit:
 * - exact / near / settlement precision: filled point in the category colour;
 * - district, province, approximate area, international waters: hollow ring (only an
 *   area is known; the point is representative);
 * - country-level records: not drawn as points at all, but counted in a box at the
 *   country's label point;
 * - records without any location are listed in the feed only.
 *
 * Points are grid-clustered by camera height; a cluster shows how many records are drawn
 * there in a neutral colour, never a severity. Data comes from IntelEventStore (shared
 * with the feed), so the globe and the feed always show the same filtered records.
 */
/**
 * Marks sit on the ellipsoid and would z-fight with imagery, so depth testing is off
 * near the camera; beyond this distance (the far side of the globe) it is on, so
 * records behind the Earth are hidden rather than drawn through it.
 */
const NO_DEPTH_WITHIN = 4.0e6;
/** Small lift (metres) so marks are not clipped by the surface they sit on. */
const LIFT = 2_000;

export class IntelEventLayerRenderer implements AnalysisRenderer, IntelLayerRenderer {
  readonly intelPickable = true as const;
  /** Rebuilt from the shared store in milliseconds; free GPU memory while hidden. */
  readonly releaseWhenHidden = true;
  private viewer?: Viewer;
  private points?: PointPrimitiveCollection;
  private labels?: LabelCollection;
  private shownEvents: IntelEvent[] = [];
  private opacity: number;
  private visible = true;
  private last?: AnalysisSync;
  private onStatus?: StatusSink;
  private statusKey = "";
  /** What the last draw put on the globe (diagnostics and tests). */
  summary = { points: 0, rings: 0, clusters: 0, countryMarkers: 0, countryRecords: 0, unplaced: 0, records: 0 };
  private destroyed = false;
  private height = Number.NaN;
  private cell = -1;
  private drawnKey = "";
  /** Pick ids created by the current draw: a pick belongs to this layer only if its id is here. */
  private ids = new WeakSet<object>();

  constructor(readonly manifest: LayerManifest, private readonly deps: IntelDeps) {
    this.opacity = manifest.display.default_opacity;
  }

  private window(): TimeWindow | null {
    const s = this.last ?? this.deps.state();
    if (s.intelWindow) return s.intelWindow;
    const ext = extentWindow(this.manifest.temporal);
    return ext ? latestWindow(ext, "month") : null;
  }

  async attach(viewer: Viewer, onStatus: StatusSink, signal?: AbortSignal): Promise<void> {
    this.viewer = viewer;
    this.onStatus = onStatus;
    this.last = this.deps.state();
    onStatus("loading");
    const w = this.window();
    if (w) await this.deps.store.ensure(this.manifest, w, signal);
    signal?.throwIfAborted();
    if (this.destroyed) return;
    this.points = viewer.scene.primitives.add(new PointPrimitiveCollection()) as PointPrimitiveCollection;
    this.labels = viewer.scene.primitives.add(new LabelCollection()) as LabelCollection;
    this.height = this.deps.cameraHeight();
    this.redraw(true);
  }

  sync(state: AnalysisSync) {
    this.last = state;
    this.redraw(false);
  }

  onCamera(height: number) {
    this.height = height;
    if (cellDegrees(height) !== this.cell) this.redraw(true);
  }

  /** Report load status, only when it changes (a report updates the store, which syncs renderers). */
  private reportStatus() {
    const st = this.deps.store.status(this.manifest);
    const ext = extentWindow(this.manifest.temporal);
    const next: [LayerStatus, string?] =
      st.loading > 0 ? ["loading"]
        : st.failed.length ? ["degraded", `${st.failed.length} partition(s) failed: ${st.failed[0]!.error}`]
          : st.outOfCoverage && ext ? ["ready", `No data in this window (covers ${ext.from} – ${this.manifest.temporal.end})`]
            : this.summary.unplaced > 0 ? ["ready", `${this.summary.unplaced} record(s) with no mappable location are listed in the feed only`]
              : ["ready"];
    const key = next.join("|");
    if (key === this.statusKey) return;
    this.statusKey = key;
    this.onStatus?.(next[0], next[1]);
  }

  private redraw(force: boolean) {
    if (!this.points || !this.labels || this.destroyed) return;
    const s = this.last ?? this.deps.state();
    const w = this.window();
    const iv = w ? windowInterval(w) : null;
    this.cell = cellDegrees(this.height);
    const key = [s.intelVersion, w?.from, w?.to, JSON.stringify(s.intelFilter), s.selectedIntelId, s.hoveredIntelId, this.cell, this.visible, this.opacity].join("|");
    this.reportStatus();
    if (!force && key === this.drawnKey) return;
    this.drawnKey = key;
    const events = this.deps.store.events(this.manifest.id).filter((e) => matchesIntel(e, s.intelFilter, iv));
    this.shownEvents = events;
    this.points.removeAll();
    this.labels.removeAll();
    this.ids = new WeakSet();
    if (!this.visible) {
      this.viewer?.scene.requestRender();
      return;
    }
    const a = this.opacity;
    const sum = { points: 0, rings: 0, clusters: 0, countryMarkers: 0, countryRecords: 0, unplaced: 0, records: events.length };
    this.summary = sum;
    const byCountry = new Map<string, number>();
    const located: { lon: number; lat: number; idx: number }[] = [];
    events.forEach((e, i) => {
      const cid = e.location.country_id;
      if (e.location.precision === "country") {
        if (cid && this.deps.entityPoint(cid)) byCountry.set(cid, (byCountry.get(cid) ?? 0) + 1);
        else sum.unplaced++;
      } else if (e.location.point) located.push({ lon: e.location.point[0], lat: e.location.point[1], idx: i });
      else sum.unplaced++;
    });
    const selected = new Set([s.selectedIntelId, s.hoveredIntelId].filter(Boolean));
    for (const c of clusterPoints(located, this.cell)) {
      if (c.members.length === 1) {
        this.addEvent(events[c.members[0]!]!, c.members[0]!, a, selected.has(events[c.members[0]!]!.id));
        continue;
      }
      const n = c.members.length;
      sum.clusters++;
      const pos = Cartesian3.fromDegrees(c.lon, c.lat, LIFT);
      const id: PickId = { k: "c", members: c.members, bbox: c.bbox };
      this.ids.add(id);
      this.points.add({
        position: pos, pixelSize: Math.min(26, 12 + 3 * Math.log10(n)), color: NEUTRAL.withAlpha(0.18 * a),
        outlineColor: NEUTRAL.withAlpha(0.85 * a), outlineWidth: 1.5, disableDepthTestDistance: NO_DEPTH_WITHIN, id,
      });
      this.labels.add({
        position: pos, text: String(n), font: "11px ui-monospace, Menlo, monospace", fillColor: Color.WHITE.withAlpha(a),
        style: LabelStyle.FILL, horizontalOrigin: HorizontalOrigin.CENTER, verticalOrigin: VerticalOrigin.CENTER,
        disableDepthTestDistance: NO_DEPTH_WITHIN, id,
      });
      // Keep the selected record visible even inside a cluster.
      for (const m of c.members) if (selected.has(events[m]!.id)) this.addEvent(events[m]!, m, a, true);
    }
    for (const [countryId, count] of byCountry) {
      const p = this.deps.entityPoint(countryId)!;
      sum.countryMarkers++;
      sum.countryRecords += count;
      this.labels.add({
        position: Cartesian3.fromDegrees(p[0], p[1], LIFT), text: `${count}`, font: "11px ui-monospace, Menlo, monospace",
        fillColor: NEUTRAL.withAlpha(a), showBackground: true, backgroundColor: DARK.withAlpha(0.8 * a),
        backgroundPadding: new Cartesian2(5, 3), horizontalOrigin: HorizontalOrigin.CENTER, verticalOrigin: VerticalOrigin.CENTER,
        pixelOffset: new Cartesian2(0, 14), disableDepthTestDistance: NO_DEPTH_WITHIN,
        translucencyByDistance: new NearFarScalar(1.5e6, 1, 3.0e7, 0.85),
        id: this.track({ k: "n", countryId, count }),
      });
    }
    this.reportStatus();
    this.viewer?.scene.requestRender();
  }

  private addEvent(e: IntelEvent, i: number, a: number, highlighted: boolean) {
    const color = Color.fromCssColorString(categoryColor(e.category));
    const area = AREA_PRECISIONS.has(e.location.precision);
    if (area) this.summary.rings++;
    else this.summary.points++;
    const id = this.track({ k: "e", i });
    this.points!.add({
      position: Cartesian3.fromDegrees(e.location.point![0], e.location.point![1], LIFT),
      pixelSize: area ? 13 : 7,
      color: area ? color.withAlpha(0.08 * a) : color.withAlpha(0.9 * a),
      outlineColor: highlighted ? Color.WHITE : area ? color.withAlpha(0.9 * a) : DARK.withAlpha(0.8 * a),
      outlineWidth: highlighted ? 2.5 : area ? 1.5 : 1,
      disableDepthTestDistance: NO_DEPTH_WITHIN,
      id,
    });
  }

  private track(id: PickId): PickId {
    this.ids.add(id);
    return id;
  }

  intelFromPick(picked: unknown): IntelPick | null {
    const p = picked as { id?: PickId } | undefined;
    if (!p || !p.id || typeof p.id !== "object" || !this.ids.has(p.id)) return null;
    const id = p.id;
    if (id.k === "e") {
      const ev = this.shownEvents[id.i];
      return ev ? { kind: "event", event: ev } : null;
    }
    if (id.k === "c") {
      const cats = new Set(id.members.map((m) => this.shownEvents[m]?.category));
      return { kind: "cluster", count: id.members.length, mixed: cats.size > 1, bbox: id.bbox };
    }
    return { kind: "country", countryId: id.countryId, count: id.count };
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.redraw(true);
  }

  setOpacity(opacity: number) {
    this.opacity = opacity;
    this.redraw(true);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.viewer && !this.viewer.isDestroyed()) {
      if (this.points) this.viewer.scene.primitives.remove(this.points);
      if (this.labels) this.viewer.scene.primitives.remove(this.labels);
      this.viewer.scene.requestRender();
    }
    this.points = undefined;
    this.labels = undefined;
    this.shownEvents = [];
    this.onStatus = undefined;
  }
}
