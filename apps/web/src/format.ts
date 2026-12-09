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

type FormatSpec = { kind: "currency_usd" | "percent" | "count" | "density" | "mass_mt" | "number"; decimals?: number };

function compactMagnitude(v: number): { n: number; suffix: string } {
  const a = Math.abs(v);
  if (a >= 1e12) return { n: v / 1e12, suffix: " tn" };
  if (a >= 1e9) return { n: v / 1e9, suffix: " bn" };
  if (a >= 1e6) return { n: v / 1e6, suffix: " m" };
  if (a >= 1e3) return { n: v / 1e3, suffix: " k" };
  return { n: v, suffix: "" };
}

function sig(n: number, digits = 3): string {
  if (n === 0) return "0";
  const d = Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(n))));
  return n.toLocaleString("en-GB", { minimumFractionDigits: Math.min(d, 2), maximumFractionDigits: Math.min(d, 2) });
}

/**
 * Format an observed value for display. `compact` (legends, tight tables) abbreviates
 * large numbers; the full form keeps every digit the source published, up to the
 * variable's display precision.
 */
export function formatValue(v: number, format: FormatSpec, opts: { compact?: boolean } = {}): string {
  const dec = format.decimals;
  switch (format.kind) {
    case "currency_usd": {
      if (opts.compact || Math.abs(v) >= 1e6) {
        const { n, suffix } = compactMagnitude(v);
        return `US$${sig(n, opts.compact ? 3 : 4)}${suffix}`;
      }
      return `US$${v.toLocaleString("en-GB", { maximumFractionDigits: 0 })}`;
    }
    case "count": {
      if (opts.compact) {
        const { n, suffix } = compactMagnitude(v);
        return `${sig(n)}${suffix}`;
      }
      return Math.round(v).toLocaleString("en-GB");
    }
    case "percent":
      return `${v.toFixed(dec ?? 1)}%`;
    case "density":
      return `${v.toLocaleString("en-GB", { maximumFractionDigits: opts.compact && v >= 100 ? 0 : dec ?? 1 })}/km²`;
    case "mass_mt":
      return `${v.toLocaleString("en-GB", { maximumFractionDigits: opts.compact && v >= 100 ? 0 : dec ?? 2 })} Mt`;
    default:
      return v.toLocaleString("en-GB", { maximumFractionDigits: dec ?? 2 });
  }
}

/** Format a difference: percentage points for rates, signed values otherwise. */
export function formatDifference(v: number, format: FormatSpec, mode: "absolute_and_percent" | "percentage_points"): string {
  const sign = v > 0 ? "+" : v < 0 ? "−" : "±";
  if (mode === "percentage_points") return `${sign}${Math.abs(v).toFixed(format.decimals ?? 1)} pp`;
  return `${sign}${formatValue(Math.abs(v), format, { compact: true })}`;
}

export function formatPercentChange(p: number): string {
  const sign = p > 0 ? "+" : p < 0 ? "−" : "±";
  return `${sign}${Math.abs(p) >= 100 ? Math.abs(p).toFixed(0) : Math.abs(p).toFixed(1)}%`;
}
