"""UN General Assembly voting agreement -> ``unga-vote-agreement`` (country-pair relationships).

Source: Voeten, "United Nations General Assembly Ideal Points" (Harvard Dataverse, CC0),
file AgreementScores.csv: one row per ordered country pair and UNGA session, with the
agreement score "calculated as in Lijphart (1963)" (source codebook) over final-passage
roll-call votes. The source labels each session with year = session + 1945 (checked on every
row): session 79 opened in September 2024 and its votes run into 2025.

STRATUM bundles sessions FIRST_SESSION..latest, one columnar partition per country (the
country as subject, every partner as object), loaded lazily by the country profile. Only the
agreement score is carried; the file's ideal-point distances are model estimates of another
kind and are not mixed in. Country codes are Correlates of War numbers joined through the
registry's ``cow`` crosswalk; unmatched codes are recorded in the manifest."""

from __future__ import annotations

import csv
import io
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from stratum_core import validate

from .intel import write_columnar
from .io import remove_stale, write_json
from .pins import Pins

LAYER_ID = "unga-vote-agreement"
SOURCE_ID = "voeten-unga"
LICENSE_ID = "cc0-1-0"
URL = "https://dataverse.harvard.edu/api/access/datafile/11837234"
DATASET_URL = "https://doi.org/10.7910/DVN/LEJUQZ"
FIRST_SESSION = 70  # labelled 2015 by the source
SESSION_OFFSET = 1945

AGREEMENT_TYPE = {
    "predicate": "unga_vote_agreement",
    "label": "UN General Assembly voting agreement",
    "definition": ("Agreement between two countries' votes on final-passage resolutions in one UNGA session, from the "
                   "Voeten agreement scores, which the source states are calculated as in Lijphart (1963). In Lijphart's "
                   "index a pair scores 1 on a vote when both vote the same way, 0.5 when one abstains and the other votes "
                   "yes or no, and 0 when one votes yes and the other no; the score is the mean over the votes counted."),
    "methodology": ("Values are taken from AgreementScores.csv (column 'agree') as published and rounded to 4 decimals; "
                    "STRATUM does not recompute them. The source's 'year' column is the session number + 1945; a session "
                    "opens in September of that year and its votes can fall in the next year. Country codes are Correlates "
                    "of War numbers mapped to Natural Earth countries through the registry's 'cow' crosswalk."),
    "directed": False,
    "unit": "index (0 to 1)",
    "denominator": ("Final-passage roll-call votes of the session counted for the pair. Under Lijphart's definition these "
                    "are the votes in which both countries recorded yes, no or abstain; the source does not publish the "
                    "number of votes per pair."),
    "missing": ("Absences (a country not voting) are not counted as agreement or disagreement under Lijphart's definition, "
                "but the source does not document its treatment of absences or of two abstentions, and STRATUM could not "
                "check this against the raw votes (UNGA-DM was not reachable from the build environment): treat it as "
                "unverified. A pair with no row in a session (e.g. a non-member) has no value; no value is filled."),
    "not_to_be_read_as": ("Voting similarity is not an alliance, partnership or shared interest. Scores move with the agenda "
                          "(the source warns that, for example, many Middle East votes in one year shift agreement), so a "
                          "change between sessions is not by itself a change in relations."),
}

LIMITATIONS = [
    "Final-passage votes only; consensus resolutions adopted without a vote are not included, so agreement covers only "
    "contested resolutions.",
    "The treatment of absences and of two abstentions is taken from Lijphart's published definition, not verified against "
    "the source's code or the raw votes.",
    "Sessions are labelled by the year they open (session + 1945), not by the calendar year of each vote.",
    "The number of votes behind each score is not published per pair; scores for countries that voted rarely in a session "
    "rest on few votes.",
]


def transform(text: str, cow: dict[str, Any]) -> dict[str, Any]:
    """Pure: CSV text and the cow crosswalk -> {subject_id: [relationship...]}, unmatched codes, sessions."""
    by_subject: dict[str, list[dict[str, Any]]] = defaultdict(list)
    unmatched: dict[str, int] = defaultdict(int)
    sessions: set[int] = set()
    for row in csv.DictReader(io.StringIO(text)):
        session = int(row["session.x"])
        if session < FIRST_SESSION:
            continue
        year = int(row["year"])
        if year != session + SESSION_OFFSET:
            raise ValueError(f"session {session} labelled {year}: expected session + {SESSION_OFFSET}")
        if row["agree"] in ("", "NA"):
            continue
        a, b = cow["mappings"].get(row["ccode1"]), cow["mappings"].get(row["ccode2"])
        for code, ent in ((row["ccode1"], a), (row["ccode2"], b)):
            if ent is None:
                unmatched[code] += 1
        if a is None or b is None:
            continue
        sessions.add(session)
        by_subject[a].append({
            "subject_id": a, "predicate": "unga_vote_agreement", "object_id": b,
            "valid_time": {"start": f"{year}-09-01", "end": f"{year + 1}-08-31", "precision": "year"},
            "weight": round(float(row["agree"]), 4), "unit": "index (0 to 1)",
            "data_class": "observed", "source_id": SOURCE_ID, "method": "unga_vote_agreement",
            "attributes": {"session": session},
        })
    for recs in by_subject.values():
        recs.sort(key=lambda r: (r["attributes"]["session"], r["object_id"]))
    return {"by_subject": dict(by_subject), "unmatched": dict(unmatched), "sessions": sorted(sessions)}


