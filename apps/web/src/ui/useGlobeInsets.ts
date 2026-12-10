import { useEffect } from "react";
import type { Insets } from "../globe/camera";
import { getEngine } from "../globe/GlobeEngine";

type Side = "top" | "right" | "bottom" | "left";
/** Floating surfaces over the globe and the side of the visible area each one covers. */
const OVERLAYS: [string, Side][] = [
  [".topbar", "top"],
  [".timeline", "bottom"],
  [".app:not(.compact) .rail", "left"],
  [".app:not(.compact) .left", "left"],
  [".app:not(.compact) .insp-host", "right"],
  [".app.compact .left", "bottom"],
  [".app.compact .insp-host", "bottom"],
];
const CAP: Record<Side, number> = { top: 0.3, bottom: 0.7, left: 0.45, right: 0.45 };

/**
 * Panel-aware framing. The globe fills the viewport and every panel floats over it, so the
 * floating surfaces (top bar, rail, layers panel, inspector, timeline, compact sheets) are
 * measured here and passed to the engine as insets: a selection is framed in the globe's
 * unobstructed part rather than under a panel. Hidden surfaces measure as zero.
 */
export function useGlobeInsets() {
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const stage = document.querySelector(".stage")?.getBoundingClientRect();
        if (!stage || !stage.height) return;
        const ins: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
        for (const [sel, side] of OVERLAYS) {
          for (const el of document.querySelectorAll<HTMLElement>(sel)) {
            if (el.closest("[hidden]") || el.dataset.presence === "exiting" || el.closest(".immersive") || getComputedStyle(el).display === "none") continue;
            const r = el.getBoundingClientRect();
            if (!r.height || !r.width || r.right <= stage.left || r.left >= stage.right) continue;
            const span = side === "top" ? r.bottom - stage.top : side === "bottom" ? stage.bottom - r.top
              : side === "left" ? r.right - stage.left : stage.right - r.left;
            const size = side === "top" || side === "bottom" ? stage.height : stage.width;
            ins[side] = Math.max(ins[side], Math.min(span, size * CAP[side]));
          }
        }
        getEngine()?.setInsets(ins);
      });
    };
    const ro = new ResizeObserver(measure);
    const observe = () => {
      ro.disconnect();
      ro.observe(document.body);
      for (const [sel] of OVERLAYS) document.querySelectorAll<HTMLElement>(sel).forEach((el) => ro.observe(el));
      measure();
    };
    const mo = new MutationObserver(observe);
    const root = document.getElementById("root");
    if (root) mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden", "data-detent", "data-presence"] });
    observe();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);
}
