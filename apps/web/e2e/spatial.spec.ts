import { expect, type Page, test } from "./fixtures";

/**
 * Spatial design language (ADR-039) on desktop Chromium (SwiftShader): top-bar
 * workspaces, contextual rail, map controls, immersive mode and rotation, no text on the
 * globe, inspector headline figures and silhouette, layer details on demand, the unified
 * timeline, the search shortcut and the opaque glass fallback. Remote imagery is blocked.
 */
type Win = { __stratum?: { store: { getState(): Record<string, any> }; engine: Record<string, any> } };
const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    return { leftPanel: s.leftPanel, workspace: s.workspace, immersive: s.immersive, autoRotate: s.autoRotate, cameraHeight: s.cameraHeight, cameraFlying: s.cameraFlying };
  });
const act = (page: Page, fn: string) => page.evaluate((f) => new Function("s", "e", f)((window as unknown as Win).__stratum!.store.getState(), (window as unknown as Win).__stratum!.engine), fn);

async function ready(page: Page) {
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  await page.route(/gibs\.earthdata\.nasa\.gov/, (r) => r.abort());
  await page.goto("/");
  await expect(page.locator(".cesium-widget canvas")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Win).__stratum?.store.getState().layers["ne-admin0-countries"]?.status), { timeout: 90_000 })
    .toMatch(/ready|degraded/);
}

test("workspaces live in the top bar; the rail holds contextual tools only", async ({ page }) => {
  await ready(page);
  const primary = page.getByRole("navigation", { name: "Primary" });
  const tools = page.getByRole("navigation", { name: "Tools" });
  await expect(primary.getByRole("button")).toHaveText(["Explore", "Intelligence", "Analysis", "Investigate", "Research"]);
  // no destination appears twice
  for (const name of ["Intelligence", "Analysis", "Investigate", "Research", "Explore"]) await expect(tools.getByRole("button", { name })).toHaveCount(0);
  await expect(tools.getByRole("button")).toHaveCount(3);

  const pillX = () => page.locator(".ws-pill").evaluate((el) => el.getBoundingClientRect().left);
  const x0 = await pillX();
  await primary.getByRole("button", { name: "Intelligence" }).click();
  await expect.poll(() => state(page)).toMatchObject({ workspace: "intel", leftPanel: "intel" });
  await expect(primary.getByRole("button", { name: "Intelligence" })).toHaveAttribute("aria-current", "page");
  await expect.poll(pillX).toBeGreaterThan(x0 + 40); // the champagne capsule moved

  // a rail tool replaces the panel and the workspace reads as Explore
  await tools.getByRole("button", { name: "Layers", exact: true }).click();
  await expect.poll(() => state(page)).toMatchObject({ workspace: "explore", leftPanel: "layers" });
  await primary.getByRole("button", { name: "Analysis" }).click();
  await expect.poll(() => state(page)).toMatchObject({ workspace: "analysis", leftPanel: "analysis" });
  await primary.getByRole("button", { name: "Explore" }).click();
  await expect.poll(() => state(page)).toMatchObject({ workspace: "explore", leftPanel: null });
});

test("surfaces float over a full-bleed globe and share one top line", async ({ page }) => {
  await ready(page);
  await act(page, "s.setLeftPanel('layers'); s.setSelected('adm0:ne:FRA');");
  await expect(page.locator(".insp-host")).toBeVisible();
  const box = (sel: string) => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: r.left, right: r.right, bottom: r.bottom }; });
  const canvas = await box(".cesium-widget canvas");
  expect(canvas).toMatchObject({ top: 0, left: 0 });
  expect(canvas.right).toBe(1600);
  await page.waitForTimeout(500); // entry animation
  const [rail, left, insp] = [await box(".rail"), await box(".left"), await box(".insp-host")];
  expect(Math.abs(rail.top - left.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(rail.top - insp.top)).toBeLessThanOrEqual(1);
  // no dated layer: no timeline; map controls sit just above the status line, clear of the inspector
  await expect(page.getByTestId("timeline")).toBeHidden();
  const [mc, sb] = [await box(".map-controls"), await box(".statusbar")];
  expect(mc.bottom).toBeLessThanOrEqual(sb.top);
  expect(mc.top - insp.bottom).toBeGreaterThanOrEqual(8); // never overlapping, never touching
});

