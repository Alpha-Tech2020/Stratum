import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "./fixtures";

/**
 * Phase 4: rankings, regions, map classes and the research workspace (desktop, Chromium).
 * Expected numbers are recomputed here from the bundled data files with separate code, so a
 * mistake in the app's statistics or joins cannot agree with itself.
 */
type Win = { __stratum?: { store: { getState(): Record<string, any> } } };
const state = (page: Page) => page.evaluate(() => {
  const s = (window as unknown as Win).__stratum!.store.getState();
  return { year: s.time.year as number, indicator: s.indicator as string, classification: s.classification, studyArea: s.studyArea as string[] | null, layer: s.layers["wdi-indicators"], selectedId: s.selectedId as string | null };
});
const DATA = join(import.meta.dirname, "../../../data/processed");
const series = (id: string): { times: string[]; values: Record<string, (number | null)[]> } => JSON.parse(readFileSync(join(DATA, "wdi-indicators", `${id}.json`), "utf8"));

async function ready(page: Page) {
  await page.route(/gibs\.earthdata\.nasa\.gov/, (r) => r.abort());
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__stratum?.store.getState().layers["ne-admin0-countries"]?.status), { timeout: 90_000 }).toMatch(/ready|degraded/);
}

function pngSize(b: Buffer) {
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

test("investigation from question to report: development and emissions", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(new URL(r.url()).pathname));
  await ready(page);
  expect(requests.filter((p) => p.includes("ResearchPanel") || p.includes("/wdi-indicators/"))).toEqual([]); // nothing of it at startup
  await page.getByTestId("rail-research").click();
  const panel = page.getByTestId("research-panel");
  await expect(panel.locator('[data-template="uk-regions"]')).toContainText("Unavailable");
  await expect(panel.locator('[data-template="uk-regions"]').getByRole("button")).toHaveCount(0);
  await panel.locator('[data-template="development-emissions"]').getByRole("button", { name: "Start" }).click();
  await expect(panel.getByLabel("Research question")).toHaveValue(/per-capita carbon emissions/);
  await panel.getByLabel("Hypothesis").fill("SYNTHETIC TEST TEXT");

  await panel.getByRole("button", { name: "Analysis", exact: true }).click();
  const stats = panel.getByTestId("statistics");
  await expect(stats).toContainText("Pearson");
  const year = Number(await stats.locator("tr", { hasText: "Observation year" }).locator("td").textContent());
  // independent recomputation: Pearson's r on log10 values of the same year
  const x = series("wdi.ny.gdp.pcap.pp.kd");
  const y = series("wdi.en.ghg.co2.pc.ce.ar5");
  const i = x.times.indexOf(String(year));
  const pairs = Object.keys(x.values).flatMap((id) => {
    const a = x.values[id]![i];
    const b = y.values[id]?.[y.times.indexOf(String(year))];
    return a && b && a > 0 && b > 0 ? [[Math.log10(a), Math.log10(b)] as const] : [];
  });
  const n = pairs.length;
  const s = (f: (p: readonly [number, number]) => number) => pairs.reduce((t, p) => t + f(p), 0);
  const r = (n * s((p) => p[0] * p[1]) - s((p) => p[0]) * s((p) => p[1])) /
    Math.sqrt((n * s((p) => p[0] ** 2) - s((p) => p[0]) ** 2) * (n * s((p) => p[1] ** 2) - s((p) => p[1]) ** 2));
  await expect(stats).toContainText(`n = ${n} of 242`);
  await expect(stats).toContainText(`${r.toFixed(3)} (p < 0.001)`);
  await expect(panel).toContainText("Correlation is not causation");
  await expect(panel.locator(".scatter circle.dot")).toHaveCount(n);
  await page.screenshot({ path: "test-results/screens/p4-research-analysis.png" });

  await panel.getByRole("button", { name: "Record result" }).click();
  await panel.getByRole("button", { name: "Map y" }).click();
  await expect.poll(async () => (await state(page)).layer.status).toBe("ready");
  expect(await state(page)).toMatchObject({ year, indicator: "wdi.en.ghg.co2.pc.ce.ar5" });
  await page.getByRole("combobox", { name: "Map classes" }).selectOption("quantile");

  await panel.getByRole("button", { name: "Maps", exact: true }).click();
  await panel.getByRole("button", { name: "Save the current map" }).click();
  await panel.getByLabel("Map annotation").fill("Synthetic annotation");
  // change the globe, then export the saved map: it must come back first
  await page.getByRole("combobox", { name: "Map classes" }).selectOption("continuous");
  const [png] = await Promise.all([page.waitForEvent("download"), panel.getByRole("button", { name: "Export PNG" }).click()]);
  expect((await state(page)).classification).toEqual({ method: "quantile", classes: 5 });
  const bytes = readFileSync(await png.path());
  const size = pngSize(bytes);
  expect(size.w).toBe(1600);
  expect(size.h).toBeGreaterThan(900); // header and legend are outside the picture
  await png.saveAs("test-results/screens/p4-export.png");

  await panel.getByRole("button", { name: "Write-up" }).click();
  await panel.getByLabel("Conclusion").fill("SYNTHETIC CONCLUSION");
  // the work survives a reload
  await page.reload();
  await page.getByTestId("rail-research").click();
  await panel.getByRole("button", { name: /Development and emissions/ }).first().click();
  await panel.getByRole("button", { name: "Write-up" }).click();
  await expect(panel.getByLabel("Conclusion")).toHaveValue("SYNTHETIC CONCLUSION");
  const [md] = await Promise.all([page.waitForEvent("download"), panel.getByRole("button", { name: /Download report/ }).click()]);
  const report = readFileSync(await md.path(), "utf8");
  for (const t of ["SYNTHETIC TEST TEXT", "SYNTHETIC CONCLUSION", r.toFixed(3), "EN.GHG.CO2.PC.CE.AR5", "WDI release", "CC BY 4.0", "Natural Earth"]) expect(report).toContain(t);
});

