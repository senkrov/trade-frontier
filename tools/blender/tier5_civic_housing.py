"""
Trade Frontier — Standalone Tier 1..5 Civic & Housing Models (`tools/blender/tier5_civic_housing.py`)

Exports 10 standalone human-scale handcrafted `.glb` models uniting *Trade Nations* vibrant
storybook silhouettes with *Quack* architectural craftsmanship (`villager = 1.45u` tall, `0.56u` wide):
  - `town_hall_t1..t5` (`footprint=(5, 5)`, strictly within `[-2.48, +2.48]`)
  - `cottage_t1..t5`   (`footprint=(3, 3)`, strictly within `[-1.48, +1.48]`)

Civic Tier Progression (`TOWN_HALL`, strictly monotonic `max_y`: `~2.48 < ~3.28 < ~4.06 < ~5.05 < ~6.45`):
  - `T1` (`Lv.1`):   Founder's Canvas Pavilion & Campfire — dark tanned-leather & cream canvas tent
                     (`ridge ~ 2.35u`, clear front opening `>= 1.52u`), waist-high `0.75u` charter map table
                     & `0.44u` stool, side pole-hook brass lantern (`bottom >= 1.56u`), tripod campfire kettle
                     with explicit `Chimney_Socket` (`ty ≈ 0.52u`, `tz > 0.60u`).
  - `T2` (`Lv.2-3`): Pioneer Hewn-Log & Riverstone Meeting Lodge — notched hewn-log walls (`eave >= 1.66u`),
                     covered front timber porch (`header >= 1.58u` clear above `0.14u` stone deck), `1.12u x 1.46u`
                     double oak charter doors, bronze porch charter bell, warm mullioned windows, town banner
                     mast, and sturdy Riverstone Hearth Chimney (`ty ≈ 3.28u` + `Chimney_Socket`).
  - `T3` (`Lv.4-5`): Timber-Framed & Cedar-Shingle Village Hall — warm half-timbered cream plaster & honey-cedar
                     shingle hall (`ridge/belfry ~ 4.06u`), `1.18u x 1.52u` double civic doors, porch header
                     `>= 1.62u` clear above deck, rooftop stone chimney + `Chimney_Socket`.
  - `T4` (`Lv.6-7`): Half-Timbered Terracotta Guild Hall & Bell Cupola — raised cut-stone ground story (`2.18u`)
                     giving a clean spandrel above the `1.24u x 1.62u` stone entrance arch, bracketed `0.48u`-deep
                     timber council balcony with glazed French double doors, terracotta cross-gable roof & bell
                     cupola (`~5.05u`), rooftop stone/brick chimney + `Chimney_Socket`.
  - `T5` (`Lv.8-10`): Dressed-Limestone, Blue-Slate & Copper-Trimmed Grand Clocktower Hall — soaring 3-bay
                      limestone civic loggia with vault-high central chandelier lantern (`bottom >= 1.82u` above
                      deck) + twin flanking pillar lanterns, `1.28u x 1.68u` grand double civic doors, deep
                      blue-slate roofs with verdigris & warm burnished copper ridge/spire trim, grand masonry
                      chimney + `Chimney_Socket`, and 4-dial clocktower spire (`~6.45u`).

Residential Tier Progression (`COTTAGE`, strictly monotonic `max_y`: `~2.08 < ~2.48 < ~2.82 < ~3.16 < ~3.52`):
  - `T1` (`Lv.1`):   Pioneer Canvas & Timber Settler Tent-Hut (`max_y ~ 2.08u`, front flap doorway `0.66u x 1.42u`,
                     front-left outdoor stone fire-ring, NO rooftop `Chimney_Socket`).
  - `T2` (`Lv.2-3`): Cozy Riverstone-Plinth & Hewn-Log Thatch Cabin (`max_y ~ 2.48u`, `eave 1.52u`, single oak
                     door `0.64u x 1.38u`, golden thatch gable roof, riverstone chimney + `Chimney_Socket`).
  - `T3` (`Lv.4-5`): Milled-Timber & Warm Cedar-Shingle Cottage w/ Covered Front Stoop (`max_y ~ 2.82u`,
                     `eave 1.60u`, `stoop header >= 1.54u` clear, door `0.64u x 1.40u`, window shutters &
                     flower planter, dressed-stone chimney + `Chimney_Socket`).
  - `T4` (`Lv.6-7`): 1.5-Story Cream-Plaster Half-Timbered & Terracotta-Tile Townhouse w/ Front Gable Dormer &
                     Window Flowerboxes (`max_y ~ 3.16u`, `eave 1.72u`, door `0.66u x 1.42u`, upper dormer
                     `Emissive_Window`, tall brick-and-stone chimney + `Chimney_Socket`).
  - `T5` (`Lv.8-10`): 2-Story Dressed-Limestone & Blue-Slate Artisan Manor Cottage w/ Leaded Bay Window, Entry
                      Portico & Garden Trim (`max_y ~ 3.52u`, ground + upper floor windows, `portico header >= 1.62u`
                      clear, door `0.68u x 1.44u`, stone manor chimney + `Chimney_Socket`).
"""

from __future__ import annotations

import math
import os
import random
import sys
from typing import Sequence

import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

from bare_sand_kit import (  # noqa: E402
    SAND_PEBBLE_TONES,
    add_canvas_quad,
    add_dirt_path_with_left_hearth_alcove,
    add_matched_dirt_path_ribbon,
    clamp_pb_footprint,
)
from handcrafted_buildings import (  # noqa: E402
    CANVAS_CREAM,
    CANVAS_OAT,
    CANVAS_OCHRE,
    CANVAS_WEAVE,
    DARK_LEATHER,
    DARK_LEATHER_DEEP,
    DARK_LEATHER_MID,
    FRONTIER_RUST,
    RAWHIDE_CORD,
    _add_dark_leather_hide_wall,
    _add_pitched_canvas_roof,
    _add_primitive_torch as _add_hc_primitive_torch,
)
from kit import (  # noqa: E402
    AssetExportRecord,
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
    upsert_records_into_manifest,
)

# ---------------------------------------------------------------------------
# Curated Storybook Architectural Palette (strictly within [#121617, #F5F5F5])
# ---------------------------------------------------------------------------

CREAM_PLASTER = "#F2E6CE"
WARM_CREAM_PLASTER = "#F0E3C8"
CREAM_SHADE = "#E3D3B5"
CLAY_DAUB = "#E9D6B0"
LINEN_HOMESPUN = "#E6D5B4"

WARM_TIMBER = "#7C4D2B"
DARK_OAK = "#59351E"
SEASONED_DARK_OAK = "#5A3D24"
SEASONED_MID_OAK = "#6E4B2C"
HONEY_TIMBER = "#A66E3D"
CEDAR_DOOR = "#945B32"
LOG_BARK = "#6D4427"
LOG_HEWN = "#7A4C2C"
LOG_CUT_END = "#DFBE8A"

HONEY_CEDAR_PLANKS = ("#C59355", "#B48347", "#D2A468", "#AE7C47")

STONE_LIGHT = "#DDD9CE"
STONE_MID = "#C8C3B7"
STONE_WARM = "#CEC6B6"
STONE_DARK = "#8E9498"
LIMESTONE_DRESSED = ("#E2DDD1", "#D4CFC3", "#EAE6DC", "#C8C2B5")
SLATE_BUFF_STONE = ("#B2ACA0", "#9D9C94", "#C0B9AB", "#8E908B", "#A7A195")
SLATE_BUFF_DARK = "#75736C"
SLATE_BUFF_CAP = "#C6BFB1"
RIVERSTONE_COURSES = ("#AEB7BD", "#C2C7C4", "#9AA5AC", "#CBC7BC")
COBBLE_APRON_STONES = ("#B5AEA0", "#A3A49C", "#C0B9AB", "#949792", "#ACA79C")

THATCH_GOLDEN = ("#CF9C3E", "#D8A747", "#E1B352", "#E8BE5E", "#ECC568")
FRONTIER_SHAKE_ROOF = ("#9E6334", "#8F572C", "#AD6E3B", "#824E27", "#A66836")
CEDAR_SHINGLE_ROOF = ("#C97C3A", "#BC6F31", "#D48945", "#AE642B", "#C47635")
TERRACOTTA_ROOF = ("#CC5635", "#C24E2F", "#D66240", "#B9492C", "#CF5B3A")
BLUE_SLATE_ROOF = ("#33506E", "#2C4661", "#3D5E80", "#273F57", "#375675")
BRICK_COURSES = ("#B8523A", "#A64530", "#C46044", "#963E2C")

VERDIGRIS_COPPER = "#4E9A86"
VERDIGRIS_LIGHT = "#62B29C"
VERDIGRIS_DEEP = "#3B7D6B"
WARM_COPPER = "#C87642"
COPPER_BRIGHT = "#DC8B54"
BRONZE_BELL = "#CE913E"

COBALT_BANNER = "#2B5DA8"
CRIMSON_ACCENT = "#C43C32"
GOLD_BRASS = "#E5BC5E"
GOLD_TRIM = "#D4A342"
IRON_DARK = "#363F45"
FORGED_IRON = "#363C44"
FORGED_IRON_EDGE = "#4B535D"

SHUTTER_BLUE = "#3A6B9C"
SHUTTER_GREEN = "#447C4A"
SHUTTER_SAGE = "#58895C"
SHUTTER_TEAL = "#3B778F"

FLOWER_GREENS = ("#3D8542", "#529E48", "#6BBA50")
IVY_GREENS = ("#2F6E39", "#3F8745", "#4FA14F")
FLOWER_BLOOMS = ("#E65A4F", "#F2C84B", "#F2E9D8", "#E87A90")
PAVER_WARM = ("#D2C3A3", "#C4B391", "#DFD2B6", "#B8A686")

_TH_FIELDSTONES = ("#97A1A8", "#ADB6BC", "#879299", "#B8C0C4")
_TH_PARCHMENT = "#F4E9CE"
_TH_FLAME_CORE = "#F29D35"
_TH_FLAME_OUTER = "#EC7C2D"


# ---------------------------------------------------------------------------
# Shared Helpers: Zero-Rotation Sockets, Joinery, Doors, Roofs & Chimneys
# ---------------------------------------------------------------------------


def _add_chimney_socket(loc: tuple[float, float, float]) -> bpy.types.Object:
    """Create a root Empty `Chimney_Socket` with exact zero rest rotation."""
    empty = bpy.data.objects.new("Chimney_Socket", None)
    empty.empty_display_size = 0.16
    empty.location = Vector((round(loc[0], 4), round(loc[1], 4), round(loc[2], 4)))
    empty.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.collection.objects.link(empty)
    return empty


def _clamp_emissive_footprint(em: EmissiveBuilder, half_x: float, half_y: float) -> None:
    for v in em.bm.verts:
        v.co.x = max(-half_x, min(half_x, v.co.x))
        v.co.y = max(-half_y, min(half_y, v.co.y))
        if v.co.z < 0.0:
            v.co.z = 0.0


def _add_notched_log_walls(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    log_r: float = 0.078,
    core_hex: str = CLAY_DAUB,
    notch_overhang: float = 0.11,
) -> None:
    """
    Pioneer saddle-notched horizontal hewn-log walls: warm clay-chinked core enclosed by
    sturdy bark/hewn logs with pale cut heartwood end-grain projecting at crossed corners.
    """
    cx = 0.5 * (x0 + x1)
    cy = 0.5 * (y0 + y1)
    w = x1 - x0
    d = y1 - y0
    h = z1 - z0
    pb.add_box((cx, cy, z0 + h * 0.5), (w - 0.04, d - 0.04, h), "Mat_Arch_Plaster", core_hex)

    step = log_r * 2.12
    n_courses = max(4, min(8, int(round(h / step))))
    dz = h / n_courses
    eff_r = max(log_r, dz * 0.49)
    x_len = w + notch_overhang * 2.0
    y_len = d + notch_overhang * 0.0 + notch_overhang * 2.0
    cap_r = eff_r * 0.80

    for ci in range(n_courses):
        cz = z0 + (ci + 0.5) * dz
        zx = min(z1 - eff_r * 0.65, max(z0 + eff_r * 0.65, cz - dz * 0.12))
        zy = min(z1 - eff_r * 0.65, max(z0 + eff_r * 0.65, cz + dz * 0.12))
        col_log = LOG_BARK if ci % 2 == 0 else LOG_HEWN
        for py in (y0, y1):
            pb.add_frustum((cx, py, zx), eff_r, eff_r, x_len, 6, "Mat_Arch_Timber", col_log, rot_deg=(0.0, 90.0, 0.0))
            for sx in (-1.0, 1.0):
                ex = cx + sx * (x_len * 0.5 + 0.005)
                pb.add_box((ex, py, zx), (0.014, cap_r * 1.4, cap_r * 1.4), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(45.0, 0.0, 0.0))
        for px in (x0, x1):
            pb.add_frustum((px, cy, zy), eff_r, eff_r, y_len, 6, "Mat_Arch_Timber", col_log, rot_deg=(90.0, 0.0, 0.0))
            for sy in (-1.0, 1.0):
                ey = cy + sy * (y_len * 0.5 + 0.005)
                pb.add_box((px, ey, zy), (cap_r * 1.4, 0.014, cap_r * 1.4), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 45.0, 0.0))


def _add_riverstone_plinth(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z1: float,
    *,
    seed: int = 101,
) -> None:
    """Grounded riverstone & slate-buff foundation plinth resting flush on z = 0.0."""
    rng = random.Random(seed)
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d = x1 - x0, y1 - y0
    pb.add_box((cx, cy, z1 * 0.5), (w + 0.08, d + 0.08, z1), "Mat_Arch_Stone", SLATE_BUFF_STONE[1], bevel=0.016)
    pb.add_box((cx, cy, z1 - 0.028), (w + 0.11, d + 0.11, 0.056), "Mat_Arch_Stone", SLATE_BUFF_CAP)

    pts: list[tuple[float, float]] = [
        (x0 - 0.01, y0 - 0.01),
        (x1 + 0.01, y0 - 0.01),
        (x0 - 0.01, y1 + 0.01),
        (x1 + 0.01, y1 + 0.01),
    ]
    n_mid_x = max(1, int(round(w / 1.05)) - 1)
    for k in range(n_mid_x):
        tx = x0 + (w * (k + 1)) / (n_mid_x + 1)
        pts.append((tx, y0 - 0.02))
        pts.append((tx, y1 + 0.02))
    pts.append((x0 - 0.02, cy))
    pts.append((x1 + 0.02, cy))

    for idx, (px, py) in enumerate(pts):
        rx = rng.uniform(0.13, 0.18)
        ry = rng.uniform(0.12, 0.16)
        rz = min(z1 * 0.68, rng.uniform(0.09, 0.14))
        pb.add_smooth_ellipsoid(
            (px, py, rz * 0.72),
            (rx, ry, rz),
            "Mat_Arch_Stone",
            RIVERSTONE_COURSES[idx % len(RIVERSTONE_COURSES)],
            u_segs=6,
            v_segs=3,
            wobble=0.08,
            flatten_bottom=0.55,
        )


def _add_cut_stone_story(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    palette: Sequence[str] = SLATE_BUFF_STONE,
    base_hex: str = SLATE_BUFF_DARK,
    cap_hex: str = SLATE_BUFF_CAP,
    course_h: float = 0.36,
    front_quoins_only: bool = False,
) -> None:
    """Dressed cut-stone masonry story with water-table plinth, belt cornice & alternating corner quoins."""
    cx = 0.5 * (x0 + x1)
    cy = 0.5 * (y0 + y1)
    w = x1 - x0
    d = y1 - y0
    h = z1 - z0

    pb.add_box((cx, cy, z0 + 0.085), (w + 0.10, d + 0.10, 0.17), "Mat_Arch_Stone", base_hex, bevel=0.016)
    pb.add_box((cx, cy, z0 + h * 0.5), (w, d, h), "Mat_Arch_Stone", palette[1 % len(palette)])
    pb.add_box((cx, cy, z1 - 0.042), (w + 0.08, d + 0.08, 0.084), "Mat_Arch_Stone", cap_hex, bevel=0.014)

    n_courses = max(2, int((h - 0.22) / course_h))
    sy_list = (-1.0,) if front_quoins_only else (-1.0, 1.0)
    for ci in range(n_courses):
        cz = z0 + 0.18 + ci * course_h + course_h * 0.45
        if cz + course_h * 0.42 > z1 - 0.08:
            break
        long_x = (ci % 2 == 0)
        qx = 0.28 if long_x else 0.18
        qy = 0.18 if long_x else 0.28
        col = palette[ci % len(palette)]
        for sx in (-1.0, 1.0):
            for sy in sy_list:
                px = (x1 if sx > 0 else x0) - sx * (qx * 0.5 - 0.026)
                py = (y1 if sy > 0 else y0) - sy * (qy * 0.5 - 0.026)
                pb.add_box((px, py, cz), (qx, qy, course_h * 0.84), "Mat_Arch_Stone", col, jitter=0.008)


def _add_tudor_framing(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    x_posts: Sequence[float] = (),
    y_posts: Sequence[float] = (),
    timber_hex: str = SEASONED_DARK_OAK,
    corner_braces: bool = True,
    mid_rail_z: float | None = None,
    proud: float = 0.028,
) -> None:
    """Half-timbered oak framing with proud corner posts, wall plates, optional mid-rail & diagonal braces."""
    cx = 0.5 * (x0 + x1)
    cy = 0.5 * (y0 + y1)
    w = x1 - x0
    d = y1 - y0
    h = z1 - z0
    t = 0.086

    rail_zs = [z0 + 0.043, z1 - 0.043]
    if mid_rail_z is not None:
        rail_zs.append(mid_rail_z)
    for zp in rail_zs:
        rt = t * (0.76 if zp == mid_rail_z else 1.0)
        pb.add_box((cx, y0 - proud * 0.45, zp), (w + proud * 2, rt, rt), "Mat_Arch_Timber", timber_hex)
        pb.add_box((cx, y1 + proud * 0.45, zp), (w + proud * 2, rt, rt), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x0 - proud * 0.45, cy, zp), (rt, d + proud * 2, rt), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x1 + proud * 0.45, cy, zp), (rt, d + proud * 2, rt), "Mat_Arch_Timber", timber_hex)

    for px in (x0, x1):
        for py in (y0, y1):
            ox = -proud * 0.35 if px == x0 else proud * 0.35
            oy = -proud * 0.35 if py == y0 else proud * 0.35
            pb.add_box((px + ox, py + oy, z0 + h * 0.5), (t * 1.15, t * 1.15, h + 0.02), "Mat_Arch_Timber", timber_hex)

    for xp in x_posts:
        pb.add_box((xp, y0 - proud * 0.4, z0 + h * 0.5), (t * 0.88, t * 0.8, h), "Mat_Arch_Timber", timber_hex)
        pb.add_box((xp, y1 + proud * 0.4, z0 + h * 0.5), (t * 0.88, t * 0.8, h), "Mat_Arch_Timber", timber_hex)
    for yp in y_posts:
        pb.add_box((x0 - proud * 0.4, yp, z0 + h * 0.5), (t * 0.8, t * 0.88, h), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x1 + proud * 0.4, yp, z0 + h * 0.5), (t * 0.8, t * 0.88, h), "Mat_Arch_Timber", timber_hex)

    if corner_braces and h >= 0.72:
        br = min(0.46, h * 0.44)
        fy = y0 - proud * 0.4
        pb.add_beam_between((x0 + 0.05, fy, z1 - 0.06 - br), (x0 + 0.05 + br * 0.85, fy, z1 - 0.06), 0.060, 0.056, "Mat_Arch_Timber", timber_hex)
        pb.add_beam_between((x1 - 0.05, fy, z1 - 0.06 - br), (x1 - 0.05 - br * 0.85, fy, z1 - 0.06), 0.060, 0.056, "Mat_Arch_Timber", timber_hex)
        for fx in (x0 - proud * 0.4, x1 + proud * 0.4):
            pb.add_beam_between((fx, y0 + 0.05, z1 - 0.06 - br), (fx, y0 + 0.05 + br * 0.85, z1 - 0.06), 0.056, 0.060, "Mat_Arch_Timber", timber_hex)


def _add_milled_cedar_plank_walls(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    x_posts: Sequence[float] = (),
    y_posts: Sequence[float] = (),
    iron_brackets: bool = True,
) -> None:
    """Planed horizontal honey-cedar lap-board walls framed by dark-oak posts & forged-iron straps."""
    cx = 0.5 * (x0 + x1)
    cy = 0.5 * (y0 + y1)
    w = x1 - x0
    d = y1 - y0
    h = z1 - z0

    pb.add_box((cx, cy, z0 + h * 0.5), (w - 0.02, d - 0.02, h), "Mat_Arch_Timber", HONEY_CEDAR_PLANKS[1])
    n_bands = max(5, min(7, int(round(h / 0.22))))
    bh = (h - 0.12) / n_bands
    for bi in range(n_bands):
        bz = z0 + 0.06 + (bi + 0.5) * bh
        pcol = HONEY_CEDAR_PLANKS[bi % len(HONEY_CEDAR_PLANKS)]
        pb.add_box((cx, y0 - 0.012, bz), (w - 0.06, 0.028, bh * 0.88), "Mat_Arch_Timber", pcol, rot_deg=(3.0, 0.0, 0.0), jitter=0.008)
        pb.add_box((cx, y1 + 0.012, bz), (w - 0.06, 0.028, bh * 0.88), "Mat_Arch_Timber", pcol, rot_deg=(-3.0, 0.0, 0.0), jitter=0.008)
        pb.add_box((x0 - 0.012, cy, bz), (0.028, d - 0.06, bh * 0.88), "Mat_Arch_Timber", pcol, rot_deg=(0.0, -3.0, 0.0), jitter=0.008)
        pb.add_box((x1 + 0.012, cy, bz), (0.028, d - 0.06, bh * 0.88), "Mat_Arch_Timber", pcol, rot_deg=(0.0, 3.0, 0.0), jitter=0.008)

    _add_tudor_framing(
        pb, x0, x1, y0, y1, z0, z1,
        x_posts=x_posts, y_posts=y_posts,
        timber_hex=SEASONED_DARK_OAK, corner_braces=True, proud=0.032,
    )
    if iron_brackets:
        for bz in (z0 + 0.16, z1 - 0.16):
            for sx, px in ((-1.0, x0), (1.0, x1)):
                for sy, py in ((-1.0, y0), (1.0, y1)):
                    pb.add_box((px + sx * 0.015, py + sy * 0.015, bz), (0.135, 0.135, 0.036), "Mat_Prop_Iron", FORGED_IRON)


def _add_timber_corbels(
    pb: PartBuilder,
    xs: Sequence[float],
    y_wall: float,
    y_dir: float,
    z_top: float,
    *,
    drop: float = 0.24,
    proj: float = 0.16,
    timber_hex: str = SEASONED_DARK_OAK,
) -> None:
    """Carved timber corbel brackets supporting a jettied upper floor or balcony."""
    for x in xs:
        pb.add_beam_between(
            (x, y_wall + y_dir * 0.01, z_top - drop),
            (x, y_wall + y_dir * proj, z_top - 0.03),
            0.078, 0.078, "Mat_Arch_Timber", timber_hex,
        )
        pb.add_box((x, y_wall + y_dir * (proj * 0.52), z_top - 0.035), (0.084, proj + 0.02, 0.07), "Mat_Arch_Timber", timber_hex)


