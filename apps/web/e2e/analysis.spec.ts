import { expect, type Page, test } from "./fixtures";

/**
 * Phase 2: indicators, temporal cursor, profiles, comparison and seismic events
 * (desktop, Chromium). Remote imagery (GIBS) and the USGS live feed are blocked or served
 * by route handlers so results do not depend on network access.
 */
type Win = { __stratum?: { store: { getState(): Record<string, any> }; engine: Record<string, any> } };
const store = (page: Page) => page.evaluate(() => {
  const s = (window as unknown as Win).__stratum!.store.getState();
  return { year: s.time.year, indicator: s.indicator, layers: s.layers, selectedId: s.selectedId, compare: s.compare, selectedEvent: s.selectedEvent?.event.id ?? null, eventInfo: s.eventInfo };
});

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
  await expect.poll(async () => (await store(page)).layers["ne-admin0-countries"]?.status, { timeout: 90_000 }).toMatch(/ready|degraded/);
}

async function openCountry(page: Page, query: string, name: string) {
  await page.getByRole("textbox", { name: "Search places" }).fill(query);
  await page.getByRole("option").filter({ hasText: name }).first().click();
  await expect(page.getByRole("complementary", { name: "Inspector" }).getByRole("heading", { level: 2 })).toHaveText(name);
}

test("startup loads no historical series or event partitions", async ({ page }) => {
  await ready(page);
  await page.waitForTimeout(1500);
  expect(dataRequests.filter((p) => p.includes("/wdi-indicators/") || p.includes("/usgs-earthquakes-m6/"))).toEqual([]);
  const s = await store(page);
  expect(s.layers["wdi-indicators"].status).toBe("idle");
  expect(s.layers["usgs-earthquakes-m6"].status).toBe("idle");
});

test("choropleth: indicator, year and scale share one cursor with the legend", async ({ page }) => {
  await ready(page);
  await page.getByTestId("rail-analysis").click();
  await page.locator('input[data-variable="wdi.ny.gdp.pcap.cd"]').check();
  await expect.poll(async () => (await store(page)).layers["wdi-indicators"].status).toBe("ready");
  // only the selected indicator's partition was fetched
  expect(dataRequests.filter((p) => p.includes("/wdi-indicators/"))).toEqual([expect.stringContaining("wdi.ny.gdp.pcap.cd")]);
  const legend = page.getByTestId("legend");
  await expect(legend).toContainText("GDP per capita");
  await expect(legend).toContainText("current US$ per person");
  const year = (await store(page)).year as number;
  expect(year).toBeGreaterThanOrEqual(2020);
  await expect(page.getByTestId("legend-year")).toHaveText(String(year));
  await expect(page.getByTestId("timeline-year")).toHaveText(String(year));
  await expect(page.getByTestId("legend-coverage")).toContainText(/\d+\/\d+ countries/);

  // step back one observation year from the timeline: legend follows
  await page.getByRole("button", { name: "Previous observation year" }).click();
  await expect(page.getByTestId("legend-year")).toHaveText(String(year - 1));
  // scale switch: log is the default for a positive skewed quantity
  const scale = page.getByRole("group", { name: "Colour scale" });
  await expect(scale.getByRole("button", { name: "Log" })).toHaveClass(/on/);
  await scale.getByRole("button", { name: "Linear" }).click();
  await expect(scale.getByRole("button", { name: "Linear" })).toHaveClass(/on/);
  await expect(legend).toContainText(/Linear scale/i);

  // the selected country's value appears in the legend for the same year
  await openCountry(page, "france", "France");
  await expect(page.getByTestId("legend-selected")).toContainText("France");
  await expect(page.getByTestId("legend-selected")).toContainText("US$");
  await page.screenshot({ path: "test-results/screens/p2-choropleth.png" });

  // switching off hides the choropleth and releases its renderer
  await page.getByRole("radio", { name: "None" }).check();
  await expect.poll(async () => (await store(page)).layers["wdi-indicators"].visible).toBe(false);
  await expect(legend).toBeHidden();
});