def build(data_root: Path, *, refresh: bool = False, update_pins: bool = False) -> dict[str, Any]:
    pins = Pins.load("un-voting", update=update_pins)
    art = pins.fetch(URL, data_root / "raw" / "voeten" / "AgreementScores.csv", refresh=refresh, timeout=600)
    pins.save()
    reg = json.loads((data_root / "processed" / "stratum-entity-registry" / "crosswalks.json").read_text(encoding="utf-8"))
    cow = next(c for c in reg["crosswalks"] if c["scheme"] == "cow")
    out = transform(art.path.read_text(encoding="utf-8"), cow)
    keys = {s.split(":")[-1]: s for s in out["by_subject"]}
    remove_stale(data_root / "processed" / LAYER_ID, {f"{k}.json" for k in keys})
    parts, arts = [], []
    first, last = out["sessions"][0], out["sessions"][-1]
    for key in sorted(keys):
        recs = out["by_subject"][keys[key]]
        rel, a = write_columnar(data_root, LAYER_ID, key, "relationship", recs, nested=("attributes",),
                                dict_fields=("object_id", "valid_time", "attributes.session"),
                                validate_with="relationship.schema.json")
        parts.append({"key": key, "path": rel, "role": "relationships", "subject_id": keys[key], "records": len(recs)})
        arts.append(a)
    n = sum(p["records"] for p in parts)
    lim = list(LIMITATIONS)
    if out["unmatched"]:
        lim.append("Correlates of War codes without a Natural Earth country (rows dropped): "
                   + ", ".join(f"{c} ({k} rows)" for c, k in sorted(out["unmatched"].items(), key=lambda x: int(x[0]))))
    manifest = {
        "schema_version": "1.0", "id": LAYER_ID, "title": "UN General Assembly voting agreement (Voeten)",
        "description": (f"Pairwise agreement in UN General Assembly final-passage votes for {len(parts)} countries, sessions "
                        f"{first} to {last} (labelled {first + SESSION_OFFSET}–{last + SESSION_OFFSET} by the source): {n} "
                        "country-pair values from Erik Voeten's agreement scores. A measure of voting similarity, not of "
                        "alliance."),
        "category": "geopolitics", "data_class": "observed", "representation": {"type": "network", "geometry": "mixed"},
        "encoding": {"format": "stratum-relationships", "partitions": parts, "relationship_types": [AGREEMENT_TYPE],
                     "limitations": lim},
        "access": {"mode": "bundled", "notes": "Per-country partitions, loaded when a country profile asks for them."},
        "source_ids": [SOURCE_ID], "license_ids": [LICENSE_ID],
        "temporal": {"type": "period", "start": f"{first + SESSION_OFFSET}-09-01", "end": f"{last + SESSION_OFFSET + 1}-08-31",
                     "resolution": "P1Y", "notes": "One value per UNGA session (September to the following September)."},
        "provenance": {"retrieved_at": art.retrieved_at, "source_version": "AgreementScores.csv (Dataverse file 11837234)",
                       "source_url": DATASET_URL, "pipeline": "stratum_pipelines.un_voting",
                       "query": {"first_session": FIRST_SESSION},
                       "inputs": [{"url": art.url, "sha256": art.sha256, "bytes": art.bytes, "retrieved_at": art.retrieved_at}],
                       "artefacts": arts},
        "display": {"default_visible": False, "default_opacity": 1, "z_index": 92},
        "attribution": "Erik Voeten, United Nations General Assembly Ideal Points, Harvard Dataverse (CC0); method: Lijphart (1963)",
    }
    validate(manifest, "layer-manifest.schema.json", LAYER_ID)
    write_json(data_root / "catalog" / "layers" / f"{LAYER_ID}.manifest.json", manifest)
    return {"layer": LAYER_ID, "countries": len(parts), "relationships": n, "sessions": [first, last],
            "unmatched_codes": out["unmatched"]}
