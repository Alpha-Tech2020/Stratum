import { useEffect } from "react";
import type { Insets } from "../globe/camera";
import { getEngine } from "../globe/GlobeEngine";

const OVERLAYS = [".search", ".timeline", ".app.compact .left", ".app.compact .insp-host", ".event-legend"];

/**
 * Panel-aware framing. Docked panels shrink the canvas, so the globe frames around them
 * by itself; what floats over the canvas (search, timeline, compact sheets) is measured
 * here and passed to the engine as insets, so a selection is framed in the globe's
 * visible part rather than under a sheet.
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
        for (const sel of OVERLAYS) {
          for (const el of document.querySelectorAll<HTMLElement>(sel)) {
            const r = el.getBoundingClientRect();
            if (!r.height || r.right <= stage.left || r.left >= stage.right) continue;
            const mid = (r.top + r.bottom) / 2;
            if (mid < stage.top + stage.height / 2) ins.top = Math.max(ins.top, Math.min(r.bottom - stage.top, stage.height * 0.3));
            else ins.bottom = Math.max(ins.bottom, Math.min(stage.bottom - r.top, stage.height * 0.7));
          }
        }
        getEngine()?.setInsets(ins);
      });
    };
    const ro = new ResizeObserver(measure);
    const observe = () => {
      ro.disconnect();
      ro.observe(document.body);
      for (const sel of OVERLAYS) document.querySelectorAll<HTMLElement>(sel).forEach((el) => ro.observe(el));
      measure();
    };
    const mo = new MutationObserver(observe);
    const root = document.getElementById("root");
    if (root) mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden", "data-detent"] });
    observe();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);
}
