"""UCDP (Uppsala Conflict Data Program) adapter: Georeferenced Event Dataset (GED) CSV.

Access: bulk CSV downloads from ucdp.uu.se/downloads (CC BY 4.0). The UCDP API requires
an access token since 2025 and is not used. Field meanings follow the GED 26.1 codebook
(Högbladh 2026, ucdp.uu.se/downloads/ged/ged261.pdf), quoted where they drive a mapping.

Nothing here decides what an event *means*: precision codes, violence types and source
references are carried over verbatim and mapped onto the STRATUM vocabulary only where
the codebook defines the code."""

from __future__ import annotations

import csv
import io
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

GED_VERSION = "26.1"
GED_URL = "https://ucdp.uu.se/downloads/ged/ged261-csv.zip"
GED_MEMBER = "GEDEvent_v26_1.csv"
CODEBOOK_URL = "https://ucdp.uu.se/downloads/ged/ged261.pdf"
CANDIDATE_VERSION = "26.0.10"
CANDIDATE_URL = "https://ucdp.uu.se/downloads/candidateged/GEDEvent_v26_0_10.csv"
CANDIDATE_CODEBOOK_URL = "https://ucdp.uu.se/downloads/candidateged/ucdp-candidate-codebook1.5.pdf"

# type_of_violence (codebook): 1 state-based conflict, 2 non-state conflict, 3 one-sided violence.
VIOLENCE_TYPES = {
    "1": ("state-based", "State-based conflict"),
    "2": ("non-state", "Non-state conflict"),
    "3": ("one-sided", "One-sided violence"),
}

# where_prec (codebook) -> STRATUM geo_precision. 6 = only the country is known: no point is kept.
WHERE_PREC = {
    "1": ("exact", "UCDP where_prec 1: exact location of the event known and coded"),
    "2": ("near", "UCDP where_prec 2: within at most 25 km of the coded point"),
    "3": ("adm2", "UCDP where_prec 3: only the second-order administrative division is known; the point represents it"),
    "4": ("adm1", "UCDP where_prec 4: only the first-order administrative division is known; the point represents it"),
    "5": ("approximate", "UCDP where_prec 5: a linear feature or fuzzy area; the point is a representative point"),
    "6": ("country", "UCDP where_prec 6: only the country is known"),
    "7": ("international", "UCDP where_prec 7: international waters or airspace"),
}

# date_prec (codebook).
DATE_PREC = {
    "1": ("day", "UCDP date_prec 1: exact date known"),
    "2": ("day", "UCDP date_prec 2: known only within a 2-6 day range"),
    "3": ("week", "UCDP date_prec 3: only the week is known"),
    "4": ("month", "UCDP date_prec 4: known only within an 8-30 day range, or only the month"),
    "5": ("year", "UCDP date_prec 5: known only within a range longer than a month, up to a calendar year"),
}

# event_clarity (codebook): 1 high (individual incident identifiable), 2 lower (source aggregated).
EVENT_CLARITY = {"1": "high: an individual incident is identifiable", "2": "lower: the source reported an aggregate of several incidents"}


@dataclass(frozen=True)
class GwMapping:
    """A Gleditsch-Ward state code mapped to a present-day Natural Earth unit from ``valid_from``.

    Before that date the GW state's territory differs from the present-day unit (e.g. Sudan
    before South Sudan's independence), so events are not attributed by this code."""

    entity_id: str
    valid_from: str = "1946-01-01"
    note: str = ""


