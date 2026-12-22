"""
Trade Frontier v1.0 — Batch 5: World Trade & Fishing Landmarks, 5 New 12-Node Villager Roles,
2 Swappable Tools & 11 Compact Hauler Carry Props (`tools/blender/v1_trade_chars_carries.py`, `22` GLBs)

Deliverables (`22` standalone `.glb` models):
  1. World Trade & Fishing Props (`4` GLBs, `category="prop"`):
     - `frontier_market_stall.glb` (`8x6` subunits / `4.0u x 3.0u`, `footprint=(4, 3)`):
       Open-through cozy small-town timber market stall w/ scalloped cinnamon-and-cream striped
       cloth awning (`-Y` & `+Y` readable under both `yaw = Math.PI` in-world & `+45°` thumbnail!),
       Seed Barrels & brass balance scale, Livestock Hitching Post w/ hay & water pail, pinned
       wooden Caravan Order Board w/ parchment notices & wax seals, and `light_lantern_01`.
     - `coastal_trade_pier.glb` (`10x8` subunits / `5.0u x 4.0u`, `footprint=(5, 4)`):
       Weathered-oak shoreline jetty extending from landward stone/timber abutment (`+Y`) out to
       seaward pier head (`-Y`, aligning with `rotation.y = +Math.PI/2` over the SE harbor cove!),
       pilings, turned oak & iron mooring bollards w/ coiled rope, cargo jib crane post, shore
       crates/barrels/sacks, and harbor lanterns (`light_lantern_01`, `light_lantern_02`).
     - `trade_boat.glb` (`footprint=(2, 4)`):
       Clinker-planked frontier gaff-rigged supply sailboat (`bow` toward `-Y` -> Three.js `+Z`,
       matching `pitch` around `X` and `roll` around `Z` in `worldScene.ts`), unbleached cream-linen
       gaff mainsail & jib, bow lantern (`light_lantern_01`), and 4 isolated dynamic **`Cargo_1..4`**
       hold slots (`bake_ground_ao=False`, non-zero translations).
     - `prop_fishing_bobber.glb` (`footprint=(1, 1)`):
       Cozy red-and-cream cork fishing bobber for Pond Fishing.

  2. 5 New Villager Roles (`5` GLBs, `category="villager"`, exact `1.45u` 12-node zero-rest-rotation rig):
     - `villager_miller.glb`, `villager_cook.glb`, `villager_dairyman.glb`,
       `villager_weaver.glb`, `villager_rancher.glb`

  3. 2 New Swappable Tools (`2` GLBs, `category="tool"`, grip centered at `(0, 0, 0)` forward `-Y`):
     - `tool_watering_can.glb`, `tool_fishing_rod.glb`

  4. 11 New Compact Hauler Carry Props (`11` GLBs, `category="carry"`):
     - `carry_crop_crate.glb`, `carry_flour_sack.glb`, `carry_feed_sack.glb`,
       `carry_eggs_basket.glb`, `carry_milk_churn.glb`, `carry_meat_crate.glb`,
       `carry_dairy_crate.glb`, `carry_cloth_bolt.glb`, `carry_woodcraft.glb`,
       `carry_stonework.glb`, `carry_fish_basket.glb`

Usage:
    blender --background --python-exit-code 1 --python tools/blender/v1_trade_chars_carries.py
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

from bare_sand_kit import clamp_pb_footprint  # noqa: E402
from buildings import (  # noqa: E402
    CEDAR_PLANK,
    CREAM_PLASTER,
    DARK_OAK,
    GOLD_BRASS,
    HONEY_OAK,
    IRON_DARK,
    LIMESTONE_PALETTE,
    RIVERSTONE_PALETTE,
    WARM_OAK,
)
from canonical_goods import (  # noqa: E402
    HAY_BALE_TONES,
    LUMBER_PLANKS,
    add_universal_wheat_bale,
)
from handcrafted_buildings import (  # noqa: E402
    LOG_BARK,
    LOG_CUT_END,
    RAWHIDE_CORD,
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
)
from props_wildlife_chars import (  # noqa: E402
    _build_villager,
)
from tier5_workshops import (  # noqa: E402
    AWNING_CINNAMON,
    AWNING_CREAM_WARM,
    COOL_SLATE_ROOF,
    DARK_CEDAR_SHAKE,
    _add_awning_clean,
    _add_barrel,
    _add_curved_flagstone_patio,
    _add_hipped_slate_roof,
    _add_lantern_clean,
)
from v1_artisan_workshops import (  # noqa: E402
    AGED_CHEDDAR_RUSSET,
    AGED_GOUDA_OCHRE,
    CURED_HAM_BROWN,
    FARM_BUTTER_CREAM,
    HOMESPUN_BOLT_PALETTE,
    HOMESPUN_FLAX,
    HOMESPUN_OCHRE,
    HOMESPUN_RUSSET,
    POND_SPRING_WATER,
    SAIL_UNBLEACHED_LINEN,
    SAIL_WARM_OAT,
    SMOKED_KIPPER_OCHRE,
    WARM_FIELDSTONE,
)
from v1_farms_and_crops import (  # noqa: E402
    CABBAGE_HEART,
    CABBAGE_OUTER,
    CARROT_FRONDS,
    CARROT_ORANGE,
    CORN_COB_GOLD,
    PUMPKIN_ORANGE,
    merge_records_into_manifest,
)
from v1_storages import (  # noqa: E402
    EGG_SHELL_CREAM,
    _add_milk_churn,
    _add_stonework_millstone,
    _add_tied_grain_or_flour_sack,
    _add_woodcraft_crate,
    _add_woven_cloth_bolt,
)


# ===========================================================================
# 1. WORLD TRADE & FISHING PROPS (`4` GLBs)
# ===========================================================================


def build_frontier_market_stall(out_dir: str) -> AssetExportRecord:
    """
    `frontier_market_stall.glb` (`8x6` subunits / `4.0u x 3.0u`, `footprint=(4, 3)`):
    Open-through cozy civic market pavilion (`±1.92u x ±1.42u`):
      - Striped cinnamon-and-cream cloth awning overhanging BOTH `-Y` and `+Y` so it reads
        open & welcoming both in-world (`yaw = Math.PI`) and in `+45°` UI thumbnails!
      - Open Seed Barrels (golden wheat, corn & pumpkin seeds) + brass market scale on counter
      - Sturdy oak Livestock Hitching Post w/ iron tether rings, hay bale & water bucket (`-X`)
      - Shingled wooden Caravan Order Board w/ pinned parchment contracts & red wax seals (`+X`)
    """
    clear_scene()
    pb = PartBuilder(seed=8101)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_curved_flagstone_patio(
        pb,
        lobes=(
            (-0.15, 0.0, 1.38, 1.12),
            (-1.28, -0.18, 0.68, 0.86),
            (1.32, 0.06, 0.66, 0.86),
        ),
        seed=8102,
    )

    # Central Raised Timber Market Stall Platform (`x in [-1.06, +0.86], y in [-0.74, +0.74]`)
    sx0, sx1, sy0, sy1 = -1.06, 0.86, -0.74, 0.74
    scx, scy = 0.5 * (sx0 + sx1), 0.5 * (sy0 + sy1)
    pb.add_box((scx, scy, 0.06), (sx1 - sx0 + 0.08, sy1 - sy0 + 0.08, 0.12), "Mat_Arch_Stone", WARM_FIELDSTONE[0], bevel=0.012)
    pb.add_box((scx, scy, 0.125), (sx1 - sx0, sy1 - sy0, 0.028), "Mat_Prop_Planks", LUMBER_PLANKS[0])

    # 4 Chamfered Dark-Oak Corner Posts + Knee Braces + Two-Sided Striped Market Canopy Roof!
    z_eave = 1.62
    z_peak = 2.08
    for px in (sx0 + 0.06, sx1 - 0.06):
        for py in (sy0 + 0.06, sy1 - 0.06):
            pb.add_box((px, py, 0.12 + (z_eave - 0.12) * 0.5), (0.11, 0.11, z_eave - 0.12), "Mat_Arch_Timber", DARK_OAK, bevel=0.010)
            pb.add_box((px, py, 0.20), (0.15, 0.15, 0.14), "Mat_Arch_Stone", WARM_FIELDSTONE[1], bevel=0.008)
    for py in (sy0 + 0.06, sy1 - 0.06):
        pb.add_box((scx, py, z_eave - 0.05), (sx1 - sx0, 0.09, 0.09), "Mat_Arch_Timber", DARK_OAK)
        pb.add_beam_between((sx0 + 0.08, py, z_eave - 0.34), (sx0 + 0.38, py, z_eave - 0.06), 0.052, 0.052, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)
        pb.add_beam_between((sx1 - 0.08, py, z_eave - 0.34), (sx1 - 0.38, py, z_eave - 0.06), 0.052, 0.052, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)

    # Pitched Striped Cinnamon-and-Cream Cloth Canopy Roof (`7` alternating stripes visible from every angle!)
    n_str = 7
    tot_w = (sx1 - sx0) + 0.28
    sw = tot_w / n_str
    for si in range(n_str):
        col_s = AWNING_CINNAMON if si % 2 == 0 else AWNING_CREAM_WARM
        x_s = (sx0 - 0.14) + (si + 0.5) * sw
        for sgn_y in (-1.0, 1.0):
            pb.add_beam_between(
                (x_s, scy, z_peak),
                (x_s, scy + sgn_y * (0.5 * (sy1 - sy0) + 0.22), z_eave - 0.05),
                sw + 0.012,
                0.048,
                "Mat_Arch_Awning",
                col_s,
                bevel=0.006,
            )
            # Scalloped front & rear valance tabs
            pb.add_box(
                (x_s, scy + sgn_y * (0.5 * (sy1 - sy0) + 0.23), z_eave - 0.13),
                (sw * 0.92, 0.036, 0.12),
                "Mat_Arch_Awning",
                col_s,
                bevel=0.008,
            )
    pb.add_box((scx, scy, z_peak + 0.03), (tot_w + 0.04, 0.09, 0.07), "Mat_Arch_Timber", DARK_OAK, bevel=0.008)

    # Double-accessible Honey-Oak Merchant Counter + Brass Balance Scale & Seed Packets!
    pb.add_box((scx - 0.06, scy, 0.46), (1.42, 0.62, 0.66), "Mat_Arch_Timber", WARM_OAK, bevel=0.012)
    pb.add_box((scx - 0.06, scy, 0.81), (1.54, 0.74, 0.06), "Mat_Prop_Planks", HONEY_OAK, bevel=0.008)
    # Brass balance scale on counter
    pb.add_box((scx + 0.34, scy, 0.99), (0.040, 0.040, 0.30), "Mat_Prop_Gold", GOLD_BRASS)
    pb.add_box((scx + 0.34, scy, 1.12), (0.32, 0.032, 0.032), "Mat_Prop_Gold", GOLD_BRASS)
    for sx_sc in (-0.14, 0.14):
        pb.add_frustum((scx + 0.34 + sx_sc, scy, 0.99), 0.072, 0.050, 0.034, 7, "Mat_Prop_Gold", GOLD_BRASS)
    # Crate of colorful seed packets & sample pumpkin on counter
    pb.add_box((scx - 0.36, scy, 0.89), (0.46, 0.34, 0.11), "Mat_Prop_Wood", CEDAR_PLANK, bevel=0.006)
    for px_p, pcol in ((-0.49, CARROT_ORANGE[0]), (-0.36, CORN_COB_GOLD[0]), (-0.23, CABBAGE_OUTER[1])):
        pb.add_box((scx + px_p, scy, 0.97), (0.10, 0.18, 0.08), "Mat_Prop_Crop", pcol, bevel=0.004)

    # 4 Open Coopered Seed Barrels brimming with Golden Wheat, Corn, Carrot & Pumpkin Seeds (visible on both `-Y` & `+Y`)!
    seed_barrels = (
        (sx1 - 0.16, -0.96, CORN_COB_GOLD[0]),
        (sx0 + 0.16, -0.94, PUMPKIN_ORANGE[0]),
        (sx1 - 0.14, 0.96, "#E6BE58"),
        (sx0 + 0.18, 0.94, CARROT_ORANGE[0]),
    )
    for bx_s, by_s, s_col in seed_barrels:
        _add_barrel(pb, bx_s, by_s, 0.02, scale=1.04)
        pb.add_smooth_ellipsoid((bx_s, by_s, 0.40), (0.142, 0.142, 0.058), "Mat_Prop_Crop", s_col, u_segs=7, v_segs=4)

    # Left Flank (`-X`): Sturdy Oak Livestock Hitching Post + Iron Tether Rings, Hay Bundle & Water Bucket!
    hx0 = -1.56
    for hy_p in (-0.64, 0.38):
        pb.add_box((hx0, hy_p, 0.50), (0.115, 0.115, 1.00), "Mat_Arch_Timber", DARK_OAK, bevel=0.010)
        pb.add_frustum((hx0, hy_p, 1.03), 0.072, 0.036, 0.07, 6, "Mat_Arch_Timber", HONEY_OAK)
    pb.add_frustum((hx0, -0.13, 0.85), 0.050, 0.050, 1.22, 8, "Mat_Arch_Timber", HONEY_OAK, rot_deg=(90.0, 0.0, 0.0))
    for ry_t in (-0.38, 0.12):
        pb.add_frustum((hx0 + 0.06, ry_t, 0.81), 0.050, 0.050, 0.024, 8, "Mat_Prop_Iron", IRON_DARK, rot_deg=(0.0, 90.0, 0.0))
        pb.add_frustum((hx0, ry_t, 0.85), 0.060, 0.060, 0.06, 8, "Mat_Prop_Rope", RAWHIDE_CORD, rot_deg=(90.0, 0.0, 0.0))
    add_universal_wheat_bale(pb, hx0 + 0.24, -0.58, 0.02, length=0.38, width=0.24, height=0.20, yaw_deg=16.0, color_idx=0)
    # Wooden water bucket beside hitching post
    pb.add_frustum((hx0 + 0.22, 0.26, 0.12), 0.11, 0.135, 0.24, 8, "Mat_Prop_Wood", WARM_OAK)
    pb.add_frustum((hx0 + 0.22, 0.26, 0.22), 0.118, 0.118, 0.02, 8, "Mat_Prop_Water", POND_SPRING_WATER)

    # Right Flank (`+X`): Angled Double-Sided Wooden Caravan Order Board w/ Shingle Hood & Pinned Parchments!
    ob_x, ob_y, ob_yaw = 1.42, 0.02, -24.0
    rad_ob = math.radians(ob_yaw)
    ca_ob, sa_ob = math.cos(rad_ob), math.sin(rad_ob)
    for oy_p in (-0.46, 0.46):
        px_ob = ob_x - sa_ob * oy_p
        py_ob = ob_y + ca_ob * oy_p
        pb.add_box((px_ob, py_ob, 0.68), (0.095, 0.095, 1.36), "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 0.0, ob_yaw), bevel=0.008)
        pb.add_box((px_ob, py_ob, 0.04), (0.28, 0.14, 0.08), "Mat_Arch_Timber", WARM_OAK, rot_deg=(0.0, 0.0, ob_yaw))
    pb.add_box((ob_x, ob_y, 0.90), (0.08, 0.88, 0.64), "Mat_Prop_Planks", HONEY_OAK, rot_deg=(0.0, 0.0, ob_yaw), bevel=0.008)
    pb.add_box((ob_x, ob_y, 1.31), (0.42, 1.08, 0.075), "Mat_Arch_Roof", DARK_CEDAR_SHAKE[0], rot_deg=(0.0, 0.0, ob_yaw), bevel=0.010)
    notes = ((-0.21, 0.98, 0.22, 0.26), (0.14, 0.94, 0.24, 0.28), (-0.04, 0.70, 0.26, 0.18))
    for sgn_f in (-1.0, 1.0):
        for ny_n, nz_n, nw_n, nh_n in notes:
            nx_w = ob_x + ca_ob * (sgn_f * 0.048) - sa_ob * ny_n
            ny_w = ob_y + sa_ob * (sgn_f * 0.048) + ca_ob * ny_n
            pb.add_box((nx_w, ny_w, nz_n), (0.016, nw_n, nh_n), "Mat_Prop_Paper", "#F4EAD2", rot_deg=(0.0, 0.0, ob_yaw))
            sx_w = ob_x + ca_ob * (sgn_f * 0.058) - sa_ob * (ny_n + 0.05)
            sy_w = ob_y + sa_ob * (sgn_f * 0.058) + ca_ob * (ny_n + 0.05)
            pb.add_smooth_ellipsoid((sx_w, sy_w, nz_n - nh_n * 0.30), (0.014, 0.028, 0.028), "Mat_Arch_Awning", AWNING_CINNAMON, u_segs=5, v_segs=4)

    # Warm hanging brass/iron market lanterns
    sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (sx1 - 0.04, sy0 - 0.12, 1.34), iron_hex=GOLD_BRASS, scale=0.92)
    sockets["light_lantern_02"] = _add_lantern_clean(pb, em, (sx0 + 0.04, sy1 + 0.12, 1.34), iron_hex=GOLD_BRASS, scale=0.92)

    clamp_pb_footprint(pb, 1.96, 1.46)
    pb.to_object("FrontierMarketStall_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("frontier_market_stall_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "frontier_market_stall", "prop", footprint=(4, 3))


def build_coastal_trade_pier(out_dir: str) -> AssetExportRecord:
    """
    `coastal_trade_pier.glb` (`10x8` subunits / `5.0u x 4.0u`, `footprint=(5, 4)`):
    Timber shoreline jetty oriented from Landward stone abutment (`+Y`, `yb = +1.94`) out to
    Seaward wharf face (`-Y`, `yb = -0.84`) so under `worldScene.ts` `rotation.y = +Math.PI * 0.5`
    (`+90°`), `+Y` connects right into the town SE shore (`dx = -1.85`) while the seaward wharf
    fenders & mooring bollards sit flush alongside the docked `trade_boat` (`dx = +1.65`, port
    gunwale at `dx ≈ +0.88`) with ZERO hull overlap and full jib-crane mast clearance!
    """
    clear_scene()
    pb = PartBuilder(seed=8110)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # 1. Landward Stone & Timber Shore Abutment (`y in [+1.02, +1.94], x in [-1.62, +1.62]`)
    pb.add_box((0.0, 1.48, 0.18), (3.12, 0.90, 0.36), "Mat_Arch_Stone", WARM_FIELDSTONE[0], bevel=0.018)
    pb.add_box((0.0, 1.48, 0.38), (3.22, 0.98, 0.07), "Mat_Arch_Stone", WARM_FIELDSTONE[1], bevel=0.010)
    # 2 Gentle stone/timber approach steps leading onto the pier deck (`z = 0.46`) from `+Y`
    pb.add_box((0.18, 1.90, 0.09), (1.72, 0.20, 0.18), "Mat_Arch_Stone", WARM_FIELDSTONE[2], bevel=0.010)
    pb.add_box((0.18, 1.78, 0.22), (1.68, 0.20, 0.22), "Mat_Arch_Stone", WARM_FIELDSTONE[1], bevel=0.010)

    # 2. Heavy Weathered-Oak Pier Pilings (`z = 0.00..0.50`) & Under-Deck Cross-Bracing Stringers
    z_deck = 0.46
    pile_rows_y = (1.02, 0.38, -0.22, -0.78)
    for yi, py in enumerate(pile_rows_y):
        half_w = 1.24 if yi == 0 else (1.06 if yi < 2 else 1.48)
        p_xs = (-half_w, 0.0, half_w) if yi in (0, 2, 3) else (-half_w, half_w)
        for px in p_xs:
            pb.add_frustum((px, py, 0.25), 0.125, 0.112, 0.50, 8, "Mat_Arch_Timber", DARK_OAK)
            pb.add_frustum((px, py, 0.07), 0.138, 0.128, 0.14, 8, "Mat_Foliage_Bush", "#4F6B46")
            pb.add_frustum((px, py, 0.40), 0.120, 0.120, 0.036, 8, "Mat_Prop_Iron", IRON_DARK)
        pb.add_box((0.0, py, z_deck - 0.055), (half_w * 2.16, 0.14, 0.11), "Mat_Arch_Timber", DARK_OAK, bevel=0.008)

    # Longitudinal stringers
    for sx_s in (-0.96, 0.0, 0.96):
        pb.add_box((sx_s, 0.14, z_deck - 0.05), (0.12, 1.94, 0.10), "Mat_Arch_Timber", WARM_OAK)

    # Seaward vertical oak rubbing fenders along the wharf face (`y = -0.85`) where `trade_boat` docks!
    for fx_f in (-1.36, -0.68, 0.0, 0.68, 1.36):
        pb.add_box((fx_f, -0.86, 0.29), (0.11, 0.07, 0.52), "Mat_Arch_Timber", DARK_OAK, bevel=0.008)
        pb.add_box((fx_f, -0.86, 0.42), (0.12, 0.08, 0.035), "Mat_Prop_Iron", IRON_DARK)

    # 3. Hand-Laid Honey-Oak Plank Jetty Walk & Broad Seaward T-Head Wharf (`y in [-0.84, +1.26]`)!
    n_planks = 14
    y_start, y_end = -0.84, 1.26
    step_p = (y_end - y_start) / n_planks
    for pi in range(n_planks):
        py_p = y_start + (pi + 0.5) * step_p
        pw = 3.24 if py_p < -0.10 else (2.56 if py_p > 0.92 else 2.26)
        pcol = LUMBER_PLANKS[pi % len(LUMBER_PLANKS)]
        pb.add_box((0.0, py_p, z_deck + 0.022), (pw, step_p * 0.88, 0.044), "Mat_Prop_Planks", pcol, bevel=0.005)
    # Heavy dark-oak curb stringers along the jetty & T-head edges
    for sgn_x in (-1.0, 1.0):
        pb.add_box((sgn_x * 1.08, 0.44, z_deck + 0.06), (0.10, 1.08, 0.065), "Mat_Arch_Timber", DARK_OAK, bevel=0.006)
        pb.add_box((sgn_x * 1.56, -0.46, z_deck + 0.06), (0.10, 0.76, 0.065), "Mat_Arch_Timber", DARK_OAK, bevel=0.006)

    # 4. Turned Oak & Iron Mooring Bollards w/ Coiled Hemp Hawser Rope along the Wharf Edge!
    bollards = ((-1.40, -0.72), (-0.44, -0.72), (1.40, -0.72), (1.02, 0.46))
    for bx_b, by_b in bollards:
        pb.add_frustum((bx_b, by_b, z_deck + 0.20), 0.115, 0.098, 0.36, 8, "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((bx_b, by_b, z_deck + 0.39), 0.130, 0.115, 0.055, 8, "Mat_Prop_Iron", IRON_DARK)
        pb.add_frustum((bx_b, by_b, z_deck + 0.30), 0.032, 0.032, 0.32, 6, "Mat_Prop_Iron", IRON_DARK, rot_deg=(0.0, 90.0, 0.0))
        pb.add_frustum((bx_b, by_b, z_deck + 0.14), 0.132, 0.128, 0.09, 8, "Mat_Prop_Rope", RAWHIDE_CORD)

    # Coiled rope hank resting on seaward planks
    pb.add_frustum((-1.02, -0.42, z_deck + 0.07), 0.19, 0.15, 0.07, 10, "Mat_Prop_Rope", RAWHIDE_CORD, bevel=0.012)

    # 5. Seaward Timber Cargo Jib Crane Post (`x = +0.96, y = -0.58`) swinging over the docked boat's aft hold!
    cx_c, cy_c = 0.96, -0.58
    pb.add_box((cx_c, cy_c, z_deck + 0.84), (0.17, 0.17, 1.64), "Mat_Arch_Timber", DARK_OAK, bevel=0.012)
    pb.add_box((cx_c, cy_c, z_deck + 0.10), (0.28, 0.28, 0.14), "Mat_Prop_Iron", IRON_DARK, bevel=0.008)
    tip_c = (0.38, -1.24, z_deck + 1.76)
    pb.add_beam_between((cx_c, cy_c, z_deck + 1.42), tip_c, 0.11, 0.11, "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    pb.add_beam_between((cx_c, cy_c, z_deck + 0.88), (0.64, -0.94, z_deck + 1.58), 0.08, 0.08, "Mat_Arch_Timber", WARM_OAK, bevel=0.0)
    pb.add_box((tip_c[0], tip_c[1], tip_c[2] - 0.28), (0.022, 0.022, 0.52), "Mat_Prop_Rope", RAWHIDE_CORD)
    pb.add_frustum((tip_c[0], tip_c[1], tip_c[2] - 0.55), 0.055, 0.045, 0.09, 6, "Mat_Prop_Iron", IRON_DARK)

    # 6. Cozy Harbor Freight Shed Hood & Shore Crates / Trade Barrels / Grain Sacks on the Abutment (`+Y`)!
    hx0, hx1, hy0, hy1 = -1.52, -0.36, 1.04, 1.86
    for px_h in (hx0 + 0.06, hx1 - 0.06):
        for py_h in (hy0 + 0.06, hy1 - 0.06):
            pb.add_box((px_h, py_h, 0.42 + 0.56), (0.09, 0.09, 1.12), "Mat_Arch_Timber", DARK_OAK)
    _add_hipped_slate_roof(pb, hx0, hx1, hy0, hy1, 1.52, 1.92, slate_palette=COOL_SLATE_ROOF, overhang=0.13, timber_hex=DARK_OAK, n_courses=2, shingle_w=0.42)
    _add_woodcraft_crate(pb, -1.12, 1.44, 0.42, size=0.38, yaw_deg=8.0, iron_bound=True)
    _add_woodcraft_crate(pb, -0.70, 1.48, 0.42, size=0.32, yaw_deg=-10.0, iron_bound=False)
    _add_woodcraft_crate(pb, -0.94, 1.46, 0.80, size=0.28, yaw_deg=4.0, iron_bound=True)

    # Right shore cargo cluster (`+X, +Y`): coopered barrels & tied flour/feed sacks!
    _add_barrel(pb, 1.04, 1.42, 0.42, scale=1.02)
    _add_barrel(pb, 1.38, 1.52, 0.42, scale=0.96)
    _add_tied_grain_or_flour_sack(pb, 0.72, 1.34, 0.42, kind="flour", scale=1.04)
    _add_tied_grain_or_flour_sack(pb, 0.96, 1.12, 0.42, kind="feed", scale=1.00)

    # Seaward staging crates on the wharf deck
    _add_woodcraft_crate(pb, -0.58, -0.26, z_deck + 0.044, size=0.35, yaw_deg=14.0, iron_bound=True)
    _add_tied_grain_or_flour_sack(pb, -0.24, -0.32, z_deck + 0.044, kind="flour", scale=0.96)

    # 7. Dual Harbor Lanterns (`light_lantern_01` at seaward crane post, `light_lantern_02` at shore entry!)
    sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (cx_c - 0.16, cy_c - 0.14, z_deck + 1.28), iron_hex=GOLD_BRASS, scale=0.92)
    pb.add_box((1.44, 1.04, 0.42 + 0.62), (0.09, 0.09, 1.24), "Mat_Arch_Timber", DARK_OAK)
    sockets["light_lantern_02"] = _add_lantern_clean(pb, em, (1.44, 0.90, 1.50), iron_hex=GOLD_BRASS, scale=0.88)

    clamp_pb_footprint(pb, 2.46, 1.96)
    pb.to_object("CoastalTradePier_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    em.to_object("coastal_trade_pier_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "coastal_trade_pier", "prop", footprint=(5, 4))


def build_trade_boat(out_dir: str) -> AssetExportRecord:
    """
    `trade_boat.glb` (`footprint=(2, 4)`):
    Cozy clinker-planked Frontier Gaff-Rigged Supply Sailboat:
      - Hull along `Y` (`bow` pointing `-Y` -> Three.js `+Z`, `stern` at `+Y` -> Three.js `-Z`)
        so `worldScene.ts` `pitch` (`X`) and `roll` (`Z`) animate true naval pitch & roll!
      - Grounded waterline (`z_min ≈ -0.02`) so it sits naturally on harbor water & passes manifest audits.
      - Dynamic **`Cargo_1..4`** crate/barrel/sack slots in the open central hold (`bake_ground_ao=False`,
        non-zero `location`s so toggling visibility as orders fill never leaves ghost AO!).
    """
    clear_scene()
    pb = PartBuilder(seed=8120)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # 1. Curved Clinker-Planked Oak Hull (`y in [-1.52, +1.36]`, `half_beam = 0.66u` amidships)
    # Build smooth watertight hull profiles across 9 longitudinal stations (`bow` at `y = -1.52` -> `stern` at `y = +1.36`)
    stations = (
        # (y, half_w_keel, half_w_gunwale, z_keel, z_gunwale)
        (-1.54, 0.02, 0.05, 0.06, 0.58),
        (-1.26, 0.14, 0.30, 0.00, 0.53),
        (-0.86, 0.32, 0.54, -0.02, 0.49),
        (-0.34, 0.44, 0.66, -0.02, 0.47),
        (0.20, 0.44, 0.66, -0.02, 0.47),
        (0.72, 0.38, 0.60, -0.01, 0.49),
        (1.12, 0.26, 0.48, 0.01, 0.53),
        (1.36, 0.16, 0.38, 0.04, 0.57),
    )
    # Build exterior hull strakes, cream waterline rubbing strake, dark-oak gunwales & interior recessed hold floor!
    ring_verts: list[list] = []
    for y_s, wk, wg, zk, zg in stations:
        zm = 0.5 * (zk + zg)
        wm = 0.5 * (wk + wg) + 0.05
        # 7-point cross-section around bottom/sides: port gunwale -> port bilge -> port keel -> center keel -> stbd keel -> stbd bilge -> stbd gunwale
        pts = [
            (-wg, y_s, zg),
            (-wm, y_s, zm),
            (-wk, y_s, zk + 0.02),
            (0.0, y_s, zk),
            (wk, y_s, zk + 0.02),
            (wm, y_s, zm),
            (wg, y_s, zg),
        ]
        ring_verts.append([pb.bm.verts.new(p) for p in pts])

    midx_wood = pb._mat_idx("Mat_Arch_Timber")
    midx_plank = pb._mat_idx("Mat_Prop_Planks")
    for si in range(len(stations) - 1):
        r0, r1 = ring_verts[si], ring_verts[si + 1]
        for pi in range(6):
            col_h = WARM_OAK if pi in (0, 5) else DARK_OAK
            try:
                f = pb.bm.faces.new((r0[pi], r0[pi + 1], r1[pi + 1], r1[pi]))
                f.material_index = midx_wood
                f[pb.color_layer] = pb._color_id(col_h, jitter=0.010)
            except ValueError:
                pass

    # Flat stern transom wall at `si = -1`
    st_r = ring_verts[-1]
    try:
        f_tr = pb.bm.faces.new(tuple(st_r))
        f_tr.material_index = midx_wood
        f_tr[pb.color_layer] = pb._color_id(DARK_OAK, jitter=0.008)
    except ValueError:
        pass

    # Interior planked cargo hold sole (`z = 0.18`), raised foredeck (`y < -0.84`) & raised stern poop deck (`y > 0.72`)!
    for si in range(len(stations) - 1):
        y0, _, wg0, _, zg0 = stations[si]
        y1, _, wg1, _, zg1 = stations[si + 1]
        is_hold = (-0.88 <= 0.5 * (y0 + y1) <= 0.74)
        z_d0 = 0.20 if is_hold else (zg0 - 0.04)
        z_d1 = 0.20 if is_hold else (zg1 - 0.04)
        w_d0 = wg0 * (0.78 if is_hold else 0.94)
        w_d1 = wg1 * (0.78 if is_hold else 0.94)
        v_a = pb.bm.verts.new((-w_d0, y0, z_d0))
        v_b = pb.bm.verts.new((w_d0, y0, z_d0))
        v_c = pb.bm.verts.new((w_d1, y1, z_d1))
        v_d = pb.bm.verts.new((-w_d1, y1, z_d1))
        try:
            fd = pb.bm.faces.new((v_a, v_b, v_c, v_d))
            fd.material_index = midx_plank
            fd[pb.color_layer] = pb._color_id(LUMBER_PLANKS[0 if not is_hold else 1], jitter=0.008)
        except ValueError:
            pass

    # Hold bulkheads closing foredeck (`y = -0.86`) and stern deck (`y = +0.72`) + thick gunwale cap rails & cream trim stripe!
    pb.add_box((0.0, -0.86, 0.32), (0.98, 0.07, 0.26), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((0.0, 0.72, 0.32), (1.06, 0.07, 0.26), "Mat_Arch_Timber", DARK_OAK)
    for si in range(len(stations) - 1):
        y0, _, wg0, _, zg0 = stations[si]
        y1, _, wg1, _, zg1 = stations[si + 1]
        for sgn_x in (-1.0, 1.0):
            pb.add_beam_between((sgn_x * wg0, y0, zg0 + 0.02), (sgn_x * wg1, y1, zg1 + 0.02), 0.075, 0.065, "Mat_Arch_Timber", HONEY_OAK, bevel=0.006)
            pb.add_beam_between((sgn_x * (wg0 + 0.01), y0, zg0 - 0.08), (sgn_x * (wg1 + 0.01), y1, zg1 - 0.08), 0.036, 0.040, "Mat_Arch_Plaster", CREAM_PLASTER, bevel=0.0)

    # Bow stempost, bowsprit spar (`y = -1.30 -> -2.02, z = 0.56 -> 0.74`) & stern rudder + wooden tiller!
    pb.add_beam_between((0.0, -1.46, 0.04), (0.0, -1.60, 0.68), 0.085, 0.095, "Mat_Arch_Timber", DARK_OAK, bevel=0.008)
    pb.add_beam_between((0.0, -1.06, 0.48), (0.0, -1.96, 0.74), 0.068, 0.068, "Mat_Arch_Timber", HONEY_OAK, bevel=0.006)
    # Stern rudder blade & curved wooden tiller arm
    pb.add_box((0.0, 1.46, 0.28), (0.055, 0.22, 0.46), "Mat_Arch_Timber", DARK_OAK, bevel=0.008)
    pb.add_beam_between((0.0, 1.42, 0.56), (0.0, 0.98, 0.64), 0.044, 0.044, "Mat_Arch_Timber", HONEY_OAK, bevel=0.0)

    # 2. Mainmast (`y = -0.68, z = 0.20..2.58`), Gaff Boom & Unbleached Cream-Linen Gaff Mainsail + Foresail!
    my_m = -0.68
    pb.add_frustum((0.0, my_m, 1.38), 0.068, 0.044, 2.38, 8, "Mat_Arch_Timber", HONEY_OAK)
    pb.add_frustum((0.0, my_m, 0.52), 0.095, 0.095, 0.08, 8, "Mat_Prop_Iron", IRON_DARK)
    # Lower boom (`z = 0.96, y = -0.64 -> +1.04`, swung slightly `+14°` to starboard so camera sees full sail belly!)
    sw_ang = math.radians(14.0)
    sx_sw, cy_sw = math.sin(sw_ang), math.cos(sw_ang)
    boom_tip = (sx_sw * 1.62, my_m + cy_sw * 1.62, 1.00)
    gaff_throat = (0.0, my_m + 0.04, 1.98)
    gaff_peak = (sx_sw * 1.24, my_m + cy_sw * 1.24, 2.36)
    pb.add_beam_between((0.0, my_m + 0.04, 0.96), boom_tip, 0.052, 0.052, "Mat_Arch_Timber", WARM_OAK, bevel=0.004)
    pb.add_beam_between(gaff_throat, gaff_peak, 0.046, 0.046, "Mat_Arch_Timber", WARM_OAK, bevel=0.004)

    # Billowed 2-panel Gaff Mainsail (`SAIL_UNBLEACHED_LINEN`, gently cambered `+0.10u` to starboard)
    d_faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    b_root = Vector((0.02, my_m + 0.08, 1.00))
    b_end = Vector((boom_tip[0], boom_tip[1], boom_tip[2] + 0.03))
    g_root = Vector((0.02, my_m + 0.08, 1.95))
    g_end = Vector((gaff_peak[0], gaff_peak[1], gaff_peak[2] - 0.03))
    n_sail = Vector((cy_sw, -sx_sw, 0.0)) * 0.022
    belly = Vector((cy_sw, -sx_sw, 0.0)) * 0.11
    b_mid = b_root.lerp(b_end, 0.5) + belly
    g_mid = g_root.lerp(g_end, 0.5) + belly
    for p_a, p_b, p_c, p_d, scol in (
        (b_root, b_mid, g_mid, g_root, SAIL_UNBLEACHED_LINEN),
        (b_mid, b_end, g_end, g_mid, SAIL_WARM_OAT),
    ):
        pb.add_solid(
            [tuple(p_a), tuple(p_b), tuple(p_c), tuple(p_d),
             tuple(p_a - n_sail), tuple(p_b - n_sail), tuple(p_c - n_sail), tuple(p_d - n_sail)],
            d_faces, "Mat_Arch_Awning", scol,
        )

    # Triangular Jib Foresail stretched from bowsprit tip `(0, -1.88, 0.74)` up to masthead `(0, my_m, 2.22)`!
    j_tack = Vector((0.0, -1.86, 0.75))
    j_head = Vector((0.0, my_m - 0.04, 2.20))
    j_clew = Vector((0.14, my_m - 0.22, 0.94))
    t_faces = [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
    jx = Vector((0.020, 0.0, 0.0))
    pb.add_solid(
        [tuple(j_tack), tuple(j_clew), tuple(j_head), tuple(j_tack - jx), tuple(j_clew - jx), tuple(j_head - jx)],
        t_faces, "Mat_Arch_Awning", SAIL_UNBLEACHED_LINEN,
    )

    # Shroud rigging stays + muted cinnamon masthead pennant + warm brass bow lantern!
    for sgn_r in (-1.0, 1.0):
        pb.add_beam_between((sgn_r * 0.56, my_m + 0.10, 0.52), (0.0, my_m, 2.18), 0.016, 0.016, "Mat_Prop_Rope", RAWHIDE_CORD, bevel=0.0)
    pb.add_box((0.08, my_m + 0.18, 2.52), (0.02, 0.34, 0.10), "Mat_Arch_Awning", AWNING_CINNAMON, rot_deg=(0.0, 0.0, 12.0), bevel=0.004)
    sockets["light_lantern_01"] = _add_lantern_clean(pb, em, (0.0, -1.42, 0.74), iron_hex=GOLD_BRASS, scale=0.80)

    pb.to_object("TradeBoat_Body", smooth_angle_deg=38.0, bake_ground_ao=True)
    em.to_object("trade_boat_Emissive")

    # 3. 4 Isolated Dynamic `Cargo_1..4` Hold Slots (`bake_ground_ao=False`, non-zero locations!)
    cargo_specs = (
        ("Cargo_1", (-0.22, -0.38, 0.21), "crate"),
        ("Cargo_2", (0.22, -0.34, 0.21), "sack"),
        ("Cargo_3", (-0.20, 0.22, 0.21), "barrel"),
        ("Cargo_4", (0.22, 0.24, 0.21), "crate_gold"),
    )
    for c_idx, (cname, cloc, ckind) in enumerate(cargo_specs):
        cpb = PartBuilder(seed=8130 + c_idx)
        if ckind == "crate":
            _add_woodcraft_crate(cpb, 0.0, 0.0, 0.0, size=0.34, yaw_deg=6.0, iron_bound=True)
        elif ckind == "sack":
            _add_tied_grain_or_flour_sack(cpb, -0.06, -0.04, 0.0, kind="flour", scale=1.02)
            _add_tied_grain_or_flour_sack(cpb, 0.10, 0.08, 0.0, kind="feed", scale=0.96)
        elif ckind == "barrel":
            _add_barrel(cpb, 0.0, 0.0, 0.0, scale=0.92)
        else:
            _add_woodcraft_crate(cpb, 0.0, 0.0, 0.0, size=0.32, yaw_deg=-8.0, iron_bound=True)
            _add_woven_cloth_bolt(cpb, 0.0, 0.0, 0.32, color_hex=HOMESPUN_RUSSET, yaw_deg=12.0, length=0.32, r=0.065)
        cpb.to_object(cname, location=cloc, smooth_angle_deg=32.0, bake_ground_ao=False)

    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "trade_boat", "prop", footprint=(2, 4))


def build_prop_fishing_bobber(out_dir: str) -> AssetExportRecord:
    """
    `prop_fishing_bobber.glb` (`footprint=(1, 1)`):
    Small red-and-cream cork fishing bobber grounded at `z = 0.00` waterline for Pond Fishing.
    """
    clear_scene()
    pb = PartBuilder(seed=8140)
    # Lower muted vermilion-red cup (`z = 0.00..0.075`), natural cork collar (`z = 0.075..0.095`),
    # upper cream float dome (`z = 0.095..0.165`), and slender dark-oak indicator spindle (`z = 0.16..0.26`)!
    pb.add_frustum((0.0, 0.0, 0.038), 0.040, 0.088, 0.076, 10, "Mat_Arch_Awning", "#C94335", bevel=0.008)
    pb.add_frustum((0.0, 0.0, 0.086), 0.092, 0.092, 0.022, 10, "Mat_Prop_Wood", "#C89B62")
    pb.add_frustum((0.0, 0.0, 0.130), 0.088, 0.036, 0.068, 10, "Mat_Prop_Paper", "#F4EAD2", bevel=0.008)
    pb.add_frustum((0.0, 0.0, 0.210), 0.016, 0.010, 0.11, 6, "Mat_Arch_Timber", DARK_OAK)
    pb.add_smooth_ellipsoid((0.0, 0.0, 0.268), (0.020, 0.020, 0.020), "Mat_Arch_Awning", "#C94335", u_segs=6, v_segs=4)

    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("PropFishingBobber", smooth_angle_deg=42.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "prop_fishing_bobber", "prop", footprint=(1, 1))


# ===========================================================================
# 2. 5 NEW 12-NODE VILLAGER ROLES (`1.45u` Tall, Zero-Rest-Rotation Rigs)
# ===========================================================================


def _attach_custom_villager_tool(prop_name: str, pb: PartBuilder) -> None:
    """Attaches a lightweight signature role tool to the active villager's `Tool_Socket` Empty."""
    sock = bpy.data.objects.get("Tool_Socket")
    if sock is not None:
        pb.to_object(prop_name, parent=sock, location=(0.0, 0.0, 0.0), bake_ground_ao=False)


