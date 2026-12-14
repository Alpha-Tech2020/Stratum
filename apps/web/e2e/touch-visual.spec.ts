import { expect, type Page, test } from "./fixtures";

/**
 * Phase 3.V on emulated iPads (Chromium + touch, not Safari): compact sheets, search
 * above sheets (D1), credits outside sheets (D3), sheet detents, orientation changes
 * that keep selection and workspace state, and touch-sized new controls.
 */
type Win = { __stratum?: { store: { getState(): Record<string, any> } } };
const st = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    return { compact: s.compact, leftPanel: s.leftPanel, selectedIntel: s.selectedIntel?.event.id ?? null, selectedId: s.selectedId, detent: s.sheetDetent, window: s.intelTime.window, query: s.intelFilter.query };
  });

async function ready(page: Page) {
  await page.route(/gibs\.earthdata\.nasa\.gov/, (r) => r.abort());
  await page.goto("/");
  await expect(page.locator(".cesium-widget canvas")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Win).__stratum?.store.getState().layers["ne-admin0-countries"]?.status), { timeout: 90_000 })
    .toMatch(/ready|degraded/);
}

/** Wait until the sheets have finished entering and resizing (layout is measured at rest). */
async function settled(page: Page) {
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLElement>(".insp-host, .left")].every(
      (el) => el.dataset.presence !== "entering" && el.getAnimations().length === 0,
    ),
  );
}

const overlap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

test("D1: search stays visible and usable with a workspace open", async ({ page }, info) => {
  await ready(page);
  await page.getByTestId("rail-analysis").tap();
  const ws = page.getByRole("complementary", { name: "Analysis" });
  await expect(ws).toBeVisible();
  const input = page.getByRole("textbox", { name: "Search places" });
  await expect(input).toBeVisible();
  const ib = (await input.boundingBox())!;
  // the element on top at the centre of the search field is the field itself
  const top = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest(".search") !== null, [ib.x + ib.width / 2, ib.y + ib.height / 2]);
  expect(top).toBe(true);
  if (info.project.name === "ipad-portrait") expect(overlap(ib, (await ws.boundingBox())!)).toBe(0);
  await input.tap();
  await input.fill("kenya");
  const opt = page.getByRole("option").first();
  await expect(opt).toBeVisible();
  await opt.tap();
  await expect(page.getByRole("complementary", { name: "Inspector" }).getByRole("heading", { level: 2 })).toHaveText("Kenya");
});

