"""
Trade Frontier — Town Well, Coopered Water Bucket Tool & Farm Water Barrel Generator
(`tools/blender/build_town_well_and_bucket.py`)

Generates 3 painterly vertex-colored 3D assets with 24-ray BVHTree cavity `_AO`,
isolated dynamic child meshes (zero baked ghost AO when rotated/hidden/translated),
manifest upsert, and transparent 128x128 WebP UI thumbnail:

1. `public/assets/models/town_well.glb` (`category="building"`, `footprint=[2, 2]`, `2.0u x 2.0u`):
   - Radial cobblestone apron & dressed stone border ring (`z = 0.0 .. 0.055`, zero thin flat plate)
     with moss cushions & tiny wildflower accents.
   - Circular layered warm-limestone & granite masonry well curb (`r_out ~ 0.52u`, `r_in ~ 0.36u`),
     overhanging beveled capstones (`r ~ 0.56u` at `z = 0.50..0.58u`), deep wet-stone shaft, and
     sunlit cerulean water disc (`#46B2C8` -> `#267DA1` + `#9BE3F0` ripple ring at `z = 0.36u`).
   - Twin chamfered oak upright posts (`x = ±0.46u`) with knee braces & cedar-shingle A-frame rooflet
     (`eaves ~ 1.36u`, `ridge ~ 1.82u`).
   - Isolated dynamic child mesh `Well_Windlass` pivoted at `(0.0, 0.0, 1.06)` (horizontal wooden
     roller drum, coiled hemp rope wraps, and wrought-iron S-curved crank handle on the `+X` post).
   - Back-flank dressed stone step & resting coopered oak bucket (`y > +0.55`, keeping front `-Y`
     approach wide open).

2. `public/assets/models/tool_water_bucket.glb` (`category="tool"`, `Tool_Socket` grip at `(0, 0, 0)`):
   - Turned wood bail grip centered at `(0, 0, 0)` along the `Y` palm-grip axis, arched wrought-iron
     bail wire & riveted lug ears, and tapered 12-stave coopered oak bucket (`height = 0.23u`,
     `r_bot = 0.082u`, `r_top = 0.112u`, 2 dark wrought-iron hoops, dark recessed oak interior).
   - Isolated dynamic child mesh `Bucket_WaterFill` (`~85%` fill height) toggled at runtime.

3. `public/assets/models/prop_water_barrel.glb` (`category="prop"`, `footprint=[0.5, 0.5]`):
   - Open-top 14-stave coopered oak farm water barrel (`r_bot ~ 0.19u`, `r_belly ~ 0.23u`,
     `r_top ~ 0.21u`, `height = 0.46u`, 3 wrought-iron hoops, dark recessed floor at `z = 0.06u`).
   - Isolated dynamic child mesh `Barrel_WaterFill` (geometry centered at local `z = 0.0`, object
     rest location `(0.0, 0.0, 0.39)`, radius `0.180u`) so Three.js `position.y` scales cleanly
     across `0.08 .. 0.39` with zero stave poke-through or inner gaps.

Usage:
    blender --background --python-exit-code 1 --python tools/blender/build_town_well_and_bucket.py
"""

from __future__ import annotations

import json
import math
import os
import random
import struct
import sys
import time
from typing import Sequence

sys.dont_write_bytecode = True

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import bpy
from mathutils import Vector

from kit import (
    AssetExportRecord,
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
    make_transform,
    upsert_records_into_manifest,
)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")
OUT_THUMBS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "thumbs")

# ---------------------------------------------------------------------------
# Storybook Palette (strictly within [#121617, #F5F5F5])
# ---------------------------------------------------------------------------

LIMESTONE_WARM = ("#DCD5C7", "#CFC7B7", "#E4DFD3", "#C6C0B2")
GRANITE_ACCENT = ("#B5BFC5", "#A5B0B7", "#C3CBD0")
CAPSTONE_PALETTE = ("#E7E2D6", "#DDD7CA", "#EDE8DE", "#D4CEBF")
COBBLE_BORDER_PALETTE = ("#CBC3B3", "#BCB5A6", "#D6CFC0", "#AEB6BC", "#C2B9A7")
COBBLE_INNER_PALETTE = ("#BBAE9B", "#C8C0AF", "#A8B0B6", "#D0C8B8")
MORTAR_DARK = "#5C656C"
SHAFT_WET_DARK = "#313C44"
SHAFT_UPPER_STONE = "#4E5961"

OAK_POST_DARK = "#6D4224"
OAK_TIMBER_WARM = "#7F4F2C"
OAK_HONEY = "#A86F3D"
STAVE_OAK_PALETTE = ("#BD8048", "#AB703C", "#C98D54", "#A06636", "#B67942")
STAVE_CORE_DARK = "#7A4C2A"
BARREL_FLOOR_WET = "#56351E"
HICKORY_GRIP = "#C88D52"

CEDAR_SHINGLE_ROOF = ("#C97C3A", "#BC6F31", "#D48945", "#AE642B", "#C47635")
RIDGE_TERRACOTTA = "#B95635"

IRON_DARK = "#2F373D"
IRON_MID = "#48545C"
IRON_HIGHLIGHT = "#64727C"
BRASS_BRIGHT = "#E5BC5E"

ROPE_PALETTE = ("#DFC99B", "#CCAFC0" if False else "#C9AE7A", "#E6D3A7")

WATER_CENTER = "#52C0D6"
WATER_MID = "#46B2C8"
WATER_OUTER = "#267DA1"
WATER_RIPPLE = "#9BE3F0"
WATER_GLINT = "#BEEFF7"

MOSS_GREENS = ("#4D9E43", "#62B34D", "#3D8538")
FLOWER_PETALS = ("#F2C84B", "#E86A58", "#F0EAE0", "#7EB2E6")
FLOWER_CENTER = "#E5A932"


# ---------------------------------------------------------------------------
# Shared Craft Helpers: Sunlit Water Disc & Coopered Stave Vessels
# ---------------------------------------------------------------------------