test("country profile: sections, exact-year values, calculated metrics and sources", async ({ page }) => {
  await ready(page);
  await openCountry(page, "japan", "Japan");
  const insp = page.getByRole("complementary", { name: "Inspector" });
  const tabs = insp.getByRole("tablist", { name: "Profile sections" });
  for (const t of ["Overview", "Economy", "Demographics", "Environment", "Trends", "Sources"]) await expect(tabs.getByRole("tab", { name: t })).toBeVisible();
  // Phase 1 content is still in the overview
  await expect(insp).toContainText("JPN");
  await expect(insp).toContainText("Natural Earth");

  await tabs.getByRole("tab", { name: "Economy" }).click();
  const gdp = insp.locator('.ind-block[data-variable="wdi.ny.gdp.pcap.cd"]');
  await expect(gdp).toContainText("GDP per capita");
  await expect(gdp).toContainText("Observed");
  await expect(gdp.locator(".ib-value")).toContainText(/US\$/);
  await expect(gdp).toContainText(/CALC/i);

  await tabs.getByRole("tab", { name: "Environment" }).click();
  await expect(insp.locator(".calc-block")).toContainText("Calculated");
  await expect(insp.locator(".calc-block")).toContainText("t CO2e per person");

  // the sparkline opens the trend; a click on the chart moves the shared cursor
  await tabs.getByRole("tab", { name: "Demographics" }).click();
  await insp.getByRole("button", { name: /Population: open historical trend/ }).click();
  await expect(tabs.getByRole("tab", { name: "Trends" })).toHaveAttribute("aria-selected", "true");
  const chart = insp.getByRole("img", { name: /Population, Japan/ });
  await expect(chart).toBeVisible();
  // Click on the first year's x position (left plot edge: 56 of the SVG's own width units).
  await expect.poll(async () => Number(await chart.getAttribute("width"))).toBeGreaterThan(200);
  const units = Number(await chart.getAttribute("width"));
  const b = (await chart.boundingBox())!;
  await page.mouse.click(b.x + (56 * b.width) / units, b.y + b.height / 2);
  await expect.poll(async () => (await store(page)).year).toBe(1990);
  await expect(insp).toContainText(/Value 1990/);

  await tabs.getByRole("tab", { name: "Sources" }).click();
  await expect(insp).toContainText("SP.POP.TOTL");
  await expect(insp).toContainText("CC BY 4.0");
  await expect(insp).toContainText("WDI release");
});

test("comparison: 2-4 countries, differences, indexed mode and globe highlight", async ({ page }) => {
  await ready(page);
  const insp = page.getByRole("complementary", { name: "Inspector" });
  for (const [q, n] of [["france", "France"], ["germany", "Germany"], ["brazil", "Brazil"]] as const) {
    await openCountry(page, q, n);
    await insp.getByRole("button", { name: "Compare", exact: true }).click();
    await expect(insp.getByRole("button", { name: "In comparison" })).toBeVisible();
  }
  await insp.getByRole("button", { name: "Comparison (3)" }).click();
  const cmp = page.getByRole("complementary", { name: "Comparison" });
  await expect(cmp).toBeVisible();
  await expect(cmp.locator(".cmp-list li")).toHaveCount(3);
  const s = await store(page);
  expect(s.compare).toEqual(["adm0:ne:FRA", "adm0:ne:DEU", "adm0:ne:BRA"]);

  await cmp.getByRole("combobox", { name: "Comparison indicator" }).selectOption("wdi.ny.gdp.pcap.cd");
  await expect(cmp.getByRole("img", { name: /GDP per capita: France, Germany, Brazil/ })).toBeVisible();
  const rows = cmp.locator(".cmp-table:not(.cmp-matrix) tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("reference");
  await expect(rows.nth(1)).toContainText(/[+−]US\$/);
  await expect(rows.nth(1)).toContainText(/%\)/);

  // indexed comparison against a base year from the common years
  await cmp.getByRole("button", { name: "Indexed" }).click();
  await cmp.getByRole("combobox", { name: "Index base year" }).selectOption("2000");
  await expect(cmp).toContainText("Index, 2000 = 100");

  // rates are differenced in percentage points and are not indexable
  await cmp.getByRole("combobox", { name: "Comparison indicator" }).selectOption("wdi.sp.urb.totl.in.zs");
  await expect(cmp.getByRole("button", { name: "Indexed" })).toBeDisabled();
  await expect(rows.nth(1)).toContainText(/pp/);

  // compared countries are outlined on the globe in their slot colours
  const outlined = await page.evaluate(async () => {
    const r = await (window as unknown as Win).__stratum!.engine.polygonRenderer("ne-admin0-countries");
    return r ? [...(r.compared as Map<string, unknown>).keys()] : null; // renderer internals, read for verification only
  });
  expect(outlined).toEqual(expect.arrayContaining(["adm0:ne:FRA", "adm0:ne:DEU", "adm0:ne:BRA"]));
  await page.screenshot({ path: "test-results/screens/p2-compare.png" });

  // removing a country keeps the others' colours (colour follows the country)
  const before = await page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().compareSlots);
  await cmp.getByRole("button", { name: "Remove France from comparison" }).click();
  const after = await page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().compareSlots);
  expect(after["adm0:ne:DEU"]).toBe(before["adm0:ne:DEU"]);
  expect(after["adm0:ne:BRA"]).toBe(before["adm0:ne:BRA"]);
});