def _export_villager_with_custom_tool(
    out_dir: str,
    stem: str,
    prop_name: str,
    tool_builder_fn,
    **villager_kwargs,
) -> AssetExportRecord:
    """Builds the exact 12-node villager via `_build_villager`, attaches its custom role tool, and re-exports."""
    _build_villager(out_dir=out_dir, stem=stem, **villager_kwargs)
    tpb = PartBuilder(seed=villager_kwargs["seed"] + 91)
    tool_builder_fn(tpb)
    _attach_custom_villager_tool(prop_name, tpb)
    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, stem, "villager")


def _build_miller_scoop_geom(pb: PartBuilder) -> None:
    pb.add_beam_between((0.0, 0.08, -0.02), (0.0, -0.14, 0.04), 0.030, 0.030, "Mat_Prop_Tool", "#8F5E38", bevel=0.005)
    pb.add_box((0.0, -0.24, 0.07), (0.11, 0.18, 0.07), "Mat_Prop_Tool", "#CFA66E", rot_deg=(-16.0, 0.0, 0.0), bevel=0.010)
    pb.add_smooth_ellipsoid((0.0, -0.24, 0.10), (0.045, 0.07, 0.03), "Mat_Prop_Paper", "#F4EFE2", u_segs=6, v_segs=4)


