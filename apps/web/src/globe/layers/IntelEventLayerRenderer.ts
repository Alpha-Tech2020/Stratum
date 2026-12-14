import { BillboardCollection, Cartesian2, Cartesian3, Color, Ellipsoid, EllipsoidalOccluder, NearFarScalar, type Viewer } from "cesium";
import type { IntelEvent, LayerManifest } from "../../data/types";
import { cellDegrees, clusterPoints } from "../../intel/cluster";
import type { IntelEventStore } from "../../intel/eventStore";
import { categoryColor, matchesIntel } from "../../intel/filter";
import { composition, countryBoxOffset, declutter, EVIDENCE_SHAPE, isAreaPrecision, markerSize, MIN_CLUSTER_GAP_PX, placeClusters, type Project } from "../../intel/markers";
import { extentWindow, latestWindow, windowInterval, type TimeWindow } from "../../intel/time";
import { clusterImage, countryBoxImage, markerImage } from "./markerImages";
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

/** Markers grow a little when close and shrink a little at planetary scale (never by data). */
const SCALE_BY_DISTANCE = new NearFarScalar(1.0e6, 1.1, 2.4e7, 0.78);

/**
 * Intelligence events from one dataset (one layer) as one GPU-batched billboard collection.
 * Marker vocabulary (intel/markers.ts, ADR-036): shape = evidence status, colour =
 * category, filled = a place is known, hollow = only an area is known.
 *
 * Geographic uncertainty is explicit:
 * - exact / near / settlement precision: filled marker in the category colour;
 * - district, province, approximate area, international waters: hollow marker (only an
 *   area is known; the point is representative);
 * - country-level records: not drawn as points at all, but counted in a box at the
 *   country's label point;
 * - records without any location are listed in the feed only.
 *
 * Points are grid-clustered by camera height, then clusters closer than half a cell are
 * merged so counts never overlap (D4). A cluster shows how many records are drawn there and
 * their category mix as a ring, never a severity. Data comes from IntelEventStore (shared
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
  private marks?: BillboardCollection;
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
    // sync() reaches only loaded renderers: filters or the window may have changed meanwhile.
    this.last = this.deps.state();
    this.marks = viewer.scene.primitives.add(new BillboardCollection({ scene: viewer.scene })) as BillboardCollection;
    this.height = this.deps.cameraHeight();
    this.redraw(true);
  }

  sync(state: AnalysisSync) {
    this.last = state;
    this.redraw(false);
  }

  onCamera(height: number, settled = false) {
    this.height = height;
    // Screen layout (D4) depends on the view, so it is redone when the camera stops.
    if (settled || cellDegrees(height) !== this.cell) this.redraw(true);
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

  /** Projection to CSS pixels for the current view; null for points behind the globe or far off screen. */
  private projector(): Project {
    const v = this.viewer;
    if (!v) return () => null;
    const scene = v.scene;
    const occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, v.camera.positionWC);
    const w = scene.canvas.clientWidth, h = scene.canvas.clientHeight;
    const scratch = new Cartesian2();
    return (lon, lat) => {
      const p = Cartesian3.fromDegrees(lon, lat, LIFT);
      if (!occluder.isPointVisible(p)) return null;
      const s = scene.cartesianToCanvasCoordinates(p, scratch);
      if (!s || s.x < -w || s.x > 2 * w || s.y < -h || s.y > 2 * h) return null;
      return [s.x, s.y];
    };
  }

  private redraw(force: boolean) {
    if (!this.marks || this.destroyed) return;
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
    this.marks.removeAll();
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
    const selectedId = s.selectedIntelId;
    const hoveredId = s.hoveredIntelId;
    // The selected record is drawn on its own, outside any cluster, so it is never hidden or overlapped.
    const free = located.filter((p) => events[p.idx]!.id !== selectedId);
    const sel = located.find((p) => events[p.idx]!.id === selectedId);
    // Clusters closer on screen than MIN_CLUSTER_GAP_PX merge, so counts never overprint (D4).
    const minDeg = this.cell * 0.5;
    const clusters = placeClusters(declutter(clusterPoints(free, this.cell), minDeg), sel ?? null, this.projector(), MIN_CLUSTER_GAP_PX, markerSize({ hollow: true, state: "selected" }));
    for (const c of clusters) {
      if (c.members.length === 1) {
        const i = c.members[0]!;
        this.addEvent(events[i]!, i, a, events[i]!.id === hoveredId ? "hover" : "normal");
        continue;
      }
      const n = c.members.length;
      sum.clusters++;
      const parts = composition(c.members.map((m) => events[m]!.category)).map((p) => ({ color: categoryColor(p.category), fraction: p.fraction }));
      const { image, size } = clusterImage(n, parts, false);
      this.marks.add({
        position: Cartesian3.fromDegrees(c.lon, c.lat, LIFT), image, width: size, height: size,
        // A selected record inside this cluster's footprint is drawn at its own position; the count moves aside.
        pixelOffset: c.offset[0] || c.offset[1] ? new Cartesian2(c.offset[0], c.offset[1]) : undefined,
        scaleByDistance: SCALE_BY_DISTANCE, disableDepthTestDistance: NO_DEPTH_WITHIN,
        id: this.track({ k: "c", members: c.members, bbox: c.bbox }),
      }).color = this.alpha(a);
    }
    if (sel) this.addEvent(events[sel.idx]!, sel.idx, a, "selected");
    for (const [countryId, count] of byCountry) {
      const p = this.deps.entityPoint(countryId)!;
      sum.countryMarkers++;
      sum.countryRecords += count;
      const { image, width, height } = countryBoxImage(count);
      this.marks.add({
        position: Cartesian3.fromDegrees(p[0], p[1], LIFT), image, width, height,
        pixelOffset: new Cartesian2(0, countryBoxOffset({ lon: p[0], lat: p[1] }, clusters, minDeg)),
        translucencyByDistance: new NearFarScalar(1.5e6, 1, 3.0e7, 0.85), disableDepthTestDistance: NO_DEPTH_WITHIN,
        id: this.track({ k: "n", countryId, count }),
      }).color = this.alpha(a);
    }
    this.reportStatus();
    this.viewer?.scene.requestRender();
  }

  private alpha(a: number) {
    return new Color(1, 1, 1, a);
  }

  private addEvent(e: IntelEvent, i: number, a: number, state: "normal" | "hover" | "selected") {
    const hollow = isAreaPrecision(e.location.precision);
    if (hollow) this.summary.rings++;
    else this.summary.points++;
    const { image, size } = markerImage({ shape: EVIDENCE_SHAPE[e.evidence_status] ?? "circle", color: categoryColor(e.category), hollow, state });
    this.marks!.add({
      position: Cartesian3.fromDegrees(e.location.point![0], e.location.point![1], LIFT),
      image, width: size, height: size,
      scaleByDistance: SCALE_BY_DISTANCE,
      disableDepthTestDistance: state === "selected" ? Number.POSITIVE_INFINITY : NO_DEPTH_WITHIN,
      eyeOffset: state === "normal" ? undefined : new Cartesian3(0, 0, -10),
      id: this.track({ k: "e", i }),
    }).color = this.alpha(a);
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
      if (this.marks) this.viewer.scene.primitives.remove(this.marks);
      this.viewer.scene.requestRender();
    }
    this.marks = undefined;
    this.shownEvents = [];
    this.onStatus = undefined;
  }
}