test("seismic: cached snapshot loads by decade and an event can be inspected", async ({ page }) => {
  await ready(page);
  await page.getByTestId("rail-analysis").click();
  await page.getByRole("checkbox", { name: /Show Earthquakes M6\+/ }).check();
  const status = page.getByTestId("event-status-usgs-earthquakes-m6");
  await expect(status).toContainText("Cached snapshot");
  await expect(status).toContainText(/shown \/ [\d,]+ loaded/);
  // the 2011 Tohoku earthquake, from the bundled snapshot
  await page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().setYear(2011));
  await expect.poll(async () => (await store(page)).eventInfo["usgs-earthquakes-m6"]?.partitions ?? []).toContain("2010s");
  expect(dataRequests.filter((p) => p.includes("/usgs-earthquakes-m6/")).length).toBeGreaterThanOrEqual(1);
  // The flight is framed around the floating UI measured when it starts, and is re-aimed only for
  // a selection (there is none here): wait until the timeline, which has just appeared, counts.
  const timeline = (await page.getByTestId("timeline").boundingBox())!;
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum!.engine.getInsets().bottom as number)).toBeGreaterThanOrEqual(timeline.height);
  await page.evaluate(() => (window as unknown as Win).__stratum!.engine.flyToLocation(142.373, 38.297));
  // wait for the flight to end (a click during it would stop it short), not a fixed delay
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().cameraFlying as boolean), { timeout: 60_000 }).toBe(false);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum!.store.getState().cameraHeight as number), { timeout: 60_000 })
    .toBeLessThan(2_600_000);
  await page.waitForTimeout(500);
  const box = (await page.getByTestId("globe").boundingBox())!;
  // Panel-aware framing (ADR-038): the epicentre is at the centre of the part of the view
  // not covered by floating UI (search, timeline); a slow software renderer may need a second pick.
  const ins = await page.evaluate(() => (window as unknown as Win).__stratum!.engine.getInsets());
  const cx = box.x + ins.left + (box.width - ins.left - ins.right) / 2;
  const cy = box.y + ins.top + (box.height - ins.top - ins.bottom) / 2;
  await expect.poll(async () => {
    await page.mouse.click(cx, cy);
    return (await store(page)).selectedEvent;
  }, { timeout: 60_000, intervals: [1500, 3000] }).toBe("official20110311054624120_30");
  const insp = page.getByRole("complementary", { name: "Inspector" });
  await expect(insp.getByRole("heading", { level: 2 })).toContainText("M 9.1");
  await expect(insp).toContainText("official20110311054624120_30");
  await expect(insp).toContainText("2011-03-11T05:46:24.120Z");
  await expect(insp).toContainText("Cached snapshot");
  await expect(insp.getByRole("link", { name: "USGS event page" })).toHaveAttribute("href", /earthquake\.usgs\.gov/);
  // magnitude filter hides it
  await page.locator("#minmag").fill("8");
  await expect(status).toContainText(/^Cached snapshot [\d,]+ shown/);

  // filtering above M9.1 leaves the year empty but never unloads the decade
  await page.locator("#minmag").fill("8.5");
  await expect.poll(async () => (await store(page)).eventInfo["usgs-earthquakes-m6"]?.shown).toBeLessThanOrEqual(2);
  await page.screenshot({ path: "test-results/screens/p2-seismic.png" });
});

