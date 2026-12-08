/**
 * LayerManager lifecycle tests. Manifests and renderers below are synthetic test
 * fixtures (no Cesium, no real data): they only exercise loading state transitions.
 */
import { describe, expect, it, vi } from "vitest";
import type { LayerManifest } from "../../data/types";
import type { LayerStatus } from "../../state/store";
import { LayerManager } from "./LayerManager";
import type { LayerRenderer, StatusSink } from "./types";

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const manifest = (id: string, visible: boolean): LayerManifest => ({
  schema_version: "1.0",
  id,
  title: id,
  category: "imagery",
  data_class: "reference",
  representation: { type: "raster" },
  encoding: { format: "xyz", url: "https://example.invalid/{z}/{x}/{y}.png" },
  access: { mode: "bundled" },
  source_ids: ["test"],
  license_ids: ["test"],
  temporal: { type: "static" },
  display: { default_visible: visible, default_opacity: 1, z_index: 0 },
  attribution: "test",
});

class FakeRenderer implements LayerRenderer {
  visible?: boolean;
  opacity?: number;
  destroyed = 0;
  constructor(readonly manifest: LayerManifest, readonly releaseWhenHidden: boolean) {}
  attach = vi.fn(async (_v: unknown, onStatus: StatusSink) => onStatus("ready"));
  setVisible(v: boolean) { this.visible = v; }
  setOpacity(o: number) { this.opacity = o; }
  destroy() { this.destroyed += 1; }
}

function harness(opts: { release?: boolean; createGate?: Promise<void>; attachGate?: Promise<void>; fail?: string } = {}) {
  const ui: Record<string, { visible: boolean; opacity: number }> = {};
  const statuses: Record<string, LayerStatus[]> = {};
  const renderers: FakeRenderer[] = [];
  const released: string[] = [];
  const signals: AbortSignal[] = [];
  const create = vi.fn(async (m: LayerManifest, signal: AbortSignal) => {
    signals.push(signal);
    await opts.createGate;
    if (opts.fail) throw new Error(opts.fail);
    const r = new FakeRenderer(m, opts.release ?? true);
    renderers.push(r);
    return r;
  });
  const mgr = new LayerManager({
    create,
    attach: async (r, onStatus) => {
      await opts.attachGate;
      onStatus("ready");
      (r as FakeRenderer).attach(null, () => {});
    },
    report: (id, status) => (statuses[id] ??= []).push(status),
    current: (id) => ui[id],
    onRelease: (id) => released.push(id),
  });
  return { mgr, ui, statuses, renderers, released, signals, create };
}

