"""Derive the sparse starfield (public/sky/stars_*.jpg) from CesiumJS's bundled Tycho-2 sky box.

Presentation asset, not data (ADR-040). Only the brightest catalogue stars survive the
threshold; fainter stars, the Milky Way haze and the JPEG noise floor go to black, so space
reads as near-black with a few real stars. No star is added or moved.

usage (from apps/web): python3 scripts/derive-starfield.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

SRC = Path("node_modules/cesium/Build/Cesium/Assets/Textures/SkyBox/tycho2t3_80_{}.jpg")
OUT = Path("public/sky/stars_{}.jpg")
THRESHOLD, FULL, PEAK = 75.0, 200.0, 215.0

for face in ["px", "mx", "py", "my", "pz", "mz"]:
    lum = np.asarray(Image.open(str(SRC).format(face)).convert("L")).astype(float)
    k = np.clip((lum - THRESHOLD) / (FULL - THRESHOLD), 0, 1) ** 0.7
    rgb = (k * PEAK)[..., None] * np.array([0.94, 0.97, 1.0])  # neutral, faintly cool white
    OUT.parent.mkdir(parents=True, exist_ok=True)
    # full resolution: a downscaled face is magnified on screen and stars smear into blobs
    Image.fromarray(rgb.astype("uint8")).save(str(OUT).format(face), quality=92)
    print("wrote", str(OUT).format(face))