def _add_door(
    pb: PartBuilder,
    cx: float,
    y_face: float,
    z_base: float,
    width: float = 0.64,
    height: float = 1.40,
    *,
    double_door: bool = False,
    stone_arch: bool = False,
    arch_rise: float = 0.18,
    stone_palette: Sequence[str] = LIMESTONE_DRESSED,
    frame_hex: str = SEASONED_DARK_OAK,
    plank_hex: str = CEDAR_DOOR,
    brass_knocker: bool = True,
) -> None:
    """
    True human-scale plank door (single cottage `0.64-0.68 x 1.38-1.44` or civic double `1.12-1.28 x 1.46-1.68`).
    When `stone_arch=True`, `width x height` is the exact clear doorway opening (`z_base -> z_base + height`),
    and the segmental stone voussoir arch + keystone crown cleanly at `z_base + height + arch_rise`!
    """
    if stone_arch:
        jamb_w = 0.13
        spring_z = z_base + height - 0.14
        for sx in (-1.0, 1.0):
            pb.add_box(
                (cx + sx * (width * 0.5 + jamb_w * 0.46), y_face - 0.038, 0.5 * (z_base + spring_z)),
                (jamb_w, 0.15, spring_z - z_base),
                "Mat_Arch_Stone",
                stone_palette[0],
            )
        # Segmental 5-voussoir stone arch keeping keystone top strictly <= z_base + height + arch_rise
        n_v = 5
        rx = width * 0.5 + jamb_w * 0.36
        rz = (height - (spring_z - z_base)) + arch_rise * 0.42
        for i in range(n_v):
            ang = math.pi * (i + 0.5) / n_v
            is_key = (i == n_v // 2)
            vx = cx + math.cos(ang) * rx
            vz = spring_z + math.sin(ang) * rz
            vw = 0.18 if is_key else 0.21
            vh = (arch_rise * 0.96) if is_key else (arch_rise * 0.78)
            pb.add_box(
                (vx, y_face - (0.052 if is_key else 0.038), vz),
                (vw, 0.16 if is_key else 0.14, vh),
                "Mat_Arch_Stone",
                stone_palette[2 % len(stone_palette)] if is_key else stone_palette[i % len(stone_palette)],
                rot_deg=(0.0, math.degrees(ang - math.pi * 0.5) * 0.65, 0.0),
            )
        # Dark timber recessed arch tympanum infill behind the voussoirs
        pb.add_box((cx, y_face + 0.01, z_base + height - 0.04), (width + 0.04, 0.06, 0.16), "Mat_Arch_Timber", frame_hex)
    else:
        for sx in (-1.0, 1.0):
            pb.add_box(
                (cx + sx * (width * 0.5 + 0.038), y_face - 0.026, z_base + height * 0.50),
                (0.076, 0.095, height),
                "Mat_Arch_Timber",
                frame_hex,
            )
        pb.add_box((cx, y_face - 0.032, z_base + height + 0.042), (width + 0.19, 0.11, 0.088), "Mat_Arch_Timber", frame_hex)

    # Stone threshold sill
    pb.add_box((cx, y_face - 0.038, z_base + 0.018), (width + 0.18, 0.14, 0.036), "Mat_Arch_Stone", STONE_LIGHT)

    if double_door:
        leaf_w = (width - 0.04) * 0.5
        pb.add_box((cx, y_face - 0.018, z_base + height * 0.50), (0.034, 0.070, height - 0.03), "Mat_Arch_Timber", frame_hex)
        for sx in (-1.0, 1.0):
            lx = cx + sx * (leaf_w * 0.5 + 0.010)
            pb.add_box((lx, y_face + 0.002, z_base + height * 0.50), (leaf_w, 0.058, height - 0.03), "Mat_Arch_Timber", plank_hex)
            for gx in (-leaf_w * 0.24, leaf_w * 0.24):
                pb.add_box((lx + gx, y_face - 0.027, z_base + height * 0.50), (0.015, 0.012, height * 0.88), "Mat_Arch_Timber", frame_hex)
            for hz in (z_base + height * 0.24, z_base + height * 0.72):
                pb.add_box((lx + sx * (leaf_w * 0.10), y_face - 0.031, hz), (leaf_w * 0.68, 0.016, 0.042), "Mat_Prop_Iron", IRON_DARK)
            if brass_knocker:
                pb.add_frustum((cx + sx * 0.095, y_face - 0.040, z_base + height * 0.48), 0.034, 0.034, 0.022, 7, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(90.0, 0.0, 0.0))
            else:
                pb.add_box((cx + sx * 0.075, y_face - 0.038, z_base + height * 0.47), (0.022, 0.028, 0.095), "Mat_Prop_Iron", FORGED_IRON_EDGE)
    else:
        pb.add_box((cx, y_face + 0.002, z_base + height * 0.50), (width, 0.056, height - 0.02), "Mat_Arch_Timber", plank_hex)
        for gx in (-width * 0.22, 0.0, width * 0.22):
            pb.add_box((cx + gx, y_face - 0.026, z_base + height * 0.50), (0.015, 0.012, height * 0.90), "Mat_Arch_Timber", frame_hex)
        for hz in (z_base + height * 0.25, z_base + height * 0.74):
            pb.add_box((cx - width * 0.18, y_face - 0.030, hz), (width * 0.52, 0.016, 0.038), "Mat_Prop_Iron", IRON_DARK)
        if brass_knocker:
            pb.add_frustum((cx + width * 0.28, y_face - 0.038, z_base + height * 0.48), 0.030, 0.030, 0.020, 7, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(90.0, 0.0, 0.0))
        else:
            pb.add_box((cx + width * 0.28, y_face - 0.036, z_base + height * 0.48), (0.022, 0.028, 0.085), "Mat_Prop_Iron", FORGED_IRON_EDGE)


def _add_french_balcony_doors(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    socket_name: str,
    cx: float,
    y_face: float,
    z_base: float,
    width: float = 0.92,
    height: float = 1.08,
    *,
    frame_hex: str = SEASONED_DARK_OAK,
) -> None:
    """Glazed French double doors opening onto an upper council balcony with glowing panes & muntins."""
    for sx in (-1.0, 1.0):
        pb.add_box((cx + sx * (width * 0.5 + 0.036), y_face - 0.026, z_base + height * 0.5), (0.072, 0.09, height), "Mat_Arch_Timber", frame_hex)
    pb.add_box((cx, y_face - 0.030, z_base + height + 0.038), (width + 0.16, 0.10, 0.076), "Mat_Arch_Timber", frame_hex)
    pb.add_box((cx, y_face - 0.026, z_base + height * 0.5), (0.040, 0.075, height), "Mat_Arch_Timber", frame_hex)

    leaf_w = (width - 0.06) * 0.5
    kick_h = 0.30
    glass_h = height - kick_h - 0.07
    glass_cz = z_base + kick_h + 0.02 + glass_h * 0.5
    for sx in (-1.0, 1.0):
        lx = cx + sx * (leaf_w * 0.5 + 0.020)
        pb.add_box((lx, y_face - 0.008, z_base + kick_h * 0.5), (leaf_w, 0.056, kick_h), "Mat_Arch_Timber", CEDAR_DOOR)
        pb.add_box((lx, y_face - 0.006, glass_cz), (leaf_w, 0.048, glass_h + 0.04), "Mat_Arch_Timber", frame_hex)
        em.add_box((lx, y_face - 0.024, glass_cz), (leaf_w - 0.065, 0.026, glass_h - 0.04), "Emissive_Window")
        # Crisp French-door muntin crossbars
        pb.add_box((lx, y_face - 0.036, glass_cz), (0.018, 0.016, glass_h - 0.04), "Mat_Arch_Timber", frame_hex)
        for rz in (-glass_h * 0.18, glass_h * 0.18):
            pb.add_box((lx, y_face - 0.036, glass_cz + rz), (leaf_w - 0.06, 0.016, 0.018), "Mat_Arch_Timber", frame_hex)
        # Brass lever handle
        pb.add_box((cx + sx * 0.055, y_face - 0.044, z_base + kick_h + 0.06), (0.045, 0.022, 0.018), "Mat_Prop_Gold", GOLD_BRASS)

    sockets[socket_name] = (round(cx, 4), round(y_face - 0.18, 4), round(glass_cz, 4))


def _add_lean_recessed_window(
    pb: PartBuilder,
    em: EmissiveBuilder,
    center: Sequence[float],
    width: float,
    height: float,
    *,
    facing: str = "-Y",
    frame_hex: str = SEASONED_DARK_OAK,
    sill_hex: str = "#C8CFD4",
    sockets: dict[str, tuple[float, float, float]] | None = None,
    socket_name: str | None = None,
) -> None:
    """Crisp recessed window with warm `Emissive_Window` pane, stone sill, muntin cross & optional socket."""
    cx, cy, cz = center
    if facing == "-Y":
        out, tan, rot_z = (0.0, -1.0, 0.0), (1.0, 0.0, 0.0), 0.0
    elif facing == "+Y":
        out, tan, rot_z = (0.0, 1.0, 0.0), (-1.0, 0.0, 0.0), 180.0
    elif facing == "-X":
        out, tan, rot_z = (-1.0, 0.0, 0.0), (0.0, -1.0, 0.0), -90.0
    else:
        out, tan, rot_z = (1.0, 0.0, 0.0), (0.0, 1.0, 0.0), 90.0

    def place(lx: float, ly_out: float, lz: float, sx: float, sy_d: float, sz: float, mat: str, col: str) -> None:
        p = (cx + tan[0] * lx + out[0] * ly_out, cy + tan[1] * lx + out[1] * ly_out, cz + lz)
        pb.add_box(p, (sx, sy_d, sz), mat, col, rot_deg=(0.0, 0.0, rot_z))

    ft = 0.055
    hh = height * 0.5
    place(0.0, 0.020, 0.0, width + ft * 1.4, 0.050, height + ft * 1.2, "Mat_Arch_Timber", frame_hex)
    em.add_box(
        (cx + out[0] * 0.036, cy + out[1] * 0.036, cz),
        (width - ft * 0.5, 0.030, height - ft * 0.5),
        "Emissive_Window",
        rot_deg=(0.0, 0.0, rot_z),
    )
    place(0.0, 0.044, -hh - 0.022, width + ft * 1.9, 0.11, ft * 1.05, "Mat_Arch_Stone", sill_hex)
    place(0.0, 0.052, 0.0, 0.022, 0.018, height - ft * 0.5, "Mat_Arch_Timber", frame_hex)
    place(0.0, 0.052, height * 0.06, width - ft * 0.5, 0.018, 0.020, "Mat_Arch_Timber", frame_hex)

    if sockets is not None and socket_name is not None:
        sockets[socket_name] = (
            round(cx + out[0] * 0.16, 4),
            round(cy + out[1] * 0.16, 4),
            round(cz, 4),
        )


def _add_storybook_window(
    pb: PartBuilder,
    em: EmissiveBuilder,
    center: Sequence[float],
    width: float,
    height: float,
    *,
    facing: str = "-Y",
    frame_hex: str = SEASONED_DARK_OAK,
    shutter_hex: str | None = None,
    flowerbox: bool = False,
    leaded: bool = False,
    sockets: dict[str, tuple[float, float, float]] | None = None,
    socket_name: str | None = None,
) -> None:
    """Glowing mullioned window with optional painted shutters, blooming flowerbox & leaded muntins."""
    _add_lean_recessed_window(
        pb, em, center, width, height,
        facing=facing, frame_hex=frame_hex, sockets=sockets, socket_name=socket_name,
    )
    cx, cy, cz = center
    if facing == "-Y":
        out, tan, rot_z = (0.0, -1.0, 0.0), (1.0, 0.0, 0.0), 0.0
    elif facing == "+Y":
        out, tan, rot_z = (0.0, 1.0, 0.0), (-1.0, 0.0, 0.0), 180.0
    elif facing == "-X":
        out, tan, rot_z = (-1.0, 0.0, 0.0), (0.0, -1.0, 0.0), -90.0
    else:
        out, tan, rot_z = (1.0, 0.0, 0.0), (0.0, 1.0, 0.0), 90.0

    if shutter_hex:
        sw = width * 0.36
        for sign in (-1.0, 1.0):
            dist = sign * (width * 0.5 + sw * 0.5 + 0.028)
            pb.add_box(
                (cx + tan[0] * dist + out[0] * 0.042, cy + tan[1] * dist + out[1] * 0.042, cz),
                (sw, 0.038, height + 0.03),
                "Mat_Arch_Timber",
                shutter_hex,
                rot_deg=(0.0, 0.0, rot_z),
            )

    if flowerbox:
        bx = cx + out[0] * 0.095
        by = cy + out[1] * 0.095
        bz = cz - height * 0.5 - 0.095
        pb.add_box((bx, by, bz), (width + 0.14, 0.15, 0.12), "Mat_Arch_Timber", WARM_TIMBER, rot_deg=(0.0, 0.0, rot_z))
        for bi in range(3):
            u = -width * 0.28 + width * 0.28 * bi
            fx = bx + tan[0] * u
            fy = by + tan[1] * u
            pb.add_box(
                (fx, fy, bz + 0.075),
                (0.13, 0.12, 0.085),
                "Mat_Foliage_Flowerbox",
                FLOWER_GREENS[bi % len(FLOWER_GREENS)],
                rot_deg=(0.0, 0.0, rot_z + 8.0 * bi),
            )
            pb.add_box(
                (fx + out[0] * 0.015, fy + out[1] * 0.015, bz + 0.125),
                (0.062, 0.062, 0.052),
                "Mat_Prop_Flower",
                FLOWER_BLOOMS[bi % len(FLOWER_BLOOMS)],
                rot_deg=(0.0, 0.0, rot_z + 18.0 * bi),
            )

    if leaded:
        px = cx + out[0] * 0.053
        py = cy + out[1] * 0.053
        pb.add_box((px, py, cz - height * 0.18), (width * 0.88, 0.016, 0.018), "Mat_Arch_Timber", frame_hex, rot_deg=(0.0, 0.0, rot_z))
        for sgn in (-1.0, 1.0):
            lx = px + tan[0] * (sgn * width * 0.22)
            ly = py + tan[1] * (sgn * width * 0.22)
            pb.add_box((lx, ly, cz), (0.018, 0.016, height * 0.86), "Mat_Arch_Timber", frame_hex, rot_deg=(0.0, 0.0, rot_z))


def _add_sculpted_thatch_roof(
    pb: PartBuilder,
    ridge_axis: str,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_ridge: float,
    *,
    overhang: float = 0.20,
    n_tiers: int = 3,
    cross_horns: bool = True,
    timber_hex: str = DARK_OAK,
) -> None:
    """Plush layered golden-straw reed thatch gable roof with scalloped eaves & ridge bolster."""
    cx = 0.5 * (x0 + x1)
    cy = 0.5 * (y0 + y1)
    span_x = (x1 - x0) + overhang * 2.0
    span_y = (y1 - y0) + overhang * 2.0

    def tier_color(ti: int) -> str:
        idx = int(round((ti / max(1, n_tiers - 1)) * (len(THATCH_GOLDEN) - 1)))
        return THATCH_GOLDEN[max(0, min(len(THATCH_GOLDEN) - 1, idx))]

    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]

    for sign in (-1.0, 1.0):
        if ridge_axis == "X":
            half_run = span_y * 0.5
            len_u = span_x
            eave_y = cy + sign * (half_run - 0.04)
            dx_u = len_u * 0.5 - 0.04
            pb.add_solid(
                [
                    (cx - dx_u, eave_y, z_eave - 0.05), (cx + dx_u, eave_y, z_eave - 0.05),
                    (cx + dx_u, cy, z_ridge - 0.05), (cx - dx_u, cy, z_ridge - 0.05),
                    (cx - dx_u, eave_y, z_eave + 0.01), (cx + dx_u, eave_y, z_eave + 0.01),
                    (cx + dx_u, cy, z_ridge + 0.01), (cx - dx_u, cy, z_ridge + 0.01),
                ],
                faces, "Mat_Arch_Timber", timber_hex,
            )
            for ti in range(n_tiers):
                t0 = max(0.0, (ti / n_tiers) - (0.04 if ti > 0 else 0.0))
                t1 = min(1.0, ((ti + 1) / n_tiers) + 0.035)
                thick_bot = 0.135 - 0.018 * ti
                thick_top = 0.105 - 0.014 * ti
                lift = ti * 0.015
                ya = cy + sign * (half_run * (1.0 - t0) + (0.02 if ti > 0 else 0.0))
                yb = cy + sign * (half_run * (1.0 - t1))
                za = z_eave + (z_ridge - z_eave) * t0 - (0.024 if ti == 0 else 0.0) + lift
                zb = z_eave + (z_ridge - z_eave) * t1 + lift
                xa0, xb0 = cx - len_u * 0.5, cx + len_u * 0.5
                col = tier_color(ti)
                pb.add_solid(
                    [
                        (xa0, ya, za - 0.01), (xb0, ya, za - 0.01), (xb0, yb, zb - 0.01), (xa0, yb, zb - 0.01),
                        (xa0, ya - sign * 0.02, za + thick_bot), (xb0, ya - sign * 0.02, za + thick_bot),
                        (xb0, yb, zb + thick_top), (xa0, yb, zb + thick_top),
                    ],
                    faces, "Mat_Arch_Roof", col, jitter=0.008,
                )
                n_b = max(3, int(round(len_u / 0.72)))
                bw = len_u / n_b
                stagger = (bw * 0.42) if (ti % 2 == 1) else 0.0
                for bi in range(n_b):
                    bx0 = max(xa0 + 0.02, xa0 + bi * bw + stagger - bw * 0.42)
                    bx1 = min(xb0 - 0.02, bx0 + bw * 0.72)
                    if bx1 - bx0 < 0.15:
                        continue
                    out_bump = 0.026 + ((bi + ti) % 2) * 0.012
                    b_thick = thick_bot * 0.56
                    y_tip = ya + sign * out_bump
                    y_back = ya + (yb - ya) * 0.34
                    z_back = za + (zb - za) * 0.34
                    pb.add_solid(
                        [
                            (bx0, y_tip, za - 0.010), (bx1, y_tip, za - 0.010), (bx1, y_back, z_back), (bx0, y_back, z_back),
                            (bx0, y_tip - sign * 0.015, za + b_thick), (bx1, y_tip - sign * 0.015, za + b_thick),
                            (bx1, y_back, z_back + b_thick * 0.84), (bx0, y_back, z_back + b_thick * 0.84),
                        ],
                        faces, "Mat_Arch_Roof", col, jitter=0.010,
                    )
        else:
            half_run = span_x * 0.5
            len_u = span_y
            eave_x = cx + sign * (half_run - 0.04)
            dy_u = len_u * 0.5 - 0.04
            pb.add_solid(
                [
                    (eave_x, cy - dy_u, z_eave - 0.05), (eave_x, cy + dy_u, z_eave - 0.05),
                    (cx, cy + dy_u, z_ridge - 0.05), (cx, cy - dy_u, z_ridge - 0.05),
                    (eave_x, cy - dy_u, z_eave + 0.01), (eave_x, cy + dy_u, z_eave + 0.01),
                    (cx, cy + dy_u, z_ridge + 0.01), (cx, cy - dy_u, z_ridge + 0.01),
                ],
                faces, "Mat_Arch_Timber", timber_hex,
            )
            for ti in range(n_tiers):
                t0 = max(0.0, (ti / n_tiers) - (0.04 if ti > 0 else 0.0))
                t1 = min(1.0, ((ti + 1) / n_tiers) + 0.035)
                thick_bot = 0.13 - 0.016 * ti
                thick_top = 0.10 - 0.012 * ti
                lift = ti * 0.014
                xa = cx + sign * (half_run * (1.0 - t0) + (0.02 if ti > 0 else 0.0))
                xb = cx + sign * (half_run * (1.0 - t1))
                za = z_eave + (z_ridge - z_eave) * t0 - (0.024 if ti == 0 else 0.0) + lift
                zb = z_eave + (z_ridge - z_eave) * t1 + lift
                ya0, yb0 = cy - len_u * 0.5, cy + len_u * 0.5
                col = tier_color(ti)
                pb.add_solid(
                    [
                        (xa, ya0, za - 0.01), (xa, yb0, za - 0.01), (xb, yb0, zb - 0.01), (xb, ya0, zb - 0.01),
                        (xa - sign * 0.02, ya0, za + thick_bot), (xa - sign * 0.02, yb0, za + thick_bot),
                        (xb, yb0, zb + thick_top), (xb, ya0, zb + thick_top),
                    ],
                    faces, "Mat_Arch_Roof", col, jitter=0.008,
                )

    bolster_z = z_ridge + 0.085
    if ridge_axis == "X":
        pb.add_frustum((cx, cy, bolster_z), 0.092, 0.092, span_x + 0.03, 7, "Mat_Arch_Roof", "#DFB14F", rot_deg=(0.0, 90.0, 0.0))
        n_ties = max(2, int(round(span_x / 0.85)))
        for k in range(n_ties):
            tx = (cx - span_x * 0.34) + (span_x * 0.68 * k / max(1, n_ties - 1))
            pb.add_frustum((tx, cy, bolster_z), 0.100, 0.100, 0.036, 7, "Mat_Arch_Timber", timber_hex, rot_deg=(0.0, 90.0, 0.0))
        if cross_horns:
            for ex in (cx - span_x * 0.44, cx + span_x * 0.44):
                pb.add_beam_between((ex, cy - 0.18, bolster_z - 0.11), (ex, cy + 0.11, bolster_z + 0.13), 0.044, 0.044, "Mat_Arch_Timber", timber_hex)
                pb.add_beam_between((ex, cy + 0.18, bolster_z - 0.11), (ex, cy - 0.11, bolster_z + 0.13), 0.044, 0.044, "Mat_Arch_Timber", timber_hex)
    else:
        pb.add_frustum((cx, cy, bolster_z), 0.088, 0.088, span_y + 0.03, 7, "Mat_Arch_Roof", "#DFB14F", rot_deg=(90.0, 0.0, 0.0))


def _add_lean_shingle_slope(
    pb: PartBuilder,
    eave_p0: Sequence[float],
    eave_p1: Sequence[float],
    ridge_p0: Sequence[float],
    ridge_p1: Sequence[float],
    shingle_palette: Sequence[str],
    *,
    shingle_w: float = 0.64,
    course_step: float = 0.52,
    subroof_hex: str = "#5E3C23",
) -> None:
    """Economical 3D staggered roof slope (solid subroof + crisp overlapping shingle courses)."""
    from mathutils import Matrix

    ep0, ep1, rp0, rp1 = Vector(eave_p0), Vector(eave_p1), Vector(ridge_p0), Vector(ridge_p1)
    u_dir = (ep1 - ep0).normalized()
    v_vec = rp0 - ep0
    slope_len = v_vec.length
    v_dir = v_vec.normalized()
    n_dir = u_dir.cross(v_dir).normalized()
    if n_dir.z < 0.0:
        n_dir = -n_dir

    dn = -n_dir * 0.072
    d0, d1, d2, d3 = ep0 + u_dir * 0.025, ep1 - u_dir * 0.025, rp1 - u_dir * 0.025, rp0 + u_dir * 0.025
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    pb.add_solid(
        [tuple(d0 + dn), tuple(d1 + dn), tuple(d2 + dn), tuple(d3 + dn), tuple(d0), tuple(d1), tuple(d2), tuple(d3)],
        faces, "Mat_Arch_Timber", subroof_hex,
    )

    n_courses = max(2, round(slope_len / course_step))
    actual_step = slope_len / n_courses
    shingle_len = actual_step * 1.18
    shingle_thick = 0.046

    for c in range(n_courses):
        t_start = c / n_courses
        row_origin = ep0.lerp(rp0, t_start)
        row_end = ep1.lerp(rp1, t_start)
        row_span = (row_end - row_origin).length
        row_dir = (row_end - row_origin).normalized()

        kick_deg = 3.2 if c == 0 else (1.4 if c == 1 else 0.0)
        overlap_deg = 2.5 + kick_deg
        rot_kick = Matrix.Rotation(math.radians(-overlap_deg), 3, row_dir)
        s_v = (rot_kick @ v_dir).normalized()
        s_n = row_dir.cross(s_v).normalized()
        if s_n.z < 0.0:
            s_n = -s_n

        stagger = (shingle_w * 0.48) if (c % 2 == 1) else 0.0
        cursor = 0.0
        s_idx = 0
        while cursor < row_span - 0.04:
            target_w = (shingle_w * 0.55 + stagger) if s_idx == 0 else shingle_w
            if cursor + target_w > row_span - 0.12:
                target_w = row_span - cursor
            w_eff = max(0.08, target_w - 0.012)
            u_mid = cursor + target_w * 0.5
            len_eff = min(shingle_len, slope_len - c * actual_step + 0.04)
            tilt_lift = len_eff * 0.52 * math.sin(math.radians(overlap_deg))
            lift = 0.012 + tilt_lift + (0.010 if c == 0 else 0.0)
            base_center = row_origin + row_dir * u_mid + n_dir * lift

            rot_m = Matrix((row_dir, s_v, s_n)).transposed().to_4x4()
            xform = Matrix.Translation(base_center + s_v * (len_eff * 0.46) + s_n * (shingle_thick * 0.5)) @ rot_m
            hx0, hx1, hy, hz = w_eff * 0.5, w_eff * 0.48, len_eff * 0.5, shingle_thick * 0.5
            s_verts = [
                (-hx0, -hy, -hz * 0.6), (hx0, -hy, -hz * 0.6), (hx1, hy, -hz), (-hx1, hy, -hz),
                (-hx0, -hy, hz), (hx0, -hy, hz), (hx1, hy, hz * 0.45), (-hx1, hy, hz * 0.45),
            ]
            col = shingle_palette[(c * 5 + s_idx * 3) % len(shingle_palette)]
            pb.add_solid(s_verts, faces, "Mat_Arch_Roof", col, xform=xform, jitter=0.012)
            cursor += target_w
            s_idx += 1