test("change over time: shares use the observed total of each year", async ({ page }) => {
  await ready(page);
  await page.getByTestId("rail-research").click();
  const panel = page.getByTestId("research-panel");
  await panel.locator('[data-template="economic-power"]').getByRole("button", { name: "Start" }).click();
  await panel.getByRole("button", { name: "Analysis", exact: true }).click();
  const china = panel.getByTestId("change-table").locator("tr", { hasText: "China" });
  const gdp = series("wdi.ny.gdp.mktp.cd");
  const share = (yr: string) => {
    const k = gdp.times.indexOf(yr);
    return ((gdp.values["adm0:ne:CHN"]![k]! / Object.values(gdp.values).reduce((t, v) => t + (v[k] ?? 0), 0)) * 100).toFixed(1);
  };
  await expect(china).toContainText(`${share("1990")}% → ${share("2024")}%`);
  await page.screenshot({ path: "test-results/screens/p4-research-change.png" });
});

test("rankings, regions and custom classes follow the indicator and year", async ({ page }) => {
  await ready(page);
  await page.getByTestId("rail-analysis").click();
  const left = page.getByRole("complementary", { name: "Analysis" });
  await left.getByRole("button", { name: "Rankings" }).click();
  await expect(left).toContainText("Choose an indicator first");
  await left.getByRole("button", { name: "Indicators" }).click();
  await page.locator('input[data-variable="wdi.sp.pop.totl"]').check();
  await expect.poll(async () => (await state(page)).layer.status).toBe("ready");
  await left.getByRole("button", { name: "Rankings" }).click();
  const year = (await state(page)).year;
  const pop = series("wdi.sp.pop.totl");
  const k = pop.times.indexOf(String(year));
  const top = Object.entries(pop.values).sort(([, a], [, b]) => (b[k] ?? -1) - (a[k] ?? -1))[0]![0];
  await left.getByTestId("rankings").locator("tbody .link-btn").first().click();
  await expect.poll(async () => (await state(page)).selectedId).toBe(top);

  await left.getByRole("button", { name: "Regions" }).click();
  const asia = left.getByTestId("regions").locator("tr", { hasText: "South Asia" });
  await asia.getByRole("button").click();
  expect((await state(page)).studyArea).toHaveLength(9);
  const legend = page.getByTestId("legend");
  await expect(legend).toContainText("Study area: 9 countries");

  await legend.getByRole("combobox", { name: "Map classes" }).selectOption("custom");
  await legend.getByRole("textbox", { name: "Class limits" }).fill("1000000, x");
  await legend.getByRole("button", { name: "Apply" }).click();
  await expect(legend.getByRole("alert")).toContainText("“x” is not a number");
  await legend.getByRole("textbox", { name: "Class limits" }).fill("1000000 50000000");
  await legend.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByTestId("legend-classes").locator("li")).toHaveCount(3);
  await page.screenshot({ path: "test-results/screens/p4-classes.png" });
  await legend.getByRole("button", { name: "Show all" }).click();
  expect((await state(page)).studyArea).toBeNull();
});
