/**
 * Synthetic records below are test fixtures, not real data. Cesium's collection and the
 * canvas-drawn marker images are replaced by stubs: only which records are drawn matters.
 */
import type { Viewer } from "cesium";
import { describe, expect, it, vi } from "vitest";
import type { IntelEvent, LayerManifest } from "../../data/types";
import { EMPTY_FILTER } from "../../intel/filter";
import { IntelEventLayerRenderer } from "./IntelEventLayerRenderer";
import type { AnalysisSync } from "./types";

vi.mock("./markerImages", () => {
  const image = () => ({ image: "", size: 1, width: 1, height: 1 });
  return { clusterImage: image, countryBoxImage: image, markerImage: image };
});

const ev = (id: string, title: string) =>
  ({
    id, title, category: "protest", occurred: { instant: "2024-01-10", precision: "day" }, evidence_status: "reported",
    source_classification: { scheme: "test", code: "1" }, location: { precision: "unknown" },
  }) as unknown as IntelEvent;

describe("IntelEventLayerRenderer", () => {
  it("draws with the filters in force when its data arrives, not those when loading began", async () => {
    const events = [ev("a", "Alpha"), ev("b", "Beta"), ev("c", "Beta")];
    let state = { intelWindow: { from: "2024-01-01", to: "2024-02-01" }, intelFilter: EMPTY_FILTER, intelVersion: 0 } as unknown as AnalysisSync;
    let arrive!: () => void;
    const r = new IntelEventLayerRenderer(
      { id: "t", display: { default_opacity: 1 }, encoding: {}, temporal: {} } as unknown as LayerManifest,
      {
        store: {
          ensure: () => new Promise<void>((res) => (arrive = res)),
          events: () => events,
          status: () => ({ wanted: 1, loading: 0, ready: 1, failed: [], outOfCoverage: false }),
        },
        state: () => state, entityPoint: () => undefined, cameraHeight: () => 1e7,
      },
    );
    const viewer = { scene: { primitives: { add: () => ({ add: () => ({}), removeAll: () => {} }), remove: () => {} }, requestRender: () => {} }, isDestroyed: () => false, camera: {} };
    viewer.scene = Object.assign(viewer.scene, { canvas: { clientWidth: 100, clientHeight: 100 } });
    const attached = r.attach(viewer as unknown as Viewer, () => {});
    state = { ...state, intelFilter: { ...EMPTY_FILTER, query: "beta" } } as AnalysisSync; // typed while loading: not synced yet
    arrive();
    await attached;
    expect(r.summary.records).toBe(2);
  });
});
