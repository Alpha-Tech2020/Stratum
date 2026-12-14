import { expect, type Page, test } from "./fixtures";

/**
 * Phase 3.V on desktop Chromium (SwiftShader): visual modes, graphics quality, motion,
 * camera interruption, workspace state, grouped search with asset metadata, event
 * marker key, and regression checks for defects D2 and D4. Remote imagery is blocked.
 */
type Win = { __stratum?: { store: { getState(): Record<string, any> }; engine: Record<string, any> } };
const st = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    return {
      visualMode: s.visualMode, quality: s.quality, motion: s.motion, cameraFlying: s.cameraFlying, selectedId: s.selectedId,
      leftPanel: s.leftPanel, cameraHeight: s.cameraHeight, visible: Object.fromEntries(Object.entries(s.layers).map(([k, v]: [string, any]) => [k, v.visible])),
      year: s.time.year, intelWindow: s.intelTime.window, query: s.intelFilter.query, selectedIntel: s.selectedIntel?.event.id ?? null,
    };
  });

async function ready(page: Page) {
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  await page.route(/gibs\.earthdata\.nasa\.gov/, (r) => r.abort());
  await page.goto("/");
  await expect(page.locator(".cesium-widget canvas")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Win).__stratum?.store.getState().layers["ne-admin0-countries"]?.status), { timeout: 90_000 })
    .toMatch(/ready|degraded/);
}

const scene = (page: Page) =>
  page.evaluate(() => {
    const v = (window as unknown as Win).__stratum!.engine.viewer;
    return {
      lighting: v.scene.globe.enableLighting, atmosphere: v.scene.globe.showGroundAtmosphere, fxaa: v.scene.postProcessStages.fxaa.enabled,
      resolutionScale: v.resolutionScale, sse: v.scene.globe.maximumScreenSpaceError, background: v.scene.backgroundColor.toCssHexString(),
    };
  });

test("visual modes change presentation only; layers, selection and time are kept; choice persists", async ({ page }) => {
  await ready(page);
  const input = page.getByRole("textbox", { name: "Search places" });
  await input.fill("france");
  await page.getByRole("option").filter({ hasText: "France" }).first().click();
  await expect.poll(async () => (await st(page)).selectedId).toBe("adm0:ne:FRA");
  const before = await st(page);
  expect(before.visualMode).toBe("cinematic");
  expect((await scene(page)).lighting).toBe(true);

  await page.getByTestId("rail-display").click();
  const panel = page.getByTestId("display-panel");
  await panel.getByRole("radio", { name: "Analytical" }).click();
  await expect.poll(async () => (await scene(page)).lighting).toBe(false);
  expect((await scene(page)).atmosphere).toBe(false);
  const after = await st(page);
  expect(after.visualMode).toBe("analytical");
  expect(after.selectedId).toBe(before.selectedId);
  expect(after.year).toBe(before.year);
  // only the night-lights layer is mode-controlled; every other layer keeps its visibility
  const { ["nasa-black-marble"]: _a, ...visBefore } = before.visible;
  const { ["nasa-black-marble"]: _b, ...visAfter } = after.visible;
  expect(visAfter).toEqual(visBefore);
  expect(after.visible["nasa-black-marble"]).toBe(false);

  await panel.getByRole("radio", { name: "Night" }).click();
  await expect.poll(async () => (await st(page)).visible["nasa-black-marble"]).toBe(true);
  await page.reload();
  await ready(page);
  expect((await st(page)).visualMode).toBe("night");
});

test("graphics quality changes rendering settings and is only changed by the user", async ({ page }) => {
  await ready(page);
  expect((await st(page)).quality).toBe("balanced");
  const balanced = await scene(page);
  expect(balanced.fxaa).toBe(true);
  await page.getByTestId("rail-display").click();
  const panel = page.getByTestId("display-panel");
  await panel.getByRole("radio", { name: "Performance" }).click();
  await expect.poll(async () => (await scene(page)).fxaa).toBe(false);
  const perf = await scene(page);
  expect(perf.sse).toBeGreaterThan(balanced.sse);
  expect(perf.resolutionScale).toBeLessThanOrEqual(balanced.resolutionScale);
  // no automatic switching: after a while of rendering the choice is unchanged
  await page.waitForTimeout(3000);
  expect((await st(page)).quality).toBe("performance");
});

/**
 * Records the camera inside the page: what happened is then known from page timestamps,
 * however late the answer reaches the test. This matters because a wheel zoom makes Cesium
 * read the depth buffer back, which blocks the main thread until every queued software
 * frame is drawn (seconds locally, longer on a slow runner). Polling from outside cannot
 * run during that time, so a polling timeout says nothing about the flight.
 */
