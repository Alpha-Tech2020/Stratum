import { getEngine } from "../globe/GlobeEngine";
import { useStratum } from "../state/store";
import { IconGlobe, IconLayers, IconSearch, IconSources } from "./icons";

export function NavRail() {
  const leftPanel = useStratum((s) => s.leftPanel);
  const setLeftPanel = useStratum((s) => s.setLeftPanel);
  const focusSearch = useStratum((s) => s.focusSearch);
  const toggle = (p: "layers" | "sources") => setLeftPanel(leftPanel === p ? null : p);
  return (
    <nav className="rail" aria-label="Primary">
      <div className="rail-mark" title="STRATUM">S</div>
      <button className={`rail-btn ${leftPanel === "layers" ? "on" : ""}`} onClick={() => toggle("layers")} title="Layers and data catalogue" aria-pressed={leftPanel === "layers"}>
        <IconLayers />
      </button>
      <button className={`rail-btn ${leftPanel === "sources" ? "on" : ""}`} onClick={() => toggle("sources")} title="Sources and licences" aria-pressed={leftPanel === "sources"}>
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
