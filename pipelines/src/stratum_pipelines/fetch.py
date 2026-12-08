"""Raw-cache fetching.

Every remote input is downloaded once into ``data/raw/<source>/<version>/`` with a
sidecar ``<file>.meta.json`` recording URL, retrieval time, size and SHA-256. Later runs
reuse the cache (so builds are reproducible and work offline) unless ``refresh=True``.
This module is the seam where server-side scheduled refreshes will plug in."""

from __future__ import annotations

import hashlib
import json
import urllib.request
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path


@dataclass(frozen=True)
class RawArtefact:
    path: Path
    url: str
    retrieved_at: str
    sha256: str
    bytes: int


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_to_cache(url: str, dest: Path, *, refresh: bool = False, expected_sha256: str | None = None,
                   timeout: float = 120.0) -> RawArtefact:
    meta_path = dest.with_name(dest.name + ".meta.json")
    if dest.is_file() and meta_path.is_file() and not refresh:
        meta = json.loads(meta_path.read_text())
        digest = sha256_file(dest)
        if digest != meta["sha256"]:
            raise RuntimeError(f"raw cache corrupted: {dest} hash {digest} != recorded {meta['sha256']}")
    else:
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(dest.name + ".part")
        req = urllib.request.Request(url, headers={"User-Agent": "stratum-pipelines/0.1"})
        with urllib.request.urlopen(req, timeout=timeout) as resp, tmp.open("wb") as out:
            if resp.status != 200:
                raise RuntimeError(f"GET {url} -> HTTP {resp.status}")
            while chunk := resp.read(1 << 20):
                out.write(chunk)
        tmp.replace(dest)
        meta = {
            "url": url,
            "retrieved_at": datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            "sha256": sha256_file(dest),
            "bytes": dest.stat().st_size,
        }
        meta_path.write_text(json.dumps(meta, indent=2) + "\n")
    if expected_sha256 and meta["sha256"] != expected_sha256:
        raise RuntimeError(f"{url}: sha256 {meta['sha256']} does not match pinned {expected_sha256}")
    return RawArtefact(dest, meta["url"], meta["retrieved_at"], meta["sha256"], meta["bytes"])
