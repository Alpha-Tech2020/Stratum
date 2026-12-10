#!/usr/bin/env node
/**
 * Visual capture and performance measurement for before/after comparisons.
 *
 *   node scripts/visual-capture.mjs <baseURL> <outDir> [--only=name,name]
 *
 * <baseURL> must serve an e2e build (`pnpm build:e2e`, which has the `window.__stratum`
 * test hook): states are set through the store so the same script drives old and new
 * interfaces. Remote imagery (NASA GIBS) is blocked so every run uses the bundled basemap
 * and is comparable. Rendering uses SwiftShader (software WebGL): frame times measure
 * this machine's CPU, not a GPU, and say nothing about an iPad.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const [base, out, ...rest] = process.argv.slice(2);
if (!base || !out) {
  console.error("usage: visual-capture.mjs <baseURL> <outDir> [--only=a,b]");
  process.exit(2);
}
const only = rest.find((a) => a.startsWith("--only="))?.slice(7).split(",");
mkdirSync(out, { recursive: true });

const IPAD_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const PROFILES = {
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 },
  "ipad-portrait": { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true, userAgent: IPAD_UA },
  "ipad-landscape": { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true, userAgent: IPAD_UA },
};

const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-precise-memory-info", "--js-flags=--expose-gc"],
});
const metrics = {};

async function open(profile) {
  const ctx = await browser.newContext(PROFILES[profile]);
  const page = await ctx.newPage();
  await page.route(/gibs\.earthdata\.nasa\.gov/, (r) => r.abort());
  page.on("pageerror", (e) => console.log(`[${profile}] pageerror`, e.message));
  const t0 = Date.now();
  await page.goto(base);
  await page.locator(".cesium-widget canvas").waitFor();
  const tCanvas = Date.now() - t0;
  await page.waitForFunction(
    () => /ready|degraded/.test(window.__stratum?.store.getState().layers["ne-admin0-countries"]?.status ?? ""),
    null,
    { timeout: 90_000 },
  );
  const tReady = Date.now() - t0;
  await settle(page);
  return { ctx, page, tCanvas, tReady };
}

/** Wait until the globe has stopped rendering (camera still, tiles loaded). */
async function settle(page, ms = 600) {
  await page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const { viewer } = window.__stratum.engine;
        let last = performance.now();
        const off = viewer.scene.postRender.addEventListener(() => (last = performance.now()));
        const tick = () => {
          const tilesDone = viewer.scene.globe.tilesLoaded;
          if (tilesDone && performance.now() - last > ms) {
            off();
            resolve();
          } else setTimeout(tick, 100);
        };
        setTimeout(tick, 100);
        setTimeout(() => (off(), resolve()), 20_000);
      }),
    ms,
  );
  await page.waitForTimeout(400);
}

const st = (page, fn, arg) => page.evaluate(([f, a]) => new Function("s", "a", f)(window.__stratum.store.getState(), a), [fn, arg]);

async function shot(page, name) {
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log("captured", name);
}

async function selectCountry(page, id) {
  await st(page, "s.setSelected(a); window.__stratum.engine.flyToEntity(a);", id);
  await page.waitForTimeout(2500);
  await settle(page);
}

async function showIntel(page) {
  await st(page, "s.setLeftPanel('intel'); s.setLayer('ucdp-candidate-events', { visible: true });");
  await page.waitForFunction(() => window.__stratum.store.getState().layers["ucdp-candidate-events"].status === "ready", null, { timeout: 60_000 });
  await settle(page);
}

const want = (n) => !only || only.includes(n);

