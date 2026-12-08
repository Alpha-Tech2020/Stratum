"""Natural Earth Admin-0 countries -> STRATUM entities, observations and geometry.

Outputs (under ``data/processed/ne-admin0-countries/``):
* ``geometry.geojson``   – features keyed by STRATUM entity ID, coordinates rounded to 1e-4°
* ``entities.json``      – one entity per Admin-0 unit (validated against entity.schema.json)
* ``observations.json``  – population / GDP estimates carried by Natural Earth, labelled as estimates
and the layer manifest ``data/catalog/layers/ne-admin0-countries.manifest.json``.

Dates are kept apart (ADR-013):
* observation ``time``            – the reference year the value describes (POP_YEAR, GDP_YEAR)
* ``provenance.source_published`` – release date of Natural Earth v5.1.2
* ``provenance.retrieved_at``     – when this pipeline fetched the input (ingestion metadata)
Processed artefacts depend only on the hash-pinned input, so re-ingesting identical
upstream bytes reproduces them byte for byte; only the manifest's retrieval time moves."""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path
from typing import Any

from shapely.geometry import shape
from shapely.validation import explain_validity

from stratum_core import make_entity_id, validate

from .fetch import RawArtefact, fetch_to_cache, sha256_file
from .geometry import bbox_antimeridian, focus_bbox, round_coords

LAYER_ID = "ne-admin0-countries"
SOURCE_ID = "natural-earth-vector"
VERSION = "5.1.2"
RELEASE_DATE = "2022-05-13"  # from CHANGELOG at tag v5.1.2
URL = f"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v{VERSION}/geojson/ne_50m_admin_0_countries.geojson"
SHA256: str | None = "3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb"  # sha256 of the v5.1.2 file as retrieved 2026-12-08

MISSING = {"-99", "-099", "", None}


def _clean(v: Any) -> Any:
    if isinstance(v, str):
        v = v.strip()
    return None if v in MISSING or v == -99 else v


def _iso_crosswalk(features: list[dict[str, Any]]) -> dict[str, dict[str, str]]:
    """ISO 3166-1 codes per ADM0_A3.

    Uses ISO_* where present. Falls back to Natural Earth's ``*_EH`` ("editor hacked")
    columns only when that code is not already the primary ISO code of another feature —
    otherwise e.g. Australia's Indian Ocean Territories would be given AUS."""
    primary = Counter(_clean(f["properties"]["ISO_A3"]) for f in features)
    out: dict[str, dict[str, str]] = {}
    for f in features:
        p = f["properties"]
        ids: dict[str, str] = {}
        a3 = _clean(p["ISO_A3"])
        if a3:
            ids["iso3166_1_alpha3"] = a3
            if (a2 := _clean(p["ISO_A2"])):
                ids["iso3166_1_alpha2"] = a2
            if (n3 := _clean(p["ISO_N3"])):
                ids["iso3166_1_numeric"] = str(n3).zfill(3)
        else:
            eh = _clean(p["ISO_A3_EH"])
            if eh and primary.get(eh, 0) == 0:
                ids["iso3166_1_alpha3"] = eh
                ids["iso_source"] = "natural_earth_eh"
                if (a2 := _clean(p["ISO_A2_EH"])):
                    ids["iso3166_1_alpha2"] = a2
                if (n3 := _clean(p["ISO_N3_EH"])):
                    ids["iso3166_1_numeric"] = str(n3).zfill(3)
        out[p["ADM0_A3"]] = ids
    return out