describe("LayerManager", () => {
  it("loads only layers that are visible at start", async () => {
    const h = harness();
    h.ui.base = { visible: true, opacity: 0.5 };
    h.ui.optional = { visible: false, opacity: 1 };
    await h.mgr.start([manifest("base", true), manifest("optional", false)]);
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.mgr.stateOf("base")).toBe("loaded");
    expect(h.mgr.stateOf("optional")).toBe("idle");
    expect(h.statuses.optional).toBeUndefined(); // nothing fetched, nothing reported
    expect(h.renderers[0]!.opacity).toBe(0.5);
    expect(h.renderers[0]!.visible).toBe(true);
  });

  it("loads an optional layer when it is shown", async () => {
    const h = harness();
    h.ui.optional = { visible: false, opacity: 1 };
    await h.mgr.start([manifest("optional", false)]);
    h.ui.optional.visible = true;
    await h.mgr.show("optional");
    expect(h.statuses.optional).toEqual(["loading", "ready"]);
    expect(h.mgr.stateOf("optional")).toBe("loaded");
  });

  it("shares one load between concurrent requests", async () => {
    const gate = deferred();
    const h = harness({ createGate: gate.promise });
    h.ui.a = { visible: false, opacity: 1 };
    await h.mgr.start([manifest("a", false)]);
    const p1 = h.mgr.ensure("a");
    const p2 = h.mgr.ensure("a");
    const p3 = h.mgr.show("a");
    gate.resolve();
    await Promise.all([p1, p2, p3]);
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.renderers).toHaveLength(1);
  });

  it("cancels a load when the layer is hidden while data is loading", async () => {
    const gate = deferred();
    const h = harness({ createGate: gate.promise });
    h.ui.a = { visible: true, opacity: 1 };
    const started = h.mgr.start([manifest("a", true)]);
    h.ui.a.visible = false;
    h.mgr.hide("a");
    expect(h.signals[0]!.aborted).toBe(true);
    gate.resolve();
    await started;
    expect(h.renderers[0]!.destroyed).toBe(1); // created after cancellation: destroyed, never attached
    expect(h.renderers[0]!.attach).not.toHaveBeenCalled();
    expect(h.mgr.stateOf("a")).toBe("idle");
    expect(h.statuses.a).toEqual(["loading", "idle"]);
    expect(h.released).toEqual(["a"]);
  });

  it("cancels a load when the layer is hidden while it is being built", async () => {
    const gate = deferred();
    const h = harness({ attachGate: gate.promise });
    h.ui.a = { visible: true, opacity: 1 };
    const started = h.mgr.start([manifest("a", true)]);
    await vi.waitFor(() => expect(h.renderers).toHaveLength(1));
    h.mgr.hide("a");
    gate.resolve();
    await started;
    expect(h.renderers[0]!.destroyed).toBe(1);
    expect(h.statuses.a).toEqual(["loading", "idle"]); // the late "ready" is suppressed
  });

  it("a reload after cancellation is independent of the cancelled one", async () => {
    const gate = deferred();
    const h = harness({ createGate: gate.promise });
    h.ui.a = { visible: true, opacity: 1 };
    void h.mgr.start([manifest("a", true)]);
    h.mgr.hide("a");
    const again = h.mgr.show("a");
    gate.resolve();
    await again;
    expect(h.create).toHaveBeenCalledTimes(2);
    expect(h.mgr.stateOf("a")).toBe("loaded");
    expect(h.renderers.filter((r) => r.destroyed === 0)).toHaveLength(1);
  });

  it("reports failures, releases partial data and allows a retry", async () => {
    const h = harness({ fail: "HTTP 404 fetching x" });
    h.ui.a = { visible: true, opacity: 1 };
    await h.mgr.start([manifest("a", true)]);
    expect(h.statuses.a).toEqual(["loading", "error"]);
    expect(h.mgr.stateOf("a")).toBe("idle");
    expect(h.released).toEqual(["a"]);
    await h.mgr.ensure("a");
    expect(h.create).toHaveBeenCalledTimes(2);
  });

  it("hiding a failed layer clears its error", async () => {
    const h = harness({ fail: "unreachable" });
    h.ui.a = { visible: true, opacity: 1 };
    await h.mgr.start([manifest("a", true)]);
    h.mgr.hide("a");
    expect(h.statuses.a).toEqual(["loading", "error", "idle"]);
  });

  it("releases cheap renderers when hidden and keeps expensive ones", async () => {
    const cheap = harness({ release: true });
    cheap.ui.a = { visible: true, opacity: 1 };
    await cheap.mgr.start([manifest("a", true)]);
    cheap.mgr.hide("a");
    expect(cheap.renderers[0]!.destroyed).toBe(1);
    expect(cheap.mgr.stateOf("a")).toBe("idle");

    const costly = harness({ release: false });
    costly.ui.b = { visible: true, opacity: 1 };
    await costly.mgr.start([manifest("b", true)]);
    costly.mgr.hide("b");
    expect(costly.renderers[0]!.destroyed).toBe(0);
    expect(costly.renderers[0]!.visible).toBe(false);
    await costly.mgr.show("b");
    expect(costly.renderers[0]!.visible).toBe(true);
    expect(costly.create).toHaveBeenCalledTimes(1);
  });

  it("applies opacity only to loaded renderers and destroys everything on destroy", async () => {
    const gate = deferred();
    const h = harness({ createGate: gate.promise });
    h.ui.a = { visible: true, opacity: 1 };
    const started = h.mgr.start([manifest("a", true)]);
    h.mgr.setOpacity("a", 0.3); // loading: nothing to apply yet
    h.ui.a.opacity = 0.3;
    gate.resolve();
    await started;
    expect(h.renderers[0]!.opacity).toBe(0.3); // taken from current UI state on completion
    h.mgr.destroy();
    expect(h.renderers[0]!.destroyed).toBe(1);
    await h.mgr.ensure("a");
    expect(h.create).toHaveBeenCalledTimes(1); // no loads after destroy
  });

  it("rejects requests for unknown layers", async () => {
    const h = harness();
    await expect(h.mgr.ensure("nope")).rejects.toThrow(/unknown layer/);
  });
});
