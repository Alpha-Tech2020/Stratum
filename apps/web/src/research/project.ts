import type { Classification } from "../analysis/classify";
import { REGION_SCHEMES, regionsOf, type RegionScheme } from "../analysis/economy";
import type { GeoEntity, ScaleKind } from "../data/types";

/** Where a study looks. Regions are the groupings carried by the country records. */
export type StudyArea =
  | { kind: "world" }
  | { kind: "region"; scheme: RegionScheme; region: string }
  | { kind: "countries"; ids: string[] };

export interface SavedMap {
  id: string;
  title: string;
  /** Annotation printed under the title of an exported map. */
  note: string;
  indicator: string;
  year: number;
  scale: ScaleKind | null;
  classification: Classification;
  area: StudyArea;
  view: { lon: number; lat: number; height: number } | null;
}

/** A statistical output kept as it was shown, with the data release it came from. */
export interface SavedResult {
  id: string;
  at: string;
  title: string;
  release: string;
  rows: [string, string][];
}

export type Method = "association" | "change";

/** A research investigation. The user's own work: kept in this browser, never sent anywhere. */
export interface ResearchProject {
  version: 1;
  id: string;
  title: string;
  question: string;
  hypothesis: string;
  themes: string[];
  area: StudyArea;
  method: Method;
  /** Variable ids: x and y of an association; `x` alone for change over time. */
  x: string;
  y: string;
  logX: boolean;
  logY: boolean;
  /** Observation year of an association; null until chosen (the latest well-covered common year). */
  year: number | null;
  from: number;
  to: number;
  /** Countries followed in a change-over-time study. */
  countries: string[];
  methodology: string;
  notes: string;
  interpretation: string;
  conclusion: string;
  bibliography: string;
  maps: SavedMap[];
  results: SavedResult[];
  createdAt: string;
  updatedAt: string;
}

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function newProject(patch: Partial<ResearchProject> = {}): ResearchProject {
  const now = new Date().toISOString();
  return {
    version: 1, id: newId(), title: "Untitled investigation", question: "", hypothesis: "", themes: [], area: { kind: "world" },
    method: "association", x: "wdi.ny.gdp.pcap.pp.kd", y: "wdi.en.ghg.co2.pc.ce.ar5", logX: true, logY: true, year: null, from: 1990, to: 2024,
    countries: [], methodology: "", notes: "", interpretation: "", conclusion: "", bibliography: "", maps: [], results: [],
    createdAt: now, updatedAt: now, ...patch,
  };
}

/** Entity ids in a study area. A region name that no longer exists yields no countries, not the world. */
export function studyIds(area: StudyArea, countries: readonly GeoEntity[]): string[] {
  if (area.kind === "countries") return area.ids;
  if (area.kind === "region") return regionsOf(area.scheme, countries).get(area.region) ?? [];
  return countries.map((c) => c.id);
}

export function areaLabel(area: StudyArea, name: (id: string) => string): string {
  if (area.kind === "world") return "World";
  if (area.kind === "region") return `${area.region} (${REGION_SCHEMES.find((s) => s.id === area.scheme)?.label ?? area.scheme})`;
  return area.ids.length ? area.ids.map(name).join(", ") : "No countries chosen";
}

// ---- reading stored or imported projects -----------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const MAX_TEXT = 100_000;

class Bad extends Error {}
const need = (cond: boolean, path: string, what: string) => {
  if (!cond) throw new Bad(`${path} must be ${what}`);
};
const text = (o: Obj, k: string, path = ""): string => {
  const v = o[k];
  need(typeof v === "string" && v.length <= MAX_TEXT, path + k, "text");
  return v as string;
};
const strings = (o: Obj, k: string, path = ""): string[] => {
  const v = o[k];
  need(Array.isArray(v) && v.length <= 400 && v.every((x) => typeof x === "string"), path + k, "a list of text values");
  return v as string[];
};
const year = (v: unknown, path: string): number => {
  need(Number.isInteger(v) && (v as number) > 0 && (v as number) < 3000, path, "a year");
  return v as number;
};
const list = (o: Obj, k: string): Obj[] => {
  const v = o[k];
  need(Array.isArray(v) && v.length <= 500 && v.every(isObj), k, "a list of records");
  return v as Obj[];
};

