"""
Trade Frontier — Master Hero Asset Factory (`tools/blender/build_hero.py`)

Usage:
    blender --background --python tools/blender/build_hero.py

Exports all 37 Hero Vertical Slice `.glb` models + `manifest.json` into
`public/assets/models/` and performs a strict binary GLB contract verification pass.
"""

from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import json
import os
import struct
import time

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

from buildings import build_all_buildings
from kit import EMISSIVE_MAT_COLORS, VALID_MAT_PREFIXES, AssetExportRecord, write_manifest
from props_wildlife_chars import build_all_props_wildlife_chars
from trees import build_all_trees

EXPECTED_37_STEMS = [
    # 4 Hero Buildings
    "town_hall_lv1",
    "house_lv1",
    "house_lv2",
    "house_lv3",
    # 16 Growing Trees
    "tree_oak_sapling",
    "tree_oak_young",
    "tree_oak_mature",
    "tree_oak_ancient",
    "tree_pine_sapling",
    "tree_pine_young",
    "tree_pine_mature",
    "tree_pine_ancient",
    "tree_birch_sapling",
    "tree_birch_young",
    "tree_birch_mature",
    "tree_birch_ancient",
    "tree_willow_sapling",
    "tree_willow_young",
    "tree_willow_mature",
    "tree_willow_ancient",
    # 9 Flora & Environment Props
    "rock_slab_a",
    "rock_slab_b",
    "bush_berry",
    "bush_fern",
    "stepping_stones",
    "lantern_post",
    "reed_clump",
    "lily_pad",
    "wildflower_clump",
    # 5 Peaceful Wildlife
    "wildlife_duck_mallard",
    "wildlife_duck_hen",
    "wildlife_deer",
    "wildlife_rabbit",
    "wildlife_bird",
    # 3 Restyled Villagers
    "villager_mayor",
    "villager_idle",
    "villager_lumberjack",
]


def _parse_glb_json(filepath: str) -> dict:
    with open(filepath, "rb") as fh:
        magic, version, total_len = struct.unpack("<4sII", fh.read(12))
        if magic != b"glTF" or version != 2:
            raise AssertionError(f"{filepath}: Invalid GLB header ({magic!r}, v{version})")
        chunk_len, chunk_type = struct.unpack("<I4s", fh.read(8))
        if chunk_type != b"JSON":
            raise AssertionError(f"{filepath}: Expected JSON chunk first")
        raw_json = fh.read(chunk_len)
        return json.loads(raw_json.decode("utf-8"))


