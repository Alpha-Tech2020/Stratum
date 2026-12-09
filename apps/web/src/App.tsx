import { useEffect, useRef } from "react";
import { API_BASE } from "./config";
import { useStratum } from "./state/store";
import { GlobeView } from "./ui/GlobeView";
import { AnalysisPanel } from "./ui/AnalysisPanel";
import { CataloguePanel } from "./ui/CataloguePanel";
import { Inspector } from "./ui/Inspector";
import { IntelPanel } from "./ui/IntelPanel";
import { InvestigatePanel } from "./ui/InvestigatePanel";
import { useIntelEngine } from "./intel/useIntelEngine";
import { Legend } from "./ui/Legend";
import { useTemporalEngine, useTemporalSources } from "./ui/temporal";
import { Tooltip } from "./ui/Tooltip";
import { LayerPanel } from "./ui/LayerPanel";
import { NavRail } from "./ui/NavRail";
import { SearchBox } from "./ui/SearchBox";
import { SourcesPanel } from "./ui/SourcesPanel";
import { StatusBar } from "./ui/StatusBar";
import { Timeline } from "./ui/Timeline";
import { IconClose } from "./ui/icons";

function useApiHealth() {
  const setApiStatus = useStratum((s) => s.setApiStatus);
  useEffect(() => {
    if (!API_BASE) {
      setApiStatus("disabled");
      return;
    }
    let alive = true;
    const check = async () => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4000);
        const r = await fetch(`${API_BASE}/health`, { signal: ctrl.signal, headers: { Accept: "application/json" } });
        clearTimeout(timer);
        const isJson = (r.headers.get("content-type") ?? "").includes("application/json");
        const body = r.ok && isJson ? await r.json() : null;
        if (alive) setApiStatus(body?.service === "stratum-api" ? "online" : "offline");
      } catch {
        if (alive) setApiStatus("offline");
      }
    };
    check();
    const t = setInterval(check, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [setApiStatus]);
}

/** Compact layout: portrait tablets and narrow windows. Panels overlay the globe. */
const COMPACT_QUERY = "(max-width: 1100px) and (orientation: portrait), (max-width: 760px)";

function useCompactLayout() {
  const setCompact = useStratum((s) => s.setCompact);
  useEffect(() => {
    const mq = window.matchMedia(COMPACT_QUERY);
    const apply = () => setCompact(mq.matches);
    apply();
    if (mq.matches) useStratum.getState().setLeftPanel(null); // start with the globe unobstructed
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [setCompact]);
}

const PANEL_TITLE = {
  layers: "Layers", analysis: "Analysis", intel: "Intelligence", investigate: "Investigate", catalogue: "Catalogue", sources: "Sources and licences",
} as const;

/** Open the timeline the first time a temporal layer becomes active (wide layouts only). */
function useAutoTimeline() {
  const { years } = useTemporalSources();
  const has = years.length > 0;
  useEffect(() => {
    const s = useStratum.getState();
    if (has && !s.compact) s.setTimelineOpen(true);
  }, [has]);
}

export function App() {
  const creditRef = useRef<HTMLDivElement>(null);
  const leftPanel = useStratum((s) => s.leftPanel);
  const setLeftPanel = useStratum((s) => s.setLeftPanel);
  const selectedId = useStratum((s) => s.selectedId);
  const catalogStatus = useStratum((s) => s.catalogStatus);
  const catalogError = useStratum((s) => s.catalogError);
  const compact = useStratum((s) => s.compact);
  const renderError = useStratum((s) => s.renderError);
  useApiHealth();
  useCompactLayout();
  useTemporalEngine();
  useAutoTimeline();
  useIntelEngine();
  const selectedEvent = useStratum((s) => s.selectedEvent);
  const rightPanel = useStratum((s) => s.rightPanel);
  const compareCount = useStratum((s) => s.compare.length);
  const selectedIntel = useStratum((s) => s.selectedIntel);
  const rightOpen = !!selectedId || !!selectedEvent || !!selectedIntel || (rightPanel === "compare" && compareCount > 0);

  // In compact layout the inspector sheet and catalogue overlay compete for space:
  // selecting something closes the catalogue overlay.
  useEffect(() => {
    if (compact && rightOpen) useStratum.getState().setLeftPanel(null);
  }, [compact, rightOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !["INPUT", "TEXTAREA"].includes((e.target as HTMLElement).tagName)) {
        useStratum.getState().setSelected(null);
        useStratum.getState().setSelectedEvent(null);
        useStratum.getState().setSelectedIntel(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={`app ${leftPanel ? "with-left" : ""} ${rightOpen ? "with-right" : ""} ${compact ? "compact" : ""}`}>
      <NavRail />
      {leftPanel && (
        <aside className="left" aria-label={PANEL_TITLE[leftPanel]} data-panel={leftPanel}>
          <header>
            <h2>{PANEL_TITLE[leftPanel]}</h2>
            <button className="icon-btn" onClick={() => setLeftPanel(null)} aria-label="Collapse panel"><IconClose /></button>
          </header>
          {leftPanel === "layers" ? <LayerPanel />
            : leftPanel === "analysis" ? <AnalysisPanel />
              : leftPanel === "intel" ? <IntelPanel />
                : leftPanel === "investigate" ? <InvestigatePanel />
                  : leftPanel === "catalogue" ? <CataloguePanel /> : <SourcesPanel />}
        </aside>
      )}
      <main className="stage">
        <GlobeView creditRef={creditRef} />
        <div className="overlay-top">
          <SearchBox />
        </div>
        <div className="overlay-right">
          <Legend />
        </div>
        <Tooltip />
        {catalogStatus === "error" && <div className="banner err" role="alert">{catalogError}</div>}
        {renderError && (
          <div className="banner err" role="alert">
            {renderError} <button className="banner-btn" onClick={() => window.location.reload()}>Reload</button>
          </div>
        )}
        <Timeline />
      </main>
      <Inspector />
      <StatusBar creditRef={creditRef} />
    </div>
  );
}
