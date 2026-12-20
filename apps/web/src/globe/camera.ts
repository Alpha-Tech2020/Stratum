import { Cartesian3, Cartographic, EasingFunction, Math as CMath, PerspectiveFrustum, Rectangle, type Viewer } from "cesium";
import type { BBox } from "../data/types";

/** Planetary view: the globe fills most of the screen height (3.V.2), Europe and Africa centred. */
export const HOME = { lon: 12, lat: 22, height: 12_400_000 };

/** Screen-space margins (CSS px) covered by floating UI: frame targets in what remains visible. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export interface FlightOptions {
  insets?: Insets;
  /** Reduced motion: arrive without animation. */
  instant?: boolean;
  /** Override the adaptive duration (seconds). */
  duration?: number;
  onComplete?: () => void;
  onCancel?: () => void;
}

const wrapLon = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
const clampLat = (y: number) => Math.max(-89.5, Math.min(89.5, y));

/** Smallest extent framed, in degrees: a city-state or atoll is shown with its surroundings. */
export const MIN_SPAN_DEG = 3;

/** Grow a bbox about its centre until it spans at least `min` degrees each way (antimeridian-safe). */
export function ensureSpan([w, s, e, n]: BBox, min = MIN_SPAN_DEG): BBox {
  const width = e >= w ? e - w : e + 360 - w;
  const dx = Math.max(0, (min - width) / 2);
  const dy = Math.max(0, (min - (n - s)) / 2);
  if (!dx && !dy) return [w, s, e, n];
  return [wrapLon(w - dx), clampLat(s - dy), wrapLon(e + dx), clampLat(n + dy)];
}

export type CameraIntent = { kind: "frame"; id: string } | { kind: "home" } | null;

interface SelectionState {
  selectedId: string | null;
  selectedEvent: unknown;
  selectedIntel: unknown;
}

/**
 * What a change of selection asks of the camera. One rule for every way of selecting
 * (globe, search, tables, charts, links): a country is framed; clearing a country with
 * nothing else selected returns to the planetary view. Ports, chokepoints and events keep
 * their own behaviour, and selecting another country goes there directly.
 */
export function selectionIntent(prev: SelectionState, next: SelectionState, isCountry: (id: string) => boolean): CameraIntent {
  if (next.selectedId === prev.selectedId) return null;
  if (next.selectedId) return isCountry(next.selectedId) ? { kind: "frame", id: next.selectedId } : null;
  if (prev.selectedId && isCountry(prev.selectedId) && !next.selectedEvent && !next.selectedIntel) return { kind: "home" };
  return null;
}

/** Expand a bbox by a fraction of its size, handling antimeridian-crossing boxes (west > east). */
export function padBBox([w, s, e, n]: BBox, frac = 0.15): BBox {
  const width = e >= w ? e - w : e + 360 - w;
  const height = n - s;
  const dx = Math.max(width * frac, 0.5);
  const dy = Math.max(height * frac, 0.5);
  if (width + 2 * dx >= 360) return [-180, Math.max(-90, s - dy), 180, Math.min(90, n + dy)];
  return [wrapLon(w - dx), Math.max(-90, s - dy), wrapLon(e + dx), Math.min(90, n + dy)];
}

/**
 * Grow a bbox so that, framed in the whole canvas, its original extent lands inside the
 * part of the canvas not covered by `insets` (a bottom sheet, floating search...).
 * Degree-space approximation: accurate for regional extents, conservative for large ones.
 */
export function insetBBox([w, s, e, n]: BBox, insets: Insets, size: { width: number; height: number }): BBox {
  const vw = size.width - insets.left - insets.right;
  const vh = size.height - insets.top - insets.bottom;
  if (vw < 80 || vh < 80) return [w, s, e, n];
  const width = e >= w ? e - w : e + 360 - w;
  const height = n - s;
  const west = w - (width * insets.left) / vw;
  const east = e + (width * insets.right) / vw;
  const south = clampLat(s - (height * insets.bottom) / vh);
  const north = clampLat(n + (height * insets.top) / vh);
  if (east - west >= 360) return [-180, south, 180, north];
  return [wrapLon(west), south, wrapLon(east), north];
}

/** Ground metres per CSS pixel at the centre of the view from `height` (vertical view). */
export function metresPerPixel(height: number, fovy: number, canvasHeight: number): number {
  return (2 * height * Math.tan(fovy / 2)) / Math.max(1, canvasHeight);
}

/**
 * Camera centre so that a point appears in the middle of the visible region instead of
 * the middle of the canvas (looking straight down).
 */
export function offsetCentre(lon: number, lat: number, height: number, insets: Insets, size: { width: number; height: number }, fovy: number) {
  const mpp = metresPerPixel(height, fovy, size.height);
  const dyPx = (insets.bottom - insets.top) / 2; // >0: point must sit above the canvas centre
  const dxPx = (insets.left - insets.right) / 2; // >0: point must sit right of the centre
  const dLat = (dyPx * mpp) / 111_320;
  const dLon = (dxPx * mpp) / (111_320 * Math.max(0.15, Math.cos(CMath.toRadians(lat))));
  return { lon: wrapLon(lon - dLon), lat: clampLat(lat - dLat) };
}

