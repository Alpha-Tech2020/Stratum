/**
 * TypeScript mirrors of the JSON Schemas in /schema. The schemas are the source of truth:
 * every payload is validated at runtime (see validation.ts) before it is typed as below.
 */
export type DataClass = "observed" | "estimated" | "reference" | "simulated";
export type EntityKind =
  | "adm0" | "adm1" | "adm2" | "locality" | "infrastructure" | "maritime_zone" | "disputed_area" | "grouping" | "natural_feature"
  | "organisation" | "actor";
/** How closely a coded point represents where something happened (common.schema.json#/$defs/geo_precision). */
export type GeoPrecision =
  | "exact" | "near" | "settlement" | "adm2" | "adm1" | "approximate" | "country" | "international" | "unknown";
export type TimePrecision = "year" | "month" | "week" | "day" | "second";
export type BBox = [west: number, south: number, east: number, north: number];

export type TimeRef =
  | { instant: string; precision?: TimePrecision }
  | { start: string; end: string; precision?: TimePrecision };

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
  category: "basemap" | "imagery" | "boundaries" | "infrastructure" | "environment" | "economy" | "geopolitics" | "events" | "simulation" | "reference";
  data_class: DataClass;
  representation: { type: "raster" | "vector" | "network" | "timeseries" | "table"; geometry?: "point" | "line" | "polygon" | "mixed" };
  encoding: {
    format:
      | "tms" | "xyz" | "wmts" | "geojson" | "stratum-entities" | "stratum-series" | "stratum-events"
      | "stratum-intel-events" | "stratum-entity-registry" | "stratum-relationships" | "stratum-event-counts";
    /** Intelligence event layers: the STRATUM categories and how each is derived from the provider's coding. */
    event_categories?: EventCategory[];
    /** Relationship layers: definition and methodology of each predicate. */
    relationship_types?: RelationshipType[];
    limitations?: string[];
    dedup?: { method: string; input_records: number; output_records: number };
    filter?: Record<string, unknown>;
    adapter?: "usgs-earthquake-geojson";
    /** Choropleth layers recolour this polygon layer's geometry instead of shipping their own. */
    geometry_layer?: string;
    variables?: string[];
    partitions?: Partition[];
    url?: string;
    tiling?: { scheme: "geographic" | "webmercator"; min_level: number; max_level: number; tile_size?: number; file_extension?: string };
    /** Raster presentation hints: where an image layer is drawn, never what it says. */
    imagery?: {
      /** Globe tile level below which the layer is not drawn (a regional layer over a planetary one). */
      min_display_level?: number;
      /** Source colour meaning "no observation", drawn transparent (e.g. ocean in a land-only mosaic). */
      no_data_color?: string;
      /** Colour distance (0-1) within which pixels count as no_data_color. */
      no_data_tolerance?: number;
    };
    geometry_path?: string;
    entities_path?: string;
    observations_path?: string;
    /** Compact name index (search without loading the layer). */
    search_path?: string;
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
  aliases?: string[];
  location_precision?: GeoPrecision;
  attributes?: Record<string, unknown>;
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
  role: "series" | "events" | "intel-events" | "entities" | "crosswalks" | "relationships" | "counts";
  variable?: string;
  entity_kind?: EntityKind;
  subject_id?: string;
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

export interface EventCategory {
  id: string;
  label: string;
  derivation: string;
}

export interface RelationshipType {
  predicate: string;
  label: string;
  definition: string;
  methodology: string;
  directed: boolean;
  unit?: string;
  denominator?: string;
  missing?: string;
  not_to_be_read_as: string;
}

/** Mirrors schema/columnar-partition.schema.json ("columnar/1"). */
export interface ColumnarDoc {
  layer_id: string;
  key: string;
  format: "columnar/1";
  record_schema: "intel-event" | "relationship";
  count: number;
  constants: Record<string, unknown>;
  dicts?: Record<string, unknown[]>;
  item_dicts?: string[];
  columns: Record<string, unknown[]>;
}

export type EvidenceStatus = "documented" | "preliminary" | "reported" | "disputed" | "inferred";
export type RevisionStatus = "final" | "preliminary" | "under_review" | "revised" | "retracted";

/** Mirrors schema/intel-event.schema.json (intel-event/1.0). */
export interface IntelEvent {
  schema_version: "intel-event/1.0";
  id: string;
  provider_id: string;
  provider_event_id: string;
  category: string;
  subcategory?: string;
  source_classification: { scheme: string; code: string; label?: string };
  title: string;
  summary?: string;
  /** When it happened, as precisely as the provider knows. */
  occurred: TimeRef;
  occurred_basis?: string;
  /** When the earliest source reporting it was published. */
  published?: string;
  /** When the provider first saw it (UTC). */
  first_seen?: string;
  /** When the provider last changed the record. */
  provider_updated?: string;
  /** Live records only: when STRATUM fetched it (bundled records carry this in the manifest). */
  retrieved_at?: string;
  location: {
    point?: [number, number];
    precision: GeoPrecision;
    precision_basis?: string;
    name?: string;
    country_id?: string;
  };
  entities?: { id: string; role: string }[];
  unresolved?: { scheme: string; code: string; name?: string; role?: string; reason: string }[];
  evidence_status: EvidenceStatus;
  revision_status: RevisionStatus;
  sources: { citation?: string; publisher?: string; title?: string; published?: string; url?: string }[];
  reported_source_count?: number;
  dedup?: { method: string; key: string; merged: string[] };
  relation_keys?: Record<string, string>;
  data_class: DataClass;
  license_id: string;
  attribution: string;
  attributes?: Record<string, unknown>;
}

/** Mirrors schema/relationship.schema.json. */
export interface Relationship {
  id?: string;
  subject_id: string;
  predicate: string;
  object_id: string;
  valid_time?: TimeRef;
  weight?: number;
  unit?: string;
  data_class: DataClass;
  source_id: string;
  method?: string;
  attributes?: Record<string, unknown>;
}

export interface Crosswalk {
  scheme: string;
  label: string;
  source_id: string;
  method: string;
  mappings: Record<string, string>;
  ambiguous: { code: string; name?: string; candidates: string[]; reason: string }[];
  unmatched: { code: string; name?: string; reason: string }[];
}

/** Mirrors schema/entity-registry-partition.schema.json. */
export interface RegistryPartitionDoc {
  layer_id: string;
  key: string;
  entities?: GeoEntity[];
  crosswalks?: Crosswalk[];
}

/** Mirrors schema/event-counts.schema.json: counts[entity] = [[timeIndex, categoryIndex, n], ...]. */
export interface EventCountsDoc {
  layer_id: string;
  key: string;
  resolution: "day" | "month" | "year";
  times: string[];
  categories: { id: string; label: string }[];
  counts: Record<string, [number, number, number][]>;
  data_class: DataClass;
  source_id: string;
  definition: string;
}