test("D3: imagery credits never cover the event sheet", async ({ page }, info) => {
  test.setTimeout(240_000);
  await ready(page);
  await page.getByTestId("rail-intel").tap();
  await page.getByTestId("intel-panel").locator('[data-layer-id="ucdp-candidate-events"] input').tap();
  await page.locator(".feed-row").first().tap();
  const sheet = page.getByTestId("intel-inspector");
  await expect(sheet).toBeVisible();
  await settled(page);
  const credits = (await page.getByTestId("credits").boundingBox())!;
  expect(credits.height).toBeGreaterThan(0);
  expect(overlap(credits, (await sheet.boundingBox())!)).toBe(0);
  // the last rows of the sheet can be scrolled into view and are not under the credits
  const last = sheet.locator(".insp-body section").last();
  await last.scrollIntoViewIfNeeded();
  const lb = (await last.boundingBox())!;
  expect(lb.y + Math.min(lb.height, 20)).toBeLessThanOrEqual(credits.y + 1);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-event-sheet.png` });
});

test("compact sheet detents: grabber toggles half and full, search stays clear", async ({ page }, info) => {
  test.skip(info.project.name !== "ipad-portrait", "sheets are a compact-layout feature");
  await ready(page);
  await page.getByTestId("rail-catalogue").tap();
  const ws = page.getByRole("complementary", { name: "Catalogue" });
  await expect(ws).toBeVisible();
  const half = (await ws.boundingBox())!;
  const grab = ws.getByTestId("sheet-grabber");
  const gb = (await grab.boundingBox())!;
  expect(gb.height).toBeGreaterThanOrEqual(22);
  await grab.tap();
  await expect.poll(async () => (await st(page)).detent).toBe("full");
  await expect.poll(async () => (await ws.boundingBox())!.height).toBeGreaterThan(half.height + 100);
  const search = (await page.getByRole("textbox", { name: "Search places" }).boundingBox())!;
  expect(overlap(search, (await ws.boundingBox())!)).toBe(0);
  await grab.tap();
  await expect.poll(async () => (await st(page)).detent).toBe("half");
});

test("orientation change keeps the selection, the window and the workspace's filters", async ({ page }, info) => {
  test.setTimeout(240_000);
  await ready(page);
  await page.getByTestId("rail-intel").tap();
  const panel = page.getByTestId("intel-panel");
  await panel.locator('[data-layer-id="ucdp-candidate-events"] input').tap();
  await panel.getByPlaceholder("Search titles, places, codes").fill("ukraine");
  await expect(page.locator(".feed-row").first()).toBeVisible();
  await page.locator(".feed-row").first().tap();
  await expect.poll(async () => (await st(page)).selectedIntel).toMatch(/^ucdp-candidate:/);
  const before = await st(page);
  const vp = page.viewportSize()!;
  await page.setViewportSize({ width: vp.height, height: vp.width });
  await expect.poll(async () => (await st(page)).compact).toBe(info.project.name !== "ipad-portrait");
  const after = await st(page);
  expect(after.selectedIntel).toBe(before.selectedIntel);
  expect(after.window).toEqual(before.window);
  expect(after.query).toBe("ukraine");
  await expect(page.getByTestId("intel-inspector")).toBeVisible();
  // the workspace keeps its filter text when reopened
  if (!(await panel.isVisible())) await page.getByTestId("rail-intel").tap();
  await expect(panel.getByPlaceholder("Search titles, places, codes")).toHaveValue("ukraine");
});

test("display controls are touch-sized and work by tap", async ({ page }) => {
  await ready(page);
  await page.getByTestId("rail-display").tap();
  const panel = page.getByTestId("display-panel");
  const card = panel.getByRole("radio", { name: "Analytical" });
  expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await card.tap();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().visualMode)).toBe("analytical");
  const q = panel.getByRole("radio", { name: "High" });
  expect((await q.boundingBox())!.height).toBeGreaterThanOrEqual(40);
});

test("compact sheets follow a drag, snap to peek, half or full, and dismiss from peek", async ({ page }, info) => {
  test.skip(info.project.name !== "ipad-portrait", "sheets are a compact-layout feature");
  await ready(page);
  await page.getByTestId("rail-catalogue").tap();
  const ws = page.getByRole("complementary", { name: "Catalogue" });
  await expect(ws).toBeVisible();
  await settled(page);
  const half = (await ws.boundingBox())!;
  const g = (await ws.getByTestId("sheet-grabber").boundingBox())!;
  const x = g.x + g.width / 2;
  let y = g.y + g.height / 2;
  // drag up: the sheet grows with the pointer before release
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(x, y - i * 25);
  await expect(ws).toHaveClass(/dragging/);
  expect((await ws.boundingBox())!.height).toBeGreaterThan(half.height + 100);
  await page.mouse.up();
  await expect.poll(async () => (await st(page)).detent).toBe("full");
  await expect(ws).not.toHaveClass(/dragging/);
  // a long drag down skips half and lands on peek
  await settled(page);
  const gf = (await ws.getByTestId("sheet-grabber").boundingBox())!;
  y = gf.y + gf.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x, y + i * 60);
  await page.mouse.up();
  await expect.poll(async () => (await st(page)).detent).toBe("peek");
  await settled(page);
  expect((await ws.boundingBox())!.height).toBeLessThan(180);
  // dragging down from peek closes the sheet
  const gp = (await ws.getByTestId("sheet-grabber").boundingBox())!;
  y = gp.y + gp.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) await page.mouse.move(x, y + i * 20);
  await page.mouse.up();
  await expect.poll(async () => (await st(page)).leftPanel).toBeNull();
});

test("touch targets: top bar, map controls and timeline controls are at least 44 px", async ({ page }) => {
  await ready(page);
  const small: string[] = [];
  for (const sel of [".ws-seg", ".top-tools .glass-btn", ".rail-btn", ".map-controls .glass-btn", ".cap-btn"]) {
    for (const el of await page.locator(sel).all()) {
      if (!(await el.isVisible())) continue;
      const b = (await el.boundingBox())!;
      if (b.height < 43.5 || b.width < 40) small.push(`${sel} ${Math.round(b.width)}x${Math.round(b.height)}`);
    }
  }
  expect(small).toEqual([]);
});