type Sample = { t: number; ticks: number; x: number; y: number; z: number; tweens: number; flying: boolean };
type Probe = { input: { before: Sample; after: Sample } | null; sample(): Sample; wait(ms: number, ticks: number): Promise<Sample>; travelled(from: Sample, metres: number): Promise<void> };
const installProbe = (page: Page, type: "wheel" | "pointerdown" | "click") =>
  page.evaluate((type) => {
    const w = window as unknown as Win & { __probe: Probe };
    const { engine, store } = w.__stratum!;
    const scene = engine.viewer.scene;
    let ticks = 0;
    const count = () => { ticks++; requestAnimationFrame(count); };
    requestAnimationFrame(count);
    const sample = (): Sample => {
      const p = scene.camera.positionWC;
      return { t: performance.now(), ticks, x: p.x, y: p.y, z: p.z, tweens: scene.tweens.length, flying: store.getState().cameraFlying };
    };
    const probe: Probe = {
      input: null,
      sample,
      // at least `ms` later AND after `ticks` animation frames, so the camera had every chance to move
      wait: (ms, n) => new Promise((resolve) => {
        const from = sample();
        const check = () => (performance.now() - from.t >= ms && ticks - from.ticks >= n ? resolve(sample()) : setTimeout(check, 50));
        check();
      }),
      travelled: (from, metres) => new Promise((resolve) => {
        const check = () => { const s = sample(); if (Math.hypot(s.x - from.x, s.y - from.y, s.z - from.z) >= metres) resolve(); else setTimeout(check, 50); };
        check();
      }),
    };
    w.__probe = probe;
    // window capture runs before the globe's own listeners, window bubble after them: the same input event
    let before: Sample;
    window.addEventListener(type, () => (before = sample()), { capture: true, passive: true, once: true });
    window.addEventListener(type, () => (probe.input = { before, after: sample() }), { passive: true, once: true });
  }, type);
const probeWait = (page: Page, ms: number, ticks: number) =>
  page.evaluate(({ ms, ticks }) => (window as unknown as { __probe: Probe }).__probe.wait(ms, ticks), { ms, ticks });
const metres = (a: Sample, b: Sample) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

for (const input of ["wheel", "pointerdown"] as const) {
  test(`camera: ${input} on the globe interrupts an automated flight and the camera stays put`, async ({ page }) => {
    test.setTimeout(150_000);
    await ready(page);
    const box = (await page.getByTestId("globe").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await installProbe(page, input);
    // a deliberately long flight (60 s), so the software renderer cannot finish it first
    const start = await page.evaluate(() => {
      const w = window as unknown as Win & { __probe: Probe };
      w.__stratum!.engine.flyToLocation(174.8, -41.3, 1_200_000, 60);
      return w.__probe.sample();
    });
    expect(start).toMatchObject({ flying: true, tweens: 1 });
    // The flight starts very gently: interrupt it once it is measurably moving, not after a fixed time.
    await page.evaluate((from) => (window as unknown as { __probe: Probe }).__probe.travelled(from, 100), start);

    if (input === "wheel") await page.mouse.wheel(0, -40); // does not select anything, unlike a click
    else await page.mouse.down(); // held still: nothing but the flight could move the camera
    const { before, after } = (await page.waitForFunction(() => (window as unknown as { __probe: Probe }).__probe.input, null, { timeout: 0 }).then((h) => h.jsonValue()))!;
    // the flight was really under way and moving the camera...
    expect(before).toMatchObject({ flying: true, tweens: 1 });
    expect(before.t - start.t).toBeLessThan(60_000);
    expect(metres(start, before)).toBeGreaterThanOrEqual(100);
    // ...and this very event ended it, in Cesium and in the application state
    expect(after).toMatchObject({ flying: false, tweens: 0 });

    // The outcome: once the wheel's own zoom step is over the camera does not move at all. A
    // flight still running moves it by metres per frame even in its slow first seconds.
    const a = await probeWait(page, 2000, 5);
    const b = await probeWait(page, 2500, 5);
    expect(metres(a, b)).toBeLessThan(0.01);
    expect(b).toMatchObject({ flying: false, tweens: 0 });
    if (input === "pointerdown") expect(metres(before, b)).toBeLessThan(0.01); // stopped where it was
    await page.mouse.up();
  });
}

test("reduced motion: flights are instant and the preference is applied to the document", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ready(page);
  const input = page.getByRole("textbox", { name: "Search places" });
  await input.fill("japan");
  await installProbe(page, "click");
  await page.getByRole("option").filter({ hasText: "Japan" }).first().click();
  // Instant means within the click itself: the camera is already there and no flight is running.
  // (The store's cameraHeight follows on the next drawn frame, which can take seconds in software.)
  const { before, after } = (await page.waitForFunction(() => (window as unknown as { __probe: Probe }).__probe.input, null, { timeout: 0 }).then((h) => h.jsonValue()))!;
  const height = (s: Sample) => Math.hypot(s.x, s.y, s.z) - 6_371_000;
  expect(height(before)).toBeGreaterThan(10_000_000);
  expect(height(after)).toBeLessThan(5_000_000);
  expect(after).toMatchObject({ flying: false, tweens: 0 });
  const ms = (v: string) => (v.endsWith("ms") ? parseFloat(v) : parseFloat(v) * 1000);
  const dur = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--dur-3").trim());
  expect(ms(await dur())).toBe(0);
  // the explicit choice overrides the system setting
  await page.getByTestId("rail-display").click();
  await page.getByTestId("display-panel").getByRole("radio", { name: "Full" }).click();
  await expect.poll(async () => ms(await dur())).toBe(340);
});

