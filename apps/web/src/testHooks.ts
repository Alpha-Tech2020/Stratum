import type { GlobeEngine } from "./globe/GlobeEngine";
import type { useStratum } from "./state/store";
import type { IntelEventStore } from "./intel/eventStore";
import type { EntityRegistry } from "./intel/registry";

/**
 * Browser-test instrumentation.
 *
 * `window.__stratum` (engine, store, event store and entity registry) exists only when `__STRATUM_TEST_HOOKS__` is true:
 * the dev server and the dedicated e2e build (`vite build --mode e2e`). In production
 * builds the constant is `false`, the branch below is removed by the minifier, and
 * `scripts/check-production-build.mjs` fails the build if the hook name survives.
 */
type Hooks = { engine: GlobeEngine; store: typeof useStratum; intel: IntelEventStore; registry: EntityRegistry };

export function installTestHooks(hooks: Hooks): () => void {
  if (!__STRATUM_TEST_HOOKS__) return () => {};
  const w = window as unknown as { __stratum?: Hooks };
  w.__stratum = hooks;
  return () => {
    if (w.__stratum === hooks) delete w.__stratum;
  };
}
