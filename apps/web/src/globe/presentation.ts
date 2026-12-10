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
  /** Daytime imagery grading (Natural Earth II, Blue Marble). */
  imagery: ImageryGrade;
  /** Sun lighting from the scene clock: day/night terminator at planetary scale. */
  lighting: boolean;
  /** Night-lights imagery: off, only on the night side (with lighting), or over the whole globe. */
  nightLights: "off" | "night-side" | "full";
  stars: boolean;
  groundAtmosphere: boolean;
  sky: { show: boolean; brightnessShift: number; saturationShift: number; hueShift: number };
  fog: boolean;
  background: string;
  globeBase: string;
  /** Country borders (names are not drawn on the globe, ADR-039). */
  borders: { stroke: string; alpha: number; fillAlpha: number };
}

export const MODES: Record<VisualMode, ModeStyle> = {
  cinematic: {
    label: "Cinematic",
    description: "Satellite and shaded-relief imagery with sun lighting, deep oceans and a restrained atmosphere.",
    imagery: { brightness: 0.98, contrast: 1.12, saturation: 1.06, gamma: 1.02 },
    lighting: true,
    nightLights: "night-side",
    stars: true,
    groundAtmosphere: true,
    // less blue haze than Cesium's default: the rim reads as atmosphere, not a glow
    sky: { show: true, brightnessShift: -0.12, saturationShift: -0.18, hueShift: 0 },
    fog: true,
    background: "#05080d",
    globeBase: "#08111c",
    borders: { stroke: "#e8edf2", alpha: 0.3, fillAlpha: 0.0 },
  },
  analytical: {
    label: "Analytical",
    description: "Muted, evenly lit surface with stronger borders so data overlays read clearly.",
    imagery: { brightness: 0.6, contrast: 1.1, saturation: 0.22, gamma: 1.12 },
    lighting: false,
    nightLights: "off",
    stars: false,
    groundAtmosphere: false,
    sky: { show: true, brightnessShift: -0.62, saturationShift: -0.6, hueShift: 0 },
    fog: false,
    background: "#05080d",
    globeBase: "#0d131b",
    borders: { stroke: "#c9d1da", alpha: 0.72, fillAlpha: 0.05 },
  },
  night: {
    label: "Night",
    description: "Dark surface with NASA Black Marble night lights (a 2016 composite, not live) where the imagery is reachable.",
    imagery: { brightness: 0.2, contrast: 1.15, saturation: 0.1, gamma: 1.0 },
    lighting: false,
    nightLights: "full",
    stars: true,
    groundAtmosphere: true,
    sky: { show: true, brightnessShift: -0.55, saturationShift: -0.25, hueShift: 0.02 },
    fog: true,
    background: "#010204",
    globeBase: "#03060a",
    borders: { stroke: "#aab3bd", alpha: 0.34, fillAlpha: 0.0 },
  },
};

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
  },
  balanced: {
    label: "Balanced",
    description: "1.5× pixel density with edge smoothing. The default.",
    maxPixelRatio: 1.5,
    fxaa: true,
    msaa: 1,
    maximumScreenSpaceError: 2,
    perFragmentAtmosphere: false,
  },
  high: {
    label: "High",
    description: "Up to 2× pixel density, multisampling where WebGL 2 allows, sharper imagery and a smoother atmosphere.",
    maxPixelRatio: 2,
    fxaa: false,
    msaa: 4,
    maximumScreenSpaceError: 1.5,
    perFragmentAtmosphere: true,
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
