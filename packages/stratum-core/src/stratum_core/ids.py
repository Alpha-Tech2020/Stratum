"""Canonical entity identifiers: ``<kind>:<authority>:<code>``.

* kind      – entity kind (adm0, adm1, locality, infrastructure, maritime_zone, ...)
* authority – the scheme that issued the code (``ne`` Natural Earth, ``iso`` ISO 3166, ``wd`` Wikidata, ...)
* code      – the code within that scheme

The authority is part of the ID because no single scheme covers every entity STRATUM
needs (ISO 3166 has no code for Somaliland or Northern Cyprus; maritime zones and
infrastructure have no ISO codes at all). Cross-scheme equivalences are recorded in an
entity's ``identifiers`` map rather than by rewriting IDs.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_PART = re.compile(r"^[a-z][a-z0-9_]*$")
_CODE = re.compile(r"^[A-Za-z0-9_.\-]+$")

ENTITY_KINDS = frozenset(
    {"adm0", "adm1", "adm2", "locality", "infrastructure", "maritime_zone", "disputed_area", "grouping", "natural_feature"}
)


@dataclass(frozen=True)
class EntityId:
    kind: str
    authority: str
    code: str

    def __str__(self) -> str:
        return f"{self.kind}:{self.authority}:{self.code}"


def make_entity_id(kind: str, authority: str, code: str) -> str:
    if kind not in ENTITY_KINDS:
        raise ValueError(f"unknown entity kind {kind!r}")
    if not _PART.match(authority):
        raise ValueError(f"invalid authority {authority!r}")
    if not _CODE.match(code):
        raise ValueError(f"invalid code {code!r}")
    return str(EntityId(kind, authority, code))


def parse_entity_id(value: str) -> EntityId:
    parts = value.split(":")
    if len(parts) != 3:
        raise ValueError(f"entity id must have three ':'-separated parts: {value!r}")
    kind, authority, code = parts
    make_entity_id(kind, authority, code)  # validates
    return EntityId(kind, authority, code)
