"""Catalogue integrity checks.

``check_catalog`` inspects everything a client could load and returns *all* problems
rather than stopping at the first:

* JSON Schema compliance of registers, the catalogue index, every manifest and every
  entity and observation record (geometry is checked structurally);
* manifest integrity: file naming, unique IDs, register cross-references, safe relative
  paths, encoding paths covered by provenance artefacts, catalogue index freshness;
* artefact integrity: existence, byte size and SHA-256;
* entity references: observations, geometry features and ``parent_ids`` must resolve,
  entity kinds and sources must agree with their layer;
* duplicates: layer, source, licence, variable, entity, feature, observation, series
  period, partition and event identities;
* partitioned layers (``stratum-series``, ``stratum-events``): every partition exists, is
  hash-listed with its role, matches its declared counts and extent; series agree with the
  variable register and expand to valid observations; events validate and resolve;
* required metadata: provenance for pipeline-built layers, licence evidence, attribution,
  no per-ingestion timestamps inside bundled canonical records, ``simulated`` data only in
  simulation layers.
"""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import Any

from .columnar import ColumnarError, expand
from .validation import records_schema_errors, schema_errors

MAX_RECORD_PROBLEMS = 20  # per file, so a corrupted dataset yields a readable report
ENTITY_FORMATS = {"stratum-entities"}
PARTITIONED_FORMATS = {
    "stratum-series": {"series"},
    "stratum-events": {"events"},
    "stratum-intel-events": {"intel-events"},
    "stratum-entity-registry": {"entities", "crosswalks"},
    "stratum-relationships": {"relationships"},
    "stratum-event-counts": {"counts"},
}
POLYGON_TYPES = {"Polygon", "MultiPolygon"}


@dataclass
class CatalogReport:
    sources: dict[str, Any] | None = None
    licenses: dict[str, Any] | None = None
    variables: dict[str, Any] | None = None
    manifests: list[dict[str, Any]] = field(default_factory=list)
    index: dict[str, Any] | None = None
    problems: list[str] = field(default_factory=list)
    stats: dict[str, int] = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return not self.problems


