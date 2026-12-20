import { REGION_SCHEMES, regionsOf, type RegionScheme } from "../../analysis/economy";
import { useCountries } from "../../data/runtime";
import themes from "../../research/themes.json";
import { useIndicatorVariables } from "../indicators";
import { CountryPicker, Text, type TabProps } from "./fields";

/** Question, hypothesis, themes, study area and method. */
export function DesignTab({ p, set }: TabProps) {
  const countries = useCountries();
  const { variables } = useIndicatorVariables();
  const areaValue = p.area.kind === "region" ? `${p.area.scheme}|${p.area.region}` : p.area.kind;
  const suggested = new Set((themes.groups.flatMap((g) => g.themes) as { id: string; variables?: string[] }[]).filter((t) => p.themes.includes(t.id)).flatMap((t) => t.variables ?? []));
  return (
    <section className="group pad">
      <Text label="Research question" value={p.question} onChange={(question) => set({ question })} rows={2} />
      <Text label="Hypothesis" value={p.hypothesis} onChange={(hypothesis) => set({ hypothesis })} rows={2} hint="What do you expect to find, before looking at the result?" />
      <div className="field rs-field">
        <span>Type of study</span>
        <div className="seg" role="group" aria-label="Type of study">
          <button className={p.method === "association" ? "on" : ""} aria-pressed={p.method === "association"} onClick={() => set({ method: "association" })}>Association of two variables</button>
          <button className={p.method === "change" ? "on" : ""} aria-pressed={p.method === "change"} onClick={() => set({ method: "change" })}>Change over time</button>
        </div>
      </div>
      {p.method === "association" ? (
        <>
          <label className="field rs-field">
            <span>Study area</span>
            <select value={areaValue} aria-label="Study area" onChange={(e) => {
              const [scheme, region] = e.target.value.split("|");
              set({ area: region ? { kind: "region", scheme: scheme as RegionScheme, region } : scheme === "countries" ? { kind: "countries", ids: [] } : { kind: "world" } });
            }}>
              <option value="world">World</option>
              <option value="countries">Chosen countries</option>
              {REGION_SCHEMES.map((s) => (
                <optgroup key={s.id} label={s.label}>{[...regionsOf(s.id, countries)].map(([r, ids]) => <option key={r} value={`${s.id}|${r}`}>{r} ({ids.length})</option>)}</optgroup>
              ))}
            </select>
          </label>
          {p.area.kind === "countries" && <CountryPicker ids={p.area.ids} onChange={(ids) => set({ area: { kind: "countries", ids } })} />}
        </>
      ) : (
        <div className="field rs-field"><span>Countries followed (up to 6)</span><CountryPicker ids={p.countries} max={6} onChange={(ids) => set({ countries: ids })} /></div>
      )}
      <Text label="Methodology" value={p.methodology} onChange={(methodology) => set({ methodology })} rows={5} hint="Data, year or period, transformations, tests, and why they suit the question." />
      <div className="field rs-field">
        <span>Research themes</span>
        {themes.groups.map((g) => (
          <details key={g.id} className="defn" open={g.themes.some((t) => p.themes.includes(t.id))}>
            <summary>{g.label}</summary>
            <div className="chip-row rs-chips">
              {g.themes.map((t) => {
                const on = p.themes.includes(t.id);
                return <button key={t.id} className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => set({ themes: on ? p.themes.filter((x) => x !== t.id) : [...p.themes, t.id] })}><span>{t.label}</span></button>;
              })}
            </div>
          </details>
        ))}
        {suggested.size > 0 && <p className="note">Indicators tagged with these themes: {variables.filter((v) => suggested.has(v.id)).map((v) => v.short_label).join(", ")}.</p>}
      </div>
    </section>
  );
}
