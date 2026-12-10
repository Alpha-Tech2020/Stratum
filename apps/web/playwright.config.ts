import { defineConfig } from "@playwright/test";

/**
 * Browser tests.
 *
 * - desktop: Chromium, mouse.
 * - ipad-*: Chromium with an iPad-sized viewport, touch events, 2x pixel ratio and an
 *   iPadOS user agent. This exercises touch handling and responsive layout ONLY; it is
 *   NOT Safari/WebKit and does not prove Safari compatibility.
 *
 * Browser: Playwright's default headless Chromium, i.e. the `chromium-headless-shell`
 * that `playwright install chromium` provides. GitHub Actions uses exactly this, so
 * local runs must too: the full Chrome binary behaves differently (it does not emit the
 * post-tap boundary events that once broke CI while local runs passed). Prefer leaving
 * PLAYWRIGHT_CHROME_PATH unset; if you must set it, point it at a chrome-headless-shell.
 *
 * All projects use software WebGL (SwiftShader). Tests run against the e2e build
 * (`pnpm build:e2e` -> dist-e2e/, which includes the window.__stratum test hook). Set
 * STRATUM_E2E_URL to test an already-running server instead; it must serve an e2e build.
 */
const external = process.env.STRATUM_E2E_URL;
const chromePath = process.env.PLAYWRIGHT_CHROME_PATH || undefined;
if (chromePath && !/headless[_-]shell/.test(chromePath)) {
  console.warn(
    `[stratum e2e] PLAYWRIGHT_CHROME_PATH=${chromePath} is not a chrome-headless-shell; results may differ from CI.`,
  );
}
const IPAD_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const ipad = (width: number, height: number) => ({
  viewport: { width, height },
  deviceScaleFactor: 2,
  hasTouch: true,
  userAgent: IPAD_UA,
});

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: "e2e/.results",
  use: {
    baseURL: external ?? "http://127.0.0.1:4173",
    launchOptions: {
      executablePath: chromePath,
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    },
  },
  projects: [
    { name: "desktop", testMatch: /[\\/](smoke|lifecycle|analysis|intel|visual|spatial)\.spec\.ts$/, use: { viewport: { width: 1600, height: 900 } } },
    // iPad Air 11" (M3) CSS viewport: 820 x 1180
    { name: "ipad-portrait", testMatch: /touch(-visual)?\.spec\.ts/, use: ipad(820, 1180) },
    { name: "ipad-landscape", testMatch: /touch(-visual)?\.spec\.ts/, use: ipad(1180, 820) },
  ],
  webServer: external
    ? undefined
    : {
        command: "pnpm exec vite preview --outDir dist-e2e --host 127.0.0.1 --port 4173 --strictPort",
        url: "http://127.0.0.1:4173",
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
