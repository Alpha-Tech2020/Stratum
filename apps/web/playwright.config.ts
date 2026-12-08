import { defineConfig } from "@playwright/test";

/**
 * Browser tests.
 *
 * - desktop: Chromium, mouse.
 * - ipad-*: Chromium with an iPad-sized viewport, touch events, 2x pixel ratio and an
 *   iPadOS user agent. This exercises touch handling and responsive layout ONLY; it is
 *   NOT Safari/WebKit and does not prove Safari compatibility.
 *
 * All projects use software WebGL (SwiftShader). Set PLAYWRIGHT_CHROME_PATH to use a
 * specific Chrome binary. Set STRATUM_E2E_URL to test an already-running server (e.g. a
 * static copy of a Vercel build output) instead of `vite preview`.
 */
const external = process.env.STRATUM_E2E_URL;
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
      executablePath: process.env.PLAYWRIGHT_CHROME_PATH || undefined,
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    },
  },
  projects: [
    { name: "desktop", testMatch: "smoke.spec.ts", use: { viewport: { width: 1600, height: 900 } } },
    // iPad Air 11" (M3) CSS viewport: 820 x 1180
    { name: "ipad-portrait", testMatch: "touch.spec.ts", use: ipad(820, 1180) },
    { name: "ipad-landscape", testMatch: "touch.spec.ts", use: ipad(1180, 820) },
  ],
  webServer: external
    ? undefined
    : {
        command: "pnpm exec vite preview --host 127.0.0.1 --port 4173 --strictPort",
        url: "http://127.0.0.1:4173",
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
