import type { TimeRef } from "./data/types";

export function formatLat(lat: number): string {
  return `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? "N" : "S"}`;
}
export function formatLon(lon: number): string {
  return `${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? "E" : "W"}`;
}

export function formatAltitude(metres: number): string {
  if (!Number.isFinite(metres)) return "—";
  if (metres >= 10_000) return `${Math.round(metres / 1000).toLocaleString("en-GB")} km`;
  if (metres >= 1000) return `${(metres / 1000).toFixed(1)} km`;
  return `${Math.round(metres)} m`;
}

export function formatNumber(value: number, unit?: string): string {
  if (unit === "USD million") {
    if (value >= 1_000_000) return `US$${(value / 1_000_000).toFixed(2)} trillion`;
    if (value >= 1000) return `US$${(value / 1000).toFixed(1)} billion`;
    return `US$${value.toLocaleString("en-GB")} million`;
  }
  if (unit === "persons") return value.toLocaleString("en-GB");
  return `${value.toLocaleString("en-GB")}${unit ? ` ${unit}` : ""}`;
}

export function formatTimeRef(t: TimeRef): string {
  if ("instant" in t) return t.precision === "year" ? t.instant.slice(0, 4) : t.instant;
  if (t.precision === "year" && t.start.slice(0, 4) === t.end.slice(0, 4)) return t.start.slice(0, 4);
  return `${t.start} – ${t.end}`;
}

export function formatDateTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export const DATA_CLASS_LABEL = {
  observed: "Observed",
  estimated: "Estimate",
  reference: "Reference",
  simulated: "Simulated",
} as const;
