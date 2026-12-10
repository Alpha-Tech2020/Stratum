/**
 * Design tokens that JavaScript needs (motion, breakpoints, globe colours). Mirrors
 * src/styles/tokens.css; keep the two in step (ADR-034).
 */

/** Durations in milliseconds (CSS: --dur-*). */
export const DURATION = { instant: 90, 1: 140, 2: 220, 3: 340, 4: 440 } as const;

/** Compact layout: portrait tablets and narrow windows. Panels become sheets. */
export const COMPACT_QUERY = "(max-width: 1100px) and (orientation: portrait), (max-width: 760px)";
/** Below this width, the left workspace hides while an inspector is docked. */
export const MEDIUM_MAX = 1100;

/** Colours used by Cesium primitives (they cannot read CSS variables). */
export const GLOBE_COLORS = {
  space: "#030508",
  bg: "#05070b",
  accent: "#8ad0e6",
  accentStrong: "#b5e4f2",
  text1: "#e9eef3",
  text2: "#b4bec9",
  neutral: "#cdd6de",
  dark: "#05070b",
} as const;

/** True if the user (system setting or STRATUM preference) asked for reduced motion. */
export function prefersReducedMotion(): boolean {
  const pref = document.documentElement.dataset.motion;
  if (pref === "reduce") return true;
  if (pref === "full") return false;
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