def _build_cook_fork_geom(pb: PartBuilder) -> None:
    pb.add_beam_between((0.0, 0.12, -0.04), (0.0, -0.34, 0.12), 0.028, 0.028, "Mat_Prop_Tool", "#7D4E2E", bevel=0.005)
    pb.add_box((0.0, -0.35, 0.125), (0.095, 0.026, 0.026), "Mat_Prop_Iron", IRON_DARK)
    for tx in (-0.034, 0.034):
        pb.add_beam_between((tx, -0.35, 0.125), (tx, -0.50, 0.18), 0.016, 0.016, "Mat_Prop_Iron", "#8F9EA6", bevel=0.002)


def _build_dairyman_paddle_geom(pb: PartBuilder) -> None:
    pb.add_beam_between((0.0, 0.14, -0.05), (0.0, -0.36, 0.13), 0.028, 0.028, "Mat_Prop_Tool", "#9E6C42", bevel=0.005)
    pb.add_box((0.0, -0.44, 0.16), (0.12, 0.16, 0.024), "Mat_Prop_Tool", "#DFBA82", rot_deg=(-18.0, 0.0, 0.0), bevel=0.006)


def _build_weaver_shuttle_geom(pb: PartBuilder) -> None:
    pb.add_frustum((0.0, -0.06, 0.02), 0.036, 0.014, 0.18, 6, "Mat_Prop_Tool", "#8F5A34", rot_deg=(72.0, 0.0, 0.0), bevel=0.006)
    pb.add_frustum((0.0, -0.20, 0.07), 0.036, 0.014, 0.18, 6, "Mat_Prop_Tool", "#8F5A34", rot_deg=(-108.0, 0.0, 0.0), bevel=0.006)
    pb.add_frustum((0.0, -0.13, 0.045), 0.028, 0.028, 0.11, 8, "Mat_Arch_Awning", HOMESPUN_OCHRE, rot_deg=(72.0, 0.0, 0.0))