def _add_sunlit_water_disc(
    pb: PartBuilder,
    cx: float,
    cy: float,
    cz: float,
    r_outer: float,
    *,
    thickness: float = 0.012,
    sides: int = 16,
    ripple_frac: float = 0.63,
    inner_ripple: bool = False,
) -> None:
    """
    Build a smooth vertex-colored cerulean water disc (`#46B2C8` center -> `#267DA1` rim)
    with raised pale `#9BE3F0` ripple highlight ring and bright cavity AO override (`0.95`).
    """
    midx = pb._mat_idx("Mat_Prop_Water")
    base_cid = pb._color_id(WATER_MID)

    # 3 concentric rings on top surface (`z = cz`) + center vertex + bottom seal ring (`z = cz - thickness`)
    c_top = pb.bm.verts.new(Vector((cx, cy, cz + 0.0015)))
    pb.set_vert_color(c_top, WATER_CENTER)
    pb.set_vert_ao(c_top, 0.97)

    r_fracs = (0.36, 0.70, 1.00)
    r_cols = (WATER_MID, "#389AB4", WATER_OUTER)
    r_aos = (0.96, 0.95, 0.92)

    top_rings: list[list] = []
    for rf, col_hex, ao_v in zip(r_fracs, r_cols, r_aos):
        ring_v = []
        rad = r_outer * rf
        z_ring = cz + (0.001 if rf < 0.8 else 0.0)
        for s in range(sides):
            ang = (2.0 * math.pi * s) / sides
            v = pb.bm.verts.new(Vector((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad, z_ring)))
            pb.set_vert_color(v, col_hex)
            pb.set_vert_ao(v, ao_v)
            ring_v.append(v)
        top_rings.append(ring_v)

    bot_center = pb.bm.verts.new(Vector((cx, cy, cz - thickness)))
    pb.set_vert_color(bot_center, WATER_OUTER)
    pb.set_vert_ao(bot_center, 0.85)

    bot_ring = []
    for s in range(sides):
        ang = (2.0 * math.pi * s) / sides
        v = pb.bm.verts.new(
            Vector((cx + math.cos(ang) * r_outer * 0.98, cy + math.sin(ang) * r_outer * 0.98, cz - thickness))
        )
        pb.set_vert_color(v, WATER_OUTER)
        pb.set_vert_ao(v, 0.85)
        bot_ring.append(v)

    def _emit_face(vlist: Sequence) -> None:
        try:
            f = pb.bm.faces.new(vlist)
        except ValueError:
            return
        f.material_index = midx
        f[pb.color_layer] = base_cid
        f.normal_update()

    # Center triangle fan
    r0 = top_rings[0]
    for s in range(sides):
        ns = (s + 1) % sides
        _emit_face((c_top, r0[s], r0[ns]))

    # Concentric quads
    for ri in range(len(top_rings) - 1):
        ra = top_rings[ri]
        rb = top_rings[ri + 1]
        for s in range(sides):
            ns = (s + 1) % sides
            _emit_face((ra[s], rb[s], rb[ns], ra[ns]))

    # Outer skirt & bottom cap
    ro = top_rings[-1]
    for s in range(sides):
        ns = (s + 1) % sides
        _emit_face((ro[s], bot_ring[s], bot_ring[ns], ro[ns]))
        _emit_face((bot_center, bot_ring[ns], bot_ring[s]))

    # Raised pale `#9BE3F0` glistening ripple ring
    def _add_ripple_band(rad_mid: float, half_w: float, z_lift: float, hex_col: str, arc_skip: int = -1) -> None:
        cid_rip = pb._color_id(hex_col)
        in_v = []
        out_v = []
        top_v = []
        for s in range(sides):
            ang = (2.0 * math.pi * s) / sides
            ca, sa = math.cos(ang), math.sin(ang)
            vi = pb.bm.verts.new(Vector((cx + ca * (rad_mid - half_w), cy + sa * (rad_mid - half_w), cz + 0.0008)))
            vo = pb.bm.verts.new(Vector((cx + ca * (rad_mid + half_w), cy + sa * (rad_mid + half_w), cz + 0.0008)))
            vt = pb.bm.verts.new(Vector((cx + ca * rad_mid, cy + sa * rad_mid, cz + z_lift)))
            for vv in (vi, vo, vt):
                pb.set_vert_color(vv, hex_col)
                pb.set_vert_ao(vv, 0.98)
            in_v.append(vi)
            out_v.append(vo)
            top_v.append(vt)
        for s in range(sides):
            if arc_skip > 0 and (s % arc_skip == 0):
                continue
            ns = (s + 1) % sides
            for tri in (
                (in_v[s], top_v[s], top_v[ns], in_v[ns]),
                (top_v[s], out_v[s], out_v[ns], top_v[ns]),
            ):
                try:
                    f = pb.bm.faces.new(tri)
                    f.material_index = midx
                    f[pb.color_layer] = cid_rip
                    f.normal_update()
                except ValueError:
                    pass

    _add_ripple_band(
        r_outer * ripple_frac,
        max(0.005, r_outer * 0.055),
        0.0032,
        WATER_RIPPLE,
        arc_skip=0,
    )
    if inner_ripple:
        _add_ripple_band(
            r_outer * 0.30,
            max(0.004, r_outer * 0.045),
            0.0028,
            WATER_GLINT,
            arc_skip=4,
        )


