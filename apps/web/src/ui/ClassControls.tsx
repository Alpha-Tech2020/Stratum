import { useEffect, useState } from "react";
import { CONTINUOUS, MAX_CLASSES, MIN_CLASSES, parseBreaks, type Classification } from "../analysis/classify";
import { useStratum } from "../state/store";
import { exportMap } from "./mapExport";

/** Map classification and export, under the choropleth legend. */
export function ClassControls({ title, ready }: { title: string; ready: boolean }) {
  const c = useStratum((s) => s.classification);
  const set = useStratum((s) => s.setClassification);
  const area = useStratum((s) => s.studyArea);
  const setArea = useStratum((s) => s.setStudyArea);
  // "custom" is chosen before any limits exist, so the choice is local until they are valid
  const [method, setMethod] = useState<Classification["method"]>(c.method);
  const [text, setText] = useState(c.method === "custom" ? c.breaks.join(", ") : "");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setMethod(c.method);
    if (c.method === "custom") setText(c.breaks.join(", "));
  }, [c]);

  const choose = (m: Classification["method"]) => {
    setMethod(m);
    setError(null);
    if (m === "continuous") set(CONTINUOUS);
    else if (m !== "custom") set({ method: m, classes: c.method === "quantile" || c.method === "equal" ? c.classes : 5 });
  };
  const apply = () => {
    const r = parseBreaks(text);
    if ("error" in r) return setError(r.error);
    setError(null);
    set({ method: "custom", breaks: r.breaks });
  };
  const save = () => {
    setError(null);
    exportMap({ title }).catch((e: unknown) => setError(`Export failed: ${(e as Error).message}`));
  };
  return (
    <div className="lg-class">
      <div className="lg-class-row">
        <select value={method} onChange={(e) => choose(e.target.value as Classification["method"])} aria-label="Map classes">
          <option value="continuous">Unclassed</option>
          <option value="quantile">Quantiles</option>
          <option value="equal">Equal intervals</option>
          <option value="custom">Custom limits</option>
        </select>
        {(c.method === "quantile" || c.method === "equal") && method === c.method && (
          <select value={c.classes} onChange={(e) => set({ method: c.method, classes: Number(e.target.value) })} aria-label="Number of classes">
            {Array.from({ length: MAX_CLASSES - MIN_CLASSES + 1 }, (_, i) => MIN_CLASSES + i).map((n) => <option key={n} value={n}>{n} classes</option>)}
          </select>
        )}
        <button className="chip" onClick={save} disabled={!ready} title="Save the map with title, legend, year and sources">Export PNG</button>
      </div>
      {method === "custom" && (
        <form className="lg-class-row" onSubmit={(e) => { e.preventDefault(); apply(); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Limits, e.g. 1000, 5000, 20000" aria-label="Class limits" />
          <button className="chip" type="submit">Apply</button>
        </form>
      )}
      {area && (
        <div className="lg-row">Study area: {area.length} {area.length === 1 ? "country" : "countries"} <button className="link-btn" onClick={() => setArea(null)}>Show all</button></div>
      )}
      {error && <div className="lg-err" role="alert">{error}</div>}
    </div>
  );
}
