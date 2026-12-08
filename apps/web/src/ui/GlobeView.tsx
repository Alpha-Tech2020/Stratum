import { useEffect, useRef } from "react";
import { StaticDataClient } from "../data/client";
import { GlobeEngine, setEngine } from "../globe/GlobeEngine";
import { useStratum } from "../state/store";

export function GlobeView({ creditRef }: { creditRef: React.RefObject<HTMLDivElement | null> }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!container.current || !creditRef.current) return;
    const client = new StaticDataClient();
    let engine: GlobeEngine;
    try {
      engine = new GlobeEngine(container.current, creditRef.current, client);
    } catch (e) {
      useStratum.getState().setCatalogError(`3D globe could not start (WebGL unavailable?): ${(e as Error).message}`);
      return;
    }
    setEngine(engine);
    (window as unknown as { __stratum?: unknown }).__stratum = { engine, store: useStratum };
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
      setEngine(null);
      engine.destroy();
    };
  }, [creditRef]);
  return <div className="globe" ref={container} data-testid="globe" />;
}