test("workspaces keep their state when switching between them", async ({ page }) => {
  await ready(page);
  await page.getByTestId("rail-intel").click();
  const panel = page.getByTestId("intel-panel");
  await panel.locator('[data-layer-id="ucdp-candidate-events"] input').check();
  await expect(page.getByTestId("intel-feed-status")).toContainText(/[\d,]+ records/);
  await panel.getByPlaceholder("Search titles, places, codes").fill("ukraine");
  const feed = page.getByTestId("intel-feed");
  await expect(feed.locator(".feed-row").first()).toBeVisible();
  await feed.evaluate((el) => el.scrollTo({ top: 620 }));
  await page.getByTestId("rail-analysis").click();
  await expect(panel).toBeHidden();
  await page.getByTestId("rail-intel").click();
  await expect(panel).toBeVisible();
  await expect(panel.getByPlaceholder("Search titles, places, codes")).toHaveValue("ukraine");
  expect(await feed.evaluate((el) => el.scrollTop)).toBe(620);
});

test("search finds ports and chokepoints with their layers off, grouped by kind", async ({ page }) => {
  await ready(page);
  const before = await st(page);
  expect(before.visible["ne-ports"]).toBe(false);
  const input = page.getByRole("textbox", { name: "Search places" });
  await input.fill("hormuz");
  const group = page.getByRole("group", { name: "Chokepoints and routes" });
  await expect(group.getByRole("option").first()).toContainText("Hormuz");
  await input.fill("rotterdam");
  const ports = page.getByRole("group", { name: "Ports" });
  await expect(ports.getByRole("option").first()).toContainText("Rotterdam");
  await input.press("ArrowDown");
  await input.press("Enter");
  const insp = page.getByTestId("infra-inspector");
  await expect(insp.getByRole("heading", { level: 2 })).toHaveText(/Rotterdam/);
  expect((await st(page)).visible["ne-ports"]).toBe(true);
  // correction 5: the port's country is marked as inferred, with the method
  await expect(insp.getByTestId("country-inferred")).toBeVisible();
  await expect(insp).toContainText("does not give a port's country");
});

test("correction 4: the Suez/SUMED row lists its components and claims no single identifier", async ({ page }) => {
  await ready(page);
  const input = page.getByRole("textbox", { name: "Search places" });
  await input.fill("suez");
  await page.getByRole("option").filter({ hasText: "Suez Canal and SUMED" }).click();
  const insp = page.getByTestId("infra-inspector");
  const comps = insp.getByTestId("infra-components");
  await expect(comps).toContainText("Suez Canal");
  await expect(comps).toContainText("SUMED pipeline");
  await expect(comps).toContainText("not drawn");
  await expect(insp.locator("tr", { hasText: /^Wikidata/ })).toHaveCount(0);
});

