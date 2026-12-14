import { expect, type Page, test } from "./fixtures";

/**
 * Phase 3: event datasets, event window, feed, inspector, globe layer, country
 * geopolitics, infrastructure and the investigation workspace (desktop, Chromium).
 * Remote imagery is blocked so results do not depend on network access.
 */
type Win = {
  __stratum?: {
    store: { getState(): Record<string, any> };
    engine: Record<string, any>;
    intel: { held(id: string): string[]; events(id: string): any[] };
  };
};
const S = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Win).__stratum!.store.getState();
    return {
      window: s.intelTime.window, followLatest: s.intelTime.followLatest, filter: s.intelFilter, layers: s.layers,
      selectedIntel: s.selectedIntel?.event.id ?? null, selectedId: s.selectedId, leftPanel: s.leftPanel, compare: s.compare,
    };
  });
const summary = (page: Page, id: string) => page.evaluate((id) => (window as unknown as Win).__stratum!.engine.intelSummary(id), id);
const held = (page: Page, id: string) => page.evaluate((id) => (window as unknown as Win).__stratum!.intel.held(id), id);

/**
 * One dataset's records as the feed counts them, as the globe draws them, and as counted here
 * from the loaded partitions, all read in the same instant. `text` is the text filter in force.
 */
const counts = (page: Page, id: string, text = "") =>
  page.evaluate(({ id, text }) => {
    const h = (window as unknown as Win).__stratum!;
    const status = document.querySelector('[data-testid="intel-feed-status"]')!;
    const n = (s: string | null | undefined) => Number((s ?? "").replace(/,/g, ""));
    const { from, to } = h.store.getState().intelTime.window;
    const inWindow = h.intel.events(id).filter((e) => {
      // UCDP dates are days or day ranges; the window is half-open [from, to)
      const start = e.occurred.instant ?? e.occurred.start, end = e.occurred.instant ?? e.occurred.end;
      return start.slice(0, 10) < to && end.slice(0, 10) >= from;
    });
    const hay = (e: any) => `${e.title} ${e.summary ?? ""} ${e.location.name ?? ""} ${e.id} ${e.source_classification.label ?? ""}`.toLowerCase();
    return {
      loading: h.store.getState().layers[id].status === "loading" || status.textContent!.includes("loading"),
      feed: n(status.querySelector(".mono")!.textContent),
      globe: h.engine.intelSummary(id)?.records as number | undefined,
      expected: inWindow.filter((e) => hay(e).includes(text.toLowerCase())).length,
    };
  }, { id, text });

/** Wait until the window has loaded and feed and globe both show exactly the applicable records; returns how many. */
async function settledCount(page: Page, id: string, text = ""): Promise<number> {
  let c = await counts(page, id, text);
  await expect
    .poll(async () => {
      c = await counts(page, id, text);
      return { loading: c.loading, feed: c.feed === c.expected, globe: c.globe === c.expected, detail: c };
    })
    .toMatchObject({ loading: false, feed: true, globe: true });
  return c.expected;
}

const dataRequests: string[] = [];

async function ready(page: Page) {
  dataRequests.length = 0;
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/data/")) dataRequests.push(u.pathname);
  });
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  await page.route(/gibs\.earthdata\.nasa\.gov/, (r) => r.abort());
  await page.goto("/");
  await expect(page.locator(".cesium-widget canvas")).toBeVisible();
  await expect.poll(async () => (await S(page)).layers["ne-admin0-countries"]?.status, { timeout: 90_000 }).toMatch(/ready|degraded/);
}

const intelData = (p: string) => /\/(gdelt-events-7d|ucdp-ged-events|ucdp-candidate-events|ucdp-ged-counts|unga-vote-agreement|wikidata-igo-membership|stratum-entity-registry|ne-ports)\//.test(p);

test("startup loads no intelligence, registry or relationship data", async ({ page }) => {
  await ready(page);
  await page.waitForTimeout(1500);
  expect(dataRequests.filter(intelData)).toEqual([]);
});

