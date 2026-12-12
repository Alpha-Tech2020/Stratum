import { getEngine } from "../globe/GlobeEngine";
import { useStratum } from "../state/store";
import { IconCompass, IconExitImmersive, IconImmersive, IconMinus, IconOrbit, IconPlus, IconRecentre } from "./icons";

/**
 * Globe navigation, lower right above the timeline: compass (north up), zoom, planetary
 * view and immersive mode. Every control drives the camera through the engine's short,
 * interruptible flights; mouse, trackpad and touch navigation on the globe are unchanged.
 */
export function MapControls() {
  const heading = useStratum((s) => s.cameraHeading);
  const immersive = useStratum((s) => s.immersive);
  const setImmersive = useStratum((s) => s.setImmersive);
  const autoRotate = useStratum((s) => s.autoRotate);
  const setAutoRotate = useStratum((s) => s.setAutoRotate);
  const motion = useStratum((s) => s.motion);
  const north = Math.abs(((heading + 180) % 360) - 180) < 1;
  return (
    <div className="map-controls" role="group" aria-label="Globe navigation" data-testid="map-controls">
      <button
        className="glass-btn round compass"
        onClick={() => getEngine()?.resetNorth()}
        aria-label={north ? "Facing north" : `Turn north up (heading ${heading}°)`}
        title="North up"
        data-testid="compass"
      >
        <span style={{ transform: `rotate(${-heading}deg)` }}><IconCompass /></span>
      </button>
      <div className="glass capsule">
        <button className="cap-btn" onClick={() => getEngine()?.zoomBy(0.55)} aria-label="Zoom in" data-testid="zoom-in"><IconPlus /></button>
        <button className="cap-btn" onClick={() => getEngine()?.zoomBy(1.8)} aria-label="Zoom out" data-testid="zoom-out"><IconMinus /></button>
      </div>
      <button className="glass-btn round" onClick={() => getEngine()?.home()} aria-label="Planetary view" title="Planetary view  ( H )" data-testid="rail-home">
        <IconRecentre />
      </button>
      {immersive && motion !== "reduce" && (
        <button
          className={`glass-btn round ${autoRotate ? "on" : ""}`}
          onClick={() => setAutoRotate(!autoRotate)}
          aria-pressed={autoRotate}
          aria-label="Slow rotation"
          title="Slow planetary rotation (stops when you touch the globe)"
          data-testid="auto-rotate"
        >
          <IconOrbit />
        </button>
      )}
      <button
        className={`glass-btn round ${immersive ? "on" : ""}`}
        onClick={() => setImmersive(!immersive)}
        aria-pressed={immersive}
        aria-label={immersive ? "Exit immersive mode" : "Immersive mode"}
        title={immersive ? "Exit immersive mode  ( Esc )" : "Immersive mode: hide panels  ( F )"}
        data-testid="immersive"
      >
        {immersive ? <IconExitImmersive /> : <IconImmersive />}
      </button>
    </div>
  );
}
