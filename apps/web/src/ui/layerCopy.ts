import type { LayerManifest } from "../data/types";
import {
  IconActivity, IconBoundaries, IconChart, IconConflict, IconDocumented, IconImage, IconMedia, IconMoon, IconPort, IconRoute, IconTerrain,
} from "./icons";

/**
 * Interface copy for layer rows: a short name and a one-line subtitle (presentation only;
 * the manifest title stays the accessible name and appears in the details). Layers not
 * listed fall back to their manifest title and description.
 */
const COPY: Record<string, { name: string; sub: string; Icon: React.ComponentType }> = {
  "ucdp-candidate-events": { name: "UCDP Candidate", sub: "Preliminary conflict records", Icon: IconConflict },
  "ucdp-ged-events": { name: "UCDP GED", sub: "Documented conflict events", Icon: IconDocumented },
  "gdelt-events-7d": { name: "GDELT", sub: "Media-reported events, machine-coded", Icon: IconMedia },
  "usgs-earthquakes-m6": { name: "Earthquakes M6+", sub: "Significant seismic activity since 1990", Icon: IconActivity },
  "usgs-earthquakes-live": { name: "Earthquakes M4.5+", sub: "USGS feed, past 30 days", Icon: IconActivity },
  "ne-ports": { name: "Ports", sub: "Natural Earth port locations", Icon: IconPort },
  "eia-oil-chokepoints": { name: "Chokepoints", sub: "Oil transit chokepoints and routes", Icon: IconRoute },
  "ne-admin0-countries": { name: "Countries", sub: "Boundaries, hover and selection", Icon: IconBoundaries },
  "wdi-indicators": { name: "Indicators", sub: "World Bank WDI choropleth", Icon: IconChart },
  "natural-earth-ii": { name: "Shaded relief", sub: "Natural Earth II, bundled", Icon: IconTerrain },
  "nasa-blue-marble": { name: "Blue Marble", sub: "NASA true colour, planetary scale", Icon: IconImage },
  "nasa-blue-marble-bathymetry": { name: "Ocean depth", sub: "NASA shaded bathymetry, open ocean only", Icon: IconImage },
  "landsat-weld-2000": { name: "Landsat mosaic", sub: "Regional detail on land, year 2000", Icon: IconImage },
  "nasa-black-marble": { name: "Night lights", sub: "NASA Black Marble, 2016 composite", Icon: IconMoon },
};

export function layerCopy(m: LayerManifest): { name: string; sub: string; Icon: React.ComponentType } {
  const c = COPY[m.id];
  if (c) return c;
  const sub = (m.description ?? "").split(/(?<=\.)\s/)[0] ?? "";
  return { name: m.title, sub, Icon: IconImage };
}

/** Panel sections: related catalogue categories shown together, in reading order. */
export const LAYER_SECTIONS: { label: string; categories: string[] }[] = [
  { label: "Conflict and events", categories: ["geopolitics", "events"] },
  { label: "Infrastructure", categories: ["infrastructure"] },
  { label: "Boundaries and indicators", categories: ["boundaries", "economy", "environment", "simulation"] },
  { label: "Imagery", categories: ["imagery", "basemap"] },
];