test("intelligence: latest window, lazy partitions, feed, filters and inspector", async ({ page }) => {
  test.setTimeout(180_000);
  await ready(page);
  await page.getByTestId("rail-intel").click();
  const panel = page.getByTestId("intel-panel");
  await panel.locator('[data-layer-id="ucdp-candidate-events"] input').check();
  // latest mode: the most recent month of the dataset, and only its partition is fetched
  await expect(page.getByTestId("intel-window-label")).toHaveText("Oct 2026");
  await expect.poll(async () => (await S(page)).layers["ucdp-candidate-events"].status).toBe("ready");
  expect(dataRequests.filter((p) => p.includes("/ucdp-candidate-events/"))).toEqual([expect.stringContaining("2026-10")]);
  // the feed lists and the globe draws (points, rings, cluster members, country-level) the same records
  const total = await settledCount(page, "ucdp-candidate-events");
  expect(total).toBeGreaterThan(100);
  // feed is virtualised: far fewer rows in the DOM than records
  expect(await page.locator(".feed-row").count()).toBeLessThan(60);

  // step back one month: the earlier partition loads, latest mode is off
  await page.getByRole("button", { name: "Previous window" }).click();
  await expect(page.getByTestId("intel-window-label")).toHaveText("Sep 2026");
  expect((await S(page)).followLatest).toBe(false);
  await expect.poll(() => held(page, "ucdp-candidate-events")).toContain("2026-09");

  // text filter narrows the feed and the globe together
  await page.getByRole("searchbox", { name: "Search events" }).fill("Ukraine");
  const filtered = await settledCount(page, "ucdp-candidate-events", "Ukraine");
  expect(filtered).toBeGreaterThan(0);
  expect(filtered).toBeLessThan(await page.evaluate(() => (window as unknown as Win).__stratum!.intel.events("ucdp-candidate-events").length));

  // a row opens the inspector with evidence, precision and sources
  await page.locator(".feed-row").first().click();
  const insp = page.getByTestId("intel-inspector");
  await expect(insp).toBeVisible();
  await expect(insp).toContainText("Preliminary");
  await expect(insp).toContainText("Precision");
  await expect(insp).toContainText("Sources");
  await expect(insp).toContainText("Limitations");
  expect((await S(page)).selectedIntel).toMatch(/^ucdp-candidate:/);
  // related records share a provider grouping and are labelled as not duplicates
  await expect(insp.getByTestId("intel-related")).toContainText("not duplicates");

  // clear filters; back to latest
  await panel.getByRole("button", { name: "Clear all" }).click();
  await page.getByRole("button", { name: "Latest", exact: true }).click(); // the timeline holds the window controls on wide layouts
  await expect(page.getByTestId("intel-window-label")).toHaveText("Oct 2026");
});

test("intelligence: feed and globe show the same records while partitions are still arriving", async ({ page }) => {
  // Regression (Phase 3.1A). One partition of the year is held back until the test lets it go,
  // so the half-loaded state does not depend on the speed of the machine.
  const id = "ucdp-candidate-events";
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\/ucdp-candidate-events\/2026-03/, async (r) => {
    await held;
    await r.continue();
  });
  // This test is about records, not pixels: draw as little as the app allows.
  await page.addInitScript(() => localStorage.setItem("stratum.display.v1", JSON.stringify({ quality: "performance" })));
  await ready(page);
  expect(await page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().quality)).toBe("performance");
  await page.getByTestId("rail-intel").click();
  await page.getByTestId("intel-panel").locator(`[data-layer-id="${id}"] input`).check();
  const latest = await settledCount(page, id);
  await page.getByRole("button", { name: "Year", exact: true }).click();
  // nine of the ten partitions have arrived
  await expect.poll(() => page.evaluate((id) => new Set((window as unknown as Win).__stratum!.intel.events(id).map((e) => e.occurred.instant ?? e.occurred.start).map((d: string) => d.slice(0, 7))).size, id)).toBeGreaterThanOrEqual(9);
  const agree = async () => {
    const c = await counts(page, id);
    return { loading: c.loading, feed: c.feed === c.expected, globe: c.globe === c.expected, detail: c };
  };
  await expect.poll(agree).toMatchObject({ loading: true, feed: true, globe: true });
  const partial = (await counts(page, id)).expected;
  expect(partial).toBeGreaterThan(latest);
  // a camera move redraws the globe: it must not show records the feed does not list
  const height = () => page.evaluate(() => (window as unknown as Win).__stratum!.engine.viewer.camera.positionCartographic.height as number);
  const before = await height();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(height).toBeLessThan(before * 0.9);
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().cameraFlying))).toBe(false);
  expect(await agree()).toMatchObject({ loading: true, feed: true, globe: true });
  release();
  expect(await settledCount(page, id)).toBeGreaterThan(partial);
});

