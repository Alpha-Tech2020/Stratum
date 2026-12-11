import type { GraphicsQuality, VisualMode } from "../design/preferences";

/**
 * Globe presentation (ADR-035): how the planet is drawn, never what data it shows.
 * A visual mode changes imagery grading, lighting, atmosphere, sky and border styling;
 * graphics quality changes rendering cost. Both are plain tables so the choices are
 * reviewable and testable without a WebGL context.
 */

export interface ImageryGrade {
  brightness: number;
  contrast: number;
  saturation: number;
  gamma: number;
}

export interface ModeStyle {
  label: string;
  description: string;
  /** Daytime imagery grading (Natural Earth II, Blue Marble, Landsat). */
  imagery: ImageryGrade;
  /**
   * Ocean-depth grading (shaded bathymetry under Blue Marble NG's flat deep-ocean fill):
   * dark and restrained, so shelves and basins read as depth, not colour (ADR-040).
   */
  ocean: ImageryGrade;
  /** Lighting with a day/night terminator at planetary scale (key light or real Sun, see Sunlight). */
  lighting: boolean;
  /** Night-lights imagery: off, only on the night side (with lighting), or over the whole globe. */
  nightLights: "off" | "night-side" | "full";
  /** Sparse starfield (brightest Tycho-2 stars only); otherwise plain near-black space. */
  stars: boolean;
  groundAtmosphere: boolean;
  sky: { show: boolean; brightnessShift: number; saturationShift: number; hueShift: number };
  /** Sky atmosphere light intensity (Cesium default 50): lower is a thinner, quieter rim. */
  atmosphereLightIntensity: number;
  fog: boolean;
  background: string;
  globeBase: string;
  /** Country borders (names are not drawn on the globe, ADR-039). */
  borders: { stroke: string; alpha: number; fillAlpha: number };
}

export const MODES: Record<VisualMode, ModeStyle> = {
  cinematic: {
    label: "Cinematic",
    description: "Blue Marble and, close up, Landsat imagery in natural colour, lit by a key light, with a thin atmosphere and a near-black sky.",
    // Blue Marble NG is a dark product (true reflectance); lift the midtones, not the blacks.
    imagery: { brightness: 1.08, contrast: 1.04, saturation: 1.04, gamma: 1.18 },
    ocean: { brightness: 0.4, contrast: 1.0, saturation: 0.92, gamma: 1.0 },
    lighting: true,
    nightLights: "night-side",
    stars: true,
    groundAtmosphere: true,
    // a thin, neutral rim: less blue and less bright than Cesium's default
    sky: { show: true, brightnessShift: -0.18, saturationShift: -0.28, hueShift: 0 },
    atmosphereLightIntensity: 16,
    fog: true,
    background: "#020306",
    globeBase: "#060b12",
    borders: { stroke: "#e8edf2", alpha: 0.26, fillAlpha: 0.0 },
  },
  analytical: {
    label: "Analytical",
    description: "A quiet, evenly lit grey surface with clear borders, so data colours carry the meaning.",
    imagery: { brightness: 0.62, contrast: 0.92, saturation: 0.12, gamma: 1.2 },
    ocean: { brightness: 0.34, contrast: 0.85, saturation: 0.12, gamma: 1.1 },
    lighting: false,
    nightLights: "off",
    stars: false,
    groundAtmosphere: false,
    sky: { show: true, brightnessShift: -0.7, saturationShift: -0.8, hueShift: 0 },
    atmosphereLightIntensity: 6,
    fog: false,
    background: "#05070a",
    globeBase: "#10151b",
    borders: { stroke: "#c9d1da", alpha: 0.7, fillAlpha: 0.04 },
  },
  night: {
    label: "Night",
    description: "Night lights from NASA Black Marble (a 2016 composite, not live) over a darkened surface.",
    imagery: { brightness: 0.16, contrast: 1.1, saturation: 0.0, gamma: 1.0 },
    ocean: { brightness: 0.1, contrast: 1.0, saturation: 0.5, gamma: 1.0 },
    lighting: false,
    nightLights: "full",
    stars: true,
    groundAtmosphere: true,
    // a faint blue rim (not grey): the planet's edge stays legible against black space
    sky: { show: true, brightnessShift: -0.52, saturationShift: -0.08, hueShift: 0 },
    atmosphereLightIntensity: 7,
    fog: true,
    background: "#010204",
    globeBase: "#03060a",
    borders: { stroke: "#aab3bd", alpha: 0.3, fillAlpha: 0.0 },
  },
};