/** Shown country-name labels in the scene (property names survive minification; class names do not). */
const shownLabels = (page: Page) =>
  page.evaluate(() => {
    const scene = (window as unknown as Win).__stratum!.engine.viewer.scene;
    let n = 0;
    const walk = (c: any) => {
      for (let i = 0; i < (c.length ?? 0); i++) {
        const p = c.get(i);
        if (Array.isArray(p?._labels) && p.show) n += p._labels.length;
        if (p?.get && p.length !== undefined) walk(p);
      }
    };
    walk(scene.primitives);
    walk(scene.groundPrimitives);
    return n;
  });

test("no country names on the globe by default; the selection is gold with a halo", async ({ page }) => {
  await ready(page);
  await act(page, "s.setSelected('adm0:ne:UKR');");
  await page.waitForTimeout(500);
  expect(await shownLabels(page)).toBe(0);
  const outline = await page.evaluate(() => (window as unknown as Win).__stratum!.engine.entityOutline("adm0:ne:UKR"));
  expect(outline.length).toBeGreaterThan(0);
});

test("a country is hoverable and selectable inside its borders, not only on them", async ({ page }) => {
  await ready(page);
  // Chad's interior, well away from any border; regression for fully transparent fills
  // being skipped by Cesium's pick pass (only border lines could be picked).
  await act(page, "const C = e.viewer.camera; C.setView({ destination: C.position.constructor.fromDegrees(18.6, 15.4, 5_000_000) }); e.viewer.scene.requestRender();");
  await page.waitForTimeout(800);
  const box = (await page.locator(".cesium-widget canvas").boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x - 4, y - 4);
  await page.mouse.move(x, y);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().hoveredId), { timeout: 20_000 }).toBe("adm0:ne:TCD");
  await page.mouse.click(x, y);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().selectedId)).toBe("adm0:ne:TCD");
});

test("display settings: country names and lighting are presentation only", async ({ page }) => {
  await ready(page);
  await act(page, "s.setSelected('adm0:ne:UKR');");
  const snapshot = () => page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    return { selected: s.selectedId, year: s.time.year, visible: Object.fromEntries(Object.entries(s.layers).map(([k, v]: [string, any]) => [k, v.visible])) };
  });
  const before = await snapshot();
  await page.getByTestId("rail-display").click();
  const panel = page.getByTestId("display-panel");
  // country names: optional, off by default
  const names = panel.getByRole("checkbox", { name: "Show country names on the globe" });
  await expect(names).not.toBeChecked();
  await names.check();
  await expect.poll(() => shownLabels(page)).toBeGreaterThan(100);
  await names.uncheck();
  await expect.poll(() => shownLabels(page)).toBe(0);
  // lighting: a key light by default, the real Sun on request, each explained
  const light = panel.getByRole("radiogroup", { name: "Lighting" });
  await expect(light.getByRole("radio", { name: "Key light" })).toHaveAttribute("aria-checked", "true");
  await expect(panel).toContainText("not where the Sun is");
  const lightKind = () => page.evaluate(() => {
    const e = (window as unknown as Win).__stratum!.engine;
    return e.viewer.scene.globe.dynamicAtmosphereLightingFromSun ? "solar" : "key";
  });
  expect(await lightKind()).toBe("key");
  await light.getByRole("radio", { name: "Solar time" }).click();
  await expect.poll(lightKind).toBe("solar");
  await expect(panel.getByRole("button", { name: "Update to now" })).toBeVisible();
  await light.getByRole("radio", { name: "Key light" }).click();
  await expect.poll(lightKind).toBe("key");
  expect(await snapshot()).toEqual(before);
  // the regional imagery layer is listed with its year
  await page.getByRole("button", { name: "Layers", exact: true }).first().click();
  await expect(page.locator('[data-layer-id="landsat-weld-2000"]')).toContainText("2000");
  // layer subtitles wrap instead of being cut off with an ellipsis
  const clipped = await page.locator(".layer-sub").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || getComputedStyle(e).textOverflow === "ellipsis").length);
  expect(clipped).toBe(0);
});

