"""Geographic entity matching: external codes -> STRATUM entity IDs.

Built from the processed entities of a reference layer (e.g. Natural Earth Admin-0) and
one identifier scheme (e.g. ``iso3166_1_alpha3``). Ambiguous codes (two entities claiming
one code) fail the build. Explicit overrides cover documented non-standard codes (e.g. the
World Bank's ``XKX`` for Kosovo, which has no ISO 3166-1 code). Codes that match nothing
are reported by the caller, never silently dropped."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


class AmbiguousCode(ValueError):
    pass


@dataclass
class Crosswalk:
    scheme: str
    index: dict[str, str]
    overrides: dict[str, tuple[str, str]] = field(default_factory=dict)  # code -> (entity id, reason)

    @classmethod
    def from_entities(cls, entities: list[dict[str, Any]], scheme: str,
                      overrides: dict[str, tuple[str, str]] | None = None) -> "Crosswalk":
        index: dict[str, str] = {}
        known = {e["id"] for e in entities}
        for e in entities:
            code = e.get("identifiers", {}).get(scheme)
            if not code:
                continue
            if code in index:
                raise AmbiguousCode(f"{scheme} {code} is claimed by both {index[code]} and {e['id']}")
            index[code] = e["id"]
        for code, (eid, _reason) in (overrides or {}).items():
            if eid not in known:
                raise ValueError(f"override {code} -> {eid}: entity does not exist")
            if code in index and index[code] != eid:
                raise AmbiguousCode(f"override {code} -> {eid} conflicts with {index[code]}")
        return cls(scheme, index, dict(overrides or {}))

    @classmethod
    def from_layer(cls, data_root: Path, layer_id: str, scheme: str,
                   overrides: dict[str, tuple[str, str]] | None = None) -> "Crosswalk":
        doc = json.loads((data_root / "processed" / layer_id / "entities.json").read_text(encoding="utf-8"))
        return cls.from_entities(doc["entities"], scheme, overrides)

    def match(self, code: str) -> str | None:
        if code in self.overrides:
            return self.overrides[code][0]
        return self.index.get(code)

    def entity_ids(self) -> set[str]:
        return set(self.index.values()) | {eid for eid, _ in self.overrides.values()}
