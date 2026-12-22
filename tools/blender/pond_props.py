"""
Handcrafted pond shoreline & water-surface GLB props for Trade Frontier:
  - pond_shore_rocks.glb: Smooth water-worn creek cobblestones & mossy shoreline boulder
  - pond_lily_leaf.glb:   3-leaf notched floating lily pad cluster (no bloom, pairs naturally with lily_pad)
  - pond_driftwood.glb:   Weathered silver-cedar creek log with moss tufts & tucked river pebbles

Run via Blender headless:
  blender --background --python tools/blender/pond_props.py
"""

from __future__ import annotations

import json
import math
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from kit import (  # noqa: E402
    AssetExportRecord,
    PartBuilder,
    clear_scene,
    export_glb_and_record,
    make_transform,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(REPO_ROOT, "public", "assets", "models")


def build_pond_shore_rocks(out_dir: str) -> AssetExportRecord:
    """Cluster of smooth water-worn river boulders & pebbles with damp slate bases and moss caps."""
    clear_scene()
    pb = PartBuilder(seed=411)

    # 1. Main low flat-topped creek boulder (broad, naturally rounded, settles cleanly on sloped bank)
    pb.add_smooth_ellipsoid(
        center=(0.0, 0.0, 0.08),
        radii=(0.38, 0.30, 0.22),
        mat_name="Mat_Prop_RiverStone",
        hex_color="#899499",
        u_segs=10,
        v_segs=6,
        rot_deg=(2.0, -4.0, 14.0),
        wobble=0.11,
        flatten_bottom=0.55,
    )
    # Damp dark-slate waterline base skirt
    pb.add_smooth_ellipsoid(
        center=(0.02, -0.02, 0.01),
        radii=(0.40, 0.32, 0.11),
        mat_name="Mat_Prop_RiverStone",
        hex_color="#536068",
        u_segs=10,
        v_segs=5,
        wobble=0.10,
        flatten_bottom=0.50,
    )
    # Soft painterly moss cushion hugging the sunlit shoulder
    pb.add_smooth_ellipsoid(
        center=(-0.09, 0.05, 0.23),
        radii=(0.21, 0.17, 0.065),
        mat_name="Mat_Prop_MossCap",
        hex_color="#4D9647",
        u_segs=10,
        v_segs=5,
        rot_deg=(4.0, -6.0, 22.0),
        wobble=0.13,
        flatten_bottom=0.45,
    )

    # 2. Companion medium river cobble tucked beside main rock
    pb.add_smooth_ellipsoid(
        center=(0.30, -0.16, 0.06),
        radii=(0.22, 0.18, 0.14),
        mat_name="Mat_Prop_RiverStone",
        hex_color="#9AA2A5",
        u_segs=9,
        v_segs=5,
        rot_deg=(-3.0, 5.0, -32.0),
        wobble=0.10,
        flatten_bottom=0.50,
    )
    # 3. Third smooth warm grey-tan river pebble
    pb.add_smooth_ellipsoid(
        center=(-0.27, -0.19, 0.045),
        radii=(0.17, 0.14, 0.11),
        mat_name="Mat_Prop_RiverStone",
        hex_color="#ABA79B",
        u_segs=8,
        v_segs=5,
        rot_deg=(2.0, 3.0, 48.0),
        wobble=0.09,
        flatten_bottom=0.45,
    )
    # 4. Small accent water pebbles near the water's edge
    for cx, cy, rx, ry, rz, yaw, col in (
        (0.14, 0.25, 0.13, 0.10, 0.08, 18.0, "#7D888E"),
        (-0.16, 0.24, 0.10, 0.08, 0.065, -40.0, "#9BA19D"),
        (0.41, 0.06, 0.09, 0.08, 0.055, 65.0, "#6F7B82"),
    ):
        pb.add_smooth_ellipsoid(
            center=(cx, cy, rz * 0.45),
            radii=(rx, ry, rz),
            mat_name="Mat_Prop_RiverStone",
            hex_color=col,
            u_segs=8,
            v_segs=4,
            rot_deg=(0.0, 0.0, yaw),
            wobble=0.08,
            flatten_bottom=0.40,
        )

    pb.to_object("Pond_Shore_Rocks")
    return export_glb_and_record(out_dir, "pond_shore_rocks", "prop", footprint=(1, 1))


def build_pond_lily_leaf(out_dir: str) -> AssetExportRecord:
    """Cluster of 3 varied notched floating green lily pads (zero lotus bloom for natural ratio)."""
    clear_scene()
    pb = PartBuilder(seed=412)

    def add_notched_pad(cx: float, cy: float, rad: float, yaw_deg: float, col: str, z_off: float) -> None:
        n_sec = 10
        notch_half = math.radians(21.0)
        span = 2.0 * math.pi - 2.0 * notch_half
        h = 0.022
        rim_curl = 0.011
        xf = make_transform((cx, cy, z_off), (0.0, 0.0, yaw_deg))
        for s in range(n_sec):
            a0 = notch_half + (span * s) / n_sec
            a1 = notch_half + (span * (s + 1)) / n_sec
            verts = [
                (0.0, 0.0, 0.0),
                (math.cos(a0) * rad, math.sin(a0) * rad, rim_curl * 0.4),
                (math.cos(a1) * rad, math.sin(a1) * rad, rim_curl * 0.4),
                (0.0, 0.0, h * 0.8),
                (math.cos(a0) * rad * 0.96, math.sin(a0) * rad * 0.96, h + rim_curl),
                (math.cos(a1) * rad * 0.96, math.sin(a1) * rad * 0.96, h + rim_curl),
            ]
            faces = [(0, 2, 1), (3, 4, 5), (1, 2, 5, 4), (0, 1, 4, 3), (2, 0, 3, 5)]
            pb.add_solid(verts, faces, "Mat_GroundNoOutline_LilyPad", col, xform=xf, jitter=0.010)

    add_notched_pad(-0.08, -0.04, 0.24, 35.0, "#419A44", 0.0)
    add_notched_pad(0.20, 0.11, 0.165, -110.0, "#59B34D", 0.004)
    add_notched_pad(-0.20, 0.21, 0.135, 148.0, "#6EC454", 0.006)

    pb.to_object("Pond_Lily_Leaf")
    return export_glb_and_record(out_dir, "pond_lily_leaf", "prop", footprint=(1, 1))


def build_pond_driftwood(out_dir: str) -> AssetExportRecord:
    """Weathered silver-cedar creek log half-resting on the pebble bank with moss & smooth river stones."""
    clear_scene()
    pb = PartBuilder(seed=413)

    # Gently curved main driftwood trunk lying along local X axis
    pb.add_segmented_limb(
        [
            (-0.56, -0.05, 0.08),
            (-0.24, 0.02, 0.12),
            (0.12, 0.04, 0.11),
            (0.46, -0.03, 0.07),
            (0.64, -0.09, 0.04),
        ],
        [0.105, 0.125, 0.11, 0.085, 0.055],
        sides=7,
        mat_name="Mat_Prop_Driftwood",
        ring_colors=["#6E6153", "#8D7E6D", "#9B8D7A", "#867765", "#6B5E50"],
    )
    # Short weathered forked branch jutting slightly upward
    pb.add_segmented_limb(
        [
            (0.06, 0.03, 0.13),
            (0.24, 0.19, 0.23),
            (0.36, 0.29, 0.28),
        ],
        [0.068, 0.048, 0.025],
        sides=6,
        mat_name="Mat_Prop_Driftwood",
        ring_colors=["#7E705F", "#978977", "#A49785"],
    )
    # Two soft emerald moss cushions nestled on the top of the log
    pb.add_smooth_ellipsoid(
        center=(-0.18, 0.03, 0.19),
        radii=(0.15, 0.09, 0.045),
        mat_name="Mat_Prop_MossCap",
        hex_color="#4D9447",
        u_segs=8,
        v_segs=5,
        wobble=0.12,
        flatten_bottom=0.40,
    )
    pb.add_smooth_ellipsoid(
        center=(0.14, 0.05, 0.175),
        radii=(0.11, 0.08, 0.038),
        mat_name="Mat_Prop_MossCap",
        hex_color="#61AB4F",
        u_segs=8,
        v_segs=4,
        wobble=0.12,
        flatten_bottom=0.40,
    )
    # Two smooth river stones wedged beside the driftwood
    pb.add_smooth_ellipsoid(
        center=(-0.32, 0.17, 0.05),
        radii=(0.14, 0.11, 0.085),
        mat_name="Mat_Prop_RiverStone",
        hex_color="#869196",
        u_segs=8,
        v_segs=4,
        rot_deg=(0.0, 0.0, 20.0),
        wobble=0.09,
        flatten_bottom=0.40,
    )
    pb.add_smooth_ellipsoid(
        center=(0.30, -0.17, 0.04),
        radii=(0.12, 0.10, 0.07),
        mat_name="Mat_Prop_RiverStone",
        hex_color="#9CA29E",
        u_segs=8,
        v_segs=4,
        rot_deg=(0.0, 0.0, -35.0),
        wobble=0.09,
        flatten_bottom=0.40,
    )

    pb.to_object("Pond_Driftwood")
    return export_glb_and_record(out_dir, "pond_driftwood", "prop", footprint=(1, 1))


def main() -> None:
    os.makedirs(OUT_MODELS_DIR, exist_ok=True)
    records = [
        build_pond_shore_rocks(OUT_MODELS_DIR),
        build_pond_lily_leaf(OUT_MODELS_DIR),
        build_pond_driftwood(OUT_MODELS_DIR),
    ]

    manifest_path = os.path.join(OUT_MODELS_DIR, "manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    models = manifest.get("models", {})
    for rec in records:
        models[rec.stem] = {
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
        print(f"Exported {rec.stem}: tris={rec.triangles}, bbox={rec.bbox_three_yup['size']}")

    sorted_models = dict(sorted(models.items()))
    manifest["models"] = sorted_models
    manifest["list"] = [entry["file"] for entry in sorted_models.values()]
    manifest["count"] = len(manifest["list"])
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print(f"Updated manifest.json (count={manifest['count']})")


if __name__ == "__main__":
    main()
