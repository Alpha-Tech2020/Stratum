/**
 * Contracts for spatial statistics that are NOT implemented (Moran's I, local indicators of
 * spatial association, clustering, distance and accessibility models). Types only: nothing here
 * runs and the interface does not offer these methods. An implementation takes explicit weights,
 * because the result depends on how "neighbour" is defined, and must report that definition.
 */
export interface SpatialWeights {
  /** For example "shared land border" or "5 nearest label points". Shown with every result. */
  definition: string;
  /** Row-standardised weights: entity id -> neighbour id -> weight. Islands may have none. */
  rows: ReadonlyMap<string, ReadonlyMap<string, number>>;
}

export interface SpatialStatistic<Out> {
  id: "morans-i" | "lisa" | "clusters" | "distance" | "accessibility";
  label: string;
  /** Same refusal contract as analysis/statistics.ts: a reason instead of a misleading number. */
  run(values: ReadonlyMap<string, number>, weights: SpatialWeights): import("../analysis/statistics").Result<Out>;
}