def _add_profile_stave_ring(
    pb: PartBuilder,
    cx: float,
    cy: float,
    profile_zr: Sequence[tuple[float, float, float]],
    n_staves: int,
    *,
    groove_depth: float = 0.005,
    groove_gap_rad: float = 0.015,
    floor_z: float | None = None,
    mat_stave: str = "Mat_Prop_Barrel",
) -> None:
    """
    Build a watertight coopered wooden vessel from `(z, r_in, r_out)` profile rings:
    1. Continuous warm-oak coopered liner (`r_in` to `r_out - groove_depth`) flush to the top chime
       so stave joints read as crisp exterior V-grooves without dark castle-tooth slots on the rim!
    2. `n_staves` individual proud beveled oak staves around 360° with natural wood-tone variation.
    """
    # 1. Watertight coopered oak inner liner tube (reaches full z_top up to `r_out - groove_depth`)
    n_rings = len(profile_zr)
    liner_verts: list[tuple[float, float, float]] = []
    for z, _rin, rout in profile_zr:
        rc = max(_rin + 0.004, rout - groove_depth)
        for i in range(n_staves):
            ang = (2.0 * math.pi * i) / n_staves
            liner_verts.append((cx + math.cos(ang) * rc, cy + math.sin(ang) * rc, z))
    for z, rin, _rout in reversed(profile_zr):
        for i in range(n_staves):
            ang = (2.0 * math.pi * i) / n_staves
            liner_verts.append((cx + math.cos(ang) * rin, cy + math.sin(ang) * rin, z))

    total_rings = 2 * n_rings
    liner_faces: list[tuple[int, ...]] = []
    for r_i in range(total_rings):
        nr_i = (r_i + 1) % total_rings
        b0 = r_i * n_staves
        b1 = nr_i * n_staves
        for i in range(n_staves):
            ni = (i + 1) % n_staves
            liner_faces.append((b0 + i, b0 + ni, b1 + ni, b1 + i))
    pb.add_solid(liner_verts, liner_faces, mat_stave, STAVE_CORE_DARK, recalc_manifold=True)

    # 2. Individual proud coopered oak staves with crisp exterior V-groove relief
    step_ang = (2.0 * math.pi) / n_staves
    for s_idx in range(n_staves):
        a0 = s_idx * step_ang + groove_gap_rad
        a1 = (s_idx + 1) * step_ang - groove_gap_rad
        ca0, sa0 = math.cos(a0), math.sin(a0)
        ca1, sa1 = math.cos(a1), math.sin(a1)

        s_verts: list[tuple[float, float, float]] = []
        for idx_p, (z, rin, rout) in enumerate(profile_zr):
            # Butt tightly against the liner (`rout - groove_depth - 0.002`), slightly proud (`+1mm`) at top chime
            z_eff = z + (0.0012 if idx_p == n_rings - 1 else 0.0)
            r_back = (rin + 0.0008) if idx_p == n_rings - 1 else max(rin + 0.002, rout - groove_depth - 0.002)
            s_verts.extend(
                [
                    (cx + ca0 * r_back, cy + sa0 * r_back, z_eff),
                    (cx + ca1 * r_back, cy + sa1 * r_back, z_eff),
                    (cx + ca1 * rout, cy + sa1 * rout, z_eff),
                    (cx + ca0 * rout, cy + sa0 * rout, z_eff),
                ]
            )
        s_faces: list[tuple[int, ...]] = [(0, 3, 2, 1)]
        top_b = (n_rings - 1) * 4
        s_faces.append((top_b + 0, top_b + 1, top_b + 2, top_b + 3))
        for r_i in range(n_rings - 1):
            b0 = r_i * 4
            b1 = (r_i + 1) * 4
            for k in range(4):
                nk = (k + 1) % 4
                s_faces.append((b0 + k, b0 + nk, b1 + nk, b1 + k))

        stave_col = STAVE_OAK_PALETTE[(s_idx * 3 + (s_idx // 2)) % len(STAVE_OAK_PALETTE)]
        pb.add_solid(
            s_verts,
            s_faces,
            mat_stave,
            stave_col,
            jitter=0.010,
            recalc_manifold=True,
        )

    # 3. Recessed dark coopered bottom floor disc
    if floor_z is not None:
        z_bot = profile_zr[0][0]
        r_floor = profile_zr[0][1] + 0.006
        pb.add_frustum(
            (cx, cy, 0.5 * (z_bot + floor_z)),
            r_floor,
            r_floor,
            max(0.012, floor_z - z_bot),
            n_staves,
            "Mat_Prop_Wood",
            BARREL_FLOOR_WET,
        )


def _add_iron_hoop(
    pb: PartBuilder,
    cx: float,
    cy: float,
    cz: float,
    r_inner: float,
    r_outer: float,
    height: float,
    sides: int,
    *,
    rivet_yaw_deg: float = 25.0,
) -> None:
    """Forged wrought-iron cooperage hoop ring with subtle lapped joint & brass/iron rivet stud."""
    hz = height * 0.5
    verts: list[tuple[float, float, float]] = []
    for rz in (-hz, hz):
        for i in range(sides):
            ang = (2.0 * math.pi * i) / sides
            verts.append((cx + math.cos(ang) * r_outer, cy + math.sin(ang) * r_outer, cz + rz))
    for rz in (hz, -hz):
        for i in range(sides):
            ang = (2.0 * math.pi * i) / sides
            verts.append((cx + math.cos(ang) * r_inner, cy + math.sin(ang) * r_inner, cz + rz))

    faces: list[tuple[int, ...]] = []
    for ring in range(4):
        nring = (ring + 1) % 4
        b0 = ring * sides
        b1 = nring * sides
        for i in range(sides):
            ni = (i + 1) % sides
            faces.append((b0 + i, b0 + ni, b1 + ni, b1 + i))
    pb.add_solid(verts, faces, "Mat_Prop_Iron", IRON_DARK, jitter=0.006, recalc_manifold=True)

    # Forged lapped seam plate + rivet accent
    ang_r = math.radians(rivet_yaw_deg)
    rx = cx + math.cos(ang_r) * (r_outer + 0.002)
    ry = cy + math.sin(ang_r) * (r_outer + 0.002)
    pb.add_box(
        (rx, ry, cz),
        (0.010, 0.026, height * 1.06),
        "Mat_Prop_Iron",
        IRON_MID,
        rot_deg=(0.0, 0.0, rivet_yaw_deg),
    )


# ---------------------------------------------------------------------------
# 1. `town_well.glb` (`category="building"`, `footprint=[2, 2]`, `2.0u x 2.0u`)
# ---------------------------------------------------------------------------


def _add_moss_and_wildflowers(
    pb: PartBuilder,
    cx: float,
    cy: float,
    cz: float,
    *,
    seed_offset: int = 0,
    with_flowers: bool = True,
) -> None:
    """Lush emerald moss cushions & tiny wildflower blooms tucked beside masonry base stones."""
    rng = random.Random(910 + seed_offset)
    offsets = (
        (0.0, 0.0, 0.078, 0.062, 0.036),
        (0.055, -0.032, 0.058, 0.048, 0.028),
        (-0.048, 0.038, 0.052, 0.044, 0.026),
    )
    for idx, (dx, dy, rx, ry, rz) in enumerate(offsets):
        pb.add_frustum(
            (cx + dx, cy + dy, cz + rz * 0.5),
            rx,
            rx * 0.62,
            rz,
            7,
            "Mat_Foliage_Moss",
            MOSS_GREENS[(idx + seed_offset) % len(MOSS_GREENS)],
            scale_xy=(1.0, ry / rx),
            rot_deg=(0.0, 0.0, rng.uniform(0.0, 180.0)),
            jitter=0.012,
        )
    if with_flowers:
        for f_i, (fx, fy, fz) in enumerate(((0.015, 0.012, 0.042), (-0.042, 0.028, 0.036))):
            pcol = FLOWER_PETALS[(seed_offset + f_i) % len(FLOWER_PETALS)]
            pb.add_frustum(
                (cx + fx, cy + fy, cz + fz),
                0.024,
                0.020,
                0.014,
                6,
                "Mat_Prop_Flower",
                pcol,
            )
            pb.add_frustum(
                (cx + fx, cy + fy, cz + fz + 0.008),
                0.010,
                0.008,
                0.010,
                5,
                "Mat_Prop_Flower",
                FLOWER_CENTER,
            )


def _add_resting_flank_bucket(pb: PartBuilder, cx: float, cy: float, z0: float) -> None:
    """Small resting coopered oak bucket perched on a rear-flank stone step (`y > +0.55`)."""
    r_bot, r_top, h = 0.074, 0.098, 0.195
    _add_profile_stave_ring(
        pb,
        cx,
        cy,
        [
            (z0, r_bot - 0.013, r_bot),
            (z0 + h * 0.5, 0.5 * (r_bot + r_top) - 0.013, 0.5 * (r_bot + r_top)),
            (z0 + h, r_top - 0.013, r_top),
        ],
        n_staves=10,
        groove_depth=0.005,
        groove_gap_rad=0.026,
        floor_z=z0 + 0.024,
    )
    _add_iron_hoop(pb, cx, cy, z0 + 0.042, r_bot - 0.004, r_bot + 0.007, 0.018, 10, rivet_yaw_deg=40.0)
    _add_iron_hoop(pb, cx, cy, z0 + 0.156, r_top - 0.006, r_top + 0.006, 0.018, 10, rivet_yaw_deg=-30.0)
    _add_sunlit_water_disc(pb, cx, cy, z0 + h * 0.83, r_top - 0.010, thickness=0.010, sides=12, ripple_frac=0.58)
    # Resting tilted iron bail handle draped casually toward the side
    pb.add_segmented_limb(
        [
            (cx - r_top, cy, z0 + h - 0.006),
            (cx - r_top * 0.68, cy + 0.052, z0 + h + 0.028),
            (cx, cy + 0.076, z0 + h + 0.040),
            (cx + r_top * 0.68, cy + 0.052, z0 + h + 0.028),
            (cx + r_top, cy, z0 + h - 0.006),
        ],
        [0.008, 0.0085, 0.011, 0.0085, 0.008],
        sides=6,
        mat_name="Mat_Prop_Iron",
        ring_colors=[IRON_DARK, HICKORY_GRIP, HICKORY_GRIP, IRON_DARK],
    )


def _build_well_windlass_geom(pb: PartBuilder) -> None:
    """
    Build `Well_Windlass` around local `(0, 0, 0)` (placed at world `(0.0, 0.0, 1.06)`):
    - Horizontal turned oak roller drum (`x = -0.39 .. +0.39`, centered cleanly on X axis)
    - Forged iron drum bands & axle trunnions (`x = -0.52 .. +0.54`)
    - Coiled hemp rope wraps wound concentrically around X (`x = -0.135 .. +0.135`)
    - Wrought-iron S-curved crank arm & turned hickory handle on the right (`+X`) post
    Rotating `Well_Windlass` around X in Three.js spins the drum, rope coils & crank wobble-free!
    """
    # Iron axle trunnion bar passing through both posts (`x = ±0.46`)
    pb.add_frustum(
        (0.0, 0.0, 0.0),
        0.024,
        0.024,
        1.07,
        8,
        "Mat_Prop_Iron",
        IRON_DARK,
        rot_deg=(0.0, 90.0, 0.0),
    )

    # Turned honey-oak horizontal roller drum (`length = 0.78u`, `r = 0.068u`)
    pb.add_frustum(
        (0.0, 0.0, 0.0),
        0.068,
        0.068,
        0.78,
        10,
        "Mat_Arch_Timber",
        OAK_HONEY,
        rot_deg=(0.0, 90.0, 0.0),
        jitter=0.010,
    )

    # Forged dark-iron end ferrules & decorative brass rivet collars on the drum ends
    for sx in (-1.0, 1.0):
        pb.add_frustum(
            (sx * 0.355, 0.0, 0.0),
            0.074,
            0.074,
            0.048,
            10,
            "Mat_Prop_Iron",
            IRON_DARK,
            rot_deg=(0.0, 90.0, 0.0),
        )
        pb.add_frustum(
            (sx * 0.522, 0.0, 0.0),
            0.036,
            0.036,
            0.022,
            8,
            "Mat_Prop_Iron",
            IRON_MID,
            rot_deg=(0.0, 90.0, 0.0),
        )

    # 8 snug coiled hemp rope turns wrapped concentrically around the center of the roller
    n_coils = 8
    coil_pitch = 0.032
    x_start = -0.5 * (n_coils - 1) * coil_pitch
    for c_i in range(n_coils):
        cx = x_start + c_i * coil_pitch
        r_col = ROPE_PALETTE[c_i % len(ROPE_PALETTE)]
        pb.add_frustum(
            (cx, 0.0, 0.0),
            0.084,
            0.084,
            0.030,
            10,
            "Mat_Prop_Rope",
            r_col,
            rot_deg=(0.0, 90.0, (c_i * 18.0)),
            jitter=0.008,
        )

    # Wrought-iron S-curved crank handle on the right (`+X`) post (`x = +0.530 .. +0.720`)
    # Rest pose sweeps gracefully forward-downward (`-Y, -Z`) into sunlit view from isometric camera!
    pb.add_segmented_limb(
        [
            (0.530, 0.000, 0.000),
            (0.548, -0.058, -0.024),
            (0.558, -0.125, -0.042),
            (0.565, -0.172, -0.095),
            (0.572, -0.184, -0.156),
        ],
        [0.024, 0.020, 0.018, 0.018, 0.020],
        sides=7,
        mat_name="Mat_Prop_Iron",
        ring_colors=[IRON_DARK, IRON_MID, IRON_HIGHLIGHT, IRON_MID],
    )
    # Turned wooden crank grip parallel to X + brass finial cap
    pb.add_frustum(
        (0.646, -0.184, -0.156),
        0.024,
        0.022,
        0.142,
        8,
        "Mat_Prop_Wood",
        HICKORY_GRIP,
        rot_deg=(0.0, 90.0, 0.0),
    )
    pb.add_frustum(
        (0.722, -0.184, -0.156),
        0.027,
        0.020,
        0.018,
        8,
        "Mat_Prop_Gold",
        BRASS_BRIGHT,
        rot_deg=(0.0, 90.0, 0.0),
    )


def _add_static_hanging_well_bucket(pb: PartBuilder, cx: float, cy: float) -> None:
    """
    Static taut hemp drop-rope & coopered oak well bucket with glistening water sheen
    hanging straight down from the windlass rope drum (`z = 1.06u`) to `z ≈ 0.565..0.825u`
    inside the stone curb (`TownWell_Body` ONLY — NEVER parented under `Well_Windlass`!).
    """
    z_bot = 0.565
    z_top = 0.775
    r_bot = 0.078
    r_top = 0.105
    wall_t = 0.013

    # Taut vertical hemp rope from roller drum tangent `(cx, cy, 1.06)` to bail swivel `(cx, cy, 0.832)`
    pb.add_frustum(
        (cx, cy, 0.946),
        0.016,
        0.016,
        0.228,
        7,
        "Mat_Prop_Rope",
        ROPE_PALETTE[0],
    )
    # Forged iron rope hook / swivel collar clasping the bucket bail apex
    pb.add_frustum(
        (cx, cy, 0.832),
        0.022,
        0.020,
        0.026,
        8,
        "Mat_Prop_Iron",
        IRON_MID,
    )

    # 12-stave coopered oak well bucket + dark recessed floor
    _add_profile_stave_ring(
        pb,
        cx,
        cy,
        [
            (z_bot, r_bot - wall_t, r_bot),
            (0.5 * (z_bot + z_top), 0.5 * (r_bot + r_top) - wall_t, 0.5 * (r_bot + r_top)),
            (z_top, r_top - wall_t, r_top),
        ],
        n_staves=12,
        groove_depth=0.004,
        groove_gap_rad=0.015,
        floor_z=z_bot + 0.024,
    )
    _add_iron_hoop(pb, cx, cy, z_bot + 0.044, r_bot - 0.004, r_bot + 0.006, 0.018, 12, rivet_yaw_deg=35.0)
    _add_iron_hoop(pb, cx, cy, z_top - 0.036, r_top - 0.005, r_top + 0.006, 0.020, 12, rivet_yaw_deg=-135.0)

    # Sunlit cerulean water sheen inside the raised bucket (`~86%` full, clearly visible above curb!)
    _add_sunlit_water_disc(
        pb,
        cx,
        cy,
        z_bot + 0.86 * (z_top - z_bot),
        r_outer=r_top - 0.009,
        thickness=0.010,
        sides=12,
        ripple_frac=0.58,
    )

    # Riveted wrought-iron lug ears & upright arched bail handle (`-X` to `+X` across bucket rim)
    for sx in (-1.0, 1.0):
        pb.add_box(
            (cx + sx * (r_top - 0.002), cy, z_top - 0.014),
            (0.016, 0.022, 0.044),
            "Mat_Prop_Iron",
            IRON_DARK,
        )
    pb.add_segmented_limb(
        [
            (cx - r_top + 0.002, cy, z_top + 0.002),
            (cx - 0.088, cy, z_top + 0.034),
            (cx, cy, 0.824),
            (cx + 0.088, cy, z_top + 0.034),
            (cx + r_top - 0.002, cy, z_top + 0.002),
        ],
        [0.0085, 0.009, 0.010, 0.009, 0.0085],
        sides=7,
        mat_name="Mat_Prop_Iron",
        ring_colors=IRON_MID,
    )


def build_town_well(out_dir: str) -> AssetExportRecord:
    """Build and export `town_well.glb` (`TownWell_Body` + `TownWell_Emissive` + dynamic `Well_Windlass`)."""
    clear_scene()
    pb = PartBuilder(seed=401)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}
    rng = random.Random(401)

    # 1. Ground Contact: Radial Cobblestone Ring & Varied Dressed Stone Border Blocks
    #    (`radius ~ 0.88u`, bottoms flush at `z = 0.0`, tops `z = 0.034 .. 0.055u`, ZERO flat baseplate!)
    n_outer = 18
    step_outer = (2.0 * math.pi) / n_outer
    for i in range(n_outer):
        ang_mid = (i + 0.5) * step_outer
        # Front `-Y` threshold gets a wider welcoming dressed stepping slab (`ang ~ -pi/2` / `3*pi/2`)
        is_front = abs(math.cos(ang_mid)) < 0.22 and math.sin(ang_mid) < -0.90
        half_span = step_outer * (0.47 if is_front else 0.435)
        a0 = ang_mid - half_span
        a1 = ang_mid + half_span
        r_in = 0.675
        r_out = 0.905 if is_front else rng.uniform(0.855, 0.895)
        h = 0.048 if is_front else rng.uniform(0.034, 0.054)
        bev_in = 0.016

        verts = [
            (math.cos(a0) * r_in, math.sin(a0) * r_in, 0.0),
            (math.cos(a1) * r_in, math.sin(a1) * r_in, 0.0),
            (math.cos(a1) * r_out, math.sin(a1) * r_out, 0.0),
            (math.cos(a0) * r_out, math.sin(a0) * r_out, 0.0),
            (math.cos(a0 + 0.018) * (r_in + bev_in), math.sin(a0 + 0.018) * (r_in + bev_in), h),
            (math.cos(a1 - 0.018) * (r_in + bev_in), math.sin(a1 - 0.018) * (r_in + bev_in), h),
            (math.cos(a1 - 0.018) * (r_out - bev_in), math.sin(a1 - 0.018) * (r_out - bev_in), h),
            (math.cos(a0 + 0.018) * (r_out - bev_in), math.sin(a0 + 0.018) * (r_out - bev_in), h),
        ]
        faces = [
            (0, 3, 2, 1),
            (4, 5, 6, 7),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (2, 3, 7, 6),
            (3, 0, 4, 7),
        ]
        col = CAPSTONE_PALETTE[0] if is_front else COBBLE_BORDER_PALETTE[i % len(COBBLE_BORDER_PALETTE)]
        pb.add_solid(verts, faces, "Mat_Arch_Stone", col, jitter=0.014, recalc_manifold=True)

    # Inner staggered cobblestone ring (`r = 0.49 .. 0.67u`, `z = 0.0 .. 0.034..0.045u`)
    n_inner = 14
    step_inner = (2.0 * math.pi) / n_inner
    for i in range(n_inner):
        ang_mid = (i + 0.18) * step_inner
        a0 = ang_mid - step_inner * 0.43
        a1 = ang_mid + step_inner * 0.43
        r_in = 0.485
        r_out = rng.uniform(0.655, 0.675)
        h = rng.uniform(0.033, 0.045)
        verts = [
            (math.cos(a0) * r_in, math.sin(a0) * r_in, 0.0),
            (math.cos(a1) * r_in, math.sin(a1) * r_in, 0.0),
            (math.cos(a1) * r_out, math.sin(a1) * r_out, 0.0),
            (math.cos(a0) * r_out, math.sin(a0) * r_out, 0.0),
            (math.cos(a0 + 0.02) * (r_in + 0.012), math.sin(a0 + 0.02) * (r_in + 0.012), h),
            (math.cos(a1 - 0.02) * (r_in + 0.012), math.sin(a1 - 0.02) * (r_in + 0.012), h),
            (math.cos(a1 - 0.02) * (r_out - 0.014), math.sin(a1 - 0.02) * (r_out - 0.014), h),
            (math.cos(a0 + 0.02) * (r_out - 0.014), math.sin(a0 + 0.02) * (r_out - 0.014), h),
        ]
        faces = [
            (0, 3, 2, 1),
            (4, 5, 6, 7),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (2, 3, 7, 6),
            (3, 0, 4, 7),
        ]
        pb.add_solid(
            verts,
            faces,
            "Mat_Arch_Stone",
            COBBLE_INNER_PALETTE[i % len(COBBLE_INNER_PALETTE)],
            jitter=0.012,
            recalc_manifold=True,
        )

    # 3 small moss tufts & tiny wildflower accents tucked around base stones (front `-Y` kept open)
    _add_moss_and_wildflowers(pb, -0.64, -0.50, 0.032, seed_offset=1, with_flowers=True)
    _add_moss_and_wildflowers(pb, -0.73, 0.42, 0.034, seed_offset=2, with_flowers=True)
    _add_moss_and_wildflowers(pb, 0.69, 0.44, 0.034, seed_offset=3, with_flowers=False)

    # 2. Masonry Well Curb & Recessed Water Shaft (`r_in = 0.36u`, `r_out = 0.52u`, `z = 0.0 .. 0.58u`)
    # Watertight recessed stone shaft liner (`r_in = 0.358`, `r_out = 0.495`)
    for z0_s, z1_s, s_col in ((0.02, 0.37, SHAFT_WET_DARK), (0.37, 0.515, SHAFT_UPPER_STONE)):
        sides_s = 16
        s_verts: list[tuple[float, float, float]] = []
        for rz in (z0_s, z1_s):
            for i in range(sides_s):
                ang = (2.0 * math.pi * i) / sides_s
                s_verts.append((math.cos(ang) * 0.492, math.sin(ang) * 0.492, rz))
        for rz in (z1_s, z0_s):
            for i in range(sides_s):
                ang = (2.0 * math.pi * i) / sides_s
                s_verts.append((math.cos(ang) * 0.358, math.sin(ang) * 0.358, rz))
        s_faces: list[tuple[int, ...]] = []
        for ring in range(4):
            nring = (ring + 1) % 4
            b0, b1 = ring * sides_s, nring * sides_s
            for i in range(sides_s):
                ni = (i + 1) % sides_s
                s_faces.append((b0 + i, b0 + ni, b1 + ni, b1 + i))
        pb.add_solid(s_verts, s_faces, "Mat_Arch_Stone", s_col, recalc_manifold=True)

    # 3 layered staggered courses of 12 chamfered warm-limestone & granite masonry blocks
    n_blocks = 12
    b_step = (2.0 * math.pi) / n_blocks
    courses = (
        (0.020, 0.182, 0.530, 0.00),
        (0.186, 0.344, 0.522, 0.50),
        (0.348, 0.504, 0.520, 0.15),
    )
    for c_idx, (z0_c, z1_c, r_out_c, phase) in enumerate(courses):
        for i in range(n_blocks):
            ang_mid = (i + phase) * b_step
            a0 = ang_mid - b_step * 0.455
            a1 = ang_mid + b_step * b_step * 0.0 + b_step * 0.455
            r_in_c = 0.372
            ro = r_out_c + rng.uniform(-0.005, 0.006)
            cham = 0.012
            zc_lo = z0_c
            zc_hi = z1_c
            verts = [
                (math.cos(a0) * r_in_c, math.sin(a0) * r_in_c, zc_lo),
                (math.cos(a1) * r_in_c, math.sin(a1) * r_in_c, zc_lo),
                (math.cos(a1 - 0.014) * (ro - cham), math.sin(a1 - 0.014) * (ro - cham), zc_lo),
                (math.cos(a0 + 0.014) * (ro - cham), math.sin(a0 + 0.014) * (ro - cham), zc_lo),
                (math.cos(a0) * r_in_c, math.sin(a0) * r_in_c, zc_c_mid1 := zc_lo + cham),
                (math.cos(a1) * r_in_c, math.sin(a1) * r_in_c, zc_c_mid1),
                (math.cos(a1) * ro, math.sin(a1) * ro, zc_c_mid1),
                (math.cos(a0) * ro, math.sin(a0) * ro, zc_c_mid1),
                (math.cos(a0) * r_in_c, math.sin(a0) * r_in_c, zc_c_mid2 := zc_hi - cham),
                (math.cos(a1) * r_in_c, math.sin(a1) * r_in_c, zc_c_mid2),
                (math.cos(a1) * ro, math.sin(a1) * ro, zc_c_mid2),
                (math.cos(a0) * ro, math.sin(a0) * ro, zc_c_mid2),
                (math.cos(a0 + 0.010) * (r_in_c + 0.006), math.sin(a0 + 0.010) * (r_in_c + 0.006), zc_hi),
                (math.cos(a1 - 0.010) * (r_in_c + 0.006), math.sin(a1 - 0.010) * (r_in_c + 0.006), zc_hi),
                (math.cos(a1 - 0.014) * (ro - cham), math.sin(a1 - 0.014) * (ro - cham), zc_hi),
                (math.cos(a0 + 0.014) * (ro - cham), math.sin(a0 + 0.014) * (ro - cham), zc_hi),
            ]
            faces: list[tuple[int, ...]] = [(0, 3, 2, 1), (12, 13, 14, 15)]
            for r_k in range(3):
                b0, b1 = r_k * 4, (r_k + 1) * 4
                for k in range(4):
                    nk = (k + 1) % 4
                    faces.append((b0 + k, b0 + nk, b1 + nk, b1 + k))
            use_granite = ((c_idx + i * 2) % 5 == 0)
            b_col = (
                GRANITE_ACCENT[(c_idx + i) % len(GRANITE_ACCENT)]
                if use_granite
                else LIMESTONE_WARM[(c_idx * 3 + i) % len(LIMESTONE_WARM)]
            )
            pb.add_solid(verts, faces, "Mat_Arch_Stone", b_col, jitter=0.012, recalc_manifold=True)

    # Overhanging beveled capstones (`r_out ~ 0.562u`, `r_in ~ 0.348u`, `z = 0.502 .. 0.580u`)
    n_caps = 12
    cap_step = (2.0 * math.pi) / n_caps
    for i in range(n_caps):
        ang_mid = (i + 0.5) * cap_step
        a0 = ang_mid - cap_step * 0.47
        a1 = ang_mid + cap_step * 0.47
        ri = 0.348
        ro = 0.562
        z_lo, z_mid, z_hi = 0.502, 0.562, 0.580
        verts = [
            (math.cos(a0) * (ri + 0.010), math.sin(a0) * (ri + 0.010), z_lo),
            (math.cos(a1) * (ri + 0.010), math.sin(a1) * (ri + 0.010), z_lo),
            (math.cos(a1) * (ro - 0.014), math.sin(a1) * (ro - 0.014), z_lo),
            (math.cos(a0) * (ro - 0.014), math.sin(a0) * (ro - 0.014), z_lo),
            (math.cos(a0) * ri, math.sin(a0) * ri, z_mid),
            (math.cos(a1) * ri, math.sin(a1) * ri, z_mid),
            (math.cos(a1) * ro, math.sin(a1) * ro, z_mid),
            (math.cos(a0) * ro, math.sin(a0) * ro, z_mid),
            (math.cos(a0 + 0.012) * (ri + 0.014), math.sin(a0 + 0.012) * (ri + 0.014), z_hi),
            (math.cos(a1 - 0.012) * (ri + 0.014), math.sin(a1 - 0.012) * (ri + 0.014), z_hi),
            (math.cos(a1 - 0.012) * (ro - 0.016), math.sin(a1 - 0.012) * (ro - 0.016), z_hi),
            (math.cos(a0 + 0.012) * (ro - 0.016), math.sin(a0 + 0.012) * (ro - 0.016), z_hi),
        ]
        faces = [(0, 3, 2, 1), (8, 9, 10, 11)]
        for r_k in range(2):
            b0, b1 = r_k * 4, (r_k + 1) * 4
            for k in range(4):
                nk = (k + 1) % 4
                faces.append((b0 + k, b0 + nk, b1 + nk, b1 + k))
        pb.add_solid(
            verts,
            faces,
            "Mat_Arch_Stone",
            CAPSTONE_PALETTE[i % len(CAPSTONE_PALETTE)],
            jitter=0.010,
            recalc_manifold=True,
        )

    # Sunlit cerulean water disc inside the recessed stone shaft at `z = 0.36u`
    _add_sunlit_water_disc(
        pb,
        0.0,
        0.0,
        0.360,
        r_outer=0.362,
        thickness=0.025,
        sides=18,
        ripple_frac=0.64,
        inner_ripple=True,
    )

    # Static taut vertical hemp rope & coopered oak well bucket w/ water sheen (`z ≈ 0.565..0.832u`)
    _add_static_hanging_well_bucket(pb, 0.0, -0.068)

    # 3. Twin Tall Chamfered Oak Upright Posts (`x = ±0.46u`), Knee Braces & Raised A-Frame Cedar Rooflet
    #    (`eaves = 1.64u`, `ridge ~ 2.22u` so 1.45u Farmers in straw hats never clip the rafters!)
    for sx in (-1.0, 1.0):
        px = sx * 0.46
        # Forged iron masonry mounting bracket & bolts anchoring post to well curb
        pb.add_box(
            (px, 0.0, 0.595),
            (0.140, 0.140, 0.095),
            "Mat_Prop_Iron",
            IRON_DARK,
        )
        for by_s in (-0.073, 0.073):
            pb.add_box((px, by_s, 0.600), (0.026, 0.012, 0.026), "Mat_Prop_Gold", BRASS_BRIGHT)

        # Tall chamfered oak upright post (`z = 0.56 .. 1.72u`)
        pb.add_box(
            (px, 0.0, 1.14),
            (0.118, 0.118, 1.16),
            "Mat_Arch_Timber",
            OAK_POST_DARK,
            bevel=0.016,
            jitter=0.008,
        )

        # Forged iron axle bearing plate at `z = 1.06u`
        pb.add_box(
            (px, 0.0, 1.06),
            (0.132, 0.136, 0.115),
            "Mat_Prop_Iron",
            IRON_MID,
        )

        # Angled lateral knee brace up to raised tie-beam
        pb.add_beam_between(
            (px - sx * 0.03, 0.0, 1.38),
            (sx * 0.18, 0.0, 1.68),
            0.074,
            0.078,
            "Mat_Arch_Timber",
            OAK_TIMBER_WARM,
        )

        # Fore-and-aft eave support brackets (`-Y` and `+Y`)
        for sy in (-1.0, 1.0):
            pb.add_beam_between(
                (px, sy * 0.04, 1.38),
                (px, sy * 0.36, 1.65),
                0.066,
                0.066,
                "Mat_Arch_Timber",
                OAK_TIMBER_WARM,
            )
            # Longitudinal eave purlin under shingle eaves (`z = 1.65u`)
            if sx > 0:
                pb.add_beam_between(
                    (-0.64, sy * 0.37, 1.65),
                    (0.64, sy * 0.37, 1.65),
                    0.070,
                    0.070,
                    "Mat_Arch_Timber",
                    OAK_POST_DARK,
                )

    # Upper tie-beam (`z = 1.69u`), ridge beam (`z = 2.15u`), king-post & open gable rafters
    pb.add_box((0.0, 0.0, 1.69), (1.14, 0.105, 0.092), "Mat_Arch_Timber", OAK_POST_DARK)
    pb.add_box((0.0, 0.0, 2.15), (1.32, 0.088, 0.088), "Mat_Arch_Timber", OAK_POST_DARK)
    pb.add_box((0.0, 0.0, 1.92), (0.085, 0.085, 0.44), "Mat_Arch_Timber", OAK_TIMBER_WARM)

    for gx in (-0.46, 0.46):
        for sy in (-1.0, 1.0):
            pb.add_beam_between(
                (gx, sy * 0.42, 1.64),
                (gx, 0.0, 2.16),
                0.074,
                0.082,
                "Mat_Arch_Timber",
                OAK_HONEY,
            )

    # Pitched cedar-shingle A-frame rooflet (`eaves = 1.64u`, `ridge ~ 2.22u`)
    pb.add_gable_roof(
        ridge_axis="X",
        x0=-0.54,
        x1=0.54,
        y0=-0.37,
        y1=0.37,
        z_eave=1.64,
        z_peak=2.17,
        shingle_palette=CEDAR_SHINGLE_ROOF,
        bargeboard_hex=OAK_POST_DARK,
        ridge_hex=RIDGE_TERRACOTTA,
        gable_overhang=0.14,
        eave_overhang=0.11,
        shingle_w=0.30,
        course_step=0.29,
    )

    # Carved gable peak finials on `-X` and `+X` ends (`z_top ~ 2.24u`)
    for fx in (-0.655, 0.655):
        pb.add_frustum(
            (fx, 0.0, 2.20),
            0.036,
            0.014,
            0.10,
            6,
            "Mat_Arch_Timber",
            OAK_HONEY,
        )

    # Warm Wrought-Iron Post Lantern mounted on the `-X` roof support post (`bottom = 1.58u >= 1.56u`!)
    pb.add_lantern(
        em,
        sockets,
        "light_lantern_01",
        cage_center=(-0.68, -0.14, 1.72),
        bracket_from=(-0.51, -0.04, 1.80),
        scale=0.78,
    )

    # 4. Back-Left (`-X, +Y`) Dressed Stone Step & Resting Coopered Oak Bucket
    #    (keeps BOTH front `-Y` approach AND `+X` windlass cranking floor spot 100% unobstructed!)
    step_cx, step_cy = -0.36, 0.69
    pb.add_box(
        (step_cx, step_cy, 0.062),
        (0.28, 0.24, 0.124),
        "Mat_Arch_Stone",
        CAPSTONE_PALETTE[1],
        rot_deg=(0.0, 0.0, 16.0),
        bevel=0.016,
        jitter=0.010,
    )
    _add_resting_flank_bucket(pb, step_cx - 0.01, step_cy, 0.124)

    # Clamp ground floor (`z >= 0.0`) and verify strict `[-0.96, +0.96]` XY footprint
    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0

    pb.to_object("TownWell_Body", smooth_angle_deg=36.0, bake_ground_ao=True)
    em.to_object("TownWell_Emissive")
    add_light_sockets(sockets)

    # 5. Isolated Dynamic Child Mesh `Well_Windlass` pivoted cleanly at `(0.0, 0.0, 1.06)`
    windlass_pb = PartBuilder(seed=402)
    _build_well_windlass_geom(windlass_pb)
    windlass_pb.to_object(
        "Well_Windlass",
        location=(0.0, 0.0, 1.06),
        smooth_angle_deg=38.0,
        bake_ground_ao=False,
    )

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, "town_well", "building", footprint=(2, 2))


# ---------------------------------------------------------------------------
# 2. `tool_water_bucket.glb` (`category="tool"`, `Tool_Socket` grip at `(0, 0, 0)`)
# ---------------------------------------------------------------------------


def build_tool_water_bucket(out_dir: str) -> AssetExportRecord:
    """
    Build and export `tool_water_bucket.glb` matching `Tool_Socket` `(0, 0, 0)` hand grip:
    - Turned wood bail grip at `(0, 0, 0)` along `Y` palm-grip axis + arched wrought-iron bail wire
    - Tapered 12-stave coopered oak bucket (`height = 0.230u`, `r_bot = 0.082u`, `r_top = 0.112u`,
      `z = -0.046 .. -0.276` straight below `(0, 0, 0)`) bound with 2 dark wrought-iron hoops
    - Isolated dynamic child mesh `Bucket_WaterFill` (`~85%` bucket height, `z = -0.081`)
    """
    clear_scene()
    pb = PartBuilder(seed=641)

    z_top = -0.046
    z_bot = -0.276  # Exact height = 0.230u, hanging straight below (0, 0, 0)
    r_bot = 0.082
    r_top = 0.112
    wall_t = 0.014

    # 1. Tapered 12-stave coopered oak bucket body + recessed bottom floor
    _add_profile_stave_ring(
        pb,
        0.0,
        0.0,
        [
            (z_bot, r_bot - wall_t, r_bot),
            (0.5 * (z_bot + z_top), 0.5 * (r_bot + r_top) - wall_t, 0.5 * (r_bot + r_top)),
            (z_top, r_top - wall_t, r_top),
        ],
        n_staves=12,
        groove_depth=0.004,
        groove_gap_rad=0.013,
        floor_z=z_bot + 0.026,
    )

    # 2. Twin dark wrought-iron hoops
    z_h1 = z_bot + 0.048
    r_h1 = r_bot + (r_top - r_bot) * ((z_h1 - z_bot) / (z_top - z_bot))
    _add_iron_hoop(pb, 0.0, 0.0, z_h1, r_h1 - 0.005, r_h1 + 0.006, 0.020, 12, rivet_yaw_deg=32.0)

    z_h2 = z_top - 0.036
    r_h2 = r_bot + (r_top - r_bot) * ((z_h2 - z_bot) / (z_top - z_bot))
    _add_iron_hoop(pb, 0.0, 0.0, z_h2, r_h2 - 0.005, r_h2 + 0.006, 0.022, 12, rivet_yaw_deg=-148.0)

    # 3. Riveted wrought-iron bail lug ears at front (`-Y`) & rear (`+Y`) rim
    for sy in (-1.0, 1.0):
        pb.add_box(
            (0.0, sy * (r_top - 0.002), z_top - 0.014),
            (0.022, 0.016, 0.046),
            "Mat_Prop_Iron",
            IRON_DARK,
        )
        pb.add_box(
            (0.0, sy * (r_top + 0.005), z_top - 0.024),
            (0.010, 0.008, 0.010),
            "Mat_Prop_Gold",
            BRASS_BRIGHT,
        )

    # 4. Arched wrought-iron bail handle in Y-Z plane with turned wood grip apex right at `(0, 0, 0)`
    pb.add_segmented_limb(
        [
            (0.0, -r_top + 0.001, z_top + 0.002),
            (0.0, -0.098, -0.019),
            (0.0, -0.056, -0.004),
            (0.0, 0.000, 0.000),
            (0.0, 0.056, -0.004),
            (0.0, 0.098, -0.019),
            (0.0, r_top - 0.001, z_top + 0.002),
        ],
        [0.009, 0.0095, 0.010, 0.010, 0.010, 0.0095, 0.009],
        sides=7,
        mat_name="Mat_Prop_Iron",
        ring_colors=IRON_MID,
    )
    # Turned wooden hand-grip sleeve centered at `(0, 0, 0)` inside the villager's closed palm
    pb.add_frustum(
        (0.0, 0.0, 0.0),
        0.0175,
        0.0175,
        0.068,
        8,
        "Mat_Prop_Wood",
        HICKORY_GRIP,
        rot_deg=(90.0, 0.0, 0.0),
    )

    pb.to_object("Tool_WaterBucket", smooth_angle_deg=42.0, bake_ground_ao=False)

    # 5. Isolated Dynamic Child Mesh `Bucket_WaterFill` (`~85%` bucket height)
    z_water = z_bot + 0.85 * (z_top - z_bot)  # -0.0805u
    r_outer_at_w = r_bot + 0.85 * (r_top - r_bot)  # 0.1075u; inner stave wall = 0.0935u
    r_water = r_outer_at_w - wall_t * 0.65  # 0.0984u -> tucks cleanly into stave liner with zero poke-through!

    water_pb = PartBuilder(seed=642)
    _add_sunlit_water_disc(
        water_pb,
        0.0,
        0.0,
        z_water,
        r_outer=r_water,
        thickness=0.012,
        sides=14,
        ripple_frac=0.60,
        inner_ripple=False,
    )
    water_pb.to_object("Bucket_WaterFill", smooth_angle_deg=48.0, bake_ground_ao=False)

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, "tool_water_bucket", "tool", footprint=None)


