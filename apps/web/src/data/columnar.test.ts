import { describe, expect, it } from "vitest";
import { ColumnarError, expandColumnar } from "./columnar";
import type { ColumnarDoc } from "./types";

/** Synthetic document (test fixture) covering every encoding feature. */
const doc: ColumnarDoc = {
  layer_id: "l", key: "k", format: "columnar/1", record_schema: "intel-event", count: 3,
  constants: { k: "same", loc: { kind: "x" } },
  dicts: { "loc.p": ["a", "b"], tags: [{ u: 1 }, { u: 2 }] },
  item_dicts: ["tags"],
  columns: { id: ["1", "2", "3"], "loc.p": [0, 1, null], tags: [[0, 1], [1], null] },
};

describe("columnar/1 expand (mirrors stratum_core.columnar.expand)", () => {
  it("rebuilds records", () => {
    expect(expandColumnar(doc)).toEqual([
      { k: "same", loc: { kind: "x", p: "a" }, id: "1", tags: [{ u: 1 }, { u: 2 }] },
      { k: "same", loc: { kind: "x", p: "b" }, id: "2", tags: [{ u: 2 }] },
      { k: "same", loc: { kind: "x" }, id: "3" },
    ]);
  });
  it("copies shared values so records are independent", () => {
    const [a, b] = expandColumnar<{ tags: { u: number }[] }>(doc);
    a!.tags[1]!.u = 99;
    expect(b!.tags[0]!.u).toBe(2);
  });
  it("rejects inconsistent documents", () => {
    expect(() => expandColumnar({ ...doc, count: 4 })).toThrow(ColumnarError);
    expect(() => expandColumnar({ ...doc, columns: { ...doc.columns, "loc.p": [0, 7, null] } })).toThrow(/outside its dictionary/);
    expect(() => expandColumnar({ ...doc, columns: { ...doc.columns, tags: [[0, 5], [1], null] } })).toThrow(/item dictionary/);
  });
});
