import type { LayerManifest } from "../../data/types";
import type { LayerStatus } from "../../state/store";
import type { LayerRenderer, StatusSink } from "./types";

/**
 * Layer lifecycle: loads renderers on demand, never twice at once, and releases them.
 *
 * - `start()` loads only layers that are visible by default; every other layer stays
 *   `idle` (not loaded, nothing fetched) until it is shown or explicitly requested.
 * - Concurrent `ensure()` calls share one load.
 * - Hiding a layer while it loads cancels the load (fetches are aborted, anything
 *   already built is destroyed, entities it contributed are released) and returns it to
 *   `idle`.
 * - Hiding a loaded layer whose renderer is cheap to rebuild (`releaseWhenHidden`, e.g.
 *   imagery, whose tile textures are the main GPU cost) destroys it; other renderers
 *   (entity polygons: costly to rebuild, and they feed search and the inspector) are
 *   just hidden.
 * - A failed load reports `error` and leaves nothing behind, so showing the layer again
 *   (or `ensure()`) retries.
 *
 * It holds no Cesium objects itself: the engine supplies creation and attachment.
 */
export interface LayerManagerDeps {
  create(manifest: LayerManifest, signal: AbortSignal): Promise<LayerRenderer>;
  attach(renderer: LayerRenderer, onStatus: StatusSink, signal: AbortSignal): Promise<void>;
  report(id: string, status: LayerStatus, message?: string): void;
  /** Current UI state for a layer (visibility, opacity), applied once a load finishes. */
  current(id: string): { visible: boolean; opacity: number } | undefined;
  /** Called when a layer's renderer is released, so data it contributed can be dropped. */
  onRelease?(id: string): void;
}

interface Entry {
  readonly manifest: LayerManifest;
  readonly controller: AbortController;
  state: "loading" | "loaded";
  renderer?: LayerRenderer;
  promise: Promise<void>;
}

export class LayerManager {
  private readonly manifests = new Map<string, LayerManifest>();
  private readonly entries = new Map<string, Entry>();
  private destroyed = false;

  constructor(private readonly deps: LayerManagerDeps) {}

  /** Register the catalogue and load the layers that are visible now. */
  start(manifests: LayerManifest[]): Promise<void> {
    for (const m of manifests) this.manifests.set(m.id, m);
    const initial = [...manifests]
      .sort((a, b) => a.display.z_index - b.display.z_index)
      .filter((m) => this.deps.current(m.id)?.visible ?? m.display.default_visible);
    return Promise.all(initial.map((m) => this.ensure(m.id))).then(() => undefined);
  }

  has(id: string) {
    return this.manifests.has(id);
  }

  /** Loading state of a layer as the manager sees it. */
  stateOf(id: string): "idle" | "loading" | "loaded" {
    return this.entries.get(id)?.state ?? "idle";
  }

  /** Load a layer if it is not loaded or loading. Resolves when the attempt ends (never rejects for load errors). */
  ensure(id: string): Promise<void> {
    const existing = this.entries.get(id);
    if (existing) return existing.promise;
    const manifest = this.manifests.get(id);
    if (!manifest) return Promise.reject(new Error(`unknown layer ${id}`));
    if (this.destroyed) return Promise.resolve();
    const entry: Entry = { manifest, controller: new AbortController(), state: "loading", promise: Promise.resolve() };
    this.entries.set(id, entry);
    this.deps.report(id, "loading");
    entry.promise = this.load(entry);
    return entry.promise;
  }

  private async load(entry: Entry): Promise<void> {
    const { manifest, controller } = entry;
    const { signal } = controller;
    const current = () => this.entries.get(manifest.id) === entry && !signal.aborted;
    try {
      const renderer = await this.deps.create(manifest, signal);
      if (!current()) {
        renderer.destroy(); // cancelled while the data was loading
        return;
      }
      entry.renderer = renderer;
      const sink: StatusSink = (status, message) => {
        if (current()) this.deps.report(manifest.id, status, message);
      };
      await this.deps.attach(renderer, sink, signal);
      if (!current()) return; // cancelled while building: release() already destroyed it
      entry.state = "loaded";
      const s = this.deps.current(manifest.id);
      if (s) {
        renderer.setOpacity(s.opacity);
        renderer.setVisible(s.visible);
      }
    } catch (e) {
      if (!current()) return; // a cancelled load is not an error
      console.error(`[stratum] layer ${manifest.id} failed`, e);
      this.entries.delete(manifest.id);
      entry.renderer?.destroy();
      this.deps.onRelease?.(manifest.id);
      this.deps.report(manifest.id, "error", (e as Error).message || "Layer failed to load");
    }
  }

  show(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (entry?.state === "loaded") {
      entry.renderer!.setVisible(true);
      return Promise.resolve();
    }
    return this.ensure(id);
  }

  hide(id: string) {
    const entry = this.entries.get(id);
    if (!entry) {
      // Not loaded (never shown, or a failed load): a hidden layer is simply idle, so a
      // past failure no longer counts as an unavailable layer.
      if (this.manifests.has(id)) this.deps.report(id, "idle");
      return;
    }
    if (entry.state === "loading" || entry.renderer?.releaseWhenHidden) this.release(id);
    else entry.renderer?.setVisible(false);
  }

  setOpacity(id: string, opacity: number) {
    const entry = this.entries.get(id);
    if (entry?.state === "loaded") entry.renderer!.setOpacity(opacity);
  }

  /** Cancel a pending load or destroy a loaded renderer; the layer returns to `idle`. */
  release(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    entry.controller.abort();
    entry.renderer?.destroy();
    this.deps.onRelease?.(id);
    this.deps.report(id, "idle");
  }

  /** Loaded renderers, for picking and highlighting. */
  *loaded(): Iterable<[string, LayerRenderer]> {
    for (const [id, e] of this.entries) if (e.state === "loaded" && e.renderer) yield [id, e.renderer];
  }

  destroy() {
    this.destroyed = true;
    for (const entry of this.entries.values()) {
      entry.controller.abort();
      entry.renderer?.destroy();
    }
    this.entries.clear();
  }
}