// ---------- desktop ----------
{
  const { ctx, page, tCanvas, tReady } = await open("desktop");
  metrics.desktop = { canvasVisibleMs: tCanvas, countriesReadyMs: tReady };
  if (want("initial")) {
    await st(page, "s.setLeftPanel(null)");
    await settle(page);
    await shot(page, "01-desktop-initial-globe");
  }
  // Idle rendering: frames drawn in 3 s with nothing happening.
  metrics.desktop.idleFrames3s = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const { viewer } = window.__stratum.engine;
        let n = 0;
        const off = viewer.scene.postRender.addEventListener(() => n++);
        setTimeout(() => (off(), resolve(n)), 3000);
      }),
  );
  // Camera flight frame times (home -> Japan -> home), requestAnimationFrame deltas.
  metrics.desktop.flight = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const eng = window.__stratum.engine;
        const deltas = [];
        let last = performance.now();
        let run = true;
        const loop = (t) => {
          deltas.push(t - last);
          last = t;
          if (run) requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
        eng.flyToLocation(139.7, 35.7);
        setTimeout(() => {
          eng.home();
          setTimeout(() => {
            run = false;
            deltas.sort((a, b) => a - b);
            const p = (q) => deltas[Math.floor(q * (deltas.length - 1))];
            resolve({ frames: deltas.length, medianMs: +p(0.5).toFixed(1), p95Ms: +p(0.95).toFixed(1), maxMs: +deltas.at(-1).toFixed(1) });
          }, 2600);
        }, 2600);
      }),
  );
  await settle(page);
  const heap = () => page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  metrics.desktop.heapAfterStartMB = +((await heap()) / 2 ** 20).toFixed(1);

  if (want("layers")) {
    await st(page, "s.setLeftPanel('layers')");
    await page.waitForTimeout(600);
    await shot(page, "02-desktop-layer-controls");
  }
  if (want("search")) {
    await st(page, "s.setLeftPanel(null)");
    const input = page.getByRole("textbox", { name: /Search/ }).or(page.getByRole("combobox", { name: /Search/ })).first();
    await input.click();
    await input.fill("ja");
    await page.waitForTimeout(500);
    await shot(page, "03-desktop-search");
    await input.fill("");
    await page.keyboard.press("Escape");
  }
  if (want("country")) {
    await selectCountry(page, "adm0:ne:FRA");
    await shot(page, "04-desktop-country-inspector");
  }
  if (want("charts")) {
    await page.getByRole("tab", { name: "Economy" }).click();
    await page.waitForTimeout(2500);
    await shot(page, "05-desktop-charts-economy");
    await page.getByRole("tab", { name: "Trends" }).click();
    await page.waitForTimeout(1500);
    await shot(page, "06-desktop-charts-trends");
  }
  if (want("timeline")) {
    await st(page, "s.setSelected(null); s.setIndicator('wdi.ny.gdp.pcap.cd'); s.setLeftPanel('analysis');");
    await page.waitForFunction(() => window.__stratum.store.getState().layers["wdi-indicators"].status === "ready", null, { timeout: 60_000 });
    await st(page, "window.__stratum.engine.home()");
    await page.waitForTimeout(2200);
    await settle(page);
    await shot(page, "07-desktop-timeline-choropleth");
    await st(page, "s.setIndicator(null);");
  }
  if (want("intel")) {
    const t0 = Date.now();
    await showIntel(page);
    metrics.desktop.intelFirstShowMs = Date.now() - t0;
    await shot(page, "08-desktop-intelligence");
    await page.locator(".feed-row").first().click();
    await page.waitForTimeout(2500);
    await settle(page);
    await shot(page, "09-desktop-event-inspector");
    await st(page, "s.setSelectedIntel(null)");
  }
  if (want("investigate")) {
    await st(page, "s.clearCompare(); s.toggleCompare('adm0:ne:UKR'); s.toggleCompare('adm0:ne:SYR'); s.toggleCompare('adm0:ne:SDN'); s.setLeftPanel('investigate');");
    await page.waitForTimeout(4000);
    await shot(page, "10-desktop-investigate");
    await st(page, "s.setRightPanel('compare')");
    await page.waitForTimeout(2500);
    await shot(page, "11-desktop-comparison");
    await st(page, "s.clearCompare()");
  }
  if (want("catalogue")) {
    await st(page, "s.setLeftPanel('catalogue')");
    await page.waitForTimeout(800);
    await shot(page, "12-desktop-catalogue");
  }
  // Spatial design (ADR-039) states; skipped on builds without them.
  if (want("immersive") && (await st(page, "return typeof s.setImmersive === 'function'"))) {
    await st(page, "s.setLeftPanel(null); s.setSelected('adm0:ne:UKR'); s.setImmersive(true);");
    await page.waitForTimeout(800);
    await settle(page);
    await shot(page, "13-desktop-immersive");
    await st(page, "s.setImmersive(false); s.setSelected(null);");
  }
  // Repeated layer activation: show/hide the UCDP layer 5 times.
  {
    const times = [];
    for (let i = 0; i < 5; i++) {
      await st(page, "s.setLayer('ucdp-candidate-events', { visible: false })");
      await page.waitForTimeout(300);
      const t0 = Date.now();
      await st(page, "s.setLayer('ucdp-candidate-events', { visible: true })");
      await page.waitForFunction(() => window.__stratum.store.getState().layers["ucdp-candidate-events"].status === "ready", null, { timeout: 60_000 });
      times.push(Date.now() - t0);
    }
    metrics.desktop.layerReshowMs = times;
    await page.evaluate(() => window.gc?.());
    metrics.desktop.heapAfterLayerCyclesMB = +((await heap()) / 2 ** 20).toFixed(1);
  }
  await ctx.close();
}

// ---------- iPad (emulated: Chromium + touch, not Safari) ----------
for (const profile of ["ipad-portrait", "ipad-landscape"]) {
  const { ctx, page, tCanvas, tReady } = await open(profile);
  metrics[profile] = { canvasVisibleMs: tCanvas, countriesReadyMs: tReady };
  await shot(page, `20-${profile}-initial`);
  if (want("search")) {
    const input = page.getByRole("textbox", { name: /Search/ }).or(page.getByRole("combobox", { name: /Search/ })).first();
    if (await input.isVisible()) {
      await input.tap();
      await input.fill("ja");
    } else {
      await page.getByRole("button", { name: /Search/ }).first().tap();
      await page.keyboard.type("ja");
    }
    await page.waitForTimeout(600);
    await shot(page, `21-${profile}-search`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
  await selectCountry(page, "adm0:ne:BRA");
  await shot(page, `22-${profile}-country-inspector`);
  if (profile === "ipad-portrait" && want("sheet")) {
    await st(page, "s.setSheetDetent('full')");
    await page.waitForTimeout(900);
    await shot(page, `25-${profile}-expanded-sheet`);
    await st(page, "s.setSheetDetent('half')");
  }
  await st(page, "s.setSelected(null)");
  await showIntel(page);
  await shot(page, `23-${profile}-intelligence`);
  await page.locator(".feed-row").first().tap();
  await page.waitForTimeout(2500);
  await settle(page);
  await shot(page, `24-${profile}-event-sheet`);
  await ctx.close();
}

writeFileSync(join(out, "metrics.json"), JSON.stringify(metrics, null, 2));
console.log(JSON.stringify(metrics, null, 2));
await browser.close();
