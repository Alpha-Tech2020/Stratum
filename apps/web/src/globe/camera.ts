import { Cartesian3, EasingFunction, Math as CMath, Rectangle, type Viewer } from "cesium";
import type { BBox } from "../data/types";

export const HOME = { lon: 10, lat: 25, height: 14_500_000 };

/** Expand a bbox by a fraction of its size, handling antimeridian-crossing boxes (west > east). */
export function padBBox([w, s, e, n]: BBox, frac = 0.15): BBox {
  const width = e >= w ? e - w : e + 360 - w;
  const height = n - s;
  const dx = Math.max(width * frac, 0.5);
  const dy = Math.max(height * frac, 0.5);
  const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
  if (width + 2 * dx >= 360) return [-180, Math.max(-90, s - dy), 180, Math.min(90, n + dy)];
  return [wrap(w - dx), Math.max(-90, s - dy), wrap(e + dx), Math.min(90, n + dy)];
}

export function flyToBBox(viewer: Viewer, bbox: BBox, duration?: number) {
  const [w, s, e, n] = padBBox(bbox);
  viewer.camera.cancelFlight();
  viewer.camera.flyTo({
    destination: Rectangle.fromDegrees(w, s, e, n),
    duration,
    easingFunction: EasingFunction.QUADRATIC_IN_OUT,
  });
}

/** Fly to a point, looking straight down from `height` metres. */
export function flyToPoint(viewer: Viewer, lon: number, lat: number, height = 2_500_000, duration = 1.6) {
  viewer.camera.cancelFlight();
  viewer.camera.flyTo({
    destination: Cartesian3.fromDegrees(lon, lat, height),
    orientation: { heading: 0, pitch: CMath.toRadians(-90), roll: 0 },
    duration,
    easingFunction: EasingFunction.QUADRATIC_IN_OUT,
  });
}

export function flyHome(viewer: Viewer, duration = 1.8) {
  viewer.camera.cancelFlight();
  viewer.camera.flyTo({
    destination: Cartesian3.fromDegrees(HOME.lon, HOME.lat, HOME.height),
    orientation: { heading: 0, pitch: CMath.toRadians(-90), roll: 0 },
    duration,
    easingFunction: EasingFunction.QUADRATIC_IN_OUT,
  });
}
