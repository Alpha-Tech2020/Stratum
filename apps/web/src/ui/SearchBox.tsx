import { useEffect, useMemo, useRef, useState } from "react";
import { dataClient, entityRegistry } from "../data/runtime";
import type { GeoEntity } from "../data/types";
import { getEngine } from "../globe/GlobeEngine";
import { loadAssetIndex } from "../search/assetIndex";
import type { EntitySearchIndex, SearchHit } from "../search/searchIndex";
import { useStratum } from "../state/store";
import { IconClose, IconGlobe, IconPort, IconRoute, IconSearch, IconSpinner } from "./icons";
import { showAsset } from "./intel/actions";

type Group = "place" | "chokepoint" | "port";
const GROUPS: { id: Group; label: string }[] = [
  { id: "place", label: "Countries and territories" },
  { id: "chokepoint", label: "Chokepoints and routes" },
  { id: "port", label: "Ports" },
];
const PER_GROUP = { place: 6, chokepoint: 4, port: 5 } as const;

interface Row {
  group: Group;
  hit: SearchHit;
  layerId: string | null;
}

function groupOf(e: GeoEntity): Group {
  if (e.kind !== "infrastructure") return "place";
  return e.attributes?.category === "port" ? "port" : "chokepoint";
}

/**
 * Global search: countries and territories from the loaded country layer, plus ports and
 * chokepoints from their compact search indexes (loaded on first use; their layers need
 * not be shown). Results are grouped; arrow keys move across groups; Enter or a tap flies
 * there and opens the inspector. On touch layouts the field and its results sit above
 * every panel and sheet (defect D1).
 */
const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function SearchBox() {
  const placeIndex = useStratum(() => entityRegistry.placeIndex());
  const nonce = useStratum((s) => s.searchFocusNonce);
  const hasEntities = useStratum(() => entityRegistry.places().size > 0);
  const catalog = useStratum((s) => s.catalog);
  const setSelected = useStratum((s) => s.setSelected);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [assets, setAssets] = useState<{ index: EntitySearchIndex; layerOf: Map<string, string> } | null>(null);
  const [assetState, setAssetState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const input = useRef<HTMLInputElement>(null);

  const ensureAssets = () => {
    if (assetState !== "idle" || !catalog) return;
    setAssetState("loading");
    loadAssetIndex(catalog, dataClient)
      .then((a) => {
        setAssets(a);
        setAssetState(a.layerOf.size ? "ready" : "error");
      })
      .catch(() => setAssetState("error"));
  };

  const rows = useMemo<Row[]>(() => {
    if (!q.trim()) return [];
    const seen = new Set<string>();
    const out: Row[] = [];
    const take = (hits: SearchHit[], layerOf?: Map<string, string>) => {
      for (const h of hits) {
        if (seen.has(h.entity.id)) continue;
        seen.add(h.entity.id);
        out.push({ group: groupOf(h.entity), hit: h, layerId: layerOf?.get(h.entity.id) ?? null });
      }
    };
    take(placeIndex.search(q, 12));
    if (assets) take(assets.index.search(q, 16), assets.layerOf);
    return GROUPS.flatMap((g) => out.filter((r) => r.group === g.id).slice(0, PER_GROUP[g.id]));
  }, [placeIndex, assets, q]);

  useEffect(() => {
    if (nonce) {
      input.current?.focus();
      ensureAssets();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const cmdK = (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k";
      if (cmdK || (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => setActive(0), [q]);

  const choose = (r: Row) => {
    const e = r.hit.entity;
    if (r.group === "place") {
      setSelected(e.id); // a country is framed by the engine on selection
      if (e.kind !== "adm0") getEngine()?.flyToEntity(e.id);
    } else {
      // Loaded or not, the asset's layer is shown and the asset selected once its record is in.
      const layerId = r.layerId ?? entityRegistry.ownerOf(e.id);
      if (layerId) showAsset(layerId, e);
      else {
        setSelected(e.id);
        getEngine()?.flyToEntity(e.id);
      }
    }
    setQ("");
    setOpen(false);
    input.current?.blur();
  };

  const meta = (r: Row) => {
    const e = r.hit.entity;
    const alias = r.hit.matched !== e.name ? `${r.hit.matched} · ` : "";
    if (r.group === "place") return alias + (e.identifiers.iso3166_1_alpha3 ?? e.identifiers.ne_adm0_a3 ?? "");
    const parent = e.parent_ids?.[0];
    const pname = parent ? entityRegistry.get(parent)?.name ?? parent.split(":").pop() : null;
    return alias + (r.group === "port" ? `Port${pname ? ` · ${pname}` : ""}` : String(e.attributes?.category ?? "") === "route" ? "Route" : "Chokepoint");
  };

  const showList = open && q.trim().length > 0;
  return (
    <div className={`search ${showList ? "open" : ""}`} data-testid="search">
      <div className="search-field" role="combobox" aria-expanded={showList && rows.length > 0} aria-haspopup="listbox" aria-owns="search-results">
        <IconSearch />
        <input
          ref={input}
          value={q}
          placeholder={hasEntities ? "Search places, ports, chokepoints" : "Loading places…"}
          disabled={!hasEntities}
          aria-label="Search places"
          aria-controls="search-results"
          aria-activedescendant={showList && rows[active] ? `sr-${active}` : undefined}
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
            ensureAssets();
          }}
          onBlur={() => setTimeout(() => setOpen(false), 140)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter" && rows[active]) choose(rows[active]);
            else if (e.key === "Escape") { setQ(""); input.current?.blur(); }
          }}
        />
        {q ? (
          <button className="search-clear" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(""); input.current?.focus(); }}>
            <IconClose />
          </button>
        ) : (
          <kbd className="kbd-hint" title="Also /">{IS_MAC ? "⌘K" : "Ctrl K"}</kbd>
        )}
      </div>
      {showList && (
        <div className="search-results" id="search-results" role="listbox" aria-label="Search results">
          {GROUPS.map((g) => {
            const items = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.group === g.id);
            if (!items.length) return null;
            return (
              <div key={g.id} role="group" aria-label={g.label} className="sr-group">
                <div className="sr-head">{g.label}</div>
                {items.map(({ r, i }) => (
                  <div
                    key={r.hit.entity.id} id={`sr-${i}`} role="option" aria-selected={i === active} className={`sr-row ${i === active ? "active" : ""}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(r)}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setActive(i)}
                  >
                    <span className="sr-icon" aria-hidden>{g.id === "place" ? <IconGlobe /> : g.id === "port" ? <IconPort /> : <IconRoute />}</span>
                    <span className="sr-name">{r.hit.entity.name}</span>
                    <span className="hit-meta">{meta(r)}</span>
                  </div>
                ))}
              </div>
            );
          })}
          {rows.length === 0 && assetState !== "loading" && (
            <div className="sr-empty" role="status">
              No matches for “{q.trim()}”. Search covers countries and territories, ports and oil chokepoints.
            </div>
          )}
          {assetState === "loading" && <div className="sr-status" role="status"><IconSpinner /> Loading ports and chokepoints…</div>}
          {assetState === "error" && <div className="sr-status st-error" role="status">Ports and chokepoints could not be loaded; countries only.</div>}
        </div>
      )}
    </div>
  );
}
