import { useEntity } from "../data/runtime";
import { useStratum } from "../state/store";
import { CompareWorkspace } from "./CompareWorkspace";
import { CountryProfile } from "./CountryProfile";
import { EventInspector } from "./EventInspector";
import { InfrastructureInspector } from "./InfrastructureInspector";
import { IntelInspector } from "./IntelInspector";

/** Right panel: comparison workspace, an intelligence event, a seismic event, or the selected entity's profile. */
export function Inspector() {
  const rightPanel = useStratum((s) => s.rightPanel);
  const compareCount = useStratum((s) => s.compare.length);
  const selectedEvent = useStratum((s) => s.selectedEvent);
  const selectedIntel = useStratum((s) => s.selectedIntel);
  const id = useStratum((s) => s.selectedId);
  const entity = useEntity(id);
  if (rightPanel === "compare" && compareCount > 0) return <CompareWorkspace />;
  if (selectedIntel) return <IntelInspector selected={selectedIntel} />;
  if (selectedEvent) return <EventInspector selected={selectedEvent} />;
  if (entity?.kind === "infrastructure") return <InfrastructureInspector entity={entity} />;
  if (entity) return <CountryProfile entity={entity} />;
  return null;
}
