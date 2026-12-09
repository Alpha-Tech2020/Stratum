import { IntelFeed } from "./intel/IntelFeed";
import { IntelDatasets, IntelFilters, IntelWindowControls } from "./intel/IntelControls";

/** Intelligence workspace: datasets, event window, filters and the chronological feed. */
export function IntelPanel() {
  return (
    <div className="intel-panel" data-testid="intel-panel">
      <IntelDatasets />
      <IntelWindowControls />
      <IntelFilters />
      <IntelFeed />
    </div>
  );
}
