import { JulianDate } from "cesium";
import { useState } from "react";
import { MOTION_PREFS, QUALITIES, SUNLIGHTS, VISUAL_MODES, type MotionPref, type Sunlight } from "../design/preferences";
import { getEngine, NIGHT_LAYER } from "../globe/GlobeEngine";
import { MODES, QUALITY } from "../globe/presentation";
import { useStratum } from "../state/store";
import { IconMoon, IconSun, IconTelescope } from "./icons";

const MODE_ICON = { cinematic: IconSun, analytical: IconTelescope, night: IconMoon } as const;
const MOTION_LABEL: Record<MotionPref, string> = { system: "System", reduce: "Reduced", full: "Full" };
const SUNLIGHT_LABEL: Record<Sunlight, string> = { presentation: "Key light", solar: "Solar time" };

/**
 * Display: how the globe and interface look and move. Nothing here changes data, layer
 * choices, selection or time (ADR-035).
 */
export function DisplayPanel() {
  const mode = useStratum((s) => s.visualMode);
  const quality = useStratum((s) => s.quality);
  const motion = useStratum((s) => s.motion);
  const setMode = useStratum((s) => s.setVisualMode);
  const setQuality = useStratum((s) => s.setQuality);
  const setMotion = useStratum((s) => s.setMotion);
  const night = useStratum((s) => s.layers[NIGHT_LAYER]);
  const nightLights = useStratum((s) => s.nightLights);
  const setNightLights = useStratum((s) => s.setNightLights);
  const sunlight = useStratum((s) => s.sunlight);
  const setSunlight = useStratum((s) => s.setSunlight);
  const countryLabels = useStratum((s) => s.countryLabels);
  const setCountryLabels = useStratum((s) => s.setCountryLabels);
  const [, bump] = useState(0);
  const eng = getEngine();
  const sun = eng ? JulianDate.toDate(eng.sunTime) : null;
  const sunText = sun ? `${sun.toISOString().slice(0, 16).replace("T", " ")} UTC` : "—";
  const systemReduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  return (
    <div className="panel-body display-panel" data-testid="display-panel">
      <section className="group">
        <h3>Visual mode</h3>
        <div className="mode-cards" role="radiogroup" aria-label="Visual mode">
          {VISUAL_MODES.map((m) => {
            const Icon = MODE_ICON[m];
            return (
              <button key={m} role="radio" aria-checked={mode === m} className={`mode-card ${mode === m ? "on" : ""}`} onClick={() => setMode(m)} data-mode={m}>
                <span className="mode-swatch" data-mode={m} aria-hidden><Icon /></span>
                <span className="mode-name">{MODES[m].label}</span>
              </button>
            );
          })}
        </div>
        <p className="note pad">{MODES[mode].description}</p>
        <dl className="kv-list pad">
          {MODES[mode].lighting && (
            <>
              <dt>Lighting</dt>
              <dd>
                <div className="seg seg-fill" role="radiogroup" aria-label="Lighting">
                  {SUNLIGHTS.map((s) => (
                    <button key={s} role="radio" aria-checked={sunlight === s} className={sunlight === s ? "on" : ""} onClick={() => setSunlight(s)}>
                      {SUNLIGHT_LABEL[s]}
                    </button>
                  ))}
                </div>
                {sunlight === "presentation" ? (
                  <span className="dd-note">
                    A fixed light from behind the viewer, so the side you look at is in daylight. Presentation only: it is not
                    where the Sun is.
                  </span>
                ) : (
                  <>
                    <span className="mono">{sunText}</span>{" "}
                    <button className="link-btn" onClick={() => { if (eng) { eng.sunTime = JulianDate.now(); eng.viewer.clock.currentTime = eng.sunTime; eng.viewer.scene.requestRender(); bump((n) => n + 1); } }}>
                      Update to now
                    </button>
                    <span className="dd-note">The Sun's real position at this time (not live). The imagery is a composite, not a view of current conditions.</span>
                  </>
                )}
              </dd>
            </>
          )}
          {MODES[mode].nightLights !== "off" && (
            <>
              <dt>Night lights</dt>
              <dd>
                {MODES[mode].nightLights === "night-side" && (
                  <label className="check-row night-toggle">
                    <span className="check"><input type="checkbox" checked={nightLights} onChange={(e) => setNightLights(e.target.checked)} aria-label="Show night lights on the night side" /><span /></span>
                    <span>Show on the night side</span>
                  </label>
                )}
                {(MODES[mode].nightLights === "full" || nightLights) && <>
                {night?.status === "error" ? <span className="st-error">Unavailable: {night.message}. Showing the darkened basemap.</span>
                  : night?.status === "ready" ? <span>NASA Black Marble 2016 composite (not live)</span>
                    : night?.status === "loading" ? <span className="st-loading">Loading</span> : <span className="muted">Not loaded</span>}
                </>}
                <span className="dd-note">NASA GIBS imagery, loaded from NASA only when shown.</span>
              </dd>
            </>
          )}
          <dt>Country names</dt>
          <dd>
            <label className="check-row">
              <span className="check"><input type="checkbox" checked={countryLabels} onChange={(e) => setCountryLabels(e.target.checked)} aria-label="Show country names on the globe" /><span /></span>
              <span>Show on the globe</span>
            </label>
            <span className="dd-note">Larger countries first; more names appear as you zoom in.</span>
          </dd>
        </dl>
      </section>

      <section className="group">
        <h3>Graphics quality</h3>
        <div className="seg seg-fill pad" role="radiogroup" aria-label="Graphics quality">
          {QUALITIES.map((q) => (
            <button key={q} role="radio" aria-checked={quality === q} className={quality === q ? "on" : ""} onClick={() => setQuality(q)}>
              {QUALITY[q].label}
            </button>
          ))}
        </div>
        <p className="note pad">{QUALITY[quality].description}</p>
        <p className="note pad">
          Quality changes only when you choose it: STRATUM does not switch settings by itself, so the picture never shifts
          mid-task.
        </p>
      </section>

      <section className="group">
        <h3>Motion</h3>
        <div className="seg seg-fill pad" role="radiogroup" aria-label="Motion">
          {MOTION_PREFS.map((m) => (
            <button key={m} role="radio" aria-checked={motion === m} className={motion === m ? "on" : ""} onClick={() => setMotion(m)}>
              {MOTION_LABEL[m]}
            </button>
          ))}
        </div>
        <p className="note pad">
          {motion === "system"
            ? `Follows the device setting (currently ${systemReduced ? "reduced" : "full"}).`
            : motion === "reduce"
              ? "Panels appear without sliding and the camera moves directly to its destination."
              : "Panel transitions and camera flights are animated."}
        </p>
      </section>

      <section className="group">
        <h3>Keyboard</h3>
        <dl className="kv-list pad keys">
          <dt><kbd>⌘K</kbd> <kbd>/</kbd></dt><dd>Search</dd>
          <dt><kbd>F</kbd></dt><dd>Immersive mode (Esc leaves it)</dd>
          <dt><kbd>H</kbd></dt><dd>Planetary view</dd>
          <dt><kbd>Esc</kbd></dt><dd>Leave immersive mode, then close the inspector, then the panel</dd>
          <dt><kbd>↑</kbd> <kbd>↓</kbd> <kbd>Enter</kbd></dt><dd>Choose a search result</dd>
        </dl>
      </section>
    </div>
  );
}
