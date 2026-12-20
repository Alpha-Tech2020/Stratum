import { useEntityName } from "../../data/runtime";
import { download, fileSlug } from "../../files";
import { dataCitations, toMarkdown } from "../../research/report";
import { useStratum } from "../../state/store";
import { Text, type TabProps } from "./fields";

/** Recorded results, the researcher's own text, the bibliography and the report. */
export function WriteUpTab({ p, set }: TabProps) {
  const catalog = useStratum((s) => s.catalog);
  const name = useEntityName();
  return (
    <>
      <section className="group pad">
        <h3>Recorded results</h3>
        {!p.results.length && <p className="note">None yet: use “Record result” in Analysis. A recorded result keeps its numbers and data release even if the data is updated later.</p>}
        {p.results.map((r) => (
          <details key={r.id} className="defn">
            <summary>{r.title}</summary>
            <p className="note">Recorded {r.at.slice(0, 10)}; {r.release}. <button className="link-btn" onClick={() => set({ results: p.results.filter((x) => x.id !== r.id) })}>Remove</button></p>
            <table className="kv"><tbody>{r.rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
          </details>
        ))}
      </section>
      <section className="group pad">
        <h3>Writing</h3>
        <Text label="Notes" value={p.notes} onChange={(notes) => set({ notes })} />
        <Text label="Interpretation" value={p.interpretation} onChange={(interpretation) => set({ interpretation })} rows={4} hint="What do the results mean? Which other explanations are possible?" />
        <Text label="Conclusion" value={p.conclusion} onChange={(conclusion) => set({ conclusion })} hint="Is the hypothesis supported, and how far can that be generalised?" />
        <Text label="Bibliography" value={p.bibliography} onChange={(bibliography) => set({ bibliography })} hint="Your own sources, one per line. Data citations are added below." />
        {catalog && <ul className="rs-notes">{dataCitations(p, catalog).map((c) => <li key={c}>{c}</li>)}</ul>}
        <div className="rs-actions"><button className="chip on" disabled={!catalog} onClick={() => catalog && download(`stratum-${fileSlug(p.title)}.md`, toMarkdown(p, catalog, name), "text/markdown")}>Download report (Markdown)</button></div>
      </section>
    </>
  );
}
