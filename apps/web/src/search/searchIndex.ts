import type { GeoEntity } from "../data/types";

export interface SearchHit {
  entity: GeoEntity;
  score: number;
  matched: string;
}

export function normalise(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

interface Term {
  text: string;
  raw: string;
  kind: "name" | "code";
}

/** In-memory ranked search over entity names and identifiers. */
export class EntitySearchIndex {
  private readonly rows: { entity: GeoEntity; terms: Term[] }[];

  constructor(entities: GeoEntity[]) {
    this.rows = entities.map((entity) => {
      const names = [entity.name, ...Object.values(entity.names ?? {})];
      const codes = ["iso3166_1_alpha2", "iso3166_1_alpha3", "ne_adm0_a3", "wikidata"]
        .map((k) => entity.identifiers[k])
        .filter((v): v is string => Boolean(v));
      const terms: Term[] = [];
      const seen = new Set<string>();
      for (const raw of names) {
        const text = normalise(raw);
        if (text && !seen.has(`n:${text}`)) {
          seen.add(`n:${text}`);
          terms.push({ text, raw, kind: "name" });
        }
      }
      for (const raw of codes) terms.push({ text: normalise(raw), raw, kind: "code" });
      return { entity, terms };
    });
  }

  search(query: string, limit = 8): SearchHit[] {
    const q = normalise(query);
    if (!q) return [];
    const hits: SearchHit[] = [];
    for (const { entity, terms } of this.rows) {
      let best = 0;
      let matched = "";
      for (const t of terms) {
        let s = 0;
        if (t.kind === "code") {
          if (t.text === q) s = 100;
        } else if (t.text === q) s = 90;
        else if (t.text.startsWith(q)) s = 70 - Math.min(10, t.text.length - q.length) / 2;
        else if (t.text.split(" ").some((w) => w.startsWith(q))) s = 50;
        else if (q.length >= 3 && t.text.includes(q)) s = 30;
        if (s > best) {
          best = s;
          matched = t.raw;
        }
      }
      if (best > 0) hits.push({ entity, score: best + (entity.name === matched ? 1 : 0), matched });
    }
    return hits.sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name)).slice(0, limit);
  }
}
