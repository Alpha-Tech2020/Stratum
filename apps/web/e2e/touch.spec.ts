import { expect, type Page, test } from "@playwright/test";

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
    // docked to the right in landscape: the globe narrows and the inspector sits beside it
    const after = (await page.getByTestId("globe").boundingBox())!;
    expect(after.width).toBeLessThan(box.width);
    expect(sb.x).toBeGreaterThanOrEqual(after.x + after.width - 1);
  }
  await page.waitForTimeout(800);
  await page.screenshot({ path: `e2e/.results/${info.project.name}-selected.png` });
});

test("touch: catalogue panel, layer toggle and opacity by tap", async ({ page }, info) => {
  await ready(page);
  if (info.project.name === "ipad-portrait") {
    expect((await st(page)).leftPanel).toBeNull(); // globe unobstructed at start
    await page.getByRole("button", { name: /Layers and data catalogue/ }).tap();
  }
  const row = page.locator('[data-layer-id="ne-admin0-countries"]');
  await expect(row).toBeVisible();
  // touch targets are at least 24px (checkbox) / 44px (rail buttons)
  const cb = (await row.locator(".check").boundingBox())!;
  expect(cb.width).toBeGreaterThanOrEqual(24);
  const rail = (await page.getByRole("button", { name: /Layers and data catalogue/ }).boundingBox())!;
  expect(rail.height).toBeGreaterThanOrEqual(44);
  await row.locator(".check").tap();
  expect((await st(page)).layers["ne-admin0-countries"].visible).toBe(false);
  await row.locator(".check").tap();
  expect((await st(page)).layers["ne-admin0-countries"].visible).toBe(true);
  await row.getByRole("slider").fill("40");
  expect((await st(page)).layers["ne-admin0-countries"].opacity).toBeCloseTo(0.4);
  await page.screenshot({ path: `e2e/.results/${info.project.name}-layers.png` });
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