# ---------------------------------------------------------------------------
# 3. `prop_water_barrel.glb` (`category="prop"`, `footprint=[0.5, 0.5]`)
# ---------------------------------------------------------------------------


def build_prop_water_barrel(out_dir: str) -> AssetExportRecord:
    """
    Build and export `prop_water_barrel.glb`:
    - Open-top 14-stave coopered oak farm water barrel (`r_bot = 0.192u`, `r_belly = 0.232u`,
      `r_top = 0.210u`, `height = 0.460u`, 3 wrought-iron hoops, dark recessed floor at `z = 0.060u`)
    - Isolated dynamic child mesh `Barrel_WaterFill` (geometry centered at local `z = 0.0`,
      object rest location `(0.0, 0.0, 0.39)`, radius `0.180u`) so Three.js `position.y` scales
      linearly across `0.08 .. 0.39` with zero stave poke-through or inner wall gaps!
    """
    clear_scene()
    pb = PartBuilder(seed=645)

    # Cylindrical inner bore (`r_in = 0.174..0.175`) across `z = 0.00..0.41` + curved coopered outer bilge
    profile = [
        (0.000, 0.174, 0.192),
        (0.110, 0.175, 0.216),
        (0.230, 0.175, 0.232),
        (0.350, 0.175, 0.222),
        (0.460, 0.179, 0.210),
    ]
    _add_profile_stave_ring(
        pb,
        0.0,
        0.0,
        profile,
        n_staves=14,
        groove_depth=0.005,
        groove_gap_rad=0.012,
        floor_z=0.060,
    )

    # 3 dark wrought-iron cooperage hoops (chime, bilge, head)
    _add_iron_hoop(pb, 0.0, 0.0, 0.056, 0.196, 0.209, 0.028, 14, rivet_yaw_deg=24.0)
    _add_iron_hoop(pb, 0.0, 0.0, 0.230, 0.225, 0.239, 0.030, 14, rivet_yaw_deg=142.0)
    _add_iron_hoop(pb, 0.0, 0.0, 0.404, 0.210, 0.223, 0.028, 14, rivet_yaw_deg=-58.0)

    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0

    pb.to_object("Prop_WaterBarrel", smooth_angle_deg=40.0, bake_ground_ao=True)

    # Isolated Dynamic Child Mesh `Barrel_WaterFill`:
    # Geometry centered at local `z = 0.0`, object placed at `(0.0, 0.0, 0.39)` -> Three.js `y = 0.39` at 100%
    water_pb = PartBuilder(seed=646)
    _add_sunlit_water_disc(
        water_pb,
        0.0,
        0.0,
        0.0,
        r_outer=0.180,
        thickness=0.011,
        sides=16,
        ripple_frac=0.60,
        inner_ripple=True,
    )
    water_pb.to_object(
        "Barrel_WaterFill",
        location=(0.0, 0.0, 0.39),
        smooth_angle_deg=48.0,
        bake_ground_ao=False,
    )

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, "prop_water_barrel", "prop", footprint=(0.5, 0.5))


