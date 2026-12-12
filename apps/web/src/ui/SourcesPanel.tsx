import type { LayerManifest } from "../data/types";
import { useStratum } from "../state/store";

/** Third-party software whose licences ask for a notice in the product. */
export const SOFTWARE = [
  { name: "CesiumJS", licence: "Apache License 2.0", url: "https://github.com/CesiumGS/cesium/blob/main/LICENSE.md", note: "3D globe engine. Runs without Cesium ion: no ion token, imagery or terrain is used; the Cesium logo credit is the library's own." },
  { name: "Lucide icons", licence: "ISC License", url: "https://github.com/lucide-icons/lucide/blob/main/LICENSE", note: "Interface icons." },
  { name: "React, Zustand, Ajv", licence: "MIT License", url: "https://github.com/facebook/react/blob/main/LICENSE", note: "Interface framework, state and schema validation." },
];

/** Distinct attribution strings across all layer manifests, each with the layers that need it. */
export function attributions(manifests: LayerManifest[]): [string, string[]][] {
  const by = new Map<string, string[]>();
  for (const m of manifests) {
    const text = m.attribution?.trim();
    if (!text) continue;
    by.set(text, [...(by.get(text) ?? []), m.title]);
  }
  return [...by].sort((a, b) => a[0].localeCompare(b[0]));
}

const COMMERCIAL = { permitted: "Permitted", restricted: "Restricted", prohibited: "Prohibited", unknown: "Unknown" };

export function SourcesPanel() {
  const catalog = useStratum((s) => s.catalog);
  if (!catalog) return <div className="panel-empty">Loading…</div>;
  return (
    <div className="panel-body">
      <section className="group" data-testid="attribution-list">
        <h3>Attribution</h3>
        <p className="note pad">Every layer's required credit, whether or not the layer is shown. Credits for the imagery on screen also appear at the bottom of the window.</p>
        <ul className="reg">
          {attributions(catalog.manifests).map(([text, layers]) => (
            <li key={text}>
              <span className="reg-title">{text}</span>
              <div className="reg-sub">{layers.join(" · ")}</div>
            </li>
          ))}
        </ul>
      </section>
      <section className="group">
        <h3>Software</h3>
        <ul className="reg">
          {SOFTWARE.map((s) => (
            <li key={s.name}>
              <a href={s.url} target="_blank" rel="noreferrer" className="reg-title">{s.name}</a>
              <div className="reg-sub">{s.licence}</div>
              <p className="reg-note">{s.note}</p>
            </li>
          ))}
        </ul>
      </section>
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
