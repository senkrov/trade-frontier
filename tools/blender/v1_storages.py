"""
Trade Frontier v1.0 — Batch 2: Redesigned 3x3 Storage Depots (`15` GLBs, `6x6` subunits / `3.0u`)
(`tools/blender/v1_storages.py`)

Exports & strictly verifies 15 standalone `.glb` models (`footprint=(3, 3)`), keeping legacy
`wheat_storage_t1..t5.glb` untouched on disk and in `manifest.json`:
1. `wood_storage_t1..t5.glb` (**Wood Yard**):
   100% open-air `3x3` lumberyard displaying `Logs` (`Stock_Primary_1..4`) plus `Milled Lumber`
   and crafted `Wooden Crates`, `Timber Chairs`, and spoked `Wagon Wheels` (`Stock_Secondary_1..4`).
2. `stone_storage_t1..t5.glb` (**Stone Yard**):
   100% open-air `3x3` stone yard displaying `Raw Stone` boulders (`Stock_Primary_1..4`) plus
   dressed `Cut Stone` blocks and carved grooved `Millstones` & `Garden Statues` (`Stock_Secondary_1..4`).
3. `granary_barn_t1..t5.glb` (**Granary & Barn**, replacing `wheat_storage`):
   Cozy frontier timber & gambrel-roof Granary & Barn yard (`3x3`, visually distinct from Cottage &
   Town Hall — double-slope Gambrel Barn roof, X-braced barn doors, upper Hayloft hoist beam, zero
   chimney/clocktower, zero red terracotta) with front loading decks storing `Crop Crates`,
   `Flour & Feed Sacks`, `Eggs`, `Milk Churns`, and `Artisan Cheese/Goods` (`Stock_Primary_1..4`)
   plus `Wool Bundles` and colorful `Woven Cloth` bolts (`Stock_Secondary_1..4`).

Usage:
    blender --background --python-exit-code 1 --python tools/blender/v1_storages.py
"""

from __future__ import annotations

import json
import math
import os
import struct
import sys
import time
from typing import Sequence

sys.dont_write_bytecode = True

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from mathutils import Vector

