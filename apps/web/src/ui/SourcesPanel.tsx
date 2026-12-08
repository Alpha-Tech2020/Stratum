import { useStratum } from "../state/store";

const COMMERCIAL = { permitted: "Permitted", restricted: "Restricted", prohibited: "Prohibited", unknown: "Unknown" };

export function SourcesPanel() {
  const catalog = useStratum((s) => s.catalog);
  if (!catalog) return <div className="panel-empty">Loading…</div>;
  return (
    <div className="panel-body">
      <section className="group">
        <h3>Sources</h3>
        <ul className="reg">
          {catalog.sources.map((s) => {
            const lic = catalog.licenses.find((l) => l.id === s.license_id);
            return (
              <li key={s.id}>
                <a href={s.homepage} target="_blank" rel="noreferrer" className="reg-title">{s.name}</a>
                <div className="reg-sub">{s.publisher}{s.version ? ` · v${s.version}` : ""}</div>
                <div className="reg-sub">Licence: {lic?.name ?? s.license_id}</div>
                {s.notes && <p className="reg-note">{s.notes}</p>}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="group">
        <h3>Licence register</h3>
        <ul className="reg">
          {catalog.licenses.map((l) => (
            <li key={l.id}>
              <a href={l.url} target="_blank" rel="noreferrer" className="reg-title">{l.name}</a>
              <table className="kv">
                <tbody>
                  <tr><th>Commercial use</th><td className={`cu-${l.commercial_use}`}>{COMMERCIAL[l.commercial_use]}</td></tr>
                  <tr><th>Attribution</th><td>{l.attribution_required ? "Required" : "Not required"}</td></tr>
                  <tr><th>Share-alike</th><td>{l.share_alike ? "Yes" : "No"}</td></tr>
                  <tr><th>Verified</th><td>{l.verification.status === "verified" ? `Yes, ${l.verification.checked_at}` : "No"}</td></tr>
                </tbody>
              </table>
              {l.summary && <p className="reg-note">{l.summary}</p>}
              {l.verification.notes && <p className="reg-note">{l.verification.notes}</p>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