def _add_lean_gable_roof(
    pb: PartBuilder,
    ridge_axis: str,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_peak: float,
    shingle_palette: Sequence[str],
    *,
    timber_hex: str = SEASONED_DARK_OAK,
    ridge_hex: str | None = None,
    ridge_collar_hex: str | None = None,
    overhang: float = 0.18,
    shingle_w: float = 0.62,
    shingle_h: float = 0.50,
) -> None:
    """2-slope staggered shingle gable roof with proud bargeboards & optional copper/verdigris ridge cresting."""
    r_hex = ridge_hex or shingle_palette[min(2, len(shingle_palette) - 1)]
    if ridge_axis.upper() == "X":
        rx0, rx1 = x0 - overhang, x1 + overhang
        ey0, ey1 = y0 - overhang, y1 + overhang
        ym = 0.5 * (y0 + y1)
        _add_lean_shingle_slope(pb, (rx0, ey0, z_eave), (rx1, ey0, z_eave), (rx0, ym, z_peak), (rx1, ym, z_peak), shingle_palette, shingle_w=shingle_w, course_step=shingle_h)
        _add_lean_shingle_slope(pb, (rx1, ey1, z_eave), (rx0, ey1, z_eave), (rx1, ym, z_peak), (rx0, ym, z_peak), shingle_palette, shingle_w=shingle_w, course_step=shingle_h)
        for gx in (rx0 + 0.04, rx1 - 0.04):
            pb.add_beam_between((gx, ey0 - 0.02, z_eave - 0.03), (gx, ym, z_peak + 0.05), 0.082, 0.105, "Mat_Arch_Timber", timber_hex)
            pb.add_beam_between((gx, ey1 + 0.02, z_eave - 0.03), (gx, ym, z_peak + 0.05), 0.082, 0.105, "Mat_Arch_Timber", timber_hex)
        span = rx1 - rx0
        n_caps = max(3, round(span / 0.68))
        cw = span / n_caps
        for i in range(n_caps):
            cx_i = rx0 + (i + 0.5) * cw
            pb.add_box((cx_i, ym, z_peak + 0.048), (cw - 0.014, 0.14, 0.082), "Mat_Arch_RoofTrim", r_hex, jitter=0.008)
            if ridge_collar_hex and i < n_caps - 1:
                pb.add_box((rx0 + (i + 1) * cw, ym, z_peak + 0.056), (0.042, 0.155, 0.095), "Mat_Prop_Gold", ridge_collar_hex)
    else:
        ry0, ry1 = y0 - overhang, y1 + overhang
        ex0, ex1 = x0 - overhang, x1 + overhang
        xm = 0.5 * (x0 + x1)
        _add_lean_shingle_slope(pb, (ex0, ry1, z_eave), (ex0, ry0, z_eave), (xm, ry1, z_peak), (xm, ry0, z_peak), shingle_palette, shingle_w=shingle_w, course_step=shingle_h)
        _add_lean_shingle_slope(pb, (ex1, ry0, z_eave), (ex1, ry1, z_eave), (xm, ry0, z_peak), (xm, ry1, z_peak), shingle_palette, shingle_w=shingle_w, course_step=shingle_h)
        for gy in (ry0 + 0.04, ry1 - 0.04):
            pb.add_beam_between((ex0 - 0.02, gy, z_eave - 0.03), (xm, gy, z_peak + 0.05), 0.082, 0.105, "Mat_Arch_Timber", timber_hex)
            pb.add_beam_between((ex1 + 0.02, gy, z_eave - 0.03), (xm, gy, z_peak + 0.05), 0.082, 0.105, "Mat_Arch_Timber", timber_hex)
        span = ry1 - ry0
        n_caps = max(3, round(span / 0.68))
        cw = span / n_caps
        for i in range(n_caps):
            cy_i = ry0 + (i + 0.5) * cw
            pb.add_box((xm, cy_i, z_peak + 0.048), (0.14, cw - 0.014, 0.082), "Mat_Arch_RoofTrim", r_hex, jitter=0.008)
            if ridge_collar_hex and i < n_caps - 1:
                pb.add_box((xm, ry0 + (i + 1) * cw, z_peak + 0.056), (0.155, 0.042, 0.095), "Mat_Prop_Gold", ridge_collar_hex)


def _add_roof_dormer(
    pb: PartBuilder,
    em: EmissiveBuilder,
    cx: float,
    y_face: float,
    z_base: float,
    *,
    width: float = 0.58,
    height: float = 0.52,
    depth: float = 0.64,
    roof_palette: Sequence[str] = TERRACOTTA_ROOF,
    ridge_hex: str | None = None,
    wall_hex: str = WARM_CREAM_PLASTER,
    trim_hex: str = SEASONED_DARK_OAK,
    sockets: dict[str, tuple[float, float, float]] | None = None,
    socket_name: str | None = None,
) -> None:
    """Gabled roof dormer with glowing mullioned window & pitched tile/slate hood."""
    pb.add_box((cx, y_face + depth * 0.5, z_base + height * 0.5), (width, depth, height), "Mat_Arch_Plaster", wall_hex)
    pb.add_gable_prism("Y", cx - width * 0.5, cx + width * 0.5, y_face, y_face + depth, z_base + height, z_base + height + width * 0.46, "Mat_Arch_Plaster", wall_hex)
    for sx in (-1.0, 1.0):
        pb.add_box((cx + sx * (width * 0.5), y_face - 0.01, z_base + height * 0.5), (0.058, 0.058, height), "Mat_Arch_Timber", trim_hex)
    ov = 0.08
    ry0, ry1 = y_face - ov, y_face + depth + 0.14
    z_eave = z_base + height - 0.02
    z_peak = z_base + height + width * 0.48
    ex0, ex1 = cx - width * 0.5 - ov, cx + width * 0.5 + ov
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    th = 0.058
    for ex, col in ((ex0, roof_palette[0]), (ex1, roof_palette[1 % len(roof_palette)])):
        pb.add_solid(
            [
                (ex, ry1, z_eave), (ex, ry0, z_eave), (cx, ry0, z_peak), (cx, ry1, z_peak),
                (ex, ry1, z_eave + th), (ex, ry0, z_eave + th), (cx, ry0, z_peak + th), (cx, ry1, z_peak + th),
            ],
            faces, "Mat_Arch_Roof", col,
        )
    r_col = ridge_hex or roof_palette[min(2, len(roof_palette) - 1)]
    pb.add_box((cx, 0.5 * (ry0 + ry1), z_peak + 0.05), (0.11, ry1 - ry0, 0.065), "Mat_Arch_RoofTrim", r_col)
    _add_lean_recessed_window(
        pb, em, (cx, y_face, z_base + height * 0.52),
        width * 0.58, height * 0.62, facing="-Y", frame_hex=trim_hex,
        sockets=sockets, socket_name=socket_name,
    )


def _add_riverstone_chimney(
    pb: PartBuilder,
    x: float,
    y: float,
    z_top: float,
    *,
    base_w: float = 0.54,
    base_d: float | None = None,
) -> tuple[float, float, float]:
    """
    Stacked riverstone hearth chimney tapering cleanly from `z = 0.0` to `z_top` (cap top = `z_top`).
    Returns exact `(x, y, z_top)` for `Chimney_Socket`.
    """
    bd = base_d if base_d is not None else base_w * 0.94
    shaft_top = z_top - 0.22
    n_tiers = 6
    dz = shaft_top / n_tiers
    for i in range(n_tiers):
        frac = i / max(1, n_tiers - 1)
        scale = 1.06 - 0.32 * frac
        cz = (i + 0.5) * dz
        pb.add_box(
            (x, y, cz),
            (base_w * scale, bd * scale, dz * 1.05),
            "Mat_Arch_Stone",
            RIVERSTONE_COURSES[i % len(RIVERSTONE_COURSES)],
            rot_deg=(0.0, 0.0, ((i % 3) - 1) * 1.8),
        )
    top_w = base_w * 0.74
    top_d = bd * 0.74
    pb.add_box((x, y, shaft_top + 0.03), (top_w * 1.18, top_d * 1.16, 0.06), "Mat_Arch_Stone", SLATE_BUFF_CAP)
    for sx in (-1.0, 1.0):
        pb.add_box((x + sx * (top_w * 0.35), y, shaft_top + 0.115), (0.075, top_d * 0.72, 0.11), "Mat_Arch_Stone", STONE_MID)
    pb.add_box((x, y, z_top - 0.025), (top_w * 1.14, top_d * 1.10, 0.05), "Mat_Arch_Stone", SLATE_BUFF_CAP)
    return (round(x, 4), round(y, 4), round(z_top, 4))


def _add_stone_or_brick_chimney(
    pb: PartBuilder,
    x: float,
    y: float,
    z_top: float,
    *,
    w: float = 0.46,
    d: float = 0.46,
    stone_base_h: float = 1.20,
    use_brick_upper: bool = True,
    stone_palette: Sequence[str] = SLATE_BUFF_STONE,
    copper_pot: bool = False,
) -> tuple[float, float, float]:
    """
    Dressed-stone (or stone-base + kiln-brick) chimney topping out cleanly at `z_top`.
    Returns exact `(x, y, z_top)` for `Chimney_Socket`.
    """
    pot_h = 0.18
    crown_h = 0.14
    shaft_top = z_top - pot_h - crown_h
    base_h = min(stone_base_h, shaft_top * 0.55)
    pb.add_box((x, y, base_h * 0.5), (w * 1.08, d * 1.08, base_h), "Mat_Arch_Stone", stone_palette[0], bevel=0.014)

    rem_h = max(0.2, shaft_top - base_h)
    n_tiers = 4
    dz = rem_h / n_tiers
    for i in range(n_tiers):
        frac = i / max(1, n_tiers - 1)
        scale = 1.02 - 0.14 * frac
        mat = "Mat_Arch_Brick" if use_brick_upper else "Mat_Arch_Stone"
        col = BRICK_COURSES[i % len(BRICK_COURSES)] if use_brick_upper else stone_palette[(i + 1) % len(stone_palette)]
        pb.add_box((x, y, base_h + (i + 0.5) * dz), (w * scale, d * scale, dz * 1.03), mat, col)

    pb.add_box((x, y, shaft_top + 0.035), (w * 0.98, d * 0.98, 0.07), "Mat_Arch_Stone", stone_palette[1 % len(stone_palette)])
    pb.add_box((x, y, shaft_top + 0.105), (w * 1.10, d * 1.10, 0.07), "Mat_Arch_Stone", STONE_LIGHT)
    pot_mat = "Mat_Arch_RoofTrim" if copper_pot else "Mat_Arch_Brick"
    pot_col = WARM_COPPER if copper_pot else BRICK_COURSES[0]
    rim_col = VERDIGRIS_COPPER if copper_pot else BRICK_COURSES[1]
    pb.add_frustum((x, y, z_top - 0.095), 0.105, 0.092, 0.15, 8, pot_mat, pot_col)
    pb.add_frustum((x, y, z_top - 0.015), 0.116, 0.108, 0.03, 8, pot_mat, rim_col)
    return (round(x, 4), round(y, 4), round(z_top, 4))


def _add_hanging_carriage_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    cx: float,
    cy: float,
    top_ring_z: float,
    *,
    scale: float = 0.84,
    brass_trim: bool = False,
    copper_trim: bool = False,
    bracket_from: tuple[float, float, float] | None = None,
) -> tuple[float, float, float]:
    """
    4-sided wrought-iron / brass / verdigris-copper hanging carriage lantern.
    Note: Total vertical drop from `top_ring_z` to bottom finial tip is `0.410 * scale`
    (e.g. `0.344u` at `scale=0.84`, `0.279u` at `scale=0.68`).
    Returns `(cx, cy, glass_cz)` for `light_lantern_*`.
    """
    s = scale
    if copper_trim:
        hood_col, hood_mat = VERDIGRIS_COPPER, "Mat_Arch_RoofTrim"
    elif brass_trim:
        hood_col, hood_mat = GOLD_BRASS, "Mat_Prop_Gold"
    else:
        hood_col, hood_mat = FORGED_IRON, "Mat_Prop_Iron"

    if bracket_from is not None:
        bx, by, bz = bracket_from
        pb.add_beam_between((bx, by, bz), (cx, cy, top_ring_z), 0.042 * s, 0.042 * s, "Mat_Prop_Iron", FORGED_IRON)
        pb.add_beam_between(
            (bx, by, bz - 0.14 * s),
            (0.5 * (bx + cx), 0.5 * (by + cy), top_ring_z - 0.01 * s),
            0.032 * s, 0.032 * s, "Mat_Prop_Iron", FORGED_IRON_EDGE,
        )

    pb.add_box((cx, cy, top_ring_z - 0.024 * s), (0.026 * s, 0.026 * s, 0.048 * s), "Mat_Prop_Iron", FORGED_IRON_EDGE)
    hood_top_z = top_ring_z - 0.048 * s
    pb.add_frustum((cx, cy, hood_top_z - 0.056 * s), 0.155 * s, 0.036 * s, 0.088 * s, 4, hood_mat, hood_col, rot_deg=(0.0, 0.0, 45.0))

    glass_top_z = hood_top_z - 0.100 * s
    glass_h = 0.210 * s
    glass_cz = glass_top_z - glass_h * 0.5
    glass_bot_z = glass_top_z - glass_h

    pb.add_box((cx, cy, glass_top_z), (0.186 * s, 0.186 * s, 0.024 * s), "Mat_Prop_Iron", FORGED_IRON_EDGE)
    pb.add_box((cx, cy, glass_bot_z), (0.144 * s, 0.144 * s, 0.024 * s), "Mat_Prop_Iron", FORGED_IRON)
    pb.add_frustum((cx, cy, glass_bot_z - 0.026 * s), 0.018 * s, 0.062 * s, 0.032 * s, 4, hood_mat, hood_col, rot_deg=(0.0, 0.0, 45.0))

    em.add_box((cx, cy, glass_cz), (0.138 * s, 0.138 * s, glass_h - 0.016 * s), "Emissive_Lantern")

    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pb.add_beam_between(
                (cx + sx * 0.062 * s, cy + sy * 0.062 * s, glass_bot_z + 0.006 * s),
                (cx + sx * 0.082 * s, cy + sy * 0.082 * s, glass_top_z - 0.006 * s),
                0.018 * s, 0.018 * s, "Mat_Prop_Iron", FORGED_IRON,
            )
    return (round(cx, 4), round(cy, 4), round(glass_cz, 4))


