/**
 * Before/after capture: drives two e2e builds through identical states.
 * usage: node scripts/visual-compare.mjs <baseURL> <label> <outDir> [state,state]
 * Every state starts from a fresh page; the camera is set explicitly (not flown), so
 * both builds render the same view. Remote imagery (NASA GIBS) is blocked in both.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const [base, label, out, onlyArg] = process.argv.slice(2);
const only = onlyArg?.split(",");
mkdirSync(out, { recursive: true });
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const P = {
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 },
  landscape: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true, userAgent: UA },
  portrait: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true, userAgent: UA },
};
const UKR = { lon: 31.3, lat: 48.6, h: 2_900_000 };
const HOME = { lon: 10, lat: 25, h: 14_500_000 };
const STATES = [
  { id: "01-default-planetary-view", profile: "desktop", cam: HOME, setup: "s.setLeftPanel(null);" },
  { id: "02-country-layers-inspector", profile: "desktop", cam: UKR, setup: "s.setLeftPanel('layers'); s.setSelected('adm0:ne:UKR');", inspector: true },
  { id: "03-intelligence-workspace", profile: "desktop", cam: { lon: 36, lat: 33, h: 9_000_000 }, setup: "s.setLeftPanel('intel'); s.setLayer('ucdp-candidate-events', { visible: true });", wait: "ucdp-candidate-events" },
  { id: "04-night-mode", profile: "desktop", cam: HOME, setup: "s.setLeftPanel(null); s.setVisualMode('night');" },
  { id: "05-immersive-mode", profile: "desktop", cam: HOME, setup: "s.setLeftPanel(null); s.setSelected('adm0:ne:UKR'); s.setLayer('ucdp-candidate-events', { visible: true }); if (s.setImmersive) s.setImmersive(true);", wait: "ucdp-candidate-events" },
  { id: "06-timeline-playback", profile: "desktop", cam: HOME, setup: "s.setLeftPanel('analysis'); s.setIndicator('wdi.ny.gdp.pcap.cd'); if (s.setTimelineOpen) s.setTimelineOpen(true); s.setYear(2024);", wait: "wdi-indicators" },
  { id: "07-ipad-landscape", profile: "landscape", cam: UKR, setup: "s.setLeftPanel('layers'); s.setSelected('adm0:ne:UKR');", inspector: true },
  { id: "08-ipad-portrait-expanded-sheet", profile: "portrait", cam: { lon: 31.3, lat: 44.5, h: 4_200_000 }, setup: "s.setLeftPanel(null); s.setSelected('adm0:ne:UKR');", inspector: true, post: "s.setSheetDetent('full');" },
];

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
for (const state of STATES) {
  if (only && !only.includes(state.id)) continue;
  const ctx = await browser.newContext(P[state.profile]);
  const page = await ctx.newPage();
  await page.route(/gibs\.earthdata\.nasa\.gov/, (r) => r.abort());
  page.on("pageerror", (e) => console.log(`[${label} ${state.id}] pageerror`, e.message));
  await page.goto(base);
  await page.waitForFunction(() => /ready|degraded/.test(window.__stratum?.store.getState().layers["ne-admin0-countries"]?.status ?? ""), null, { timeout: 120_000 });
  await page.waitForTimeout(1500); // splash and start-up flights
  await page.evaluate((f) => new Function("s", f)(window.__stratum.store.getState()), state.setup);
  if (state.wait) {
    await page.waitForFunction((id) => /ready|degraded/.test(window.__stratum.store.getState().layers[id]?.status ?? ""), state.wait, { timeout: 120_000 });
  }
  if (state.inspector) await page.waitForTimeout(3000); // inspector series load
  if (state.post) {
    await page.evaluate((f) => new Function("s", f)(window.__stratum.store.getState()), state.post);
    await page.waitForFunction(() => window.__stratum.store.getState().sheetDetent === "full");
  }
  await page.waitForTimeout(1200); // panels finish entering; insets settle
  await page.evaluate(({ lon, lat, h }) => {
    const { viewer } = window.__stratum.engine;
    const C = viewer.camera;
    C.cancelFlight();
    C.setView({ destination: window.Cesium?.Cartesian3?.fromDegrees?.(lon, lat, h) ?? C.position.constructor.fromDegrees(lon, lat, h), orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 } });
    viewer.scene.requestRender();
  }, state.cam);
  // settle: tiles loaded and nothing rendered for 1 s
  await page.evaluate(() => new Promise((resolve) => {
    const { viewer } = window.__stratum.engine;
    let last = performance.now();
    const off = viewer.scene.postRender.addEventListener(() => (last = performance.now()));
    const tick = () => {
      viewer.scene.requestRender();
      if (viewer.scene.globe.tilesLoaded && performance.now() - last > 1000) { off(); resolve(); } else setTimeout(tick, 150);
    };
    setTimeout(tick, 300);
    setTimeout(() => (off(), resolve()), 45_000);
  }));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  const cam = await page.evaluate(() => { const c = window.__stratum.engine.viewer.camera.positionCartographic; return [c.longitude * 180 / Math.PI, c.latitude * 180 / Math.PI, c.height].map((v) => +v.toFixed(2)); });
  await page.screenshot({ path: `${out}/${state.id}-${label}.png` });
  console.log(label, state.id, "camera", cam.join(","));
  await ctx.close();
}
await browser.close();
