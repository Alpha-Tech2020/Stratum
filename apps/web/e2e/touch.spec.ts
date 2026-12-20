import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "./fixtures";

/** Emulated iPad (Chromium + touch). Verifies touch logic and layout, not Safari itself. */
type Win = { __stratum?: { store: { getState(): Record<string, any> } } };
const st = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    return { selectedId: s.selectedId, hoveredId: s.hoveredId, cursor: s.cursor, compact: s.compact, leftPanel: s.leftPanel, layers: s.layers, cameraHeight: s.cameraHeight };
  });

async function ready(page: Page) {
  await page.goto("/");
  await expect(page.locator(".cesium-widget canvas")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Win).__stratum?.store.getState().layers["ne-admin0-countries"]?.status), { timeout: 90_000 })
    .toMatch(/ready|degraded/);
}

test("touch: tap selects a country, no hover state, tapped coordinates shown", async ({ page }, info) => {
  await ready(page);
  const box = (await page.getByTestId("globe").boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.touchscreen.tap(x, y);
  await expect.poll(async () => (await st(page)).selectedId).toMatch(/^adm0:ne:/);
  // Regression: boundary events that follow a tap (pointerleave/mouseleave) used to clear
  // the tapped coordinates. Let them arrive, then check the coordinates are still shown.
  await page.waitForTimeout(600);
  const s = await st(page);
  expect(s.hoveredId).toBeNull();
  expect(s.cursor).not.toBeNull();
  await expect(page.getByTestId("cursor")).toContainText("°");
  const sheet = page.getByRole("complementary", { name: "Inspector" });
  await expect(sheet).toBeVisible();
  const sb = (await sheet.boundingBox())!;
  if (info.project.name === "ipad-portrait") {
    expect(s.compact).toBe(true);
    // bottom sheet spanning the stage width, globe still visible above it
    expect(sb.width).toBeGreaterThan(box.width * 0.9);
    expect(sb.y).toBeGreaterThan(box.y + box.height * 0.4);
  } else {
    expect(s.compact).toBe(false);
    // landscape (ADR-039): the globe stays full-bleed and the inspector floats at the right
    // edge; framing accounts for it through the right inset instead of a narrower canvas
    const after = (await page.getByTestId("globe").boundingBox())!;
    expect(after.width).toBe(box.width);
    expect(sb.x + sb.width).toBeGreaterThan(after.x + after.width - 40);
    expect(sb.x).toBeGreaterThan(after.x + after.width / 2);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __stratum: { engine: { insets: { right: number } } } }).__stratum.engine.insets.right))
      .toBeGreaterThan(sb.width * 0.8);
    // the inspector ends above the (touch-sized) map controls, never over them
    const mc = (await page.locator(".map-controls").boundingBox())!;
    expect(mc.y - (sb.y + sb.height)).toBeGreaterThanOrEqual(8);
  }
  await page.waitForTimeout(800);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-selected.png` });
});

test("touch: catalogue panel, layer toggle and opacity by tap", async ({ page }, info) => {
  await ready(page);
  if (info.project.name === "ipad-portrait") {
    expect((await st(page)).leftPanel).toBeNull(); // globe unobstructed at start
    await page.getByRole("button", { name: "Layers", exact: true }).tap();
  }
  const row = page.locator('[data-layer-id="ne-admin0-countries"]');
  await expect(row).toBeVisible();
  // touch targets are at least 24px (checkbox) / 44px (rail buttons)
  const cb = (await row.locator(".check").boundingBox())!;
  expect(cb.width).toBeGreaterThanOrEqual(24);
  const rail = (await page.getByRole("button", { name: "Layers", exact: true }).boundingBox())!;
  expect(rail.height).toBeGreaterThanOrEqual(44);
  await row.locator(".check").tap();
  expect((await st(page)).layers["ne-admin0-countries"].visible).toBe(false);
  await row.locator(".check").tap();
  expect((await st(page)).layers["ne-admin0-countries"].visible).toBe(true);
  await row.getByRole("button", { name: /details/ }).tap();
  await row.getByRole("slider").fill("40");
  expect((await st(page)).layers["ne-admin0-countries"].opacity).toBeCloseTo(0.4);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-layers.png` });
});