# ---------------------------------------------------------------------------
# Strict Post-Export Binary GLB Audit & Manifest Upsert
# ---------------------------------------------------------------------------


def _read_glb_json(filepath: str) -> dict:
    with open(filepath, "rb") as fh:
        raw = fh.read()
    magic, version, _ = struct.unpack_from("<4sII", raw, 0)
    assert magic == b"glTF" and version == 2, f"{filepath}: Invalid GLB header"
    j_len, j_type = struct.unpack_from("<I4s", raw, 12)
    assert j_type == b"JSON", f"{filepath}: Missing JSON chunk"
    return json.loads(raw[20 : 20 + j_len].decode("utf-8"))


def verify_exported_assets(out_dir: str, records: Sequence[AssetExportRecord]) -> None:
    by_stem = {r.stem: r for r in records}

    # 1. Verify `town_well.glb`
    tw = by_stem["town_well"]
    bmin, bmax = tw.bbox_three_yup["min"], tw.bbox_three_yup["max"]
    assert bmin[0] >= -0.96 and bmax[0] <= 0.96, f"town_well X out of [-0.96, 0.96]: {tw.bbox_three_yup}"
    assert bmin[2] >= -0.96 and bmax[2] <= 0.96, f"town_well Z out of [-0.96, 0.96]: {tw.bbox_three_yup}"
    assert abs(bmin[1]) <= 0.002, f"town_well minY must be grounded at 0.0, got {bmin[1]}"
    tw_gltf = _read_glb_json(os.path.join(out_dir, tw.file))
    tw_nodes = {n["name"]: n for n in tw_gltf.get("nodes", []) if "name" in n}
    assert "Well_Windlass" in tw_nodes, f"town_well missing Well_Windlass node! nodes={list(tw_nodes)}"
    assert "light_lantern_01" in tw_nodes, f"town_well missing light_lantern_01 socket! nodes={list(tw_nodes)}"
    assert "Emissive_Lantern" in tw.materials, f"town_well missing Emissive_Lantern material! mats={tw.materials}"
    assert bmax[1] >= 2.18, f"town_well ridge must be raised (~2.22u), got maxY={bmax[1]}"
    wl_tr = tw_nodes["Well_Windlass"].get("translation", [0.0, 0.0, 0.0])
    assert abs(wl_tr[0]) < 1e-4 and abs(wl_tr[1] - 1.06) < 1e-3 and abs(wl_tr[2]) < 1e-4, (
        f"Well_Windlass pivot must be [0, 1.06, 0] in Three.js Y-up, got {wl_tr}"
    )
    assert "rotation" not in tw_nodes["Well_Windlass"], "Well_Windlass must have zero rest rotation!"
    assert "children" not in tw_nodes["Well_Windlass"], "Well_Windlass must NOT have any parented hanging bucket!"

    # 2. Verify `tool_water_bucket.glb`
    tb = by_stem["tool_water_bucket"]
    tb_gltf = _read_glb_json(os.path.join(out_dir, tb.file))
    tb_nodes = {n["name"]: n for n in tb_gltf.get("nodes", []) if "name" in n}
    assert "Bucket_WaterFill" in tb_nodes, f"tool_water_bucket missing Bucket_WaterFill! nodes={list(tb_nodes)}"
    assert tb.bbox_three_yup["min"][1] >= -0.30 and tb.bbox_three_yup["max"][1] <= 0.03, (
        f"tool_water_bucket unexpected Y span: {tb.bbox_three_yup}"
    )

    # 3. Verify `prop_water_barrel.glb`
    pb_rec = by_stem["prop_water_barrel"]
    assert abs(pb_rec.bbox_three_yup["min"][1]) <= 0.002, (
        f"prop_water_barrel minY must be 0.0, got {pb_rec.bbox_three_yup['min'][1]}"
    )
    pb_gltf = _read_glb_json(os.path.join(out_dir, pb_rec.file))
    pb_nodes = {n["name"]: n for n in pb_gltf.get("nodes", []) if "name" in n}
    assert "Barrel_WaterFill" in pb_nodes, f"prop_water_barrel missing Barrel_WaterFill! nodes={list(pb_nodes)}"
    bw_tr = pb_nodes["Barrel_WaterFill"].get("translation", [0.0, 0.0, 0.0])
    assert abs(bw_tr[0]) < 1e-4 and abs(bw_tr[1] - 0.39) < 1e-3 and abs(bw_tr[2]) < 1e-4, (
        f"Barrel_WaterFill rest translation must be [0, 0.39, 0] in Three.js Y-up, got {bw_tr}"
    )


