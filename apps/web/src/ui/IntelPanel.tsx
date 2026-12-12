import { IntelFeed } from "./intel/IntelFeed";
import { IntelDatasets, IntelFilters, IntelWindowControls } from "./intel/IntelControls";
import { useStratum } from "../state/store";

/**
 * Intelligence workspace: datasets, filters and the chronological feed. The event window
 * is set on the timeline; in compact layouts the timeline gives way to the sheet, so the
 * window controls appear in the sheet instead (never both at once).
 */
export function IntelPanel() {
  const compact = useStratum((s) => s.compact);
  return (
    <div className="intel-panel" data-testid="intel-panel">
      <IntelDatasets />
      {compact && <IntelWindowControls />}
      <IntelFilters />
      <IntelFeed />
    </div>
  );
}
