"""
Trade Frontier v1.0 — Batch 3 (Co-Directed Redesign):
4 Distinct Expanding Wooden-Fenced Livestock Pens (`4x4 -> 5x5 -> 6x6`) & 7 Articulated Animals
(`tools/blender/v1_livestock.py`)

Key Co-Directed Design Principles:
- Expanding Footprints across `T1..T5` for all 4 pens:
    `T1, T2` = `8x8` subunits (`4.0u x 4.0u`, `footprint=(4, 4)`, fence `±1.75u`)
    `T3`     = `10x10` subunits (`5.0u x 5.0u`, `footprint=(5, 5)`, fence `±2.25u`)
    `T4, T5` = `12x12` subunits (`6.0u x 6.0u`, `footprint=(6, 6)`, fence `±2.75u`)
- ZERO heavy stone fences/walls on any tier (warm wooden fencing congruent with game `wood_fence`
  & rustic split-rail timber from `T1` through `T5`).
- Unbroken rectangular wooden fence (with closed wooden gate) & wooden pallet/crate collection bay
  (`Stock_Primary_1..4`) tucked cleanly INSIDE the South corner (`(+f - 0.58, -f + 0.56)`).
- ZERO trees inside any plot.
- 4 Unmistakably Distinct Grounds, Layouts & Focal Structures:
  1. `chicken_coop_t1..t5.glb`: Edge-to-edge scratched `DIRT_PATH` dirt plot with occasional patches
     of green grass, North-back (`+Y`) raised horizontal timber Hen-House on wooden stilts (`1 -> 2 -> 3`
     bays) w/ cleated ramps & nesting boxes, West A-frame roosting ladder, dust-bath & grain feeder.
  2. `sheep_pasture_t1..t5.glb`: Open emerald meadow grass, super-airy low wooden Shepherd's Hay-Ring
     -> thatched/cedar open Hay-Manger Pavilion (`-X, +Y`) + wooden shearing deck & shepherd's crook,
     and East hollowed-log/plank water trough + pink mineral salt-lick.
  3. `cow_pasture_t1..t5.glb`: Open emerald meadow grass, proud West-flank (`-X`) russet-and-cream
     timber Gambrel Open Dairy Milking Byre facing East (`+X`) w/ hayloft bale, brass cowbells,
     milking stools & pails, North back heavy timber fodder bunk, and big round wooden stock-tank tub.
  4. `pig_pen_t1..t5.glb`: 100% edge-to-edge rich chocolate barnyard mud with glistening wet mud
     wallow puddles, rustic 3-rail split-wood sty fence, low ground-hugging timber A-Frame "Hog Ark"
     pig huts stuffed with bright golden straw (`1` ark -> `2` arks -> twin-bay timber sty + ark),
     hemp-wrapped rubbing post, and low wooden root-and-mash slop trough.
- 7 Articulated Zero-Rest-Rotation Livestock Animals (`category="wildlife"`, facing `-Y` -> Three.js `+Z`):
  `livestock_chicken`, `livestock_chick`, `livestock_lamb`, `livestock_cow`, `livestock_calf`,
  `livestock_pig`, `livestock_piglet`.

Usage:
    blender --background --python-exit-code 1 --python tools/blender/v1_livestock.py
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

from bare_sand_kit import (
    DIRT_CENTER_A,
    DIRT_CENTER_B,
    DIRT_CENTER_C,
    DIRT_MOSS_VERGE,
    DIRT_PEBBLES,
    add_canonical_street_lamp,
    add_canonical_wood_torch,
    clamp_pb_footprint,
    lerp_hex,
)
from canonical_goods import (
    HAY_BALE_TONES,
    LUMBER_PLANKS,
    add_universal_wheat_bale,
    add_universal_wool_bundle,
    create_isolated_stock_builders,
    finalize_stock_builders,
)
from kit import (
    EMISSIVE_MAT_COLORS,
    VALID_MAT_PREFIXES,
    AssetExportRecord,
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
    upsert_records_into_manifest,
)
from tier5_farms_pasture import (
    CEDAR_SHINGLE_ROOF,
    DARK_OAK,
    FENCE_CAP_HEX,
    FENCE_POST_HEX,
    FENCE_RAIL_HIGH_HEX,
    FENCE_RAIL_LOW_HEX,
    GOLD_BRASS,
    HONEY_TIMBER,
    IRON_DARK,
    LOG_BARK,
    LOG_CUT_END,
    RAWHIDE_CORD,
    THATCH_GOLDEN,
    WARM_TIMBER,
    WATER_BLUE,
    _add_closed_double_farm_gate,
    _add_gable_roof_clean,
    _add_mini_thatch_gable_roof,
    _add_organic_worn_dirt_patch,
    _add_pasture_option2a_fence_run,
    _add_rough_split_rail_run,
    _strip_buried_pasture_faces,
)
from v1_farms_and_crops import (
    CARROT_ORANGE,
    CORN_COB_GOLD,
    POTATO_TUBERS,
    PUMPKIN_ORANGE,
    merge_records_into_manifest,
)
from v1_storages import (
    BARN_CEDAR_ROOF,
    BARN_ESTATE_CHESTNUT,
    BARN_TIMBER_RUSSET,
    BARN_TRIM_CREAM,
    BARN_TRIM_OAT,
    CHURN_TIN_SHADE,
    CHURN_TIN_STEEL,
    _add_egg_basket,
    _add_milk_churn,
    _add_woodcraft_crate,
)
from wood_fence_kit import add_canonical_wood_fence_run

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

# Expanding footprint table: tier -> (footprint_tiles, half_ground, fence_half, n_spans_per_side)
TIER_PEN_SPECS: dict[int, tuple[int, float, float, int]] = {
    1: (4, 1.98, 1.75, 4),
    2: (4, 1.98, 1.75, 4),
    3: (5, 2.48, 2.25, 5),
    4: (6, 2.98, 2.75, 6),
    5: (6, 2.98, 2.75, 6),
}

# Storybook Barnyard Palettes (strictly within [#121617, #F5F5F5], ZERO stone walls, ZERO muddy olive)
COOP_OCHRE_WALL = "#DFB35C"
COOP_CREAM_WALL = "#EFE2C4"
COOP_RUSSET_WALL = "#A45338"
DUST_SAND_CENTER = "#DEC594"
DUST_SAND_EDGE = "#BC9F6C"
GRASS_PATCH_GREENS = ("#58A446", "#4C943F", "#65B24C")

MUD_BASE_A = "#6E4C32"
MUD_BASE_B = "#5F412A"
MUD_CHURNED_RIDGE = "#7D583B"
MUD_WALLOW_MID = "#4E3421"
MUD_WALLOW_WET = "#3F291A"
MUD_EDGE_BLEND = "#7B603F"

PORK_BAND_CRIMSON = "#B84234"
GRAIN_FEED_GOLD = ("#EFC346", "#E2AF34", "#F4D05E")
MASH_FEED_OAT = ("#D9AE62", "#C99B4E", "#E5BE74")


# ===========================================================================
# 1. Shared Expanding Wooden Perimeter, Interior Wooden Pallet & Ground Helpers
# ===========================================================================


def _add_unbroken_rectangular_wood_fence(
    pb: PartBuilder,
    *,
    tier: int,
    f_half: float,
    n_spans: int,
    style: str = "canonical",
    gate_center_x: float = -0.35,
) -> tuple[float, float]:
    """
    Unbroken rectangular 100%-wooden fence around `[-f_half, +f_half]^2` with a closed
    double-leaf wooden gate on the front (`y = -f_half`) edge — ZERO stone walls, ZERO notched corners!
    Styles:
      - `'canonical'`: Game-congruent `wood_fence` (`T1` rustic split-rail -> `T2..T5` canonical `wood_fence`)
      - `'poultry'`:   Canonical `wood_fence` + chick-safe lower vertical wooden palings
      - `'ranch'`:     Canonical `wood_fence` + sturdy horizontal honey-oak top cap-rail on `T3..T5`
      - `'split_rail'`: Rustic 3-rail bark/hewn wooden pig-sty fence w/ crossed corner rider stakes
    Returns `(gate_x0, gate_x1)`.
    """
    gx0 = gate_center_x - 0.50
    gx1 = gate_center_x + 0.50
    f = f_half

    left_len = gx0 - (-f)
    right_len = f - gx1
    n_left = max(1, round(left_len / 0.85))
    n_right = max(1, round(right_len / 0.85))

    use_split = (style == "split_rail") or (tier == 1 and style != "poultry")
    if use_split:
        _add_rough_split_rail_run(pb, (-f, f), (f, f), n_spans=n_spans, include_start=True, include_end=True)
        _add_rough_split_rail_run(pb, (-f, -f), (-f, f), n_spans=n_spans, include_start=True, include_end=False)
        _add_rough_split_rail_run(pb, (f, -f), (f, f), n_spans=n_spans, include_start=True, include_end=False)
        _add_rough_split_rail_run(pb, (-f, -f), (gx0, -f), n_spans=n_left, include_start=False, include_end=False)
        _add_rough_split_rail_run(pb, (gx1, -f), (f, -f), n_spans=n_right, include_start=False, include_end=False)
        if style == "split_rail":
            # Low bottom piglet-keeper wooden rail + crossed wooden corner rider stakes across T1..T5!
            rail_col = LOG_BARK if tier <= 2 else WARM_TIMBER
            for (x0, y0), (x1, y1) in (
                ((-f, f), (f, f)),
                ((-f, -f), (-f, f)),
                ((f, -f), (f, f)),
                ((-f, -f), (gx0, -f)),
                ((gx1, -f), (f, -f)),
            ):
                ln = math.hypot(x1 - x0, y1 - y0)
                if ln > 0.12:
                    ang = math.degrees(math.atan2(y1 - y0, x1 - x0))
                    pb.add_box((0.5 * (x0 + x1), 0.5 * (y0 + y1), 0.14), (ln, 0.046, 0.048), "Mat_Arch_Timber", rail_col, rot_deg=(0.0, 0.0, ang))
            for cx_p, cy_p in ((-f, f), (f, f), (-f, -f), (f, -f)):
                pb.add_beam_between((cx_p - 0.08, cy_p - 0.06, 0.0), (cx_p + 0.07, cy_p + 0.06, 0.80), 0.044, 0.044, "Mat_Arch_Timber", rail_col, bevel=0.0)
    else:
        _add_pasture_option2a_fence_run(pb, (-f, f), (f, f), n_spans=n_spans, include_start=True, include_end=True)
        _add_pasture_option2a_fence_run(pb, (-f, -f), (-f, f), n_spans=n_spans, include_start=True, include_end=False)
        _add_pasture_option2a_fence_run(pb, (f, -f), (f, f), n_spans=n_spans, include_start=True, include_end=False)
        _add_pasture_option2a_fence_run(pb, (-f, -f), (gx0, -f), n_spans=n_left, include_start=False, include_end=False)
        _add_pasture_option2a_fence_run(pb, (gx1, -f), (f, -f), n_spans=n_right, include_start=False, include_end=False)

    if style == "poultry":
        # Low chick-safe wooden palings along the lower half of the wooden fence
        p_col = LOG_BARK if tier == 1 else HONEY_TIMBER
        for (x0, y0), (x1, y1) in (
            ((-f, f), (f, f)),
            ((-f, -f), (-f, f)),
            ((f, -f), (f, f)),
            ((-f, -f), (gx0 - 0.06, -f)),
            ((gx1 + 0.06, -f), (f, -f)),
        ):
            ln = math.hypot(x1 - x0, y1 - y0)
            cnt = max(2, int(round(ln / 0.58)))
            dx, dy = x1 - x0, y1 - y0
            ang = math.degrees(math.atan2(dy, dx))
            for i in range(cnt):
                t = (i + 0.5) / cnt
                pb.add_box((x0 + dx * t, y0 + dy * t, 0.21), (0.032, 0.022, 0.36), "Mat_Arch_Timber", p_col, rot_deg=(0.0, 0.0, ang))

    if style == "ranch" and tier >= 3:
        # Stout honey-oak cattle ranch top cap-rail (`z = 0.73u`) + chamfered corner timber bollards
        for (x0, y0), (x1, y1) in (
            ((-f, f), (f, f)),
            ((-f, -f), (-f, f)),
            ((f, -f), (f, f)),
            ((-f, -f), (gx0, -f)),
            ((gx1, -f), (f, -f)),
        ):
            ln = math.hypot(x1 - x0, y1 - y0)
            ang = math.degrees(math.atan2(y1 - y0, x1 - x0))
            pb.add_box((0.5 * (x0 + x1), 0.5 * (y0 + y1), 0.72), (ln, 0.068, 0.044), "Mat_Arch_Timber", HONEY_TIMBER, rot_deg=(0.0, 0.0, ang), bevel=0.006)
        for cx_p, cy_p in ((-f, f), (f, f), (-f, -f), (f, -f)):
            pb.add_box((cx_p, cy_p, 0.42), (0.14, 0.14, 0.84), "Mat_Arch_Timber", DARK_OAK, bevel=0.010)
            pb.add_box((cx_p, cy_p, 0.855), (0.165, 0.165, 0.036), "Mat_Arch_Timber", FENCE_CAP_HEX, bevel=0.006)

    # Half-swung double-leaf wooden farm gate (left leaf slightly ajar, right leaf swung ~46° inward!)
    _add_half_open_double_farm_gate(pb, gx0, gx1, -f, tier=tier)
    _add_perimeter_clover_and_scratch_tufts(pb, f_half=f, gate_cx=gate_center_x, on_mud=(style == "split_rail"), seed=6050 + tier * 17)
    return (gx0, gx1)


def _add_half_open_double_farm_gate(
    pb: PartBuilder,
    gx0: float,
    gx1: float,
    gy: float,
    *,
    tier: int,
) -> None:
    """
    Welcoming half-swung double-leaf wooden farm gate (`gx0..gx1` along `y = gy`):
    stout timber gateposts + left leaf latched/ajar (`+10°` inward) + right leaf swung `46°`
    inward into the paddock (strictly inside plot bounds!) with wrought-iron strap hinges.
    """
    post_h = 0.78 if tier <= 2 else 0.88
    for px in (gx0, gx1):
        pb.add_box((px, gy, post_h * 0.5), (0.135, 0.135, post_h), "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((px, gy, post_h + 0.028), 0.102, 0.024, 0.056, 4, "Mat_Arch_Timber", HONEY_TIMBER, phase_rad=math.pi / 4.0)

    leaf_w = (gx1 - gx0) * 0.47
    for hinge_x, yaw_deg in ((gx0, 10.0), (gx1, 134.0)):
        rad = math.radians(yaw_deg)
        ux, uy = math.cos(rad), math.sin(rad)
        ex, ey = hinge_x + ux * leaf_w, gy + uy * leaf_w
        for rz in (0.22, 0.54):
            pb.add_beam_between((hinge_x, gy, rz), (ex, ey, rz), 0.040, 0.044, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)
            pb.add_box((hinge_x + ux * 0.07, gy + uy * 0.07, rz), (0.12, 0.052, 0.030), "Mat_Prop_Iron", IRON_DARK, rot_deg=(0.0, 0.0, yaw_deg))
        pb.add_box((ex, ey, 0.39), (0.050, 0.050, 0.50), "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 0.0, yaw_deg))
        pb.add_beam_between((hinge_x + ux * 0.04, gy + uy * 0.04, 0.22), (ex - ux * 0.04, ey - uy * 0.04, 0.53), 0.032, 0.034, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0)
        for frac in (0.32, 0.66):
            px_s, py_s = hinge_x + ux * (leaf_w * frac), gy + uy * (leaf_w * frac)
            pb.add_box((px_s, py_s, 0.40), (0.052, 0.024, 0.48), "Mat_Prop_Planks", LUMBER_PLANKS[0], rot_deg=(0.0, 0.0, yaw_deg))


def _add_perimeter_clover_and_scratch_tufts(
    pb: PartBuilder,
    *,
    f_half: float,
    gate_cx: float,
    on_mud: bool,
    seed: int,
) -> None:
    """Natural grass/clover tufts & scratch-earth verge patches softening the paddock perimeter."""
    rng = random.Random(seed)
    # Worn entry threshold path through the half-open front gate
    _add_organic_worn_dirt_patch(
        pb,
        gate_cx + 0.06,
        -f_half + 0.20,
        0.46,
        0.30,
        yaw_deg=8.0,
        seed=seed + 3,
        center_hex=MUD_CHURNED_RIDGE if on_mud else DIRT_CENTER_B,
        z_top=0.0265 if on_mud else 0.021,
        z_outer=0.015 if on_mud else 0.008,
        edge_blend_hex=None,
    )
    tuft_anchors = (
        (-f_half + 0.22, -f_half + 0.24),
        (-f_half + 0.20, 0.36 * f_half),
        (-f_half + 0.24, f_half - 0.22),
        (0.28 * f_half, f_half - 0.20),
        (f_half - 0.22, f_half - 0.24),
        (f_half - 0.20, -0.14 * f_half),
        (gate_cx - 0.62, -f_half + 0.18),
    )
    z_tuft = 0.028 if on_mud else 0.022
    for idx, (tx, ty) in enumerate(tuft_anchors):
        g_col = GRASS_PATCH_GREENS[idx % len(GRASS_PATCH_GREENS)]
        if idx % 2 == 0:
            _add_organic_worn_dirt_patch(
                pb,
                tx,
                ty,
                0.24,
                0.19,
                yaw_deg=idx * 37.0,
                seed=seed + 19 + idx,
                center_hex=g_col,
                edge_hex=g_col,
                z_top=z_tuft - 0.002,
                z_outer=0.012,
                mat_name="Mat_GroundNoOutline_Clover",
                edge_blend_hex=None,
            )
        for bi in range(2):
            ox = rng.uniform(-0.10, 0.10)
            oy = rng.uniform(-0.09, 0.09)
            pb.add_frustum(
                (tx + ox, ty + oy, z_tuft + 0.010),
                0.075,
                0.048,
                0.026,
                5,
                "Mat_GroundNoOutline_Clover",
                GRASS_PATCH_GREENS[(idx + bi) % len(GRASS_PATCH_GREENS)],
            )


def _add_interior_south_corner_wood_pallet(
    pb: PartBuilder,
    *,
    tier: int,
    f_half: float,
    on_grass: bool,
    seed: int = 910,
) -> tuple[float, float, float]:
    """
    Weather-protected SE (`+X, -Y`) Collection Bay (`cx = f_half - 0.58, cy = -f_half + 0.56`):
      - `T1`: Elevated log skids + 4 milled timber plank duckboards (`z_top = 0.068u`) keeping goods dry!
      - `T2..T5`: Slatted honey-cedar pallet (`z_top = 0.072u`) sheltered under a compact 2-post
        cantilevered shingled/timber rain hood (`front eave = 1.53u >= 1.50u`) anchored along the
        South fence side so zero front posts block villager pickups!
    Returns `(cx, cy, z_top)` for isolated `Stock_Primary_1..4`.
    """
    cx = f_half - 0.58
    cy = -f_half + 0.56
    if on_grass:
        _add_organic_worn_dirt_patch(pb, cx, cy, 0.54, 0.50, yaw_deg=4.0, seed=seed, center_hex=DIRT_CENTER_A)

    if tier == 1:
        for sx in (-0.30, 0.30):
            pb.add_round_log((cx + sx, cy - 0.32, 0.025), (cx + sx, cy + 0.32, 0.025), 0.028, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=6)
        for dy in (-0.24, -0.08, 0.08, 0.24):
            pb.add_box((cx, cy + dy, 0.054), (0.82, 0.13, 0.026), "Mat_Prop_Planks", LUMBER_PLANKS[1], bevel=0.004)
        return (cx, cy, 0.068)

    # T2..T5 Milled honey-cedar slatted wooden pallet (`0.86 x 0.74u`, `z_top = 0.072u`)
    for sx in (-0.32, 0.0, 0.32):
        pb.add_box((cx + sx, cy, 0.024), (0.078, 0.70, 0.044), "Mat_Arch_Timber", DARK_OAK)
    for dy in (-0.24, -0.08, 0.08, 0.24):
        pb.add_box((cx, cy + dy, 0.058), (0.84, 0.13, 0.026), "Mat_Prop_Planks", LUMBER_PLANKS[0 if tier >= 4 else 1], bevel=0.004)

    # Compact 2-post cantilevered shingled/timber rain hood over the SE collection pallet (`eave >= 1.52u`)
    py_rear = -f_half + 0.16
    py_front = cy + 0.40
    z_eave = 1.53  # Strictly >= 1.50u!
    z_ridge = {2: 1.66, 3: 1.74, 4: 1.78, 5: 1.82}[tier]

    for sgn_x in (-1.0, 1.0):
        px = cx + sgn_x * 0.43
        pb.add_box((px, py_rear, 0.045), (0.125, 0.125, 0.08), "Mat_Arch_Timber", WARM_TIMBER)
        pb.add_box((px, py_rear, 0.08 + (z_ridge - 0.08) * 0.5), (0.086, 0.086, z_ridge - 0.08), "Mat_Arch_Timber", DARK_OAK)
        # Forward cantilevered rafter + diagonal knee brace
        pb.add_beam_between((px, py_rear - 0.04, z_ridge - 0.02), (px, py_front, z_eave - 0.02), 0.060, 0.064, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((px, py_rear, z_eave - 0.28), (px, py_rear + 0.34, z_eave - 0.04), 0.044, 0.044, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)

    pb.add_box((cx, py_rear, z_ridge - 0.03), (0.94, 0.064, 0.064), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((cx, py_front - 0.02, z_eave - 0.02), (0.94, 0.058, 0.058), "Mat_Arch_Timber", HONEY_TIMBER)

    # Layered shingled/boarded mono-pitch rain hood roof sloping from `z_ridge` (`py_rear - 0.06`) down to `z_eave` (`py_front + 0.04`)
    box_faces = ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))
    x_l, x_r = cx - 0.50, cx + 0.48
    y_a, y_b = py_rear - 0.05, py_front + 0.04
    roof_pal = CEDAR_SHINGLE_ROOF if tier <= 4 else BARN_CEDAR_ROOF
    n_c = 3
    for ci in range(n_c):
        t0 = ci / n_c
        t1 = (ci + 1.05) / n_c
        ya = y_a + (y_b - y_a) * t0
        yb = y_a + (y_b - y_a) * min(1.0, t1)
        za = z_ridge + (z_eave - z_ridge) * t0
        zb = z_ridge + (z_eave - z_ridge) * min(1.0, t1)
        th = 0.038
        verts = (
            (x_l, ya, za), (x_r, ya, za), (x_r, yb, zb), (x_l, yb, zb),
            (x_l, ya, za + th), (x_r, ya, za + th), (x_r, yb, zb + th), (x_l, yb, zb + th),
        )
        pb.add_solid(verts, box_faces, "Mat_Arch_Roof", roof_pal[ci % len(roof_pal)], jitter=0.007)

    return (cx, cy, 0.072)


def _add_rustic_pen_post_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    px: float,
    py: float,
    *,
    arm_dx: float,
    arm_dy: float,
    post_h: float,
    brass_trim: bool = False,
) -> tuple[float, float, float]:
    """
    Rustic wooden corner-post farm lantern (`Mat_Arch_Timber` post + wrought-iron bracket +
    `Emissive_Lantern`, lantern bottom strictly `>= 1.58u`, ZERO urban cobblestone street lamps!).
    """
    pb.add_box((px, py, 0.055), (0.145, 0.145, 0.09), "Mat_Arch_Timber", WARM_TIMBER)
    span_h = post_h - 0.09
    pb.add_box((px, py, 0.09 + span_h * 0.5), (0.098, 0.098, span_h), "Mat_Arch_Timber", DARK_OAK)
    pb.add_frustum((px, py, post_h + 0.032), 0.075, 0.020, 0.064, 4, "Mat_Arch_Timber", HONEY_TIMBER, phase_rad=math.pi / 4.0)

    dlen = max(1e-4, math.hypot(arm_dx, arm_dy))
    ux, uy = arm_dx / dlen, arm_dy / dlen
    arm_z = post_h - 0.07
    cx, cy = px + ux * 0.19, py + uy * 0.19
    pb.add_beam_between((px, py, arm_z - 0.19), (px + ux * 0.12, py + uy * 0.12, arm_z), 0.034, 0.034, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)
    pb.add_beam_between((px, py, arm_z), (cx, cy, arm_z), 0.032, 0.032, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)

    cz = arm_z - 0.155
    s = 0.78
    hood_mat = "Mat_Prop_Brass" if brass_trim else "Mat_Prop_Iron"
    hood_col = GOLD_BRASS if brass_trim else IRON_DARK
    em.add_tapered_prism((cx, cy, cz), 0.10 * s, 0.13 * s, 0.22 * s, 4, "Emissive_Lantern")
    pb.add_frustum((cx, cy, cz + 0.14 * s), 0.168 * s, 0.028 * s, 0.088 * s, 4, hood_mat, hood_col, phase_rad=math.pi / 4.0)
    pb.add_frustum((cx, cy, cz - 0.122 * s), 0.036 * s, 0.106 * s, 0.050 * s, 4, "Mat_Prop_Iron", IRON_DARK, phase_rad=math.pi / 4.0)
    return (round(cx, 4), round(cy, 4), round(cz, 4))


def _add_pen_torches_or_lamps(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    *,
    tier: int,
    f_half: float,
    gate_x1: float,
) -> None:
    """
    Rustic barnyard lighting progression:
      - `T1..T3`: 2 -> 3 -> 4 warm wooden torches
      - `T4..T5`: 4 rustic wooden corner-post farm lanterns (`bottom >= 1.60u`, ZERO urban street lamps!)
    """
    if tier <= 3:
        pts = [(gate_x1 + 0.16, -f_half - 0.10), (-f_half - 0.10, -0.10)]
        if tier >= 2:
            pts.append((-f_half - 0.10, f_half + 0.10))
        if tier >= 3:
            pts.append((f_half + 0.10, 0.25))
        sc = 0.84 if tier == 1 else (0.88 if tier == 2 else 0.92)
        for idx, (lx, ly) in enumerate(pts, start=1):
            sockets[f"light_lantern_{idx:02d}"] = add_canonical_wood_torch(pb, em, lx, ly, scale=sc)
    else:
        post_h = 1.98 if tier == 4 else 2.10
        use_brass = tier == 5
        lamp_specs = (
            (gate_x1 + 0.18, -f_half + 0.14, 0.06, 0.16),
            (-f_half + 0.16, -f_half + 0.16, 0.14, 0.14),
            (-f_half + 0.16, f_half - 0.16, 0.14, -0.14),
            (f_half - 0.16, f_half - 0.16, -0.14, -0.14),
        )
        for idx, (lx, ly, adx, ady) in enumerate(lamp_specs, start=1):
            sockets[f"light_lantern_{idx:02d}"] = _add_rustic_pen_post_lantern(
                pb,
                em,
                lx,
                ly,
                arm_dx=adx,
                arm_dy=ady,
                post_h=post_h,
                brass_trim=use_brass,
            )


def _add_edge_to_edge_chicken_dirt_with_grass_patches(
    pb: PartBuilder,
    *,
    half: float,
    f_half: float,
    seed: int,
) -> None:
    """
    Chicken Coops share the seamless world-space `RoadRibbon_Dirt` packed-earth base rendered by
    `roadRibbonBuilder.ts` (`buildingGroundRoadKind('CHICKEN_COOP', lv) === 1`), so touching coops,
    farms, storages, and paths weld into ONE continuous earth texture. This helper places lush
    organic clover/meadow grass patches & tufts cleanly above `DIRT_BASE_Y = 0.0145`.
    """
    # 4-6 organic grass patch centers inside the yard (avoiding North hen-house `y > f_half - 1.25` & SE pallet)
    rng = random.Random(seed)
    patch_specs = [
        (-f_half * 0.22, -f_half * 0.28, 0.44, 0.34),
        (f_half * 0.36, 0.04, 0.48, 0.36),
        (-f_half * 0.56, f_half * 0.12, 0.38, 0.30),
        (0.06, -f_half * 0.62, 0.40, 0.28),
    ]
    if half >= 2.4:
        patch_specs.append((f_half * 0.52, f_half * 0.28, 0.44, 0.34))
    if half >= 2.9:
        patch_specs.append((-f_half * 0.18, f_half * 0.16, 0.46, 0.34))

    # Smooth organic feathered meadow grass patches + tiny grass blade tufts sitting cleanly atop RoadRibbon_Dirt
    for idx, (gx, gy, rx, ry) in enumerate(patch_specs):
        g_col = GRASS_PATCH_GREENS[idx % len(GRASS_PATCH_GREENS)]
        _add_organic_worn_dirt_patch(
            pb, gx, gy, rx, ry, yaw_deg=idx * 29.0, seed=seed + idx * 13,
            center_hex=g_col, edge_hex=g_col, z_top=0.0225, z_outer=0.011,
            mat_name="Mat_GroundNoOutline_Clover", edge_blend_hex=None,
        )
        for bi in range(2):
            ox = rng.uniform(-rx * 0.35, rx * 0.35)
            oy = rng.uniform(-ry * 0.35, ry * 0.35)
            pb.add_frustum(
                (gx + ox, gy + oy, 0.026),
                0.085,
                0.060,
                0.022,
                6,
                "Mat_GroundNoOutline_Clover",
                GRASS_PATCH_GREENS[(idx + bi) % len(GRASS_PATCH_GREENS)],
            )


def _add_edge_to_edge_pig_mud_ground(
    pb: PartBuilder,
    *,
    half: float,
    f_half: float,
    seed: int,
) -> None:
    """
    Rich Barnyard Mud Ground tucked cleanly inside the split-rail Pig Pen fence (`±(f_half + 0.08)`)
    above the continuous `RoadRibbon_Dirt` perimeter (`DIRT_BASE_Y = 0.0145`), with beveled mud edges
    dipping cleanly beneath the fence rail so adjacent roads, farms, and pens merge seamlessly outside
    while keeping rich muddy barnyard character & glistening wet wallows inside!
    """
    midx_soil = pb._mat_idx("Mat_GroundNoOutline_Path")
    n_grid = 16
    mud_half = f_half + 0.08
    inner = mud_half - 0.14
    coords = [-mud_half] + [-inner + (2.0 * inner) * (i / (n_grid - 2)) for i in range(n_grid - 1)] + [mud_half]
    m = len(coords)

    wallow_pools = [
        (-0.14 * f_half, -0.10 * f_half, 0.72 + 0.14 * (half - 1.98), 0.54 + 0.10 * (half - 1.98)),
        (0.36 * f_half, 0.16 * f_half, 0.50 + 0.10 * (half - 1.98), 0.38 + 0.08 * (half - 1.98)),
    ]
    if half >= 2.4:
        wallow_pools.append((-0.38 * f_half, -0.44 * f_half, 0.46, 0.34))

    verts = []
    for iy, y in enumerate(coords):
        row_v = []
        for ix, x in enumerate(coords):
            on_outer = (iy == 0 or iy == m - 1 or ix == 0 or ix == m - 1)
            z = 0.010 if on_outer else (0.0205 + 0.002 * math.sin(x * 2.8 + y * 2.4 + seed))
            row_v.append(pb.bm.verts.new(Vector((x, y, z))))
        verts.append(row_v)

    for iy in range(m - 1):
        for ix in range(m - 1):
            v00, v10, v11, v01 = verts[iy][ix], verts[iy][ix + 1], verts[iy + 1][ix + 1], verts[iy + 1][ix]
            mx = 0.25 * (v00.co.x + v10.co.x + v11.co.x + v01.co.x)
            my = 0.25 * (v00.co.y + v10.co.y + v11.co.y + v01.co.y)
            is_outer = (iy == 0 or iy == m - 2 or ix == 0 or ix == m - 2)

            ripple = 0.5 + 0.24 * math.sin(mx * 2.7 + my * 2.2 + seed) + 0.16 * math.cos(mx * 5.4 - my * 4.4)
            base_col = lerp_hex(MUD_BASE_B, MUD_BASE_A, max(0.0, min(1.0, ripple)))
            col_hex = lerp_hex(base_col, MUD_EDGE_BLEND, 0.55) if is_outer else base_col
            try:
                f = pb.bm.faces.new((v00, v10, v11, v01))
                f.material_index = midx_soil
                f[pb.color_layer] = pb._color_id(col_hex, jitter=0.007)
                f.normal_update()
                if f.normal.z < 0.0:
                    f.normal_flip()
            except ValueError:
                pass

    # Smooth organic layered wet-mud wallow puddles cleanly above the z=0.0205 mud bed
    for idx, (wx, wy, rx, ry) in enumerate(wallow_pools):
        _add_organic_worn_dirt_patch(
            pb, wx, wy, rx, ry, yaw_deg=-12.0 + idx * 28.0, seed=seed + 31 + idx,
            center_hex=MUD_WALLOW_MID, edge_hex=MUD_BASE_A, z_top=0.0235, z_outer=0.017,
            edge_blend_hex=None,
        )
        _add_organic_worn_dirt_patch(
            pb, wx + 0.03, wy - 0.02, rx * 0.62, ry * 0.62, yaw_deg=10.0 + idx * 19.0, seed=seed + 51 + idx,
            center_hex=MUD_WALLOW_WET, edge_hex=MUD_WALLOW_MID, z_top=0.026, z_outer=0.020,
            edge_blend_hex=None,
        )


# ===========================================================================
# 2. FAMILY 1: CHICKEN COOP (`chicken_coop_t1..t5.glb`, `4x4 -> 5x5 -> 6x6`)
#    - Edge-to-edge Dirt Plot with occasional patches of green grass
#    - North-back (`+Y`) horizontal Raised Stilt Timber Hen-House (1 -> 2 -> 3 bays!)
#    - West A-Frame wooden roosting ladder + sandy dust-bath + grain feeder (`Trough_Feed_1..3`)
# ===========================================================================


def _add_horizontal_raised_hen_house(pb: PartBuilder, *, tier: int, f_half: float) -> None:
    """
    Horizontal raised/walk-in timber Hen-House stretching along the North (`+Y`) back edge:
      - Enlarged `0.38u W x 0.54u H` pop-hole doorways & `0.38u`-wide cleated wooden ramps across `T1..T5`
        so `0.32u W x 0.48u H` adult hens fit physically through every doorway!
      - Recognizable hinged side nesting-box egg-collection hatch (`T1..T5`) + full human side/front-corner
        service door (`>= 1.46u` top on `T3..T5` walk-in coops) for the `1.45u` Rancher!
    """
    span_w = {1: 1.24, 2: 1.52, 3: 2.12, 4: 2.62, 5: 2.94}[tier]
    depth = {1: 0.74, 2: 0.80, 3: 0.94, 4: 1.02, 5: 1.08}[tier]
    cx = 0.14
    y1 = f_half - 0.18
    y0 = y1 - depth
    x0, x1 = cx - span_w * 0.5, cx + span_w * 0.5
    cy = 0.5 * (y0 + y1)

    z_floor = 0.27 if tier <= 2 else (0.20 if tier <= 4 else 0.22)
    z_eave = {1: 1.05, 2: 1.14, 3: 1.48, 4: 1.56, 5: 1.62}[tier]
    z_peak = {1: 1.26, 2: 1.50, 3: 1.94, 4: 2.04, 5: 2.14}[tier]

    # Wooden stilts (bark logs T1 -> chamfered dark-oak timber posts w/ timber foot-blocks T2..T5; ZERO stone!)
    n_post_x = 2 if tier <= 2 else (3 if tier == 3 else 4)
    for ix in range(n_post_x):
        px = x0 + 0.08 + ix * ((span_w - 0.16) / max(1, n_post_x - 1))
        for py in (y0 + 0.07, y1 - 0.07):
            if tier == 1:
                pb.add_round_log((px, py, 0.01), (px, py, z_floor), 0.048, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=6)
            else:
                pb.add_box((px, py, 0.035), (0.13, 0.13, 0.07), "Mat_Arch_Timber", WARM_TIMBER)
                pb.add_box((px, py, 0.07 + (z_floor - 0.07) * 0.5), (0.092, 0.092, max(0.06, z_floor - 0.07)), "Mat_Arch_Timber", DARK_OAK)

    # Raised timber coop deck
    pb.add_box((cx, cy, z_floor + 0.028), (span_w + 0.10, depth + 0.10, 0.056), "Mat_Arch_Timber", DARK_OAK if tier >= 3 else WARM_TIMBER)

    wall_col = (
        HONEY_TIMBER if tier == 1
        else (COOP_OCHRE_WALL if tier == 2 else (COOP_RUSSET_WALL if tier in (3, 5) else COOP_CREAM_WALL))
    )
    wall_mat = "Mat_Arch_Plaster" if tier == 4 else "Mat_Arch_Timber"
    frame_col = LOG_BARK if tier == 1 else (BARN_TRIM_CREAM if tier in (3, 5) else DARK_OAK)
    wall_z0 = z_floor + 0.05
    wall_h = z_eave - wall_z0
    pb.add_box((cx, cy, wall_z0 + wall_h * 0.5), (span_w, depth, wall_h), wall_mat, wall_col)

    # Vertical timber bay framing posts
    for ix in range(n_post_x):
        px = x0 + ix * (span_w / max(1, n_post_x - 1))
        for py in (y0, y1):
            pb.add_box((px, py, wall_z0 + wall_h * 0.5), (0.068, 0.068, wall_h + 0.02), "Mat_Arch_Timber", frame_col)

    # True-scale `0.38u W x 0.54u H` Pop-Hole Chicken Doorways (`1` on T1-T2, `2` on T3-T5) + `0.38u` Cleated Ramps!
    door_w, door_h = 0.38, 0.54
    if tier <= 2:
        door_xs = [cx - 0.10]
    else:
        # Leave right-hand front bay room for human Rancher service door (`x1 - 0.42`)
        door_xs = [x0 + 0.44, cx - 0.04]

    for dx_pos in door_xs:
        # Recessed dark pop-hole interior shadow + stout timber jambs & arched lintel
        pb.add_box((dx_pos, y0 + 0.05, wall_z0 + door_h * 0.5), (door_w, 0.14, door_h), "Mat_Arch_Timber", "#1E1714")
        for sx in (-door_w * 0.5 - 0.028, door_w * 0.5 + 0.028):
            pb.add_box((dx_pos + sx, y0 - 0.022, wall_z0 + door_h * 0.5), (0.046, 0.048, door_h + 0.04), "Mat_Arch_Timber", frame_col)
        pb.add_box((dx_pos, y0 - 0.025, wall_z0 + door_h + 0.022), (door_w + 0.12, 0.054, 0.046), "Mat_Arch_Timber", frame_col)
        pb.add_box((dx_pos, y0 - 0.035, wall_z0 + 0.016), (door_w * 0.76, 0.10, 0.024), "Mat_Prop_Wheat", HAY_BALE_TONES[0])

        r_top = Vector((dx_pos, y0 - 0.04, z_floor + 0.045))
        r_bot = Vector((dx_pos + 0.10, y0 - 0.56, 0.020))
        pb.add_beam_between(tuple(r_top), tuple(r_bot), 0.38, 0.034, "Mat_Prop_Planks", LUMBER_PLANKS[1], bevel=0.0)
        r_yaw = math.degrees(math.atan2(r_bot.y - r_top.y, r_bot.x - r_top.x))
        for ci in range(5):
            cp = r_top.lerp(r_bot, (ci + 0.55) / 5.3)
            pb.add_box((cp.x, cp.y, cp.z + 0.020), (0.028, 0.35, 0.022), "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 0.0, r_yaw))

    # T3..T5 Human Walk-In Coop Service Door (`0.58u W x 1.24..1.30u H`, top `1.49u..1.57u >= 1.34u`!)
    if tier >= 3:
        sd_w = 0.58
        sd_h = min(wall_h - 0.05, 1.24 + (tier - 3) * 0.04)
        sd_x = x1 - 0.42
        sd_z_mid = wall_z0 + sd_h * 0.5
        pb.add_box((sd_x, y0 - 0.016, sd_z_mid), (sd_w + 0.08, 0.042, sd_h + 0.05), "Mat_Arch_Timber", frame_col)
        pb.add_box((sd_x, y0 - 0.026, sd_z_mid), (sd_w - 0.02, 0.032, sd_h - 0.02), "Mat_Arch_Timber", DARK_OAK if tier == 4 else HONEY_TIMBER)
        # Diagonal door Z-brace + wrought-iron strap hinges & latch + grounded wooden step block
        pb.add_beam_between((sd_x - sd_w * 0.40, y0 - 0.042, wall_z0 + 0.06), (sd_x + sd_w * 0.40, y0 - 0.042, wall_z0 + sd_h - 0.06), 0.036, 0.020, "Mat_Arch_Timber", frame_col, bevel=0.0)
        for hz in (wall_z0 + 0.22, wall_z0 + sd_h - 0.20):
            pb.add_box((sd_x + sd_w * 0.34, y0 - 0.046, hz), (0.14, 0.020, 0.028), "Mat_Prop_Iron", IRON_DARK)
        pb.add_box((sd_x - sd_w * 0.36, y0 - 0.048, wall_z0 + sd_h * 0.52), (0.046, 0.036, 0.065), "Mat_Prop_Iron", IRON_DARK)
        pb.add_box((sd_x, y0 - 0.18, 0.075), (sd_w + 0.06, 0.24, 0.13), "Mat_Arch_Timber", WARM_TIMBER)

    # Projecting Side Nesting-Box Collection Hatches (`+X` on all tiers, `-X` also on T4-T5)
    # With hinged slanted wooden hatch lid, iron strap hinges & prop stick revealing warm straw & eggs!
    nb_sides = [1.0] if tier <= 3 else [1.0, -1.0]
    for sgn in nb_sides:
        nb_d = min(depth * 0.72, 0.64)
        nb_w, nb_h = 0.32, 0.30
        nb_x = (x1 if sgn > 0 else x0) + sgn * (nb_w * 0.48)
        nb_z = z_floor + (0.14 if tier <= 2 else 0.48)
        pb.add_box((nb_x, cy, nb_z + nb_h * 0.5), (nb_w, nb_d, nb_h), wall_mat, wall_col)
        # Warm golden straw & cream eggs visible under the propped hinged collection hatch lid!
        pb.add_box((nb_x + sgn * 0.02, cy, nb_z + nb_h - 0.02), (nb_w * 0.82, nb_d * 0.86, 0.045), "Mat_Prop_Wheat", HAY_BALE_TONES[0])
        for dy_e in (-0.14, 0.02, 0.16):
            pb.add_smooth_ellipsoid((nb_x + sgn * 0.05, cy + dy_e, nb_z + nb_h + 0.015), (0.034, 0.028, 0.040), "Mat_Prop_Sack", "#F4EFE2", u_segs=6, v_segs=4)
        # Hinged wooden collection lid propped open (~26°) on `+X` so the side egg-hatch reads unmistakably!
        lid_tilt = -26.0 if sgn > 0 else 16.0
        lid_z = nb_z + nb_h + (0.095 if sgn > 0 else 0.042)
        pb.add_box(
            (nb_x + sgn * 0.01, cy, lid_z),
            (nb_w + 0.10, nb_d + 0.08, 0.036),
            "Mat_Arch_Roof",
            CEDAR_SHINGLE_ROOF[0],
            rot_deg=(0.0, lid_tilt, 0.0),
        )
        for hy_s in (-nb_d * 0.30, nb_d * 0.30):
            pb.add_box((nb_x - sgn * (nb_w * 0.36), cy + hy_s, nb_z + nb_h + 0.02), (0.10, 0.028, 0.024), "Mat_Prop_Iron", IRON_DARK)
        if sgn > 0:
            pb.add_beam_between((nb_x + nb_w * 0.42, cy - nb_d * 0.38, nb_z + nb_h), (nb_x + nb_w * 0.36, cy - nb_d * 0.38, lid_z + 0.04), 0.022, 0.022, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)

    # Warm Thatch / Honey-Cedar Shingle Roof (ZERO cold grey/slate stone!)
    g_faces = [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
    if tier == 1:
        pb.add_box((cx, cy, z_eave + 0.10), (span_w + 0.22, depth + 0.24, 0.056), "Mat_Arch_Roof", BARN_CEDAR_ROOF[0], rot_deg=(-13.0, 0.0, 0.0))
        for sx_b in (-0.36, 0.0, 0.36):
            pb.add_box((cx + sx_b, cy, z_eave + 0.135), (0.18, depth + 0.22, 0.028), "Mat_Prop_Wheat", THATCH_GOLDEN[1], rot_deg=(-13.0, 0.0, 0.0))
    elif tier == 2:
        for px_g in (x0 + 0.025, x1 - 0.025):
            verts = [
                (px_g - 0.025, y0, z_eave - 0.02), (px_g - 0.025, y1, z_eave - 0.02), (px_g - 0.025, cy, z_peak - 0.07),
                (px_g + 0.025, y0, z_eave - 0.02), (px_g + 0.025, y1, z_eave - 0.02), (px_g + 0.025, cy, z_peak - 0.07),
            ]
            pb.add_solid(verts, g_faces, wall_mat, wall_col)
        _add_mini_thatch_gable_roof(pb, x0, x1, y0, y1, z_eave=z_eave, z_peak_total=z_peak, overhang=0.11, timber_hex=WARM_TIMBER, n_courses=2)
    else:
        roof_pal = CEDAR_SHINGLE_ROOF if tier in (3, 4) else BARN_CEDAR_ROOF
        for px_g in (x0 + 0.025, x1 - 0.025):
            verts = [
                (px_g - 0.025, y0, z_eave - 0.02), (px_g - 0.025, y1, z_eave - 0.02), (px_g - 0.025, cy, z_peak - 0.02),
                (px_g + 0.025, y0, z_eave - 0.02), (px_g + 0.025, y1, z_eave - 0.02), (px_g + 0.025, cy, z_peak - 0.02),
            ]
            pb.add_solid(verts, g_faces, wall_mat, wall_col)
        pb.add_frustum((x1 + 0.008, cy, z_eave + (z_peak - z_eave) * 0.44), 0.060, 0.060, 0.024, 8, "Mat_Prop_Iron", "#201A17", rot_deg=(0.0, 90.0, 0.0))
        _add_gable_roof_clean(pb, x0, x1, y0, y1, z_eave, z_peak, shingle_palette=roof_pal, timber_hex=DARK_OAK, overhang=0.12, n_courses=3)

        if tier >= 4:
            # Cute timber rooftop ventilation cupola + T5 brass rooster weathervane!
            cup_h = 0.24 if tier == 4 else 0.28
            pb.add_box((cx, cy, z_peak + cup_h * 0.5), (0.36, 0.32, cup_h), "Mat_Arch_Timber", BARN_TRIM_CREAM)
            pb.add_frustum((cx, cy, z_peak + cup_h + 0.09), 0.28, 0.03, 0.18, 4, "Mat_Arch_Roof", CEDAR_SHINGLE_ROOF[0], phase_rad=math.pi / 4.0)
            if tier == 5:
                zt = z_peak + cup_h + 0.18
                pb.add_frustum((cx, cy, zt + 0.08), 0.016, 0.010, 0.16, 6, "Mat_Prop_Brass", GOLD_BRASS)
                pb.add_box((cx, cy, zt + 0.11), (0.18, 0.016, 0.016), "Mat_Prop_Brass", GOLD_BRASS)
                pb.add_smooth_ellipsoid((cx, cy - 0.02, zt + 0.18), (0.028, 0.056, 0.042), "Mat_Prop_Brass", GOLD_BRASS, u_segs=6, v_segs=4)


def _add_chicken_roost_ladder_and_feeder(
    pb: PartBuilder,
    *,
    tier: int,
    f_half: float,
) -> tuple[tuple[float, float, float], tuple[PartBuilder, PartBuilder, PartBuilder]]:
    """
    West (`-X`) outdoor wooden A-Frame poultry roosting ladder + pale-sand dust-bath hollow +
    wooden V-trough Poultry Grain Feeder (`Trough_Feed_1..3`) & round terracotta/tin Bell Waterer!
    """
    # 1. Pale-sand circular chicken dust-bath hollow cleanly above RoadRibbon_Dirt (`DIRT_BASE_Y = 0.0145`)
    _add_organic_worn_dirt_patch(
        pb, -0.18 * f_half, 0.05 * f_half, 0.34, 0.27, yaw_deg=14.0, seed=6125 + tier,
        center_hex=DUST_SAND_CENTER, edge_hex=DUST_SAND_EDGE, z_top=0.022, z_outer=0.011,
        edge_blend_hex=None,
    )

    # 2. Outdoor Wooden A-Frame Roosting Perch Ladder in NW-West (`x = -f_half + 0.58, y = f_half - 0.72`)
    lx, ly = -f_half + 0.58, f_half - 0.72
    lw = 0.54 if tier <= 2 else 0.74
    lh = 0.46 if tier <= 2 else 0.58
    for sx in (-lw * 0.5, lw * 0.5):
        pb.add_beam_between((lx + sx, ly - 0.26, 0.02), (lx + sx, ly, lh), 0.038, 0.038, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((lx + sx, ly + 0.26, 0.02), (lx + sx, ly, lh), 0.038, 0.038, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    for frac in (0.38, 0.72):
        rz = lh * frac
        dy_r = 0.26 * (1.0 - frac)
        for sgn_y in (-1.0, 1.0):
            pb.add_frustum((lx, ly + sgn_y * dy_r, rz), 0.020, 0.020, lw + 0.10, 6, "Mat_Prop_Planks", LUMBER_PLANKS[0], rot_deg=(0.0, 90.0, 0.0))

    # 3. Wooden Poultry Grain Feeder (`Trough_Feed_1..3`) + Round Terracotta/Tin Bell Waterer along West (`-X`)
    fx, fy = -f_half + 0.46, -0.22
    fl = 0.68 if tier <= 2 else 0.86
    for dy in (-fl * 0.45, fl * 0.45):
        pb.add_box((fx, fy + dy, 0.11), (0.28, 0.048, 0.22), "Mat_Arch_Timber", DARK_OAK if tier >= 2 else LOG_BARK)
    pb.add_box((fx, fy, 0.075), (0.22, fl, 0.09), "Mat_Arch_Timber", HONEY_TIMBER if tier >= 2 else LOG_BARK, bevel=0.008)
    for sx, tilt in ((-0.09, -18.0), (0.09, 18.0)):
        pb.add_box((fx + sx, fy, 0.145), (0.036, fl, 0.10), "Mat_Arch_Timber", HONEY_TIMBER, rot_deg=(0.0, tilt, 0.0))
    if tier >= 3:
        for dy in (-fl * 0.45, fl * 0.45):
            pb.add_box((fx, fy + dy, 0.25), (0.040, 0.040, 0.10), "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((fx, fy, 0.275), 0.022, 0.022, fl * 0.90, 6, "Mat_Prop_Planks", LUMBER_PLANKS[2], rot_deg=(90.0, 0.0, 0.0))

    z_feed = 0.125
    tf1, tf2, tf3 = PartBuilder(seed=6161 + tier), PartBuilder(seed=6171 + tier), PartBuilder(seed=6181 + tier)
    tf1.add_box((0.0, -fl * 0.22, 0.018), (0.13, fl * 0.36, 0.036), "Mat_Prop_Crop", GRAIN_FEED_GOLD[0], bevel=0.010)
    tf2.add_box((0.0, fl * 0.20, 0.022), (0.135, fl * 0.38, 0.042), "Mat_Prop_Crop", GRAIN_FEED_GOLD[1], bevel=0.010)
    for dy_m in (-fl * 0.24, 0.0, fl * 0.24):
        tf3.add_smooth_ellipsoid((0.0, dy_m, 0.052), (0.072, fl * 0.16, 0.034), "Mat_Prop_Crop", GRAIN_FEED_GOLD[2], u_segs=6, v_segs=4, wobble=0.05)

    # Round Inverted-Crock Poultry Waterer just south of feeder (`(-f_half + 0.48, -0.22 - fl*0.5 - 0.34)`)
    wx, wy = -f_half + 0.50, max(-f_half + 0.46, fy - fl * 0.5 - 0.32)
    pb.add_frustum((wx, wy, 0.035), 0.18, 0.17, 0.07, 10, "Mat_Arch_Timber", DARK_OAK)
    pb.add_frustum((wx, wy, 0.088), 0.175, 0.19, 0.046, 10, "Mat_Prop_Iron", CHURN_TIN_SHADE)
    pb.add_frustum((wx, wy, 0.105), 0.17, 0.17, 0.015, 10, "Mat_Prop_Water", WATER_BLUE)
    jar_col = CHURN_TIN_STEEL if tier >= 4 else "#D47E48"
    jar_mat = "Mat_Prop_Iron" if tier >= 4 else "Mat_Prop_Stone"
    pb.add_frustum((wx, wy, 0.195), 0.11, 0.088, 0.18, 10, jar_mat, jar_col)
    pb.add_smooth_ellipsoid((wx, wy, 0.29), (0.088, 0.088, 0.042), jar_mat, GOLD_BRASS if tier == 5 else jar_col, u_segs=8, v_segs=4)

    return ((fx, fy, z_feed), (tf1, tf2, tf3))


def _build_chicken_coop_tier(out_dir: str, tier: int) -> AssetExportRecord:
    clear_scene()
    fp_tiles, half_g, f_half, n_spans = TIER_PEN_SPECS[tier]
    pb = PartBuilder(seed=6100 + tier)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_edge_to_edge_chicken_dirt_with_grass_patches(pb, half=half_g, f_half=f_half, seed=6110 + tier)
    _, gx1 = _add_unbroken_rectangular_wood_fence(pb, tier=tier, f_half=f_half, n_spans=n_spans, style="poultry", gate_center_x=-0.35)
    _add_horizontal_raised_hen_house(pb, tier=tier, f_half=f_half)
    trough_loc, trough_pbs = _add_chicken_roost_ladder_and_feeder(pb, tier=tier, f_half=f_half)
    _add_pen_torches_or_lamps(pb, em, sockets, tier=tier, f_half=f_half, gate_x1=gx1)

    pcx, pcy, pz0 = _add_interior_south_corner_wood_pallet(pb, tier=tier, f_half=f_half, on_grass=False, seed=6190 + tier)
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=6200 + tier * 7)
    _add_egg_basket(stocks[0], pcx - 0.17, pcy - 0.14, pz0, scale=1.00)
    _add_egg_basket(stocks[1], pcx + 0.17, pcy - 0.14, pz0, scale=0.98)
    tc1 = _add_woodcraft_crate(stocks[2], pcx - 0.15, pcy + 0.14, pz0, size=0.26, yaw_deg=4.0)
    tc2 = _add_woodcraft_crate(stocks[3], pcx + 0.17, pcy + 0.14, pz0, size=0.25, yaw_deg=-6.0)
    _add_egg_basket(stocks[3], pcx - 0.15, pcy + 0.14, tc1, scale=0.88)
    if tier >= 4:
        _add_egg_basket(stocks[3], pcx + 0.17, pcy + 0.14, tc2, scale=0.84)

    clamp_pb_footprint(pb, half_g + 0.01, half_g + 0.01)
    _strip_buried_pasture_faces(pb)
    pb.to_object(f"ChickenCoop_T{tier}_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    em.to_object(f"chicken_coop_t{tier}_Emissive")
    finalize_stock_builders(stocks, "Stock_Primary")
    for k, tf_pb in enumerate(trough_pbs, start=1):
        tf_pb.to_object(f"Trough_Feed_{k}", location=trough_loc, smooth_angle_deg=32.0, bake_ground_ao=False)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"chicken_coop_t{tier}", "building", footprint=(fp_tiles, fp_tiles))


# ===========================================================================
# 3. FAMILY 2: SHEEP PASTURE (`sheep_pasture_t1..t5.glb`, `4x4 -> 5x5 -> 6x6`)
#    - Pure open emerald meadow grass (ZERO dirt baseplate, ZERO tree, ZERO stone walls!)
#    - Airy wooden Shepherd's Hay-Ring -> Thatched/Cedar Open Hay-Manger + Wooden Shearing Stand
#    - East hollowed-log / plank drinking trough + pink mineral salt-lick post
# ===========================================================================


def _add_shepherd_hay_manger_and_shearing_stand(
    pb: PartBuilder,
    *,
    tier: int,
    f_half: float,
) -> tuple[tuple[float, float, float], tuple[PartBuilder, PartBuilder, PartBuilder]]:
    """
    NW Sheep Shelter & Hay-Manger (`T1..T5`):
      - `T1`: Rustic L-shaped woven-hazel wattle & bark-post windbreak hurdle shelter (`max_y ~ 1.32u`)
        beside the circular 8-post Shepherd's Hay-Ring (`Trough_Feed_1..3`).
      - `T2..T5`: Deepened (`1.16u..1.35u`) & raised (`front eave = 1.48u..1.62u >= 1.46u-1.60u`)
        NW Sheep-Fold Lean-To w/ slatted windbreak rear/west walls, dry straw bedding, and covered
        slatted V-rack hay manger (`Trough_Feed_1..3`), plus `T3..T5` wooden Shearing Deck & Crook!
    """
    tf1, tf2, tf3 = PartBuilder(seed=6261 + tier), PartBuilder(seed=6271 + tier), PartBuilder(seed=6281 + tier)

    if tier == 1:
        # 1. Rustic L-shaped wattle/timber windbreak hurdle shelter in NW corner (`[-1.58, -0.32] x [+0.98, +1.58]`)
        wx0, wx1, wy0, wy1 = -f_half + 0.17, -f_half + 1.42, f_half - 0.78, f_half - 0.17
        _add_organic_worn_dirt_patch(pb, 0.5 * (wx0 + wx1), 0.5 * (wy0 + wy1) - 0.08, 0.62, 0.44, yaw_deg=-4.0, seed=6208)
        # Dry golden straw nest tucked into the windbreak corner
        pb.add_box((wx0 + 0.46, wy1 - 0.24, 0.045), (0.76, 0.36, 0.055), "Mat_Prop_Wheat", HAY_BALE_TONES[1])
        # Bark hurdle posts along North (`wy1`) & West (`wx0`) + woven hazel wattle rails + slanted rain brow (`z = 1.16..1.32u`)
        for px in (wx0, wx0 + 0.42, wx0 + 0.84, wx1):
            pb.add_round_log((px, wy1, 0.0), (px, wy1, 1.14), 0.042, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=6)
        for py in (wy0, wy0 + 0.30, wy1):
            pb.add_round_log((wx0, py, 0.0), (wx0, py, 1.12), 0.042, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=6)
        for zi, rz in enumerate((0.18, 0.34, 0.50, 0.66, 0.82, 0.98)):
            w_col = HONEY_TIMBER if (zi % 2 == 0) else WARM_TIMBER
            pb.add_box((0.5 * (wx0 + wx1), wy1 + (0.014 if zi % 2 == 0 else -0.014), rz), (wx1 - wx0, 0.036, 0.10), "Mat_Arch_Timber", w_col)
            pb.add_box((wx0 + (0.014 if zi % 2 == 0 else -0.014), 0.5 * (wy0 + wy1), rz), (0.036, wy1 - wy0, 0.10), "Mat_Arch_Timber", w_col)
        # Slanted rustic thatch/timber rain brow overhanging South (`-Y`) from `wy1` (`max_y ~ 1.32u`)
        pb.add_box((0.5 * (wx0 + wx1), wy1 - 0.22, 1.21), (wx1 - wx0 + 0.14, 0.58, 0.052), "Mat_Arch_Roof", THATCH_GOLDEN[0], rot_deg=(16.0, 0.0, 0.0))
        pb.add_box((0.5 * (wx0 + wx1), wy1 + 0.02, 1.29), (wx1 - wx0 + 0.16, 0.08, 0.06), "Mat_Arch_Timber", DARK_OAK)

        # 2. Circular 8-post slatted wooden Sheep Hay-Ring (`r = 0.36u`) just South-East of the hurdle
        fcx, fcy = -f_half + 0.92, f_half - 1.16
        _add_organic_worn_dirt_patch(pb, fcx, fcy, 0.48, 0.44, yaw_deg=-5.0, seed=6211)
        r_ring = 0.36
        for i in range(8):
            a0 = i * (math.tau / 8.0)
            a1 = (i + 1) * (math.tau / 8.0)
            x0, y0 = fcx + math.cos(a0) * r_ring, fcy + math.sin(a0) * r_ring
            x1, y1 = fcx + math.cos(a1) * r_ring, fcy + math.sin(a1) * r_ring
            pb.add_round_log((x0, y0, 0.0), (x0, y0, 0.46), 0.035, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=6)
            for rz in (0.14, 0.38):
                pb.add_beam_between((x0, y0, rz), (x1, y1, rz), 0.032, 0.032, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0)
        z_feed = 0.04
        add_universal_wheat_bale(tf1, -0.05, -0.05, 0.0, length=0.36, width=0.20, height=0.15, yaw_deg=10.0, color_idx=0)
        add_universal_wheat_bale(tf2, 0.05, 0.07, 0.0, length=0.36, width=0.20, height=0.16, yaw_deg=-14.0, color_idx=1)
        tf3.add_smooth_ellipsoid((0.0, 0.0, 0.22), (0.24, 0.24, 0.10), "Mat_Prop_Wheat", HAY_BALE_TONES[2], u_segs=7, v_segs=4, wobble=0.06)
        return ((fcx, fcy, z_feed), (tf1, tf2, tf3))

    # T2..T5 Deepened (`1.16u..1.35u`) & Raised (`front eave = 1.48u..1.62u`) NW Sheep-Fold Lean-To!
    mw = {2: 1.32, 3: 1.62, 4: 1.92, 5: 2.22}[tier]
    md = {2: 1.16, 3: 1.24, 4: 1.30, 5: 1.35}[tier]
    x0 = -f_half + 0.18
    x1 = x0 + mw
    y1 = f_half - 0.18
    y0 = y1 - md
    scx, scy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    z_front_eave = {2: 1.48, 3: 1.53, 4: 1.58, 5: 1.62}[tier]
    z_rear_ridge = {2: 1.76, 3: 1.94, 4: 2.14, 5: 2.34}[tier]

    _add_organic_worn_dirt_patch(pb, scx, scy - 0.06, mw * 0.56, md * 0.56, yaw_deg=-3.0, seed=6210 + tier)
    # Dry golden straw bedding inside the West half of the sheep-fold (`0.84u` sheep fit completely under shelter!)
    pb.add_box((x0 + mw * 0.28, scy + 0.08, 0.044), (mw * 0.46, md * 0.72, 0.056), "Mat_Prop_Wheat", HAY_BALE_TONES[1])

    x_posts = (x0, scx, x1) if tier >= 4 else (x0, x1)
    for px in x_posts:
        # Front posts (`y0`) at `z_front_eave`, rear posts (`y1`) supporting mono-pitch/lean-to ridge
        for py, pz in ((y0, z_front_eave), (y1, z_rear_ridge - 0.06)):
            pb.add_box((px, py, 0.035), (0.135, 0.135, 0.07), "Mat_Arch_Timber", WARM_TIMBER)
            pb.add_box((px, py, 0.07 + (pz - 0.07) * 0.5), (0.092, 0.092, pz - 0.07), "Mat_Arch_Timber", DARK_OAK)
        pb.add_beam_between((px, y0 - 0.06, z_front_eave), (px, y1 + 0.06, z_rear_ridge - 0.03), 0.068, 0.072, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)

    # Open South front header beam at `z_front_eave >= 1.48u..1.62u` + knee braces
    pb.add_box((scx, y0, z_front_eave - 0.035), (mw + 0.12, 0.076, 0.076), "Mat_Arch_Timber", BARN_TRIM_CREAM if tier >= 4 else DARK_OAK)
    pb.add_box((scx, y1, z_rear_ridge - 0.06), (mw + 0.12, 0.076, 0.076), "Mat_Arch_Timber", DARK_OAK)
    for sgn, px in ((1.0, x0), (-1.0, x1)):
        pb.add_beam_between((px, y0, z_front_eave - 0.26), (px + sgn * 0.24, y0, z_front_eave - 0.04), 0.044, 0.044, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)

    # Cozy slatted timber windbreak walls along North rear (`y1`) & West flank (`x0`)
    wb_col = HONEY_TIMBER if tier <= 3 else BARN_TIMBER_RUSSET[0]
    for rz in (0.24, 0.52, 0.80, 1.08, 1.34):
        pb.add_box((scx, y1 - 0.03, rz), (mw - 0.04, 0.044, 0.18), "Mat_Arch_Timber", wb_col)
        pb.add_box((x0 + 0.03, scy, rz), (0.044, md - 0.04, 0.18), "Mat_Arch_Timber", wb_col)

    # Layered lean-to roof sloping forward from `z_rear_ridge` (`y1 + 0.08`) down to `z_front_eave` (`y0 - 0.10`)
    box_faces = ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))
    roof_pal = THATCH_GOLDEN if tier <= 3 else (CEDAR_SHINGLE_ROOF if tier == 4 else BARN_CEDAR_ROOF)
    xl, xr = x0 - 0.10, x1 + 0.10
    yr_hi, yf_lo = y1 + 0.08, y0 - 0.10
    n_c = 4
    for ci in range(n_c):
        t0 = ci / n_c
        t1 = min(1.0, (ci + 1.06) / n_c)
        ya = yr_hi + (yf_lo - yr_hi) * t0
        yb = yr_hi + (yf_lo - yr_hi) * t1
        za = z_rear_ridge - 0.02 + (z_front_eave - (z_rear_ridge - 0.02)) * t0
        zb = z_rear_ridge - 0.02 + (z_front_eave - (z_rear_ridge - 0.02)) * t1
        th = 0.055
        verts = (
            (xl, ya, za), (xr, ya, za), (xr, yb, zb), (xl, yb, zb),
            (xl, ya, za + th), (xr, ya, za + th), (xr, yb, zb + th), (xl, yb, zb + th),
        )
        pb.add_solid(verts, box_faces, "Mat_Arch_Roof", roof_pal[ci % len(roof_pal)], jitter=0.008)

    if tier == 5:
        # Brass roof-ridge finial & hanging brass sheep-bell (`max_y ~ 2.46u`)
        pb.add_frustum((scx, y1, z_rear_ridge + 0.09), 0.042, 0.012, 0.14, 6, "Mat_Prop_Brass", GOLD_BRASS)
        pb.add_frustum((x1, y0, z_front_eave - 0.13), 0.048, 0.030, 0.085, 6, "Mat_Prop_Brass", GOLD_BRASS)

    # Slatted V-rack wooden hay manger sheltered inside the East-front bay of the sheep-fold (`Trough_Feed_1..3`)
    fcx = x1 - mw * 0.30
    fcy = y0 + 0.30
    cw = min(0.96, mw * 0.48)
    pb.add_box((fcx, fcy, 0.11), (cw, 0.32, 0.16), "Mat_Arch_Timber", HONEY_TIMBER)
    for sy, tilt in ((-0.14, 18.0), (0.14, -18.0)):
        pb.add_box((fcx, fcy + sy, 0.42), (cw + 0.04, 0.038, 0.042), "Mat_Arch_Timber", DARK_OAK)
        n_slats = 5 if tier <= 3 else 6
        for si in range(n_slats):
            sx = fcx - cw * 0.42 + si * (cw * 0.84 / max(1, n_slats - 1))
            pb.add_box((sx, fcy + sy * 0.78, 0.28), (0.026, 0.026, 0.24), "Mat_Arch_Timber", FENCE_RAIL_HIGH_HEX, rot_deg=(tilt, 0.0, 0.0))

    z_feed = 0.20
    tf1.add_box((0.0, 0.0, 0.04), (cw * 0.76, 0.20, 0.08), "Mat_Prop_Wheat", HAY_BALE_TONES[1])
    add_universal_wheat_bale(tf2, -cw * 0.16, 0.0, 0.07, length=cw * 0.40, width=0.20, height=0.14, yaw_deg=3.0, color_idx=0)
    add_universal_wheat_bale(tf2, cw * 0.18, 0.0, 0.07, length=cw * 0.38, width=0.20, height=0.14, yaw_deg=-4.0, color_idx=1)
    tf3.add_smooth_ellipsoid((0.0, 0.0, 0.22), (cw * 0.40, 0.14, 0.068), "Mat_Prop_Wheat", HAY_BALE_TONES[2], u_segs=7, v_segs=4, wobble=0.05)

    # T3..T5 Rustic Wooden Shearing Stand & curved wooden Shepherd's Crook just East of the sheep-fold!
    if tier >= 3:
        sx_d = x1 + 0.48
        sy_d = y1 - 0.46
        _add_organic_worn_dirt_patch(pb, sx_d, sy_d, 0.42, 0.35, yaw_deg=3.0, seed=6225 + tier)
        for dy_p in (-0.21, -0.07, 0.07, 0.21):
            pb.add_box((sx_d, sy_d + dy_p, 0.036), (0.64, 0.12, 0.028), "Mat_Prop_Planks", LUMBER_PLANKS[1])
        pb.add_box((sx_d - 0.15, sy_d + 0.05, 0.12), (0.20, 0.16, 0.15), "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((sx_d + 0.15, sy_d - 0.05, 0.10), 0.10, 0.13, 0.15, 8, "Mat_Prop_Rope", "#C49252")
        pb.add_smooth_ellipsoid((sx_d + 0.15, sy_d - 0.05, 0.18), (0.10, 0.10, 0.055), "Mat_Prop_Wool", "#F4EFE4", u_segs=6, v_segs=4)
        cx_k, cy_k = sx_d + 0.26, sy_d + 0.20
        pb.add_segmented_limb(
            (
                (cx_k, cy_k, 0.04),
                (cx_k, cy_k, 0.96),
                (cx_k + 0.05, cy_k, 1.08),
                (cx_k + 0.13, cy_k, 1.07),
                (cx_k + 0.15, cy_k, 0.98),
            ),
            (0.022, 0.021, 0.019, 0.017, 0.014),
            sides=6,
            mat_name="Mat_Arch_Timber",
            ring_colors=(HONEY_TIMBER, HONEY_TIMBER),
        )

    return ((fcx, fcy, z_feed), (tf1, tf2, tf3))


def _add_sheep_wooden_water_trough_and_salt(pb: PartBuilder, *, tier: int, f_half: float) -> None:
    """East-side hollowed-log / hewn-cedar Sheep Water Trough + pink mineral Salt-Lick block on wooden post."""
    tx, ty = f_half - 0.44, 0.32 * f_half
    tl = 0.74 if tier <= 2 else 0.92
    _add_organic_worn_dirt_patch(pb, tx, ty, 0.36, tl * 0.62, yaw_deg=2.0, seed=6240 + tier)
    for sy in (-tl * 0.34, tl * 0.34):
        pb.add_round_log((tx - 0.18, ty + sy, 0.042), (tx + 0.18, ty + sy, 0.042), 0.044, "Mat_Prop_Log", DARK_OAK, LOG_CUT_END, sides=6)
    w_col = LOG_BARK if tier == 1 else HONEY_TIMBER
    pb.add_box((tx, ty, 0.13), (0.34, tl, 0.14), "Mat_Arch_Timber", w_col, bevel=0.012)
    for sx in (-0.14, 0.14):
        pb.add_box((tx + sx, ty, 0.225), (0.054, tl, 0.09), "Mat_Arch_Timber", w_col, bevel=0.008)
    for sy in (-tl * 0.46, tl * 0.46):
        pb.add_box((tx, ty + sy, 0.225), (0.26, 0.054, 0.09), "Mat_Arch_Timber", WARM_TIMBER, bevel=0.008)
    pb.add_box((tx, ty, 0.24), (0.24, tl * 0.84, 0.030), "Mat_Prop_Water", WATER_BLUE)

    # Cute rosy mineral salt-lick block mounted on a short wooden stake (`T2..T5`)
    if tier >= 2:
        sx_s, sy_s = tx - 0.02, ty + tl * 0.5 + 0.34
        pb.add_box((sx_s, sy_s, 0.11), (0.075, 0.075, 0.22), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((sx_s, sy_s, 0.22), (0.15, 0.15, 0.028), "Mat_Arch_Timber", HONEY_TIMBER)
        pb.add_box((sx_s, sy_s, 0.285), (0.11, 0.11, 0.105), "Mat_Prop_Stone", "#E8CFC4", rot_deg=(0.0, 0.0, 14.0), bevel=0.012)


def _build_sheep_pasture_tier(out_dir: str, tier: int) -> AssetExportRecord:
    clear_scene()
    fp_tiles, half_g, f_half, n_spans = TIER_PEN_SPECS[tier]
    pb = PartBuilder(seed=6200 + tier)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_organic_worn_dirt_patch(pb, -0.35, -f_half + 0.08, 0.52, 0.24, yaw_deg=0.0, seed=6205 + tier, center_hex=DIRT_CENTER_A)
    _, gx1 = _add_unbroken_rectangular_wood_fence(pb, tier=tier, f_half=f_half, n_spans=n_spans, style="canonical", gate_center_x=-0.35)
    trough_loc, trough_pbs = _add_shepherd_hay_manger_and_shearing_stand(pb, tier=tier, f_half=f_half)
    _add_sheep_wooden_water_trough_and_salt(pb, tier=tier, f_half=f_half)
    _add_pen_torches_or_lamps(pb, em, sockets, tier=tier, f_half=f_half, gate_x1=gx1)

    pcx, pcy, pz0 = _add_interior_south_corner_wood_pallet(pb, tier=tier, f_half=f_half, on_grass=True, seed=6290 + tier)
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=6295 + tier * 7)
    add_universal_wool_bundle(stocks[0], pcx - 0.16, pcy - 0.14, pz0, yaw_deg=4.0, scale=0.82, detailed=False)
    add_universal_wool_bundle(stocks[0], pcx + 0.19, pcy - 0.14, pz0, yaw_deg=-5.0, scale=0.82, detailed=False)
    add_universal_wool_bundle(stocks[1], pcx - 0.16, pcy + 0.13, pz0, yaw_deg=-3.5, scale=0.82, detailed=False)
    add_universal_wool_bundle(stocks[1], pcx + 0.19, pcy + 0.13, pz0, yaw_deg=5.0, scale=0.82, detailed=False)
    add_universal_wool_bundle(stocks[2], pcx - 0.11, pcy - 0.01, pz0 + 0.20, yaw_deg=88.0, scale=0.80, detailed=False)
    if tier >= 3:
        add_universal_wool_bundle(stocks[2], pcx + 0.16, pcy - 0.01, pz0 + 0.20, yaw_deg=-87.0, scale=0.80, detailed=False)
        add_universal_wool_bundle(stocks[3], pcx + 0.02, pcy - 0.01, pz0 + 0.39, yaw_deg=3.0, scale=0.78, detailed=False)
    else:
        add_universal_wool_bundle(stocks[3], pcx + 0.16, pcy - 0.01, pz0 + 0.20, yaw_deg=-87.0, scale=0.80, detailed=False)

    clamp_pb_footprint(pb, half_g + 0.01, half_g + 0.01)
    _strip_buried_pasture_faces(pb)
    pb.to_object(f"SheepPasture_T{tier}_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    em.to_object(f"sheep_pasture_t{tier}_Emissive")
    finalize_stock_builders(stocks, "Stock_Primary")
    for k, tf_pb in enumerate(trough_pbs, start=1):
        tf_pb.to_object(f"Trough_Feed_{k}", location=trough_loc, smooth_angle_deg=32.0, bake_ground_ao=False)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"sheep_pasture_t{tier}", "building", footprint=(fp_tiles, fp_tiles))


# ===========================================================================
# 4. FAMILY 3: COW PASTURE (`cow_pasture_t1..t5.glb`, `4x4 -> 5x5 -> 6x6`)
#    - Open emerald meadow grass (ZERO tree, ZERO stone walls!)
#    - West-flank (`-X`) Russet-and-Cream Timber Gambrel Open Dairy Milking Byre facing East (`+X`)
#    - North (`+Y`) Heavy Timber Cattle Fodder Bunk (`Trough_Feed_1..3`) + Round Iron-Hooped Wooden Stock-Tank
# ===========================================================================


def _add_west_flank_dairy_milking_byre(pb: PartBuilder, *, tier: int, f_half: float) -> None:
    """
    True-Scale West-Flank (`-X`) Open-Front Dairy Milking Byre facing East (`+X`) into the meadow:
      - Deepened `depth_x = 1.36u..1.56u` and raised open-front East eave `z_eave = 1.58u..1.72u`
        (`ridge 1.84u -> 2.86u+`) so both `1.14u`-long, `1.05u`-tall adult cows AND `1.45u` Ranchers
        fit comfortably inside the milking stalls!
      - Real `0.62u W x 0.76u H` hay-loft gable hatch strictly above `z = 1.73u` on `T3..T5` gambrel roofs!
    """
    span_y = {1: 1.34, 2: 1.50, 3: 2.02, 4: 2.52, 5: 2.74}[tier]
    depth_x = {1: 1.36, 2: 1.42, 3: 1.48, 4: 1.52, 5: 1.56}[tier]
    x0 = -f_half + 0.16
    x1 = x0 + depth_x
    cy = -0.16 if tier <= 2 else (-0.10 if tier == 3 else -0.08)
    y0, y1 = cy - span_y * 0.5, cy + span_y * 0.5
    cx = 0.5 * (x0 + x1)

    z_eave = {1: 1.58, 2: 1.62, 3: 1.65, 4: 1.68, 5: 1.72}[tier]
    z_peak = {1: 1.82, 2: 2.04, 3: 2.54, 4: 2.68, 5: 2.78}[tier]

    # Warm earth/plank milking apron under & just East (`+X`) of the milking stalls
    _add_organic_worn_dirt_patch(pb, cx + 0.10, cy, depth_x * 0.62, span_y * 0.55, yaw_deg=2.0, seed=6310 + tier)
    if tier >= 2:
        n_planks = max(4, int(round(span_y / 0.28)))
        for pi in range(n_planks):
            py_p = y0 + 0.14 + pi * ((span_y - 0.28) / max(1, n_planks - 1))
            pb.add_box((cx + 0.03, py_p, 0.022), (depth_x + 0.14, 0.20, 0.024), "Mat_Prop_Planks", LUMBER_PLANKS[pi % 2])

    # Corner & mid bay heavy timber posts (East `+X` front completely open at `z_eave >= 1.58u..1.72u`!)
    post_col = LOG_BARK if tier == 1 else (WARM_TIMBER if tier == 2 else DARK_OAK)
    n_bays = 1 if tier <= 2 else 2
    y_posts = [y0 + i * (span_y / n_bays) for i in range(n_bays + 1)]
    for py in y_posts:
        for px, pz_top in ((x0, z_peak - 0.04 if tier <= 2 else z_eave), (x1, z_eave)):
            if tier == 1:
                pb.add_round_log((px, py, 0.0), (px, py, pz_top), 0.056, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=6)
            else:
                pb.add_box((px, py, 0.035), (0.145, 0.145, 0.07), "Mat_Arch_Timber", WARM_TIMBER)
                pb.add_box((px, py, 0.07 + (pz_top - 0.07) * 0.5), (0.105, 0.105, pz_top - 0.07), "Mat_Arch_Timber", post_col)

    # Open East front header beam + high knee braces (`z >= 1.42u`)
    pb.add_box((x1, cy, z_eave - 0.04), (0.088, span_y + 0.10, 0.088), "Mat_Arch_Timber", BARN_TRIM_CREAM if tier >= 3 else DARK_OAK)
    for py in y_posts[:-1]:
        pb.add_beam_between((x1, py + 0.06, z_eave - 0.22), (x1, py + 0.26, z_eave - 0.04), 0.044, 0.044, "Mat_Arch_Timber", BARN_TRIM_CREAM if tier >= 3 else HONEY_TIMBER, bevel=0.0)

    # West (`x0`) & North (`y1`) warm russet/honey barn timber back-wall
    wb_col = HONEY_TIMBER if tier <= 2 else (BARN_TIMBER_RUSSET[0] if tier in (3, 4) else BARN_ESTATE_CHESTNUT[0])
    w_wall_h = (z_peak - 0.08) if tier <= 2 else (z_eave - 0.04)
    pb.add_box((x0 + 0.032, cy, w_wall_h * 0.5 + 0.02), (0.058, span_y, w_wall_h), "Mat_Arch_Timber", wb_col)
    pb.add_box((cx, y1 - 0.032, (z_eave - 0.18) * 0.5 + 0.02), (depth_x, 0.054, z_eave - 0.18), "Mat_Arch_Timber", wb_col)

    # Wooden dairy head-stanchion manger bar along West wall, stall divider (T3+), 3-legged Milking Stools, Tin Pails & Cowbells
    pb.add_box((x0 + 0.24, cy, 0.44), (0.30, span_y - 0.14, 0.24), "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((x0 + 0.24, cy, 0.56), (0.22, span_y - 0.20, 0.06), "Mat_Prop_Wheat", HAY_BALE_TONES[1])
    if n_bays == 2:
        pb.add_box((cx - 0.08, cy, 0.46), (depth_x * 0.72, 0.052, 0.68), "Mat_Arch_Timber", DARK_OAK)

    for bi in range(n_bays):
        by_c = y0 + (bi + 0.5) * (span_y / n_bays)
        sx_m, sy_m = x1 - 0.22, by_c - 0.24
        pb.add_frustum((sx_m, sy_m, 0.20), 0.11, 0.11, 0.036, 8, "Mat_Prop_Planks", LUMBER_PLANKS[0])
        for li in range(3):
            ang = li * (math.tau / 3.0) + 0.4
            pb.add_beam_between(
                (sx_m + math.cos(ang) * 0.05, sy_m + math.sin(ang) * 0.05, 0.19),
                (sx_m + math.cos(ang) * 0.095, sy_m + math.sin(ang) * 0.095, 0.02),
                0.025, 0.025, "Mat_Arch_Timber", DARK_OAK, bevel=0.0,
            )
        pb.add_frustum((sx_m + 0.05, by_c + 0.18, 0.11), 0.076, 0.096, 0.19, 8, "Mat_Prop_Iron", CHURN_TIN_STEEL)
        pb.add_frustum((sx_m + 0.05, by_c + 0.18, 0.198), 0.084, 0.084, 0.012, 8, "Mat_Prop_Sack", "#F4EFE4")
        if tier >= 3:
            pb.add_frustum((x1, y_posts[bi] + 0.14, z_eave - 0.14), 0.050, 0.032, 0.085, 6, "Mat_Prop_Brass", GOLD_BRASS)

    # Roof (`T1-T2` mono-pitch sloping East from `z_peak` down to `z_eave >= 1.58..1.62u`; `T3-T5` true-scale Gambrel Dairy Barn!)
    d_faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    if tier <= 2:
        ya, yb = y0 - 0.12, y1 + 0.12
        xa, xb = x0 - 0.10, x1 + 0.12
        za, zb = z_peak - 0.04, z_eave
        th = 0.056
        r_mat = "Mat_Arch_Timber" if tier == 1 else "Mat_Arch_Roof"
        r_col = WARM_TIMBER if tier == 1 else THATCH_GOLDEN[0]
        verts = [
            (xa, ya, za), (xb, ya, zb), (xb, yb, zb), (xa, yb, za),
            (xa, ya, za + th), (xb, ya, zb + th), (xb, yb, zb + th), (xa, yb, za + th),
        ]
        pb.add_solid(verts, d_faces, r_mat, r_col, jitter=0.008)
    else:
        roof_pal = CEDAR_SHINGLE_ROOF if tier <= 4 else BARN_CEDAR_ROOF
        ovh = 0.11
        z_knuckle = z_eave + (z_peak - z_eave) * 0.62
        x_kn_l = x0 - ovh + (depth_x * 0.20)
        x_kn_r = x1 + ovh - (depth_x * 0.20)

        def _quad_slab(xa: float, za: float, xb: float, zb: float, col: str) -> None:
            ya, yb = y0 - ovh, y1 + ovh
            th = 0.056
            verts = [
                (xa, ya, za), (xb, ya, zb), (xb, yb, zb), (xa, yb, za),
                (xa, ya, za + th), (xb, ya, zb + th), (xb, yb, zb + th), (xa, yb, za + th),
            ]
            pb.add_solid(verts, d_faces, "Mat_Arch_Roof", col, jitter=0.008)

        _quad_slab(x0 - ovh, z_eave, x_kn_l, z_knuckle, roof_pal[0])
        _quad_slab(x_kn_l, z_knuckle, cx, z_peak, roof_pal[1])
        _quad_slab(x1 + ovh, z_eave, x_kn_r, z_knuckle, roof_pal[0])
        _quad_slab(x_kn_r, z_knuckle, cx, z_peak, roof_pal[2])
        pb.add_box((cx, cy, z_peak + 0.056), (0.12, span_y + ovh * 2.0 + 0.04, 0.066), "Mat_Arch_Timber", BARN_TRIM_CREAM)

        # South (`y0`) & North (`y1`) Gambrel Gable Walls + Loft Floor Deck at `z = z_eave`
        pb.add_box((cx, cy, z_eave + 0.02), (depth_x - 0.04, span_y - 0.04, 0.045), "Mat_Arch_Timber", DARK_OAK)
        for gy_w in (y0, y1):
            g_verts = [
                (x0, gy_w - 0.025, z_eave), (x1, gy_w - 0.025, z_eave), (x_kn_r - 0.04, gy_w - 0.025, z_knuckle),
                (cx, gy_w - 0.025, z_peak), (x_kn_l + 0.04, gy_w - 0.025, z_knuckle),
                (x0, gy_w + 0.025, z_eave), (x1, gy_w + 0.025, z_eave), (x_kn_r - 0.04, gy_w + 0.025, z_knuckle),
                (cx, gy_w + 0.025, z_peak), (x_kn_l + 0.04, gy_w + 0.025, z_knuckle),
            ]
            g_f = [
                (0, 1, 2, 3, 4), (9, 8, 7, 6, 5),
                (0, 5, 6, 1), (1, 6, 7, 2), (2, 7, 8, 3), (3, 8, 9, 4), (4, 9, 5, 0),
            ]
            pb.add_solid(g_verts, g_f, "Mat_Arch_Timber", wb_col)

        # Real `0.62u W x 0.76u H` Hay-Loft Gable Hatch strictly ABOVE `z = 1.73u` on visible South (`y0`) gable!
        hatch_w, hatch_h = 0.62, 0.76
        z_hatch_bot = max(1.73, z_eave + 0.08)
        z_hatch_mid = z_hatch_bot + hatch_h * 0.5
        pb.add_box((cx, y0 - 0.024, z_hatch_mid), (hatch_w + 0.10, 0.046, hatch_h + 0.08), "Mat_Arch_Timber", BARN_TRIM_CREAM)
        pb.add_box((cx, y0 + 0.12, z_hatch_mid), (hatch_w - 0.02, 0.28, hatch_h - 0.02), "Mat_Arch_Timber", "#1E1714")
        # Outward-hinged hayloft shutters + golden hay bale resting on the `>= 1.73u` loft sill + hoist beam!
        for sgn in (-1.0, 1.0):
            pb.add_box((cx + sgn * (hatch_w * 0.5 + 0.12), y0 - 0.040, z_hatch_mid), (0.20, 0.028, hatch_h - 0.04), "Mat_Arch_Timber", wb_col)
        pb.add_box((cx, y0 - 0.055, z_hatch_bot + 0.08), (0.44, 0.18, 0.15), "Mat_Prop_Wheat", HAY_BALE_TONES[0])
        pb.add_box((cx, y0 - 0.15, z_peak - 0.04), (0.072, 0.32, 0.072), "Mat_Arch_Timber", BARN_TRIM_CREAM)

        if tier == 5:
            # Masterwork Estate Dairy Barn rooftop ridge-vent cupola (`max_y ~ 2.98u`)
            pb.add_box((cx, cy, z_peak + 0.12), (0.34, 0.36, 0.16), "Mat_Arch_Timber", BARN_TRIM_CREAM)
            pb.add_frustum((cx, cy, z_peak + 0.25), 0.27, 0.03, 0.13, 4, "Mat_Arch_Roof", BARN_CEDAR_ROOF[0], phase_rad=math.pi / 4.0)


def _add_north_cattle_fodder_bunk_and_round_tank(
    pb: PartBuilder,
    *,
    tier: int,
    f_half: float,
) -> tuple[tuple[float, float, float], tuple[PartBuilder, PartBuilder, PartBuilder]]:
    """
    North (`+Y`) Heavy-Timber Cattle Fodder Bunk (`Trough_Feed_1..3` oriented along X!) +
    North-East Big Round Iron-Hooped Wooden Stock-Tank Water Tub (cleanly separated across all tiers)!
    """
    fx = 0.14 if tier <= 2 else (0.22 if tier == 3 else 0.28)
    fy = f_half - 0.44
    bl = 0.88 if tier <= 2 else (1.14 if tier == 3 else 1.40)
    _add_organic_worn_dirt_patch(pb, fx, fy, bl * 0.62, 0.36, yaw_deg=1.0, seed=6340 + tier)

    pb.add_box((fx, fy, 0.10), (bl, 0.38, 0.16), "Mat_Arch_Timber", HONEY_TIMBER if tier >= 2 else LOG_BARK)
    for py_o in (-0.17, 0.17):
        for px_o in (-bl * 0.46, bl * 0.46):
            pb.add_box((fx + px_o, fy + py_o, 0.22), (0.054, 0.054, 0.28), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((fx, fy + py_o, 0.34), (bl + 0.04, 0.044, 0.044), "Mat_Arch_Timber", DARK_OAK)
        n_sl = 5 if tier <= 2 else 7
        for si in range(n_sl):
            sx = fx - bl * 0.38 + si * (bl * 0.76 / max(1, n_sl - 1))
            pb.add_box((sx, fy + py_o, 0.25), (0.028, 0.028, 0.16), "Mat_Arch_Timber", FENCE_RAIL_HIGH_HEX)

    z_feed = 0.18
    tf1, tf2, tf3 = PartBuilder(seed=6361 + tier), PartBuilder(seed=6371 + tier), PartBuilder(seed=6381 + tier)
    tf1.add_box((-bl * 0.18, 0.0, 0.045), (bl * 0.38, 0.24, 0.088), "Mat_Prop_Wheat", HAY_BALE_TONES[1])
    add_universal_wheat_bale(tf2, bl * 0.18, 0.0, 0.01, length=bl * 0.36, width=0.22, height=0.14, yaw_deg=3.0, color_idx=0)
    add_universal_wheat_bale(tf3, 0.0, 0.0, 0.13, length=bl * 0.48, width=0.22, height=0.13, yaw_deg=-2.0, color_idx=2)
    tf3.add_smooth_ellipsoid((0.0, 0.0, 0.25), (bl * 0.34, 0.13, 0.055), "Mat_Prop_Wheat", HAY_BALE_TONES[2], u_segs=6, v_segs=4, wobble=0.05)

    # Big Round Iron-Hooped Wooden Stock-Tank Water Tub in NE (`>= 0.26u` clear East of fodder bunk!)
    wx, wy = f_half - (0.57 if tier <= 2 else 0.62), f_half - (0.57 if tier <= 2 else 0.64)
    r_tub = 0.32 if tier <= 2 else (0.39 if tier == 3 else 0.45)
    _add_organic_worn_dirt_patch(pb, wx, wy, r_tub + 0.14, r_tub + 0.14, yaw_deg=0.0, seed=6350 + tier)
    pb.add_frustum((wx, wy, 0.14), r_tub * 0.94, r_tub, 0.28, 12, "Mat_Arch_Timber", HONEY_TIMBER if tier >= 2 else LOG_BARK)
    for hz in (0.09, 0.22):
        pb.add_frustum((wx, wy, hz), r_tub * 0.98, r_tub * 1.01, 0.028, 12, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((wx, wy, 0.26), r_tub * 0.91, r_tub * 0.91, 0.026, 12, "Mat_Prop_Water", WATER_BLUE)

    return ((fx, fy, z_feed), (tf1, tf2, tf3))


def _build_cow_pasture_tier(out_dir: str, tier: int) -> AssetExportRecord:
    clear_scene()
    fp_tiles, half_g, f_half, n_spans = TIER_PEN_SPECS[tier]
    pb = PartBuilder(seed=6300 + tier)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_organic_worn_dirt_patch(pb, -0.25, -f_half + 0.08, 0.54, 0.26, yaw_deg=0.0, seed=6305 + tier, center_hex=DIRT_CENTER_A)
    _, gx1 = _add_unbroken_rectangular_wood_fence(pb, tier=tier, f_half=f_half, n_spans=n_spans, style="ranch", gate_center_x=-0.25)
    _add_west_flank_dairy_milking_byre(pb, tier=tier, f_half=f_half)
    trough_loc, trough_pbs = _add_north_cattle_fodder_bunk_and_round_tank(pb, tier=tier, f_half=f_half)
    _add_pen_torches_or_lamps(pb, em, sockets, tier=tier, f_half=f_half, gate_x1=gx1)

    pcx, pcy, pz0 = _add_interior_south_corner_wood_pallet(pb, tier=tier, f_half=f_half, on_grass=True, seed=6390 + tier)
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=6400 + tier * 7)
    use_brass = tier >= 4
    _add_milk_churn(stocks[0], pcx - 0.17, pcy - 0.15, pz0, brass_trim=use_brass, scale=0.98)
    _add_milk_churn(stocks[1], pcx + 0.17, pcy - 0.14, pz0, brass_trim=use_brass, scale=0.96)
    top_beef = _add_woodcraft_crate(stocks[2], pcx + 0.17, pcy + 0.15, pz0, size=0.27, yaw_deg=-5.0, iron_bound=True)
    _add_milk_churn(stocks[3], pcx - 0.17, pcy + 0.15, pz0, brass_trim=True, scale=0.96)
    if tier >= 3:
        _add_woodcraft_crate(stocks[3], pcx + 0.17, pcy + 0.15, top_beef, size=0.22, yaw_deg=8.0, iron_bound=True)

    clamp_pb_footprint(pb, half_g + 0.01, half_g + 0.01)
    _strip_buried_pasture_faces(pb)
    pb.to_object(f"CowPasture_T{tier}_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    em.to_object(f"cow_pasture_t{tier}_Emissive")
    finalize_stock_builders(stocks, "Stock_Primary")
    for k, tf_pb in enumerate(trough_pbs, start=1):
        tf_pb.to_object(f"Trough_Feed_{k}", location=trough_loc, smooth_angle_deg=32.0, bake_ground_ao=False)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"cow_pasture_t{tier}", "building", footprint=(fp_tiles, fp_tiles))


# ===========================================================================
# 5. FAMILY 4: PIG PEN (`pig_pen_t1..t5.glb`, `4x4 -> 5x5 -> 6x6`)
#    - 100% Edge-to-Edge Rich Chocolate Barnyard Mud + Glistening Wet Wallow Puddles
#    - Rustic 3-Rail Split-Wood Sty Fence (`T1..T5`, ZERO stone!)
#    - Iconic Low Timber A-Frame "Hog Ark" Pig Huts Stuffed with Golden Straw (`1 -> 2 -> 3` huts!)
#    - Hemp-wrapped Pig Rubbing Post + Low Cross-Barred Root & Slop Trough (`Trough_Feed_1..3`)
# ===========================================================================


def _add_wooden_hog_ark_hut(
    pb: PartBuilder,
    cx: float,
    cy: float,
    *,
    width: float = 1.22,
    depth: float = 1.08,
    height: float = 1.08,
    yaw_deg: float = -24.0,
    tier: int = 1,
) -> None:
    """
    Gambrel-Arch Timber 'Hog Ark' Pig Hut facing local `-Y`:
      - True `0.58u W x 0.70u H` (`>= 0.56 x 0.68u`) arched/framed pig doorway so `0.92u` adult pigs fit cleanly!
      - Deeply recessed (`>= 0.60u` deep, `>= 0.46u`) dark straw-bedded interior cavity (ZERO flush black front triangle!).
    """
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def pt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (cx + ca * lx - sa * ly, cy + sa * lx + ca * ly, lz)

    rot = (0.0, 0.0, yaw_deg)
    hw, hd = width * 0.5, depth * 0.5
    door_w, door_h = 0.58, 0.70
    dhw = door_w * 0.5  # 0.29
    z_kn = max(door_h + 0.10, height * 0.73)
    x_kn = max(dhw + 0.12, hw * 0.74)
    plank_pal = (LOG_BARK, WARM_TIMBER) if tier == 1 else (CEDAR_SHINGLE_ROOF[0], HONEY_TIMBER, BARN_CEDAR_ROOF[0])
    wall_col = HONEY_TIMBER if tier <= 2 else BARN_TIMBER_RUSSET[0]
    trim_col = BARN_TRIM_OAT if tier >= 3 else DARK_OAK

    # Bottom mud skids + deep golden-straw sleeping bed extending 0.64u inside and spilling out the doorway!
    for sx in (-hw + 0.05, hw - 0.05):
        pb.add_beam_between(pt(sx, -hd - 0.04, 0.035), pt(sx, hd + 0.04, 0.035), 0.072, 0.072, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    pb.add_box(pt(0.0, -0.04, 0.052), (width * 0.80, depth * 0.88, 0.062), "Mat_Prop_Wheat", HAY_BALE_TONES[1], rot_deg=rot)
    sx_sp, sy_sp, _ = pt(0.0, -hd - 0.04, 0.0)
    pb.add_smooth_ellipsoid((sx_sp, sy_sp, 0.074), (0.24, 0.17, 0.048), "Mat_Prop_Wheat", HAY_BALE_TONES[0], u_segs=6, v_segs=4, rot_deg=rot)

    # Deeply recessed (`0.62u >= 0.46u`!) dark interior cavity walls & ceiling + solid rear gable wall
    recess_d = max(0.56, min(depth - 0.14, 0.64))
    y_back_in = -hd + recess_d
    pb.add_box(pt(0.0, y_back_in, 0.05 + door_h * 0.5), (door_w + 0.12, 0.045, door_h + 0.08), "Mat_Arch_Timber", "#1B1513", rot_deg=rot)
    for sgn in (-1.0, 1.0):
        pb.add_box(pt(sgn * (dhw + 0.03), -hd + recess_d * 0.5, 0.05 + door_h * 0.5), (0.045, recess_d, door_h + 0.04), "Mat_Arch_Timber", "#221A16", rot_deg=rot)
    pb.add_box(pt(0.0, -hd + recess_d * 0.5, 0.05 + door_h + 0.025), (door_w + 0.10, recess_d, 0.045), "Mat_Arch_Timber", "#1B1513", rot_deg=rot)

    # Rear solid gambrel gable wall at `ly = +hd - 0.03`
    g_verts_rear = [
        pt(-hw + 0.03, hd - 0.05, 0.05), pt(hw - 0.03, hd - 0.05, 0.05), pt(x_kn - 0.02, hd - 0.05, z_kn),
        pt(0.0, hd - 0.05, height - 0.02), pt(-x_kn + 0.02, hd - 0.05, z_kn),
        pt(-hw + 0.03, hd, 0.05), pt(hw - 0.03, hd, 0.05), pt(x_kn - 0.02, hd, z_kn),
        pt(0.0, hd, height - 0.02), pt(-x_kn + 0.02, hd, z_kn),
    ]
    g_f5 = [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5), (0, 5, 6, 1), (1, 6, 7, 2), (2, 7, 8, 3), (3, 8, 9, 4), (4, 9, 5, 0)]
    pb.add_solid(g_verts_rear, g_f5, "Mat_Arch_Timber", DARK_OAK)

    # Front gable facade panels strictly OUTSIDE the `0.58u x 0.70u` doorway opening!
    yf0, yf1 = -hd - 0.01, -hd + 0.04
    box_faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    for sgn in (-1.0, 1.0):
        if sgn < 0:
            side_v = [
                pt(-hw + 0.03, yf0, 0.05), pt(-dhw, yf0, 0.05), pt(-dhw, yf0, z_kn), pt(-x_kn + 0.02, yf0, z_kn),
                pt(-hw + 0.03, yf1, 0.05), pt(-dhw, yf1, 0.05), pt(-dhw, yf1, z_kn), pt(-x_kn + 0.02, yf1, z_kn),
            ]
        else:
            side_v = [
                pt(dhw, yf0, 0.05), pt(hw - 0.03, yf0, 0.05), pt(x_kn - 0.02, yf0, z_kn), pt(dhw, yf0, z_kn),
                pt(dhw, yf1, 0.05), pt(hw - 0.03, yf1, 0.05), pt(x_kn - 0.02, yf1, z_kn), pt(dhw, yf1, z_kn),
            ]
        pb.add_solid(side_v, box_faces, "Mat_Arch_Timber", wall_col)

    # Upper front gable triangle above `z = 0.05 + door_h = 0.75` up to `height`
    z_lintel = 0.05 + door_h
    top_v = [
        pt(-x_kn + 0.02, yf0, z_lintel), pt(x_kn - 0.02, yf0, z_lintel), pt(0.0, yf0, height - 0.02),
        pt(-x_kn + 0.02, yf1, z_lintel), pt(x_kn - 0.02, yf1, z_lintel), pt(0.0, yf1, height - 0.02),
    ]
    tri_f = [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
    pb.add_solid(top_v, tri_f, "Mat_Arch_Timber", wall_col)

    # Framed & Arched `0.58u W x 0.70u H` Timber Doorway Jambs + Arched Corner Gussets
    for sgn in (-1.0, 1.0):
        pb.add_box(pt(sgn * (dhw + 0.028), -hd - 0.018, 0.05 + door_h * 0.5), (0.056, 0.062, door_h + 0.04), "Mat_Arch_Timber", trim_col, rot_deg=rot)
        pb.add_beam_between(pt(sgn * dhw, -hd - 0.018, z_lintel - 0.13), pt(sgn * (dhw - 0.13), -hd - 0.018, z_lintel), 0.048, 0.056, "Mat_Arch_Timber", trim_col, bevel=0.0)
    pb.add_box(pt(0.0, -hd - 0.020, z_lintel + 0.026), (door_w + 0.14, 0.066, 0.052), "Mat_Arch_Timber", trim_col, rot_deg=rot)

    # 2-Slope Gambrel Lap-Strake Wooden Roof Shells (`ground -> knuckle -> ridge`) + Oak Ridge Beam
    y_lo, y_hi = -hd - 0.09, hd + 0.08
    for sgn in (-1.0, 1.0):
        seg_pairs = (
            (sgn * (hw + 0.03), 0.05, sgn * (x_kn + 0.02), z_kn, plank_pal[0]),
            (sgn * (x_kn + 0.03), z_kn - 0.01, 0.0, height + 0.02, plank_pal[1 % len(plank_pal)]),
        )
        for xa, za, xb, zb, p_col in seg_pairs:
            nx_o = sgn * 0.042
            nz_o = 0.036
            if sgn > 0:
                verts = [
                    pt(xa, y_lo, za), pt(xb, y_lo, zb), pt(xb, y_hi, zb), pt(xa, y_hi, za),
                    pt(xa + nx_o, y_lo, za + nz_o), pt(xb + nx_o, y_lo, zb + nz_o),
                    pt(xb + nx_o, y_hi, zb + nz_o), pt(xa + nx_o, y_hi, za + nz_o),
                ]
            else:
                verts = [
                    pt(xb, y_lo, zb), pt(xa, y_lo, za), pt(xa, y_hi, za), pt(xb, y_hi, zb),
                    pt(xb + nx_o, y_lo, zb + nz_o), pt(xa + nx_o, y_lo, za + nz_o),
                    pt(xa + nx_o, y_hi, za + nz_o), pt(xb + nx_o, y_hi, zb + nz_o),
                ]
            pb.add_solid(verts, box_faces, "Mat_Arch_Roof", p_col, jitter=0.008)

    pb.add_beam_between(pt(0.0, -hd - 0.11, height + 0.045), pt(0.0, hd + 0.10, height + 0.045), 0.095, 0.085, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)


def _add_t5_stone_plinth_farrowing_shelter(pb: PartBuilder, *, f_half: float) -> None:
    """
    `pig_pen_t5` Distinct Stone-Plinth (`Mat_Arch_Plinth`) & Timber-Gabled Farrowing Shelter (`max_y ~ 2.38u`):
      - Riverstone plinth foundation (`h = 0.22u`) + twin cleated wooden pig ramps
      - Twin `0.58u W x 0.70u H` framed/arched pig doorways recessed `0.68u` (`>= 0.46u`) into dark straw stalls
      - Human Rancher Dutch half-door service hatch (`0.54u W x 1.24u H`) + cedar-shingle gable roof & ridge louver!
    """
    w, d = 2.18, 1.28
    x0 = -f_half + 0.20
    x1 = x0 + w
    y1 = f_half - 0.20
    y0 = y1 - d
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)

    plinth_h = 0.22
    z_eave = 1.52
    z_peak = 2.08

    # Riverstone foundation plinth (`Mat_Arch_Plinth` — keeps perimeter fence 100% wood!)
    pb.add_stone_plinth(x0 - 0.04, x1 + 0.04, y0 - 0.04, y1 + 0.04, 0.01, plinth_h, mat_name="Mat_Arch_Plinth")

    # Rear & side timber walls + corner trim posts (leaving twin `0.58 x 0.70u` front pig doorways truly recessed!)
    wall_h = z_eave - plinth_h
    wall_col = BARN_ESTATE_CHESTNUT[0]
    pb.add_box((cx, y1 - 0.04, plinth_h + wall_h * 0.5), (w, 0.08, wall_h), "Mat_Arch_Timber", wall_col)
    for sx_w in (x0 + 0.04, x1 - 0.04):
        pb.add_box((sx_w, cy, plinth_h + wall_h * 0.5), (0.08, d, wall_h), "Mat_Arch_Timber", wall_col)

    # Twin recessed (`0.68u` deep!) `0.58u W x 0.70u H` pig farrowing doorways at `dx1 = x0 + 0.46` and `dx2 = x0 + 1.20`
    door_w, door_h = 0.58, 0.70
    door_xs = (x0 + 0.46, x0 + 1.20)
    recess_d = 0.68
    # Upper front wall band above pig doorways (`z in [plinth_h + door_h, z_eave]`) + jamb piers around doorways
    upper_h = z_eave - (plinth_h + door_h)
    pb.add_box((cx, y0 + 0.04, plinth_h + door_h + upper_h * 0.5), (w, 0.08, upper_h), "Mat_Arch_Timber", wall_col)
    pier_spans = (
        (x0, door_xs[0] - door_w * 0.5),
        (door_xs[0] + door_w * 0.5, door_xs[1] - door_w * 0.5),
        (door_xs[1] + door_w * 0.5, x1),
    )
    for pa, pb_x in pier_spans:
        pw = max(0.08, pb_x - pa)
        pb.add_box((0.5 * (pa + pb_x), y0 + 0.04, plinth_h + door_h * 0.5), (pw, 0.08, door_h), "Mat_Arch_Timber", wall_col)

    for dx_p in door_xs:
        # Deep `0.68u` dark interior stall cavity + golden straw bed + cleated wooden pig entry ramp!
        pb.add_box((dx_p, y0 + recess_d, plinth_h + door_h * 0.5), (door_w + 0.10, 0.05, door_h + 0.06), "Mat_Arch_Timber", "#1A1412")
        for sgn in (-1.0, 1.0):
            pb.add_box((dx_p + sgn * (door_w * 0.5 + 0.025), y0 + recess_d * 0.5, plinth_h + door_h * 0.5), (0.045, recess_d, door_h + 0.04), "Mat_Arch_Timber", "#221A16")
        pb.add_box((dx_p, y0 + recess_d * 0.5, plinth_h + door_h + 0.02), (door_w + 0.08, recess_d, 0.04), "Mat_Arch_Timber", "#1A1412")
        pb.add_box((dx_p, y0 + recess_d * 0.45, plinth_h + 0.03), (door_w * 0.88, recess_d * 0.88, 0.055), "Mat_Prop_Wheat", HAY_BALE_TONES[0])
        for sgn in (-1.0, 1.0):
            pb.add_box((dx_p + sgn * (door_w * 0.5 + 0.028), y0 - 0.015, plinth_h + door_h * 0.5), (0.054, 0.055, door_h + 0.04), "Mat_Arch_Timber", BARN_TRIM_CREAM)
            pb.add_beam_between((dx_p + sgn * door_w * 0.5, y0 - 0.018, plinth_h + door_h - 0.12), (dx_p + sgn * (door_w * 0.5 - 0.12), y0 - 0.018, plinth_h + door_h), 0.044, 0.050, "Mat_Arch_Timber", BARN_TRIM_CREAM, bevel=0.0)
        pb.add_box((dx_p, y0 - 0.020, plinth_h + door_h + 0.026), (door_w + 0.14, 0.060, 0.052), "Mat_Arch_Timber", BARN_TRIM_CREAM)
        # Broad cleated pig ramp from mud (`z = 0.02, y0 - 0.36`) up to plinth doorway (`z = 0.22, y0 - 0.02`)
        pb.add_beam_between((dx_p, y0 - 0.02, plinth_h), (dx_p, y0 - 0.36, 0.022), 0.56, 0.036, "Mat_Prop_Planks", LUMBER_PLANKS[1], bevel=0.0)

    # Right-bay Human Rancher Dutch Half-Door Hatch (`0.48u W x 1.22u H`, top `z = 1.44u`)
    hd_x = x1 - 0.32
    pb.add_box((hd_x, y0 - 0.014, plinth_h + 0.61), (0.50, 0.038, 1.24), "Mat_Arch_Timber", BARN_TRIM_CREAM)
    pb.add_box((hd_x, y0 - 0.024, plinth_h + 0.30), (0.42, 0.032, 0.56), "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((hd_x, y0 - 0.024, plinth_h + 0.91), (0.42, 0.032, 0.58), "Mat_Arch_Timber", DARK_OAK)

    for sx_c in (x0 + 0.03, x1 - 0.03):
        for sy_c in (y0 + 0.03, y1 - 0.03):
            pb.add_box((sx_c, sy_c, plinth_h + wall_h * 0.5), (0.085, 0.085, wall_h + 0.02), "Mat_Arch_Timber", BARN_TRIM_CREAM)

    # Gable walls + Cedar-Shingle Roof + Rooftop Timber Ridge-Vent Cupola (`max_y ~ 2.38u`)
    pb.add_gable_prism("X", x0, x1, y0, y1, z_eave, z_peak, "Mat_Arch_Timber", wall_col)
    _add_gable_roof_clean(pb, x0, x1, y0, y1, z_eave, z_peak, shingle_palette=BARN_CEDAR_ROOF, timber_hex=DARK_OAK, overhang=0.12, n_courses=3)
    pb.add_box((cx, cy, z_peak + 0.11), (0.38, 0.30, 0.18), "Mat_Arch_Timber", BARN_TRIM_CREAM)
    pb.add_frustum((cx, cy, z_peak + 0.25), 0.28, 0.03, 0.13, 4, "Mat_Arch_Roof", BARN_CEDAR_ROOF[0], phase_rad=math.pi / 4.0)


def _add_pig_arks_and_slop_trough(
    pb: PartBuilder,
    *,
    tier: int,
    f_half: float,
) -> tuple[tuple[float, float, float], tuple[PartBuilder, PartBuilder, PartBuilder]]:
    """
    Populates the muddy sty with true-scale recessed Timber Hog-Ark Pig Huts (`T1..T4`) and
    `T5`'s Stone-Plinth & Timber-Gabled Farrowing Shelter + companion Hog-Ark, hemp-wrapped
    Pig Rubbing Post, and low wooden cross-barred Pig Root & Slop Trough (`Trough_Feed_1..3`)!
    """
    if tier == 1:
        _add_wooden_hog_ark_hut(pb, -f_half + 0.84, f_half - 0.80, width=1.18, depth=1.04, height=1.08, yaw_deg=22.0, tier=1)
    elif tier == 2:
        _add_wooden_hog_ark_hut(pb, -f_half + 0.88, f_half - 0.82, width=1.24, depth=1.08, height=1.16, yaw_deg=20.0, tier=2)
    elif tier == 3:
        _add_wooden_hog_ark_hut(pb, -f_half + 0.94, f_half - 0.86, width=1.28, depth=1.12, height=1.22, yaw_deg=22.0, tier=3)
        _add_wooden_hog_ark_hut(pb, 0.48, f_half - 0.82, width=1.16, depth=1.02, height=1.08, yaw_deg=10.0, tier=3)
    elif tier == 4:
        _add_wooden_hog_ark_hut(pb, -f_half + 1.04, f_half - 0.94, width=1.36, depth=1.18, height=1.28, yaw_deg=20.0, tier=4)
        _add_wooden_hog_ark_hut(pb, 0.34, f_half - 0.90, width=1.22, depth=1.06, height=1.14, yaw_deg=10.0, tier=4)
    else:
        _add_t5_stone_plinth_farrowing_shelter(pb, f_half=f_half)
        _add_wooden_hog_ark_hut(pb, 0.64, f_half - 0.90, width=1.20, depth=1.06, height=1.14, yaw_deg=8.0, tier=5)

    # Stout Hemp-Wrapped Wooden Pig Rubbing / Scratching Post + Wooden Root-Slop Barrel!
    rx_p, ry_p = 0.28 * f_half, 0.05
    pb.add_round_log((rx_p, ry_p, 0.0), (rx_p + 0.02, ry_p + 0.01, 0.64), 0.072, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=7)
    pb.add_frustum((rx_p + 0.01, ry_p, 0.34), 0.082, 0.082, 0.18, 7, "Mat_Prop_Rope", RAWHIDE_CORD)
    if tier >= 2:
        bx, by = -f_half + 0.48, 0.32 * f_half
        pb.add_frustum((bx, by, 0.16), 0.15, 0.17, 0.32, 9, "Mat_Arch_Timber", HONEY_TIMBER)
        for hz in (0.10, 0.24):
            pb.add_frustum((bx, by, hz), 0.165, 0.172, 0.024, 9, "Mat_Prop_Iron", IRON_DARK)

    # Low Wide Cross-Barred Wooden Pig Root & Slop Trough along West (`-X`) fence
    fx, fy = -f_half + 0.48, -0.32 * f_half
    tl = 0.82 if tier <= 2 else (1.02 if tier == 3 else 1.20)
    pb.add_box((fx, fy, 0.068), (0.38, tl, 0.11), "Mat_Arch_Timber", DARK_OAK if tier >= 2 else LOG_BARK, bevel=0.010)
    for sx in (-0.16, 0.16):
        pb.add_box((fx + sx, fy, 0.15), (0.054, tl, 0.09), "Mat_Arch_Timber", HONEY_TIMBER if tier >= 2 else LOG_BARK, bevel=0.006)
    for sy in (-tl * 0.46, tl * 0.46):
        pb.add_box((fx, fy + sy, 0.15), (0.30, 0.054, 0.09), "Mat_Arch_Timber", DARK_OAK, bevel=0.006)
    n_bars = 3 if tier <= 2 else 4
    for bi in range(n_bars):
        dy_b = -tl * 0.30 + bi * (tl * 0.60 / max(1, n_bars - 1))
        pb.add_box((fx, fy + dy_b, 0.195), (0.36, 0.032, 0.026), "Mat_Arch_Timber", DARK_OAK)

    c_orange = CARROT_ORANGE[0] if isinstance(CARROT_ORANGE, tuple) else CARROT_ORANGE
    p_orange = PUMPKIN_ORANGE[0] if isinstance(PUMPKIN_ORANGE, tuple) else PUMPKIN_ORANGE
    c_gold = CORN_COB_GOLD[0] if isinstance(CORN_COB_GOLD, tuple) else CORN_COB_GOLD

    z_feed = 0.118
    tf1, tf2, tf3 = PartBuilder(seed=6561 + tier), PartBuilder(seed=6571 + tier), PartBuilder(seed=6581 + tier)
    tf1.add_box((0.0, -tl * 0.22, 0.020), (0.24, tl * 0.36, 0.040), "Mat_Prop_Crop", MASH_FEED_OAT[0], bevel=0.010)
    tf1.add_smooth_ellipsoid((-0.03, -tl * 0.20, 0.052), (0.048, 0.036, 0.028), "Mat_Prop_Crop", c_orange, u_segs=5, v_segs=3)

    tf2.add_box((0.0, tl * 0.20, 0.022), (0.24, tl * 0.36, 0.044), "Mat_Prop_Crop", MASH_FEED_OAT[1], bevel=0.010)
    tf2.add_smooth_ellipsoid((0.04, tl * 0.22, 0.054), (0.050, 0.040, 0.032), "Mat_Prop_Crop", POTATO_TUBERS[0], u_segs=5, v_segs=3)

    for dy_m, vcol in ((-tl * 0.24, c_orange), (0.0, p_orange), (tl * 0.24, c_gold)):
        tf3.add_smooth_ellipsoid((0.0, dy_m, 0.054), (0.105, tl * 0.14, 0.036), "Mat_Prop_Crop", MASH_FEED_OAT[2], u_segs=6, v_segs=4)
        tf3.add_smooth_ellipsoid((0.02, dy_m + 0.02, 0.082), (0.042, 0.036, 0.030), "Mat_Prop_Crop", vcol, u_segs=5, v_segs=3)

    # Low Iron-Banded Wooden Pig Water Tub on East (`+X`) fence (`(f_half - 0.52, 0.24 * f_half)`)
    wx, wy = f_half - 0.52, 0.24 * f_half
    pb.add_frustum((wx, wy, 0.09), 0.22, 0.25, 0.18, 10, "Mat_Arch_Timber", WARM_TIMBER)
    pb.add_frustum((wx, wy, 0.11), 0.242, 0.246, 0.024, 10, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((wx, wy, 0.165), 0.215, 0.215, 0.022, 10, "Mat_Prop_Water", WATER_BLUE)

    return ((fx, fy, z_feed), (tf1, tf2, tf3))


def _build_pig_pen_tier(out_dir: str, tier: int) -> AssetExportRecord:
    clear_scene()
    fp_tiles, half_g, f_half, n_spans = TIER_PEN_SPECS[tier]
    pb = PartBuilder(seed=6500 + tier)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_edge_to_edge_pig_mud_ground(pb, half=half_g, f_half=f_half, seed=6510 + tier)
    _, gx1 = _add_unbroken_rectangular_wood_fence(pb, tier=tier, f_half=f_half, n_spans=n_spans, style="split_rail", gate_center_x=-0.35)
    trough_loc, trough_pbs = _add_pig_arks_and_slop_trough(pb, tier=tier, f_half=f_half)
    _add_pen_torches_or_lamps(pb, em, sockets, tier=tier, f_half=f_half, gate_x1=gx1)

    pcx, pcy, pz0 = _add_interior_south_corner_wood_pallet(pb, tier=tier, f_half=f_half, on_grass=False, seed=6590 + tier)
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=6600 + tier * 7)
    c1_top = _add_woodcraft_crate(stocks[0], pcx - 0.17, pcy - 0.15, pz0, size=0.27, yaw_deg=4.0, iron_bound=True)
    stocks[0].add_box((pcx - 0.17, pcy - 0.15, pz0 + 0.13), (0.28, 0.28, 0.036), "Mat_Arch_Awning", PORK_BAND_CRIMSON, rot_deg=(0.0, 0.0, 4.0))

    _add_woodcraft_crate(stocks[1], pcx + 0.17, pcy - 0.14, pz0, size=0.27, yaw_deg=-5.0, iron_bound=True)
    stocks[1].add_box((pcx + 0.17, pcy - 0.14, pz0 + 0.13), (0.28, 0.28, 0.036), "Mat_Arch_Awning", PORK_BAND_CRIMSON, rot_deg=(0.0, 0.0, -5.0))

    c3_top = _add_woodcraft_crate(stocks[2], pcx - 0.16, pcy + 0.15, pz0, size=0.27, yaw_deg=-3.0, iron_bound=True)
    _add_woodcraft_crate(stocks[2], pcx + 0.17, pcy + 0.15, pz0, size=0.26, yaw_deg=6.0, iron_bound=True)

    _add_woodcraft_crate(stocks[3], pcx - 0.01, pcy + 0.01, c1_top, size=0.25, yaw_deg=10.0, iron_bound=True)
    stocks[3].add_box((pcx - 0.01, pcy + 0.01, c1_top + 0.12), (0.26, 0.26, 0.034), "Mat_Arch_Awning", PORK_BAND_CRIMSON, rot_deg=(0.0, 0.0, 10.0))
    if tier >= 4:
        stocks[3].add_frustum((pcx + 0.17, pcy + 0.15, c3_top + 0.10), 0.088, 0.096, 0.20, 8, "Mat_Arch_Timber", HONEY_TIMBER)
        stocks[3].add_frustum((pcx + 0.17, pcy + 0.15, c3_top + 0.15), 0.096, 0.096, 0.020, 8, "Mat_Prop_Iron", IRON_DARK)

    clamp_pb_footprint(pb, half_g + 0.01, half_g + 0.01)
    _strip_buried_pasture_faces(pb)
    pb.to_object(f"PigPen_T{tier}_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    em.to_object(f"pig_pen_t{tier}_Emissive")
    finalize_stock_builders(stocks, "Stock_Primary")
    for k, tf_pb in enumerate(trough_pbs, start=1):
        tf_pb.to_object(f"Trough_Feed_{k}", location=trough_loc, smooth_angle_deg=32.0, bake_ground_ao=False)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"pig_pen_t{tier}", "building", footprint=(fp_tiles, fp_tiles))


# ===========================================================================
# 6. 7 ARTICULATED ZERO-REST-ROTATION LIVESTOCK ANIMALS (`category="wildlife"`)
# ===========================================================================


def _clamp_leg_to_ground(leg_pb: PartBuilder, lz: float) -> None:
    min_z = min((v.co.z for v in leg_pb.bm.verts), default=-lz)
    shift = -lz - min_z
    if abs(shift) > 1e-4:
        for v in leg_pb.bm.verts:
            v.co.z += shift
    for v in leg_pb.bm.verts:
        if v.co.z < -lz:
            v.co.z = -lz


def _build_poultry_common(out_dir: str, *, is_chick: bool) -> AssetExportRecord:
    clear_scene()
    stem = "livestock_chick" if is_chick else "livestock_chicken"
    seed = 6710 if is_chick else 6700
    body_pb = PartBuilder(seed=seed)
    head_pb = PartBuilder(seed=seed + 1)

    if is_chick:
        plumage_hi, plumage_mid, plumage_wing, plumage_tail = "#F4CB48", "#E8B936", "#DFAC2B", "#E5B432"
        beak_col, leg_col, s = "#E8842C", "#E2832E", 0.62
    else:
        plumage_hi, plumage_mid, plumage_wing, plumage_tail = "#DF8A3B", "#C86F2B", "#9E4D22", "#632F1B"
        beak_col, leg_col, s = "#EAB038", "#DC8A2E", 1.00

    z_body = 0.185 * s if is_chick else 0.205
    body_pb.add_smooth_ellipsoid((0.0, 0.01 * s, z_body), (0.118 * s, 0.148 * s, 0.112 * s), "Mat_Char_Wildlife", plumage_mid, u_segs=8, v_segs=6, wobble=0.03)
    body_pb.add_smooth_ellipsoid((0.0, -0.075 * s, z_body + 0.015 * s), (0.102 * s, 0.095 * s, 0.098 * s), "Mat_Char_Wildlife", plumage_hi, u_segs=7, v_segs=5, wobble=0.02)
    body_obj = body_pb.to_object("Body", bake_ground_ao=False)

    hz = (0.235 * s) if is_chick else 0.265
    hy = (-0.092 * s) if is_chick else -0.108
    head_pb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.056 * s, 0.056 * s, 0.052 * s), "Mat_Char_Wildlife", plumage_hi, u_segs=7, v_segs=5, wobble=0.0, jitter=0.0)
    if not is_chick:
        head_pb.add_frustum((0.0, -0.012, 0.038), 0.058, 0.048, 0.075, 7, "Mat_Char_Wildlife", plumage_hi)
    h_top_z = 0.052 * s if is_chick else 0.088
    h_rad = 0.068 * s if is_chick else 0.058
    head_pb.add_smooth_ellipsoid((0.0, -0.018 * s, h_top_z), (h_rad, h_rad * 1.08, h_rad * 1.02), "Mat_Char_Wildlife", plumage_hi, u_segs=8, v_segs=5, wobble=0.02)

    beak_y = -0.018 * s - h_rad * 1.15
    head_pb.add_frustum((0.0, beak_y, h_top_z - 0.006 * s), 0.024 * s, 0.005 * s, 0.058 * s, 5, "Mat_Char_Wildlife", beak_col, rot_deg=(90.0, 0.0, 0.0))
    for ex in (-h_rad * 0.78, h_rad * 0.78):
        head_pb.add_box((ex, -0.032 * s, h_top_z + 0.010 * s), (0.016 * s, 0.020 * s, 0.020 * s), "Mat_Char_Wildlife", "#1C1816")

    if not is_chick:
        comb_red = "#D63B32"
        for cy_o, cz_o, cr in ((-0.038, 0.146, 0.024), (-0.014, 0.156, 0.028), (0.014, 0.144, 0.023)):
            head_pb.add_smooth_ellipsoid((0.0, cy_o, cz_o), (0.014, cr, cr * 1.15), "Mat_Char_Wildlife", comb_red, u_segs=6, v_segs=4)
        head_pb.add_smooth_ellipsoid((0.0, -0.058, 0.048), (0.015, 0.020, 0.024), "Mat_Char_Wildlife", comb_red, u_segs=5, v_segs=4)

    head_pb.to_object("Head", parent=body_obj, location=(0.0, hy, hz), bake_ground_ao=False)

    for sgn, suffix in ((1.0, "L"), (-1.0, "R")):
        wpb = PartBuilder(seed=seed + (2 if sgn > 0 else 3))
        wpb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.022 * s, 0.024 * s, 0.022 * s), "Mat_Char_Wildlife", plumage_wing, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        wpb.add_smooth_ellipsoid((sgn * 0.018 * s, 0.042 * s, -0.012 * s), (0.028 * s, 0.088 * s, 0.062 * s), "Mat_Char_Wildlife", plumage_wing, u_segs=7, v_segs=5, rot_deg=(10.0, 0.0, 0.0))
        wpb.to_object(f"Wing_{suffix}", parent=body_obj, location=(sgn * 0.102 * s, -0.028 * s, z_body + 0.015 * s), bake_ground_ao=False)

    lz = 0.115 * s if is_chick else 0.125
    for sgn, suffix in ((1.0, "L"), (-1.0, "R")):
        lpb = PartBuilder(seed=seed + (4 if sgn > 0 else 5))
        lpb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.026 * s, 0.026 * s, 0.026 * s), "Mat_Char_Wildlife", plumage_mid, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        lpb.add_frustum((0.0, 0.0, -lz * 0.48), 0.014 * s, 0.018 * s, lz * 0.92, 6, "Mat_Char_Wildlife", leg_col)
        for yaw_t in (-26.0, 0.0, 26.0):
            rad = math.radians(yaw_t)
            lpb.add_beam_between((0.0, 0.005 * s, -lz + 0.010 * s), (math.sin(rad) * 0.045 * s, -math.cos(rad) * 0.048 * s, -lz + 0.008 * s), 0.013 * s, 0.012 * s, "Mat_Char_Wildlife", leg_col, bevel=0.002)
        _clamp_leg_to_ground(lpb, lz)
        lpb.to_object(f"Leg_{suffix}", parent=body_obj, location=(sgn * 0.046 * s, 0.005 * s, lz), bake_ground_ao=False)

    tpb = PartBuilder(seed=seed + 6)
    tpb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.032 * s, 0.032 * s, 0.030 * s), "Mat_Char_Wildlife", plumage_mid, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
    if is_chick:
        tpb.add_smooth_ellipsoid((0.0, 0.032 * s, 0.026 * s), (0.038 * s, 0.042 * s, 0.038 * s), "Mat_Char_Wildlife", plumage_tail, u_segs=6, v_segs=4)
    else:
        for fx_t, fz_t, col_t in ((0.0, 0.088, plumage_tail), (-0.028, 0.068, plumage_wing), (0.028, 0.068, plumage_wing)):
            tpb.add_beam_between((0.0, 0.0, 0.0), (fx_t, 0.095, fz_t), 0.034, 0.056, "Mat_Char_Wildlife", col_t, bevel=0.008)
    tpb.to_object("Tail", parent=body_obj, location=(0.0, 0.125 * s, z_body + 0.035 * s), bake_ground_ao=False)

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, stem, "wildlife")


def build_livestock_chicken(out_dir: str) -> AssetExportRecord:
    return _build_poultry_common(out_dir, is_chick=False)


def build_livestock_chick(out_dir: str) -> AssetExportRecord:
    return _build_poultry_common(out_dir, is_chick=True)


def build_livestock_lamb(out_dir: str) -> AssetExportRecord:
    clear_scene()
    body_pb = PartBuilder(seed=6720)
    head_pb = PartBuilder(seed=6721)
    wool_hi, wool_mid, face_soft, ear_pink, hoof_dark = "#FAF7EE", "#F1ECE0", "#4C433F", "#D8938A", "#2A2320"

    body_pb.add_smooth_ellipsoid((0.0, 0.01, 0.225), (0.125, 0.172, 0.112), "Mat_Prop_Wool", wool_hi, u_segs=8, v_segs=6, wobble=0.04)
    body_pb.add_smooth_ellipsoid((0.048, -0.04, 0.255), (0.082, 0.092, 0.075), "Mat_Prop_Wool", wool_hi, u_segs=7, v_segs=5, wobble=0.04)
    body_pb.add_smooth_ellipsoid((-0.048, 0.04, 0.250), (0.082, 0.092, 0.075), "Mat_Prop_Wool", wool_mid, u_segs=7, v_segs=5, wobble=0.04)
    body_pb.add_smooth_ellipsoid((0.0, 0.185, 0.220), (0.044, 0.052, 0.040), "Mat_Prop_Wool", wool_mid, u_segs=6, v_segs=4, wobble=0.03)
    body_obj = body_pb.to_object("Body", bake_ground_ao=False)

    head_pb.add_smooth_ellipsoid((0.0, 0.015, -0.005), (0.056, 0.056, 0.052), "Mat_Prop_Wool", wool_hi, u_segs=7, v_segs=5, wobble=0.0, jitter=0.0)
    head_pb.add_smooth_ellipsoid((0.0, -0.055, 0.004), (0.068, 0.088, 0.066), "Mat_Char_Wildlife", face_soft, u_segs=8, v_segs=5, wobble=0.02)
    head_pb.add_box((0.0, -0.132, -0.010), (0.046, 0.034, 0.038), "Mat_Char_Wildlife", hoof_dark, bevel=0.006)
    for ex in (-0.054, 0.054):
        head_pb.add_box((ex, -0.078, 0.018), (0.018, 0.022, 0.022), "Mat_Char_Wildlife", "#1C1816")
    head_pb.add_smooth_ellipsoid((0.0, -0.025, 0.058), (0.064, 0.060, 0.044), "Mat_Prop_Wool", wool_hi, u_segs=7, v_segs=5, wobble=0.04)
    head_obj = head_pb.to_object("Head", parent=body_obj, location=(0.0, -0.155, 0.275), bake_ground_ao=False)

    for sgn, suffix in ((1.0, "L"), (-1.0, "R")):
        epb = PartBuilder(seed=6722 if sgn > 0 else 6723)
        epb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.016, 0.016, 0.015), "Mat_Char_Wildlife", face_soft, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        epb.add_beam_between((0.0, 0.0, 0.0), (sgn * 0.068, 0.010, -0.018), 0.028, 0.036, "Mat_Char_Wildlife", face_soft, bevel=0.005)
        epb.add_beam_between((sgn * 0.014, -0.012, -0.004), (sgn * 0.060, -0.002, -0.018), 0.014, 0.022, "Mat_Char_Wildlife", ear_pink, bevel=0.0)
        epb.to_object(f"Ear_{suffix}", parent=head_obj, location=(sgn * 0.068, -0.024, 0.030), bake_ground_ao=False)

    for idx, (lname, lx, ly, lz) in enumerate((
        ("Leg_FL", 0.064, -0.102, 0.148),
        ("Leg_FR", -0.064, -0.102, 0.148),
        ("Leg_BL", 0.064, 0.102, 0.148),
        ("Leg_BR", -0.064, 0.102, 0.148),
    )):
        lpb = PartBuilder(seed=6724 + idx)
        lpb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.028, 0.028, 0.028), "Mat_Char_Wildlife", face_soft, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        lpb.add_frustum((0.0, 0.0, -0.066), 0.021, 0.025, 0.132, 6, "Mat_Char_Wildlife", face_soft)
        lpb.add_box((0.0, -0.004, -0.136), (0.034, 0.040, 0.028), "Mat_Char_Wildlife", hoof_dark, bevel=0.004)
        _clamp_leg_to_ground(lpb, lz)
        lpb.to_object(lname, parent=body_obj, location=(lx, ly, lz), bake_ground_ao=False)

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, "livestock_lamb", "wildlife")


def _build_bovine_common(out_dir: str, *, is_calf: bool) -> AssetExportRecord:
    clear_scene()
    stem = "livestock_calf" if is_calf else "livestock_cow"
    seed = 6740 if is_calf else 6730
    body_pb = PartBuilder(seed=seed)
    head_pb = PartBuilder(seed=seed + 1)

    coat_cream, spot_espresso, spot_warm = "#F3EEE2", "#3C2D27", "#4E3A31"
    muzzle_pink, horn_ivory, hoof_dark = "#E6A398", "#DED1B4", "#28211E"
    s = 0.60 if is_calf else 1.00
    z_torso = 0.49 * s if not is_calf else 0.315

    torso_faces = list(
        body_pb.add_smooth_ellipsoid(
            (0.0, 0.02 * s, z_torso), (0.215 * s, 0.395 * s, 0.185 * s),
            "Mat_Char_Wildlife", coat_cream, u_segs=14, v_segs=10, wobble=0.012,
        )
    )
    chest_faces = list(
        body_pb.add_smooth_ellipsoid(
            (0.0, -0.22 * s, z_torso + 0.01 * s), (0.185 * s, 0.165 * s, 0.165 * s),
            "Mat_Char_Wildlife", coat_cream, u_segs=10, v_segs=7, wobble=0.008,
        )
    )
    cid_esp = body_pb._color_id(spot_espresso, jitter=0.004)
    cid_wrm = body_pb._color_id(spot_warm, jitter=0.004)
    spot_zones = (
        (Vector((-0.10 * s, -0.09 * s, z_torso + 0.08 * s)), 0.185 * s, cid_esp),
        (Vector((0.11 * s, 0.16 * s, z_torso + 0.06 * s)), 0.175 * s, cid_wrm),
        (Vector((-0.07 * s, 0.25 * s, z_torso - 0.01 * s)), 0.130 * s, cid_esp),
        (Vector((0.10 * s, -0.24 * s, z_torso + 0.04 * s)), 0.125 * s, cid_wrm),
    )
    for fc in torso_faces + chest_faces:
        c = fc.calc_center_median()
        for sp_c, sp_r, sp_cid in spot_zones:
            if (c - sp_c).length <= sp_r:
                fc[body_pb.color_layer] = sp_cid
                break
    if not is_calf:
        body_pb.add_smooth_ellipsoid((0.0, 0.16, z_torso - 0.155), (0.095, 0.105, 0.065), "Mat_Char_Wildlife", muzzle_pink, u_segs=7, v_segs=4)
    body_obj = body_pb.to_object("Body", bake_ground_ao=False)

    hs = 0.72 if is_calf else 1.00
    hy, hz = -0.35 * s, z_torso + 0.11 * s
    head_pb.add_smooth_ellipsoid((0.0, 0.02 * hs, -0.01 * hs), (0.112 * hs, 0.112 * hs, 0.102 * hs), "Mat_Char_Wildlife", coat_cream, u_segs=7, v_segs=5, wobble=0.0, jitter=0.0)
    head_faces = list(
        head_pb.add_smooth_ellipsoid(
            (0.0, -0.095 * hs, 0.018 * hs), (0.115 * hs, 0.132 * hs, 0.108 * hs),
            "Mat_Char_Wildlife", coat_cream, u_segs=10, v_segs=7, wobble=0.008,
        )
    )
    h_esp = head_pb._color_id(spot_espresso, jitter=0.004)
    brow_spot_c = Vector((-0.055 * hs, -0.085 * hs, 0.058 * hs))
    for fc in head_faces:
        if (fc.calc_center_median() - brow_spot_c).length <= 0.085 * hs:
            fc[head_pb.color_layer] = h_esp
    head_pb.add_box((0.0, -0.205 * hs, -0.022 * hs), (0.165 * hs, 0.086 * hs, 0.108 * hs), "Mat_Char_Wildlife", muzzle_pink, bevel=0.028 * hs)
    for nx in (-0.040 * hs, 0.040 * hs):
        head_pb.add_box((nx, -0.248 * hs, -0.014 * hs), (0.020 * hs, 0.014 * hs, 0.020 * hs), "Mat_Char_Wildlife", spot_espresso)
    for ex in (-0.098 * hs, 0.098 * hs):
        head_pb.add_box((ex, -0.110 * hs, 0.038 * hs), (0.022 * hs, 0.028 * hs, 0.028 * hs), "Mat_Char_Wildlife", "#1C1816")
    if not is_calf:
        for sgn in (-1.0, 1.0):
            head_pb.add_segmented_limb(
                ((sgn * 0.074, -0.055, 0.086), (sgn * 0.132, -0.060, 0.132), (sgn * 0.145, -0.082, 0.175)),
                (0.026, 0.019, 0.009), sides=6, mat_name="Mat_Char_Wildlife", ring_colors=(horn_ivory, horn_ivory),
            )
    head_obj = head_pb.to_object("Head", parent=body_obj, location=(0.0, hy, hz), bake_ground_ao=False)

    for sgn, suffix in ((1.0, "L"), (-1.0, "R")):
        epb = PartBuilder(seed=seed + (2 if sgn > 0 else 3))
        ec = spot_espresso if sgn < 0 else coat_cream
        epb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.022 * hs, 0.022 * hs, 0.020 * hs), "Mat_Char_Wildlife", ec, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        epb.add_beam_between((0.0, 0.0, 0.0), (sgn * 0.115 * hs, 0.012 * hs, -0.018 * hs), 0.040 * hs, 0.056 * hs, "Mat_Char_Wildlife", ec, bevel=0.008 * hs)
        epb.add_beam_between((sgn * 0.022 * hs, -0.018 * hs, -0.004 * hs), (sgn * 0.098 * hs, -0.006 * hs, -0.018 * hs), 0.020 * hs, 0.032 * hs, "Mat_Char_Wildlife", muzzle_pink, bevel=0.0)
        epb.to_object(f"Ear_{suffix}", parent=head_obj, location=(sgn * 0.098 * hs, -0.048 * hs, 0.068 * hs), bake_ground_ao=False)

    tpb = PartBuilder(seed=seed + 4)
    tpb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.026 * s, 0.026 * s, 0.026 * s), "Mat_Char_Wildlife", coat_cream, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
    tpb.add_segmented_limb(
        ((0.0, 0.0, 0.0), (0.0, 0.055 * s, -0.12 * s), (0.0, 0.045 * s, -0.25 * s)),
        (0.024 * s, 0.018 * s, 0.015 * s), sides=6, mat_name="Mat_Char_Wildlife", ring_colors=(coat_cream, coat_cream),
    )
    tpb.add_smooth_ellipsoid((0.0, 0.045 * s, -0.275 * s), (0.032 * s, 0.032 * s, 0.052 * s), "Mat_Char_Wildlife", spot_espresso, u_segs=6, v_segs=4)
    tpb.to_object("Tail", parent=body_obj, location=(0.0, 0.37 * s, z_torso + 0.09 * s), bake_ground_ao=False)

    lz = z_torso - 0.11 * s
    for idx, (lname, lx, ly, l_z, lcol) in enumerate((
        ("Leg_FL", 0.125 * s, -0.23 * s, lz, coat_cream),
        ("Leg_FR", -0.125 * s, -0.23 * s, lz, spot_espresso),
        ("Leg_BL", 0.125 * s, 0.24 * s, lz, spot_warm),
        ("Leg_BR", -0.125 * s, 0.24 * s, lz, coat_cream),
    )):
        lpb = PartBuilder(seed=seed + 5 + idx)
        lpb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.055 * s, 0.058 * s, 0.055 * s), "Mat_Char_Wildlife", lcol, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        lpb.add_segmented_limb(
            ((0.0, 0.0, 0.01 * s), (0.0, 0.01 * s, -l_z * 0.50), (0.0, 0.0, -l_z + 0.042 * s)),
            (0.052 * s, 0.038 * s, 0.034 * s), sides=6, mat_name="Mat_Char_Wildlife", ring_colors=(lcol, coat_cream),
        )
        lpb.add_box((0.0, -0.008 * s, -l_z + 0.024 * s), (0.062 * s, 0.074 * s, 0.048 * s), "Mat_Char_Wildlife", hoof_dark, bevel=0.006 * s)
        _clamp_leg_to_ground(lpb, l_z)
        lpb.to_object(lname, parent=body_obj, location=(lx, ly, l_z), bake_ground_ao=False)

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, stem, "wildlife")


def build_livestock_cow(out_dir: str) -> AssetExportRecord:
    return _build_bovine_common(out_dir, is_calf=False)


def build_livestock_calf(out_dir: str) -> AssetExportRecord:
    return _build_bovine_common(out_dir, is_calf=True)


def _build_porcine_common(out_dir: str, *, is_piglet: bool) -> AssetExportRecord:
    clear_scene()
    stem = "livestock_piglet" if is_piglet else "livestock_pig"
    seed = 6760 if is_piglet else 6750
    body_pb = PartBuilder(seed=seed)
    head_pb = PartBuilder(seed=seed + 1)

    pink_hi = "#EEA89B" if is_piglet else "#E89C8D"
    pink_mid = "#E3988A" if is_piglet else "#DA8B7C"
    snout_pink, hoof_dark = "#F2B4A8", "#46312A"
    s = 0.58 if is_piglet else 1.00
    z_torso = 0.255 if not is_piglet else 0.158

    body_pb.add_smooth_ellipsoid((0.0, 0.01 * s, z_torso), (0.188 * s, 0.288 * s, 0.165 * s), "Mat_Char_Wildlife", pink_mid, u_segs=11, v_segs=8, wobble=0.012)
    body_pb.add_smooth_ellipsoid((0.0, -0.10 * s, z_torso + 0.01 * s), (0.170 * s, 0.168 * s, 0.150 * s), "Mat_Char_Wildlife", pink_hi, u_segs=9, v_segs=6, wobble=0.008)
    body_obj = body_pb.to_object("Body", bake_ground_ao=False)

    hs = 0.70 if is_piglet else 1.00
    hy, hz = -0.235 * s, z_torso + 0.035 * s
    head_pb.add_smooth_ellipsoid((0.0, 0.02 * hs, 0.0), (0.105 * hs, 0.105 * hs, 0.098 * hs), "Mat_Char_Wildlife", pink_hi, u_segs=7, v_segs=5, wobble=0.0, jitter=0.0)
    head_pb.add_smooth_ellipsoid((0.0, -0.065 * hs, 0.008 * hs), (0.118 * hs, 0.125 * hs, 0.112 * hs), "Mat_Char_Wildlife", pink_hi, u_segs=8, v_segs=6)
    head_pb.add_frustum((0.0, -0.182 * hs, -0.010 * hs), 0.062 * hs, 0.056 * hs, 0.068 * hs, 9, "Mat_Char_Wildlife", snout_pink, rot_deg=(90.0, 0.0, 0.0), bevel=0.008 * hs)
    for nx in (-0.022 * hs, 0.022 * hs):
        head_pb.add_box((nx, -0.215 * hs, -0.008 * hs), (0.014 * hs, 0.012 * hs, 0.020 * hs), "Mat_Char_Wildlife", hoof_dark)
    for ex in (-0.088 * hs, 0.088 * hs):
        head_pb.add_box((ex, -0.095 * hs, 0.032 * hs), (0.020 * hs, 0.024 * hs, 0.024 * hs), "Mat_Char_Wildlife", "#1C1816")
    head_obj = head_pb.to_object("Head", parent=body_obj, location=(0.0, hy, hz), bake_ground_ao=False)

    for sgn, suffix in ((1.0, "L"), (-1.0, "R")):
        epb = PartBuilder(seed=seed + (2 if sgn > 0 else 3))
        epb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.020 * hs, 0.020 * hs, 0.018 * hs), "Mat_Char_Wildlife", pink_mid, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        epb.add_beam_between((0.0, 0.0, 0.0), (sgn * 0.068 * hs, -0.048 * hs, 0.046 * hs), 0.052 * hs, 0.026 * hs, "Mat_Char_Wildlife", pink_hi, bevel=0.006 * hs)
        epb.to_object(f"Ear_{suffix}", parent=head_obj, location=(sgn * 0.072 * hs, -0.045 * hs, 0.082 * hs), bake_ground_ao=False)

    tpb = PartBuilder(seed=seed + 4)
    tpb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.020 * s, 0.020 * s, 0.020 * s), "Mat_Char_Wildlife", pink_mid, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
    curl_pts = [
        (0.0, 0.0, 0.0),
        (0.018 * s, 0.042 * s, 0.022 * s),
        (0.024 * s, 0.055 * s, 0.062 * s),
        (-0.012 * s, 0.040 * s, 0.076 * s),
        (-0.020 * s, 0.028 * s, 0.045 * s),
        (0.008 * s, 0.058 * s, 0.088 * s),
    ]
    tpb.add_segmented_limb(curl_pts, [0.019 * s, 0.017 * s, 0.015 * s, 0.013 * s, 0.011 * s, 0.007 * s], sides=6, mat_name="Mat_Char_Wildlife", ring_colors=(pink_hi, snout_pink))
    tpb.to_object("Tail", parent=body_obj, location=(0.0, 0.265 * s, z_torso + 0.055 * s), bake_ground_ao=False)

    lz = z_torso - 0.105 * s
    for idx, (lname, lx, ly, l_z) in enumerate((
        ("Leg_FL", 0.095 * s, -0.155 * s, lz),
        ("Leg_FR", -0.095 * s, -0.155 * s, lz),
        ("Leg_BL", 0.095 * s, 0.155 * s, lz),
        ("Leg_BR", -0.095 * s, 0.155 * s, lz),
    )):
        lpb = PartBuilder(seed=seed + 5 + idx)
        lpb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.042 * s, 0.042 * s, 0.040 * s), "Mat_Char_Wildlife", pink_mid, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        lpb.add_frustum((0.0, 0.0, -l_z * 0.46), 0.030 * s, 0.040 * s, l_z * 0.88, 6, "Mat_Char_Wildlife", pink_mid)
        lpb.add_box((0.0, -0.006 * s, -l_z + 0.016 * s), (0.046 * s, 0.054 * s, 0.032 * s), "Mat_Char_Wildlife", hoof_dark, bevel=0.005 * s)
        _clamp_leg_to_ground(lpb, l_z)
        lpb.to_object(lname, parent=body_obj, location=(lx, ly, l_z), bake_ground_ao=False)

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, stem, "wildlife")


def build_livestock_pig(out_dir: str) -> AssetExportRecord:
    return _build_porcine_common(out_dir, is_piglet=False)


def build_livestock_piglet(out_dir: str) -> AssetExportRecord:
    return _build_porcine_common(out_dir, is_piglet=True)


# ===========================================================================
# 7. Batch 3 Export Orchestrator & Strict glTF 2.0 Verification
# ===========================================================================


def build_batch3_livestock(out_dir: str) -> list[AssetExportRecord]:
    records: list[AssetExportRecord] = []
    for tier in range(1, 6):
        records.append(_build_chicken_coop_tier(out_dir, tier))
    for tier in range(1, 6):
        records.append(_build_sheep_pasture_tier(out_dir, tier))
    for tier in range(1, 6):
        records.append(_build_cow_pasture_tier(out_dir, tier))
    for tier in range(1, 6):
        records.append(_build_pig_pen_tier(out_dir, tier))

    records.extend([
        build_livestock_chicken(out_dir),
        build_livestock_chick(out_dir),
        build_livestock_lamb(out_dir),
        build_livestock_cow(out_dir),
        build_livestock_calf(out_dir),
        build_livestock_pig(out_dir),
        build_livestock_piglet(out_dir),
    ])
    return records


def _parse_glb_json(filepath: str) -> dict:
    with open(filepath, "rb") as fh:
        magic, version, _ = struct.unpack("<4sII", fh.read(12))
        if magic != b"glTF" or version != 2:
            raise AssertionError(f"{filepath}: Invalid GLB header")
        chunk_len, chunk_type = struct.unpack("<I4s", fh.read(8))
        if chunk_type != b"JSON":
            raise AssertionError(f"{filepath}: Expected JSON chunk")
        return json.loads(fh.read(chunk_len).decode("utf-8"))


def _verify_batch3_exports(out_dir: str, records: Sequence[AssetExportRecord]) -> None:
    expected_pens = {
        f"{fam}_t{t}"
        for fam in ("sheep_pasture", "chicken_coop", "cow_pasture", "pig_pen")
        for t in range(1, 6)
    }
    expected_animals = {
        "livestock_chicken", "livestock_chick",
        "livestock_lamb",
        "livestock_cow", "livestock_calf",
        "livestock_pig", "livestock_piglet",
    }
    expected_all = expected_pens | expected_animals
    got = {r.stem for r in records}
    if got != expected_all or len(records) != 27:
        raise AssertionError(f"Expected 27 Batch 3 assets, got {len(records)}")

    allowed_prefixes = VALID_MAT_PREFIXES + tuple(EMISSIVE_MAT_COLORS.keys())
    rec_by_stem = {r.stem: r for r in records}

    for rec in records:
        glb_path = os.path.join(out_dir, rec.file)
        if not os.path.isfile(glb_path):
            raise AssertionError(f"Missing GLB: {glb_path}")
        max_tris = 9500 if rec.category == "building" else 1800
        if rec.triangles > max_tris:
            raise AssertionError(f"{rec.stem}: Tri count {rec.triangles} exceeds {max_tris}")

        gltf = _parse_glb_json(glb_path)
        mats = [m["name"] for m in gltf.get("materials", [])]
        for m in mats:
            if not m.startswith(allowed_prefixes):
                raise AssertionError(f"{rec.stem}: Illegal material '{m}'")
        for mesh_def in gltf.get("meshes", []):
            for prim in mesh_def.get("primitives", []):
                attrs = prim.get("attributes", {})
                mat_i = prim.get("material")
                mname = mats[mat_i] if mat_i is not None else ""
                if "POSITION" not in attrs or "NORMAL" not in attrs:
                    raise AssertionError(f"{rec.stem}: Missing POSITION/NORMAL on '{mname}'")
                if not mname.startswith("Emissive_") and "COLOR_0" not in attrs:
                    raise AssertionError(f"{rec.stem}: Missing COLOR_0 on '{mname}'")

        nodes_list = gltf.get("nodes", [])
        node_map = {n.get("name"): n for n in nodes_list}
        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]

        if rec.category == "building":
            tier = int(rec.stem.rsplit("_t", 1)[1])
            exp_fp, half_g, _, _ = TIER_PEN_SPECS[tier]
            if list(rec.footprint) != [exp_fp, exp_fp]:
                raise AssertionError(f"{rec.stem}: Expected footprint [{exp_fp}, {exp_fp}], got {rec.footprint}")
            bound_lim = half_g + 0.04
            if bmin[1] < -0.02 or bmin[1] > 0.04:
                raise AssertionError(f"{rec.stem}: Grounding min_y={bmin[1]} out of [-0.02, 0.04]")
            if bmin[0] < -bound_lim or bmax[0] > bound_lim or bmin[2] < -bound_lim or bmax[2] > bound_lim:
                raise AssertionError(f"{rec.stem}: Exceeds ±{bound_lim}u bounds! min={bmin}, max={bmax}")
            if "Wind_Foliage" in node_map:
                raise AssertionError(f"{rec.stem}: Trees/shrubs ('Wind_Foliage') must NOT be inside livestock pens!")
            if "Mat_Arch_Stone" in mats or "Mat_GroundNoOutline_Cobble" in mats:
                raise AssertionError(f"{rec.stem}: Heavy stone/cobble material forbidden on wooden-fenced livestock pens!")
            for sn in ("Stock_Primary_1", "Stock_Primary_2", "Stock_Primary_3", "Stock_Primary_4"):
                if sn not in node_map:
                    raise AssertionError(f"{rec.stem}: Missing '{sn}'")
            for tn in ("Trough_Feed_1", "Trough_Feed_2", "Trough_Feed_3"):
                if tn not in node_map:
                    raise AssertionError(f"{rec.stem}: Missing dynamic trough node '{tn}'")
                t_tr = node_map[tn].get("translation", [0.0, 0.0, 0.0])
                if math.hypot(t_tr[0], t_tr[2]) < 0.25:
                    raise AssertionError(f"{rec.stem}: '{tn}' must have non-zero trough pivot translation, got {t_tr}")
            if "light_lantern_01" not in node_map or "Emissive_Lantern" not in mats:
                raise AssertionError(f"{rec.stem}: Missing light_lantern_01 or Emissive_Lantern")
        else:
            if bmin[1] < -0.008 or bmin[1] > 0.015:
                raise AssertionError(f"{rec.stem}: Animal feet min_y={bmin[1]} out of [-0.008, 0.015]")
            if rec.stem in ("livestock_chicken", "livestock_chick"):
                req_edges = (("Body", "Head"), ("Body", "Wing_L"), ("Body", "Wing_R"), ("Body", "Leg_L"), ("Body", "Leg_R"), ("Body", "Tail"))
            elif rec.stem == "livestock_lamb":
                req_edges = (("Body", "Head"), ("Head", "Ear_L"), ("Head", "Ear_R"), ("Body", "Leg_FL"), ("Body", "Leg_FR"), ("Body", "Leg_BL"), ("Body", "Leg_BR"))
            else:
                req_edges = (("Body", "Head"), ("Head", "Ear_L"), ("Head", "Ear_R"), ("Body", "Tail"), ("Body", "Leg_FL"), ("Body", "Leg_FR"), ("Body", "Leg_BL"), ("Body", "Leg_BR"))
            req_nodes = {"Body"} | {c for _, c in req_edges}
            for rn in req_nodes:
                if rn not in node_map:
                    raise AssertionError(f"{rec.stem}: Missing rig node '{rn}'")
                if "rotation" in node_map[rn]:
                    raise AssertionError(f"{rec.stem}: Node '{rn}' has non-zero rest rotation")
                if rn != "Body":
                    tr = node_map[rn].get("translation", [0.0, 0.0, 0.0])
                    if (abs(tr[0]) + abs(tr[1]) + abs(tr[2])) < 0.02:
                        raise AssertionError(f"{rec.stem}: Child bone '{rn}' has zero translation {tr}")
            for p_name, c_name in req_edges:
                child_names = {nodes_list[ci].get("name") for ci in node_map[p_name].get("children", [])}
                if c_name not in child_names:
                    raise AssertionError(f"{rec.stem}: Expected '{c_name}' under '{p_name}'")

    for adult_s, baby_s in (
        ("livestock_chicken", "livestock_chick"),
        ("livestock_cow", "livestock_calf"),
        ("livestock_pig", "livestock_piglet"),
    ):
        a_sz = rec_by_stem[adult_s].bbox_three_yup["size"]
        b_sz = rec_by_stem[baby_s].bbox_three_yup["size"]
        if not (a_sz[1] > b_sz[1] * 1.35 and a_sz[2] > b_sz[2] * 1.35):
            raise AssertionError(f"Expected {adult_s} larger than {baby_s}")

    for fam in ("chicken_coop", "sheep_pasture", "cow_pasture", "pig_pen"):
        heights = [rec_by_stem[f"{fam}_t{t}"].bbox_three_yup["max"][1] for t in range(1, 6)]
        for i in range(4):
            if not (heights[i] < heights[i + 1]):
                raise AssertionError(
                    f"{fam}: Expected strictly monotonic T1..T5 max_y, got {heights}"
                )


def main() -> None:
    t0 = time.time()
    os.makedirs(OUT_MODELS_DIR, exist_ok=True)
    records = build_batch3_livestock(OUT_MODELS_DIR)
    _verify_batch3_exports(OUT_MODELS_DIR, records)
    manifest_path, total_manifest = upsert_records_into_manifest(OUT_MODELS_DIR, records)
    dt = time.time() - t0
    print(f"\n[v1_livestock] SUCCESS: Exported & verified {len(records)}/27 GLBs in {dt:.1f}s -> {manifest_path} (manifest total={total_manifest}):")
    for r in records:
        sz = r.bbox_three_yup["size"]
        print(f"  - {r.file:<26} fp={str(r.footprint):<8} tris={r.triangles:>5}  size=({sz[0]:.2f}, {sz[1]:.2f}, {sz[2]:.2f})")


if __name__ == "__main__":
    main()