def _add_gallows_lamp_post(
    pb: PartBuilder,
    em: EmissiveBuilder,
    px: float,
    py: float,
    *,
    arm_dir: tuple[float, float] = (1.0, 0.0),
    height: float = 2.04,
    brass_trim: bool = False,
) -> tuple[float, float, float]:
    """Tall human-scale timber-gallows lamp post (`lantern bottom >= 1.59u` at `height = 2.04u`)."""
    pb.add_box((px, py, 0.08), (0.26, 0.26, 0.16), "Mat_Arch_Stone", SLATE_BUFF_STONE[1], bevel=0.016)
    pb.add_box((px, py, 0.20), (0.20, 0.20, 0.09), "Mat_Arch_Stone", SLATE_BUFF_CAP)
    pb.add_box((px, py, 0.28), (0.12, 0.12, 0.07), "Mat_Prop_Iron", FORGED_IRON)
    shaft_h = height - 0.28
    pb.add_box((px, py, 0.28 + shaft_h * 0.5), (0.092, 0.092, shaft_h), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    pb.add_box((px, py, height + 0.02), (0.124, 0.124, 0.042), "Mat_Arch_Timber", SEASONED_MID_OAK)

    dx, dy = arm_dir
    arm_len = 0.25
    lx, ly = px + dx * arm_len, py + dy * arm_len
    arm_z = height - 0.06
    pb.add_beam_between((px, py, arm_z), (lx + dx * 0.04, ly + dy * 0.04, arm_z), 0.066, 0.062, "Mat_Arch_Timber", HONEY_CEDAR_PLANKS[0])
    pb.add_beam_between((px, py, arm_z - 0.22), (px + dx * 0.16, py + dy * 0.16, arm_z - 0.01), 0.046, 0.046, "Mat_Arch_Timber", SEASONED_MID_OAK)
    pb.add_box((lx, ly, arm_z), (0.042, 0.074, 0.070), "Mat_Prop_Iron", FORGED_IRON)
    return _add_hanging_carriage_lantern(pb, em, lx, ly, arm_z - 0.032, scale=0.84, brass_trim=brass_trim)


def _add_clockface(
    pb: PartBuilder,
    center: tuple[float, float, float],
    facing: str,
    radius: float = 0.31,
) -> None:
    """Crisp readable clockface with copper/brass bezel, ivory dial & wrought-iron 10:10 hands."""
    cx, cy, cz = center
    if facing == "-Y":
        nx, ny, tx, ty, rot_disc = 0.0, -1.0, 1.0, 0.0, (90.0, 0.0, 0.0)
    elif facing == "+Y":
        nx, ny, tx, ty, rot_disc = 0.0, 1.0, -1.0, 0.0, (90.0, 0.0, 0.0)
    elif facing == "-X":
        nx, ny, tx, ty, rot_disc = -1.0, 0.0, 0.0, -1.0, (0.0, 90.0, 0.0)
    else:
        nx, ny, tx, ty, rot_disc = 1.0, 0.0, 0.0, 1.0, (0.0, 90.0, 0.0)

    def pt(u: float, v: float, out: float) -> tuple[float, float, float]:
        return (cx + tx * u + nx * out, cy + ty * u + ny * out, cz + v)

    pb.add_frustum(pt(0, 0, 0.016), radius * 1.14, radius * 1.12, 0.048, 10, "Mat_Arch_RoofTrim", WARM_COPPER, rot_deg=rot_disc)
    pb.add_frustum(pt(0, 0, 0.034), radius * 1.02, radius * 1.00, 0.028, 10, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=rot_disc)
    pb.add_frustum(pt(0, 0, 0.046), radius * 0.88, radius * 0.88, 0.018, 10, "Mat_Prop_Dial", CREAM_PLASTER, rot_deg=rot_disc)

    for h in (0, 3, 6, 9):
        ang = (h / 12.0) * math.pi * 2.0
        p0 = pt(math.sin(ang) * radius * 0.62, math.cos(ang) * radius * 0.62, 0.058)
        p1 = pt(math.sin(ang) * radius * 0.83, math.cos(ang) * radius * 0.83, 0.058)
        pb.add_beam_between(p0, p1, 0.024, 0.014, "Mat_Prop_Iron", IRON_DARK)

    p_mid = pt(0, 0, 0.066)
    pb.add_beam_between(p_mid, pt(-radius * 0.44, radius * 0.24, 0.066), 0.028, 0.016, "Mat_Prop_Iron", IRON_DARK)
    pb.add_beam_between(p_mid, pt(radius * 0.56, radius * 0.34, 0.070), 0.022, 0.014, "Mat_Prop_Iron", IRON_DARK)


def _add_heraldic_banner(
    pb: PartBuilder,
    x: float,
    y: float,
    z_top: float,
    width: float = 0.28,
    length: float = 0.76,
    banner_hex: str = COBALT_BANNER,
    trim_hex: str = GOLD_BRASS,
) -> None:
    """Hanging royal heraldic banner with brass cross-rod & crest."""
    pb.add_box((x, y, z_top), (width + 0.12, 0.036, 0.036), "Mat_Prop_Gold", GOLD_TRIM)
    pb.add_box((x, y - 0.01, z_top - length * 0.46), (width, 0.028, length * 0.88), "Mat_Arch_Awning", banner_hex)
    pb.add_box((x, y - 0.020, z_top - length * 0.36), (0.11, 0.020, 0.11), "Mat_Prop_Gold", trim_hex, rot_deg=(0.0, 45.0, 0.0))


def _add_pyramidal_spire_roof(
    pb: PartBuilder,
    cx: float,
    cy: float,
    half_w: float,
    z_base: float,
    z_tip: float,
    shingle_palette: Sequence[str],
    *,
    trim_hex: str = SEASONED_DARK_OAK,
    rib_mat: str = "Mat_Arch_Timber",
    rib_hex: str | None = None,
) -> None:
    """4-sided flared pyramidal spire roof with stepped courses & hip ridge ribs (timber or verdigris copper)."""
    r_hex = rib_hex or trim_hex
    pb.add_box((cx, cy, z_base + 0.034), (half_w * 2.18, half_w * 2.18, 0.070), rib_mat, trim_hex)
    n_tiers = 4
    h_tot = z_tip - z_base
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    for ti in range(n_tiers):
        t0, t1 = ti / n_tiers, (ti + 1) / n_tiers
        hw0 = max(0.03, half_w * 1.14 * ((1.0 - t0) ** 0.86))
        hw1 = max(0.01, half_w * 1.10 * ((1.0 - t1) ** 0.86))
        za = z_base + 0.038 + t0 * (h_tot - 0.038)
        zb = z_base + 0.038 + t1 * (h_tot - 0.038)
        pb.add_solid(
            [
                (cx - hw0, cy - hw0, za), (cx + hw0, cy - hw0, za), (cx + hw0, cy + hw0, za), (cx - hw0, cy + hw0, za),
                (cx - hw1, cy - hw1, zb), (cx + hw1, cy - hw1, zb), (cx + hw1, cy + hw1, zb), (cx - hw1, cy + hw1, zb),
            ],
            faces, "Mat_Arch_Roof", shingle_palette[ti % len(shingle_palette)],
        )
    eave_r = half_w * 1.15
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pb.add_beam_between((cx + sx * eave_r, cy + sy * eave_r, z_base + 0.045), (cx, cy, z_tip + 0.02), 0.052, 0.052, rib_mat, r_hex)


def _add_notice_board(pb: PartBuilder, x: float, y: float, yaw_deg: float = 16.0) -> None:
    """Human-scale village proclamation notice board (`top ~ 1.44u`, eye-level notes at `1.05u`)."""
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def loc(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (x + lx * ca - ly * sa, y + lx * sa + ly * ca, lz)

    for px in (-0.28, 0.28):
        pb.add_box(loc(px, 0.0, 0.66), (0.064, 0.064, 1.32), "Mat_Arch_Timber", DARK_OAK, rot_deg=(0, 0, yaw_deg))
    pb.add_box(loc(0.0, 0.0, 1.00), (0.56, 0.052, 0.42), "Mat_Arch_Timber", HONEY_TIMBER, rot_deg=(0, 0, yaw_deg))
    pb.add_box(loc(0.0, 0.0, 1.23), (0.64, 0.085, 0.050), "Mat_Arch_Timber", DARK_OAK, rot_deg=(0, 0, yaw_deg))
    pb.add_box(loc(0.0, -0.05, 1.33), (0.70, 0.19, 0.050), "Mat_Arch_Roof", CEDAR_SHINGLE_ROOF[0], rot_deg=(24.0, 0.0, yaw_deg))
    pb.add_box(loc(0.0, 0.05, 1.33), (0.70, 0.19, 0.050), "Mat_Arch_Roof", CEDAR_SHINGLE_ROOF[1], rot_deg=(-24.0, 0.0, yaw_deg))
    for nx, nz, tilt in ((-0.14, 1.02, 5.0), (0.14, 1.03, -3.0)):
        pb.add_box(loc(nx, -0.034, nz), (0.14, 0.012, 0.18), "Mat_Prop_Paper", CREAM_PLASTER, rot_deg=(0.0, tilt, yaw_deg))
        pb.add_box(loc(nx, -0.042, nz + 0.06), (0.028, 0.012, 0.028), "Mat_Prop_Wax", CRIMSON_ACCENT, rot_deg=(0.0, 0.0, yaw_deg))


def _add_civic_wood_bench(pb: PartBuilder, cx: float, cy: float, yaw_deg: float = 0.0) -> None:
    """Human-scale `0.44u`-seat milled-cedar & dark-oak civic bench."""
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def loc(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, lz)

    for sx in (-0.38, 0.38):
        pb.add_box(loc(sx, -0.14, 0.21), (0.062, 0.062, 0.42), "Mat_Prop_Wood", SEASONED_DARK_OAK, rot_deg=(0, 0, yaw_deg))
        pb.add_box(loc(sx, 0.15, 0.40), (0.060, 0.060, 0.80), "Mat_Prop_Wood", SEASONED_DARK_OAK, rot_deg=(0, 0, yaw_deg))
        pb.add_box(loc(sx, 0.0, 0.39), (0.056, 0.32, 0.050), "Mat_Prop_Wood", SEASONED_MID_OAK, rot_deg=(0, 0, yaw_deg))
    for sy, col in ((-0.10, HONEY_CEDAR_PLANKS[2]), (0.01, HONEY_CEDAR_PLANKS[0]), (0.12, HONEY_CEDAR_PLANKS[1])):
        pb.add_box(loc(0.0, sy, 0.425), (0.90, 0.092, 0.036), "Mat_Prop_Wood", col, rot_deg=(0, 0, yaw_deg))
    for bz, col in ((0.58, HONEY_CEDAR_PLANKS[0]), (0.72, HONEY_CEDAR_PLANKS[2])):
        pb.add_box(loc(0.0, 0.165, bz), (0.90, 0.038, 0.105), "Mat_Prop_Wood", col, rot_deg=(0, 0, yaw_deg))


def _add_flower_planter(pb: PartBuilder, x: float, y: float, z: float = 0.0, w: float = 0.54, along_x: bool = True) -> None:
    """Carved stone flower planter resting flush on `z`."""
    bw, bd = (w, 0.22) if along_x else (0.22, w)
    pb.add_box((x, y, z + 0.11), (bw, bd, 0.22), "Mat_Arch_Stone", STONE_WARM)
    pb.add_box((x, y, z + 0.22), (bw + 0.04, bd + 0.04, 0.045), "Mat_Arch_Stone", STONE_LIGHT)
    for i in range(3):
        frac = -0.28 + 0.28 * i
        fx = x + (frac * w if along_x else 0.0)
        fy = y + (0.0 if along_x else frac * w)
        pb.add_smooth_ellipsoid((fx, fy, z + 0.28), (0.095, 0.085, 0.070), "Mat_Foliage_Flowerbox", FLOWER_GREENS[i % len(FLOWER_GREENS)], u_segs=5, v_segs=3, wobble=0.04)
        pb.add_box((fx + 0.01, fy - 0.02, z + 0.34), (0.062, 0.062, 0.050), "Mat_Prop_Flowers", FLOWER_BLOOMS[i % len(FLOWER_BLOOMS)], rot_deg=(0.0, 0.0, 15.0 * i))


def _add_garden_shrub(pb: PartBuilder, x: float, y: float, bloom_idx: int = 0, scale: float = 1.0) -> None:
    pb.add_smooth_ellipsoid((x, y, 0.15 * scale), (0.17 * scale, 0.15 * scale, 0.14 * scale), "Mat_Foliage_Shrub", FLOWER_GREENS[0], u_segs=5, v_segs=3, wobble=0.05)
    pb.add_smooth_ellipsoid((x + 0.10 * scale, y + 0.06 * scale, 0.12 * scale), (0.12 * scale, 0.11 * scale, 0.11 * scale), "Mat_Foliage_Shrub", FLOWER_GREENS[1], u_segs=4, v_segs=3, wobble=0.05)
    pb.add_box((x - 0.04 * scale, y - 0.06 * scale, 0.23 * scale), (0.068 * scale, 0.068 * scale, 0.055 * scale), "Mat_Prop_Flowers", FLOWER_BLOOMS[bloom_idx % len(FLOWER_BLOOMS)], rot_deg=(0.0, 0.0, 22.0))


def _add_firewood_rack(pb: PartBuilder, x: float, y: float, z: float = 0.0) -> None:
    """Tidy cottage lean-to split-firewood log stack."""
    for sy in (-0.19, 0.19):
        pb.add_box((x, y + sy, z + 0.22), (0.20, 0.038, 0.44), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((x - 0.02, y, z + 0.46), (0.28, 0.46, 0.038), "Mat_Arch_Timber", WARM_TIMBER, rot_deg=(0.0, -15.0, 0.0))
    for rz, ys in ((0.075, (-0.11, 0.0, 0.11)), (0.17, (-0.055, 0.055))):
        for ly in ys:
            pb.add_frustum((x, y + ly, z + rz), 0.045, 0.044, 0.19, 6, "Mat_Prop_Log", LOG_BARK, rot_deg=(0.0, 90.0, 0.0))
            pb.add_frustum((x - 0.098, y + ly, z + rz), 0.038, 0.038, 0.010, 6, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 90.0, 0.0))


def _add_barrel_and_crate(pb: PartBuilder, bx: float, by: float, cx_pos: float | None = None, cy_pos: float | None = None, scale: float = 1.0) -> None:
    pb.add_frustum((bx, by, 0.22 * scale), 0.15 * scale, 0.15 * scale, 0.44 * scale, 8, "Mat_Prop_Barrel", HONEY_TIMBER)
    for hz in (0.11 * scale, 0.33 * scale):
        pb.add_frustum((bx, by, hz), 0.16 * scale, 0.16 * scale, 0.026 * scale, 8, "Mat_Prop_Iron", IRON_DARK)
    if cx_pos is not None and cy_pos is not None:
        s = 0.34 * scale
        pb.add_box((cx_pos, cy_pos, s * 0.5), (s, s, s), "Mat_Prop_Crate", CEDAR_DOOR, rot_deg=(0.0, 0.0, -14.0))


# ===========================================================================
# TOWN HALL TIERS 1..5 (`5x5`, strictly within `[-2.48, +2.48]`)
# ===========================================================================


def build_town_hall_t1(out_dir: str) -> AssetExportRecord:
    """
    Town Hall T1 (Lv.1, 5x5u) — Founder's Canvas Pavilion & Campfire:
    - Beloved dark tanned-leather & cream canvas A-frame Founder's Tent (`ridge ~ 2.35u`,
      `max_y ~ 2.48u`, clear front opening `1.56u >= 1.52u` high x `1.74u` wide).
    - Waist-high `0.75u` Charter Map Table + `0.44u` wooden camp stool inside open pavilion.
    - Brass pioneer lantern hung cleanly on a side front pole hook (`bottom = 1.60u >= 1.56u`).
    - Outdoor front-right stone campfire pit + 3-pole cooking tripod & kettle with explicit
      `Chimney_Socket` at `(1.08, 0.52, 1.24)` in Three.js (`ty = 0.52u`, `tz = 1.24u > 0.60u`)!
    """
    clear_scene()
    pb = PartBuilder(seed=821)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    px0, px1 = -1.58, 1.04
    py0, py1 = -0.10, 1.70
    pcx, pcy = 0.5 * (px0 + px1), 0.5 * (py0 + py1)
    pw = px1 - px0
    eave_z = 1.58
    leather_h = 1.22
    ridge_z = 2.35

    # 1. Corner grounding riverstones, woven earth rug & bark threshold log
    for sx, sy in ((px0 - 0.02, py0 + 0.02), (px1 + 0.02, py0 + 0.02), (px0 - 0.02, py1 + 0.02), (px1 + 0.02, py1 + 0.02)):
        pb.add_smooth_ellipsoid(
            (sx, sy, 0.07), (0.17, 0.15, 0.085), "Mat_Arch_Stone",
            RIVERSTONE_COURSES[0 if sx * sy > 0 else 2], u_segs=6, v_segs=4, wobble=0.10, flatten_bottom=0.50,
        )
    pb.add_box((pcx, pcy - 0.22, 0.017), (1.96, 1.18, 0.034), "Mat_Arch_Awning", FRONTIER_RUST)
    pb.add_box((pcx, pcy - 0.22, 0.033), (1.62, 0.90, 0.016), "Mat_Arch_Awning", CANVAS_OCHRE)
    pb.add_box((pcx, pcy - 0.22, 0.041), (1.24, 0.60, 0.012), "Mat_Arch_Awning", CANVAS_WEAVE)
    pb.add_frustum((pcx, py0 - 0.04, 0.050), 0.052, 0.052, 1.98, 7, "Mat_Arch_Timber", LOG_BARK, rot_deg=(0.0, 90.0, 0.0))

    # 2. Dark tanned-leather lower hide walls (0 -> 1.22u) + stitched cream canvas upper wall bands (1.20 -> 1.58u)
    _add_dark_leather_hide_wall(pb, (px0 + 0.04, py1 - 0.04), (px1 - 0.04, py1 - 0.04), 0.0, leather_h, n_stakes=7)
    _add_dark_leather_hide_wall(pb, (px0 + 0.04, py0 + 0.04), (px0 + 0.04, py1 - 0.04), 0.0, leather_h, n_stakes=5)
    _add_dark_leather_hide_wall(pb, (px1 - 0.04, py0 + 0.04), (px1 - 0.04, py1 - 0.04), 0.0, leather_h, n_stakes=5)
    _add_dark_leather_hide_wall(pb, (px0 + 0.04, py0 + 0.04), (px0 + 0.36, py0 + 0.04), 0.0, leather_h, n_stakes=2)
    _add_dark_leather_hide_wall(pb, (px1 - 0.36, py0 + 0.04), (px1 - 0.04, py0 + 0.04), 0.0, leather_h, n_stakes=2)

    pb.add_box((pcx, py1 - 0.04, 1.39), (pw - 0.08, 0.048, 0.38), "Mat_Arch_Awning", CANVAS_OAT)
    pb.add_box((px0 + 0.04, pcy, 1.39), (0.048, py1 - py0 - 0.08, 0.38), "Mat_Arch_Awning", CANVAS_OAT)
    pb.add_box((px1 - 0.04, pcy, 1.39), (0.048, py1 - py0 - 0.08, 0.38), "Mat_Arch_Awning", CANVAS_OAT)

    # Tied-back dark-leather entrance flaps framing a wide 1.74u x 1.56u clear front doorway!
    for fx in (px0 + 0.38, px1 - 0.38):
        pb.add_frustum((fx, py0 - 0.02, 0.78), 0.092, 0.120, 1.48, 7, "Mat_Arch_Awning", DARK_LEATHER_MID)
        pb.add_frustum((fx, py0 - 0.02, 0.86), 0.114, 0.114, 0.056, 7, "Mat_Prop_Rope", RAWHIDE_CORD)

    # Tall bark-on corner & gable ridge posts + front eave header pole (bottom = 1.554u >= 1.52u!)
    for sx in (px0 + 0.04, px1 - 0.04):
        pb.add_frustum((sx, pcy, ridge_z * 0.5), 0.068, 0.054, ridge_z + 0.06, 8, "Mat_Arch_Timber", LOG_BARK)
        pb.add_frustum((sx, py0 + 0.04, eave_z * 0.5), 0.058, 0.048, eave_z + 0.04, 7, "Mat_Arch_Timber", LOG_BARK)
        pb.add_frustum((sx, py1 - 0.04, eave_z * 0.5), 0.056, 0.046, eave_z + 0.04, 7, "Mat_Arch_Timber", LOG_BARK)
        pb.add_gable_prism("X", sx - 0.032, sx + 0.032, py0 + 0.06, py1 - 0.06, eave_z - 0.02, ridge_z - 0.03, "Mat_Arch_Awning", DARK_LEATHER)

    pb.add_frustum((pcx, py0 + 0.04, 1.60), 0.046, 0.046, pw + 0.36, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 90.0, 0.0))
    pb.add_frustum((pcx, py0 - 0.02, 1.64), 0.056, 0.056, 1.72, 8, "Mat_Arch_Awning", CANVAS_WEAVE, rot_deg=(0.0, 90.0, 0.0))
    for strap_x in (pcx - 0.56, pcx, pcx + 0.56):
        pb.add_frustum((strap_x, py0 - 0.02, 1.64), 0.064, 0.064, 0.040, 8, "Mat_Arch_Awning", DARK_LEATHER_DEEP, rot_deg=(0.0, 90.0, 0.0))

    # Pitched cream & oat canvas A-frame pavilion roof (ridge = 2.35u, horns ~ 2.48u)
    _add_pitched_canvas_roof(
        pb, "X", px0, px1, py0, py1, z_eave=eave_z, z_ridge=ridge_z,
        overhang_u=0.24, overhang_v=0.22, sag=0.024, cross_horns=False,
        add_guy_ropes=True, guy_sides=(1.0,),
    )
    for ex in (px0 - 0.16, px1 + 0.16):
        pb.add_beam_between((ex, pcy - 0.16, ridge_z - 0.08), (ex, pcy + 0.10, ridge_z + 0.12), 0.044, 0.044, "Mat_Arch_Timber", DARK_OAK)
        pb.add_beam_between((ex, pcy + 0.16, ridge_z - 0.08), (ex, pcy - 0.10, ridge_z + 0.12), 0.044, 0.044, "Mat_Arch_Timber", DARK_OAK)
    for gx, sx_out in ((px0 - 0.20, -1.0), (px1 + 0.20, 1.0)):
        peg_x, peg_y = gx + sx_out * 0.28, py0 - 0.16
        pb.add_beam_between((gx, py0 - 0.18, eave_z - 0.01), (peg_x, peg_y, 0.08), 0.016, 0.016, "Mat_Prop_Rope", RAWHIDE_CORD)
        pb.add_frustum((peg_x, peg_y, 0.08), 0.022, 0.016, 0.16, 6, "Mat_Arch_Timber", DARK_OAK)

    # 3. Waist-high 0.75u Founder's Charter Map Table + 0.44u Wooden Stool + Interior Supplies
    tx, ty = pcx - 0.06, py0 + 0.44
    pb.add_box((tx, ty, 0.722), (0.98, 0.54, 0.056), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.008)
    for sx in (-0.38, 0.38):
        pb.add_beam_between((tx + sx, ty - 0.20, 0.02), (tx + sx, ty + 0.20, 0.70), 0.048, 0.048, "Mat_Arch_Timber", DARK_OAK)
        pb.add_beam_between((tx + sx, ty + 0.20, 0.02), (tx + sx, ty - 0.20, 0.70), 0.048, 0.048, "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((tx, ty, 0.34), (0.82, 0.05, 0.05), "Mat_Arch_Timber", DARK_OAK)
    # Unrolled parchment charter map, scroll, wax seal & glowing tallow lamp
    pb.add_box((tx - 0.07, ty - 0.01, 0.757), (0.56, 0.36, 0.014), "Mat_Prop_Paper", _TH_PARCHMENT, rot_deg=(0.0, 0.0, 5.0))
    pb.add_frustum((tx - 0.35, ty - 0.02, 0.768), 0.024, 0.024, 0.37, 7, "Mat_Prop_Paper", CANVAS_OAT, rot_deg=(90.0, 0.0, 5.0))
    pb.add_box((tx + 0.08, ty - 0.08, 0.768), (0.045, 0.045, 0.012), "Mat_Prop_Wax", CRIMSON_ACCENT)
    pb.add_frustum((tx + 0.31, ty - 0.08, 0.776), 0.048, 0.064, 0.052, 8, "Mat_Arch_Brick", BRICK_COURSES[0])
    pb.add_frustum((tx + 0.31, ty - 0.08, 0.842), 0.034, 0.010, 0.090, 6, "Mat_Prop_Flame", _TH_FLAME_CORE)
    em.add_box((tx + 0.31, ty - 0.08, 0.832), (0.046, 0.046, 0.054), "Emissive_Window")
    sockets["light_window_01"] = (round(tx + 0.25, 4), round(ty - 0.18, 4), 0.92)

    # 0.44u wooden camp stool tucked right behind the charter table
    stx, sty = tx - 0.12, ty + 0.44
    pb.add_box((stx, sty, 0.420), (0.36, 0.30, 0.040), "Mat_Arch_Timber", HONEY_TIMBER)
    for lx_s in (-0.13, 0.13):
        for ly_s in (-0.10, 0.10):
            pb.add_beam_between((stx + lx_s * 1.12, sty + ly_s * 1.12, 0.0), (stx + lx_s, sty + ly_s, 0.405), 0.036, 0.036, "Mat_Arch_Timber", DARK_OAK)

    # Stowed pioneer supplies along rear interior wall
    _add_barrel_and_crate(pb, px1 - 0.42, py1 - 0.38, px0 + 0.46, py1 - 0.38, scale=0.96)
    pb.add_smooth_ellipsoid((pcx + 0.22, py1 - 0.40, 0.18), (0.18, 0.15, 0.21), "Mat_Prop_Sack", LINEN_HOMESPUN, u_segs=6, v_segs=4, wobble=0.06)

    # 4. Side Front Pole Hook Brass Lantern (bottom = 1.60u >= 1.56u, well clear of doorway!)
    hook_px, hook_py = px0 + 0.02, py0 + 0.02
    pb.add_frustum((hook_px, hook_py, 1.02), 0.054, 0.044, 2.04, 7, "Mat_Arch_Timber", LOG_BARK)
    sockets["light_lantern_01"] = _add_hanging_carriage_lantern(
        pb, em,
        cx=hook_px - 0.12,
        cy=hook_py - 0.26,
        top_ring_z=1.95,
        scale=0.84,
        brass_trim=True,
        bracket_from=(hook_px, hook_py, 1.98),
    )
    sockets["light_lantern_02"] = _add_hc_primitive_torch(pb, em, (1.56, -0.34, 0.0), height=1.12, lean_deg=(3.0, 4.0))

    # 5. Front-Right Outdoor Stone Campfire Pit + 3-Pole Kettle Tripod & Explicit Chimney_Socket
    cf_x, cf_y = 1.08, -1.24
    for si in range(9):
        ang = si * (math.pi * 2.0 / 9.0)
        pb.add_smooth_ellipsoid(
            (cf_x + math.cos(ang) * 0.33, cf_y + math.sin(ang) * 0.33, 0.082),
            (0.115, 0.10, 0.082), "Mat_Arch_Stone", RIVERSTONE_COURSES[si % len(RIVERSTONE_COURSES)],
            u_segs=6, v_segs=4, wobble=0.10, flatten_bottom=0.45,
        )
    pb.add_frustum((cf_x, cf_y, 0.028), 0.25, 0.25, 0.05, 8, "Mat_Prop_Iron", "#4A4642")
    pb.add_frustum((cf_x, cf_y, 0.095), 0.044, 0.036, 0.45, 6, "Mat_Prop_Log", DARK_OAK, rot_deg=(76.0, 0.0, 22.0))
    pb.add_frustum((cf_x, cf_y, 0.105), 0.044, 0.036, 0.45, 6, "Mat_Prop_Log", LOG_BARK, rot_deg=(76.0, 0.0, 112.0))
    pb.add_frustum((cf_x, cf_y, 0.175), 0.096, 0.022, 0.20, 7, "Mat_Prop_Flame", _TH_FLAME_OUTER)
    em.add_box((cf_x, cf_y, 0.145), (0.105, 0.105, 0.105), "Emissive_Hearth")
    sockets["light_hearth_01"] = (round(cf_x, 4), round(cf_y, 4), 0.44)

    apex = (cf_x, cf_y, 1.12)
    for ti in range(3):
        ang = ti * (math.pi * 2.0 / 3.0) + 0.35
        foot = (cf_x + math.cos(ang) * 0.54, cf_y + math.sin(ang) * 0.54, 0.0)
        pb.add_beam_between(foot, (apex[0] - math.cos(ang) * 0.05, apex[1] - math.sin(ang) * 0.05, apex[2] + 0.08), 0.038, 0.038, "Mat_Arch_Timber", LOG_BARK)
    pb.add_beam_between(apex, (cf_x, cf_y, 0.50), 0.018, 0.018, "Mat_Prop_Iron", IRON_DARK)
    pb.add_smooth_ellipsoid((cf_x, cf_y, 0.39), (0.15, 0.15, 0.125), "Mat_Prop_Iron", IRON_DARK, u_segs=8, v_segs=6, wobble=0.0)
    pb.add_frustum((cf_x, cf_y, 0.49), 0.12, 0.13, 0.04, 8, "Mat_Prop_Iron", "#4A5258")

    # Split-log sitting benches (~0.40u seat height), claim pennant stick (2.36u <= 2.48u), axe stump & logs
    for bx, by, rz, blen in ((1.92, -0.88, 68.0, 0.78), (0.70, -2.02, 12.0, 0.80)):
        rad_b = math.radians(rz)
        for leg_off in (-0.24, 0.24):
            pb.add_frustum((bx + math.cos(rad_b) * leg_off, by + math.sin(rad_b) * leg_off, 0.14), 0.065, 0.065, 0.28, 6, "Mat_Prop_Log", DARK_OAK)
        pb.add_frustum((bx, by, 0.32), 0.11, 0.11, blen, 7, "Mat_Prop_Log", HONEY_TIMBER, rot_deg=(0.0, 90.0, rz))
        pb.add_box((bx, by, 0.385), (blen - 0.04, 0.18, 0.042), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 0.0, rz))

    # Rock-braced frontier claim pennant stick (height 2.38u so overall T1 max_y stays ~2.48u)
    fp_x, fp_y, fp_h = -1.94, -1.16, 2.38
    pb.add_frustum((fp_x, fp_y, fp_h * 0.5), 0.046, 0.028, fp_h, 7, "Mat_Arch_Timber", LOG_BARK)
    for bi in range(5):
        ang = bi * (math.pi * 2.0 / 5.0)
        pb.add_smooth_ellipsoid((fp_x + math.cos(ang) * 0.14, fp_y + math.sin(ang) * 0.14, 0.08), (0.10, 0.09, 0.075), "Mat_Arch_Stone", RIVERSTONE_COURSES[bi % len(RIVERSTONE_COURSES)], u_segs=6, v_segs=3, wobble=0.10, flatten_bottom=0.45)
    p_verts = [
        (fp_x + 0.04, fp_y - 0.014, fp_h - 0.38), (fp_x + 0.54, fp_y - 0.044, fp_h - 0.25), (fp_x + 0.04, fp_y - 0.014, fp_h - 0.12),
        (fp_x + 0.04, fp_y + 0.014, fp_h - 0.38), (fp_x + 0.54, fp_y - 0.016, fp_h - 0.25), (fp_x + 0.04, fp_y + 0.014, fp_h - 0.12),
    ]
    pb.add_solid(p_verts, [(0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)], "Mat_Arch_Awning", FRONTIER_RUST)
    pb.add_box((fp_x + 0.12, fp_y - 0.008, fp_h - 0.25), (0.09, 0.034, 0.22), "Mat_Arch_Awning", CANVAS_OCHRE)

    # Chopping stump w/ axe + stacked felled pine logs + stepping stones
    pb.add_frustum((-1.62, -1.80, 0.19), 0.17, 0.155, 0.38, 8, "Mat_Prop_Log", LOG_BARK)
    pb.add_frustum((-1.62, -1.80, 0.382), 0.15, 0.15, 0.012, 8, "Mat_Prop_LogEnd", LOG_CUT_END)
    pb.add_box((-1.60, -1.80, 0.44), (0.15, 0.034, 0.12), "Mat_Prop_Iron", "#58636B", rot_deg=(0.0, -18.0, 22.0))
    pb.add_beam_between((-1.60, -1.80, 0.44), (-1.37, -1.90, 0.78), 0.034, 0.030, "Mat_Arch_Timber", HONEY_TIMBER)

    for off_x, lz in ((-0.12, 0.098), (0.12, 0.098), (0.0, 0.268)):
        pb.add_frustum((1.82 + off_x, 0.96, lz), 0.096, 0.092, 0.98, 8, "Mat_Prop_Log", LOG_BARK, rot_deg=(90.0, 0.0, 0.0))
        pb.add_frustum((1.82 + off_x, 0.466, lz), 0.084, 0.084, 0.012, 8, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(90.0, 0.0, 0.0))
    for ox, oy, oz, rx, ry, rz, ci in ((-0.12, -0.05, 0.09, 0.15, 0.12, 0.09, 0), (0.12, -0.06, 0.10, 0.16, 0.13, 0.10, 1), (0.02, 0.11, 0.09, 0.14, 0.12, 0.09, 2)):
        pb.add_smooth_ellipsoid((1.84 + ox, 1.82 + oy, oz), (rx, ry, rz), "Mat_Arch_Stone", _TH_FIELDSTONES[ci], u_segs=6, v_segs=4, wobble=0.12, flatten_bottom=0.45)

    pb.add_stepping_stones(
        [(-0.32, -0.84, 0.30, 0.20), (-0.18, -1.28, 0.28, 0.19), (-0.36, -1.72, 0.28, 0.18), (0.18, -1.46, 0.25, 0.17)],
        palette=SAND_PEBBLE_TONES,
    )

    clamp_pb_footprint(pb, 2.475, 2.475)
    _clamp_emissive_footprint(em, 2.475, 2.475)
    pb.to_object("TownHall_T1_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("TownHall_T1_Emissive")
    _add_chimney_socket((cf_x, cf_y, 0.52))
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "town_hall_t1", "building", footprint=(5, 5))


def build_town_hall_t2(out_dir: str) -> AssetExportRecord:
    """
    Town Hall T2 (Lv.2-3, 5x5u) — Pioneer Hewn-Log & Riverstone Meeting Lodge:
    - Saddle-notched hewn-log & clay-daub walls (`eave = 1.72u >= 1.66u`) on riverstone plinth.
    - Covered front timber porch (`0.14u` riverstone deck, `header bottom = 1.76u -> 1.62u >= 1.58u` clear!).
    - `1.12u x 1.46u` double oak charter doors + gleaming cast-bronze porch charter bell.
    - Warm `Emissive_Window` mullions + `light_window_*` sockets, town banner mast, and sturdy
      Riverstone Hearth Chimney rising to `ty = 3.28u` (`3.15..3.35u`) with `Chimney_Socket`!
    """
    clear_scene()
    pb = PartBuilder(seed=802)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    x0, x1 = -1.72, 1.64
    y0, y1 = -0.56, 1.38
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)  # cx = -0.04, cy = +0.41
    z_plinth = 0.28
    z_eave = 1.72
    z_ridge = 3.16

    # 1. Riverstone Foundation Plinth + 0.14u Covered Front Riverstone Porch Deck & Steps
    _add_riverstone_plinth(pb, x0, x1, y0, y1, z_plinth, seed=8021)

    porch_x0, porch_x1 = cx - 1.12, cx + 1.12
    porch_y0 = -1.46
    deck_h = 0.14
    pb.add_box((cx, 0.5 * (porch_y0 + y0), deck_h * 0.5), (porch_x1 - porch_x0, y0 - porch_y0 + 0.04, deck_h), "Mat_Arch_Stone", SLATE_BUFF_STONE[0], bevel=0.014)
    for px_r in (-1.08, -0.54, 0.0, 0.54, 1.00):
        pb.add_smooth_ellipsoid((px_r, porch_y0 - 0.02, 0.065), (0.16, 0.12, 0.075), "Mat_Arch_Stone", RIVERSTONE_COURSES[int(abs(px_r * 5)) % len(RIVERSTONE_COURSES)], u_segs=5, v_segs=3, wobble=0.08, flatten_bottom=0.55)
    pb.add_box((cx, porch_y0 - 0.18, 0.038), (1.42, 0.26, 0.076), "Mat_Arch_Stone", SLATE_BUFF_CAP, bevel=0.012)
    pb.add_stepping_stones(
        [(cx - 0.22, -1.90, 0.30, 0.20), (cx + 0.24, -1.94, 0.28, 0.19), (cx - 0.04, -2.24, 0.30, 0.19)],
        palette=COBBLE_APRON_STONES,
    )

    # 2. Saddle-Notched Hewn-Log & Clay-Daub Walls (z: 0.28 -> 1.72u, wall eave = 1.72u >= 1.66u!)
    _add_notched_log_walls(pb, x0, x1, y0, y1, z_plinth, z_eave, log_r=0.078, core_hex=CLAY_DAUB, notch_overhang=0.11)

    # 3. Covered Front Timber Porch (`header bottom = 1.76u -> 1.62u >= 1.58u` clear above `0.14u` deck!)
    post_y = porch_y0 + 0.09
    for sx in (-1.0, 1.0):
        px = cx + sx * 0.96
        pb.add_box((px, post_y, deck_h + 0.045), (0.18, 0.18, 0.09), "Mat_Arch_Stone", SLATE_BUFF_CAP)
        pb.add_frustum((px, post_y, 0.5 * (deck_h + 0.09 + 1.76)), 0.076, 0.068, 1.76 - (deck_h + 0.09), 8, "Mat_Arch_Timber", LOG_BARK)
        pb.add_beam_between((px, post_y, 1.46), (px - sx * 0.26, post_y, 1.76), 0.056, 0.056, "Mat_Arch_Timber", WARM_TIMBER)
        pb.add_beam_between((px, post_y, 1.46), (px, post_y + 0.28, 1.76), 0.056, 0.056, "Mat_Arch_Timber", WARM_TIMBER)
    # Heavy hewn-oak porch header beam (`z = 1.76 .. 1.87u`, clear height above 0.14u deck = 1.62u!)
    pb.add_box((cx, post_y, 1.815), (2.14, 0.12, 0.11), "Mat_Arch_Timber", DARK_OAK)
    for sx in (-1.0, 1.0):
        pb.add_beam_between((cx + sx * 0.96, post_y, 1.815), (cx + sx * 0.96, y0, 1.815), 0.11, 0.11, "Mat_Arch_Timber", DARK_OAK)

    # Double Oak Charter Doors (`1.12u x 1.46u` resting on `0.14u` stone deck -> top at `1.60u`)
    _add_door(
        pb, cx, y0 - 0.078, deck_h,
        width=1.12, height=1.46, double_door=True,
        frame_hex=DARK_OAK, plank_hex=CEDAR_DOOR, brass_knocker=True,
    )

    # Cast-Bronze Porch Charter Bell on side bracket of right porch post (bell bottom = 1.64u, clear of doorway!)
    bell_x, bell_y = cx + 1.14, post_y - 0.04
    pb.add_beam_between((cx + 0.96, post_y, 1.84), (bell_x + 0.04, bell_y, 1.84), 0.052, 0.052, "Mat_Arch_Timber", DARK_OAK)
    pb.add_beam_between((cx + 0.96, post_y, 1.68), (bell_x - 0.04, bell_y, 1.83), 0.038, 0.038, "Mat_Prop_Iron", FORGED_IRON)
    pb.add_box((bell_x, bell_y, 1.80), (0.042, 0.085, 0.055), "Mat_Prop_Iron", FORGED_IRON)
    pb.add_frustum((bell_x, bell_y, 1.71), 0.105, 0.052, 0.14, 8, "Mat_Prop_Gold", BRONZE_BELL)
    pb.add_frustum((bell_x, bell_y, 1.635), 0.118, 0.105, 0.024, 8, "Mat_Prop_Gold", GOLD_BRASS)
    pb.add_beam_between((bell_x - 0.06, bell_y + 0.02, 1.66), (cx + 1.03, post_y, 1.05), 0.016, 0.016, "Mat_Prop_Rope", RAWHIDE_CORD)

    # Hanging Pioneer Porch Lanterns outside porch posts (`top_ring_z = 2.08u` -> bottom = `1.74u >= 1.56u`!)
    sockets["light_lantern_01"] = _add_hanging_carriage_lantern(
        pb, em, cx - 1.16, post_y - 0.10, 2.08, scale=0.82, brass_trim=False,
        bracket_from=(cx - 0.96, post_y, 2.04),
    )
    sockets["light_lantern_02"] = _add_hanging_carriage_lantern(
        pb, em, cx + 1.16, post_y + 0.14, 2.08, scale=0.82, brass_trim=False,
        bracket_from=(cx + 0.96, post_y + 0.14, 2.04),
    )

    # 4. Warm Mullioned Emissive_Window Casements + light_window_* sockets
    _add_storybook_window(pb, em, (cx - 1.22, y0 - 0.082, 1.08), 0.44, 0.50, facing="-Y", frame_hex=DARK_OAK, shutter_hex=CEDAR_DOOR, sockets=sockets, socket_name="light_window_01")
    _add_storybook_window(pb, em, (cx + 1.22, y0 - 0.082, 1.08), 0.44, 0.50, facing="-Y", frame_hex=DARK_OAK, shutter_hex=CEDAR_DOOR, sockets=sockets, socket_name="light_window_02")
    _add_storybook_window(pb, em, (x0 - 0.082, cy, 1.08), 0.46, 0.50, facing="-X", frame_hex=DARK_OAK, shutter_hex=CEDAR_DOOR, sockets=sockets, socket_name="light_window_03")
    _add_storybook_window(pb, em, (x1 + 0.082, cy - 0.34, 1.08), 0.42, 0.48, facing="+X", frame_hex=DARK_OAK)
    _add_storybook_window(pb, em, (cx - 0.86, y1 + 0.082, 1.08), 0.44, 0.48, facing="+Y", frame_hex=DARK_OAK)
    _add_lean_recessed_window(pb, em, (x0 - 0.02, cy, 2.28), 0.36, 0.40, facing="-X", frame_hex=DARK_OAK, sockets=sockets, socket_name="light_window_04")

    # 5. Split Frontier Shake Main Lodge Roof (`ridge ~ 3.20u`) + Covered Porch Gable
    pb.add_gable_prism("X", x0, x1, y0, y1, z_eave, z_ridge - 0.02, "Mat_Arch_Plaster", CLAY_DAUB)
    # Exposed round-log purlin ends under main gable eaves
    for py_p, pz_p in ((cy - 0.52, 2.38), (cy + 0.52, 2.38), (cy, 3.06)):
        pb.add_frustum((cx, py_p, pz_p), 0.056, 0.056, (x1 - x0) + 0.54, 7, "Mat_Arch_Timber", LOG_BARK, rot_deg=(0.0, 90.0, 0.0))
        for sx in (-1.0, 1.0):
            pb.add_frustum((cx + sx * ((x1 - x0) * 0.5 + 0.274), py_p, pz_p), 0.048, 0.048, 0.012, 7, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 90.0, 0.0))
    _add_lean_gable_roof(
        pb, "X", x0, x1, y0, y1, z_eave - 0.03, z_ridge,
        shingle_palette=FRONTIER_SHAKE_ROOF, timber_hex=DARK_OAK,
        overhang=0.22, shingle_w=0.64, shingle_h=0.52,
    )

    pb.add_gable_prism("Y", cx - 0.98, cx + 0.98, post_y - 0.02, y0 + 0.44, 1.84, 2.54, "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((cx, post_y - 0.04, 2.18), (0.085, 0.06, 0.62), "Mat_Arch_Timber", DARK_OAK)
    for sx in (-1.0, 1.0):
        pb.add_beam_between((cx, post_y - 0.04, 1.98), (cx + sx * 0.48, post_y - 0.04, 2.24), 0.055, 0.05, "Mat_Arch_Timber", DARK_OAK)
    _add_lean_gable_roof(
        pb, "Y", cx - 0.98, cx + 0.98, post_y - 0.02, y0 + 0.46, 1.82, 2.56,
        shingle_palette=FRONTIER_SHAKE_ROOF, timber_hex=DARK_OAK,
        overhang=0.16, shingle_w=0.54, shingle_h=0.46,
    )

    # 6. Sturdy Riverstone Hearth Chimney rising to `ty = 3.28u` (`3.15..3.35u`) + Chimney_Socket!
    chim_loc = _add_riverstone_chimney(pb, x1 + 0.08, cy + 0.34, z_top=3.28, base_w=0.72, base_d=0.80)

    # 7. Town Banner Mast (`3.16u <= 3.28u`), Notice Board, Split-Log Bench & Firewood Stack
    bm_x, bm_y, bm_h = -2.02, -1.38, 3.16
    pb.add_frustum((bm_x, bm_y, bm_h * 0.5), 0.058, 0.036, bm_h, 8, "Mat_Arch_Timber", LOG_BARK)
    pb.add_smooth_ellipsoid((bm_x, bm_y, bm_h + 0.03), (0.055, 0.055, 0.055), "Mat_Prop_Gold", GOLD_TRIM, u_segs=6, v_segs=4, wobble=0.0)
    for bi in range(5):
        ang = bi * (math.pi * 2.0 / 5.0) + 0.2
        pb.add_smooth_ellipsoid((bm_x + math.cos(ang) * 0.16, bm_y + math.sin(ang) * 0.16, 0.09), (0.12, 0.10, 0.085), "Mat_Arch_Stone", RIVERSTONE_COURSES[bi % len(RIVERSTONE_COURSES)], u_segs=6, v_segs=3, wobble=0.10, flatten_bottom=0.45)
    pb.add_box((bm_x + 0.26, bm_y, bm_h - 0.22), (0.54, 0.042, 0.042), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((bm_x + 0.28, bm_y - 0.01, bm_h - 0.58), (0.44, 0.028, 0.66), "Mat_Arch_Awning", FRONTIER_RUST)
    pb.add_box((bm_x + 0.28, bm_y - 0.018, bm_h - 0.52), (0.14, 0.022, 0.14), "Mat_Arch_Awning", CANVAS_OCHRE, rot_deg=(0.0, 45.0, 0.0))

    _add_notice_board(pb, 1.66, -1.56, yaw_deg=-16.0)
    _add_firewood_rack(pb, x0 - 0.18, cy + 0.42, 0.0)
    _add_barrel_and_crate(pb, -1.78, -0.58, scale=0.94)

    clamp_pb_footprint(pb, 2.475, 2.475)
    _clamp_emissive_footprint(em, 2.475, 2.475)
    pb.to_object("TownHall_T2_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("TownHall_T2_Emissive")
    _add_chimney_socket(chim_loc)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "town_hall_t2", "building", footprint=(5, 5))


def build_town_hall_t3(out_dir: str) -> AssetExportRecord:
    """
    Town Hall T3 (Lv.4-5, 5x5u) — Timber-Framed & Cedar-Shingle Village Hall:
    - Warm half-timbered cream plaster walls (`eave = 1.92u`) on riverstone/ashlar plinth.
    - Civic double doors scaled to `1.18u x 1.52u`; covered front porch header at `z_bot = 1.86u`
      (`1.66u >= 1.62u` clear above `0.20u` deck!).
    - Honey-cedar shingle cross-gable roof & open-timber village ridge belfry (`max_y ~ 4.06u`).
    - Rooftop dressed-stone chimney (`ty = 3.92u`) + explicit `Chimney_Socket`.
    """
    clear_scene()
    pb = PartBuilder(seed=503)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    x0, x1 = -1.78, 1.78
    y0, y1 = -0.60, 1.44
    cx, cy = 0.0, 0.5 * (y0 + y1)
    z_plinth = 0.24
    z_eave = 1.92
    z_ridge = 3.34

    # 1. Plinth, Covered Porch Deck (`z = 0.20u`) & Entry Stepping Stones
    _add_riverstone_plinth(pb, x0, x1, y0, y1, z_plinth, seed=5031)

    porch_y0 = -1.48
    deck_h = 0.20
    pb.add_box((0.0, 0.5 * (porch_y0 + y0), deck_h * 0.5), (2.36, y0 - porch_y0 + 0.04, deck_h), "Mat_Arch_Timber", HONEY_CEDAR_PLANKS[1], bevel=0.012)
    pb.add_box((0.0, porch_y0, deck_h * 0.5), (2.40, 0.09, deck_h + 0.01), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    pb.add_box((0.0, porch_y0 - 0.18, 0.05), (1.56, 0.26, 0.10), "Mat_Arch_Stone", SLATE_BUFF_CAP, bevel=0.012)
    pb.add_stepping_stones(
        [(-0.24, -1.92, 0.28, 0.19), (0.24, -1.96, 0.27, 0.18), (-0.04, -2.24, 0.30, 0.19)],
        palette=COBBLE_APRON_STONES,
    )

    # 2. Warm Half-Timbered Cream-Plaster Walls (`z = 0.24 -> 1.92u`)
    pb.add_box((cx, cy, 0.5 * (z_plinth + z_eave)), (x1 - x0, y1 - y0, z_eave - z_plinth), "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    _add_tudor_framing(
        pb, x0, x1, y0, y1, z_plinth, z_eave,
        x_posts=(-0.86, 0.86), y_posts=(cy,),
        timber_hex=SEASONED_DARK_OAK, corner_braces=True, mid_rail_z=0.96, proud=0.030,
    )

    # 3. Covered Front Porch (`header bottom = 1.86u -> 1.66u >= 1.62u` clear above `0.20u` deck!) & `1.18u x 1.52u` Civic Double Doors
    post_y = porch_y0 + 0.09
    for sx in (-1.0, 1.0):
        px = sx * 1.04
        pb.add_box((px, post_y, deck_h + 0.04), (0.18, 0.18, 0.08), "Mat_Arch_Stone", SLATE_BUFF_CAP)
        pb.add_box((px, post_y, 0.5 * (deck_h + 0.08 + 1.86)), (0.115, 0.115, 1.86 - (deck_h + 0.08)), "Mat_Arch_Timber", SEASONED_DARK_OAK)
        pb.add_beam_between((px, post_y, 1.54), (px - sx * 0.28, post_y, 1.86), 0.058, 0.058, "Mat_Arch_Timber", SEASONED_MID_OAK)
        pb.add_beam_between((px, post_y, 1.54), (px, post_y + 0.28, 1.86), 0.058, 0.058, "Mat_Arch_Timber", SEASONED_MID_OAK)
    pb.add_box((0.0, post_y, 1.915), (2.28, 0.12, 0.11), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    for sx in (-1.0, 1.0):
        pb.add_beam_between((sx * 1.04, post_y, 1.915), (sx * 1.04, y0, 1.915), 0.11, 0.11, "Mat_Arch_Timber", SEASONED_DARK_OAK)

    _add_door(
        pb, 0.0, y0, deck_h,
        width=1.18, height=1.52, double_door=True,
        frame_hex=SEASONED_DARK_OAK, plank_hex=HONEY_CEDAR_PLANKS[0], brass_knocker=True,
    )

    sockets["light_lantern_01"] = _add_hanging_carriage_lantern(
        pb, em, -1.22, post_y - 0.10, 2.14, scale=0.84, brass_trim=False,
        bracket_from=(-1.04, post_y, 2.10),
    )
    sockets["light_lantern_02"] = _add_hanging_carriage_lantern(
        pb, em, 1.22, post_y - 0.10, 2.14, scale=0.84, brass_trim=False,
        bracket_from=(1.04, post_y, 2.10),
    )

    # 4. Honey-Cedar Shingle Cross-Gable Roof + Open-Timber Village Ridge Belfry (`max_y ~ 4.06u`)
    pb.add_gable_prism("X", x0, x1, y0, y1, z_eave, z_ridge - 0.02, "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    for gx, s_name in ((x0 - 0.015, "light_window_04"), (x1 + 0.015, None)):
        _add_lean_recessed_window(pb, em, (gx, cy, 2.48), 0.38, 0.42, facing="+X" if gx > 0 else "-X", frame_hex=SEASONED_DARK_OAK, sockets=sockets if s_name else None, socket_name=s_name)
    _add_lean_gable_roof(
        pb, "X", x0, x1, y0, y1, z_eave - 0.03, z_ridge,
        shingle_palette=CEDAR_SHINGLE_ROOF, timber_hex=SEASONED_DARK_OAK,
        overhang=0.22, shingle_w=0.68, shingle_h=0.54,
    )

    pb.add_gable_prism("Y", -1.06, 1.06, post_y - 0.02, y0 + 0.52, 1.94, 2.86, "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    pb.add_box((0.0, post_y - 0.04, 2.40), (0.085, 0.06, 0.78), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    for sx in (-1.0, 1.0):
        pb.add_beam_between((0.0, post_y - 0.04, 2.14), (sx * 0.54, post_y - 0.04, 2.46), 0.056, 0.05, "Mat_Arch_Timber", SEASONED_DARK_OAK)
    _add_lean_gable_roof(
        pb, "Y", -1.06, 1.06, post_y - 0.02, y0 + 0.54, 1.92, 2.88,
        shingle_palette=CEDAR_SHINGLE_ROOF, timber_hex=SEASONED_DARK_OAK,
        overhang=0.17, shingle_w=0.56, shingle_h=0.46,
    )

    # Open-Timber Village Ridge Belfry (`z_peak = 3.98u` + ridge cap `4.06u`)
    pb.add_box((0.0, cy, 3.38), (0.72, 0.64, 0.30), "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    _add_tudor_framing(pb, -0.36, 0.36, cy - 0.32, cy + 0.32, 3.24, 3.53, timber_hex=SEASONED_DARK_OAK, corner_braces=False)
    for sx in (-0.30, 0.30):
        for sy in (-0.26, 0.26):
            pb.add_box((sx, cy + sy, 3.66), (0.072, 0.072, 0.32), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    pb.add_frustum((0.0, cy, 3.67), 0.14, 0.065, 0.20, 8, "Mat_Prop_Gold", GOLD_BRASS)
    _add_lean_gable_roof(
        pb, "X", -0.36, 0.36, cy - 0.32, cy + 0.32, 3.78, 4.00,
        shingle_palette=CEDAR_SHINGLE_ROOF, timber_hex=SEASONED_DARK_OAK,
        overhang=0.11, shingle_w=0.40, shingle_h=0.32,
    )

    # 5. Shuttered Mullioned Windows, Rooftop Dressed-Stone Chimney (`3.92u` + Chimney_Socket) & Forecourt Props
    _add_storybook_window(pb, em, (-1.32, y0 - 0.015, 1.18), 0.48, 0.56, facing="-Y", shutter_hex=SHUTTER_GREEN, flowerbox=True, sockets=sockets, socket_name="light_window_01")
    _add_storybook_window(pb, em, (1.32, y0 - 0.015, 1.18), 0.48, 0.56, facing="-Y", shutter_hex=SHUTTER_GREEN, flowerbox=True, sockets=sockets, socket_name="light_window_02")
    _add_storybook_window(pb, em, (x1 + 0.015, cy, 1.18), 0.48, 0.56, facing="+X", shutter_hex=SHUTTER_GREEN, sockets=sockets, socket_name="light_window_03")
    _add_storybook_window(pb, em, (x0 - 0.015, cy, 1.18), 0.48, 0.56, facing="-X", shutter_hex=SHUTTER_GREEN)
    for sx in (-1.0, 1.0):
        _add_storybook_window(pb, em, (sx * 0.90, y1 + 0.015, 1.18), 0.44, 0.50, facing="+Y")

    chim_loc = _add_stone_or_brick_chimney(pb, 1.48, 1.24, z_top=3.92, w=0.46, d=0.46, stone_base_h=1.92, use_brick_upper=False, stone_palette=SLATE_BUFF_STONE)
    _add_notice_board(pb, -1.68, -1.58, yaw_deg=16.0)
    _add_civic_wood_bench(pb, 1.56, -1.60, yaw_deg=-14.0)
    _add_barrel_and_crate(pb, -1.94, 0.64, -1.98, 0.18, scale=0.92)

    clamp_pb_footprint(pb, 2.475, 2.475)
    _clamp_emissive_footprint(em, 2.475, 2.475)
    pb.to_object("TownHall_T3_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("TownHall_T3_Emissive")
    _add_chimney_socket(chim_loc)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "town_hall_t3", "building", footprint=(5, 5))


def build_town_hall_t4(out_dir: str) -> AssetExportRecord:
    """
    Town Hall T4 (Lv.6-7, 5x5u) — Half-Timbered Terracotta Guild Hall & Bell Cupola:
    - Cut-stone ground story raised to `z = 2.18u` so the `1.24u W x 1.62u H` stone entrance arch
      (`keystone top = 2.01u`) has a clean `17 cm` stone-and-timber spandrel below the jettied 2nd floor!
    - Bracketed `0.48u`-deep timber council balcony (`y = -1.30 -> -1.78`) with glazed French double doors!
    - Warm terracotta cross-gable roof, twin dormers, open-timber bell cupola (`max_y ~ 5.05u`),
      and rooftop stone-and-brick chimney + `Chimney_Socket`.
    """
    clear_scene()
    pb = PartBuilder(seed=504)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    z_story1 = 2.18
    # 1. Cut Slate-Buff Stone Ground Story + Front Entrance Bay (`z = 0.0 -> 2.18u`)
    _add_cut_stone_story(pb, -1.80, 1.80, -0.66, 1.54, 0.0, z_story1, palette=SLATE_BUFF_STONE, course_h=0.38)
    _add_cut_stone_story(pb, -1.00, 1.00, -1.18, -0.62, 0.0, z_story1, palette=SLATE_BUFF_STONE, course_h=0.38, front_quoins_only=True)

    # Cut-stone steps (`z = 0.20u` landing) & `1.24u x 1.62u` arched double doors (`keystone top = 2.01u < 2.18u`!)
    pb.add_box((0.0, -1.36, 0.10), (1.58, 0.36, 0.20), "Mat_Arch_Stone", SLATE_BUFF_STONE[0], bevel=0.016)
    pb.add_box((0.0, -1.62, 0.05), (1.74, 0.26, 0.10), "Mat_Arch_Stone", SLATE_BUFF_CAP, bevel=0.014)
    _add_door(
        pb, 0.0, -1.18, 0.20,
        width=1.24, height=1.62, double_door=True,
        stone_arch=True, arch_rise=0.18, stone_palette=SLATE_BUFF_STONE,
        frame_hex=SEASONED_DARK_OAK, plank_hex=CEDAR_DOOR, brass_knocker=True,
    )
    # Clean dark-oak spandrel beam between keystone (`2.01u`) and cantilevered 2nd floor (`2.18u`)
    pb.add_box((0.0, -1.21, 2.11), (1.96, 0.08, 0.09), "Mat_Arch_Timber", SEASONED_DARK_OAK)

    # Tall plaza gallows carriage lamps (`height = 2.04u -> lantern bottom = 1.60u >= 1.56u`)
    sockets["light_lantern_01"] = _add_gallows_lamp_post(pb, em, -1.48, -1.84, arm_dir=(1.0, 0.0), height=2.04, brass_trim=False)
    sockets["light_lantern_02"] = _add_gallows_lamp_post(pb, em, 1.48, -1.84, arm_dir=(-1.0, 0.0), height=2.04, brass_trim=False)

    _add_storybook_window(pb, em, (-1.40, -0.675, 1.18), 0.44, 0.56, facing="-Y", shutter_hex=SHUTTER_TEAL, flowerbox=True, sockets=sockets, socket_name="light_window_01")
    _add_storybook_window(pb, em, (1.40, -0.675, 1.18), 0.44, 0.56, facing="-Y", shutter_hex=SHUTTER_TEAL, flowerbox=True, sockets=sockets, socket_name="light_window_02")
    _add_storybook_window(pb, em, (1.815, 0.44, 1.18), 0.48, 0.58, facing="+X", shutter_hex=SHUTTER_TEAL, sockets=sockets, socket_name="light_window_04")
    _add_storybook_window(pb, em, (-1.815, 0.44, 1.18), 0.48, 0.58, facing="-X", shutter_hex=SHUTTER_TEAL)

    # 2. Cantilevered Half-Timbered Upper Guild Floor (`z = 2.18 -> 3.44u`)
    u_x0, u_x1 = -1.92, 1.92
    u_y0, u_y1 = -0.78, 1.64
    u_z0, u_z1 = z_story1, 3.44
    pb.add_box((0.0, 0.5 * (u_y0 + u_y1), 0.5 * (u_z0 + u_z1)), (u_x1 - u_x0, u_y1 - u_y0, u_z1 - u_z0), "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    _add_tudor_framing(pb, u_x0, u_x1, u_y0, u_y1, u_z0, u_z1, x_posts=(-0.98, 0.98), y_posts=(0.43,), timber_hex=SEASONED_DARK_OAK, corner_braces=True)
    _add_timber_corbels(pb, (-1.62, -1.18, 1.18, 1.62), -0.66, -1.0, u_z0, timber_hex=SEASONED_DARK_OAK)

    # Projecting Front Council Wing (`y = -1.30 .. -0.76`)
    c_y0 = -1.30
    pb.add_box((0.0, 0.5 * (c_y0 + u_y0), 0.5 * (u_z0 + u_z1)), (2.12, u_y0 - c_y0 + 0.04, u_z1 - u_z0), "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    _add_tudor_framing(pb, -1.06, 1.06, c_y0, u_y0, u_z0, u_z1, timber_hex=SEASONED_DARK_OAK, corner_braces=True)

    # Proper `0.48u`-Deep Bracketed Timber Council Balcony (`y = -1.30 -> -1.78`) + Glazed French Double Doors!
    bal_w = 1.56
    bal_d = 0.48
    bal_y0 = c_y0 - bal_d  # -1.78
    pb.add_box((0.0, c_y0 - bal_d * 0.5, u_z0 + 0.04), (bal_w, bal_d + 0.04, 0.08), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    pb.add_box((0.0, c_y0 - bal_d * 0.5, u_z0 + 0.085), (bal_w - 0.06, bal_d - 0.02, 0.03), "Mat_Arch_Timber", HONEY_CEDAR_PLANKS[0])
    # Heavy diagonal timber balcony brackets flanking the stone arch below (zero arch collision!)
    for bx in (-0.90, -0.72, 0.72, 0.90):
        pb.add_beam_between((bx, -1.18, u_z0 - 0.42), (bx, bal_y0 + 0.08, u_z0 + 0.02), 0.072, 0.072, "Mat_Arch_Timber", SEASONED_DARK_OAK)
    # Turned timber balcony balustrade (`0.42u` rail height: `z = 2.27 -> 2.69u`)
    rail_z = u_z0 + 0.50
    for sx in (-1.0, 1.0):
        nx = sx * (bal_w * 0.5 - 0.04)
        pb.add_box((nx, bal_y0 + 0.04, u_z0 + 0.29), (0.078, 0.078, 0.44), "Mat_Arch_Timber", SEASONED_DARK_OAK)
        pb.add_box((nx, c_y0 - bal_d * 0.5, rail_z), (0.065, bal_d, 0.055), "Mat_Arch_Timber", SEASONED_DARK_OAK)
        for ky in (bal_y0 + 0.18, bal_y0 + 0.34):
            pb.add_frustum((nx, ky, u_z0 + 0.28), 0.024, 0.020, 0.36, 6, "Mat_Arch_Timber", HONEY_CEDAR_PLANKS[1])
    pb.add_box((0.0, bal_y0 + 0.04, rail_z), (bal_w, 0.068, 0.055), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    for kx in (-0.54, -0.36, -0.18, 0.0, 0.18, 0.36, 0.54):
        pb.add_frustum((kx, bal_y0 + 0.04, u_z0 + 0.28), 0.024, 0.020, 0.36, 6, "Mat_Arch_Timber", HONEY_CEDAR_PLANKS[1])

    _add_french_balcony_doors(pb, em, sockets, "light_window_03", 0.0, c_y0, u_z0 + 0.08, width=0.92, height=1.08)
    _add_heraldic_banner(pb, -0.82, c_y0 - 0.04, u_z1 - 0.08, width=0.24, length=0.68, banner_hex=SHUTTER_TEAL)
    _add_heraldic_banner(pb, 0.82, c_y0 - 0.04, u_z1 - 0.08, width=0.24, length=0.68, banner_hex=CRIMSON_ACCENT)

    for sx in (-1.0, 1.0):
        _add_storybook_window(pb, em, (sx * 1.46, u_y0 - 0.01, 2.82), 0.42, 0.50, facing="-Y", shutter_hex=SHUTTER_TEAL)
        _add_storybook_window(pb, em, (sx * u_x1, 0.44, 2.82), 0.46, 0.52, facing="+X" if sx > 0 else "-X", shutter_hex=SHUTTER_TEAL)

    # 3. Pitched Warm Terracotta Cross-Gable Roofs + Twin Dormers + Open-Timber Bell Cupola (`max_y ~ 5.05u`)
    pb.add_gable_prism("X", u_x0, u_x1, u_y0, u_y1, u_z1, 4.36, "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    _add_lean_gable_roof(
        pb, "X", u_x0, u_x1, u_y0, u_y1, u_z1 - 0.03, 4.38,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=SEASONED_DARK_OAK,
        overhang=0.22, shingle_w=0.88, shingle_h=0.70,
    )

    pb.add_gable_prism("Y", -1.06, 1.06, c_y0, 0.44, u_z1, 4.16, "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    _add_lean_gable_roof(
        pb, "Y", -1.06, 1.06, c_y0, 0.42, u_z1 - 0.03, 4.18,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=SEASONED_DARK_OAK,
        overhang=0.18, shingle_w=0.74, shingle_h=0.60,
    )

    _add_roof_dormer(pb, em, -1.44, -0.52, 3.56, width=0.50, height=0.46, depth=0.58, roof_palette=TERRACOTTA_ROOF, trim_hex=SEASONED_DARK_OAK)
    _add_roof_dormer(pb, em, 1.44, -0.52, 3.56, width=0.50, height=0.46, depth=0.58, roof_palette=TERRACOTTA_ROOF, trim_hex=SEASONED_DARK_OAK)

    # Open-Timber Terracotta Bell Cupola (`z_tip = 5.05u`)
    by = 0.24
    pb.add_box((0.0, by, 4.28), (0.86, 0.80, 0.32), "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    _add_tudor_framing(pb, -0.43, 0.43, by - 0.40, by + 0.40, 4.14, 4.44, timber_hex=SEASONED_DARK_OAK, corner_braces=False)
    for sx in (-0.34, 0.34):
        for sy in (-0.32, 0.32):
            pb.add_box((sx, by + sy, 4.58), (0.082, 0.082, 0.30), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    pb.add_frustum((0.0, by, 4.58), 0.18, 0.08, 0.24, 8, "Mat_Prop_Gold", GOLD_BRASS)
    em.add_box((0.0, by, 4.66), (0.12, 0.12, 0.10), "Emissive_Lantern")
    sockets["light_lantern_03"] = (0.0, round(by, 4), 4.62)
    _add_pyramidal_spire_roof(pb, 0.0, by, half_w=0.42, z_base=4.72, z_tip=4.95, shingle_palette=TERRACOTTA_ROOF, trim_hex=SEASONED_DARK_OAK)
    pb.add_frustum((0.0, by, 5.00), 0.032, 0.012, 0.10, 6, "Mat_Prop_Gold", GOLD_BRASS)

    # 4. Rooftop Cut-Stone & Kiln-Brick Chimney (`z_top = 4.66u` + Chimney_Socket) & Forecourt Planters
    chim_loc = _add_stone_or_brick_chimney(pb, 1.48, 1.32, z_top=4.66, w=0.46, d=0.46, stone_base_h=z_story1, use_brick_upper=True, stone_palette=SLATE_BUFF_STONE)
    _add_notice_board(pb, -1.86, -1.42, yaw_deg=14.0)
    _add_flower_planter(pb, 1.46, -0.96, 0.0, w=0.54)
    _add_flower_planter(pb, -1.46, -0.96, 0.0, w=0.54)

    clamp_pb_footprint(pb, 2.475, 2.475)
    _clamp_emissive_footprint(em, 2.475, 2.475)
    pb.to_object("TownHall_T4_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("TownHall_T4_Emissive")
    _add_chimney_socket(chim_loc)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "town_hall_t4", "building", footprint=(5, 5))


def build_town_hall_t5(out_dir: str) -> AssetExportRecord:
    """
    Town Hall T5 (Lv.8-10, 5x5u) — Dressed-Limestone, Blue-Slate & Copper-Trimmed Grand Clocktower Hall:
    - Dressed warm-limestone ground story (`z = 0.0 -> 2.38u`) & soaring 3-bay arched civic loggia (`0.22u` deck).
    - Central loggia vault lantern raised high into the stone vault (`bottom = 2.06u -> 1.84u >= 1.82u` clear
      above `0.22u` deck, registered as `light_lantern_01`) + twin flanking loggia pillar lanterns (`light_lantern_02..03`)!
    - Grand double civic doors scaled to `1.28u x 1.68u`.
    - Deep blue-slate shingle roofs (`BLUE_SLATE_ROOF`) & 4-dial clocktower spire accented with verdigris
      & warm burnished copper ridge/spire trim (`max_y ~ 6.45u`), plus grand masonry chimney + `Chimney_Socket`.
    """
    clear_scene()
    pb = PartBuilder(seed=505)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    z_story1 = 2.38
    deck_h = 0.22
    # 1. Dressed-Limestone Ground Story + Soaring 3-Bay Arched Civic Loggia (`z = 0.0 -> 2.38u`)
    _add_cut_stone_story(
        pb, -1.90, 1.90, -0.56, 1.64, 0.0, z_story1,
        palette=LIMESTONE_DRESSED, base_hex=STONE_DARK, cap_hex=STONE_LIGHT, course_h=0.40,
    )

    arc_y0, arc_y1 = -1.42, -0.56
    pb.add_box((0.0, 0.5 * (arc_y0 + arc_y1), deck_h * 0.5), (3.16, arc_y1 - arc_y0 + 0.04, deck_h), "Mat_Arch_Stone", LIMESTONE_DRESSED[0], bevel=0.016)
    pb.add_box((0.0, -1.62, 0.07), (2.16, 0.28, 0.14), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.014)
    pb.add_box((0.0, -1.86, 0.035), (2.36, 0.24, 0.07), "Mat_Arch_Stone", LIMESTONE_DRESSED[2], bevel=0.012)

    # 4 Carved Limestone Loggia Pillars (`x = -1.44, -0.76, +0.76, +1.44`, clear central bay = 1.30u wide!)
    pil_y = arc_y0 + 0.11
    for px in (-1.44, -0.76, 0.76, 1.44):
        pb.add_box((px, pil_y, deck_h + 0.055), (0.28, 0.28, 0.11), "Mat_Arch_Stone", STONE_DARK)
        pb.add_box((px, pil_y, 0.5 * (deck_h + 0.11 + 1.90)), (0.22, 0.22, 1.90 - (deck_h + 0.11)), "Mat_Arch_Stone", LIMESTONE_DRESSED[1])
        pb.add_box((px, pil_y, 1.94), (0.28, 0.28, 0.08), "Mat_Arch_Stone", STONE_LIGHT)

    # Soaring 3-Bay Stone Loggia Arches & Vaulted Entablature (`central intrados crown = 2.24u`)
    pb.add_box((0.0, pil_y, 2.27), (3.16, 0.24, 0.22), "Mat_Arch_Stone", LIMESTONE_DRESSED[0])
    pb.add_box((0.0, 0.5 * (arc_y0 + arc_y1), 2.34), (3.22, arc_y1 - arc_y0 + 0.06, 0.08), "Mat_Arch_Stone", STONE_LIGHT)
    for ax, rx_a, rz_a in ((-1.10, 0.28, 0.18), (0.0, 0.66, 0.26), (1.10, 0.28, 0.18)):
        for i in range(5):
            ang = math.pi * (i + 0.5) / 5.0
            is_key = (i == 2)
            pb.add_box(
                (ax + math.cos(ang) * rx_a, pil_y - (0.018 if is_key else 0.0), 1.94 + math.sin(ang) * rz_a),
                (0.20 if ax == 0.0 else 0.14, 0.24, 0.18 if is_key else 0.14),
                "Mat_Arch_Stone",
                STONE_LIGHT if is_key else LIMESTONE_DRESSED[i % len(LIMESTONE_DRESSED)],
                rot_deg=(0.0, math.degrees(ang - math.pi * 0.5) * 0.65, 0.0),
            )

    # Grand Double Civic Doors (`1.28u x 1.68u`, `z = 0.22 -> 1.90u`, arch crown = `2.10u < 2.30u`!)
    _add_door(
        pb, 0.0, -0.56, deck_h,
        width=1.28, height=1.68, double_door=True,
        stone_arch=True, arch_rise=0.20, stone_palette=LIMESTONE_DRESSED,
        frame_hex=SEASONED_DARK_OAK, plank_hex=CEDAR_DOOR, brass_knocker=True,
    )

    # Vault-High Central Loggia Chandelier Lantern (`top_ring_z = 2.33u, scale = 0.66` -> `bottom = 2.06u`,
    # which is `1.84u >= 1.82u` clear above the `0.22u` stone deck!) + Twin Flanking Loggia Pillar Lanterns!
    sockets["light_lantern_01"] = _add_hanging_carriage_lantern(
        pb, em, 0.0, -0.98, 2.33, scale=0.66, brass_trim=True,
    )
    sockets["light_lantern_02"] = _add_hanging_carriage_lantern(
        pb, em, -0.82, pil_y - 0.22, 2.12, scale=0.76, copper_trim=True,
        bracket_from=(-0.76, pil_y - 0.10, 2.08),
    )
    sockets["light_lantern_03"] = _add_hanging_carriage_lantern(
        pb, em, 0.82, pil_y - 0.22, 2.12, scale=0.76, copper_trim=True,
        bracket_from=(0.76, pil_y - 0.10, 2.08),
    )

    _add_storybook_window(pb, em, (-1.915, 0.54, 1.26), 0.48, 0.62, facing="-X", shutter_hex=SHUTTER_BLUE, leaded=True, sockets=sockets, socket_name="light_window_05")
    _add_storybook_window(pb, em, (1.915, 0.54, 1.26), 0.48, 0.62, facing="+X", shutter_hex=SHUTTER_BLUE, leaded=True, sockets=sockets, socket_name="light_window_04")

    # 2. Upper Dressed-Limestone & Carved-Oak Council Story (`z = 2.38 -> 3.68u`)
    u_x0, u_x1 = -1.96, 1.96
    u_y0, u_y1 = -0.64, 1.70
    u_z0, u_z1 = z_story1, 3.68
    pb.add_box((0.0, 0.5 * (u_y0 + u_y1), 0.5 * (u_z0 + u_z1)), (u_x1 - u_x0, u_y1 - u_y0, u_z1 - u_z0), "Mat_Arch_Plaster", CREAM_PLASTER)
    _add_tudor_framing(pb, u_x0, u_x1, u_y0, u_y1, u_z0, u_z1, x_posts=(-1.12, 1.12), y_posts=(0.53,), timber_hex=SEASONED_DARK_OAK, corner_braces=True)
    # Limestone upper corner quoins
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pb.add_box((sx * (u_x1 - 0.08), (u_y1 - 0.08) if sy > 0 else (u_y0 + 0.08), 0.5 * (u_z0 + u_z1)), (0.20, 0.20, u_z1 - u_z0 - 0.06), "Mat_Arch_Stone", LIMESTONE_DRESSED[0])

    # Projecting Upper Council Pavilion over the Stone Loggia (`x = -1.16..+1.16, y = -1.44..-0.62`)
    p_y0 = -1.44
    pb.add_box((0.0, 0.5 * (p_y0 + u_y0), 0.5 * (u_z0 + u_z1)), (2.32, u_y0 - p_y0 + 0.04, u_z1 - u_z0), "Mat_Arch_Plaster", CREAM_PLASTER)
    _add_tudor_framing(pb, -1.16, 1.16, p_y0, u_y0, u_z0, u_z1, timber_hex=SEASONED_DARK_OAK, corner_braces=True)

    _add_heraldic_banner(pb, -0.84, p_y0 - 0.05, u_z1 - 0.10, width=0.28, length=0.82, banner_hex=COBALT_BANNER)
    _add_heraldic_banner(pb, 0.84, p_y0 - 0.05, u_z1 - 0.10, width=0.28, length=0.82, banner_hex=CRIMSON_ACCENT)

    # Grand Leaded Council Window + Carved Limestone Balustrade
    _add_storybook_window(pb, em, (0.0, p_y0 - 0.01, 3.06), 0.68, 0.68, facing="-Y", leaded=True, sockets=sockets, socket_name="light_window_03")
    pb.add_box((0.0, p_y0 - 0.13, 2.52), (0.96, 0.18, 0.07), "Mat_Arch_Stone", STONE_LIGHT)
    for bx in (-0.34, -0.11, 0.11, 0.34):
        pb.add_frustum((bx, p_y0 - 0.18, 2.66), 0.032, 0.026, 0.22, 6, "Mat_Arch_Stone", LIMESTONE_DRESSED[0])
    pb.add_box((0.0, p_y0 - 0.18, 2.78), (0.94, 0.07, 0.055), "Mat_Arch_Stone", STONE_LIGHT)

    _add_storybook_window(pb, em, (-1.54, u_y0 - 0.01, 3.04), 0.44, 0.54, facing="-Y", shutter_hex=SHUTTER_BLUE, flowerbox=True, leaded=True, sockets=sockets, socket_name="light_window_01")
    _add_storybook_window(pb, em, (1.54, u_y0 - 0.01, 3.04), 0.44, 0.54, facing="-Y", shutter_hex=SHUTTER_BLUE, flowerbox=True, leaded=True, sockets=sockets, socket_name="light_window_02")
    for sx in (-1.0, 1.0):
        _add_storybook_window(pb, em, (sx * u_x1, 0.54, 3.04), 0.46, 0.54, facing="+X" if sx > 0 else "-X", shutter_hex=SHUTTER_BLUE, leaded=True)

    # 3. Steep Deep Blue-Slate Roofs w/ Verdigris & Warm Copper Ridge Trim + Twin Blue-Slate Dormers
    # Verdigris copper eave cornice molding
    pb.add_box((0.0, 0.5 * (u_y0 + u_y1), u_z1 - 0.02), (u_x1 - u_x0 + 0.14, u_y1 - u_y0 + 0.14, 0.065), "Mat_Arch_RoofTrim", VERDIGRIS_DEEP)
    pb.add_gable_prism("X", u_x0, u_x1, u_y0, u_y1, u_z1, 4.76, "Mat_Arch_Stone", LIMESTONE_DRESSED[1])
    _add_lean_gable_roof(
        pb, "X", u_x0, u_x1, u_y0, u_y1, u_z1 - 0.03, 4.78,
        shingle_palette=BLUE_SLATE_ROOF, timber_hex=SEASONED_DARK_OAK,
        ridge_hex=VERDIGRIS_COPPER, ridge_collar_hex=WARM_COPPER,
        overhang=0.22, shingle_w=0.88, shingle_h=0.70,
    )

    pb.add_gable_prism("Y", -1.16, 1.16, p_y0, 0.50, u_z1, 4.54, "Mat_Arch_Plaster", CREAM_PLASTER)
    pb.add_frustum((0.0, p_y0 - 0.03, 4.06), 0.16, 0.15, 0.045, 8, "Mat_Prop_Gold", WARM_COPPER, rot_deg=(90.0, 0.0, 0.0))
    _add_lean_gable_roof(
        pb, "Y", -1.16, 1.16, p_y0, 0.48, u_z1 - 0.03, 4.56,
        shingle_palette=BLUE_SLATE_ROOF, timber_hex=SEASONED_DARK_OAK,
        ridge_hex=VERDIGRIS_COPPER, ridge_collar_hex=WARM_COPPER,
        overhang=0.18, shingle_w=0.74, shingle_h=0.60,
    )

    _add_roof_dormer(pb, em, -1.50, -0.44, 3.82, width=0.52, height=0.48, depth=0.60, roof_palette=BLUE_SLATE_ROOF, ridge_hex=VERDIGRIS_COPPER, wall_hex=CREAM_PLASTER)
    _add_roof_dormer(pb, em, 1.50, -0.44, 3.82, width=0.52, height=0.48, depth=0.60, roof_palette=BLUE_SLATE_ROOF, ridge_hex=VERDIGRIS_COPPER, wall_hex=CREAM_PLASTER)

    # 4. Dressed-Limestone, Blue-Slate & Verdigris/Warm-Copper Grand Clocktower Spire (`max_y = 6.45u`)
    tw_y = 0.34
    tw_half = 0.58
    pb.add_box((0.0, tw_y, 4.26), (tw_half * 2.14, tw_half * 2.14, 0.28), "Mat_Arch_Stone", LIMESTONE_DRESSED[2])
    pb.add_box((0.0, tw_y, 4.69), (tw_half * 2.0, tw_half * 2.0, 0.68), "Mat_Arch_Stone", LIMESTONE_DRESSED[0])
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pb.add_box((sx * tw_half, tw_y + sy * tw_half, 4.69), (0.11, 0.11, 0.70), "Mat_Arch_RoofTrim", WARM_COPPER)
    pb.add_box((0.0, tw_y, 5.04), (tw_half * 2.24, tw_half * 2.24, 0.085), "Mat_Arch_RoofTrim", VERDIGRIS_COPPER)

    _add_clockface(pb, (0.0, tw_y - tw_half, 4.70), "-Y", radius=0.30)
    _add_clockface(pb, (0.0, tw_y + tw_half, 4.70), "+Y", radius=0.28)
    _add_clockface(pb, (tw_half, tw_y, 4.70), "+X", radius=0.28)
    _add_clockface(pb, (-tw_half, tw_y, 4.70), "-X", radius=0.28)

    bf_half = 0.45
    bf_z0, bf_z1 = 5.08, 5.44
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pb.add_box((sx * bf_half, tw_y + sy * bf_half, 0.5 * (bf_z0 + bf_z1)), (0.088, 0.088, bf_z1 - bf_z0), "Mat_Arch_RoofTrim", VERDIGRIS_COPPER)
    pb.add_box((0.0, tw_y, bf_z0 + 0.025), (bf_half * 2.04, bf_half * 2.04, 0.05), "Mat_Arch_RoofTrim", WARM_COPPER)
    pb.add_frustum((0.0, tw_y, bf_z0 + 0.19), 0.19, 0.085, 0.23, 8, "Mat_Prop_Gold", GOLD_BRASS)
    em.add_box((0.0, tw_y, bf_z1 - 0.10), (0.15, 0.15, 0.10), "Emissive_Lantern")
    sockets["light_lantern_04"] = (0.0, round(tw_y, 4), round(bf_z0 + 0.23, 4))

    _add_pyramidal_spire_roof(
        pb, 0.0, tw_y, half_w=0.52, z_base=bf_z1, z_tip=6.24,
        shingle_palette=BLUE_SLATE_ROOF,
        trim_hex=WARM_COPPER, rib_mat="Mat_Arch_RoofTrim", rib_hex=VERDIGRIS_COPPER,
    )
    pb.add_smooth_ellipsoid((0.0, tw_y, 6.27), (0.068, 0.068, 0.068), "Mat_Arch_RoofTrim", WARM_COPPER, u_segs=6, v_segs=4, wobble=0.0)
    pb.add_frustum((0.0, tw_y, 6.36), 0.028, 0.010, 0.18, 6, "Mat_Prop_Gold", GOLD_BRASS)
    pb.add_box((0.16, tw_y, 6.40), (0.28, 0.022, 0.10), "Mat_Arch_RoofTrim", VERDIGRIS_LIGHT)

    # 5. Grand Dressed-Limestone & Copper-Crowned Masonry Chimney (`z_top = 5.08u` + Chimney_Socket) & Plaza Trim
    chim_loc = _add_stone_or_brick_chimney(
        pb, 1.54, 1.38, z_top=5.08, w=0.50, d=0.50,
        stone_base_h=z_story1, use_brick_upper=False, stone_palette=LIMESTONE_DRESSED, copper_pot=True,
    )
    _add_flower_planter(pb, -1.72, -0.94, 0.0, w=0.56)
    _add_flower_planter(pb, 1.72, -0.94, 0.0, w=0.56)
    _add_civic_wood_bench(pb, -1.78, -1.78, yaw_deg=12.0)

    clamp_pb_footprint(pb, 2.475, 2.475)
    _clamp_emissive_footprint(em, 2.475, 2.475)
    pb.to_object("TownHall_T5_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("TownHall_T5_Emissive")
    _add_chimney_socket(chim_loc)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "town_hall_t5", "building", footprint=(5, 5))


# ===========================================================================
# COTTAGE TIERS 1..5 (`3x3`, strictly within `[-1.48, +1.48]`)
# Monotonically ascending `max_y`: `~2.08 < ~2.48 < ~2.82 < ~3.16 < ~3.52`
# ===========================================================================


def build_cottage_t1(out_dir: str) -> AssetExportRecord:
    """
    Cottage T1 (Lv.1, 3x3u) — Pioneer Canvas & Timber Settler Tent-Hut (`max_y ~ 2.08u`):
    - Widen & raise clear front parted-flap doorway to `0.66u W x 1.42u H` (`villager = 1.45u` scale).
    - Small outdoor 6-stone campfire ring on front-left corner (`light_lantern_01`) + sitting log.
    - NO rooftop `Chimney_Socket` so `chimneyLocalOffsetFor('COTTAGE', 1) === null` remains coherent!
    """
    clear_scene()
    pb = PartBuilder(seed=861)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    tent_shadow = "#21150E"
    charcoal_wood = "#2B211A"

    tent_cx = 0.12
    hearth_xy = (-0.82, -0.82)
    add_dirt_path_with_left_hearth_alcove(pb, cx=tent_cx, y_start=-0.32, y_end=-1.47, hearth_xy=hearth_xy, seed=31)

    x0, x1 = tent_cx - 0.94, tent_cx + 0.94
    y0, y1 = -0.36, 1.22
    cx = 0.5 * (x0 + x1)
    cy = 0.5 * (y0 + y1)
    d = y1 - y0
    eave_z = 0.72
    door_h = 1.42
    ridge_z = 1.94

    for sx in (x0 - 0.02, x1 + 0.02):
        for sy in (y0 + 0.02, y1 + 0.02):
            pb.add_smooth_ellipsoid(
                (sx, sy, 0.06), (0.14, 0.13, 0.075), "Mat_Arch_Stone",
                RIVERSTONE_COURSES[0 if sx * sy > 0 else 2], u_segs=6, v_segs=4, wobble=0.10, flatten_bottom=0.45,
            )

    pb.add_box((cx, y0 + 0.16, 0.018), (0.76, 0.54, 0.024), "Mat_Arch_Awning", FRONTIER_RUST)
    pb.add_box((cx, y0 + 0.16, 0.028), (0.56, 0.36, 0.016), "Mat_Arch_Awning", CANVAS_OCHRE)
    pb.add_frustum((cx, y0 - 0.05, 0.044), 0.050, 0.050, 0.86, 7, "Mat_Arch_Timber", LOG_BARK, rot_deg=(0.0, 90.0, 0.0))

    # Dark tanned-leather lower hide walls (`0.66u` clear opening between `cx ± 0.37` posts!)
    _add_dark_leather_hide_wall(pb, (x0 + 0.03, y0 + 0.04), (x0 + 0.03, y1 - 0.04), 0.0, eave_z, n_stakes=4)
    _add_dark_leather_hide_wall(pb, (x1 - 0.03, y0 + 0.04), (x1 - 0.03, y1 - 0.04), 0.0, eave_z, n_stakes=4)
    _add_dark_leather_hide_wall(pb, (x0 + 0.03, y1 - 0.04), (x1 - 0.03, y1 - 0.04), 0.0, eave_z, n_stakes=4)
    _add_dark_leather_hide_wall(pb, (x0 + 0.03, y0 + 0.04), (cx - 0.38, y0 + 0.04), 0.0, eave_z, n_stakes=2)
    _add_dark_leather_hide_wall(pb, (cx + 0.38, y0 + 0.04), (x1 - 0.03, y0 + 0.04), 0.0, eave_z, n_stakes=2)

    for sx in (x0 + 0.03, x1 - 0.03):
        pb.add_frustum((sx, cy, eave_z), 0.044, 0.044, d + 0.38, 7, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0))
    ry0, ry1 = y0 - 0.22, y1 + 0.14
    cy_r = 0.5 * (ry0 + ry1)
    pb.add_frustum((cx, cy_r - 0.02, ridge_z + 0.02), 0.052, 0.052, (ry1 - ry0) + 0.24, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0))

    # Gable spars & crossed ridge horns peaking cleanly at `z = 2.08u`!
    for gy, is_front in ((y0 + 0.03, True), (y1 - 0.03, False)):
        pb.add_beam_between((x0 - 0.12, gy, eave_z - 0.06), (cx + 0.11, gy, ridge_z + 0.12), 0.046, 0.046, "Mat_Arch_Timber", DARK_OAK)
        pb.add_beam_between((x1 + 0.12, gy, eave_z - 0.06), (cx - 0.11, gy, ridge_z + 0.12), 0.046, 0.046, "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((cx, gy, door_h + 0.042), 0.040, 0.040, 0.88, 7, "Mat_Arch_Timber", WARM_TIMBER, rot_deg=(0.0, 90.0, 0.0))
        if is_front:
            # Doorway posts at `cx ± 0.375` (`r = 0.044` -> clear width = `2*(0.375 - 0.044) = 0.662u`!
            # Cross-lintel center at `1.462`, `r = 0.040` -> clear height = `1.422u`!)
            for dx in (cx - 0.375, cx + 0.375):
                pb.add_frustum((dx, gy, (door_h + 0.04) * 0.5), 0.046, 0.040, door_h + 0.04, 7, "Mat_Arch_Timber", LOG_BARK)
                pb.add_frustum((dx, gy, door_h), 0.052, 0.052, 0.044, 7, "Mat_Prop_Rope", RAWHIDE_CORD)

    pb.add_gable_prism("Y", x0 + 0.04, x1 - 0.04, y1 - 0.07, y1 - 0.01, eave_z - 0.02, ridge_z - 0.02, "Mat_Arch_Awning", DARK_LEATHER)
    pb.add_box((cx, y1 - 0.008, 1.12), (0.22, 0.028, 0.14), "Mat_Arch_Timber", tent_shadow)
    pb.add_frustum((cx, y1 + 0.03, 1.21), 0.038, 0.038, 0.28, 7, "Mat_Arch_Awning", CANVAS_OAT, rot_deg=(0.0, 90.0, 0.0))

    pb.add_gable_prism("Y", cx - 0.39, cx + 0.39, y0 + 0.01, y0 + 0.07, door_h + 0.02, ridge_z - 0.02, "Mat_Arch_Awning", DARK_LEATHER_MID)
    for sx in (-1.0, 1.0):
        x_in, x_out = cx + sx * 0.375, (x0 + 0.04) if sx < 0 else (x1 - 0.04)
        xa, xb = (x_out, x_in) if sx < 0 else (x_in, x_out)
        za_t, zb_t = (eave_z + 0.04, door_h + 0.02) if sx < 0 else (door_h + 0.02, eave_z + 0.04)
        ya, yb = y0 + 0.03, y0 + 0.072
        verts = [(xa, ya, eave_z - 0.02), (xb, ya, eave_z - 0.02), (xb, ya, zb_t), (xa, ya, za_t), (xa, yb, eave_z - 0.02), (xb, yb, eave_z - 0.02), (xb, yb, zb_t), (xa, yb, za_t)]
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        pb.add_solid(verts, faces, "Mat_Arch_Awning", DARK_LEATHER)

    pb.add_box((cx, y0 + 0.56, 0.72), (0.86, 0.06, 1.40), "Mat_Arch_Timber", tent_shadow)
    pb.add_box((cx - 0.42, y0 + 0.30, 0.72), (0.05, 0.54, 1.38), "Mat_Arch_Timber", tent_shadow)
    pb.add_box((cx + 0.42, y0 + 0.30, 0.72), (0.05, 0.54, 1.38), "Mat_Arch_Timber", tent_shadow)

    # Parted unbleached-linen doorway flaps tied cleanly back outside the `0.66u` clear opening
    for sx in (-1.0, 1.0):
        fx_p = cx + sx * 0.41
        pb.add_frustum((fx_p, y0 - 0.03, 1.02), 0.064, 0.098, 0.80, 7, "Mat_Arch_Awning", CANVAS_CREAM)
        pb.add_frustum((fx_p, y0 - 0.03, 0.52), 0.070, 0.060, 0.48, 7, "Mat_Arch_Awning", CANVAS_OAT)
        pb.add_frustum((fx_p, y0 - 0.03, 0.78), 0.078, 0.078, 0.052, 7, "Mat_Arch_Awning", DARK_LEATHER_DEEP)

    ov_x = 0.20
    for sgn in (-1.0, 1.0):
        ex = (x0 - ov_x) if sgn < 0 else (x1 + ov_x)
        mx = 0.5 * (ex + cx)
        mz = 0.5 * (eave_z + ridge_z) - 0.024
        for pi, col in enumerate((CANVAS_CREAM, CANVAS_OAT, CANVAS_CREAM)):
            ya = ry0 + (ry1 - ry0) * (pi / 3.0)
            yb = ry0 + (ry1 - ry0) * ((pi + 1) / 3.0)
            add_canvas_quad(pb, (ex, ya, eave_z - 0.02), (ex, yb, eave_z - 0.02), (mx, yb, mz), (mx, ya, mz), col, thick=0.048)
            add_canvas_quad(pb, (mx, ya, mz), (mx, yb, mz), (cx, yb, ridge_z + 0.035), (cx, ya, ridge_z + 0.035), col, thick=0.048)
        pb.add_box((ex, cy_r, eave_z - 0.012), (0.040, ry1 - ry0 + 0.02, 0.050), "Mat_Arch_Awning", DARK_LEATHER)
        for gy in (ry0 + 0.12, ry1 - 0.12):
            px_p = max(-1.42, min(1.42, ex + sgn * 0.20))
            pb.add_beam_between((ex, gy, eave_z - 0.02), (px_p, gy, 0.07), 0.015, 0.015, "Mat_Prop_Rope", RAWHIDE_CORD)
            pb.add_frustum((px_p, gy, 0.07), 0.020, 0.015, 0.15, 6, "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((cx, cy_r, ridge_z + 0.062), (0.14, ry1 - ry0 + 0.04, 0.046), "Mat_Arch_Awning", DARK_LEATHER)

    # Front-left outdoor 6-stone fire-ring (`light_lantern_01`) + sitting log
    fx, fy = hearth_xy
    for k in range(6):
        ang = k * (math.tau / 6.0) + 0.26
        pb.add_smooth_ellipsoid(
            (fx + math.cos(ang) * 0.22, fy + math.sin(ang) * 0.22, 0.054),
            (0.082, 0.072, 0.058), "Mat_Arch_Stone",
            RIVERSTONE_COURSES[k % len(RIVERSTONE_COURSES)], u_segs=6, v_segs=4, wobble=0.14, flatten_bottom=0.45,
        )
    for ang_deg, z_off in ((22.0, 0.050), (-42.0, 0.064), (84.0, 0.056)):
        pb.add_frustum((fx, fy, z_off), 0.024, 0.020, 0.29, 6, "Mat_Arch_Timber", charcoal_wood, rot_deg=(82.0, 0.0, ang_deg))
    em.add_box((fx, fy, 0.056), (0.14, 0.14, 0.026), "Emissive_Hearth", rot_deg=(0.0, 0.0, 22.0))
    em.add_box((fx, fy, 0.132), (0.046, 0.046, 0.086), "Emissive_Lantern", rot_deg=(0.0, 0.0, 45.0))
    pb.add_frustum((fx, fy, 0.190), 0.078, 0.006, 0.22, 7, "Mat_Prop_Flame", "#FF9A2E")
    pb.add_frustum((fx + 0.022, fy - 0.014, 0.152), 0.048, 0.005, 0.135, 6, "Mat_Prop_Flame", "#FFD15C")
    sockets["light_lantern_01"] = (round(fx, 4), round(fy, 4), 0.40)

    lx, ly, ang_deg = -0.90, -1.26, -14.0
    ang_rad = math.radians(ang_deg)
    dx_e, dy_e = math.cos(ang_rad) * 0.26, math.sin(ang_rad) * 0.26
    pb.add_frustum((lx, ly, 0.092), 0.088, 0.082, 0.52, 8, "Mat_Prop_Log", LOG_BARK, rot_deg=(0.0, 90.0, ang_deg))
    pb.add_frustum((lx + dx_e, ly + dy_e, 0.092), 0.076, 0.076, 0.012, 8, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 90.0, ang_deg))
    pb.add_frustum((lx - dx_e, ly - dy_e, 0.092), 0.076, 0.076, 0.012, 8, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 90.0, ang_deg))

    clamp_pb_footprint(pb, 1.475, 1.475)
    _clamp_emissive_footprint(em, 1.475, 1.475)
    pb.to_object("Cottage_T1_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("Cottage_T1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "cottage_t1", "building", footprint=(3, 3))


def build_cottage_t2(out_dir: str) -> AssetExportRecord:
    """
    Cottage T2 (Lv.2-3, 3x3u) — Cozy Riverstone-Plinth & Hewn-Log Thatch Cabin (`max_y ~ 2.48u`):
    - Riverstone plinth (`0.16u`), notched hewn-log & clay-daub walls (`wall eave = 1.52u`).
    - Single oak plank door `0.64u x 1.38u` (`z = 0.08 -> 1.46u`) + high thatch door hood (`>= 1.58u`).
    - Warm golden thatch gable roof (`ridge ~ 2.24u`), shuttered `Emissive_Window`s + `light_window_*`,
      side pole lantern (`bottom = 1.60u >= 1.56u`), and riverstone chimney (`ty = 2.48u` + `Chimney_Socket`).
    """
    clear_scene()
    pb = PartBuilder(seed=511)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    door_x = -0.34
    add_matched_dirt_path_ribbon(pb, cx=door_x, y_start=-0.30, y_end=-1.47, w_start=0.70, w_end=0.86, seed=511, pebbles=3)
    pb.add_stepping_stones([(door_x, -0.78, 0.23, 0.14), (door_x + 0.05, -1.10, 0.21, 0.13)], palette=COBBLE_APRON_STONES)

    x0, x1 = -0.94, 0.98
    y0, y1 = -0.32, 0.96
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    z_plinth = 0.16
    z_eave = 1.52
    z_ridge = 2.24

    _add_riverstone_plinth(pb, x0, x1, y0, y1, z_plinth, seed=5111)
    _add_notched_log_walls(pb, x0, x1, y0, y1, z_plinth, z_eave, log_r=0.072, core_hex=CLAY_DAUB, notch_overhang=0.09)

    # Single oak door `0.64u x 1.38u` (`z = 0.08 -> 1.46u`) + thatch rain-hood (`bottom >= 1.58u`)
    pb.add_box((door_x, y0 - 0.20, 0.04), (0.76, 0.34, 0.08), "Mat_Arch_Stone", SLATE_BUFF_CAP, bevel=0.012)
    _add_door(pb, door_x, y0 - 0.070, 0.08, width=0.64, height=1.38, frame_hex=SEASONED_DARK_OAK, plank_hex=CEDAR_DOOR, brass_knocker=False)
    for sx in (-1.0, 1.0):
        bx = door_x + sx * 0.40
        pb.add_beam_between((bx, y0 - 0.05, 1.36), (bx, y0 - 0.34, 1.60), 0.050, 0.050, "Mat_Arch_Timber", LOG_BARK)
    pb.add_box((door_x, y0 - 0.22, 1.66), (0.94, 0.40, 0.065), "Mat_Arch_Roof", THATCH_GOLDEN[2], rot_deg=(15.0, 0.0, 0.0))

    # Side bracket entry lantern (`top_ring_z = 1.91u, scale = 0.76 -> bottom = 1.60u >= 1.56u`, outside doorway!)
    sockets["light_lantern_01"] = _add_hanging_carriage_lantern(
        pb, em, door_x - 0.50, y0 - 0.26, 1.91, scale=0.76, brass_trim=False,
        bracket_from=(door_x - 0.46, y0 - 0.06, 1.94),
    )

    _add_storybook_window(pb, em, (0.48, y0 - 0.076, 0.96), 0.40, 0.44, facing="-Y", shutter_hex=CEDAR_DOOR, sockets=sockets, socket_name="light_window_01")
    _add_storybook_window(pb, em, (x1 + 0.076, cy - 0.14, 0.96), 0.40, 0.44, facing="+X", shutter_hex=CEDAR_DOOR, sockets=sockets, socket_name="light_window_02")

    pb.add_gable_prism("X", x0, x1, y0, y1, z_eave, z_ridge - 0.02, "Mat_Arch_Plaster", CLAY_DAUB)
    _add_sculpted_thatch_roof(pb, "X", x0, x1, y0, y1, z_eave=z_eave - 0.02, z_ridge=z_ridge, overhang=0.19, n_tiers=3, cross_horns=True)

    # Stacked Riverstone Chimney rising to exact `ty = 2.48u` + `Chimney_Socket`
    chim_loc = _add_riverstone_chimney(pb, 0.72, 0.78, z_top=2.48, base_w=0.46)
    _add_firewood_rack(pb, x0 - 0.16, cy + 0.10, 0.0)

    clamp_pb_footprint(pb, 1.475, 1.475)
    _clamp_emissive_footprint(em, 1.475, 1.475)
    pb.to_object("Cottage_T2_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("Cottage_T2_Emissive")
    _add_chimney_socket(chim_loc)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "cottage_t2", "building", footprint=(3, 3))


def build_cottage_t3(out_dir: str) -> AssetExportRecord:
    """
    Cottage T3 (Lv.4-5, 3x3u) — Milled-Timber & Warm Cedar-Shingle Cottage w/ Covered Front Stoop (`max_y ~ 2.82u`):
    - Milled honey-cedar & dark-oak walls (`wall eave = 1.60u`) on dressed stone plinth (`0.16u`).
    - Covered front stoop (`0.12u` timber deck, `stoop header bottom = 1.68u -> 1.56u >= 1.54u` clear!).
    - Single honey-oak door `0.64u x 1.40u`, window shutters & blooming flower planter,
      split cedar-shingle gable roof (`peak = 2.62u`), and dressed-stone chimney (`ty = 2.82u` + `Chimney_Socket`).
    """
    clear_scene()
    pb = PartBuilder(seed=512)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    door_x = -0.38
    add_matched_dirt_path_ribbon(pb, cx=door_x, y_start=-0.72, y_end=-1.47, w_start=0.76, w_end=0.90, seed=512, pebbles=3)
    pb.add_stepping_stones([(door_x, -1.10, 0.23, 0.14), (door_x + 0.05, -1.32, 0.20, 0.13)], palette=COBBLE_APRON_STONES)

    x0, x1 = -1.02, 1.02
    y0, y1 = -0.38, 0.96
    cx, cy = 0.0, 0.5 * (y0 + y1)
    z_plinth = 0.16
    z_eave = 1.60
    z_ridge = 2.62

    _add_riverstone_plinth(pb, x0, x1, y0, y1, z_plinth, seed=5121)
    _add_milled_cedar_plank_walls(pb, x0, x1, y0, y1, z_plinth, z_eave, x_posts=(0.06,), y_posts=(cy,), iron_brackets=True)

    # Covered Front Stoop (`0.12u` deck, `header bottom = 1.68u -> 1.56u >= 1.54u` clear!)
    porch_y0 = -0.88
    deck_h = 0.12
    pb.add_box((door_x, 0.5 * (porch_y0 + y0), deck_h * 0.5), (1.02, y0 - porch_y0 + 0.04, deck_h), "Mat_Arch_Timber", HONEY_CEDAR_PLANKS[1], bevel=0.010)
    pb.add_box((door_x, porch_y0 - 0.13, 0.03), (0.76, 0.18, 0.06), "Mat_Arch_Stone", SLATE_BUFF_CAP)
    for px in (door_x - 0.44, door_x + 0.44):
        pb.add_box((px, porch_y0 + 0.05, deck_h + 0.03), (0.14, 0.14, 0.06), "Mat_Arch_Stone", SLATE_BUFF_CAP)
        pb.add_box((px, porch_y0 + 0.05, 0.5 * (deck_h + 0.06 + 1.68)), (0.088, 0.088, 1.68 - (deck_h + 0.06)), "Mat_Arch_Timber", SEASONED_DARK_OAK)
        pb.add_beam_between((px, porch_y0 + 0.05, 1.44), (px, porch_y0 + 0.25, 1.68), 0.048, 0.048, "Mat_Arch_Timber", SEASONED_MID_OAK)
    pb.add_box((door_x, porch_y0 + 0.05, 1.725), (1.04, 0.09, 0.09), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    _add_lean_shingle_slope(
        pb,
        (door_x - 0.54, porch_y0 - 0.04, 1.72),
        (door_x + 0.54, porch_y0 - 0.04, 1.72),
        (door_x - 0.54, y0 + 0.02, 1.98),
        (door_x + 0.54, y0 + 0.02, 1.98),
        shingle_palette=CEDAR_SHINGLE_ROOF,
        shingle_w=0.44,
        course_step=0.36,
    )

    _add_door(pb, door_x, y0, deck_h, width=0.64, height=1.40, frame_hex=SEASONED_DARK_OAK, plank_hex=HONEY_CEDAR_PLANKS[0], brass_knocker=False)

    # Side stoop post carriage lantern (`top_ring_z = 1.93u, scale = 0.78 -> bottom = 1.61u >= 1.56u`!)
    sockets["light_lantern_01"] = _add_hanging_carriage_lantern(
        pb, em, door_x + 0.52, porch_y0 - 0.08, 1.93, scale=0.78, brass_trim=False,
        bracket_from=(door_x + 0.44, porch_y0 + 0.05, 1.95),
    )

    # Shuttered windows + ground flower planter under front window
    _add_storybook_window(pb, em, (0.54, y0 - 0.015, 1.02), 0.44, 0.48, facing="-Y", shutter_hex=SHUTTER_GREEN, sockets=sockets, socket_name="light_window_01")
    _add_flower_planter(pb, 0.54, y0 - 0.16, 0.0, w=0.54)
    _add_storybook_window(pb, em, (x1 + 0.015, cy - 0.10, 1.02), 0.42, 0.48, facing="+X", shutter_hex=SHUTTER_GREEN, sockets=sockets, socket_name="light_window_02")
    _add_storybook_window(pb, em, (x0 - 0.015, cy + 0.12, 1.02), 0.40, 0.46, facing="-X")

    pb.add_gable_prism("X", x0, x1, y0, y1, z_eave, z_ridge - 0.02, "Mat_Arch_Timber", HONEY_CEDAR_PLANKS[1])
    _add_lean_gable_roof(
        pb, "X", x0, x1, y0, y1, z_eave - 0.03, z_ridge,
        shingle_palette=CEDAR_SHINGLE_ROOF, timber_hex=SEASONED_DARK_OAK,
        overhang=0.19, shingle_w=0.58, shingle_h=0.48,
    )

    # Dressed-Stone Chimney rising cleanly to `ty = 2.82u` + `Chimney_Socket`
    chim_loc = _add_stone_or_brick_chimney(
        pb, 0.76, 0.78, z_top=2.82, w=0.44, d=0.44,
        stone_base_h=1.60, use_brick_upper=False, stone_palette=SLATE_BUFF_STONE,
    )
    _add_firewood_rack(pb, x0 - 0.16, -0.04, 0.0)
    _add_barrel_and_crate(pb, 1.16, -0.24, scale=0.86)

    clamp_pb_footprint(pb, 1.475, 1.475)
    _clamp_emissive_footprint(em, 1.475, 1.475)
    pb.to_object("Cottage_T3_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("Cottage_T3_Emissive")
    _add_chimney_socket(chim_loc)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "cottage_t3", "building", footprint=(3, 3))


def build_cottage_t4(out_dir: str) -> AssetExportRecord:
    """
    Cottage T4 (Lv.6-7, 3x3u) — 1.5-Story Cream-Plaster Half-Timbered & Terracotta-Tile Townhouse
    w/ Front Gable Dormer & Window Flowerboxes (`max_y ~ 3.16u`):
    - Eliminates the T3 -> T4 shrinkage & thatch regression!
    - Cream-plaster half-timbered walls (`eave = 1.72u`) on cut-stone plinth (`0.22u`).
    - Carved oak door `0.66u x 1.42u` (`z = 0.14 -> 1.56u`) under bracketed terracotta entry hood (`>= 1.60u` clear).
    - Steep warm terracotta-tile gable roof (`peak = 2.94u`) with prominent front gable dormer
      (`Emissive_Window`), blooming window flowerboxes, and tall brick-and-stone chimney (`ty = 3.16u` + `Chimney_Socket`).
    """
    clear_scene()
    pb = PartBuilder(seed=514)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    door_x = -0.44
    x0, x1 = -1.08, 1.08
    y0, y1 = -0.44, 0.98
    cx, cy = 0.0, 0.5 * (y0 + y1)
    z_plinth = 0.22
    z_eave = 1.72
    z_ridge = 2.94

    # 1. Cut-Stone Plinth & Cobble Front Stoop (`deck z = 0.14u`) + Stepping Stones on Grass
    _add_cut_stone_story(pb, x0, x1, y0, y1, 0.0, z_plinth, palette=SLATE_BUFF_STONE, course_h=0.22)
    stoop_y0 = -0.84
    deck_h = 0.14
    pb.add_box((door_x, 0.5 * (stoop_y0 + y0), deck_h * 0.5), (0.96, y0 - stoop_y0 + 0.04, deck_h), "Mat_Arch_Stone", SLATE_BUFF_STONE[0], bevel=0.014)
    pb.add_box((door_x, stoop_y0 - 0.14, 0.035), (0.74, 0.20, 0.07), "Mat_Arch_Stone", SLATE_BUFF_CAP)
    pb.add_stepping_stones(
        [(door_x, -1.12, 0.25, 0.16), (door_x + 0.05, -1.32, 0.22, 0.14)],
        palette=COBBLE_APRON_STONES,
    )

    # 2. 1.5-Story Cream-Plaster Half-Timbered Walls (`z = 0.22 -> 1.72u`)
    pb.add_box((cx, cy, 0.5 * (z_plinth + z_eave)), (x1 - x0, y1 - y0, z_eave - z_plinth), "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    _add_tudor_framing(
        pb, x0, x1, y0, y1, z_plinth, z_eave,
        x_posts=(0.04,), y_posts=(cy,),
        timber_hex=SEASONED_DARK_OAK, corner_braces=True, mid_rail_z=0.92, proud=0.030,
    )

    # 3. Carved Oak Door `0.66u x 1.42u` (`z = 0.14 -> 1.56u`) + Bracketed Terracotta Canopy (`bottom = 1.72u -> 1.58u` clear!)
    _add_door(pb, door_x, y0, deck_h, width=0.66, height=1.42, frame_hex=SEASONED_DARK_OAK, plank_hex=CEDAR_DOOR, brass_knocker=True)
    for sx in (-1.0, 1.0):
        bx = door_x + sx * 0.42
        pb.add_beam_between((bx, y0 - 0.02, 1.44), (bx, stoop_y0 + 0.06, 1.72), 0.056, 0.056, "Mat_Arch_Timber", SEASONED_DARK_OAK)
        pb.add_beam_between((bx, y0 - 0.02, 1.72), (bx, stoop_y0 + 0.04, 1.72), 0.062, 0.062, "Mat_Arch_Timber", SEASONED_DARK_OAK)
    pb.add_box((door_x, stoop_y0 + 0.05, 1.75), (0.96, 0.075, 0.075), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    _add_lean_shingle_slope(
        pb,
        (door_x - 0.50, stoop_y0 - 0.02, 1.75),
        (door_x + 0.50, stoop_y0 - 0.02, 1.75),
        (door_x - 0.50, y0 + 0.02, 2.00),
        (door_x + 0.50, y0 + 0.02, 2.00),
        shingle_palette=TERRACOTTA_ROOF,
        shingle_w=0.46,
        course_step=0.38,
    )

    # Brass-trimmed carriage lantern beside stoop (`top_ring_z = 1.94u, scale = 0.78 -> bottom = 1.62u >= 1.56u`)
    sockets["light_lantern_01"] = _add_hanging_carriage_lantern(
        pb, em, door_x + 0.48, stoop_y0 - 0.04, 1.94, scale=0.78, brass_trim=True,
        bracket_from=(door_x + 0.42, stoop_y0 + 0.06, 1.96),
    )

    # 4. Teal-Shuttered Windows w/ Blooming Flowerboxes
    _add_storybook_window(pb, em, (0.52, y0 - 0.015, 1.04), 0.48, 0.52, facing="-Y", shutter_hex=SHUTTER_TEAL, flowerbox=True, leaded=True, sockets=sockets, socket_name="light_window_01")
    _add_storybook_window(pb, em, (x1 + 0.015, cy - 0.14, 1.04), 0.44, 0.50, facing="+X", shutter_hex=SHUTTER_TEAL, flowerbox=True, leaded=True, sockets=sockets, socket_name="light_window_03")
    _add_storybook_window(pb, em, (x0 - 0.015, cy + 0.06, 1.04), 0.44, 0.50, facing="-X", shutter_hex=SHUTTER_TEAL, leaded=True)

    # 5. 1.5-Story Warm Terracotta-Tile Gable Roof (`peak = 2.94u`) + Prominent Front Gable Dormer (`Emissive_Window`)
    pb.add_gable_prism("X", x0, x1, y0, y1, z_eave, z_ridge - 0.02, "Mat_Arch_Plaster", WARM_CREAM_PLASTER)
    _add_lean_gable_roof(
        pb, "X", x0, x1, y0, y1, z_eave - 0.03, z_ridge,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=SEASONED_DARK_OAK,
        overhang=0.20, shingle_w=0.66, shingle_h=0.54,
    )
    _add_roof_dormer(
        pb, em, cx=0.46, y_face=y0 - 0.02, z_base=1.84,
        width=0.68, height=0.60, depth=0.68,
        roof_palette=TERRACOTTA_ROOF, wall_hex=WARM_CREAM_PLASTER, trim_hex=SEASONED_DARK_OAK,
        sockets=sockets, socket_name="light_window_02",
    )

    # 6. Tall Brick-and-Stone Chimney rising to `ty = 3.16u` + `Chimney_Socket` & Garden Accents
    chim_loc = _add_stone_or_brick_chimney(
        pb, 0.80, 0.80, z_top=3.16, w=0.45, d=0.45,
        stone_base_h=1.40, use_brick_upper=True, stone_palette=SLATE_BUFF_STONE,
    )
    _add_garden_shrub(pb, 0.88, -0.84, bloom_idx=1, scale=0.88)
    _add_garden_shrub(pb, -1.10, -0.78, bloom_idx=0, scale=0.80)

    clamp_pb_footprint(pb, 1.475, 1.475)
    _clamp_emissive_footprint(em, 1.475, 1.475)
    pb.to_object("Cottage_T4_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("Cottage_T4_Emissive")
    _add_chimney_socket(chim_loc)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "cottage_t4", "building", footprint=(3, 3))


def build_cottage_t5(out_dir: str) -> AssetExportRecord:
    """
    Cottage T5 (Lv.8-10, 3x3u) — 2-Story Dressed-Limestone & Blue-Slate Artisan Manor Cottage
    w/ Leaded Bay Window, Entry Portico & Garden Trim (`max_y ~ 3.52u`):
    - True 2-story dressed-limestone & cream-ashlar manor (`eave = 2.48u`, `ridge = 3.34u`).
    - Entry portico (`0.16u` limestone deck, `portico header bottom = 1.80u -> 1.64u >= 1.62u` clear!)
      framing a `0.68u x 1.44u` carved manor oak door (`z = 0.16 -> 1.60u`).
    - Ground-floor 3-faceted leaded diamond-pane bay window + upper 2nd-story leaded casement windows!
    - Deep blue-slate roof w/ warm copper/verdigris ridge trim, gleaming brass carriage lanterns,
      garden planters, and dressed-limestone manor chimney (`ty = 3.52u` + `Chimney_Socket`).
    """
    clear_scene()
    pb = PartBuilder(seed=515)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    x0, x1 = -1.14, 1.14
    y0, y1 = -0.38, 1.04
    cx, cy = 0.0, 0.5 * (y0 + y1)
    z_story1 = 1.68
    z_eave = 2.48
    z_ridge = 3.34

    door_x = -0.50
    bay_x = 0.54
    port_x0, port_x1 = -1.04, 0.04
    port_y0 = -0.94
    deck_h = 0.16

    # 1. Limestone Entry Portico Deck (`z = 0.16u`) & Garden Stepping Stones
    pb.add_box((door_x, 0.5 * (port_y0 + y0), deck_h * 0.5), (port_x1 - port_x0, y0 - port_y0 + 0.04, deck_h), "Mat_Arch_Stone", LIMESTONE_DRESSED[0], bevel=0.014)
    pb.add_box((door_x, port_y0 - 0.15, 0.04), (0.82, 0.22, 0.08), "Mat_Arch_Stone", STONE_LIGHT)
    pb.add_stepping_stones(
        [(door_x, -1.24, 0.26, 0.16), (door_x + 0.08, -1.40, 0.22, 0.13)],
        palette=COBBLE_APRON_STONES,
    )

    # 2. True 2-Story Dressed-Limestone Ground Floor (`0 -> 1.68u`) + Upper Manor Floor (`1.68 -> 2.48u`)
    _add_cut_stone_story(
        pb, x0, x1, y0, y1, 0.0, z_story1,
        palette=LIMESTONE_DRESSED, base_hex=STONE_DARK, cap_hex=STONE_LIGHT, course_h=0.38,
    )
    # Upper 2nd story in warm cream-limestone ashlar w/ limestone corner quoins
    pb.add_box((cx, cy, 0.5 * (z_story1 + z_eave)), (x1 - x0, y1 - y0, z_eave - z_story1), "Mat_Arch_Plaster", CREAM_PLASTER)
    for qi, qz in enumerate((1.88, 2.22)):
        qw, qd = (0.24, 0.16) if qi % 2 == 0 else (0.16, 0.24)
        for sx in (-1.0, 1.0):
            for sy in (-1.0, 1.0):
                px = (x1 if sx > 0 else x0) - sx * (qw * 0.5 - 0.02)
                py = (y1 if sy > 0 else y0) - sy * (qd * 0.5 - 0.02)
                pb.add_box((px, py, qz), (qw, qd, 0.28), "Mat_Arch_Stone", LIMESTONE_DRESSED[qi % len(LIMESTONE_DRESSED)])
    pb.add_box((cx, cy, z_eave - 0.03), (x1 - x0 + 0.08, y1 - y0 + 0.08, 0.06), "Mat_Arch_RoofTrim", VERDIGRIS_DEEP)

    # Projecting front-right 2nd-story gable bay (`x = +0.14..+1.04`) giving heroic 2-story manor articulation!
    gx0, gx1 = 0.14, 1.04
    gy0 = -0.48
    pb.add_box((bay_x + 0.05, 0.5 * (gy0 + y0 + 0.10), 0.5 * (z_story1 + z_eave)), (gx1 - gx0, y0 + 0.10 - gy0, z_eave - z_story1), "Mat_Arch_Plaster", CREAM_PLASTER)
    _add_tudor_framing(pb, gx0, gx1, gy0, y0 + 0.08, z_story1, z_eave, timber_hex=SEASONED_DARK_OAK, corner_braces=False, proud=0.024)

    # 3. Ground-Floor 3-Faceted Leaded Bay Window (`x = +0.54`, projecting to `y = -0.76`)
    bay_d = 0.34
    bay_y_front = y0 - bay_d  # -0.72
    pb.add_box((bay_x, y0 - bay_d * 0.5, 0.22), (0.86, bay_d, 0.44), "Mat_Arch_Stone", LIMESTONE_DRESSED[0])
    pb.add_box((bay_x, y0 - bay_d * 0.5, 0.45), (0.92, bay_d + 0.06, 0.06), "Mat_Arch_Stone", STONE_LIGHT)
    pb.add_box((bay_x, y0 - bay_d * 0.5, 0.98), (0.82, bay_d - 0.02, 1.02), "Mat_Arch_Timber", SEASONED_DARK_OAK)
    # Front & angled side leaded glowing panes on the bay window
    _add_storybook_window(pb, em, (bay_x, bay_y_front, 0.98), 0.42, 0.72, facing="-Y", frame_hex=SEASONED_DARK_OAK, leaded=True, sockets=sockets, socket_name="light_window_01")
    for sx, ang_y in ((-1.0, -35.0), (1.0, 35.0)):
        em.add_box((bay_x + sx * 0.36, y0 - bay_d * 0.52, 0.98), (0.20, 0.03, 0.64), "Emissive_Window", rot_deg=(0.0, 0.0, ang_y))
    # Copper/blue-slate pent-roof hood over the bay window (`z = 1.48 -> 1.66u`)
    _add_lean_shingle_slope(
        pb,
        (bay_x - 0.48, bay_y_front - 0.06, 1.48),
        (bay_x + 0.48, bay_y_front - 0.06, 1.48),
        (bay_x - 0.48, y0 + 0.02, 1.68),
        (bay_x + 0.48, y0 + 0.02, 1.68),
        shingle_palette=BLUE_SLATE_ROOF,
        shingle_w=0.38,
        course_step=0.28,
    )

    # 4. Limestone Entry Portico (`portico header bottom = 1.80u -> 1.64u >= 1.62u` clear above `0.16u` deck!)
    #    & Manor Oak Front Door (`0.68u x 1.44u`, `z = 0.16 -> 1.60u`)
    col_y = port_y0 + 0.08
    for px in (port_x0 + 0.09, port_x1 - 0.09):
        pb.add_box((px, col_y, deck_h + 0.05), (0.18, 0.18, 0.10), "Mat_Arch_Stone", STONE_DARK)
        pb.add_frustum((px, col_y, 0.5 * (deck_h + 0.10 + 1.74)), 0.068, 0.058, 1.74 - (deck_h + 0.10), 10, "Mat_Arch_Stone", LIMESTONE_DRESSED[0])
        pb.add_box((px, col_y, 1.77), (0.18, 0.18, 0.06), "Mat_Arch_Stone", STONE_LIGHT)
    # Portico entablature (`z_bot = 1.80u`, `1.64u >= 1.62u` clear above `0.16u` deck!) + Blue-Slate Pediment
    pb.add_box((door_x, col_y, 1.85), (port_x1 - port_x0 + 0.04, 0.16, 0.10), "Mat_Arch_Stone", LIMESTONE_DRESSED[2])
    pb.add_gable_prism("Y", port_x0, port_x1, col_y - 0.02, y0 + 0.06, 1.90, 2.24, "Mat_Arch_Stone", LIMESTONE_DRESSED[0])
    _add_lean_gable_roof(
        pb, "Y", port_x0, port_x1, col_y - 0.02, y0 + 0.08, 1.88, 2.26,
        shingle_palette=BLUE_SLATE_ROOF, timber_hex=SEASONED_DARK_OAK,
        ridge_hex=WARM_COPPER, overhang=0.09, shingle_w=0.40, shingle_h=0.32,
    )

    _add_door(pb, door_x, y0, deck_h, width=0.68, height=1.44, stone_arch=True, arch_rise=0.14, stone_palette=LIMESTONE_DRESSED, frame_hex=SEASONED_DARK_OAK, plank_hex=CEDAR_DOOR, brass_knocker=True)

    # Twin Gleaming Brass Carriage Lanterns flanking portico pillars (`top_ring_z = 1.94u -> bottom = 1.63u >= 1.56u`)
    sockets["light_lantern_01"] = _add_hanging_carriage_lantern(
        pb, em, port_x0 - 0.04, col_y - 0.12, 1.94, scale=0.75, brass_trim=True,
        bracket_from=(port_x0 + 0.08, col_y - 0.02, 1.96),
    )
    sockets["light_lantern_02"] = _add_hanging_carriage_lantern(
        pb, em, port_x1 + 0.02, col_y - 0.12, 1.94, scale=0.75, brass_trim=True,
        bracket_from=(port_x1 - 0.08, col_y - 0.02, 1.96),
    )

    # 5. True 2nd-Story Upper Floor Windows + Ground Side Windows (`light_window_01..04`)
    _add_storybook_window(pb, em, (bay_x, gy0 - 0.015, 2.12), 0.46, 0.50, facing="-Y", shutter_hex=SHUTTER_BLUE, flowerbox=True, leaded=True, sockets=sockets, socket_name="light_window_02")
    _add_storybook_window(pb, em, (door_x, y0 - 0.015, 2.52), 0.36, 0.38, facing="-Y", leaded=True)
    _add_storybook_window(pb, em, (x1 + 0.015, cy + 0.14, 0.96), 0.42, 0.50, facing="+X", shutter_hex=SHUTTER_BLUE, flowerbox=True, leaded=True, sockets=sockets, socket_name="light_window_03")
    _add_storybook_window(pb, em, (x1 + 0.015, cy + 0.14, 2.08), 0.40, 0.46, facing="+X", shutter_hex=SHUTTER_BLUE, leaded=True, sockets=sockets, socket_name="light_window_04")
    _add_storybook_window(pb, em, (x0 - 0.015, cy - 0.06, 0.96), 0.42, 0.50, facing="-X", shutter_hex=SHUTTER_BLUE, leaded=True)
    _add_storybook_window(pb, em, (x0 - 0.015, cy - 0.06, 2.08), 0.40, 0.46, facing="-X", shutter_hex=SHUTTER_BLUE, leaded=True)

    # 6. Steep Deep Blue-Slate Cross-Gable Roofs w/ Warm Copper & Verdigris Ridge Trim (`ridge = 3.34u`)
    pb.add_gable_prism("X", x0, x1, y0, y1, z_eave, z_ridge - 0.02, "Mat_Arch_Plaster", CREAM_PLASTER)
    _add_lean_gable_roof(
        pb, "X", x0, x1, y0, y1, z_eave - 0.03, z_ridge,
        shingle_palette=BLUE_SLATE_ROOF, timber_hex=SEASONED_DARK_OAK,
        ridge_hex=VERDIGRIS_COPPER, ridge_collar_hex=WARM_COPPER,
        overhang=0.19, shingle_w=0.64, shingle_h=0.52,
    )
    pb.add_gable_prism("Y", gx0, gx1, gy0, cy + 0.18, z_eave, 3.12, "Mat_Arch_Plaster", CREAM_PLASTER)
    _add_lean_gable_roof(
        pb, "Y", gx0, gx1, gy0, cy + 0.16, z_eave - 0.01, 3.14,
        shingle_palette=BLUE_SLATE_ROOF, timber_hex=SEASONED_DARK_OAK,
        ridge_hex=VERDIGRIS_COPPER, ridge_collar_hex=WARM_COPPER,
        overhang=0.10, shingle_w=0.48, shingle_h=0.42,
    )

    # 7. Dressed-Limestone Manor Chimney rising cleanly to `ty = 3.52u` + `Chimney_Socket` & Garden Trim
    chim_loc = _add_stone_or_brick_chimney(
        pb, -0.84, 0.80, z_top=3.52, w=0.46, d=0.46,
        stone_base_h=z_story1, use_brick_upper=False, stone_palette=LIMESTONE_DRESSED, copper_pot=True,
    )
    _add_flower_planter(pb, bay_x, bay_y_front - 0.18, 0.0, w=0.68)
    _add_garden_shrub(pb, 1.14, -0.86, bloom_idx=1, scale=0.88)
    _add_garden_shrub(pb, -1.16, -1.02, bloom_idx=2, scale=0.84)

    clamp_pb_footprint(pb, 1.475, 1.475)
    _clamp_emissive_footprint(em, 1.475, 1.475)
    pb.to_object("Cottage_T5_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("Cottage_T5_Emissive")
    _add_chimney_socket(chim_loc)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "cottage_t5", "building", footprint=(3, 3))


# ===========================================================================
# Batch Builder, Strict Contract Audit & Manifest Upsert
# ===========================================================================


def build_tier5_civic_housing(out_dir: str) -> list[AssetExportRecord]:
    """Export all 10 standalone `town_hall_t1..t5` & `cottage_t1..t5` GLBs."""
    os.makedirs(out_dir, exist_ok=True)
    builders = (
        build_town_hall_t1,
        build_town_hall_t2,
        build_town_hall_t3,
        build_town_hall_t4,
        build_town_hall_t5,
        build_cottage_t1,
        build_cottage_t2,
        build_cottage_t3,
        build_cottage_t4,
        build_cottage_t5,
    )
    return [fn(out_dir) for fn in builders]


def verify_tier5_civic_housing(records: Sequence[AssetExportRecord]) -> None:
    errors: list[str] = []
    by_stem = {r.stem: r for r in records}

    for rec in records:
        fp = rec.footprint or [3, 3]
        max_extent = 2.48 if fp[0] == 5 else 1.48
        max_tris = 7500 if fp[0] == 5 else 6000
        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]
        if rec.triangles > max_tris:
            errors.append(f"{rec.stem}: tris={rec.triangles} exceeds {max_tris}")
        if not (-0.02 <= bmin[1] <= 0.02):
            errors.append(f"{rec.stem}: min_y={bmin[1]} out of [-0.02, +0.02]")
        if bmin[0] < -max_extent - 1e-3 or bmax[0] > max_extent + 1e-3:
            errors.append(f"{rec.stem}: X bounds [{bmin[0]}, {bmax[0]}] exceed ±{max_extent}")
        if bmin[2] < -max_extent - 1e-3 or bmax[2] > max_extent + 1e-3:
            errors.append(f"{rec.stem}: Z bounds [{bmin[2]}, {bmax[2]}] exceed ±{max_extent}")
        if "light_lantern_01" not in rec.sockets_three_yup:
            errors.append(f"{rec.stem}: missing light_lantern_01")
        if "Emissive_Lantern" not in rec.materials:
            errors.append(f"{rec.stem}: missing Emissive_Lantern")
        if rec.stem != "cottage_t1":
            if "Emissive_Window" not in rec.materials:
                errors.append(f"{rec.stem}: missing Emissive_Window")
            if not any(k.startswith("light_window_") for k in rec.sockets_three_yup):
                errors.append(f"{rec.stem}: missing light_window_* socket")
        if rec.stem == "cottage_t1":
            if "Chimney_Socket" in rec.nodes:
                errors.append("cottage_t1: must NOT contain Chimney_Socket!")
        else:
            if "Chimney_Socket" not in rec.nodes:
                errors.append(f"{rec.stem}: missing Chimney_Socket Empty!")

        valid_prefixes = (
            "Mat_Arch_",
            "Mat_Prop_",
            "Mat_Foliage_",
            "Mat_GroundNoOutline_",
            "Emissive_Window",
            "Emissive_Lantern",
            "Emissive_Hearth",
        )
        for m in rec.materials:
            if not m.startswith(valid_prefixes):
                errors.append(f"{rec.stem}: invalid material '{m}'")

    # Strictly monotonic Three.js max_y (`T1 < T2 < T3 < T4 < T5`) for both families!
    for prefix in ("town_hall", "cottage"):
        heights = [by_stem[f"{prefix}_t{t}"].bbox_three_yup["max"][1] for t in range(1, 6)]
        for i in range(4):
            if not (heights[i] + 0.15 < heights[i + 1]):
                errors.append(f"{prefix}: non-monotonic max_y progression T{i+1}({heights[i]:.3f}) -> T{i+2}({heights[i+1]:.3f}) (all={heights})")

    if errors:
        raise AssertionError("Verification failed:\n  " + "\n  ".join(errors))


def main() -> None:
    cli_args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    target_out = os.path.abspath(cli_args[0]) if cli_args else OUT_MODELS_DIR
    records = build_tier5_civic_housing(target_out)
    verify_tier5_civic_housing(records)

    if os.path.abspath(target_out) == os.path.abspath(OUT_MODELS_DIR):
        manifest_path, total_count = upsert_records_into_manifest(OUT_MODELS_DIR, records)
        print(f"Upserted 10 civic/cottage models into {manifest_path} (total={total_count})")

    print("\n=== Tier 1..5 Civic & Housing Verification ===")
    for rec in records:
        fp = rec.footprint or [3, 3]
        max_tris = 7500 if fp[0] == 5 else 6000
        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]
        sz = rec.bbox_three_yup["size"]
        has_chim = "Chimney_Socket" in rec.nodes
        print(
            f"{rec.stem:14s} | tris={rec.triangles:5d}/{max_tris} "
            f"| min_y={bmin[1]:+.4f} max_y={bmax[1]:.4f} "
            f"| size=({sz[0]:.3f}, {sz[1]:.3f}, {sz[2]:.3f}) "
            f"| chim={has_chim} | sockets={sorted(rec.sockets_three_yup.keys())}"
        )
    print(f"ALL {len(records)}/10 MODELS PASSED STRICT VERIFICATION in {target_out}")


if __name__ == "__main__":
    main()
