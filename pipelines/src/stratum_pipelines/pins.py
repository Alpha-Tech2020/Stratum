"""Hash pins for upstream inputs (dataset versioning).

Each provider keeps ``pins/<provider>.json`` mapping input URL -> SHA-256 of the bytes the
committed artefacts were built from. A build refuses an input whose hash differs from its
pin, so a changed upstream release never silently changes STRATUM data. Adopting a new
upstream release is explicit: ``stratum-data build --refresh --update-pins``, then review
the diff of pins, artefacts and manifests in a pull request."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from .fetch import RawArtefact, fetch_to_cache

PIN_DIR = Path(__file__).parent / "pins"


class PinMismatch(RuntimeError):
    pass


@dataclass
class Pins:
    provider: str
    update: bool = False
    pins: dict[str, str] = field(default_factory=dict)
    used: set[str] = field(default_factory=set)

    @classmethod
    def load(cls, provider: str, *, update: bool = False) -> "Pins":
        path = PIN_DIR / f"{provider}.json"
        pins = json.loads(path.read_text()) if path.is_file() else {}
        return cls(provider, update, pins)

    def fetch(self, url: str, dest: Path, *, refresh: bool = False, timeout: float = 180.0) -> RawArtefact:
        """Fetch through the raw cache and enforce (or, with ``update``, record) the pin."""
        self.used.add(url)
        art = fetch_to_cache(url, dest, refresh=refresh, timeout=timeout)
        pinned = self.pins.get(url)
        if pinned != art.sha256:
            if not self.update:
                state = "has no pin" if pinned is None else f"sha256 {art.sha256} does not match pin {pinned}"
                raise PinMismatch(f"{url} {state}. Upstream changed or is new: review it, then rebuild with "
                                  "`stratum-data build --refresh --update-pins`.")
            self.pins[url] = art.sha256
        return art

    def save(self) -> None:
        """Write pins (only those used by this build, so retired inputs drop out)."""
        if not self.update:
            return
        PIN_DIR.mkdir(exist_ok=True)
        kept = {u: self.pins[u] for u in sorted(self.used) if u in self.pins}
        (PIN_DIR / f"{self.provider}.json").write_text(json.dumps(kept, indent=2) + "\n")
