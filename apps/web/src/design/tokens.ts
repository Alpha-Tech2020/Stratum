/**
 * Design tokens that JavaScript needs (motion, breakpoints, globe colours). Mirrors
 * src/styles/tokens.css; keep the two in step (ADR-034, ADR-039).
 */

/** Durations in milliseconds (CSS: --dur-*). */
export const DURATION = { instant: 120, 1: 200, 2: 260, 3: 340, 4: 420 } as const;

/** Compact layout: portrait tablets and narrow windows. Panels become sheets. */
export const COMPACT_QUERY = "(max-width: 1100px) and (orientation: portrait), (max-width: 760px)";
/** Below this width, the left workspace hides while an inspector is docked. */
export const MEDIUM_MAX = 1100;

/** Colours used by Cesium primitives (they cannot read CSS variables). */
export const GLOBE_COLORS = {
  space: "#05080d",
  bg: "#05080d",
  /** Champagne: the selected geography and focus. Never used for data. */
  accent: "#d9b875",
  accentStrong: "#f0d396",
  text1: "#f5f5f7",
  text2: "#a1a8b3",
  neutral: "#cdd6de",
  dark: "#05080d",
} as const;

/** True if the user (system setting or STRATUM preference) asked for reduced motion. */
export function prefersReducedMotion(): boolean {
  const pref = document.documentElement.dataset.motion;
  if (pref === "reduce") return true;
  if (pref === "full") return false;
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
