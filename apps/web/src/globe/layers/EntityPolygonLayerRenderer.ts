import {
  ArcType,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  GroundPolylineGeometry,
  GroundPolylinePrimitive,
  PerInstanceColorAppearance,
  PolygonGeometry,
  PolygonHierarchy,
  PolylineColorAppearance,
  Primitive,
  type Viewer,
} from "cesium";
import type { EntityLayerData } from "../../data/client";
import type { LayerManifest } from "../../data/types";
import type { EntityLayerRenderer, StatusSink } from "./types";

type Ring = number[][];

/** Thematic colours applied by a choropleth: entity id -> CSS colour; absent = no data. */
export interface ThematicFill {
  colors: Map<string, string>;
  noData: string;
  noDataAlpha: number;
  opacity: number;
}

const FILL_BASE = 0.05;
const FILL_HOVER = 0.22;
const FILL_SELECTED = 0.32;

function ringToPositions(ring: Ring): Cartesian3[] {
  const coords = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1]
    ? ring.slice(0, -1)
    : ring;
  return Cartesian3.fromDegreesArray(coords.flatMap(([lon, lat]) => [lon!, lat!]));
}

function polygonsOf(geom: GeoJSON.Geometry): Ring[][] {
  if (geom.type === "Polygon") return [geom.coordinates as Ring[]];
  if (geom.type === "MultiPolygon") return geom.coordinates as Ring[][];
  return [];
}

/** Waits for an asynchronously built primitive, requesting renders so it gets processed. */
function whenReady(
  viewer: Viewer,
  prim: { ready: boolean; isDestroyed(): boolean },
  signal?: AbortSignal,
  timeoutMs = 60_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    const tick = () => {
      if (signal?.aborted) return reject(signal.reason ?? new Error("aborted"));
      if (prim.isDestroyed() || viewer.isDestroyed()) return reject(new Error("primitive destroyed"));
      if (prim.ready) return resolve();
      if (performance.now() - t0 > timeoutMs) return reject(new Error("timed out building geometry"));
      viewer.scene.requestRender();
      setTimeout(tick, 50);
    };
    tick();
  });
}

/**
 * Renders entity polygons (e.g. countries) as one batched fill primitive plus one
 * batched ground-clamped border primitive, with per-instance colours for hover and
 * selection. Picking resolves to STRATUM entity IDs.
 */
export class EntityPolygonLayerRenderer implements EntityLayerRenderer {
  readonly pickable = true as const;
  /** Rebuilding country geometry takes seconds on a tablet, so hidden layers are kept. */
  readonly releaseWhenHidden = false;
  private viewer?: Viewer;
  private fill?: Primitive;
  private borders?: GroundPolylinePrimitive;
  private fillIds = new Map<string, string[]>(); // entity id -> fill instance ids
  private borderIds = new Map<string, string[]>();
  private opacity: number;
  private hovered: string | null = null;
  private selected: string | null = null;
  private readonly fillColor: Color;
  private readonly strokeColor: Color;
  private readonly accent = Color.fromCssColorString("#7cc4d8");
  private ready = false;
  private visible = true;
  private thematic: { fill: ThematicFill; colors: Map<string, Color>; noData: Color } | null = null;
  /** Countries in the comparison workspace: entity id -> series colour (border). */
  private compared = new Map<string, Color>();

  /** Source GeoJSON; dropped once the GPU geometry is built. */
  private data?: EntityLayerData;

  constructor(readonly manifest: LayerManifest, data: EntityLayerData) {
    this.data = data;
    this.opacity = manifest.display.default_opacity;
    this.fillColor = Color.fromCssColorString(manifest.display.fill ?? "#6f8aa6");
    this.strokeColor = Color.fromCssColorString(manifest.display.stroke ?? "#8fa3b8");
  }

