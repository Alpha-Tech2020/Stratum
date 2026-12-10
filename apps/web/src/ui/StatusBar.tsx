import { formatAltitude, formatLat, formatLon } from "../format";
import { useStratum } from "../state/store";
import { IconSpinner } from "./icons";

/**
 * Footer: a quiet line under the floating chrome with pointer position, camera altitude,
 * data status, backend mode and imagery credits (attribution always stays visible,
 * immersive mode included). In compact layouts the credits get a row of their own,
 * outside every sheet (defect D3: credits used to float over the inspector sheet).
 */
export function StatusBar({ creditRef }: { creditRef: React.RefObject<HTMLDivElement | null> }) {
  const cursor = useStratum((s) => s.cursor);
  const height = useStratum((s) => s.cameraHeight);
  const layers = useStratum((s) => s.layers);
  const catalogStatus = useStratum((s) => s.catalogStatus);
  const api = useStratum((s) => s.apiStatus);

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
      <span className="sb-item mono sb-cursor" data-testid="cursor">
        {cursor ? `${formatLat(cursor.lat)}  ${formatLon(cursor.lon)}` : "—"}
      </span>
      <span className="sb-item mono" title="Camera altitude above the ellipsoid" data-testid="altitude">ALT {formatAltitude(height)}</span>
      <span className={`sb-item sb-dot ${dataLevel}`} data-testid="data-status" title="Layer status: details in the Layers panel">
        {loading > 0 || catalogStatus === "loading" ? <IconSpinner className="spin sb-spin" /> : null}
        {dataText}
      </span>
      <span
        className={`sb-item sb-dot sb-api ${api === "online" ? "ok" : api === "unknown" ? "warn" : "muted"}`}
        title={api === "disabled" ? "No backend configured: running entirely from bundled, validated data" : "STRATUM API /health"}
        data-testid="api-status"
      >
        {api === "disabled" ? "Static mode" : `API ${api}`}
      </span>
      <div className="sb-credits" ref={creditRef} data-testid="credits" />
    </footer>
  );
}
