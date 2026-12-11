import { expect, type Page, test } from "@playwright/test";

/**
 * Layer lifecycle: optional layers load only when shown and are released when hidden.
 *
 * Test-only setup: the Blue Marble manifest is served with `default_visible: false` so it
 * acts as an optional layer, and requests to NASA GIBS are intercepted (counted, then
 * aborted) so the test is deterministic with or without internet access. No data values
 * are altered.
 */
type Win = { __stratum?: { store: { getState(): Record<string, any> }; engine: { viewer: { imageryLayers: { length: number } } } } };
const layer = (page: Page, id: string) =>
  page.evaluate((id) => (window as unknown as Win).__stratum?.store.getState().layers[id], id);
const imageryCount = (page: Page) => page.evaluate(() => (window as unknown as Win).__stratum!.engine.viewer.imageryLayers.length);

const BLUE_MARBLE = "nasa-blue-marble";
/** Imagery attached by default with Blue Marble and ocean depth made optional: bundled Natural Earth II and regional Landsat. */
const BASE_IMAGERY = 2;

async function setup(page: Page) {
  const gibs: string[] = [];
  // Blue Marble and the ocean-depth layer beneath it are made optional here.
  await page.route(/\/data\/catalog\/layers\/nasa-blue-marble(-bathymetry)?\.manifest\.json$/, async (route) => {
    const response = await route.fetch();
    const manifest = await response.json();
    manifest.display.default_visible = false;
    await route.fulfill({ response, json: manifest });
  });
  await page.route("https://gibs.earthdata.nasa.gov/**", (route) => {
    gibs.push(route.request().url());
    return route.abort();
  });
  await page.goto("/");
  await expect.poll(async () => (await layer(page, "ne-admin0-countries"))?.status, { timeout: 90_000 }).toMatch(/ready|degraded/);
  return gibs;
}

test("optional layers stay unloaded while the default globe is usable", async ({ page }) => {
  const gibs = await setup(page);
  await expect.poll(async () => (await layer(page, "natural-earth-ii"))?.status).toBe("ready");
  await page.waitForTimeout(1500);
  expect((await layer(page, BLUE_MARBLE))?.status).toBe("idle");
  // nothing requested for a layer that is not shown, nor by the regional Landsat layer,
  // which is attached but requests tiles only at regional zoom (ADR-040)
  expect(gibs).toEqual([]);
  expect(await imageryCount(page)).toBe(BASE_IMAGERY);
  const row = page.locator(`[data-layer-id="${BLUE_MARBLE}"]`);
  await expect(row).toHaveAttribute("data-status", "idle");
  await row.getByRole("button", { name: /details/ }).click();
  await expect(row.locator(".layer-state")).toHaveText("Not loaded");
});

test("showing an optional layer loads it; hiding it releases it; showing it again reloads", async ({ page }) => {
  const gibs = await setup(page);
  const row = page.locator(`[data-layer-id="${BLUE_MARBLE}"]`);
  await row.getByRole("checkbox").check();
  await expect.poll(async () => (await layer(page, BLUE_MARBLE))?.status).not.toBe("idle");
  await expect.poll(() => gibs.length).toBeGreaterThan(0);
  expect(await imageryCount(page)).toBe(BASE_IMAGERY + 1);
  // GIBS is blocked here, so the layer must end in a definite, reported failure.
  await expect.poll(async () => (await layer(page, BLUE_MARBLE))?.status, { timeout: 60_000 }).toBe("error");
  await expect(row.getByRole("button", { name: "Retry" })).toBeVisible();

  await row.getByRole("checkbox").uncheck();
  await expect.poll(async () => (await layer(page, BLUE_MARBLE))?.status).toBe("idle");
  expect(await imageryCount(page)).toBe(BASE_IMAGERY); // imagery layer and its tiles released

  const before = gibs.length;
  await row.getByRole("checkbox").check();
  await expect.poll(() => gibs.length).toBeGreaterThan(before);
  expect(await imageryCount(page)).toBe(BASE_IMAGERY + 1);
});

test("hiding the country layer keeps its data; search still works", async ({ page }) => {
  await setup(page);
  await page.locator('[data-layer-id="ne-admin0-countries"]').getByRole("checkbox").uncheck();
  await page.waitForTimeout(300);
  const s = await layer(page, "ne-admin0-countries");
  expect(s.visible).toBe(false);
  expect(s.status).toMatch(/ready|degraded/); // kept loaded: costly to rebuild, feeds search
  await page.getByRole("textbox", { name: "Search places" }).fill("japan");
  await expect(page.getByRole("option").first()).toContainText("Japan");
});
