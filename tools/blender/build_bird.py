"""
Trade Frontier — Articulated Songbird Rebuild (`tools/blender/build_bird.py`)

Usage:
    blender --background --python tools/blender/build_bird.py

Rebuilds ONLY `public/assets/models/wildlife_bird.glb` (Body / Head / Tail / Wing_L /
WingTip_L / Wing_R / WingTip_R rig) and patches its `manifest.json` entry in place, so
the other 69 v0.1 models stay byte-identical. `build_v01.py` uses the same builder.
"""

from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import json
import os

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

from props_wildlife_chars import build_wildlife_bird  # noqa: E402

REQUIRED_NODES = ("Body", "Head", "Tail", "Wing_L", "WingTip_L", "Wing_R", "WingTip_R")


def main() -> None:
    rec = build_wildlife_bird(OUT_MODELS_DIR)
    missing = [n for n in REQUIRED_NODES if n not in rec.nodes]
    if missing:
        raise AssertionError(f"wildlife_bird: missing rig nodes {missing}")

    manifest_path = os.path.join(OUT_MODELS_DIR, "manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)
    manifest["models"][rec.stem] = {
        "file": rec.file,
        "path": f"/assets/models/{rec.file}",
        "category": rec.category,
        "footprint": rec.footprint,
        "vertices": rec.vertices,
        "triangles": rec.triangles,
        "bbox": rec.bbox_three_yup,
        "materials": rec.materials,
        "sockets": rec.sockets_three_yup,
        "nodes": rec.nodes,
    }
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")

    print(
        f"[build_bird] wildlife_bird.glb: {rec.vertices} verts / {rec.triangles} tris, "
        f"bbox {rec.bbox_three_yup['size']}, nodes {rec.nodes}"
    )


if __name__ == "__main__":
    main()
