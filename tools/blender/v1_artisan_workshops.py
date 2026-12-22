"""
Trade Frontier v1.0 — Batch 4: 4 Human-Scale Cozy Artisan Workshop Families (`20` GLBs, `t1..t5`)
(`tools/blender/v1_artisan_workshops.py`)

Exports & strictly verifies 20 standalone `.glb` models into `public/assets/models/`
and atomically upserts them into `manifest.json` via `upsert_records_into_manifest`:

1. `windmill_t1..t5.glb` (`4x4`, static tower/wing/canopy within `[-1.96, +1.96]`,
   `Windmill_Sails` `360°` sweep within `[-2.44, +2.44]` and `min_y >= 0.69u >= 0.45u`):
   - True human scale (`0.65..0.68 x 1.38..1.42u` tower entry doors, East Millhouse Wing
     `eaves 1.60..1.74u`, zero buried `+X` tower windows, `light_window_*` sockets).
   - `Windmill_Sails` hub raised (`ty = 2.08..2.80u`, `tz = 0.66..0.86u`) maintaining
     `>= 0.25u` clearance from ground, front door frame, tower walls, and all lanterns across
     full `360°` Z-rotation.
   - 2-post shingled flour-loading canopy (`eave >= 1.60u`) sheltering SE `Stock_Primary_1..4`
     white flour & grain sacks from rain.

2. `smokehouse_t1..t5.glb` (`3x3`, strict `[-1.48, +1.48]` bounds):
   - Every tier exports `Flame` (`Emissive_Hearth` mesh, zero rest rotation), `light_hearth_01`,
     and `Chimney_Socket`.
   - `T1`: `1.84u` Timber & Bark A-Frame Tipi Smoker with open top smoke vent (`Chimney_Socket`
     right at the vent mouth) + pitched rain-hood (`eave 1.58u`) over the hanging meat rack &
     `0.75u` butcher block / `Stock_Primary_1..4` cured-meat counter.
   - `T2–T5`: Human-scale brick-and-timber smokehouses (`doors 0.64..0.66 x 1.36..1.38u`,
     `eaves 1.58..1.70u`, warm weathered cedar/terracotta/slate roofs — zero camo roof!),
     open louvered ridge smoke-hood on `T2` (`Chimney_Socket` at louver opening), `T3–T5`
     `Chimney_Socket` `+0.03u` above brick chimney pot, and a covered butcher's curing porch
     (`eave >= 1.60u`) sheltering BOTH the hanging smoked-meat hook rail AND `0.75u`
     `Stock_Primary_1..4` cured-meat counter.

3. `dairy_t1..t5.glb` (`3x3`, strict `[-1.48, +1.48]` bounds):
   - `T1`: Pitched thatched/canvas spring-canopy (`eave >= 1.58u`) sheltering the butter churn,
     screw curd-press, milk trough, and `0.74u` `Stock_Primary_1..4` milk/cheese table.
   - `T2–T5`: True human-scale cool whitewashed Stone Springhouse & Creamery (`doors 0.64..0.66 x
     1.36..1.38u`, `house eaves 1.62..1.74u`, `ridges 2.38 -> 2.65 -> 2.90 -> 3.18u`) with a
     `>= 1.60u` stone-and-timber shaded veranda covering BOTH the aging cheese-wheel racks AND
     the `0.74u` `Stock_Primary_1..4` butter/cheese counter, plus a compact stone scalding-hearth
     chimney + `Chimney_Socket` on `T3–T5`.

4. `loom_t1..t5.glb` (`4x4`, strict `[-1.96, +1.96]` bounds):
   - `T1`: Pitched 4-pole pioneer canvas awning (`valance >= 1.58u, ridge 1.94u`) sheltering
     the wooden treadle loom, spinning wheel, and `0.74u` `Stock_Primary_1..4` cloth-bolt table.
   - `T2–T5`: Human-scale weaver's cottage (`doors 0.66 x 1.38u`, `eaves 1.66..1.78u`,
     warm cedar -> weathered terracotta -> blue-slate roofs — zero camo roof!) + spacious
     covered East/front Weaving Veranda (`deck z = 0.05u`, `eave >= 1.64u` net above deck)
     sheltering the ENTIRE treadle loom, spinning wheel, AND `0.75u` `Stock_Primary_1..4`
     dyed cloth-bolt table 100% under roof!
"""

from __future__ import annotations

import json
import math
import os
import struct
import sys
import time
from typing import Sequence

import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

