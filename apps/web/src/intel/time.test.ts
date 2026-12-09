import { describe, expect, it } from "vitest";
import {
  bucketsOf, extentWindow, formatOccurred, intervalOf, latestWindow, overlaps, stepWindow, utc, windowAt, windowInterval, windowLabel, within,
} from "./time";

describe("intel temporal engine (UTC, half-open)", () => {
  it("expands TimeRefs by precision", () => {
    const day = intervalOf({ instant: "2026-12-03", precision: "day" })!;
    expect(day.end - day.start).toBe(86_400_000);
    const month = intervalOf({ instant: "2024-02-01", precision: "month" })!;
    expect(new Date(month.end).toISOString().slice(0, 10)).toBe("2024-03-01");
    const year = intervalOf({ instant: "2024-06-15", precision: "year" })!;
    expect(new Date(year.start).toISOString().slice(0, 10)).toBe("2024-01-01");
    const range = intervalOf({ start: "2024-01-30", end: "2024-02-02", precision: "day" })!;
    expect((range.end - range.start) / 86_400_000).toBe(4); // inclusive end day
    expect(intervalOf({ instant: "not a date" })).toBeNull();
  });

  it("treats bare dates and offset-less date-times as UTC", () => {
    expect(utc("2026-12-03")).toBe(Date.UTC(2026, 11, 3));
    expect(utc("2026-12-03T10:15:00")).toBe(Date.UTC(2026, 11, 3, 10, 15));
    expect(utc("2026-12-03T10:15:00+02:00")).toBe(Date.UTC(2026, 11, 3, 8, 15));
  });

  it("aligns windows (ISO weeks start Monday) and steps across month and year ends", () => {
    expect(windowAt(utc("2026-12-03"), "week")).toEqual({ from: "2026-11-30", to: "2026-12-07" });
    expect(windowAt(utc("2024-02-29"), "month")).toEqual({ from: "2024-02-01", to: "2024-03-01" });
    expect(stepWindow({ from: "2025-12-01", to: "2026-01-01" }, "month", 1)).toEqual({ from: "2026-01-01", to: "2026-02-01" });
    expect(stepWindow({ from: "2024-03-01", to: "2024-03-02" }, "day", -1)).toEqual({ from: "2024-02-29", to: "2024-03-01" });
    expect(stepWindow({ from: "2025-01-01", to: "2026-01-01" }, "year", -1)).toEqual({ from: "2024-01-01", to: "2025-01-01" });
  });

  it("does not place a month-precision record on a day it may not belong to", () => {
    const rec = intervalOf({ instant: "2024-05-01", precision: "month" })!;
    const day = windowInterval({ from: "2024-05-10", to: "2024-05-11" });
    expect(overlaps(rec, day)).toBe(true); // may have happened that day
    expect(within(rec, day)).toBe(false); // but is not known to have
    expect(within(rec, windowInterval({ from: "2024-05-01", to: "2024-06-01" }))).toBe(true);
  });

  it("derives extents, latest windows, buckets and labels", () => {
    const ext = extentWindow({ type: "period", start: "2026-12-02", end: "2026-12-08" })!;
    expect(ext).toEqual({ from: "2026-12-02", to: "2026-12-09" });
    expect(latestWindow(ext, "month")).toEqual({ from: "2026-12-01", to: "2027-01-01" });
    expect(latestWindow(ext, "day")).toEqual({ from: "2026-12-08", to: "2026-12-09" });
    expect(bucketsOf({ from: "2024-01-01", to: "2025-01-01" }, "month")).toHaveLength(12);
    expect(windowLabel({ from: "2026-11-30", to: "2026-12-07" }, "week")).toBe("2026-11-30 – 2026-12-06");
    expect(windowLabel({ from: "2024-02-01", to: "2024-03-01" }, "month")).toBe("Feb 2024");
    expect(extentWindow({ type: "rolling", window: "P30D" })).toBeNull();
  });

  it("formats occurrence with its precision", () => {
    expect(formatOccurred({ instant: "2024-05-01", precision: "month" })).toBe("2024-05");
    expect(formatOccurred({ start: "2024-05-01", end: "2024-05-03", precision: "day" })).toBe("2024-05-01 – 2024-05-03");
  });
});
