/// <reference types="vitest/config" />
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const cesiumBuild = "node_modules/cesium/Build/Cesium";
const apiTarget = process.env.STRATUM_API_URL ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      targets: [
        // CesiumJS runtime assets (workers, textures incl. bundled Natural Earth II tiles)
        ...["Workers", "ThirdParty", "Assets", "Widgets"].map((d) => ({ src: `${cesiumBuild}/${d}`, dest: "cesium", rename: { stripBase: 4 } })),
        // Processed, validated data catalogue (raw/ is deliberately excluded)
        ...["catalog", "registry", "processed"].map((d) => ({ src: `../../data/${d}`, dest: "data", rename: { stripBase: 1 } })),
      ],
    }),
  ],
  define: { CESIUM_BASE_URL: JSON.stringify("/cesium") },
  resolve: { alias: { "@schema": `${repoRoot}schema` } },
  server: {
    port: 5173,
    fs: { allow: [repoRoot] },
    proxy: { "/api": { target: apiTarget, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, "") } },
  },
  preview: {
    port: 4173,
    proxy: { "/api": { target: apiTarget, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, "") } },
  },
  // Source maps locally; omitted on Vercel to keep the deployment small.
  build: { chunkSizeWarningLimit: 6000, sourcemap: !process.env.VERCEL, target: ["es2022", "safari16"] },
  test: { environment: "jsdom", include: ["src/**/*.test.ts"] },
});