test("intelligence: country-level reports are counted per country, never drawn as points", async ({ page }) => {
  await ready(page);
  await page.getByTestId("rail-intel").click();
  await page.getByTestId("intel-panel").locator('[data-layer-id="gdelt-events-7d"] input').check();
  await expect.poll(async () => (await S(page)).layers["gdelt-events-7d"].status).toBe("ready");
  // GDELT covers 7 days: the latest month window holds all of them
  await expect(page.getByTestId("intel-window-label")).toHaveText("Dec 2026");
  const counted = await page.evaluate(() => {
    const ev = (window as unknown as Win).__stratum!.intel.events("gdelt-events-7d");
    const country = ev.filter((e) => e.location.precision === "country");
    return {
      all: ev.length,
      country: country.filter((e) => e.location.country_id).length,
      // no point and no country to place them on (e.g. oceans, no location extracted)
      unplaced: ev.filter((e) => (e.location.precision === "country" && !e.location.country_id) || (e.location.precision !== "country" && !e.location.point)).length,
    };
  });
  expect(counted.country).toBeGreaterThan(0);
  const s = (await summary(page, "gdelt-events-7d"))!;
  expect(s.records).toBe(counted.all);
  expect(s.countryRecords).toBe(counted.country);
  // unplaceable records are not hidden silently: counted and reported on the layer
  expect(s.unplaced).toBe(counted.unplaced);
  if (counted.unplaced) expect((await S(page)).layers["gdelt-events-7d"].message).toMatch(/listed in the feed only/);
  // located records are points, rings or cluster members; country-level ones are none of these
  expect(s.points + s.rings).toBeLessThanOrEqual(counted.all - counted.country);

  // evidence and category facets: reported only, counts shown
  const filters = page.getByTestId("intel-filters");
  await expect(filters).toContainText("Reported");
  await filters.locator('[data-category="protest"]').click();
  await expect.poll(async () => (await S(page)).filter.categories).toEqual(["protest"]);
  await expect.poll(async () => (await summary(page, "gdelt-events-7d"))?.records).toBeLessThan(counted.all);

  // hiding the dataset releases its partitions
  await page.getByTestId("intel-panel").locator('[data-layer-id="gdelt-events-7d"] input').uncheck();
  await expect.poll(() => held(page, "gdelt-events-7d")).toEqual([]);
});

