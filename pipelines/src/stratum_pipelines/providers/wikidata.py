"""Wikidata Query Service adapter (CC0 structured data).

Queries are fixed strings with deterministic ORDER BY so a response can be hash-pinned.
Wikidata is community-edited and changes continuously, so a refresh almost always needs
``--update-pins``; review the diff."""

from __future__ import annotations

import urllib.parse
from typing import Any

ENDPOINT = "https://query.wikidata.org/sparql"

# International organisations, by QID, with the English label each must carry. The pipeline
# fails if Wikidata's label differs, so a wrong QID cannot slip in (three plausible-looking
# QIDs checked on 2026-12-09 belonged to unrelated items).
ORGANISATIONS: dict[str, str] = {
    "Q1065": "United Nations",
    "Q458": "European Union",
    "Q7184": "NATO",
    "Q7159": "African Union",
    "Q7768": "ASEAN",
    "Q123759": "Organization of American States",
    "Q7172": "Arab League",
    "Q7795": "Organization of the Petroleum Exporting Countries",
    "Q7785": "Commonwealth of Nations",
    "Q41550": "Organization for Economic Cooperation and Development",
    "Q7825": "World Trade Organization",
    "Q485207": "Shanghai Cooperation Organisation",
    "Q19771": "G20",
    "Q1764511": "G7",
    "Q7779": "Commonwealth of Independent States",
    "Q81299": "Organization for Security and Co-operation in Europe",
    "Q170481": "Asia-Pacific Economic Cooperation",
    "Q8908": "Council of Europe",
    "Q7804": "International Monetary Fund",
}

_VALUES = " ".join(f"wd:{q}" for q in sorted(ORGANISATIONS))

ORG_QUERY = f"""SELECT ?org ?label ?alias ?inception ?dissolved WHERE {{
  VALUES ?org {{ {_VALUES} }}
  ?org rdfs:label ?label FILTER(lang(?label) = "en")
  OPTIONAL {{ ?org skos:altLabel ?alias FILTER(lang(?alias) = "en") }}
  OPTIONAL {{ ?org wdt:P571 ?inception }}
  OPTIONAL {{ ?org wdt:P576 ?dissolved }}
}} ORDER BY ?org ?alias ?inception ?dissolved"""

MEMBERSHIP_QUERY = f"""SELECT ?org ?member ?memberLabel ?statement ?start ?startPrec ?end ?endPrec WHERE {{
  VALUES ?org {{ {_VALUES} }}
  ?member p:P463 ?statement .
  ?statement ps:P463 ?org .
  OPTIONAL {{ ?statement pqv:P580 [ wikibase:timeValue ?start ; wikibase:timePrecision ?startPrec ] }}
  OPTIONAL {{ ?statement pqv:P582 [ wikibase:timeValue ?end ; wikibase:timePrecision ?endPrec ] }}
  OPTIONAL {{ ?member rdfs:label ?memberLabel FILTER(lang(?memberLabel) = "en") }}
}} ORDER BY ?org ?member ?statement ?start ?end"""


def query_url(query: str) -> str:
    return f"{ENDPOINT}?format=json&query={urllib.parse.quote(query)}"


class WikidataFormatError(ValueError):
    pass


def qid(uri: str) -> str:
    if not uri.startswith("http://www.wikidata.org/entity/"):
        raise WikidataFormatError(f"not an entity URI: {uri}")
    return uri.rsplit("/", 1)[1]


def bindings(raw: Any) -> list[dict[str, str]]:
    try:
        rows = raw["results"]["bindings"]
    except (KeyError, TypeError) as exc:
        raise WikidataFormatError("not a SPARQL JSON result") from exc
    return [{k: v["value"] for k, v in row.items()} for row in rows]


# wikibase:timePrecision: 9 = year, 10 = month, 11 = day.
PRECISION = {"9": "year", "10": "month", "11": "day"}


def wd_date(value: str | None) -> str | None:
    """Wikidata time literal ('1949-04-04T00:00:00Z') -> 'YYYY-MM-DD'. Wikidata stores
    year-precision dates as Jan 1, so callers must not read day precision into them."""
    if not value:
        return None
    v = value.lstrip("+")
    if len(v) < 10 or v[4] != "-":
        return None
    return v[:10]
