/**
 * Display preferences (visual mode, graphics quality, motion), kept in localStorage.
 * They change presentation only: never data, layer visibility, selection or time.
 */
export type VisualMode = "cinematic" | "analytical" | "night";
export type GraphicsQuality = "performance" | "balanced" | "high";
export type MotionPref = "system" | "reduce" | "full";
/**
 * Where the light on the globe comes from (ADR-040). "presentation": a fixed key light from
 * over the viewer's shoulder, so the visible side is in daylight (not the real Sun).
 * "solar": the real Sun position at a stated moment (page load, or "Update to now").
 */
export type Sunlight = "presentation" | "solar";

export const VISUAL_MODES: VisualMode[] = ["cinematic", "analytical", "night"];
export const QUALITIES: GraphicsQuality[] = ["performance", "balanced", "high"];
export const MOTION_PREFS: MotionPref[] = ["system", "reduce", "full"];
export const SUNLIGHTS: Sunlight[] = ["presentation", "solar"];

const KEY = "stratum.display.v1";

export interface DisplayPrefs {
  visualMode: VisualMode;
  quality: GraphicsQuality;
  motion: MotionPref;
  /** Cinematic mode: NASA Black Marble on the night side. Off by default (an optional remote layer). */
  nightLights: boolean;
  sunlight: Sunlight;
  /** Country names on the globe: optional, off by default (ADR-039, ADR-040). */
  countryLabels: boolean;
}

export const DEFAULT_PREFS: DisplayPrefs = { visualMode: "cinematic", quality: "balanced", motion: "system", nightLights: false, sunlight: "presentation", countryLabels: false };

export function loadPrefs(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): DisplayPrefs {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<DisplayPrefs>;
    return {
      visualMode: VISUAL_MODES.includes(p.visualMode as VisualMode) ? (p.visualMode as VisualMode) : DEFAULT_PREFS.visualMode,
      quality: QUALITIES.includes(p.quality as GraphicsQuality) ? (p.quality as GraphicsQuality) : DEFAULT_PREFS.quality,
      motion: MOTION_PREFS.includes(p.motion as MotionPref) ? (p.motion as MotionPref) : DEFAULT_PREFS.motion,
      nightLights: typeof p.nightLights === "boolean" ? p.nightLights : DEFAULT_PREFS.nightLights,
      sunlight: SUNLIGHTS.includes(p.sunlight as Sunlight) ? (p.sunlight as Sunlight) : DEFAULT_PREFS.sunlight,
      countryLabels: typeof p.countryLabels === "boolean" ? p.countryLabels : DEFAULT_PREFS.countryLabels,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: DisplayPrefs, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode or quota: preferences simply do not persist */
  }
}

/** Reflect the motion preference on <html data-motion> (read by tokens.css and prefersReducedMotion). */
export function applyMotionAttr(m: MotionPref) {
  if (typeof document === "undefined") return;
  if (m === "system") delete document.documentElement.dataset.motion;
  else document.documentElement.dataset.motion = m;
}

/** Reflect the graphics quality on <html data-quality> (Performance uses opaque glass without blur). */
export function applyQualityAttr(q: GraphicsQuality) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.quality = q;
}