test("touch: search with on-screen keyboard flow and fly-to", async ({ page }) => {
  await ready(page);
  const before = (await st(page)).cameraHeight as number;
  const input = page.getByRole("textbox", { name: "Search places" });
  await input.tap();
  const fontSize = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize).toBeGreaterThanOrEqual(16); // avoids iOS auto-zoom on focus
  await input.fill("iceland");
  await page.getByRole("option").first().tap();
  await expect(page.getByRole("complementary", { name: "Inspector" }).getByRole("heading", { level: 2 })).toHaveText("Iceland");
  await expect.poll(async () => (await st(page)).cameraHeight as number, { timeout: 30_000 }).toBeLessThan(before / 3);
});

test("static deployment: no backend required, status shows static mode", async ({ page }) => {
  const failed: string[] = [];
  page.on("response", (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));
  await ready(page);
  await expect(page.getByTestId("api-status")).toHaveText("Static mode");
  // only the third-party imagery host may fail in a sandbox without internet access
  expect(failed.filter((f) => !f.includes("gibs.earthdata.nasa.gov"))).toEqual([]);
  // home-screen web app metadata present
  expect(await page.locator('link[rel="manifest"]').getAttribute("href")).toBe("/manifest.webmanifest");
  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest.display).toBe("standalone");
  expect((await page.request.get("/icons/apple-touch-icon.png")).ok()).toBe(true);
});