# Reviewed table: every GW code that occurs in GED 26.1 (126 codes), by name and code, to the
# Natural Earth Admin-0 unit with the same present-day territory. Names are NOT used to match:
# each row was checked by hand. Rows with valid_from record a territorial change.
GW_TO_NE: dict[str, GwMapping] = {
    "2": GwMapping("adm0:ne:USA"), "20": GwMapping("adm0:ne:CAN"), "41": GwMapping("adm0:ne:HTI"),
    "51": GwMapping("adm0:ne:JAM"), "52": GwMapping("adm0:ne:TTO"), "70": GwMapping("adm0:ne:MEX"),
    "90": GwMapping("adm0:ne:GTM"), "91": GwMapping("adm0:ne:HND"), "92": GwMapping("adm0:ne:SLV"),
    "93": GwMapping("adm0:ne:NIC"), "94": GwMapping("adm0:ne:CRI"), "95": GwMapping("adm0:ne:PAN"),
    "100": GwMapping("adm0:ne:COL"), "101": GwMapping("adm0:ne:VEN"), "110": GwMapping("adm0:ne:GUY"),
    "130": GwMapping("adm0:ne:ECU"), "135": GwMapping("adm0:ne:PER"), "140": GwMapping("adm0:ne:BRA"),
    "145": GwMapping("adm0:ne:BOL"), "150": GwMapping("adm0:ne:PRY"), "160": GwMapping("adm0:ne:ARG"),
    "200": GwMapping("adm0:ne:GBR"), "210": GwMapping("adm0:ne:NLD"), "211": GwMapping("adm0:ne:BEL"),
    "220": GwMapping("adm0:ne:FRA"), "230": GwMapping("adm0:ne:ESP"),
    "260": GwMapping("adm0:ne:DEU", "1990-10-03", "GW 260 is West Germany before reunification"),
    "290": GwMapping("adm0:ne:POL"), "305": GwMapping("adm0:ne:AUT"), "325": GwMapping("adm0:ne:ITA"),
    "338": GwMapping("adm0:ne:MLT"), "339": GwMapping("adm0:ne:ALB"), "343": GwMapping("adm0:ne:MKD"),
    "344": GwMapping("adm0:ne:HRV"),
    "345": GwMapping("adm0:ne:SRB", "2008-02-17", "GW 345 is Yugoslavia / Serbia and Montenegro before 2006, and included Kosovo before 2008"),
    "346": GwMapping("adm0:ne:BIH"), "352": GwMapping("adm0:ne:CYP", note="Natural Earth maps Northern Cyprus separately"),
    "359": GwMapping("adm0:ne:MDA"), "360": GwMapping("adm0:ne:ROU"),
    "365": GwMapping("adm0:ne:RUS", "1991-12-26", "GW 365 is the Soviet Union before its dissolution"),
    "369": GwMapping("adm0:ne:UKR"), "371": GwMapping("adm0:ne:ARM"), "372": GwMapping("adm0:ne:GEO"),
    "373": GwMapping("adm0:ne:AZE"), "380": GwMapping("adm0:ne:SWE"), "404": GwMapping("adm0:ne:GNB"),
    "420": GwMapping("adm0:ne:GMB"), "432": GwMapping("adm0:ne:MLI"), "433": GwMapping("adm0:ne:SEN"),
    "434": GwMapping("adm0:ne:BEN"), "435": GwMapping("adm0:ne:MRT"), "436": GwMapping("adm0:ne:NER"),
    "437": GwMapping("adm0:ne:CIV"), "438": GwMapping("adm0:ne:GIN"), "439": GwMapping("adm0:ne:BFA"),
    "450": GwMapping("adm0:ne:LBR"), "451": GwMapping("adm0:ne:SLE"), "452": GwMapping("adm0:ne:GHA"),
    "461": GwMapping("adm0:ne:TGO"), "471": GwMapping("adm0:ne:CMR"), "475": GwMapping("adm0:ne:NGA"),
    "482": GwMapping("adm0:ne:CAF"), "483": GwMapping("adm0:ne:TCD"), "484": GwMapping("adm0:ne:COG"),
    "490": GwMapping("adm0:ne:COD"), "500": GwMapping("adm0:ne:UGA"), "501": GwMapping("adm0:ne:KEN"),
    "510": GwMapping("adm0:ne:TZA"), "516": GwMapping("adm0:ne:BDI"), "517": GwMapping("adm0:ne:RWA"),
    "520": GwMapping("adm0:ne:SOM", note="Natural Earth maps Somaliland separately"),
    "522": GwMapping("adm0:ne:DJI"),
    "530": GwMapping("adm0:ne:ETH", "1993-05-24", "GW 530 included Eritrea before its independence"),
    "531": GwMapping("adm0:ne:ERI"), "540": GwMapping("adm0:ne:AGO"), "541": GwMapping("adm0:ne:MOZ"),
    "551": GwMapping("adm0:ne:ZMB"), "552": GwMapping("adm0:ne:ZWE"), "560": GwMapping("adm0:ne:ZAF"),
    "565": GwMapping("adm0:ne:NAM"), "570": GwMapping("adm0:ne:LSO"), "571": GwMapping("adm0:ne:BWA"),
    "572": GwMapping("adm0:ne:SWZ"), "580": GwMapping("adm0:ne:MDG"), "581": GwMapping("adm0:ne:COM"),
    "600": GwMapping("adm0:ne:MAR", note="Natural Earth maps Western Sahara separately"),
    "615": GwMapping("adm0:ne:DZA"), "616": GwMapping("adm0:ne:TUN"), "620": GwMapping("adm0:ne:LBY"),
    "625": GwMapping("adm0:ne:SDN", "2011-07-09", "GW 625 included South Sudan before its independence"),
    "626": GwMapping("adm0:ne:SDS"), "630": GwMapping("adm0:ne:IRN"), "640": GwMapping("adm0:ne:TUR"),
    "645": GwMapping("adm0:ne:IRQ"), "651": GwMapping("adm0:ne:EGY"), "652": GwMapping("adm0:ne:SYR"),
    "660": GwMapping("adm0:ne:LBN"), "663": GwMapping("adm0:ne:JOR"),
    "666": GwMapping("adm0:ne:ISR", "9999-12-31", "UCDP codes events in Gaza and the West Bank under GW 666; Natural Earth maps Israel and Palestine separately, so this code is never used to attribute a country"),
    "670": GwMapping("adm0:ne:SAU"),
    "678": GwMapping("adm0:ne:YEM", "1990-05-22", "GW 678 is North Yemen before unification"),
    "690": GwMapping("adm0:ne:KWT"), "692": GwMapping("adm0:ne:BHR"), "694": GwMapping("adm0:ne:QAT"),
    "696": GwMapping("adm0:ne:ARE"), "700": GwMapping("adm0:ne:AFG"), "702": GwMapping("adm0:ne:TJK"),
    "703": GwMapping("adm0:ne:KGZ"), "704": GwMapping("adm0:ne:UZB"), "710": GwMapping("adm0:ne:CHN"),
    "750": GwMapping("adm0:ne:IND"), "760": GwMapping("adm0:ne:BTN"), "770": GwMapping("adm0:ne:PAK"),
    "771": GwMapping("adm0:ne:BGD"), "775": GwMapping("adm0:ne:MMR"), "780": GwMapping("adm0:ne:LKA"),
    "790": GwMapping("adm0:ne:NPL"), "800": GwMapping("adm0:ne:THA"), "811": GwMapping("adm0:ne:KHM"),
    "812": GwMapping("adm0:ne:LAO"), "820": GwMapping("adm0:ne:MYS"),
    "840": GwMapping("adm0:ne:PHL"),
    "850": GwMapping("adm0:ne:IDN", "2002-05-20", "GW 850 included East Timor before its independence"),
    "900": GwMapping("adm0:ne:AUS"), "910": GwMapping("adm0:ne:PNG"), "940": GwMapping("adm0:ne:SLB"),
}