test("country geopolitics: counts, memberships, voting with definitions, ports and coverage", async ({ page }) => {
  test.setTimeout(180_000);
  await ready(page);
  await page.getByRole("textbox", { name: "Search places" }).fill("ukraine");
  await page.getByRole("option").filter({ hasText: "Ukraine" }).first().click();
  const insp = page.getByRole("complementary", { name: "Inspector" });
  await insp.getByRole("tab", { name: "Geopolitics" }).click();
  const tab = insp.getByTestId("geopolitics-tab");
  await expect(tab.getByTestId("geo-counts")).toContainText("2025");
  await expect(tab.getByTestId("geo-counts")).toContainText("not a measure of conflict intensity");
  await expect(tab.getByTestId("geo-memberships")).toContainText("United Nations");
  await expect(tab.getByTestId("geo-voting")).toContainText("Voting similarity is not an alliance");
  await expect(tab.getByTestId("geo-voting").getByRole("combobox", { name: "UNGA session" })).toHaveValue("79");
  await expect(tab.getByTestId("geo-infrastructure")).toContainText("No capacity or traffic data");
  await expect(tab.getByTestId("geo-coverage")).toContainText("sessions");
  // no derived scores anywhere in the tab
  await expect(tab).not.toContainText(/risk score|stability score|confidence/i);

  // a port opens the infrastructure inspector (layer switched on, asset selected)
  await tab.getByTestId("geo-infrastructure").locator(".chip").first().click();
  await expect(page.getByTestId("infra-inspector")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("infra-inspector")).toContainText("does not rank them");
  expect((await S(page)).layers["ne-ports"].visible).toBe(true);
  // once loaded, ports are searchable, labelled as ports, and the search flies to them
  const portName = (await page.getByTestId("infra-inspector").getByRole("heading", { level: 2 }).textContent())!;
  await page.evaluate(() => (window as unknown as Win).__stratum!.engine.home());
  await page.getByRole("textbox", { name: "Search places" }).fill(portName);
  const hit = page.getByRole("option").filter({ hasText: "Port" }).first();
  await expect(hit).toBeVisible();
  await hit.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().cameraHeight as number), { timeout: 60_000 })
    .toBeLessThan(5_000_000);
  // and back to the country
  await page.getByTestId("infra-inspector").getByRole("button", { name: "Country profile" }).click();
  await expect(insp.getByRole("heading", { level: 2 })).toHaveText("Ukraine");

  // event <-> profile: "Show recent events" opens the feed filtered to the country
  await insp.getByRole("tab", { name: "Geopolitics" }).click();
  await insp.getByRole("button", { name: /Show recent events for Ukraine/ }).click();
  await expect.poll(async () => (await S(page)).filter.countries).toEqual(["adm0:ne:UKR"]);
  expect((await S(page)).leftPanel).toBe("intel");
});

test("chokepoints: estimated transit volumes with period and no country", async ({ page }) => {
  await ready(page);
  await page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().setLayer("eia-oil-chokepoints", { visible: true }));
  await expect.poll(async () => (await S(page)).layers["eia-oil-chokepoints"].status).toBe("ready");
  await page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().setSelected("infrastructure:eia:strait-of-hormuz"));
  const insp = page.getByTestId("infra-inspector");
  await expect(insp).toContainText("Strait of Hormuz");
  await expect(insp).toContainText("Shared waterway");
  await expect(insp.getByTestId("infra-observations")).toContainText("million barrels per day");
  await expect(insp.getByTestId("infra-observations")).toContainText("Estimate");
});

test("investigate: multi-country counts over time, dataset coverage and indicator context", async ({ page }) => {
  test.setTimeout(180_000);
  await ready(page);
  await page.getByTestId("rail-investigate").click();
  const panel = page.getByTestId("investigate-panel");
  await expect(panel).toContainText("Add one or more countries");
  const add = panel.getByRole("combobox", { name: "Add country" });
  await add.selectOption({ label: "Ukraine" });
  await add.selectOption({ label: "Syria" });
  await expect.poll(async () => (await S(page)).compare).toEqual(["adm0:ne:UKR", "adm0:ne:SYR"]);
  const counts = panel.getByTestId("investigate-counts");
  await expect(counts.getByRole("img", { name: "UCDP GED event records per year" })).toBeVisible();
  await counts.getByText("Table").click();
  await expect(counts.locator("table thead")).toContainText("Ukraine");
  await expect(counts.locator("table tbody tr").first()).toContainText("2025");
  await expect(panel.getByTestId("investigate-window")).toContainText("not comparable");
  const ctx = panel.getByTestId("investigate-context");
  await expect(ctx).toContainText("Context, not causation");
  await expect(ctx.getByRole("img")).toBeVisible();
  await expect(ctx).toContainText("Unit:");
});
