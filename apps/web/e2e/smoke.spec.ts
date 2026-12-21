import { expect, type Page, test } from "./fixtures";

type Win = { __stratum?: { store: { getState(): Record<string, any> }; registry: { countries(): unknown[] } } };
const state = (page: Page) => page.evaluate(() => {
  const { store, registry } = (window as unknown as Win).__stratum!;
  const s = store.getState();
  return { layers: s.layers, hoveredId: s.hoveredId, selectedId: s.selectedId, cameraHeight: s.cameraHeight, countries: registry.countries().length };
});
const layerStatus = (page: Page, id: string) => page.evaluate((id) => (window as unknown as Win).__stratum?.store.getState().layers[id]?.status, id);

async function waitForCountries(page: Page) {
  await expect.poll(() => layerStatus(page, "ne-admin0-countries"), { timeout: 90_000 }).toMatch(/ready|degraded/);
}

async function globeCentre(page: Page) {
  const box = (await page.getByTestId("globe").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

test.describe("STRATUM phase 1", () => {
  const external: string[] = [];

  test.beforeEach(async ({ page }) => {
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (!["127.0.0.1", "localhost"].includes(u.hostname) && u.protocol.startsWith("http")) external.push(u.hostname);
    });
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));
    await page.goto("/");
    await expect(page.locator(".cesium-widget canvas")).toBeVisible();
  });

  test("globe loads bundled imagery and the country layer without Cesium ion", async ({ page }) => {
    await waitForCountries(page);
    await expect.poll(() => layerStatus(page, "natural-earth-ii")).toBe("ready");
    const s = await state(page);
    expect(s.countries).toBe(242); // read from the registry, the only owner of entity records (ADR-043)
    // Remote imagery is optional: it must end in a definite state, never hang silently.
    await expect.poll(() => layerStatus(page, "nasa-blue-marble"), { timeout: 60_000 }).toMatch(/ready|degraded|error/);
    expect(external.filter((h) => h.includes("cesium.com") || h.includes("virtualearth"))).toEqual([]);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: "test-results/screens/01-home.png" });
  });

  test("hover, select, inspect", async ({ page }) => {
    await waitForCountries(page);
    const { x, y } = await globeCentre(page);
    await page.mouse.move(x - 5, y - 5);
    await page.mouse.move(x, y);
    await expect.poll(async () => (await state(page)).hoveredId).toMatch(/^adm0:ne:/);
    await expect(page.getByTestId("cursor")).toContainText("°");
    await page.mouse.click(x, y);
    const selected = (await state(page)).selectedId as string;
    expect(selected).toMatch(/^adm0:ne:/);
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(inspector).toBeVisible();
    await expect(inspector).toContainText(selected);
    await expect(inspector).toContainText("Natural Earth");
    await page.waitForTimeout(800);
    await page.screenshot({ path: "test-results/screens/02-selected.png" });
    await page.keyboard.press("Escape");
    await expect(inspector).toBeHidden();
  });

  test("a mouse leaving the globe clears hover and cursor", async ({ page }) => {
    await waitForCountries(page);
    const { x, y } = await globeCentre(page);
    await page.mouse.move(x - 5, y - 5);
    await page.mouse.move(x, y);
    await expect.poll(async () => (await state(page)).hoveredId).toMatch(/^adm0:ne:/);
    await expect(page.getByTestId("cursor")).toContainText("°");
    // Move onto the navigation rail, outside the canvas.
    const rail = (await page.getByRole("navigation", { name: "Primary" }).boundingBox())!;
    await page.mouse.move(rail.x + rail.width / 2, rail.y + rail.height / 2, { steps: 5 });
    await expect.poll(async () => (await state(page)).hoveredId).toBeNull();
    await expect(page.getByTestId("cursor")).toHaveText("—");
  });

  test("search and fly to a country", async ({ page }) => {
    await waitForCountries(page);
    const before = (await state(page)).cameraHeight as number;
    await page.keyboard.press("/");
    await page.keyboard.type("japan");
    await expect(page.getByRole("option").first()).toContainText("Japan");
    await page.keyboard.press("Enter");
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(inspector.getByRole("heading", { level: 2 })).toHaveText("Japan");
    await expect(inspector).toContainText("JPN");
    await expect(inspector).toContainText("Estimate");
    await expect.poll(async () => (await state(page)).cameraHeight as number, { timeout: 30_000 }).toBeLessThan(before / 3);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: "test-results/screens/03-japan.png" });
    // search by ISO alpha-2
    await page.keyboard.press("/");
    await page.keyboard.type("BR");
    await expect(page.getByRole("option").first()).toContainText("Brazil");
  });

  test("layer controls change the rendering", async ({ page }) => {
    await waitForCountries(page);
    await page.waitForTimeout(2000);
    const shot = async () => page.getByTestId("globe").screenshot();
    const a = await shot();
    const row = page.locator('[data-layer-id="ne-admin0-countries"]');
    await row.getByRole("checkbox").uncheck();
    expect((await state(page)).layers["ne-admin0-countries"].visible).toBe(false);
    await page.waitForTimeout(800);
    const b = await shot();
    expect(Buffer.compare(a, b)).not.toBe(0);
    // hidden layers are not pickable
    const { x, y } = await globeCentre(page);
    await page.mouse.move(x, y);
    await page.mouse.move(x + 3, y + 3);
    await page.waitForTimeout(300);
    expect((await state(page)).hoveredId).toBeNull();
    await row.getByRole("checkbox").check();
    // opacity (behind the row's details disclosure)
    await row.getByRole("button", { name: /details/ }).click();
    await row.getByRole("slider").fill("20");
    expect((await state(page)).layers["ne-admin0-countries"].opacity).toBeCloseTo(0.2);
    await page.waitForTimeout(800);
    const c = await shot();
    expect(Buffer.compare(a, c)).not.toBe(0);
    // imagery layer toggle
    await page.locator('[data-layer-id="natural-earth-ii"]').getByRole("checkbox").uncheck();
    await page.waitForTimeout(800);
    expect(Buffer.compare(c, await shot())).not.toBe(0);
  });

  test("sources and licences are visible", async ({ page }) => {
    await page.getByRole("button", { name: /Sources and licences/ }).click();
    const panel = page.getByRole("complementary", { name: "Sources and licences" });
    await expect(panel).toContainText("Natural Earth Terms of Use");
    await expect(panel).toContainText("NASA ESDIS Data Use Policy");
    await expect(panel).toContainText("Commercial use");
    await page.screenshot({ path: "test-results/screens/04-sources.png" });
  });
});