/**
 * Night-lights grading: pale, neutral light (the source is a radiance composite rendered
 * in warm tones; STRATUM keeps the brightness and drops most of the colour so lights read as
 * light, not as a gold data layer, and stay distinct from markers).
 */
export const NIGHT_LIGHTS_GRADE: ImageryGrade = { brightness: 1.05, contrast: 1.2, saturation: 0.08, gamma: 0.95 };

/**
 * Presentation key light (ADR-040): the direction light travels, for a camera at `position`
 * with screen axes `right` and `up` (all Earth-fixed). The light comes from behind the
 * viewer, a little up and to the left, so the visible hemisphere is in daylight and the
 * terminator falls just past the right-hand limb. Not the real Sun.
 */
export function presentationLightDirection(
  position: { x: number; y: number; z: number },
  right: { x: number; y: number; z: number },
  up: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const len = Math.hypot(position.x, position.y, position.z) || 1;
  // vector toward the light source
  const s = {
    x: position.x / len - 0.62 * right.x + 0.28 * up.x,
    y: position.y / len - 0.62 * right.y + 0.28 * up.y,
    z: position.z / len - 0.62 * right.z + 0.28 * up.z,
  };
  const l = Math.hypot(s.x, s.y, s.z) || 1;
  return { x: -s.x / l, y: -s.y / l, z: -s.z / l };
}

export interface QualityStyle {
  label: string;
  description: string;
  /** Maximum device pixels per CSS pixel the globe renders at. */
  maxPixelRatio: number;
  fxaa: boolean;
  /** Multisample anti-aliasing samples (WebGL 2 only; 1 = off). */
  msaa: number;
  /** Terrain/imagery tile refinement: lower = sharper and more tiles. */
  maximumScreenSpaceError: number;
  /** Per-fragment sky atmosphere (smoother limb, more GPU). */
  perFragmentAtmosphere: boolean;
  /** Globe tiles kept in memory beyond those in view (bounded cache; Cesium default 100). */
  tileCacheSize: number;
}

export const QUALITY: Record<GraphicsQuality, QualityStyle> = {
  performance: {
    label: "Performance",
    description: "Renders at 1× pixel density with fewer imagery tiles. For long sessions, older devices or low battery.",
    maxPixelRatio: 1,
    fxaa: false,
    msaa: 1,
    maximumScreenSpaceError: 3,
    perFragmentAtmosphere: false,
    tileCacheSize: 60,
  },
  balanced: {
    label: "Balanced",
    description: "1.5× pixel density with edge smoothing. The default, and the suggested setting for an iPad Air (M3).",
    maxPixelRatio: 1.5,
    fxaa: true,
    msaa: 1,
    maximumScreenSpaceError: 2,
    perFragmentAtmosphere: false,
    tileCacheSize: 100,
  },
  high: {
    label: "High",
    description: "Up to 2× pixel density, multisampling where WebGL 2 allows, sharper imagery and a smoother atmosphere.",
    maxPixelRatio: 2,
    fxaa: false,
    msaa: 4,
    maximumScreenSpaceError: 1.5,
    perFragmentAtmosphere: true,
    tileCacheSize: 160,
  },
};

/** Cesium resolution scale for a device pixel ratio under a quality setting (viewer renders at devicePixelRatio × scale). */
export function resolutionScale(devicePixelRatio: number, q: QualityStyle): number {
  const dpr = devicePixelRatio || 1;
  return Math.min(dpr, q.maxPixelRatio) / dpr;
}

/** Lighting fades out below this camera height (m) so zoomed-in views are evenly lit. */
export const LIGHTING_FADE_OUT = 5.0e6;
/** Full lighting above this height: the terminator is visible at planetary scale. */
export const LIGHTING_FADE_IN = 1.2e7;

/** Country-name tiers by focus-extent area (square degrees): large countries are named first. */
export function labelTier(areaDeg2: number): { far: number } {
  if (areaDeg2 > 300) return { far: 2.2e7 };
  if (areaDeg2 > 40) return { far: 9.0e6 };
  if (areaDeg2 > 4) return { far: 3.6e6 };
  return { far: 1.4e6 };
}
