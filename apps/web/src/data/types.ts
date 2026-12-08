/**
 * TypeScript mirrors of the JSON Schemas in /schema. The schemas are the source of truth:
 * every payload is validated at runtime (see validation.ts) before it is typed as below.
 */
export type DataClass = "observed" | "estimated" | "reference" | "simulated";
export type EntityKind =
  | "adm0" | "adm1" | "adm2" | "locality" | "infrastructure" | "maritime_zone" | "disputed_area" | "grouping" | "natural_feature";
export type BBox = [west: number, south: number, east: number, north: number];

export type TimeRef =
  | { instant: string; precision?: "year" | "month" | "day" | "second" }
  | { start: string; end: string; precision?: "year" | "month" | "day" | "second" };

export interface TemporalExtent {
  type: "static" | "snapshot" | "period" | "series" | "rolling";
  /** ISO 8601 duration of a rolling window ending now (type "rolling"). */
  window?: string;
  reference_date?: string;
  start?: string;
  end?: string;
  resolution?: string;
  notes?: string;
}

export interface LayerManifest {
  schema_version: "1.0";
  id: string;
  title: string;
  description?: string;
  category: "basemap" | "imagery" | "boundaries" | "infrastructure" | "environment" | "economy" | "geopolitics" | "events" | "simulation";
  data_class: DataClass;
  representation: { type: "raster" | "vector" | "network" | "timeseries"; geometry?: "point" | "line" | "polygon" | "mixed" };
  encoding: {
    format: "tms" | "xyz" | "wmts" | "geojson" | "stratum-entities" | "stratum-series" | "stratum-events";
    adapter?: "usgs-earthquake-geojson";
    /** Choropleth layers recolour this polygon layer's geometry instead of shipping their own. */
    geometry_layer?: string;
    variables?: string[];
    partitions?: Partition[];
    url?: string;
    tiling?: { scheme: "geographic" | "webmercator"; min_level: number; max_level: number; tile_size?: number; file_extension?: string };
    geometry_path?: string;
    entities_path?: string;
    observations_path?: string;
  };
  access: { mode: "bundled" | "api" | "remote_client"; notes?: string };
  entity_kind?: EntityKind;
  source_ids: string[];
  license_ids: string[];
  temporal: TemporalExtent;
  provenance?: {
    /** Ingestion metadata: when the pipeline last retrieved its inputs. */
    retrieved_at?: string;
    /** Release date of the upstream dataset version. */
    source_published?: string;
    source_version?: string;
    source_url?: string;
    pipeline?: string;
    inputs?: { url: string; sha256: string; bytes: number; retrieved_at: string }[];
    query?: Record<string, string | number | boolean>;
    entity_matching?: {
      method: string;
      matched: number;
      excluded_aggregates?: number;
      overrides?: { code: string; entity_id: string; reason: string }[];
      unmatched: { code: string; name: string; reason: string }[];
    };
    artefacts?: { path: string; sha256: string; bytes: number; role?: string }[];
  };
  display: { default_visible: boolean; default_opacity: number; z_index: number; stroke?: string; fill?: string };
  attribution: string;
}

export interface License {
  id: string;
  name: string;
  spdx?: string;
  url: string;
  commercial_use: "permitted" | "restricted" | "prohibited" | "unknown";
  attribution_required: boolean;
  share_alike: boolean;
  summary?: string;
  verification: { status: "verified" | "unverified"; checked_at: string; evidence_url?: string; notes?: string };
}

export interface Source {
  id: string;
  name: string;
  publisher: string;
  homepage: string;
  license_id: string;
  version?: string;
  citation?: string;
  notes?: string;
}

export interface GeoEntity {
  id: string;
  kind: EntityKind;
  name: string;
  names?: Record<string, string>;
  status?: string;
  identifiers: Record<string, string>;
  parent_ids?: string[];
  valid_from?: string;
  valid_to?: string;
  classification?: Record<string, string | null>;
  bbox?: BBox;
  focus_bbox?: BBox;
  label_point?: [number, number];
  source_id: string;
  notes?: string;
}

export interface Observation {
  id?: string;
  entity_id: string;
  variable: string;
  label?: string;
  value: number | string | boolean | null;
  unit?: string;
  time: TimeRef;
  data_class: DataClass;
  source_id: string;
  retrieved_at?: string;
  method?: string;
  notes?: string;
}

export interface CatalogIndex {
  schema_version: "1.0";
  generated_by: string;
  layers: { id: string; manifest: string }[];
}

export interface Partition {
  key: string;
  path: string;
  role: "series" | "events";
  variable?: string;
  start?: string;
  end?: string;
  /** Observations (non-null cells) or events in the partition. */
  records?: number;
  entities?: number;
  first_observation?: string;
  last_observation?: string;
}

export type ScaleKind = "linear" | "log";

/** Mirrors schema/variables.schema.json. */
export interface Variable {
  id: string;
  label: string;
  short_label: string;
  unit: string;
  source_unit?: string;
  topic: "economy" | "demographics" | "environment";
  source_id: string;
  source_code: string;
  source_url?: string;
  license_id: string;
  data_class: DataClass;
  data_class_rationale?: string;
  periodicity: "annual";
  definition: string;
  methodology?: string;
  limitations?: string;
  source_organization?: string;
  aggregation_method?: string;
  notes?: string[];
  format: { kind: "currency_usd" | "percent" | "count" | "density" | "mass_mt" | "number"; decimals?: number };
  display: { palette: "sequential" | "diverging"; scales: ScaleKind[]; default_scale: ScaleKind; center?: number; domain?: [number, number] };
  comparison: { difference: "absolute_and_percent" | "percentage_points"; indexable: boolean };
}

/** Mirrors schema/series.schema.json (encoding stratum-series). */
export interface SeriesDoc {
  layer_id: string;
  variable: string;
  unit: string;
  data_class: DataClass;
  source_id: string;
  precision: "year";
  times: string[];
  values: Record<string, (number | null)[]>;
}

/** Mirrors schema/event.schema.json. */
export interface StratumEvent {
  id: string;
  type: string;
  time: TimeRef;
  entity_ids?: string[];
  location?: [number, number];
  data_class: DataClass;
  source_id: string;
  attributes?: Record<string, unknown>;
}

export interface EventsPartitionDoc {
  layer_id: string;
  key: string;
  events: StratumEvent[];
}