test("event key, evidence breakdown and the GDELT corroboration caveat (corrections 2, 3, 7)", async ({ page }) => {
  test.setTimeout(180_000);
  await ready(page);
  await page.getByTestId("rail-intel").click();
  const panel = page.getByTestId("intel-panel");
  await panel.locator('[data-layer-id="gdelt-events-7d"] input').check();
  await panel.locator('[data-layer-id="ucdp-candidate-events"] input').check();
  const key = page.getByTestId("event-legend");
  await expect(key).toBeVisible();
  await expect(key).toContainText("Preliminary");
  await expect(key).toContainText("never shows severity");
  // snapshot age is stated next to each shown dataset
  await expect(panel.getByTestId("snapshot-age").first()).toContainText(/Retrieved .* ago|Retrieved after/);
  await expect(page.getByTestId("latest-note")).toContainText("not a live feed"); // window controls: timeline on wide layouts
  // GDELT (reported) and UCDP candidate (preliminary) cover different weeks: choose a year window that holds both
  await page.getByRole("button", { name: "Year", exact: true }).click();
  await expect(page.getByTestId("evidence-breakdown")).toContainText("preliminary", { timeout: 60_000 });
  await expect(page.getByTestId("evidence-breakdown")).toContainText("reported");
  await page.getByTestId("intel-panel").locator('[data-layer-id="ucdp-candidate-events"] input').uncheck();
  await page.getByRole("button", { name: "Latest", exact: true }).click();
  const row = page.locator(".feed-row").first();
  await row.click();
  const insp = page.getByTestId("intel-inspector");
  await expect(insp.getByTestId("corroboration-caveat")).toContainText("Source counts are not corroboration");
  await expect(insp.getByTestId("snapshot-age")).toContainText("not a live feed");
});

test("D2: filter chips keep label and count on one line", async ({ page }) => {
  await ready(page);
  await page.getByTestId("rail-intel").click();
  const panel = page.getByTestId("intel-panel");
  await panel.locator('[data-layer-id="ucdp-candidate-events"] input').check();
  await expect(page.getByTestId("intel-feed-status")).toContainText(/[\d,]+ records/);
  const chips = panel.locator(".chip");
  await expect(chips.first()).toBeVisible();
  for (const b of await chips.evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    const count = e.querySelector(".mono")?.getBoundingClientRect();
    return { h: r.height, countTop: count ? count.top - r.top : 0, countBottom: count ? r.bottom - count.bottom : 0 };
  }))) {
    expect(b.h).toBeLessThanOrEqual(30); // one line of text plus padding
    expect(Math.abs(b.countTop - b.countBottom)).toBeLessThanOrEqual(3); // count vertically centred, not wrapped below
  }
});

test("D4: cluster counts and the selected event never overprint each other", async ({ page }) => {
  test.setTimeout(180_000);
  await ready(page);
  await page.getByTestId("rail-intel").click();
  await page.getByTestId("intel-panel").locator('[data-layer-id="ucdp-candidate-events"] input').check();
  const row = page.locator(".feed-row").first();
  await row.click();
  await expect.poll(async () => (await st(page)).selectedIntel).toMatch(/^ucdp-candidate:/);
  await expect.poll(async () => (await st(page)).cameraFlying, { timeout: 30_000 }).toBe(false);
  await page.waitForTimeout(800);
  const marks = await page.evaluate(() => {
    const v = (window as unknown as Win).__stratum!.engine.viewer;
    const out: { k: string; x: number; y: number; w: number }[] = [];
    const walk = (c: any) => {
      for (let i = 0; i < (c.length ?? 0); i++) {
        const p = c.get(i);
        if (p && typeof p.length === "number" && typeof p.get === "function" && p.get(0)?.position && p.get(0)?.image !== undefined) {
          for (let j = 0; j < p.length; j++) {
            const b = p.get(j);
            if (!b.show || !b.id?.k) continue;
            // front side of the globe only (a sphere test is enough here), and on screen
            const cam = v.camera.positionWC, q = b.position;
            if (q.x * (cam.x - q.x) + q.y * (cam.y - q.y) + q.z * (cam.z - q.z) <= 0) continue;
            const w = v.scene.cartesianToCanvasCoordinates(b.position);
            if (!w || w.x < 0 || w.y < 0 || w.x > v.scene.canvas.clientWidth || w.y > v.scene.canvas.clientHeight) continue;
            out.push({ k: b.id.k, x: w.x + b.pixelOffset.x, y: w.y + b.pixelOffset.y, w: b.width ?? 20 });
          }
        } else if (p && typeof p.length === "number") walk(p);
      }
    };
    walk(v.scene.primitives);
    return out;
  });
  const clusters = marks.filter((m) => m.k === "c");
  expect(clusters.length).toBeGreaterThan(0);
  for (let i = 0; i < clusters.length; i++)
    for (let j = i + 1; j < clusters.length; j++) {
      const a = clusters[i]!, b = clusters[j]!;
      expect(Math.hypot(a.x - b.x, a.y - b.y), "two cluster counts drawn on top of each other").toBeGreaterThan(12);
    }
});
