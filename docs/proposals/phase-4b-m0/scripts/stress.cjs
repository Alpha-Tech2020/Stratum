const { chromium } = require(require.resolve("@playwright/test", { paths: [require("path").resolve(__dirname, "../../../../apps/web")] }));
(async () => {
  const MODE = process.argv[2] || "swiftshader"; const b = await chromium.launch({ args: MODE === "gpu" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } }); await p.goto("http://127.0.0.1:8765/bench.html"); await p.waitForFunction(() => window.build);
  const cdp = await p.context().newCDPSession(p); await cdp.send("Performance.enable");
  const heap = async () => { await cdp.send("HeapProfiler.collectGarbage"); return (await cdp.send("Performance.getMetrics")).metrics.find((x) => x.name === "JSHeapUsedSize").value; };
  await p.evaluate(() => { window.events = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => events.push({ name: e.name, delay: e.processingStart - e.startTime, dur: e.duration }))).observe({ type: "event", durationThreshold: 16, buffered: true });
    document.addEventListener("pointermove", () => {}); });
  const h0 = await heap(); const steps = [];
  for (const l of ["E06000052", "E06000065", "E08000025", "E06000066", "E08000035", "E06000059", "E06000047", "E06000057"]) {
    let moving = true; const mover = (async () => { let i = 0; while (moving) { await p.mouse.move(200 + (i % 50) * 10, 300 + (i % 7) * 20); await p.mouse.down(); await p.mouse.up(); i++; } })();
    const r = await p.evaluate((l) => build(`nat_${l}.topojson-q1e5`), l); moving = false; await mover;
    const ev = await p.evaluate(() => { const e = events.splice(0); return { n: e.length, max_delay: Math.max(0, ...e.map((x) => x.delay)), max_dur: Math.max(0, ...e.map((x) => x.dur)) }; });
    steps.push({ lad: l, polygons: r.polygons, ready_ms: Math.round(r.ready_ms), longtasks: r.longtasks, longtask_max_ms: Math.round(r.longtask_max_ms), slow_events: ev.n, event_max_delay_ms: Math.round(ev.max_delay), event_max_dur_ms: Math.round(ev.max_dur), heap_mb: +((await heap() - h0) / 1e6).toFixed(1) });
    console.log(JSON.stringify({ mode: MODE, ...steps.at(-1) }));
  }
  await b.close();
})();
