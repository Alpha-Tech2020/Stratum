"""Columnar partitions (``schema/columnar-partition.schema.json``).

Many records of one schema are stored as ``constants`` (identical in every record) plus
one column per remaining field. Dotted field names address nested properties
(``location.point``). Dictionary-encoded fields store an index into ``dicts[field]``; fields listed in
``item_dicts`` hold arrays whose *items* are indices into ``dicts[field]``.
``None`` in a column means the field is absent from that record.

``encode`` and ``expand`` are exact inverses for JSON-compatible records, and the
browser implements the same ``expand`` (apps/web/src/data/columnar.ts), so the bundled
bytes and the validated records cannot drift apart."""

from __future__ import annotations

import json
from collections.abc import Iterable
from typing import Any

FORMAT = "columnar/1"


def _flatten(record: dict[str, Any], nested: set[str], prefix: str = "") -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in record.items():
        path = f"{prefix}{k}"
        if path in nested and isinstance(v, dict):
            out.update(_flatten(v, nested, path + "."))
        else:
            out[path] = v
    return out


def _set_path(target: dict[str, Any], path: str, value: Any) -> None:
    parts = path.split(".")
    cur = target
    for p in parts[:-1]:
        cur = cur.setdefault(p, {})
    cur[parts[-1]] = value


def encode(layer_id: str, key: str, record_schema: str, records: list[dict[str, Any]], *,
           nested: Iterable[str] = (), dict_fields: Iterable[str] = (), item_dict_fields: Iterable[str] = ()) -> dict[str, Any]:
    """Encode records. ``nested`` lists object-valued fields to split into dotted columns;
    ``dict_fields`` lists (dotted) fields to dictionary-encode. Fields with the same value in
    every record become constants. Deterministic: field order follows first appearance."""
    nested_set, dict_set, item_set = set(nested), set(dict_fields), set(item_dict_fields)
    flat = [_flatten(r, nested_set) for r in records]
    fields: list[str] = []
    seen: set[str] = set()
    for f in flat:
        for k in f:
            if k not in seen:
                seen.add(k)
                fields.append(k)
    constants: dict[str, Any] = {}
    columns: dict[str, list[Any]] = {}
    dicts: dict[str, list[Any]] = {}
    item_dicts: list[str] = []
    for field in fields:
        values = [f.get(field) for f in flat]
        if flat and all(field in f for f in flat) and all(v == values[0] for v in values):
            _set_path(constants, field, values[0])
            continue
        if field in item_set and all(v is None or isinstance(v, list) for v in values):
            table_i: list[Any] = []
            index_i: dict[str, int] = {}
            col_i: list[list[int] | None] = []
            for v in values:
                if v is None:
                    col_i.append(None)
                    continue
                row: list[int] = []
                for item in v:
                    k = json.dumps(item, sort_keys=True, ensure_ascii=False)
                    if k not in index_i:
                        index_i[k] = len(table_i)
                        table_i.append(item)
                    row.append(index_i[k])
                col_i.append(row)
            dicts[field] = table_i
            item_dicts.append(field)
            columns[field] = col_i
        elif field in dict_set:
            table: list[Any] = []
            index: dict[str, int] = {}
            col: list[int | None] = []
            for v in values:
                if v is None:
                    col.append(None)
                    continue
                k = json.dumps(v, sort_keys=True, ensure_ascii=False)
                if k not in index:
                    index[k] = len(table)
                    table.append(v)
                col.append(index[k])
            dicts[field] = table
            columns[field] = col
        else:
            columns[field] = values
    doc: dict[str, Any] = {"layer_id": layer_id, "key": key, "format": FORMAT, "record_schema": record_schema,
                           "count": len(records), "constants": constants}
    if dicts:
        doc["dicts"] = dicts
    if item_dicts:
        doc["item_dicts"] = item_dicts
    doc["columns"] = columns
    return doc


def _copy(v: Any) -> Any:
    """Copy JSON data (dicts, lists, scalars); much faster than copy.deepcopy for this shape."""
    if isinstance(v, dict):
        return {k: _copy(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_copy(x) for x in v]
    return v


class ColumnarError(ValueError):
    pass


def expand(doc: dict[str, Any]) -> list[dict[str, Any]]:
    """Expand a columnar partition to its records (raises ColumnarError on inconsistency)."""
    n = doc["count"]
    columns: dict[str, list[Any]] = doc["columns"]
    dicts: dict[str, list[Any]] = doc.get("dicts", {})
    item_dicts = set(doc.get("item_dicts", []))
    for field in item_dicts:
        if field not in dicts:
            raise ColumnarError(f"item dictionary {field} is missing")
    for field, col in columns.items():
        if len(col) != n:
            raise ColumnarError(f"column {field} has {len(col)} values for count {n}")
    for field in dicts:
        if field not in columns:
            raise ColumnarError(f"dictionary {field} has no column")
    out: list[dict[str, Any]] = []
    for i in range(n):
        rec = _copy(doc["constants"])
        for field, col in columns.items():
            v = col[i]
            if v is None:
                continue
            if field in item_dicts:
                table = dicts[field]
                if not isinstance(v, list) or not all(isinstance(j, int) and 0 <= j < len(table) for j in v):
                    raise ColumnarError(f"column {field}[{i}] holds an index outside its item dictionary")
                v = [_copy(table[j]) for j in v]
            elif field in dicts:
                if not isinstance(v, int) or not 0 <= v < len(dicts[field]):
                    raise ColumnarError(f"column {field}[{i}] index {v!r} outside its dictionary")
                v = _copy(dicts[field][v])
            _set_path(rec, field, v)
        out.append(rec)
    return out
