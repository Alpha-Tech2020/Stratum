import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "./fixtures";

/**
 * Founder acceptance item for PR #7: a country is framed when selected and the planetary
 * view returns when it is deselected. Extents come from the data file, read here, so the
 * check does not rely on the app's own lookup. Every geometric value is read in one
 * evaluation, from the camera itself (ADR-041).
 */
type Win = { __stratum?: { store: { getState(): Record<string, any> }; engine: any } };
type Box = [number, number, number, number];
const HOME = { lon: 12, lat: 22, height: 12_400_000 }; // globe/camera.ts
const ENTITIES: { id: string; bbox?: Box; focus_bbox?: Box; label_point?: [number, number] }[] =
  JSON.parse(readFileSync(join(import.meta.dirname, "../../../data/processed/ne-admin0-countries/entities.json"), "utf8")).entities;
const box = (iso: string) => { const e = ENTITIES.find((x) => x.id === `adm0:ne:${iso}`)!; return (e.focus_bbox ?? e.bbox)!; };

async function ready(page: Page) {
  await page.route(/gibs\.earthdata\.nasa\.gov/, (r) => r.abort());
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum?.store.getState().layers["ne-admin0-countries"]?.status), { timeout: 90_000 }).toMatch(/ready|degraded/);
}

/** Camera and what lies at the middle and edges of the visible area (canvas minus panels). */
const view = (page: Page) => page.evaluate(() => {
  const { engine, store } = (window as unknown as Win).__stratum!;
  const v = engine.viewer, cam = v.camera, ell = v.scene.globe.ellipsoid, c = v.scene.canvas as HTMLCanvasElement;
  const ins = engine.getInsets();
  const deg = 180 / Math.PI;
  const at = (x: number, y: number) => {
    const p = cam.pickEllipsoid({ x, y }, ell);
    if (!p) return null;
    const g = ell.cartesianToCartographic(p);
    return { lon: g.longitude * deg, lat: g.latitude * deg };
  };
  const [l, r, t, b] = [ins.left, c.clientWidth - ins.right, ins.top, c.clientHeight - ins.bottom];
  const [cx, cy] = [(l + r) / 2, (t + b) / 2];
  const s = store.getState();
  return {
    insets: ins, height: cam.positionCartographic.height, heading: cam.heading * deg, pitch: cam.pitch * deg,
    centre: at(cx, cy), left: at(l + 2, cy), right: at(r - 2, cy), top: at(cx, t + 2), bottom: at(cx, b - 2),
    flying: s.cameraFlying as boolean, selectedId: s.selectedId as string | null,
    key: [cam.position.x, cam.position.y, cam.position.z].map((n: number) => Math.round(n)).join(","),
  };
});

/** Wait until no flight is under way and the camera has stopped (reframes after a panel opens included). */
async function settle(page: Page) {
  let last = "";
  await expect.poll(async () => {
    const v = await view(page);
    const same = !v.flying && v.key === last;
    last = v.key;
    return same;
  }, { timeout: 60_000, intervals: [300] }).toBe(true);
  return view(page);
}

const inside = (p: { lon: number; lat: number } | null, [w, s, e, n]: Box) => !!p && p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n;

/** The whole country is in the visible area, and it fills a good part of it. */
function expectFramed(v: Awaited<ReturnType<typeof view>>, b: Box) {
  const [w, s, e, n] = b;
  expect(inside(v.centre, b), `centre ${JSON.stringify(v.centre)} in ${b}`).toBe(true);
  expect(v.left!.lon).toBeLessThanOrEqual(w);
  expect(v.right!.lon).toBeGreaterThanOrEqual(e);
  expect(v.top!.lat).toBeGreaterThanOrEqual(n);
  expect(v.bottom!.lat).toBeLessThanOrEqual(s);
  const fill = Math.max((e - w) / (v.right!.lon - v.left!.lon), (n - s) / (v.top!.lat - v.bottom!.lat));
  expect(fill).toBeGreaterThan(0.35);
}

