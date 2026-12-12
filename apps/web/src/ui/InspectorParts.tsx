import { useMemo } from "react";
import type { Series } from "../analysis/series";
import { intelStore } from "../data/runtime";
import type { GeoEntity, Variable } from "../data/types";
import { getEngine } from "../globe/GlobeEngine";
import { categoryColor, compareNewestFirst, EVIDENCE_LABEL } from "../intel/filter";
import { formatOccurred, windowLabel } from "../intel/time";
import { useActiveIntelLayers } from "../intel/useIntelEngine";
import { useStratum } from "../state/store";
import { IconChevronRight } from "./icons";
import { DataClassTag } from "./DataClassTag";
import { fmt, valueAt } from "./indicators";
import { openIntel } from "./intel/IntelFeed";
import { openFeedFor } from "./intel/actions";

/**
 * Flag from the ISO 3166-1 alpha-2 code as regional-indicator characters: the platform's
 * emoji font draws it (Apple devices show the flag; some systems show the two letters).
 * No flag images are bundled.
 */
export function Flag({ alpha2 }: { alpha2?: string }) {
  if (!alpha2 || !/^[A-Z]{2}$/.test(alpha2)) return null;
  const chars = String.fromCodePoint(...[...alpha2].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  return <span className="flag" aria-hidden>{chars}</span>;
}

/** Simplify a ring to at most `max` points (even sampling; enough for a 120 px silhouette). */
function sample(r: Float64Array, max: number): number[] {
  const n = r.length / 2;
  const step = Math.max(1, Math.ceil(n / max));
  const out: number[] = [];
  for (let i = 0; i < n; i += step) out.push(r[i * 2]!, r[i * 2 + 1]!);
  return out;
}

/**
 * Country silhouette drawn from the boundary layer's own geometry (no imagery): the
 * largest parts, equirectangular with latitude scaling, outlined in the accent.
 */
export function Silhouette({ id }: { id: string }) {
  const path = useMemo(() => {
    const rings = getEngine()?.entityOutline(id);
    if (!rings?.length) return null;
    const total = rings.reduce((a, r) => a + r.length, 0);
    // keep parts that matter at this size: the largest, and any with ≥ 4% of the points
    const parts = rings.filter((r, i) => i === 0 || r.length / total > 0.04).slice(0, 12).map((r) => sample(r, 240));
    const xs: number[] = [];
    const ys: number[] = [];
    let lonRef = parts[0]![0]!;
    for (const p of parts) for (let i = 0; i < p.length; i += 2) {
      // unwrap across the antimeridian relative to the first point
      let lon = p[i]!;
      while (lon - lonRef > 180) lon -= 360;
      while (lon - lonRef < -180) lon += 360;
      p[i] = lon;
      xs.push(lon);
      ys.push(p[i + 1]!);
    }
    lonRef = 0;
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const k = Math.cos((((minY + maxY) / 2) * Math.PI) / 180);
    const w = Math.max(1e-6, (maxX - minX) * k);
    const h = Math.max(1e-6, maxY - minY);
    const s = 100 / Math.max(w, h);
    const ox = (100 - w * s) / 2;
    const oy = (100 - h * s) / 2;
    return parts
      .map((p) => {
        let d = "";
        for (let i = 0; i < p.length; i += 2) d += `${i ? "L" : "M"}${(ox + (p[i]! - minX) * k * s).toFixed(1)} ${(oy + (maxY - p[i + 1]!) * s).toFixed(1)}`;
        return `${d}Z`;
      })
      .join("");
  }, [id]);
  if (!path) return null;
  return (
    <svg className="silhouette" viewBox="-4 -4 108 108" role="img" aria-label="Outline of the selected country (Natural Earth boundaries)">
      <path d={path} />
    </svg>
  );
}

const HERO = [
  { id: "wdi.sp.pop.totl", label: "Population" },
  { id: "wdi.ny.gdp.mktp.cd", label: "GDP" },
  { id: "wdi.ny.gdp.pcap.cd", label: "GDP per capita" },
];

/**
 * Three headline indicators in large figures: the timeline year's observation, or the latest
 * earlier one labelled with its own year. Values, years and data class come from the series.
 */
/** "US$214.2 bn" → large "214.2" with a smaller currency and unit, so three figures fit one row. */
function Figure({ text }: { text: string }) {
  const m = /^([^\d\-−]*)([\-−]?[\d.,]+)\s*(.*)$/.exec(text);
  if (!m) return <>{text}</>;
  return <>{m[1] && <small className="hero-unit pre">{m[1]}</small>}{m[2]}{m[3] && <small className="hero-unit">{m[3]}</small>}</>;
}

export function HeroStats({ entityId, variables, series }: { entityId: string; variables: Variable[]; series: Map<string, Series> }) {
  const year = useStratum((s) => s.time.year);
  const stats = HERO.map((h) => ({ ...h, v: variables.find((x) => x.id === h.id), s: series.get(h.id) })).filter((h) => h.v);
  if (!stats.length) return null;
  return (
    <div className="hero" data-testid="hero-stats">
      {stats.map(({ id, label, v, s }) => {
        const at = valueAt(s, entityId, year);
        const value = at.exact ?? at.latest?.value ?? null;
        const y = at.exact !== null ? year : at.latest?.year ?? null;
        return (
          <div className="hero-stat" key={id}>
            <span className="hero-label">{label}</span>
            <b className="hero-value" title={value !== null ? fmt(v!, true)(value) : undefined}>{!s ? "…" : value !== null ? <Figure text={fmt(v!, true)(value)} /> : "—"}</b>
            <span className="hero-meta">
              {y !== null && <span className="mono">{y}</span>}
              {y !== null && year !== null && y !== year && <span className="hero-latest"> latest</span>}
              <DataClassTag value={v!.data_class} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Label/value rows of an entity's identity and classification (no invented fields). */
export function Facts({ entity }: { entity: GeoEntity }) {
  const c = entity.classification ?? {};
  const rows: [string, string | null | undefined, boolean?][] = [
    ["Region", c.subregion ?? c.region_un],
    ["Continent", c.continent],
    ["Sovereign", entity.names?.sovereign && entity.names.sovereign !== entity.name ? entity.names.sovereign : undefined],
    ["ISO", entity.identifiers.iso3166_1_alpha3, true],
    ["Income group", c.income_group_ne],
  ];
  return (
    <dl className="facts">
      {rows.filter(([, v]) => v).map(([k, v, mono]) => (
        <div key={k}><dt>{k}</dt><dd className={mono ? "mono" : undefined}>{v}</dd></div>
      ))}
    </dl>
  );
}

/** The newest records located in the country, from the event datasets shown, in the event window. */
export function RecentEvents({ entity }: { entity: GeoEntity }) {
  const active = useActiveIntelLayers();
  const window = useStratum((s) => s.intelTime.window);
  const res = useStratum((s) => s.intelTime.resolution);
  const version = useStratum((s) => s.intelVersion);
  const rows = useMemo(() => {
    void version;
    const out = active.flatMap((m) =>
      intelStore.events(m.id).filter((e) => e.location.country_id === entity.id).map((event) => ({ layerId: m.id, event })),
    );
    return out.sort((a, b) => compareNewestFirst(a.event, b.event));
  }, [active, entity.id, version]);
  return (
    <section className="recent" data-testid="recent-events">
      <h3>
        Recent events
        {active.length > 0 && window && <span className="h-src"><span className="mono">{rows.length.toLocaleString("en-GB")}</span> in {windowLabel(window, res)} UTC</span>}
      </h3>
      {!active.length ? (
        <p className="note">
          No event dataset is shown.{" "}
          <button className="link-btn" onClick={() => openFeedFor(entity.id, ["ucdp-candidate-events", "gdelt-events-7d"])}>Show events in Intelligence</button>
        </p>
      ) : rows.length === 0 ? (
        <p className="note">No records located in {entity.name} in this window.</p>
      ) : (
        <>
          <ul className="ev-rows">
            {rows.slice(0, 4).map((r) => (
              <li key={`${r.layerId}/${r.event.id}`}>
                <button onClick={() => openIntel(r)}>
                  <i className="dot" style={{ background: categoryColor(r.event.category) }} aria-hidden />
                  <span className="ev-title">{r.event.title}</span>
                  <span className="ev-ev">{EVIDENCE_LABEL[r.event.evidence_status]}</span>
                  <span className="ev-date mono">{formatOccurred(r.event.occurred)}</span>
                </button>
              </li>
            ))}
          </ul>
          <button className="link-btn more" onClick={() => openFeedFor(entity.id)}>View all events <IconChevronRight /></button>
        </>
      )}
    </section>
  );
}
