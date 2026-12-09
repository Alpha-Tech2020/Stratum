import type { ColumnarDoc } from "./types";

/**
 * Expand a "columnar/1" partition (schema/columnar-partition.schema.json) to its records.
 * Mirrors packages/stratum-core/src/stratum_core/columnar.py `expand` exactly: constants
 * are copied into every record; a column value of null means the field is absent;
 * dictionary columns hold indices into `dicts[field]`; `item_dicts` columns hold arrays of
 * indices; dotted field names set nested properties. Throws on any inconsistency.
 */
export class ColumnarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ColumnarError";
  }
}

function copy<T>(v: T): T {
  if (Array.isArray(v)) return v.map(copy) as T;
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) o[k] = copy(x);
    return o as T;
  }
  return v;
}

function setPath(target: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split(".");
  let cur = target;
  for (const p of parts.slice(0, -1)) {
    if (!cur[p] || typeof cur[p] !== "object") cur[p] = {};
    cur = cur[p] as Record<string, unknown>;
  }
  cur[parts.at(-1)!] = value;
}

const isIndex = (v: unknown, n: number) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < n;

export function expandColumnar<T>(doc: ColumnarDoc): T[] {
  const n = doc.count;
  const dicts = doc.dicts ?? {};
  const itemDicts = new Set(doc.item_dicts ?? []);
  for (const f of itemDicts) if (!(f in dicts)) throw new ColumnarError(`item dictionary ${f} is missing`);
  const fields = Object.keys(doc.columns);
  for (const f of fields) if (doc.columns[f]!.length !== n) throw new ColumnarError(`column ${f} has ${doc.columns[f]!.length} values for count ${n}`);
  for (const f of Object.keys(dicts)) if (!(f in doc.columns)) throw new ColumnarError(`dictionary ${f} has no column`);
  const out: T[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const rec = copy(doc.constants) as Record<string, unknown>;
    for (const f of fields) {
      let v = doc.columns[f]![i];
      if (v === null || v === undefined) continue;
      if (itemDicts.has(f)) {
        const table = dicts[f]!;
        if (!Array.isArray(v) || !v.every((j) => isIndex(j, table.length))) throw new ColumnarError(`column ${f}[${i}] holds an index outside its item dictionary`);
        v = (v as number[]).map((j) => copy(table[j]));
      } else if (f in dicts) {
        const table = dicts[f]!;
        if (!isIndex(v, table.length)) throw new ColumnarError(`column ${f}[${i}] index ${String(v)} outside its dictionary`);
        v = copy(table[v as number]);
      }
      setPath(rec, f, v);
    }
    out[i] = rec as T;
  }
  return out;
}