def catalog_index(manifests: list[dict[str, Any]]) -> dict[str, Any]:
    """The catalogue index clients read first: layers ordered by z-index, then id."""
    ordered = sorted(manifests, key=lambda m: (m["display"]["z_index"], m["id"]))
    return {
        "schema_version": "1.0",
        "generated_by": "stratum_pipelines.catalog",
        "layers": [{"id": m["id"], "manifest": f"catalog/layers/{m['id']}.manifest.json"} for m in ordered],
    }


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class _Checker:
    def __init__(self, root: Path, check_index: bool) -> None:
        self.root = root
        self.check_index = check_index
        self.report = CatalogReport()
        self.source_ids: set[str] = set()
        self.license_by_id: dict[str, dict[str, Any]] = {}
        self.entities: dict[str, str] = {}  # entity id -> layer id
        self.parent_refs: list[tuple[str, str, str]] = []  # (layer, entity, parent)
        self.observation_refs: list[tuple[str, str, int, str]] = []  # (layer, file, index, entity)
        self.series_refs: list[tuple[str, str]] = []  # (file, entity)
        self.event_refs: list[tuple[str, str, str]] = []  # (file, event id, entity)
        self.override_refs: list[tuple[str, str]] = []  # (manifest, entity)
        self.variable_by_id: dict[str, dict[str, Any]] = {}
        self.event_ids: dict[str, str] = {}  # event id -> file
        self.geometry_layers: list[tuple[str, str]] = []  # (manifest rel, referenced layer)
        self.relationship_refs: list[tuple[str, str]] = []  # (file, entity)
        self.relationship_keys: set[str] = set()
        self.crosswalk_refs: list[tuple[str, str]] = []  # (file, entity)

    # -- helpers -------------------------------------------------------------------
    def problem(self, where: str, message: str) -> None:
        self.report.problems.append(f"{where}: {message}")

    def count(self, key: str, n: int = 1) -> None:
        self.report.stats[key] = self.report.stats.get(key, 0) + n

    def load_json(self, rel: str) -> Any:
        path = self.root / rel
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            self.problem(rel, "file not found")
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            self.problem(rel, f"invalid JSON ({exc})")
        return None

    def schema(self, instance: Any, schema: str, where: str) -> bool:
        errors = schema_errors(instance, schema)
        for err in errors[:MAX_RECORD_PROBLEMS]:
            self.problem(where, f"{schema} {err}")
        return not errors

    def safe_rel(self, rel: str, where: str) -> Path | None:
        """Resolve a manifest path; it must stay inside the data root."""
        p = PurePosixPath(rel)
        if p.is_absolute() or ".." in p.parts or "\\" in rel or not rel:
            self.problem(where, f"path {rel!r} must be relative to the data root without '..'")
            return None
        return self.root / rel

    # -- registers -----------------------------------------------------------------
    def registers(self) -> None:
        sources = self.load_json("registry/sources.json")
        licenses = self.load_json("registry/licenses.json")
        if licenses is not None and self.schema(licenses, "licenses.schema.json", "registry/licenses.json"):
            self.report.licenses = licenses
            for lic in licenses["licenses"]:
                if lic["id"] in self.license_by_id:
                    self.problem("registry/licenses.json", f"duplicate licence id {lic['id']}")
                self.license_by_id[lic["id"]] = lic
                ver = lic["verification"]
                if ver["status"] == "verified" and not ver.get("evidence_url"):
                    self.problem("registry/licenses.json", f"licence {lic['id']} is marked verified without evidence_url")
        if sources is not None and self.schema(sources, "sources.schema.json", "registry/sources.json"):
            self.report.sources = sources
            for src in sources["sources"]:
                if src["id"] in self.source_ids:
                    self.problem("registry/sources.json", f"duplicate source id {src['id']}")
                self.source_ids.add(src["id"])
                if self.report.licenses is not None and src["license_id"] not in self.license_by_id:
                    self.problem("registry/sources.json", f"source {src['id']} references unknown licence {src['license_id']}")
        rel = "registry/variables.json"
        if not (self.root / rel).is_file():
            return  # optional until a series layer needs it (checked per layer)
        variables = self.load_json(rel)
        if variables is not None and self.schema(variables, "variables.schema.json", rel):
            self.report.variables = variables
            for v in variables["variables"]:
                if v["id"] in self.variable_by_id:
                    self.problem(rel, f"duplicate variable id {v['id']}")
                self.variable_by_id[v["id"]] = v
                if self.report.sources is not None and v["source_id"] not in self.source_ids:
                    self.problem(rel, f"variable {v['id']} references unknown source {v['source_id']}")
                if self.report.licenses is not None and v["license_id"] not in self.license_by_id:
                    self.problem(rel, f"variable {v['id']} references unknown licence {v['license_id']}")
                if v["data_class"] == "simulated":
                    self.problem(rel, f"variable {v['id']}: 'simulated' is only valid for simulation outputs")
                d = v["display"]
                if d["default_scale"] not in d["scales"]:
                    self.problem(rel, f"variable {v['id']}: default_scale {d['default_scale']} is not among its scales")

    # -- manifests -----------------------------------------------------------------
    def manifests(self) -> None:
        seen: set[str] = set()
        layer_dir = self.root / "catalog" / "layers"
        for path in sorted(layer_dir.glob("*.manifest.json")):
            rel = path.relative_to(self.root).as_posix()
            m = self.load_json(rel)
            if m is None or not self.schema(m, "layer-manifest.schema.json", rel):
                continue
            if m["id"] in seen:
                self.problem(rel, f"duplicate layer id {m['id']}")
            seen.add(m["id"])
            if path.name != f"{m['id']}.manifest.json":
                self.problem(rel, "file name must be <id>.manifest.json")
            self.manifest_metadata(m, rel)
            self.artefacts(m, rel)
            if m["encoding"]["format"] in ENTITY_FORMATS and m["access"]["mode"] != "remote_client":
                self.entity_layer(m, rel)
            if m["encoding"]["format"] in PARTITIONED_FORMATS and m["access"]["mode"] != "remote_client":
                self.partitioned_layer(m, rel)
            for o in (m.get("provenance") or {}).get("entity_matching", {}).get("overrides", []):
                self.override_refs.append((rel, o["entity_id"]))
            self.report.manifests.append(m)
        self.count("layers", len(self.report.manifests))

    def manifest_metadata(self, m: dict[str, Any], rel: str) -> None:
        if self.report.sources is not None:
            for sid in m["source_ids"]:
                if sid not in self.source_ids:
                    self.problem(rel, f"unknown source {sid}")
        if self.report.licenses is not None:
            for lid in m["license_ids"]:
                if lid not in self.license_by_id:
                    self.problem(rel, f"unknown licence {lid}")
                elif self.license_by_id[lid]["attribution_required"] and not m["attribution"].strip():
                    self.problem(rel, f"licence {lid} requires attribution but the manifest's attribution is empty")
        if m["category"] == "simulation" and m["data_class"] != "simulated":
            self.problem(rel, "simulation layers must have data_class 'simulated'")
        if m["data_class"] == "simulated" and m["category"] != "simulation":
            self.problem(rel, "data_class 'simulated' is only valid for simulation layers")
        enc, access = m["encoding"], m["access"]
        if access["mode"] == "remote_client" and not str(enc.get("url", "")).startswith("https://"):
            self.problem(rel, "remote_client layers must use an https:// url")
        # Pipeline-built layers (bundled files) must say where they came from.
        built = any(enc.get(k) for k in ("geometry_path", "entities_path", "observations_path", "search_path", "partitions"))
        if built and access["mode"] == "bundled":
            prov = m.get("provenance") or {}
            for key in ("pipeline", "retrieved_at", "source_version", "inputs", "artefacts"):
                if not prov.get(key):
                    self.problem(rel, f"provenance.{key} is required for pipeline-built layers")
            listed = {a["path"]: a.get("role") for a in prov.get("artefacts", [])}
            for key, role in (("geometry_path", "geometry"), ("entities_path", "entities"),
                              ("observations_path", "observations"), ("search_path", "search")):
                p = enc.get(key)
                if p and p not in listed:
                    self.problem(rel, f"encoding.{key} {p} is not listed in provenance.artefacts")
                elif p and listed[p] != role:
                    self.problem(rel, f"artefact {p} should have role {role!r}, not {listed[p]!r}")
            for part in enc.get("partitions", []):
                if part["path"] not in listed:
                    self.problem(rel, f"partition {part['key']} path {part['path']} is not listed in provenance.artefacts")
                elif listed[part["path"]] != part["role"]:
                    self.problem(rel, f"artefact {part['path']} should have role {part['role']!r}, not {listed[part['path']]!r}")

    def artefacts(self, m: dict[str, Any], rel: str) -> None:
        enc = m["encoding"]
        if m["access"]["mode"] != "remote_client":
            for key in ("geometry_path", "entities_path", "observations_path", "search_path"):
                p = enc.get(key)
                if p and (path := self.safe_rel(p, rel)) is not None and not path.is_file():
                    self.problem(rel, f"encoding.{key} {p} does not exist")
            for part in enc.get("partitions", []):
                if (path := self.safe_rel(part["path"], rel)) is not None and not path.is_file():
                    self.problem(rel, f"partition {part['key']} {part['path']} does not exist")
        seen: set[str] = set()
        for art in (m.get("provenance") or {}).get("artefacts", []):
            if art["path"] in seen:
                self.problem(rel, f"artefact {art['path']} listed twice")
            seen.add(art["path"])
            path = self.safe_rel(art["path"], rel)
            if path is None:
                continue
            if not path.is_file():
                self.problem(rel, f"artefact {art['path']} missing")
                continue
            size = path.stat().st_size
            if size != art["bytes"]:
                self.problem(rel, f"artefact {art['path']} is {size} bytes, manifest records {art['bytes']}")
            digest = sha256_file(path)
            if digest != art["sha256"]:
                self.problem(rel, f"artefact {art['path']} sha256 {digest} does not match manifest {art['sha256']}")
            self.count("artefacts_verified")

    # -- entity layers ---------------------------------------------------------------
    def entity_layer(self, m: dict[str, Any], rel: str) -> None:
        layer, enc = m["id"], m["encoding"]
        ent_rel = enc["entities_path"]
        doc = self.load_json(ent_rel) if self.safe_rel(ent_rel, rel) else None
        layer_entities: set[str] = set()
        if doc is not None:
            if not isinstance(doc, dict) or not isinstance(doc.get("entities"), list):
                self.problem(ent_rel, "expected an object with an 'entities' array")
            else:
                if doc.get("layer_id") != layer:
                    self.problem(ent_rel, f"layer_id {doc.get('layer_id')!r} does not match manifest {layer!r}")
                bad = 0
                for i, e in enumerate(doc["entities"]):
                    where = f"{ent_rel}[{i}]"
                    if schema_errors(e, "entity.schema.json"):
                        bad += 1
                        if bad <= MAX_RECORD_PROBLEMS:
                            self.schema(e, "entity.schema.json", where)
                        continue
                    eid = e["id"]
                    if eid in layer_entities or eid in self.entities:
                        other = self.entities.get(eid, layer)
                        self.problem(where, f"duplicate entity id {eid} (also in layer {other})")
                    layer_entities.add(eid)
                    self.entities.setdefault(eid, layer)
                    if eid.split(":", 1)[0] != e["kind"]:
                        self.problem(where, f"id {eid} does not start with its kind {e['kind']!r}")
                    if m.get("entity_kind") and e["kind"] != m["entity_kind"]:
                        self.problem(where, f"kind {e['kind']!r} differs from layer entity_kind {m['entity_kind']!r}")
                    if e["source_id"] not in m["source_ids"]:
                        self.problem(where, f"source {e['source_id']} is not among the layer's source_ids")
                    for parent in e.get("parent_ids", []):
                        self.parent_refs.append((layer, eid, parent))
                if bad > MAX_RECORD_PROBLEMS:
                    self.problem(ent_rel, f"{bad - MAX_RECORD_PROBLEMS} more entities fail entity.schema.json")
                self.count("entities", len(layer_entities))
        self.geometry(m, rel, layer_entities)
        if enc.get("search_path") and doc is not None and isinstance(doc, dict):
            self.search_index(enc["search_path"], rel, doc.get("entities") or [])
        if enc.get("observations_path"):
            self.observations(m, rel, enc["observations_path"])

    def search_index(self, path: str, rel: str, entities: list[dict[str, Any]]) -> None:
        """The search index may only repeat entity fields: same ids, names, points and parents."""
        idx = self.load_json(path) if self.safe_rel(path, rel) else None
        if idx is None:
            return
        from .validation import schema_errors
        errs = schema_errors(idx, "search-index.schema.json")
        if errs:
            self.problem(path, f"search-index schema: {errs[0]}")
            return
        want = {e["id"]: [e["id"], e["name"], (e.get("attributes") or {}).get("category"), e["label_point"][0],
                          e["label_point"][1], (e.get("parent_ids") or [None])[0]] for e in entities if e.get("label_point")}
        got = {r[0]: r for r in idx.get("rows", [])}
        if set(got) != set(want):
            self.problem(path, f"search index ids differ from entities ({len(set(got) ^ set(want))} differences)")
        for k, row in got.items():
            if k in want and row != want[k]:
                self.problem(path, f"search row {k} does not match its entity")
                break

    def geometry(self, m: dict[str, Any], rel: str, layer_entities: set[str]) -> None:
        geo_rel = m["encoding"]["geometry_path"]
        fc = self.load_json(geo_rel) if self.safe_rel(geo_rel, rel) else None
        if fc is None:
            return
        if not isinstance(fc, dict) or fc.get("type") != "FeatureCollection" or not isinstance(fc.get("features"), list):
            self.problem(geo_rel, "not a GeoJSON FeatureCollection")
            return
        polygon_layer = m["representation"].get("geometry") == "polygon"
        ids: set[str] = set()
        issues = 0

        def issue(msg: str) -> None:
            nonlocal issues
            issues += 1
            if issues <= MAX_RECORD_PROBLEMS:
                self.problem(geo_rel, msg)

        for i, f in enumerate(fc["features"]):
            fid = f.get("id") if isinstance(f, dict) else None
            if not isinstance(fid, str):
                issue(f"feature {i} has no string id")
                continue
            if fid in ids:
                issue(f"duplicate feature id {fid}")
            ids.add(fid)
            if fid not in layer_entities:
                issue(f"feature {fid} does not reference an entity in {m['encoding']['entities_path']}")
            props = f.get("properties") or {}
            if "entity_id" in props and props["entity_id"] != fid:
                issue(f"feature {fid} properties.entity_id {props['entity_id']!r} differs from its id")
            geom = f.get("geometry")
            gtype = geom.get("type") if isinstance(geom, dict) else None
            if not gtype or not isinstance(geom.get("coordinates"), list):
                issue(f"feature {fid} has no valid geometry")
            elif polygon_layer and gtype not in POLYGON_TYPES:
                issue(f"feature {fid} is a {gtype} in a polygon layer")
        if issues > MAX_RECORD_PROBLEMS:
            self.problem(geo_rel, f"{issues - MAX_RECORD_PROBLEMS} more geometry problems")
        if polygon_layer:
            missing = sorted(layer_entities - ids)
            if missing:
                self.problem(geo_rel, f"{len(missing)} entities have no geometry, e.g. {', '.join(missing[:5])}")
        self.count("features", len(ids))

    def observations(self, m: dict[str, Any], rel: str, obs_rel: str) -> None:
        if self.safe_rel(obs_rel, rel) is None:
            return
        doc = self.load_json(obs_rel)
        if doc is None:
            return
        if not isinstance(doc, dict) or not isinstance(doc.get("observations"), list):
            self.problem(obs_rel, "expected an object with an 'observations' array")
            return
        if doc.get("layer_id") != m["id"]:
            self.problem(obs_rel, f"layer_id {doc.get('layer_id')!r} does not match manifest {m['id']!r}")
        bundled = m["access"]["mode"] == "bundled"
        keys: set[str] = set()
        obs_ids: set[str] = set()
        issues = 0
        for i, o in enumerate(doc["observations"]):
            where = f"{obs_rel}[{i}]"
            if schema_errors(o, "observation.schema.json"):
                issues += 1
                if issues <= MAX_RECORD_PROBLEMS:
                    self.schema(o, "observation.schema.json", where)
                continue
            found: list[str] = []
            key = json.dumps([o["entity_id"], o["variable"], o["time"], o["source_id"]], sort_keys=True)
            if key in keys:
                found.append(f"duplicate observation of {o['variable']} for {o['entity_id']} at {o['time']}")
            keys.add(key)
            if "id" in o:
                if o["id"] in obs_ids:
                    found.append(f"duplicate observation id {o['id']}")
                obs_ids.add(o["id"])
            if o["source_id"] not in self.source_ids:
                found.append(f"unknown source {o['source_id']}")
            if o["data_class"] == "simulated" and m["category"] != "simulation":
                found.append("'simulated' observation in a non-simulation layer")
            if bundled and "retrieved_at" in o:
                found.append("bundled observations must not carry retrieved_at (ingestion metadata belongs in "
                             "manifest provenance)")
            self.observation_refs.append((m["id"], obs_rel, i, o["entity_id"]))
            for msg in found:
                issues += 1
                if issues <= MAX_RECORD_PROBLEMS:
                    self.problem(where, msg)
        if issues > MAX_RECORD_PROBLEMS:
            self.problem(obs_rel, f"{issues - MAX_RECORD_PROBLEMS} more observation problems")
        self.count("observations", len(keys))

    # -- partitioned layers (series, events) -------------------------------------------
    def partitioned_layer(self, m: dict[str, Any], rel: str) -> None:
        enc = m["encoding"]
        allowed = PARTITIONED_FORMATS[enc["format"]]
        keys: set[str] = set()
        for part in enc["partitions"]:
            if part["key"] in keys:
                self.problem(rel, f"duplicate partition key {part['key']}")
            keys.add(part["key"])
            if part["role"] not in allowed:
                self.problem(rel, f"partition {part['key']} has role {part['role']!r}; {enc['format']} needs one of {sorted(allowed)}")
                continue
            if self.safe_rel(part["path"], rel) is None or not (self.root / part["path"]).is_file():
                continue
            role = part["role"]
            if role == "series":
                self.series_partition(m, rel, part)
            elif role == "events":
                self.events_partition(m, rel, part)
            elif role == "intel-events":
                self.intel_events_partition(m, rel, part)
            elif role in ("entities", "crosswalks"):
                self.registry_partition(m, rel, part)
            elif role == "relationships":
                self.relationships_partition(m, rel, part)
            elif role == "counts":
                self.counts_partition(m, rel, part)
        if enc["format"] == "stratum-series":
            self.geometry_layers.append((rel, enc["geometry_layer"]))
            declared = enc["variables"]
            if len(set(declared)) != len(declared):
                self.problem(rel, "encoding.variables lists a variable twice")
            with_part = {p.get("variable") for p in enc["partitions"]}
            for v in declared:
                if v not in with_part:
                    self.problem(rel, f"variable {v} has no partition")
        if enc["format"] == "stratum-relationships":
            preds = [t["predicate"] for t in enc["relationship_types"]]
            if len(set(preds)) != len(preds):
                self.problem(rel, "relationship_types lists a predicate twice")
        if enc["format"] == "stratum-intel-events":
            cats = [c["id"] for c in enc["event_categories"]]
            if len(set(cats)) != len(cats):
                self.problem(rel, "event_categories lists a category twice")

    def series_partition(self, m: dict[str, Any], rel: str, part: dict[str, Any]) -> None:
        path = part["path"]
        doc = self.load_json(path)
        if doc is None or not self.schema(doc, "series.schema.json", path):
            return
        found: list[str] = []
        var_id = doc["variable"]
        if doc["layer_id"] != m["id"]:
            found.append(f"layer_id {doc['layer_id']!r} does not match manifest {m['id']!r}")
        if part.get("variable") != var_id or var_id not in m["encoding"]["variables"]:
            found.append(f"variable {var_id} does not match partition {part['key']} / encoding.variables")
        var = self.variable_by_id.get(var_id)
        if var is None:
            found.append(f"variable {var_id} is not in registry/variables.json")
        else:
            for key in ("unit", "data_class", "source_id"):
                if doc[key] != var[key]:
                    found.append(f"{key} {doc[key]!r} differs from the variable register ({var[key]!r})")
        if doc["source_id"] not in m["source_ids"]:
            found.append(f"source {doc['source_id']} is not among the layer's source_ids")
        if doc["data_class"] == "simulated" and m["category"] != "simulation":
            found.append("'simulated' series in a non-simulation layer")
        times = doc["times"]
        if any(b <= a for a, b in zip(times, times[1:])):
            found.append("times must be strictly increasing (no duplicate periods)")
        t0, t1 = m["temporal"].get("start", "")[:4], m["temporal"].get("end", "9999")[:4]
        if times and (times[0] < t0 or times[-1] > t1):
            found.append(f"times {times[0]}-{times[-1]} fall outside the layer's temporal extent {t0}-{t1}")
        records = 0
        for eid, arr in doc["values"].items():
            if len(arr) != len(times):
                found.append(f"{eid}: {len(arr)} values for {len(times)} times")
                continue
            if any(isinstance(v, float) and not math.isfinite(v) for v in arr):
                found.append(f"{eid}: non-finite value")
            present = [(t, v) for t, v in zip(times, arr) if v is not None]
            if not present:
                found.append(f"{eid}: row has no observations (omit entities without data)")
                continue
            records += len(present)
            self.series_refs.append((path, eid))
            # Expanding a cell must yield a valid observation record: the two forms cannot drift.
            t, v = present[0]
            obs = {"entity_id": eid, "variable": var_id, "value": v, "unit": doc["unit"],
                   "time": {"start": f"{t}-01-01", "end": f"{t}-12-31", "precision": "year"},
                   "data_class": doc["data_class"], "source_id": doc["source_id"]}
            for err in schema_errors(obs, "observation.schema.json")[:1]:
                found.append(f"{eid} {t} does not expand to a valid observation: {err}")
        if part.get("records") is not None and part["records"] != records:
            found.append(f"partition records {part['records']} != {records} observations in the file")
        if part.get("entities") is not None and part["entities"] != len(doc["values"]):
            found.append(f"partition entities {part['entities']} != {len(doc['values'])} in the file")
        for msg in found[:MAX_RECORD_PROBLEMS]:
            self.problem(path, msg)
        self.count("series_observations", records)

    def events_partition(self, m: dict[str, Any], rel: str, part: dict[str, Any]) -> None:
        path = part["path"]
        doc = self.load_json(path)
        if doc is None:
            return
        if not isinstance(doc, dict) or not isinstance(doc.get("events"), list):
            self.problem(path, "expected an events-partition object")
            return
        events = doc["events"]
        shell = {k: v for k, v in doc.items() if k != "events"} | {"events": []}
        if not self.schema(shell, "events-partition.schema.json", path):
            return
        issues = 0

        def issue(msg: str) -> None:
            nonlocal issues
            issues += 1
            if issues <= MAX_RECORD_PROBLEMS:
                self.problem(path, msg)

        if doc["layer_id"] != m["id"]:
            issue(f"layer_id {doc['layer_id']!r} does not match manifest {m['id']!r}")
        if doc["key"] != part["key"]:
            issue(f"key {doc['key']!r} does not match partition {part['key']!r}")
        start, end = part.get("start"), part.get("end")
        for i, ev in enumerate(events):
            errs = schema_errors(ev, "event.schema.json")
            if errs:
                issue(f"[{i}] event.schema.json {errs[0]}")
                continue
            if ev["id"] in self.event_ids:
                issue(f"[{i}] duplicate event id {ev['id']} (also in {self.event_ids[ev['id']]})")
            self.event_ids[ev["id"]] = path
            t = ev["time"].get("instant") or ev["time"].get("start")
            if (start and t[:10] < start[:10]) or (end and t[:10] > end[:10]):
                issue(f"[{i}] event {ev['id']} at {t} is outside partition {part['key']} ({start} - {end})")
            if ev["source_id"] not in m["source_ids"]:
                issue(f"[{i}] source {ev['source_id']} is not among the layer's source_ids")
            if ev["data_class"] == "simulated" and m["category"] != "simulation":
                issue(f"[{i}] 'simulated' event in a non-simulation layer")
            if m["access"]["mode"] == "bundled" and "retrieved_at" in ev.get("attributes", {}):
                issue(f"[{i}] bundled events must not carry retrieved_at")
            for eid in ev.get("entity_ids", []):
                self.event_refs.append((path, ev["id"], eid))
        if part.get("records") is not None and part["records"] != len(events):
            issue(f"partition records {part['records']} != {len(events)} events in the file")
        if issues > MAX_RECORD_PROBLEMS:
            self.problem(path, f"{issues - MAX_RECORD_PROBLEMS} more event problems")
        self.count("events", len(events))


    # -- Phase 3 partitions ------------------------------------------------------------------
    def _columnar(self, m: dict[str, Any], part: dict[str, Any], record_schema: str) -> list[dict[str, Any]] | None:
        path = part["path"]
        doc = self.load_json(path)
        if doc is None:
            return None
        if not isinstance(doc, dict):
            self.problem(path, "expected a columnar partition object")
            return None
        if not self.schema(doc, "columnar-partition.schema.json", path):
            return None
        if doc["layer_id"] != m["id"]:
            self.problem(path, f"layer_id {doc['layer_id']!r} does not match manifest {m['id']!r}")
        if doc["key"] != part["key"]:
            self.problem(path, f"key {doc['key']!r} does not match partition {part['key']!r}")
        if doc["record_schema"] != record_schema:
            self.problem(path, f"record_schema {doc['record_schema']!r}; this layer needs {record_schema!r}")
            return None
        try:
            records = expand(doc)
        except ColumnarError as exc:
            self.problem(path, f"cannot expand: {exc}")
            return None
        if part.get("records") is not None and part["records"] != len(records):
            self.problem(path, f"partition records {part['records']} != {len(records)} records in the file")
        return records

    def intel_events_partition(self, m: dict[str, Any], rel: str, part: dict[str, Any]) -> None:
        path = part["path"]
        records = self._columnar(m, part, "intel-event")
        if records is None:
            return
        cats = {c["id"] for c in m["encoding"]["event_categories"]}
        start, end = part.get("start"), part.get("end")
        bundled = m["access"]["mode"] == "bundled"
        issues = 0

        def issue(msg: str) -> None:
            nonlocal issues
            issues += 1
            if issues <= MAX_RECORD_PROBLEMS:
                self.problem(path, msg)

        invalid = records_schema_errors(records, "intel-event.schema.json")
        for i, ev in enumerate(records):
            if i in invalid:
                issue(f"[{i}] intel-event.schema.json {invalid[i]}")
                continue
            eid = ev["id"]
            if eid in self.event_ids:
                issue(f"[{i}] duplicate event id {eid} (also in {self.event_ids[eid]})")
            self.event_ids[eid] = path
            if eid != f"{ev['provider_id']}:{ev['provider_event_id']}":
                issue(f"[{i}] id {eid} must be '<provider_id>:<provider_event_id>'")
            if ev["category"] not in cats:
                issue(f"[{i}] category {ev['category']!r} is not among the layer's event_categories")
            if ev["provider_id"] not in m["source_ids"]:
                issue(f"[{i}] provider {ev['provider_id']} is not among the layer's source_ids")
            if ev["license_id"] not in m["license_ids"]:
                issue(f"[{i}] licence {ev['license_id']} is not among the layer's license_ids")
            if ev["data_class"] == "simulated":
                issue(f"[{i}] 'simulated' event in a non-simulation layer")
            if bundled and "retrieved_at" in ev:
                issue(f"[{i}] bundled events must not carry retrieved_at (it belongs in manifest provenance)")
            t = ev["occurred"].get("instant") or ev["occurred"].get("start")
            if (start and t[:10] < start[:10]) or (end and t[:10] > end[:10]):
                issue(f"[{i}] event {eid} at {t} is outside partition {part['key']} ({start} - {end})")
            if "end" in ev["occurred"] and ev["occurred"]["end"] < ev["occurred"]["start"]:
                issue(f"[{i}] event {eid} ends before it starts")
            loc = ev["location"]
            if loc["precision"] == "country" and "point" in loc:
                issue(f"[{i}] event {eid}: country-level precision must not carry a point")
            if loc["precision"] not in ("country", "unknown") and "point" not in loc:
                issue(f"[{i}] event {eid}: precision {loc['precision']} requires a coded point")
            if "point" in loc and not (-180 <= loc["point"][0] <= 180 and -90 <= loc["point"][1] <= 90):
                issue(f"[{i}] event {eid}: point {loc['point']} is not a longitude/latitude")
            for ent in ev.get("entities", []):
                self.event_refs.append((path, eid, ent["id"]))
            if loc.get("country_id"):
                self.event_refs.append((path, eid, loc["country_id"]))
        if issues > MAX_RECORD_PROBLEMS:
            self.problem(path, f"{issues - MAX_RECORD_PROBLEMS} more event problems")
        self.count("intel_events", len(records))

    def registry_partition(self, m: dict[str, Any], rel: str, part: dict[str, Any]) -> None:
        path = part["path"]
        doc = self.load_json(path)
        if doc is None or not self.schema(doc, "entity-registry-partition.schema.json", path):
            return
        if doc["layer_id"] != m["id"] or doc["key"] != part["key"]:
            self.problem(path, f"belongs to {doc['layer_id']}/{doc['key']}, not {m['id']}/{part['key']}")
        n = 0
        for i, e in enumerate(doc.get("entities", [])):
            where = f"{path}[{i}]"
            eid = e["id"]
            if eid in self.entities:
                self.problem(where, f"duplicate entity id {eid} (also in layer {self.entities[eid]})")
            self.entities.setdefault(eid, m["id"])
            if eid.split(":", 1)[0] != e["kind"]:
                self.problem(where, f"id {eid} does not start with its kind {e['kind']!r}")
            if part.get("entity_kind") and e["kind"] != part["entity_kind"]:
                self.problem(where, f"kind {e['kind']!r} differs from partition entity_kind {part['entity_kind']!r}")
            if e["source_id"] not in m["source_ids"]:
                self.problem(where, f"source {e['source_id']} is not among the layer's source_ids")
            for parent in e.get("parent_ids", []):
                self.parent_refs.append((m["id"], eid, parent))
            n += 1
        for cw in doc.get("crosswalks", []):
            if cw["source_id"] not in self.source_ids:
                self.problem(path, f"crosswalk {cw['scheme']} references unknown source {cw['source_id']}")
            for code, eid in cw["mappings"].items():
                self.crosswalk_refs.append((path, eid))
            for a in cw["ambiguous"]:
                if a["code"] in cw["mappings"]:
                    self.problem(path, f"crosswalk {cw['scheme']}: code {a['code']} is both mapped and ambiguous")
                if len(a["candidates"]) < 2:
                    self.problem(path, f"crosswalk {cw['scheme']}: ambiguous code {a['code']} lists fewer than two candidates")
                for eid in a["candidates"]:
                    self.crosswalk_refs.append((path, eid))
            for u in cw["unmatched"]:
                if u["code"] in cw["mappings"]:
                    self.problem(path, f"crosswalk {cw['scheme']}: code {u['code']} is both mapped and unmatched")
        if part.get("records") is not None:
            got = n if part["role"] == "entities" else sum(len(c["mappings"]) for c in doc.get("crosswalks", []))
            if part["records"] != got:
                self.problem(path, f"partition records {part['records']} != {got} in the file")
        self.count("registry_entities", n)

    def relationships_partition(self, m: dict[str, Any], rel: str, part: dict[str, Any]) -> None:
        path = part["path"]
        records = self._columnar(m, part, "relationship")
        if records is None:
            return
        preds = {t["predicate"] for t in m["encoding"]["relationship_types"]}
        issues = 0

        def issue(msg: str) -> None:
            nonlocal issues
            issues += 1
            if issues <= MAX_RECORD_PROBLEMS:
                self.problem(path, msg)

        invalid = records_schema_errors(records, "relationship.schema.json")
        for i, r in enumerate(records):
            if i in invalid:
                issue(f"[{i}] relationship.schema.json {invalid[i]}")
                continue
            if r["predicate"] not in preds:
                issue(f"[{i}] predicate {r['predicate']!r} is not defined in relationship_types")
            if r.get("method") and r["method"] not in preds:
                issue(f"[{i}] method {r['method']!r} is not defined in relationship_types")
            if r["source_id"] not in m["source_ids"]:
                issue(f"[{i}] source {r['source_id']} is not among the layer's source_ids")
            if r["data_class"] == "simulated":
                issue(f"[{i}] 'simulated' relationship outside a simulation layer")
            if part.get("subject_id") and r["subject_id"] != part["subject_id"]:
                issue(f"[{i}] subject {r['subject_id']} differs from partition subject {part['subject_id']}")
            key = r.get("id") or json.dumps([r["subject_id"], r["predicate"], r["object_id"], r.get("valid_time")], sort_keys=True)
            if key in self.relationship_keys:
                issue(f"[{i}] duplicate relationship {r['subject_id']} {r['predicate']} {r['object_id']} {r.get('valid_time')}")
            self.relationship_keys.add(key)
            self.relationship_refs.append((path, r["subject_id"]))
            self.relationship_refs.append((path, r["object_id"]))
        if issues > MAX_RECORD_PROBLEMS:
            self.problem(path, f"{issues - MAX_RECORD_PROBLEMS} more relationship problems")
        self.count("relationships", len(records))

    def counts_partition(self, m: dict[str, Any], rel: str, part: dict[str, Any]) -> None:
        path = part["path"]
        doc = self.load_json(path)
        if doc is None or not self.schema(doc, "event-counts.schema.json", path):
            return
        found: list[str] = []
        if doc["layer_id"] != m["id"] or doc["key"] != part["key"]:
            found.append(f"belongs to {doc['layer_id']}/{doc['key']}, not {m['id']}/{part['key']}")
        if doc["source_id"] not in m["source_ids"]:
            found.append(f"source {doc['source_id']} is not among the layer's source_ids")
        times = doc["times"]
        if any(b <= a for a, b in zip(times, times[1:])):
            found.append("times must be strictly increasing")
        nt, nc = len(times), len(doc["categories"])
        total = 0
        for eid, triples in doc["counts"].items():
            self.relationship_refs.append((path, eid))
            seen: set[tuple[int, int]] = set()
            for t, c, n in triples:
                if t >= nt or c >= nc:
                    found.append(f"{eid}: index ({t}, {c}) out of range")
                    break
                if (t, c) in seen:
                    found.append(f"{eid}: period {times[t]} category {c} listed twice")
                    break
                seen.add((t, c))
                total += n
        if part.get("records") is not None and part["records"] != total:
            found.append(f"partition records {part['records']} != {total} counted records")
        for msg in found[:MAX_RECORD_PROBLEMS]:
            self.problem(path, msg)
        self.count("counted_records", total)

    # -- cross-layer -----------------------------------------------------------------
    def references(self) -> None:
        unresolved: dict[str, list[str]] = {}
        for _layer, obs_rel, i, eid in self.observation_refs:
            if eid not in self.entities:
                unresolved.setdefault(obs_rel, []).append(f"[{i}] {eid}")
        for obs_rel, refs in unresolved.items():
            self.problem(obs_rel, f"{len(refs)} observations reference unknown entities, e.g. {', '.join(refs[:5])}")
        for layer, eid, parent in self.parent_refs:
            if parent not in self.entities:
                self.problem(f"layer {layer}", f"entity {eid} has unknown parent {parent}")
        series_unresolved: dict[str, list[str]] = {}
        for path, eid in self.series_refs:
            if eid not in self.entities:
                series_unresolved.setdefault(path, []).append(eid)
        for path, refs in series_unresolved.items():
            self.problem(path, f"{len(refs)} series rows reference unknown entities, e.g. {', '.join(refs[:5])}")
        event_unresolved: dict[str, list[str]] = {}
        for path, ev, eid in self.event_refs:
            if eid not in self.entities:
                event_unresolved.setdefault(path, []).append(f"{ev}->{eid}")
        for path, refs in event_unresolved.items():
            self.problem(path, f"{len(refs)} events reference unknown entities, e.g. {', '.join(refs[:5])}")
        for kind, refs_list in (("relationships/counts", self.relationship_refs), ("crosswalk", self.crosswalk_refs)):
            missing: dict[str, list[str]] = {}
            for path, eid in refs_list:
                if eid not in self.entities:
                    missing.setdefault(path, []).append(eid)
            for path, refs in missing.items():
                uniq = sorted(set(refs))
                self.problem(path, f"{len(uniq)} {kind} references to unknown entities, e.g. {', '.join(uniq[:5])}")
        for rel, eid in self.override_refs:
            if eid not in self.entities:
                self.problem(rel, f"entity_matching override targets unknown entity {eid}")
        layers = {m["id"]: m for m in self.report.manifests}
        for rel, target in self.geometry_layers:
            g = layers.get(target)
            if g is None:
                self.problem(rel, f"geometry_layer {target} is not a layer in the catalogue")
            elif g["encoding"]["format"] not in ENTITY_FORMATS or g["representation"].get("geometry") != "polygon":
                self.problem(rel, f"geometry_layer {target} is not a polygon entity layer")

    def index(self) -> None:
        rel = "catalog/index.json"
        on_disk = self.load_json(rel)
        if on_disk is None:
            return
        if not self.schema(on_disk, "catalog-index.schema.json", rel):
            return
        self.report.index = on_disk
        for entry in on_disk["layers"]:
            if self.safe_rel(entry["manifest"], rel) and not (self.root / entry["manifest"]).is_file():
                self.problem(rel, f"layer {entry['id']} manifest {entry['manifest']} does not exist")
        if self.check_index and on_disk != catalog_index(self.report.manifests):
            self.problem(rel, "stale: it does not match the manifests; run `stratum-data build`")


def check_catalog(root: Path, *, check_index: bool = True) -> CatalogReport:
    checker = _Checker(root, check_index)
    checker.registers()
    checker.manifests()
    checker.references()
    checker.index()
    return checker.report