/**
 * Flight duration (seconds) from the angular distance travelled and the change in
 * altitude: short hops are quick, planetary journeys take longer but stay under 3 s.
 */
export function adaptiveDuration(from: { lon: number; lat: number; height: number }, to: { lon: number; lat: number; height: number }): number {
  const r = CMath.toRadians;
  const a = Math.sin(r(to.lat - from.lat) / 2) ** 2 + Math.cos(r(from.lat)) * Math.cos(r(to.lat)) * Math.sin(r(to.lon - from.lon) / 2) ** 2;
  const angle = 2 * Math.asin(Math.min(1, Math.sqrt(a))); // radians, 0..π
  const zoom = Math.abs(Math.log10(Math.max(1, to.height) / Math.max(1, from.height)));
  return Math.min(2.8, Math.max(0.6, 0.55 + 1.25 * Math.sqrt(angle / Math.PI) + 0.32 * zoom));
}

function current(viewer: Viewer) {
  const c = viewer.camera.positionCartographic;
  return { lon: CMath.toDegrees(c.longitude), lat: CMath.toDegrees(c.latitude), height: c.height };
}

function fovy(viewer: Viewer): number {
  const f = viewer.camera.frustum;
  return f instanceof PerspectiveFrustum && f.fovy !== undefined ? f.fovy : CMath.toRadians(60);
}

function size(viewer: Viewer) {
  const c = viewer.scene.canvas;
  return { width: c.clientWidth || c.width, height: c.clientHeight || c.height };
}

function easing(duration: number) {
  return duration <= 1.2 ? EasingFunction.CUBIC_IN_OUT : EasingFunction.QUARTIC_IN_OUT;
}

/** Beyond this extent (degrees) the degree-space inset approximation breaks down. */
export const WIDE_DEG = 60;

/** Centre of a bbox, antimeridian-safe. */
export function bboxCentre([w, s, e, n]: BBox) {
  const width = e >= w ? e - w : e + 360 - w;
  return { lon: wrapLon(w + width / 2), lat: (s + n) / 2, width, height: n - s };
}

/** How much higher the camera must be so that what fills the canvas fits the visible area. */
export function insetScale(insets: Insets, size: { width: number; height: number }) {
  const fx = (size.width - insets.left - insets.right) / size.width;
  const fy = (size.height - insets.top - insets.bottom) / size.height;
  return 1 / Math.max(0.2, Math.min(fx, fy));
}

/** Fly to a bbox, framed in the visible part of the canvas. North up, looking down. */
export function flyToBBox(viewer: Viewer, bbox: BBox, opts: FlightOptions = {}) {
  const padded = padBBox(ensureSpan(bbox));
  const c = bboxCentre(padded);
  if (c.width > WIDE_DEG || c.height > WIDE_DEG) {
    // Russia, Canada, Antarctica: centre on the extent and rise until it fits the visible
    // area, never beyond the planetary view (which already shows a whole hemisphere).
    const fit = Cartographic.fromCartesian(viewer.camera.getRectangleCameraCoordinates(Rectangle.fromDegrees(...padded))).height;
    return flyToPoint(viewer, c.lon, c.lat, Math.min(HOME.height, fit * insetScale(opts.insets ?? NO_INSETS, size(viewer))), opts);
  }
  const [w, s, e, n] = insetBBox(padded, opts.insets ?? NO_INSETS, size(viewer));
  const rect = Rectangle.fromDegrees(w, s, e, n);
  const dest = Cartographic.fromCartesian(viewer.camera.getRectangleCameraCoordinates(rect));
  const to = { lon: CMath.toDegrees(dest.longitude), lat: CMath.toDegrees(dest.latitude), height: dest.height };
  const duration = opts.instant ? 0 : opts.duration ?? adaptiveDuration(current(viewer), to);
  viewer.camera.cancelFlight();
  viewer.camera.flyTo({
    destination: rect,
    orientation: { heading: 0, pitch: CMath.toRadians(-90), roll: 0 },
    duration,
    easingFunction: easing(duration),
    complete: opts.onComplete,
    cancel: opts.onCancel,
  });
  return duration;
}

/** Fly to a point, looking straight down from `height` metres, framed in the visible region. */
export function flyToPoint(viewer: Viewer, lon: number, lat: number, height = 2_500_000, opts: FlightOptions = {}) {
  const c = offsetCentre(lon, lat, height, opts.insets ?? NO_INSETS, size(viewer), fovy(viewer));
  const duration = opts.instant ? 0 : opts.duration ?? adaptiveDuration(current(viewer), { ...c, height });
  viewer.camera.cancelFlight();
  viewer.camera.flyTo({
    destination: Cartesian3.fromDegrees(c.lon, c.lat, height),
    orientation: { heading: 0, pitch: CMath.toRadians(-90), roll: 0 },
    duration,
    easingFunction: easing(duration),
    complete: opts.onComplete,
    cancel: opts.onCancel,
  });
  return duration;
}

/** Return to the planetary view (north up), centred in the visible region. */
export function flyHome(viewer: Viewer, opts: FlightOptions = {}) {
  return flyToPoint(viewer, HOME.lon, HOME.lat, HOME.height, opts);
}
