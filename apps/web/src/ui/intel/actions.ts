import type { GeoEntity } from "../../data/types";
import { entityRegistry } from "../../data/runtime";
import { getEngine } from "../../globe/GlobeEngine";
import { isIntelLayer } from "../../intel/filter";
import { useStratum } from "../../state/store";

/** Open the Intelligence feed filtered to one country, showing `layers` if none is shown. */
export function openFeedFor(countryId: string, layers: string[] = []) {
  const st = useStratum.getState();
  const shown = (st.catalog?.manifests ?? []).some((m) => isIntelLayer(m) && st.layers[m.id]?.visible);
  if (!shown) for (const id of layers) st.setLayer(id, { visible: true });
  st.resetIntelFilter();
  st.setIntelFilter({ countries: [countryId] });
  st.setLeftPanel("intel");
}

/**
 * Show an infrastructure asset: switch its layer on, frame it, and select it once the
 * layer has contributed its entities to the registry (gives up if the layer fails).
 */
export function showAsset(layerId: string, e: GeoEntity) {
  const st = useStratum.getState();
  st.setLayer(layerId, { visible: true });
  if (e.label_point) getEngine()?.flyToLocation(e.label_point[0], e.label_point[1]);
  if (entityRegistry.get(e.id)) return st.setSelected(e.id);
  const unsub = useStratum.subscribe((s) => {
    if (entityRegistry.get(e.id)) {
      unsub();
      s.setSelected(e.id);
    } else if (s.layers[layerId]?.status === "error" || !s.layers[layerId]?.visible) unsub();
  });
}