function readArea(v: unknown, path: string): StudyArea {
  need(isObj(v), path, "a study area");
  const o = v as Obj;
  if (o.kind === "world") return { kind: "world" };
  if (o.kind === "countries") return { kind: "countries", ids: strings(o, "ids", `${path}.`) };
  need(o.kind === "region" && REGION_SCHEMES.some((s) => s.id === o.scheme), path, "world, a region or a list of countries");
  return { kind: "region", scheme: o.scheme as RegionScheme, region: text(o, "region", `${path}.`) };
}

function readClassification(v: unknown, path: string): Classification {
  need(isObj(v), path, "a classification");
  const o = v as Obj;
  if (o.method === "continuous") return { method: "continuous" };
  if (o.method === "custom") {
    need(Array.isArray(o.breaks) && o.breaks.length > 0 && o.breaks.length < 10 && o.breaks.every((b) => typeof b === "number" && Number.isFinite(b)), `${path}.breaks`, "a list of numbers");
    return { method: "custom", breaks: o.breaks as number[] };
  }
  need((o.method === "quantile" || o.method === "equal") && Number.isInteger(o.classes) && (o.classes as number) >= 2 && (o.classes as number) <= 9, path, "a known classification");
  return { method: o.method as "quantile" | "equal", classes: o.classes as number };
}

function readMap(o: Obj, i: number): SavedMap {
  const path = `maps[${i}].`;
  let view: SavedMap["view"] = null;
  if (o.view !== null) {
    const v = o.view;
    need(isObj(v) && ["lon", "lat", "height"].every((k) => Number.isFinite(v[k])), `${path}view`, "a position");
    view = { lon: (v as Obj).lon as number, lat: (v as Obj).lat as number, height: (v as Obj).height as number };
  }
  need(o.scale === null || o.scale === "linear" || o.scale === "log", `${path}scale`, "linear, log or null");
  return {
    id: text(o, "id", path), title: text(o, "title", path), note: text(o, "note", path), indicator: text(o, "indicator", path), year: year(o.year, `${path}year`),
    scale: o.scale as ScaleKind | null, classification: readClassification(o.classification, `${path}classification`), area: readArea(o.area, `${path}area`), view,
  };
}

function readResult(o: Obj, i: number): SavedResult {
  const path = `results[${i}].`;
  need(Array.isArray(o.rows) && o.rows.every((r) => Array.isArray(r) && r.length === 2 && r.every((c) => typeof c === "string")), `${path}rows`, "label and value pairs");
  return { id: text(o, "id", path), at: text(o, "at", path), title: text(o, "title", path), release: text(o, "release", path), rows: o.rows as [string, string][] };
}

/** Check a stored or imported project field by field; the error names the first problem. Unknown fields are dropped. */
export function readProject(raw: unknown): { project: ResearchProject } | { error: string } {
  try {
    need(isObj(raw), "The file", "a STRATUM research project");
    const o = raw as Obj;
    need(o.version === 1, "version", "1 (this file was made by another version)");
    need(o.method === "association" || o.method === "change", "method", "association or change");
    need(typeof o.logX === "boolean" && typeof o.logY === "boolean", "logX and logY", "true or false");
    const from = year(o.from, "from");
    const to = year(o.to, "to");
    need(from <= to, "from", "no later than to");
    return {
      project: {
        version: 1, id: text(o, "id"), title: text(o, "title"), question: text(o, "question"), hypothesis: text(o, "hypothesis"), themes: strings(o, "themes"),
        area: readArea(o.area, "area"), method: o.method as Method, x: text(o, "x"), y: text(o, "y"), logX: o.logX as boolean, logY: o.logY as boolean,
        year: o.year === null ? null : year(o.year, "year"), from, to, countries: strings(o, "countries"), methodology: text(o, "methodology"), notes: text(o, "notes"),
        interpretation: text(o, "interpretation"), conclusion: text(o, "conclusion"), bibliography: text(o, "bibliography"),
        maps: list(o, "maps").map(readMap), results: list(o, "results").map(readResult), createdAt: text(o, "createdAt"), updatedAt: text(o, "updatedAt"),
      },
    };
  } catch (e) {
    if (e instanceof Bad) return { error: e.message };
    throw e;
  }
}