test("map controls: zoom, compass back to north and planetary view", async ({ page }) => {
  await ready(page);
  const h0 = (await state(page)).cameraHeight;
  await page.getByTestId("zoom-in").click();
  await expect.poll(async () => (await state(page)).cameraHeight, { timeout: 15_000 }).toBeLessThan(h0 * 0.7);
  await expect.poll(async () => (await state(page)).cameraFlying).toBe(false);
  const h1 = (await state(page)).cameraHeight;
  await page.getByTestId("zoom-out").click();
  await expect.poll(async () => (await state(page)).cameraHeight, { timeout: 15_000 }).toBeGreaterThan(h1 * 1.3);
  // the zoom flight sets the heading on every frame: let it end before twisting the view
  await expect.poll(async () => (await state(page)).cameraFlying).toBe(false);

  // twist the view, then the compass turns it back to north
  await act(page, "const c = e.viewer.camera; c.setView({ destination: c.positionWC.clone(), orientation: { heading: 1.2, pitch: c.pitch, roll: 0 } }); e.viewer.scene.requestRender();");
  const compass = page.getByTestId("compass");
  await expect(compass).toHaveAttribute("aria-label", /Turn north up/);
  await compass.click();
  await expect.poll(() => page.evaluate(() => {
    const h = (window as unknown as Win).__stratum!.engine.viewer.camera.heading;
    return Math.min(h, 2 * Math.PI - h);
  }), { timeout: 15_000 }).toBeLessThan(0.02);
  await expect(compass).toHaveAttribute("aria-label", "Facing north");

  await page.getByTestId("rail-home").click();
  await expect.poll(async () => (await state(page)).cameraHeight, { timeout: 15_000 }).toBeGreaterThan(1e7);
});

test("immersive mode hides chrome but keeps exit, attribution and selection; rotation stops on input", async ({ page }) => {
  await ready(page);
  await act(page, "s.setSelected('adm0:ne:BRA'); s.setLeftPanel('layers');");
  await expect(page.getByTestId("auto-rotate")).toHaveCount(0); // never offered in normal workflows
  await page.keyboard.press("f");
  await expect.poll(async () => (await state(page)).immersive).toBe(true);
  for (const sel of [".topbar", ".rail", ".left", ".insp-host", ".timeline"]) await expect(page.locator(sel)).toBeHidden();
  await expect(page.getByTestId("immersive")).toBeVisible();
  await expect(page.getByTestId("credits")).toBeVisible();
  expect((await page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().selectedId))).toBe("adm0:ne:BRA");
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum!.engine.insets)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });

  // optional rotation: off by default, turns the globe, and stops when the globe is touched
  const rotate = page.getByTestId("auto-rotate");
  await expect(rotate).toHaveAttribute("aria-pressed", "false");
  await rotate.click();
  const heading = () => page.evaluate(() => (window as unknown as Win).__stratum!.engine.viewer.camera.positionCartographic.longitude);
  const l0 = await heading();
  await expect.poll(heading, { timeout: 10_000 }).not.toBeCloseTo(l0, 3);
  await page.mouse.move(800, 450);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).autoRotate).toBe(false);

  await page.keyboard.press("Escape");
  await expect.poll(async () => (await state(page)).immersive).toBe(false);
  await expect(page.locator(".topbar")).toBeVisible();
  await expect(page.getByTestId("auto-rotate")).toHaveCount(0);
});

