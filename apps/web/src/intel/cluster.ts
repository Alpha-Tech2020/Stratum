/**
 * Screen-scale grid clustering for intelligence points. The cell size follows camera
 * height, so nearby records merge when zoomed out and separate when zoomed in. Purely
 * geometric: a cluster's size reflects how many records are drawn there, never severity.
 */
export interface ClusterInput {
  lon: number;
  lat: number;
  idx: number;
}

export interface Cluster {
  lon: number;
  lat: number;
  members: number[];
  /** [west, south, east, north] of the members. */
  bbox: [number, number, number, number];
}

/** Grid cell (degrees) for a camera height in metres; 0 disables clustering when close. */
export function cellDegrees(height: number): number {
  if (!Number.isFinite(height)) return 4;
  const deg = (height / 111_000) * 0.08;
  return deg < 0.02 ? 0 : Math.min(deg, 10);
}

export function clusterPoints(points: ClusterInput[], cellDeg: number): Cluster[] {
  if (cellDeg <= 0) {
    return points.map((p) => ({ lon: p.lon, lat: p.lat, members: [p.idx], bbox: [p.lon, p.lat, p.lon, p.lat] }));
  }
  const cells = new Map<string, ClusterInput[]>();
  for (const p of points) {
    const key = `${Math.floor((p.lon + 180) / cellDeg)}:${Math.floor((p.lat + 90) / cellDeg)}`;
    const c = cells.get(key);
    if (c) c.push(p);
    else cells.set(key, [p]);
  }
  const out: Cluster[] = [];
  for (const ps of cells.values()) {
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity, sx = 0, sy = 0;
    for (const p of ps) {
      w = Math.min(w, p.lon); e = Math.max(e, p.lon); s = Math.min(s, p.lat); n = Math.max(n, p.lat);
      sx += p.lon; sy += p.lat;
    }
    // A single member keeps its exact coordinates; a cluster sits at its members' mean.
    out.push({ lon: sx / ps.length, lat: sy / ps.length, members: ps.map((p) => p.idx), bbox: [w, s, e, n] });
  }
  return out;
}