def _build_rancher_scoop_geom(pb: PartBuilder) -> None:
    pb.add_beam_between((0.0, 0.12, -0.04), (0.0, -0.26, 0.09), 0.030, 0.030, "Mat_Prop_Tool", "#7D4E2E", bevel=0.005)
    pb.add_frustum((0.0, -0.34, 0.12), 0.065, 0.082, 0.15, 8, "Mat_Prop_Wood", HONEY_OAK, rot_deg=(70.0, 0.0, 0.0))


def build_villager_miller(out_dir: str) -> AssetExportRecord:
    return _export_villager_with_custom_tool(
        out_dir,
        "villager_miller",
        "Prop_GrainScoop",
        _build_miller_scoop_geom,
        seed=511,
        tunic_hex="#EFE6D2",
        vest_hex="#A36E3E",
        sleeve_hex="#F4EDE0",
        trouser_hex="#69533E",
        boot_hex="#453224",
        hat_style="peasant_cap",
        hat_hex="#E6DAC2",
        hair_hex="#7A5332",
        has_beard=False,
        apron_hex="#F4EFE2",
        apron_strap_hex="#8C5E38",
        rolled_sleeves=True,
    )


def build_villager_cook(out_dir: str) -> AssetExportRecord:
    return _export_villager_with_custom_tool(
        out_dir,
        "villager_cook",
        "Prop_CookFork",
        _build_cook_fork_geom,
        seed=512,
        tunic_hex="#A44A35",
        vest_hex="#543626",
        sleeve_hex="#EADCC6",
        trouser_hex="#4A382B",
        boot_hex="#2E2119",
        hat_style="baker_toque",
        hat_hex="#D9C8AE",
        hair_hex="#4F3321",
        has_beard=True,
        apron_hex="#DFCFAF",
        apron_strap_hex="#5C3A24",
        rolled_sleeves=True,
    )


