import { describe, expect, it } from "vitest";
import { formatAltitude, formatLat, formatLon, formatNumber, formatTimeRef } from "./format";

describe("format", () => {
  it("coordinates", () => {
    expect(formatLat(-33.8688)).toBe("33.8688° S");
    expect(formatLon(151.2093)).toBe("151.2093° E");
  });
  it("altitude", () => {
    expect(formatAltitude(21_000_000)).toBe("21,000 km");
    expect(formatAltitude(2500)).toBe("2.5 km");
    expect(formatAltitude(Number.NaN)).toBe("—");
  });
  it("money in USD million", () => {
    expect(formatNumber(21440, "USD million")).toBe("US$21.4 billion");
    expect(formatNumber(21_433_226, "USD million")).toBe("US$21.43 trillion");
  });
  it("year periods", () => expect(formatTimeRef({ start: "2019-01-01", end: "2019-12-31", precision: "year" })).toBe("2019"));
});
