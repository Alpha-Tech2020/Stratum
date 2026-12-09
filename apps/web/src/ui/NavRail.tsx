import { getEngine } from "../globe/GlobeEngine";
import { useStratum, type LeftPanel } from "../state/store";
import { IconCatalogue, IconChart, IconGlobe, IconIntel, IconInvestigate, IconLayers, IconSearch, IconSources } from "./icons";

export function NavRail() {
  const leftPanel = useStratum((s) => s.leftPanel);
  const setLeftPanel = useStratum((s) => s.setLeftPanel);
  const focusSearch = useStratum((s) => s.focusSearch);
  const toggle = (p: Exclude<LeftPanel, null>) => setLeftPanel(leftPanel === p ? null : p);
  return (
    <nav className="rail" aria-label="Primary">
      <div className="rail-mark" title="STRATUM">S</div>
      <button className={`rail-btn ${leftPanel === "layers" ? "on" : ""}`} onClick={() => toggle("layers")} title="Layers" aria-label="Layers" aria-pressed={leftPanel === "layers"}>
        <IconLayers />
      </button>
      <button className={`rail-btn ${leftPanel === "analysis" ? "on" : ""}`} onClick={() => toggle("analysis")} title="Analysis: indicators, time and events" aria-label="Analysis" aria-pressed={leftPanel === "analysis"} data-testid="rail-analysis">
        <IconChart />
      </button>
      <button className={`rail-btn ${leftPanel === "intel" ? "on" : ""}`} onClick={() => toggle("intel")} title="Intelligence: event feed, window and filters" aria-label="Intelligence" aria-pressed={leftPanel === "intel"} data-testid="rail-intel">
        <IconIntel />
      </button>
      <button className={`rail-btn ${leftPanel === "investigate" ? "on" : ""}`} onClick={() => toggle("investigate")} title="Investigate: counts over time, comparison, coverage" aria-label="Investigate" aria-pressed={leftPanel === "investigate"} data-testid="rail-investigate">
        <IconInvestigate />
      </button>
      <button className={`rail-btn ${leftPanel === "catalogue" ? "on" : ""}`} onClick={() => toggle("catalogue")} title="Intelligence catalogue: indicators, coverage, methods" aria-label="Catalogue" aria-pressed={leftPanel === "catalogue"} data-testid="rail-catalogue">
        <IconCatalogue />
      </button>
      <button className={`rail-btn ${leftPanel === "sources" ? "on" : ""}`} onClick={() => toggle("sources")} title="Sources and licences" aria-label="Sources and licences" aria-pressed={leftPanel === "sources"}>
        <IconSources />
      </button>
      <button className="rail-btn" onClick={focusSearch} title="Search places ( / )">
        <IconSearch />
      </button>
      <div className="rail-spacer" />
      <button className="rail-btn" onClick={() => getEngine()?.home()} title="Planetary view">
        <IconGlobe />
      </button>
    </nav>
  );
}