test("touch: indicator, profile tabs, chart readout and comparison by tap", async ({ page }, info) => {
  // A long end-to-end flow (about 15 steps); CI's software renderer at 2x needs more than the default 2 min.
  test.setTimeout(240_000);
  await ready(page);
  const S = () => page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    return { indicator: s.indicator, year: s.time.year, compare: s.compare, rightPanel: s.rightPanel, wdi: s.layers["wdi-indicators"]?.status };
  });
  await page.getByTestId("rail-analysis").tap();
  await page.locator('input[data-variable="wdi.sp.urb.totl.in.zs"]').tap();
  await expect.poll(async () => (await S()).wdi).toBe("ready");
  await expect(page.getByTestId("legend")).toContainText("Urban population");
  // legend year stepper is touch-sized
  const step = (await page.getByRole("button", { name: "Previous year" }).boundingBox())!;
  expect(step.width).toBeGreaterThanOrEqual(40);
  // compact: the analysis panel overlays the search box; close it from the rail
  if (info.project.name === "ipad-portrait") await page.getByTestId("rail-analysis").tap();

  const input = page.getByRole("textbox", { name: "Search places" });
  await input.tap();
  await input.fill("kenya");
  await page.getByRole("option").first().tap();
  const sheet = page.getByRole("complementary", { name: "Inspector" });
  await expect(sheet.getByRole("heading", { level: 2 })).toHaveText("Kenya");
  const tab = sheet.getByRole("tab", { name: "Demographics" });
  const tb = (await tab.boundingBox())!;
  expect(tb.height).toBeGreaterThanOrEqual(36);
  await tab.tap();
  await expect(sheet.locator('.ind-block[data-variable="wdi.sp.pop.totl"]')).toContainText(/\d/);
  await sheet.getByRole("tab", { name: "Trends" }).tap();
  const chart = sheet.getByRole("img", { name: /, Kenya$/ });
  await expect(chart).toBeVisible();
  if (info.project.name === "ipad-portrait") {
    // compact sheet: the chart draws at its real width, not a scaled-up viewBox
    await expect.poll(async () => (await chart.boundingBox())!.height).toBeLessThan(200);
    expect((await chart.boundingBox())!.width).toBeGreaterThan(500);
  }
  const cb = (await chart.boundingBox())!;
  await page.touchscreen.tap(cb.x + cb.width - 20, cb.y + cb.height / 2);
  await expect.poll(async () => (await S()).year).toBeGreaterThanOrEqual(2020);

  await sheet.getByRole("button", { name: "Compare", exact: true }).tap();
  await input.tap();
  await input.fill("tanzania");
  await page.getByRole("option").first().tap();
  await expect(sheet.getByRole("heading", { level: 2 })).toHaveText("Tanzania");
  await sheet.getByRole("button", { name: "Compare", exact: true }).tap();
  await sheet.getByRole("button", { name: "Comparison (2)" }).tap();
  const cmp = page.getByRole("complementary", { name: "Comparison" });
  await expect(cmp).toBeVisible();
  await expect(cmp.locator(".cmp-table:not(.cmp-matrix) tbody tr")).toHaveCount(2);
  await expect(cmp).toContainText("pp"); // urban share: percentage points
  const rm = (await cmp.getByRole("button", { name: /Remove Kenya/ }).boundingBox())!;
  expect(rm.width).toBeGreaterThanOrEqual(40);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-compare.png` });
});

test("touch: intelligence feed, event inspector and geopolitics tab by tap", async ({ page }, info) => {
  test.setTimeout(240_000);
  await ready(page);
  const S = () => page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    return { leftPanel: s.leftPanel, selectedIntel: s.selectedIntel?.event.id ?? null, status: s.layers["ucdp-candidate-events"]?.status, selectedId: s.selectedId };
  });
  await page.getByTestId("rail-intel").tap();
  const panel = page.getByTestId("intel-panel");
  await panel.locator('[data-layer-id="ucdp-candidate-events"] input').tap();
  await expect.poll(async () => (await S()).status).toBe("ready");
  // controls are touch-sized (in the panel in portrait, in the timeline in landscape)
  for (const name of ["Previous window", "Latest"]) {
    const b = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(30);
  }
  const row = page.locator(".feed-row").first();
  await expect(row).toBeVisible();
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await row.tap();
  await expect.poll(async () => (await S()).selectedIntel).toMatch(/^ucdp-candidate:/);
  const insp = page.getByTestId("intel-inspector");
  await expect(insp).toBeVisible();
  // compact: selecting closes the overlay panel so the sheet and globe are usable
  if (info.project.name === "ipad-portrait") await expect.poll(async () => (await S()).leftPanel).toBeNull();
  await insp.getByRole("button", { name: "Country profile" }).tap();
  await expect.poll(async () => (await S()).selectedId).toMatch(/^adm0:ne:/);
  const sheet = page.getByRole("complementary", { name: "Inspector" });
  await sheet.getByRole("tab", { name: "Geopolitics" }).tap();
  await expect(sheet.getByTestId("geo-counts")).toContainText(/UCDP GED/);
});

test("touch: a research scatter plot selects a country by tap, and nothing overflows the screen", async ({ page }, info) => {
  await ready(page);
  await page.getByTestId("rail-research").tap();
  const panel = page.getByTestId("research-panel");
  await panel.locator('[data-template="development-emissions"]').getByRole("button", { name: "Start" }).tap();
  await panel.getByRole("button", { name: "Analysis", exact: true }).tap();
  const dot = panel.locator(".scatter circle.dot").first();
  await dot.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-research.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  for (const b of await page.locator(".ws-seg").all()) {
    const r = (await b.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  const at = (await dot.boundingBox())!;
  await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await expect.poll(async () => (await st(page)).selectedId).toMatch(/^adm0:ne:/);
});

test("touch: a tapped country is framed above the bottom sheet or beside the inspector", async ({ page }) => {
  await ready(page);
  const box = (await page.getByTestId("globe").boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => (await st(page)).selectedId).toMatch(/^adm0:ne:/);
  let last = "";
  const read = () => page.evaluate(() => {
    const { engine, store } = (window as unknown as Win & { __stratum: { engine: any } }).__stratum!;
    const v = engine.viewer, ell = v.scene.globe.ellipsoid, c = v.scene.canvas as HTMLCanvasElement, ins = engine.getInsets();
    const p = v.camera.pickEllipsoid({ x: (ins.left + c.clientWidth - ins.right) / 2, y: (ins.top + c.clientHeight - ins.bottom) / 2 }, ell);
    const g = p && ell.cartesianToCartographic(p);
    const s = store.getState();
    return { flying: s.cameraFlying, id: s.selectedId as string, ins, lon: g && (g.longitude * 180) / Math.PI, lat: g && (g.latitude * 180) / Math.PI, key: String(Math.round(v.camera.position.x)) + Math.round(v.camera.position.z) };
  });
  await expect.poll(async () => { const r = await read(); const same = !r.flying && r.key === last; last = r.key; return same; }, { timeout: 60_000, intervals: [300] }).toBe(true);
  const r = await read();
  const e = JSON.parse(readFileSync(join(import.meta.dirname, "../../../data/processed/ne-admin0-countries/entities.json"), "utf8")).entities.find((x: { id: string }) => x.id === r.id);
  const [w, s, ea, n] = e.focus_bbox ?? e.bbox;
  expect(r.lon! >= w && r.lon! <= ea && r.lat! >= s && r.lat! <= n).toBe(true);
  expect((await st(page)).compact ? r.ins.bottom : r.ins.right).toBeGreaterThan(150);
});
