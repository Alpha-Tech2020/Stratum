"""World Bank Indicators API v2 adapter (https://api.worldbank.org/v2).

Responses are a two-element JSON array: ``[paging/meta, rows]``. Requests are built so a
single page holds the full answer (``per_page`` above the row count); a response that
reports more than one page is rejected rather than silently truncated."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

BASE = "https://api.worldbank.org/v2"
WDI_SOURCE = "2"


def indicator_url(code: str, start: int, end: int) -> str:
    return f"{BASE}/country/all/indicator/{code}?format=json&date={start}:{end}&per_page=20000&source={WDI_SOURCE}"


def series_metadata_url(code: str) -> str:
    return f"{BASE}/sources/{WDI_SOURCE}/series/{code}/metadata?format=json"


def economies_url() -> str:
    return f"{BASE}/country?format=json&per_page=400"


class WorldBankFormatError(ValueError):
    pass


def _page(raw: Any, what: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    if not (isinstance(raw, list) and len(raw) == 2 and isinstance(raw[0], dict)):
        # Errors come back as [{"message": [...]}]
        raise WorldBankFormatError(f"{what}: unexpected response {str(raw)[:200]}")
    meta, rows = raw
    if int(meta.get("pages", 1)) != 1:
        raise WorldBankFormatError(f"{what}: response has {meta.get('pages')} pages; raise per_page")
    if rows is None:
        rows = []
    if int(meta.get("total", len(rows))) != len(rows):
        raise WorldBankFormatError(f"{what}: {len(rows)} rows but total says {meta.get('total')}")
    return meta, rows


@dataclass(frozen=True)
class IndicatorRow:
    code: str           # ISO3-like economy code (countryiso3code)
    name: str
    year: int
    value: float | None
    obs_status: str


def parse_indicator(raw: Any, code: str) -> tuple[str, list[IndicatorRow]]:
    """Return (lastupdated, rows). Rows keep nulls: missing is data, not an error."""
    meta, rows = _page(raw, code)
    out = []
    for r in rows:
        if r["indicator"]["id"] != code:
            raise WorldBankFormatError(f"{code}: row for indicator {r['indicator']['id']}")
        v = r["value"]
        if v is not None and not isinstance(v, (int, float)):
            raise WorldBankFormatError(f"{code}: non-numeric value {v!r}")
        out.append(IndicatorRow(r["countryiso3code"] or r["country"]["id"], r["country"]["value"], int(r["date"]),
                                None if v is None else float(v), r.get("obs_status") or ""))
    return str(meta.get("lastupdated", "")), out


@dataclass(frozen=True)
class Economy:
    code: str
    iso2: str
    name: str
    is_aggregate: bool


def parse_economies(raw: Any) -> list[Economy]:
    _, rows = _page(raw, "economies")
    # Aggregates (regions, income groups, 'World') have region id "NA".
    return [Economy(r["id"], r.get("iso2Code") or "", r["name"], r["region"]["id"] == "NA") for r in rows]


def economy_lookup(economies: list[Economy]) -> dict[str, Economy]:
    """Indicator rows identify economies by ISO3-like code, but aggregates have an empty
    ``countryiso3code`` and only a 2-character id (e.g. 'XD'), so index both."""
    out: dict[str, Economy] = {}
    for e in economies:
        out[e.code] = e
        if e.iso2:
            out.setdefault(e.iso2, e)
    return out


def parse_series_metadata(raw: Any, code: str) -> dict[str, str]:
    """Flatten WDI series metadata into {field id: value}."""
    try:
        variables = raw["source"][0]["concept"][0]["variable"]
    except (KeyError, IndexError, TypeError) as exc:
        raise WorldBankFormatError(f"{code}: unexpected metadata response") from exc
    for v in variables:
        if v["id"] == code:
            return {m["id"]: m["value"].strip() for m in v["metatype"]}
    raise WorldBankFormatError(f"{code}: metadata missing")