def build_villager_dairyman(out_dir: str) -> AssetExportRecord:
    return _export_villager_with_custom_tool(
        out_dir,
        "villager_dairyman",
        "Prop_ChurnPaddle",
        _build_dairyman_paddle_geom,
        seed=513,
        tunic_hex="#F2EAD8",
        vest_hex="#526B80",
        sleeve_hex="#F2EAD8",
        trouser_hex="#52463A",
        boot_hex="#3B2B20",
        hat_style="craftsman_cap",
        hat_hex="#4B6275",
        hair_hex="#8C633B",
        has_beard=False,
        apron_hex="#F5F0E6",
        apron_strap_hex="#526B80",
    )


def build_villager_weaver(out_dir: str) -> AssetExportRecord:
    return _export_villager_with_custom_tool(
        out_dir,
        "villager_weaver",
        "Prop_WeaverShuttle",
        _build_weaver_shuttle_geom,
        seed=514,
        tunic_hex="#4F7378",
        vest_hex="#9E553B",
        sleeve_hex="#EDE2CC",
        trouser_hex="#544438",
        boot_hex="#3A291F",
        hat_style="shepherd_beret",
        hat_hex="#964D38",
        hair_hex="#5C3B24",
        has_beard=False,
        apron_hex="#E8DAC0",
        apron_strap_hex="#964D38",
    )