from bare_sand_kit import clamp_pb_footprint
from buildings import (
    CEDAR_PLANK,
    DARK_OAK,
    GOLD_BRASS,
    HONEY_OAK,
    IRON_DARK,
    WARM_OAK,
)
from canonical_goods import (
    CUT_STONE_TONES,
    HAY_BALE_TONES,
    LOAF_CRUST,
    LOAF_TOP,
    LUMBER_PLANKS,
    RAW_BOULDER_TONES,
    WOOD_BARK_TONES,
    add_universal_cut_stone_block,
    add_universal_lumber_bundle,
    add_universal_raw_boulder,
    add_universal_raw_boulder_cluster,
    add_universal_wood_log,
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
from tier5_storages_carries import (
    CHAFF_GOLD_DUST,
    DRESSED_STONE_CAP,
    DRESSED_STONE_LIGHT,
    FIELDSTONE_RIVER_TONES,
    HEWN_DARK_TIMBER,
    MILLED_CEDAR_DARK,
    MILLED_CEDAR_LIGHT,
    MILLED_CEDAR_MID,
    SAWDUST_PALE,
    SLATE_STONE_PALETTE,
    STONE_GRIT_DUST,
    WROUGHT_IRON_HEX,
    _add_canonical_3x3_perimeter_fence,
    _add_cobble_storage_apron,
    _add_dressed_curb_run,
    _add_loose_individual_log_border,
    _add_low_corner_post_lantern,
    _add_mossy_stone_wall_run,
    _add_small_pebble_border,
    _add_small_wood_pyramid_stack,
    _add_t5_paved_yard_floor,
    _add_t5_stone_and_rail_border,
    _add_timber_box_crib,
    _add_wood_retention_rack,
    _add_wrought_iron_bollard_lantern,
)
from v1_farms_and_crops import (
    CABBAGE_HEART,
    CABBAGE_OUTER,
    CARROT_ORANGE,
    CORN_COB_GOLD,
    POTATO_TUBERS,
    PUMPKIN_ORANGE,
    _add_harvest_produce_crate,
    merge_records_into_manifest,
)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

# Storybook Barn & Goods Palettes (strictly within [#121617, #F5F5F5], zero muddy olive, zero TH terracotta)
BARN_TIMBER_RUSSET = ("#9E4B35", "#AE573E", "#8D412D")
BARN_ESTATE_CHESTNUT = ("#8E4330", "#9E4E38", "#7D3928")
BARN_TRIM_CREAM = "#EFE3C6"
BARN_TRIM_OAT = "#DFCFAF"
BARN_THATCH_SHINGLE = ("#C99642", "#D8A64E", "#B88536")
BARN_CEDAR_ROOF = ("#8A5A36", "#9B6840", "#7A4E2E")
BARN_SLATE_BLUE = ("#4F677F", "#5F7993", "#43586D")
BARN_DEEP_SLATE = ("#3F556B", "#4E6780", "#35485B")

FLOUR_SACK_LINEN = ("#EFE7D6", "#E6DCC8")
FEED_SACK_BURLAP = ("#C8A875", "#BA9966")
SACK_CORD_RED = "#C44536"
SACK_CORD_GOLD = "#D8A23A"
CHURN_TIN_STEEL = "#C8D5DF"
CHURN_TIN_SHADE = "#95A6B4"
EGG_SHELL_CREAM = ("#F4EFE2", "#EADBC2", "#F2E6D0")
CHEESE_WAX_GOLD = ("#F2BC38", "#E5A829")
CHEESE_RIND_RED = "#C44234"
CLOTH_BOLT_COLORS = ("#2F66B0", "#C84338", "#E6AF36", "#3E8E68")


# ===========================================================================
# 1. Shared v1.0 Storage Craft & Goods Prop Builders (Isolated `Stock_*` Safe!)
# ===========================================================================


def _rot_xy(cx: float, cy: float, lx: float, ly: float, yaw_deg: float) -> tuple[float, float]:
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    return (cx + ca * lx - sa * ly, cy + sa * lx + ca * ly)


def _add_woodcraft_crate(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    size: float = 0.27,
    yaw_deg: float = 0.0,
    iron_bound: bool = False,
) -> float:
    """Crafted diagonal-braced shipping Wooden Crate (`WOOD_CRATE`). Returns top z."""
    w = size
    h = size * 0.92
    rot = (0.0, 0.0, yaw_deg)
    pb.add_box((cx, cy, z0 + h * 0.5), (w * 0.94, w * 0.94, h * 0.94), "Mat_Prop_Planks", LUMBER_PLANKS[0], rot_deg=rot)
    batten_col = WROUGHT_IRON_HEX if iron_bound else DARK_OAK
    batten_mat = "Mat_Prop_Iron" if iron_bound else "Mat_Arch_Timber"
    # Corner battens + top/bottom frame rims + front/side diagonal brace slats
    for sx in (-w * 0.46, w * 0.46):
        for sy in (-w * 0.46, w * 0.46):
            px, py = _rot_xy(cx, cy, sx, sy, yaw_deg)
            pb.add_box((px, py, z0 + h * 0.5), (0.036, 0.036, h), batten_mat, batten_col, rot_deg=rot)
    for rz in (0.024, h - 0.024):
        pb.add_box((cx, cy, z0 + rz), (w, w, 0.034), "Mat_Arch_Timber", MILLED_CEDAR_MID, rot_deg=rot)
    # Front (-Y) & Right (+X) diagonal wooden cross-brace slats
    f0x, f0y = _rot_xy(cx, cy, -w * 0.38, -w * 0.48, yaw_deg)
    f1x, f1y = _rot_xy(cx, cy, w * 0.38, -w * 0.48, yaw_deg)
    pb.add_beam_between((f0x, f0y, z0 + 0.04), (f1x, f1y, z0 + h - 0.04), 0.032, 0.024, "Mat_Arch_Timber", MILLED_CEDAR_DARK, bevel=0.0)
    r0x, r0y = _rot_xy(cx, cy, w * 0.48, -w * 0.38, yaw_deg)
    r1x, r1y = _rot_xy(cx, cy, w * 0.48, w * 0.38, yaw_deg)
    pb.add_beam_between((r0x, r0y, z0 + 0.04), (r1x, r1y, z0 + h - 0.04), 0.032, 0.024, "Mat_Arch_Timber", MILLED_CEDAR_DARK, bevel=0.0)
    return z0 + h


def _add_woodcraft_chair(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    yaw_deg: float = -22.0,
    scale: float = 1.0,
) -> None:
    """Handcrafted spindle-back frontier `Timber Chair` (`TIMBER_CHAIR`) facing local `-Y`."""
    s = scale
    rot = (0.0, 0.0, yaw_deg)
    seat_w, seat_d, seat_z = 0.25 * s, 0.24 * s, 0.22 * s
    back_top = 0.50 * s

    # Front legs + tall continuous rear backrest stiles
    lx_off, ly_off = seat_w * 0.40, seat_d * 0.38
    for sx in (-lx_off, lx_off):
        fx, fy = _rot_xy(cx, cy, sx, -ly_off, yaw_deg)
        pb.add_box((fx, fy, z0 + seat_z * 0.5), (0.038 * s, 0.038 * s, seat_z), "Mat_Arch_Timber", DARK_OAK, rot_deg=rot)
        bx, by = _rot_xy(cx, cy, sx, ly_off, yaw_deg)
        pb.add_box((bx, by, z0 + back_top * 0.5), (0.040 * s, 0.040 * s, back_top), "Mat_Arch_Timber", DARK_OAK, rot_deg=rot)
        # Side stretcher rail
        sx_m, sy_m = _rot_xy(cx, cy, sx, 0.0, yaw_deg)
        pb.add_box((sx_m, sy_m, z0 + seat_z * 0.42), (0.026 * s, seat_d * 0.78, 0.026 * s), "Mat_Arch_Timber", MILLED_CEDAR_DARK, rot_deg=rot)

    # Honey-cedar seat slab
    pb.add_box((cx, cy, z0 + seat_z + 0.018 * s), (seat_w, seat_d, 0.038 * s), "Mat_Prop_Planks", LUMBER_PLANKS[2], rot_deg=rot, bevel=0.005)
    # Crest rail + mid rail + 2 vertical back spindles
    cr_x, cr_y = _rot_xy(cx, cy, 0.0, ly_off, yaw_deg)
    pb.add_box((cr_x, cr_y, z0 + back_top - 0.032 * s), (seat_w * 0.98, 0.036 * s, 0.056 * s), "Mat_Prop_Planks", LUMBER_PLANKS[0], rot_deg=rot)
    pb.add_box((cr_x, cr_y, z0 + seat_z + 0.11 * s), (seat_w * 0.84, 0.028 * s, 0.032 * s), "Mat_Arch_Timber", MILLED_CEDAR_MID, rot_deg=rot)
    for sp_x in (-seat_w * 0.16, seat_w * 0.16):
        px, py = _rot_xy(cx, cy, sp_x, ly_off, yaw_deg)
        pb.add_box(
            (px, py, z0 + seat_z + 0.14 * s),
            (0.026 * s, 0.026 * s, (back_top - seat_z - 0.06 * s)),
            "Mat_Prop_Planks",
            LUMBER_PLANKS[1],
            rot_deg=rot,
        )


def _add_woodcraft_wagon_wheel(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    radius: float = 0.245,
    yaw_deg: float = 38.0,
    lean_deg: float = 14.0,
) -> None:
    """
    Spoked iron-rimmed wooden `Wagon Wheel` (`WAGON_WHEEL`) oriented broadside to the camera:
    10-segment wrought-iron tire + honey-oak felloe ring, central iron-banded hub, and 8 radial spokes.
    """
    yaw_r = math.radians(yaw_deg)
    lean_r = math.radians(lean_deg)
    # Wheel plane basis: `u` horizontal along rim, `v` tilted upward, `n` wheel axle normal
    u_ax = Vector((math.cos(yaw_r), math.sin(yaw_r), 0.0))
    n_horiz = Vector((math.sin(yaw_r), -math.cos(yaw_r), 0.0))
    v_ax = Vector((-n_horiz.x * math.sin(lean_r), -n_horiz.y * math.sin(lean_r), math.cos(lean_r)))
    n_ax = u_ax.cross(v_ax).normalized()
    center = Vector((cx, cy, z0 + radius * math.cos(lean_r) + 0.015))

    # Turned oak & wrought-iron hub
    h0 = tuple(center - n_ax * 0.052)
    h1 = tuple(center + n_ax * 0.052)
    pb.add_beam_between(h0, h1, 0.092, 0.092, "Mat_Arch_Timber", DARK_OAK, bevel=0.006)
    pb.add_beam_between(tuple(center - n_ax * 0.060), tuple(center + n_ax * 0.060), 0.052, 0.052, "Mat_Prop_Iron", WROUGHT_IRON_HEX, bevel=0.0)

    # 8 crisp radial honey-oak spokes
    for k in range(8):
        ang = k * (math.tau / 8.0) + 0.20
        r_dir = u_ax * math.cos(ang) + v_ax * math.sin(ang)
        p_in = tuple(center + r_dir * 0.036)
        p_out = tuple(center + r_dir * (radius - 0.026))
        pb.add_beam_between(p_in, p_out, 0.026, 0.026, "Mat_Prop_Planks", LUMBER_PLANKS[0], bevel=0.0)

    # 10-segment wooden felloe rim + outer forged-iron tire band
    n_seg = 10
    r_wood = radius - 0.020
    for k in range(n_seg):
        a0 = k * (math.tau / n_seg)
        a1 = (k + 1) * (math.tau / n_seg)
        d0 = u_ax * math.cos(a0) + v_ax * math.sin(a0)
        d1 = u_ax * math.cos(a1) + v_ax * math.sin(a1)
        pb.add_beam_between(
            tuple(center + d0 * r_wood),
            tuple(center + d1 * r_wood),
            0.044,
            0.048,
            "Mat_Arch_Timber",
            HONEY_OAK if k % 2 == 0 else WARM_OAK,
            bevel=0.004,
        )
        pb.add_beam_between(
            tuple(center + d0 * radius),
            tuple(center + d1 * radius),
            0.020,
            0.052,
            "Mat_Prop_Iron",
            WROUGHT_IRON_HEX,
            bevel=0.0,
        )


def _add_stonework_millstone(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    radius: float = 0.225,
    thick: float = 0.105,
    standing: bool = True,
    yaw_deg: float = 40.0,
) -> None:
    """
    Carved circular grooved granite/limestone `Millstone` (`MILLSTONE`) with square axle eye & iron rynd.
    """
    if standing:
        # Standing upright/slightly leaned (`76°` from horizontal) facing the isometric camera!
        rot = (76.0, 0.0, yaw_deg)
        zc = z0 + radius * 0.96
        pb.add_frustum((cx, cy, zc), radius, radius, thick, 12, "Mat_Arch_Stone", CUT_STONE_TONES[1], rot_deg=rot, bevel=0.008)
        pb.add_frustum((cx, cy, zc), radius * 0.68, radius * 0.68, thick + 0.012, 12, "Mat_Arch_Stone", CUT_STONE_TONES[0], rot_deg=rot)
        # Carved square central eye + forged-iron rynd crossbar
        pb.add_box((cx, cy, zc), (radius * 0.30, thick + 0.022, radius * 0.30), "Mat_Prop_Iron", WROUGHT_IRON_HEX, rot_deg=rot)
        # 4 subtle grinding-furrow ribs across the stone face
        rad = math.radians(yaw_deg)
        u_ax = Vector((math.cos(rad), math.sin(rad), 0.0))
        n_ax = Vector((math.sin(rad) * 0.97, -math.cos(rad) * 0.97, 0.24))
        up_ax = Vector((-math.sin(rad) * 0.24, math.cos(rad) * 0.24, 0.97))
        c_vec = Vector((cx, cy, zc)) + n_ax * (thick * 0.50)
        for ang_deg in (25.0, 115.0, 205.0, 295.0):
            ar = math.radians(ang_deg)
            r_dir = u_ax * math.cos(ar) + up_ax * math.sin(ar)
            pb.add_beam_between(
                tuple(c_vec + r_dir * (radius * 0.28)),
                tuple(c_vec + r_dir * (radius * 0.90)),
                0.022,
                0.018,
                "Mat_Arch_Stone",
                SLATE_STONE_PALETTE[2],
                bevel=0.0,
            )
    else:
        zc = z0 + thick * 0.5
        pb.add_frustum((cx, cy, zc), radius, radius, thick, 12, "Mat_Arch_Stone", CUT_STONE_TONES[2], bevel=0.008)
        pb.add_frustum((cx, cy, z0 + thick + 0.005), radius * 0.68, radius * 0.66, 0.012, 12, "Mat_Arch_Stone", CUT_STONE_TONES[0])
        pb.add_box((cx, cy, z0 + thick + 0.008), (radius * 0.30, radius * 0.30, 0.020), "Mat_Prop_Iron", WROUGHT_IRON_HEX)


def _add_stonework_statue(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    yaw_deg: float = -28.0,
    scale: float = 1.0,
) -> None:
    """
    Chiseled pale-ivory limestone `Garden Statue` (`GARDEN_STATUE`):
    Moulded stepped square plinth + carved classical draped Pioneer/Harvest guardian figure.
    """
    s = scale
    rot = (0.0, 0.0, yaw_deg)
    stone_hi = "#ECE7DC"
    stone_mid = "#DDD6C8"
    stone_sh = "#C7BFB0"

    # Stepped classical limestone pedestal (`0.25u` tall)
    pb.add_box((cx, cy, z0 + 0.030 * s), (0.28 * s, 0.28 * s, 0.060 * s), "Mat_Arch_Stone", stone_sh, rot_deg=rot, bevel=0.006)
    pb.add_box((cx, cy, z0 + 0.130 * s), (0.21 * s, 0.21 * s, 0.145 * s), "Mat_Arch_Stone", stone_mid, rot_deg=rot, bevel=0.006)
    pb.add_box((cx, cy, z0 + 0.220 * s), (0.25 * s, 0.25 * s, 0.042 * s), "Mat_Arch_Stone", stone_hi, rot_deg=rot, bevel=0.006)

    # Carved robed limestone figure (`z = 0.24..0.68u`) facing local `-Y`
    zb = z0 + 0.240 * s
    pb.add_frustum((cx, cy, zb + 0.125 * s), 0.105 * s, 0.082 * s, 0.25 * s, 8, "Mat_Arch_Stone", stone_mid, bevel=0.008)
    # Chiseled mantle shoulders + folded arms holding a carved stone harvest sheaf/scroll
    pb.add_smooth_ellipsoid(
        (cx, cy, zb + 0.255 * s),
        (0.112 * s, 0.078 * s, 0.068 * s),
        "Mat_Arch_Stone",
        stone_hi,
        u_segs=8,
        v_segs=4,
        rot_deg=rot,
    )
    ax, ay = _rot_xy(cx, cy, 0.0, -0.062 * s, yaw_deg)
    pb.add_box((ax, ay, zb + 0.225 * s), (0.125 * s, 0.052 * s, 0.058 * s), "Mat_Arch_Stone", stone_sh, rot_deg=rot, bevel=0.006)
    # Carved stone head + classical wreath/hood crown
    pb.add_smooth_ellipsoid(
        (cx, cy, zb + 0.365 * s),
        (0.064 * s, 0.064 * s, 0.074 * s),
        "Mat_Arch_Stone",
        stone_hi,
        u_segs=8,
        v_segs=5,
    )
    pb.add_frustum((cx, cy, zb + 0.410 * s), 0.070 * s, 0.058 * s, 0.024 * s, 8, "Mat_Arch_Stone", stone_sh)


def _add_tied_grain_or_flour_sack(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    kind: str = "flour",
    yaw_deg: float = 0.0,
    scale: float = 1.0,
) -> None:
    """Plump tied linen `Flour Sack` (`kind='flour'`) or warm burlap `Animal Feed Sack` (`kind='feed'`)."""
    s = scale
    col = FLOUR_SACK_LINEN[0] if kind == "flour" else FEED_SACK_BURLAP[0]
    cord = SACK_CORD_RED if kind == "flour" else SACK_CORD_GOLD
    pb.add_smooth_ellipsoid(
        (cx, cy, z0 + 0.115 * s),
        (0.130 * s, 0.108 * s, 0.135 * s),
        "Mat_Prop_Sack",
        col,
        u_segs=8,
        v_segs=5,
        wobble=0.04,
        flatten_bottom=0.40,
        rot_deg=(0.0, 0.0, yaw_deg),
    )
    pb.add_frustum((cx, cy, z0 + 0.238 * s), 0.046 * s, 0.036 * s, 0.028 * s, 7, "Mat_Prop_Rope", cord)
    pb.add_frustum((cx, cy, z0 + 0.272 * s), 0.034 * s, 0.062 * s, 0.048 * s, 7, "Mat_Prop_Sack", col)


def _add_milk_churn(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    brass_trim: bool = False,
    scale: float = 1.0,
) -> None:
    """Classic dairy tin/steel `Milk Churn` (`MILK`) with tapered neck, lid & twin side handles."""
    s = scale
    band_mat = "Mat_Prop_Brass" if brass_trim else "Mat_Prop_Iron"
    band_col = GOLD_BRASS if brass_trim else CHURN_TIN_SHADE
    pb.add_frustum((cx, cy, z0 + 0.022 * s), 0.116 * s, 0.116 * s, 0.044 * s, 10, band_mat, band_col)
    pb.add_frustum((cx, cy, z0 + 0.135 * s), 0.112 * s, 0.108 * s, 0.190 * s, 10, "Mat_Prop_Iron", CHURN_TIN_STEEL)
    pb.add_frustum((cx, cy, z0 + 0.255 * s), 0.108 * s, 0.072 * s, 0.056 * s, 10, "Mat_Prop_Iron", CHURN_TIN_SHADE)
    pb.add_frustum((cx, cy, z0 + 0.305 * s), 0.074 * s, 0.074 * s, 0.048 * s, 10, "Mat_Prop_Iron", CHURN_TIN_STEEL)
    pb.add_frustum((cx, cy, z0 + 0.338 * s), 0.088 * s, 0.082 * s, 0.024 * s, 10, band_mat, band_col)
    for sx in (-0.098 * s, 0.098 * s):
        pb.add_box((cx + sx, cy, z0 + 0.255 * s), (0.026 * s, 0.036 * s, 0.050 * s), band_mat, band_col)


def _add_egg_basket(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    scale: float = 1.0,
) -> None:
    """Woven honey-wicker `Egg Basket` (`EGGS`) heaped with plump cream & speckled farm eggs."""
    s = scale
    pb.add_frustum((cx, cy, z0 + 0.068 * s), 0.100 * s, 0.132 * s, 0.136 * s, 9, "Mat_Prop_Rope", "#C69453")
    pb.add_frustum((cx, cy, z0 + 0.136 * s), 0.138 * s, 0.136 * s, 0.024 * s, 9, "Mat_Arch_Timber", MILLED_CEDAR_DARK)
    pb.add_segmented_limb(
        ((cx - 0.12 * s, cy, z0 + 0.14 * s), (cx, cy, z0 + 0.26 * s), (cx + 0.12 * s, cy, z0 + 0.14 * s)),
        (0.016 * s, 0.017 * s, 0.016 * s),
        sides=5,
        mat_name="Mat_Prop_Rope",
        ring_colors=("#A8773D", "#A8773D"),
    )
    for idx, (ox, oy, oz) in enumerate((
        (-0.045, -0.035, 0.135),
        (0.048, -0.032, 0.135),
        (-0.042, 0.042, 0.135),
        (0.045, 0.040, 0.135),
        (0.000, 0.002, 0.162),
    )):
        pb.add_smooth_ellipsoid(
            (cx + ox * s, cy + oy * s, z0 + oz * s),
            (0.040 * s, 0.034 * s, 0.048 * s),
            "Mat_Prop_Sack",
            EGG_SHELL_CREAM[idx % len(EGG_SHELL_CREAM)],
            u_segs=6,
            v_segs=4,
        )


def _add_cheese_wheel_stack(pb: PartBuilder, cx: float, cy: float, z0: float, *, scale: float = 1.0) -> None:
    """Stacked waxed golden & red-rind `Cheese Wheels` (`CHEESE` / Artisan Dairy)."""
    s = scale
    pb.add_frustum((cx, cy, z0 + 0.045 * s), 0.118 * s, 0.116 * s, 0.090 * s, 10, "Mat_Prop_Crop", CHEESE_WAX_GOLD[0], bevel=0.008)
    pb.add_frustum((cx + 0.01 * s, cy - 0.01 * s, z0 + 0.125 * s), 0.092 * s, 0.090 * s, 0.072 * s, 10, "Mat_Prop_Crop", CHEESE_RIND_RED, bevel=0.006)


def _add_woven_cloth_bolt(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    color_hex: str = CLOTH_BOLT_COLORS[0],
    yaw_deg: float = 0.0,
    length: float = 0.34,
    r: float = 0.070,
) -> None:
    """Rolled & gold-ribbon-tied `Woven Cloth` bolt (`WOVEN_CLOTH` / `WOOL_SWEATER` / `FRONTIER_CLOAK`)."""
    rot = (0.0, 90.0, yaw_deg)
    pb.add_frustum((cx, cy, z0 + r), r, r, length, 9, "Mat_Arch_Awning", color_hex, rot_deg=rot, bevel=0.006)
    # Inner cream cardboard/linen core ends + gold ribbon tie band
    rad = math.radians(yaw_deg)
    dx, dy = math.cos(rad) * (length * 0.5 + 0.003), math.sin(rad) * (length * 0.5 + 0.003)
    for sgn in (-1.0, 1.0):
        pb.add_frustum(
            (cx + sgn * dx, cy + sgn * dy, z0 + r),
            r * 0.42,
            r * 0.42,
            0.010,
            8,
            "Mat_Prop_Sack",
            BARN_TRIM_CREAM,
            rot_deg=rot,
        )
    pb.add_frustum((cx, cy, z0 + r), r + 0.006, r + 0.006, 0.036, 9, "Mat_Prop_Rope", SACK_CORD_GOLD, rot_deg=rot)


# ===========================================================================
# 2. WOOD YARD (`wood_storage_t1..t5.glb`, `3x3`, 100% Open-Air)
#    Displays `Logs` (`Stock_Primary_1..4`) + `Milled Lumber` & finished
#    `Wooden Crates`, `Timber Chairs`, and `Wagon Wheels` (`Stock_Secondary_1..4`).
# ===========================================================================


def _add_cantilevered_lumber_seasoning_hood(
    pb: PartBuilder,
    *,
    tier: int,
    sec_xy: tuple[float, float],
    z0: float,
) -> float:
    """
    Open-front cantilevered timber board-and-batten lumber-seasoning shed hood (`T3..T5`)
    over the East `Stock_Secondary` milled-lumber & joinery bay:
      - Built STRICTLY with `Mat_Arch_Timber` + `Mat_Prop_Metal` brackets (`ZERO` `Mat_Arch_Roof`!)
      - Front eave `>= 1.56u..1.68u` (`>= 1.54u`), rear top ascending `1.78u (T3) < 1.96u (T4) < 2.18u (T5)`
      - Also lays a flat front-East planed timber joinery deck (`z_joinery`) so all crafted chairs &
        wagon wheels rest 100% flush with zero floating!
    """
    sx, sy = sec_xy
    # Flat front-East joinery display deck (`y in [sy - 1.12, sy - 0.36]`, `x in [sx - 0.40, sx + 0.56]`)
    deck_cx = sx + 0.08
    deck_cy = sy - 0.74
    deck_w, deck_d = 0.96, 0.74
    skid_h = 0.028 if tier == 3 else (0.036 if tier == 4 else 0.040)
    for dy_s in (-deck_d * 0.36, deck_d * 0.36):
        pb.add_box((deck_cx, deck_cy + dy_s, z0 + skid_h * 0.5), (deck_w * 0.94, 0.085, skid_h), "Mat_Arch_Timber", DARK_OAK)
    plank_h = 0.024
    for k in range(5):
        px_k = deck_cx - deck_w * 0.40 + k * (deck_w * 0.80 / 4.0)
        pb.add_box((px_k, deck_cy, z0 + skid_h + plank_h * 0.5), (0.165, deck_d, plank_h), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT if k % 2 == 0 else MILLED_CEDAR_MID)
    z_joinery = z0 + skid_h + plank_h

    # Rear support posts behind the East lumber rack (`py_rear = sy + 0.52`) + cantilevered forward rafters
    x_l, x_r = sx - 0.40, sx + 0.52
    xm = 0.5 * (x_l + x_r)
    py_rear = sy + 0.52
    py_front = sy - 0.78
    z_eave = {3: 1.56, 4: 1.62, 5: 1.68}[tier]
    z_top = {3: 1.76, 4: 1.94, 5: 2.14}[tier]

    for px in (x_l + 0.05, x_r - 0.05):
        # Forged metal post shoe + heavy chamfered timber post (`Mat_Prop_Metal` + `Mat_Arch_Timber`)
        pb.add_box((px, py_rear, z0 + 0.055), (0.135, 0.135, 0.11), "Mat_Prop_Metal", WROUGHT_IRON_HEX)
        post_span = z_top - (z0 + 0.11) - 0.03
        pb.add_box((px, py_rear, z0 + 0.11 + post_span * 0.5), (0.10, 0.10, post_span), "Mat_Arch_Timber", DARK_OAK)
        # Cantilevered forward timber rafter + diagonal timber knee-brace + metal gusset strap
        pb.add_beam_between((px, py_rear + 0.06, z_top - 0.03), (px, py_front, z_eave - 0.02), 0.068, 0.078, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((px, py_rear, z_eave - 0.44), (px, py_rear - 0.52, z_eave - 0.16), 0.052, 0.056, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
        pb.add_box((px, py_rear - 0.02, z_top - 0.10), (0.118, 0.18, 0.048), "Mat_Prop_Metal", WROUGHT_IRON_HEX)
        if tier >= 4:
            pb.add_box((px, py_rear, z_eave - 0.44), (0.118, 0.12, 0.052), "Mat_Prop_Metal", WROUGHT_IRON_HEX)

    # Rear ledger beam & front eave purlin
    hood_w = (x_r - x_l) + 0.12
    pb.add_box((xm, py_rear, z_top - 0.04), (hood_w, 0.075, 0.075), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((xm, py_front + 0.04, z_eave - 0.02), (hood_w, 0.068, 0.068), "Mat_Arch_Timber", HONEY_OAK)

    # Board-and-Batten Slanted Timber Roof Deck (`Mat_Arch_Timber` + `Mat_Prop_Metal` tie straps — ZERO `Mat_Arch_Roof`!)
    y_hi = py_rear + 0.08
    y_lo = py_front - 0.04
    dy_span = y_lo - y_hi
    dz_span = z_eave - z_top
    pitch_deg = -math.degrees(math.atan2(dz_span, abs(dy_span)))  # Sloping down toward `-Y`
    slope_len = math.hypot(dy_span, dz_span)
    ym_roof = 0.5 * (y_hi + y_lo)
    zm_roof = 0.5 * (z_top + z_eave) + 0.022

    n_boards = 6
    bw = hood_w / n_boards
    for bi in range(n_boards):
        bx = (xm - hood_w * 0.5) + (bi + 0.5) * bw
        b_col = MILLED_CEDAR_LIGHT if (bi % 2 == 0) else MILLED_CEDAR_MID
        pb.add_box((bx, ym_roof, zm_roof), (bw - 0.008, slope_len, 0.032), "Mat_Arch_Timber", b_col, rot_deg=(pitch_deg, 0.0, 0.0))
        if bi < n_boards - 1:
            # Raised narrow timber batten sealing each board joint!
            jx = (xm - hood_w * 0.5) + (bi + 1.0) * bw
            pb.add_box((jx, ym_roof, zm_roof + 0.024), (0.036, slope_len + 0.02, 0.024), "Mat_Arch_Timber", DARK_OAK, rot_deg=(pitch_deg, 0.0, 0.0))

    # Forged metal edge-strap & corner brackets (`Mat_Prop_Metal`)
    for my_f, mz_f in ((y_hi - 0.03, z_top + 0.018), (y_lo + 0.03, z_eave + 0.018)):
        pb.add_box((xm, my_f, mz_f), (hood_w + 0.02, 0.044, 0.018), "Mat_Prop_Metal", WROUGHT_IRON_HEX, rot_deg=(pitch_deg, 0.0, 0.0))

    return z_joinery


def _populate_v1_wood_yard_stocks(
    z_primary: float,
    z_secondary: float,
    *,
    tier: int,
    primary_xy: tuple[float, float] = (-0.56, 0.16),
    secondary_xy: tuple[float, float] = (0.56, 0.16),
    z_joinery: float = 0.018,
) -> tuple[list[PartBuilder], list[PartBuilder]]:
    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=810 + tier * 5)
    ss = create_isolated_stock_builders("Stock_Secondary", 4, base_seed=850 + tier * 5)

    px, py = primary_xy
    # Left Bay (`Stock_Primary_1..4`): Progressive round chestnut-bark timber logs (open-sky on timber skids!)
    if tier <= 2:
        r_log, l_log = 0.080, 0.80
        for row_i, cnt in enumerate((4, 3, 2, 1)):
            zr = z_primary + row_i * (r_log * 1.74)
            for ci in range(cnt):
                ox = (ci - (cnt - 1) * 0.5) * (r_log * 2.04)
                add_universal_wood_log(
                    sp[row_i],
                    px + ox,
                    py,
                    zr,
                    yaw_deg=90.0 + ((row_i + ci) % 3 - 1) * 0.5,
                    length=l_log,
                    r=r_log,
                    bark_hex=WOOD_BARK_TONES[(row_i * 3 + ci) % len(WOOD_BARK_TONES)],
                )
    elif tier == 3:
        r_log, l_log = 0.080, 0.76
        for row_i, cnt in enumerate((4, 4, 3, 1)):
            zr = z_primary + row_i * (r_log * 1.80)
            for ci in range(cnt):
                ox = (ci - (cnt - 1) * 0.5) * (r_log * 2.04)
                add_universal_wood_log(
                    sp[row_i],
                    px + ox,
                    py - 0.05,
                    zr,
                    yaw_deg=90.0 + ((row_i + ci) % 3 - 1) * 0.5,
                    length=l_log,
                    r=r_log,
                    bark_hex=WOOD_BARK_TONES[(row_i * 3 + ci) % len(WOOD_BARK_TONES)],
                )
    elif tier == 4:
        r_log, l_log = 0.080, 0.78
        for row_i, cnt in enumerate((4, 4, 4, 2)):
            zr = z_primary + row_i * (r_log * 1.80)
            for ci in range(cnt):
                ox = (ci - (cnt - 1) * 0.5) * (r_log * 2.04)
                add_universal_wood_log(
                    sp[row_i],
                    px + ox,
                    py - 0.05,
                    zr,
                    yaw_deg=90.0 + ((row_i + ci) % 3 - 1) * 0.4,
                    length=l_log,
                    r=r_log,
                    bark_hex=WOOD_BARK_TONES[(row_i * 2 + ci) % len(WOOD_BARK_TONES)],
                )
    else:
        r_log, l_log = 0.079, 0.80
        all_specs: list[tuple[int, float, float]] = []
        for row_i, cnt in enumerate((4, 4, 4, 3, 2)):
            zr = z_primary + row_i * (r_log * 1.80)
            for ci in range(cnt):
                all_specs.append((row_i, (ci - (cnt - 1) * 0.5) * (r_log * 2.04), zr))
        bounds_idx = (0, 4, 8, 12, 17)
        for stg in range(4):
            for k in range(bounds_idx[stg], bounds_idx[stg + 1]):
                r_i, ox, zr = all_specs[k]
                add_universal_wood_log(
                    sp[stg],
                    px + ox,
                    py - 0.05,
                    zr,
                    yaw_deg=90.0 + ((k % 3) - 1) * 0.4,
                    length=l_log,
                    r=r_log,
                    bark_hex=WOOD_BARK_TONES[(k + r_i) % len(WOOD_BARK_TONES)],
                )

    # Right Bay (`Stock_Secondary_1..4`): `Milled Lumber` + crafted `Crates`, grounded `Chairs` & clean `Wagon Wheels`!
    sx, sy = secondary_xy
    tier_h = 0.166
    l_lum, w_lum, off_lum = 0.64, 0.27, 0.150
    add_universal_lumber_bundle(ss[0], sx, sy + 0.14, z_secondary, yaw_deg=0.6, length=l_lum, width=w_lum, planks=3)
    add_universal_lumber_bundle(ss[0], sx, sy - 0.14, z_secondary, yaw_deg=-0.6, length=l_lum, width=w_lum, planks=3)
    add_universal_lumber_bundle(ss[1], sx - off_lum, sy, z_secondary + tier_h, yaw_deg=89.5, length=l_lum, width=w_lum, planks=3)
    add_universal_lumber_bundle(ss[1], sx + off_lum, sy, z_secondary + tier_h, yaw_deg=90.5, length=l_lum, width=w_lum, planks=3)

    z_top_lum = z_secondary + tier_h * 2.0
    if tier <= 2:
        _add_woodcraft_crate(ss[2], sx - 0.16, sy + 0.04, z_top_lum, size=0.25, yaw_deg=5.0)
        _add_woodcraft_crate(ss[3], sx + 0.15, sy - 0.04, z_top_lum, size=0.25, yaw_deg=-7.0)
    elif tier == 3:
        _add_woodcraft_crate(ss[2], sx - 0.16, sy + 0.10, z_top_lum, size=0.25, yaw_deg=4.0)
        _add_woodcraft_crate(ss[2], sx + 0.15, sy + 0.10, z_top_lum, size=0.24, yaw_deg=-6.0)
        _add_woodcraft_chair(ss[3], sx + 0.04, sy - 0.72, z_joinery, yaw_deg=-22.0, scale=1.00)
    elif tier == 4:
        add_universal_lumber_bundle(ss[2], sx, sy + 0.13, z_top_lum, yaw_deg=-0.5, length=l_lum, width=w_lum, planks=3)
        _add_woodcraft_crate(ss[2], sx - 0.14, sy - 0.12, z_top_lum, size=0.25, yaw_deg=6.0, iron_bound=True)
        _add_woodcraft_chair(ss[3], sx - 0.16, sy - 0.72, z_joinery, yaw_deg=-18.0, scale=0.98)
        _add_woodcraft_wagon_wheel(ss[3], sx + 0.28, sy - 0.72, z_joinery, radius=0.220, yaw_deg=8.0, lean_deg=11.0)
    else:
        # T5 Master Woodcraft showcase: ZERO floating chair (all 4 legs flush on `z_joinery`!) &
        # twin spoked Wagon Wheels spaced cleanly in separate parallel racks (`>= 0.24u` gap, zero intersection!)
        add_universal_lumber_bundle(ss[2], sx, sy + 0.14, z_top_lum, yaw_deg=-0.5, length=l_lum, width=w_lum, planks=3)
        _add_woodcraft_crate(ss[2], sx - 0.15, sy - 0.12, z_top_lum, size=0.25, yaw_deg=5.0, iron_bound=True)
        _add_woodcraft_crate(ss[2], sx + 0.15, sy - 0.12, z_top_lum, size=0.24, yaw_deg=-6.0, iron_bound=True)
        _add_woodcraft_chair(ss[3], sx - 0.18, sy - 0.74, z_joinery, yaw_deg=-16.0, scale=0.96)
        _add_woodcraft_wagon_wheel(ss[3], sx + 0.26, sy - 0.86, z_joinery, radius=0.210, yaw_deg=0.0, lean_deg=10.0)
        _add_woodcraft_wagon_wheel(ss[3], sx + 0.28, sy - 0.56, z_joinery, radius=0.205, yaw_deg=0.0, lean_deg=10.0)

    return sp, ss


def build_wood_storage_t1(out_dir: str) -> AssetExportRecord:
    """T1 Wood Yard: Open `3x3` dirt plot + loose log border + crisp 2x2 quadrant layout (3 `Logs` pyramids + 1 `Lumber & Crate` bay)."""
    clear_scene()
    pb = PartBuilder(seed=8001)

    pri_bays = (
        (-0.58, 0.54, 0.0, 3),   # Back-Left
        (0.58, 0.54, 0.0, 0),    # Back-Right
        (-0.58, -0.46, 0.0, 2),  # Front-Left
    )
    sec_xy = (0.58, -0.46)       # Front-Right
    _add_loose_individual_log_border(pb, seed=8001)

    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=840)
    for stage_i, (bx, by, yaw, off) in enumerate(pri_bays):
        _add_small_wood_pyramid_stack(sp[stage_i], bx, by, 0.014, base_count=3, r=0.060, length=0.64, yaw_deg=yaw, seed_offset=off)
    # Stage 4 adds an extra crowning log atop each of the 3 quadrant stacks (preserving crisp cross-aisles!)
    for idx_c, (bx, by, _yaw, off) in enumerate(pri_bays):
        add_universal_wood_log(
            sp[3],
            bx,
            by,
            0.014 + 3 * (0.060 * 1.72),
            yaw_deg=90.0,
            length=0.62,
            r=0.058,
            bark_hex=WOOD_BARK_TONES[(idx_c + off) % len(WOOD_BARK_TONES)],
        )

    ss = create_isolated_stock_builders("Stock_Secondary", 4, base_seed=845)
    add_universal_lumber_bundle(ss[0], sec_xy[0], sec_xy[1] + 0.12, 0.016, yaw_deg=2.0, length=0.58, width=0.25, planks=3)
    add_universal_lumber_bundle(ss[1], sec_xy[0], sec_xy[1] - 0.13, 0.016, yaw_deg=-2.0, length=0.58, width=0.25, planks=3)
    _add_woodcraft_crate(ss[2], sec_xy[0] - 0.13, sec_xy[1], 0.182, size=0.23, yaw_deg=6.0)
    _add_woodcraft_crate(ss[3], sec_xy[0] + 0.14, sec_xy[1], 0.182, size=0.23, yaw_deg=-8.0)

    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T1_Body", smooth_angle_deg=30.0, bake_ground_ao=True)
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    return export_glb_and_record(out_dir, "wood_storage_t1", "building", footprint=(3, 3))


def build_wood_storage_t2(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8002)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy, sec_xy = (-0.56, 0.12), (0.56, 0.12)

    z0, bh = 0.015, 0.086
    pb.add_box((0.0, 1.30, z0 + bh * 0.5), (2.68, 0.12, bh), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
    pb.add_box((-1.30, 0.0, z0 + bh * 0.5), (0.12, 2.68, bh), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
    pb.add_box((1.30, 0.0, z0 + bh * 0.5), (0.12, 2.68, bh), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
    pb.add_box((-0.94, -1.30, z0 + bh * 0.5), (0.74, 0.12, bh), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((0.94, -1.30, z0 + bh * 0.5), (0.74, 0.12, bh), "Mat_Arch_Timber", DARK_OAK)
    for cx, cy in ((-1.30, 1.30), (1.30, 1.30), (-1.30, -1.30), (1.30, -1.30), (-0.58, -1.30), (0.58, -1.30)):
        pb.add_box((cx, cy, z0 + 0.050), (0.15, 0.15, 0.100), "Mat_Arch_Timber", DARK_OAK)

    for sy in (-0.26, 0.26):
        pb.add_box((pri_xy[0], pri_xy[1] + sy, z0 + 0.030), (0.86, 0.105, 0.060), "Mat_Arch_Timber", DARK_OAK)
        for sx_ch in (-0.39, 0.39):
            pb.add_box((pri_xy[0] + sx_ch, pri_xy[1] + sy, z0 + 0.076), (0.070, 0.105, 0.034), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
        pb.add_box((sec_xy[0], sec_xy[1] + sy, z0 + 0.030), (0.84, 0.105, 0.060), "Mat_Arch_Timber", DARK_OAK)
    for k in range(5):
        pb.add_box((sec_xy[0] - 0.32 + k * 0.16, sec_xy[1], z0 + 0.074), (0.115, 0.76, 0.028), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", 0.62, -1.28, z0, top_z=0.98, arm_dx=-0.10, arm_dy=-0.05)

    sp, ss = _populate_v1_wood_yard_stocks(z0 + 0.060, z0 + 0.088, tier=2, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T2_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("wood_storage_t2_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wood_storage_t2", "building", footprint=(3, 3))


def build_wood_storage_t3(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8003)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy, sec_xy = (-0.56, 0.22), (0.56, 0.22)
    _add_canonical_3x3_perimeter_fence(pb, z0=0.012, with_riverstone_blocks=False)

    z0 = 0.015
    z_pri = _add_wood_retention_rack(pb, pri_xy[0], pri_xy[1], z0, w=0.86, d=0.82, rail_h=0.76, iron_braced=False, slatted_floor=False)
    z_sec = _add_wood_retention_rack(pb, sec_xy[0], sec_xy[1], z0, w=0.84, d=0.80, rail_h=0.76, iron_braced=False, slatted_floor=True)
    z_joinery = _add_cantilevered_lumber_seasoning_hood(pb, tier=3, sec_xy=sec_xy, z0=z0)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.25, z0, top_z=0.98, arm_dx=0.09, arm_dy=-0.06, with_stone_foot=False)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.25, z0, top_z=0.98, arm_dx=-0.09, arm_dy=-0.06, with_stone_foot=False)

    sp, ss = _populate_v1_wood_yard_stocks(z_pri, z_sec, tier=3, primary_xy=pri_xy, secondary_xy=sec_xy, z_joinery=z_joinery)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T3_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("wood_storage_t3_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wood_storage_t3", "building", footprint=(3, 3))


def build_wood_storage_t4(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8004)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy, sec_xy = (-0.56, 0.24), (0.56, 0.24)
    _add_cobble_storage_apron(pb, -0.84, 0.84, -1.41, -0.55, z0=0.018, nx=5, ny=3, seed=804)

    z0 = 0.015
    _add_dressed_curb_run(pb, (-1.26, 1.26), (1.26, 1.26), z0=z0, count=7, height=0.088, seed=41)
    _add_dressed_curb_run(pb, (-1.26, -1.26), (-1.26, 1.26), z0=z0, count=7, height=0.088, seed=43)
    _add_dressed_curb_run(pb, (1.26, -1.26), (1.26, 1.26), z0=z0, count=7, height=0.088, seed=45)
    _add_canonical_3x3_perimeter_fence(pb, z0=z0, with_riverstone_blocks=True)

    for sy in (-0.30, 0.30):
        pb.add_box((pri_xy[0], pri_xy[1] + sy, z0 + 0.024), (0.90, 0.16, 0.048), "Mat_Arch_Stone", FIELDSTONE_RIVER_TONES[0])
        pb.add_box((sec_xy[0], sec_xy[1] + sy, z0 + 0.032), (0.88, 0.16, 0.064), "Mat_Arch_Stone", FIELDSTONE_RIVER_TONES[1])
    z_pri = _add_wood_retention_rack(pb, pri_xy[0], pri_xy[1], z0 + 0.046, w=0.88, d=0.84, rail_h=0.77, iron_braced=True, slatted_floor=False)
    z_sec = _add_wood_retention_rack(pb, sec_xy[0], sec_xy[1], z0 + 0.062, w=0.86, d=0.82, rail_h=0.74, iron_braced=True, slatted_floor=True)
    z_joinery = _add_cantilevered_lumber_seasoning_hood(pb, tier=4, sec_xy=sec_xy, z0=z0)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.25, z0 + 0.11, top_z=1.02, arm_dx=0.09, arm_dy=-0.06, with_stone_foot=False)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.25, z0 + 0.11, top_z=1.02, arm_dx=-0.09, arm_dy=-0.06, with_stone_foot=False)

    sp, ss = _populate_v1_wood_yard_stocks(z_pri, z_sec, tier=4, primary_xy=pri_xy, secondary_xy=sec_xy, z_joinery=z_joinery)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T4_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("wood_storage_t4_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wood_storage_t4", "building", footprint=(3, 3))


def build_wood_storage_t5(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8005)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy, sec_xy = (-0.56, 0.26), (0.56, 0.26)
    _add_t5_paved_yard_floor(pb, seed=8005, accent_hex=SAWDUST_PALE)
    _add_t5_stone_and_rail_border(
        pb,
        z0=0.024,
        plinth_h=0.20,
        post_top_z=0.60,
        twin_rails=True,
        rail_low_hex=DARK_OAK,
        rail_high_hex=MILLED_CEDAR_MID,
        post_hex=HEWN_DARK_TIMBER,
        with_moss=True,
        stone_bollards=False,
        seed=805,
    )

    z0 = 0.032
    z_pri = _add_wood_retention_rack(pb, pri_xy[0], pri_xy[1], z0, w=0.88, d=0.84, rail_h=0.73, iron_braced=True, stone_plinth=True, slatted_floor=False)
    z_sec = _add_wood_retention_rack(pb, sec_xy[0], sec_xy[1], z0, w=0.86, d=0.82, rail_h=0.72, iron_braced=True, stone_plinth=True, slatted_floor=True)
    z_joinery = _add_cantilevered_lumber_seasoning_hood(pb, tier=5, sec_xy=sec_xy, z0=z0)

    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_01", -0.62, -1.25, z0=0.024, stone_pier_h=0.25)
    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_02", 0.62, -1.25, z0=0.024, stone_pier_h=0.25)

    sp, ss = _populate_v1_wood_yard_stocks(z_pri, z_sec, tier=5, primary_xy=pri_xy, secondary_xy=sec_xy, z_joinery=z_joinery)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T5_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("wood_storage_t5_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wood_storage_t5", "building", footprint=(3, 3))


# ===========================================================================
# 3. STONE YARD (`stone_storage_t1..t5.glb`, `3x3`, 100% Open-Air)
#    Displays `Raw Stone` boulders (`Stock_Primary_1..4`) + `Cut Stone` blocks
#    and carved grooved `Millstones` & `Garden Statues` (`Stock_Secondary_1..4`).
# ===========================================================================


def _populate_v1_stone_yard_stocks(
    z_primary: float,
    z_secondary: float,
    *,
    tier: int,
    primary_xy: tuple[float, float] = (-0.56, 0.16),
    secondary_xy: tuple[float, float] = (0.56, 0.16),
) -> tuple[list[PartBuilder], list[PartBuilder]]:
    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=820 + tier * 5)
    ss = create_isolated_stock_builders("Stock_Secondary", 4, base_seed=860 + tier * 5)

    px, py = primary_xy
    # Left Bay (`Stock_Primary_1..4`): Organic natural planar-faceted blue-grey quarry boulder mounds
    if tier <= 2:
        boulder_specs = (
            (0, -0.15, 0.11, 0.000, 0.178, 1.05, 18.0, 4.0, 0),
            (0, 0.16, 0.10, 0.000, 0.170, 1.08, -36.0, -3.0, 1),
            (1, -0.14, -0.11, 0.000, 0.172, 1.04, 74.0, 3.0, 2),
            (1, 0.15, -0.11, 0.000, 0.168, 1.06, 132.0, -4.0, 3),
            (2, -0.07, 0.01, 0.140, 0.164, 1.08, -58.0, 5.0, 4),
            (3, 0.10, -0.01, 0.135, 0.154, 1.06, 42.0, -5.0, 1),
        )
    elif tier == 3:
        boulder_specs = (
            (0, -0.15, 0.12, 0.000, 0.175, 1.16, 22.0, 3.0, 1),
            (0, 0.15, 0.12, 0.000, 0.172, 1.15, -40.0, -3.0, 3),
            (1, -0.15, -0.11, 0.000, 0.172, 1.15, 82.0, 4.0, 0),
            (1, 0.15, -0.11, 0.000, 0.168, 1.16, 138.0, -4.0, 4),
            (2, -0.12, 0.04, 0.160, 0.164, 1.12, -64.0, 5.0, 2),
            (2, 0.13, 0.05, 0.158, 0.160, 1.14, 34.0, -4.0, 0),
            (3, 0.01, -0.08, 0.156, 0.158, 1.12, 112.0, 4.0, 3),
            (3, -0.01, 0.01, 0.280, 0.154, 1.10, -24.0, -3.0, 1),
        )
    elif tier == 4:
        boulder_specs = (
            (0, -0.17, 0.13, 0.000, 0.172, 1.12, 16.0, 3.0, 0),
            (0, 0.17, 0.13, 0.000, 0.170, 1.14, -44.0, -3.0, 2),
            (0, 0.00, 0.01, 0.000, 0.176, 1.15, 95.0, 2.0, 3),
            (1, -0.16, -0.12, 0.000, 0.170, 1.12, 68.0, 4.0, 1),
            (1, 0.16, -0.12, 0.000, 0.168, 1.12, 144.0, -4.0, 4),
            (2, -0.13, 0.05, 0.155, 0.165, 1.10, -52.0, 5.0, 4),
            (2, 0.14, 0.04, 0.155, 0.162, 1.12, 38.0, -5.0, 1),
            (2, 0.00, -0.08, 0.152, 0.160, 1.10, 118.0, 4.0, 0),
            (3, -0.07, 0.02, 0.280, 0.154, 1.10, -28.0, 4.0, 3),
            (3, 0.08, -0.01, 0.276, 0.148, 1.08, 64.0, -4.0, 2),
        )
    else:
        boulder_specs = (
            (0, -0.19, 0.14, 0.000, 0.174, 1.12, 14.0, 3.0, 1),
            (0, 0.00, 0.15, 0.000, 0.170, 1.15, -72.0, -2.0, 3),
            (0, 0.19, 0.14, 0.000, 0.172, 1.12, 48.0, -3.0, 0),
            (1, -0.19, -0.13, 0.000, 0.172, 1.10, 84.0, 4.0, 4),
            (1, 0.00, -0.14, 0.000, 0.168, 1.14, -18.0, 3.0, 2),
            (1, 0.19, -0.13, 0.000, 0.170, 1.12, 136.0, -4.0, 1),
            (2, -0.13, 0.07, 0.156, 0.166, 1.12, -56.0, 5.0, 0),
            (2, 0.13, 0.07, 0.156, 0.164, 1.12, 32.0, -4.0, 4),
            (2, -0.12, -0.07, 0.154, 0.162, 1.10, 110.0, 4.0, 3),
            (3, 0.13, -0.07, 0.154, 0.160, 1.10, -122.0, -4.0, 2),
            (3, -0.07, 0.01, 0.292, 0.158, 1.12, 24.0, 4.0, 1),
            (3, 0.08, -0.01, 0.288, 0.150, 1.10, -68.0, -4.0, 3),
        )

    for b_idx, (stg, ox, oy, oz, rad, hsc, yaw, tilt, s_i) in enumerate(boulder_specs):
        add_universal_raw_boulder(
            sp[stg],
            px + ox,
            py + oy,
            z_primary + oz,
            radius=rad,
            height_scale=hsc,
            yaw_deg=yaw,
            tilt_deg=tilt,
            shape_idx=s_i,
            hex_color=RAW_BOULDER_TONES[(s_i + b_idx) % len(RAW_BOULDER_TONES)],
        )

    # Right Bay (`Stock_Secondary_1..4`): Dressed `Cut Stone` blocks + carved `Millstones` & `Garden Statues`!
    sx, sy = secondary_xy
    ah = 0.168
    for k, ox in enumerate((-0.18, 0.18)):
        add_universal_cut_stone_block(
            ss[0], sx + ox, sy + 0.13, z_secondary, yaw_deg=0.0, sx=0.33, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[k % len(CUT_STONE_TONES)]
        )
        add_universal_cut_stone_block(
            ss[1], sx + ox, sy - 0.13, z_secondary, yaw_deg=0.0, sx=0.33, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[(k + 2) % len(CUT_STONE_TONES)]
        )

    z_a2 = z_secondary + ah + 0.011
    if tier <= 2:
        add_universal_cut_stone_block(ss[2], sx - 0.16, sy + 0.02, z_a2, yaw_deg=90.0, sx=0.34, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[1])
        _add_stonework_millstone(ss[3], sx + 0.16, sy - 0.02, z_a2, radius=0.195, thick=0.095, standing=False)
    elif tier == 3:
        add_universal_cut_stone_block(ss[2], sx - 0.16, sy + 0.08, z_a2, yaw_deg=90.0, sx=0.35, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[1])
        _add_stonework_millstone(ss[2], sx + 0.16, sy + 0.06, z_a2, radius=0.195, thick=0.095, standing=False)
        _add_stonework_millstone(ss[3], sx + 0.10, sy - 0.54, 0.016, radius=0.230, thick=0.105, standing=True, yaw_deg=38.0)
    elif tier == 4:
        add_universal_cut_stone_block(ss[2], sx - 0.18, sy + 0.06, z_a2, yaw_deg=90.0, sx=0.35, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[0])
        _add_stonework_millstone(ss[2], sx + 0.18, sy + 0.06, z_a2, radius=0.200, thick=0.098, standing=False)
        # Frame Garden Statue unobstructed through the open front gateway, with leaning Millstone beside it!
        _add_stonework_statue(ss[3], sx - 0.34, sy - 0.56, 0.018, yaw_deg=-20.0, scale=0.96)
        _add_stonework_millstone(ss[3], sx + 0.12, sy - 0.54, 0.018, radius=0.225, thick=0.102, standing=True, yaw_deg=38.0)
    else:
        add_universal_cut_stone_block(ss[2], sx - 0.18, sy + 0.08, z_a2, yaw_deg=90.0, sx=0.36, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[0])
        add_universal_cut_stone_block(ss[2], sx + 0.18, sy + 0.08, z_a2, yaw_deg=90.0, sx=0.36, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[2])
        _add_stonework_millstone(ss[2], sx + 0.16, sy - 0.56, 0.036, radius=0.235, thick=0.106, standing=True, yaw_deg=38.0)
        _add_stonework_millstone(ss[3], sx + 0.02, sy + 0.08, z_a2 + ah + 0.010, radius=0.195, thick=0.095, standing=False)
        _add_stonework_statue(ss[3], sx - 0.34, sy - 0.58, 0.036, yaw_deg=-18.0, scale=1.05)

    return sp, ss


def build_stone_storage_t1(out_dir: str) -> AssetExportRecord:
    """T1 Stone Yard: Open `3x3` dirt plot + pebble border + crisp 2x2 quadrant layout (3 `Raw Stone` clusters + 1 `Cut Stone` bay)."""
    clear_scene()
    pb = PartBuilder(seed=8601)

    pri_bays = (
        (-0.58, 0.54, 2),
        (0.58, 0.54, 0),
        (-0.58, -0.46, 3),
    )
    sec_xy = (0.58, -0.46)
    _add_small_pebble_border(pb, seed=8601)

    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=880)
    for stage_i, (bx, by, off) in enumerate(pri_bays):
        add_universal_raw_boulder_cluster(sp[stage_i], bx, by, z0=0.014, scale=0.86, seed_offset=off)
    # Stage 4 adds crowning boulders atop each of the 3 quadrant clusters (preserving crisp cross-aisles!)
    for idx_b, (bx, by, off) in enumerate(pri_bays):
        add_universal_raw_boulder(
            sp[3],
            bx + 0.02,
            by - 0.01,
            0.165,
            radius=0.145,
            height_scale=1.08,
            yaw_deg=35.0 * idx_b,
            tilt_deg=4.0,
            shape_idx=(idx_b + off) % 5,
            hex_color=RAW_BOULDER_TONES[(idx_b + off) % len(RAW_BOULDER_TONES)],
        )

    ss = create_isolated_stock_builders("Stock_Secondary", 4, base_seed=885)
    add_universal_cut_stone_block(ss[0], sec_xy[0] - 0.16, sec_xy[1] + 0.10, 0.015, yaw_deg=2.0, sx=0.31, sy=0.20, sz=0.155, hex_color=CUT_STONE_TONES[0])
    add_universal_cut_stone_block(ss[1], sec_xy[0] + 0.16, sec_xy[1] + 0.10, 0.015, yaw_deg=-2.0, sx=0.31, sy=0.20, sz=0.155, hex_color=CUT_STONE_TONES[1])
    add_universal_cut_stone_block(ss[2], sec_xy[0] - 0.02, sec_xy[1] - 0.13, 0.015, yaw_deg=1.0, sx=0.34, sy=0.21, sz=0.155, hex_color=CUT_STONE_TONES[2])
    add_universal_cut_stone_block(ss[3], sec_xy[0], sec_xy[1] + 0.08, 0.180, yaw_deg=89.0, sx=0.32, sy=0.20, sz=0.150, hex_color=CUT_STONE_TONES[0])

    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T1_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    return export_glb_and_record(out_dir, "stone_storage_t1", "building", footprint=(3, 3))


def build_stone_storage_t2(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8602)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy, sec_xy = (-0.56, 0.12), (0.56, 0.12)

    z0 = 0.014
    _add_dressed_curb_run(pb, (-1.30, 1.30), (1.30, 1.30), z0=z0, count=8, height=0.092, seed=61)
    _add_dressed_curb_run(pb, (-1.30, -1.30), (-1.30, 1.30), z0=z0, count=8, height=0.092, seed=63)
    _add_dressed_curb_run(pb, (1.30, -1.30), (1.30, 1.30), z0=z0, count=8, height=0.092, seed=65)
    _add_dressed_curb_run(pb, (-1.28, -1.30), (-0.58, -1.30), z0=z0, count=3, height=0.092, seed=67)
    _add_dressed_curb_run(pb, (0.58, -1.30), (1.28, -1.30), z0=z0, count=3, height=0.092, seed=69)

    _add_cobble_storage_apron(pb, pri_xy[0] - 0.44, pri_xy[0] + 0.44, pri_xy[1] - 0.38, pri_xy[1] + 0.38, z0=0.018, nx=4, ny=3, seed=862)
    for bx_s, by_s in (pri_xy, sec_xy):
        for sy in (-0.23, 0.23):
            pb.add_box((bx_s, by_s + sy, z0 + 0.036), (0.84, 0.105, 0.048), "Mat_Arch_Timber", DARK_OAK)
    for k in range(4):
        pb.add_box((sec_xy[0] - 0.30 + k * 0.20, sec_xy[1], z0 + 0.072), (0.135, 0.68, 0.026), "Mat_Arch_Timber", MILLED_CEDAR_MID)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", 0.62, -1.28, z0, top_z=0.98, arm_dx=-0.10, arm_dy=-0.05)

    sp, ss = _populate_v1_stone_yard_stocks(z0 + 0.060, z0 + 0.085, tier=2, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T2_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    em.to_object("stone_storage_t2_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_storage_t2", "building", footprint=(3, 3))


def _add_stone_sheerlegs_hoist(
    pb: PartBuilder,
    *,
    sec_xy: tuple[float, float],
    z0: float,
    tier: int,
) -> None:
    """
    Open-air masonry block-hoist over the East `Stock_Secondary` dressed-ashlar bay (`ZERO` `Mat_Arch_Roof`!):
      - `T4` (`max_y ~ 1.78u`): Compact timber A-frame sheerlegs tripod w/ wrought-iron pulley block,
        hemp hoist rope & forged stone-lifting caliper tongs.
      - `T5` (`max_y ~ 2.14u`): Taller iron-strapped twin-frame quarry gantry sheerlegs w/ longitudinal
        oak ridge beam, forged metal gussets, hand-winch drum & double block-and-tackle tongs!
    """
    sx, sy = sec_xy
    if tier == 4:
        apex = (sx, sy + 0.04, 1.75)
        foot_l = (sx - 0.45, sy - 0.14, z0 + 0.01)
        foot_r = (sx + 0.45, sy - 0.14, z0 + 0.01)
        foot_b = (sx, sy + 0.72, z0 + 0.01)
        for fx, fy, _ in (foot_l, foot_r, foot_b):
            pb.add_box((fx, fy, z0 + 0.04), (0.13, 0.13, 0.08), "Mat_Prop_Iron", WROUGHT_IRON_HEX)
        pb.add_beam_between(foot_l, apex, 0.082, 0.082, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between(foot_r, apex, 0.082, 0.082, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between(foot_b, apex, 0.076, 0.076, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
        pb.add_beam_between((sx - 0.25, sy - 0.06, 0.92), (sx + 0.25, sy - 0.06, 0.92), 0.052, 0.052, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
        # Crown clevis + pulley block + hoist rope + forged stone caliper tongs
        pb.add_frustum((apex[0], apex[1], apex[2] + 0.01), 0.075, 0.065, 0.09, 6, "Mat_Prop_Iron", WROUGHT_IRON_HEX)
        pb.add_frustum((sx, sy + 0.02, 1.56), 0.068, 0.068, 0.036, 8, "Mat_Prop_Iron", WROUGHT_IRON_HEX, rot_deg=(0.0, 90.0, 0.0))
        pb.add_box((sx, sy + 0.02, 1.24), (0.024, 0.024, 0.62), "Mat_Prop_Rope", "#C89B62")
        for sgn in (-1.0, 1.0):
            pb.add_beam_between((sx, sy + 0.02, 0.94), (sx + sgn * 0.14, sy + 0.02, 0.78), 0.028, 0.028, "Mat_Prop_Iron", WROUGHT_IRON_HEX, bevel=0.0)
    else:
        # T5 Taller Iron-Strapped Quarry Gantry Sheerlegs (`max_y ~ 2.14u`)
        z_beam = 2.08
        y_f, y_b = sy - 0.36, sy + 0.50
        ym = 0.5 * (y_f + y_b)
        for py in (y_f, y_b):
            fl = (sx - 0.48, py, z0 + 0.02)
            fr = (sx + 0.48, py, z0 + 0.02)
            top = (sx, py, z_beam)
            for fx, fy, _ in (fl, fr):
                pb.add_box((fx, fy, z0 + 0.055), (0.14, 0.14, 0.11), "Mat_Prop_Iron", WROUGHT_IRON_HEX)
            pb.add_beam_between(fl, top, 0.090, 0.090, "Mat_Arch_Timber", HEWN_DARK_TIMBER, bevel=0.0)
            pb.add_beam_between(fr, top, 0.090, 0.090, "Mat_Arch_Timber", HEWN_DARK_TIMBER, bevel=0.0)
            pb.add_beam_between((sx - 0.26, py, 1.12), (sx + 0.26, py, 1.12), 0.056, 0.056, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
            pb.add_box((sx, py, z_beam - 0.04), (0.16, 0.14, 0.12), "Mat_Prop_Iron", WROUGHT_IRON_HEX)

        # Overhead longitudinal gantry beam + diagonal braces + iron strap bands
        g_len = (y_b - y_f) + 0.28
        pb.add_box((sx, ym, z_beam + 0.02), (0.11, g_len, 0.11), "Mat_Arch_Timber", DARK_OAK)
        for sy_band in (y_f, ym, y_b):
            pb.add_box((sx, sy_band, z_beam + 0.02), (0.126, 0.048, 0.126), "Mat_Prop_Iron", WROUGHT_IRON_HEX)
        for sgn_y, py in ((-1.0, y_f), (1.0, y_b)):
            pb.add_beam_between((sx, py, z_beam - 0.28), (sx, py - sgn_y * 0.26, z_beam), 0.048, 0.048, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)

        # Double pulley block, hoist tackle & side hand-winch drum
        pb.add_frustum((sx, sy + 0.06, z_beam - 0.14), 0.076, 0.076, 0.044, 8, "Mat_Prop_Iron", WROUGHT_IRON_HEX, rot_deg=(0.0, 90.0, 0.0))
        for ox_r in (-0.025, 0.025):
            pb.add_box((sx + ox_r, sy + 0.06, 1.46), (0.020, 0.020, 0.96), "Mat_Prop_Rope", "#C89B62")
        pb.add_frustum((sx, sy + 0.06, 1.00), 0.060, 0.060, 0.036, 8, "Mat_Prop_Iron", WROUGHT_IRON_HEX, rot_deg=(0.0, 90.0, 0.0))
        for sgn in (-1.0, 1.0):
            pb.add_beam_between((sx, sy + 0.06, 0.96), (sx + sgn * 0.16, sy + 0.06, 0.78), 0.030, 0.030, "Mat_Prop_Iron", WROUGHT_IRON_HEX, bevel=0.0)
        # Hand-winch drum mounted on rear-right gantry leg
        pb.add_frustum((sx + 0.34, y_b, 0.76), 0.068, 0.068, 0.18, 8, "Mat_Prop_Rope", "#B88A52", rot_deg=(0.0, 90.0, 0.0))
        pb.add_box((sx + 0.46, y_b - 0.08, 0.82), (0.028, 0.18, 0.028), "Mat_Prop_Iron", WROUGHT_IRON_HEX)


def build_stone_storage_t3(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8603)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy, sec_xy = (-0.56, 0.22), (0.56, 0.22)
    _add_canonical_3x3_perimeter_fence(pb, z0=0.012, with_riverstone_blocks=False)

    z0 = 0.015
    z_pri = _add_timber_box_crib(pb, pri_xy[0], pri_xy[1], z0, w=0.90, d=0.82, crib_h=0.24, slatted_floor=False, iron_cornered=False)
    z_sec = _add_timber_box_crib(pb, sec_xy[0], sec_xy[1], z0, w=0.90, d=0.80, crib_h=0.24, slatted_floor=True, iron_cornered=False)

    # Taller corner-post lanterns (`top_z = 1.24u > T2 1.01u`) + mason's upright timber measuring square behind East crib
    pb.add_box((sec_xy[0] + 0.34, sec_xy[1] + 0.38, 0.64), (0.062, 0.062, 1.24), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((sec_xy[0] + 0.14, sec_xy[1] + 0.38, 1.21), (0.44, 0.052, 0.052), "Mat_Arch_Timber", HONEY_OAK)
    pb.add_beam_between((sec_xy[0] + 0.34, sec_xy[1] + 0.38, 0.96), (sec_xy[0] + 0.10, sec_xy[1] + 0.38, 1.21), 0.036, 0.036, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
    pb.add_frustum((sec_xy[0] - 0.02, sec_xy[1] + 0.38, 0.94), 0.010, 0.032, 0.07, 6, "Mat_Prop_Iron", WROUGHT_IRON_HEX)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.25, z0, top_z=1.20, arm_dx=0.09, arm_dy=-0.06, with_stone_foot=False)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.25, z0, top_z=1.20, arm_dx=-0.09, arm_dy=-0.06, with_stone_foot=False)

    sp, ss = _populate_v1_stone_yard_stocks(z_pri, z_sec, tier=3, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T3_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    em.to_object("stone_storage_t3_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_storage_t3", "building", footprint=(3, 3))


def build_stone_storage_t4(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8604)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy, sec_xy = (-0.56, 0.24), (0.56, 0.24)
    _add_cobble_storage_apron(pb, -0.84, 0.84, -1.41, -0.55, z0=0.018, nx=5, ny=3, seed=864)

    z0, f = 0.015, 1.25
    _add_mossy_stone_wall_run(pb, (-f, f), (f, f), z0=z0, wall_h=0.44, seed=21, end_piers=(True, True), with_moss=True)
    _add_mossy_stone_wall_run(pb, (-f, -f), (-f, f), z0=z0, wall_h=0.44, seed=23, end_piers=(True, False), with_moss=True)
    _add_mossy_stone_wall_run(pb, (f, -f), (f, f), z0=z0, wall_h=0.44, seed=25, end_piers=(True, False), with_moss=True)
    _add_mossy_stone_wall_run(pb, (-f, -f), (-0.58, -f), z0=z0, wall_h=0.44, seed=27, end_piers=(False, True), with_moss=True)
    _add_mossy_stone_wall_run(pb, (0.58, -f), (f, -f), z0=z0, wall_h=0.44, seed=29, end_piers=(True, False), with_moss=True)

    z_pri = _add_timber_box_crib(pb, pri_xy[0], pri_xy[1], z0, w=0.92, d=0.82, crib_h=0.23, slatted_floor=True, iron_cornered=True)
    z_sec = _add_timber_box_crib(pb, sec_xy[0], sec_xy[1], z0, w=0.90, d=0.80, crib_h=0.23, slatted_floor=True, iron_cornered=True)
    _add_stone_sheerlegs_hoist(pb, sec_xy=sec_xy, z0=z0, tier=4)

    for idx_l, lx in enumerate((-0.58, 0.58), start=1):
        pier_top = z0 + 0.44 + 0.11
        pb.add_frustum((lx, -f, pier_top + 0.08), 0.055, 0.042, 0.16, 6, "Mat_Prop_Iron", WROUGHT_IRON_HEX)
        pb.add_lantern(em, sockets, f"light_lantern_0{idx_l}", (lx, -f, pier_top + 0.28), iron_hex=WROUGHT_IRON_HEX, scale=0.76)

    sp, ss = _populate_v1_stone_yard_stocks(z_pri, z_sec, tier=4, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T4_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    em.to_object("stone_storage_t4_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_storage_t4", "building", footprint=(3, 3))


def build_stone_storage_t5(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8605)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy, sec_xy = (-0.56, 0.26), (0.56, 0.26)
    _add_t5_paved_yard_floor(pb, seed=8605, accent_hex=STONE_GRIT_DUST)
    _add_t5_stone_and_rail_border(
        pb,
        z0=0.024,
        plinth_h=0.22,
        post_top_z=0.49,
        twin_rails=False,
        with_moss=False,
        stone_bollards=True,
        seed=865,
    )

    z0 = 0.030
    for bx_p, by_p in (pri_xy, sec_xy):
        pb.add_box((bx_p, by_p, z0 + 0.032), (0.94, 0.84, 0.064), "Mat_Arch_Stone", DRESSED_STONE_CAP, bevel=0.015)
        for sy in (-0.26, 0.26):
            pb.add_box((bx_p, by_p + sy, z0 + 0.088), (0.90, 0.11, 0.046), "Mat_Arch_Timber", DARK_OAK)
        for sx in (-0.43, 0.43):
            for sy in (-0.38, 0.38):
                pb.add_box((bx_p + sx, by_p + sy, z0 + 0.125), (0.075, 0.075, 0.12), "Mat_Prop_Iron", WROUGHT_IRON_HEX)
    z_stack = 0.140
    _add_stone_sheerlegs_hoist(pb, sec_xy=sec_xy, z0=z0, tier=5)

    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_01", -0.62, -1.25, z0=0.024, stone_pier_h=0.26)
    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_02", 0.62, -1.25, z0=0.024, stone_pier_h=0.26)

    sp, ss = _populate_v1_stone_yard_stocks(z_stack, z_stack, tier=5, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T5_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    em.to_object("stone_storage_t5_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_storage_t5", "building", footprint=(3, 3))


# ===========================================================================
# 4. GRANARY & BARN (`granary_barn_t1..t5.glb`, `3x3`, replacing `wheat_storage`)
#    Cozy frontier timber Gambrel Barn & loading yard storing `Crop Crates`,
#    `Flour/Feed Sacks`, `Eggs`, `Milk Churns`, and `Artisan Goods` (`Stock_Primary_1..4`)
#    plus `Wool Bundles` & `Woven Cloth` bolts (`Stock_Secondary_1..4`).
#    100% distinct from Cottage & Town Hall: double-slope Gambrel Barn roof,
#    white X-braced double barn doors, upper Hayloft pitching door + Hoist Beam,
#    zero chimney, zero red-terracotta roof, zero clocktower!
# ===========================================================================


def _add_gambrel_barn_roof(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    *,
    z_eave: float,
    z_knuckle: float,
    z_peak: float,
    knuckle_frac: float = 0.44,
    roof_palette: Sequence[str],
    trim_hex: str = BARN_TRIM_CREAM,
    overhang_x: float = 0.10,
    overhang_y: float = 0.11,
) -> None:
    """
    Classic double-slope Gambrel Barn Roof running ridge-wise along Y (front `-Y` gable faces
    forward into the storage yard so the unmistakable 6-point barn-gambrel arch & hayloft door
    face the isometric camera!).
    """
    ym0, ym1 = y0 - overhang_y, y1 + overhang_y
    cy = 0.5 * (ym0 + ym1)
    depth = ym1 - ym0
    half_w = 0.5 * (x1 - x0) + overhang_x
    cx = 0.5 * (x0 + x1)
    xk = half_w * (1.0 - knuckle_frac)

    # Profile points in `(x, z)` from left eave -> left knuckle -> peak -> right knuckle -> right eave
    prof = (
        (cx - half_w, z_eave),
        (cx - xk, z_knuckle),
        (cx, z_peak),
        (cx + xk, z_knuckle),
        (cx + half_w, z_eave),
    )

    box_faces = (
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    )

    # Solid dark timber roof deck + layered gambrel shingle courses on all 4 slopes
    n_bands = max(3, int(round(depth / 0.30)))
    band_d = depth / n_bands
    for seg_i in range(4):
        ax, az = prof[seg_i]
        bx, bz = prof[seg_i + 1]
        dx, dz = bx - ax, bz - az
        slen = max(1e-4, math.hypot(dx, dz))
        nx, nz = -dz / slen, dx / slen
        if nz < 0.0:
            nx, nz = -nx, -nz

        # Sub-deck
        th_d = 0.045
        sub_v = (
            (ax, ym0, az),
            (bx, ym0, bz),
            (bx, ym1, bz),
            (ax, ym1, az),
            (ax + nx * th_d, ym0, az + nz * th_d),
            (bx + nx * th_d, ym0, bz + nz * th_d),
            (bx + nx * th_d, ym1, bz + nz * th_d),
            (ax + nx * th_d, ym1, az + nz * th_d),
        )
        pb.add_solid(sub_v, box_faces, "Mat_Arch_Timber", DARK_OAK)

        for bi in range(n_bands):
            by_a = ym0 + bi * band_d
            by_b = by_a + band_d * 0.96
            th_s = 0.072
            sh_v = (
                (ax + nx * 0.036, by_a, az + nz * 0.036),
                (bx + nx * 0.036, by_a, bz + nz * 0.036),
                (bx + nx * 0.036, by_b, bz + nz * 0.036),
                (ax + nx * 0.036, by_b, az + nz * 0.036),
                (ax + nx * th_s, by_a, az + nz * th_s),
                (bx + nx * th_s, by_a, bz + nz * th_s),
                (bx + nx * th_s, by_b, bz + nz * th_s),
                (ax + nx * th_s, by_b, az + nz * th_s),
            )
            col = roof_palette[(seg_i + bi) % len(roof_palette)]
            pb.add_solid(sh_v, box_faces, "Mat_Arch_Roof", col, jitter=0.009)

    # Crisp cream-painted front & rear gambrel bargeboard trim arches + ridge beam
    for gy in (ym0 + 0.025, ym1 - 0.025):
        for seg_i in range(4):
            ax, az = prof[seg_i]
            bx, bz = prof[seg_i + 1]
            pb.add_beam_between((ax, gy, az + 0.035), (bx, gy, bz + 0.035), 0.056, 0.068, "Mat_Arch_Timber", trim_hex, bevel=0.004)
    pb.add_box((cx, cy, z_peak + 0.058), (0.11, depth + 0.02, 0.068), "Mat_Arch_Roof", roof_palette[0], bevel=0.006)


def _add_gambrel_barn_structure(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    *,
    tier: int,
    x0: float = -1.28,
    x1: float = 1.28,
    y0: float = 0.26,
    y1: float = 1.30,
    z0: float = 0.015,
) -> float:
    """
    True Human-Scale Frontier Gambrel Barn (`T2..T5`) tucked along the rear (`+Y`) of the `3x3` yard:
      - Wall eaves: `1.56u (T2) -> 1.62u (T3) -> 1.68u (T4) -> 1.72u (T5)`
      - Gambrel ridges: `2.32u (T2) < 2.62u (T3) < 2.90u (T4) < 3.18u (T5, w/ ridge-vent cupola)`
      - Centered X-braced double barn doors `0.98u..1.06u W x 1.42u..1.50u H` with broad timber/stone
        loading ramp sloping smoothly down to the unobstructed `0.84u`-wide central aisle!
      - Upper Hayloft pitching door with golden hay bale & projecting Hoist Beam + pulley
      - Side & loft `Emissive_Window` panes + exported `light_window_*` sockets on `T4..T5`!
    Returns `wall_z0`.
    """
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d = x1 - x0, y1 - y0
    if tier == 2:
        wall_pal = (MILLED_CEDAR_MID, MILLED_CEDAR_LIGHT, MILLED_CEDAR_DARK)
        roof_pal = BARN_THATCH_SHINGLE
        trim_col = MILLED_CEDAR_LIGHT
    elif tier == 3:
        wall_pal = BARN_TIMBER_RUSSET
        roof_pal = BARN_CEDAR_ROOF
        trim_col = BARN_TRIM_CREAM
    elif tier == 4:
        wall_pal = BARN_ESTATE_CHESTNUT
        roof_pal = BARN_SLATE_BLUE
        trim_col = BARN_TRIM_CREAM
    else:
        wall_pal = BARN_ESTATE_CHESTNUT
        roof_pal = BARN_DEEP_SLATE
        trim_col = BARN_TRIM_CREAM

    plinth_h = {2: 0.065, 3: 0.090, 4: 0.145, 5: 0.175}[tier]
    plinth_mat = "Mat_Arch_Timber" if tier == 2 else "Mat_Arch_Plinth"
    plinth_col = HEWN_DARK_TIMBER if tier == 2 else FIELDSTONE_RIVER_TONES[0]
    pb.add_box((cx, cy, z0 + plinth_h * 0.5), (w + 0.05, d + 0.05, plinth_h), plinth_mat, plinth_col, bevel=0.012)

    wall_z0 = z0 + plinth_h
    z_eave = {2: 1.56, 3: 1.62, 4: 1.68, 5: 1.72}[tier]
    z_knuckle = {2: 1.98, 3: 2.18, 4: 2.38, 5: 2.46}[tier]
    z_peak = {2: 2.23, 3: 2.53, 4: 2.81, 5: 2.83}[tier]

    # Main vertical board-and-batten barn hull + corner trim pilasters
    wall_h = z_eave - wall_z0
    pb.add_box((cx, cy, wall_z0 + wall_h * 0.5), (w, d, wall_h), "Mat_Arch_Timber", wall_pal[0])
    for bx in (-w * 0.40, -w * 0.30, w * 0.30, w * 0.40):
        pb.add_box((cx + bx, y0 - 0.012, wall_z0 + wall_h * 0.5), (0.036, 0.024, wall_h * 0.96), "Mat_Arch_Timber", wall_pal[2])
    for sy_b in (-d * 0.28, 0.0, d * 0.28):
        for sx_side in (x0 - 0.012, x1 + 0.012):
            pb.add_box((sx_side, cy + sy_b, wall_z0 + wall_h * 0.5), (0.024, 0.036, wall_h * 0.96), "Mat_Arch_Timber", wall_pal[2])
    for sx_c in (x0 + 0.035, x1 - 0.035):
        for sy_c in (y0 + 0.035, y1 - 0.035):
            pb.add_box((sx_c, sy_c, wall_z0 + wall_h * 0.5), (0.088, 0.088, wall_h + 0.02), "Mat_Arch_Timber", trim_col)

    # Gambrel upper gable wall infill (`z_eave -> z_knuckle -> z_peak`)
    half_w = w * 0.5
    xk = half_w * 0.56
    gable_verts = (
        (cx - half_w, y0, z_eave),
        (cx + half_w, y0, z_eave),
        (cx + xk, y0, z_knuckle),
        (cx, y0, z_peak),
        (cx - xk, y0, z_knuckle),
        (cx - half_w, y1, z_eave),
        (cx + half_w, y1, z_eave),
        (cx + xk, y1, z_knuckle),
        (cx, y1, z_peak),
        (cx - xk, y1, z_knuckle),
    )
    gable_faces = (
        (0, 4, 3, 2, 1),
        (5, 6, 7, 8, 9),
        (0, 1, 6, 5),
        (1, 2, 7, 6),
        (2, 3, 8, 7),
        (3, 4, 9, 8),
        (4, 0, 5, 9),
    )
    pb.add_solid(gable_verts, gable_faces, "Mat_Arch_Timber", wall_pal[1])

    # Double Gambrel Roof (`overhang_x=0.09`, `overhang_y=0.09` -> strictly inside `[-1.44, +1.44]`)
    _add_gambrel_barn_roof(
        pb,
        x0,
        x1,
        y0,
        y1,
        z_eave=z_eave,
        z_knuckle=z_knuckle,
        z_peak=z_peak,
        roof_palette=roof_pal,
        trim_hex=trim_col,
        overhang_x=0.09,
        overhang_y=0.09,
    )

    # True Human-Scale Centered X-Braced Double Barn Doors (`0.98u..1.06u W x 1.42u..1.50u H`)
    door_w = {2: 0.98, 3: 1.00, 4: 1.03, 5: 1.06}[tier]
    door_h = {2: 1.42, 3: 1.44, 4: 1.47, 5: 1.50}[tier]
    dz_mid = wall_z0 + door_h * 0.5
    # Bold surround casing + dark recessed center threshold seam
    pb.add_box((cx, y0 - 0.018, dz_mid), (door_w + 0.11, 0.046, door_h + 0.07), "Mat_Arch_Timber", trim_col)
    pb.add_box((cx, y0 - 0.024, dz_mid), (door_w - 0.02, 0.044, door_h - 0.02), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
    for sgn in (-1.0, 1.0):
        leaf_w = door_w * 0.475
        lx = cx + sgn * (door_w * 0.252)
        pb.add_box((lx, y0 - 0.036, dz_mid), (leaf_w, 0.032, door_h - 0.02), "Mat_Arch_Timber", wall_pal[0])
        # Perimeter leaf stiles + mid rail + crisp cream X-brace diagonals on both upper & lower halves!
        pb.add_box((lx, y0 - 0.046, dz_mid), (leaf_w * 0.94, 0.016, 0.042), "Mat_Arch_Timber", trim_col)
        for z_lo, z_hi in ((wall_z0 + 0.05, dz_mid - 0.02), (dz_mid + 0.02, wall_z0 + door_h - 0.05)):
            pb.add_beam_between(
                (lx - leaf_w * 0.42, y0 - 0.050, z_lo),
                (lx + leaf_w * 0.42, y0 - 0.050, z_hi),
                0.034,
                0.018,
                "Mat_Arch_Timber",
                trim_col,
                bevel=0.0,
            )
            pb.add_beam_between(
                (lx + leaf_w * 0.42, y0 - 0.050, z_lo),
                (lx - leaf_w * 0.42, y0 - 0.050, z_hi),
                0.034,
                0.018,
                "Mat_Arch_Timber",
                trim_col,
                bevel=0.0,
            )
        hinge_mat = "Mat_Prop_Brass" if tier == 5 else "Mat_Prop_Iron"
        hinge_col = GOLD_BRASS if tier == 5 else WROUGHT_IRON_HEX
        if tier >= 3:
            for hz in (wall_z0 + 0.22, wall_z0 + door_h - 0.22):
                pb.add_box((cx + sgn * (door_w * 0.41), y0 - 0.054, hz), (0.16, 0.020, 0.032), hinge_mat, hinge_col)

    # Broad Timber / Stone Loading Ramp sloping smoothly from barn threshold (`y0`) down to central aisle (`y = +0.04`)
    ramp_w = 0.80
    ramp_y0, ramp_y1 = 0.04, y0
    ramp_len = max(0.16, ramp_y1 - ramp_y0)
    ramp_h = max(0.05, wall_z0 - z0)
    ramp_pitch = math.degrees(math.atan2(ramp_h - 0.02, ramp_len))
    ramp_ym = 0.5 * (ramp_y0 + ramp_y1)
    ramp_zm = z0 + ramp_h * 0.46
    if tier >= 4:
        for sgn_c in (-1.0, 1.0):
            pb.add_box(
                (cx + sgn_c * (ramp_w * 0.5 + 0.04), ramp_ym, ramp_zm),
                (0.08, ramp_len, ramp_h * 0.85),
                "Mat_Arch_Stone",
                DRESSED_STONE_CAP,
            )
    n_planks = 4
    for kp in range(n_planks):
        t_p = (kp + 0.5) / n_planks
        py_k = ramp_y0 + t_p * ramp_len
        pz_k = z0 + 0.016 + t_p * (ramp_h - 0.022)
        pb.add_box(
            (cx, py_k, pz_k),
            (ramp_w, (ramp_len / n_planks) * 0.90, 0.028),
            "Mat_Arch_Timber",
            MILLED_CEDAR_LIGHT if kp % 2 == 0 else MILLED_CEDAR_MID,
            rot_deg=(ramp_pitch, 0.0, 0.0),
        )

    # Upper Hayloft Pitching Door (`z_eave..z_knuckle`) + Golden Hay + Projecting Hoist Beam & Pulley!
    loft_z0 = z_eave + 0.04
    loft_h = {2: 0.36, 3: 0.46, 4: 0.52, 5: 0.54}[tier]
    loft_w = {2: 0.42, 3: 0.46, 4: 0.50, 5: 0.52}[tier]
    pb.add_box((cx, y0 - 0.020, loft_z0 + loft_h * 0.5), (loft_w + 0.09, 0.042, loft_h + 0.08), "Mat_Arch_Timber", trim_col)
    pb.add_box((cx, y0 - 0.028, loft_z0 + loft_h * 0.5), (loft_w - 0.02, 0.032, loft_h - 0.02), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
    pb.add_box((cx, y0 - 0.060, loft_z0 + 0.065), (loft_w * 0.82, 0.12, 0.12), "Mat_Prop_Wheat", HAY_BALE_TONES[0], bevel=0.012)
    for sgn in (-1.0, 1.0):
        pb.add_box(
            (cx + sgn * (loft_w * 0.5 + 0.11), y0 - 0.036, loft_z0 + loft_h * 0.5),
            (0.16, 0.026, loft_h - 0.02),
            "Mat_Arch_Timber",
            wall_pal[2],
        )

    # Projecting Hayloft Hoist Beam (`y >= +0.02`, keeping `Three.js tz >= +0.02` 100% clear!)
    beam_z = z_peak - 0.14
    pb.add_box((cx, y0 - 0.08, beam_z), (0.085, 0.32, 0.085), "Mat_Arch_Timber", DARK_OAK)
    pulley_mat = "Mat_Prop_Brass" if tier == 5 else "Mat_Prop_Iron"
    pulley_col = GOLD_BRASS if tier == 5 else WROUGHT_IRON_HEX
    pb.add_frustum((cx, y0 - 0.18, beam_z - 0.07), 0.062, 0.062, 0.030, 8, pulley_mat, pulley_col, rot_deg=(0.0, 90.0, 0.0))
    pb.add_box((cx, y0 - 0.18, beam_z - 0.19), (0.024, 0.024, 0.22), "Mat_Prop_Rope", "#C89B62")

    # Side horizontal slatted breather vents + glowing `Emissive_Window` & `light_window_*` sockets on `T4..T5`
    win_z = wall_z0 + wall_h * 0.58
    for idx_w, sx_v in enumerate((x0 - 0.018, x1 + 0.018), start=1):
        if tier >= 4:
            em.add_box((sx_v, cy, win_z), (0.026, 0.34, 0.32), "Emissive_Window")
            sockets[f"light_window_0{idx_w}"] = (sx_v, cy, win_z)
        pb.add_box((sx_v, cy, win_z), (0.044, 0.38, 0.042), "Mat_Arch_Timber", trim_col)
        pb.add_box((sx_v, cy, win_z + 0.16), (0.048, 0.40, 0.040), "Mat_Arch_Timber", trim_col)
        pb.add_box((sx_v, cy, win_z - 0.16), (0.048, 0.40, 0.040), "Mat_Arch_Timber", trim_col)

    if tier == 5:
        # Upper front gambrel loft transom window panes flanking the hayloft door
        transom_z = loft_z0 + loft_h * 0.52
        for sgn_t in (-1.0, 1.0):
            tx_w = cx + sgn_t * 0.64
            pb.add_box((tx_w, y0 - 0.018, transom_z), (0.24, 0.036, 0.24), "Mat_Arch_Timber", trim_col)
            em.add_box((tx_w, y0 - 0.028, transom_z), (0.17, 0.022, 0.17), "Emissive_Window")
        sockets["light_window_03"] = (cx, y0 - 0.04, transom_z)

        # Louvered wooden Barn Ridge-Vent Cupola (`max_y = 3.18u` — strictly a barn breather, zero clocktower!)
        cup_z0 = z_peak + 0.04
        pb.add_box((cx, cy + 0.02, cup_z0 + 0.10), (0.34, 0.34, 0.20), "Mat_Arch_Timber", trim_col)
        pb.add_box((cx, cy + 0.02, cup_z0 + 0.10), (0.25, 0.36, 0.13), "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((cx, cy + 0.02, cup_z0 + 0.255), 0.27, 0.03, 0.11, 4, "Mat_Arch_Roof", roof_pal[0], phase_rad=math.pi / 4.0)

    return wall_z0


def _add_side_porch_leanto_bays(
    pb: PartBuilder,
    *,
    tier: int,
    barn_y0: float,
    z0: float,
    stone_piers: bool = False,
    iron_brackets: bool = False,
) -> tuple[float, float, tuple[float, float], tuple[float, float]]:
    """
    Sheltered West (`x in [-1.38, -0.46]`) & East (`x in [+0.46, +1.38]`) side cargo decks and
    pitched timber side-porch lean-to awnings (`front eave >= 1.53u..1.60u >= 1.52u`) flanking
    the `0.86u`-wide unobstructed central aisle (`x in [-0.43, +0.43]`)!
    Returns `(z_pri, z_sec, pri_xy, sec_xy)`.
    """
    roof_pal = {
        2: BARN_THATCH_SHINGLE,
        3: BARN_CEDAR_ROOF,
        4: BARN_SLATE_BLUE,
        5: BARN_DEEP_SLATE,
    }[tier]
    z_front_eave = {2: 1.53, 3: 1.55, 4: 1.57, 5: 1.60}[tier]
    z_ledger = z_front_eave + 0.20

    deck_cy = -0.49
    deck_w, deck_d = 0.82, 1.24
    pri_xy = (-0.91, deck_cy)
    sec_xy = (0.91, deck_cy)

    z_decks: list[float] = []
    for sgn in (-1.0, 1.0):
        cx = sgn * 0.91
        # Raised slatted honey-cedar cargo deck (`|x| in [0.50, 1.32]`, `y in [-1.11, +0.13]`)
        if stone_piers:
            pier_h = 0.082
            for sx_p in (-deck_w * 0.38, deck_w * 0.38):
                for sy_p in (-deck_d * 0.40, 0.0, deck_d * 0.40):
                    pb.add_box(
                        (cx + sx_p, deck_cy + sy_p, z0 + pier_h * 0.5),
                        (0.15, 0.15, pier_h),
                        "Mat_Arch_Stone",
                        FIELDSTONE_RIVER_TONES[0],
                        bevel=0.010,
                    )
            base_z = z0 + pier_h
        else:
            base_z = z0

        for sy_s in (-deck_d * 0.40, 0.0, deck_d * 0.40):
            pb.add_box((cx, deck_cy + sy_s, base_z + 0.020), (deck_w * 0.95, 0.085, 0.040), "Mat_Arch_Timber", DARK_OAK)
        for k in range(5):
            sx_k = cx - deck_w * 0.39 + k * (deck_w * 0.78 / 4.0)
            pb.add_box(
                (sx_k, deck_cy, base_z + 0.054),
                (0.140, deck_d, 0.028),
                "Mat_Arch_Timber",
                MILLED_CEDAR_LIGHT if k % 2 == 0 else MILLED_CEDAR_MID,
            )
        deck_z = base_z + 0.068
        if iron_brackets:
            for sx_c in (-deck_w * 0.45, deck_w * 0.45):
                for sy_c in (-deck_d * 0.46, deck_d * 0.46):
                    pb.add_box((cx + sx_c, deck_cy + sy_c, deck_z + 0.032), (0.068, 0.068, 0.085), "Mat_Prop_Iron", WROUGHT_IRON_HEX)
        z_decks.append(deck_z)

        # Pitched Timber Side-Porch Lean-To Awning (`|x| in [0.44, 1.40]`, `y in [-1.17, barn_y0 + 0.02]`)
        # Notice: Rear attaches to barn wall ledger (`barn_y0`) with ZERO inner post near the barn doors!
        x_in = sgn * 0.50
        x_out = sgn * 1.33
        y_front = -1.11
        for px_p, py_p, z_top_p in (
            (x_in, y_front, z_front_eave),
            (x_out, y_front, z_front_eave),
            (x_out, -0.44, 0.5 * (z_front_eave + z_ledger)),
        ):
            if stone_piers:
                pb.add_box((px_p, py_p, z0 + 0.055), (0.14, 0.14, 0.11), "Mat_Arch_Stone", DRESSED_STONE_CAP)
                p_z0 = z0 + 0.11
            else:
                p_z0 = z0
            p_h = z_top_p - p_z0
            pb.add_box((px_p, py_p, p_z0 + p_h * 0.5), (0.086, 0.086, p_h), "Mat_Arch_Timber", DARK_OAK)

        # Front header beam (`z_front_eave >= 1.53u >= 1.52u`) + rear barn ledger + side rafters & knee braces
        xm_p = sgn * 0.92
        pw_span = 0.94
        pb.add_box((xm_p, y_front, z_front_eave + 0.01), (pw_span, 0.072, 0.072), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((xm_p, barn_y0 - 0.02, z_ledger - 0.02), (pw_span, 0.072, 0.072), "Mat_Arch_Timber", DARK_OAK)
        for rx_p in (x_in, xm_p, x_out):
            pb.add_beam_between(
                (rx_p, barn_y0, z_ledger),
                (rx_p, y_front - 0.05, z_front_eave + 0.02),
                0.054,
                0.062,
                "Mat_Arch_Timber",
                DARK_OAK,
                bevel=0.0,
            )
        # Front knee-braces (keeping `|x| >= 0.45` strictly outside the `0.86u` central aisle!)
        brace_mat = "Mat_Prop_Iron" if iron_brackets else "Mat_Arch_Timber"
        brace_col = WROUGHT_IRON_HEX if iron_brackets else HONEY_OAK
        pb.add_beam_between((x_in, y_front, z_front_eave - 0.24), (x_in + sgn * 0.22, y_front, z_front_eave), 0.042, 0.042, brace_mat, brace_col, bevel=0.0)
        pb.add_beam_between((x_out, y_front, z_front_eave - 0.26), (x_out, y_front + 0.26, z_front_eave + 0.03), 0.042, 0.042, brace_mat, brace_col, bevel=0.0)

        # Layered pitched shingle courses sloping forward from `barn_y0 + 0.02` (`z_ledger + 0.03`) to `y_front - 0.06` (`z_front_eave + 0.02`)
        y_hi = barn_y0 + 0.02
        y_lo = y_front - 0.06
        dy_s = y_lo - y_hi
        dz_s = (z_front_eave + 0.02) - (z_ledger + 0.03)
        pitch_deg = -math.degrees(math.atan2(dz_s, abs(dy_s)))
        slope_l = math.hypot(dy_s, dz_s)
        ym_r = 0.5 * (y_hi + y_lo)
        zm_r = 0.5 * ((z_ledger + 0.03) + (z_front_eave + 0.02))
        pb.add_box((xm_p, ym_r, zm_r), (pw_span, slope_l, 0.034), "Mat_Arch_Timber", DARK_OAK, rot_deg=(pitch_deg, 0.0, 0.0))
        n_courses = 4
        for ci in range(n_courses):
            t0 = ci / n_courses
            t1 = (ci + 0.96) / n_courses
            tm = 0.5 * (t0 + t1)
            yc = y_hi + tm * dy_s
            zc = (z_ledger + 0.055) + tm * dz_s
            pb.add_box(
                (xm_p, yc, zc),
                (pw_span + 0.02, (slope_l / n_courses) * 0.96, 0.034),
                "Mat_Arch_Roof",
                roof_pal[ci % len(roof_pal)],
                rot_deg=(pitch_deg, 0.0, 0.0),
                jitter=0.008,
            )

    return z_decks[0], z_decks[1], pri_xy, sec_xy


def _add_granary_forecourt_border_and_aisle(
    pb: PartBuilder,
    *,
    tier: int,
    barn_y0: float,
    z0: float = 0.015,
) -> None:
    """
    Wraps the outer `3x3` forecourt (`±1.39u`, `y in [-1.38, barn_y0]`) while keeping a wide
    unobstructed `0.86u` central aisle (`x in [-0.43, +0.43]`, `y in [-1.44, +0.04]`, `z_top <= 0.032u`)!
    """
    # Flush central walkway (`x in [-0.38, +0.38]`, `y in [-1.40, +0.02]`, `z_top <= 0.032u`)
    if tier <= 3:
        pb.add_box((0.0, -0.69, 0.016), (0.76, 1.42, 0.016), "Mat_GroundNoOutline_Stone", CHAFF_GOLD_DUST if tier == 2 else SLATE_STONE_PALETTE[3])
        for kp in range(7):
            py_k = -1.30 + kp * 0.21
            pb.add_box((0.0, py_k, 0.022), (0.72, 0.13, 0.014), "Mat_Arch_Timber", MILLED_CEDAR_MID if kp % 2 == 0 else MILLED_CEDAR_LIGHT)
    elif tier == 4:
        _add_cobble_storage_apron(pb, -0.39, 0.39, -1.41, 0.02, z0=0.008, nx=3, ny=6, seed=924)

    fx = 1.39
    fy_f = -1.38
    gw = 0.56  # Wide `1.12u` front gateway (`[-0.56, +0.56]`)
    if tier == 2:
        bh = 0.082
        for (ax, ay), (bx, by) in (
            ((-fx, fy_f), (-fx, barn_y0)),
            ((fx, fy_f), (fx, barn_y0)),
            ((-fx, fy_f), (-gw, fy_f)),
            ((gw, fy_f), (fx, fy_f)),
        ):
            dx, dy = bx - ax, by - ay
            slen = math.hypot(dx, dy)
            yaw = math.degrees(math.atan2(dy, dx))
            pb.add_box((0.5 * (ax + bx), 0.5 * (ay + by), z0 + bh * 0.5), (slen + 0.06, 0.09, bh), "Mat_Arch_Timber", HEWN_DARK_TIMBER, rot_deg=(0.0, 0.0, yaw))
    elif tier in (3, 4):
        posts = (
            (-fx, barn_y0),
            (-fx, -0.56),
            (-fx, fy_f),
            (-gw, fy_f),
            (gw, fy_f),
            (fx, fy_f),
            (fx, -0.56),
            (fx, barn_y0),
        )
        for idx_p, (px, py) in enumerate(posts):
            if tier == 4:
                pb.add_box((px, py, z0 + 0.055), (0.15, 0.15, 0.11), "Mat_Arch_Stone", FIELDSTONE_RIVER_TONES[idx_p % len(FIELDSTONE_RIVER_TONES)])
            pb.add_box((px, py, z0 + 0.28), (0.085, 0.085, 0.52), "Mat_Prop_Log", DARK_OAK)
        for (ax, ay), (bx, by) in (
            ((-fx, fy_f), (-fx, barn_y0)),
            ((fx, fy_f), (fx, barn_y0)),
            ((-fx, fy_f), (-gw, fy_f)),
            ((gw, fy_f), (fx, fy_f)),
        ):
            for rz, rcol in ((0.21, MILLED_CEDAR_DARK), (0.42, MILLED_CEDAR_MID)):
                pb.add_beam_between((ax, ay, z0 + rz), (bx, by, z0 + rz), 0.048, 0.052, "Mat_Arch_Timber", rcol, bevel=0.0)
    else:
        # T5 mossy stone plinth + twin cedar rail border along outer `±1.39u` forecourt
        for seg_i, ((ax, ay), (bx, by)) in enumerate((
            ((-fx, fy_f), (-fx, barn_y0)),
            ((fx, fy_f), (fx, barn_y0)),
            ((-fx, fy_f), (-0.58, fy_f)),
            ((0.58, fy_f), (fx, fy_f)),
        )):
            dx, dy = bx - ax, by - ay
            slen = math.hypot(dx, dy)
            yaw = math.degrees(math.atan2(dy, dx))
            mx, my = 0.5 * (ax + bx), 0.5 * (ay + by)
            pb.add_box((mx, my, z0 + 0.09), (slen, 0.14, 0.18), "Mat_Arch_Stone", SLATE_STONE_PALETTE[seg_i % len(SLATE_STONE_PALETTE)], rot_deg=(0.0, 0.0, yaw))
            pb.add_box((mx, my, z0 + 0.195), (slen * 0.99, 0.16, 0.032), "Mat_Arch_Stone", DRESSED_STONE_CAP, rot_deg=(0.0, 0.0, yaw))
            for rz, rcol in ((0.33, MILLED_CEDAR_MID), (0.48, MILLED_CEDAR_LIGHT)):
                pb.add_box((mx, my, z0 + rz), (slen, 0.062, 0.052), "Mat_Arch_Timber", rcol, rot_deg=(0.0, 0.0, yaw))
        for px, py in ((-fx, fy_f), (-fx, -0.56), (fx, fy_f), (fx, -0.56)):
            pb.add_box((px, py, z0 + 0.27), (0.12, 0.12, 0.52), "Mat_Arch_Timber", DARK_OAK)


def _populate_v1_granary_barn_stocks(
    z_primary: float,
    z_secondary: float,
    *,
    tier: int,
    primary_xy: tuple[float, float] = (-0.91, -0.49),
    secondary_xy: tuple[float, float] = (0.91, -0.49),
) -> tuple[list[PartBuilder], list[PartBuilder]]:
    """
    `Stock_Primary_1..4` (West `-X` Sheltered Bay, `x in [-1.38, -0.46]`):
      Crop Produce Crates + Flour & Feed Sacks + Milk Churns + Egg Baskets + Cheese Wheels!
    `Stock_Secondary_1..4` (East `+X` Sheltered Bay, `x in [+0.46, +1.38]`):
      Fluffy cinched Cream Wool Bundles + Woven Cloth bolts + Egg Basket & Flour Sack!
    """
    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=910 + tier * 5)
    ss = create_isolated_stock_builders("Stock_Secondary", 4, base_seed=950 + tier * 5)

    px, py = primary_xy
    # Stage 1 (`sp[0]`): Overflowing Crop Produce Crates (rear-west bay under porch)
    _add_harvest_produce_crate(sp[0], px - 0.18, py + 0.34, z_primary, yaw_deg=3.0, kind="orange", scale=0.82)
    _add_harvest_produce_crate(sp[0], px + 0.18, py + 0.34, z_primary, yaw_deg=-4.0, kind="greens", scale=0.82)

    # Stage 2 (`sp[1]`): Plump tied Flour Sack & Animal Feed Sack (mid-west bay)
    _add_tied_grain_or_flour_sack(sp[1], px - 0.18, py - 0.02, z_primary, kind="flour", yaw_deg=12.0, scale=0.92)
    _add_tied_grain_or_flour_sack(sp[1], px + 0.16, py - 0.04, z_primary, kind="feed", yaw_deg=-15.0, scale=0.90)

    # Stage 3 (`sp[2]`): Dairy Milk Churn + Wicker Egg Basket (front-west bay)
    _add_milk_churn(sp[2], px + 0.17, py - 0.38, z_primary, brass_trim=(tier >= 5), scale=0.88)
    _add_egg_basket(sp[2], px - 0.17, py - 0.36, z_primary, scale=0.88)

    # Stage 4 (`sp[3]`): Stacked Golden Corn/Wheat Crate + Artisan Cheese Wheels (`T3+`)
    _add_harvest_produce_crate(sp[3], px + 0.16, py + 0.34, z_primary + 0.165, yaw_deg=86.0, kind="gold", scale=0.78)
    if tier >= 3:
        _add_cheese_wheel_stack(sp[3], px - 0.16, py + 0.33, z_primary + 0.168, scale=0.88)
    else:
        _add_harvest_produce_crate(sp[3], px - 0.16, py + 0.33, z_primary + 0.165, yaw_deg=4.0, kind="mixed", scale=0.76)

    # East Bay (`Stock_Secondary_1..4`, `x in [+0.46, +1.38]`): Wool Bundles + Cloth Bolts + Eggs & Flour!
    sx, sy = secondary_xy
    add_universal_wool_bundle(ss[0], sx - 0.16, sy + 0.34, z_secondary, yaw_deg=-3.5, scale=0.84, detailed=False)
    add_universal_wool_bundle(ss[0], sx + 0.16, sy + 0.34, z_secondary, yaw_deg=4.0, scale=0.84, detailed=False)

    _add_tied_grain_or_flour_sack(ss[1], sx - 0.17, sy - 0.02, z_secondary, kind="flour", yaw_deg=-10.0, scale=0.90)
    add_universal_wool_bundle(ss[1], sx + 0.16, sy - 0.02, z_secondary, yaw_deg=-4.0, scale=0.84, detailed=False)

    _add_egg_basket(ss[2], sx - 0.17, sy - 0.38, z_secondary, scale=0.86)
    _add_woven_cloth_bolt(ss[2], sx + 0.15, sy - 0.36, z_secondary, color_hex=CLOTH_BOLT_COLORS[0], yaw_deg=6.0, length=0.31, r=0.064)

    if tier <= 2:
        add_universal_wool_bundle(ss[3], sx, sy + 0.34, z_secondary + 0.185, yaw_deg=86.0, scale=0.82, detailed=False)
    else:
        _add_woven_cloth_bolt(ss[3], sx - 0.13, sy + 0.34, z_secondary + 0.188, color_hex=CLOTH_BOLT_COLORS[1], yaw_deg=-4.0, length=0.32, r=0.066)
        _add_woven_cloth_bolt(ss[3], sx + 0.14, sy + 0.34, z_secondary + 0.188, color_hex=CLOTH_BOLT_COLORS[2], yaw_deg=4.0, length=0.32, r=0.066)
        if tier >= 5:
            _add_woven_cloth_bolt(ss[3], sx + 0.01, sy + 0.34, z_secondary + 0.312, color_hex=CLOTH_BOLT_COLORS[3], yaw_deg=88.0, length=0.31, r=0.064)

    return sp, ss


def build_granary_barn_t1(out_dir: str) -> AssetExportRecord:
    """
    T1 Granary & Barn: Open `3x3` pioneer yard with central plank/gravel walkway (`x in [-0.41, +0.41]`),
    BOTH West `Stock_Primary_1..4` and East `Stock_Secondary_1..4` (eggs, wool, cloth, flour) elevated
    on raised timber plank duckboards (`z_deck = 0.082u`, NEVER bare dirt!), sheltered under an expanded
    pitched pioneer timber-pole & canvas rain-tarp (`valance = 1.50u >= 1.48u`, `max_y ~ 1.78u`).
    """
    clear_scene()
    pb = PartBuilder(seed=9201)

    z0 = 0.015
    # Flush central gravel & cross-plank walkway (`x in [-0.38, +0.38]`, `z_top = 0.028u`)
    pb.add_box((0.0, -0.10, 0.015), (0.76, 2.36, 0.014), "Mat_GroundNoOutline_Stone", CHAFF_GOLD_DUST)
    for kp in range(8):
        py_k = -1.12 + kp * 0.29
        pb.add_box((0.0, py_k, 0.021), (0.72, 0.14, 0.014), "Mat_Arch_Timber", MILLED_CEDAR_MID if kp % 2 == 0 else MILLED_CEDAR_LIGHT)

    # Raised West (`cx = -0.90`) & East (`cx = +0.90`) Timber Plank Duckboards (`y in [-0.88, +0.88]`)
    deck_w, deck_d, deck_cy = 0.84, 1.76, 0.00
    for sgn in (-1.0, 1.0):
        cx = sgn * 0.90
        for sy_s in (-0.70, 0.0, 0.70):
            pb.add_round_log(
                (cx - deck_w * 0.46, deck_cy + sy_s, z0 + 0.022),
                (cx + deck_w * 0.46, deck_cy + sy_s, z0 + 0.022),
                0.024,
                "Mat_Arch_Timber",
                DARK_OAK,
                CEDAR_PLANK,
                sides=6,
            )
        for k in range(5):
            px_k = cx - deck_w * 0.39 + k * (deck_w * 0.78 / 4.0)
            pb.add_box(
                (px_k, deck_cy, z0 + 0.054),
                (0.145, deck_d, 0.026),
                "Mat_Arch_Timber",
                MILLED_CEDAR_LIGHT if k % 2 == 0 else MILLED_CEDAR_MID,
            )
        # Low slatted rear windbreak screen behind each duckboard (`y = +0.93`)
        for rz in (0.20, 0.42):
            pb.add_box((cx, 0.93, rz), (deck_w, 0.042, 0.082), "Mat_Arch_Timber", MILLED_CEDAR_MID)
    z_deck = z0 + 0.067

    # Expanded Pitched Pioneer Timber-Pole & Canvas Rain-Tarp (`valance >= 1.50u >= 1.48u`, `max_y ~ 1.78u`)
    # 8 poles strictly outside the `0.82u` central walkway (`|x| in {0.46, 1.35}`)
    z_eave = 1.57
    z_aisle_col = 1.69
    z_ridge = 1.76
    y_f, y_b = -0.92, 0.94
    for py in (y_f, y_b):
        for sgn in (-1.0, 1.0):
            pb.add_round_log((sgn * 1.35, py, z0), (sgn * 1.35, py, z_eave), 0.048, "Mat_Arch_Timber", DARK_OAK, CEDAR_PLANK, sides=7)
            pb.add_round_log((sgn * 0.46, py, z0), (sgn * 0.46, py, z_aisle_col), 0.048, "Mat_Arch_Timber", DARK_OAK, CEDAR_PLANK, sides=7)
            # Transverse rafter pole from outer eave up to central ridge
            pb.add_round_log((sgn * 1.40, py, z_eave - 0.01), (0.0, py, z_ridge), 0.038, "Mat_Arch_Timber", WARM_OAK, CEDAR_PLANK, sides=6)
        # High collar tie across central walkway (`z = 1.66u`)
        pb.add_beam_between((-0.46, py, 1.65), (0.46, py, 1.65), 0.042, 0.046, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)

    # Longitudinal eave & ridge poles (`y in [-0.98, +1.00]`)
    for px_l, pz_l in ((-1.35, z_eave), (-0.46, z_aisle_col), (0.0, z_ridge), (0.46, z_aisle_col), (1.35, z_eave)):
        pb.add_round_log((px_l, y_f - 0.06, pz_l), (px_l, y_b + 0.06, pz_l), 0.038, "Mat_Arch_Timber", DARK_OAK, CEDAR_PLANK, sides=6)

    # Twin pitched pioneer cream canvas rain-tarp slopes (`Mat_Prop_Canvas`) + Hanging Valance (`bottom = 1.50u >= 1.48u`!)
    ty0, ty1 = y_f - 0.06, y_b + 0.06
    pb.add_canvas_tarp(
        [(-1.40, ty0, z_eave), (0.0, ty0, z_ridge + 0.015), (0.0, ty1, z_ridge + 0.015), (-1.40, ty1, z_eave)],
        "Mat_Prop_Canvas",
        BARN_TRIM_CREAM,
        sag=0.022,
    )
    pb.add_canvas_tarp(
        [(0.0, ty0, z_ridge + 0.015), (1.40, ty0, z_eave), (1.40, ty1, z_eave), (0.0, ty1, z_ridge + 0.015)],
        "Mat_Prop_Canvas",
        BARN_TRIM_OAT,
        sag=0.022,
    )
    # Crisp canvas eave valances (`z_center = 1.535, h = 0.070 -> bottom = 1.500u >= 1.48u`!)
    for sgn in (-1.0, 1.0):
        pb.add_box((sgn * 1.40, 0.5 * (ty0 + ty1), 1.535), (0.024, ty1 - ty0, 0.070), "Mat_Prop_Cloth", BARN_TRIM_CREAM)
    # Front & rear pitched gable canvas valances (`bottom >= 1.50u` everywhere!)
    for gy_v in (ty0, ty1):
        for sgn in (-1.0, 1.0):
            pb.add_beam_between((sgn * 1.40, gy_v, 1.535), (0.0, gy_v, z_ridge - 0.02), 0.024, 0.068, "Mat_Prop_Cloth", BARN_TRIM_CREAM, bevel=0.0)

    sp, ss = _populate_v1_granary_barn_stocks(
        z_deck,
        z_deck,
        tier=1,
        primary_xy=(-0.90, 0.00),
        secondary_xy=(0.90, 0.00),
    )

    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("GranaryBarn_T1_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    return export_glb_and_record(out_dir, "granary_barn_t1", "building", footprint=(3, 3))


def build_granary_barn_t2(out_dir: str) -> AssetExportRecord:
    """
    T2 Granary & Barn: Human-scale cedar & thatch-shingle Gambrel Barn (`wall eave 1.56u`,
    `ridge ~ 2.32u`, `0.98u x 1.42u` double barn doors & ramp) + unobstructed `0.86u` center
    aisle + sheltered West `Stock_Primary` & East `Stock_Secondary` side-porch lean-to bays
    (`front eave 1.53u >= 1.52u`) + 1 front gatepost lantern.
    """
    clear_scene()
    pb = PartBuilder(seed=9202)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    z0 = 0.015
    barn_y0 = 0.28
    _add_granary_forecourt_border_and_aisle(pb, tier=2, barn_y0=barn_y0, z0=z0)
    _add_gambrel_barn_structure(pb, em, sockets, tier=2, x0=-1.24, x1=1.24, y0=barn_y0, y1=1.28, z0=z0)
    z_pri, z_sec, pri_xy, sec_xy = _add_side_porch_leanto_bays(pb, tier=2, barn_y0=barn_y0, z0=z0, stone_piers=False)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", 0.56, -1.35, z0, top_z=1.02, arm_dx=0.0, arm_dy=-0.05)

    sp, ss = _populate_v1_granary_barn_stocks(z_pri, z_sec, tier=2, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("GranaryBarn_T2_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("granary_barn_t2_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "granary_barn_t2", "building", footprint=(3, 3))


def build_granary_barn_t3(out_dir: str) -> AssetExportRecord:
    """
    T3 Granary & Barn: Russet board-and-batten Frontier Gambrel Barn (`wall eave 1.62u`,
    `ridge ~ 2.62u`, `1.00u x 1.44u` cream X-braced double barn doors & ramp) + unobstructed
    `0.86u` central plank aisle + shingled West & East side-porch lean-to awnings (`front eave 1.55u`)
    + 2 gatepost lanterns.
    """
    clear_scene()
    pb = PartBuilder(seed=9203)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    z0 = 0.015
    barn_y0 = 0.26
    _add_granary_forecourt_border_and_aisle(pb, tier=3, barn_y0=barn_y0, z0=z0)
    _add_gambrel_barn_structure(pb, em, sockets, tier=3, x0=-1.28, x1=1.28, y0=barn_y0, y1=1.30, z0=z0)
    z_pri, z_sec, pri_xy, sec_xy = _add_side_porch_leanto_bays(pb, tier=3, barn_y0=barn_y0, z0=z0, stone_piers=False)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.35, z0, top_z=1.04, arm_dx=0.0, arm_dy=-0.05, with_stone_foot=False)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.35, z0, top_z=1.04, arm_dx=0.0, arm_dy=-0.05, with_stone_foot=False)

    sp, ss = _populate_v1_granary_barn_stocks(z_pri, z_sec, tier=3, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("GranaryBarn_T3_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("granary_barn_t3_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "granary_barn_t3", "building", footprint=(3, 3))


def build_granary_barn_t4(out_dir: str) -> AssetExportRecord:
    """
    T4 Granary & Barn: Fieldstone-plinth & Slate-Blue Gambrel Barn (`wall eave 1.68u`,
    `ridge ~ 2.90u`, `1.03u x 1.47u` strap-hinged X-braced double barn doors, glowing side
    `Emissive_Window` + `light_window_01..02`) + cobble central aisle + slate side-porch lean-to
    awnings (`front eave 1.57u`) over stone-pier cargo decks.
    """
    clear_scene()
    pb = PartBuilder(seed=9204)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    z0 = 0.015
    barn_y0 = 0.26
    _add_granary_forecourt_border_and_aisle(pb, tier=4, barn_y0=barn_y0, z0=z0)
    _add_gambrel_barn_structure(pb, em, sockets, tier=4, x0=-1.30, x1=1.30, y0=barn_y0, y1=1.31, z0=z0)
    z_pri, z_sec, pri_xy, sec_xy = _add_side_porch_leanto_bays(pb, tier=4, barn_y0=barn_y0, z0=z0, stone_piers=True)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.35, z0 + 0.08, top_z=1.08, arm_dx=0.0, arm_dy=-0.05, with_stone_foot=True)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.35, z0 + 0.08, top_z=1.08, arm_dx=0.0, arm_dy=-0.05, with_stone_foot=True)

    sp, ss = _populate_v1_granary_barn_stocks(z_pri, z_sec, tier=4, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("GranaryBarn_T4_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("granary_barn_t4_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "granary_barn_t4", "building", footprint=(3, 3))


def build_granary_barn_t5(out_dir: str) -> AssetExportRecord:
    """
    T5 Granary & Barn: Masterwork Estate Gambrel Barn (`wall eave 1.72u`, deep slate gambrel roof
    w/ louvered ridge-vent cupola `max_y ~ 3.18u`, `1.06u x 1.50u` brass-hinged double barn doors,
    glowing side & loft `Emissive_Window` + `light_window_01..03`) + unobstructed central court +
    iron-braced deep-slate side-porch lean-to awnings (`front eave 1.60u`) + 2 bollard lanterns.
    """
    clear_scene()
    pb = PartBuilder(seed=9205)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    z0 = 0.024
    barn_y0 = 0.25
    _add_t5_paved_yard_floor(pb, seed=9205, accent_hex=CHAFF_GOLD_DUST)
    _add_granary_forecourt_border_and_aisle(pb, tier=5, barn_y0=barn_y0, z0=z0)
    _add_gambrel_barn_structure(pb, em, sockets, tier=5, x0=-1.31, x1=1.31, y0=barn_y0, y1=1.32, z0=z0)
    z_pri, z_sec, pri_xy, sec_xy = _add_side_porch_leanto_bays(
        pb,
        tier=5,
        barn_y0=barn_y0,
        z0=z0,
        stone_piers=True,
        iron_brackets=True,
    )

    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_01", -0.58, -1.35, z0=z0, stone_pier_h=0.25)
    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_02", 0.58, -1.35, z0=z0, stone_pier_h=0.25)

    sp, ss = _populate_v1_granary_barn_stocks(z_pri, z_sec, tier=5, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("GranaryBarn_T5_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("granary_barn_t5_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "granary_barn_t5", "building", footprint=(3, 3))


# ===========================================================================
# 5. Batch 2 Master Builder, Strict Verification & Manifest Sync
# ===========================================================================


def build_v1_storages(out_dir: str) -> list[AssetExportRecord]:
    return [
        build_wood_storage_t1(out_dir),
        build_wood_storage_t2(out_dir),
        build_wood_storage_t3(out_dir),
        build_wood_storage_t4(out_dir),
        build_wood_storage_t5(out_dir),
        build_stone_storage_t1(out_dir),
        build_stone_storage_t2(out_dir),
        build_stone_storage_t3(out_dir),
        build_stone_storage_t4(out_dir),
        build_stone_storage_t5(out_dir),
        build_granary_barn_t1(out_dir),
        build_granary_barn_t2(out_dir),
        build_granary_barn_t3(out_dir),
        build_granary_barn_t4(out_dir),
        build_granary_barn_t5(out_dir),
    ]


def _parse_glb_json(filepath: str) -> dict:
    with open(filepath, "rb") as fh:
        magic, version, _ = struct.unpack("<4sII", fh.read(12))
        if magic != b"glTF" or version != 2:
            raise AssertionError(f"{filepath}: Invalid GLB header")
        chunk_len, chunk_type = struct.unpack("<I4s", fh.read(8))
        if chunk_type != b"JSON":
            raise AssertionError(f"{filepath}: Expected JSON chunk")
        return json.loads(fh.read(chunk_len).decode("utf-8"))


def verify_batch2_records(out_dir: str, records: Sequence[AssetExportRecord]) -> None:
    assert len(records) == 15, f"Expected 15 Batch 2 GLBs, got {len(records)}"
    allowed_prefixes = VALID_MAT_PREFIXES + tuple(EMISSIVE_MAT_COLORS.keys())

    # Ensure legacy `wheat_storage_t1..t5.glb` stayed untouched on disk!
    for t in range(1, 6):
        legacy_p = os.path.join(out_dir, f"wheat_storage_t{t}.glb")
        assert os.path.isfile(legacy_p), f"Legacy {legacy_p} must remain on disk!"

    rec_by_stem = {r.stem: r for r in records}
    for rec in records:
        glb_path = os.path.join(out_dir, rec.file)
        assert os.path.isfile(glb_path) and os.path.getsize(glb_path) > 256, f"{rec.stem}: Missing GLB"
        assert rec.footprint == [3, 3], f"{rec.stem}: Expected footprint [3, 3], got {rec.footprint}"
        gltf = _parse_glb_json(glb_path)
        mats = [m["name"] for m in gltf.get("materials", [])]
        for m in mats:
            assert m.startswith(allowed_prefixes), f"{rec.stem}: Illegal material '{m}'"
        for mesh_def in gltf.get("meshes", []):
            for prim in mesh_def.get("primitives", []):
                attrs = prim.get("attributes", {})
                mat_i = prim.get("material")
                mname = mats[mat_i] if mat_i is not None else ""
                assert "POSITION" in attrs and "NORMAL" in attrs, f"{rec.stem}: Missing POSITION/NORMAL"
                if not mname.startswith("Emissive_"):
                    assert "COLOR_0" in attrs, f"{rec.stem}: Missing COLOR_0 on '{mname}'"

        node_map = {n.get("name"): n for n in gltf.get("nodes", [])}
        for k in range(1, 5):
            for prefix in ("Stock_Primary", "Stock_Secondary"):
                nname = f"{prefix}_{k}"
                assert nname in node_map, f"{rec.stem}: Missing {nname}"
                rot = node_map[nname].get("rotation", [0.0, 0.0, 0.0, 1.0])
                assert all(abs(rot[i]) < 1e-4 for i in range(3)) and abs(abs(rot[3]) - 1.0) < 1e-4, (
                    f"{rec.stem}: Dynamic node {nname} has non-zero rotation {rot}"
                )

        if not rec.stem.endswith("_t1"):
            assert "light_lantern_01" in node_map, f"{rec.stem}: Missing light_lantern_01"
            assert "Emissive_Lantern" in mats, f"{rec.stem}: Missing Emissive_Lantern"

        if rec.stem in ("granary_barn_t4", "granary_barn_t5"):
            assert "light_window_01" in node_map and "Emissive_Window" in mats, (
                f"{rec.stem}: Expected light_window_01 + Emissive_Window"
            )

        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]
        assert -0.02 <= bmin[1] <= 0.03, f"{rec.stem}: Ungrounded min_y={bmin[1]}"
        assert (
            bmin[0] >= -1.49 and bmax[0] <= 1.49 and bmin[2] >= -1.49 and bmax[2] <= 1.49
        ), f"{rec.stem}: Exceeds 3x3 (±1.49u) bounds! bbox={rec.bbox_three_yup}"

        if rec.stem.startswith(("wood_storage_", "stone_storage_")):
            assert "Mat_Arch_Roof" not in mats, f"{rec.stem}: Open-air wood/stone yard must not have roofs!"

    for fam in ("wood_storage", "stone_storage", "granary_barn"):
        heights = [rec_by_stem[f"{fam}_t{t}"].bbox_three_yup["max"][1] for t in range(1, 6)]
        for i in range(4):
            assert heights[i] < heights[i + 1], (
                f"{fam}: Non-monotonic max_y progression T{i+1}={heights[i]:.3f} vs T{i+2}={heights[i+1]:.3f} ({heights})"
            )


def main() -> None:
    out_dir = OUT_MODELS_DIR
    os.makedirs(out_dir, exist_ok=True)
    t0 = time.time()
    records = build_v1_storages(out_dir)
    verify_batch2_records(out_dir, records)
    manifest_path = upsert_records_into_manifest(out_dir, records)

    elapsed = time.time() - t0
    print(f"\n[Batch 2 Storages] Exported & verified {len(records)} GLBs in {elapsed:.2f}s -> {manifest_path}")
    print("-" * 98)
    print(f"{'Asset':<26} {'Cat':<10} {'FP':<8} {'Tris':>6} {'Size (X, Y, Z in Three.js)':<26} {'MinY'}")
    print("-" * 98)
    for r in records:
        sz = r.bbox_three_yup["size"]
        bmin = r.bbox_three_yup["min"]
        fp_str = f"{r.footprint[0]}x{r.footprint[1]}"
        sz_str = f"{sz[0]:.2f} x {sz[1]:.2f} x {sz[2]:.2f}"
        print(f"{r.file:<26} {r.category:<10} {fp_str:<8} {r.triangles:>6} {sz_str:<26} {bmin[1]:+.4f}")
    print("-" * 98)


if __name__ == "__main__":
    main()