test("search frames a country beside open panels; closing it returns to the planetary view and keeps the work", async ({ page }) => {
  await ready(page);
  await page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    s.setLeftPanel("layers");
    s.setIndicator("wdi.sp.pop.totl");
  });
  const keep = () => page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    return { indicator: s.indicator, year: s.time.year, leftPanel: s.leftPanel, visible: Object.entries(s.layers).filter(([, l]: any) => l.visible).map(([k]) => k).sort() };
  });
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().layers["wdi-indicators"]?.status))).toBe("ready");
  const before = await keep();

  await page.getByLabel("Search places").fill("Germany");
  await page.getByRole("listbox", { name: "Search results" }).getByText("Germany", { exact: true }).first().click();
  const v = await settle(page);
  expect(v.selectedId).toBe("adm0:ne:DEU");
  expect(v.insets.left).toBeGreaterThan(200); // rail and layers panel
  expect(v.insets.right).toBeGreaterThan(200); // inspector
  expect(Math.abs(v.heading % 360)).toBeLessThan(1);
  expectFramed(v, box("DEU"));

  await page.getByRole("button", { name: "Close inspector" }).click();
  const h = await settle(page);
  expect(h.selectedId).toBeNull();
  expect(Math.abs(h.height - HOME.height) / HOME.height).toBeLessThan(0.02);
  expect(Math.min(h.heading % 360, 360 - (h.heading % 360))).toBeLessThan(1);
  expect(Math.abs(h.pitch + 90)).toBeLessThan(1);
  expect(Math.abs(h.centre!.lon - HOME.lon)).toBeLessThan(2);
  expect(Math.abs(h.centre!.lat - HOME.lat)).toBeLessThan(2);
  expect(await keep()).toEqual(before);
});

test("another country directly, rapid changes end on the last, hover never moves the camera, manual navigation stays free", async ({ page }) => {
  await ready(page);
  const select = (id: string) => page.evaluate((x) => (window as unknown as Win).__stratum!.store.getState().setSelected(x), id);
  await select("adm0:ne:DEU");
  await settle(page);
  // record every rendered camera height during the next flight, inside the page
  await page.evaluate(() => {
    const w = window as unknown as Win & { __heights: number[] };
    const v = w.__stratum!.engine.viewer;
    w.__heights = [];
    v.scene.postRender.addEventListener(() => w.__heights.push(v.camera.positionCartographic.height));
  });
  await select("adm0:ne:POL");
  expectFramed(await settle(page), box("POL"));
  const peak = await page.evaluate(() => Math.max(...(window as unknown as { __heights: number[] }).__heights));
  expect(peak).toBeLessThan(HOME.height / 2); // straight across, not out to the planetary view

  await page.evaluate(async () => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    for (const id of ["adm0:ne:FRA", "adm0:ne:ITA", "adm0:ne:JPN", "adm0:ne:ESP"]) { s.setSelected(id); await frame(); }
  });
  const last = await settle(page);
  expect(last.selectedId).toBe("adm0:ne:ESP");
  expectFramed(last, box("ESP"));

  const canvas = (await page.locator(".cesium-widget canvas").boundingBox())!;
  const x = canvas.x + (last.insets.left + canvas.width - last.insets.right) / 2;
  const y = canvas.y + (last.insets.top + canvas.height - last.insets.bottom) / 2;
  await page.mouse.move(x - 30, y);
  await page.mouse.move(x, y, { steps: 4 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().hoveredId)).toBe("adm0:ne:ESP");
  expect((await view(page)).key).toBe(last.key);

  await page.mouse.wheel(0, -600);
  const moved = await settle(page);
  expect(moved.height).toBeLessThan(last.height * 0.9);
  expect(moved.selectedId).toBe("adm0:ne:ESP");
});

test("reduced motion: framing is immediate; small and large countries are framed to their extent", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ready(page);
  const now = (id: string) => page.evaluate((x) => {
    (window as unknown as Win).__stratum!.store.getState().setSelected(x);
    return (window as unknown as Win).__stratum!.store.getState().cameraFlying as boolean;
  }, id);
  expect(await now("adm0:ne:JPN")).toBe(false);
  expectFramed(await settle(page), box("JPN"));

  // a city-state is shown with its surroundings, not from a few kilometres up
  await now("adm0:ne:SGP");
  const sg = await settle(page);
  expect(inside(sg.centre, [103.3, 0.9, 104.4, 1.8])).toBe(true);
  expect(sg.height).toBeGreaterThan(150_000);
  expect(sg.height).toBeLessThan(1_500_000);

  // Russia: the focus extent, which spans most of the visible globe
  await now("adm0:ne:RUS");
  const ru = await settle(page);
  expect(inside(ru.centre, box("RUS"))).toBe(true);
  expect(ru.height).toBeGreaterThan(5_000_000);

  await now("adm0:ne:FRA"); // overseas departments are left out of the focus extent
  expectFramed(await settle(page), box("FRA"));
  expect(box("FRA")[0]).toBeGreaterThan(-10);
});