def merge_records_into_manifest(out_dir: str, records: Sequence[AssetExportRecord]) -> tuple[str, int]:
    """Safely upsert `records` into `public/assets/models/manifest.json` preserving all existing entries."""
    manifest_path = os.path.join(out_dir, "manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)

    models = manifest.setdefault("models", {})
    for rec in records:
        models[rec.stem] = {
            "file": rec.file,
            "path": f"/assets/models/{rec.file}",
            "category": rec.category,
            "footprint": list(rec.footprint) if rec.footprint is not None else None,
            "vertices": rec.vertices,
            "triangles": rec.triangles,
            "bbox": rec.bbox_three_yup,
            "materials": rec.materials,
            "sockets": rec.sockets_three_yup,
            "nodes": rec.nodes,
        }

    sorted_models = dict(sorted(models.items()))
    manifest["models"] = sorted_models
    manifest["list"] = [entry["file"] for entry in sorted_models.values()]
    manifest["count"] = len(manifest["list"])
    assert len(manifest["models"]) == manifest["count"]

    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")
    return manifest_path, manifest["count"]


def render_town_well_thumbnail(models_dir: str, thumbs_dir: str) -> str:
    """
    Render `public/assets/thumbs/town_well.webp` (`256x256 -> 128x128` Lanczos transparent WebP)
    using the exact Cycles camera, lighting, and material pipeline from `render_ui_thumbnails.py`.
    """
    from PIL import Image
    import render_ui_thumbnails as thumb_mod

    os.makedirs(thumbs_dir, exist_ok=True)
    out_webp = os.path.join(thumbs_dir, "town_well.webp")
    tmp_png = os.path.join(thumbs_dir, f"_town_well_tmp_{os.getpid()}.png")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 20
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 0
    scene.render.resolution_x = 256
    scene.render.resolution_y = 256
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"

    bpy.ops.import_scene.gltf(filepath=os.path.join(models_dir, "town_well.glb"))
    thumb_mod._configure_emissives()
    bpy.context.view_layer.update()
    thumb_mod._setup_lighting(scene)
    thumb_mod._fit_iso_camera(scene, azimuth_deg=45.0, pad=1.14)

    scene.render.filepath = tmp_png
    bpy.ops.render.render(write_still=True)

    with Image.open(tmp_png) as im:
        rgba = im.convert("RGBA").resize((128, 128), Image.Resampling.LANCZOS)
        rgba.save(out_webp, "WEBP", quality=90, method=4)

    if os.path.exists(tmp_png):
        os.remove(tmp_png)
    return out_webp


def main() -> None:
    out_dir = OUT_MODELS_DIR
    skip_thumb = "--skip-thumb" in sys.argv
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1 :]
        if "--out" in extra:
            idx = extra.index("--out")
            if idx + 1 < len(extra):
                out_dir = extra[idx + 1]

    os.makedirs(out_dir, exist_ok=True)
    t0 = time.time()

    records = [
        build_town_well(out_dir),
        build_tool_water_bucket(out_dir),
        build_prop_water_barrel(out_dir),
    ]
    verify_exported_assets(out_dir, records)

    if os.path.abspath(out_dir) == os.path.abspath(OUT_MODELS_DIR):
        manifest_path, total_count = upsert_records_into_manifest(OUT_MODELS_DIR, records)
    else:
        manifest_path, total_count = "(skipped for custom --out)", len(records)

    thumb_path = "(skipped)"
    if not skip_thumb and os.path.abspath(out_dir) == os.path.abspath(OUT_MODELS_DIR):
        thumb_path = render_town_well_thumbnail(out_dir, OUT_THUMBS_DIR)

    elapsed = time.time() - t0
    print(f"\n[Well, Bucket & Barrel] Exported & verified 3 GLBs in {elapsed:.2f}s")
    print(f"  Manifest:  {manifest_path} (count={total_count})")
    print(f"  Thumbnail: {thumb_path}")
    print("-" * 102)
    print(f"{'File':<26} {'Cat':<10} {'FP':<10} {'Bytes':>8} {'Verts':>6} {'Tris':>6} {'BBox Size (X, Y, Z)'}")
    print("-" * 102)
    for r in records:
        fpath = os.path.join(out_dir, r.file)
        fbytes = os.path.getsize(fpath)
        sz = r.bbox_three_yup["size"]
        fp_str = f"{r.footprint[0]}x{r.footprint[1]}" if r.footprint else "null"
        sz_str = f"{sz[0]:.3f} x {sz[1]:.3f} x {sz[2]:.3f}"
        print(f"{r.file:<26} {r.category:<10} {fp_str:<10} {fbytes:>8} {r.vertices:>6} {r.triangles:>6} {sz_str}")
        print(f"    nodes={r.nodes}")
    print("-" * 102)


if __name__ == "__main__":
    main()
