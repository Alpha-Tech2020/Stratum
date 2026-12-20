import { useRef, useState } from "react";
import { download, fileSlug } from "../../files";
import { useResearch } from "../../research/store";
import { TEMPLATES } from "../../research/templates";
import { useStratum } from "../../state/store";
import { IconBack } from "../icons";
import { AnalysisTab } from "./AnalysisTab";
import { DesignTab } from "./DesignTab";
import { MapsTab } from "./MapsTab";
import { WriteUpTab } from "./WriteUpTab";

/**
 * Research workspace (ADR-045): an investigation from question to conclusion. Projects stay
 * in this browser. Statistics come from analysis/statistics.ts; text is only ever the
 * researcher's own or a template's question and method.
 */
export default function ResearchPanel() {
  const project = useResearch((s) => s.projects.find((p) => p.id === s.activeId));
  const saveError = useResearch((s) => s.saveError);
  return (
    <div className="panel-body research" data-testid="research-panel">
      {saveError && <p className="note rs-warn" role="alert">{saveError}</p>}
      {project ? <ProjectView key={project.id} id={project.id} /> : <ProjectList />}
    </div>
  );
}

function ProjectList() {
  const { projects, unreadable, open, add, remove, importJson } = useResearch();
  const catalog = useStratum((s) => s.catalog);
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const have = new Set(catalog?.variables.map((v) => v.id));
  return (
    <>
      <section className="group pad">
        <h3>Your investigations</h3>
        {projects.length === 0 && <p className="note">None yet. Start from a template below or an empty project. Projects are stored in this browser only.</p>}
        <ul className="rs-list">
          {projects.map((p) => (
            <li key={p.id}>
              <button className="rs-open" onClick={() => open(p.id)}><b>{p.title}</b><span className="note">{p.question || "No question yet"}</span></button>
              {confirm === p.id ? (
                <span className="rs-confirm">
                  <button className="chip" onClick={() => remove(p.id)}>Delete for good</button>
                  <button className="chip" onClick={() => setConfirm(null)}>Keep</button>
                </span>
              ) : <button className="link-btn" onClick={() => setConfirm(p.id)} aria-label={`Delete ${p.title}`}>Delete</button>}
            </li>
          ))}
        </ul>
        <div className="rs-actions">
          <button className="chip on" onClick={() => add()}>New investigation</button>
          <button className="chip" onClick={() => file.current?.click()}>Import project</button>
          <input ref={file} type="file" accept="application/json,.json" hidden aria-label="Project file" onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) setError(f.size > 5_000_000 ? "The file is larger than 5 MB." : importJson(await f.text()));
          }} />
        </div>
        {error && <p className="note rs-warn" role="alert">Import failed: {error}</p>}
        {unreadable > 0 && <p className="note rs-warn">{unreadable} stored {unreadable === 1 ? "entry" : "entries"} could not be read. The original data was set aside in this browser (key stratum.research.unreadable).</p>}
      </section>
      <section className="group pad">
        <h3>Templates</h3>
        <ul className="rs-list">
          {TEMPLATES.map((t) => {
            const missing = t.requires.filter((v) => !have.has(v));
            const why = t.unavailable ?? (catalog && missing.length ? `Needs data that is not in the catalogue: ${missing.join(", ")}.` : null);
            return (
              <li key={t.id} data-template={t.id}>
                <div className="rs-open"><b>{t.title}</b><span className="note">{t.question}</span>{why && <span className="note rs-warn">{why}</span>}</div>
                {why ? <span className="tag-off">Unavailable</span> : <button className="chip" disabled={!catalog} onClick={() => add({ ...t.project, title: t.title, question: t.question })}>Start</button>}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

const TABS = [["design", "Design"], ["analysis", "Analysis"], ["maps", "Maps"], ["write", "Write-up"]] as const;

function ProjectView({ id }: { id: string }) {
  const p = useResearch((s) => s.projects.find((x) => x.id === id))!;
  const update = useResearch((s) => s.update);
  const open = useResearch((s) => s.open);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("design");
  const set = (patch: Partial<typeof p>) => update(id, patch);
  return (
    <>
      <div className="pad rs-head">
        <button className="link-btn" onClick={() => open(null)}><IconBack /> All investigations</button>
        <button className="link-btn" onClick={() => download(`stratum-${fileSlug(p.title)}.json`, JSON.stringify(p, null, 2), "application/json")}>Export project</button>
      </div>
      <div className="pad">
        <input className="rs-title" value={p.title} onChange={(e) => set({ title: e.target.value })} aria-label="Research title" />
        <div className="seg" role="group" aria-label="Research stage">
          {TABS.map(([t, label]) => <button key={t} className={tab === t ? "on" : ""} aria-pressed={tab === t} onClick={() => setTab(t)}>{label}</button>)}
        </div>
      </div>
      {tab === "design" && <DesignTab p={p} set={set} />}
      {tab === "analysis" && <AnalysisTab p={p} set={set} />}
      {tab === "maps" && <MapsTab p={p} set={set} />}
      {tab === "write" && <WriteUpTab p={p} set={set} />}
    </>
  );
}
