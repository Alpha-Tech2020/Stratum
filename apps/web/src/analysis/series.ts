import type { SeriesDoc, Variable } from "../data/types";

export interface ResolvedValue {
  value: number;
  /** The year the value actually describes (may differ from the requested year). */
  year: number;
}

/**
 * Read access to one variable's annual observations. Values are exactly what the source
 * published: a missing (entity, year) is `null` and is never interpolated or filled.
 */
export class Series {
  readonly variable: Variable;
  readonly years: number[];
  private readonly pos: Map<number, number>;
  private readonly rows: Map<string, (number | null)[]>;
  private obsYears?: number[];
  private all?: number[];

  constructor(doc: SeriesDoc, variable: Variable) {
    if (doc.variable !== variable.id) throw new Error(`series ${doc.variable} does not match variable ${variable.id}`);
    this.variable = variable;
    this.years = doc.times.map(Number);
    this.pos = new Map(this.years.map((y, i) => [y, i]));
    this.rows = new Map(Object.entries(doc.values));
  }

  get entityIds(): string[] {
    return [...this.rows.keys()];
  }

  row(entityId: string): (number | null)[] | undefined {
    return this.rows.get(entityId);
  }

  /** The observation for exactly this year, or null. */
  value(entityId: string, year: number): number | null {
    const i = this.pos.get(year);
    if (i === undefined) return null;
    return this.rows.get(entityId)?.[i] ?? null;
  }

  /**
   * Latest observation at or before `year`, labelled with its own year. Used only where
   * the UI says so explicitly ("latest available"); the globe shows exact years only.
   */
  latestAtOrBefore(entityId: string, year: number): ResolvedValue | null {
    const row = this.rows.get(entityId);
    if (!row) return null;
    for (let i = this.years.length - 1; i >= 0; i--) {
      if (this.years[i]! > year) continue;
      const v = row[i];
      if (v !== null && v !== undefined) return { value: v, year: this.years[i]! };
    }
    return null;
  }

  latest(entityId: string): ResolvedValue | null {
    return this.latestAtOrBefore(entityId, Number.POSITIVE_INFINITY);
  }

  /** Previous observation strictly before `year` (for "change since previous observation"). */
  previous(entityId: string, year: number): ResolvedValue | null {
    return this.latestAtOrBefore(entityId, year - 1);
  }

  /** Years in which at least one entity has an observation. */
  observationYears(): number[] {
    if (!this.obsYears) {
      this.obsYears = this.years.filter((_, i) => [...this.rows.values()].some((r) => r[i] !== null));
    }
    return this.obsYears;
  }

  /** Years with an observation for one entity. */
  entityYears(entityId: string): number[] {
    const row = this.rows.get(entityId);
    return row ? this.years.filter((_, i) => row[i] !== null) : [];
  }

  /** Number of entities with an observation in `year`. */
  coverage(year: number): number {
    const i = this.pos.get(year);
    if (i === undefined) return 0;
    let n = 0;
    for (const r of this.rows.values()) if (r[i] !== null) n++;
    return n;
  }

  /**
   * The most recent year with reasonable coverage: at least `share` of the entities that
   * appear in the series. Recent years are often sparse, so "latest year" alone would show
   * a mostly empty map.
   */
  latestWellCoveredYear(share = 0.6): number | null {
    const target = Math.ceil(this.rows.size * share);
    const years = this.observationYears();
    for (let i = years.length - 1; i >= 0; i--) if (this.coverage(years[i]!) >= target) return years[i]!;
    // No year reaches the target: the latest year with the highest coverage.
    let best: number | null = null;
    for (const y of years) if (best === null || this.coverage(y) >= this.coverage(best)) best = y;
    return best;
  }

  /** All observed values (every entity and year), e.g. to fix a colour scale across years. */
  allValues(): number[] {
    if (!this.all) {
      const out: number[] = [];
      for (const r of this.rows.values()) for (const v of r) if (v !== null) out.push(v);
      this.all = out;
    }
    return this.all;
  }
}
