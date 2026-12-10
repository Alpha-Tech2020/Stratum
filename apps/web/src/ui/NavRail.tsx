import { getEngine } from "../globe/GlobeEngine";
import { useStratum, type LeftPanel } from "../state/store";
import { IconCatalogue, IconChart, IconDisplay, IconGlobe, IconIntel, IconInvestigate, IconLayers, IconSearch, IconSources } from "./icons";

type Panel = Exclude<LeftPanel, null>;
interface Item {
  id: Panel;
  label: string;
  hint: string;
  Icon: React.ComponentType;
  testId?: string;
}

/** Workspaces, in the order an analysis usually runs: what is shown, what it means, what happened. */
const WORKSPACES: Item[] = [
  { id: "layers", label: "Layers", hint: "Map layers, opacity and status", Icon: IconLayers },
  { id: "analysis", label: "Analysis", hint: "Indicators, time and events", Icon: IconChart, testId: "rail-analysis" },
  { id: "intel", label: "Intelligence", hint: "Event feed, window and filters", Icon: IconIntel, testId: "rail-intel" },
  { id: "investigate", label: "Investigate", hint: "Counts over time, comparison, coverage", Icon: IconInvestigate, testId: "rail-investigate" },
  { id: "catalogue", label: "Catalogue", hint: "Indicators, coverage and methods", Icon: IconCatalogue, testId: "rail-catalogue" },
];
const REFERENCE: Item[] = [
  { id: "sources", label: "Sources and licences", hint: "Attribution, licences and verification", Icon: IconSources, testId: "rail-sources" },
  { id: "display", label: "Display", hint: "Visual mode, graphics quality and motion", Icon: IconDisplay, testId: "rail-display" },
];

/** STRATUM mark: three strata over a horizon (original; no third-party branding). */
function Mark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.4" opacity="0.55" />
      <path d="M4.2 9.2h15.6M3 12.6h18M4.2 16h15.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M9 9.2h6" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function NavRail() {
  const leftPanel = useStratum((s) => s.leftPanel);
  const setLeftPanel = useStratum((s) => s.setLeftPanel);
  const focusSearch = useStratum((s) => s.focusSearch);
  const toggle = (p: Panel) => setLeftPanel(leftPanel === p ? null : p);
  const btn = (it: Item) => (
    <button
      key={it.id}
      className={`rail-btn ${leftPanel === it.id ? "on" : ""}`}
      onClick={() => toggle(it.id)}
      aria-label={it.label}
      aria-pressed={leftPanel === it.id}
      data-tip={`${it.label} — ${it.hint}`}
      data-testid={it.testId}
    >
      <it.Icon />
    </button>
  );
  return (
    <nav className="rail" aria-label="Primary">
      <div className="rail-mark" title="STRATUM"><Mark /></div>
      <button className="rail-btn" onClick={focusSearch} aria-label="Search" data-tip="Search places, ports and chokepoints  ( / )">
        <IconSearch />
      </button>
      <div className="rail-sep" aria-hidden />
      {WORKSPACES.map(btn)}
      <div className="rail-spacer" />
      {REFERENCE.map(btn)}
      <button className="rail-btn" onClick={() => getEngine()?.home()} aria-label="Planetary view" data-tip="Planetary view  ( H )" data-testid="rail-home">
        <IconGlobe />
      </button>
    </nav>
  );
}
