import { useEffect, useMemo, useRef, useState } from "react";
import { getEngine } from "../globe/GlobeEngine";
import { useStratum } from "../state/store";
import { IconSearch } from "./icons";

export function SearchBox() {
  const index = useStratum((s) => s.searchIndex);
  const nonce = useStratum((s) => s.searchFocusNonce);
  const hasEntities = useStratum((s) => s.entities.size > 0);
  const setSelected = useStratum((s) => s.setSelected);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => index.search(q), [index, q]);

  useEffect(() => {
    if (nonce) input.current?.focus();
  }, [nonce]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA"].includes(t.tagName)) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => setActive(0), [q]);

  const choose = (id: string) => {
    setSelected(id);
    getEngine()?.flyToEntity(id);
    setQ("");
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className="search" role="combobox" aria-expanded={open && hits.length > 0} aria-haspopup="listbox">
      <IconSearch />
      <input
        ref={input}
        value={q}
        placeholder={hasEntities ? "Search countries, ISO codes…" : "Loading places…"}
        disabled={!hasEntities}
        aria-label="Search places"
        aria-controls="search-results"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && hits[active]) choose(hits[active].entity.id);
          else if (e.key === "Escape") { setQ(""); input.current?.blur(); }
        }}
      />
      <kbd className="kbd-hint">/</kbd>
      {open && q && (
        <ul className="search-results" id="search-results" role="listbox">
          {hits.length === 0 && <li className="none">No matches</li>}
          {hits.map((h, i) => (
            <li
              key={h.entity.id} role="option" aria-selected={i === active} className={i === active ? "active" : ""}
              onMouseDown={(e) => { e.preventDefault(); choose(h.entity.id); }}
              onMouseEnter={() => setActive(i)}
            >
              <span>{h.entity.name}</span>
              <span className="hit-meta">
                {h.matched !== h.entity.name ? `${h.matched} · ` : ""}
                {h.entity.kind === "infrastructure"
                  ? String(h.entity.attributes?.category ?? "infrastructure").replace(/^./, (c) => c.toUpperCase())
                  : h.entity.identifiers.iso3166_1_alpha3 ?? h.entity.identifiers.ne_adm0_a3}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