  async attach(viewer: Viewer, onStatus: StatusSink, signal?: AbortSignal): Promise<void> {
    if (!this.data) throw new Error("renderer already attached or destroyed");
    this.viewer = viewer;
    onStatus("loading");
    const fillInstances: GeometryInstance[] = [];
    const borderInstances: GeometryInstance[] = [];
    let skipped = 0;
    const { features } = this.data.geometry;
    this.data = undefined; // geometry instances copy what they need
    for (const feature of features) {
      const eid = String(feature.id ?? (feature.properties as { entity_id?: string } | null)?.entity_id);
      if (!feature.geometry) continue;
      const fids: string[] = [];
      const bids: string[] = [];
      polygonsOf(feature.geometry).forEach((rings, pi) => {
        const [outer, ...holes] = rings;
        if (!outer || outer.length < 4) {
          skipped++;
          return;
        }
        try {
          const id = `${eid}|${pi}`;
          fillInstances.push(
            new GeometryInstance({
              id,
              geometry: new PolygonGeometry({
                polygonHierarchy: new PolygonHierarchy(ringToPositions(outer), holes.map((h) => new PolygonHierarchy(ringToPositions(h)))),
                arcType: ArcType.RHUMB,
                vertexFormat: PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
              }),
              attributes: { color: ColorGeometryInstanceAttribute.fromColor(this.fillColor.withAlpha(FILL_BASE * this.opacity)) },
            }),
          );
          fids.push(id);
          rings.forEach((ring, ri) => {
            const bid = `${eid}|${pi}|${ri}`;
            borderInstances.push(
              new GeometryInstance({
                id: bid,
                geometry: new GroundPolylineGeometry({ positions: ringToPositions([...ring, ring[0]!]), width: 1.0, arcType: ArcType.RHUMB }),
                attributes: { color: ColorGeometryInstanceAttribute.fromColor(this.strokeColor.withAlpha(0.7 * this.opacity)) },
              }),
            );
            bids.push(bid);
          });
        } catch {
          skipped++;
        }
      });
      this.fillIds.set(eid, fids);
      this.borderIds.set(eid, bids);
    }
    this.fill = viewer.scene.primitives.add(
      new Primitive({
        geometryInstances: fillInstances,
        appearance: new PerInstanceColorAppearance({ flat: true, translucent: true }),
        asynchronous: true,
        releaseGeometryInstances: true,
      }),
    ) as Primitive;
    this.borders = viewer.scene.primitives.add(
      new GroundPolylinePrimitive({
        geometryInstances: borderInstances,
        appearance: new PolylineColorAppearance({ translucent: true }),
        asynchronous: true,
        releaseGeometryInstances: true,
      }),
    ) as GroundPolylinePrimitive;
    try {
      await Promise.all([whenReady(viewer, this.fill, signal), whenReady(viewer, this.borders, signal)]);
    } catch (e) {
      onStatus("error", (e as Error).message);
      throw e;
    }
    this.ready = true;
    this.applyShow();
    this.applyAll();
    onStatus(skipped ? "degraded" : "ready", skipped ? `${skipped} polygon parts could not be built` : undefined);
  }

  entityIdFromPick(picked: unknown): string | null {
    const p = picked as { primitive?: unknown; id?: unknown } | undefined;
    if (!p || (p.primitive !== this.fill && p.primitive !== this.borders) || typeof p.id !== "string") return null;
    return p.id.split("|")[0] ?? null;
  }

