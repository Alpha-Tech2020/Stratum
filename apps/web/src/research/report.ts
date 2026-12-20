import type { Catalog } from "../data/client";
import { INDICATOR_LAYER } from "../state/store";
import { areaLabel, type ResearchProject } from "./project";
import themes from "./themes.json";

/** Variables a project uses, in order of first use. */
export function usedVariables(p: ResearchProject): string[] {
  return [...new Set([p.x, ...(p.method === "association" ? [p.y] : []), ...p.maps.map((m) => m.indicator)])];
}

/** One citation per dataset used, built from the registers (never typed by hand). */
export function dataCitations(p: ResearchProject, catalog: Catalog): string[] {
  const m = catalog.manifests.find((x) => x.id === INDICATOR_LAYER);
  const lines = usedVariables(p).flatMap((id) => {
    const v = catalog.variables.find((x) => x.id === id);
    if (!v) return [`${id}: not in the current catalogue.`];
    const source = catalog.sources.find((s) => s.id === v.source_id);
    const licence = catalog.licenses.find((l) => l.id === v.license_id);
    return [`${source?.publisher ?? v.source_id}. ${v.label} [${v.source_code}]. ${source?.name ?? ""}${m?.provenance?.source_version ? `, ${m.provenance.source_version}` : ""}.${v.source_url ? ` ${v.source_url}.` : ""} Licence: ${licence?.name ?? v.license_id}. Data class: ${v.data_class}.`];
  });
  const ne = catalog.manifests.find((x) => x.id === "ne-admin0-countries");
  return ne ? [...lines, `Country units and boundaries: ${ne.attribution}.`] : lines;
}

export const themeLabel = (id: string) => themes.groups.flatMap((g) => g.themes).find((t) => t.id === id)?.label ?? id;

/** The investigation as Markdown. Empty sections say so; nothing is written on the researcher's behalf. */
export function toMarkdown(p: ResearchProject, catalog: Catalog, name: (id: string) => string): string {
  const label = (id: string) => catalog.variables.find((v) => v.id === id)?.label ?? id;
  const part = (title: string, body: string) => `## ${title}\n\n${body.trim() || "_Not written._"}\n`;
  return [
    `# ${p.title}\n`,
    part("Research question", p.question),
    part("Hypothesis", p.hypothesis),
    part("Scope", [
      `- Study area: ${p.method === "change" ? p.countries.map(name).join(", ") || "no countries chosen" : areaLabel(p.area, name)}`,
      p.method === "change" ? `- Variable: ${label(p.x)}\n- Period: ${p.from} to ${p.to}` : `- x: ${label(p.x)}${p.logX ? " (logged)" : ""}\n- y: ${label(p.y)}${p.logY ? " (logged)" : ""}\n- Observation year: ${p.year ?? "latest well-covered common year"}`,
      p.themes.length ? `- Themes: ${p.themes.map(themeLabel).join(", ")}` : "",
    ].filter(Boolean).join("\n")),
    part("Methodology", p.methodology),
    part("Results", p.results.map((r) => `### ${r.title}\n\nRecorded ${r.at.slice(0, 10)}, data: ${r.release}\n\n| Measure | Value |\n|---|---|\n${r.rows.map(([a, b]) => `| ${a.replace(/\|/g, "\\|")} | ${b.replace(/\|/g, "\\|")} |`).join("\n")}`).join("\n\n")),
    part("Maps", p.maps.map((m) => `- **${m.title}**: ${label(m.indicator)}, ${m.year}${m.note ? `. ${m.note}` : ""}`).join("\n")),
    part("Notes", p.notes),
    part("Interpretation", p.interpretation),
    part("Conclusion", p.conclusion),
    part("Bibliography", [p.bibliography.trim(), "Data:", ...dataCitations(p, catalog).map((c) => `- ${c}`)].filter(Boolean).join("\n\n")),
    "---\nStatistics calculated by STRATUM from the sources above. Missing observations were left out, never filled.\n",
  ].join("\n");
}
