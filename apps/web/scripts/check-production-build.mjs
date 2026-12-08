// Fails if a production build exposes test or debug interfaces, or is missing the
// static data it needs to run without a backend. Runs after every `pnpm build`
// (locally, in CI and on Vercel).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Optional argument: the build directory to check (default dist/).
const dist = process.argv[2] ?? fileURLToPath(new URL("../dist/", import.meta.url));
const problems = [];

const FORBIDDEN = [
  ["__stratum", "browser-test hook (window.__stratum)"],
  ["__STRATUM_TEST_HOOKS__", "unreplaced test-hook flag"],
];

const assets = join(dist, "assets");
const js = existsSync(assets) ? readdirSync(assets).filter((f) => f.endsWith(".js")) : [];
if (!js.length) problems.push("no JavaScript bundle in dist/assets");
for (const file of js) {
  const text = readFileSync(join(assets, file), "utf8");
  for (const [needle, what] of FORBIDDEN) if (text.includes(needle)) problems.push(`${file} contains ${what}`);
}
for (const required of ["index.html", "data/catalog/index.json", "data/registry/sources.json", "data/registry/licenses.json", "cesium/Workers"]) {
  if (!existsSync(join(dist, required))) problems.push(`missing ${required}`);
}

if (problems.length) {
  console.error("Production build check FAILED:\n" + problems.map((p) => `  - ${p}`).join("\n"));
  process.exit(1);
}
console.log(`Production build check passed: ${js.length} bundle(s), no test hooks, static data present.`);
