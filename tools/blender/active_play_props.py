"""
Handcrafted Part B Active-Play GLB models for Trade Frontier:
  - merchant_wagon.glb:  Cozy covered frontier trader wagon with spoked wheels, arched linen
                         canopy, crimson-and-cream market awning facing the South Gate (+Y_blender / -Z_three),
                         stowed sacks/barrels/crates, hitch shafts & wrought-iron lantern
  - forage_berries.glb:  Lush sunlit low wild berry bramble studded with vibrant ruby-crimson berries
  - forage_branch.glb:   Sun-warmed fallen oak limb with forked twig, pale golden snapped end-grain & leaves
  - forage_pebbles.glb:  Cluster of smooth river cobbles with bright sunlit quartz pebbles

Run via Blender headless:
  blender --background --python tools/blender/active_play_props.py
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
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
    upsert_records_into_manifest,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(REPO_ROOT, "public", "assets", "models")


def _add_annulus_ring_xz(
    pb: PartBuilder,
    cx: float,
    cy: float,
    cz: float,
    r_in: float,
    r_out: float,
    width_y: float,
    segs: int,
    mat_name: str,
    hex_color: str,
) -> None:
    """Watertight wheel rim/tire ring in the XZ plane whose outer vertices lie at exact `radius = r_out`."""
    hy = width_y * 0.5
    verts: list[tuple[float, float, float]] = []
    for y_off in (-hy, hy):
        for i in range(segs):
            ang = (2.0 * math.pi * i) / segs
            verts.append((cx + math.cos(ang) * r_out, cy + y_off, cz + math.sin(ang) * r_out))
    for y_off in (hy, -hy):
        for i in range(segs):
            ang = (2.0 * math.pi * i) / segs
            verts.append((cx + math.cos(ang) * r_in, cy + y_off, cz + math.sin(ang) * r_in))

    faces: list[tuple[int, ...]] = []
    for ring in range(4):
        nring = (ring + 1) % 4
        b0 = ring * segs
        b1 = nring * segs
        for i in range(segs):
            ni = (i + 1) % segs
            faces.append((b0 + i, b0 + ni, b1 + ni, b1 + i))
    pb.add_solid(verts, faces, mat_name, hex_color, jitter=0.008, recalc_manifold=True)


def _add_spoked_wheel(
    pb: PartBuilder,
    cx: float,
    cy: float,
    cz: float,
    radius: float,
    thickness: float,
) -> None:
    """
    Builds a crisp iron-rimmed 8-spoke oak wagon wheel lying in the XZ plane (axle along Y)
    with exact outer radius `radius` so axle height `z = radius` grounds flush at `min_y = 0.000`!
    """
    segs = 16
    # Outer dark forged-iron tire (`r_out = radius` exact -> bottom vertex at `cz - radius`)
    _add_annulus_ring_xz(pb, cx, cy, cz, radius - 0.015, radius, thickness + 0.012, segs, "Mat_Prop_Iron", "#3C464F")
    # Inner seasoned-oak felloe rim
    _add_annulus_ring_xz(pb, cx, cy, cz, radius - 0.048, radius - 0.014, thickness, segs, "Mat_Prop_Timber", "#8F5E36")
    # 8 turned wooden spokes
    for s in range(8):
        ang = (s / 8.0) * math.pi * 2.0
        end_p = (cx + math.cos(ang) * (radius - 0.040), cy, cz + math.sin(ang) * (radius - 0.040))
        pb.add_beam_between((cx, cy, cz), end_p, 0.028, thickness * 0.68, "Mat_Prop_Timber", "#A97444", bevel=0.0)
    # Central iron-bound oak nave hub
    pb.add_frustum((cx, cy, cz), 0.056, 0.056, thickness + 0.064, 10, "Mat_Prop_Timber", "#6B4326", rot_deg=(90.0, 0.0, 0.0))
    pb.add_frustum((cx, cy, cz), 0.036, 0.036, thickness + 0.090, 8, "Mat_Prop_Iron", "#3B454F", rot_deg=(90.0, 0.0, 0.0))


def build_merchant_wagon(out_dir: str) -> AssetExportRecord:
    """
    Human-scale covered frontier Seed Wagon (`~2.45u × 1.65u × 2.10u`, `min_y = 0.000`):
    - Exact `min_y = 0.000` wheel grounding (`Rotor_Wheel_Rear`, `Rotor_Wheel_Front`).
    - Tall ribbed bentwood tilt-hoop canvas canopy (`crown ~ 2.09u` in `2.06..2.12u`) with visible
      steam-bent oak hoop ribs and a gathered & parted linen rear curtain so a `1.45u` merchant
      can sit or stand comfortably inside!
    - Standing-height crimson-and-cream striped market awning on `-Y_blender` (`+Z_three`) pitched
      down from the `1.76u` upper wagon rail to a `1.54u` valance (`1.52..1.56u`), supported by
      slender angled timber awning struts so all seed trays, burlap seed sacks & jars on the
      `0.86u` display counter shine clearly underneath!
    """
    clear_scene()
    pb = PartBuilder(seed=731)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    wheel_r = 0.28
    # 1. Articulated undercarriage axles & 4 spoked oak wheels (`Rotor_Wheel_Rear` & `Rotor_Wheel_Front`)
    for node_name, wx, seed_val in (
        ("Rotor_Wheel_Rear", -0.64, 732),
        ("Rotor_Wheel_Front", 0.42, 733),
    ):
        pb_wheel = PartBuilder(seed=seed_val)
        pb_wheel.add_box((0.0, 0.0, 0.0), (0.085, 1.06, 0.085), "Mat_Prop_Timber", "#684226", bevel=0.008)
        for wy in (-0.54, 0.54):
            _add_spoked_wheel(pb_wheel, 0.0, wy, 0.0, wheel_r, 0.065)
        pb_wheel.to_object(
            node_name,
            location=(wx, 0.0, wheel_r),
            smooth_angle_deg=36.0,
            bake_ground_ao=False,
        )

    # Longitudinal chassis beams (`Merchant_Wagon`) & articulated front wooden hitch shafts (`Prop_Hitch_Shafts`)
    pb_shafts = PartBuilder(seed=734)
    shaft_pivot_x = 0.74
    shaft_pivot_z = wheel_r + 0.09
    for sy in (-0.34, 0.34):
        pb.add_box((-0.10, sy, wheel_r + 0.09), (1.76, 0.085, 0.085), "Mat_Prop_Timber", "#72492A", bevel=0.008)
        pb_shafts.add_beam_between(
            (0.0, sy * 0.88, 0.0),
            (1.36 - shaft_pivot_x, sy * 0.68, 0.14 - shaft_pivot_z),
            0.055,
            0.055,
            "Mat_Prop_Timber",
            "#8A5B36",
        )
    pb_shafts.add_beam_between(
        (1.22 - shaft_pivot_x, -0.26, 0.19 - shaft_pivot_z),
        (1.22 - shaft_pivot_x, 0.26, 0.19 - shaft_pivot_z),
        0.05,
        0.05,
        "Mat_Prop_Timber",
        "#9B6A40",
    )

    # 2. Plank wagon bed, sideboards & waist-high `0.86u` camera-facing seed display counter (`-Y`)
    bed_z = wheel_r + 0.165  # 0.445u
    pb.add_box((-0.10, 0.0, bed_z), (1.76, 0.98, 0.08), "Mat_Prop_Timber", "#9C693D", bevel=0.010)
    pb.add_box((-0.95, 0.0, bed_z + 0.24), (0.065, 0.98, 0.42), "Mat_Prop_Timber", "#885630", bevel=0.010)
    pb.add_box((-0.20, 0.47, bed_z + 0.26), (1.56, 0.065, 0.46), "Mat_Prop_Timber", "#885630", bevel=0.010)
    pb.add_box((-0.20, -0.47, bed_z + 0.20), (1.56, 0.065, 0.34), "Mat_Prop_Timber", "#885630", bevel=0.010)

    # Warm honey-oak display counter ledge along camera-facing `-Y` (`top = 0.865u`) + corbel brackets
    counter_z = 0.835
    pb.add_box((-0.21, -0.58, counter_z), (1.44, 0.26, 0.06), "Mat_Prop_Timber", "#BA844E", bevel=0.008)
    for bx in (-0.82, -0.21, 0.40):
        pb.add_beam_between((bx, -0.48, 0.68), (bx, -0.67, 0.81), 0.045, 0.045, "Mat_Prop_Timber", "#6E4627")

    # Iron corner straps & side ribs
    for rx in (-0.92, -0.46, 0.02, 0.48):
        pb.add_box((rx, 0.495, bed_z + 0.26), (0.045, 0.036, 0.47), "Mat_Prop_Iron", "#45505B")
        pb.add_box((rx, -0.495, bed_z + 0.20), (0.045, 0.036, 0.35), "Mat_Prop_Iron", "#45505B")

    # Front driver bench (`seat top ~ 0.90u` above footboard `0.62u`)
    pb.add_box((0.64, 0.0, bed_z + 0.38), (0.26, 0.94, 0.065), "Mat_Prop_Timber", "#A87343", bevel=0.008)
    pb.add_box((0.77, 0.0, bed_z + 0.16), (0.055, 0.90, 0.24), "Mat_Prop_Timber", "#7D502E", bevel=0.008)

    # 3. Tall Ribbed Bentwood Tilt-Hoop Canvas Canopy (`crown ~ 2.09u` in `2.06..2.12u`!)
    #    - Upright side stanchions rise to `hoop_base_z = 1.38u` (`+Y` enclosed, `-Y` open shop window!)
    hoop_base_z = 1.38
    arch_ry = 0.52
    arch_rz = 0.68  # canopy top surface reaches ~ 1.38 + 0.68 + 0.032 = 2.092u!
    hoop_xs = (-0.94, -0.58, -0.22, 0.14, 0.50)

    # Corner & side oak stanchion posts + longitudinal spring rails
    for hx in hoop_xs:
        pb.add_box((hx, 0.49, 0.5 * (bed_z + 0.46 + hoop_base_z)), (0.056, 0.056, hoop_base_z - (bed_z + 0.46) + 0.06), "Mat_Prop_Timber", "#7A4D2B")
    for hx in (-0.94, 0.50):
        pb.add_box((hx, -0.49, 0.5 * (counter_z + hoop_base_z)), (0.062, 0.062, hoop_base_z - counter_z + 0.04), "Mat_Prop_Timber", "#7A4D2B")
    pb.add_box((-0.22, 0.50, hoop_base_z), (1.50, 0.062, 0.062), "Mat_Prop_Timber", "#6B4326")
    pb.add_box((-0.22, 0.48, 0.5 * (0.92 + hoop_base_z)), (1.46, 0.045, hoop_base_z - 0.92), "Mat_Arch_Canvas", "#DFCFA9")

    # 5 Visible Steam-Bent Oak Tilt-Hoop Ribs (end bows flush w/ trim; interior hoops tucked slightly
    # inside the canvas vault so they frame the arched interior without poking through the cream top!)
    rib_segs = 10
    for h_idx, hx in enumerate(hoop_xs):
        is_end = h_idx in (0, len(hoop_xs) - 1)
        rib_col = "#6B4326" if is_end else "#82532F"
        r_off = 0.006 if is_end else -0.024
        for i in range(rib_segs):
            a0 = (i / rib_segs) * math.pi
            a1 = ((i + 1) / rib_segs) * math.pi
            p0 = (hx, math.cos(a0) * (arch_ry + r_off), hoop_base_z + math.sin(a0) * (arch_rz + r_off))
            p1 = (hx, math.cos(a1) * (arch_ry + r_off), hoop_base_z + math.sin(a1) * (arch_rz + r_off))
            pb.add_beam_between(p0, p1, 0.052 if is_end else 0.044, 0.040, "Mat_Prop_Timber", rib_col)

    # Arched cream-linen canvas roof panels (`a = 0` at `+Y` back rail over the `2.09u` crown down to
    # `a = 0.84 * pi` (`z ≈ 1.71u, y ≈ -0.46`) on `-Y`, where the shop curtain rolls up cleanly!)
    canvas_segs = 8
    max_ang = math.pi * 0.84
    for i in range(canvas_segs):
        a0 = (i / canvas_segs) * max_ang
        a1 = ((i + 1) / canvas_segs) * max_ang
        am = 0.5 * (a0 + a1)
        y0, z0 = math.cos(a0) * arch_ry, hoop_base_z + math.sin(a0) * arch_rz
        y1, z1 = math.cos(a1) * arch_ry, hoop_base_z + math.sin(a1) * arch_rz
        ym, zm = 0.5 * (y0 + y1), 0.5 * (z0 + z1)
        seg_len = math.hypot(y1 - y0, z1 - z0) + 0.024
        tilt_x = math.degrees(math.atan2(z1 - z0, y1 - y0))
        canvas_hex = "#F4E9CF" if 0.25 * math.pi < am < 0.72 * math.pi else "#E6D6B4"
        pb.add_box(
            (-0.22, ym, zm),
            (1.44, seg_len, 0.052),
            "Mat_Arch_Canvas",
            canvas_hex,
            rot_deg=(tilt_x, 0.0, 0.0),
        )

    # Terracotta & cobalt guild trade-band trim hugging the front & rear canopy bows
    for trim_x, col in ((-0.94, "#C44A39"), (0.50, "#C44A39"), (-0.22, "#3A6E9C")):
        for i in range(canvas_segs):
            a0 = (i / canvas_segs) * max_ang
            a1 = ((i + 1) / canvas_segs) * max_ang
            p0 = (trim_x, math.cos(a0) * (arch_ry + 0.026), hoop_base_z + math.sin(a0) * (arch_rz + 0.026))
            p1 = (trim_x, math.cos(a1) * (arch_ry + 0.026), hoop_base_z + math.sin(a1) * (arch_rz + 0.026))
            pb.add_beam_between(p0, p1, 0.048, 0.032, "Mat_Arch_RoofTrim", col)

    # Rolled-up `-Y` canvas side curtain strapped along the upper wagon rail (`z ≈ 1.72u`)
    pb.add_frustum((-0.22, -0.47, 1.71), 0.048, 0.048, 1.44, 8, "Mat_Arch_Canvas", "#EADBC0", rot_deg=(0.0, 90.0, 0.0))
    for strap_x in (-0.74, -0.22, 0.30):
        pb.add_frustum((strap_x, -0.47, 1.71), 0.054, 0.054, 0.036, 8, "Mat_Prop_Timber", "#5E3A20", rot_deg=(0.0, 90.0, 0.0))

    # Gathered & parted canvas rear curtain (`x = -0.94`) + shadowed standing-height wagon interior screen
    pb.add_box((-0.82, 0.04, 1.32), (0.045, 0.84, 1.12), "Mat_Prop_Timber", "#322014")
    # Upper gathered rear arch valance
    pb.add_box((-0.93, 0.0, hoop_base_z + 0.44), (0.055, 0.72, 0.36), "Mat_Arch_Canvas", "#E6D6B4", bevel=0.010)
    # Twin draped & cinched rear curtain swags tied back to the rear hoop posts
    for sy in (-1.0, 1.0):
        pb.add_frustum((-0.94, sy * 0.36, 1.54), 0.075, 0.14, 0.56, 7, "Mat_Arch_Canvas", "#DFCFA9")
        pb.add_frustum((-0.94, sy * 0.40, 1.08), 0.11, 0.075, 0.46, 7, "Mat_Arch_Canvas", "#EADBC0")
        pb.add_frustum((-0.94, sy * 0.39, 1.28), 0.088, 0.088, 0.045, 7, "Mat_Prop_Rope", "#C6A674")

    # 4. Standing-Height Striped Market Display Awning (`z_top = 1.76u` -> valance bottom `1.54u` in `1.52..1.56u`!)
    #    Supported by slender angled timber awning struts so all seed counter goods are 100% visible!
    awn_cx, awn_y0 = -0.21, -0.44
    awn_w, awn_d = 1.42, 0.52
    awn_z_top = 1.76
    awn_drop = 0.12  # outer eave at z = 1.64u; 0.10u valance bottom sits right at z = 1.54u!
    n_stripes = 7
    strip_w = awn_w / n_stripes
    faces_box = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]

    pb.add_box((awn_cx, awn_y0 - 0.01, awn_z_top), (awn_w + 0.06, 0.055, 0.055), "Mat_Prop_Timber", "#6B4326")
    for i in range(n_stripes):
        x0_s = awn_cx - awn_w * 0.5 + i * strip_w
        x1_s = x0_s + strip_w
        col_s = "#C94338" if i % 2 == 0 else "#F5ECD7"
        y_out = awn_y0 - awn_d
        z_out = awn_z_top - awn_drop
        th = 0.038
        pb.add_solid(
            [
                (x0_s, awn_y0, awn_z_top), (x1_s, awn_y0, awn_z_top), (x1_s, y_out, z_out), (x0_s, y_out, z_out),
                (x0_s, awn_y0, awn_z_top + th), (x1_s, awn_y0, awn_z_top + th), (x1_s, y_out, z_out + th), (x0_s, y_out, z_out + th),
            ],
            faces_box,
            "Mat_Arch_Awning",
            col_s,
        )
        # Hanging front valance tab (`z = 1.64u -> 1.54u` exact!)
        v_top = z_out + 0.015
        v_bot = 1.54
        pb.add_solid(
            [
                (x0_s, y_out, v_bot), (x1_s, y_out, v_bot), (x1_s, y_out, v_top), (x0_s, y_out, v_top),
                (x0_s, y_out - 0.026, v_bot), (x1_s, y_out - 0.026, v_bot), (x1_s, y_out - 0.026, v_top), (x0_s, y_out - 0.026, v_top),
            ],
            faces_box,
            "Mat_Arch_Awning",
            col_s,
        )

    # Slender front & rear timber eave bar + slender angled timber awning support struts
    pb.add_box((awn_cx, awn_y0 - awn_d + 0.02, awn_z_top - awn_drop - 0.005), (awn_w + 0.02, 0.036, 0.036), "Mat_Prop_Timber", "#7A4F30")
    for sx_st in (-0.89, 0.47):
        pb.add_beam_between(
            (sx_st, -0.49, 1.00),
            (sx_st, awn_y0 - awn_d + 0.03, awn_z_top - awn_drop - 0.005),
            0.036,
            0.036,
            "Mat_Prop_Timber",
            "#7A4F30",
        )

    # 5. Seed Wagon Counter Goods (`z = 0.865 .. 1.12u`, clearly visible under the `1.54u` awning!)
    # Compartmentalized wooden seed tray w/ colorful seed packets/pouches
    pb.add_box((-0.64, -0.57, 0.92), (0.34, 0.21, 0.11), "Mat_Prop_Crate", "#B6824B", bevel=0.008)
    for idx_p, (px_s, pcol) in enumerate(((-0.74, "#E6B83C"), (-0.67, "#E06D3B"), (-0.60, "#5DA847"), (-0.53, "#C94A38"))):
        pb.add_box((px_s, -0.57, 0.99), (0.056, 0.14, 0.085), "Mat_Prop_Sack", pcol, rot_deg=(-10.0, 0.0, (idx_p - 1.5) * 3.0))

    # Twin plump open-mouthed burlap seed sacks showing golden & russet grain inside
    for sx_b, bag_col, seed_col in ((-0.24, "#DFCAA0", "#E8BE48"), (0.04, "#CFAF7E", "#C87A3B")):
        pb.add_smooth_ellipsoid((sx_b, -0.56, 0.97), (0.125, 0.11, 0.12), "Mat_Prop_Sack", bag_col, u_segs=8, v_segs=5, wobble=0.08, flatten_bottom=0.45)
        pb.add_frustum((sx_b, -0.56, 1.075), 0.082, 0.095, 0.042, 8, "Mat_Prop_Sack", bag_col)
        pb.add_smooth_ellipsoid((sx_b, -0.56, 1.075), (0.072, 0.068, 0.032), "Mat_Prop_Wheat", seed_col, u_segs=7, v_segs=4, wobble=0.05)

    # Stoppered terracotta & glazed amber seed jars on right end of counter
    for jx, jh, jcol in ((0.27, 0.16, "#B95A3B"), (0.40, 0.135, "#D19344")):
        pb.add_frustum((jx, -0.57, 0.865 + jh * 0.5), 0.052, 0.044, jh, 8, "Mat_Arch_Brick", jcol)
        pb.add_frustum((jx, -0.57, 0.865 + jh + 0.018), 0.032, 0.028, 0.036, 7, "Mat_Prop_Timber", "#8F5E36")

    # Stowed interior trade crate & grain sack visible inside the tall wagon bed (`z = 0.485..0.96u`)
    pb.add_box((-0.44, 0.16, 0.68), (0.38, 0.34, 0.36), "Mat_Prop_Crate", "#9E6C3B", rot_deg=(0.0, 0.0, 8.0))
    pb.add_smooth_ellipsoid((0.02, 0.18, 0.66), (0.18, 0.16, 0.20), "Mat_Prop_Sack", "#DFCAA0", u_segs=7, v_segs=4, wobble=0.06, flatten_bottom=0.45)

    # Grounded oak seed barrel, plump burlap sack & seed basket beside counter (`z >= 0.000`)
    pb_display = PartBuilder(seed=735)
    disp_px, disp_py = -0.65, -0.80
    pb_display.add_frustum((-0.86 - disp_px, -0.79 - disp_py, 0.225), 0.16, 0.17, 0.45, 10, "Mat_Prop_Barrel", "#8F5B33")
    pb_display.add_frustum((-0.86 - disp_px, -0.79 - disp_py, 0.12), 0.176, 0.176, 0.032, 10, "Mat_Prop_Iron", "#404B54")
    pb_display.add_frustum((-0.86 - disp_px, -0.79 - disp_py, 0.33), 0.176, 0.176, 0.032, 10, "Mat_Prop_Iron", "#404B54")
    pb_display.add_smooth_ellipsoid((-0.44 - disp_px, -0.81 - disp_py, 0.17), (0.20, 0.17, 0.18), "Mat_Prop_Sack", "#E4D0A6", u_segs=9, v_segs=5, wobble=0.10, flatten_bottom=0.50)

    # 6. Warm hanging brass & wrought-iron lantern at front-right corner (`bottom = 1.578u >= 1.56u`!)
    pb.add_lantern(
        em,
        sockets,
        "light_lantern_merchant",
        cage_center=(0.64, -0.64, 1.74),
        bracket_from=(0.50, -0.49, 1.86),
        scale=0.90,
    )

    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    for v in pb_display.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0

    body_obj = pb.to_object("Merchant_Wagon", smooth_angle_deg=36.0, bake_ground_ao=True)
    pb_shafts.to_object(
        "Prop_Hitch_Shafts",
        parent=body_obj,
        location=(shaft_pivot_x, 0.0, shaft_pivot_z),
        smooth_angle_deg=36.0,
        bake_ground_ao=False,
    )
    pb_display.to_object(
        "Prop_Stall_Display",
        location=(disp_px, disp_py, 0.0),
        smooth_angle_deg=36.0,
        bake_ground_ao=True,
    )
    em.to_object("Merchant_Wagon_Glow", parent=body_obj)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "merchant_wagon", "prop", footprint=(2.4, 1.5))


def build_forage_berries(out_dir: str) -> AssetExportRecord:
    """Lush low wild berry bush studded with bright ruby-crimson berries (1-tap -> +Food)."""
    clear_scene()
    pb = PartBuilder(seed=811)

    # Rich layered emerald-olive leaf cushions hugging the sunlit meadow
    for cx, cy, cz, rx, ry, rz, col in (
        (0.0, 0.0, 0.14, 0.24, 0.22, 0.16, "#45943B"),
        (-0.14, 0.09, 0.11, 0.16, 0.15, 0.12, "#52A644"),
        (0.15, -0.08, 0.11, 0.17, 0.15, 0.12, "#3B8236"),
        (0.08, 0.14, 0.13, 0.14, 0.13, 0.11, "#62B84C"),
        (-0.10, -0.14, 0.10, 0.14, 0.13, 0.10, "#4B9C40"),
        (0.0, 0.02, 0.24, 0.15, 0.14, 0.11, "#6EC452"),
    ):
        pb.add_smooth_ellipsoid(
            center=(cx, cy, cz),
            radii=(rx, ry, rz),
            mat_name="Mat_Foliage_Berry",
            hex_color=col,
            u_segs=8,
            v_segs=5,
            wobble=0.14,
            flatten_bottom=0.45,
        )

    # 12 bright ruby & sunlit scarlet berries popping crisply across the crown & shoulders
    berry_spots = (
        (-0.08, 0.06, 0.30, "#E83546"),
        (0.07, 0.04, 0.31, "#FF525E"),
        (0.01, -0.07, 0.29, "#D92A3D"),
        (-0.18, 0.10, 0.20, "#F24452"),
        (-0.14, 0.18, 0.16, "#DA2B3E"),
        (0.16, 0.12, 0.22, "#FF5964"),
        (0.22, -0.04, 0.18, "#E33244"),
        (0.12, -0.17, 0.19, "#FF4E5B"),
        (-0.12, -0.16, 0.18, "#E83546"),
        (-0.22, -0.04, 0.17, "#D92B3E"),
        (0.04, 0.20, 0.18, "#F24250"),
        (-0.02, 0.11, 0.33, "#FF636E"),
    )
    for bx, by, bz, bcol in berry_spots:
        pb.add_smooth_ellipsoid(
            center=(bx, by, bz),
            radii=(0.042, 0.042, 0.042),
            mat_name="Mat_Prop_BerryFruit",
            hex_color=bcol,
            u_segs=6,
            v_segs=4,
            wobble=0.05,
        )

    pb.to_object("Forage_Berries", smooth_angle_deg=42.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "forage_berries", "prop", footprint=(0.6, 0.6))


def build_forage_branch(out_dir: str) -> AssetExportRecord:
    """Fallen sun-warmed oak branch with forked twig, pale golden snapped end-grain & leaf sprigs (1-tap -> +Wood)."""
    clear_scene()
    pb = PartBuilder(seed=812)

    # Main fallen curved oak limb resting on the meadow
    pb.add_segmented_limb(
        points=[
            (-0.32, -0.06, 0.055),
            (-0.10, 0.01, 0.068),
            (0.14, 0.05, 0.062),
            (0.32, 0.02, 0.048),
        ],
        radii=[0.058, 0.064, 0.054, 0.042],
        sides=7,
        mat_name="Mat_Trunk_Bark",
        ring_colors=["#7D4F2D", "#8F5D36", "#9A673D", "#82522E"],
        furrow_amp=0.04,
        cap_ends=True,
    )
    # Pale golden freshly snapped heartwood end caps so it reads unmistakably as gatherable wood!
    pb.add_smooth_ellipsoid((-0.325, -0.062, 0.055), (0.024, 0.048, 0.048), "Mat_Prop_Timber", "#E8C688", u_segs=6, v_segs=4)
    pb.add_smooth_ellipsoid((0.325, 0.020, 0.048), (0.020, 0.038, 0.038), "Mat_Prop_Timber", "#E8C688", u_segs=6, v_segs=4)

    # Forked companion stick & small twig
    pb.add_segmented_limb(
        points=[
            (-0.02, 0.02, 0.065),
            (0.11, 0.16, 0.095),
            (0.24, 0.24, 0.075),
        ],
        radii=[0.040, 0.032, 0.022],
        sides=6,
        mat_name="Mat_Trunk_Bark",
        ring_colors="#9D683D",
        cap_ends=True,
    )
    pb.add_segmented_limb(
        points=[
            (-0.20, 0.14, 0.038),
            (0.02, 0.08, 0.042),
            (0.22, -0.14, 0.036),
        ],
        radii=[0.034, 0.036, 0.028],
        sides=6,
        mat_name="Mat_Trunk_Bark",
        ring_colors="#7B4D2B",
        cap_ends=True,
    )
    # 3 cheerful sunlit spring leaves sprouting on the forked twig tip
    for lx, ly, lz, sc in (
        (0.23, 0.24, 0.11, 0.085),
        (0.15, 0.20, 0.13, 0.070),
        (-0.08, 0.05, 0.12, 0.065),
    ):
        pb.add_smooth_ellipsoid(
            center=(lx, ly, lz),
            radii=(sc, sc * 0.72, sc * 0.45),
            mat_name="Mat_Foliage_Berry",
            hex_color="#7AC950",
            u_segs=6,
            v_segs=4,
            rot_deg=(8.0, -12.0, 32.0),
            wobble=0.10,
        )

    pb.to_object("Forage_Branch", smooth_angle_deg=38.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "forage_branch", "prop", footprint=(0.65, 0.5))


def build_forage_pebbles(out_dir: str) -> AssetExportRecord:
    """Compact cluster of smooth sunlit river cobbles with pale quartz highlights (1-tap -> +Stone)."""
    clear_scene()
    pb = PartBuilder(seed=813)

    # Distinctly pale sunlit river cobbles + bright warm-cream quartz stones (smaller & brighter than clearable Field Stone!)
    stones = (
        (-0.08, 0.04, 0.075, 0.14, 0.11, 0.095, 18.0, "#C7D0D4"),
        (0.11, -0.05, 0.068, 0.13, 0.105, 0.085, -34.0, "#EAE6D8"),
        (0.04, 0.13, 0.055, 0.105, 0.090, 0.072, 52.0, "#A9B5BC"),
        (-0.14, -0.11, 0.052, 0.100, 0.082, 0.068, -12.0, "#F0ECE0"),
        (0.19, 0.08, 0.042, 0.080, 0.068, 0.054, 70.0, "#97A5AE"),
        (-0.02, -0.16, 0.038, 0.076, 0.062, 0.048, 25.0, "#D6D8D0"),
        (0.01, 0.02, 0.125, 0.068, 0.056, 0.046, -45.0, "#F5F2E8"),
    )
    for cx, cy, cz, rx, ry, rz, yaw, col in stones:
        pb.add_smooth_ellipsoid(
            center=(cx, cy, cz),
            radii=(rx, ry, rz),
            mat_name="Mat_Rock_RiverStone",
            hex_color=col,
            u_segs=8,
            v_segs=5,
            rot_deg=(4.0, -3.0, yaw),
            wobble=0.09,
            flatten_bottom=0.45,
        )

    pb.to_object("Forage_Pebbles", smooth_angle_deg=40.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "forage_pebbles", "prop", footprint=(0.55, 0.5))


def main() -> None:
    os.makedirs(OUT_MODELS_DIR, exist_ok=True)
    records = [
        build_merchant_wagon(OUT_MODELS_DIR),
        build_forage_berries(OUT_MODELS_DIR),
        build_forage_branch(OUT_MODELS_DIR),
        build_forage_pebbles(OUT_MODELS_DIR),
    ]

    mw = records[0]
    assert abs(mw.bbox_three_yup["min"][1]) <= 1e-4, (
        f"merchant_wagon wheels must ground at min_y = 0.000, got {mw.bbox_three_yup['min'][1]}"
    )
    assert 2.06 <= mw.bbox_three_yup["max"][1] <= 2.13, (
        f"merchant_wagon canopy crown must be in [2.06, 2.13], got {mw.bbox_three_yup['max'][1]}"
    )
    for req_node in (
        "Merchant_Wagon",
        "Merchant_Wagon_Glow",
        "Rotor_Wheel_Front",
        "Rotor_Wheel_Rear",
        "Prop_Hitch_Shafts",
        "Prop_Stall_Display",
        "light_lantern_merchant",
    ):
        assert req_node in mw.nodes, f"merchant_wagon missing required node '{req_node}' (nodes={mw.nodes})"

    for rec in records:
        print(
            f"Exported {rec.stem}: tris={rec.triangles}, "
            f"min_y={rec.bbox_three_yup['min'][1]:.4f}, max_y={rec.bbox_three_yup['max'][1]:.4f}, "
            f"size={rec.bbox_three_yup['size']}"
        )

    manifest_path, total_count = upsert_records_into_manifest(OUT_MODELS_DIR, records)
    print(f"Updated {manifest_path} (count={total_count})")


if __name__ == "__main__":
    main()
