// Summarises the Playwright JSON reports of all CI shards, in the log and the job summary.
// Usage: node e2e-summary.mjs <dir with one folder per shard> <number of shards>
// Exits 1 if a shard's report is missing, a test failed, or a skipped test gives no reason.
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, expected] = [process.argv[2], Number(process.argv[3])];
const reports = (existsSync(dir) ? readdirSync(dir) : []).sort()
  .map((name) => ({ name, file: join(dir, name, "results.json") }))
  .filter((r) => existsSync(r.file))
  .map((r) => ({ name: r.name, json: JSON.parse(readFileSync(r.file, "utf8")) }));

const tests = [];
const walk = (suite, shard) => {
  for (const spec of suite.specs ?? [])
    for (const t of spec.tests)
      tests.push({
        shard, name: `[${t.projectName}] ${spec.file} › ${spec.title}`, status: t.status,
        ms: t.results.reduce((n, r) => n + r.duration, 0),
        reason: t.annotations.find((a) => a.type === "skip" || a.type === "fixme")?.description,
      });
  for (const s of suite.suites ?? []) walk(s, shard);
};
for (const r of reports) for (const s of r.json.suites) walk(s, r.name);

const by = (status) => tests.filter((t) => t.status === status);
const min = (ms) => (ms / 60000).toFixed(1);
const failed = [...by("unexpected"), ...by("flaky")], skipped = by("skipped");
const errors = reports.flatMap((r) => r.json.errors.map((e) => `${r.name}: ${e.message}`));
const problems = [
  ...(reports.length === expected ? [] : [`${reports.length} of ${expected} shard reports found`]),
  ...errors,
  ...failed.map((t) => `failed: ${t.name}`),
  ...skipped.filter((t) => !t.reason).map((t) => `skipped without a reason: ${t.name}`),
];
const out = [
  `### Browser tests: ${by("expected").length} passed, ${failed.length} failed, ${skipped.length} skipped`,
  "", "| Shard | Tests | Minutes |", "|---|---|---|",
  ...reports.map((r) => `| ${r.name} | ${tests.filter((t) => t.shard === r.name).length} | ${min(r.json.stats.duration)} |`),
  "", ...problems.map((p) => `- ❌ ${p}`),
  ...skipped.filter((t) => t.reason).map((t) => `- Skipped: ${t.name}: ${t.reason}`),
  "", "Slowest:", ...[...tests].sort((a, b) => b.ms - a.ms).slice(0, 8).map((t) => `- ${min(t.ms)} min ${t.name}`), "",
].join("\n");
console.log(out);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out);
process.exit(problems.length || !tests.length ? 1 : 0);
