"""
Trade Frontier — Tier 5 Workshop Buildings (`tools/blender/tier5_workshops.py`)

Exports 15 standalone human-scale `.glb` models across 3 workshop lines (`t1` -> `t5`)
into `public/assets/models/` and atomically upserts them into `manifest.json`:

1. `bakery_t1..t5` (`3x3`, strict `[-1.48, +1.48]` X/Z bounds):
   - True human scale (`0.64..0.68 x 1.36..1.40u` doors, `1.66..1.78u` cottage eaves,
     `>= 1.55u` striped front baker's veranda awning valance, `0.75u` waist-high kneading
     & bread-cooling counters).
   - `T1`: Pitched 4-pole pioneer canvas baker's tarp over the `0.75u` kneading table &
     `Stock_Primary_1..4` bread counter + timber/bark rain hood over the mud-brick dome oven,
     keeping `T1`'s rear mud-flue `Chimney_Socket` at `ty = 0.99u < 1.02u`.
   - `T2–T5`: Brick/stone beehive oven tucked under an attached tiled timber baker's oven-hood
     (`eave >= 1.60u`) with brick chimney rising above the roof (`ty = 2.37 -> 3.11u`),
     explicit `Chimney_Socket` `+0.03u` above flue, `Flame` (`Emissive_Hearth`) + `light_hearth_01`,
     and `light_window_*` sockets.

2. `sawmill_t1..t5` (`4x4`, strict `[-1.96, +1.96]` bounds, Option A Inland Power Progression):
   - Zero-rest-rotation `Sawmill_Wheel`, `Sawmill_Carriage`, and `Sawmill_Saw` (`T1..T3`) /
     `Sawmill_Blade` (`T4..T5`), ZERO `Mat_Prop_Water`, ZERO river paddle-wheels!
   - `T1`: Open-air pioneer timber frame-saw gantry (`crossbeam 2.08u`, guide tie-beam bottom `1.86u`)
     with `Sawmill_Wheel` styled as an elevated spoked wooden Counterweight & Rope-Drive Pulley
     Flywheel (`r = 0.44u`, `min_z >= 0.50u`).
   - `T2–T3`: Human-scale timber-framed Millhouse (`doors 0.66..0.68 x 1.38..1.40u`, `eaves >= 1.66u`)
     + covered East Saw-Bay (`roof underside >= 2.15u` everywhere, `>= 0.25u` clear air above peak
     `+0.14u` `Sawmill_Saw` upstroke!) + heavy Iron-Rimmed Geared Belt Flywheel (`Sawmill_Wheel`)
     with leather belt housing inside a dry timber/stone drive plinth on `+X`.
   - `T4–T5`: Half-timbered (`T4`, warm weathered terracotta-cedar roof — zero green/brown camo!)
     and Dressed-Stone/Blue-Slate Guild Sawmill (`T5`), powered on `+X` by a Brick-and-Brass
     Wood-Fired Sawdust Steam Boiler (`Emissive_Hearth` firebox, brass pressure gauge & steam pipe,
     brick/iron smokestack + `Chimney_Socket` at `+0.03u`) driving a Cast-Iron & Brass Steam
     Flywheel (`Sawmill_Wheel`), with `+X`-only pillow-block arbor (`x >= blade_x + 0.04`) leaving
     the `-X` log carriage path 100% unobstructed!

3. `stonemason_t1..t5` (`4x4`, strict `[-1.96, +1.96]` bounds):
   - `T1`: Outer cut-stone L-wall yard + pitched 4-pole canvas chisel shelter (`eave 1.58u, ridge 1.74u`)
     over `0.76u` waist-high banker carving bench.
   - `T2`: Recognizable timber Banker Mason's Shed (`eave 1.66u, ridge 2.20u`, `0.76u` banker bench,
     2-man stone-cutting frame saw, rear mason tool rack) + A-frame chain sheerlegs hoist.
   - `T3–T5`: Human-scale mason guildhalls (`doors 0.66..0.76 x 1.38..1.42u`, `eaves/lintels >= 1.64u`),
     stone forge chimneys with explicit `Chimney_Socket` (`+0.03u`), and ascending block-lifting
     A-frame/jib/gantry cranes (`T1 1.74u < T2 2.20u < T3 2.58u < T4 2.88u < T5 3.18u`).
"""

from __future__ import annotations

import math
import os
import random
import sys
import time
from typing import Sequence

import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

from bare_sand_kit import (
    DIRT_CENTER_A,
    add_canonical_wood_torch,
    add_smooth_warped_dirt_surface,
    clamp_pb_footprint,
    lerp_hex,
)
from buildings import (
    AWNING_BLUE,
    AWNING_CREAM,
    AWNING_RED,
    BRICK_PALETTE,
    CEDAR_PLANK,
    COBALT_ROOF,
    CREAM_PLASTER,
    CRIMSON_ROOF,
    DARK_OAK,
    GOLD_BRASS,
    HONEY_OAK,
    IRON_DARK,
    IVORY_PLASTER,
    LIMESTONE_PALETTE,
    PAVER_SAND,
    RIVERSTONE_PALETTE,
    SANDSTONE_WARM,
    SHUTTER_BLUE,
    SHUTTER_GREEN,
    SHUTTER_TEAL,
    STEEL_BRIGHT,
    TERRACOTTA_ROOF,
    WARM_OAK,
)
from canonical_goods import (
    CUT_STONE_TONES,
    LOAF_CRUST,
    LOAF_SLASH,
    LOAF_TOP,
    LUMBER_PLANKS,
    RAW_BOULDER_TONES,
    SPLIT_STONE_TONES,
    WOOD_BARK_TONES,
    WOOD_CUT_END,
    add_split_stone_block,
    add_universal_bread_loaf,
    add_universal_cut_stone_block,
    add_universal_lumber_bundle,
    add_universal_raw_boulder,
    add_universal_wheat_bale,
    add_universal_wood_log,
    add_yard_bread_display,
    add_yard_cut_ashlar,
    add_yard_lumber_stack,
    create_isolated_stock_builders,
    finalize_stock_builders,
)
from handcrafted_buildings import (
    BREAD_CRUST_A,
    BREAD_CRUST_B,
    BREAD_FLOUR,
    CANVAS_CREAM,
    CEDAR_SHINGLE_ROOF,
    COB_OVEN_MID,
    COB_OVEN_WARM,
    COPPER_SLATE_ROOF,
    LOG_BARK,
    LOG_CUT_END,
    RAWHIDE_CORD,
    STONE_DARK,
    STONE_LIGHT,
    STONE_MID,
    WATER_BLUE,
    _add_primitive_torch,
)
from kit import (
    AssetExportRecord,
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
    upsert_records_into_manifest,
)

# ===========================================================================
# Cohesive Storybook Palettes (ZERO Blotchy Green/Brown Camo Roofs!)
# ===========================================================================

VERDIGRIS_COPPER = "#4C8C7E"
SAWDUST_TAN = "#C8A068"
STONE_CHIP_GROUND = "#7A7B78"
THATCH_GOLDEN = ("#CF9C3E", "#D8A747", "#E1B352", "#E8BE5E", "#ECC568")
GOLD_TRIM = "#D4A342"
CANVAS_OAT = "#E4D1A5"
CANVAS_WARM_BUFF = "#DFCAA0"

OCHRE_COB_PALETTE = ("#D9A760", "#CE9A52", "#E2B572", "#C48E48")
WARM_BRICK_OVEN = ("#BD5A3E", "#CC6A4C", "#A84C33", "#D57657")
COOL_SLATE_ROOF = ("#556270", "#647280", "#485460", "#5D6B7A")
DARK_CEDAR_SHAKE = ("#78563A", "#684930", "#876243", "#5B402A")
WEATHERED_TERRACOTTA_ROOF = ("#A6573B", "#944B32", "#B56446", "#85422B")
# Preserved symbol names for cross-module imports — now 100% cohesive warm weathered cedar/russet (NO olive camo!)
MOSSY_CEDAR_SHAKE = WEATHERED_TERRACOTTA_ROOF
MOSSY_DARK_CEDAR_ROOF = WEATHERED_TERRACOTTA_ROOF
MOSSY_MASTER_SHAKE = ("#745339", "#64462F", "#835F42", "#583D29")
BLUE_GREY_MASON_SLATE = ("#53606D", "#62707E", "#46525E", "#5C6B79")
MOSS_TUFT_GREENS = ("#587A42", "#6A8E4D", "#4D6C39")

AWNING_BERRY = "#AE433A"
AWNING_CINNAMON = "#B85238"
AWNING_CREAM_WARM = "#F3E6C8"

WALNUT_BARNWOOD = ("#61422B", "#6F4C32", "#553924", "#7C5639")
HONEY_CEDAR_BATTEN = ("#AF7A46", "#BF8750", "#9E6C3C")

SAWDUST_BRIGHT = "#E8C66B"
SAWDUST_GOLD = "#D8B04F"
SAWDUST_DEEP = "#C2963C"
FRESH_PLANK_A = "#EFC97A"
FRESH_PLANK_B = "#E2B55E"
FRESH_PLANK_C = "#F3D38C"
STEEL_EDGE = "#DCE4EA"
STEEL_GULLET = "#8B969E"

MARBLE_WHITE = "#EAECE8"
MARBLE_BRIGHT = "#DFE4E0"
MARBLE_VEIN = "#CCD3D8"
STONE_DUST_PALE = "#CFD3CE"
STONE_DUST_LIGHT = "#DFE2DD"
MARBLE_PALETTE = (MARBLE_WHITE, MARBLE_BRIGHT, MARBLE_VEIN, STONE_LIGHT)

MILLED_BOARD_TONES = ("#CFA06B", "#C08E59", "#DBB07C", "#B4824E")
WOOD_CHIP_TAN = ("#B88B5B", "#A77A4C", "#C59A6B")
PIT_DARK_EARTH = "#4A3623"
PIT_PLANK_FLOOR = "#5C432B"
WORN_YARD_DIRT_INNER = "#A7895A"
WORN_YARD_DIRT_EDGE = "#8C784E"

_MUD_CLAY_A = "#C48A5A"
_MUD_CLAY_B = "#B5794B"
_DOUGH_PALE = "#EFE2C4"

_SMN_T1_YARD_DIRT = "#A78B5E"
_SMN_T1_EDGE_DIRT = "#827E4F"
_SMN_WALL_STONE_TONES = ("#B6BCC0", "#A6AEB4", "#C0C5C8", "#98A0A6")
_SMN_T1_DRESSED_A = _SMN_WALL_STONE_TONES[0]
_SMN_T1_DRESSED_B = _SMN_WALL_STONE_TONES[1]
_SMN_T1_DRESSED_C = _SMN_WALL_STONE_TONES[2]
_SMN_T1_DRESSED_D = _SMN_WALL_STONE_TONES[3]


# ===========================================================================
# Shared Architectural, Prop & Socket Helpers
# ===========================================================================


def _add_named_empty(name: str, loc: Sequence[float]) -> bpy.types.Object:
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_size = 0.16
    empty.location = Vector((round(float(loc[0]), 4), round(float(loc[1]), 4), round(float(loc[2]), 4)))
    empty.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.collection.objects.link(empty)
    return empty


def _clamp_all_verts_xy(pb: PartBuilder, limit_xy: float) -> None:
    """Strictly clamp every vertex in `pb` into `[-limit_xy, +limit_xy]` and `z >= -0.015`."""
    for v in pb.bm.verts:
        if v.co.x < -limit_xy:
            v.co.x = -limit_xy
        elif v.co.x > limit_xy:
            v.co.x = limit_xy
        if v.co.y < -limit_xy:
            v.co.y = -limit_xy
        elif v.co.y > limit_xy:
            v.co.y = limit_xy
        if v.co.z < -0.015:
            v.co.z = 0.0


def _add_pavers(pb: PartBuilder, stones: Sequence[tuple[float, float, float, float]]) -> None:
    pb.add_stepping_stones(stones, palette=PAVER_SAND)


def _add_cobble_apron(pb: PartBuilder, stones: Sequence[tuple[float, float, float, float]]) -> None:
    pb.add_stepping_stones(stones, mat_name="Mat_GroundNoOutline_Cobble", palette=LIMESTONE_PALETTE)


def _add_barrel(pb: PartBuilder, x: float, y: float, z0: float = 0.0, scale: float = 1.0) -> None:
    r = 0.155 * scale
    h = 0.35 * scale
    pb.add_frustum((x, y, z0 + h * 0.26), r * 0.88, r, h * 0.52, 8, "Mat_Prop_Wood", HONEY_OAK)
    pb.add_frustum((x, y, z0 + h * 0.75), r, r * 0.88, h * 0.50, 8, "Mat_Prop_Wood", CEDAR_PLANK)
    for hz in (z0 + h * 0.24, z0 + h * 0.74):
        pb.add_frustum((x, y, hz), r * 1.02, r * 1.02, 0.03 * scale, 8, "Mat_Prop_Iron", IRON_DARK)


def _add_crate(pb: PartBuilder, x: float, y: float, z0: float = 0.0, size: float = 0.34, yaw: float = 0.0) -> None:
    pb.add_box((x, y, z0 + size * 0.5), (size, size, size), "Mat_Prop_Wood", CEDAR_PLANK, rot_deg=(0, 0, yaw))
    pb.add_box((x, y, z0 + size * 0.5), (size * 1.05, size * 0.24, size * 1.04), "Mat_Prop_Wood", HONEY_OAK, rot_deg=(0, 0, yaw))


