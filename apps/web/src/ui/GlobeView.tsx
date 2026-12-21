import { useEffect, useRef } from "react";
import { dataClient, entityRegistry, intelStore } from "../data/runtime";
import { GlobeEngine, setEngine } from "../globe/GlobeEngine";
import { useStratum } from "../state/store";
import { installTestHooks } from "../testHooks";

export function GlobeView({ creditRef }: { creditRef: React.RefObject<HTMLDivElement | null> }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!container.current || !creditRef.current) return;
    const client = dataClient;
    let engine: GlobeEngine;
    try {
      engine = new GlobeEngine(container.current, creditRef.current, client);
    } catch (e) {
      useStratum.getState().setCatalogError(`3D globe could not start (WebGL unavailable?): ${(e as Error).message}`);
      return;
    }
    setEngine(engine);
    const removeHooks = installTestHooks({ engine, store: useStratum, intel: intelStore, registry: entityRegistry });
    let cancelled = false;
    client
      .loadCatalog()
      .then((catalog) => {
        if (cancelled) return;
        useStratum.getState().setCatalog(catalog);
        return engine.loadLayers(catalog.manifests);
      })
      .catch((e) => !cancelled && useStratum.getState().setCatalogError((e as Error).message));
    return () => {
      cancelled = true;
      removeHooks();
      setEngine(null);
      engine.destroy();
    };
  }, [creditRef]);
  return <div className="globe" ref={container} data-testid="globe" />;
}
