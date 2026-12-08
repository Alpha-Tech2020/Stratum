import { useEffect, useRef } from "react";
import { API_BASE } from "./config";
import { useStratum } from "./state/store";
import { GlobeView } from "./ui/GlobeView";
import { Inspector } from "./ui/Inspector";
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

  // In compact layout the inspector sheet and catalogue overlay compete for space:
  // selecting something closes the catalogue overlay.
  useEffect(() => {
    if (compact && selectedId) useStratum.getState().setLeftPanel(null);
  }, [compact, selectedId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !["INPUT", "TEXTAREA"].includes((e.target as HTMLElement).tagName)) {
        useStratum.getState().setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={`app ${leftPanel ? "with-left" : ""} ${selectedId ? "with-right" : ""} ${compact ? "compact" : ""}`}>
      <NavRail />
      {leftPanel && (
        <aside className="left" aria-label={leftPanel === "layers" ? "Layers" : "Sources and licences"}>
          <header>
            <h2>{leftPanel === "layers" ? "Layers" : "Sources & licences"}</h2>
            <button className="icon-btn" onClick={() => setLeftPanel(null)} aria-label="Collapse panel"><IconClose /></button>
          </header>
          {leftPanel === "layers" ? <LayerPanel /> : <SourcesPanel />}
        </aside>
      )}
      <main className="stage">
        <GlobeView creditRef={creditRef} />
        <div className="overlay-top">
          <SearchBox />
        </div>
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
