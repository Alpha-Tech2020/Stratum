// Serial browser measurements, CI's headless shell with SwiftShader. Nothing else runs meanwhile.
const { chromium } = require(require.resolve("@playwright/test", { paths: [require("path").resolve(__dirname, "../../../../apps/web")] }));
const BASE = "http://127.0.0.1:8765";
const ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
async function page(browser) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = []; p.on("pageerror", (e) => errors.push(String(e)));
  await p.goto(BASE + "/bench.html"); await p.waitForFunction(() => window.decode && window.build);
  const cdp = await p.context().newCDPSession(p); await cdp.send("Performance.enable");
  const heap = async () => { await cdp.send("HeapProfiler.collectGarbage"); const m = (await cdp.send("Performance.getMetrics")).metrics; return m.find((x) => x.name === "JSHeapUsedSize").value; };
  return { p, heap, errors };
}
(async () => {
  const browser = await chromium.launch({ args: ARGS });
  const out = { decode: [], build: [], resident: null };
  const cases = ["bh_bgc", "bh_t10", "bh_t25", "bham_t10", "bham_t25", "corn_t10", "corn_t25", "corn_bgc", "powys_t25", "bh_bfc"];
  { const { p } = await page(browser);
    for (const c of cases) for (const f of ["geojson-5dp", "topojson-q1e5", "geobuf-6dp", "flatgeobuf"])
      out.decode.push({ case: c, format: f, ...(await p.evaluate(([c, f]) => decode(`${c}.${f}`, f, 9), [c, f])) });
    await p.close(); }
  for (const c of cases) {
    const { p, heap, errors } = await page(browser);
    const h0 = await heap();
    const r = await p.evaluate((c) => build(`${c}.topojson-q1e5`), c);
    out.build.push({ case: c, ...r, heap_delta_mb: +((await heap() - h0) / 1e6).toFixed(1), errors });
    console.error(c, JSON.stringify(out.build.at(-1)));
    await p.close();
  }
  { // resident set: several partitions attached at once in one page
    const set = ["bh_t10", "bham_t10", "corn_t10", "powys_t25"];
    const { p, heap } = await page(browser); const h0 = await heap(); const steps = [];
    for (const c of set) { const r = await p.evaluate((c) => build(`${c}.topojson-q1e5`), c); steps.push({ case: c, ready_ms: Math.round(r.ready_ms), longtask_max_ms: Math.round(r.longtask_max_ms), heap_mb: +((await heap() - h0) / 1e6).toFixed(1) }); }
    out.resident = steps; await p.close(); }
  await browser.close();
  console.log(JSON.stringify(out));
})().catch((e) => { console.error(e); process.exit(1); });
