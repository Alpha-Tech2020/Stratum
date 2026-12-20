"""World Bank World Development Indicators -> STRATUM series partitions (one per indicator).

Outputs:
* ``data/processed/wdi-indicators/<variable>.json``  stratum-series partition per indicator
* ``data/registry/variables.json``                   ``wdi.*`` entries (definitions from WDI metadata)
* ``data/catalog/layers/wdi-indicators.manifest.json``

Dates (ADR-013): each value's time is its reference year; ``source_published`` is the WDI
release (API ``lastupdated``); retrieval time lives only in the manifest.

Indicator codes, units and licence were checked against the WDI API metadata on
2026-12-08. A discontinued series is never swapped silently: CO2 uses
EN.GHG.CO2.MT.CE.AR5 (EDGAR, Mt CO2e), the current WDI CO2 series; the former
EN.ATM.CO2E.KT is archived ("WDI Database Archives") and is not used."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from stratum_core import validate

from .crosswalk import Crosswalk
from .io import artefact, remove_stale, write_json
from .pins import Pins
from .providers import world_bank as wb
from .series import build_series

LAYER_ID = "wdi-indicators"
SOURCE_ID = "world-bank-wdi"
LICENSE_ID = "world-bank-cc-by-4-0"
GEOMETRY_LAYER = "ne-admin0-countries"
START_YEAR, END_YEAR = 1990, 2025
YEARS = list(range(START_YEAR, END_YEAR + 1))

# Documented non-ISO World Bank codes mapped to Natural Earth units.
OVERRIDES = {"XKX": ("adm0:ne:KOS", "World Bank code XKX (Kosovo has no ISO 3166-1 code); Natural Earth ADM0_A3 KOS.")}
UNMATCHED_REASONS = {
    "CHI": "Channel Islands is a World Bank aggregate of Jersey and Guernsey, which Natural Earth maps separately; "
           "values are not split between them.",
    "GIB": "Gibraltar has no unit in Natural Earth 1:50m Admin-0.",
}

OBSERVED_RATIONALE = "Official statistics compiled from national and international sources, as published."
SECTOR_NOTE = ("Sector shares of value added need not sum to 100% of GDP: taxes, subsidies and statistical "
               "discrepancies lie outside the three sectors.")


@dataclass(frozen=True)
class Indicator:
    code: str
    unit: str  # display unit, from the indicator's published name (WDI's unit field is terse, e.g. "Unit")
    short_label: str
    topic: str
    data_class: str
    rationale: str
    fmt: dict[str, Any]
    display: dict[str, Any]
    comparison: dict[str, Any]
    notes: list[str] = field(default_factory=list)

    @property
    def variable(self) -> str:
        return "wdi." + self.code.lower()


SEQ_LOG = {"palette": "sequential", "scales": ["log", "linear"], "default_scale": "log"}
SHARE = {"palette": "sequential", "scales": ["linear"], "default_scale": "linear", "domain": [0, 100]}
DIVERGING = {"palette": "diverging", "scales": ["linear"], "default_scale": "linear", "center": 0}
LEVEL = {"difference": "absolute_and_percent", "indexable": True}
RATE = {"difference": "percentage_points", "indexable": False}

INDICATORS: tuple[Indicator, ...] = (
    Indicator("NY.GDP.MKTP.CD", "current US$", "GDP", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "currency_usd"}, SEQ_LOG, LEVEL,
              ["Current US dollars: converted with official annual exchange rates (alternative factors for some "
               "economies), so changes mix real growth, inflation and exchange-rate movements."]),
    Indicator("NY.GDP.PCAP.CD", "current US$ per person", "GDP per capita", "economy", "observed",
              OBSERVED_RATIONALE + " The denominator is mid-year population (UN World Population Prospects estimates).",
              {"kind": "currency_usd"}, SEQ_LOG, LEVEL,
              ["Not adjusted for price-level differences between countries (not PPP)."]),
    Indicator("NY.GDP.MKTP.KD.ZG", "% per year", "Real GDP growth", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "percent", "decimals": 1}, DIVERGING, RATE,
              ["Annual growth of GDP at constant local-currency prices."]),
    Indicator("FP.CPI.TOTL.ZG", "% per year", "Inflation (CPI)", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "percent", "decimals": 1}, DIVERGING, RATE,
              ["Extreme values (hyperinflation) exceed the colour scale; the legend marks clamped ends."]),
    Indicator("SL.UEM.TOTL.ZS", "% of total labour force", "Unemployment", "economy", "estimated",
              "ILO modelled estimates: imputed where national data are missing (WDI: imputed observations are subject "
              "to high uncertainty).",
              {"kind": "percent", "decimals": 1}, {"palette": "sequential", "scales": ["linear"], "default_scale": "linear"}, RATE,
              ["Modelled ILO estimate, not national survey figures; national estimates can differ."]),
    Indicator("NE.TRD.GNFS.ZS", "% of GDP", "Trade (% of GDP)", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "percent", "decimals": 1}, {"palette": "sequential", "scales": ["linear", "log"], "default_scale": "linear"}, RATE,
              ["Exports plus imports of goods and services; can exceed 100% for re-export hubs."]),
    Indicator("SP.POP.TOTL", "persons", "Population", "demographics", "estimated",
              "UN World Population Prospects estimates (de facto mid-year population).",
              {"kind": "count"}, SEQ_LOG, LEVEL),
    Indicator("SP.POP.GROW", "% per year", "Population growth", "demographics", "estimated",
              "Derived by the World Bank from UN World Population Prospects estimates.",
              {"kind": "percent", "decimals": 2}, DIVERGING, RATE),
    Indicator("EN.POP.DNST", "people per km² of land area", "Population density", "demographics", "estimated",
              "Mid-year population estimate divided by FAO land area.",
              {"kind": "density", "decimals": 1}, SEQ_LOG, LEVEL),
    Indicator("SP.URB.TOTL.IN.ZS", "% of total population", "Urban population", "demographics", "estimated",
              "UN World Urbanization Prospects estimates based on national definitions of 'urban'.",
              {"kind": "percent", "decimals": 1}, SHARE, RATE,
              ["National definitions of 'urban' differ, which limits comparison between countries."]),
    Indicator("EN.GHG.CO2.MT.CE.AR5", "Mt CO2e", "CO2 emissions", "environment", "estimated",
              "EDGAR emission inventory: modelled from activity data and emission factors.",
              {"kind": "mass_mt", "decimals": 2}, SEQ_LOG, LEVEL,
              ["Excludes land use, land-use change and forestry (LULUCF).",
               "Replaces the archived WDI series EN.ATM.CO2E.KT (kt, Climate Watch); the two are not interchangeable."]),
    Indicator("EG.FEC.RNEW.ZS", "% of total final energy consumption", "Renewable energy", "environment", "observed",
              "Share computed from IEA and UN energy balances (compiled energy statistics).",
              {"kind": "percent", "decimals": 1}, SHARE, RATE,
              ["Includes traditional biomass (fuelwood, charcoal), so high shares in low-income countries reflect "
               "biomass use rather than modern renewables."]),
    # Phase 4 (2026-12-20): codes, units and licences checked against the WDI API metadata of release 2026-12-16.
    Indicator("NY.GDP.MKTP.KD", "constant 2015 US$", "Real GDP", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "currency_usd"}, SEQ_LOG, LEVEL,
              ["Constant 2015 prices and exchange rates: suited to change over time, not to comparing living costs."]),
    Indicator("NY.GDP.PCAP.KD", "constant 2015 US$ per person", "Real GDP per capita", "economy", "observed",
              OBSERVED_RATIONALE + " The denominator is mid-year population (UN World Population Prospects estimates).",
              {"kind": "currency_usd"}, SEQ_LOG, LEVEL,
              ["Constant 2015 prices and exchange rates; not adjusted for price-level differences (not PPP)."]),
    Indicator("NY.GDP.PCAP.PP.KD", "constant 2021 international $ per person", "GDP per capita (PPP)", "economy", "estimated",
              "Converted with purchasing power parities, which the International Comparison Program estimates from "
              "benchmark price surveys and the World Bank extrapolates to other years.",
              {"kind": "number", "decimals": 0}, SEQ_LOG, LEVEL,
              ["International dollars are a purchasing-power unit, not market US dollars."]),
    Indicator("SI.POV.GINI", "index, 0 to 100", "Gini index", "economy", "estimated",
              "Estimated by the World Bank from household surveys (Poverty and Inequality Platform).",
              {"kind": "number", "decimals": 1}, {"palette": "sequential", "scales": ["linear"], "default_scale": "linear"}, RATE,
              ["Survey years differ between countries, so any single year covers only a minority of them.",
               "Some surveys measure income and others consumption; the two are not directly comparable."]),
    Indicator("BX.KLT.DINV.WD.GD.ZS", "% of GDP", "FDI net inflows", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "percent", "decimals": 1}, DIVERGING, RATE,
              ["Net inflows can be negative (disinvestment) and are extreme in financial centres, where they largely "
               "pass through."]),
    Indicator("NE.EXP.GNFS.ZS", "% of GDP", "Exports (% of GDP)", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "percent", "decimals": 1}, {"palette": "sequential", "scales": ["linear", "log"], "default_scale": "linear"}, RATE,
              ["Gross value of goods and services; can exceed 100% for re-export hubs."]),
    Indicator("NE.IMP.GNFS.ZS", "% of GDP", "Imports (% of GDP)", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "percent", "decimals": 1}, {"palette": "sequential", "scales": ["linear", "log"], "default_scale": "linear"}, RATE,
              ["Gross value of goods and services; can exceed 100% for re-export hubs."]),
    Indicator("NV.AGR.TOTL.ZS", "% of GDP", "Agriculture (% of GDP)", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "percent", "decimals": 1}, SHARE, RATE, [SECTOR_NOTE]),
    Indicator("NV.IND.TOTL.ZS", "% of GDP", "Industry (% of GDP)", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "percent", "decimals": 1}, SHARE, RATE, [SECTOR_NOTE, "Includes construction, mining and utilities as well as manufacturing."]),
    Indicator("NV.SRV.TOTL.ZS", "% of GDP", "Services (% of GDP)", "economy", "observed", OBSERVED_RATIONALE,
              {"kind": "percent", "decimals": 1}, SHARE, RATE, [SECTOR_NOTE]),
    Indicator("EG.USE.PCAP.KG.OE", "kg of oil equivalent per person", "Energy use per capita", "environment", "observed",
              "Computed from IEA and UN energy balances (compiled energy statistics) and mid-year population.",
              {"kind": "number", "decimals": 0}, SEQ_LOG, LEVEL,
              ["Primary energy before transformation to other end-use fuels."]),
    Indicator("EN.GHG.CO2.PC.CE.AR5", "t CO2e per person", "CO2 emissions per capita", "environment", "estimated",
              "EDGAR emission inventory (modelled from activity data and emission factors) divided by population.",
              {"kind": "number", "decimals": 2}, SEQ_LOG, LEVEL,
              ["Excludes land use, land-use change and forestry (LULUCF).",
               "Territorial emissions: goods consumed elsewhere count where they are produced.",
               "Some very small territories have implausible values in the source (in 2024: Palau 82.8, Faroe Islands "
               "0.04, Marshall Islands 0.003). They are shown as published; check them before drawing conclusions."]),
)


def _text(meta: dict[str, str], key: str) -> str | None:
    v = meta.get(key, "").strip()
    return v or None


def transform(indicator_raw: dict[str, Any], metadata_raw: dict[str, Any], economies_raw: Any,
              crosswalk: Crosswalk) -> dict[str, Any]:
    """Pure function of the (hash-pinned) inputs and the reference entities."""
    economy_list = wb.parse_economies(economies_raw)
    economies = wb.economy_lookup(economy_list)
    series_docs: dict[str, dict[str, Any]] = {}
    coverage: dict[str, dict[str, Any]] = {}
    variables: list[dict[str, Any]] = []
    releases: set[str] = set()
    matched: set[str] = set()
    unmatched: dict[str, dict[str, str]] = {}
    for ind in INDICATORS:
        meta = wb.parse_series_metadata(metadata_raw[ind.code], ind.code)
        if meta.get("License_Type", "").replace(" ", "").upper() not in {"CCBY-4.0", "CCBY4.0"}:
            raise ValueError(f"{ind.code}: licence {meta.get('License_Type')!r} is not CC BY 4.0; review before use")
        lastupdated, rows = wb.parse_indicator(indicator_raw[ind.code], ind.code)
        releases.add(lastupdated)
        triples = []
        for r in rows:
            econ = economies.get(r.code)
            if econ is None:
                raise ValueError(f"{ind.code}: row for unknown economy {r.code}")
            if econ.is_aggregate:
                continue
            code = econ.code
            eid = crosswalk.match(code)
            if eid is None:
                if r.value is not None:
                    unmatched[code] = {"code": code, "name": econ.name,
                                       "reason": UNMATCHED_REASONS.get(code, "No Natural Earth Admin-0 unit with this ISO 3166-1 alpha-3 code.")}
                continue
            matched.add(code)
            triples.append((eid, r.year, r.value))
        unit = ind.unit
        doc, cov = build_series(layer_id=LAYER_ID, variable=ind.variable, unit=unit, data_class=ind.data_class,
                                source_id=SOURCE_ID, years=YEARS, triples=triples)
        validate(doc, "series.schema.json", ind.variable)
        series_docs[ind.variable] = doc
        coverage[ind.variable] = cov
        var = {
            "id": ind.variable, "label": meta.get("IndicatorName") or ind.code, "short_label": ind.short_label,
            "unit": unit, "source_unit": _text(meta, "Unitofmeasure"), "topic": ind.topic, "source_id": SOURCE_ID, "source_code": ind.code,
            "source_url": f"https://data.worldbank.org/indicator/{ind.code}", "license_id": LICENSE_ID,
            "data_class": ind.data_class, "data_class_rationale": ind.rationale, "periodicity": "annual",
            "definition": _text(meta, "Longdefinition") or meta.get("IndicatorName", ind.code),
            "methodology": _text(meta, "Statisticalconceptandmethodology"),
            "limitations": _text(meta, "Limitationsandexceptions"),
            "source_organization": _text(meta, "Source"),
            "aggregation_method": _text(meta, "Aggregationmethod"),
            "notes": ind.notes, "format": ind.fmt, "display": ind.display, "comparison": ind.comparison,
        }
        variables.append({k: v for k, v in var.items() if v not in (None, [])})
    for v in variables:
        validate({"variables": [v]}, "variables.schema.json", v["id"])
    return {"series": series_docs, "coverage": coverage, "variables": variables, "releases": sorted(releases),
            "matching": {
                "method": f"World Bank economy code = {crosswalk.scheme} of {GEOMETRY_LAYER} entities, plus documented overrides",
                "matched": len(matched),
                "excluded_aggregates": sum(1 for e in economy_list if e.is_aggregate),
                "overrides": [{"code": c, "entity_id": e, "reason": r} for c, (e, r) in sorted(OVERRIDES.items())],
                "unmatched": [unmatched[c] for c in sorted(unmatched)],
            }}


def merge_variables(path: Path, prefix: str, new: list[dict[str, Any]]) -> None:
    existing = json.loads(path.read_text(encoding="utf-8"))["variables"] if path.is_file() else []
    kept = [v for v in existing if not v["id"].startswith(prefix)]
    doc = {"variables": sorted(kept + new, key=lambda v: v["id"])}
    validate(doc, "variables.schema.json", str(path))
    write_json(path, doc)


def build(data_root: Path, *, refresh: bool = False, update_pins: bool = False) -> dict[str, Any]:
    pins = Pins.load("world-bank-wdi", update=update_pins)
    raw_dir = data_root / "raw" / "world-bank-wdi" / "api-v2"
    arts = []

    def get(url: str, name: str) -> Any:
        art = pins.fetch(url, raw_dir / name, refresh=refresh)
        arts.append(art)
        return json.loads(art.path.read_text(encoding="utf-8"))

    economies_raw = get(wb.economies_url(), "economies.json")
    indicator_raw, metadata_raw = {}, {}
    for ind in INDICATORS:
        indicator_raw[ind.code] = get(wb.indicator_url(ind.code, START_YEAR, END_YEAR), f"{ind.code}.{START_YEAR}-{END_YEAR}.json")
        metadata_raw[ind.code] = get(wb.series_metadata_url(ind.code), f"{ind.code}.metadata.json")
    crosswalk = Crosswalk.from_layer(data_root, GEOMETRY_LAYER, "iso3166_1_alpha3", OVERRIDES)
    out = transform(indicator_raw, metadata_raw, economies_raw, crosswalk)
    pins.save()

    rel_dir = f"processed/{LAYER_ID}"
    files = {f"{v}.json" for v in out["series"]}
    remove_stale(data_root / rel_dir, files)
    partitions, artefacts = [], []
    for ind in INDICATORS:
        rel = f"{rel_dir}/{ind.variable}.json"
        write_json(data_root / rel, out["series"][ind.variable], compact=True)
        cov = out["coverage"][ind.variable]
        part = {"key": ind.variable, "path": rel, "role": "series", "variable": ind.variable,
                "start": f"{START_YEAR}-01-01", "end": f"{END_YEAR}-12-31", "records": cov["records"], "entities": cov["entities"]}
        if cov["first_observation"]:
            part["first_observation"] = cov["first_observation"]
            part["last_observation"] = cov["last_observation"]
        partitions.append(part)
        artefacts.append(artefact(data_root, rel, "series"))
    merge_variables(data_root / "registry" / "variables.json", "wdi.", out["variables"])

    release = out["releases"][-1]
    retrieved = max(a.retrieved_at for a in arts)
    m = out["matching"]
    manifest = {
        "schema_version": "1.0",
        "id": LAYER_ID,
        "title": "World Development Indicators",
        "description": (f"{len(INDICATORS)} World Bank WDI indicators for {START_YEAR}-{END_YEAR}, joined to Natural Earth "
                        f"countries ({m['matched']} economies matched; {len(m['unmatched'])} economies with data could not "
                        "be matched and are listed in provenance). Shown as a choropleth that recolours the country "
                        "layer; each indicator is a separately loaded partition. Values are annual observations as "
                        "published by WDI: missing years stay missing (no interpolation). Data class is set per "
                        "indicator (observed or estimated)."),
        "category": "economy",
        "data_class": "observed",
        "representation": {"type": "timeseries", "geometry": "polygon"},
        "encoding": {"format": "stratum-series", "geometry_layer": GEOMETRY_LAYER,
                     "variables": [i.variable for i in INDICATORS], "partitions": partitions},
        "access": {"mode": "bundled", "notes": "Processed by stratum-pipelines from the World Bank Indicators API and "
                                               "shipped as static files; each indicator loads only when needed."},
        "entity_kind": "adm0",
        "source_ids": [SOURCE_ID],
        "license_ids": [LICENSE_ID],
        "temporal": {"type": "series", "start": f"{START_YEAR}-01-01", "end": f"{END_YEAR}-12-31", "resolution": "P1Y",
                     "notes": "Annual observations (calendar or national fiscal year, per WDI). Recent years are "
                              "incomplete for many economies and are revised in later WDI releases."},
        "provenance": {
            "retrieved_at": retrieved, "source_published": release, "source_version": f"WDI release {release}",
            "source_url": "https://api.worldbank.org/v2/sources/2", "pipeline": "stratum_pipelines.world_bank_wdi",
            "query": {"start_year": START_YEAR, "end_year": END_YEAR, "api": "World Bank Indicators API v2"},
            "entity_matching": m,
            "inputs": [{"url": a.url, "sha256": a.sha256, "bytes": a.bytes, "retrieved_at": a.retrieved_at} for a in arts],
            "artefacts": artefacts,
        },
        "display": {"default_visible": False, "default_opacity": 0.85, "z_index": 20},
        "attribution": "The World Bank: World Development Indicators (CC BY 4.0); data producers named per indicator",
    }
    if len(out["releases"]) > 1:
        manifest["provenance"]["source_version"] += f" (indicators report lastupdated {', '.join(out['releases'])})"
    validate(manifest, "layer-manifest.schema.json", LAYER_ID)
    write_json(data_root / "catalog" / "layers" / f"{LAYER_ID}.manifest.json", manifest)
    return {"layer": LAYER_ID, "release": release, "indicators": len(INDICATORS), "matched": m["matched"],
            "unmatched": [u["code"] for u in m["unmatched"]],
            "observations": sum(c["records"] for c in out["coverage"].values())}
