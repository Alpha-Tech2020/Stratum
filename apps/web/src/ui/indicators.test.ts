import { describe, expect, it } from "vitest";
import { Series } from "../analysis/series";
import type { Variable } from "../data/types";
import { entityCoverage, valueAt, yearRanges } from "./indicators";

// Synthetic test fixture (not real data).
const variable = {
  id: "test.v", label: "Test", short_label: "Test", unit: "u", topic: "economy", source_id: "s", source_code: "T",
  license_id: "l", data_class: "observed", periodicity: "annual", definition: "synthetic",
  format: { kind: "number" }, display: { palette: "sequential", scales: ["linear"], default_scale: "linear" },
  comparison: { difference: "absolute_and_percent", indexable: true },
} as Variable;
const series = new Series({
  layer_id: "t", variable: "test.v", unit: "u", data_class: "observed", source_id: "s", precision: "year",
  times: ["2000", "2001", "2002", "2003", "2004"], values: { "a:x:A": [1, null, null, 4, null] },
}, variable);

describe("profile helpers", () => {
  it("separates exact observations from the latest earlier one", () => {
    expect(valueAt(series, "a:x:A", 2003)).toEqual({ year: 2003, exact: 4, latest: null });
    expect(valueAt(series, "a:x:A", 2002)).toEqual({ year: 2002, exact: null, latest: { value: 1, year: 2000 } });
    expect(valueAt(series, "a:x:A", null).latest).toEqual({ value: 4, year: 2003 });
    expect(valueAt(series, "a:x:B", 2003)).toEqual({ year: 2003, exact: null, latest: null });
  });
  it("reports coverage and internal gaps", () => {
    expect(entityCoverage(series, "a:x:A")).toEqual({ count: 2, first: 2000, last: 2003, gaps: [2001, 2002] });
    expect(entityCoverage(series, "a:x:B").count).toBe(0);
  });
  it("compresses year ranges", () => {
    expect(yearRanges([1991, 1992, 1993, 1997, 1999, 2000])).toBe("1991–1993, 1997, 1999–2000");
    expect(yearRanges([])).toBe("");
  });
});
