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
* duplicates: layer, source, licence, entity, feature and observation identities;
* required metadata: provenance for pipeline-built layers, licence evidence, attribution,
  no per-ingestion timestamps inside bundled canonical records, ``simulated`` data only in
  simulation layers.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import Any

from .validation import schema_errors

MAX_RECORD_PROBLEMS = 20  # per file, so a corrupted dataset yields a readable report
ENTITY_FORMATS = {"stratum-entities"}
POLYGON_TYPES = {"Polygon", "MultiPolygon"}


@dataclass
class CatalogReport:
    sources: dict[str, Any] | None = None
    licenses: dict[str, Any] | None = None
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
        built = any(enc.get(k) for k in ("geometry_path", "entities_path", "observations_path"))
        if built and access["mode"] == "bundled":
            prov = m.get("provenance") or {}
            for key in ("pipeline", "retrieved_at", "source_version", "inputs", "artefacts"):
                if not prov.get(key):
                    self.problem(rel, f"provenance.{key} is required for pipeline-built layers")
            listed = {a["path"]: a.get("role") for a in prov.get("artefacts", [])}
            for key, role in (("geometry_path", "geometry"), ("entities_path", "entities"),
                              ("observations_path", "observations")):
                p = enc.get(key)
                if p and p not in listed:
                    self.problem(rel, f"encoding.{key} {p} is not listed in provenance.artefacts")
                elif p and listed[p] != role:
                    self.problem(rel, f"artefact {p} should have role {role!r}, not {listed[p]!r}")

    def artefacts(self, m: dict[str, Any], rel: str) -> None:
        enc = m["encoding"]
        if m["access"]["mode"] != "remote_client":
            for key in ("geometry_path", "entities_path", "observations_path"):
                p = enc.get(key)
                if p and (path := self.safe_rel(p, rel)) is not None and not path.is_file():
                    self.problem(rel, f"encoding.{key} {p} does not exist")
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
        if enc.get("observations_path"):
            self.observations(m, rel, enc["observations_path"])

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
