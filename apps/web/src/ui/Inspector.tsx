import { useStratum } from "../state/store";
import { CompareWorkspace } from "./CompareWorkspace";
import { CountryProfile } from "./CountryProfile";
import { EventInspector } from "./EventInspector";

/** Right panel: comparison workspace, a seismic event, or the selected country's profile. */
export function Inspector() {
  const rightPanel = useStratum((s) => s.rightPanel);
  const compareCount = useStratum((s) => s.compare.length);
  const selectedEvent = useStratum((s) => s.selectedEvent);
  const id = useStratum((s) => s.selectedId);
  const entity = useStratum((s) => (id ? s.entities.get(id) : undefined));
  if (rightPanel === "compare" && compareCount > 0) return <CompareWorkspace />;
  if (selectedEvent) return <EventInspector selected={selectedEvent} />;
  if (entity) return <CountryProfile entity={entity} />;
  return null;
}