from bare_sand_kit import (  # noqa: E402
    add_canonical_wood_torch,
    add_smooth_warped_dirt_surface,
)
from buildings import (  # noqa: E402
    CEDAR_PLANK,
    CREAM_PLASTER,
    DARK_OAK,
    GOLD_BRASS,
    HONEY_OAK,
    IRON_DARK,
    IVORY_PLASTER,
    LIMESTONE_PALETTE,
    PAVER_SAND,
    RIVERSTONE_PALETTE,
    WARM_OAK,
)
from canonical_goods import (  # noqa: E402
    LUMBER_PLANKS,
    add_universal_wool_bundle,
    create_isolated_stock_builders,
    finalize_stock_builders,
)
from handcrafted_buildings import (  # noqa: E402
    CANVAS_CREAM,
    LOG_BARK,
    LOG_CUT_END,
    RAWHIDE_CORD,
    SAGE_CLOTH,
    STONE_DARK,
    STONE_LIGHT,
    STONE_MID,
)
from kit import (  # noqa: E402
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
from tier5_farms_pasture import (  # noqa: E402
    THATCH_GOLDEN,
    _strip_buried_pasture_faces,
)
from tier5_workshops import (  # noqa: E402
    AWNING_CINNAMON,
    AWNING_CREAM_WARM,
    CANVAS_OAT,
    COOL_SLATE_ROOF,
    DARK_CEDAR_SHAKE,
    MOSSY_CEDAR_SHAKE,
    OCHRE_COB_PALETTE,
    WARM_BRICK_OVEN,
    WEATHERED_TERRACOTTA_ROOF,
    _add_awning_clean,
    _add_barrel,
    _add_brick_oven_chimney,
    _add_cooling_counter,
    _add_cordwood,
    _add_curved_flagstone_patio,
    _add_door_clean,
    _add_framing_clean,
    _add_gable_roof_clean,
    _add_hipped_slate_roof,
    _add_lantern_clean,
    _add_leanto_shingle_slope,
    _add_moss_tufts,
    _add_pavers,
    _add_pioneer_canvas_tarp,
    _add_stone_forge_flue,
    _add_window_clean,
    _clamp_all_verts_xy,
)
from v1_storages import (  # noqa: E402
    BARN_TRIM_CREAM,
    _add_milk_churn,
    _add_stonework_millstone,
    _add_tied_grain_or_flour_sack,
    _add_woodcraft_crate,
    _add_woven_cloth_bolt,
)

# ===========================================================================
# Preserved Cross-Module Artisan Workshop Palettes
# ===========================================================================

WARM_FIELDSTONE = ("#9E9589", "#AEA497", "#8B8277", "#B8AEA1")
DEEP_CHARCOAL_SLATE = ("#47525E", "#54606E", "#3D4752", "#4E5A68")
MUTED_SLATE_SHUTTER = "#566B7A"
MUTED_SAGE_SHUTTER = "#5A7553"
POND_SPRING_WATER = "#468FA3"

SAIL_UNBLEACHED_LINEN = "#EFE3C8"
SAIL_WARM_OAT = "#E3D3B2"

CURED_HAM_BROWN = "#A84E34"
ROAST_AMBER_GLAZE = "#C97232"
SMOKED_KIPPER_OCHRE = "#C9953B"

AGED_GOUDA_OCHRE = ("#D8A23E", "#C99233")
AGED_CHEDDAR_RUSSET = "#9E4B38"
FARM_BUTTER_CREAM = "#E8C568"

HOMESPUN_FLAX = "#EAE0CA"
HOMESPUN_RUSSET = "#A64E3A"
HOMESPUN_HEATHER_SLATE = "#52687D"
HOMESPUN_OCHRE = "#C69442"
HOMESPUN_SAGE = "#5B7A54"
HOMESPUN_BOLT_PALETTE = (HOMESPUN_HEATHER_SLATE, HOMESPUN_RUSSET, HOMESPUN_OCHRE, HOMESPUN_SAGE)


# ===========================================================================
# 1. Shared Cozy Ground, Gable & Deck Helpers
# ===========================================================================


def _add_named_empty(name: str, loc: Sequence[float]) -> bpy.types.Object:
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_size = 0.16
    empty.location = Vector((round(float(loc[0]), 4), round(float(loc[1]), 4), round(float(loc[2]), 4)))
    empty.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.collection.objects.link(empty)
    return empty


def _add_cozy_workshop_ground(
    pb: PartBuilder,
    *,
    tier: int,
    half_plot: float,
    x_span: tuple[float, float],
    y_back: float,
    lobes: Sequence[tuple[float, float, float, float]],
    hearth_xy: tuple[float, float] | None = None,
    seed: int = 700,
) -> None:
    if tier >= 4:
        _add_curved_flagstone_patio(pb, lobes=lobes, seed=seed)
        return

    xl0, xr0 = x_span

    def _x_bounds(y: float) -> tuple[float, float]:
        t = max(0.0, min(1.0, (y - (-half_plot + 0.04)) / max(0.2, y_back - (-half_plot + 0.04))))
        taper = 1.0 - 0.16 * (t * t)
        xm = 0.5 * (xl0 + xr0)
        hw = 0.5 * (xr0 - xl0) * taper
        wob = 0.06 * math.sin(y * 2.4 + seed)
        return (max(-half_plot + 0.06, xm - hw + wob), min(half_plot - 0.06, xm + hw + wob))

    add_smooth_warped_dirt_surface(
        pb,
        -half_plot + 0.04,
        y_back,
        _x_bounds,
        hearth_xy=hearth_xy,
        seed=seed,
        scorched_radius=0.36,
        scorched_outer=0.54,
    )
    if tier == 3:
        _add_pavers(pb, [(-0.32, -half_plot + 0.36, 0.22, 0.16), (0.20, -half_plot + 0.40, 0.23, 0.16)])


def _add_gable_end_walls(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_peak: float,
    mat_name: str,
    col_hex: str,
) -> None:
    ym = 0.5 * (y0 + y1)
    g_faces = [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
    for px in (x0 + 0.03, x1 - 0.03):
        pb.add_solid(
            [
                (px - 0.026, y0, z_eave - 0.02),
                (px - 0.026, y1, z_eave - 0.02),
                (px - 0.026, ym, z_peak - 0.02),
                (px + 0.026, y0, z_eave - 0.02),
                (px + 0.026, y1, z_eave - 0.02),
                (px + 0.026, ym, z_peak - 0.02),
            ],
            g_faces,
            mat_name,
            col_hex,
        )


def _add_loading_deck(pb: PartBuilder, cx: float, cy: float, *, w: float = 0.96, d: float = 0.68, tier: int = 1) -> float:
    if tier == 1:
        for sx in (-w * 0.36, w * 0.36):
            pb.add_box((cx + sx, cy, 0.022), (0.07, d * 0.88, 0.044), "Mat_Arch_Timber", DARK_OAK)
        for iy in (-0.20, 0.0, 0.20):
            pb.add_box((cx, cy + iy, 0.052), (w, 0.15, 0.022), "Mat_Arch_Timber", WARM_OAK)
        return 0.064

    h_deck = 0.068 if tier <= 3 else 0.080
    for sx in (-w * 0.38, 0.0, w * 0.38):
        pb.add_box((cx + sx, cy, h_deck * 0.35), (0.08, d * 0.92, h_deck * 0.70), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((cx, cy, h_deck - 0.015), (w, d, 0.030), "Mat_Prop_Planks", LUMBER_PLANKS[0 if tier >= 4 else 1])
    return h_deck


# ===========================================================================
# 2. FAMILY 1: WINDMILL (`windmill_t1..t5.glb`, `4x4`)
# ===========================================================================


def _build_windmill_sails_builder(*, tier: int, radius: float, seed: int) -> PartBuilder:
    """
    `Windmill_Sails` centered at local `(0, 0, 0)` in Blender `X-Z` plane (`y_local in [-0.14, +0.06]`)
    with ZERO rest rotation (`base_phase = 38°`) and natural unbleached cream/oat linen sails.
    """
    spb = PartBuilder(seed=seed)
    spar_col = LOG_BARK if tier == 1 else (WARM_OAK if tier == 2 else DARK_OAK)
    sail_col = SAIL_WARM_OAT if tier == 1 else SAIL_UNBLEACHED_LINEN

    spb.add_frustum((0.0, 0.0, 0.0), 0.128, 0.114, 0.22, 8, "Mat_Arch_Timber", spar_col, rot_deg=(90.0, 0.0, 0.0))
    spb.add_frustum((0.0, -0.095, 0.0), 0.074, 0.052, 0.08, 8, "Mat_Prop_Gold" if tier == 5 else "Mat_Prop_Iron", GOLD_BRASS if tier == 5 else IRON_DARK, rot_deg=(90.0, 0.0, 0.0))

    base_phase = math.radians(38.0)
    sail_r0 = 0.28
    sail_r1 = radius - 0.04
    sail_w = 0.24 + min(3, tier) * 0.022
    d_faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]

    for bi in range(4):
        ang = base_phase + bi * (math.pi * 0.5)
        ux, uz = math.cos(ang), math.sin(ang)
        tx_v, tz_v = -uz, ux
        ty_pitch = 0.042

        spb.add_beam_between((ux * 0.06, 0.0, uz * 0.06), (ux * radius, 0.0, uz * radius), 0.054, 0.054, "Mat_Arch_Timber", spar_col, bevel=0.0)

        th = 0.015
        ra, rb = sail_r0 + 0.04, sail_r1 - 0.02
        a0 = (ux * ra + tx_v * 0.03, 0.012, uz * ra + tz_v * 0.03)
        a1 = (ux * ra + tx_v * (sail_w - 0.015), ty_pitch + 0.008, uz * ra + tz_v * (sail_w - 0.015))
        b1 = (ux * rb + tx_v * (sail_w - 0.015), ty_pitch + 0.008, uz * rb + tz_v * (sail_w - 0.015))
        b0 = (ux * rb + tx_v * 0.03, 0.012, uz * rb + tz_v * 0.03)
        spb.add_solid(
            [a0, a1, b1, b0, (a0[0], a0[1] - th, a0[2]), (a1[0], a1[1] - th, a1[2]), (b1[0], b1[1] - th, b1[2]), (b0[0], b0[1] - th, b0[2])],
            d_faces,
            "Mat_Arch_Awning",
            sail_col,
        )

        n_rungs = 5 if tier <= 2 else 6
        for ri in range(n_rungs):
            rr = sail_r0 + (sail_r1 - sail_r0) * (ri / max(1, n_rungs - 1))
            spb.add_beam_between(
                (ux * rr, -0.008, uz * rr),
                (ux * rr + tx_v * sail_w, ty_pitch - 0.004, uz * rr + tz_v * sail_w),
                0.022, 0.022, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0,
            )
        for frac_w in (0.52, 1.0):
            spb.add_beam_between(
                (ux * sail_r0 + tx_v * (sail_w * frac_w), ty_pitch * frac_w - 0.004, uz * sail_r0 + tz_v * (sail_w * frac_w)),
                (ux * sail_r1 + tx_v * (sail_w * frac_w), ty_pitch * frac_w - 0.004, uz * sail_r1 + tz_v * (sail_w * frac_w)),
                0.020, 0.020, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0,
            )

    return spb


def _populate_windmill_sack_stocks(stocks: Sequence[PartBuilder], cx: float, cy: float, z0: float, *, tier: int) -> None:
    _add_tied_grain_or_flour_sack(stocks[0], cx - 0.22, cy - 0.11, z0, kind="flour", scale=1.04)
    _add_tied_grain_or_flour_sack(stocks[0], cx + 0.05, cy - 0.13, z0, kind="feed", scale=1.00)
    _add_tied_grain_or_flour_sack(stocks[1], cx + 0.26, cy - 0.07, z0, kind="flour", scale=1.02)
    _add_tied_grain_or_flour_sack(stocks[1], cx - 0.15, cy + 0.13, z0, kind="feed", scale=1.02)
    _add_tied_grain_or_flour_sack(stocks[2], cx + 0.11, cy + 0.14, z0, kind="flour", scale=1.02)
    _add_tied_grain_or_flour_sack(stocks[2], cx - 0.04, cy - 0.02, z0 + 0.20, kind="flour", scale=0.95)
    _add_tied_grain_or_flour_sack(stocks[3], cx + 0.17, cy + 0.02, z0 + 0.20, kind="feed", scale=0.95)
    if tier >= 3:
        _add_tied_grain_or_flour_sack(stocks[3], cx + 0.06, cy + 0.02, z0 + 0.38, kind="flour", scale=0.90)


def _add_flour_loading_canopy(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    *,
    z_eave: float = 1.62,
    z_high: float = 1.88,
    roof_pal: Sequence[str] = DARK_CEDAR_SHAKE,
) -> None:
    """
    2-post / 4-post shingled flour-loading canopy (`eave >= 1.56u` above ground/deck) sheltering
    the SE `Stock_Primary_1..4` white flour & grain sacks from rain!
    """
    for px in (x0 + 0.06, x1 - 0.06):
        for py, z_top in ((y0 + 0.05, z_eave), (y1 - 0.05, z_high)):
            pb.add_box((px, py, 0.06), (0.16, 0.16, 0.12), "Mat_Arch_Stone", WARM_FIELDSTONE[1])
            pb.add_beam_between((px, py, 0.12), (px, py, z_top), 0.080, 0.080, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    pb.add_beam_between((x0 + 0.02, y0 + 0.05, z_eave - 0.03), (x1 - 0.02, y0 + 0.05, z_eave - 0.03), 0.075, 0.075, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    pb.add_beam_between((x0 + 0.02, y1 - 0.05, z_high - 0.03), (x1 - 0.02, y1 - 0.05, z_high - 0.03), 0.075, 0.075, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    _add_leanto_shingle_slope(
        pb,
        (x0 - 0.05, y0 - 0.05, z_eave),
        (x1 + 0.05, y0 - 0.05, z_eave),
        (x0 - 0.05, y1 + 0.05, z_high),
        (x1 + 0.05, y1 + 0.05, z_high),
        roof_pal,
        timber_hex=DARK_OAK,
        n_courses=2,
        shingle_w=0.42,
    )


def _build_windmill_tier(out_dir: str, tier: int) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=7100 + tier)
    em = EmissiveBuilder()
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=7120 + tier * 7)
    sockets: dict[str, tuple[float, float, float]] = {}

    tx, ty = -0.40, 0.66
    _add_cozy_workshop_ground(
        pb,
        tier=tier,
        half_plot=1.96,
        x_span=(-1.56, 1.76),
        y_back=1.42,
        lobes=((tx, ty - 0.86, 1.12, 0.82), (1.16, -1.32, 0.78, 0.60), (0.98, 0.42, 0.84, 0.78)),
        seed=7105 + tier,
    )

    r_bot = {1: 0.88, 2: 0.93, 3: 0.98, 4: 1.03, 5: 1.08}[tier]
    r_mid = r_bot * 0.86
    r_top = r_bot * 0.70
    h_base = {1: 0.24, 2: 0.54, 3: 0.68, 4: 0.76, 5: 0.82}[tier]
    h_tower = {1: 1.92, 2: 2.10, 3: 2.28, 4: 2.46, 5: 2.64}[tier]
    z_hub = {1: 2.08, 2: 2.26, 3: 2.44, 4: 2.62, 5: 2.80}[tier]
    y_hub = {1: -0.60, 2: -0.64, 3: -0.68, 4: -0.72, 5: -0.76}[tier]
    r_sail = {1: 1.36, 2: 1.44, 3: 1.52, 4: 1.60, 5: 1.68}[tier]

    cap_pal = THATCH_GOLDEN if tier <= 2 else (DARK_CEDAR_SHAKE if tier == 3 else (COOL_SLATE_ROOF if tier == 4 else DEEP_CHARCOAL_SLATE))
    upper_mat = "Mat_Arch_Timber" if tier <= 3 else "Mat_Arch_Plaster"
    upper_col = WARM_OAK if tier == 1 else (HONEY_OAK if tier == 2 else (BARN_TRIM_CREAM if tier == 3 else (CREAM_PLASTER if tier == 4 else IVORY_PLASTER)))
    base_mat = "Mat_Arch_Stone" if tier != 3 else "Mat_Arch_Timber"
    base_col = WARM_FIELDSTONE[0] if tier != 3 else WARM_OAK

    # 1. Octagonal Smock Tower
    pb.add_frustum((tx, ty, 0.08), r_bot + 0.06, r_bot + 0.03, 0.16, 8, "Mat_Arch_Stone", WARM_FIELDSTONE[1], phase_rad=math.pi / 8.0)
    pb.add_frustum((tx, ty, h_base * 0.5 + 0.08), r_bot, r_mid if tier >= 3 else r_bot * 0.94, h_base, 8, base_mat, base_col, phase_rad=math.pi / 8.0)
    pb.add_frustum(
        (tx, ty, h_base + 0.08 + (h_tower - h_base) * 0.5),
        (r_mid if tier >= 3 else r_bot * 0.94) * 0.99,
        r_top,
        h_tower - h_base,
        8,
        upper_mat,
        upper_col,
        phase_rad=math.pi / 8.0,
    )
    for oi in range(8):
        ang = oi * (math.tau / 8.0) + math.pi / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        pb.add_beam_between(
            (tx + ca * (r_bot * 0.98), ty + sa * (r_bot * 0.98), 0.14),
            (tx + ca * (r_top * 0.99), ty + sa * (r_top * 0.99), h_tower + 0.08),
            0.056, 0.056, "Mat_Arch_Timber", DARK_OAK, bevel=0.0,
        )

    # Human-Scale Tower Entry Door (`0.65..0.68 x 1.38..1.42u`) seated on flat front apothem!
    apothem = r_bot * math.cos(math.pi / 8.0)
    y_door_face = ty - apothem - 0.01
    door_w = 0.65 if tier <= 2 else 0.68
    door_h = 1.38 if tier <= 2 else (1.40 if tier <= 4 else 1.42)
    pb.add_box((tx, y_door_face + 0.06, 0.06 + door_h * 0.5), (door_w + 0.14, 0.14, door_h + 0.08), base_mat, base_col)
    _add_door_clean(pb, (tx, y_door_face, 0.06), door_w, door_h, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)

    # Visible West (`-X`) Tower Window (ZERO buried `+X` tower window inside East wing roof!)
    if tier >= 2:
        w_rad = (r_bot * 0.78) * math.cos(math.pi / 8.0)
        sockets["light_window_01"] = _add_window_clean(
            pb, em, (tx - w_rad, ty, 1.34 if tier == 2 else 1.46), 0.36, 0.40,
            facing="-X", frame_hex=DARK_OAK, shutter_hex=MUTED_SLATE_SHUTTER if tier >= 4 else None,
        )

    # Domed Octagonal Cap + Windshaft Neck + Tailpole/Fantail
    z_cap0 = h_tower + 0.08
    pb.add_frustum((tx, ty, z_cap0 + 0.03), r_top * 1.14, r_top * 1.14, 0.06, 8, "Mat_Arch_Timber", DARK_OAK, phase_rad=math.pi / 8.0)
    pb.add_frustum((tx, ty, z_cap0 + 0.25), r_top * 1.13, r_top * 0.74, 0.44, 8, "Mat_Arch_Roof", cap_pal[0], phase_rad=math.pi / 8.0)
    pb.add_frustum((tx, ty, z_cap0 + 0.58), r_top * 0.74, 0.08, 0.24, 8, "Mat_Arch_Roof", cap_pal[1], phase_rad=math.pi / 8.0)
    if tier >= 4:
        pb.add_frustum((tx, ty, z_cap0 + 0.78), 0.050, 0.016, 0.18, 6, "Mat_Prop_Gold" if tier == 5 else "Mat_Prop_Iron", GOLD_BRASS if tier == 5 else IRON_DARK)

    # Horizontal windshaft neck projecting along `Y` at `z_hub` out to `y_hub` (inside `0.28u` inner hub eye!)
    y_shaft_back = ty - r_top * 0.76
    pb.add_frustum(
        (tx, 0.5 * (y_shaft_back + (y_hub + 0.06)), z_hub),
        0.145, 0.105, y_shaft_back - (y_hub + 0.06), 8,
        "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0),
    )
    if tier <= 2:
        pb.add_beam_between((tx, ty + r_top * 0.84, z_cap0 + 0.18), (tx + 0.22, ty + r_top + 0.58, 0.10), 0.06, 0.06, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    else:
        pb.add_beam_between((tx, ty + r_top * 0.84, z_cap0 + 0.22), (tx, ty + r_top + 0.42, z_cap0 + 0.26), 0.06, 0.06, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_frustum((tx, ty + r_top + 0.44, z_cap0 + 0.28), 0.25, 0.25, 0.044, 8, "Mat_Arch_Timber", HONEY_OAK, rot_deg=(0.0, 90.0, 0.0))

    # 2. Human-Scale East (`+X`) Millhouse Wing (`T2..T5`, `eaves 1.60 -> 1.74u`)
    if tier == 1:
        _add_stonework_millstone(pb, tx + 1.08, ty + 0.12, 0.0, radius=0.28, thick=0.13, standing=False)
        _add_barrel(pb, tx - 0.98, ty + 0.16, 0.0, scale=0.94)
        sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, -1.58, -1.36, scale=0.86)
    else:
        ax0 = tx + r_bot * 0.68
        ax1 = 1.66 if tier <= 3 else 1.72
        ay0, ay1 = -0.06, 1.18
        acx, acy = 0.5 * (ax0 + ax1), 0.5 * (ay0 + ay1)
        ah = {2: 1.60, 3: 1.66, 4: 1.70, 5: 1.74}[tier]
        aridge = ah + (0.44 if tier == 2 else 0.52)
        pb.add_box((acx, acy, 0.07), (ax1 - ax0 + 0.06, ay1 - ay0 + 0.06, 0.14), "Mat_Arch_Stone", WARM_FIELDSTONE[1])
        pb.add_box((acx, acy, 0.14 + (ah - 0.14) * 0.5), (ax1 - ax0, ay1 - ay0, ah - 0.14), upper_mat, upper_col)
        _add_framing_clean(pb, ax0, ax1, ay0, ay1, 0.14, ah, timber_hex=DARK_OAK, add_braces=(tier >= 3))
        _add_gable_end_walls(pb, ax0, ax1, ay0, ay1, ah, aridge, upper_mat, upper_col)
        _add_gable_roof_clean(pb, ax0, ax1, ay0, ay1, ah - 0.02, aridge, shingle_palette=cap_pal, timber_hex=DARK_OAK, overhang=0.11, n_courses=3)

        sockets["light_window_02"] = _add_window_clean(
            pb, em, (acx + 0.08, ay0, 1.02), 0.38, 0.38,
            facing="-Y", frame_hex=DARK_OAK, shutter_hex=MUTED_SLATE_SHUTTER if tier >= 4 else None,
        )
        if tier >= 4:
            pb.add_beam_between((ax1 - 0.24, acy, ah + 0.28), (ax1 + 0.20, acy, ah + 0.28), 0.06, 0.06, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        _add_stonework_millstone(pb, ax1 + 0.06, ay0 + 0.26, 0.0, radius=0.26, standing=True, yaw_deg=36.0)

        # Lantern hung on East Millhouse Wing porch (`x = 1.52`, `y = -0.06`, `z = 1.68` -> 100% outside `Windmill_Sails` disc!)
        l_hex = GOLD_BRASS if tier == 5 else IRON_DARK
        sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (1.52, ay0 - 0.08, 1.68), iron_hex=l_hex, scale=0.88)

    # 3. 2-Post Shingled Flour-Loading Canopy (`eave = 1.62u >= 1.56u`) sheltering SE `Stock_Primary_1..4`
    #    Positioned at `y in [-1.82, -1.14]` -> >= 0.28u in front of `Windmill_Sails` swept plane!
    dcx, dcy = 1.18, -1.46
    dz0 = _add_loading_deck(pb, dcx, dcy, w=0.96, d=0.58, tier=tier)
    _add_flour_loading_canopy(
        pb, 0.64, 1.74, -1.80, -1.14,
        z_eave=1.62, z_high=1.84,
        roof_pal=DARK_CEDAR_SHAKE if tier <= 3 else cap_pal,
    )
    _populate_windmill_sack_stocks(stocks, dcx, dcy, dz0, tier=tier)

    sails_pb = _build_windmill_sails_builder(tier=tier, radius=r_sail, seed=7180 + tier)

    _clamp_all_verts_xy(pb, 1.95)
    for spb in stocks:
        _clamp_all_verts_xy(spb, 1.95)
    _strip_buried_pasture_faces(pb)
    pb.to_object(f"Windmill_T{tier}_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    em.to_object(f"windmill_t{tier}_Emissive")
    sails_pb.to_object("Windmill_Sails", location=(round(tx, 4), round(y_hub, 4), round(z_hub, 4)), smooth_angle_deg=32.0, bake_ground_ao=False)
    finalize_stock_builders(stocks, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"windmill_t{tier}", "building", footprint=(4, 4))


# ===========================================================================
# 3. FAMILY 2: SMOKEHOUSE (`smokehouse_t1..t5.glb`, `3x3`, STRICT [-1.48, +1.48])
# ===========================================================================


def _add_hanging_meat_rail(pb: PartBuilder, cx: float, cy: float, *, z_bar: float = 1.48, length_y: float = 0.92) -> None:
    """Overhead forged-iron butcher's curing hook rail hanging hams & golden smoked kippers under porch roof."""
    pb.add_beam_between((cx, cy - length_y * 0.5, z_bar), (cx, cy + length_y * 0.5, z_bar), 0.036, 0.036, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    for oy, kind in ((-0.30, "ham"), (0.0, "fish"), (0.30, "ham")):
        pb.add_box((cx, cy + oy, z_bar - 0.07), (0.016, 0.016, 0.11), "Mat_Prop_Iron", IRON_DARK)
        if kind == "ham":
            pb.add_smooth_ellipsoid((cx, cy + oy, z_bar - 0.22), (0.078, 0.068, 0.12), "Mat_Prop_Crop", CURED_HAM_BROWN, u_segs=7, v_segs=5)
            pb.add_frustum((cx, cy + oy, z_bar - 0.11), 0.022, 0.032, 0.05, 6, "Mat_Prop_Sack", "#E6D8BE")
        else:
            pb.add_smooth_ellipsoid((cx, cy + oy, z_bar - 0.21), (0.048, 0.034, 0.11), "Mat_Prop_Crop", SMOKED_KIPPER_OCHRE, u_segs=6, v_segs=4)


def _populate_smokehouse_stocks(stocks: Sequence[PartBuilder], cx: float, cy: float, z0: float, *, tier: int) -> None:
    stocks[0].add_frustum((cx - 0.36, cy, z0 + 0.016), 0.135, 0.145, 0.030, 8, "Mat_Arch_Timber", DARK_OAK)
    stocks[0].add_smooth_ellipsoid((cx - 0.36, cy, z0 + 0.086), (0.106, 0.084, 0.072), "Mat_Prop_Crop", ROAST_AMBER_GLAZE, u_segs=7, v_segs=5)

    stocks[1].add_frustum((cx - 0.06, cy + 0.01, z0 + 0.082), 0.092, 0.110, 0.16, 8, "Mat_Prop_Stone", "#8E4B38")
    stocks[1].add_smooth_ellipsoid((cx - 0.06, cy + 0.01, z0 + 0.17), (0.10, 0.10, 0.032), "Mat_Prop_Stone", "#A45943", u_segs=7, v_segs=4)

    stocks[2].add_frustum((cx + 0.22, cy - 0.01, z0 + 0.016), 0.135, 0.145, 0.030, 8, "Mat_Arch_Timber", DARK_OAK)
    stocks[2].add_smooth_ellipsoid((cx + 0.22, cy - 0.01, z0 + 0.088), (0.108, 0.086, 0.074), "Mat_Prop_Crop", CURED_HAM_BROWN, u_segs=7, v_segs=5)

    _add_woodcraft_crate(stocks[3], cx + 0.46, cy + 0.01, z0, size=0.22, yaw_deg=-6.0, iron_bound=True)
    if tier >= 3:
        stocks[3].add_smooth_ellipsoid((cx + 0.46, cy + 0.01, z0 + 0.25), (0.084, 0.068, 0.056), "Mat_Prop_Crop", SMOKED_KIPPER_OCHRE, u_segs=6, v_segs=4)


def _build_smokehouse_tier(out_dir: str, tier: int) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=7200 + tier)
    em = EmissiveBuilder()
    flame_em = EmissiveBuilder()
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=7220 + tier * 7)
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_cozy_workshop_ground(
        pb,
        tier=tier,
        half_plot=1.46,
        x_span=(-1.28, 1.28),
        y_back=1.08,
        lobes=((-0.52, -0.44, 0.76, 0.60), (0.48, -0.86, 0.78, 0.54), (0.56, 0.22, 0.72, 0.64)),
        hearth_xy=(-0.56, 0.26) if tier == 1 else (0.58, 0.46),
        seed=7205 + tier,
    )

    if tier == 1:
        # T1 (`max_y ~ 1.88u`): 1.86u Timber & Bark A-Frame Tipi Smoker positioned side-by-side in
        # full unobstructed +45° view on West (`tx_s = -0.66, ty_s = -0.06`), paired with a pitched
        # Rain-Hood (`eave = 1.58u`) on East over the hanging meat rack & `0.75u` cured-meat counter!
        tx_s, ty_s = -0.66, -0.06
        r_tipi = 0.54
        for si in range(8):
            ang = si * (math.tau / 8.0)
            if math.sin(ang) < -0.55:
                continue
            pb.add_smooth_ellipsoid(
                (tx_s + math.cos(ang) * r_tipi, ty_s + math.sin(ang) * r_tipi, 0.08),
                (0.11, 0.10, 0.08), "Mat_Arch_Stone", RIVERSTONE_PALETTE[si % 4], u_segs=5, v_segs=3, flatten_bottom=0.5,
            )
        # Tapered weathered cedar-bark tipi shell stopping at `z = 1.68u` to form an open dark top smoke vent!
        pb.add_frustum((tx_s, ty_s, 0.48), r_tipi, 0.37, 0.88, 7, "Mat_Arch_Timber", WARM_OAK)
        pb.add_frustum((tx_s, ty_s, 1.30), 0.36, 0.15, 0.78, 7, "Mat_Arch_Timber", HONEY_OAK)
        pb.add_frustum((tx_s, ty_s, 1.67), 0.155, 0.145, 0.04, 7, "Mat_Prop_Iron", "#261E1A")
        # 6 crossed peeled-pole tipi ribs rising slightly past the smoke-vent mouth to `z = 1.86u`
        for pi in range(6):
            ang = pi * (math.tau / 6.0) + 0.25
            pb.add_beam_between(
                (tx_s + math.cos(ang) * (r_tipi + 0.03), ty_s + math.sin(ang) * (r_tipi + 0.03), 0.0),
                (tx_s - math.cos(ang) * 0.10, ty_s - math.sin(ang) * 0.10, 1.86),
                0.044, 0.044, "Mat_Arch_Timber", DARK_OAK, bevel=0.0,
            )
        # Front `-Y` bark smoke-flap opening revealing glowing `Flame` (`Emissive_Hearth`)!
        pb.add_box((tx_s, ty_s - 0.36, 0.42), (0.30, 0.14, 0.72), "Mat_Prop_Iron", "#241C18")
        flame_loc = (round(tx_s, 4), round(ty_s - 0.25, 4), 0.14)
        chim_loc = (round(tx_s, 4), round(ty_s, 4), 1.71)

        # Pitched 4-Post Rain-Hood (`x in [+0.14, +1.30], y in [-1.06, +0.62]`, `eave = 1.58u`, `ridge = 1.78u`)
        rx0, rx1, ry0, ry1 = 0.14, 1.30, -1.06, 0.62
        for px in (rx0 + 0.05, rx1 - 0.05):
            for py in (ry0 + 0.05, ry1 - 0.05):
                pb.add_beam_between((px, py, 0.0), (px, py, 1.58), 0.072, 0.072, "Mat_Arch_Timber", LOG_BARK, bevel=0.0)
        _add_gable_roof_clean(pb, rx0, rx1, ry0, ry1, 1.58, 1.78, shingle_palette=DARK_CEDAR_SHAKE, timber_hex=DARK_OAK, overhang=0.08, n_courses=2, shingle_w=0.42)
        _add_hanging_meat_rail(pb, 0.78, 0.16, z_bar=1.48, length_y=0.78)

        # `0.75u`-high Butcher Block & Cured-Meat Counter (`Stock_Primary_1..4`) under rain-hood
        ccx, ccy, cz_top = 0.70, -0.82, 0.75
        _add_cooling_counter(pb, ccx, ccy, 1.06, 0.36, cz_top, primitive=True, timber_hex=HONEY_OAK, leg_hex=DARK_OAK)
        _populate_smokehouse_stocks(stocks, ccx - 0.06, ccy, cz_top, tier=1)

        _add_cordwood(pb, -0.78, 0.88, 0.0, along_x=True)
        sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, -1.16, -1.12, scale=0.84)

    else:
        # T2..T5: Human-Scale Brick-and-Timber Smokehouses (`doors 0.64..0.66 x 1.36..1.38u`, `eaves 1.58..1.70u`,
        # warm weathered roofs — ZERO camo!) + Side-by-Side Covered Butcher's Curing Porch (`eave >= 1.60u`)!
        sx0, sx1, sy0, sy1 = -1.30, 0.14, -0.22, 1.28
        scx, scy = 0.5 * (sx0 + sx1), 0.5 * (sy0 + sy1)
        z_plinth = 0.36 if tier == 2 else 0.48
        z_eave = {2: 1.58, 3: 1.62, 4: 1.66, 5: 1.70}[tier]
        z_ridge = {2: 2.12, 3: 2.32, 4: 2.50, 5: 2.68}[tier]
        roof_pal = {
            2: THATCH_GOLDEN,
            3: DARK_CEDAR_SHAKE,
            4: WEATHERED_TERRACOTTA_ROOF,
            5: COOL_SLATE_ROOF,
        }[tier]

        pb.add_box((scx, scy, z_plinth * 0.5), (sx1 - sx0 + 0.06, sy1 - sy0 + 0.06, z_plinth), "Mat_Arch_Brick" if tier >= 3 else "Mat_Arch_Stone", WARM_BRICK_OVEN[0] if tier >= 3 else WARM_FIELDSTONE[0])
        wall_mat = "Mat_Arch_Timber" if tier <= 3 else "Mat_Arch_Plaster"
        wall_col = WARM_OAK if tier <= 3 else (OCHRE_COB_PALETTE[2] if tier == 4 else CREAM_PLASTER)
        pb.add_box((scx, scy, z_plinth + (z_eave - z_plinth) * 0.5), (sx1 - sx0, sy1 - sy0, z_eave - z_plinth), wall_mat, wall_col)
        _add_framing_clean(pb, sx0, sx1, sy0, sy1, z_plinth, z_eave, timber_hex=DARK_OAK, add_braces=(tier >= 3))

        # Human-Scale Iron-Strapped Oak Smoke-Vault Door (`0.64..0.66 x 1.36..1.38u`)
        _add_door_clean(
            pb, (scx - 0.14, sy0, 0.06), 0.64 if tier <= 3 else 0.66, 1.36 if tier <= 3 else 1.38,
            facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK,
        )

        _add_hipped_slate_roof(
            pb, sx0, sx1, sy0, sy1, z_eave - 0.02, z_ridge,
            slate_palette=roof_pal, overhang=0.13, timber_hex=DARK_OAK, n_courses=3, shingle_w=0.42,
        )

        # Open Louvered Ridge Smoke-Hood (`T2` `Chimney_Socket` at louver opening!) + `T3–T5` Brick Chimney (`+0.03u`!)
        pb.add_box((scx, scy, z_ridge + 0.11), (0.42, 0.42, 0.22), "Mat_Prop_Iron", "#241D19")
        for sgn_x in (-0.21, 0.21):
            for sgn_y in (-0.21, 0.21):
                pb.add_box((scx + sgn_x, scy + sgn_y, z_ridge + 0.12), (0.055, 0.055, 0.24), "Mat_Arch_Timber", DARK_OAK)
        for lz in (z_ridge + 0.08, z_ridge + 0.16):
            pb.add_box((scx, scy - 0.22, lz), (0.44, 0.03, 0.028), "Mat_Arch_Timber", HONEY_OAK, rot_deg=(24.0, 0.0, 0.0))
            pb.add_box((scx, scy + 0.22, lz), (0.44, 0.03, 0.028), "Mat_Arch_Timber", HONEY_OAK, rot_deg=(-24.0, 0.0, 0.0))
        pb.add_gable_roof_clean if False else _add_gable_roof_clean(
            pb, scx - 0.24, scx + 0.24, scy - 0.22, scy + 0.22, z_ridge + 0.23, z_ridge + 0.36,
            shingle_palette=roof_pal, timber_hex=DARK_OAK, overhang=0.06, n_courses=1, shingle_w=0.36,
        )

        if tier == 2:
            # Placed right at the open louver mouth (`z_ridge + 0.13 = 2.25u`), NOT on a closed thatch tip!
            chim_loc = (round(scx, 4), round(scy, 4), round(z_ridge + 0.13, 4))
        else:
            ch_x, ch_y = sx0 + 0.26, sy1 - 0.22
            ch_top = {3: 2.82, 4: 3.04, 5: 3.26}[tier]
            _add_brick_oven_chimney(
                pb, ch_x, ch_y, z_plinth, ch_top, w=0.36, d=0.36,
                twin_pots=(tier == 5), corbeled=(tier >= 4), brass_rim=(tier == 5),
            )
            # Exact `+0.03u` above brick chimney pot (ZERO floating +24cm offset!)
            chim_loc = (round(ch_x, 4), round(ch_y, 4), round(ch_top + 0.03, 4))

        # Built-in Brick Smoker Firebox Hearth on `+X` (`hx = 0.62, hy = 0.64`)
        hx_p, hy_p = 0.64, 0.64
        pb.add_box((hx_p, hy_p, 0.24), (0.72, 0.64, 0.48), "Mat_Arch_Brick", WARM_BRICK_OVEN[0])
        pb.add_box((hx_p, hy_p + 0.24, 0.62), (0.72, 0.18, 0.32), "Mat_Arch_Brick", WARM_BRICK_OVEN[1])
        pb.add_box((hx_p, hy_p - 0.02, 0.48), (0.44, 0.34, 0.08), "Mat_Prop_Iron", "#241C18")
        flame_loc = (round(hx_p, 4), round(hy_p - 0.04, 4), 0.52)

        # Covered Butcher's Curing Porch (`x in [+0.14, +1.32], y in [-1.10, +1.16]`, `eave = 1.60..1.66u >= 1.58u`)
        # sheltering BOTH the hanging smoked-meat hook rail AND `Stock_Primary_1..4` cured-meat counter,
        # while leaving the `0.64x1.36u` Smoke-Vault Door on `-X` 100% visible in isometric view!
        px0, px1, py0, py1 = 0.14, 1.32, -1.10, 1.16
        z_p_eave = {2: 1.60, 3: 1.62, 4: 1.64, 5: 1.66}[tier]
        z_p_high = z_p_eave + 0.24
        for px_c, py_c in ((px0 + 0.05, py0 + 0.05), (px1 - 0.05, py0 + 0.05), (px1 - 0.05, 0.04), (px1 - 0.05, py1 - 0.05)):
            pb.add_box((px_c, py_c, 0.06), (0.16, 0.16, 0.12), "Mat_Arch_Stone", WARM_FIELDSTONE[1])
            pb.add_beam_between((px_c, py_c, 0.12), (px_c, py_c, z_p_eave), 0.082, 0.082, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((px0 + 0.02, py0 + 0.05, z_p_eave - 0.03), (px1 - 0.02, py0 + 0.05, z_p_eave - 0.03), 0.078, 0.078, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((px1 - 0.05, py0 + 0.02, z_p_eave - 0.03), (px1 - 0.05, py1 - 0.02, z_p_eave - 0.03), 0.078, 0.078, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        _add_leanto_shingle_slope(
            pb,
            (px1 + 0.08, py1 + 0.06, z_p_eave),
            (px1 + 0.08, py0 - 0.06, z_p_eave),
            (px0 - 0.02, py1 + 0.06, z_p_high),
            (px0 - 0.02, py0 - 0.06, z_p_high),
            roof_pal,
            timber_hex=DARK_OAK,
            n_courses=2,
            shingle_w=0.44,
        )

        # Hanging Smoked-Meat Hook Rail & `0.75u`-High Cured-Meat Counter (`Stock_Primary_1..4`) 100% under porch roof!
        _add_hanging_meat_rail(pb, 1.02, -0.02, z_bar=z_p_eave - 0.08, length_y=0.88)
        ccx, ccy, cz_top = 0.72, -0.86, 0.75
        _add_cooling_counter(pb, ccx, ccy, 1.06, 0.36, cz_top, stone_base=(tier >= 4), timber_hex=HONEY_OAK, leg_hex=DARK_OAK)
        _populate_smokehouse_stocks(stocks, ccx - 0.06, ccy, cz_top, tier=tier)

        _add_barrel(pb, -1.14, -0.66, 0.0, scale=0.88)
        l_hex = GOLD_BRASS if tier == 5 else IRON_DARK
        sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (px0 + 0.02, py0 - 0.06, 1.68), iron_hex=l_hex, scale=0.88)

    # `Flame` (`Emissive_Hearth` mesh, zero rest rotation!) + `light_hearth_01`
    flame_em.add_box((0.0, 0.0, 0.0), (0.30, 0.22, 0.07), "Emissive_Hearth")
    flame_em.add_tapered_prism((-0.05, -0.02, 0.08), 0.068, 0.016, 0.16, 6, "Emissive_Hearth")
    flame_em.add_tapered_prism((0.05, 0.02, 0.07), 0.054, 0.014, 0.13, 5, "Emissive_Hearth")
    sockets["light_hearth_01"] = (round(flame_loc[0], 4), round(flame_loc[1] - 0.16, 4), round(flame_loc[2] + 0.14, 4))

    _clamp_all_verts_xy(pb, 1.47)
    for spb in stocks:
        _clamp_all_verts_xy(spb, 1.47)
    _strip_buried_pasture_faces(pb)
    pb.to_object(f"Smokehouse_T{tier}_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    em.to_object(f"smokehouse_t{tier}_Emissive")
    flame_em.to_object("Flame", location=flame_loc)
    _add_named_empty("Chimney_Socket", chim_loc)
    finalize_stock_builders(stocks, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"smokehouse_t{tier}", "building", footprint=(3, 3))


# ===========================================================================
# 4. FAMILY 3: DAIRY (`dairy_t1..t5.glb`, `3x3`, STRICT [-1.48, +1.48])
# ===========================================================================


def _add_coopered_butter_churn(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0, *, scale: float = 1.0, brass_hoops: bool = False) -> None:
    s = scale
    hoop_mat = "Mat_Prop_Gold" if brass_hoops else "Mat_Prop_Iron"
    hoop_col = GOLD_BRASS if brass_hoops else IRON_DARK
    pb.add_frustum((cx, cy, z0 + 0.26 * s), 0.18 * s, 0.14 * s, 0.52 * s, 9, "Mat_Prop_Wood", HONEY_OAK)
    for hz, hr in ((0.11, 0.175), (0.28, 0.158), (0.44, 0.145)):
        pb.add_frustum((cx, cy, z0 + hz * s), hr * s, hr * s, 0.028 * s, 9, hoop_mat, hoop_col)
    pb.add_frustum((cx, cy, z0 + 0.53 * s), 0.146 * s, 0.128 * s, 0.036 * s, 9, "Mat_Arch_Timber", DARK_OAK)
    pb.add_frustum((cx, cy, z0 + 0.80 * s), 0.022 * s, 0.022 * s, 0.54 * s, 6, "Mat_Prop_Planks", LUMBER_PLANKS[0])


def _add_screw_curd_press(pb: PartBuilder, cx: float, cy: float, z0: float = 0.74) -> None:
    """Wooden oak screw curd-press sitting atop a `0.74u` waist-high dairy pressing bench."""
    for sx in (-0.16, 0.16):
        pb.add_box((cx + sx, cy, z0 + 0.22), (0.045, 0.045, 0.44), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((cx, cy, z0 + 0.42), (0.38, 0.06, 0.055), "Mat_Arch_Timber", DARK_OAK)
    pb.add_frustum((cx, cy, z0 + 0.11), 0.12, 0.12, 0.20, 8, "Mat_Prop_Wood", HONEY_OAK)
    pb.add_frustum((cx, cy, z0 + 0.34), 0.022, 0.022, 0.26, 6, "Mat_Prop_Iron", IRON_DARK)
    pb.add_box((cx, cy, z0 + 0.48), (0.26, 0.03, 0.03), "Mat_Arch_Timber", WARM_OAK)


def _add_riverstone_milk_cooling_trough(pb: PartBuilder, cx: float, cy: float, *, n_cans: int = 2, brass_trim: bool = False) -> None:
    w, d, h = 0.84, 0.44, 0.26
    pb.add_box((cx, cy, (h - 0.04) * 0.5), (w, d, h - 0.04), "Mat_Arch_Stone", WARM_FIELDSTONE[0])
    for sy_r in (-d * 0.5 + 0.04, d * 0.5 - 0.04):
        pb.add_box((cx, cy + sy_r, h), (w, 0.075, 0.06), "Mat_Arch_Timber", DARK_OAK)
    for sx_r in (-w * 0.5 + 0.04, w * 0.5 - 0.04):
        pb.add_box((cx + sx_r, cy, h), (0.075, d - 0.13, 0.06), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((cx, cy, h - 0.012), (w - 0.15, d - 0.15, 0.034), "Mat_Prop_Water", POND_SPRING_WATER)
    xs = (-0.24, 0.0, 0.24) if n_cans == 3 else (-0.16, 0.16)
    for ox in xs:
        _add_milk_churn(pb, cx + ox, cy, 0.08, brass_trim=brass_trim, scale=0.98)


def _add_oak_cheese_aging_rack(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0, *, width: float = 0.92, n_shelves: int = 3) -> None:
    h_tot = 0.30 * n_shelves + 0.12
    for sx in (-width * 0.46, width * 0.46):
        for sy in (-0.13, 0.13):
            pb.add_box((cx + sx, cy + sy, z0 + h_tot * 0.5), (0.050, 0.050, h_tot), "Mat_Arch_Timber", DARK_OAK)
    for si in range(n_shelves):
        sz = z0 + 0.24 + si * 0.30
        pb.add_box((cx, cy, sz), (width, 0.28, 0.032), "Mat_Prop_Planks", LUMBER_PLANKS[1])
        for wx_i, ox in enumerate((-width * 0.28, 0.0, width * 0.28)):
            col = AGED_CHEDDAR_RUSSET if (si + wx_i) % 3 == 1 else AGED_GOUDA_OCHRE[(si + wx_i) % 2]
            pb.add_frustum((cx + ox, cy - 0.01, sz + 0.056), 0.11, 0.108, 0.086, 9, "Mat_Prop_Crop", col)


def _populate_dairy_stocks(stocks: Sequence[PartBuilder], cx: float, cy: float, z0: float, *, tier: int) -> None:
    stocks[0].add_frustum((cx - 0.38, cy, z0 + 0.054), 0.128, 0.125, 0.10, 10, "Mat_Prop_Crop", AGED_GOUDA_OCHRE[0])
    stocks[0].add_frustum((cx - 0.36, cy + 0.02, z0 + 0.14), 0.10, 0.098, 0.08, 10, "Mat_Prop_Crop", AGED_CHEDDAR_RUSSET)

    stocks[1].add_box((cx - 0.08, cy, z0 + 0.014), (0.24, 0.18, 0.026), "Mat_Arch_Timber", DARK_OAK)
    stocks[1].add_box((cx - 0.12, cy, z0 + 0.054), (0.11, 0.084, 0.058), "Mat_Prop_Crop", FARM_BUTTER_CREAM)
    stocks[1].add_box((cx - 0.01, cy + 0.01, z0 + 0.048), (0.09, 0.074, 0.048), "Mat_Prop_Crop", FARM_BUTTER_CREAM)

    stocks[2].add_frustum((cx + 0.22, cy - 0.01, z0 + 0.054), 0.126, 0.124, 0.10, 10, "Mat_Prop_Crop", AGED_GOUDA_OCHRE[1])
    _add_milk_churn(stocks[3], cx + 0.46, cy + 0.01, z0, brass_trim=(tier >= 4), scale=0.82)


def _build_dairy_tier(out_dir: str, tier: int) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=7300 + tier)
    em = EmissiveBuilder()
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=7320 + tier * 7)
    sockets: dict[str, tuple[float, float, float]] = {}
    chim_sock: tuple[float, float, float] | None = None

    _add_cozy_workshop_ground(
        pb,
        tier=tier,
        half_plot=1.46,
        x_span=(-1.28, 1.28),
        y_back=1.08,
        lobes=((-0.64, -0.68, 0.74, 0.58), (0.42, -0.88, 0.80, 0.54), (0.58, 0.16, 0.72, 0.66)),
        seed=7305 + tier,
    )

    if tier == 1:
        # T1 (`max_y ~ 1.92u`): Pitched thatched/canvas spring-canopy (`eave >= 1.58u`) sheltering
        # butter churn, curd press, spring trough, and `0.74u` `Stock_Primary_1..4` table!
        _add_pioneer_canvas_tarp(
            pb, -1.28, 1.26, -1.16, 0.92,
            z_eave=1.65, z_ridge=1.92, ridge_axis="X",
            canvas_a=CANVAS_OAT, canvas_b=CANVAS_CREAM, valance_h=0.07,
        )
        _add_coopered_butter_churn(pb, -0.78, 0.28, 0.0, scale=1.08)
        _add_cooling_counter(pb, -0.14, 0.36, 0.62, 0.40, 0.74, primitive=True)
        _add_screw_curd_press(pb, -0.14, 0.36, z0=0.74)
        _add_riverstone_milk_cooling_trough(pb, 0.72, 0.38, n_cans=2, brass_trim=False)

        dcx, dcy, dz_top = 0.22, -0.88, 0.74
        _add_cooling_counter(pb, dcx, dcy, 1.26, 0.36, dz_top, primitive=True, timber_hex=HONEY_OAK, leg_hex=DARK_OAK)
        _populate_dairy_stocks(stocks, dcx - 0.06, dcy, dz_top, tier=1)
        sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, -1.18, -1.16, scale=0.84)

    else:
        # T2..T5: True Human-Scale Cool Whitewashed Stone Springhouse & Creamery
        # (`doors 0.64..0.66 x 1.36..1.38u`, `house eaves 1.62..1.74u`, `ridges 2.38 -> 2.65 -> 2.90 -> 3.18u`)
        # + `>= 1.60u` Stone-and-Timber Shaded Veranda covering BOTH aging cheese racks AND `Stock_Primary_1..4` counter!
        bx0, bx1, by0, by1 = -1.30, 1.30, 0.16, 1.30
        bcx, bcy = 0.5 * (bx0 + bx1), 0.5 * (by0 + by1)
        z_stone_low = 0.48
        z_eave = {2: 1.62, 3: 1.66, 4: 1.70, 5: 1.74}[tier]
        z_ridge = {2: 2.38, 3: 2.65, 4: 2.90, 5: 3.18}[tier]
        roof_pal = THATCH_GOLDEN if tier == 2 else (DARK_CEDAR_SHAKE if tier == 3 else (COOL_SLATE_ROOF if tier == 4 else DEEP_CHARCOAL_SLATE))

        # Cool dressed fieldstone lower spring-wall + crisp whitewashed lime-plaster upper creamery walls
        pb.add_box((bcx, bcy, z_stone_low * 0.5), (bx1 - bx0 + 0.06, by1 - by0 + 0.06, z_stone_low), "Mat_Arch_Stone", WARM_FIELDSTONE[0])
        pb.add_box((bcx, bcy, z_stone_low + (z_eave - z_stone_low) * 0.5), (bx1 - bx0, by1 - by0, z_eave - z_stone_low), "Mat_Arch_Plaster", IVORY_PLASTER)
        _add_framing_clean(pb, bx0, bx1, by0, by1, z_stone_low, z_eave, x_posts=(0.0,), timber_hex=DARK_OAK, add_braces=True)
        _add_gable_end_walls(pb, bx0, bx1, by0, by1, z_eave, z_ridge - 0.02, "Mat_Arch_Plaster", IVORY_PLASTER)
        _add_gable_roof_clean(pb, bx0, bx1, by0, by1, z_eave - 0.02, z_ridge, shingle_palette=roof_pal, timber_hex=DARK_OAK, overhang=0.13, shingle_w=0.46, n_courses=3)

        # Compact Stone Scalding-Hearth Chimney + `Chimney_Socket` on `T3..T5`
        if tier >= 3:
            flue_top = {3: 2.74, 4: 2.98, 5: 3.24}[tier]
            chim_sock = _add_stone_forge_flue(pb, -0.96, 1.04, z_eave - 0.16, flue_top, w=0.34, d=0.34)

        # Human-Scale Dutch Creamery Door (`0.64..0.66 x 1.36..1.38u`) & Glowing Windows (`light_window_*`)
        _add_door_clean(
            pb, (-0.70, by0, 0.06), 0.64 if tier <= 3 else 0.66, 1.36 if tier <= 3 else 1.38,
            facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK,
        )
        sockets["light_window_01"] = _add_window_clean(
            pb, em, (0.56, by0, 1.02), 0.44, 0.40,
            facing="-Y", frame_hex=DARK_OAK, shutter_hex=MUTED_SLATE_SHUTTER,
        )
        if tier >= 4:
            sockets["light_window_02"] = _add_window_clean(
                pb, em, (bx0, bcy, z_eave + 0.34), 0.32, 0.30, facing="-X", frame_hex=DARK_OAK,
            )

        # `>= 1.60u` Stone-and-Timber Shaded Front Veranda (`x in [-1.30, +1.30], y in [-1.10, +0.16]`)
        vy0 = -1.10
        z_v_eave = {2: 1.60, 3: 1.62, 4: 1.64, 5: 1.66}[tier]
        for vx_p in (-1.24, -0.16, 1.24):
            pb.add_box((vx_p, vy0 + 0.05, 0.12), (0.20, 0.20, 0.24), "Mat_Arch_Stone", WARM_FIELDSTONE[1])
            pb.add_beam_between((vx_p, vy0 + 0.05, 0.24), (vx_p, vy0 + 0.05, z_v_eave), 0.084, 0.084, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((-1.28, vy0 + 0.05, z_v_eave - 0.03), (1.28, vy0 + 0.05, z_v_eave - 0.03), 0.080, 0.080, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        _add_leanto_shingle_slope(
            pb,
            (-1.36, vy0 - 0.06, z_v_eave),
            (1.36, vy0 - 0.06, z_v_eave),
            (-1.36, by0 + 0.02, z_eave - 0.02),
            (1.36, by0 + 0.02, z_eave - 0.02),
            roof_pal,
            timber_hex=DARK_OAK,
            n_courses=2,
            shingle_w=0.44,
        )

        # 100% UNDER SHADED VERANDA: Aging Cheese-Wheel Racks + Butter Churn + `0.74u` `Stock_Primary_1..4` Counter!
        _add_oak_cheese_aging_rack(pb, 0.72, -0.02, 0.0, width=0.96, n_shelves=3)
        _add_coopered_butter_churn(pb, -0.02, -0.22, 0.0, scale=1.08, brass_hoops=(tier == 5))

        dcx, dcy, dz_top = 0.56, -0.88, 0.74
        _add_cooling_counter(pb, dcx, dcy, 1.26, 0.36, dz_top, stone_base=(tier >= 4), timber_hex=HONEY_OAK, leg_hex=DARK_OAK)
        _populate_dairy_stocks(stocks, dcx - 0.06, dcy, dz_top, tier=tier)

        # Cool Riverstone Spring-Water Milk Trough chilling Pewter Milk Cans on front-left!
        _add_riverstone_milk_cooling_trough(pb, -0.80, -0.88, n_cans=3 if tier >= 4 else 2, brass_trim=(tier == 5))

        l_hex = GOLD_BRASS if tier == 5 else IRON_DARK
        sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (-0.16, vy0 - 0.06, 1.68), iron_hex=l_hex, scale=0.88)

    _clamp_all_verts_xy(pb, 1.47)
    for spb in stocks:
        _clamp_all_verts_xy(spb, 1.47)
    _strip_buried_pasture_faces(pb)
    pb.to_object(f"Dairy_T{tier}_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    em.to_object(f"dairy_t{tier}_Emissive")
    if chim_sock is not None:
        _add_named_empty("Chimney_Socket", chim_sock)
    finalize_stock_builders(stocks, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"dairy_t{tier}", "building", footprint=(3, 3))


# ===========================================================================
# 5. FAMILY 4: LOOM & TAILOR (`loom_t1..t5.glb`, `4x4`, STRICT [-1.96, +1.96])
# ===========================================================================


def _add_homespun_oak_loom(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0, *, yaw_deg: float = -18.0, tier: int = 1) -> None:
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    rot = (0.0, 0.0, yaw_deg)

    def pt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (cx + ca * lx - sa * ly, cy + sa * lx + ca * ly, z0 + lz)

    lw, ld, lh = 1.02, 0.82, 1.12
    for sx in (-lw * 0.46, lw * 0.46):
        for sy in (-ld * 0.45, ld * 0.45):
            pb.add_box(pt(sx, sy, lh * 0.5), (0.070, 0.070, lh), "Mat_Arch_Timber", DARK_OAK, rot_deg=rot)
        for rz in (0.62, lh - 0.05):
            pb.add_box(pt(sx, 0.0, rz), (0.060, ld, 0.060), "Mat_Arch_Timber", DARK_OAK, rot_deg=rot)
    for sy in (-ld * 0.45, ld * 0.45):
        pb.add_beam_between(pt(-lw * 0.50, sy, 0.64), pt(lw * 0.50, sy, 0.64), 0.085, 0.085, "Mat_Prop_Planks", LUMBER_PLANKS[0], bevel=0.0)
    pb.add_box(pt(0.0, -0.04, lh - 0.04), (lw + 0.06, 0.062, 0.062), "Mat_Arch_Timber", HONEY_OAK, rot_deg=rot)
    pb.add_box(pt(0.0, -0.04, 0.80), (lw * 0.86, 0.032, 0.25), "Mat_Arch_Timber", HONEY_OAK, rot_deg=rot)
    tweed_main = HOMESPUN_HEATHER_SLATE if tier >= 4 else HOMESPUN_RUSSET
    pb.add_box(pt(0.0, 0.15, 0.65), (lw * 0.82, ld * 0.42, 0.026), "Mat_Prop_Wool", HOMESPUN_FLAX, rot_deg=rot)
    pb.add_box(pt(0.0, -0.16, 0.655), (lw * 0.82, ld * 0.42, 0.030), "Mat_Arch_Awning", tweed_main, rot_deg=rot)
    pb.add_box(pt(0.0, -0.03, 0.662), (lw * 0.83, 0.10, 0.032), "Mat_Arch_Awning", HOMESPUN_OCHRE, rot_deg=rot)
    pb.add_box(pt(0.0, -ld * 0.46, 0.44), (lw * 0.80, 0.038, 0.36), "Mat_Arch_Awning", tweed_main, rot_deg=rot)
    pb.add_box(pt(0.0, -ld * 0.66, 0.38), (0.62, 0.20, 0.044), "Mat_Prop_Planks", LUMBER_PLANKS[1], rot_deg=rot)
    for sx_b in (-0.22, 0.22):
        pb.add_box(pt(sx_b, -ld * 0.66, 0.19), (0.046, 0.18, 0.38), "Mat_Arch_Timber", DARK_OAK, rot_deg=rot)


def _add_spoked_spinning_wheel(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0, *, yaw_deg: float = 28.0) -> None:
    rad = math.radians(yaw_deg)
    u_ax = Vector((math.cos(rad), math.sin(rad), 0.0))
    up_ax = Vector((0.0, 0.0, 1.0))
    rot = (0.0, 0.0, yaw_deg)

    pb.add_box((cx, cy, z0 + 0.32), (0.62, 0.18, 0.048), "Mat_Arch_Timber", HONEY_OAK, rot_deg=rot)
    for lx in (-0.23, 0.23):
        p = Vector((cx, cy, z0)) + u_ax * lx
        pb.add_beam_between((p.x, p.y, z0 + 0.31), (p.x + lx * 0.16, p.y, z0), 0.036, 0.036, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    wc = Vector((cx, cy, z0 + 0.60)) + u_ax * 0.16
    n_seg = 10
    for k in range(n_seg):
        a0 = k * (math.tau / n_seg)
        a1 = (k + 1) * (math.tau / n_seg)
        p0 = wc + u_ax * (math.cos(a0) * 0.24) + up_ax * (math.sin(a0) * 0.24)
        p1 = wc + u_ax * (math.cos(a1) * 0.24) + up_ax * (math.sin(a1) * 0.24)
        pb.add_beam_between(tuple(p0), tuple(p1), 0.030, 0.030, "Mat_Arch_Timber", WARM_OAK, bevel=0.0)
        if k % 2 == 0:
            pb.add_beam_between(tuple(wc), tuple(p0), 0.020, 0.020, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
    dc = Vector((cx, cy, z0 + 0.64)) - u_ax * 0.20
    pb.add_box((dc.x, dc.y, z0 + 0.48), (0.032, 0.032, 0.30), "Mat_Arch_Timber", DARK_OAK)
    pb.add_smooth_ellipsoid((dc.x, dc.y, dc.z), (0.080, 0.080, 0.10), "Mat_Prop_Wool", "#F4EFE2", u_segs=6, v_segs=4)


def _add_oak_fulling_tubs(pb: PartBuilder, cx: float, cy: float) -> None:
    for ox, oy, liq, rv in ((-0.20, 0.08, HOMESPUN_HEATHER_SLATE, 0.21), (0.18, -0.09, "#9E763B", 0.18)):
        vx, vy = cx + ox, cy + oy
        pb.add_frustum((vx, vy, 0.14), rv * 0.90, rv, 0.28, 9, "Mat_Prop_Wood", WARM_OAK)
        pb.add_frustum((vx, vy, 0.10), rv * 0.96, rv * 0.96, 0.026, 9, "Mat_Prop_Iron", IRON_DARK)
        pb.add_frustum((vx, vy, 0.23), rv * 1.00, rv * 1.00, 0.026, 9, "Mat_Prop_Iron", IRON_DARK)
        pb.add_frustum((vx, vy, 0.265), rv * 0.89, rv * 0.89, 0.018, 9, "Mat_Arch_Awning", liq)


def _populate_loom_cloth_stocks(stocks: Sequence[PartBuilder], cx: float, cy: float, z0: float, *, tier: int) -> None:
    _add_woven_cloth_bolt(stocks[0], cx - 0.18, cy - 0.10, z0, color_hex=HOMESPUN_BOLT_PALETTE[0], yaw_deg=4.0, length=0.38, r=0.076)
    _add_woven_cloth_bolt(stocks[0], cx + 0.20, cy - 0.10, z0, color_hex=HOMESPUN_BOLT_PALETTE[1], yaw_deg=-5.0, length=0.38, r=0.076)

    _add_woven_cloth_bolt(stocks[1], cx - 0.18, cy + 0.10, z0, color_hex=HOMESPUN_FLAX, yaw_deg=-3.0, length=0.38, r=0.076)
    _add_woven_cloth_bolt(stocks[1], cx + 0.20, cy + 0.10, z0, color_hex=HOMESPUN_BOLT_PALETTE[3], yaw_deg=5.0, length=0.38, r=0.076)

    for col_f, dz in ((HOMESPUN_BOLT_PALETTE[0], 0.155), (HOMESPUN_BOLT_PALETTE[2], 0.214)):
        stocks[2].add_box((cx - 0.15, cy, z0 + dz), (0.30, 0.25, 0.055), "Mat_Arch_Awning", col_f)
    stocks[2].add_box((cx - 0.15, cy, z0 + 0.214), (0.31, 0.044, 0.12), "Mat_Prop_Gold", GOLD_BRASS)

    _add_woven_cloth_bolt(stocks[3], cx + 0.18, cy - 0.01, z0 + 0.152, color_hex=HOMESPUN_BOLT_PALETTE[1], yaw_deg=88.0, length=0.38, r=0.074)
    if tier >= 3:
        _add_woven_cloth_bolt(stocks[3], cx + 0.02, cy, z0 + 0.295, color_hex=HOMESPUN_FLAX, yaw_deg=2.0, length=0.36, r=0.070)


def _build_loom_tier(out_dir: str, tier: int) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=7400 + tier)
    em = EmissiveBuilder()
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=7420 + tier * 7)
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_cozy_workshop_ground(
        pb,
        tier=tier,
        half_plot=1.96,
        x_span=(-1.60, 1.68),
        y_back=1.34,
        lobes=((-0.94, -0.68, 0.90, 0.72), (0.34, -0.34, 1.06, 0.86), (0.86, -1.08, 0.90, 0.70)),
        seed=7405 + tier,
    )

    if tier == 1:
        # T1 (`max_y ~ 1.94u`): Pitched 4-pole pioneer canvas awning (`valance >= 1.58u, ridge = 1.94u`)
        # sheltering the wooden treadle loom, spinning wheel, AND `0.74u` `Stock_Primary_1..4` cloth-bolt table!
        _add_pioneer_canvas_tarp(
            pb, -1.28, 1.44, -1.28, 1.04,
            z_eave=1.65, z_ridge=1.94, ridge_axis="X",
            canvas_a=CANVAS_OAT, canvas_b=CANVAS_CREAM, valance_h=0.07,
        )
        _add_homespun_oak_loom(pb, -0.38, 0.28, 0.0, yaw_deg=-16.0, tier=1)
        _add_spoked_spinning_wheel(pb, 0.74, 0.28, 0.0, yaw_deg=26.0)

        tcx, tcy, tz_top = 0.64, -0.88, 0.74
        _add_cooling_counter(pb, tcx, tcy, 1.06, 0.48, tz_top, primitive=True, timber_hex=HONEY_OAK, leg_hex=DARK_OAK)
        _populate_loom_cloth_stocks(stocks, tcx, tcy, tz_top, tier=1)

        _add_oak_fulling_tubs(pb, -1.26, -0.66)
        add_universal_wool_bundle(pb, -1.46, 0.34, 0.016, yaw_deg=18.0, scale=0.92, detailed=False)
        sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, -1.58, -1.38, scale=0.86)

    else:
        # T2..T5: Human-Scale Weaver's Cottage (`doors 0.66 x 1.38u`, `eaves 1.68..1.84u`,
        # warm cedar -> weathered terracotta -> blue-slate roofs — ZERO camo roof!) stepped forward on `-X`
        # so its full cottage facade & door read clearly alongside the spacious East Weaving Veranda!
        wx0, wx1, wy0, wy1 = -1.72, -0.34, -0.78, 1.40
        wcx, wcy = 0.5 * (wx0 + wx1), 0.5 * (wy0 + wy1)
        z_eave = {2: 1.68, 3: 1.74, 4: 1.80, 5: 1.86}[tier]
        z_ridge = {2: 2.38, 3: 2.64, 4: 2.90, 5: 3.18}[tier]
        roof_pal = {
            2: THATCH_GOLDEN,
            3: DARK_CEDAR_SHAKE,
            4: WEATHERED_TERRACOTTA_ROOF,
            5: COOL_SLATE_ROOF,
        }[tier]
        wall_mat = "Mat_Arch_Timber" if tier <= 3 else "Mat_Arch_Plaster"
        wall_col = WARM_OAK if tier == 2 else (BARN_TRIM_CREAM if tier == 3 else (CREAM_PLASTER if tier == 4 else IVORY_PLASTER))

        pb.add_box((wcx, wcy, 0.06), (wx1 - wx0 + 0.06, wy1 - wy0 + 0.06, 0.12), "Mat_Arch_Stone", WARM_FIELDSTONE[0])
        pb.add_box((wcx, wcy, 0.12 + (z_eave - 0.12) * 0.5), (wx1 - wx0, wy1 - wy0, z_eave - 0.12), wall_mat, wall_col)
        _add_framing_clean(pb, wx0, wx1, wy0, wy1, 0.12, z_eave, y_posts=(wcy,), timber_hex=DARK_OAK, add_braces=(tier >= 3))
        _add_hipped_slate_roof(
            pb, wx0, wx1, wy0, wy1, z_eave - 0.02, z_ridge,
            slate_palette=roof_pal, overhang=0.14, timber_hex=DARK_OAK,
            n_courses=3, shingle_w=0.44, stone_finials=(tier == 5),
        )

        # Human-Scale Door (`0.66 x 1.38u`) & Glowing Windows (`light_window_*`)
        _add_door_clean(pb, (wcx - 0.24, wy0, 0.06), 0.66, 1.38, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
        sockets["light_window_01"] = _add_window_clean(
            pb, em, (wcx + 0.36, wy0, 1.02), 0.36, 0.38,
            facing="-Y", frame_hex=DARK_OAK, shutter_hex=MUTED_SAGE_SHUTTER if tier >= 3 else None,
        )
        sockets["light_window_02"] = _add_window_clean(
            pb, em, (wx0, wcy - 0.18, 1.02), 0.40, 0.38,
            facing="-X", frame_hex=DARK_OAK, shutter_hex=MUTED_SAGE_SHUTTER if tier >= 4 else None,
        )

        # Spacious Covered East Weaving Veranda (`x in [-0.34, +1.64], y in [-1.30, +1.36]`, `z_deck = 0.05u`)
        px0, px1, py0, py1 = -0.34, 1.64, -1.30, 1.36
        pcx, pcy = 0.5 * (px0 + px1), 0.5 * (py0 + py1)
        z_deck = 0.05
        pb.add_box((pcx, pcy, z_deck * 0.5), (px1 - px0, py1 - py0, z_deck), "Mat_Prop_Planks", LUMBER_PLANKS[0])

        # Veranda header underside = `z_v_eave - 0.04 >= 1.67u` -> `>= 1.62u` net clearance above `z_deck = 0.05u`!
        z_v_eave = {2: 1.71, 3: 1.73, 4: 1.75, 5: 1.77}[tier]
        z_v_high = z_v_eave + 0.26
        for px_c, py_c in ((px0 + 0.06, py0 + 0.06), (px1 - 0.06, py0 + 0.06), (px1 - 0.06, 0.04), (px1 - 0.06, py1 - 0.06)):
            pb.add_box((px_c, py_c, z_deck + 0.05), (0.16, 0.16, 0.10), "Mat_Arch_Stone", WARM_FIELDSTONE[1])
            pb.add_beam_between((px_c, py_c, z_deck + 0.10), (px_c, py_c, z_v_eave), 0.092, 0.092, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((px0 + 0.02, py0 + 0.06, z_v_eave - 0.03), (px1 - 0.02, py0 + 0.06, z_v_eave - 0.03), 0.084, 0.084, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_beam_between((px1 - 0.06, py0 + 0.02, z_v_eave - 0.03), (px1 - 0.06, py1 - 0.02, z_v_eave - 0.03), 0.084, 0.084, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        # Rear yarn-spool wall inside veranda
        pb.add_box((pcx, py1 - 0.05, z_deck + (z_v_eave - z_deck) * 0.5), (px1 - px0, 0.08, z_v_eave - z_deck), wall_mat, wall_col)
        for sz in (0.56, 0.96, 1.34):
            pb.add_box((pcx, py1 - 0.16, sz - 0.07), (1.36, 0.18, 0.03), "Mat_Prop_Planks", LUMBER_PLANKS[1])
            for ki, sx_sp in enumerate((0.10, 0.44, 0.78, 1.12)):
                pb.add_frustum((sx_sp, py1 - 0.16, sz), 0.054, 0.046, 0.12, 8, "Mat_Arch_Awning", HOMESPUN_BOLT_PALETTE[(ki + int(sz * 3)) % 4])

        _add_leanto_shingle_slope(
            pb,
            (px1 + 0.12, py1 + 0.10, z_v_eave),
            (px1 + 0.12, py0 - 0.10, z_v_eave),
            (px0 - 0.04, py1 + 0.10, z_v_high),
            (px0 - 0.04, py0 - 0.10, z_v_high),
            roof_pal,
            timber_hex=DARK_OAK,
            n_courses=3,
            shingle_w=0.46,
        )

        # 100% UNDER VERANDA ROOF: 4-Post Treadle Loom + Spoked Spinning Wheel + `0.75u` `Stock_Primary_1..4` Cloth Table!
        _add_homespun_oak_loom(pb, 0.46, 0.50, z_deck, yaw_deg=-16.0, tier=tier)
        _add_spoked_spinning_wheel(pb, 1.18, -0.14, z_deck, yaw_deg=28.0)

        tcx, tcy, tz_top = 0.74, -0.96, z_deck + 0.72
        _add_cooling_counter(pb, tcx, tcy, 1.10, 0.48, tz_top, stone_base=(tier == 5), timber_hex=HONEY_OAK, leg_hex=DARK_OAK)
        _populate_loom_cloth_stocks(stocks, tcx, tcy, tz_top, tier=tier)

        # Front-Left Botanical Dye/Fulling Tubs + Wool Basket + High Hanging Lanterns (`bottom >= 1.62u`)
        _add_oak_fulling_tubs(pb, -1.32, -1.28)
        add_universal_wool_bundle(pb, -0.74, -1.24, 0.016, yaw_deg=16.0, scale=0.90, detailed=False)

        l_hex = GOLD_BRASS if tier == 5 else IRON_DARK
        sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (px0 + 0.04, py0 - 0.06, 1.72), iron_hex=l_hex, scale=0.88)
        if tier >= 4:
            sockets["light_lantern_02"] = _add_lantern_clean(pb, em, (px1 - 0.06, py0 - 0.06, 1.72), iron_hex=l_hex, scale=0.86)

    _clamp_all_verts_xy(pb, 1.95)
    for spb in stocks:
        _clamp_all_verts_xy(spb, 1.95)
    _strip_buried_pasture_faces(pb)
    pb.to_object(f"Loom_T{tier}_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    em.to_object(f"loom_t{tier}_Emissive")
    finalize_stock_builders(stocks, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, f"loom_t{tier}", "building", footprint=(4, 4))


# ===========================================================================
# 6. Batch 4 Export Orchestrator, Strict glTF 2.0 Verification & Manifest Upsert
# ===========================================================================


def build_batch4_workshops(out_dir: str) -> list[AssetExportRecord]:
    records: list[AssetExportRecord] = []
    for tier in range(1, 6):
        records.append(_build_windmill_tier(out_dir, tier))
    for tier in range(1, 6):
        records.append(_build_smokehouse_tier(out_dir, tier))
    for tier in range(1, 6):
        records.append(_build_dairy_tier(out_dir, tier))
    for tier in range(1, 6):
        records.append(_build_loom_tier(out_dir, tier))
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


def _verify_batch4_exports(out_dir: str, records: Sequence[AssetExportRecord]) -> None:
    expected = {f"{fam}_t{t}" for fam in ("windmill", "smokehouse", "dairy", "loom") for t in range(1, 6)}
    got = {r.stem for r in records}
    if got != expected or len(records) != 20:
        raise AssertionError(f"Expected 20 Batch 4 workshops, got {len(records)}: missing={expected - got}")

    allowed_prefixes = VALID_MAT_PREFIXES + tuple(EMISSIVE_MAT_COLORS.keys())
    by_family: dict[str, list[AssetExportRecord]] = {"windmill": [], "smokehouse": [], "dairy": [], "loom": []}

    for rec in records:
        fam = rec.stem.rsplit("_t", 1)[0]
        tier = int(rec.stem[-1])
        by_family[fam].append(rec)

        glb_path = os.path.join(out_dir, rec.file)
        if not os.path.isfile(glb_path):
            raise AssertionError(f"Missing GLB: {glb_path}")
        if rec.triangles > 6000:
            raise AssertionError(f"{rec.stem}: Tri count {rec.triangles} exceeds 6,000")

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

        is_4x4 = rec.stem.startswith(("windmill_", "loom_"))
        exp_fp = [4, 4] if is_4x4 else [3, 3]
        if list(rec.footprint) != exp_fp:
            raise AssertionError(f"{rec.stem}: Expected footprint {exp_fp}, got {rec.footprint}")

        if bmin[1] < -0.03 or bmin[1] > 0.03:
            raise AssertionError(f"{rec.stem}: Grounding min_y={bmin[1]} out of [-0.03, 0.03]")

        bound_lim = 2.44 if rec.stem.startswith("windmill_") else (1.98 if is_4x4 else 1.48)
        if bmin[0] < -bound_lim - 1e-3 or bmax[0] > bound_lim + 1e-3 or bmin[2] < -bound_lim - 1e-3 or bmax[2] > bound_lim + 1e-3:
            raise AssertionError(f"{rec.stem}: Exceeds ±{bound_lim}u bounds! min={bmin}, max={bmax}")

        for sn in ("Stock_Primary_1", "Stock_Primary_2", "Stock_Primary_3", "Stock_Primary_4"):
            if sn not in node_map:
                raise AssertionError(f"{rec.stem}: Missing '{sn}'")
        if "light_lantern_01" not in node_map or "Emissive_Lantern" not in mats:
            raise AssertionError(f"{rec.stem}: Missing light_lantern_01 or Emissive_Lantern")

        if fam == "windmill":
            if "Windmill_Sails" not in node_map:
                raise AssertionError(f"{rec.stem}: Missing 'Windmill_Sails' dynamic rotor node")
            s_node = node_map["Windmill_Sails"]
            if "rotation" in s_node:
                raise AssertionError(f"{rec.stem}: 'Windmill_Sails' must have zero rest rotation, got {s_node['rotation']}")
            tr = s_node.get("translation", [0.0, 0.0, 0.0])
            if tr[1] < 2.05 or tr[2] < 0.55:
                raise AssertionError(f"{rec.stem}: 'Windmill_Sails' hub translation {tr} below human-scale (ty>=2.05, tz>=0.55)")

        if fam == "smokehouse":
            for req_n in ("Flame", "light_hearth_01", "Chimney_Socket"):
                if req_n not in node_map:
                    raise AssertionError(f"{rec.stem}: Missing smokehouse node '{req_n}'")
            if "Emissive_Hearth" not in mats:
                raise AssertionError(f"{rec.stem}: Missing Emissive_Hearth")

        if fam == "dairy" and tier >= 3:
            if "Chimney_Socket" not in node_map:
                raise AssertionError(f"{rec.stem}: Missing dairy scalding-hearth Chimney_Socket")

    for fam, recs in by_family.items():
        recs_sorted = sorted(recs, key=lambda r: int(r.stem[-1]))
        heights = [r.bbox_three_yup["max"][1] for r in recs_sorted]
        for idx in range(len(heights) - 1):
            if not (heights[idx] < heights[idx + 1] - 0.05):
                raise AssertionError(f"{fam}: non-monotonic heights T{idx+1}={heights[idx]:.3f} >= T{idx+2}={heights[idx+1]:.3f} ({heights})")


def main() -> None:
    t0 = time.time()
    os.makedirs(OUT_MODELS_DIR, exist_ok=True)
    records = build_batch4_workshops(OUT_MODELS_DIR)
    _verify_batch4_exports(OUT_MODELS_DIR, records)
    manifest_path, total_manifest = upsert_records_into_manifest(OUT_MODELS_DIR, records)
    dt = time.time() - t0
    print(f"\n[v1_artisan_workshops] SUCCESS: Exported & verified {len(records)}/20 GLBs in {dt:.1f}s -> {manifest_path} (manifest total={total_manifest}):")
    for r in records:
        sz = r.bbox_three_yup["size"]
        bmax = r.bbox_three_yup["max"]
        print(f"  - {r.file:<24} fp={str(r.footprint):<8} tris={r.triangles:>5}  max_y={bmax[1]:.3f}  size=({sz[0]:.2f}, {sz[1]:.2f}, {sz[2]:.2f})")


if __name__ == "__main__":
    main()