def gw_entity(code: str, date: str) -> tuple[str | None, str | None]:
    """Present-day entity for a GW code on ``date`` (YYYY-MM-DD), or (None, reason)."""
    m = GW_TO_NE.get(code)
    if m is None:
        return None, f"GW code {code} is not in the reviewed crosswalk"
    if date < m.valid_from:
        return None, m.note or f"GW code {code} differs territorially from the present-day unit before {m.valid_from}"
    return m.entity_id, None


class UcdpFormatError(ValueError):
    pass


REQUIRED = ("id", "type_of_violence", "conflict_new_id", "conflict_name", "dyad_new_id", "dyad_name", "side_a_new_id",
            "side_a", "side_b_new_id", "side_b", "where_prec", "latitude", "longitude", "country", "country_id",
            "date_prec", "date_start", "date_end", "best", "high", "low", "source_article")


def read_csv_bytes(data: bytes) -> Iterator[dict[str, str]]:
    text = data.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text, newline=""))
    missing = [c for c in REQUIRED if c not in (reader.fieldnames or [])]
    if missing:
        raise UcdpFormatError(f"GED CSV lacks columns {missing}")
    yield from reader


def read_ged_zip(path: Path, member: str = GED_MEMBER) -> Iterator[dict[str, str]]:
    with zipfile.ZipFile(path) as z:
        if member not in z.namelist():
            raise UcdpFormatError(f"{path.name} does not contain {member} (has {z.namelist()})")
        yield from read_csv_bytes(z.read(member))