def _add_fast_log(
    pb: PartBuilder,
    p0: Sequence[float],
    p1: Sequence[float],
    radius: float,
    mat_name: str = "Mat_Prop_Log",
    bark_hex: str = LOG_BARK,
    end_hex: str = LOG_CUT_END,
    sides: int = 6,
    taper: float = 0.94,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-4:
        return
    mid = (v0 + v1) * 0.5
    z_axis = delta.normalized()
    ref = Vector((0.0, 1.0, 0.0)) if abs(z_axis.y) < 0.9 else Vector((1.0, 0.0, 0.0))
    x_axis = ref.cross(z_axis).normalized()
    y_axis = z_axis.cross(x_axis).normalized()
    xform = Matrix.Translation(mid) @ Matrix((x_axis, y_axis, z_axis)).transposed().to_4x4()

    hz = length * 0.5
    verts: list[tuple[float, float, float]] = []
    for rz, rad in ((-hz, radius), (hz, radius * taper)):
        for i in range(sides):
            ang = (2.0 * math.pi * i) / sides
            verts.append((math.cos(ang) * rad, math.sin(ang) * rad, rz))
    side_faces = [(i, (i + 1) % sides, sides + ((i + 1) % sides), sides + i) for i in range(sides)]
    pb.add_solid(verts, side_faces, mat_name, bark_hex, xform=xform, jitter=0.010)
    cap_bot = [tuple(Vector(verts[i]) * 0.999) for i in range(sides)]
    cap_top = [tuple(Vector(verts[sides + i]) * 0.999) for i in range(sides)]
    pb.add_solid(cap_bot, [tuple(reversed(range(sides)))], "Mat_Prop_LogEnd", end_hex, xform=xform)
    pb.add_solid(cap_top, [tuple(range(sides))], "Mat_Prop_LogEnd", end_hex, xform=xform)


def _add_cordwood(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0, along_x: bool = True) -> None:
    cols = (LOG_BARK, HONEY_OAK, WARM_OAK)
    idx = 0
    for rz, cnt in ((0.055, 3), (0.145, 2)):
        for i in range(cnt):
            off = (i - (cnt - 1) * 0.5) * 0.11
            if along_x:
                _add_fast_log(pb, (cx - 0.21, cy + off, z0 + rz), (cx + 0.21, cy + off, z0 + rz), 0.052, "Mat_Prop_Log", cols[idx % 3], LOG_CUT_END, sides=6)
            else:
                _add_fast_log(pb, (cx + off, cy - 0.21, z0 + rz), (cx + off, cy + 0.21, z0 + rz), 0.052, "Mat_Prop_Log", cols[idx % 3], LOG_CUT_END, sides=6)
            idx += 1


def _add_flour_sack(pb: PartBuilder, x: float, y: float, z0: float = 0.0, scale: float = 1.0, hex_col: str = BREAD_FLOUR) -> None:
    r = 0.12 * scale
    h = 0.23 * scale
    pb.add_frustum((x, y, z0 + h * 0.5), r, r * 0.78, h, 7, "Mat_Prop_Sack", hex_col, scale_xy=(1.08, 0.90))
    pb.add_frustum((x, y, z0 + h + 0.02 * scale), r * 0.55, r * 0.72, 0.04 * scale, 6, "Mat_Prop_Rope", RAWHIDE_CORD)


def _add_wooden_flour_tub(pb: PartBuilder, x: float, y: float, z0: float = 0.0, *, scale: float = 1.0) -> None:
    r = 0.135 * scale
    h = 0.195 * scale
    pb.add_frustum((x, y, z0 + h * 0.5), r * 0.88, r, h, 8, "Mat_Prop_Wood", WARM_OAK)
    pb.add_frustum((x, y, z0 + h * 0.62), r * 0.99, r * 1.01, 0.026 * scale, 8, "Mat_Prop_Iron", IRON_DARK)
    pb.add_smooth_ellipsoid(
        (x, y, z0 + h * 0.96),
        (r * 0.84, r * 0.84, 0.044 * scale),
        "Mat_Prop_Paper",
        BREAD_FLOUR,
        u_segs=7,
        v_segs=3,
        wobble=0.03,
    )


def _add_hearth_loaf(
    pb: PartBuilder,
    cx: float,
    cy: float,
    cz: float,
    *,
    scale: float = 0.78,
    yaw_deg: float = 18.0,
    color_hex: str = LOAF_TOP,
) -> None:
    s = scale
    pb.add_smooth_ellipsoid(
        (cx, cy, cz + 0.052 * s),
        (0.084 * s, 0.106 * s, 0.062 * s),
        "Mat_Prop_Wood",
        color_hex,
        u_segs=6,
        v_segs=3,
        rot_deg=(0.0, 0.0, yaw_deg),
        flatten_bottom=0.45,
    )
    pb.add_smooth_ellipsoid(
        (cx, cy, cz + 0.106 * s),
        (0.044 * s, 0.014 * s, 0.010 * s),
        "Mat_Prop_Wood",
        LOAF_SLASH,
        u_segs=5,
        v_segs=2,
        rot_deg=(0.0, 0.0, yaw_deg + 24.0),
    )


def _add_plinth_clean(pb: PartBuilder, x0: float, x1: float, y0: float, y1: float, z0: float, z1: float, palette: Sequence[str] = RIVERSTONE_PALETTE) -> None:
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d, h = x1 - x0, y1 - y0, z1 - z0
    pb.add_box((cx, cy, z0 + h * 0.5), (w, d, h), "Mat_Arch_Plinth", palette[1])
    pb.add_box((cx, cy, z0 + min(0.05, h * 0.45)), (w + 0.06, d + 0.06, min(0.10, h * 0.90)), "Mat_Arch_Plinth", palette[3])
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            px = (x1 if sx > 0 else x0) - sx * 0.10
            py = (y1 if sy > 0 else y0) - sy * 0.10
            pb.add_box((px, py, z0 + h * 0.5), (0.24, 0.24, max(0.06, h - 0.015)), "Mat_Arch_Plinth", palette[0])


def _add_lantern_clean(
    pb: PartBuilder,
    em: EmissiveBuilder,
    pos: Sequence[float],
    *,
    iron_hex: str = IRON_DARK,
    scale: float = 1.0,
) -> tuple[float, float, float]:
    """Wrought-iron or brass hanging lantern w/ `Emissive_Lantern` glass core (`bottom = z - 0.104*scale`)."""
    x, y, z = float(pos[0]), float(pos[1]), float(pos[2])
    s = scale
    mat = "Mat_Prop_Gold" if iron_hex == GOLD_BRASS else "Mat_Prop_Iron"
    pb.add_box((x, y + 0.08 * s, z + 0.13 * s), (0.032 * s, 0.16 * s, 0.032 * s), mat, iron_hex)
    pb.add_box((x, y, z + 0.10 * s), (0.14 * s, 0.14 * s, 0.035 * s), mat, iron_hex)
    pb.add_frustum((x, y, z + 0.145 * s), 0.085 * s, 0.020 * s, 0.065 * s, 4, mat, iron_hex, phase_rad=math.pi / 4.0)
    em.add_box((x, y, z), (0.105 * s, 0.105 * s, 0.145 * s), "Emissive_Lantern")
    pb.add_box((x, y, z - 0.088 * s), (0.13 * s, 0.13 * s, 0.032 * s), mat, iron_hex)
    return (round(x, 4), round(y, 4), round(z, 4))


def _add_framing_clean(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    x_posts: Sequence[float] = (),
    y_posts: Sequence[float] = (),
    timber_hex: str = WARM_OAK,
    add_braces: bool = True,
) -> None:
    post_t = 0.105
    proud = 0.040
    h = z1 - z0
    zc = 0.5 * (z0 + z1)
    for cx in (x0, x1):
        for cy in (y0, y1):
            sx = cx + (-0.012 if cx == x0 else 0.012)
            sy = cy + (-0.012 if cy == y0 else 0.012)
            pb.add_box((sx, sy, zc), (post_t, post_t, h + 0.02), "Mat_Arch_Timber", timber_hex)
    for bz in (z0 + 0.045, z1 - 0.045):
        for fy, sign in ((y0, -1.0), (y1, 1.0)):
            pb.add_box((0.5 * (x0 + x1), fy + sign * 0.018, bz), (x1 - x0 + 0.05, proud, 0.09), "Mat_Arch_Timber", timber_hex)
        for fx, sign in ((x0, -1.0), (x1, 1.0)):
            pb.add_box((fx + sign * 0.018, 0.5 * (y0 + y1), bz), (proud, y1 - y0 + 0.05, 0.09), "Mat_Arch_Timber", timber_hex)
    for xp in x_posts:
        for fy, sign in ((y0, -1.0), (y1, 1.0)):
            pb.add_box((xp, fy + sign * 0.018, zc), (0.08, proud, h), "Mat_Arch_Timber", timber_hex)
    for yp in y_posts:
        for fx, sign in ((x0, -1.0), (x1, 1.0)):
            pb.add_box((fx + sign * 0.018, yp, zc), (proud, 0.08, h), "Mat_Arch_Timber", timber_hex)
    if add_braces and h >= 0.85:
        bz0 = z1 - min(0.48, h * 0.36)
        for fy, sign in ((y0, -1.0), (y1, 1.0)):
            py = fy + sign * 0.018
            pb.add_beam_between((x0 + 0.04, py, bz0), (x0 + 0.36, py, z1 - 0.05), 0.056, "Mat_Arch_Timber", timber_hex, bevel=0.0)
            pb.add_beam_between((x1 - 0.04, py, bz0), (x1 - 0.36, py, z1 - 0.05), 0.056, "Mat_Arch_Timber", timber_hex, bevel=0.0)


def _add_door_clean(
    pb: PartBuilder,
    center_xy_z0: tuple[float, float, float],
    width: float,
    height: float,
    facing: str = "-Y",
    double_door: bool = False,
    frame_hex: str = DARK_OAK,
    plank_hex: str = HONEY_OAK,
) -> None:
    """True human-scale heavy timber door (`width >= 0.64u`, `height >= 1.36u`)."""
    cx, cy, z0 = center_xy_z0
    sign = -1.0 if facing == "-Y" else 1.0
    ft = 0.072
    pb.add_box((cx - width * 0.5, cy + sign * 0.025, z0 + height * 0.5), (ft, 0.09, height), "Mat_Arch_Timber", frame_hex)
    pb.add_box((cx + width * 0.5, cy + sign * 0.025, z0 + height * 0.5), (ft, 0.09, height), "Mat_Arch_Timber", frame_hex)
    pb.add_box((cx, cy + sign * 0.03, z0 + height + ft * 0.45), (width + ft * 1.4, 0.10, ft), "Mat_Arch_Timber", frame_hex)
    pb.add_box((cx, cy + sign * 0.01, z0 + height * 0.5), (width - ft * 0.6, 0.048, height - 0.02), "Mat_Arch_Timber", plank_hex)
    # Recessed vertical plank relief battens
    for px_off in (-width * 0.24, width * 0.24):
        pb.add_box((cx + px_off, cy + sign * 0.028, z0 + height * 0.5), (0.024, 0.020, height - 0.08), "Mat_Arch_Timber", WARM_OAK)
    if double_door:
        pb.add_box((cx, cy + sign * 0.03, z0 + height * 0.5), (0.042, 0.04, height - 0.02), "Mat_Arch_Timber", frame_hex)
    for hz in (z0 + height * 0.24, z0 + height * 0.76):
        pb.add_box((cx - width * 0.30, cy + sign * 0.036, hz), (width * 0.24, 0.022, 0.040), "Mat_Prop_Iron", IRON_DARK)
        if double_door:
            pb.add_box((cx + width * 0.30, cy + sign * 0.036, hz), (width * 0.24, 0.022, 0.040), "Mat_Prop_Iron", IRON_DARK)
    handle_x = cx + (0.07 if double_door else width * 0.26)
    pb.add_box((handle_x, cy + sign * 0.046, z0 + min(0.84, height * 0.56)), (0.046, 0.046, 0.046), "Mat_Prop_Gold", GOLD_BRASS)


def _add_arched_lintel(
    pb: PartBuilder,
    cx: float,
    y_face: float,
    z_spring: float,
    span_w: float,
    *,
    n_voussoirs: int = 5,
    stone_hex: str = STONE_LIGHT,
    accent_keystone: str | None = None,
) -> None:
    arch_r = span_w * 0.5 + 0.05
    for i in range(n_voussoirs):
        ang = math.pi * (i + 0.5) / n_voussoirs
        vx = cx + math.cos(ang) * arch_r
        vz = z_spring + math.sin(ang) * arch_r * 0.60
        is_key = i == n_voussoirs // 2
        rot_y = math.degrees(ang - math.pi * 0.5)
        col = accent_keystone if (is_key and accent_keystone) else (stone_hex if is_key else LIMESTONE_PALETTE[i % len(LIMESTONE_PALETTE)])
        mat = "Mat_Prop_Gold" if (is_key and accent_keystone == GOLD_BRASS) else "Mat_Arch_Stone"
        pb.add_box(
            (vx, y_face - (0.050 if is_key else 0.036), vz),
            (0.12 if is_key else 0.10, 0.11 if is_key else 0.09, 0.16 if is_key else 0.11),
            mat,
            col,
            rot_deg=(0.0, rot_y, 0.0),
        )


def _add_arched_storefront_window(
    pb: PartBuilder,
    em: EmissiveBuilder,
    cx: float,
    y_face: float,
    z_base: float,
    width: float = 0.52,
    height: float = 0.56,
    *,
    frame_hex: str = DARK_OAK,
    mullion_hex: str = GOLD_BRASS,
) -> tuple[float, float, float]:
    hw = width * 0.5
    rect_h = height * 0.66
    pb.add_box((cx, y_face - 0.042, z_base), (width + 0.16, 0.12, 0.070), "Mat_Arch_Stone", STONE_LIGHT)
    for sx in (-1.0, 1.0):
        pb.add_box((cx + sx * (hw + 0.038), y_face - 0.030, z_base + rect_h * 0.5), (0.080, 0.090, rect_h), "Mat_Arch_Stone", STONE_LIGHT)
    em.add_box((cx, y_face - 0.018, z_base + rect_h * 0.52), (width - 0.04, 0.036, rect_h - 0.02), "Emissive_Window")
    em.add_tapered_prism((cx, y_face - 0.018, z_base + rect_h + 0.075), width * 0.44, width * 0.24, 0.16, 6, "Emissive_Window")
    m_mat = "Mat_Prop_Gold" if mullion_hex == GOLD_BRASS else "Mat_Arch_Timber"
    pb.add_box((cx, y_face - 0.040, z_base + rect_h), (width + 0.04, 0.04, 0.040), "Mat_Arch_Timber", frame_hex)
    for mx in (-width * 0.18, width * 0.18):
        pb.add_box((cx + mx, y_face - 0.038, z_base + rect_h * 0.5), (0.024, 0.026, rect_h), m_mat, mullion_hex)
    pb.add_box((cx, y_face - 0.038, z_base + rect_h * 0.5), (width - 0.04, 0.026, 0.024), m_mat, mullion_hex)
    _add_arched_lintel(pb, cx, y_face, z_base + rect_h, width, n_voussoirs=5, stone_hex=STONE_LIGHT)
    return (round(cx, 4), round(y_face - 0.15, 4), round(z_base + height * 0.45, 4))


def _add_window_clean(
    pb: PartBuilder,
    em: EmissiveBuilder,
    center: Sequence[float],
    width: float,
    height: float,
    *,
    facing: str = "-Y",
    frame_hex: str = WARM_OAK,
    shutter_hex: str | None = None,
    flowerbox: bool = False,
) -> tuple[float, float, float]:
    cx, cy, cz = float(center[0]), float(center[1]), float(center[2])
    facing_map = {
        "-Y": (Vector((0.0, -1.0, 0.0)), Vector((1.0, 0.0, 0.0)), 0.0),
        "+Y": (Vector((0.0, 1.0, 0.0)), Vector((-1.0, 0.0, 0.0)), 180.0),
        "+X": (Vector((1.0, 0.0, 0.0)), Vector((0.0, 1.0, 0.0)), 90.0),
        "-X": (Vector((-1.0, 0.0, 0.0)), Vector((0.0, -1.0, 0.0)), -90.0),
    }
    n_dir, u_dir, yaw_deg = facing_map[facing]
    up = Vector((0.0, 0.0, 1.0))
    base = Vector((cx, cy, cz))

    def pl(lx: float, ly_out: float, lz: float, sx: float, sy: float, sz: float, mat: str, col: str) -> None:
        pb.add_box(base + u_dir * lx + n_dir * ly_out + up * lz, (sx, sy, sz), mat, col, rot_deg=(0.0, 0.0, yaw_deg))

    ft = 0.055
    hw, hh = width * 0.5, height * 0.5
    em.add_box(base + n_dir * 0.022, (width - ft * 0.6, 0.034, height - ft * 0.6), "Emissive_Window", rot_deg=(0.0, 0.0, yaw_deg))
    pl(-hw, 0.030, 0.0, ft, 0.070, height + ft, "Mat_Arch_Timber", frame_hex)
    pl(hw, 0.030, 0.0, ft, 0.070, height + ft, "Mat_Arch_Timber", frame_hex)
    pl(0.0, 0.030, hh, width + ft, 0.075, ft, "Mat_Arch_Timber", frame_hex)
    pl(0.0, 0.036, -hh - 0.015, width + ft * 1.6, 0.09, ft, "Mat_Arch_Plinth", STONE_LIGHT)
    pl(0.0, 0.042, 0.0, 0.022, 0.02, height - ft, "Mat_Arch_Timber", frame_hex)
    pl(0.0, 0.042, 0.0, width - ft, 0.02, 0.022, "Mat_Arch_Timber", frame_hex)

    if shutter_hex:
        sw = width * 0.36
        pl(-hw - sw * 0.5 - 0.028, 0.032, 0.0, sw, 0.038, height, "Mat_Arch_Timber", shutter_hex)
        pl(hw + sw * 0.5 + 0.028, 0.032, 0.0, sw, 0.038, height, "Mat_Arch_Timber", shutter_hex)

    if flowerbox:
        pl(0.0, 0.078, -hh - 0.088, width + 0.10, 0.11, 0.11, "Mat_Arch_Timber", "#8A5937")
        bloom_cols = ("#E35244", "#F2C849", "#F2EAD8")
        for bi in range(3):
            u = (-0.28 + 0.28 * bi) * width
            fp = base + u_dir * u + n_dir * 0.082 + up * (-hh - 0.01)
            pb.add_box(fp, (0.11, 0.09, 0.075), "Mat_Foliage_Box", "#4A9942", rot_deg=(0.0, 0.0, yaw_deg + bi * 14.0))
            pb.add_box(fp + up * 0.045, (0.048, 0.048, 0.042), "Mat_Prop_Flower", bloom_cols[bi])

    sock = base + n_dir * 0.14
    return (round(sock.x, 4), round(sock.y, 4), round(sock.z, 4))


def _add_moss_tufts(pb: PartBuilder, spots: Sequence[tuple[float, float, float, float]]) -> None:
    """Subtle eave moss accents `(x, y, z, scale)`."""
    for idx, (mx, my, mz, sc) in enumerate(spots):
        pb.add_smooth_ellipsoid(
            (mx, my, mz),
            (0.085 * sc, 0.068 * sc, 0.036 * sc),
            "Mat_Foliage_Bush",
            MOSS_TUFT_GREENS[idx % len(MOSS_TUFT_GREENS)],
            u_segs=4,
            v_segs=3,
            wobble=0.08,
            flatten_bottom=0.55,
        )


def _add_gable_roof_clean(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_peak: float,
    shingle_palette: Sequence[str],
    timber_hex: str = DARK_OAK,
    overhang: float = 0.16,
    shingle_w: float = 0.48,
    n_courses: int = 3,
) -> None:
    """Staggered 3D shingle gable roof (`X`-ridge) with bargeboards and ridge cap tiles."""
    rx0 = x0 - overhang
    rx1 = x1 + overhang
    ey0 = y0 - overhang
    ey1 = y1 + overhang
    ym = 0.5 * (y0 + y1)

    for sign, eave_y in ((-1.0, ey0), (1.0, ey1)):
        ep0 = Vector((rx0 if sign < 0 else rx1, eave_y, z_eave))
        ep1 = Vector((rx1 if sign < 0 else rx0, eave_y, z_eave))
        rp0 = Vector((rx0 if sign < 0 else rx1, ym, z_peak))
        rp1 = Vector((rx1 if sign < 0 else rx0, ym, z_peak))

        u_dir = (ep1 - ep0).normalized()
        v_vec = rp0 - ep0
        slope_len = v_vec.length
        v_dir = v_vec.normalized()
        n_dir = u_dir.cross(v_dir).normalized()
        if n_dir.z < 0.0:
            n_dir = -n_dir

        dn = -n_dir * 0.05
        d0, d1, d2, d3 = ep0 + u_dir * 0.03, ep1 - u_dir * 0.03, rp1 - u_dir * 0.03, rp0 + u_dir * 0.03
        pb.add_solid(
            [tuple(d0 + dn), tuple(d1 + dn), tuple(d2 + dn), tuple(d3 + dn), tuple(d0), tuple(d1), tuple(d2), tuple(d3)],
            [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
            "Mat_Arch_Timber",
            "#6E472B",
        )

        actual_step = slope_len / n_courses
        shingle_len = actual_step * 1.15
        for c in range(n_courses):
            t_start = c / n_courses
            row_origin = ep0.lerp(rp0, t_start)
            row_end = ep1.lerp(rp1, t_start)
            row_span = (row_end - row_origin).length
            row_dir = (row_end - row_origin).normalized()
            kick_deg = 5.5 if c == 0 else (2.2 if c == 1 else 0.0)
            s_v = (Matrix.Rotation(math.radians(-(3.2 + kick_deg)), 3, row_dir) @ v_dir).normalized()
            s_n = row_dir.cross(s_v).normalized()
            if s_n.z < 0.0:
                s_n = -s_n

            stagger = (shingle_w * 0.5) if (c % 2 == 1) else 0.0
            cursor = 0.0
            s_idx = 0
            while cursor < row_span - 0.04:
                target_w = (shingle_w * 0.55 + stagger) if s_idx == 0 else shingle_w
                if cursor + target_w > row_span - 0.10:
                    target_w = row_span - cursor
                w_eff = max(0.08, target_w - 0.012)
                u_mid = cursor + target_w * 0.5
                len_eff = min(shingle_len, slope_len - c * actual_step + 0.03)
                base_c = row_origin + row_dir * u_mid + n_dir * (0.008 + (0.010 if c == 0 else 0.0))
                sv = s_n.cross(row_dir).normalized()
                if sv.dot(v_dir) < 0.0:
                    sv = -sv
                rot_m = Matrix((row_dir, sv, s_n)).transposed().to_4x4()
                xform = Matrix.Translation(base_c + sv * (len_eff * 0.46) + s_n * 0.020) @ rot_m
                hx, hy, hz = w_eff * 0.5, len_eff * 0.5, 0.020
                pb.add_solid(
                    [(-hx, -hy, -hz * 0.6), (hx, -hy, -hz * 0.6), (hx, hy, -hz), (-hx, hy, -hz),
                     (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz * 0.45), (-hx, hy, hz * 0.45)],
                    [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
                    "Mat_Arch_Roof",
                    shingle_palette[(c * 5 + s_idx * 2) % len(shingle_palette)],
                    xform=xform,
                    jitter=0.010,
                )
                cursor += target_w
                s_idx += 1

    for gx in (rx0 + 0.042, rx1 - 0.042):
        pb.add_beam_between((gx, ey0 - 0.015, z_eave - 0.02), (gx, ym, z_peak + 0.04), 0.08, 0.10, "Mat_Arch_Timber", timber_hex, bevel=0.0)
        pb.add_beam_between((gx, ey1 + 0.015, z_eave - 0.02), (gx, ym, z_peak + 0.04), 0.08, 0.10, "Mat_Arch_Timber", timber_hex, bevel=0.0)

    span = rx1 - rx0
    n_caps = max(3, round(span / 0.52))
    cw = span / n_caps
    ridge_hex = shingle_palette[min(2, len(shingle_palette) - 1)]
    for i in range(n_caps):
        pb.add_box((rx0 + (i + 0.5) * cw, ym, z_peak + 0.040), (cw - 0.012, 0.14, 0.075), "Mat_Arch_Roof", ridge_hex)


def _add_gable_roof_y(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_peak: float,
    shingle_palette: Sequence[str],
    *,
    timber_hex: str = DARK_OAK,
    overhang: float = 0.16,
    shingle_w: float = 0.56,
    n_courses: int = 3,
) -> None:
    """Staggered 3D shingle gable roof with ridge along `Y`."""
    ry0 = y0 - overhang
    ry1 = y1 + overhang
    ex0 = x0 - overhang
    ex1 = x1 + overhang
    xm = 0.5 * (x0 + x1)

    for sign, eave_x in ((-1.0, ex0), (1.0, ex1)):
        ep0 = Vector((eave_x, ry0 if sign < 0 else ry1, z_eave))
        ep1 = Vector((eave_x, ry1 if sign < 0 else ry0, z_eave))
        rp0 = Vector((xm, ry0 if sign < 0 else ry1, z_peak))
        rp1 = Vector((xm, ry1 if sign < 0 else ry0, z_peak))

        u_dir = (ep1 - ep0).normalized()
        v_vec = rp0 - ep0
        slope_len = v_vec.length
        v_dir = v_vec.normalized()
        n_dir = u_dir.cross(v_dir).normalized()
        if n_dir.z < 0.0:
            n_dir = -n_dir

        dn = -n_dir * 0.052
        d0, d1, d2, d3 = ep0 + u_dir * 0.03, ep1 - u_dir * 0.03, rp1 - u_dir * 0.03, rp0 + u_dir * 0.03
        pb.add_solid(
            [tuple(d0 + dn), tuple(d1 + dn), tuple(d2 + dn), tuple(d3 + dn), tuple(d0), tuple(d1), tuple(d2), tuple(d3)],
            [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
            "Mat_Arch_Timber",
            "#6E472B",
        )

        actual_step = slope_len / n_courses
        shingle_len = actual_step * 1.15
        for c in range(n_courses):
            t_start = c / n_courses
            row_origin = ep0.lerp(rp0, t_start)
            row_end = ep1.lerp(rp1, t_start)
            row_span = (row_end - row_origin).length
            row_dir = (row_end - row_origin).normalized()
            kick_deg = 5.0 if c == 0 else (2.0 if c == 1 else 0.0)
            s_v = (Matrix.Rotation(math.radians(-(3.2 + kick_deg)), 3, row_dir) @ v_dir).normalized()
            s_n = row_dir.cross(s_v).normalized()
            if s_n.z < 0.0:
                s_n = -s_n

            stagger = (shingle_w * 0.45) if (c % 2 == 1) else 0.0
            cursor = 0.0
            s_idx = 0
            while cursor < row_span - 0.04:
                target_w = (shingle_w * 0.55 + stagger) if s_idx == 0 else shingle_w
                if cursor + target_w > row_span - 0.12:
                    target_w = row_span - cursor
                w_eff = max(0.10, target_w - 0.014)
                u_mid = cursor + target_w * 0.5
                len_eff = min(shingle_len, slope_len - c * actual_step + 0.03)
                base_c = row_origin + row_dir * u_mid + n_dir * (0.008 + (0.010 if c == 0 else 0.0))
                sv = s_n.cross(row_dir).normalized()
                if sv.dot(v_dir) < 0.0:
                    sv = -sv
                rot_m = Matrix((row_dir, sv, s_n)).transposed().to_4x4()
                xform = Matrix.Translation(base_c + sv * (len_eff * 0.46) + s_n * 0.020) @ rot_m
                hx, hy, hz = w_eff * 0.5, len_eff * 0.5, 0.020
                pb.add_solid(
                    [(-hx, -hy, -hz * 0.6), (hx, -hy, -hz * 0.6), (hx, hy, -hz), (-hx, hy, -hz),
                     (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz * 0.45), (-hx, hy, hz * 0.45)],
                    [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
                    "Mat_Arch_Roof",
                    shingle_palette[(c * 5 + s_idx * 2) % len(shingle_palette)],
                    xform=xform,
                    jitter=0.010,
                )
                cursor += target_w
                s_idx += 1

    for gy in (ry0 + 0.042, ry1 - 0.042):
        pb.add_beam_between((ex0 - 0.015, gy, z_eave - 0.02), (xm, gy, z_peak + 0.04), 0.08, 0.10, "Mat_Arch_Timber", timber_hex, bevel=0.0)
        pb.add_beam_between((ex1 + 0.015, gy, z_eave - 0.02), (xm, gy, z_peak + 0.04), 0.08, 0.10, "Mat_Arch_Timber", timber_hex, bevel=0.0)

    span = ry1 - ry0
    n_caps = max(3, round(span / 0.56))
    cw = span / n_caps
    ridge_hex = shingle_palette[min(2, len(shingle_palette) - 1)]
    for i in range(n_caps):
        pb.add_box((xm, ry0 + (i + 0.5) * cw, z_peak + 0.040), (0.14, cw - 0.012, 0.075), "Mat_Arch_Roof", ridge_hex)


def _add_leanto_shingle_slope(
    pb: PartBuilder,
    eave_p0: Sequence[float],
    eave_p1: Sequence[float],
    high_p0: Sequence[float],
    high_p1: Sequence[float],
    shingle_palette: Sequence[str],
    *,
    timber_hex: str = DARK_OAK,
    n_courses: int = 3,
    shingle_w: float = 0.46,
) -> None:
    """3D staggered shingle single-pitch lean-to roof slope with solid timber sub-deck & bargeboards."""
    ep0, ep1 = Vector(eave_p0), Vector(eave_p1)
    rp0, rp1 = Vector(high_p0), Vector(high_p1)
    u_dir = (ep1 - ep0).normalized()
    v_vec = rp0 - ep0
    slope_len = v_vec.length
    v_dir = v_vec.normalized()
    n_dir = u_dir.cross(v_dir).normalized()
    if n_dir.z < 0.0:
        n_dir = -n_dir

    dn = -n_dir * 0.048
    d0, d1, d2, d3 = ep0 + u_dir * 0.025, ep1 - u_dir * 0.025, rp1 - u_dir * 0.025, rp0 + u_dir * 0.025
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    pb.add_solid(
        [tuple(d0 + dn), tuple(d1 + dn), tuple(d2 + dn), tuple(d3 + dn), tuple(d0), tuple(d1), tuple(d2), tuple(d3)],
        faces,
        "Mat_Arch_Timber",
        timber_hex,
    )

    actual_step = slope_len / n_courses
    shingle_len = actual_step * 1.16
    for c in range(n_courses):
        t_start = c / n_courses
        row_origin = ep0.lerp(rp0, t_start)
        row_end = ep1.lerp(rp1, t_start)
        row_span = (row_end - row_origin).length
        row_dir = (row_end - row_origin).normalized()
        kick_deg = 5.0 if c == 0 else (2.0 if c == 1 else 0.0)
        s_v = (Matrix.Rotation(math.radians(-(3.2 + kick_deg)), 3, row_dir) @ v_dir).normalized()
        s_n = row_dir.cross(s_v).normalized()
        if s_n.z < 0.0:
            s_n = -s_n
        stagger = (shingle_w * 0.48) if (c % 2 == 1) else 0.0
        cursor = 0.0
        s_idx = 0
        while cursor < row_span - 0.04:
            target_w = (shingle_w * 0.55 + stagger) if s_idx == 0 else shingle_w
            if cursor + target_w > row_span - 0.10:
                target_w = row_span - cursor
            w_eff = max(0.08, target_w - 0.012)
            u_mid = cursor + target_w * 0.5
            len_eff = min(shingle_len, slope_len - c * actual_step + 0.03)
            base_c = row_origin + row_dir * u_mid + n_dir * (0.008 + (0.010 if c == 0 else 0.0))
            sv = s_n.cross(row_dir).normalized()
            if sv.dot(v_dir) < 0.0:
                sv = -sv
            rot_m = Matrix((row_dir, sv, s_n)).transposed().to_4x4()
            xform = Matrix.Translation(base_c + sv * (len_eff * 0.46) + s_n * 0.020) @ rot_m
            hx, hy, hz = w_eff * 0.5, len_eff * 0.5, 0.020
            pb.add_solid(
                [(-hx, -hy, -hz * 0.6), (hx, -hy, -hz * 0.6), (hx, hy, -hz), (-hx, hy, -hz),
                 (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz * 0.45), (-hx, hy, hz * 0.45)],
                faces,
                "Mat_Arch_Roof",
                shingle_palette[(c * 5 + s_idx * 3) % len(shingle_palette)],
                xform=xform,
                jitter=0.010,
            )
            cursor += target_w
            s_idx += 1

    pb.add_beam_between(tuple(ep0), tuple(rp0), 0.072, 0.088, "Mat_Arch_Timber", timber_hex, bevel=0.0)
    pb.add_beam_between(tuple(ep1), tuple(rp1), 0.072, 0.088, "Mat_Arch_Timber", timber_hex, bevel=0.0)
    pb.add_beam_between(tuple(rp0 + n_dir * 0.02), tuple(rp1 + n_dir * 0.02), 0.075, 0.075, "Mat_Arch_Timber", timber_hex, bevel=0.0)


def _add_hipped_slate_roof(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_ridge: float,
    slate_palette: Sequence[str] = COOL_SLATE_ROOF,
    *,
    overhang: float = 0.14,
    timber_hex: str = DARK_OAK,
    n_courses: int = 3,
    shingle_w: float = 0.44,
    stone_finials: bool = False,
) -> None:
    """4-slope 3D staggered hipped roof."""
    rx0, rx1 = x0 - overhang, x1 + overhang
    ry0, ry1 = y0 - overhang, y1 + overhang
    cx, cy = 0.5 * (rx0 + rx1), 0.5 * (ry0 + ry1)
    wx, wy = rx1 - rx0, ry1 - ry0

    if wy >= wx:
        ridge_half = max(0.14, (wy - wx) * 0.5 + 0.10)
        r_a = Vector((cx, cy - ridge_half, z_ridge))
        r_b = Vector((cx, cy + ridge_half, z_ridge))
        c00 = Vector((rx0, ry0, z_eave))
        c10 = Vector((rx1, ry0, z_eave))
        c11 = Vector((rx1, ry1, z_eave))
        c01 = Vector((rx0, ry1, z_eave))
        slopes = [
            (c00, c10, r_a, r_a),
            (c11, c01, r_b, r_b),
            (c01, c00, r_b, r_a),
            (c10, c11, r_a, r_b),
        ]
    else:
        ridge_half = max(0.14, (wx - wy) * 0.5 + 0.10)
        r_a = Vector((cx - ridge_half, cy, z_ridge))
        r_b = Vector((cx + ridge_half, cy, z_ridge))
        c00 = Vector((rx0, ry0, z_eave))
        c10 = Vector((rx1, ry0, z_eave))
        c11 = Vector((rx1, ry1, z_eave))
        c01 = Vector((rx0, ry1, z_eave))
        slopes = [
            (c00, c10, r_a, r_b),
            (c11, c01, r_b, r_a),
            (c01, c00, r_a, r_a),
            (c10, c11, r_b, r_b),
        ]

    pb.add_box((cx, cy, z_eave - 0.026), (wx - 0.04, wy - 0.04, 0.052), "Mat_Arch_Timber", timber_hex)
    in_c00 = c00.lerp(Vector((cx, cy, z_eave)), 0.04)
    in_c10 = c10.lerp(Vector((cx, cy, z_eave)), 0.04)
    in_c11 = c11.lerp(Vector((cx, cy, z_eave)), 0.04)
    in_c01 = c01.lerp(Vector((cx, cy, z_eave)), 0.04)
    in_ra = r_a - Vector((0.0, 0.0, 0.03))
    in_rb = r_b - Vector((0.0, 0.0, 0.03))
    core_faces = (
        [(0, 3, 2, 1), (0, 1, 4), (2, 3, 5), (3, 0, 4, 5), (1, 2, 5, 4)]
        if wy >= wx
        else [(0, 3, 2, 1), (0, 1, 5, 4), (2, 3, 4, 5), (3, 0, 4), (1, 2, 5)]
    )
    pb.add_solid(
        [tuple(in_c00), tuple(in_c10), tuple(in_c11), tuple(in_c01), tuple(in_ra), tuple(in_rb)],
        core_faces,
        "Mat_Arch_Timber",
        timber_hex,
        recalc_manifold=True,
    )

    faces_box = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    for ep0, ep1, tp0, tp1 in slopes:
        e_vec = ep1 - ep0
        if e_vec.length < 0.08:
            continue
        u_dir = e_vec.normalized()
        mid_e = (ep0 + ep1) * 0.5
        mid_t = (tp0 + tp1) * 0.5
        v_vec = mid_t - mid_e
        slope_len = v_vec.length
        v_dir = v_vec.normalized()
        n_dir = u_dir.cross(v_dir).normalized()
        if n_dir.z < 0.0:
            n_dir = -n_dir

        for c in range(n_courses):
            t0 = c / n_courses
            t1 = min(1.0, (c + 1.14) / n_courses)
            tm = 0.5 * (t0 + t1)
            row_a = ep0.lerp(tp0, tm)
            row_b = ep1.lerp(tp1, tm)
            row_span = (row_b - row_a).length
            if row_span < 0.14:
                continue
            row_dir = (row_b - row_a).normalized()
            kick_deg = 4.8 if c == 0 else (1.8 if c == 1 else 0.0)
            s_v = (Matrix.Rotation(math.radians(-(3.0 + kick_deg)), 3, row_dir) @ v_dir).normalized()
            s_n = row_dir.cross(s_v).normalized()
            if s_n.z < 0.0:
                s_n = -s_n
            sv = s_n.cross(row_dir).normalized()
            if sv.dot(v_dir) < 0.0:
                sv = -sv

            n_tiles = max(1, int(round(row_span / shingle_w)))
            tw = row_span / n_tiles
            len_eff = (t1 - t0) * slope_len
            for si in range(n_tiles):
                u_off = (si + 0.5) * tw
                center_pt = row_a + row_dir * u_off + s_n * (0.020 + c * 0.008)
                rot_m = Matrix((row_dir, sv, s_n)).transposed().to_4x4()
                xform = Matrix.Translation(center_pt) @ rot_m
                hx = max(0.05, tw * 0.48)
                hy = max(0.06, len_eff * 0.52)
                hz = 0.020
                pb.add_solid(
                    [(-hx, -hy, -hz * 0.6), (hx, -hy, -hz * 0.6), (hx * 0.90, hy, -hz), (-hx * 0.90, hy, -hz),
                     (-hx, -hy, hz), (hx, -hy, hz), (hx * 0.90, hy, hz * 0.5), (-hx * 0.90, hy, hz * 0.5)],
                    faces_box,
                    "Mat_Arch_Roof",
                    slate_palette[(c * 5 + si * 2) % len(slate_palette)],
                    xform=xform,
                    jitter=0.010,
                )

    hip_pairs = (
        [(c00, r_a), (c10, r_a), (c11, r_b), (c01, r_b)]
        if wy >= wx
        else [(c00, r_a), (c01, r_a), (c10, r_b), (c11, r_b)]
    )
    hip_col = slate_palette[min(2, len(slate_palette) - 1)]
    for hc, hr in hip_pairs:
        pb.add_beam_between((hc.x, hc.y, hc.z + 0.02), (hr.x, hr.y, hr.z + 0.03), 0.070, 0.060, "Mat_Arch_Roof", hip_col, bevel=0.0)
    pb.add_beam_between((r_a.x, r_a.y, r_a.z + 0.035), (r_b.x, r_b.y, r_b.z + 0.035), 0.10, 0.080, "Mat_Arch_Roof", slate_palette[1], bevel=0.0)
    if stone_finials:
        for rp in (r_a, r_b):
            pb.add_frustum((rp.x, rp.y, rp.z + 0.10), 0.052, 0.020, 0.12, 6, "Mat_Arch_Stone", STONE_LIGHT)


def _add_awning_clean(
    pb: PartBuilder,
    center_xy: tuple[float, float],
    width: float,
    depth: float,
    z_top: float,
    drop: float,
    *,
    stripe_a: str = AWNING_BLUE,
    stripe_b: str = AWNING_CREAM,
    timber_hex: str = DARK_OAK,
    stripes: int = 4,
) -> None:
    """Striped market awning facing `-Y` w/ front valance (`bottom = z_top - drop - 0.095`)."""
    cx, y_wall = center_xy
    slope_len = math.hypot(depth, drop)
    ang_deg = math.degrees(math.atan2(drop, depth))
    sw = width / stripes
    for i in range(stripes):
        sx = cx - width * 0.5 + (i + 0.5) * sw
        col = stripe_a if i % 2 == 0 else stripe_b
        pb.add_box((sx, y_wall - depth * 0.5, z_top - drop * 0.5), (sw - 0.008, slope_len, 0.042), "Mat_Arch_Awning", col, rot_deg=(ang_deg, 0.0, 0.0))
        pb.add_box((sx, y_wall - depth, z_top - drop - 0.045), (sw - 0.010, 0.030, 0.090), "Mat_Arch_Awning", col)
    for sgn in (-1.0, 1.0):
        bx = cx + sgn * (width * 0.46)
        pb.add_beam_between((bx, y_wall, z_top - drop - 0.10), (bx, y_wall - depth + 0.04, z_top - drop), 0.036, 0.036, "Mat_Arch_Timber", timber_hex, bevel=0.0)


def _add_pioneer_canvas_tarp(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    *,
    z_eave: float = 1.66,
    z_ridge: float = 1.96,
    ridge_axis: str = "Y",
    canvas_a: str = CANVAS_OAT,
    canvas_b: str = CANVAS_CREAM,
    valance_h: float = 0.08,
) -> None:
    """
    Pitched 4-pole pioneer canvas tarp canopy with high human-scale headroom:
    `valance_bottom = z_eave - valance_h >= 1.56u` above ground!
    """
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d = x1 - x0, y1 - y0
    for px in (x0 + 0.05, x1 - 0.05):
        for py in (y0 + 0.05, y1 - 0.05):
            pb.add_box((px, py, 0.05), (0.15, 0.15, 0.10), "Mat_Arch_Stone", RIVERSTONE_PALETTE[1])
            pb.add_beam_between((px, py, 0.08), (px, py, z_eave), 0.078, 0.078, "Mat_Arch_Timber", LOG_BARK, bevel=0.0)
    # Perimeter pole headers
    pb.add_beam_between((x0, y0 + 0.05, z_eave - 0.02), (x1, y0 + 0.05, z_eave - 0.02), 0.068, 0.068, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    pb.add_beam_between((x0, y1 - 0.05, z_eave - 0.02), (x1, y1 - 0.05, z_eave - 0.02), 0.068, 0.068, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    pb.add_beam_between((x0 + 0.05, y0, z_eave - 0.02), (x0 + 0.05, y1, z_eave - 0.02), 0.068, 0.068, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    pb.add_beam_between((x1 - 0.05, y0, z_eave - 0.02), (x1 - 0.05, y1, z_eave - 0.02), 0.068, 0.068, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)

    if ridge_axis.upper() == "Y":
        pb.add_beam_between((cx, y0 - 0.03, z_ridge - 0.03), (cx, y1 + 0.03, z_ridge - 0.03), 0.070, 0.070, "Mat_Arch_Timber", WARM_OAK, bevel=0.0)
        for py_g in (y0 + 0.05, y1 - 0.05):
            pb.add_beam_between((cx, py_g, z_eave), (cx, py_g, z_ridge - 0.02), 0.060, 0.060, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        half_w = w * 0.5 + 0.06
        slope_l = math.hypot(half_w, z_ridge - z_eave)
        ang = math.degrees(math.atan2(z_ridge - z_eave, half_w))
        n_panels = 4
        pw = (d + 0.08) / n_panels
        for sgn in (-1.0, 1.0):
            for pi in range(n_panels):
                py_p = y0 - 0.04 + (pi + 0.5) * pw
                col = canvas_a if pi % 2 == 0 else canvas_b
                pb.add_box(
                    (cx + sgn * half_w * 0.5, py_p, 0.5 * (z_eave + z_ridge) + 0.015),
                    (slope_l, pw - 0.008, 0.034),
                    "Mat_Arch_Awning",
                    col,
                    rot_deg=(0.0, sgn * ang, 0.0),
                )
                pb.add_box(
                    (cx + sgn * half_w, py_p, z_eave - valance_h * 0.5),
                    (0.026, pw * 0.88, valance_h),
                    "Mat_Arch_Awning",
                    col,
                )
    else:
        pb.add_beam_between((x0 - 0.03, cy, z_ridge - 0.03), (x1 + 0.03, cy, z_ridge - 0.03), 0.070, 0.070, "Mat_Arch_Timber", WARM_OAK, bevel=0.0)
        for px_g in (x0 + 0.05, x1 - 0.05):
            pb.add_beam_between((px_g, cy, z_eave), (px_g, cy, z_ridge - 0.02), 0.060, 0.060, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        half_d = d * 0.5 + 0.06
        slope_l = math.hypot(half_d, z_ridge - z_eave)
        ang = math.degrees(math.atan2(z_ridge - z_eave, half_d))
        n_panels = 5
        pw = (w + 0.08) / n_panels
        for sgn in (-1.0, 1.0):
            for pi in range(n_panels):
                px_p = x0 - 0.04 + (pi + 0.5) * pw
                col = canvas_a if pi % 2 == 0 else canvas_b
                pb.add_box(
                    (px_p, cy + sgn * half_d * 0.5, 0.5 * (z_eave + z_ridge) + 0.015),
                    (pw - 0.008, slope_l, 0.034),
                    "Mat_Arch_Awning",
                    col,
                    rot_deg=(-sgn * ang, 0.0, 0.0),
                )
                pb.add_box(
                    (px_p, cy + sgn * half_d, z_eave - valance_h * 0.5),
                    (pw * 0.88, 0.026, valance_h),
                    "Mat_Arch_Awning",
                    col,
                )


def _add_cooling_counter(
    pb: PartBuilder,
    cx: float,
    cy: float,
    width: float,
    depth: float,
    top_z: float = 0.75,
    *,
    primitive: bool = False,
    stone_base: bool = False,
    timber_hex: str = HONEY_OAK,
    leg_hex: str = DARK_OAK,
) -> None:
    """True waist-high (`0.74u–0.76u`) workshop counter & lower storage shelf."""
    slab_h = 0.068
    leg_h = max(0.16, top_z - slab_h)
    if primitive:
        pb.add_box((cx, cy, top_z - slab_h * 0.5), (width, depth, slab_h), "Mat_Arch_Timber", timber_hex)
        pb.add_box((cx, cy, top_z - slab_h - 0.016), (width + 0.02, depth + 0.02, 0.034), "Mat_Arch_Timber", LOG_BARK)
        for lx in (-width * 0.38, width * 0.38):
            pb.add_frustum((cx + lx, cy, leg_h * 0.5), 0.095, 0.085, leg_h, 7, "Mat_Prop_Log", LOG_BARK)
    elif stone_base:
        pb.add_box((cx, cy, leg_h * 0.5), (width - 0.08, depth - 0.06, leg_h), "Mat_Arch_Stone", STONE_MID)
        pb.add_box((cx, cy, top_z - slab_h * 0.5), (width, depth, slab_h), "Mat_Arch_Timber", timber_hex)
    else:
        pb.add_box((cx, cy, top_z - slab_h * 0.5), (width, depth, slab_h), "Mat_Arch_Timber", timber_hex)
        pb.add_box((cx, cy, top_z * 0.44), (width - 0.12, depth - 0.08, 0.040), "Mat_Arch_Timber", WARM_OAK)
        for lx in (-width * 0.43, width * 0.43):
            for ly in (-depth * 0.36, depth * 0.36):
                pb.add_box((cx + lx, cy + ly, leg_h * 0.5), (0.068, 0.068, leg_h), "Mat_Arch_Timber", leg_hex)


def _add_voronoi_flagstones(
    pb: PartBuilder,
    stones: Sequence[tuple[float, float, float, float]],
    palette: Sequence[str],
    *,
    mat_name: str = "Mat_GroundNoOutline_Cobble",
    z_base: float = 0.012,
) -> None:
    sides = 5
    for idx, (sx, sy, rx, ry) in enumerate(stones):
        h = pb.rng.uniform(0.018, 0.026)
        yaw = pb.rng.uniform(0.0, 360.0)
        verts = []
        for ring_z, shrink in ((z_base, 1.0), (z_base + h, 0.88)):
            for s in range(sides):
                ang = (2.0 * math.pi * s) / sides
                wob = 1.0 + pb.rng.uniform(-0.10, 0.10)
                verts.append((math.cos(ang) * rx * shrink * wob, math.sin(ang) * ry * shrink * wob, ring_z))
        clean_faces: list[tuple[int, ...]] = [tuple(range(sides, 2 * sides))]
        for s in range(sides):
            ns = (s + 1) % sides
            clean_faces.append((s, ns, sides + ns, sides + s))
        pb.add_solid(
            verts,
            clean_faces,
            mat_name,
            palette[idx % len(palette)],
            xform=Matrix.Translation((sx, sy, 0.0)) @ Matrix.Rotation(math.radians(yaw), 4, "Z"),
            jitter=0.012,
        )


def _add_curved_flagstone_patio(
    pb: PartBuilder,
    lobes: Sequence[tuple[float, float, float, float]],
    *,
    curb_arc: tuple[float, float, float, float, float, int] | None = None,
    seed: int = 5141,
) -> None:
    SLATE_BUFF = ("#8E8A82", "#9E978C", "#7D7A73", "#A9A195", "#86827A")
    rng = random.Random(seed)
    for idx, (cx, cy, rx, ry) in enumerate(lobes):
        pb.add_frustum(
            (cx, cy, 0.010 + idx * 0.0012),
            1.0,
            0.96,
            0.018,
            8,
            "Mat_GroundNoOutline_Cobble",
            "#6D6962",
            scale_xy=(rx, ry),
        )

    def _inside_lobes(px: float, py: float, margin: float = 0.14) -> bool:
        for cx, cy, rx, ry in lobes:
            erx = max(0.15, rx - margin)
            ery = max(0.15, ry - margin)
            if ((px - cx) / erx) ** 2 + ((py - cy) / ery) ** 2 <= 1.0:
                return True
        return False

    min_x = min(c[0] - c[2] for c in lobes) + 0.16
    max_x = max(c[0] + c[2] for c in lobes) - 0.16
    min_y = min(c[1] - c[3] for c in lobes) + 0.16
    max_y = max(c[1] + c[3] for c in lobes) - 0.16
    step_x, step_y = 0.42, 0.38
    nx = max(2, int((max_x - min_x) / step_x) + 1)
    ny = max(2, int((max_y - min_y) / step_y) + 1)
    pavers: list[tuple[float, float, float, float]] = []
    for iy in range(ny):
        shift = (0.5 * step_x) if (iy % 2 == 1) else 0.0
        for ix in range(nx):
            px = min_x + ix * step_x + shift + rng.uniform(-0.03, 0.03)
            py = min_y + iy * step_y + rng.uniform(-0.025, 0.025)
            if _inside_lobes(px, py, margin=0.14):
                pavers.append((px, py, rng.uniform(0.16, 0.19), rng.uniform(0.14, 0.17)))
    _add_voronoi_flagstones(pb, pavers, SLATE_BUFF, z_base=0.014)

    if curb_arc is not None:
        acx, acy, arx, ary, ang_span_deg, n_seg = curb_arc
        a0 = math.radians(-90.0 - ang_span_deg * 0.5)
        a1 = math.radians(-90.0 + ang_span_deg * 0.5)
        for si in range(n_seg):
            if si == n_seg // 2:
                continue
            t_mid = (si + 0.5) / n_seg
            ang = a0 + (a1 - a0) * t_mid
            px = acx + math.cos(ang) * arx
            py = acy + math.sin(ang) * ary
            tx = -math.sin(ang) * arx
            ty = math.cos(ang) * ary
            yaw = math.degrees(math.atan2(ty, tx))
            seg_len = math.hypot(tx, ty) * ((a1 - a0) / n_seg) * 0.88
            pb.add_box(
                (px, py, 0.026),
                (max(0.12, seg_len), 0.085, 0.048),
                "Mat_Arch_Stone",
                SLATE_BUFF[(si + seed) % len(SLATE_BUFF)],
                rot_deg=(0.0, 0.0, yaw),
            )


def _add_brick_oven_chimney(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    z_top: float,
    *,
    w: float = 0.36,
    d: float = 0.36,
    twin_pots: bool = False,
    corbeled: bool = False,
    brass_rim: bool = False,
) -> tuple[float, float, float]:
    """
    Warm-brick chimney stack whose highest chimney pot rim finishes at exact `z = z_top`.
    Returns `(cx, cy, z_top)` so `Chimney_Socket` can be placed at `z_top + 0.03`.
    """
    pot_h = 0.16 if twin_pots else 0.14
    cap_h = 0.08
    z_shaft_top = z_top - pot_h - cap_h
    shaft_h = max(0.30, z_shaft_top - z0)
    pb.add_box((cx, cy, z0 + shaft_h * 0.5), (w, d, shaft_h), "Mat_Arch_Brick", WARM_BRICK_OVEN[0])
    pb.add_box((cx, cy, z0 + shaft_h * 0.35), (w + 0.03, d + 0.03, 0.10), "Mat_Arch_Stone", STONE_MID)
    if corbeled:
        pb.add_box((cx, cy, z_shaft_top - 0.10), (w + 0.05, d + 0.05, 0.08), "Mat_Arch_Brick", WARM_BRICK_OVEN[1])
        pb.add_box((cx, cy, z_shaft_top - 0.03), (w + 0.09, d + 0.09, 0.07), "Mat_Arch_Brick", WARM_BRICK_OVEN[2])
    pb.add_box((cx, cy, z_shaft_top + cap_h * 0.5), (w + 0.10, d + 0.10, cap_h), "Mat_Arch_Stone", STONE_LIGHT)
    pot_zc = z_shaft_top + cap_h + pot_h * 0.5
    pot_xs = (cx - w * 0.23, cx + w * 0.23) if twin_pots else (cx,)
    for px in pot_xs:
        pb.add_frustum((px, cy, pot_zc), 0.080, 0.070, pot_h, 7, "Mat_Arch_Brick", WARM_BRICK_OVEN[1])
        if brass_rim:
            pb.add_frustum((px, cy, z_top - 0.015), 0.080, 0.080, 0.030, 7, "Mat_Prop_Gold", GOLD_BRASS)
    return (round(cx, 4), round(cy, 4), round(z_top, 4))


# ===========================================================================
# 1. BAKERY TIERS `bakery_t1..t5` (3x3, STRICT [-1.48, +1.48] BOUNDS!)
# ===========================================================================


def _populate_bakery_stock(
    stock_pbs: Sequence[PartBuilder],
    xs: Sequence[float],
    y: float,
    z_surface: float,
    *,
    loaf_scale: float = 1.12,
) -> None:
    stage_indices = ((0,), (1,), (2, 3), (4, 5))
    yaws = (8.0, -7.0, 6.0, -8.0, 7.0, -6.0)
    for stg, idxs in enumerate(stage_indices):
        for k in idxs:
            add_universal_bread_loaf(
                stock_pbs[stg],
                xs[k],
                y + (0.012 if k % 2 == 0 else -0.012),
                z_surface,
                yaw_deg=yaws[k],
                scale=loaf_scale,
                crust_hex=LOAF_TOP if k % 2 == 0 else LOAF_CRUST,
            )


def _add_kneading_table(pb: PartBuilder, cx: float, cy: float, *, w: float = 0.84, d: float = 0.44, h: float = 0.75, primitive: bool = False) -> None:
    """Waist-high (`0.75u`) baker's dough kneading workbench dusted w/ flour, dough mounds & rolling pin."""
    _add_cooling_counter(pb, cx, cy, w, d, h, primitive=primitive, timber_hex=HONEY_OAK, leg_hex=DARK_OAK)
    pb.add_smooth_ellipsoid((cx - 0.04, cy, h + 0.006), (0.26, 0.15, 0.010), "Mat_Prop_Paper", BREAD_FLOUR, u_segs=7, v_segs=3, wobble=0.05)
    pb.add_smooth_ellipsoid((cx - 0.14, cy + 0.02, h + 0.042), (0.11, 0.09, 0.054), "Mat_Prop_Paper", _DOUGH_PALE, u_segs=7, v_segs=4, wobble=0.05)
    pb.add_smooth_ellipsoid((cx + 0.04, cy - 0.04, h + 0.030), (0.068, 0.062, 0.038), "Mat_Prop_Paper", _DOUGH_PALE, u_segs=6, v_segs=3, wobble=0.05)
    pb.add_frustum((cx + 0.06, cy + 0.06, h + 0.024), 0.022, 0.022, 0.21, 6, "Mat_Arch_Timber", LOG_CUT_END, rot_deg=(0.0, 90.0, -24.0))
    pb.add_frustum((cx + 0.25, cy, h + 0.038), 0.072, 0.094, 0.076, 7, "Mat_Arch_Timber", DARK_OAK)
    pb.add_smooth_ellipsoid((cx + 0.25, cy, h + 0.074), (0.078, 0.078, 0.026), "Mat_Prop_Paper", BREAD_FLOUR, u_segs=6, v_segs=3, wobble=0.04)


def _add_pretzel_signboard(pb: PartBuilder, origin: Sequence[float], *, ornate_brass: bool = False) -> None:
    ox, oy, oz = origin
    b_mat = "Mat_Prop_Gold" if ornate_brass else "Mat_Prop_Iron"
    b_col = GOLD_BRASS if ornate_brass else IRON_DARK
    pb.add_beam_between((ox, oy, oz), (ox, oy - 0.42, oz), 0.030, 0.030, b_mat, b_col, bevel=0.0)
    pb.add_beam_between((ox, oy, oz - 0.18), (ox, oy - 0.24, oz), 0.022, 0.022, b_mat, b_col, bevel=0.0)
    if ornate_brass:
        pb.add_box((ox, oy - 0.44, oz), (0.050, 0.050, 0.050), "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(0.0, 45.0, 45.0))
    py, pz = oy - 0.26, oz - 0.19
    for du in (-0.07, 0.07):
        pb.add_beam_between((ox, py + du, oz), (ox, py + du, pz + 0.09), 0.015, 0.015, b_mat, b_col, bevel=0.0)
    pts = [(0.0, 0.11), (0.11, 0.04), (0.07, -0.09), (-0.07, -0.09), (-0.11, 0.04), (0.0, 0.11)]
    for i in range(len(pts) - 1):
        u0, v0 = pts[i]
        u1, v1 = pts[i + 1]
        pb.add_beam_between((ox, py + u0, pz + v0), (ox, py + u1, pz + v1), 0.034, 0.034, "Mat_Prop_Gold", GOLD_BRASS, bevel=0.0)
    pb.add_beam_between((ox, py - 0.09, pz + 0.04), (ox, py + 0.07, pz - 0.07), 0.030, 0.030, "Mat_Prop_Gold", GOLD_TRIM, bevel=0.0)
    pb.add_beam_between((ox, py + 0.09, pz + 0.04), (ox, py - 0.07, pz - 0.07), 0.030, 0.030, "Mat_Prop_Gold", GOLD_TRIM, bevel=0.0)


def _add_bakers_veranda_awning(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y_wall: float,
    y_front: float,
    z_wall: float,
    z_front: float,
    *,
    stripe_a: str = AWNING_BERRY,
    stripe_b: str = AWNING_CREAM_WARM,
    stripes: int = 7,
    iron_posts: bool = False,
) -> None:
    """
    Supported front baker's striped veranda awning extending over the front `Stock_Primary_1..4`
    bread-cooling racks & `0.75u` kneading counter (`valance_bottom = z_front - 0.075 >= 1.55u`!).
    """
    width = x1 - x0
    depth = y_wall - y_front
    drop = z_wall - z_front
    slope_len = math.hypot(depth, drop)
    ang_deg = math.degrees(math.atan2(drop, depth))
    sw = width / stripes

    p_mat = "Mat_Prop_Iron" if iron_posts else "Mat_Arch_Timber"
    p_col = IRON_DARK if iron_posts else DARK_OAK
    for px in (x0 + 0.06, x1 - 0.06):
        pb.add_box((px, y_front + 0.05, 0.06), (0.14, 0.14, 0.12), "Mat_Arch_Stone", STONE_MID)
        pb.add_beam_between((px, y_front + 0.05, 0.12), (px, y_front + 0.05, z_front - 0.01), 0.062, 0.062, p_mat, p_col, bevel=0.0)
    pb.add_beam_between((x0 + 0.02, y_front + 0.05, z_front - 0.02), (x1 - 0.02, y_front + 0.05, z_front - 0.02), 0.060, 0.060, p_mat, p_col, bevel=0.0)

    for i in range(stripes):
        sx = x0 + (i + 0.5) * sw
        col = stripe_a if i % 2 == 0 else stripe_b
        pb.add_box(
            (sx, y_wall - depth * 0.5, z_wall - drop * 0.5 + 0.015),
            (sw - 0.006, slope_len, 0.038),
            "Mat_Arch_Awning",
            col,
            rot_deg=(ang_deg, 0.0, 0.0),
        )
        pb.add_box(
            (sx, y_front + 0.01, z_front - 0.038),
            (sw * 0.88, 0.028, 0.075),
            "Mat_Arch_Awning",
            col,
        )


def _add_hooded_beehive_oven(
    pb: PartBuilder,
    flame_em: EmissiveBuilder,
    *,
    ox: float,
    oy: float,
    radius: float,
    base_h: float,
    dome_h: float,
    hood_x0: float,
    hood_x1: float,
    hood_y0: float,
    hood_y1: float,
    hood_z_eave: float,
    hood_z_wall: float,
    roof_palette: Sequence[str],
    chim_top_z: float,
    iron_bands: int = 0,
    brass_trim: bool = False,
    twin_pots: bool = False,
    corbeled: bool = False,
) -> tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float]]:
    """
    Tucks the brick/stone beehive oven cleanly under an attached tiled timber baker's oven-hood
    (`hood_z_eave >= 1.60u`), with a brick chimney rising above the roof (`Chimney_Socket` at `+0.03u`)
    and `Flame` (`Emissive_Hearth` mesh) + `light_hearth_01`.
    Returns `(flame_loc, light_hearth_01, chimney_socket_loc)`.
    """
    # 1. Masonry stone base & waist-high baker's hearth deck
    pb.add_frustum((ox, oy, base_h * 0.5), radius * 0.96, radius * 0.94, base_h, 10, "Mat_Arch_Stone", STONE_MID)
    pb.add_box((ox, oy - radius * 0.68, base_h * 0.42), (0.34, 0.24, base_h * 0.72), "Mat_Prop_Iron", "#2B221D")
    z_deck = base_h + 0.04
    pb.add_frustum((ox, oy, base_h + 0.02), radius * 1.00, radius * 0.98, 0.072, 10, "Mat_Arch_Stone", STONE_LIGHT)
    pb.add_box((ox, oy - radius * 0.88, base_h + 0.02), (0.56, 0.28, 0.075), "Mat_Arch_Stone", STONE_LIGHT)

    # 2. Multi-course warm-brick beehive dome
    dome_r = radius * 0.92
    for ci, (t0, s0, t1, s1) in enumerate(((0.00, 1.00, 0.34, 0.92), (0.32, 0.92, 0.68, 0.72), (0.66, 0.72, 1.00, 0.28))):
        zc0 = z_deck + dome_h * t0
        zc1 = z_deck + dome_h * t1
        pb.add_frustum((ox, oy, 0.5 * (zc0 + zc1)), dome_r * s0, dome_r * s1, zc1 - zc0, 10, "Mat_Arch_Brick", WARM_BRICK_OVEN[ci % len(WARM_BRICK_OVEN)])
    if iron_bands >= 1:
        pb.add_frustum((ox, oy, z_deck + dome_h * 0.32), dome_r * 0.93, dome_r * 0.92, 0.040, 10, "Mat_Prop_Iron", IRON_DARK)
    if iron_bands >= 2:
        pb.add_frustum((ox, oy, z_deck + dome_h * 0.62), dome_r * 0.74, dome_r * 0.72, 0.036, 10, "Mat_Prop_Iron", IRON_DARK)
        if brass_trim:
            for ang_d in (-55.0, 55.0):
                ar = math.radians(ang_d - 90.0)
                pb.add_box((ox + math.cos(ar) * dome_r * 0.93, oy + math.sin(ar) * dome_r * 0.93, z_deck + dome_h * 0.32), (0.042, 0.042, 0.042), "Mat_Prop_Gold", GOLD_BRASS)

    # 3. Arched brick fire-mouth facing `-Y` + isolated `Flame` (`Emissive_Hearth`)
    my = oy - dome_r * 0.88
    mz = z_deck + 0.02
    pb.add_box((ox, my + 0.08, mz + 0.13), (0.42, 0.24, 0.26), "Mat_Arch_Brick", WARM_BRICK_OVEN[0])
    for ai in range(5):
        a_ang = math.pi * (ai + 0.5) / 5.0
        is_key = ai == 2
        pb.add_box(
            (ox + math.cos(a_ang) * 0.19, my, mz + 0.12 + math.sin(a_ang) * 0.18),
            (0.095 if not is_key else 0.11, 0.14, 0.10 if not is_key else 0.13),
            "Mat_Arch_Stone" if is_key else "Mat_Arch_Brick",
            STONE_LIGHT if is_key else WARM_BRICK_OVEN[ai % len(WARM_BRICK_OVEN)],
            rot_deg=(0.0, math.degrees(math.pi * 0.5 - a_ang), 0.0),
        )
    pb.add_box((ox, my + 0.03, mz + 0.12), (0.28, 0.08, 0.22), "Mat_Prop_Iron", "#29201B")
    flame_loc = (round(ox, 4), round(my - 0.01, 4), round(mz + 0.11, 4))
    flame_em.add_box((0.0, 0.0, 0.0), (0.24, 0.065, 0.18), "Emissive_Hearth")
    flame_em.add_tapered_prism((-0.045, -0.02, 0.01), 0.055, 0.014, 0.14, 6, "Emissive_Hearth")
    flame_em.add_tapered_prism((0.050, -0.015, 0.0), 0.045, 0.012, 0.11, 6, "Emissive_Hearth")
    _add_hearth_loaf(pb, ox + 0.15, oy - radius * 0.92, z_deck + 0.016, scale=0.74, yaw_deg=-14.0, color_hex=BREAD_CRUST_A)

    # 4. Attached Tiled Timber Baker's Oven-Hood (`hood_z_eave >= 1.60u`)
    px_out = hood_x1 - 0.05
    for py_p in (hood_y0 + 0.05, hood_y1 - 0.05):
        pb.add_box((px_out, py_p, 0.08), (0.18, 0.18, 0.16), "Mat_Arch_Stone", RIVERSTONE_PALETTE[0])
        pb.add_beam_between((px_out, py_p, 0.16), (px_out, py_p, hood_z_eave), 0.088, 0.088, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    pb.add_beam_between((px_out, hood_y0 - 0.04, hood_z_eave - 0.03), (px_out, hood_y1 + 0.04, hood_z_eave - 0.03), 0.084, 0.084, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    for py_b in (hood_y0 + 0.05, hood_y1 - 0.05):
        pb.add_beam_between((hood_x0, py_b, hood_z_wall - 0.02), (px_out + 0.05, py_b, hood_z_eave - 0.02), 0.075, 0.085, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    _add_leanto_shingle_slope(
        pb,
        (hood_x1 + 0.04, hood_y1 + 0.06, hood_z_eave),
        (hood_x1 + 0.04, hood_y0 - 0.06, hood_z_eave),
        (hood_x0 - 0.02, hood_y1 + 0.06, hood_z_wall),
        (hood_x0 - 0.02, hood_y0 - 0.06, hood_z_wall),
        roof_palette,
        timber_hex=DARK_OAK,
        n_courses=2,
        shingle_w=0.44,
    )

    # 5. Brick Chimney rising through rear of oven & oven-hood + exact `Chimney_Socket` (`+0.03u`)
    ch_x, ch_y = ox + 0.04, oy + 0.28
    _add_brick_oven_chimney(
        pb, ch_x, ch_y, z_deck + dome_h * 0.55, chim_top_z,
        w=0.36 if not twin_pots else 0.42,
        d=0.34,
        twin_pots=twin_pots,
        corbeled=corbeled,
        brass_rim=brass_trim,
    )
    hearth_sock = (round(ox, 4), round(my - 0.16, 4), round(mz + 0.14, 4))
    chim_sock = (round(ch_x, 4), round(ch_y, 4), round(chim_top_z + 0.03, 4))
    return flame_loc, hearth_sock, chim_sock


def build_bakery_t1(out_dir: str) -> AssetExportRecord:
    """
    Bakery Tier 1 (`3x3`, `[-1.48, +1.48]`):
    Pitched 4-pole pioneer canvas baker's tarp (`valance >= 1.58u`, `ridge = 1.96u`) sheltering
    both the `0.75u` waist-high kneading table and front `Stock_Primary_1..4` bread-cooling counter,
    paired with a pitched timber/bark rain-hood over the mud-brick dome oven while keeping the
    rear mud-clay smoke flue `Chimney_Socket` at `ty = 0.99u < 1.02u` in open sky!
    """
    clear_scene()
    pb = PartBuilder(seed=6501)
    em = EmissiveBuilder()
    flame_em = EmissiveBuilder()
    stock_pbs = create_isolated_stock_builders("Stock_Primary", 4, base_seed=6510)
    sockets: dict[str, tuple[float, float, float]] = {}

    ox, oy = 0.78, 0.28

    def _bounds_t1(y: float) -> tuple[float, float]:
        return (-1.28, 1.28)

    add_smooth_warped_dirt_surface(
        pb, -1.42, 1.02, _bounds_t1, hearth_xy=(ox, oy - 0.24),
        seed=501, scorched_radius=0.36, scorched_outer=0.56,
    )

    # 1. Pitched 4-Pole Pioneer Canvas Baker's Tarp sheltering Kneading Table & Bread Counter
    _add_pioneer_canvas_tarp(
        pb, -1.32, 0.26, -1.18, 0.86,
        z_eave=1.66, z_ridge=1.96, ridge_axis="Y",
        canvas_a=CANVAS_OAT, canvas_b=CANVAS_CREAM, valance_h=0.08,
    )
    _add_kneading_table(pb, -0.68, 0.24, w=0.88, d=0.44, h=0.75, primitive=True)
    _add_flour_sack(pb, -1.04, 0.68, 0.0, scale=1.08, hex_col=BREAD_FLOUR)
    _add_flour_sack(pb, -0.68, 0.72, 0.0, scale=0.96, hex_col=SANDSTONE_WARM)

    # Front `0.75u` waist-high Bread-Cooling Counter (`Stock_Primary_1..4`) tucked 100% under tarp front eave!
    _add_cooling_counter(pb, -0.48, -0.92, 1.44, 0.36, 0.75, primitive=True)
    _populate_bakery_stock(
        stock_pbs, (-1.04, -0.81, -0.58, -0.35, -0.12, 0.11), -0.92, 0.75, loaf_scale=1.08,
    )

    # 2. Mud-Brick & Riverstone Dome Oven + Pitched Timber/Bark Rain-Hood over oven front & mouth
    pb.add_frustum((ox, oy, 0.22), 0.45, 0.43, 0.44, 9, "Mat_Arch_Stone", STONE_MID)
    pb.add_box((ox, oy - 0.42, 0.43), (0.50, 0.24, 0.070), "Mat_Arch_Stone", STONE_LIGHT)
    pb.add_smooth_ellipsoid((ox, oy + 0.02, 0.60), (0.43, 0.42, 0.34), "Mat_Arch_Plaster", _MUD_CLAY_A, u_segs=9, v_segs=5, wobble=0.03, flatten_bottom=0.52)

    mouth_y = oy - 0.36
    pb.add_box((ox, mouth_y + 0.03, 0.56), (0.28, 0.09, 0.22), "Mat_Prop_Iron", "#2C221D")
    flame_loc = (round(ox, 4), round(mouth_y - 0.01, 4), 0.54)
    flame_em.add_box((0.0, 0.0, 0.0), (0.24, 0.065, 0.16), "Emissive_Hearth")
    flame_em.add_tapered_prism((-0.04, -0.02, 0.01), 0.052, 0.014, 0.12, 6, "Emissive_Hearth")
    flame_em.add_tapered_prism((0.04, -0.015, 0.0), 0.044, 0.012, 0.10, 6, "Emissive_Hearth")
    sockets["light_hearth_01"] = (round(ox, 4), round(mouth_y - 0.18, 4), 0.56)
    _add_hearth_loaf(pb, ox + 0.13, oy - 0.46, 0.465, scale=0.72, yaw_deg=-12.0, color_hex=BREAD_CRUST_A)

    # Pitched timber/bark shelter hood covering oven front & dome (`y in [-0.30, +0.44]`, `eave = 1.60u`)
    hx0, hx1, hy0, hy1 = 0.30, 1.32, -0.30, 0.44
    for px in (hx0 + 0.04, hx1 - 0.04):
        for py in (hy0 + 0.04, hy1 - 0.04):
            pb.add_beam_between((px, py, 0.0), (px, py, 1.60), 0.072, 0.072, "Mat_Arch_Timber", LOG_BARK, bevel=0.0)
    _add_gable_roof_clean(pb, hx0, hx1, hy0, hy1, 1.60, 1.82, shingle_palette=DARK_CEDAR_SHAKE, timber_hex=DARK_OAK, overhang=0.08, n_courses=2, shingle_w=0.42)

    # Rear collared mud-clay smoke flue venting cleanly behind the hood at `z = 0.96u` -> `Chimney_Socket` `ty = 0.99u < 1.02u`!
    fx_s, fy_s = ox + 0.02, 0.64
    pb.add_beam_between((ox, oy + 0.24, 0.72), (fx_s, fy_s, 0.84), 0.18, 0.18, "Mat_Arch_Plaster", _MUD_CLAY_B, bevel=0.0)
    pb.add_frustum((fx_s, fy_s, 0.89), 0.125, 0.105, 0.14, 8, "Mat_Arch_Plaster", _MUD_CLAY_B)
    pb.add_frustum((fx_s, fy_s, 0.955), 0.080, 0.080, 0.015, 7, "Mat_Prop_Iron", "#2B221D")
    chim_loc = (fx_s, fy_s, 0.99)

    _add_cordwood(pb, 1.06, 0.96, 0.0, along_x=False)
    sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, 1.16, -1.08, scale=0.84)

    _clamp_all_verts_xy(pb, 1.47)
    for spb in stock_pbs:
        _clamp_all_verts_xy(spb, 1.47)
    pb.to_object("Bakery_T1_Body", bake_ground_ao=True)
    em.to_object("Bakery_T1_Emissive")
    flame_em.to_object("Flame", location=flame_loc)
    _add_named_empty("Chimney_Socket", chim_loc)
    finalize_stock_builders(stock_pbs, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "bakery_t1", "building", footprint=(3, 3))


def _build_bakery_cottage_tier(out_dir: str, tier: int) -> AssetExportRecord:
    """Shared human-scale `bakery_t2..t5` builder (`3x3`, strict `[-1.48, +1.48]` bounds)."""
    clear_scene()
    pb = PartBuilder(seed=5100 + tier)
    em = EmissiveBuilder()
    flame_em = EmissiveBuilder()
    stock_pbs = create_isolated_stock_builders("Stock_Primary", 4, base_seed=5120 + tier * 10)
    sockets: dict[str, tuple[float, float, float]] = {}

    if tier <= 3:
        add_smooth_warped_dirt_surface(
            pb, -1.44, 0.96, lambda _y: (-1.30, 1.30), hearth_xy=(0.78, -0.10),
            seed=500 + tier, scorched_radius=0.34, scorched_outer=0.52,
        )
        if tier == 3:
            _add_pavers(pb, [(-0.84, -0.52, 0.22, 0.16), (-0.42, -1.26, 0.22, 0.15), (0.24, -1.26, 0.22, 0.15), (0.78, -0.46, 0.23, 0.16)])
    else:
        _add_curved_flagstone_patio(
            pb,
            lobes=((-0.62, -0.88, 0.74, 0.50), (0.42, -0.88, 0.76, 0.50), (0.72, -0.20, 0.62, 0.54)),
            curb_arc=(-0.06, -0.88, 1.18, 0.50, 136.0, 7),
            seed=5140 + tier,
        )

    # 1. Human-Scale Bakehouse Cottage (`x in [-1.28, +0.26], y in [-0.08, +1.24]`)
    cx0, cx1, cy0, cy1 = -1.28, 0.26, -0.08, 1.24
    ccx, ccy = 0.5 * (cx0 + cx1), 0.5 * (cy0 + cy1)
    plinth_h = 0.08
    z_eave = {2: 1.66, 3: 1.70, 4: 1.74, 5: 1.78}[tier]
    z_ridge = {2: 2.16, 3: 2.38, 4: 2.58, 5: 2.78}[tier]
    chim_top = {2: 2.34, 3: 2.60, 4: 2.84, 5: 3.08}[tier]
    roof_pal = {
        2: DARK_CEDAR_SHAKE,
        3: CEDAR_SHINGLE_ROOF,
        4: WEATHERED_TERRACOTTA_ROOF,
        5: COOL_SLATE_ROOF,
    }[tier]
    wall_hex = OCHRE_COB_PALETTE[0] if tier <= 3 else (OCHRE_COB_PALETTE[2] if tier == 4 else IVORY_PLASTER)

    _add_plinth_clean(pb, cx0 - 0.02, cx1 + 0.02, cy0 - 0.02, cy1 + 0.02, 0.0, plinth_h, palette=RIVERSTONE_PALETTE)
    wall_h = z_eave - plinth_h
    pb.add_box((ccx, ccy, plinth_h + wall_h * 0.5), (cx1 - cx0, cy1 - cy0, wall_h), "Mat_Arch_Stone" if tier >= 3 else "Mat_Arch_Plaster", wall_hex)
    _add_framing_clean(pb, cx0, cx1, cy0, cy1, plinth_h, z_eave, timber_hex=DARK_OAK, add_braces=(tier >= 3))
    if tier >= 4:
        for qi, qz in enumerate((0.28, 0.64, 1.00, 1.36)):
            if qz > z_eave - 0.16:
                break
            qx = 0.20 if qi % 2 == 0 else 0.14
            qy = 0.14 if qi % 2 == 0 else 0.20
            for sx in (-1.0, 1.0):
                for sy in (-1.0, 1.0):
                    pb.add_box(((cx1 if sx > 0 else cx0) - sx * (qx * 0.5 - 0.02), (cy1 if sy > 0 else cy0) - sy * (qy * 0.5 - 0.02), qz), (qx, qy, 0.18), "Mat_Arch_Brick", WARM_BRICK_OVEN[qi % len(WARM_BRICK_OVEN)])

    _add_hipped_slate_roof(
        pb, cx0, cx1, cy0, cy1, z_eave - 0.02, z_ridge,
        slate_palette=roof_pal, overhang=0.13, timber_hex=DARK_OAK,
        n_courses=3, shingle_w=0.44, stone_finials=(tier == 5),
    )

    # Human-scale door (`0.64..0.66 x 1.36..1.38u`) & glowing windows (`light_window_*`)
    door_w = 0.64 if tier <= 3 else 0.66
    door_h = 1.36 if tier <= 3 else 1.38
    _add_door_clean(pb, (-0.86, cy0, plinth_h), door_w, door_h, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)

    if tier <= 3:
        sockets["light_window_01"] = _add_window_clean(
            pb, em, (-0.12, cy0, 1.00), 0.46, 0.42, facing="-Y", frame_hex=DARK_OAK, shutter_hex=HONEY_OAK if tier == 3 else None,
        )
    elif tier == 4:
        sockets["light_window_01"] = _add_arched_storefront_window(
            pb, em, -0.12, cy0, 0.74, width=0.48, height=0.54, frame_hex=DARK_OAK, mullion_hex=HONEY_OAK,
        )
        _add_pretzel_signboard(pb, (0.22, cy0 - 0.02, 1.62), ornate_brass=False)
    else:
        sockets["light_window_01"] = _add_arched_storefront_window(
            pb, em, -0.12, cy0, 0.74, width=0.50, height=0.58, frame_hex=DARK_OAK, mullion_hex=GOLD_BRASS,
        )
        _add_pretzel_signboard(pb, (0.22, cy0 - 0.02, 1.66), ornate_brass=True)

    sockets["light_window_02"] = _add_window_clean(
        pb, em, (cx0, 0.58, 1.02), 0.40, 0.40, facing="-X", frame_hex=DARK_OAK, shutter_hex="#526777" if tier >= 3 else None,
    )

    # 2. Attached Tiled Timber Baker's Oven-Hood + Brick Beehive Oven + Brick Chimney + `Chimney_Socket`
    flame_loc, hearth_sock, chim_sock = _add_hooded_beehive_oven(
        pb,
        flame_em,
        ox=0.80,
        oy=0.48,
        radius={2: 0.47, 3: 0.49, 4: 0.51, 5: 0.52}[tier],
        base_h=0.56,
        dome_h={2: 0.52, 3: 0.56, 4: 0.60, 5: 0.64}[tier],
        hood_x0=0.24,
        hood_x1=1.34,
        hood_y0=-0.10,
        hood_y1=1.18,
        hood_z_eave={2: 1.60, 3: 1.62, 4: 1.64, 5: 1.66}[tier],
        hood_z_wall={2: 1.88, 3: 1.94, 4: 2.00, 5: 2.06}[tier],
        roof_palette=roof_pal,
        chim_top_z=chim_top,
        iron_bands=0 if tier == 2 else (1 if tier == 3 else 2),
        brass_trim=(tier == 5),
        twin_pots=(tier >= 4),
        corbeled=(tier == 5),
    )
    sockets["light_hearth_01"] = hearth_sock
    # Leaning wooden baker's peel safely inside `x <= 1.35`
    pb.add_beam_between((1.26, -0.02, 0.03), (1.12, 0.16, 1.12), 0.024, 0.022, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
    pb.add_box((1.26, -0.02, 0.13), (0.16, 0.024, 0.20), "Mat_Arch_Timber", LOG_CUT_END, rot_deg=(10.0, -8.0, 130.0))

    # 3. High Striped Front Baker's Veranda Awning (`valance >= 1.55u`) covering `Stock_Primary_1..4` & `0.75u` Counter!
    aw_z_front = {2: 1.63, 3: 1.65, 4: 1.67, 5: 1.69}[tier]
    _add_bakers_veranda_awning(
        pb,
        -1.32,
        0.92,
        cy0,
        -1.14,
        z_eave - 0.02,
        aw_z_front,
        stripe_a=AWNING_BERRY if tier <= 3 else AWNING_CINNAMON,
        stripe_b=AWNING_CREAM_WARM,
        stripes=7,
        iron_posts=(tier >= 4),
    )
    # Waist-high (`0.75u`) Bread-Cooling & Kneading Counter sheltered 100% under the veranda awning
    _add_cooling_counter(
        pb, -0.20, -0.90, 1.72, 0.38, 0.75,
        stone_base=(tier == 5), timber_hex=HONEY_OAK, leg_hex=DARK_OAK,
    )
    _add_wooden_flour_tub(pb, -1.16, -0.46, 0.015, scale=0.92)
    # Flour-dusted dough board on the left end of the counter
    pb.add_smooth_ellipsoid((-0.86, -0.90, 0.756), (0.16, 0.12, 0.010), "Mat_Prop_Paper", BREAD_FLOUR, u_segs=6, v_segs=3, wobble=0.04)
    pb.add_smooth_ellipsoid((-0.86, -0.90, 0.786), (0.08, 0.07, 0.042), "Mat_Prop_Paper", _DOUGH_PALE, u_segs=6, v_segs=3, wobble=0.04)

    _populate_bakery_stock(
        stock_pbs, (-0.60, -0.36, -0.12, 0.12, 0.36, 0.58), -0.90, 0.75, loaf_scale=1.10,
    )

    l_hex = GOLD_BRASS if tier == 5 else IRON_DARK
    # Hanging lantern bottom = 1.68 - 0.094 = 1.586u >= 1.54u, placed at corner post outside doorway!
    sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (-1.26, -1.15, 1.68), iron_hex=l_hex, scale=0.90)
    if tier == 5:
        sockets["light_lantern_02"] = _add_lantern_clean(pb, em, (0.86, -1.15, 1.68), iron_hex=l_hex, scale=0.90)

    _clamp_all_verts_xy(pb, 1.47)
    for spb in stock_pbs:
        _clamp_all_verts_xy(spb, 1.47)
    pb.to_object(f"Bakery_T{tier}_Body", bake_ground_ao=True)
    em.to_object(f"Bakery_T{tier}_Emissive")
    flame_em.to_object("Flame", location=flame_loc)
    _add_named_empty("Chimney_Socket", chim_sock)
    finalize_stock_builders(stock_pbs, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"bakery_t{tier}", "building", footprint=(3, 3))


def build_bakery_t2(out_dir: str) -> AssetExportRecord:
    return _build_bakery_cottage_tier(out_dir, 2)


def build_bakery_t3(out_dir: str) -> AssetExportRecord:
    return _build_bakery_cottage_tier(out_dir, 3)


def build_bakery_t4(out_dir: str) -> AssetExportRecord:
    return _build_bakery_cottage_tier(out_dir, 4)


def build_bakery_t5(out_dir: str) -> AssetExportRecord:
    return _build_bakery_cottage_tier(out_dir, 5)


# ===========================================================================
# 2. SAWMILL TIERS `sawmill_t1..t5` (4x4, Option A Inland Power Progression!)
# ===========================================================================


def _add_feathered_dirt_lobe(
    pb: PartBuilder,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    *,
    yaw_deg: float = 0.0,
    seed: int = 1,
    center_hex: str = WORN_YARD_DIRT_INNER,
    edge_hex: str = "#6B8E44",
    z_top: float = 0.014,
) -> None:
    midx = pb._mat_idx("Mat_GroundNoOutline_Path")
    a = math.radians(yaw_deg)
    ca, sa = math.cos(a), math.sin(a)
    n = 8
    angles = [(math.tau * i) / n for i in range(n)]
    rf = [1.0 + 0.12 * math.sin(ang * 2.0 + seed) + 0.07 * math.cos(ang * 3.0 - seed * 0.7) for ang in angles]

    def mv(lx: float, ly: float, lz: float):
        return pb.bm.verts.new(Vector((cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, lz)))

    v_c = mv(0.0, 0.0, z_top)
    inner = [mv(math.cos(ang) * rx * f * 0.66, math.sin(ang) * ry * f * 0.66, z_top - 0.001) for ang, f in zip(angles, rf)]
    outer = [mv(math.cos(ang) * rx * f, math.sin(ang) * ry * f, 0.004) for ang, f in zip(angles, rf)]

    cid_in = pb._color_id(center_hex, jitter=0.008)
    cid_out = pb._color_id(lerp_hex(edge_hex, WORN_YARD_DIRT_EDGE, 0.62), jitter=0.008)

    for i in range(n):
        j = (i + 1) % n
        for verts, cid in (((v_c, inner[i], inner[j]), cid_in), ((inner[i], outer[i], outer[j], inner[j]), cid_out)):
            try:
                f = pb.bm.faces.new(verts)
            except ValueError:
                continue
            f.material_index = midx
            f[pb.color_layer] = cid
            f.normal_update()
            if f.normal.z < 0.0:
                f.normal_flip()


def _add_sawmill_clean_yard_ground(pb: PartBuilder, *, cobble_threshold: bool = False, seed: int = 7225) -> None:
    _add_feathered_dirt_lobe(pb, -0.08, 0.22, 1.56, 1.28, yaw_deg=3.0, seed=seed, center_hex=WORN_YARD_DIRT_INNER, z_top=0.012)
    _add_feathered_dirt_lobe(pb, -0.22, -0.86, 1.22, 0.72, yaw_deg=-2.0, seed=seed + 1, center_hex=WORN_YARD_DIRT_INNER, z_top=0.013)
    _add_feathered_dirt_lobe(pb, 0.92, -1.20, 0.94, 0.66, yaw_deg=5.0, seed=seed + 2, center_hex=WORN_YARD_DIRT_INNER, z_top=0.014)
    if cobble_threshold:
        _add_curved_flagstone_patio(
            pb,
            lobes=((-1.08, -0.68, 0.66, 0.44), (-0.18, -1.16, 0.68, 0.46)),
            seed=seed + 11,
        )


def _add_clean_sawpit_and_chips(pb: PartBuilder, cx_s: float, saw_y: float, *, stone_curb: bool = False, seed: int = 7240) -> None:
    pb.add_box((cx_s, saw_y, 0.014), (0.82, 1.04, 0.020), "Mat_GroundNoOutline_Soil", PIT_DARK_EARTH)
    for i in range(4):
        pb.add_box((cx_s - 0.27 + i * 0.18, saw_y, 0.025), (0.15, 0.94, 0.016), "Mat_Arch_Timber", PIT_PLANK_FLOOR)
    if stone_curb:
        for sy_c in (saw_y - 0.52, saw_y + 0.52):
            pb.add_box((cx_s, sy_c, 0.042), (0.90, 0.085, 0.084), "Mat_Arch_Stone", STONE_MID)
        for sx_c in (cx_s - 0.43, cx_s + 0.43):
            pb.add_box((sx_c, saw_y, 0.042), (0.085, 1.04, 0.084), "Mat_Arch_Stone", STONE_LIGHT)
    else:
        for sy_c in (saw_y - 0.51, saw_y + 0.51):
            _add_fast_log(pb, (cx_s - 0.44, sy_c, 0.048), (cx_s + 0.44, sy_c, 0.048), 0.048, "Mat_Prop_Log", WOOD_BARK_TONES[0], WOOD_CUT_END, sides=6)
        for sx_c in (cx_s - 0.42, cx_s + 0.42):
            _add_fast_log(pb, (sx_c, saw_y - 0.51, 0.048), (sx_c, saw_y + 0.51, 0.048), 0.048, "Mat_Prop_Log", DARK_OAK, WOOD_CUT_END, sides=6)
    rng_c = random.Random(seed)
    for _ in range(4):
        pb.add_box(
            (cx_s + rng_c.uniform(-0.32, 0.32), saw_y + rng_c.uniform(-0.34, 0.32), 0.035),
            (rng_c.uniform(0.06, 0.10), rng_c.uniform(0.026, 0.042), 0.012),
            "Mat_Prop_Wood",
            WOOD_CHIP_TAN[rng_c.randrange(len(WOOD_CHIP_TAN))],
            rot_deg=(0.0, 0.0, rng_c.uniform(0.0, 180.0)),
        )


def _add_sawmill_rail_bed(
    pb: PartBuilder,
    cx: float,
    y0: float,
    y1: float,
    bed_z: float,
    *,
    half_gauge: float = 0.21,
    iron_rails: bool = False,
    stone_footings: bool = False,
) -> None:
    rail_len = y1 - y0
    ym = 0.5 * (y0 + y1)
    for bi in range(3):
        by = y0 + (rail_len * bi) / 2.0
        if stone_footings:
            pb.add_box((cx, by, 0.10), (half_gauge * 2.6, 0.18, 0.20), "Mat_Arch_Stone", STONE_MID)
            leg_z0 = 0.20
        else:
            pb.add_box((cx, by, 0.04), (half_gauge * 2.7, 0.14, 0.08), "Mat_Arch_Timber", DARK_OAK)
            leg_z0 = 0.08
        leg_h = max(0.12, bed_z - 0.11 - leg_z0)
        for sx in (-half_gauge, half_gauge):
            pb.add_box((cx + sx, by, leg_z0 + leg_h * 0.5), (0.088, 0.088, leg_h), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((cx, by, bed_z - 0.095), (half_gauge * 2.5, 0.095, 0.084), "Mat_Arch_Timber", WARM_OAK)

    for sx in (-half_gauge, half_gauge):
        pb.add_box((cx + sx, ym, bed_z - 0.042), (0.082, rail_len + 0.12, 0.084), "Mat_Arch_Timber", HONEY_OAK)
        if iron_rails:
            pb.add_box((cx + sx, ym, bed_z + 0.013), (0.044, rail_len + 0.14, 0.026), "Mat_Prop_Iron", STEEL_GULLET)


def _build_compact_sawmill_carriage(
    carriage_pb: PartBuilder,
    *,
    length: float = 1.28,
    log_r: float = 0.162,
    half_gauge: float = 0.20,
    iron_frame: bool = False,
    side_rip_mode: bool = False,
) -> None:
    """
    Zero-rest-rotation `Sawmill_Carriage` centered at `(0,0,0)`.
    In `side_rip_mode=True` (`T4..T5` circular rip-saw), all carriage, dog, and log vertices stay
    strictly within `x_local in [-0.24, +0.23]` so `Sawmill_Blade` at `x_world = cx_carr + 0.255`
    rips cleanly along the `+X` face and the `+X` drive arbor (`x >= blade_x + 0.045`) has
    ZERO intersection with the log carriage swept box!
    """
    frame_mat = "Mat_Prop_Iron" if iron_frame else "Mat_Arch_Timber"
    frame_col = IRON_DARK if iron_frame else DARK_OAK
    half_l = length * 0.5
    for wx in (-half_gauge, half_gauge):
        for wy in (-half_l * 0.72, half_l * 0.72):
            carriage_pb.add_frustum((wx, wy, 0.062), 0.062, 0.062, 0.044, 6, frame_mat, frame_col, rot_deg=(0.0, 90.0, 0.0))
    for sx in (-half_gauge, half_gauge):
        carriage_pb.add_box((sx, 0.0, 0.116), (0.068, length + 0.04, 0.072), frame_mat, frame_col)
    for by in (-half_l * 0.74, half_l * 0.74):
        carriage_pb.add_box((0.0, by, 0.126), (half_gauge * 2.15, 0.088, 0.066), "Mat_Arch_Timber", WARM_OAK)

    log_cz = 0.162 + log_r * 0.90
    log_cx = -0.015 if side_rip_mode else 0.0
    carriage_pb.add_box((log_cx - log_r - 0.036, half_l * 0.52, log_cz - 0.02), (0.044, 0.054, log_r * 1.28), "Mat_Prop_Iron", IRON_DARK)
    if not side_rip_mode:
        carriage_pb.add_box((log_cx + log_r + 0.036, half_l * 0.52, log_cz - 0.02), (0.044, 0.054, log_r * 1.28), "Mat_Prop_Iron", IRON_DARK)

    y_split = -0.04
    _add_fast_log(carriage_pb, (log_cx, y_split, log_cz), (log_cx, half_l + 0.10, log_cz), log_r, "Mat_Prop_Log", WOOD_BARK_TONES[0], WOOD_CUT_END, sides=8)
    y_front = -half_l - 0.10
    front_len = (y_split + 0.02) - y_front
    front_ym = 0.5 * (y_front + y_split + 0.02)
    board_xs = (-0.095, -0.015, 0.065) if side_rip_mode else (-0.085, 0.0, 0.085)
    for pi, px in enumerate(board_xs):
        carriage_pb.add_box((px, front_ym, log_cz), (0.056, front_len, log_r * 1.66), "Mat_Prop_Wood", LUMBER_PLANKS[pi % len(LUMBER_PLANKS)])


def _build_compact_sawmill_sash(
    saw_pb: PartBuilder,
    *,
    half_w: float = 0.30,
    half_h: float = 0.43,
    n_blades: int = 1,
    iron_frame: bool = False,
) -> None:
    """
    Compact `Sawmill_Saw` (`T1..T3`, ZERO rest rotation) with `local_max_z <= half_h + 0.045 <= 0.485u`,
    guaranteeing `>= 0.18u..0.28u` clear air below all tie-beams & saw-bay roofs at `+0.14u` peak upstroke!
    """
    f_mat = "Mat_Prop_Iron" if iron_frame else "Mat_Arch_Timber"
    f_col = IRON_DARK if iron_frame else DARK_OAK
    for sx in (-half_w, half_w):
        saw_pb.add_box((sx, 0.0, 0.0), (0.058, 0.072, half_h * 2.0 + 0.04), f_mat, f_col)
    saw_pb.add_box((0.0, 0.0, half_h), (half_w * 2.0 + 0.10, 0.086, 0.076), f_mat, f_col)
    saw_pb.add_box((0.0, 0.0, -half_h), (half_w * 2.0 + 0.10, 0.086, 0.072), f_mat, f_col)
    if iron_frame:
        saw_pb.add_box((0.0, 0.0, half_h + 0.028), (half_w * 1.1, 0.064, 0.036), "Mat_Prop_Iron", STEEL_GULLET)

    blade_xs = (0.0,) if n_blades == 1 else (-0.085, 0.0, 0.085)
    for bx in blade_xs:
        saw_pb.add_box((bx, 0.015, 0.0), (0.020, 0.105, half_h * 2.0 - 0.08), "Mat_Prop_Iron", STEEL_BRIGHT)
        for ti in range(4):
            tz = -half_h * 0.62 + ti * (half_h * 1.24 / 3.0)
            saw_pb.add_box((bx, -0.044, tz), (0.022, 0.050, 0.048), "Mat_Prop_Iron", STEEL_EDGE, rot_deg=(45.0, 0.0, 0.0))


def _build_inland_flywheel(
    wheel_pb: PartBuilder,
    *,
    mode: str,
    radius: float,
    n_spokes: int = 6,
) -> None:
    """
    Option A Inland `Sawmill_Wheel` (rotates around local `X`, ZERO rest rotation, ZERO river paddles!):
      - `mode="rope_pulley"` (`T1`): Spoked wooden Counterweight & Dual-Flange Rope-Drive Pulley Flywheel (`r=0.44u`)
      - `mode="geared_belt"` (`T2..T3`): Heavy Iron-Rimmed Geared Belt Flywheel (`r=0.56..0.63u`)
      - `mode="steam_iron"` / `"steam_brass"` (`T4..T5`): Cast-Iron & Brass Steam Engine Flywheel (`r=0.60..0.66u`)
    """
    is_steam = mode.startswith("steam_")
    is_brass = mode == "steam_brass"
    hub_r = 0.115 if mode == "rope_pulley" else (0.14 if mode == "geared_belt" else 0.155)
    hub_len = 0.20 if mode == "rope_pulley" else 0.26

    hub_mat = "Mat_Arch_Timber" if mode == "rope_pulley" else "Mat_Prop_Iron"
    hub_col = DARK_OAK if mode == "rope_pulley" else IRON_DARK
    wheel_pb.add_frustum((0.0, 0.0, 0.0), hub_r, hub_r, hub_len, 8, hub_mat, hub_col, rot_deg=(0.0, 90.0, 0.0))
    if is_brass or mode == "geared_belt":
        ring_mat = "Mat_Prop_Gold" if is_brass else "Mat_Prop_Iron"
        ring_col = GOLD_BRASS if is_brass else STEEL_GULLET
        for sx in (-hub_len * 0.38, hub_len * 0.38):
            wheel_pb.add_frustum((sx, 0.0, 0.0), hub_r * 1.14, hub_r * 1.14, 0.038, 8, ring_mat, ring_col, rot_deg=(0.0, 90.0, 0.0))

    spoke_mat = "Mat_Arch_Timber" if mode == "rope_pulley" else ("Mat_Prop_Iron" if is_steam else "Mat_Arch_Timber")
    spoke_col = WARM_OAK if mode == "rope_pulley" else (IRON_DARK if is_steam else DARK_OAK)
    rim_thick = 0.070 if mode == "rope_pulley" else 0.085
    rim_r = radius - rim_thick * 0.5

    for i in range(n_spokes):
        a0 = (2.0 * math.pi * i) / n_spokes
        a1 = (2.0 * math.pi * (i + 1)) / n_spokes
        y0, z0 = math.cos(a0) * rim_r, math.sin(a0) * rim_r
        y1, z1 = math.cos(a1) * rim_r, math.sin(a1) * rim_r
        wheel_pb.add_beam_between((0.0, 0.0, 0.0), (0.0, y0, z0), 0.044, 0.044, spoke_mat, spoke_col, bevel=0.0)

        if mode == "rope_pulley":
            # Grooved dual-flange wooden rope-pulley rim + hemp rope band + oak counterweight block on 2 segments
            for fx_off in (-0.048, 0.048):
                wheel_pb.add_beam_between((fx_off, y0, z0), (fx_off, y1, z1), 0.026, rim_thick, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
            wheel_pb.add_beam_between((0.0, y0 * 0.96, z0 * 0.96), (0.0, y1 * 0.96, z1 * 0.96), 0.068, 0.044, "Mat_Prop_Rope", RAWHIDE_CORD, bevel=0.0)
            if i in (0, 1):
                ym, zm = math.cos((a0 + a1) * 0.5) * (rim_r * 0.74), math.sin((a0 + a1) * 0.5) * (rim_r * 0.74)
                wheel_pb.add_box((0.0, ym, zm), (0.11, 0.14, 0.11), "Mat_Prop_Iron", IRON_DARK, rot_deg=(math.degrees((a0 + a1) * 0.5), 0.0, 0.0))
        elif mode == "geared_belt":
            # Wide iron-rimmed belt pulley drum + cast gear cogs along inner ring
            wheel_pb.add_beam_between((0.0, y0, z0), (0.0, y1, z1), 0.16, rim_thick, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
            oy0, oz0 = math.cos(a0) * radius, math.sin(a0) * radius
            oy1, oz1 = math.cos(a1) * radius, math.sin(a1) * radius
            wheel_pb.add_beam_between((0.0, oy0, oz0), (0.0, oy1, oz1), 0.17, 0.028, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
            ym, zm = math.cos((a0 + a1) * 0.5) * (radius + 0.018), math.sin((a0 + a1) * 0.5) * (radius + 0.018)
            wheel_pb.add_box((-0.065, ym, zm), (0.042, 0.052, 0.052), "Mat_Prop_Iron", STEEL_GULLET, rot_deg=(math.degrees((a0 + a1) * 0.5), 0.0, 0.0))
        else:
            # Heavy machined Cast-Iron & Brass Steam Engine Flywheel
            wheel_pb.add_beam_between((0.0, y0, z0), (0.0, y1, z1), 0.16, rim_thick, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
            oy0, oz0 = math.cos(a0) * radius, math.sin(a0) * radius
            oy1, oz1 = math.cos(a1) * radius, math.sin(a1) * radius
            wheel_pb.add_beam_between((0.0, oy0, oz0), (0.0, oy1, oz1), 0.14, 0.024, "Mat_Prop_Iron", STEEL_EDGE, bevel=0.0)
            if is_brass:
                ym, zm = math.cos((a0 + a1) * 0.5) * (rim_r * 0.92), math.sin((a0 + a1) * 0.5) * (rim_r * 0.92)
                wheel_pb.add_box((0.082, ym, zm), (0.024, 0.042, 0.042), "Mat_Prop_Gold", GOLD_BRASS)


def _build_sawmill_circular_blade(
    blade_pb: PartBuilder,
    *,
    radius: float = 0.40,
    n_teeth: int = 14,
    brass_hub: bool = False,
) -> None:
    """Realistic `0.38u–0.42u` radius toothed circular rip-saw blade (`Sawmill_Blade`, ZERO rest rotation)."""
    blade_pb.add_frustum((0.0, 0.0, 0.0), radius * 0.90, radius * 0.90, 0.024, n_teeth, "Mat_Prop_Iron", STEEL_BRIGHT, rot_deg=(0.0, 90.0, 0.0))
    blade_pb.add_frustum((0.0, 0.0, 0.0), radius * 0.48, radius * 0.48, 0.032, 10, "Mat_Prop_Iron", STEEL_GULLET, rot_deg=(0.0, 90.0, 0.0))
    tooth_r = radius * 0.93
    tooth_sz = (2.0 * math.pi * radius / n_teeth) * 0.52
    for i in range(n_teeth):
        ang = (2.0 * math.pi * i) / n_teeth
        blade_pb.add_box(
            (0.0, math.cos(ang) * tooth_r, math.sin(ang) * tooth_r),
            (0.026, tooth_sz, tooth_sz),
            "Mat_Prop_Iron",
            STEEL_EDGE,
            rot_deg=(math.degrees(ang) + 28.0, 0.0, 0.0),
        )
    hub_mat = "Mat_Prop_Gold" if brass_hub else "Mat_Prop_Iron"
    hub_col = GOLD_BRASS if brass_hub else IRON_DARK
    blade_pb.add_frustum((0.0, 0.0, 0.0), radius * 0.24, radius * 0.24, 0.056, 8, hub_mat, hub_col, rot_deg=(0.0, 90.0, 0.0))


def _add_se_plank_drying_rack(
    pb: PartBuilder,
    stock_pbs: Sequence[PartBuilder],
    *,
    tier: int,
    scx: float = 1.04,
    scy: float = -1.28,
) -> None:
    if tier >= 4:
        pb.add_box((scx, scy, 0.038), (1.04, 0.70, 0.058), "Mat_Arch_Stone", "#8E8A82")
        z_cur = 0.068
    else:
        for sx in (-0.30, 0.30):
            pb.add_box((scx + sx, scy, 0.035), (0.09, 0.66, 0.055), "Mat_Arch_Timber", DARK_OAK)
        z_cur = 0.064

    rack_h = 0.50 if tier <= 3 else 0.54
    post_mat = "Mat_Prop_Iron" if tier >= 5 else "Mat_Arch_Timber"
    post_col = IRON_DARK if tier >= 5 else DARK_OAK
    for sx in (-0.48, 0.48):
        for sy in (-0.30, 0.30):
            pb.add_box((scx + sx, scy + sy, z_cur + rack_h * 0.5), (0.056, 0.056, rack_h), post_mat, post_col)
        pb.add_box((scx + sx, scy, z_cur + rack_h - 0.04), (0.050, 0.64, 0.046), "Mat_Arch_Timber", HONEY_OAK)

    plank_h = 0.044
    bundle_step_z = 2.0 * (plank_h * 1.14) + plank_h + 0.015
    off_y = 0.136
    b_len = 0.74 + tier * 0.015
    b_w = 0.245
    add_universal_lumber_bundle(stock_pbs[0], scx, scy - off_y, z_cur, yaw_deg=0.8, length=b_len, width=b_w, planks=3, plank_h=plank_h)
    add_universal_lumber_bundle(stock_pbs[1], scx, scy + off_y, z_cur, yaw_deg=-0.8, length=b_len, width=b_w, planks=3, plank_h=plank_h)
    add_universal_lumber_bundle(stock_pbs[2], scx, scy - off_y, z_cur + bundle_step_z, yaw_deg=-0.6, length=b_len, width=b_w, planks=3, plank_h=plank_h)
    if tier >= 3:
        add_universal_lumber_bundle(stock_pbs[2], scx, scy + off_y, z_cur + bundle_step_z, yaw_deg=0.6, length=b_len, width=b_w, planks=3, plank_h=plank_h)
        add_universal_lumber_bundle(stock_pbs[3], scx, scy, z_cur + 2.0 * bundle_step_z, yaw_deg=0.4, length=b_len * 0.96, width=b_w * 1.04, planks=3, plank_h=plank_h)
    else:
        add_universal_lumber_bundle(stock_pbs[3], scx, scy + off_y, z_cur + bundle_step_z, yaw_deg=0.6, length=b_len, width=b_w, planks=3, plank_h=plank_h)


def _add_sawdust_steam_boiler(
    pb: PartBuilder,
    em: EmissiveBuilder,
    *,
    bx: float,
    by: float,
    stack_top_z: float,
    master_brass: bool = False,
) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
    """
    Option A (`T4–T5`) Brick-and-Brass Wood-Fired Sawdust Steam Boiler on `+X`:
    - Warm brick firebox cradle + cast-iron firebox door w/ glowing `Emissive_Hearth`
    - Horizontal riveted dark-iron steam boiler drum, brass pressure gauge dial, overhead brass steam pipe
    - Tall brick-and-iron smokestack finishing at `stack_top_z`, returning `(light_hearth_01, chimney_socket)`.
    """
    # Brick masonry boiler cradle (`x in [bx - 0.30, bx + 0.30], y in [by - 0.54, by + 0.54]`)
    pb.add_box((bx, by, 0.26), (0.60, 1.08, 0.52), "Mat_Arch_Brick", WARM_BRICK_OVEN[0])
    pb.add_box((bx, by, 0.54), (0.64, 1.12, 0.06), "Mat_Arch_Stone", STONE_LIGHT)

    # Front `-Y` cast-iron firebox arch + glowing sawdust embers
    fy_front = by - 0.54
    pb.add_box((bx, fy_front - 0.02, 0.28), (0.34, 0.07, 0.30), "Mat_Prop_Iron", IRON_DARK)
    em.add_box((bx, fy_front - 0.04, 0.28), (0.22, 0.04, 0.18), "Emissive_Hearth")
    pb.add_box((bx - 0.11, fy_front - 0.06, 0.28), (0.04, 0.03, 0.22), "Mat_Prop_Gold" if master_brass else "Mat_Prop_Iron", GOLD_BRASS if master_brass else STEEL_GULLET)

    # Horizontal riveted cast-iron cylindrical boiler drum (`z_center = 0.84u`)
    drum_r = 0.27 if not master_brass else 0.29
    pb.add_frustum((bx, by + 0.02, 0.84), drum_r, drum_r, 1.00, 10, "Mat_Prop_Iron", IRON_DARK, rot_deg=(90.0, 0.0, 0.0))
    for ry_band in (-0.32, 0.0, 0.32):
        pb.add_frustum((bx, by + 0.02 + ry_band, 0.84), drum_r * 1.04, drum_r * 1.04, 0.042, 10, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(90.0, 0.0, 0.0))
    # Steam dome + brass pressure gauge + brass steam delivery pipe feeding the flywheel engine cylinder
    pb.add_frustum((bx, by - 0.10, 0.84 + drum_r + 0.10), 0.13, 0.11, 0.20, 8, "Mat_Prop_Gold" if master_brass else "Mat_Prop_Iron", GOLD_BRASS if master_brass else IRON_DARK)
    # Brass pressure gauge facing `-Y`
    pb.add_frustum((bx + 0.14, by - 0.49, 0.98), 0.072, 0.072, 0.04, 8, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(90.0, 0.0, 0.0))
    pb.add_frustum((bx + 0.14, by - 0.515, 0.98), 0.050, 0.050, 0.015, 8, "Mat_Prop_Paper", "#F3EAD4", rot_deg=(90.0, 0.0, 0.0))
    # Overhead brass steam pipe curving from steam dome over to the steam cylinder chest beside `Sawmill_Wheel`
    pb.add_beam_between((bx, by - 0.10, 0.84 + drum_r + 0.16), (bx - 0.38, by + 0.02, 1.24), 0.044, 0.044, "Mat_Prop_Gold", GOLD_BRASS, bevel=0.0)
    pb.add_beam_between((bx - 0.38, by + 0.02, 1.24), (bx - 0.38, by + 0.02, 1.00), 0.044, 0.044, "Mat_Prop_Gold", GOLD_BRASS, bevel=0.0)
    # Horizontal steam engine piston cylinder chest behind the flywheel axle (`x = bx - 0.38 = 1.14`, clear of `Sawmill_Wheel`!)
    pb.add_box((bx - 0.38, by + 0.04, 0.96), (0.16, 0.36, 0.18), "Mat_Prop_Iron", IRON_DARK)

    # Tall brick pedestal + collared iron/brass smokestack at rear of boiler (`sy = by + 0.40`)
    sx_s, sy_s = bx + 0.04, by + 0.38
    base_top = 1.56 if not master_brass else 1.72
    pb.add_box((sx_s, sy_s, base_top * 0.5), (0.40, 0.40, base_top), "Mat_Arch_Brick", WARM_BRICK_OVEN[1])
    pb.add_box((sx_s, sy_s, base_top + 0.04), (0.46, 0.46, 0.08), "Mat_Arch_Stone", STONE_LIGHT)
    flue_h = stack_top_z - (base_top + 0.08)
    pb.add_frustum((sx_s, sy_s, base_top + 0.08 + flue_h * 0.5), 0.135, 0.115, flue_h, 8, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((sx_s, sy_s, stack_top_z - 0.04), 0.155, 0.135, 0.08, 8, "Mat_Prop_Gold" if master_brass else "Mat_Prop_Iron", GOLD_BRASS if master_brass else STEEL_GULLET)
    if master_brass:
        # Brass steam whistle beside stack
        pb.add_frustum((sx_s - 0.18, sy_s - 0.12, base_top + 0.26), 0.036, 0.032, 0.18, 6, "Mat_Prop_Gold", GOLD_BRASS)

    hearth_sock = (round(bx, 4), round(fy_front - 0.18, 4), 0.30)
    chim_sock = (round(sx_s, 4), round(sy_s, 4), round(stack_top_z + 0.03, 4))
    return hearth_sock, chim_sock


def build_sawmill_t1(out_dir: str) -> AssetExportRecord:
    """
    Sawmill Tier 1 (`4x4`, `max_y ~ 2.08u`):
    Open-air pioneer timber frame-saw gantry (`crossbeam top = 2.08u`, lowest guide tie-beam
    underside `= 1.86u` -> `>= 0.21u` clear air above peak `+0.14u` `Sawmill_Saw` upstroke!),
    powered by an elevated spoked wooden Counterweight & Rope-Drive Pulley Flywheel (`Sawmill_Wheel`,
    `r = 0.44u`, `min_z = 0.52u >= 0.45u` cleanly off the dirt!).
    """
    clear_scene()
    pb = PartBuilder(seed=7201)
    wheel_pb = PartBuilder(seed=7202)
    saw_pb = PartBuilder(seed=7203)
    carriage_pb = PartBuilder(seed=7204)
    em = EmissiveBuilder()
    stock_pbs = create_isolated_stock_builders("Stock_Primary", 4, base_seed=7230)
    sockets: dict[str, tuple[float, float, float]] = {}

    cx_s, saw_y, bed_z = -0.06, 0.08, 0.64
    saw_pivot_z = 1.06

    _add_sawmill_clean_yard_ground(pb, cobble_threshold=False, seed=7211)
    _add_clean_sawpit_and_chips(pb, cx_s, saw_y, stone_curb=False, seed=7220)
    _add_sawmill_rail_bed(pb, cx_s, -0.84, 1.08, bed_z, half_gauge=0.20, iron_rails=False, stone_footings=False)

    # Pioneer A-Frame Timber Frame-Saw Gantry (`posts at cx_s ± 0.48`, lowest tie-beam bottom `= 1.86u`, top `= 2.08u`)
    g_half = 0.48
    for sx in (-g_half, g_half):
        pb.add_beam_between((cx_s + sx, saw_y - 0.50, 0.0), (cx_s + sx, saw_y, 2.00), 0.092, 0.086, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((cx_s + sx, saw_y + 0.54, 0.0), (cx_s + sx, saw_y, 2.00), 0.092, 0.086, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_box((cx_s + sx, saw_y, 0.98), (0.070, 0.088, 1.92), "Mat_Arch_Timber", WARM_OAK)
    # Guide tie-beam (`z in [1.86, 1.94]`) & main crown crossbeam (`z in [1.97, 2.08]`)
    pb.add_box((cx_s, saw_y, 1.90), (g_half * 2.0 + 0.16, 0.095, 0.080), "Mat_Arch_Timber", WARM_OAK)
    pb.add_box((cx_s, saw_y, 2.025), (g_half * 2.0 + 0.36, 0.13, 0.110), "Mat_Arch_Timber", DARK_OAK)

    # Elevated `+X` Timber Rope-Drive Frame & Counterweight Pulley Flywheel (`Sawmill_Wheel`, `r = 0.44u`, `wz = 0.98u`)
    wx, wy, wz = 0.94, saw_y, 0.98
    pb.add_box((0.72, wy, 0.06), (0.24, 0.72, 0.12), "Mat_Arch_Timber", DARK_OAK)
    for dy_a in (-0.28, 0.28):
        pb.add_beam_between((0.72, wy + dy_a, 0.10), (0.72, wy, wz), 0.078, 0.072, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    pb.add_beam_between((cx_s + g_half, wy, wz), (wx + 0.06, wy, wz), 0.076, 0.076, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    # Overhead rope-drive guide sheave & taut hemp drive rope connecting pulley frame to gantry top (outside saw sweep!)
    pb.add_frustum((cx_s + g_half + 0.10, wy, 1.98), 0.10, 0.10, 0.05, 8, "Mat_Arch_Timber", HONEY_OAK, rot_deg=(0.0, 90.0, 0.0))
    pb.add_beam_between((wx - 0.10, wy - 0.12, wz + 0.32), (cx_s + g_half + 0.10, wy - 0.06, 1.98), 0.024, 0.024, "Mat_Prop_Rope", RAWHIDE_CORD, bevel=0.0)
    _build_inland_flywheel(wheel_pb, mode="rope_pulley", radius=0.44, n_spokes=6)

    _build_compact_sawmill_carriage(carriage_pb, length=1.26, log_r=0.158, half_gauge=0.20, iron_frame=False)
    _build_compact_sawmill_sash(saw_pb, half_w=0.29, half_h=0.42, n_blades=1, iron_frame=False)

    # NW Ground-Chocked Raw Log Pile, Standing Corner Torch & SE Milled Lumber Stack (`Stock_Primary_1..4`)
    lcx, lcy, llen, r_log = -1.24, 0.56, 1.04, 0.10
    for i, dx in enumerate((-0.21, 0.0, 0.21)):
        _add_fast_log(pb, (lcx + dx, lcy - llen * 0.5, r_log), (lcx + dx, lcy + llen * 0.5, r_log), r_log, "Mat_Prop_Log", WOOD_BARK_TONES[i % len(WOOD_BARK_TONES)], WOOD_CUT_END, sides=8)
    for i, dx in enumerate((-0.105, 0.105)):
        _add_fast_log(pb, (lcx + dx, lcy - llen * 0.46, r_log * 2.65), (lcx + dx, lcy + llen * 0.46, r_log * 2.65), r_log * 0.94, "Mat_Prop_Log", WOOD_BARK_TONES[(2 + i) % len(WOOD_BARK_TONES)], WOOD_CUT_END, sides=8)

    sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, -1.52, -1.42, scale=0.88)
    _add_se_plank_drying_rack(pb, stock_pbs, tier=1, scx=1.06, scy=-1.26)

    _clamp_all_verts_xy(pb, 1.95)
    pb.to_object("Sawmill_T1_Body", smooth_angle_deg=30.0, bake_ground_ao=True)
    wheel_pb.to_object("Sawmill_Wheel", location=(wx, wy, wz), bake_ground_ao=False)
    saw_pb.to_object("Sawmill_Saw", location=(cx_s, saw_y, saw_pivot_z), bake_ground_ao=False)
    carriage_pb.to_object("Sawmill_Carriage", location=(cx_s, saw_y + 0.08, bed_z), bake_ground_ao=False)
    em.to_object("Sawmill_T1_Emissive")
    finalize_stock_builders(stock_pbs, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "sawmill_t1", "building", footprint=(4, 4))


def _build_sawmill_sash_millhouse_tier(out_dir: str, tier: int) -> AssetExportRecord:
    """
    Sawmill `T2` (`max_y ~ 2.44u`) & `T3` (`max_y ~ 2.74u`):
    Human-scale timber-framed Millhouse (`door 0.66..0.68 x 1.38..1.40u`, `eave 1.72..1.78u`) +
    Covered East Saw-Bay (`roof underside >= 2.15u` everywhere — zero collision with `Sawmill_Saw`!) +
    Iron-Rimmed Geared Belt Flywheel (`Sawmill_Wheel`) with wide leather belt housing on `+X`.
    """
    clear_scene()
    pb = PartBuilder(seed=5200 + tier * 4)
    wheel_pb = PartBuilder(seed=5201 + tier * 4)
    saw_pb = PartBuilder(seed=5202 + tier * 4)
    carriage_pb = PartBuilder(seed=5203 + tier * 4)
    em = EmissiveBuilder()
    stock_pbs = create_isolated_stock_builders("Stock_Primary", 4, base_seed=5220 + tier * 10)
    sockets: dict[str, tuple[float, float, float]] = {}

    cx_s, saw_y, bed_z = 0.16, 0.18, 0.64
    saw_pivot_z = 1.07

    _add_sawmill_clean_yard_ground(pb, cobble_threshold=False, seed=7220 + tier)
    _add_clean_sawpit_and_chips(pb, cx_s, saw_y, stone_curb=(tier == 3), seed=7240 + tier)
    _add_pavers(pb, [(-1.12, -0.56, 0.24, 0.17), (-0.34, -0.98, 0.24, 0.17), (0.18, -1.30, 0.24, 0.17)])

    # 1. Human-Scale Timber-Framed Millhouse on West (`x in [-1.72, -0.48], y in [-0.26, +1.36]`)
    mx0, mx1, my0, my1 = (-1.70, -0.48, -0.24, 1.34) if tier == 2 else (-1.74, -0.46, -0.26, 1.40)
    mcx, mcy = 0.5 * (mx0 + mx1), 0.5 * (my0 + my1)
    plinth_h = 0.10 if tier == 2 else 0.12
    z_eave = 1.72 if tier == 2 else 1.78
    z_ridge = 2.40 if tier == 2 else 2.70
    roof_pal = THATCH_GOLDEN if tier == 2 else DARK_CEDAR_SHAKE

    _add_plinth_clean(pb, mx0 - 0.02, mx1 + 0.02, my0 - 0.02, my1 + 0.02, 0.0, plinth_h)
    wall_h = z_eave - plinth_h
    wall_col = WARM_OAK if tier == 2 else CEDAR_PLANK
    pb.add_box((mcx, mcy, plinth_h + wall_h * 0.5), (mx1 - mx0, my1 - my0, wall_h), "Mat_Arch_Timber", wall_col)
    _add_framing_clean(pb, mx0, mx1, my0, my1, plinth_h, z_eave, timber_hex=DARK_OAK)
    pb.add_gable_prism("Y", mx0, mx1, my0, my1, z_eave, z_ridge - 0.02, "Mat_Arch_Timber", wall_col)
    _add_gable_roof_y(pb, mx0, mx1, my0, my1, z_eave - 0.02, z_ridge, shingle_palette=roof_pal, timber_hex=DARK_OAK, overhang=0.14, shingle_w=0.54, n_courses=3)

    _add_door_clean(pb, (mcx - 0.18, my0, plinth_h), 0.66 if tier == 2 else 0.68, 1.38 if tier == 2 else 1.40, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    sockets["light_window_01"] = _add_window_clean(pb, em, (mcx + 0.34, my0, 1.06), 0.36, 0.38, facing="-Y", frame_hex=DARK_OAK, shutter_hex=SHUTTER_GREEN if tier == 3 else None)
    sockets["light_window_02"] = _add_window_clean(pb, em, (mx0, mcy - 0.16, 1.06), 0.40, 0.38, facing="-X", frame_hex=DARK_OAK, shutter_hex=SHUTTER_GREEN if tier == 3 else None)

    # 2. High-Clearance Covered East Saw-Bay (`x in [mx1, +0.88]`, roof underside `>= 2.15u` everywhere!)
    bx0, bx1, by0, by1 = mx1, 0.88, -0.24, 1.34
    z_bay_eave = 2.21 if tier == 2 else 2.26
    z_bay_high = 2.34 if tier == 2 else 2.50
    # Timber clerestory riser wall along `mx1` connecting millhouse roof to high saw-bay roof
    pb.add_box((bx0 + 0.04, 0.5 * (by0 + by1), 0.5 * (z_eave + z_bay_high)), (0.10, by1 - by0, z_bay_high - z_eave), "Mat_Arch_Timber", DARK_OAK)
    for py_p in (by0 + 0.04, 0.55, by1 - 0.04):
        pb.add_box((bx1, py_p, 0.12), (0.22, 0.22, 0.24), "Mat_Arch_Stone", RIVERSTONE_PALETTE[0])
        pb.add_box((bx1, py_p, 0.24 + (z_bay_eave - 0.24) * 0.5), (0.115, 0.115, z_bay_eave - 0.24), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((bx1, 0.5 * (by0 + by1), z_bay_eave - 0.04), (0.12, by1 - by0 + 0.10, 0.08), "Mat_Arch_Timber", DARK_OAK)
    _add_leanto_shingle_slope(
        pb,
        (bx1 + 0.08, by1 + 0.10, z_bay_eave),
        (bx1 + 0.08, by0 - 0.10, z_bay_eave),
        (bx0 + 0.02, by1 + 0.10, z_bay_high),
        (bx0 + 0.02, by0 - 0.10, z_bay_high),
        DARK_CEDAR_SHAKE,
        timber_hex=DARK_OAK,
        n_courses=3,
        shingle_w=0.48,
    )

    # 3. Carriage Rail Bed, Guide Posts (`tie-beam bottom >= 1.92u`) & Animated `Sawmill_Carriage` + `Sawmill_Saw`
    _add_sawmill_rail_bed(pb, cx_s, -0.84, 1.20, bed_z, half_gauge=0.21, iron_rails=(tier == 3), stone_footings=(tier == 3))
    for gx in (cx_s - 0.44, cx_s + 0.44):
        pb.add_box((gx, saw_y, 1.00), (0.09, 0.11, 2.00), "Mat_Arch_Timber", DARK_OAK)
    # Guide tie-beam (`z in [1.92, 2.00]` -> `1.92 - (1.07 + 0.475 + 0.14) = +0.235u >= 0.12u` clear air above peak upstroke!)
    pb.add_box((cx_s, saw_y, 1.96), (0.98, 0.10, 0.08), "Mat_Arch_Timber", DARK_OAK)
    _build_compact_sawmill_carriage(carriage_pb, length=1.28, log_r=0.162, half_gauge=0.21, iron_frame=(tier == 3))
    _build_compact_sawmill_sash(saw_pb, half_w=0.31 if tier == 2 else 0.33, half_h=0.43, n_blades=1 if tier == 2 else 3, iron_frame=(tier == 3))

    # 4. Option A Heavy Iron-Rimmed Geared Belt Flywheel (`Sawmill_Wheel`) + Leather Drive-Belt Housing on `+X`
    wx, wy, wz = (1.30, 0.32, 0.96) if tier == 2 else (1.34, 0.34, 1.02)
    r_wheel = 0.56 if tier == 2 else 0.63
    pb.add_box((1.06, wy, 0.24), (0.28, 0.72, 0.48), "Mat_Arch_Stone", STONE_MID)
    pb.add_box((1.06, wy, 0.50), (0.32, 0.76, 0.05), "Mat_Arch_Stone", STONE_LIGHT)
    # Enclosed tan leather drive-belt guard housing running from flywheel plinth into saw-bay sub-pit
    pb.add_beam_between((1.16, wy, wz - 0.16), (cx_s + 0.44, saw_y, 0.42), 0.16, 0.18, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
    pb.add_beam_between((cx_s + 0.44, wy, wz), (wx + 0.08, wy, wz), 0.09, 0.09, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    _build_inland_flywheel(wheel_pb, mode="geared_belt", radius=r_wheel, n_spokes=6 if tier == 2 else 8)

    # 5. Raw Logs, SE Plank Rack (`Stock_Primary_1..4`) & High Hanging Lanterns (`bottom >= 1.58u`)
    _add_fast_log(pb, (-1.52, -1.24, 0.10), (-0.60, -1.24, 0.10), 0.10, "Mat_Prop_Log", WOOD_BARK_TONES[0], WOOD_CUT_END, sides=8)
    _add_fast_log(pb, (-1.48, -1.03, 0.10), (-0.64, -1.03, 0.10), 0.096, "Mat_Prop_Log", WOOD_BARK_TONES[1], WOOD_CUT_END, sides=8)
    _add_se_plank_drying_rack(pb, stock_pbs, tier=tier, scx=1.04, scy=-1.28)

    sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (mx0 + 0.06, my0 - 0.14, 1.68), scale=0.90)
    sockets["light_lantern_02"] = _add_lantern_clean(pb, em, (bx1, by0 - 0.14, 1.72), scale=0.90)

    _clamp_all_verts_xy(pb, 1.95)
    pb.to_object(f"Sawmill_T{tier}_Body", bake_ground_ao=True)
    wheel_pb.to_object("Sawmill_Wheel", location=(wx, wy, wz), bake_ground_ao=False)
    saw_pb.to_object("Sawmill_Saw", location=(cx_s, saw_y, saw_pivot_z), bake_ground_ao=False)
    carriage_pb.to_object("Sawmill_Carriage", location=(cx_s, saw_y + 0.08, bed_z), bake_ground_ao=False)
    em.to_object(f"Sawmill_T{tier}_Emissive")
    finalize_stock_builders(stock_pbs, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"sawmill_t{tier}", "building", footprint=(4, 4))


def build_sawmill_t2(out_dir: str) -> AssetExportRecord:
    return _build_sawmill_sash_millhouse_tier(out_dir, 2)


def build_sawmill_t3(out_dir: str) -> AssetExportRecord:
    return _build_sawmill_sash_millhouse_tier(out_dir, 3)


def _build_sawmill_steam_tier(out_dir: str, tier: int) -> AssetExportRecord:
    """
    Sawmill `T4` (`max_y ~ 2.98u`) & `T5` (`max_y ~ 3.26u`):
    - `T4`: Half-timbered Cream-Plaster & Dark-Oak Millhouse w/ warm weathered terracotta-cedar roof
      (`WEATHERED_TERRACOTTA_ROOF` — ZERO green/brown camo!).
    - `T5`: Dressed-Limestone, Dark-Oak & Cool Blue-Slate Master Guild Sawmill.
    - `+X` Power: Brick-and-Brass Wood-Fired Sawdust Steam Boiler (`Emissive_Hearth` firebox,
      brass pressure gauge & overhead steam pipe, tall smokestack + `Chimney_Socket` at `+0.03u`)
      driving a heavy Cast-Iron & Brass Steam Flywheel (`Sawmill_Wheel`).
    - Zero-Collision Circular Rip-Saw (`Sawmill_Blade`, `r = 0.40..0.42u`, upper safety/sawdust hood):
      arbor shaft terminates strictly on `+X` (`x >= blade_x + 0.045`) into a cast-iron pillow-block
      pedestal, leaving the `-X` `Sawmill_Carriage` log path 100% unobstructed!
    """
    clear_scene()
    pb = PartBuilder(seed=5210 + tier * 4)
    wheel_pb = PartBuilder(seed=5211 + tier * 4)
    blade_pb = PartBuilder(seed=5212 + tier * 4)
    carriage_pb = PartBuilder(seed=5213 + tier * 4)
    em = EmissiveBuilder()
    stock_pbs = create_isolated_stock_builders("Stock_Primary", 4, base_seed=5240 + tier * 10)
    sockets: dict[str, tuple[float, float, float]] = {}

    is_t5 = tier == 5
    cx_carr = 0.00
    blade_x = 0.27
    blade_y = 0.18
    bed_z = 0.66
    blade_r = 0.42 if is_t5 else 0.40
    blade_z = bed_z + 0.34

    _add_sawmill_clean_yard_ground(pb, cobble_threshold=True, seed=7245 + tier)
    _add_clean_sawpit_and_chips(pb, cx_carr + 0.06, blade_y, stone_curb=True, seed=7250 + tier)

    # 1. Human-Scale Millhouse on West (`x in [-1.78, -0.44], y in [-0.28, +1.44]`)
    mx0, mx1, my0, my1 = (-1.76, -0.44, -0.26, 1.42) if not is_t5 else (-1.80, -0.42, -0.28, 1.46)
    mcx, mcy = 0.5 * (mx0 + mx1), 0.5 * (my0 + my1)
    plinth_h = 0.14 if not is_t5 else 0.16
    z_eave = 1.80 if not is_t5 else 1.88
    z_ridge = 2.62 if not is_t5 else 2.86
    roof_pal = WEATHERED_TERRACOTTA_ROOF if not is_t5 else COOL_SLATE_ROOF

    _add_plinth_clean(pb, mx0 - 0.02, mx1 + 0.02, my0 - 0.02, my1 + 0.02, 0.0, plinth_h, palette=LIMESTONE_PALETTE if is_t5 else RIVERSTONE_PALETTE)
    wall_h = z_eave - plinth_h
    wall_mat = "Mat_Arch_Stone" if is_t5 else "Mat_Arch_Plaster"
    wall_col = LIMESTONE_PALETTE[0] if is_t5 else CREAM_PLASTER
    pb.add_box((mcx, mcy, plinth_h + wall_h * 0.5), (mx1 - mx0, my1 - my0, wall_h), wall_mat, wall_col)
    _add_framing_clean(pb, mx0, mx1, my0, my1, plinth_h, z_eave, y_posts=(mcy,), timber_hex=DARK_OAK, add_braces=True)
    pb.add_gable_prism("Y", mx0, mx1, my0, my1, z_eave, z_ridge - 0.02, wall_mat, wall_col)
    _add_gable_roof_y(pb, mx0, mx1, my0, my1, z_eave - 0.02, z_ridge, shingle_palette=roof_pal, timber_hex=DARK_OAK, overhang=0.14, shingle_w=0.54, n_courses=3)

    _add_door_clean(
        pb, (mcx - 0.22, my0, plinth_h), 0.68 if not is_t5 else 0.74, 1.40 if not is_t5 else 1.42,
        facing="-Y", double_door=is_t5, frame_hex=DARK_OAK, plank_hex=HONEY_OAK,
    )
    sockets["light_window_01"] = _add_window_clean(pb, em, (mcx + 0.34, my0, 1.08), 0.38, 0.40, facing="-Y", frame_hex=DARK_OAK, shutter_hex=SHUTTER_BLUE if is_t5 else SHUTTER_TEAL)
    sockets["light_window_02"] = _add_window_clean(pb, em, (mx0, mcy - 0.26, 1.08), 0.42, 0.40, facing="-X", frame_hex=DARK_OAK, shutter_hex=SHUTTER_BLUE if is_t5 else SHUTTER_TEAL)
    sockets["light_window_03"] = _add_window_clean(pb, em, (mcx, my0, z_eave + 0.34), 0.32, 0.28, facing="-Y", frame_hex=DARK_OAK)

    # 2. Covered East Saw-Bay (`x in [mx1, +0.72]`, eave `>= 1.84u` — wide open over carriage & rip-saw)
    bx0, bx1, by0, by1 = mx1, 0.72, -0.24, 1.40
    z_bay_eave = 1.84 if not is_t5 else 1.92
    z_bay_high = 2.24 if not is_t5 else 2.36
    for py_p in (by0 + 0.04, by1 - 0.04):
        pb.add_box((bx1, py_p, 0.16), (0.22, 0.22, 0.32), "Mat_Arch_Stone", STONE_MID)
        pb.add_box((bx1, py_p, 0.32 + (z_bay_eave - 0.32) * 0.5), (0.11, 0.11, z_bay_eave - 0.32), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((bx1, 0.5 * (by0 + by1), z_bay_eave - 0.04), (0.11, by1 - by0 + 0.10, 0.08), "Mat_Arch_Timber", DARK_OAK)
    _add_leanto_shingle_slope(
        pb,
        (bx1 + 0.06, by1 + 0.10, z_bay_eave),
        (bx1 + 0.06, by0 - 0.10, z_bay_eave),
        (bx0 + 0.02, by1 + 0.10, z_bay_high),
        (bx0 + 0.02, by0 - 0.10, z_bay_high),
        roof_pal,
        timber_hex=DARK_OAK,
        n_courses=3,
        shingle_w=0.48,
    )

    # 3. Zero-Collision Carriage Track, Circular `Sawmill_Blade`, Upper Safety Hood & `+X`-ONLY Pillow-Block Arbor!
    _add_sawmill_rail_bed(pb, cx_carr, -0.82, 1.24, bed_z, half_gauge=0.20, iron_rails=True, stone_footings=True)
    _build_compact_sawmill_carriage(carriage_pb, length=1.28, log_r=0.164, half_gauge=0.20, iron_frame=True, side_rip_mode=True)
    _build_sawmill_circular_blade(blade_pb, radius=blade_r, n_teeth=14, brass_hub=is_t5)

    # Heavy Cast-Iron Pillow-Block Bearing Pedestal strictly on `+X` (`x in [+0.33, +0.52]`, `>= blade_x + 0.06`!)
    ped_x = 0.43
    pb.add_box((ped_x, blade_y, 0.48), (0.18, 0.28, 0.96), "Mat_Prop_Iron", IRON_DARK)
    pb.add_box((ped_x, blade_y, blade_z), (0.20, 0.22, 0.14), "Mat_Prop_Gold" if is_t5 else "Mat_Prop_Iron", GOLD_BRASS if is_t5 else STEEL_GULLET)
    # Drive arbor shaft runs strictly from `x = blade_x + 0.045 = 0.315` Eastward to `Sawmill_Wheel` at `x = 0.95`!
    pb.add_beam_between((blade_x + 0.045, blade_y, blade_z), (1.12, blade_y, blade_z), 0.068, 0.068, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    # Curved Upper Safety & Sawdust Guard Hood suspended from `+X` pedestal above `z >= 1.26u` (clears carriage top `1.14u` by `0.12u`!)
    hood_mat = "Mat_Prop_Gold" if is_t5 else "Mat_Prop_Iron"
    hood_col = GOLD_BRASS if is_t5 else STEEL_GULLET
    pb.add_beam_between((ped_x, blade_y, blade_z + 0.08), (blade_x, blade_y, 1.44), 0.046, 0.046, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    pb.add_box((blade_x, blade_y, 1.44), (0.09, blade_r * 1.55, 0.05), hood_mat, hood_col)
    for sy_h, ang_h in ((-blade_r * 0.68, 32.0), (blade_r * 0.68, -32.0)):
        pb.add_box((blade_x, blade_y + sy_h, 1.35), (0.09, 0.24, 0.042), hood_mat, hood_col, rot_deg=(ang_h, 0.0, 0.0))

    # 4. Cast-Iron & Brass Steam Flywheel (`Sawmill_Wheel`) cleanly centered between `bx1=0.72` and boiler `x>=1.18`!
    wx, wy, wz = 0.96, blade_y, blade_z
    _build_inland_flywheel(wheel_pb, mode="steam_brass" if is_t5 else "steam_iron", radius=0.51 if is_t5 else 0.47, n_spokes=8)

    stack_top_z = 3.23 if is_t5 else 2.95
    hearth_sock, chim_sock = _add_sawdust_steam_boiler(
        pb, em, bx=1.52, by=0.58, stack_top_z=stack_top_z, master_brass=is_t5,
    )
    sockets["light_hearth_01"] = hearth_sock

    # 5. Front-Left Raw Logs, SE Plank Rack (`Stock_Primary_1..4`) & High Hanging Lanterns (`bottom >= 1.60u`)
    _add_fast_log(pb, (-1.54, -1.26, 0.11), (-0.58, -1.26, 0.11), 0.105, "Mat_Prop_Log", WOOD_BARK_TONES[0], WOOD_CUT_END, sides=8)
    _add_fast_log(pb, (-1.50, -1.04, 0.11), (-0.62, -1.04, 0.11), 0.100, "Mat_Prop_Log", WOOD_BARK_TONES[1], WOOD_CUT_END, sides=8)
    _add_se_plank_drying_rack(pb, stock_pbs, tier=tier, scx=1.04, scy=-1.30)

    l_hex = GOLD_BRASS if is_t5 else IRON_DARK
    sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (mx0 + 0.06, my0 - 0.14, 1.72), iron_hex=l_hex, scale=0.92)
    sockets["light_lantern_02"] = _add_lantern_clean(pb, em, (bx1, by0 - 0.14, 1.74), iron_hex=l_hex, scale=0.92)

    _clamp_all_verts_xy(pb, 1.95)
    pb.to_object(f"Sawmill_T{tier}_Body", bake_ground_ao=True)
    wheel_pb.to_object("Sawmill_Wheel", location=(wx, wy, wz), bake_ground_ao=False)
    blade_pb.to_object("Sawmill_Blade", location=(blade_x, blade_y, blade_z), bake_ground_ao=False)
    carriage_pb.to_object("Sawmill_Carriage", location=(cx_carr, blade_y + 0.06, bed_z), bake_ground_ao=False)
    _add_named_empty("Chimney_Socket", chim_sock)
    em.to_object(f"Sawmill_T{tier}_Emissive")
    finalize_stock_builders(stock_pbs, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"sawmill_t{tier}", "building", footprint=(4, 4))


def build_sawmill_t4(out_dir: str) -> AssetExportRecord:
    return _build_sawmill_steam_tier(out_dir, 4)


def build_sawmill_t5(out_dir: str) -> AssetExportRecord:
    return _build_sawmill_steam_tier(out_dir, 5)


# ===========================================================================
# 3. STONEMASON TIERS `stonemason_t1..t5` (4x4, Monotonic 1.74 -> 3.18u!)
# ===========================================================================


def _add_stonemason_raw_boulder_pile(pb: PartBuilder, rcx: float, rcy: float, z0: float = 0.015, *, count: int = 3, seed_offset: int = 0) -> None:
    specs = (
        (-0.16, -0.10, 0.00, 0.195, 0.98, 18.0, 4.0, 0),
        (0.18, -0.08, 0.00, 0.185, 1.04, -36.0, -3.5, 2),
        (-0.04, 0.16, 0.00, 0.190, 0.95, 74.0, 3.0, 1),
        (0.03, 0.02, 0.145, 0.170, 1.02, -58.0, 5.5, 3),
    )
    for ox, oy, oz, rad, hsc, yaw, tilt, si in specs[:count]:
        add_universal_raw_boulder(
            pb, rcx + ox, rcy + oy, z0 + oz, radius=rad, height_scale=hsc,
            yaw_deg=yaw + seed_offset * 19.0, tilt_deg=tilt,
            shape_idx=si + seed_offset, hex_color=RAW_BOULDER_TONES[(si + seed_offset) % len(RAW_BOULDER_TONES)],
        )


def _add_stonemason_t1_wall_run(pb: PartBuilder, x0: float, y0: float, x1: float, y1: float, course_counts: tuple[int, ...], *, thick: float = 0.26, bh: float = 0.18, seed: int = 1) -> None:
    dx, dy = x1 - x0, y1 - y0
    span = math.hypot(dx, dy)
    ang = math.degrees(math.atan2(dy, dx))
    ux, uy = dx / span, dy / span
    max_n = max(course_counts)
    blen = span / max_n
    for ci, count in enumerate(course_counts):
        z_c = 0.010 + ci * (bh + 0.004)
        stagger = (blen * 0.48) if (ci % 2 == 1) else 0.0
        segments: list[tuple[float, float]] = []
        if stagger > 0.08:
            segments.append((0.0, stagger - 0.014))
        for bi in range(count):
            d0 = stagger + bi * blen
            d1 = min(span, d0 + blen - 0.014)
            if d1 - d0 >= 0.12:
                segments.append((d0, d1))
        for bi, (d0, d1) in enumerate(segments):
            dm = 0.5 * (d0 + d1)
            col = _SMN_WALL_STONE_TONES[(ci * 3 + bi + seed) % len(_SMN_WALL_STONE_TONES)]
            pb.add_box((x0 + ux * dm, y0 + uy * dm, z_c + bh * 0.5), (d1 - d0, thick, bh), "Mat_Arch_Stone", col, rot_deg=(0.0, 0.0, ang), bevel=0.012, jitter=0.004)


def _add_stonemason_courtyard_ground(pb: PartBuilder, *, cobble_walk: bool = False, seed: int = 8840) -> None:
    _add_feathered_dirt_lobe(pb, -0.06, 0.18, 1.62, 1.48, yaw_deg=2.0, seed=seed, center_hex=_SMN_T1_YARD_DIRT, z_top=0.012)
    _add_feathered_dirt_lobe(pb, -0.14, -1.04, 1.38, 0.76, yaw_deg=-1.0, seed=seed + 1, center_hex=DIRT_CENTER_A, z_top=0.013)
    if cobble_walk:
        _add_curved_flagstone_patio(
            pb,
            lobes=((-0.24, -1.06, 0.68, 0.68), (-0.42, -0.22, 0.92, 0.56)),
            seed=seed + 7,
        )


def _add_stonemason_outer_wall(pb: PartBuilder, *, tier: int, gate_x0: float = -0.74, gate_x1: float = 0.44) -> None:
    """
    Outer `±1.74u` dressed stone perimeter wall.
    On `T5`, the front Carved Stone Entrance Arch has `arch_pier_h = 1.66u >= 1.62u`
    (fixing the old `1.38u` head-clipping gate lintel!).
    """
    w_lim = 1.74
    if tier == 2:
        for px, py in ((-w_lim, w_lim), (w_lim, w_lim), (-w_lim, -1.46)):
            pb.add_box((px, py, 0.48), (0.34, 0.34, 0.96), "Mat_Arch_Stone", _SMN_T1_DRESSED_B)
            pb.add_box((px, py, 1.00), (0.38, 0.38, 0.08), "Mat_Arch_Stone", _SMN_T1_DRESSED_C)
        _add_stonemason_t1_wall_run(pb, -1.56, w_lim, 1.56, w_lim, (8, 7, 6, 5), thick=0.26, bh=0.18, seed=31)
        _add_stonemason_t1_wall_run(pb, -w_lim, 1.56, -w_lim, -1.28, (7, 6, 5, 4), thick=0.26, bh=0.18, seed=37)
        _add_stonemason_t1_wall_run(pb, w_lim, 1.56, w_lim, -0.36, (5, 4, 3), thick=0.26, bh=0.18, seed=41)
        return

    wall_h = 0.56 if tier == 3 else (0.62 if tier == 4 else 0.68)
    pier_h = wall_h + 0.18
    thick = 0.24

    def _wall_seg(x0: float, y0: float, x1: float, y1: float, *, h_override: float | None = None) -> None:
        wh = h_override if h_override is not None else wall_h
        dx, dy = x1 - x0, y1 - y0
        ln = math.hypot(dx, dy)
        if ln < 0.08:
            return
        yaw = math.degrees(math.atan2(dy, dx))
        cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
        if wh <= 0.22:
            pb.add_box((cx, cy, wh * 0.5), (ln, thick, wh), "Mat_Arch_Stone", _SMN_T1_DRESSED_B, rot_deg=(0, 0, yaw))
            pb.add_box((cx, cy, wh + 0.02), (ln, thick + 0.04, 0.04), "Mat_Arch_Stone", _SMN_T1_DRESSED_C, rot_deg=(0, 0, yaw))
            return
        pb.add_box((cx, cy, 0.08), (ln, thick + 0.04, 0.16), "Mat_Arch_Stone", _SMN_T1_DRESSED_D, rot_deg=(0, 0, yaw))
        pb.add_box((cx, cy, 0.16 + (wh - 0.20) * 0.5), (ln, thick, wh - 0.20), "Mat_Arch_Stone", _SMN_T1_DRESSED_A, rot_deg=(0, 0, yaw))
        pb.add_box((cx, cy, wh - 0.02), (ln, thick + 0.05, 0.065), "Mat_Arch_Stone", _SMN_T1_DRESSED_C, rot_deg=(0, 0, yaw))

    se_east_y = -0.46
    _wall_seg(-w_lim, w_lim, w_lim, w_lim)
    _wall_seg(-w_lim, -w_lim, -w_lim, w_lim)
    _wall_seg(w_lim, se_east_y, w_lim, w_lim)
    _wall_seg(-w_lim, -w_lim, gate_x0, -w_lim)
    _wall_seg(w_lim, -w_lim, w_lim, se_east_y, h_override=0.16)
    _wall_seg(gate_x1, -w_lim, w_lim, -w_lim, h_override=0.16)

    for px, py, ph in ((-w_lim, w_lim, pier_h), (w_lim, w_lim, pier_h), (-w_lim, -w_lim, pier_h), (w_lim, se_east_y, wall_h + 0.10), (w_lim, -w_lim, 0.28)):
        pb.add_box((px, py, ph * 0.5), (0.32, 0.32, ph), "Mat_Arch_Stone", _SMN_T1_DRESSED_B)
        pb.add_box((px, py, ph + 0.035), (0.36, 0.36, 0.07), "Mat_Arch_Stone", _SMN_T1_DRESSED_C)

    if tier < 5:
        gp_h = pier_h + 0.14
        for gx in (gate_x0, gate_x1):
            pb.add_box((gx, -w_lim, gp_h * 0.5), (0.32, 0.32, gp_h), "Mat_Arch_Stone", _SMN_T1_DRESSED_B)
            pb.add_box((gx, -w_lim, gp_h + 0.04), (0.36, 0.36, 0.08), "Mat_Arch_Stone", _SMN_T1_DRESSED_C)
    else:
        # True Human-Scale Carved Stone Entrance Arch (`arch_pier_h = 1.66u >= 1.62u`, crown `~ 2.04u`)!
        xm = 0.5 * (gate_x0 + gate_x1)
        span = gate_x1 - gate_x0
        arch_pier_h = 1.66
        for gx in (gate_x0, gate_x1):
            pb.add_box((gx, -w_lim, 0.09), (0.36, 0.36, 0.18), "Mat_Arch_Stone", _SMN_T1_DRESSED_D)
            pb.add_box((gx, -w_lim, arch_pier_h * 0.5), (0.30, 0.32, arch_pier_h), "Mat_Arch_Stone", _SMN_T1_DRESSED_B)
            pb.add_box((gx, -w_lim, arch_pier_h + 0.04), (0.36, 0.36, 0.08), "Mat_Arch_Stone", _SMN_T1_DRESSED_C)
        n_v = 7
        rx = span * 0.5
        rz = 0.34
        for vi in range(n_v):
            tm = math.pi * ((vi + 0.5) / n_v)
            vx = xm - math.cos(tm) * rx
            vz = arch_pier_h + 0.05 + math.sin(tm) * rz
            is_key = vi == n_v // 2
            pb.add_box(
                (vx, -w_lim, vz),
                ((span / n_v) * (1.16 if is_key else 1.04), 0.32 if is_key else 0.28, 0.22 if is_key else 0.17),
                "Mat_Arch_Stone",
                _SMN_T1_DRESSED_C if is_key else _SMN_WALL_STONE_TONES[vi % len(_SMN_WALL_STONE_TONES)],
                rot_deg=(0.0, math.degrees(tm) - 90.0, 0.0),
            )


def _add_banker_workbench(pb: PartBuilder, wx: float, wy: float, *, top_z: float = 0.76) -> None:
    """True waist-high (`0.76u`) heavy oak Banker Mason's Workbench w/ dressed block, chisels & mallet."""
    _add_cooling_counter(pb, wx, wy, 1.06, 0.50, top_z, timber_hex=WARM_OAK, leg_hex=DARK_OAK)
    add_universal_cut_stone_block(pb, wx - 0.10, wy, top_z, sx=0.58, sy=0.28, sz=0.20, hex_color=CUT_STONE_TONES[0])
    pb.add_box((wx + 0.34, wy - 0.08, top_z + 0.016), (0.19, 0.032, 0.026), "Mat_Prop_Iron", STEEL_BRIGHT, rot_deg=(0, 0, 22.0))
    pb.add_box((wx + 0.06, wy - 0.02, top_z + 0.214), (0.17, 0.028, 0.024), "Mat_Prop_Iron", STEEL_EDGE, rot_deg=(0, 0, -14.0))
    pb.add_frustum((wx + 0.36, wy + 0.11, top_z + 0.046), 0.048, 0.042, 0.10, 6, "Mat_Arch_Timber", HONEY_OAK, rot_deg=(90.0, 0.0, 18.0))


def _add_stone_cutting_frame_saw(pb: PartBuilder, cx: float, cy: float, *, yaw_deg: float = 0.0) -> None:
    """2-man timber Stone-Cutting Frame Saw slicing a dressed quarry slab on heavy oak trestles."""
    rot = (0.0, 0.0, yaw_deg)
    pb.add_box((cx, cy, 0.22), (0.72, 0.42, 0.44), "Mat_Arch_Timber", DARK_OAK, rot_deg=rot)
    add_universal_cut_stone_block(pb, cx, cy, 0.44, yaw_deg=yaw_deg, sx=0.62, sy=0.34, sz=0.24, hex_color=CUT_STONE_TONES[1])
    # Wooden H-frame stone saw resting in a central kerf cut across the slab
    pb.add_box((cx, cy, 0.64), (0.022, 0.86, 0.14), "Mat_Prop_Iron", STEEL_BRIGHT, rot_deg=rot)
    for sy_s in (-0.44, 0.44):
        rad = math.radians(yaw_deg)
        px = cx - math.sin(rad) * sy_s
        py = cy + math.cos(rad) * sy_s
        pb.add_box((px, py, 0.74), (0.055, 0.065, 0.42), "Mat_Arch_Timber", HONEY_OAK, rot_deg=rot)
    pb.add_box((cx, cy, 0.92), (0.052, 0.92, 0.055), "Mat_Arch_Timber", WARM_OAK, rot_deg=rot)


def _populate_clean_cut_stone_stocks(stock_pbs: Sequence[PartBuilder], scx: float = 1.02, scy: float = -1.16, z0: float = 0.064, *, capstone: bool = False) -> None:
    bw, bd, bh = 0.38, 0.24, 0.176
    step_z = bh + 0.010
    add_universal_cut_stone_block(stock_pbs[0], scx - 0.205, scy - 0.135, z0, yaw_deg=0.8, sx=bw, sy=bd, sz=bh, hex_color=CUT_STONE_TONES[0])
    add_universal_cut_stone_block(stock_pbs[0], scx + 0.205, scy - 0.135, z0, yaw_deg=-1.0, sx=bw, sy=bd, sz=bh, hex_color=CUT_STONE_TONES[1])
    add_universal_cut_stone_block(stock_pbs[1], scx - 0.205, scy + 0.135, z0, yaw_deg=-0.6, sx=bw, sy=bd, sz=bh, hex_color=CUT_STONE_TONES[2])
    add_universal_cut_stone_block(stock_pbs[1], scx + 0.205, scy + 0.135, z0, yaw_deg=1.0, sx=bw, sy=bd, sz=bh, hex_color=CUT_STONE_TONES[0])
    add_universal_cut_stone_block(stock_pbs[2], scx - 0.255, scy, z0 + step_z, yaw_deg=90.4, sx=bw, sy=0.22, sz=bh, hex_color=CUT_STONE_TONES[1])
    add_universal_cut_stone_block(stock_pbs[2], scx, scy, z0 + step_z, yaw_deg=89.5, sx=bw, sy=0.22, sz=bh, hex_color=CUT_STONE_TONES[2])
    add_universal_cut_stone_block(stock_pbs[2], scx + 0.255, scy, z0 + step_z, yaw_deg=90.6, sx=bw, sy=0.22, sz=bh, hex_color=CUT_STONE_TONES[0])
    add_universal_cut_stone_block(stock_pbs[3], scx - 0.200, scy, z0 + step_z * 2.0, yaw_deg=0.6, sx=bw, sy=bd, sz=bh, hex_color=CUT_STONE_TONES[0])
    add_universal_cut_stone_block(stock_pbs[3], scx + 0.200, scy, z0 + step_z * 2.0, yaw_deg=-0.8, sx=bw, sy=bd, sz=bh, hex_color=CUT_STONE_TONES[3])
    if capstone:
        add_universal_cut_stone_block(stock_pbs[3], scx, scy, z0 + step_z * 3.0, yaw_deg=0.5, sx=bw, sy=bd, sz=bh * 0.94, hex_color=CUT_STONE_TONES[2])


def _add_stone_pallet(pb: PartBuilder, cx: float = 1.02, cy: float = -1.16) -> float:
    pb.add_box((cx, cy, 0.036), (1.02, 0.72, 0.056), "Mat_Prop_Wood", HONEY_OAK)
    for sx in (-0.36, 0.0, 0.36):
        pb.add_box((cx + sx, cy, 0.014), (0.09, 0.68, 0.028), "Mat_Arch_Timber", DARK_OAK)
    return 0.064


def _add_sheerlegs_or_jib_crane(
    pb: PartBuilder,
    cx: float,
    cy: float,
    *,
    mode: str,
    peak_z: float,
) -> None:
    """
    Stone-lifting hoist progression:
      - `mode="sheerlegs"` (`T2..T3`): Braced A-frame chain sheerlegs gantry hoisting a stone block
      - `mode="jib"` (`T4`): Timber-and-Iron Swiveling Jib Crane reaching `peak_z = 2.88u`
      - `mode="master_gantry"` (`T5`): Counterweighted Iron- & Brass-Sheaved Master Jib Crane reaching `peak_z = 3.18u`
    """
    if mode == "sheerlegs":
        for sx in (-0.48, 0.48):
            for sy in (-0.34, 0.34):
                pb.add_box((cx + sx, cy + sy, 0.09), (0.20, 0.20, 0.18), "Mat_Arch_Stone", STONE_MID)
                pb.add_beam_between((cx + sx, cy + sy, 0.15), (cx + sx, cy, peak_z - 0.06), 0.084, 0.080, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((cx - 0.58, cy, peak_z - 0.05), (cx + 0.58, cy, peak_z - 0.05), 0.095, 0.095, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
        pb.add_beam_between((cx, cy, peak_z - 0.08), (cx, cy, 1.18), 0.030, 0.030, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
        for sx_t in (-0.20, 0.20):
            pb.add_beam_between((cx, cy, 1.18), (cx + sx_t, cy, 0.94), 0.028, 0.028, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
        add_universal_cut_stone_block(pb, cx, cy, 0.75, sx=0.44, sy=0.28, sz=0.23, hex_color=CUT_STONE_TONES[2])
        return

    is_master = mode == "master_gantry"
    # Heavy masonry crane foundation pedestal + vertical mast (`mast_x = cx + 0.16, mast_y = cy + 0.22`)
    mx, my = cx + 0.18, cy + 0.20
    pb.add_box((mx, my, 0.18), (0.58, 0.58, 0.36), "Mat_Arch_Stone", STONE_MID)
    pb.add_box((mx, my, 0.38), (0.64, 0.64, 0.06), "Mat_Arch_Stone", STONE_LIGHT)
    mast_top = peak_z - 0.22
    pb.add_box((mx, my, 0.40 + (mast_top - 0.40) * 0.5), (0.14, 0.14, mast_top - 0.40), "Mat_Arch_Timber", DARK_OAK)
    for dx_b, dy_b in ((-0.28, 0.0), (0.0, -0.28), (0.0, 0.26)):
        pb.add_beam_between((mx + dx_b, my + dy_b, 0.40), (mx, my, 1.18), 0.070, 0.070, "Mat_Arch_Timber", WARM_OAK, bevel=0.0)
    # Iron winch drum + gear wheel on mast base
    pb.add_frustum((mx - 0.12, my, 0.92), 0.16, 0.16, 0.05, 8, "Mat_Prop_Gold" if is_master else "Mat_Prop_Iron", GOLD_BRASS if is_master else IRON_DARK, rot_deg=(0.0, 90.0, 0.0))

    # Rising angled crane jib boom reaching `(tip_x, tip_y, peak_z - 0.06)` + brass/iron pulley sheave at `peak_z`!
    tip_x, tip_y = cx - 0.36, cy - 0.36
    pb.add_beam_between((mx, my, 1.48), (tip_x, tip_y, peak_z - 0.08), 0.10, 0.10, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
    # Iron tension tie-rods from mast top to boom tip
    pb.add_beam_between((mx, my, mast_top), (tip_x, tip_y, peak_z - 0.08), 0.036, 0.036, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    if is_master:
        # Rear stone counterweight arm balancing the master jib
        pb.add_beam_between((mx, my, mast_top - 0.18), (mx + 0.24, my + 0.34, mast_top - 0.10), 0.075, 0.075, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_box((mx + 0.24, my + 0.34, mast_top - 0.26), (0.24, 0.22, 0.22), "Mat_Arch_Stone", STONE_DARK)
    # Pulley head sheave crowning at exact `peak_z`
    sheave_mat = "Mat_Prop_Gold" if is_master else "Mat_Prop_Iron"
    sheave_col = GOLD_BRASS if is_master else STEEL_GULLET
    pb.add_frustum((tip_x, tip_y, peak_z - 0.08), 0.08, 0.08, 0.06, 8, sheave_mat, sheave_col, rot_deg=(90.0, 0.0, 45.0))
    # Hoist chain & iron scissor tongs holding a carved ashlar block suspended at `z = 1.05u`
    pb.add_beam_between((tip_x, tip_y, peak_z - 0.10), (tip_x, tip_y, 1.46), 0.028, 0.028, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    for sx_t in (-0.18, 0.18):
        pb.add_beam_between((tip_x, tip_y, 1.46), (tip_x + sx_t, tip_y, 1.22), 0.028, 0.028, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    add_universal_cut_stone_block(pb, tip_x, tip_y, 1.02, sx=0.46, sy=0.30, sz=0.24, hex_color=CUT_STONE_TONES[0])


def _add_stone_forge_flue(pb: PartBuilder, cx: float, cy: float, z0: float, z_top: float, *, w: float = 0.36, d: float = 0.36) -> tuple[float, float, float]:
    """Dressed-stone mason's tool-tempering forge chimney finishing at `z_top`; returns `Chimney_Socket` `(cx, cy, z_top + 0.03)`."""
    pot_h, cap_h = 0.14, 0.08
    z_shaft_top = z_top - pot_h - cap_h
    shaft_h = max(0.30, z_shaft_top - z0)
    pb.add_box((cx, cy, z0 + shaft_h * 0.5), (w, d, shaft_h), "Mat_Arch_Stone", RIVERSTONE_PALETTE[1])
    pb.add_box((cx, cy, z_shaft_top - 0.12), (w * 0.94, d * 0.94, 0.22), "Mat_Arch_Stone", _SMN_T1_DRESSED_B)
    pb.add_box((cx, cy, z_shaft_top + cap_h * 0.5), (w + 0.10, d + 0.10, cap_h), "Mat_Arch_Stone", STONE_LIGHT)
    pb.add_frustum((cx, cy, z_shaft_top + cap_h + pot_h * 0.5), 0.095, 0.082, pot_h, 6, "Mat_Arch_Stone", _SMN_T1_DRESSED_C)
    return (round(cx, 4), round(cy, 4), round(z_top + 0.03, 4))


def _add_fluted_column_drum(pb: PartBuilder, x: float, y: float, z0: float, *, radius: float = 0.18, height: float = 0.40) -> None:
    pb.add_frustum((x, y, z0 + height * 0.5), radius * 0.94, radius * 0.94, height, 8, "Mat_Arch_Stone", MARBLE_BRIGHT)
    for fi in range(6):
        ang = fi * (math.pi / 3.0)
        pb.add_box(
            (x + math.cos(ang) * radius * 0.88, y + math.sin(ang) * radius * 0.88, z0 + height * 0.5),
            (radius * 0.28, radius * 0.28, height * 0.98),
            "Mat_Arch_Stone",
            MARBLE_WHITE,
            rot_deg=(0.0, 0.0, math.degrees(ang)),
        )


def build_stonemason_t1(out_dir: str) -> AssetExportRecord:
    """
    Stonemason Tier 1 (`4x4`, `max_y ~ 1.76u`):
    Stepped outer Cut-Stone L-Wall yard (`±1.74u`) with a pitched 4-pole pioneer canvas chisel
    shelter (`valance >= 1.56u, ridge = 1.76u`) protecting the `0.76u` waist-high Banker Workbench!
    """
    clear_scene()
    pb = PartBuilder(seed=8801)
    em = EmissiveBuilder()
    stock_pbs = create_isolated_stock_builders("Stock_Primary", 4, base_seed=8860)
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_stonemason_courtyard_ground(pb, cobble_walk=False, seed=8802)

    pb.add_box((-1.74, 1.74, 0.52), (0.34, 0.34, 1.04), "Mat_Arch_Stone", _SMN_T1_DRESSED_B)
    pb.add_box((-1.74, 1.74, 1.08), (0.38, 0.38, 0.08), "Mat_Arch_Stone", _SMN_T1_DRESSED_C)
    _add_stonemason_t1_wall_run(pb, -1.56, 1.74, 1.74, 1.74, (8, 7, 6, 4, 2), thick=0.26, bh=0.18, seed=11)
    _add_stonemason_t1_wall_run(pb, -1.74, 1.56, -1.74, -1.16, (7, 6, 5, 3, 2), thick=0.26, bh=0.18, seed=23)

    # Pitched 4-Pole Pioneer Canvas Chisel Canopy (`eave = 1.63u, valance bottom = 1.56u, ridge = 1.76u`)
    _add_pioneer_canvas_tarp(
        pb, -1.24, 0.48, 0.08, 1.38,
        z_eave=1.63, z_ridge=1.76, ridge_axis="X",
        canvas_a=CANVAS_OAT, canvas_b=CANVAS_CREAM, valance_h=0.07,
    )
    _add_banker_workbench(pb, -0.34, 0.68, top_z=0.76)

    pb.add_box((-1.16, 1.24, 0.13), (0.52, 0.32, 0.24), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((-1.16, 1.24, 0.22), (0.42, 0.22, 0.05), "Mat_Arch_Stone", "#C7C4B8")
    _add_stonemason_raw_boulder_pile(pb, 1.08, 0.66, 0.015, count=4, seed_offset=0)

    sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, -0.92, -1.52, scale=0.88)
    _populate_clean_cut_stone_stocks(stock_pbs, 1.02, -1.16, 0.015, capstone=False)

    _clamp_all_verts_xy(pb, 1.95)
    pb.to_object("Stonemason_T1_Body", smooth_angle_deg=30.0, bake_ground_ao=True)
    em.to_object("Stonemason_T1_Emissive")
    finalize_stock_builders(stock_pbs, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stonemason_t1", "building", footprint=(4, 4))


def build_stonemason_t2(out_dir: str) -> AssetExportRecord:
    """
    Stonemason Tier 2 (`4x4`, `max_y ~ 2.20u`):
    Recognizable 3-walled Timber Banker Mason's Shed (`eave = 1.66u >= 1.62u`, `ridge = 2.20u`,
    rear mason tool-rack wall, `0.76u` banker workbench, 2-man stone-cutting frame saw) +
    A-frame chain sheerlegs hoist (`apex = 2.04u`) on `+X`.
    """
    clear_scene()
    pb = PartBuilder(seed=5302)
    em = EmissiveBuilder()
    stock_pbs = create_isolated_stock_builders("Stock_Primary", 4, base_seed=5320)
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_stonemason_courtyard_ground(pb, cobble_walk=False, seed=8822)
    _add_stonemason_outer_wall(pb, tier=2)

    # 1. Recognizable 3-Walled Timber Banker Mason's Shed (`x in [-1.52, +0.34], y in [0.28, 1.52]`)
    sx0, sx1, sy0, sy1 = -1.52, 0.34, 0.28, 1.52
    scx, scy = 0.5 * (sx0 + sx1), 0.5 * (sy0 + sy1)
    z_eave, z_ridge = 1.68, 2.16
    _add_plinth_clean(pb, sx0 - 0.02, sx1 + 0.02, sy0 - 0.02, sy1 + 0.02, 0.0, 0.08)
    # Rear (`+Y`) and West (`-X`) timber plank walls + half-height East tool-rail wall; wide open South front bay!
    pb.add_box((scx, sy1 - 0.04, 0.08 + (z_eave - 0.08) * 0.5), (sx1 - sx0, 0.08, z_eave - 0.08), "Mat_Arch_Timber", WARM_OAK)
    pb.add_box((sx0 + 0.04, scy, 0.08 + (z_eave - 0.08) * 0.5), (0.08, sy1 - sy0, z_eave - 0.08), "Mat_Arch_Timber", WARM_OAK)
    pb.add_box((sx1 - 0.04, scy, 0.44), (0.08, sy1 - sy0, 0.72), "Mat_Arch_Timber", WARM_OAK)
    for px in (sx0 + 0.04, sx1 - 0.04):
        for py in (sy0 + 0.04, sy1 - 0.04):
            pb.add_box((px, py, z_eave * 0.5), (0.11, 0.11, z_eave), "Mat_Arch_Timber", DARK_OAK)
    # Front lintel beam at `z in [1.63, 1.72]` (`underside = 1.63u >= 1.62u`!)
    pb.add_box((scx, sy0 + 0.04, z_eave - 0.01), (sx1 - sx0 + 0.08, 0.11, 0.10), "Mat_Arch_Timber", DARK_OAK)
    pb.add_gable_prism("X", sx0, sx1, sy0, sy1, z_eave, z_ridge - 0.02, "Mat_Arch_Timber", WARM_OAK)
    _add_gable_roof_clean(pb, sx0, sx1, sy0, sy1, z_eave - 0.02, z_ridge, shingle_palette=DARK_CEDAR_SHAKE, timber_hex=DARK_OAK, overhang=0.12, shingle_w=0.48, n_courses=3)

    # Rear mason's tool-board (iron L-squares, chisels & parchment blueprint)
    pb.add_box((scx - 0.32, sy1 - 0.09, 1.18), (0.48, 0.03, 0.30), "Mat_Prop_Paper", "#EADBC0")
    pb.add_box((scx + 0.34, sy1 - 0.09, 1.24), (0.28, 0.03, 0.04), "Mat_Prop_Iron", STEEL_BRIGHT)
    pb.add_box((scx + 0.46, sy1 - 0.09, 1.12), (0.04, 0.03, 0.26), "Mat_Prop_Iron", STEEL_BRIGHT)

    # `0.76u` Banker Workbench inside shed + 2-Man Stone-Cutting Frame Saw at shed apron
    _add_banker_workbench(pb, -0.82, 0.88, top_z=0.76)
    _add_stone_cutting_frame_saw(pb, -0.02, 0.04, yaw_deg=8.0)

    # 2. A-Frame Chain Sheerlegs Hoist (`+X`, `apex = 2.02u`) + Raw Quarry Boulders
    _add_sheerlegs_or_jib_crane(pb, 1.02, 0.72, mode="sheerlegs", peak_z=2.02)
    _add_stonemason_raw_boulder_pile(pb, 1.12, -0.06, 0.015, count=3, seed_offset=1)

    sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (sx1 - 0.04, sy0 - 0.12, 1.68), scale=0.90)
    pallet_z = _add_stone_pallet(pb, 1.02, -1.16)
    _populate_clean_cut_stone_stocks(stock_pbs, 1.02, -1.16, pallet_z)

    _clamp_all_verts_xy(pb, 1.95)
    pb.to_object("Stonemason_T2_Body", bake_ground_ao=True)
    em.to_object("Stonemason_T2_Emissive")
    finalize_stock_builders(stock_pbs, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stonemason_t2", "building", footprint=(4, 4))


def _build_stonemason_guild_tier(out_dir: str, tier: int) -> AssetExportRecord:
    """
    Stonemason `T3` (`max_y ~ 2.58u`), `T4` (`max_y ~ 2.88u`), & `T5` (`max_y ~ 3.18u`):
    - Human-scale guildhalls (`doors 0.66..0.74 x 1.38..1.42u`, `eaves/lintels >= 1.66..1.80u`).
    - Explicit `Chimney_Socket` (`+0.03u`) above the stone forge chimney on `T3..T5`.
    - Ascending block-lifting crane progression (`sheerlegs 2.20u` -> `jib 2.88u` -> `master_gantry 3.18u`).
    """
    clear_scene()
    pb = PartBuilder(seed=5300 + tier)
    em = EmissiveBuilder()
    stock_pbs = create_isolated_stock_builders("Stock_Primary", 4, base_seed=5300 + tier * 10)
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_stonemason_courtyard_ground(pb, cobble_walk=(tier >= 4), seed=8830 + tier)
    _add_stonemason_outer_wall(pb, tier=tier, gate_x0=-0.74, gate_x1=0.44)

    # 1. Rear-NW Human-Scale Stonemason Guildhall (`x in [-1.58, +0.16], y in [0.36, 1.56]`)
    hx0, hx1, hy0, hy1 = -1.58, (0.04 if tier == 3 else (0.14 if tier == 4 else 0.22)), 0.36, 1.56
    hcx, hcy = 0.5 * (hx0 + hx1), 0.5 * (hy0 + hy1)
    plinth_h = 0.10
    z_eave = {3: 1.70, 4: 1.76, 5: 1.82}[tier]
    z_ridge = {3: 2.34, 4: 2.50, 5: 2.66}[tier]
    flue_top = {3: 2.56, 4: 2.72, 5: 2.92}[tier]
    roof_pal = CEDAR_SHINGLE_ROOF if tier == 3 else (WEATHERED_TERRACOTTA_ROOF if tier == 4 else BLUE_GREY_MASON_SLATE)

    _add_plinth_clean(pb, hx0 - 0.02, hx1 + 0.02, hy0 - 0.02, hy1 + 0.02, 0.0, plinth_h)
    wall_h = z_eave - plinth_h
    wall_mat = "Mat_Arch_Timber" if tier == 3 else "Mat_Arch_Stone"
    wall_col = CEDAR_PLANK if tier == 3 else STONE_MID
    pb.add_box((hcx, hcy, plinth_h + wall_h * 0.5), (hx1 - hx0, hy1 - hy0, wall_h), wall_mat, wall_col)
    _add_framing_clean(pb, hx0, hx1, hy0, hy1, plinth_h, z_eave, timber_hex=DARK_OAK, add_braces=(tier == 3))
    if tier >= 4:
        for qi, qz in enumerate((0.28, 0.64, 1.00, 1.36)):
            if qz > z_eave - 0.14:
                break
            qx = 0.24 if qi % 2 == 0 else 0.16
            qy = 0.16 if qi % 2 == 0 else 0.24
            col = _SMN_WALL_STONE_TONES[qi % len(_SMN_WALL_STONE_TONES)]
            for sx in (-1.0, 1.0):
                for sy in (-1.0, 1.0):
                    pb.add_box(((hx1 if sx > 0 else hx0) - sx * (qx * 0.5 - 0.02), (hy1 if sy > 0 else hy0) - sy * (qy * 0.5 - 0.02), qz), (qx, qy, 0.20), "Mat_Arch_Stone", col)

    pb.add_gable_prism("X", hx0, hx1, hy0, hy1, z_eave, z_ridge - 0.02, wall_mat, _SMN_T1_DRESSED_A if tier >= 4 else wall_col)
    _add_gable_roof_clean(pb, hx0, hx1, hy0, hy1, z_eave - 0.02, z_ridge, shingle_palette=roof_pal, timber_hex=DARK_OAK, overhang=0.13, shingle_w=0.52, n_courses=3)
    if tier == 5:
        ym = 0.5 * (hy0 + hy1)
        for gx in (hx0 - 0.02, hx1 + 0.02):
            pb.add_beam_between((gx, hy0 - 0.14, z_eave - 0.02), (gx, ym, z_ridge + 0.06), 0.12, 0.10, "Mat_Arch_Stone", _SMN_T1_DRESSED_C, bevel=0.0)
            pb.add_beam_between((gx, hy1 + 0.14, z_eave - 0.02), (gx, ym, z_ridge + 0.06), 0.12, 0.10, "Mat_Arch_Stone", _SMN_T1_DRESSED_C, bevel=0.0)

    chim_sock = _add_stone_forge_flue(pb, -1.28, 1.30, z_eave - 0.20, flue_top, w=0.36, d=0.36)

    door_w = 0.66 if tier == 3 else (0.68 if tier == 4 else 0.74)
    door_h = 1.38 if tier == 3 else (1.40 if tier == 4 else 1.42)
    _add_door_clean(pb, (hcx - 0.34, hy0, plinth_h), door_w, door_h, facing="-Y", double_door=(tier == 5), frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    sockets["light_window_01"] = _add_window_clean(pb, em, (hcx + 0.42, hy0, 1.04), 0.38, 0.38, facing="-Y", frame_hex=DARK_OAK, shutter_hex=SHUTTER_GREEN if tier == 3 else "#4A5B6B")
    sockets["light_window_02"] = _add_window_clean(pb, em, (hx1, hcy, 1.04), 0.38, 0.38, facing="+X", frame_hex=DARK_OAK)

    # 2. Sunlit Courtyard: `0.76u` Banker Workbench, Stone-Cutting Frame Saw / Column Drum & Ascending Jib Crane!
    _add_banker_workbench(pb, -0.26, -0.34, top_z=0.76)
    _add_stonemason_raw_boulder_pile(pb, 1.12, -0.26, 0.015, count=3, seed_offset=tier)
    if tier >= 4:
        _add_fluted_column_drum(pb, -1.16, -0.34, 0.018, radius=0.18, height=0.42)

    if tier == 3:
        _add_sheerlegs_or_jib_crane(pb, 0.92, 0.86, mode="sheerlegs", peak_z=2.24)
    elif tier == 4:
        _add_sheerlegs_or_jib_crane(pb, 0.98, 0.68, mode="jib", peak_z=2.88)
    else:
        _add_sheerlegs_or_jib_crane(pb, 0.98, 0.64, mode="master_gantry", peak_z=3.18)

    # 3. Front-SE Cut-Stone Stacks (`Stock_Primary_1..4`) & High Hanging Lanterns (`bottom >= 1.60u`)
    pallet_z = _add_stone_pallet(pb, 1.02, -1.16)
    _populate_clean_cut_stone_stocks(stock_pbs, 1.02, -1.16, pallet_z, capstone=(tier >= 4))

    l_hex = GOLD_BRASS if tier == 5 else IRON_DARK
    sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (hx1 - 0.04, hy0 - 0.14, 1.70), iron_hex=l_hex, scale=0.92)
    if tier == 5:
        sockets["light_lantern_02"] = _add_lantern_clean(pb, em, (0.44, -1.86, 1.72), iron_hex=l_hex, scale=0.92)

    _clamp_all_verts_xy(pb, 1.95)
    pb.to_object(f"Stonemason_T{tier}_Body", bake_ground_ao=True)
    em.to_object(f"Stonemason_T{tier}_Emissive")
    _add_named_empty("Chimney_Socket", chim_sock)
    finalize_stock_builders(stock_pbs, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"stonemason_t{tier}", "building", footprint=(4, 4))


def build_stonemason_t3(out_dir: str) -> AssetExportRecord:
    return _build_stonemason_guild_tier(out_dir, 3)


def build_stonemason_t4(out_dir: str) -> AssetExportRecord:
    return _build_stonemason_guild_tier(out_dir, 4)


def build_stonemason_t5(out_dir: str) -> AssetExportRecord:
    return _build_stonemason_guild_tier(out_dir, 5)


# ===========================================================================
# Batch Builder, Self-Verification & Manifest Upsert CLI
# ===========================================================================


def build_tier5_workshops(out_dir: str) -> list[AssetExportRecord]:
    """Build and export all 15 standalone Tier-5 workshop GLBs (`bakery_t1..t5`, `sawmill_t1..t5`, `stonemason_t1..t5`)."""
    return [
        build_bakery_t1(out_dir),
        build_bakery_t2(out_dir),
        build_bakery_t3(out_dir),
        build_bakery_t4(out_dir),
        build_bakery_t5(out_dir),
        build_sawmill_t1(out_dir),
        build_sawmill_t2(out_dir),
        build_sawmill_t3(out_dir),
        build_sawmill_t4(out_dir),
        build_sawmill_t5(out_dir),
        build_stonemason_t1(out_dir),
        build_stonemason_t2(out_dir),
        build_stonemason_t3(out_dir),
        build_stonemason_t4(out_dir),
        build_stonemason_t5(out_dir),
    ]


def _verify_tier5_workshops(out_dir: str, records: Sequence[AssetExportRecord]) -> None:
    assert len(records) == 15, f"Expected 15 records, got {len(records)}"
    expected_stocks = {f"Stock_Primary_{i}" for i in range(1, 5)}
    failures: list[str] = []

    by_family: dict[str, list[AssetExportRecord]] = {"bakery": [], "sawmill": [], "stonemason": []}
    for rec in records:
        fam = rec.stem.rsplit("_t", 1)[0]
        by_family[fam].append(rec)

        limit = 1.48 if rec.footprint == [3, 3] else 1.98
        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]
        nodes = set(rec.nodes)

        if rec.triangles > 5000:
            failures.append(f"{rec.stem}: tris={rec.triangles} > 5000")
        if bmin[0] < -limit - 1e-3 or bmax[0] > limit + 1e-3 or bmin[2] < -limit - 1e-3 or bmax[2] > limit + 1e-3:
            failures.append(f"{rec.stem}: XZ bounds [{bmin[0]}..{bmax[0]}, {bmin[2]}..{bmax[2]}] exceed ±{limit}")
        if bmin[1] < -0.03 or bmin[1] > 0.03:
            failures.append(f"{rec.stem}: min_y={bmin[1]} out of [-0.03, +0.03]")
        missing_stocks = sorted(expected_stocks - nodes)
        if missing_stocks:
            failures.append(f"{rec.stem}: missing stock nodes {missing_stocks}")
        if "light_lantern_01" not in nodes or "Emissive_Lantern" not in rec.materials:
            failures.append(f"{rec.stem}: missing light_lantern_01 or Emissive_Lantern")

        tier = int(rec.stem[-1])
        if fam == "bakery":
            for req_n in ("Flame", "light_hearth_01", "Chimney_Socket"):
                if req_n not in nodes:
                    failures.append(f"{rec.stem}: missing bakery node {req_n}")
            if "Emissive_Hearth" not in rec.materials:
                failures.append(f"{rec.stem}: missing Emissive_Hearth")
        elif fam == "sawmill":
            req_anim = ["Sawmill_Wheel", "Sawmill_Carriage", "Sawmill_Saw" if tier <= 3 else "Sawmill_Blade"]
            for rn in req_anim:
                if rn not in nodes:
                    failures.append(f"{rec.stem}: missing {rn}")
            if tier >= 4 and "Chimney_Socket" not in nodes:
                failures.append(f"{rec.stem}: missing steam boiler Chimney_Socket")
            if "Mat_Prop_Water" in rec.materials:
                failures.append(f"{rec.stem}: forbidden Mat_Prop_Water found on dry sawmill")
            clear_scene()
            bpy.ops.import_scene.gltf(filepath=os.path.join(out_dir, rec.file))
            for aname in req_anim:
                obj = bpy.data.objects.get(aname)
                if obj is None:
                    failures.append(f"{rec.stem}: imported GLB missing {aname}")
                else:
                    rot_mag = (
                        abs(obj.rotation_quaternion.x) + abs(obj.rotation_quaternion.y) + abs(obj.rotation_quaternion.z)
                        if obj.rotation_mode == "QUATERNION"
                        else sum(abs(v) for v in obj.rotation_euler)
                    )
                    if rot_mag > 1e-4:
                        failures.append(f"{rec.stem}: {aname} has non-zero rest rotation ({rot_mag:.4f})")
        elif fam == "stonemason":
            if tier >= 3 and "Chimney_Socket" not in nodes:
                failures.append(f"{rec.stem}: missing forge Chimney_Socket")

    for fam, recs in by_family.items():
        recs_sorted = sorted(recs, key=lambda r: int(r.stem[-1]))
        heights = [r.bbox_three_yup["max"][1] for r in recs_sorted]
        for idx in range(len(heights) - 1):
            if not (heights[idx] < heights[idx + 1] - 0.05):
                failures.append(f"{fam}: non-monotonic heights T{idx+1}={heights[idx]:.3f} >= T{idx+2}={heights[idx+1]:.3f} ({heights})")

    if failures:
        raise AssertionError("Self-verification failed:\n  - " + "\n  - ".join(failures))


def main() -> None:
    t0 = time.time()
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    out_dir = argv[0] if argv else OUT_MODELS_DIR
    records = build_tier5_workshops(out_dir)
    _verify_tier5_workshops(out_dir, records)
    manifest_path, total_count = upsert_records_into_manifest(out_dir, records)
    dt = time.time() - t0
    print(f"\n[tier5_workshops] SUCCESS: Exported & verified {len(records)}/15 GLBs in {dt:.1f}s -> {manifest_path} (count={total_count}):")
    for rec in records:
        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]
        print(
            f"  - {rec.stem:15s} | tris={rec.triangles:4d} | "
            f"x=[{bmin[0]:6.3f},{bmax[0]:6.3f}] y=[{bmin[1]:6.3f},{bmax[1]:6.3f}] z=[{bmin[2]:6.3f},{bmax[2]:6.3f}]"
        )


if __name__ == "__main__":
    main()