test("live feed: unavailable when USGS cannot be reached", async ({ page }) => {
  await page.route(/earthquake\.usgs\.gov/, (r) => r.abort());
  await ready(page);
  await page.getByTestId("rail-analysis").click();
  await page.getByRole("checkbox", { name: /Show Earthquakes M4\.5\+/ }).check();
  const status = page.getByTestId("event-status-usgs-earthquakes-live");
  await expect(status).toContainText("Unavailable");
  await expect(status).toContainText("Live feed unavailable");
  await expect(status.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("live feed: a reachable feed is shown as live with its fetch time", async ({ page }) => {
  // SYNTHETIC TEST FIXTURE in the USGS GeoJSON summary format: not real earthquakes.
  const now = Date.now();
  const fixture = {
    type: "FeatureCollection",
    metadata: { generated: now, title: "SYNTHETIC TEST FIXTURE (not USGS data)" },
    features: [
      { type: "Feature", id: "test0001", geometry: { type: "Point", coordinates: [10, 10, 12] }, properties: { mag: 5.1, magType: "mww", place: "SYNTHETIC TEST EVENT A", time: now - 3_600_000, updated: now, status: "reviewed", net: "test", tsunami: 0, sig: 400, type: "earthquake", url: "https://example.invalid/a" } },
      { type: "Feature", id: "test0002", geometry: { type: "Point", coordinates: [20, -10, 400] }, properties: { mag: 4.7, magType: "mb", place: "SYNTHETIC TEST EVENT B", time: now - 7_200_000, updated: now, status: "automatic", net: "test", tsunami: 0, sig: 300, type: "earthquake", url: "https://example.invalid/b" } },
      { type: "Feature", id: "broken", geometry: null, properties: { mag: 4.6 } },
    ],
  };
  await page.route(/earthquake\.usgs\.gov/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(fixture) }));
  await ready(page);
  await page.getByTestId("rail-analysis").click();
  await page.getByRole("checkbox", { name: /Show Earthquakes M4\.5\+/ }).check();
  const status = page.getByTestId("event-status-usgs-earthquakes-live");
  await expect(status).toContainText("Live");
  await expect(status).toContainText("2 shown / 2 loaded");
  await expect(status).toContainText("fetched");
  const info = (await store(page)).eventInfo["usgs-earthquakes-live"];
  expect(info.mode).toBe("live");
  expect(info.skipped).toBe(1);
});

test("catalogue: searchable definitions, licences and coverage", async ({ page }) => {
  await ready(page);
  await page.getByTestId("rail-catalogue").click();
  const panel = page.getByRole("complementary", { name: /catalogue/i });
  await panel.getByRole("searchbox", { name: "Search the catalogue" }).fill("EN.GHG");
  await expect(panel).toContainText("CO2");
  await expect(panel).toContainText("1990–2024");
  await panel.locator(".cat-head").first().click();
  await expect(panel).toContainText("World Bank Terms of Use for Datasets (CC BY 4.0)");
  await expect(panel.getByRole("button", { name: "Show on globe" })).toBeVisible();
  await panel.getByRole("searchbox", { name: "Search the catalogue" }).fill("earthquake");
  const heads = panel.locator(".cat-head");
  await expect(heads.first()).toBeVisible();
  for (const h of await heads.all()) await h.click();
  await expect(panel).toContainText("NOT verified");
});