test("country inspector: headline figures with year and class, silhouette, facts", async ({ page }) => {
  await ready(page);
  await act(page, "s.setSelected('adm0:ne:UKR');");
  const insp = page.locator(".insp-host");
  await expect(insp.getByRole("heading", { name: "Ukraine" })).toBeVisible();
  const hero = insp.getByTestId("hero-stats");
  await expect(hero.locator(".hero-stat")).toHaveCount(3);
  await expect(hero.locator(".hero-value").first()).not.toHaveText("…", { timeout: 20_000 });
  for (const s of await hero.locator(".hero-stat").all()) {
    await expect(s.locator(".hero-meta .mono")).toHaveText(/^\d{4}$/);
    await expect(s.locator(".dc-tag")).toHaveCount(1);
  }
  // figures fit their column (no clipping by the ellipsis)
  const clipped = await hero.locator(".hero-value").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
  expect(clipped).toBe(0);
  const d = await insp.locator(".silhouette path").getAttribute("d");
  expect(d?.length ?? 0).toBeGreaterThan(50);
  await expect(insp.locator(".facts")).toContainText("ISO");
  // no tabs for sections STRATUM has no data for
  await expect(insp.locator(".insp-tabs").getByRole("button", { name: /Energy|Trade/ })).toHaveCount(0);
});

test("layer rows: switch and friendly name; opacity and provenance on demand", async ({ page }) => {
  await ready(page);
  await act(page, "s.setLeftPanel('layers');");
  const row = page.locator('[data-layer-id="ne-admin0-countries"]');
  await expect(row.locator(".layer-name")).toHaveText("Countries");
  await expect(row.getByRole("slider")).toHaveCount(0);
  await row.getByRole("button", { name: /details/ }).click();
  await expect(row.getByRole("slider")).toBeVisible();
  await expect(row.locator(".layer-meta")).toContainText("Data class");
  await expect(row.locator(".layer-meta")).toContainText("Licence");
  await expect(row.locator(".layer-state")).toHaveText(/Shown|Partial/);
});

test("timeline: hidden without dated data (no placeholder); event mode names the newest bundled date", async ({ page }) => {
  await ready(page);
  await expect(page.getByTestId("timeline")).toBeHidden();
  // nothing reserves its height: the map controls drop to the bottom edge
  const mcLow = (await page.locator(".map-controls").boundingBox())!;
  await expect(page.getByRole("button", { name: "Now" })).toHaveCount(0);
  await act(page, "s.setWorkspace('intel'); s.setLayer('ucdp-candidate-events', { visible: true });");
  const latest = page.getByRole("button", { name: "Latest", exact: true });
  await expect(latest).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("timeline")).toBeVisible();
  await expect.poll(async () => (await page.locator(".map-controls").boundingBox())!.y).toBeLessThan(mcLow.y - 40);
  await expect(latest).toContainText("2026-10-31");
  await expect(page.getByTestId("latest-note")).toHaveText(/not a live feed/);
  await expect(page.getByRole("group", { name: "Window resolution" }).getByRole("button")).toHaveText(["Day", "Week", "Month", "Year"]);
  // tick labels never overlap each other
  const overlaps = await page.locator(".tl-tick i").evaluateAll((els) => {
    const r = els.map((e) => e.getBoundingClientRect()).sort((a, b) => a.left - b.left);
    return r.filter((b, i) => i > 0 && b.left < r[i - 1]!.right).length;
  });
  expect(overlaps).toBe(0);
  // stepping moves the window by one resolution; Latest returns to the newest month
  await page.getByRole("button", { name: "Previous window" }).click();
  await expect(page.getByTestId("intel-window-label")).toHaveText("Sep 2026");
  await latest.click();
  await expect(page.getByTestId("intel-window-label")).toHaveText("Oct 2026");
});

test("search shortcut and the opaque glass fallback in Performance quality", async ({ page }) => {
  await ready(page);
  await page.locator("body").click({ position: { x: 5, y: 450 } });
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("textbox", { name: "Search places" })).toBeFocused();
  await page.keyboard.press("Escape");
  const blur = () => page.locator(".rail").evaluate((el) => getComputedStyle(el).backdropFilter);
  expect(await blur()).toContain("blur");
  await act(page, "s.setQuality('performance');");
  await expect(page.locator("html")).toHaveAttribute("data-quality", "performance");
  expect(await blur()).toBe("none");
  const bg = await page.locator(".rail").evaluate((el) => getComputedStyle(el).backgroundColor);
  const alpha = Number(/rgba?\([^)]*?,\s*([\d.]+)\)$/.exec(bg)?.[1] ?? 1);
  expect(alpha).toBeGreaterThan(0.9);
});
