import { useLayoutEffect, useRef, useState } from "react";
import { useStratum, type Workspace } from "../state/store";
import { IconChart, IconGlobe, IconIntel, IconInvestigate, IconResearch, IconSettings } from "./icons";
import { SearchBox } from "./SearchBox";

interface Seg {
  id: Workspace;
  label: string;
  hint: string;
  Icon: React.ComponentType;
  testId: string;
}

/** Only workspaces that exist (ADR-039): no placeholders for future phases. */
const WORKSPACES: Seg[] = [
  { id: "explore", label: "Explore", hint: "The globe, its layers and country profiles", Icon: IconGlobe, testId: "ws-explore" },
  { id: "intel", label: "Intelligence", hint: "Event feed, window and filters", Icon: IconIntel, testId: "rail-intel" },
  { id: "analysis", label: "Analysis", hint: "Indicators, time and events", Icon: IconChart, testId: "rail-analysis" },
  { id: "investigate", label: "Investigate", hint: "Counts over time, comparison, coverage", Icon: IconInvestigate, testId: "rail-investigate" },
  { id: "research", label: "Research", hint: "Investigations: question, statistics, maps and write-up", Icon: IconResearch, testId: "rail-research" },
];

/** STRATUM mark: a globe with three strata (original drawing; no third-party branding). */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden className="mark">
      <circle cx="14" cy="14" r="11.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M4.6 10h18.8M2.9 14h22.2M4.6 18h18.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
      <path d="M14 2.8c3.2 3 4.9 6.9 4.9 11.2S17.2 22.2 14 25.2C10.8 22.2 9.1 18.3 9.1 14S10.8 5.8 14 2.8Z" stroke="currentColor" strokeWidth="1.2" opacity="0.7" />
      <path d="M10.5 10h7" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Workspace selector: a segmented control whose selected capsule slides between segments.
 * Choosing a workspace opens its panel; choosing the current one again shows or hides it.
 */
function WorkspaceSwitcher({ compact }: { compact: boolean }) {
  const workspace = useStratum((s) => s.workspace);
  const leftPanel = useStratum((s) => s.leftPanel);
  const setWorkspace = useStratum((s) => s.setWorkspace);
  const setLeftPanel = useStratum((s) => s.setLeftPanel);
  const ref = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const b = el.querySelector<HTMLElement>(`[data-ws="${workspace}"]`);
      if (b) setPill({ x: b.offsetLeft, w: b.offsetWidth });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [workspace, compact]);

  const choose = (w: Workspace) => {
    if (w !== workspace) setWorkspace(w);
    else if (w !== "explore") setLeftPanel(leftPanel === w ? null : w);
  };

  return (
    <nav className="ws-switch glass" aria-label="Primary" ref={ref}>
      {pill && <span className="ws-pill" style={{ transform: `translateX(${pill.x}px)`, width: pill.w }} aria-hidden />}
      {WORKSPACES.map((w) => (
        <button
          key={w.id}
          data-ws={w.id}
          className={`ws-seg ${workspace === w.id ? "on" : ""}`}
          aria-current={workspace === w.id ? "page" : undefined}
          aria-label={w.label}
          aria-expanded={w.id === "explore" ? undefined : leftPanel === w.id}
          title={w.hint}
          data-testid={w.testId}
          onClick={() => choose(w.id)}
        >
          <w.Icon />
          <span className="ws-label">{w.label}</span>
        </button>
      ))}
    </nav>
  );
}

/** Floating top navigation: wordmark, workspaces, search and display settings. No window chrome. */
export function TopBar() {
  const compact = useStratum((s) => s.compact);
  const leftPanel = useStratum((s) => s.leftPanel);
  const setLeftPanel = useStratum((s) => s.setLeftPanel);
  return (
    <header className="topbar">
      <div className="brand" aria-label="STRATUM, planetary intelligence">
        <Mark />
        <span className="wordmark">STRATUM</span>
        <span className="brand-sub">Planetary Intelligence</span>
      </div>
      <WorkspaceSwitcher compact={compact} />
      <div className="top-tools">
        <SearchBox />
        <button
          className={`glass-btn ${leftPanel === "display" ? "on" : ""}`}
          onClick={() => setLeftPanel(leftPanel === "display" ? null : "display")}
          aria-label="Display"
          aria-pressed={leftPanel === "display"}
          title="Display: visual mode, graphics quality and motion"
          data-testid="rail-display"
        >
          <IconSettings />
        </button>
      </div>
    </header>
  );
}
