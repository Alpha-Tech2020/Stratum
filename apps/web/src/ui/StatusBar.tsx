import { formatAltitude, formatLat, formatLon } from "../format";
import { useStratum } from "../state/store";

export function StatusBar({ creditRef }: { creditRef: React.RefObject<HTMLDivElement | null> }) {
  const cursor = useStratum((s) => s.cursor);
  const height = useStratum((s) => s.cameraHeight);
  const layers = useStratum((s) => s.layers);
  const catalogStatus = useStratum((s) => s.catalogStatus);
  const api = useStratum((s) => s.apiStatus);
  const timelineOpen = useStratum((s) => s.timelineOpen);
  const toggleTimeline = useStratum((s) => s.toggleTimeline);

  const states = Object.values(layers);
  const loading = states.filter((l) => l.status === "loading").length;
  const errors = states.filter((l) => l.status === "error").length;
  const degraded = states.filter((l) => l.status === "degraded").length;
  const dataText =
    catalogStatus === "error" ? "Catalogue error"
      : catalogStatus === "loading" ? "Loading catalogue"
        : `${states.length} layers${loading ? ` · ${loading} loading` : ""}${degraded ? ` · ${degraded} partial` : ""}${errors ? ` · ${errors} unavailable` : ""}`;
  const dataLevel = errors || catalogStatus === "error" ? "err" : loading || degraded ? "warn" : "ok";

  return (
    <footer className="statusbar">
      <span className="sb-item mono" data-testid="cursor">
        {cursor ? `${formatLat(cursor.lat)}  ${formatLon(cursor.lon)}` : "—"}
      </span>
      <span className="sb-item mono" title="Camera altitude above the ellipsoid" data-testid="altitude">ALT {formatAltitude(height)}</span>
      <span className={`sb-item sb-dot ${dataLevel}`} data-testid="data-status">{dataText}</span>
      <span
        className={`sb-item sb-dot sb-api ${api === "online" ? "ok" : api === "unknown" ? "warn" : "muted"}`}
        title={api === "disabled" ? "No backend configured: running entirely from bundled, validated data" : "STRATUM API /health"}
        data-testid="api-status"
      >
        {api === "disabled" ? "Static mode" : `API ${api}`}
      </span>
      <button className={`sb-btn ${timelineOpen ? "on" : ""}`} onClick={toggleTimeline} aria-pressed={timelineOpen}>Timeline</button>
      <div className="sb-credits" ref={creditRef} />
    </footer>
  );
}
