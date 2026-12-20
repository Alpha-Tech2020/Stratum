import { useState } from "react";
import { entityRegistry, seriesStore, useEntityName } from "../../data/runtime";
import { getEngine } from "../../globe/GlobeEngine";
import { areaLabel, newId, studyIds, type SavedMap, type StudyArea } from "../../research/project";
import { INDICATOR_LAYER, useStratum } from "../../state/store";
import { useIndicatorVariables } from "../indicators";
import { CLASS_TEXT, exportMap } from "../mapExport";
import type { TabProps } from "./fields";

/** Put a saved map back: indicator, year, scale, classes, study area and view. */
async function restore(m: SavedMap) {
  const st = useStratum.getState();
  st.setIndicator(m.indicator);
  st.setScale(m.scale);
  st.setClassification(m.classification);
  st.setStudyArea(m.area.kind === "world" ? null : studyIds(m.area, entityRegistry.countries()));
  st.setYear(m.year);
  if (m.view) getEngine()?.flyToLocation(m.view.lon, m.view.lat, m.view.height);
  await seriesStore.load(m.indicator);
}

export function MapsTab({ p, set }: TabProps) {
  const name = useEntityName();
  const { variables } = useIndicatorVariables();
  const indicator = useStratum((s) => (s.layers[INDICATOR_LAYER]?.visible ? s.indicator : null));
  const year = useStratum((s) => s.time.year);
  const [error, setError] = useState<string | null>(null);
  const label = (id: string) => variables.find((v) => v.id === id)?.short_label ?? id;
  const ready = indicator !== null && year !== null;
  const save = () => {
    if (!ready) return;
    const st = useStratum.getState();
    const area: StudyArea = st.studyArea ? { kind: "countries", ids: st.studyArea } : { kind: "world" };
    set({ maps: [...p.maps, { id: newId(), title: `${label(indicator)}, ${year}`, note: "", indicator, year, scale: st.scale, classification: st.classification, area, view: getEngine()?.viewpoint() ?? null }] });
  };
  const edit = (id: string, patch: Partial<SavedMap>) => set({ maps: p.maps.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  const attempt = (job: Promise<void>) => {
    setError(null);
    job.catch((e: unknown) => setError((e as Error).message));
  };
  return (
    <section className="group pad">
      <p className="note">Set up the map with the legend (classes, scale, year), then save it here. A saved map keeps its settings, not a picture; export it to get one.</p>
      <div className="rs-actions"><button className="chip on" disabled={!ready} onClick={save}>Save the current map</button>{!ready && <span className="note">Show an indicator first (Analysis, “Map x” or “Map y”).</span>}</div>
      {error && <p className="note rs-warn" role="alert">{error}</p>}
      <ul className="rs-list rs-maps">
        {p.maps.map((m) => (
          <li key={m.id}>
            <div className="rs-open">
              <input value={m.title} onChange={(e) => edit(m.id, { title: e.target.value })} aria-label="Map title" />
              <input value={m.note} onChange={(e) => edit(m.id, { note: e.target.value })} placeholder="Annotation printed on the exported map" aria-label="Map annotation" />
              <span className="note">{label(m.indicator)}, {m.year}; {CLASS_TEXT[m.classification.method]}; {m.area.kind === "countries" ? `${m.area.ids.length} countries` : areaLabel(m.area, name)}</span>
              <div className="rs-actions">
                <button className="chip" onClick={() => attempt(restore(m))}>Show</button>
                <button className="chip" onClick={() => attempt(exportSaved(m))}>Export PNG</button>
                <button className="link-btn" onClick={() => set({ maps: p.maps.filter((x) => x.id !== m.id) })}>Remove</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Restore the map, wait for its data, layer and camera, then export exactly that view. */
async function exportSaved(m: SavedMap) {
  await restore(m);
  const start = performance.now();
  for (;;) {
    const st = useStratum.getState();
    const layer = st.layers[INDICATOR_LAYER];
    if (layer?.status === "error") throw new Error(layer.message ?? "The map layer failed to load.");
    if (layer?.status === "ready" && !st.cameraFlying && seriesStore.get(m.indicator)) break;
    if (performance.now() - start > 60_000) throw new Error("The map did not finish loading, so it was not exported.");
    await new Promise((r) => setTimeout(r, 100));
  }
  // Imagery is background: wait for it, but not for ever (a remote service may be unreachable).
  for (let i = 0; i < 100 && !getEngine()?.imagerySettled(); i++) await new Promise((r) => setTimeout(r, 100));
  await exportMap({ title: m.title, note: m.note });
}
