import { useCountries, useEntityName } from "../../data/runtime";
import type { ResearchProject } from "../../research/project";
import { TOPICS, useIndicatorVariables } from "../indicators";

export interface TabProps {
  p: ResearchProject;
  set(patch: Partial<ResearchProject>): void;
}

export function Text({ label, value, onChange, rows = 3, hint }: { label: string; value: string; onChange(v: string): void; rows?: number; hint?: string }) {
  return (
    <label className="field rs-field">
      <span>{label}</span>
      <textarea value={value} rows={rows} onChange={(e) => onChange(e.target.value)} placeholder={hint} />
    </label>
  );
}

export function VariableSelect({ label, value, onChange }: { label: string; value: string; onChange(id: string): void }) {
  const { variables } = useIndicatorVariables();
  return (
    <label className="field rs-field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {!variables.some((v) => v.id === value) && <option value={value}>{value} (not in the catalogue)</option>}
        {TOPICS.map(([t, l]) => (
          <optgroup key={t} label={l}>{variables.filter((v) => v.topic === t).map((v) => <option key={v.id} value={v.id}>{v.short_label}, {v.unit}</option>)}</optgroup>
        ))}
      </select>
    </label>
  );
}

/** A list of countries as removable chips plus a select to add one. */
export function CountryPicker({ ids, onChange, max }: { ids: string[]; onChange(ids: string[]): void; max?: number }) {
  const countries = useCountries();
  const name = useEntityName();
  return (
    <div className="chip-row rs-chips">
      {ids.map((id) => <button key={id} className="chip on" onClick={() => onChange(ids.filter((x) => x !== id))} aria-label={`Remove ${name(id)}`}><span>{name(id)}</span> ×</button>)}
      {(max === undefined || ids.length < max) && (
        <select value="" onChange={(e) => e.target.value && onChange([...ids, e.target.value])} aria-label="Add country">
          <option value="">+ Country</option>
          {countries.filter((c) => !ids.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
    </div>
  );
}
