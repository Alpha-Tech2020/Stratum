"""Columnar series building: dedupe, align to a time axis, measure coverage.

Input: (entity_id, year, value) triples. Output: a ``stratum-series`` document with one
value array per entity aligned to ``times``. Rules:

* Missing stays missing: a null upstream value, or a year without a row, is ``null``.
  Nothing is interpolated, carried forward or filled.
* Duplicates: identical (entity, year, value) rows collapse to one; two different values
  for the same (entity, year) fail the build (the source is inconsistent).
* Entities without a single non-null value are omitted (the client shows "no data").
* Output order is sorted, so the document is a pure function of its input."""

from __future__ import annotations

import math
from collections.abc import Iterable
from typing import Any


class ConflictingDuplicate(ValueError):
    pass


def build_series(*, layer_id: str, variable: str, unit: str, data_class: str, source_id: str,
                 years: list[int], triples: Iterable[tuple[str, int, float | None]]) -> tuple[dict[str, Any], dict[str, Any]]:
    pos = {y: i for i, y in enumerate(years)}
    cells: dict[str, dict[int, float | None]] = {}
    duplicates = 0
    for eid, year, value in triples:
        if year not in pos:
            raise ValueError(f"{variable}: year {year} outside the series axis {years[0]}-{years[-1]}")
        if value is not None and not math.isfinite(value):
            raise ValueError(f"{variable}: non-finite value for {eid} {year}")
        row = cells.setdefault(eid, {})
        if year in row:
            if row[year] != value and row[year] is not None and value is not None:
                raise ConflictingDuplicate(f"{variable}: {eid} {year} has values {row[year]} and {value}")
            duplicates += 1
            if row[year] is None:
                row[year] = value
            continue
        row[year] = value
    values: dict[str, list[float | None]] = {}
    observations = 0
    first: int | None = None
    last: int | None = None
    for eid in sorted(cells):
        arr: list[float | None] = [None] * len(years)
        for y, v in cells[eid].items():
            arr[pos[y]] = v
        present = [years[i] for i, v in enumerate(arr) if v is not None]
        if not present:
            continue
        values[eid] = [_num(v) for v in arr]
        observations += len(present)
        first = present[0] if first is None else min(first, present[0])
        last = present[-1] if last is None else max(last, present[-1])
    doc = {"layer_id": layer_id, "variable": variable, "unit": unit, "data_class": data_class, "source_id": source_id,
           "precision": "year", "times": [str(y) for y in years], "values": values}
    coverage = {"records": observations, "entities": len(values), "duplicates_collapsed": duplicates,
                "first_observation": str(first) if first is not None else None,
                "last_observation": str(last) if last is not None else None}
    return doc, coverage


def _num(v: float | None) -> float | int | None:
    """Integers stay integers in JSON (population counts), so values round-trip exactly."""
    if v is None:
        return None
    return int(v) if float(v).is_integer() and abs(v) < 2**53 else v


def expand_observations(doc: dict[str, Any], entity_id: str) -> list[dict[str, Any]]:
    """The observation records a series row stands for (used by validation and tests)."""
    out = []
    for t, v in zip(doc["times"], doc["values"].get(entity_id, [])):
        if v is None:
            continue
        out.append({"entity_id": entity_id, "variable": doc["variable"], "value": v, "unit": doc["unit"],
                    "time": {"start": f"{t}-01-01", "end": f"{t}-12-31", "precision": "year"},
                    "data_class": doc["data_class"], "source_id": doc["source_id"]})
    return out
