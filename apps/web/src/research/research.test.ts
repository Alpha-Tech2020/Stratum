import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { GeoEntity } from "../data/types";
import { newProject, readProject, studyIds } from "./project";
import { loadProjects, useResearch } from "./store";
import { TEMPLATES } from "./templates";
import themes from "./themes.json";

const data = (p: string) => JSON.parse(readFileSync(join(__dirname, "../../../../data", p), "utf8"));
const variables = new Set<string>(data("registry/variables.json").variables.map((v: { id: string }) => v.id));
const layers = new Set<string>(data("catalog/index.json").layers.map((l: { id: string }) => l.id));
const countries: GeoEntity[] = data("processed/ne-admin0-countries/entities.json").entities;

describe("configuration points at real data", () => {
  it("templates use catalogued variables and existing countries; unavailable ones say why", () => {
    const ids = new Set(countries.map((c) => c.id));
    for (const t of TEMPLATES) {
      for (const v of [...t.requires, t.project.x, t.project.y].filter((v) => v !== undefined)) expect(variables, t.id).toContain(v);
      for (const c of t.project.countries ?? []) expect(ids).toContain(c);
      if (!t.requires.length) expect(t.unavailable).toBeTruthy();
      expect(t.project.conclusion).toBeUndefined(); // never a ready-made finding
    }
  });
  it("themes are unique and reference catalogued variables and layers", () => {
    const all = themes.groups.flatMap((g) => g.themes) as { id: string; variables?: string[]; layers?: string[] }[];
    expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    for (const t of all) {
      for (const v of t.variables ?? []) expect(variables, t.id).toContain(v);
      for (const l of t.layers ?? []) expect(layers, t.id).toContain(l);
    }
    for (const t of TEMPLATES) for (const id of t.project.themes ?? []) expect(all.map((x) => x.id)).toContain(id);
  });
});

it("study areas resolve to countries; an unknown region is empty, not the world", () => {
  expect(studyIds({ kind: "world" }, countries)).toHaveLength(242);
  expect(studyIds({ kind: "region", scheme: "region_wb", region: "South Asia" }, countries)).toHaveLength(9);
  expect(studyIds({ kind: "region", scheme: "region_wb", region: "Atlantis" }, countries)).toEqual([]);
});

describe("stored and imported projects", () => {
  const map = { id: "m", title: "Map", note: "", indicator: "wdi.sp.pop.totl", year: 2000, scale: null, classification: { method: "quantile" as const, classes: 5 }, area: { kind: "world" as const }, view: null };
  const full = newProject({ title: "P", maps: [map], results: [{ id: "r", at: "2026-01-01", title: "T", release: "R", rows: [["n", "5"]] }] });
  it("round-trips through JSON", () => {
    expect(readProject(JSON.parse(JSON.stringify(full)))).toEqual({ project: full });
  });
  it.each([
    [{ ...full, version: 2 }, /version/], [{ ...full, title: 5 }, /title/], [{ ...full, from: 2020, to: 1990 }, /from/], [{ ...full, area: { kind: "moon" } }, /area/],
    [{ ...full, maps: [{ ...map, classification: { method: "magic" } }] }, /maps\[0\]\.classification/], [null, /file/], [[], /file/],
  ])("names what is wrong (%#)", (raw, message) => {
    expect(readProject(raw)).toMatchObject({ error: expect.stringMatching(message) });
  });
  it("sets unreadable entries aside and keeps the rest", () => {
    const written: [string, string][] = [];
    const raw = JSON.stringify([full, { junk: true }]);
    const r = loadProjects({ getItem: () => raw, setItem: (k, v) => void written.push([k, v]) });
    expect(r).toEqual({ projects: [full], unreadable: 1 });
    expect(written).toEqual([["stratum.research.unreadable", raw]]);
    expect(loadProjects({ getItem: () => "{broken", setItem: () => undefined })).toEqual({ projects: [], unreadable: 1 });
  });
});

describe("project store", () => {
  const s = () => useResearch.getState();
  beforeEach(() => useResearch.setState({ projects: [], activeId: null, saveError: null }));
  it("saves every change, and an import never replaces an existing project", () => {
    const p = s().add({ title: "First" });
    s().update(p.id, { hypothesis: "H" });
    expect(loadProjects(localStorage).projects[0]).toMatchObject({ title: "First", hypothesis: "H" });
    expect(s().importJson(JSON.stringify(s().projects[0]))).toBeNull();
    expect(s().projects.map((x) => x.title)).toEqual(["First (imported)", "First"]);
    expect(new Set(s().projects.map((x) => x.id)).size).toBe(2);
    expect(s().importJson("nope")).toMatch(/JSON/);
    s().remove(p.id);
    expect(loadProjects(localStorage).projects).toHaveLength(1);
  });
});
