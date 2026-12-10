import { useEffect, useState } from "react";
import { useStratum } from "../state/store";
import { usePresence } from "./primitives/Presence";
import { IconSpinner } from "./icons";

const COUNTRIES = "ne-admin0-countries";

/**
 * Start-up activity, until the catalogue and country boundaries are in: a small capsule
 * under the top bar (the globe stays visible and usable). Names what is loading (no
 * invented percentages), never takes pointer input, and gives way after 20 s whatever
 * happens: the layer panel then shows any problem in detail.
 */
export function Splash() {
  const catalog = useStratum((s) => s.catalogStatus);
  const countries = useStratum((s) => s.layers[COUNTRIES]?.status);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setExpired(true), 20_000);
    return () => clearTimeout(t);
  }, []);
  const done = expired || catalog === "error" || (catalog === "ready" && countries !== undefined && countries !== "loading" && countries !== "idle");
  const p = usePresence(done ? null : "loading", 440);
  if (!p.value) return null;
  const step = catalog !== "ready" ? "Reading the data catalogue" : "Loading country boundaries";
  return (
    <div className="splash" data-presence={p.state} role="status" aria-live="polite" data-testid="splash">
      <IconSpinner className="spin" />
      <span className="splash-step">{step}</span>
    </div>
  );
}
