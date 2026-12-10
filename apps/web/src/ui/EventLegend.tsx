import { useState } from "react";
import { categoryColor, isIntelLayer } from "../intel/filter";
import { EVIDENCE_SHAPE, SHAPE_PATH, type MarkerShape } from "../intel/markers";
import { useStratum } from "../state/store";
import { IconChevronDown } from "./icons";

function Shape({ shape, hollow = false, color = "var(--text-1)", size = 14 }: { shape: MarkerShape; hollow?: boolean; color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="lg-shape">
      <path d={SHAPE_PATH[shape]} fill={hollow ? "none" : color} stroke={hollow ? color : "rgba(3,5,8,0.9)"} strokeWidth={hollow ? 2.4 : 1.6} />
    </svg>
  );
}

const EVIDENCE: { id: keyof typeof EVIDENCE_SHAPE; label: string; note: string }[] = [
  { id: "documented", label: "Documented", note: "coded by the provider from sources (e.g. UCDP GED)" },
  { id: "preliminary", label: "Preliminary", note: "candidate release, may be revised or withdrawn" },
  { id: "reported", label: "Reported", note: "machine-coded from news reports, not verified" },
];

/**
 * Key for intelligence markers (ADR-036). Shape carries evidence status, fill carries
 * location precision, colour carries category; size reflects only how many records a
 * cluster holds. Shown while an intelligence layer is visible.
 */
export function EventLegend() {
  const manifests = useStratum((s) => s.catalog?.manifests);
  const layers = useStratum((s) => s.layers);
  const compact = useStratum((s) => s.compact);
  const [open, setOpen] = useState<boolean | null>(null);
  const visible = (manifests ?? []).filter((m) => isIntelLayer(m) && layers[m.id]?.visible);
  if (!visible.length) return null;
  const expanded = open ?? !compact;
  const cats = new Map<string, string>();
  for (const m of visible) for (const c of m.encoding.event_categories ?? []) cats.set(c.id, c.label);

  return (
    <section className="event-legend float" aria-label="Event marker key" data-testid="event-legend">
      <button className="el-head" onClick={() => setOpen(!expanded)} aria-expanded={expanded}>
        <span className="eyebrow">Event markers</span>
        <IconChevronDown className={expanded ? "chev-d open" : "chev-d"} />
      </button>
      {expanded && (
        <div className="el-body">
          <ul className="el-list" aria-label="Evidence status">
            {EVIDENCE.map((e) => (
              <li key={e.id} title={e.note}><Shape shape={EVIDENCE_SHAPE[e.id]} /> <span>{e.label}</span></li>
            ))}
          </ul>
          <ul className="el-list" aria-label="Location precision">
            <li><Shape shape="circle" /> <span>Place known</span></li>
            <li><Shape shape="circle" hollow /> <span>Area only (approximate)</span></li>
            <li><span className="el-box" aria-hidden>n</span> <span>Country-level, not placed</span></li>
            <li><span className="el-cluster" aria-hidden>12</span> <span>Group of records</span></li>
          </ul>
          {cats.size > 0 && (
            <ul className="el-list el-cats" aria-label="Categories">
              {[...cats].map(([id, label]) => (
                <li key={id}><i className="swatch" style={{ background: categoryColor(id) }} /> <span>{label}</span></li>
              ))}
            </ul>
          )}
          <p className="el-note">Size shows only how many records a group holds; it never shows severity or fatalities.</p>
        </div>
      )}
    </section>
  );
}