def split_sources(row: dict[str, str]) -> list[dict[str, str]]:
    """Source references. The codebook: multiple sources are separated by ';' in
    source_office, source_date and source_headline; source_article holds the combined
    reference. Only the reference (publisher, date, headline) is kept, never article text."""
    offices = [s.strip() for s in (row.get("source_office") or "").split(";")]
    dates = [s.strip() for s in (row.get("source_date") or "").split(";")]
    heads = [s.strip() for s in (row.get("source_headline") or "").split(";")]
    n = max(len(offices), len(dates), len(heads))
    out: list[dict[str, str]] = []
    if any(offices) or any(heads):
        for i in range(n):
            ref: dict[str, str] = {}
            if i < len(offices) and offices[i]:
                ref["publisher"] = offices[i]
            if i < len(dates) and dates[i] and not dates[i].startswith("1753-01-01"):
                ref["published"] = dates[i][:10]
            if i < len(heads) and heads[i]:
                ref["title"] = heads[i]
            if ref:
                out.append(ref)
    if not out and (row.get("source_article") or "").strip():
        out.append({"citation": row["source_article"].strip()})
    return out


def date_of(value: str) -> str:
    """GED dates are 'YYYY-MM-DD HH:MM:SS.000' with a zero time; keep the date."""
    v = value.strip()[:10]
    if len(v) != 10 or v[4] != "-" or v[7] != "-":
        raise UcdpFormatError(f"unexpected date {value!r}")
    return v


def as_int(value: str) -> int | None:
    v = (value or "").strip()
    if v in ("", "NA"):
        return None
    return int(float(v))


def parse_row(row: dict[str, str]) -> dict[str, Any]:
    """Normalise one GED row (strings) without interpreting it."""
    if row["type_of_violence"] not in VIOLENCE_TYPES:
        raise UcdpFormatError(f"event {row['id']}: unknown type_of_violence {row['type_of_violence']!r}")
    if row["where_prec"] not in WHERE_PREC:
        raise UcdpFormatError(f"event {row['id']}: unknown where_prec {row['where_prec']!r}")
    if row["date_prec"] not in DATE_PREC:
        raise UcdpFormatError(f"event {row['id']}: unknown date_prec {row['date_prec']!r}")
    return {
        "id": row["id"].strip(),
        "violence": row["type_of_violence"],
        "conflict_id": row["conflict_new_id"].strip(), "conflict_name": row["conflict_name"].strip(),
        "dyad_id": row["dyad_new_id"].strip(), "dyad_name": row["dyad_name"].strip(),
        "side_a_id": row["side_a_new_id"].strip(), "side_a": row["side_a"].strip(),
        "side_b_id": row["side_b_new_id"].strip(), "side_b": row["side_b"].strip(),
        "gwnoa": (row.get("gwnoa") or "").strip(), "gwnob": (row.get("gwnob") or "").strip(),
        "where_prec": row["where_prec"], "lat": round(float(row["latitude"]), 5), "lon": round(float(row["longitude"]), 5),
        "where": (row.get("where_coordinates") or "").strip(), "adm_1": (row.get("adm_1") or "").strip(),
        "country": row["country"].strip(), "country_gw": row["country_id"].strip(), "region": (row.get("region") or "").strip(),
        "date_prec": row["date_prec"], "start": date_of(row["date_start"]), "end": date_of(row["date_end"]),
        "clarity": (row.get("event_clarity") or "").strip(),
        "best": as_int(row["best"]), "low": as_int(row["low"]), "high": as_int(row["high"]),
        "deaths_a": as_int(row.get("deaths_a", "")), "deaths_b": as_int(row.get("deaths_b", "")),
        "deaths_civilians": as_int(row.get("deaths_civilians", "")), "deaths_unknown": as_int(row.get("deaths_unknown", "")),
        "number_of_sources": as_int(row.get("number_of_sources", "")),
        "code_status": (row.get("code_status") or "").strip(),
        "sources": split_sources(row),
        "source_original": (row.get("source_original") or "").strip(),
    }
