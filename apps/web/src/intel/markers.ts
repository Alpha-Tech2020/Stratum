import type { EvidenceStatus, GeoPrecision } from "../data/types";
import type { Cluster } from "./cluster";
import { AREA_PRECISIONS } from "./filter";

/**
 * Event marker vocabulary (ADR-036), shared by the globe renderer and the legend so the
 * two can never disagree:
 *
 * - shape   = evidence status (documented ●, preliminary ◆, reported ▲, disputed ■, inferred ⬢);
 * - fill    = location precision (filled: a place is known; hollow: only an area is known);
 * - colour  = category (from the dataset's manifest);
 * - size    = fixed per kind. Size and brightness never encode severity, fatalities or
 *             importance; a cluster's size grows only with how many records it holds.
 *
 * Shapes are SVG path strings in a 24×24 box so the same geometry draws on a canvas
 * (Path2D, for Cesium billboards) and in the legend (<svg>).
 */
export type MarkerShape = "circle" | "diamond" | "triangle" | "square" | "hexagon";

export const EVIDENCE_SHAPE: Record<EvidenceStatus, MarkerShape> = {
  documented: "circle",
  preliminary: "diamond",
  reported: "triangle",
  disputed: "square",
  inferred: "hexagon",
};

export const SHAPE_PATH: Record<MarkerShape, string> = {
  circle: "M12 4a8 8 0 1 0 0.001 0Z",
  diamond: "M12 2.5 21.5 12 12 21.5 2.5 12Z",
  triangle: "M12 3.2 21 19.5H3Z",
  square: "M4.5 4.5h15v15h-15Z",
  hexagon: "M12 3 19.8 7.5v9L12 21l-7.8-4.5v-9Z",
};

export function isAreaPrecision(p: GeoPrecision): boolean {
  return AREA_PRECISIONS.has(p);
}

export interface MarkerSpec {
  shape: MarkerShape;
  color: string;
  hollow: boolean;
  state: "normal" | "hover" | "selected";
}

/** On-screen size (CSS px) of an event marker: area markers are larger rings around a representative point. */
export function markerSize(spec: Pick<MarkerSpec, "hollow" | "state">): number {
  const base = spec.hollow ? 18 : 12;
  return spec.state === "selected" ? base + 8 : spec.state === "hover" ? base + 4 : base;
}

/** Cluster diameter (CSS px) from its record count: logarithmic, capped; never severity. */
export function clusterSize(count: number): number {
  return Math.round(Math.min(40, 22 + 6 * Math.log10(Math.max(1, count))));
}

/** Category composition of a cluster as arc fractions (sums to 1), largest first. */
export function composition(categories: string[]): { category: string; fraction: number }[] {
  const n = new Map<string, number>();
  for (const c of categories) n.set(c, (n.get(c) ?? 0) + 1);
  const total = categories.length || 1;
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([category, k]) => ({ category, fraction: k / total }));
}

/** Great-circle-free distance in degrees (longitude scaled by latitude), good enough for decluttering. */
export function degDistance(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  let dLon = Math.abs(a.lon - b.lon);
  if (dLon > 180) dLon = 360 - dLon;
  dLon *= Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.hypot(dLon, a.lat - b.lat);
}

/**
 * Merge clusters whose centres are closer than `minDeg` (defect D4: grid cells can put two
 * clusters on either side of a cell edge, drawing their counts on top of each other).
 * Members and bounding boxes are combined; the centre is the member-weighted mean.
 */
export function declutter(clusters: Cluster[], minDeg: number): Cluster[] {
  if (minDeg <= 0 || clusters.length < 2) return clusters;
  const out: Cluster[] = [];
  const sorted = [...clusters].sort((a, b) => b.members.length - a.members.length);
  for (const c of sorted) {
    const near = out.find((o) => degDistance(o, c) < minDeg);
    if (!near) {
      out.push({ ...c, members: [...c.members], bbox: [...c.bbox] as Cluster["bbox"] });
      continue;
    }
    const n1 = near.members.length;
    const n2 = c.members.length;
    near.lon = (near.lon * n1 + c.lon * n2) / (n1 + n2);
    near.lat = (near.lat * n1 + c.lat * n2) / (n1 + n2);
    near.members.push(...c.members);
    near.bbox = [Math.min(near.bbox[0], c.bbox[0]), Math.min(near.bbox[1], c.bbox[1]), Math.max(near.bbox[2], c.bbox[2]), Math.max(near.bbox[3], c.bbox[3])];
  }
  return out;
}

/** Country-level count boxes sit below the label point; pushed further down when a cluster is drawn there. */
export function countryBoxOffset(point: { lon: number; lat: number }, clusters: { lon: number; lat: number }[], minDeg: number): number {
  return clusters.some((c) => degDistance(c, point) < minDeg) ? 40 : 20;
}
