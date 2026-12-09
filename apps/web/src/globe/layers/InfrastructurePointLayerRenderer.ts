import {
  Cartesian2, Cartesian3, Color, DistanceDisplayCondition, HorizontalOrigin, LabelCollection, LabelStyle, PointPrimitiveCollection,
  VerticalOrigin, type PointPrimitive, type Viewer,
} from "cesium";
import type { EntityLayerData } from "../../data/client";
import type { LayerManifest } from "../../data/types";
import type { EntityLayerRenderer, StatusSink } from "./types";

export const INFRA_COLORS: Record<string, string> = { port: "#8fb3c4", chokepoint: "#e6ebf0", route: "#e6ebf0" };

/**
 * Point infrastructure (ports, chokepoints) from a `stratum-entities` point layer.
 * Every asset is drawn the same size within its category: STRATUM has no capacity or
 * traffic data for ports and invents none. Chokepoints and routes are labelled; their
 * points are representative locations of a strait or canal (hollow ring).
 */
export class InfrastructurePointLayerRenderer implements EntityLayerRenderer {
  readonly pickable = true as const;
  readonly releaseWhenHidden = true;
  private viewer?: Viewer;
  private points?: PointPrimitiveCollection;
  private labels?: LabelCollection;
  private readonly prims = new Map<string, { p: PointPrimitive; category: string }>();
  private visible = true;
  private opacity: number;
  private hovered: string | null = null;
  private selected: string | null = null;
  private destroyed = false;

  constructor(readonly manifest: LayerManifest, private readonly data: EntityLayerData) {
    this.opacity = manifest.display.default_opacity;
  }

  async attach(viewer: Viewer, onStatus: StatusSink, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    this.viewer = viewer;
    this.points = viewer.scene.primitives.add(new PointPrimitiveCollection()) as PointPrimitiveCollection;
    this.labels = viewer.scene.primitives.add(new LabelCollection()) as LabelCollection;
    for (const e of this.data.entities) {
      if (!e.label_point) continue;
      const category = String(e.attributes?.category ?? "port");
      const pos = Cartesian3.fromDegrees(e.label_point[0], e.label_point[1]);
      const p = this.points.add({ position: pos, id: e.id });
      this.prims.set(e.id, { p, category });
      if (category !== "port") {
        this.labels.add({
          position: pos, text: e.name, font: "11px ui-sans-serif, system-ui, sans-serif", fillColor: Color.fromCssColorString("#e6ebf0"),
          outlineColor: Color.fromCssColorString("#05070a"), outlineWidth: 3, style: LabelStyle.FILL_AND_OUTLINE,
          horizontalOrigin: HorizontalOrigin.LEFT, verticalOrigin: VerticalOrigin.CENTER, pixelOffset: new Cartesian2(10, 0),
          distanceDisplayCondition: new DistanceDisplayCondition(0, 1.1e7), id: e.id, // names collide when zoomed out; hover still shows them
        });
      }
    }
    this.style();
    onStatus("ready");
  }

  private style() {
    if (!this.points || !this.labels) return;
    const a = this.opacity;
    for (const [id, { p, category }] of this.prims) {
      const c = Color.fromCssColorString(INFRA_COLORS[category] ?? "#cdd5dd");
      const hi = id === this.selected || id === this.hovered;
      const ring = category !== "port";
      p.show = this.visible;
      p.pixelSize = ring ? 12 : hi ? 8 : 5;
      p.color = ring ? c.withAlpha(0.1 * a) : c.withAlpha(0.85 * a);
      p.outlineColor = hi ? Color.fromCssColorString("#7cc4d8") : ring ? c.withAlpha(a) : Color.fromCssColorString("#05070a").withAlpha(0.7 * a);
      p.outlineWidth = hi ? 2.5 : ring ? 2 : 1;
    }
    this.labels.show = this.visible;
    this.viewer?.scene.requestRender();
  }

  entityIdFromPick(picked: unknown): string | null {
    const p = picked as { id?: unknown } | undefined;
    return typeof p?.id === "string" && this.prims.has(p.id) ? p.id : null;
  }

  setHighlight(hoveredId: string | null, selectedId: string | null) {
    this.hovered = hoveredId;
    this.selected = selectedId;
    this.style();
  }

  isShown() {
    return this.visible && !this.destroyed;
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.style();
  }

  setOpacity(opacity: number) {
    this.opacity = opacity;
    this.style();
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
    this.prims.clear();
  }
}
