/**
 * Snapshot age (Phase 3 correction 7). Bundled event data is a snapshot taken at build
 * time; the interface states its age against the viewer's clock and never calls it live.
 */
export interface SnapshotAge {
  days: number;
  text: string;
  stale: boolean;
}

export function snapshotAge(iso: string, now: Date, staleAfterDays: number): SnapshotAge | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const ms = now.getTime() - t;
  if (ms < 0) return { days: 0, text: "Retrieved after this device's clock time", stale: false };
  const hours = Math.floor(ms / 3_600_000);
  const days = Math.floor(ms / 86_400_000);
  const text = hours < 1 ? "Retrieved under an hour ago" : hours < 48 ? `Retrieved ${hours} hours ago` : `Retrieved ${days} days ago`;
  return { days, text, stale: days > staleAfterDays };
}