def build_villager_rancher(out_dir: str) -> AssetExportRecord:
    return _export_villager_with_custom_tool(
        out_dir,
        "villager_rancher",
        "Prop_FeedScoop",
        _build_rancher_scoop_geom,
        seed=515,
        tunic_hex="#DEC396",
        vest_hex="#7D4C2B",
        sleeve_hex="#DEC396",
        trouser_hex="#5C422E",
        boot_hex="#3D291C",
        hat_style="straw_hat",
        hat_hex="#9C6A3E",
        hair_hex="#694326",
        has_beard=True,
        leather_harness=True,
    )


# ===========================================================================
# 3. 2 NEW SWAPPABLE TOOLS (`Tool_Socket` Grip at `(0, 0, 0)`, `-Y` Forward)
# ===========================================================================


def build_tool_watering_can(out_dir: str) -> AssetExportRecord:
    """
    `tool_watering_can.glb` (`category="tool"`):
    Galvanized pewter & brass gardener's watering can with rear pouring D-handle centered at `(0, 0, 0)`
    so when attached to `Tool_Socket`, the drum, arched top bail handle, and long tapered spout + brass
    sprinkler rose project cleanly forward in front of the villager's hand (`-Y` -> `Three.js +Z`)!
    """
    clear_scene()
    pb = PartBuilder(seed=534)

    # Rear pouring D-handle centered right around the villager's fist `(0, 0, 0)`!
    pb.add_box((0.0, 0.020, 0.0), (0.026, 0.028, 0.105), "Mat_Prop_Iron", "#6A7882", bevel=0.004)
    pb.add_beam_between((0.0, 0.020, 0.052), (0.0, -0.055, 0.068), 0.024, 0.022, "Mat_Prop_Iron", "#6A7882", bevel=0.003)
    pb.add_beam_between((0.0, 0.020, -0.052), (0.0, -0.055, -0.062), 0.024, 0.022, "Mat_Prop_Iron", "#6A7882", bevel=0.003)

    # Pewter/tin cylindrical drum held cleanly in front of the hand (`y = -0.155, z = -0.085..+0.125`)
    cy_d, cz_d = -0.155, 0.020
    pb.add_frustum((0.0, cy_d, cz_d), 0.106, 0.098, 0.21, 10, "Mat_Prop_Iron", "#9AA9B4", bevel=0.008)
    pb.add_frustum((0.0, cy_d, cz_d + 0.080), 0.103, 0.103, 0.022, 10, "Mat_Prop_Gold", GOLD_BRASS)
    pb.add_frustum((0.0, cy_d, cz_d - 0.080), 0.108, 0.108, 0.022, 10, "Mat_Prop_Gold", GOLD_BRASS)
    # Half-hooded top splash shield + arched top carry bail handle
    pb.add_frustum((0.0, cy_d - 0.02, cz_d + 0.108), 0.096, 0.074, 0.018, 10, "Mat_Prop_Iron", "#B4C2CC")
    pb.add_segmented_limb(
        [(0.0, cy_d + 0.085, cz_d + 0.105), (0.0, cy_d, cz_d + 0.185), (0.0, cy_d - 0.085, cz_d + 0.105)],
        [0.014, 0.015, 0.014],
        sides=6,
        mat_name="Mat_Prop_Iron",
        ring_colors="#6A7882",
    )

    # Long tapered spout + cross brace + flared brass sprinkler rose reaching `y = -0.45` (`Three.js +Z = +0.45`)!
    pb.add_segmented_limb(
        [(0.0, cy_d - 0.08, cz_d - 0.055), (0.0, -0.32, cz_d + 0.045), (0.0, -0.425, cz_d + 0.125)],
        [0.032, 0.024, 0.018],
        sides=7,
        mat_name="Mat_Prop_Iron",
        ring_colors=["#8B9AA4", "#A4B3BE"],
    )
    pb.add_beam_between((0.0, cy_d - 0.085, cz_d + 0.065), (0.0, -0.33, cz_d + 0.055), 0.016, 0.016, "Mat_Prop_Iron", "#6A7882", bevel=0.0)
    pb.add_frustum((0.0, -0.450, cz_d + 0.145), 0.020, 0.058, 0.050, 9, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(-54.0, 0.0, 0.0), bevel=0.006)

    pb.to_object("Tool_WateringCan", bake_ground_ao=False)
    return export_glb_and_record(out_dir, "tool_watering_can", "tool")


