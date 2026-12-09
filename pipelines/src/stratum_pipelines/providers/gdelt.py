"""GDELT 2.0 Event Database adapter (15-minute export files).

Format: tab-separated, no header, 61 columns (GDELT 2.0 Event Codebook V2.0, fields listed
in COLUMNS). Files are published every 15 minutes at
``data.gdeltproject.org/gdeltv2/YYYYMMDDHHMMSS.export.CSV.zip``; DATEADDED is the 15-minute
interval in which GDELT first saw the event (UTC). SQLDATE is GDELT's estimate of the date
the event occurred, which for retrospective coverage can be years earlier.

CAMEO labels come from GDELT's lookup ``CAMEO.eventcodes.txt``. Goldstein scale and average
tone are deliberately not carried: they are model scores without a calibrated meaning."""

from __future__ import annotations

import csv
import io
import re
import zipfile
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

BASE = "https://data.gdeltproject.org/gdeltv2/"
EVENTCODES_URL = "https://gdeltproject.org/data/lookups/CAMEO.eventcodes.txt"

COLUMNS = [
    "GLOBALEVENTID", "SQLDATE", "MonthYear", "Year", "FractionDate",
    "Actor1Code", "Actor1Name", "Actor1CountryCode", "Actor1KnownGroupCode", "Actor1EthnicCode", "Actor1Religion1Code",
    "Actor1Religion2Code", "Actor1Type1Code", "Actor1Type2Code", "Actor1Type3Code",
    "Actor2Code", "Actor2Name", "Actor2CountryCode", "Actor2KnownGroupCode", "Actor2EthnicCode", "Actor2Religion1Code",
    "Actor2Religion2Code", "Actor2Type1Code", "Actor2Type2Code", "Actor2Type3Code",
    "IsRootEvent", "EventCode", "EventBaseCode", "EventRootCode", "QuadClass", "GoldsteinScale", "NumMentions",
    "NumSources", "NumArticles", "AvgTone",
    "Actor1Geo_Type", "Actor1Geo_FullName", "Actor1Geo_CountryCode", "Actor1Geo_ADM1Code", "Actor1Geo_ADM2Code",
    "Actor1Geo_Lat", "Actor1Geo_Long", "Actor1Geo_FeatureID",
    "Actor2Geo_Type", "Actor2Geo_FullName", "Actor2Geo_CountryCode", "Actor2Geo_ADM1Code", "Actor2Geo_ADM2Code",
    "Actor2Geo_Lat", "Actor2Geo_Long", "Actor2Geo_FeatureID",
    "ActionGeo_Type", "ActionGeo_FullName", "ActionGeo_CountryCode", "ActionGeo_ADM1Code", "ActionGeo_ADM2Code",
    "ActionGeo_Lat", "ActionGeo_Long", "ActionGeo_FeatureID",
    "DATEADDED", "SOURCEURL",
]

# QuadClass (codebook): 1 verbal cooperation, 2 material cooperation, 3 verbal conflict, 4 material conflict.
QUAD_CLASS = {"1": "Verbal cooperation", "2": "Material cooperation", "3": "Verbal conflict", "4": "Material conflict"}

# ActionGeo_Type (codebook): 1 country, 2 US state, 3 US city, 4 world city, 5 world state (ADM1).
GEO_TYPE = {
    "1": ("country", "GDELT geo type 1: the article names only the country; the coordinates are its centroid"),
    "2": ("adm1", "GDELT geo type 2: US state; the coordinates are its centroid"),
    "3": ("settlement", "GDELT geo type 3: US city or landmark"),
    "4": ("settlement", "GDELT geo type 4: world city or landmark"),
    "5": ("adm1", "GDELT geo type 5: first-order division outside the US; the coordinates are its centroid"),
}

