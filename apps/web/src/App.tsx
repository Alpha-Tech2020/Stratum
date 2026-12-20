import { lazy, Suspense, useEffect, useRef } from "react";
import { API_BASE } from "./config";
import { COMPACT_QUERY } from "./design/tokens";
import { getEngine } from "./globe/GlobeEngine";
import { useIntelEngine } from "./intel/useIntelEngine";
import { useStratum, type LeftPanel } from "./state/store";
import { AnalysisPanel } from "./ui/AnalysisPanel";
import { CataloguePanel } from "./ui/CataloguePanel";
import { DisplayPanel } from "./ui/DisplayPanel";
import { EventLegend } from "./ui/EventLegend";
import { GlobeView } from "./ui/GlobeView";
import { Inspector } from "./ui/Inspector";
import { IntelPanel } from "./ui/IntelPanel";
import { InvestigatePanel } from "./ui/InvestigatePanel";
import { LayerPanel } from "./ui/LayerPanel";
import { Legend } from "./ui/Legend";
import { MapControls } from "./ui/MapControls";
import { NavRail } from "./ui/NavRail";
import { TopBar } from "./ui/TopBar";
import { SheetGrabber } from "./ui/Sheet";
import { Splash } from "./ui/Splash";
import { SourcesPanel } from "./ui/SourcesPanel";
import { StatusBar } from "./ui/StatusBar";
import { Timeline } from "./ui/Timeline";
import { Tooltip } from "./ui/Tooltip";
import { IconClose } from "./ui/icons";
import { usePresence } from "./ui/primitives/Presence";
import { useTemporalEngine } from "./ui/temporal";
import { useGlobeInsets } from "./ui/useGlobeInsets";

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

/** Compact layout (portrait tablets, narrow windows): workspaces and the inspector become bottom sheets. */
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

/** Loaded when first opened: most visits never need it. */
const LazyResearch = lazy(() => import("./ui/research/ResearchPanel"));
const ResearchPanel = () => <Suspense fallback={<div className="panel-empty">Loading workspace…</div>}><LazyResearch /></Suspense>;

type Panel = Exclude<LeftPanel, null>;
const PANEL_TITLE: Record<Panel, string> = {
  layers: "Layers", analysis: "Analysis", intel: "Intelligence", investigate: "Investigate", research: "Research",
  catalogue: "Catalogue", sources: "Sources and licences", display: "Display",
};
const PANEL: Record<Panel, () => React.ReactElement> = {
  layers: LayerPanel, analysis: AnalysisPanel, intel: IntelPanel, investigate: InvestigatePanel, research: ResearchPanel,
  catalogue: CataloguePanel, sources: SourcesPanel, display: DisplayPanel,
};

function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useStratum.getState();
      if (e.key === "Escape") {
        // Innermost first: immersive mode, a selection, then the comparison, then the open panel.
        if (s.immersive) s.setImmersive(false);
        else if (s.selectedId || s.selectedEvent || s.selectedIntel) {
          s.setSelected(null);
          s.setSelectedEvent(null);
          s.setSelectedIntel(null);
        } else if (s.rightPanel === "compare" && s.compare.length) s.setRightPanel("inspector");
        else if (s.leftPanel) s.setLeftPanel(null);
      } else if (e.key === "h" || e.key === "H") getEngine()?.home();
      else if (e.key === "f" || e.key === "F") s.setImmersive(!s.immersive);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Workspaces with working state (feed scroll, filters, chart choices) worth keeping. */
const KEEP_MOUNTED = new Set<Panel>(["analysis", "intel", "investigate", "research"]);

/**
 * These workspaces stay mounted once opened (hidden when another is shown), so switching
 * between them keeps filters, scroll positions and tabs; nothing is reloaded.
 */
function Workspaces({ active }: { active: Panel | null }) {
  const visited = useRef(new Set<Panel>());
  for (const id of visited.current) if (id !== active && !KEEP_MOUNTED.has(id)) visited.current.delete(id);
  if (active) visited.current.add(active);
  return (
    <>
      {[...visited.current].map((id) => {
        const P = PANEL[id];
        return (
          <div key={id} className="ws" data-ws={id} hidden={id !== active}>
            <P />
          </div>
        );
      })}
    </>
  );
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
  const detent = useStratum((s) => s.sheetDetent);
  const selectedEvent = useStratum((s) => s.selectedEvent);
  const rightPanel = useStratum((s) => s.rightPanel);
  const compareCount = useStratum((s) => s.compare.length);
  const selectedIntel = useStratum((s) => s.selectedIntel);
  const immersive = useStratum((s) => s.immersive);
  const setSelected = useStratum((s) => s.setSelected);
  const rightOpen = !!selectedId || !!selectedEvent || !!selectedIntel || (rightPanel === "compare" && compareCount > 0);
  useApiHealth();
  useCompactLayout();
  useTemporalEngine();
  useIntelEngine();
  useKeyboard();
  useGlobeInsets();

  // Compact: the inspector sheet and a workspace sheet would compete for the same space,
  // so selecting something puts the workspace away. It stays mounted (state is kept) and
  // reopens from the rail where it was left.
  useEffect(() => {
    if (compact && rightOpen) useStratum.getState().setLeftPanel(null);
  }, [compact, rightOpen]);
  // A new sheet opens at the half detent, leaving the globe usable above it.
  useEffect(() => {
    useStratum.getState().setSheetDetent("half");
  }, [leftPanel, rightOpen]);

  const left = usePresence(leftPanel);
  const right = usePresence(rightOpen ? "open" : null);
  const panelTitle = left.value ? PANEL_TITLE[left.value] : "";

  const closeInspector = () => {
    const st = useStratum.getState();
    if (st.rightPanel === "compare") st.setRightPanel("inspector");
    setSelected(null);
    st.setSelectedEvent(null);
    st.setSelectedIntel(null);
  };

  // The globe fills the viewport; every other surface floats above it (ADR-039).
  return (
    <div className={`app ${leftPanel ? "with-left" : ""} ${leftPanel === "research" ? "wide-left" : ""} ${rightOpen ? "with-right" : ""} ${compact ? "compact" : ""} ${immersive ? "immersive" : ""}`}>
      <main className="stage">
        <GlobeView creditRef={creditRef} />
        <Tooltip />
      </main>
      <TopBar />
      <NavRail />
      <aside
        className="left glass"
        aria-label={panelTitle || "Workspace"}
        data-panel={left.value ?? undefined}
        data-presence={left.state}
        data-detent={detent}
        hidden={!left.value}
      >
        {compact && <SheetGrabber label={panelTitle} onDismiss={() => setLeftPanel(null)} />}
        <header>
          <h2>{panelTitle}</h2>
          <button className="icon-btn" onClick={() => setLeftPanel(null)} aria-label="Collapse panel"><IconClose /></button>
        </header>
        <Workspaces active={leftPanel ?? left.value} />
      </aside>
      {right.value && (
        <div className="insp-host glass" data-presence={right.state} data-detent={detent} hidden={!rightOpen}>
          {compact && rightOpen && <SheetGrabber label="inspector" onDismiss={closeInspector} />}
          <Inspector />
        </div>
      )}
      <div className="overlay-legends">
        <Legend />
        <EventLegend />
      </div>
      <MapControls />
      <Timeline />
      {catalogStatus === "error" && <div className="banner err" role="alert">{catalogError}</div>}
      {renderError && (
        <div className="banner err" role="alert">
          {renderError} <button className="banner-btn" onClick={() => window.location.reload()}>Reload</button>
        </div>
      )}
      <Splash />
      <StatusBar creditRef={creditRef} />
    </div>
  );
}