  private colorsFor(eid: string): { fill: Color; stroke: Color } {
    const o = this.opacity;
    const cmp = this.compared.get(eid);
    if (this.thematic) {
      // Thematic mode: the fill carries data, so highlight moves to the border and the
      // selected country keeps its data colour.
      const t = this.thematic;
      const data = t.colors.get(eid);
      const fill = data ? data.withAlpha(t.fill.opacity) : t.noData.withAlpha(t.fill.noDataAlpha);
      const stroke =
        eid === this.selected ? this.accent
          : eid === this.hovered ? Color.WHITE
            : cmp ?? this.strokeColor.withAlpha(Math.max(0.35, 0.6 * (this.visible ? o : 0.6)));
      return { fill: eid === this.hovered && data ? Color.lerp(fill, Color.WHITE.withAlpha(fill.alpha), 0.18, new Color()) : fill, stroke };
    }
    if (eid === this.selected) return { fill: this.accent.withAlpha(FILL_SELECTED * Math.max(o, 0.4)), stroke: this.accent.withAlpha(Math.max(o, 0.6)) };
    if (eid === this.hovered) return { fill: Color.WHITE.withAlpha(FILL_HOVER * Math.max(o, 0.4)), stroke: Color.WHITE.withAlpha(0.9 * Math.max(o, 0.5)) };
    if (cmp) return { fill: cmp.withAlpha(0.18 * Math.max(o, 0.5)), stroke: cmp };
    return { fill: this.fillColor.withAlpha(FILL_BASE * o), stroke: this.strokeColor.withAlpha(0.7 * o) };
  }

  /** Recolour fills from data without rebuilding geometry (null restores the plain style). */
  setThematic(fill: ThematicFill | null) {
    this.thematic = fill
      ? { fill, colors: new Map([...fill.colors].map(([id, c]) => [id, Color.fromCssColorString(c)])), noData: Color.fromCssColorString(fill.noData) }
      : null;
    this.applyShow();
    this.applyAll();
  }

  get hasThematic(): boolean {
    return this.thematic !== null;
  }

  setCompared(colors: Map<string, string>) {
    const prev = [...this.compared.keys()];
    this.compared = new Map([...colors].map(([id, c]) => [id, Color.fromCssColorString(c)]));
    for (const id of new Set([...prev, ...colors.keys()])) this.apply(id);
    this.viewer?.scene.requestRender();
  }

  isShown(): boolean {
    return this.ready && (this.visible || this.thematic !== null);
  }

  private applyShow() {
    const show = this.visible || this.thematic !== null;
    if (this.fill) this.fill.show = show;
    if (this.borders) this.borders.show = show;
  }

  private apply(eid: string | null) {
    if (!eid || !this.ready || !this.fill || !this.borders) return;
    const { fill, stroke } = this.colorsFor(eid);
    for (const id of this.fillIds.get(eid) ?? []) {
      const a = this.fill.getGeometryInstanceAttributes(id);
      if (a) a.color = ColorGeometryInstanceAttribute.toValue(fill, a.color);
    }
    for (const id of this.borderIds.get(eid) ?? []) {
      const a = this.borders.getGeometryInstanceAttributes(id);
      if (a) a.color = ColorGeometryInstanceAttribute.toValue(stroke, a.color);
    }
  }

  private applyAll() {
    for (const eid of this.fillIds.keys()) this.apply(eid);
    this.viewer?.scene.requestRender();
  }

  setHighlight(hoveredId: string | null, selectedId: string | null) {
    const prev = [this.hovered, this.selected];
    this.hovered = hoveredId;
    this.selected = selectedId;
    for (const id of new Set([...prev, hoveredId, selectedId])) this.apply(id);
    this.viewer?.scene.requestRender();
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.applyShow();
    this.applyAll();
  }

  setOpacity(opacity: number) {
    this.opacity = opacity;
    this.applyAll();
  }

  destroy() {
    if (this.viewer && !this.viewer.isDestroyed()) {
      if (this.fill) this.viewer.scene.primitives.remove(this.fill);
      if (this.borders) this.viewer.scene.primitives.remove(this.borders);
      this.viewer.scene.requestRender();
    }
    this.fill = undefined;
    this.borders = undefined;
    this.ready = false;
    this.data = undefined;
    this.fillIds.clear();
    this.borderIds.clear();
    this.thematic = null;
    this.compared.clear();
  }

  /** Entity ids with geometry in this layer. */
  entityIds(): string[] {
    return [...this.fillIds.keys()];
  }
}
