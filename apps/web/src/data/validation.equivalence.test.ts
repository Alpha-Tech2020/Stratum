import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validateAs, type SchemaName } from "./validation";

/**
 * Browser/pipeline validation equivalence. The case file is a SYNTHETIC fixture: real
 * records deliberately damaged, each with the Python (jsonschema) verdict. The pytest
 * `test_validation_equivalence.py` keeps the file in step with the Python validator; this
 * test requires Ajv to reach the same verdict for every case.
 */
interface Case { schema: SchemaName; mutation: string; record: unknown; valid: boolean }
const file = resolve(__dirname, "../../../../schema/tests/validation-equivalence.json");
const cases = (JSON.parse(readFileSync(file, "utf8")) as { cases: Case[] }).cases;

const ajvValid = (c: Case) => {
  try {
    validateAs(c.schema, c.record, c.mutation);
    return true;
  } catch {
    return false;
  }
};

describe("Ajv and jsonschema agree", () => {
  it("covers valid and invalid records for each record schema", () => {
    const schemas = new Set(cases.map((c) => c.schema));
    expect([...schemas].sort()).toEqual(["event", "intel-event", "observation"]);
    for (const s of schemas) {
      const xs = cases.filter((c) => c.schema === s);
      expect(xs.some((c) => c.valid)).toBe(true);
      expect(xs.some((c) => !c.valid)).toBe(true);
    }
  });

  it("reaches the same verdict on every case", () => {
    const differ = cases.filter((c) => ajvValid(c) !== c.valid).map((c) => `${c.schema}: ${c.mutation} (python ${c.valid ? "valid" : "invalid"})`);
    expect(differ).toEqual([]);
  });
});
