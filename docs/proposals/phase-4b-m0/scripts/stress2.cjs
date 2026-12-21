// Separates geometry build (workers) from frame render and pick (main thread + GPU) as partitions accumulate.
const { chromium } = require(require.resolve("@playwright/test", { paths: [require("path").resolve(__dirname, "../../../../apps/web")] }));
const mode = process.argv[2];
const ARGS = mode === "gpu" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
(async () => {
  const b = await chromium.launch({ args: ARGS });
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } }); await p.goto("http://127.0.0.1:8765/bench.html"); await p.waitForFunction(() => window.build);
  const renderer = await p.evaluate(() => { const gl = viewer.scene.context._gl; const e = gl.getExtension("WEBGL_debug_renderer_info"); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); });
  console.log(JSON.stringify({ mode, renderer }));
  await p.evaluate(() => viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-3.2, 52.6, 900000) }));
  const cdp = await p.context().newCDPSession(p); await cdp.send("Performance.enable");
  const heap = async () => { await cdp.send("HeapProfiler.collectGarbage"); return (await cdp.send("Performance.getMetrics")).metrics.find((x) => x.name === "JSHeapUsedSize").value; };
  const h0 = await heap(); let verts = 0;
  for (const l of ["E06000052", "E06000065", "E08000025", "E06000066", "E08000035", "E06000059", "E06000047", "E06000057"]) {
    const r = await p.evaluate((l) => build(`nat_${l}.topojson-q1e5`), l);
    const f = await p.evaluate(() => {
      const s = viewer.scene, gl = s.context._gl, med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
      const rt = [], pt = [];
      for (let i = 0; i < 7; i++) { s.requestRender(); const t = performance.now(); s.render(); gl.finish(); rt.push(performance.now() - t); }
      for (let i = 0; i < 5; i++) { const t = performance.now(); s.pick(new Cesium.Cartesian2(640 + i * 7, 400)); pt.push(performance.now() - t); }
      return { render_ms: +med(rt).toFixed(1), pick_ms: +med(pt).toFixed(1) };
    });
    console.log(JSON.stringify({ mode, lad: l, ready_ms: Math.round(r.ready_ms), build_longtasks: r.longtasks, build_longtask_max_ms: Math.round(r.longtask_max_ms), ...f, heap_mb: +((await heap() - h0) / 1e6).toFixed(1) }));
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