def build_tool_fishing_rod(out_dir: str) -> AssetExportRecord:
    """
    `tool_fishing_rod.glb` (`category="tool"`):
    Tapered bamboo/ash frontier fishing rod w/ cork grip centered at `(0, 0, 0)`, brass reel,
    arching pole along `-Y, +Z`, taut line, and dangling red-and-cream cork bobber!
    """
    clear_scene()
    pb = PartBuilder(seed=535)

    # Cork hand grip spanning `(0, +0.14, -0.05)` through `(0, 0, 0)` to `(0, -0.10, +0.04)`
    pb.add_beam_between((0.0, 0.14, -0.055), (0.0, -0.10, 0.040), 0.036, 0.036, "Mat_Prop_Tool", "#C4955E", bevel=0.008)
    pb.add_frustum((0.0, 0.145, -0.057), 0.024, 0.022, 0.026, 8, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(-22.0, 0.0, 0.0))
    # Small brass winding reel mounted beneath fore-grip
    pb.add_frustum((0.0, -0.06, -0.025), 0.042, 0.042, 0.036, 8, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(0.0, 90.0, 0.0))
    pb.add_box((0.028, -0.06, -0.025), (0.022, 0.055, 0.016), "Mat_Prop_Iron", IRON_DARK)

    # Gracefully arching 4-segment bamboo pole reaching `(0, -0.78, +0.38)`
    rod_pts = [
        (0.0, -0.10, 0.040),
        (0.0, -0.34, 0.155),
        (0.0, -0.58, 0.275),
        (0.0, -0.78, 0.375),
    ]
    pb.add_segmented_limb(
        rod_pts,
        [0.020, 0.015, 0.011, 0.007],
        sides=6,
        mat_name="Mat_Prop_Tool",
        ring_colors=["#9C6B3E", "#B27E4B", "#C69259"],
    )
    # Taut pale fishing line dropping from rod tip + small red-and-cream bobber
    pb.add_beam_between((0.0, -0.78, 0.375), (0.0, -0.78, 0.135), 0.007, 0.007, "Mat_Prop_Rope", "#E6DFCE", bevel=0.0)
    pb.add_frustum((0.0, -0.78, 0.105), 0.016, 0.030, 0.032, 8, "Mat_Arch_Awning", "#C94335")
    pb.add_frustum((0.0, -0.78, 0.132), 0.030, 0.014, 0.028, 8, "Mat_Prop_Paper", "#F4EAD2")

    pb.to_object("Tool_FishingRod", bake_ground_ao=False)
    return export_glb_and_record(out_dir, "tool_fishing_rod", "tool")


# ===========================================================================
# 4. 11 NEW COMPACT HAULER CARRY PROPS (`category="carry"`, Grounded `z=0.00`)
# ===========================================================================


def _finalize_carry(out_dir: str, stem: str, pb: PartBuilder) -> AssetExportRecord:
    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object(f"Carry_{stem}", smooth_angle_deg=36.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, stem, "carry")


def _add_carry_crate_shell(pb: PartBuilder, w: float = 0.36, d: float = 0.28, h: float = 0.18, *, iron_straps: bool = False) -> None:
    pb.add_box((0.0, 0.0, 0.018), (w, d, 0.036), "Mat_Prop_Wood", WARM_OAK, bevel=0.004)
    for sx in (-w * 0.45, w * 0.45):
        for sy in (-d * 0.44, d * 0.44):
            pb.add_box((sx, sy, h * 0.5), (0.038, 0.038, h), "Mat_Arch_Timber", DARK_OAK)
    for rz in (0.065, h - 0.032):
        for sy in (-d * 0.46, d * 0.46):
            pb.add_box((0.0, sy, rz), (w, 0.026, 0.042), "Mat_Prop_Planks", HONEY_OAK, bevel=0.003)
        for sx in (-w * 0.46, w * 0.46):
            pb.add_box((sx, 0.0, rz), (0.026, d, 0.042), "Mat_Prop_Planks", CEDAR_PLANK, bevel=0.003)
    if iron_straps:
        for sx in (-w * 0.46, w * 0.46):
            pb.add_box((sx, 0.0, h - 0.028), (0.034, d + 0.01, 0.024), "Mat_Prop_Iron", IRON_DARK)


def build_carry_crop_crate(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8201)
    _add_carry_crate_shell(pb, 0.38, 0.30, 0.19)
    # Plump cabbage, carrots w/ green tops & golden corn ear
    pb.add_smooth_ellipsoid((-0.09, 0.02, 0.18), (0.085, 0.085, 0.075), "Mat_Prop_Crop", CABBAGE_OUTER[0], u_segs=7, v_segs=5)
    pb.add_smooth_ellipsoid((-0.09, 0.02, 0.22), (0.055, 0.055, 0.045), "Mat_Prop_Crop", CABBAGE_HEART[0], u_segs=6, v_segs=4)
    for oy_c in (-0.06, 0.02):
        pb.add_frustum((0.08, oy_c, 0.19), 0.036, 0.012, 0.15, 7, "Mat_Prop_Crop", CARROT_ORANGE[0], rot_deg=(12.0, 68.0, 0.0))
        pb.add_smooth_ellipsoid((0.02, oy_c, 0.22), (0.035, 0.030, 0.035), "Mat_Prop_Crop", CARROT_FRONDS[0], u_segs=5, v_segs=3)
    pb.add_frustum((0.03, -0.07, 0.19), 0.034, 0.026, 0.15, 7, "Mat_Prop_Crop", CORN_COB_GOLD[0], rot_deg=(76.0, 0.0, 22.0))
    return _finalize_carry(out_dir, "carry_crop_crate", pb)


def build_carry_flour_sack(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8202)
    _add_tied_grain_or_flour_sack(pb, 0.0, 0.0, 0.0, kind="flour", scale=1.18)
    return _finalize_carry(out_dir, "carry_flour_sack", pb)


def build_carry_feed_sack(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8203)
    _add_tied_grain_or_flour_sack(pb, 0.0, 0.0, 0.0, kind="feed", scale=1.18)
    pb.add_smooth_ellipsoid((0.0, 0.0, 0.29), (0.065, 0.055, 0.032), "Mat_Prop_Crop", CORN_COB_GOLD[0], u_segs=6, v_segs=4)
    return _finalize_carry(out_dir, "carry_feed_sack", pb)


def build_carry_eggs_basket(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8204)
    pb.add_frustum((0.0, 0.0, 0.09), 0.125, 0.165, 0.18, 10, "Mat_Prop_Wood", HONEY_OAK, bevel=0.010)
    pb.add_frustum((0.0, 0.0, 0.175), 0.170, 0.170, 0.026, 10, "Mat_Arch_Timber", WARM_OAK)
    # Arched wicker basket handle
    pb.add_segmented_limb(
        [(-0.155, 0.0, 0.18), (-0.11, 0.0, 0.30), (0.0, 0.0, 0.34), (0.11, 0.0, 0.30), (0.155, 0.0, 0.18)],
        [0.018, 0.018, 0.018, 0.018, 0.018],
        sides=5,
        mat_name="Mat_Arch_Timber",
        ring_colors=WARM_OAK,
    )
    pb.add_smooth_ellipsoid((0.0, 0.0, 0.165), (0.145, 0.145, 0.035), "Mat_Prop_Crop", HAY_BALE_TONES[0], u_segs=7, v_segs=4)
    eggs = ((-0.06, -0.04, 0), (0.06, -0.04, 1), (-0.05, 0.05, 2), (0.05, 0.05, 0), (0.0, 0.0, 1))
    for ex, ey, ci in eggs:
        pb.add_smooth_ellipsoid((ex, ey, 0.205), (0.038, 0.038, 0.048), "Mat_Prop_Paper", EGG_SHELL_CREAM[ci], u_segs=6, v_segs=5)
    return _finalize_carry(out_dir, "carry_eggs_basket", pb)


def build_carry_milk_churn(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8205)
    _add_milk_churn(pb, 0.0, 0.0, 0.0, brass_trim=True, scale=0.92)
    return _finalize_carry(out_dir, "carry_milk_churn", pb)


def build_carry_meat_crate(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8206)
    _add_carry_crate_shell(pb, 0.38, 0.30, 0.18, iron_straps=True)
    pb.add_smooth_ellipsoid((-0.07, 0.01, 0.19), (0.105, 0.082, 0.076), "Mat_Prop_Crop", CURED_HAM_BROWN, u_segs=7, v_segs=5)
    pb.add_frustum((-0.17, 0.01, 0.20), 0.022, 0.030, 0.055, 6, "Mat_Prop_Paper", "#EADBC2", rot_deg=(0.0, -70.0, 0.0))
    pb.add_smooth_ellipsoid((0.09, -0.02, 0.18), (0.046, 0.105, 0.042), "Mat_Prop_Crop", SMOKED_KIPPER_OCHRE, u_segs=6, v_segs=4)
    return _finalize_carry(out_dir, "carry_meat_crate", pb)


def build_carry_dairy_crate(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8207)
    _add_carry_crate_shell(pb, 0.38, 0.30, 0.15)
    pb.add_frustum((-0.07, 0.01, 0.185), 0.105, 0.102, 0.088, 10, "Mat_Prop_Crop", AGED_GOUDA_OCHRE[0], bevel=0.008)
    pb.add_box((0.10, -0.03, 0.175), (0.095, 0.076, 0.060), "Mat_Prop_Crop", FARM_BUTTER_CREAM, bevel=0.006)
    pb.add_frustum((0.09, 0.06, 0.175), 0.065, 0.062, 0.065, 8, "Mat_Prop_Crop", AGED_CHEDDAR_RUSSET, bevel=0.006)
    return _finalize_carry(out_dir, "carry_dairy_crate", pb)


