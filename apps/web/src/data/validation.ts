import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import catalogIndex from "@schema/catalog-index.schema.json";
import columnarPartition from "@schema/columnar-partition.schema.json";
import common from "@schema/common.schema.json";
import entity from "@schema/entity.schema.json";
import event from "@schema/event.schema.json";
import entityRegistryPartition from "@schema/entity-registry-partition.schema.json";
import eventCounts from "@schema/event-counts.schema.json";
import eventsPartition from "@schema/events-partition.schema.json";
import intelEvent from "@schema/intel-event.schema.json";
import layerManifest from "@schema/layer-manifest.schema.json";
import licenses from "@schema/licenses.schema.json";
import observation from "@schema/observation.schema.json";
import relationship from "@schema/relationship.schema.json";
import searchIndex from "@schema/search-index.schema.json";
import series from "@schema/series.schema.json";
import simulationOutput from "@schema/simulation-output.schema.json";
import sources from "@schema/sources.schema.json";
import variables from "@schema/variables.schema.json";

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
for (const s of [
  common, catalogIndex, entity, event, eventsPartition, layerManifest, licenses, observation, relationship, series, simulationOutput, sources,
  variables, columnarPartition, entityRegistryPartition, eventCounts, intelEvent, searchIndex,
]) {
  ajv.addSchema(s as object);
}

const BASE = "https://stratum.local/schema/";
export type SchemaName =
  | "catalog-index" | "layer-manifest" | "licenses" | "sources" | "variables" | "entity" | "observation" | "event"
  | "events-partition" | "series" | "relationship" | "simulation-output"
  | "columnar-partition" | "entity-registry-partition" | "event-counts" | "intel-event" | "search-index";

export class SchemaError extends Error {
  constructor(public readonly schema: SchemaName, public readonly where: string, public readonly details: string[]) {
    super(`${where} failed ${schema} validation: ${details.slice(0, 5).join("; ")}`);
    this.name = "SchemaError";
  }
}

/** Validate and narrow. Throws SchemaError with readable messages. */
export function validateAs<T>(schema: SchemaName, data: unknown, where: string): T {
  const fn = ajv.getSchema(`${BASE}${schema}.schema.json`);
  if (!fn) throw new Error(`schema ${schema} not registered`);
  if (!fn(data)) {
    throw new SchemaError(schema, where, (fn.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? ""}`.trim()));
  }
  return data as T;
}
