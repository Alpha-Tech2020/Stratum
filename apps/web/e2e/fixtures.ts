import { writeFileSync } from "node:fs";
import { test as base } from "@playwright/test";

export { expect, type Page } from "@playwright/test";

/**
 * `test` for every spec: on failure it attaches what the screenshot and trace cannot show,
 * namely the browser console and the application state behind the canvas.
 */
export const test = base.extend<{ failureContext: void }>({
  failureContext: [
    async ({ page }, use, info) => {
      const log: string[] = [];
      const t0 = Date.now();
      const add = (s: string) => log.push(`${((Date.now() - t0) / 1000).toFixed(2)}s ${s}`);
      page.on("console", (m) => add(`[${m.type()}] ${m.text()}`));
      page.on("pageerror", (e) => add(`[pageerror] ${e.stack ?? e.message}`));
      page.on("requestfailed", (r) => add(`[requestfailed] ${r.url()} ${r.failure()?.errorText ?? ""}`));
      await use();
      if (info.status === info.expectedStatus) return;
      // Written as files (an attached body would exist only inside the JSON report).
      const keep = async (name: string, text: string, contentType: string) => {
        const path = info.outputPath(name);
        writeFileSync(path, text);
        await info.attach(name, { path, contentType });
      };
      await keep("browser-log.txt", log.slice(-500).join("\n") || "(empty)", "text/plain");
      // The page may be closed or its main thread blocked by software rendering: do not wait long.
      const state = await Promise.race([
        page.evaluate(readState).catch((e: unknown) => ({ unavailable: String(e) })),
        new Promise((r) => setTimeout(() => r({ unavailable: "the page did not answer within 10 s" }), 10_000)),
      ]);
      await keep("app-state.json", JSON.stringify(state, null, 2), "application/json");
    },
    { auto: true },
  ],
});

/** Runs in the page. */
function readState() {
  const h = (window as unknown as { __stratum?: { store: { getState(): Record<string, any> }; engine: Record<string, any>; intel: { held(id: string): string[] } } }).__stratum;
  if (!h) return { unavailable: "window.__stratum is not installed" };
  const s = h.store.getState();
  const p = h.engine.viewer.camera.positionCartographic;
  const shown = Object.keys(s.layers).filter((id) => s.layers[id].visible);
  return {
    layers: s.layers, selectedId: s.selectedId, selectedIntel: s.selectedIntel?.event.id ?? null, workspace: s.workspace, leftPanel: s.leftPanel,
    time: s.time, intelTime: s.intelTime, intelFilter: s.intelFilter, intelVersion: s.intelVersion, renderError: s.renderError,
    intel: Object.fromEntries(shown.map((id) => [id, { held: h.intel.held(id), drawn: h.engine.intelSummary(id) }]).filter(([, v]) => (v as { drawn: unknown }).drawn)),
    camera: { flying: s.cameraFlying, tweens: h.engine.viewer.scene.tweens.length, lon: (p.longitude * 180) / Math.PI, lat: (p.latitude * 180) / Math.PI, height: p.height },
  };
}
