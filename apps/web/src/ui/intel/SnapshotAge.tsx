import { snapshotAge } from "../../intel/freshness";

/** Age of a bundled snapshot, stated as not live; amber once older than the dataset's update cycle. */
export function SnapshotAge({ iso, staleAfterDays = 14 }: { iso: string; staleAfterDays?: number }) {
  const age = snapshotAge(iso, new Date(), staleAfterDays);
  if (!age) return null;
  return (
    <span className={`dd-note ${age.stale ? "st-stale" : ""}`} data-testid="snapshot-age">
      {age.text}. Bundled snapshot, not a live feed{age.stale ? "; newer records exist upstream that are not shown" : ""}.
    </span>
  );
}