def verify_exported_library(out_dir: str, records: list[AssetExportRecord]) -> None:
    rec_map = {r.stem: r for r in records}
    missing = [s for s in EXPECTED_37_STEMS if s not in rec_map]
    extra = [s for s in rec_map if s not in EXPECTED_37_STEMS]
    if missing or extra or len(records) != 37:
        raise AssertionError(f"Expected exact 37 assets! missing={missing}, extra={extra}, count={len(records)}")

    allowed_prefixes = VALID_MAT_PREFIXES + tuple(EMISSIVE_MAT_COLORS.keys())

    for stem in EXPECTED_37_STEMS:
        rec = rec_map[stem]
        glb_path = os.path.join(out_dir, rec.file)
        if not os.path.isfile(glb_path) or os.path.getsize(glb_path) < 256:
            raise AssertionError(f"{stem}: Missing or tiny GLB at {glb_path}")

        gltf = _parse_glb_json(glb_path)
        gltf_mats = [m["name"] for m in gltf.get("materials", [])]
        for mname in gltf_mats:
            if not mname.startswith(allowed_prefixes):
                raise AssertionError(f"{stem}: Illegal material name '{mname}'")

        # Ensure every non-emissive primitive exports POSITION, NORMAL, and COLOR_0!
        for mesh_def in gltf.get("meshes", []):
            for prim in mesh_def.get("primitives", []):
                attrs = prim.get("attributes", {})
                mat_i = prim.get("material")
                mname = gltf_mats[mat_i] if mat_i is not None else ""
                if "POSITION" not in attrs or "NORMAL" not in attrs:
                    raise AssertionError(f"{stem}: Missing POSITION/NORMAL on '{mname}'")
                if not mname.startswith("Emissive_") and "COLOR_0" not in attrs:
                    raise AssertionError(f"{stem}: Missing COLOR_0 attribute on '{mname}'")

        node_map = {n.get("name"): n for n in gltf.get("nodes", [])}

        # Check ground plane contact (Three.js Y-up min_y near 0.0)
        min_y = rec.bbox_three_yup["min"][1]
        if min_y < -0.05 or min_y > 0.06:
            raise AssertionError(f"{stem}: Ungrounded Three.js min_y={min_y} (bbox={rec.bbox_three_yup})")

        # Category-specific contract checks
        if rec.category == "building":
            half_x = rec.footprint[0] * 0.5
            half_z = rec.footprint[1] * 0.5
            bmin = rec.bbox_three_yup["min"]
            bmax = rec.bbox_three_yup["max"]
            if bmin[0] < -half_x or bmax[0] > half_x or bmin[2] < -half_z or bmax[2] > half_z:
                raise AssertionError(f"{stem}: Exceeds {rec.footprint} plot bounds! bbox={rec.bbox_three_yup}")
            if "light_lantern_01" not in node_map:
                raise AssertionError(f"{stem}: Missing light_lantern_01 socket")
            win_socks = [k for k in node_map if k and k.startswith("light_window_")]
            if not win_socks:
                raise AssertionError(f"{stem}: Missing light_window_* sockets")
            if "Emissive_Window" not in gltf_mats or "Emissive_Lantern" not in gltf_mats:
                raise AssertionError(f"{stem}: Missing Emissive_Window or Emissive_Lantern")
            if "Mat_GroundNoOutline_Sandstone" not in gltf_mats:
                raise AssertionError(f"{stem}: Missing Mat_GroundNoOutline_Sandstone stepping stones")
            if stem == "town_hall_lv1" and len(win_socks) < 3:
                raise AssertionError(f"town_hall_lv1: Expected >= 3 window sockets, got {win_socks}")

        elif rec.category == "tree":
            if "Wind_Foliage" not in node_map:
                raise AssertionError(f"{stem}: Missing mandatory 'Wind_Foliage' canopy node")

        elif stem == "lantern_post":
            if "light_lantern_01" not in node_map or "Emissive_Lantern" not in gltf_mats:
                raise AssertionError("lantern_post: Missing light_lantern_01 or Emissive_Lantern")

        elif stem in ("stepping_stones", "reed_clump", "lily_pad", "wildflower_clump"):
            if not all(m.startswith("Mat_GroundNoOutline_") for m in gltf_mats):
                raise AssertionError(f"{stem}: Must exclusively use Mat_GroundNoOutline_* ({gltf_mats})")

        elif stem == "wildlife_deer":
            if "HeadNeck" not in node_map:
                raise AssertionError("wildlife_deer: Missing child node 'HeadNeck'")

        elif stem == "wildlife_bird":
            if "Wing_L" not in node_map or "Wing_R" not in node_map:
                raise AssertionError("wildlife_bird: Missing child nodes 'Wing_L' / 'Wing_R'")

        elif rec.category == "villager":
            req_nodes = ("Body", "Head", "Arm_L", "Arm_R", "Leg_L", "Leg_R")
            for rn in req_nodes:
                if rn not in node_map:
                    raise AssertionError(f"{stem}: Missing articulated child node '{rn}'")
                if "rotation" in node_map[rn]:
                    raise AssertionError(f"{stem}: Node '{rn}' has non-zero rest rotation {node_map[rn]['rotation']}")
            height_y = rec.bbox_three_yup["size"][1]
            if abs(height_y - 1.45) > 0.04:
                raise AssertionError(f"{stem}: Expected villager height ~1.45u, got {height_y}u")
            if stem == "villager_lumberjack":
                arm_r_idx = [i for i, n in enumerate(gltf["nodes"]) if n.get("name") == "Arm_R"][0]
                arm_children = gltf["nodes"][arm_r_idx].get("children", [])
                if not arm_children:
                    raise AssertionError("villager_lumberjack: Felling axe must be parented to Arm_R!")


def main() -> None:
    t0 = time.time()
    print(f"[HeroFactory] Building 37 Hero GLB models into {OUT_MODELS_DIR} ...")

    records: list[AssetExportRecord] = []
    records.extend(build_all_buildings(OUT_MODELS_DIR))
    records.extend(build_all_trees(OUT_MODELS_DIR))
    records.extend(build_all_props_wildlife_chars(OUT_MODELS_DIR))

    manifest_path = write_manifest(OUT_MODELS_DIR, records)
    verify_exported_library(OUT_MODELS_DIR, records)

    elapsed = time.time() - t0
    print(f"\n[HeroFactory] SUCCESS: Verified 37/37 .glb files + {manifest_path} in {elapsed:.2f}s!")
    print("-" * 92)
    print(f"{'Asset':<30} {'Tris':>6} {'Verts':>6} {'Size (X, Y, Z in Three.js)':<28} {'Sockets'}")
    print("-" * 92)
    for r in records:
        sz = r.bbox_three_yup["size"]
        sz_str = f"{sz[0]:.2f} x {sz[1]:.2f} x {sz[2]:.2f}"
        socks = ", ".join(sorted(r.sockets_three_yup.keys())) if r.sockets_three_yup else "-"
        print(f"{r.file:<30} {r.triangles:>6} {r.vertices:>6} {sz_str:<28} {socks}")
    print("-" * 92)


if __name__ == "__main__":
    main()