# STRATUM categories from CAMEO codes, most specific rule first. Only categories CAMEO can
# support are defined: elections, trade and energy have no reliable CAMEO code and are not made up.
CATEGORY_RULES: list[tuple[str, tuple[str, ...], str]] = [
    ("agreements", ("057",), "CAMEO 057 Sign formal agreement"),
    ("sanctions", ("163",), "CAMEO 163 Impose embargo, boycott, or sanctions"),
    ("humanitarian", ("073", "075"), "CAMEO 073 Provide humanitarian aid; 075 Grant asylum"),
    ("protest", ("14",), "CAMEO root 14 Protest"),
    ("conflict-security", ("13", "15", "17", "18", "19", "20"),
     "CAMEO roots 13 Threaten, 15 Exhibit force posture, 17 Coerce, 18 Assault, 19 Fight, 20 Use unconventional mass violence"),
    ("diplomatic", ("03", "04", "05"), "CAMEO roots 03 Express intent to cooperate, 04 Consult, 05 Engage in diplomatic cooperation"),
    ("cooperation", ("06", "07"), "CAMEO roots 06 Engage in material cooperation, 07 Provide aid (except 073, 075)"),
    ("political", ("01", "02", "08", "09", "10", "11", "12", "16"),
     "CAMEO roots 01 Make public statement, 02 Appeal, 08 Yield, 09 Investigate, 10 Demand, 11 Disapprove, 12 Reject, "
     "16 Reduce relations (except 163)"),
]
CATEGORY_LABELS = {
    "agreements": "Formal agreements signed", "sanctions": "Sanctions, embargoes and boycotts",
    "humanitarian": "Humanitarian aid and asylum", "protest": "Protests", "conflict-security": "Conflict and security",
    "diplomatic": "Diplomatic activity", "cooperation": "Material cooperation and aid", "political": "Statements, demands and criticism",
}


def category_for(code: str) -> str:
    for cat, prefixes, _ in CATEGORY_RULES:
        if any(code.startswith(p) for p in prefixes):
            return cat
    raise ValueError(f"CAMEO code {code!r} matches no category rule")


def interval_urls(start: datetime, end: datetime) -> list[tuple[str, str]]:
    """(stamp, url) for every 15-minute export file with DATEADDED in [start, end)."""
    out, t = [], start
    while t < end:
        stamp = t.strftime("%Y%m%d%H%M%S")
        out.append((stamp, f"{BASE}{stamp}.export.CSV.zip"))
        t += timedelta(minutes=15)
    return out


class GdeltFormatError(ValueError):
    pass


def read_export(path: Path) -> Iterator[dict[str, str]]:
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        if len(names) != 1:
            raise GdeltFormatError(f"{path.name}: expected one member, found {names}")
        text = z.read(names[0]).decode("utf-8", errors="replace")
    for i, row in enumerate(csv.reader(io.StringIO(text), delimiter="\t", quoting=csv.QUOTE_NONE)):
        if len(row) != len(COLUMNS):
            raise GdeltFormatError(f"{path.name} line {i + 1}: {len(row)} columns, expected {len(COLUMNS)}")
        yield dict(zip(COLUMNS, row))


def read_eventcodes(text: str) -> dict[str, str]:
    out = {}
    for line in text.splitlines()[1:]:
        if "\t" in line:
            code, label = line.split("\t", 1)
            out[code.strip()] = label.strip()
    return out


_URL_OK = re.compile(r"^https?://[^\s<>\"{}|\\^`]+$")


def clean_url(url: str) -> str | None:
    """Return the URL if it is a well-formed http(s) URI, else None (kept out of records)."""
    u = url.strip()
    return u if _URL_OK.match(u) else None


def stamp_iso(stamp: str) -> str:
    return f"{stamp[0:4]}-{stamp[4:6]}-{stamp[6:8]}T{stamp[8:10]}:{stamp[10:12]}:{stamp[12:14]}Z"


def sqldate_iso(d: str) -> str:
    return f"{d[0:4]}-{d[4:6]}-{d[6:8]}"


def num(v: str) -> int:
    return int(v) if v.strip() else 0


def coord(v: str) -> float | None:
    v = v.strip()
    return round(float(v), 4) if v else None


def actor(row: dict[str, str], n: int) -> dict[str, Any]:
    return {k: row[f"Actor{n}{k}"].strip() for k in ("Code", "Name", "CountryCode")}