def transform(raw: dict[str, Any]) -> tuple[dict, list[dict], list[dict], dict[str, int]]:
    """Pure function of the raw input: no clock, no environment, so outputs are reproducible."""
    features = raw["features"]
    iso = _iso_crosswalk(features)
    geo_features, entities, observations = [], [], []
    stats = Counter()
    seen: set[str] = set()
    for f in features:
        p = f["properties"]
        code = p["ADM0_A3"]
        eid = make_entity_id("adm0", "ne", code)
        if eid in seen:
            raise ValueError(f"duplicate ADM0_A3 {code}")
        seen.add(eid)

        geom = f["geometry"]
        shp = shape(geom)
        if not shp.is_valid:
            stats["invalid_geometry_reported"] += 1
        identifiers = {"ne_adm0_a3": code, **iso[code]}
        if (wd := _clean(p.get("WIKIDATAID"))):
            identifiers["wikidata"] = wd
        if (sov := _clean(p.get("SOV_A3"))):
            identifiers["ne_sov_a3"] = sov
        names = {k: v for k, v in {
            "long": _clean(p.get("NAME_LONG")), "formal": _clean(p.get("FORMAL_EN")),
            "sovereign": _clean(p.get("SOVEREIGNT")), "alt": _clean(p.get("NAME_ALT")),
            "sort": _clean(p.get("NAME_SORT")), "fr": _clean(p.get("NAME_FR")), "es": _clean(p.get("NAME_ES")),
            "de": _clean(p.get("NAME_DE")), "ar": _clean(p.get("NAME_AR")), "zh": _clean(p.get("NAME_ZH")),
            "ru": _clean(p.get("NAME_RU")),
        }.items() if v}
        notes = []
        if identifiers.get("iso_source") == "natural_earth_eh":
            notes.append("ISO codes taken from Natural Earth ISO_*_EH columns: the Natural Earth feature does not "
                         "coincide exactly with the ISO 3166 entity.")
        if "iso3166_1_alpha3" not in identifiers:
            notes.append("No ISO 3166-1 code: identified by Natural Earth ADM0_A3 only.")
        if (n := _clean(p.get("NOTE_ADM0"))):
            notes.append(f"Natural Earth note: {n}")
        entity = {
            "id": eid, "kind": "adm0", "name": p["NAME"], "names": names, "status": p["TYPE"],
            "identifiers": identifiers,
            "classification": {
                "continent": _clean(p.get("CONTINENT")), "region_un": _clean(p.get("REGION_UN")),
                "subregion": _clean(p.get("SUBREGION")), "region_wb": _clean(p.get("REGION_WB")),
                "economy_ne": _clean(p.get("ECONOMY")), "income_group_ne": _clean(p.get("INCOME_GRP")),
            },
            "bbox": bbox_antimeridian(geom),
            "focus_bbox": focus_bbox(geom),
            "label_point": [round(p["LABEL_X"], 4), round(p["LABEL_Y"], 4)],
            "source_id": SOURCE_ID,
        }
        if notes:
            entity["notes"] = " ".join(notes)
        validate(entity, "entity.schema.json", eid)
        entities.append(entity)
        stats[f"status:{p['TYPE']}"] += 1

        for var, label, unit, val_key, year_key in (
            ("population.estimate", "Population estimate", "persons", "POP_EST", "POP_YEAR"),
            ("gdp.estimate_usd_million", "GDP estimate", "USD million", "GDP_MD", "GDP_YEAR"),
        ):
            val, year = _clean(p.get(val_key)), _clean(p.get(year_key))
            if val is None or year is None or (isinstance(val, (int, float)) and val <= 0):
                stats[f"missing:{var}"] += 1
                continue
            obs = {
                "entity_id": eid, "variable": var, "label": label, "value": val, "unit": unit,
                "time": {"start": f"{int(year)}-01-01", "end": f"{int(year)}-12-31", "precision": "year"},
                "data_class": "estimated", "source_id": SOURCE_ID,
                "method": f"Natural Earth attribute {val_key} (reference year {year_key}={int(year)}).",
                "notes": "Indicative figure carried as a cartographic attribute by Natural Earth; the underlying "
                         "statistical series and price basis are not specified in the dataset. Do not use as "
                         "authoritative statistics.",
            }
            validate(obs, "observation.schema.json", f"{eid}:{var}")
            observations.append(obs)

        geo_features.append({"type": "Feature", "id": eid, "properties": {"entity_id": eid},
                             "geometry": round_coords(geom)})
    stats["entities"] = len(entities)
    stats["observations"] = len(observations)
    return {"type": "FeatureCollection", "features": geo_features}, entities, observations, dict(stats)


def _write_json(path: Path, obj: Any, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, ensure_ascii=False, separators=(",", ":")) if compact else \
        json.dumps(obj, ensure_ascii=False, indent=2)
    path.write_text(text + "\n", encoding="utf-8")


def build(data_root: Path, *, refresh: bool = False) -> dict[str, Any]:
    raw_path = data_root / "raw" / "natural-earth" / f"v{VERSION}" / "ne_50m_admin_0_countries.geojson"
    art: RawArtefact = fetch_to_cache(URL, raw_path, refresh=refresh, expected_sha256=SHA256)
    raw = json.loads(art.path.read_text(encoding="utf-8"))
    geometry, entities, observations, stats = transform(raw)

    out_dir = data_root / "processed" / LAYER_ID
    rel = f"processed/{LAYER_ID}"
    _write_json(out_dir / "geometry.geojson", geometry, compact=True)
    _write_json(out_dir / "entities.json", {"layer_id": LAYER_ID, "entities": entities})
    _write_json(out_dir / "observations.json", {"layer_id": LAYER_ID, "observations": observations})

    artefacts = [{"path": f"{rel}/{name}", "sha256": sha256_file(out_dir / name),
                  "bytes": (out_dir / name).stat().st_size, "role": role}
                 for name, role in (("geometry.geojson", "geometry"), ("entities.json", "entities"),
                                    ("observations.json", "observations"))]
    manifest = {
        "schema_version": "1.0",
        "id": LAYER_ID,
        "title": "Countries (Admin 0)",
        "description": "Natural Earth 1:50m Admin-0 countries, dependencies and disputed or indeterminate units "
                       f"({len(entities)} features). Boundaries are de facto as depicted by Natural Earth "
                       f"v{VERSION} and are not an endorsement of any territorial claim.",
        "category": "boundaries",
        "data_class": "reference",
        "representation": {"type": "vector", "geometry": "polygon"},
        "encoding": {"format": "stratum-entities", "geometry_path": f"{rel}/geometry.geojson",
                     "entities_path": f"{rel}/entities.json", "observations_path": f"{rel}/observations.json"},
        "access": {"mode": "bundled", "notes": "Processed by stratum-pipelines and shipped as static files."},
        "entity_kind": "adm0",
        "source_ids": [SOURCE_ID],
        "license_ids": ["natural-earth-public-domain"],
        "temporal": {"type": "snapshot", "reference_date": RELEASE_DATE,
                     "notes": f"Boundaries as published in Natural Earth v{VERSION}. Population/GDP attributes carry "
                              "their own reference years."},
        "provenance": {"retrieved_at": art.retrieved_at, "source_published": RELEASE_DATE, "source_version": VERSION,
                       "source_url": URL,
                       "pipeline": "stratum_pipelines.natural_earth",
                       "inputs": [{"url": URL, "sha256": art.sha256, "bytes": art.bytes,
                                   "retrieved_at": art.retrieved_at}],
                       "artefacts": artefacts},
        "display": {"default_visible": True, "default_opacity": 0.85, "z_index": 10,
                    "stroke": "#8fa3b8", "fill": "#6f8aa6"},
        "attribution": "Boundaries: Natural Earth (public domain)",
    }
    _write_json(data_root / "catalog" / "layers" / f"{LAYER_ID}.manifest.json", manifest)
    return {"layer": LAYER_ID, "raw_sha256": art.sha256, **stats}
