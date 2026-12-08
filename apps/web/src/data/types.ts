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
  type: "static" | "snapshot" | "period" | "series";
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
    format: "tms" | "xyz" | "wmts" | "geojson" | "stratum-entities";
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
