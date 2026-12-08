import { describe, expect, it } from "vitest";
import type { GeoEntity } from "../data/types";
import { EntitySearchIndex, normalise } from "./searchIndex";

const e = (code: string, name: string, extra: Partial<GeoEntity> = {}): GeoEntity => ({
  id: `adm0:ne:${code}`, kind: "adm0", name, identifiers: { ne_adm0_a3: code, iso3166_1_alpha3: code }, source_id: "test", ...extra,
});
const index = new EntitySearchIndex([
  e("FRA", "France", { names: { formal: "French Republic" }, identifiers: { ne_adm0_a3: "FRA", iso3166_1_alpha3: "FRA", iso3166_1_alpha2: "FR" } }),
  e("GUF", "French Guiana"),
  e("CIV", "Côte d'Ivoire"),
  e("NIU", "Niue"),
  e("NER", "Niger"),
  e("NGA", "Nigeria"),
]);

describe("normalise", () => {
  it("strips diacritics and punctuation", () => expect(normalise("  Côte d'Ivoire ")).toBe("cote d ivoire"));
});

describe("EntitySearchIndex", () => {
  it("ranks exact ISO code first", () => expect(index.search("fr")[0]!.entity.name).toBe("France"));
  it("ranks exact name over prefix", () => expect(index.search("niger").map((h) => h.entity.name)).toEqual(["Niger", "Nigeria"]));
  it("matches alternative names", () => expect(index.search("french republic")[0]!.entity.name).toBe("France"));
  it("is accent-insensitive", () => expect(index.search("cote")[0]!.entity.name).toBe("Côte d'Ivoire"));
  it("returns nothing for empty query", () => expect(index.search("  ")).toEqual([]));
  it("matches word prefixes", () => expect(index.search("guiana")[0]!.entity.name).toBe("French Guiana"));
});