def build_carry_cloth_bolt(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8208)
    _add_woven_cloth_bolt(pb, -0.075, 0.0, 0.0, color_hex=HOMESPUN_BOLT_PALETTE[0], yaw_deg=90.0, length=0.38, r=0.075)
    _add_woven_cloth_bolt(pb, 0.075, 0.0, 0.0, color_hex=HOMESPUN_RUSSET, yaw_deg=90.0, length=0.38, r=0.075)
    _add_woven_cloth_bolt(pb, 0.0, 0.0, 0.13, color_hex=HOMESPUN_FLAX, yaw_deg=90.0, length=0.36, r=0.070)
    return _finalize_carry(out_dir, "carry_cloth_bolt", pb)


def build_carry_woodcraft(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8209)
    _add_woodcraft_crate(pb, -0.06, 0.02, 0.0, size=0.25, yaw_deg=6.0, iron_bound=True)
    # Miniature spoked oak wheel leaning against the joinery crate
    wx, wy, wz, wr = 0.13, -0.03, 0.15, 0.145
    pb.add_frustum((wx, wy, wz), wr, wr, 0.036, 10, "Mat_Arch_Timber", HONEY_OAK, rot_deg=(0.0, 76.0, 0.0))
    pb.add_frustum((wx, wy, wz), wr * 1.04, wr * 1.04, 0.024, 10, "Mat_Prop_Iron", IRON_DARK, rot_deg=(0.0, 76.0, 0.0))
    pb.add_frustum((wx, wy, wz), 0.042, 0.042, 0.055, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 76.0, 0.0))
    return _finalize_carry(out_dir, "carry_woodcraft", pb)


def build_carry_stonework(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8210)
    pb.add_box((0.0, 0.0, 0.028), (0.38, 0.30, 0.056), "Mat_Arch_Timber", WARM_OAK, bevel=0.006)
    _add_stonework_millstone(pb, -0.05, 0.0, 0.056, radius=0.135, thick=0.085, standing=False)
    pb.add_box((0.12, 0.0, 0.135), (0.11, 0.16, 0.16), "Mat_Arch_Stone", LIMESTONE_PALETTE[0], bevel=0.012)
    pb.add_box((0.12, 0.0, 0.23), (0.13, 0.18, 0.036), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.006)
    return _finalize_carry(out_dir, "carry_stonework", pb)


def build_carry_fish_basket(out_dir: str) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=8211)
    pb.add_frustum((0.0, 0.0, 0.09), 0.13, 0.175, 0.18, 10, "Mat_Prop_Wood", HONEY_OAK, scale_xy=(1.16, 0.88), bevel=0.010)
    pb.add_frustum((0.0, 0.0, 0.175), 0.182, 0.182, 0.028, 10, "Mat_Arch_Timber", WARM_OAK, scale_xy=(1.16, 0.88))
    for sgn_h in (-1.0, 1.0):
        pb.add_frustum((sgn_h * 0.20, 0.0, 0.16), 0.030, 0.030, 0.022, 7, "Mat_Prop_Rope", RAWHIDE_CORD, rot_deg=(90.0, 0.0, 0.0))
    # Fresh fern bed + 3 silvery-slate river trout w/ forked tail fins & dark eyes peeking out!
    pb.add_smooth_ellipsoid((0.0, 0.0, 0.168), (0.165, 0.125, 0.030), "Mat_Foliage_Bush", "#4D8A46", u_segs=7, v_segs=4)
    fish_specs = ((-0.085, -0.015, -18.0, "#7E9CB0"), (0.005, 0.020, 6.0, "#96B3C6"), (0.095, -0.010, 22.0, "#718FA3"))
    for fx, fy, fyaw, fcol in fish_specs:
        rad_f = math.radians(fyaw)
        dx_t, dy_t = -math.sin(rad_f), math.cos(rad_f)
        pb.add_smooth_ellipsoid((fx, fy, 0.206), (0.042, 0.118, 0.038), "Mat_Prop_Iron", fcol, rot_deg=(14.0, 0.0, fyaw), u_segs=8, v_segs=5)
        pb.add_box((fx + dx_t * 0.115, fy + dy_t * 0.115, 0.232), (0.056, 0.044, 0.014), "Mat_Prop_Iron", "#567082", rot_deg=(24.0, 0.0, fyaw))
        pb.add_box((fx - dx_t * 0.075, fy - dy_t * 0.075, 0.204), (0.046, 0.016, 0.016), "Mat_Char_Wildlife", "#1F1B18", rot_deg=(0.0, 0.0, fyaw))
    return _finalize_carry(out_dir, "carry_fish_basket", pb)


# ===========================================================================
# 5. Batch 5 Orchestrator & Strict glTF 2.0 Verification
# ===========================================================================


def build_batch5_trade_chars_carries(out_dir: str) -> list[AssetExportRecord]:
    return [
        # 4 Trade & Fishing Landmarks / Props
        build_frontier_market_stall(out_dir),
        build_coastal_trade_pier(out_dir),
        build_trade_boat(out_dir),
        build_prop_fishing_bobber(out_dir),
        # 5 New 12-Node Villager Roles
        build_villager_miller(out_dir),
        build_villager_cook(out_dir),
        build_villager_dairyman(out_dir),
        build_villager_weaver(out_dir),
        build_villager_rancher(out_dir),
        # 2 New Swappable Tools
        build_tool_watering_can(out_dir),
        build_tool_fishing_rod(out_dir),
        # 11 New Compact Hauler Carry Props
        build_carry_crop_crate(out_dir),
        build_carry_flour_sack(out_dir),
        build_carry_feed_sack(out_dir),
        build_carry_eggs_basket(out_dir),
        build_carry_milk_churn(out_dir),
        build_carry_meat_crate(out_dir),
        build_carry_dairy_crate(out_dir),
        build_carry_cloth_bolt(out_dir),
        build_carry_woodcraft(out_dir),
        build_carry_stonework(out_dir),
        build_carry_fish_basket(out_dir),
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


VILLAGER_12_NODES = (
    "Hips", "Body", "Head", "Arm_L", "Forearm_L",
    "Arm_R", "Forearm_R", "Tool_Socket", "Leg_L", "Shin_L", "Leg_R", "Shin_R",
)


def _verify_batch5_exports(out_dir: str, records: Sequence[AssetExportRecord]) -> None:
    if len(records) != 22:
        raise AssertionError(f"Expected 22 Batch 5 GLBs, got {len(records)}")

    allowed_prefixes = VALID_MAT_PREFIXES + tuple(EMISSIVE_MAT_COLORS.keys())
    for rec in records:
        glb_path = os.path.join(out_dir, rec.file)
        if not os.path.isfile(glb_path):
            raise AssertionError(f"Missing GLB: {glb_path}")
        gltf = _parse_glb_json(glb_path)
        mats = [m["name"] for m in gltf.get("materials", [])]
        for m in mats:
            if not m.startswith(allowed_prefixes):
                raise AssertionError(f"{rec.stem}: Illegal material '{m}'")

        nodes_list = gltf.get("nodes", [])
        node_map = {n.get("name"): n for n in nodes_list}

        if rec.stem == "trade_boat":
            for k in range(1, 5):
                cn = f"Cargo_{k}"
                if cn not in node_map:
                    raise AssertionError(f"trade_boat: Missing dynamic '{cn}' node")
                if "rotation" in node_map[cn]:
                    raise AssertionError(f"trade_boat: '{cn}' must have zero rest rotation")

        elif rec.category == "villager":
            for rn in VILLAGER_12_NODES:
                if rn not in node_map:
                    raise AssertionError(f"{rec.stem}: Missing villager node '{rn}'")
                if "rotation" in node_map[rn]:
                    raise AssertionError(f"{rec.stem}: Villager node '{rn}' has non-zero rest rotation")
            hy = rec.bbox_three_yup["size"][1]
            if abs(hy - 1.45) > 0.06:
                raise AssertionError(f"{rec.stem}: Expected villager height ~1.45u, got {hy:.3f}u")

        elif rec.category == "tool":
            bmin = rec.bbox_three_yup["min"]
            bmax = rec.bbox_three_yup["max"]
            if bmin[1] > 0.05 or bmax[1] < -0.05 or bmin[2] > 0.05 or bmax[2] < 0.25:
                raise AssertionError(f"{rec.stem}: Tool grip not centered at (0,0,0) forward +Z! bbox={rec.bbox_three_yup}")


def main() -> None:
    t0 = time.time()
    os.makedirs(OUT_MODELS_DIR, exist_ok=True)
    records = build_batch5_trade_chars_carries(OUT_MODELS_DIR)
    _verify_batch5_exports(OUT_MODELS_DIR, records)
    total_manifest = merge_records_into_manifest(OUT_MODELS_DIR, records)
    dt = time.time() - t0
    print(f"\n[v1_trade_chars_carries] SUCCESS: Exported & verified {len(records)}/22 GLBs in {dt:.1f}s (manifest total={total_manifest}):")
    for r in records:
        sz = r.bbox_three_yup["size"]
        print(f"  - {r.file:<28} cat={r.category:<10} tris={r.triangles:>5}  size=({sz[0]:.2f}, {sz[1]:.2f}, {sz[2]:.2f})")


if __name__ == "__main__":
    main()
