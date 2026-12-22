"""
Trade Frontier v1.0 — Batch 1: Expanding Open-Air Multi-Bed Farm Plots, 6x6 Scaffold &
18 Modular Food Crop Beds (`tools/blender/v1_farms_and_crops.py`)

Co-Directed v1.0 Visual Contract (24 standalone `.glb` models, 100% congruent with `wheat_farm_t1..t5`):
1. Expanding Open-Air Multi-Bed Farm Plots (`category="building"`, STRICTLY ZERO houses/huts/roofs):
   - Edge-to-edge road-matched `DIRT_PATH` ground (`±(half - 0.02u)`) matching other open yards & roads
   - Clean raised dark-loam tilled soil beds (`1.70u x 1.14u`) sitting directly ON TOP of that dirt
   - NO wooden fence on `T1` (`farm_plot_t1`), then exact canonical in-game `wood_fence`
     (`add_canonical_wood_fence_run` congruent 1:1 with `wood_fence.glb`) from `T2` through `T5`!
   - Bare-dirt South-East `Stock_Primary_1..4` harvest crates (`z0 = 0.018`, zero ghost AO at `0%`)
   - Tiers:
     * `farm_plot_t1.glb` (`4x4` / `4.0u`, `8x8` subunits): unfenced, 1 tilled bed (`BedSlot_1`)
     * `farm_plot_t2.glb` (`4x4` / `4.0u`, `8x8` subunits): partial `wood_fence`, 2 tilled beds (`BedSlot_1..2`)
     * `farm_plot_t3.glb` (`5x5` / `5.0u`, `10x10` subunits): full `wood_fence`, 4 tilled beds (`BedSlot_1..4`)
     * `farm_plot_t4.glb` (`6x6` / `6.0u`, `12x12` subunits): full `wood_fence`, 6 tilled beds (`BedSlot_1..6`), 2 street lamps
     * `farm_plot_t5.glb` (`6x6` / `6.0u`, `12x12` subunits): full `wood_fence`, 6 tilled beds (`BedSlot_1..6`), handcart & 4 corner street lamps
2. `scaffold_6x6.glb` (`6x6` / `6.0u x 6.0u`, `12x12` subunits) via `scaffolds_paths.build_scaffold_6x6`.
3. 6 Modular Basic Food Crops x 3 Growth Stages (`18` GLBs, `category="crop"`), all fitting the exact
   standardized tilled-bed interior footprint (`1.65u x 1.10u` centered at `(0, 0, 0)` on `z = 0.000`):
   - `crop_wheat_s1..s3.glb`, `crop_carrot_s1..s3.glb`, `crop_corn_s1..s3.glb`,
     `crop_potato_s1..s3.glb`, `crop_cabbage_s1..s3.glb`, `crop_pumpkin_s1..s3.glb`

Usage:
    blender --background --python-exit-code 1 --python tools/blender/v1_farms_and_crops.py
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
from scaffolds_paths import build_scaffold_6x6, build_scaffold_7x7
from tier5_farms_pasture import (
    COBALT_BANNER,
    CRIMSON_ACCENT,
    DARK_LEATHER_MID,
    GOLD_BRASS,
    GOLD_TRIM,
    HONEY_TIMBER,
    IRON_DARK,
    SHUTTER_BLUE,
    SOIL_FURROW_RIDGE_A,
    SOIL_FURROW_RIDGE_B,
    SOIL_IRRIGATED_A,
    SOIL_IRRIGATED_B,
    SOIL_IRRIGATED_RIDGE_A,
    SOIL_IRRIGATED_RIDGE_B,
    SOIL_TILLED_A,
    SOIL_TILLED_B,
    WATER_BLUE,
    _add_scarecrow,
)
from wood_fence_kit import add_canonical_wood_fence_run

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

# Standardized Tilled-Bed Contract Constants
# Crop meshes fit strictly inside 1.65u x 1.10u (`[-0.825, +0.825] x [-0.550, +0.550]`).
CROP_MAX_HALF_X = 0.825
CROP_MAX_HALF_Y = 0.550
BED_SOIL_HALF_X = 0.84
BED_SOIL_HALF_Y = 0.555
BED_SLOT_Z = 0.026
BED_ROW_OFFSETS_3 = (-0.34, 0.00, 0.34)
BED_ROW_OFFSETS_4 = (-0.39, -0.13, 0.13, 0.39)
_SOIL_EDGE_VERGE = "#6B6B3F"

# Vibrant Storybook Crop Palettes (strictly within [#121617, #F5F5F5], zero muddy olive)
SPROUT_GREENS = ("#74CA46", "#86D854", "#62B63B", "#94E060")
LEAF_EMERALDS = ("#479D3B", "#58B244", "#3B8734", "#6AC24E")

# Richer, brighter golden-yellow Wheat palette
WHEAT_S2_LOWER = ("#6BB63C", "#7CC646", "#5DA634")
WHEAT_S2_HEADS = ("#A8DC4C", "#BEE658", "#96CE42")
WHEAT_S3_STRAW_BASE = ("#D9A826", "#E4B52E", "#CFA022")
WHEAT_S3_GOLD_BODY = ("#F6C828", "#FBD436", "#F0BF22", "#F9CE30")
WHEAT_S3_SUNLIT_TIPS = ("#FFE45A", "#FFEF76", "#FFDD4C")

CARROT_ORANGE = ("#F27622", "#FA8E34", "#E56518", "#F7822A")
CARROT_FRONDS = ("#4CA63A", "#64BE45", "#3E8F32", "#78CE52")

CORN_STALK_GREENS = ("#469A34", "#58AE3E", "#3B862C", "#6AC04A")
CORN_LEAF_BRIGHT = ("#5AB43E", "#6DC64C", "#4B9F35", "#7CD256")
CORN_COB_GOLD = ("#F8CA2E", "#FFE04E", "#F0BC22")
CORN_TASSEL_GOLD = ("#ECC858", "#DFB746", "#F4D46C")

POTATO_STEM_GREEN = ("#58A83C", "#68BA46")
POTATO_LEAF_GREENS = ("#3F9436", "#52AA42", "#65BE4E", "#357F2E")
POTATO_TUBERS = ("#E6B666", "#D6A050", "#F0C478", "#C68C42")
POTATO_EYE_RUSSET = "#9E6A2E"
POTATO_FLOWERS = ("#F4EFE4", "#D7C6F0", "#F5EDE0")
FLOWER_GOLD_CENTER = "#F6CA38"

CABBAGE_OUTER = ("#3D8B52", "#4FA262", "#337847", "#62B572")
CABBAGE_HEART = ("#A6E27C", "#BEF092", "#92D46A")

PUMPKIN_VINE = ("#3D8634", "#4D9D3E", "#5EB248")
PUMPKIN_ORANGE = ("#F26E1A", "#FC8628", "#E45E14", "#F77B22")
PUMPKIN_VALLEY = ("#D65412", "#DF6218", "#C84B10", "#DC5C16")
PUMPKIN_STEM = "#4E6B2E"
SQUASH_BLOSSOM = "#F5BE32"

CRATE_WOOD_LIGHT = "#C68F54"
CRATE_WOOD_MID = "#AD7740"
CRATE_WOOD_DARK = "#754929"


# ===========================================================================
# 1. Canonical Edge-to-Edge `DIRT_PATH` Farm Ground, Tilled Beds & Fence
#    (100% Design-Language Congruent with `wheat_farm_t1..t5` & `wood_fence`)
# ===========================================================================


def _add_bed_slot_empties(
    bed_centers: Sequence[tuple[float, float]],
    z_soil: float = BED_SLOT_Z,
) -> list[bpy.types.Object]:
    """Create exact axis-aligned zero-rotation `BedSlot_1..N` Empty anchors."""
    target_col = bpy.context.collection
    created: list[bpy.types.Object] = []
    for idx, (bx, by) in enumerate(bed_centers, start=1):
        empty = bpy.data.objects.new(f"BedSlot_{idx}", None)
        empty.empty_display_size = 0.20
        empty.location = Vector((round(bx, 4), round(by, 4), round(z_soil, 4)))
        empty.rotation_euler = (0.0, 0.0, 0.0)
        empty.scale = (1.0, 1.0, 1.0)
        target_col.objects.link(empty)
        created.append(empty)
    return created


def _add_edge_to_edge_farm_dirt_ground(
    pb: PartBuilder,
    *,
    half: float,
    bay_xy: tuple[float, float],
    bed_centers: Sequence[tuple[float, float]],
    n_grid: int = 24,
    seed: int = 101,
) -> None:
    """
    Farm plots share the seamless world-space `RoadRibbon_Dirt` ground mesh rendered by
    `roadRibbonBuilder.ts` (`buildingGroundRoadKind('FARM_PLOT', lv) === 1`), so adjacent
    farm plots and connected roads weld into ONE continuous texture with zero seams or green
    slivers. This helper now scatters only the subtle surface pebbles cleanly above `DIRT_BASE_Y`.
    """
    inner = half - 0.14
    coords = [-inner + (2.0 * inner) * (i / max(1, n_grid - 2)) for i in range(n_grid - 1)]
    dirt_cells: list[tuple[float, float]] = []
    for my in coords:
        for mx in coords:
            under_bed = any(
                abs(mx - bx) <= BED_SOIL_HALF_X + 0.14 and abs(my - by) <= BED_SOIL_HALF_Y + 0.14
                for bx, by in bed_centers
            )
            under_bay = abs(mx - bay_xy[0]) < 0.58 and abs(my - bay_xy[1]) < 0.58
            if not under_bed and not under_bay:
                dirt_cells.append((mx, my))

    rng = random.Random(seed + 77)
    rng.shuffle(dirt_cells)
    for px, py in dirt_cells[:5]:
        r = rng.uniform(0.032, 0.048)
        pb.add_frustum(
            (px, py, 0.0175),
            r,
            r * 0.82,
            0.010,
            6,
            "Mat_GroundNoOutline_Path",
            DIRT_PEBBLES[rng.randrange(len(DIRT_PEBBLES))],
            rot_deg=(0.0, 0.0, rng.uniform(0.0, 180.0)),
        )


def _add_tilled_bed_on_dirt(
    pb: PartBuilder,
    cx: float,
    cy: float,
    *,
    tier: int,
    bed_idx: int,
) -> None:
    """
    Clean dark chocolate-loam tilled soil bed (`1.72u x 1.16u`) sitting directly ON TOP of
    the edge-to-edge `DIRT_PATH` farm ground (ZERO wooden planter boxes, ZERO stone curbs!):
      - Soft beveled outer soil shoulder (`z = 0.012 -> 0.026`) blending via `_SOIL_EDGE_VERGE`
      - Alternating tilled furrow soil stripes (`SOIL_TILLED_A/B` on T1-T3, `SOIL_IRRIGATED_A/B` on T4-T5)
      - 3 subtle plowed furrow ridges (`dy = -0.34, 0.00, +0.34`, `z = 0.026..0.041`)
    """
    midx_soil = pb._mat_idx("Mat_GroundNoOutline_Soil")
    soil_a = SOIL_TILLED_A
    soil_b = SOIL_TILLED_B
    ridge_a = SOIL_FURROW_RIDGE_A
    ridge_b = SOIL_FURROW_RIDGE_B

    hx_out, hy_out = BED_SOIL_HALF_X + 0.028, BED_SOIL_HALF_Y + 0.025
    hx_in, hy_in = BED_SOIL_HALF_X - 0.012, BED_SOIL_HALF_Y - 0.012
    xs = [cx - hx_out] + [cx - hx_in + (2.0 * hx_in) * (i / 6.0) for i in range(7)] + [cx + hx_out]
    ys = [cy - hy_out] + [cy - hy_in + (2.0 * hy_in) * (j / 6.0) for j in range(7)] + [cy + hy_out]
    mx_n, my_n = len(xs), len(ys)

    grid_v = []
    for iy, y in enumerate(ys):
        row = []
        for ix, x in enumerate(xs):
            on_rim = (ix == 0 or ix == mx_n - 1 or iy == 0 or iy == my_n - 1)
            z = 0.012 if on_rim else (BED_SLOT_Z + 0.003 * math.sin((y - cy) * 18.0))
            row.append(pb.bm.verts.new(Vector((x, y, z))))
        grid_v.append(row)

    for iy in range(my_n - 1):
        for ix in range(mx_n - 1):
            v00, v10, v11, v01 = grid_v[iy][ix], grid_v[iy][ix + 1], grid_v[iy + 1][ix + 1], grid_v[iy + 1][ix]
            is_skirt = (ix == 0 or ix == mx_n - 2 or iy == 0 or iy == my_n - 2)
            base_col = soil_a if ((iy + bed_idx) % 2 == 0) else soil_b
            col_hex = lerp_hex(base_col, _SOIL_EDGE_VERGE, 0.35) if is_skirt else base_col
            try:
                f = pb.bm.faces.new((v00, v10, v11, v01))
                f.material_index = midx_soil
                f[pb.color_layer] = pb._color_id(col_hex, jitter=0.007)
                f.normal_update()
                if f.normal.z < 0.0:
                    f.normal_flip()
            except ValueError:
                pass

    # 3 subtle plowed planting ridges running along X (`dy = -0.34, 0.00, +0.34`)
    ridge_faces = (
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    )
    rx0, rx1 = cx - 0.80, cx + 0.80
    bw, tw = 0.11, 0.050
    zb, zt = BED_SLOT_Z - 0.002, BED_SLOT_Z + 0.015
    for r_i, dy in enumerate(BED_ROW_OFFSETS_3):
        ry = cy + dy
        r_col = ridge_a if ((r_i + bed_idx) % 2 == 0) else ridge_b
        verts = (
            (rx0, ry - bw, zb),
            (rx1, ry - bw, zb),
            (rx1, ry + bw, zb),
            (rx0, ry + bw, zb),
            (rx0 + 0.04, ry - tw, zt),
            (rx1 - 0.04, ry - tw, zt),
            (rx1 - 0.04, ry + tw, zt),
            (rx0 + 0.04, ry + tw, zt),
        )
        pb.add_solid(verts, ridge_faces, "Mat_GroundNoOutline_Soil", r_col, jitter=0.007)


def _add_canonical_farm_wood_fence(
    pb: PartBuilder,
    *,
    fence_half: float,
    n_full_spans: int,
    n_front_spans: int,
    partial: bool = False,
) -> None:
    """
    Exact canonical in-game `wood_fence` (`add_canonical_wood_fence_run` from `wood_fence_kit.py`),
    congruent 1:1 with `wood_fence.glb` & `wheat_farm_t2..t5` from Tier 2 through Tier 5!
    """
    f_min, f_max = -fence_half, fence_half
    span_w = (2.0 * fence_half) / n_full_spans
    if partial:
        # Exact `wheat_farm_t2` partial fence layout (full North + back half of West & East)
        add_canonical_wood_fence_run(pb, (f_min, f_max), (f_max, f_max), n_spans=n_full_spans, include_start=True, include_end=True)
        add_canonical_wood_fence_run(
            pb, (f_min, f_max - 2.0 * span_w), (f_min, f_max), n_spans=2, include_start=True, include_end=False
        )
        add_canonical_wood_fence_run(
            pb, (f_max, f_max - 2.0 * span_w + 0.50), (f_max, f_max), n_spans=2, include_start=True, include_end=False
        )
    else:
        # Exact `wheat_farm_t3..t5` full canonical `wood_fence` w/ open South-East harvest entrance
        front_stop = f_min + n_front_spans * span_w
        east_stop = f_max - n_front_spans * span_w
        add_canonical_wood_fence_run(pb, (f_min, f_max), (f_max, f_max), n_spans=n_full_spans, include_start=True, include_end=True)
        add_canonical_wood_fence_run(pb, (f_min, f_min), (f_min, f_max), n_spans=n_full_spans, include_start=True, include_end=False)
        add_canonical_wood_fence_run(pb, (f_min, f_min), (front_stop, f_min), n_spans=n_front_spans, include_start=False, include_end=True)
        add_canonical_wood_fence_run(pb, (f_max, east_stop), (f_max, f_max), n_spans=n_front_spans, include_start=True, include_end=False)


def _add_harvest_produce_crate(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    kind: str = "mixed",
    scale: float = 1.0,
) -> None:
    """Open-top slatted wooden farm harvest crate overflowing with colorful produce."""
    s = scale
    w, d, h = 0.42 * s, 0.30 * s, 0.19 * s
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def lxy(lx: float, ly: float) -> tuple[float, float]:
        return (cx + ca * lx - sa * ly, cy + sa * lx + ca * ly)

    rot = (0.0, 0.0, yaw_deg)
    pb.add_box((cx, cy, z0 + 0.018 * s), (w, d, 0.036 * s), "Mat_Prop_Wood", CRATE_WOOD_MID, rot_deg=rot)
    for rz, col in ((0.065 * s, CRATE_WOOD_LIGHT), (0.145 * s, CRATE_WOOD_LIGHT)):
        for sy in (-d * 0.45, d * 0.45):
            px, py = lxy(0.0, sy)
            pb.add_box((px, py, z0 + rz), (w, 0.028 * s, 0.052 * s), "Mat_Prop_Wood", col, rot_deg=rot)
        for sx in (-w * 0.46, w * 0.46):
            px, py = lxy(sx, 0.0)
            pb.add_box((px, py, z0 + rz), (0.028 * s, d, 0.052 * s), "Mat_Prop_Wood", CRATE_WOOD_MID, rot_deg=rot)
    for sx in (-w * 0.45, w * 0.45):
        for sy in (-d * 0.44, d * 0.44):
            px, py = lxy(sx, sy)
            pb.add_box((px, py, z0 + h * 0.52), (0.038 * s, 0.038 * s, h), "Mat_Prop_Wood", CRATE_WOOD_DARK, rot_deg=rot)

    zf = z0 + 0.115 * s
    if kind == "orange":
        for lx, ly, rx, ry, rz, col in (
            (-0.09 * s, -0.03 * s, 0.088 * s, 0.082 * s, 0.078 * s, PUMPKIN_ORANGE[0]),
            (0.09 * s, 0.03 * s, 0.082 * s, 0.076 * s, 0.072 * s, CARROT_ORANGE[1]),
            (0.01 * s, -0.05 * s, 0.068 * s, 0.064 * s, 0.062 * s, PUMPKIN_ORANGE[1]),
        ):
            px, py = lxy(lx, ly)
            pb.add_smooth_ellipsoid((px, py, zf + 0.05 * s), (rx, ry, rz), "Mat_Prop_Crop", col, u_segs=7, v_segs=4, wobble=0.04)
        gx, gy = lxy(0.06 * s, 0.04 * s)
        pb.add_smooth_ellipsoid((gx, gy, zf + 0.11 * s), (0.065 * s, 0.048 * s, 0.038 * s), "Mat_Prop_Crop", CARROT_FRONDS[1], u_segs=6, v_segs=3)
    elif kind == "greens":
        for lx, ly, col_o, col_i in (
            (-0.09 * s, 0.01 * s, CABBAGE_OUTER[1], CABBAGE_HEART[0]),
            (0.09 * s, -0.01 * s, CABBAGE_OUTER[0], CABBAGE_HEART[1]),
        ):
            px, py = lxy(lx, ly)
            pb.add_smooth_ellipsoid((px, py, zf + 0.045 * s), (0.088 * s, 0.088 * s, 0.065 * s), "Mat_Prop_Crop", col_o, u_segs=7, v_segs=4)
            pb.add_smooth_ellipsoid((px, py, zf + 0.072 * s), (0.062 * s, 0.062 * s, 0.058 * s), "Mat_Prop_Crop", col_i, u_segs=7, v_segs=4)
    elif kind == "gold":
        for lx, ly, wyaw, col in (
            (-0.07 * s, -0.04 * s, yaw_deg + 8.0, CORN_COB_GOLD[0]),
            (0.06 * s, 0.04 * s, yaw_deg - 10.0, CORN_COB_GOLD[1]),
            (0.0, 0.0, yaw_deg + 3.0, WHEAT_S3_SUNLIT_TIPS[0]),
        ):
            px, py = lxy(lx, ly)
            pb.add_smooth_ellipsoid(
                (px, py, zf + (0.085 if lx == 0.0 else 0.048) * s),
                (0.125 * s, 0.055 * s, 0.052 * s),
                "Mat_Prop_Crop",
                col,
                u_segs=7,
                v_segs=4,
                rot_deg=(0.0, 0.0, wyaw),
            )
    else:
        for lx, ly, r_s, col in (
            (-0.10 * s, 0.02 * s, 0.074 * s, CABBAGE_HEART[0]),
            (0.02 * s, -0.04 * s, 0.068 * s, CARROT_ORANGE[0]),
            (0.11 * s, 0.03 * s, 0.068 * s, POTATO_TUBERS[0]),
            (-0.02 * s, 0.05 * s, 0.064 * s, POTATO_TUBERS[2]),
        ):
            px, py = lxy(lx, ly)
            pb.add_smooth_ellipsoid((px, py, zf + 0.048 * s), (r_s * 1.15, r_s * 0.92, r_s * 0.85), "Mat_Prop_Crop", col, u_segs=7, v_segs=4)


def _add_bare_ground_harvest_crate_stocks(
    *,
    tier: int,
    cx: float,
    cy: float,
    seed: int,
) -> list[PartBuilder]:
    """
    Isolated `Stock_Primary_1..4` harvest crates sitting directly on bare `DIRT_PATH` ground
    (`z0 = 0.018`, matching `wheat_farm_t1..t5`'s `_add_bare_ground_hay_stocks` 1:1 — zero pallet/box,
    and completely clean bare dirt when stock is 0%!).
    """
    z0 = 0.018
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=seed)
    _add_harvest_produce_crate(stocks[0], cx - 0.21, cy - 0.16, z0, yaw_deg=3.0, kind="orange", scale=0.88)
    _add_harvest_produce_crate(stocks[0], cx + 0.21, cy - 0.15, z0, yaw_deg=-4.0, kind="greens", scale=0.88)
    _add_harvest_produce_crate(stocks[1], cx - 0.20, cy + 0.16, z0, yaw_deg=-3.0, kind="gold", scale=0.88)
    _add_harvest_produce_crate(stocks[1], cx + 0.21, cy + 0.16, z0, yaw_deg=4.5, kind="mixed", scale=0.88)
    _add_harvest_produce_crate(stocks[2], cx - 0.16, cy + 0.01, z0 + 0.175, yaw_deg=86.0, kind="mixed", scale=0.84)
    _add_harvest_produce_crate(stocks[2], cx + 0.18, cy + 0.01, z0 + 0.175, yaw_deg=-88.0, kind="orange", scale=0.84)
    if tier <= 3:
        _add_harvest_produce_crate(stocks[3], cx + 0.01, cy + 0.02, z0 + 0.345, yaw_deg=5.0, kind="gold", scale=0.82)
    else:
        _add_harvest_produce_crate(stocks[3], cx - 0.01, cy - 0.12, z0 + 0.345, yaw_deg=4.0, kind="gold", scale=0.80)
        _add_harvest_produce_crate(stocks[3], cx + 0.01, cy + 0.15, z0 + 0.345, yaw_deg=-5.0, kind="greens", scale=0.80)
    return stocks


def _finalize_farm_plot_stem(
    out_dir: str,
    stem: str,
    body_name: str,
    footprint: tuple[int, int],
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    stocks: Sequence[PartBuilder],
    bed_centers: Sequence[tuple[float, float]],
    z_soil: float = BED_SLOT_Z,
) -> AssetExportRecord:
    lim_x = footprint[0] * 0.5 - 0.01
    lim_y = footprint[1] * 0.5 - 0.01
    clamp_pb_footprint(pb, lim_x, lim_y)
    pb.to_object(body_name, smooth_angle_deg=32.0, bake_ground_ao=True)
    em.to_object(f"{stem}_Emissive")
    finalize_stock_builders(stocks, "Stock_Primary")
    _add_bed_slot_empties(bed_centers, z_soil=z_soil)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=footprint)


# ===========================================================================
# 2. All 10 Individual Open-Air Multi-Bed Farm Plot Levels (`farm_plot_lv1..lv10.glb`)
#    (Plus parallel-safe `farm_plot_t1..t5.glb` kept synced for transition!)
#
#    Locked Co-Directed 10-Level Progression:
#      - Edge-to-edge `DIRT_PATH` ground + clean dark-loam tilled beds directly on top
#      - Dedicated `~1.8u x 1.8u` square South-Corner food collection space on every level
#      - Footprint expansion:
#          * Lv.1–2:  `8x8` subunits (`4.0u`, `4x4`)
#          * Lv.3–5: `10x10` subunits (`5.0u`, `5x5`)
#          * Lv.6–7: `12x12` subunits (`6.0u`, `6x6`) + `scaffold_6x6.glb`
#          * Lv.8–10:`14x14` subunits (`7.0u`, `7x7`) + `scaffold_7x7.glb`
#      - Bed counts:
#          `Lv.1=1, Lv.2=2, Lv.3=2, Lv.4=3, Lv.5=4, Lv.6=5, Lv.7=6, Lv.8=7, Lv.9=8, Lv.10=8`
#      - Center Props (fixed position & scale across levels!):
#          * Lv.1: Watering Can ONLY (no Hoe, no Scarecrow)
#          * Lv.2: Watering Can + grounded Garden Draw-Hoe (no Scarecrow)
#          * Lv.3–10: Watering Can + leaning Garden Draw-Hoe + Scarecrow at `SCARECROW_XY`
#            (Lv.9 and Lv.10 are nearly identical except Scarecrow outfit color!)
#      - Fence & Lighting:
#          * Lv.1: Unfenced, 2 `wood_torch`es (FL, FR)
#          * Lv.2–3: Full `wood_fence` (except South corner square), 3 `wood_torch`es (+ North)
#          * Lv.4–5: Full `wood_fence` (except South corner square), 5 `wood_torch`es (+ 2 South entrance)
#          * Lv.6–10: Full `wood_fence` (except South corner square), 5 `street_lamp`s
# ===========================================================================

SCARECROW_XY = (0.14, 0.14)
_CAN_TEAL_BODY = "#3882AD"
_CAN_TEAL_BAND = "#22506E"
_CAN_STEEL_HANDLE = "#DCE8F2"
_HOE_WALNUT_SHAFT = "#5A3016"
_HOE_WALNUT_CAP = "#784422"
_HOE_BRIGHT_STEEL = "#DCE8F4"
_HOE_STEEL_LIP = "#F0F4F5"
_HOE_IRON_COLLAR = "#2B313A"


def _add_farm_watering_can(
    pb: PartBuilder,
    cx: float,
    cy: float,
    *,
    yaw_deg: float = 45.0,
    scale: float = 0.88,
) -> None:
    """
    Properly proportioned cottage garden watering can (`~0.30u` drum, `0.43u` handle arch,
    `0.54u` broadside span): sky-cerulean enamel body + gleaming bright-steel loop/pour handles +
    long diagonal spout + golden-brass flared sprinkler rose oriented broadside (`yaw_deg = 45°`)
    to the isometric camera!
    """
    s = scale
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def pt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (cx + (ca * lx - sa * ly) * s, cy + (sa * lx + ca * ly) * s, lz * s)

    pb.add_frustum(pt(0.0, 0.0, 0.025), 0.165 * s, 0.162 * s, 0.036 * s, 12, "Mat_Prop_Iron", _CAN_TEAL_BAND)
    pb.add_frustum(pt(0.0, 0.0, 0.180), 0.160 * s, 0.146 * s, 0.300 * s, 12, "Mat_Prop_Iron", _CAN_TEAL_BODY)
    pb.add_frustum(pt(0.0, 0.0, 0.338), 0.152 * s, 0.150 * s, 0.028 * s, 12, "Mat_Prop_Iron", _CAN_TEAL_BAND)
    pb.add_frustum(pt(0.02, 0.0, 0.330), 0.122 * s, 0.122 * s, 0.014 * s, 10, "Mat_Prop_Water", WATER_BLUE)
    pb.add_smooth_ellipsoid(
        pt(-0.045, 0.0, 0.348),
        (0.095 * s, 0.135 * s, 0.020 * s),
        "Mat_Prop_Iron",
        _CAN_TEAL_BODY,
        u_segs=8,
        v_segs=3,
        rot_deg=(0.0, 0.0, yaw_deg),
    )

    pb.add_segmented_limb(
        (pt(-0.125, 0.0, 0.34), pt(-0.055, 0.0, 0.495), pt(0.055, 0.0, 0.495), pt(0.125, 0.0, 0.34)),
        (0.025 * s, 0.026 * s, 0.026 * s, 0.025 * s),
        sides=6,
        mat_name="Mat_Prop_Iron",
        ring_colors=(_CAN_STEEL_HANDLE, _CAN_STEEL_HANDLE, _CAN_STEEL_HANDLE),
    )
    pb.add_segmented_limb(
        (pt(-0.145, 0.0, 0.295), pt(-0.260, 0.0, 0.235), pt(-0.260, 0.0, 0.125), pt(-0.152, 0.0, 0.075)),
        (0.024 * s, 0.025 * s, 0.025 * s, 0.024 * s),
        sides=6,
        mat_name="Mat_Prop_Iron",
        ring_colors=(_CAN_STEEL_HANDLE, _CAN_STEEL_HANDLE, _CAN_STEEL_HANDLE),
    )

    pb.add_segmented_limb(
        (pt(0.135, 0.0, 0.095), pt(0.255, 0.0, 0.235), pt(0.360, 0.0, 0.380)),
        (0.045 * s, 0.034 * s, 0.026 * s),
        sides=7,
        mat_name="Mat_Prop_Iron",
        ring_colors=(_CAN_TEAL_BODY, _CAN_TEAL_BODY),
    )
    pb.add_beam_between(
        pt(0.14, 0.0, 0.28),
        pt(0.26, 0.0, 0.25),
        0.020 * s,
        0.018 * s,
        "Mat_Prop_Iron",
        _CAN_STEEL_HANDLE,
        bevel=0.0,
    )
    pb.add_frustum(
        pt(0.394, 0.0, 0.414),
        0.030 * s,
        0.088 * s,
        0.072 * s,
        10,
        "Mat_Prop_Brass",
        GOLD_BRASS,
        rot_deg=(0.0, 44.0, yaw_deg),
    )
    pb.add_smooth_ellipsoid(
        pt(0.418, 0.0, 0.438),
        (0.026 * s, 0.084 * s, 0.084 * s),
        "Mat_Prop_Brass",
        "#FFE27A",
        u_segs=8,
        v_segs=4,
        rot_deg=(0.0, 44.0, yaw_deg),
    )


def _add_draw_hoe_blade(pb: PartBuilder, blade_cx: float, blade_cy: float) -> None:
    """Flared trapezoidal bright-steel draw-hoe blade facing the isometric camera (`0.35u` wide x `0.19u` tall)."""
    ux, uy = 0.7071, 0.7071
    nx, ny = 0.7071, -0.7071
    w_top, w_bot = 0.105, 0.175
    z_top, z_lip, z_bot = 0.210, 0.060, 0.020
    th = 0.018

    def bpt(u_off: float, n_off: float, z_val: float) -> tuple[float, float, float]:
        return (blade_cx + ux * u_off + nx * n_off, blade_cy + uy * u_off + ny * n_off, z_val)

    upper_verts = (
        bpt(-w_bot * 0.92, -th, z_lip),
        bpt(w_bot * 0.92, -th, z_lip),
        bpt(w_bot * 0.92, th, z_lip),
        bpt(-w_bot * 0.92, th, z_lip),
        bpt(-w_top, -th * 0.9, z_top),
        bpt(w_top, -th * 0.9, z_top),
        bpt(w_top, th * 0.9, z_top),
        bpt(-w_top, th * 0.9, z_top),
    )
    lip_verts = (
        bpt(-w_bot, 0.006, z_bot),
        bpt(w_bot, 0.006, z_bot),
        bpt(w_bot, 0.022, z_bot),
        bpt(-w_bot, 0.022, z_bot),
        bpt(-w_bot * 0.92, -th, z_lip),
        bpt(w_bot * 0.92, -th, z_lip),
        bpt(w_bot * 0.92, th, z_lip),
        bpt(-w_bot * 0.92, th, z_lip),
    )
    box_faces = (
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    )
    pb.add_solid(upper_verts, box_faces, "Mat_Prop_Iron", _HOE_BRIGHT_STEEL, jitter=0.004)
    pb.add_solid(lip_verts, box_faces, "Mat_Prop_Iron", _HOE_STEEL_LIP, jitter=0.002)


def _add_farm_hoe_grounded(pb: PartBuilder, sc_x: float, sc_y: float) -> None:
    """
    Lv.2 grounded Garden Draw-Hoe (before Scarecrow arrives at Lv.3):
    Upright gleaming steel hoe blade acts as a natural stand on the dirt (`z = 0.02..0.21`)
    while the `0.92u` dark-walnut wooden shaft angles broadside across the open dirt down to
    rest physically on the ground (`z = 0.042`) — zero floating, zero foreshortening!
    """
    blade_cx, blade_cy = -0.38, 0.24
    neck_x, neck_y, neck_z = blade_cx - 0.045, blade_cy + 0.040, 0.195
    tip_x, tip_y, tip_z = -1.18, 0.48, 0.042

    pb.add_beam_between(
        (neck_x, neck_y, neck_z),
        (tip_x, tip_y, tip_z),
        0.050,
        0.044,
        "Mat_Arch_Timber",
        _HOE_WALNUT_SHAFT,
        bevel=0.006,
    )
    pb.add_smooth_ellipsoid(
        (tip_x, tip_y, tip_z + 0.004),
        (0.034, 0.034, 0.034),
        "Mat_Arch_Timber",
        _HOE_WALNUT_CAP,
        u_segs=6,
        v_segs=4,
    )
    pb.add_beam_between(
        (neck_x, neck_y, neck_z),
        (neck_x - 0.105, neck_y + 0.028, neck_z - 0.022),
        0.062,
        0.056,
        "Mat_Prop_Iron",
        _HOE_IRON_COLLAR,
        bevel=0.004,
    )
    pb.add_beam_between(
        (neck_x, neck_y, neck_z),
        (blade_cx, blade_cy, 0.198),
        0.046,
        0.042,
        "Mat_Prop_Iron",
        _HOE_IRON_COLLAR,
        bevel=0.004,
    )
    _add_draw_hoe_blade(pb, blade_cx, blade_cy)


def _add_farm_hoe_leaning(pb: PartBuilder, sc_x: float, sc_y: float) -> None:
    """
    Lv.3–10 Garden Draw-Hoe propped cleanly against the Scarecrow's outstretched LEFT arm
    (100% outside/left of the Scarecrow's torso silhouette!).
    """
    bx, by = sc_x - 0.34, sc_y - 0.34
    neck_x, neck_y, neck_z = bx + 0.015, by + 0.035, 0.21
    top_x, top_y, top_z = sc_x - 0.32, sc_y - 0.03, 1.05

    pb.add_beam_between(
        (neck_x, neck_y, neck_z),
        (top_x, top_y, top_z),
        0.050,
        0.044,
        "Mat_Arch_Timber",
        _HOE_WALNUT_SHAFT,
        bevel=0.006,
    )
    pb.add_smooth_ellipsoid(
        (top_x, top_y, top_z + 0.018),
        (0.034, 0.034, 0.036),
        "Mat_Arch_Timber",
        _HOE_WALNUT_CAP,
        u_segs=6,
        v_segs=4,
    )

    blade_cx, blade_cy = bx + 0.055, by - 0.055
    pb.add_beam_between(
        (neck_x, neck_y, neck_z),
        (neck_x - 0.004, neck_y + 0.010, neck_z + 0.13),
        0.062,
        0.056,
        "Mat_Prop_Iron",
        _HOE_IRON_COLLAR,
        bevel=0.004,
    )
    pb.add_beam_between(
        (neck_x, neck_y, neck_z + 0.02),
        (blade_cx, blade_cy, 0.195),
        0.046,
        0.042,
        "Mat_Prop_Iron",
        _HOE_IRON_COLLAR,
        bevel=0.004,
    )
    _add_draw_hoe_blade(pb, blade_cx, blade_cy)


def _add_level_center_props(pb: PartBuilder, *, level: int) -> None:
    """
    Exact Co-Directed Center Prop Progression (`SCARECROW_XY = (0.14, 0.14)`):
      - Lv.1: Watering Can ONLY
      - Lv.2: Watering Can + grounded Garden Draw-Hoe (no Scarecrow)
      - Lv.3–10: Watering Can + leaning Garden Draw-Hoe + Scarecrow (same size & place across Lv.3–10;
        Lv.9 and Lv.10 are identical except Scarecrow upgrades from estate blue to guild cobalt/crimson!)
    """
    sx, sy = SCARECROW_XY
    _add_farm_watering_can(pb, sx + 0.25, sy - 0.20, yaw_deg=45.0, scale=0.88)
    if level == 2:
        _add_farm_hoe_grounded(pb, sx, sy)
    elif level >= 3:
        if level <= 4:
            _add_scarecrow(pb, sx, sy, tunic_hex=DARK_LEATHER_MID)
        elif level == 5:
            _add_scarecrow(pb, sx, sy, tunic_hex=DARK_LEATHER_MID, hat_band_hex=CRIMSON_ACCENT)
        elif level <= 9:
            _add_scarecrow(pb, sx, sy, tunic_hex=SHUTTER_BLUE, belt_hex=GOLD_TRIM, hat_band_hex=SHUTTER_BLUE)
        else:
            _add_scarecrow(
                pb,
                sx,
                sy,
                tunic_hex=COBALT_BANNER,
                belt_hex=GOLD_BRASS,
                hat_band_hex=CRIMSON_ACCENT,
                guild_ribbons=False,
            )
        _add_farm_hoe_leaning(pb, sx, sy)


def _add_level_perimeter_lights(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    *,
    level: int,
    corner_inset: float,
    entrance_stop: float = 0.0,
    fence_half: float = 1.75,
) -> None:
    """
    Exact Co-Directed 10-Level Farm Lighting Progression:
      - Lv.1:    2 `wood_torch`es — Far Left `(-c, -c)` & Far Right `(+c, +c)`
      - Lv.2–3:  3 `wood_torch`es — Far Left, Far Right, + North corner `(-c, +c)`
      - Lv.4–5:  5 `wood_torch`es — Far Left, Far Right, North, + 2 South-entrance corners
      - Lv.6–10: 5 `street_lamp`s — exact same 5 spots upgraded from torches to street lamps
    """
    c = corner_inset
    use_lamps = level >= 6
    fn = add_canonical_street_lamp if use_lamps else add_canonical_wood_torch
    sc = 0.78 if use_lamps else 0.85

    sockets["light_lantern_01"] = fn(pb, em, -c, -c, scale=sc)
    sockets["light_lantern_02"] = fn(pb, em, c, c, scale=sc)

    if level >= 2:
        sockets["light_lantern_03"] = fn(pb, em, -c, c, scale=sc)

    if level >= 4:
        s_in = fence_half - 0.16
        e_off = entrance_stop + 0.16
        sockets["light_lantern_04"] = fn(pb, em, e_off, -s_in, scale=sc)
        sockets["light_lantern_05"] = fn(pb, em, s_in, -e_off, scale=sc)


# Exact per-level bed coordinates preserving existing planted beds on upgrade & keeping
# the dedicated `~1.8u x 1.8u` square South-Corner food collection courtyard 100% open!
_LEVEL_BED_CENTERS: dict[int, tuple[tuple[float, float], ...]] = {
    1: (
        (-0.74, -0.96),  # BedSlot_1 (SW on 8x8)
    ),
    2: (
        (-0.74, -0.96),  # BedSlot_1 (SW on 8x8)
        (0.56, 0.98),    # BedSlot_2 (NE on 8x8)
    ),
    3: (
        (-1.24, -1.26),  # BedSlot_1 (SW on 10x10)
        (1.24, 1.42),    # BedSlot_2 (NE on 10x10)
    ),
    4: (
        (-1.24, -1.26),  # BedSlot_1 (SW on 10x10)
        (1.24, 1.42),    # BedSlot_2 (NE on 10x10)
        (-1.24, 1.42),   # BedSlot_3 (NW on 10x10)
    ),
    5: (
        (-1.24, -1.26),  # BedSlot_1 (SW on 10x10)
        (1.24, 1.42),    # BedSlot_2 (NE on 10x10)
        (-1.24, 1.42),   # BedSlot_3 (NW on 10x10)
        (-1.24, 0.08),   # BedSlot_4 (Mid-W on 10x10)
    ),
    6: (
        (-1.56, -1.92),  # BedSlot_1 (SW on 12x12)
        (1.56, 1.92),    # BedSlot_2 (NE on 12x12)
        (-1.56, 1.92),   # BedSlot_3 (NW on 12x12)
        (-1.56, 0.64),   # BedSlot_4 (Upper-Mid-W on 12x12)
        (-1.56, -0.64),  # BedSlot_5 (Lower-Mid-W on 12x12)
    ),
    7: (
        (-1.56, -1.92),  # BedSlot_1 (SW on 12x12)
        (1.56, 1.92),    # BedSlot_2 (NE on 12x12)
        (-1.56, 1.92),   # BedSlot_3 (NW on 12x12)
        (-1.56, 0.64),   # BedSlot_4 (Upper-Mid-W on 12x12)
        (-1.56, -0.64),  # BedSlot_5 (Lower-Mid-W on 12x12)
        (1.56, 0.64),    # BedSlot_6 (Upper-Mid-E on 12x12)
    ),
    8: (
        (-2.12, -1.98),  # BedSlot_1 (SW on 14x14)
        (2.12, 2.40),    # BedSlot_2 (NE on 14x14)
        (-2.12, 2.40),   # BedSlot_3 (NW on 14x14)
        (-2.12, 0.94),   # BedSlot_4 (Upper-W on 14x14)
        (-2.12, -0.52),  # BedSlot_5 (Lower-W on 14x14)
        (2.12, 0.94),    # BedSlot_6 (Upper-E on 14x14)
        (0.00, 2.40),    # BedSlot_7 (North-Center on 14x14)
    ),
    9: (
        (-2.12, -1.98),  # BedSlot_1 (SW on 14x14)
        (2.12, 2.40),    # BedSlot_2 (NE on 14x14)
        (-2.12, 2.40),   # BedSlot_3 (NW on 14x14)
        (-2.12, 0.94),   # BedSlot_4 (Upper-W on 14x14)
        (-2.12, -0.52),  # BedSlot_5 (Lower-W on 14x14)
        (2.12, 0.94),    # BedSlot_6 (Upper-E on 14x14)
        (0.00, 2.40),    # BedSlot_7 (North-Center on 14x14)
        (-0.14, -1.98),  # BedSlot_8 (South-Center-West on 14x14 — stops well left of SE square!)
    ),
    10: (
        (-2.12, -1.98),  # BedSlot_1 (SW on 14x14)
        (2.12, 2.40),    # BedSlot_2 (NE on 14x14)
        (-2.12, 2.40),   # BedSlot_3 (NW on 14x14)
        (-2.12, 0.94),   # BedSlot_4 (Upper-W on 14x14)
        (-2.12, -0.52),  # BedSlot_5 (Lower-W on 14x14)
        (2.12, 0.94),    # BedSlot_6 (Upper-E on 14x14)
        (0.00, 2.40),    # BedSlot_7 (North-Center on 14x14)
        (-0.14, -1.98),  # BedSlot_8 (South-Center-West on 14x14)
    ),
}


def _build_farm_plot_model(
    out_dir: str,
    *,
    stem: str,
    body_name: str,
    level: int,
    footprint_override: tuple[int, int] | None = None,
    beds_override: Sequence[tuple[float, float]] | None = None,
    ground_seed_override: int | None = None,
) -> AssetExportRecord:
    """Shared deterministic builder for `farm_plot_lv1..lv10` (and parallel-safe `farm_plot_t1..t5`)."""
    clear_scene()
    if footprint_override is not None:
        fp = footprint_override
    elif level <= 2:
        fp = (4, 4)
    elif level <= 5:
        fp = (5, 5)
    elif level <= 7:
        fp = (6, 6)
    else:
        fp = (7, 7)

    span = fp[0]
    bed_centers = tuple(beds_override) if beds_override is not None else _LEVEL_BED_CENTERS[level]
    # Keep Lv.9 and Lv.10 ground & crate seeds identical so they differ strictly by Scarecrow outfit!
    eff_seed_lv = 9 if (level == 10 and ground_seed_override is None) else (ground_seed_override or level)
    pb = PartBuilder(seed=1100 + eff_seed_lv)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    if span == 4:
        half, fence_half, n_grid = 1.98, 1.75, 24
        n_full, n_front = 4, 2
        bay_xy = (1.04, -1.04) if level == 1 else (1.02, -1.02)
        corner_inset = 1.62 if level == 1 else 1.54
    elif span == 5:
        half, fence_half, n_grid = 2.48, 2.25, 28
        n_full, n_front = 5, 3
        bay_xy = (1.32, -1.32)
        corner_inset = 2.04
    elif span == 6:
        half, fence_half, n_grid = 2.98, 2.75, 32
        n_full, n_front = 6, 4
        bay_xy = (1.78, -1.78)
        corner_inset = 2.52
    else:
        half, fence_half, n_grid = 3.48, 3.25, 36
        n_full, n_front = 7, 5
        bay_xy = (2.26, -2.26)
        corner_inset = 3.02

    entrance_stop = -fence_half + n_front * ((2.0 * fence_half) / n_full)

    _add_edge_to_edge_farm_dirt_ground(
        pb,
        half=half,
        bay_xy=bay_xy,
        bed_centers=bed_centers,
        n_grid=n_grid,
        seed=760 + eff_seed_lv,
    )
    for idx, (bx, by) in enumerate(bed_centers):
        _add_tilled_bed_on_dirt(pb, bx, by, tier=level, bed_idx=idx)

    if level >= 2:
        _add_canonical_farm_wood_fence(
            pb,
            fence_half=fence_half,
            n_full_spans=n_full,
            n_front_spans=n_front,
            partial=False,
        )

    _add_level_center_props(pb, level=level)
    _add_level_perimeter_lights(
        pb,
        em,
        sockets,
        level=level,
        corner_inset=corner_inset,
        entrance_stop=entrance_stop,
        fence_half=fence_half,
    )

    crate_tier = 1 if level <= 3 else 4
    stocks = _add_bare_ground_harvest_crate_stocks(
        tier=crate_tier,
        cx=bay_xy[0],
        cy=bay_xy[1],
        seed=860 + eff_seed_lv,
    )
    return _finalize_farm_plot_stem(
        out_dir,
        stem,
        body_name,
        fp,
        pb,
        em,
        sockets,
        stocks,
        bed_centers,
    )


def build_farm_plot_lv1(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv1", body_name="FarmPlot_Lv1_Body", level=1)


def build_farm_plot_lv2(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv2", body_name="FarmPlot_Lv2_Body", level=2)


def build_farm_plot_lv3(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv3", body_name="FarmPlot_Lv3_Body", level=3)


def build_farm_plot_lv4(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv4", body_name="FarmPlot_Lv4_Body", level=4)


def build_farm_plot_lv5(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv5", body_name="FarmPlot_Lv5_Body", level=5)


def build_farm_plot_lv6(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv6", body_name="FarmPlot_Lv6_Body", level=6)


def build_farm_plot_lv7(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv7", body_name="FarmPlot_Lv7_Body", level=7)


def build_farm_plot_lv8(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv8", body_name="FarmPlot_Lv8_Body", level=8)


def build_farm_plot_lv9(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv9", body_name="FarmPlot_Lv9_Body", level=9)


def build_farm_plot_lv10(out_dir: str) -> AssetExportRecord:
    return _build_farm_plot_model(out_dir, stem="farm_plot_lv10", body_name="FarmPlot_Lv10_Body", level=10)


# ===========================================================================
# 2B. Wave 4 Overhauled Active Farm Plots (`farm_plot_t1..t5.glb`)
#     - Rich dark-loam/mulch garden soil + defined gravel/plank stepping aisles
#     - Open / half-swung rustic wooden farm gate at front entrance threshold
#     - >= 0.24u clear air around runtime `prop_water_barrel` on all 5 tiers
#     - Rustic timber corner-post lanterns (`bottom >= 1.56u`) on T4-T5
#     - Distinct T5: dressed-stone curbed raised planter beds (`z_soil = 0.082`),
#       stone-pier & timber perimeter fencing, wooden harvest wheelbarrow, and
#       `Mat_Arch_Timber` + `Mat_Prop_Cloth` sun-shade awning (`valance >= 1.54u`)
#     - Strict monotonic `T1 < T2 < T3 < T4 < T5` `max_y`, ZERO `Mat_Arch_Roof`!
# ===========================================================================

_W4_MULCH_DARK_A = "#5A3D28"
_W4_MULCH_DARK_B = "#684830"
_W4_MULCH_FEATHER = "#846545"
_W4_GRAVEL_STONE = ("#B2AA9B", "#A29A8B", "#BEB6A6", "#958E80")
_W4_CURB_STONES = ("#C8C0B2", "#B8B0A2", "#D5CEC0", "#A69E92")
_W4_DARK_TIMBER = "#58351E"
_W4_WARM_TIMBER = "#7C4D2B"
_W4_PLANK_TONES = ("#C48D56", "#B37C47", "#CE9862")
_W4_CLOTH_CREAM = "#EFE2C4"
_W4_CLOTH_STRIPE = "#C85A38"
_W4_CLOTH_TRIM = "#DFB356"


def _add_wave4_farm_mulch_and_aisles(
    pb: PartBuilder,
    *,
    tier: int,
    fence_half: float,
    bed_centers: Sequence[tuple[float, float]],
    bay_xy: tuple[float, float],
    seed: int,
) -> None:
    """
    Softened dark-loam & bark-mulch garden bed courtyard (`Mat_GroundNoOutline_Soil`)
    with feathered bevel shoulders and defined plank/gravel stepping aisles between beds.
    """
    midx_soil = pb._mat_idx("Mat_GroundNoOutline_Soil")
    mulch_half = fence_half - (0.14 if tier == 1 else 0.04)
    inner = mulch_half - 0.18
    n_seg = 12 if fence_half <= 1.8 else (14 if fence_half <= 2.3 else 16)
    coords = (
        [-mulch_half]
        + [-inner + (2.0 * inner) * (i / (n_seg - 1)) for i in range(n_seg)]
        + [mulch_half]
    )
    m = len(coords)

    verts = []
    for iy, y in enumerate(coords):
        row = []
        for ix, x in enumerate(coords):
            on_rim = (ix == 0 or ix == m - 1 or iy == 0 or iy == m - 1)
            z = 0.006 if on_rim else (0.0155 + 0.0018 * math.sin(x * 2.5 + y * 2.1 + seed))
            row.append(pb.bm.verts.new(Vector((x, y, z))))
        verts.append(row)

    for iy in range(m - 1):
        for ix in range(m - 1):
            v00, v10, v11, v01 = (
                verts[iy][ix],
                verts[iy][ix + 1],
                verts[iy + 1][ix + 1],
                verts[iy + 1][ix],
            )
            mx = 0.25 * (v00.co.x + v10.co.x + v11.co.x + v01.co.x)
            my = 0.25 * (v00.co.y + v10.co.y + v11.co.y + v01.co.y)
            is_rim = (ix == 0 or ix == m - 2 or iy == 0 or iy == m - 2)
            wave = 0.5 + 0.35 * math.sin(mx * 2.2 - my * 1.9 + seed)
            base_c = lerp_hex(_W4_MULCH_DARK_A, _W4_MULCH_DARK_B, max(0.0, min(1.0, wave)))
            col = lerp_hex(base_c, _W4_MULCH_FEATHER, 0.62) if is_rim else base_c
            try:
                f = pb.bm.faces.new((v00, v10, v11, v01))
                f.material_index = midx_soil
                f[pb.color_layer] = pb._color_id(col, jitter=0.007)
                f.normal_update()
                if f.normal.z < 0.0:
                    f.normal_flip()
            except ValueError:
                pass

    # Defined garden stepping aisles (river-gravel stepping slabs + weathered cedar planks)
    rng = random.Random(seed + 41)
    if fence_half <= 1.80:
        # 4x4 (T1-T2): Diagonal / central garden walk between SW Bed_1 and NE Bed_2 down to SE gate/bay
        aisle_pts = [
            (0.24, -1.56, 0.0),
            (0.22, -1.16, 4.0),
            (0.14, -0.74, -3.0),
            (-0.08, -0.34, 6.0),
            (-0.28, 0.08, -4.0),
            (-0.42, 0.52, 5.0),
            (-0.48, 0.96, -2.0),
            (0.56, -0.58, 18.0),
        ]
    elif fence_half <= 2.30:
        # 5x5 (T3): North-south central plank/gravel walk (`x = -0.18`) + East branch to SE harvest bay
        aisle_pts = [
            (0.06, -1.96, 0.0),
            (-0.06, -1.52, 3.0),
            (-0.16, -1.06, -2.0),
            (-0.20, -0.58, 4.0),
            (-0.20, -0.10, -3.0),
            (-0.20, 0.42, 2.0),
            (-0.18, 0.92, -4.0),
            (-0.14, 1.40, 3.0),
            (0.38, 0.68, 86.0),
            (0.84, 0.68, 90.0),
            (0.62, -1.58, 88.0),
        ]
    else:
        # 6x6 (T4-T5): Twin longitudinal aisles (`x = -0.50` & `x = +0.52`) + South cross-walk
        aisle_pts = [
            (-0.48, -2.18, 0.0),
            (-0.50, -1.68, 2.0),
            (-0.50, -1.18, -2.0),
            (-0.50, -0.68, 3.0),
            (-0.50, -0.16, -2.0),
            (-0.50, 0.36, 2.0),
            (-0.50, 0.88, -3.0),
            (-0.50, 1.40, 2.0),
            (-0.50, 1.90, 0.0),
            (0.52, 1.88, 0.0),
            (0.52, 1.36, -2.0),
            (0.52, 0.84, 3.0),
            (0.52, 0.30, -2.0),
            (0.02, -2.16, 90.0),
            (0.56, -2.18, 90.0),
            (1.04, -2.22, 88.0),
        ]

    for idx, (ax, ay, yaw) in enumerate(aisle_pts):
        if any(
            abs(ax - bx) < BED_SOIL_HALF_X + 0.05 and abs(ay - by) < BED_SOIL_HALF_Y + 0.05
            for bx, by in bed_centers
        ):
            continue
        if tier >= 5 or (idx % 2 == 1 and tier >= 3):
            # Dressed garden paver / flat river stepping stone
            pb.add_frustum(
                (ax, ay, 0.019),
                0.19 if tier >= 5 else 0.165,
                0.175 if tier >= 5 else 0.150,
                0.014,
                6,
                "Mat_GroundNoOutline_Path",
                _W4_GRAVEL_STONE[(idx + tier) % len(_W4_GRAVEL_STONE)],
                rot_deg=(0.0, 0.0, yaw + rng.uniform(-6.0, 6.0)),
                scale_xy=(1.15, 0.82),
            )
        else:
            # Rustic cedar garden stepping plank (`z <= 0.024u`)
            pb.add_box(
                (ax, ay, 0.020),
                (0.40, 0.17, 0.012),
                "Mat_Prop_Planks",
                _W4_PLANK_TONES[idx % len(_W4_PLANK_TONES)],
                rot_deg=(0.0, 0.0, yaw),
            )

    # Low slatted harvest crate duckboard under `Stock_Primary_1..4` (`z <= 0.032` so 0% stock still reads grounded!)
    bx_c, by_c = bay_xy
    for dy_p in (-0.20, 0.0, 0.20):
        pb.add_box(
            (bx_c, by_c + dy_p, 0.021),
            (0.76, 0.13, 0.014),
            "Mat_Prop_Planks",
            _W4_PLANK_TONES[0 if tier >= 4 else 1],
        )


def _add_wave4_curbed_planter_bed(
    pb: PartBuilder,
    cx: float,
    cy: float,
    *,
    bed_idx: int,
    z_soil: float = 0.082,
) -> None:
    """
    `farm_plot_t5` signature Dressed-Stone Curbed Raised Planter Bed:
    - Segmented warm ashlar stone curb (`Mat_Arch_Plinth`) framing the `1.65u x 1.10u` crop zone
      (`inner = ±0.832 x ±0.548`, `outer = ±0.896 x ±0.608`, `z = 0.010..0.106`)
    - Rich dark irrigated soil & 3 furrow ridges elevated cleanly to `z_soil = 0.082`!
    """
    in_x, in_y = 0.832, 0.548
    th = 0.064
    zc, h_curb = 0.058, 0.096

    # Segmented North/South stone curb blocks
    n_x = 5
    seg_w = (2.0 * in_x) / n_x
    for ix in range(n_x):
        sx = cx - in_x + (ix + 0.5) * seg_w
        for sgn_y, sy in ((-1.0, cy - in_y - th * 0.5), (1.0, cy + in_y + th * 0.5)):
            col = _W4_CURB_STONES[(bed_idx + ix + (0 if sgn_y < 0 else 2)) % len(_W4_CURB_STONES)]
            pb.add_box((sx, sy, zc), (seg_w - 0.012, th, h_curb), "Mat_Arch_Plinth", col, jitter=0.008)

    # Segmented West/East stone curb blocks + 4 dressed corner capstones
    n_y = 3
    seg_d = (2.0 * in_y) / n_y
    for iy in range(n_y):
        sy = cy - in_y + (iy + 0.5) * seg_d
        for sgn_x, sx in ((-1.0, cx - in_x - th * 0.5), (1.0, cx + in_x + th * 0.5)):
            col = _W4_CURB_STONES[(bed_idx + iy + (1 if sgn_x < 0 else 3)) % len(_W4_CURB_STONES)]
            pb.add_box((sx, sy, zc), (th, seg_d - 0.012, h_curb), "Mat_Arch_Plinth", col, jitter=0.008)

    for sgn_x in (-1.0, 1.0):
        for sgn_y in (-1.0, 1.0):
            pb.add_box(
                (cx + sgn_x * (in_x + th * 0.5), cy + sgn_y * (in_y + th * 0.5), zc + 0.006),
                (th + 0.016, th + 0.016, h_curb + 0.012),
                "Mat_Arch_Plinth",
                _W4_CURB_STONES[2],
            )

    # Raised dark irrigated soil bed inside the stone curb (`z = z_soil`)
    midx_soil = pb._mat_idx("Mat_GroundNoOutline_Soil")
    xs = [cx - in_x + (2.0 * in_x) * (i / 6.0) for i in range(7)]
    ys = [cy - in_y + (2.0 * in_y) * (j / 6.0) for j in range(7)]
    grid_v = [
        [pb.bm.verts.new(Vector((x, y, z_soil + 0.0025 * math.sin((y - cy) * 18.0)))) for x in xs]
        for y in ys
    ]
    for iy in range(6):
        for ix in range(6):
            v00, v10, v11, v01 = grid_v[iy][ix], grid_v[iy][ix + 1], grid_v[iy + 1][ix + 1], grid_v[iy + 1][ix]
            col_hex = SOIL_IRRIGATED_A if ((iy + bed_idx) % 2 == 0) else SOIL_IRRIGATED_B
            try:
                f = pb.bm.faces.new((v00, v10, v11, v01))
                f.material_index = midx_soil
                f[pb.color_layer] = pb._color_id(col_hex, jitter=0.006)
                f.normal_update()
                if f.normal.z < 0.0:
                    f.normal_flip()
            except ValueError:
                pass

    ridge_faces = ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))
    rx0, rx1 = cx - 0.78, cx + 0.78
    bw, tw = 0.105, 0.048
    zb, zt = z_soil - 0.002, z_soil + 0.014
    for r_i, dy in enumerate(BED_ROW_OFFSETS_3):
        ry = cy + dy
        r_col = SOIL_IRRIGATED_RIDGE_A if ((r_i + bed_idx) % 2 == 0) else SOIL_IRRIGATED_RIDGE_B
        verts = (
            (rx0, ry - bw, zb),
            (rx1, ry - bw, zb),
            (rx1, ry + bw, zb),
            (rx0, ry + bw, zb),
            (rx0 + 0.04, ry - tw, zt),
            (rx1 - 0.04, ry - tw, zt),
            (rx1 - 0.04, ry + tw, zt),
            (rx0 + 0.04, ry + tw, zt),
        )
        pb.add_solid(verts, ridge_faces, "Mat_GroundNoOutline_Soil", r_col, jitter=0.006)


def _add_wave4_half_swung_gate_leaf(
    pb: PartBuilder,
    hinge_x: float,
    hinge_y: float,
    *,
    width: float = 0.58,
    yaw_deg: float = 134.0,
    stone_pier: bool = False,
) -> None:
    """
    Rustic slatted wooden farm gate leaf hinged at `(hinge_x, hinge_y)` and half-swung
    inward (`yaw_deg ~ 134°` into NW garden interior, 100% clear of SE crates & water barrel!).
    """
    if stone_pier:
        pb.add_box((hinge_x, hinge_y, 0.18), (0.24, 0.24, 0.34), "Mat_Arch_Plinth", _W4_CURB_STONES[0])
        pb.add_box((hinge_x, hinge_y, 0.37), (0.27, 0.27, 0.045), "Mat_Arch_Plinth", _W4_CURB_STONES[2])
        pb.add_box((hinge_x, hinge_y, 0.60), (0.13, 0.13, 0.44), "Mat_Arch_Timber", _W4_DARK_TIMBER)
        pb.add_frustum((hinge_x, hinge_y, 0.85), 0.095, 0.024, 0.06, 4, "Mat_Arch_Timber", HONEY_TIMBER, phase_rad=math.pi / 4.0)
    else:
        pb.add_box((hinge_x, hinge_y, 0.41), (0.13, 0.13, 0.80), "Mat_Arch_Timber", _W4_DARK_TIMBER)
        pb.add_frustum((hinge_x, hinge_y, 0.84), 0.092, 0.022, 0.055, 4, "Mat_Arch_Timber", HONEY_TIMBER, phase_rad=math.pi / 4.0)

    rad = math.radians(yaw_deg)
    ux, uy = math.cos(rad), math.sin(rad)
    end_x = hinge_x + ux * width
    end_y = hinge_y + uy * width
    mid_x = hinge_x + ux * (width * 0.5)
    mid_y = hinge_y + uy * (width * 0.5)

    # Twin horizontal rails + outer stile + diagonal compression brace + 3 vertical slats + iron hinges
    for rz in (0.24, 0.56):
        pb.add_beam_between((hinge_x, hinge_y, rz), (end_x, end_y, rz), 0.042, 0.048, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)
        pb.add_box((hinge_x + ux * 0.08, hinge_y + uy * 0.08, rz), (0.14, 0.054, 0.032), "Mat_Prop_Iron", IRON_DARK, rot_deg=(0.0, 0.0, yaw_deg))
    pb.add_box((end_x, end_y, 0.40), (0.055, 0.055, 0.54), "Mat_Arch_Timber", _W4_DARK_TIMBER, rot_deg=(0.0, 0.0, yaw_deg))
    pb.add_beam_between((hinge_x + ux * 0.05, hinge_y + uy * 0.05, 0.24), (end_x - ux * 0.04, end_y - uy * 0.04, 0.55), 0.034, 0.036, "Mat_Arch_Timber", _W4_WARM_TIMBER, bevel=0.0)
    for frac in (0.28, 0.52, 0.76):
        px, py = hinge_x + ux * (width * frac), hinge_y + uy * (width * frac)
        pb.add_box((px, py, 0.42), (0.058, 0.026, 0.52), "Mat_Prop_Planks", _W4_PLANK_TONES[0], rot_deg=(0.0, 0.0, yaw_deg))
    _ = mid_x, mid_y


def _add_wave4_farm_fence_and_gate(
    pb: PartBuilder,
    *,
    tier: int,
    fence_half: float,
    front_stop: float,
    east_stop: float,
) -> None:
    """
    Perimeter farm fence with open South-East harvest gateway + half-swung rustic wooden gate leaf:
      - T1: Unfenced pioneer garden w/ split-log front threshold & corner survey stakes
      - T2-T4: Canonical `wood_fence` stopping cleanly outside the `prop_water_barrel` buffer
      - T5: Dressed stone-pier & heavy-timber estate farm fence!
    """
    f = fence_half
    if tier == 1:
        # Welcoming pioneer split-log front step & 2 low corner wooden stakes
        pb.add_box((0.18, -f + 0.04, 0.028), (0.74, 0.16, 0.032), "Mat_Arch_Timber", _W4_WARM_TIMBER)
        for sx, sy in ((-f, -f), (-f, f), (f, f)):
            pb.add_box((sx, sy, 0.16), (0.08, 0.08, 0.30), "Mat_Arch_Timber", _W4_DARK_TIMBER)
        return

    n_full = 4 if tier == 2 else (5 if tier == 3 else 6)
    n_front = max(2, round((front_stop - (-f)) / 0.88))
    n_east = max(2, round((f - east_stop) / 0.88))

    if tier <= 4:
        add_canonical_wood_fence_run(pb, (-f, f), (f, f), n_spans=n_full, include_start=True, include_end=True)
        add_canonical_wood_fence_run(pb, (-f, -f), (-f, f), n_spans=n_full, include_start=True, include_end=False)
        add_canonical_wood_fence_run(pb, (-f, -f), (front_stop, -f), n_spans=n_front, include_start=False, include_end=False)
        add_canonical_wood_fence_run(pb, (f, east_stop), (f, f), n_spans=n_east, include_start=True, include_end=False)
    else:
        # T5 Stone-Pier & Heavy-Timber Perimeter Fence
        add_canonical_wood_fence_run(pb, (-f, f), (f, f), n_spans=n_full, include_start=False, include_end=False)
        add_canonical_wood_fence_run(pb, (-f, -f), (-f, f), n_spans=n_full, include_start=False, include_end=False)
        add_canonical_wood_fence_run(pb, (-f, -f), (front_stop, -f), n_spans=n_front, include_start=False, include_end=False)
        add_canonical_wood_fence_run(pb, (f, east_stop), (f, f), n_spans=n_east, include_start=False, include_end=False)
        pier_pts = [
            (-f, f), (0.0, f), (f, f),
            (-f, 0.0), (-f, -f),
            (-1.10, -f),
            (f, 1.05), (f, east_stop),
        ]
        for idx, (px, py) in enumerate(pier_pts):
            col = _W4_CURB_STONES[idx % len(_W4_CURB_STONES)]
            pb.add_box((px, py, 0.17), (0.23, 0.23, 0.32), "Mat_Arch_Plinth", col)
            pb.add_box((px, py, 0.35), (0.26, 0.26, 0.042), "Mat_Arch_Plinth", _W4_CURB_STONES[2])
            pb.add_box((px, py, 0.56), (0.115, 0.115, 0.38), "Mat_Arch_Timber", _W4_DARK_TIMBER)

    _add_wave4_half_swung_gate_leaf(
        pb,
        front_stop,
        -f,
        width=0.54 if tier == 2 else (0.58 if tier == 3 else 0.64),
        yaw_deg=134.0,
        stone_pier=(tier == 5),
    )


def _add_wave4_rustic_post_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    px: float,
    py: float,
    *,
    post_h: float,
    arm_dx: float,
    arm_dy: float,
    brass_trim: bool = False,
    stone_foot: bool = False,
) -> tuple[float, float, float]:
    """
    Rustic timber corner-post farm lantern (`Mat_Arch_Timber` post + wrought-iron bracket +
    `Emissive_Lantern` cage with bottom strictly `>= 1.56u`).
    """
    z_base = 0.015
    if stone_foot:
        pb.add_box((px, py, 0.13), (0.19, 0.19, 0.24), "Mat_Arch_Plinth", _W4_CURB_STONES[1])
        z_base = 0.24
    else:
        pb.add_box((px, py, 0.055), (0.145, 0.145, 0.09), "Mat_Arch_Timber", _W4_WARM_TIMBER)
        z_base = 0.09

    span_h = post_h - z_base
    pb.add_box((px, py, z_base + span_h * 0.5), (0.10, 0.10, span_h), "Mat_Arch_Timber", _W4_DARK_TIMBER)
    pb.add_frustum((px, py, post_h + 0.035), 0.078, 0.020, 0.07, 4, "Mat_Arch_Timber", HONEY_TIMBER, phase_rad=math.pi / 4.0)

    dlen = max(1e-4, math.hypot(arm_dx, arm_dy))
    ux, uy = arm_dx / dlen, arm_dy / dlen
    arm_z = post_h - 0.08
    cx, cy = px + ux * 0.20, py + uy * 0.20
    # Timber diagonal knee brace + wrought-iron horizontal lantern hanger
    pb.add_beam_between((px, py, arm_z - 0.20), (px + ux * 0.13, py + uy * 0.13, arm_z), 0.036, 0.036, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)
    pb.add_beam_between((px, py, arm_z), (cx, cy, arm_z), 0.034, 0.034, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)

    # Lantern cage centered at `arm_z - 0.16` (`scale = 0.80` -> bottom finial at `cz - 0.125 >= 1.58u`)
    cz = arm_z - 0.16
    s = 0.80
    hood_mat = "Mat_Prop_Brass" if brass_trim else "Mat_Prop_Iron"
    hood_col = GOLD_BRASS if brass_trim else IRON_DARK
    em.add_tapered_prism((cx, cy, cz), 0.10 * s, 0.13 * s, 0.22 * s, 4, "Emissive_Lantern")
    pb.add_frustum((cx, cy, cz + 0.14 * s), 0.17 * s, 0.030 * s, 0.09 * s, 4, hood_mat, hood_col, phase_rad=math.pi / 4.0)
    pb.add_frustum((cx, cy, cz - 0.125 * s), 0.038 * s, 0.108 * s, 0.052 * s, 4, "Mat_Prop_Iron", IRON_DARK, phase_rad=math.pi / 4.0)
    return (round(cx, 4), round(cy, 4), round(cz, 4))


def _add_wave4_t5_sunshade_awning(
    pb: PartBuilder,
    *,
    cx: float,
    cy: float,
) -> None:
    """
    `farm_plot_t5` SE Harvest Bay Sun-Shade Awning (`Mat_Arch_Timber` frame + `Mat_Prop_Cloth`
    striped canvas canopy & hanging valances `>= 1.56u`, ridge finial `z = 2.28u`; ZERO `Mat_Arch_Roof`!).
    Positioned so all posts & rafters keep `>= 0.23u` clear air from `prop_water_barrel` at `(2.34, -1.48)`.
    """
    x0, x1 = cx - 0.50, cx + 0.44  # [1.18, 2.12]
    y0, y1 = cy - 0.36, cy + 0.30  # [-2.70, -2.04]
    xm = 0.5 * (x0 + x1)
    ym = 0.5 * (y0 + y1)
    z_eave = 1.72
    z_valance_bot = 1.57  # Strictly >= 1.54u!
    z_ridge = 2.16

    for px in (x0, x1):
        for py in (y0, y1):
            pb.add_box((px, py, 0.06), (0.13, 0.13, 0.10), "Mat_Arch_Plinth", _W4_CURB_STONES[1])
            pb.add_box((px, py, 0.10 + (z_eave - 0.10) * 0.5), (0.080, 0.080, z_eave - 0.10), "Mat_Arch_Timber", _W4_DARK_TIMBER)
            # Short upper knee braces (`z >= 1.54u` so villager/barrel clearance stays huge)
            sgn_x = 1.0 if px == x0 else -1.0
            pb.add_beam_between((px, py, z_eave - 0.16), (px + sgn_x * 0.16, py, z_eave), 0.034, 0.034, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)

    # Perimeter eave tie beams, gable king-posts & timber ridgepole
    for py in (y0, y1):
        pb.add_box((xm, py, z_eave), (x1 - x0 + 0.08, 0.064, 0.064), "Mat_Arch_Timber", _W4_DARK_TIMBER)
        pb.add_box((xm, py, 0.5 * (z_eave + z_ridge)), (0.062, 0.062, z_ridge - z_eave), "Mat_Arch_Timber", HONEY_TIMBER)
    for px in (x0, x1):
        pb.add_box((px, ym, z_eave), (0.064, y1 - y0 + 0.08, 0.064), "Mat_Arch_Timber", _W4_DARK_TIMBER)
    pb.add_box((xm, ym, z_ridge), (0.072, y1 - y0 + 0.18, 0.072), "Mat_Arch_Timber", _W4_DARK_TIMBER)
    # Carved timber harvest finial crowning the awning ridge (`max_y = 2.28u`)
    pb.add_frustum((xm, y0 - 0.04, z_ridge + 0.08), 0.046, 0.014, 0.13, 6, "Mat_Arch_Timber", HONEY_TIMBER)

    # Pitched striped canvas sun-shade panels (`Mat_Prop_Cloth` ONLY — ZERO `Mat_Arch_Roof`!)
    ov_x, ov_y = 0.07, 0.07
    box_faces = ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))
    n_stripes = 5
    ya_all, yb_all = y0 - ov_y, y1 + ov_y
    dy_s = (yb_all - ya_all) / n_stripes
    th_c = 0.028
    for sgn, xa, za, xb, zb in (
        (-1.0, x0 - ov_x, z_eave + 0.01, xm, z_ridge + 0.03),
        (1.0, xm, z_ridge + 0.03, x1 + ov_x, z_eave + 0.01),
    ):
        _ = sgn
        for si in range(n_stripes):
            sy0 = ya_all + si * dy_s
            sy1 = sy0 + dy_s + 0.004
            c_hex = _W4_CLOTH_CREAM if (si % 2 == 0) else _W4_CLOTH_STRIPE
            verts = (
                (xa, sy0, za), (xb, sy0, zb), (xb, sy1, zb), (xa, sy1, za),
                (xa, sy0, za + th_c), (xb, sy0, zb + th_c), (xb, sy1, zb + th_c), (xa, sy1, za + th_c),
            )
            pb.add_solid(verts, box_faces, "Mat_Prop_Cloth", c_hex, jitter=0.005)

    # Hanging scalloped canvas sun-valances along West/East eaves (`bottom = z_valance_bot >= 1.54u`)
    val_h = (z_eave + 0.01) - z_valance_bot
    val_zc = z_valance_bot + val_h * 0.5
    for vx in (x0 - ov_x + 0.012, x1 + ov_x - 0.012):
        for si in range(n_stripes):
            syc = ya_all + (si + 0.5) * dy_s
            c_hex = _W4_CLOTH_CREAM if (si % 2 == 0) else _W4_CLOTH_STRIPE
            pb.add_box((vx, syc, val_zc), (0.022, dy_s * 0.94, val_h), "Mat_Prop_Cloth", c_hex)
            pb.add_box((vx, syc, z_valance_bot + 0.012), (0.026, dy_s * 0.94, 0.020), "Mat_Prop_Cloth", _W4_CLOTH_TRIM)


def _add_wave4_harvest_wheelbarrow(
    pb: PartBuilder,
    cx: float,
    cy: float,
    *,
    yaw_deg: float = -26.0,
) -> None:
    """
    Grounded wooden harvest wheelbarrow / handcart (`z_min = 0.018`, zero floating!)
    parked beside the central garden path and brimming with harvested pumpkins & corn.
    """
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def pt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (cx + ca * lx - sa * ly, cy + sa * lx + ca * ly, lz)

    rot = (0.0, 0.0, yaw_deg)
    z0 = 0.018

    # Front spoked wooden wheel (`lx = +0.34`, `r = 0.145`, bottom flush at `z0`)
    w_cx, w_cy, _ = pt(0.34, 0.0, 0.0)
    r_w = 0.145
    pb.add_frustum((w_cx, w_cy, z0 + r_w), r_w, r_w, 0.044, 10, "Mat_Prop_Iron", IRON_DARK, rot_deg=(90.0, 0.0, yaw_deg))
    pb.add_frustum((w_cx, w_cy, z0 + r_w), r_w - 0.018, r_w - 0.018, 0.050, 10, "Mat_Arch_Timber", _W4_DARK_TIMBER, rot_deg=(90.0, 0.0, yaw_deg))
    pb.add_frustum((w_cx, w_cy, z0 + r_w), 0.042, 0.042, 0.072, 8, "Mat_Arch_Timber", HONEY_TIMBER, rot_deg=(90.0, 0.0, yaw_deg))

    # Twin long oak shafts from wheel axle back to handles (`lx = -0.44`) + 2 grounded rear legs at `lx = -0.22`
    for sy in (-0.14, 0.14):
        pb.add_beam_between(pt(0.34, sy * 0.45, z0 + r_w), pt(-0.44, sy * 1.12, z0 + 0.25), 0.040, 0.044, "Mat_Arch_Timber", _W4_DARK_TIMBER, bevel=0.0)
        # Rear support leg grounded flush at `z0`!
        pb.add_beam_between(pt(-0.20, sy * 0.95, z0 + 0.22), pt(-0.24, sy * 1.02, z0 + 0.01), 0.038, 0.038, "Mat_Arch_Timber", _W4_DARK_TIMBER, bevel=0.0)
        pb.add_beam_between(pt(-0.04, sy * 0.80, z0 + 0.19), pt(-0.23, sy * 0.98, z0 + 0.05), 0.028, 0.028, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)

    # Slatted flared wooden tray hopper (`lx in [-0.24, +0.24]`)
    pb.add_box(pt(0.0, 0.0, z0 + 0.23), (0.48, 0.30, 0.032), "Mat_Prop_Planks", _W4_PLANK_TONES[1], rot_deg=rot)
    for sy, tilt_x in ((-0.165, 14.0), (0.165, -14.0)):
        pb.add_box(pt(0.0, sy, z0 + 0.32), (0.50, 0.028, 0.17), "Mat_Prop_Planks", _W4_PLANK_TONES[0], rot_deg=(tilt_x * ca, tilt_x * sa, yaw_deg))
    pb.add_box(pt(0.24, 0.0, z0 + 0.33), (0.030, 0.32, 0.19), "Mat_Prop_Planks", _W4_PLANK_TONES[2], rot_deg=rot)
    pb.add_box(pt(-0.23, 0.0, z0 + 0.31), (0.030, 0.30, 0.15), "Mat_Prop_Planks", _W4_PLANK_TONES[2], rot_deg=rot)

    # Colorful harvested produce heaped inside the wheelbarrow tray
    pb.add_smooth_ellipsoid(pt(0.07, -0.02, z0 + 0.35), (0.115, 0.108, 0.095), "Mat_Prop_Crop", PUMPKIN_ORANGE[0], u_segs=8, v_segs=5)
    pb.add_smooth_ellipsoid(pt(-0.10, 0.05, z0 + 0.33), (0.092, 0.088, 0.075), "Mat_Prop_Crop", CABBAGE_HEART[0], u_segs=7, v_segs=4)
    pb.add_smooth_ellipsoid(pt(-0.06, -0.06, z0 + 0.33), (0.11, 0.052, 0.050), "Mat_Prop_Crop", CORN_COB_GOLD[0], u_segs=7, v_segs=4, rot_deg=(0.0, 0.0, yaw_deg + 15.0))


def _build_wave4_farm_plot_tier(out_dir: str, tier: int) -> AssetExportRecord:
    """Dedicated Wave 4 builder for active `farm_plot_t1..t5.glb`."""
    clear_scene()
    stem = f"farm_plot_t{tier}"
    body_name = f"FarmPlot_T{tier}_Body"

    if tier == 1:
        fp, fence_half = (4, 4), 1.75
        bed_centers = _LEVEL_BED_CENTERS[1]
        bay_xy = (0.76, -1.30)  # Clear >= 0.37u from barrel (1.48, -0.42)
        front_stop, east_stop = 0.0, 0.0
    elif tier == 2:
        fp, fence_half = (4, 4), 1.75
        bed_centers = _LEVEL_BED_CENTERS[2]
        bay_xy = (0.78, -1.32)  # Clear >= 0.39u from BOTH (1.48, -0.42) and (1.88, -0.96)
        front_stop, east_stop = -0.02, 0.24
    elif tier == 3:
        fp, fence_half = (5, 5), 2.25
        bed_centers = _LEVEL_BED_CENTERS[5]
        bay_xy = (1.36, -1.84)  # Three.js tz = +1.84 >= +1.42; clear >= 0.30u from barrel (1.88, -0.96)
        front_stop, east_stop = 0.32, -0.20
    elif tier == 4:
        fp, fence_half = (6, 6), 2.75
        bed_centers = _LEVEL_BED_CENTERS[7]
        bay_xy = (1.66, -2.34)  # Three.js tz = +2.34 >= +1.96; clear >= 0.33u from barrel (2.34, -1.48)
        front_stop, east_stop = 0.52, -0.66
    else:
        fp, fence_half = (6, 6), 2.75
        bed_centers = _LEVEL_BED_CENTERS[7]
        bay_xy = (1.66, -2.34)
        front_stop, east_stop = 0.52, -0.66

    pb = PartBuilder(seed=1400 + tier * 13)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_wave4_farm_mulch_and_aisles(
        pb,
        tier=tier,
        fence_half=fence_half,
        bed_centers=bed_centers,
        bay_xy=bay_xy,
        seed=1450 + tier,
    )

    z_soil = 0.082 if tier == 5 else BED_SLOT_Z
    for idx, (bx, by) in enumerate(bed_centers):
        if tier == 5:
            _add_wave4_curbed_planter_bed(pb, bx, by, bed_idx=idx, z_soil=z_soil)
        else:
            _add_tilled_bed_on_dirt(pb, bx, by, tier=tier, bed_idx=idx)

    _add_wave4_farm_fence_and_gate(
        pb,
        tier=tier,
        fence_half=fence_half,
        front_stop=front_stop,
        east_stop=east_stop,
    )

    # Center props: T1 watering can -> T2 + grounded hoe -> T3-T5 Scarecrow + leaning hoe + watering can
    level_equiv = {1: 1, 2: 2, 3: 5, 4: 7, 5: 10}[tier]
    _add_level_center_props(pb, level=level_equiv)

    # Monotonic perimeter lighting (`T1: ~1.08u < T2: ~1.30u < T3: ~1.60u Scarecrow < T4: ~2.05u post lanterns < T5: ~2.29u awning`)
    if tier == 1:
        c = 1.62
        sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, -c, -c, scale=0.85)
        sockets["light_lantern_02"] = add_canonical_wood_torch(pb, em, c, c, scale=0.85)
    elif tier == 2:
        c = 1.58
        sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, -c, -c, scale=0.90)
        sockets["light_lantern_02"] = add_canonical_wood_torch(pb, em, c, c, scale=0.90)
        sockets["light_lantern_03"] = add_canonical_wood_torch(pb, em, -c, c, scale=0.90)
        # Taller braced entrance gatepost torch (`max_y ~ 1.30u > T1 1.08u`)
        pb.add_box((front_stop - 0.14, -fence_half + 0.14, 0.13), (0.11, 0.11, 0.24), "Mat_Arch_Timber", _W4_DARK_TIMBER)
        sockets["light_lantern_04"] = add_canonical_wood_torch(pb, em, front_stop - 0.14, -fence_half + 0.14, scale=1.02)
    elif tier == 3:
        c = 2.08
        sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, -c, -c, scale=0.90)
        sockets["light_lantern_02"] = add_canonical_wood_torch(pb, em, c, c, scale=0.90)
        sockets["light_lantern_03"] = add_canonical_wood_torch(pb, em, -c, c, scale=0.90)
        sockets["light_lantern_04"] = add_canonical_wood_torch(pb, em, front_stop + 0.14, -fence_half + 0.14, scale=0.92)
        sockets["light_lantern_05"] = add_canonical_wood_torch(pb, em, fence_half - 0.14, east_stop + 0.08, scale=0.92)
    else:
        post_h = 1.98 if tier == 4 else 2.08
        use_brass = tier == 5
        use_stone = tier == 5
        c = 2.58
        lamp_specs = (
            (-c, -c, 0.14, 0.14),
            (c, c, -0.14, -0.14),
            (-c, c, 0.14, -0.14),
            (front_stop - 0.06, -fence_half + 0.14, -0.12, 0.14),
            (fence_half - 0.14, east_stop + 0.08, -0.14, 0.14),
        )
        for idx, (lx, ly, adx, ady) in enumerate(lamp_specs, start=1):
            sockets[f"light_lantern_0{idx}"] = _add_wave4_rustic_post_lantern(
                pb,
                em,
                lx,
                ly,
                post_h=post_h,
                arm_dx=adx,
                arm_dy=ady,
                brass_trim=use_brass,
                stone_foot=use_stone,
            )

    if tier == 5:
        _add_wave4_t5_sunshade_awning(pb, cx=bay_xy[0], cy=bay_xy[1])
        _add_wave4_harvest_wheelbarrow(pb, 1.12, -0.58, yaw_deg=-26.0)

    # Compact SE harvest crate stack (`z0 = 0.028` atop the low cedar harvest slats)
    z0_stock = 0.028
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=1480 + tier * 7)
    sc = 0.80 if tier <= 2 else 0.84
    _add_harvest_produce_crate(stocks[0], bay_xy[0] - 0.18, bay_xy[1] - 0.13, z0_stock, yaw_deg=3.0, kind="orange", scale=sc)
    _add_harvest_produce_crate(stocks[0], bay_xy[0] + 0.18, bay_xy[1] - 0.12, z0_stock, yaw_deg=-4.0, kind="greens", scale=sc)
    _add_harvest_produce_crate(stocks[1], bay_xy[0] - 0.17, bay_xy[1] + 0.13, z0_stock, yaw_deg=-3.0, kind="gold", scale=sc)
    _add_harvest_produce_crate(stocks[1], bay_xy[0] + 0.18, bay_xy[1] + 0.13, z0_stock, yaw_deg=4.5, kind="mixed", scale=sc)
    _add_harvest_produce_crate(stocks[2], bay_xy[0] - 0.14, bay_xy[1] + 0.01, z0_stock + 0.165, yaw_deg=86.0, kind="mixed", scale=sc * 0.96)
    _add_harvest_produce_crate(stocks[2], bay_xy[0] + 0.15, bay_xy[1] + 0.01, z0_stock + 0.165, yaw_deg=-88.0, kind="orange", scale=sc * 0.96)
    if tier <= 3:
        _add_harvest_produce_crate(stocks[3], bay_xy[0] + 0.01, bay_xy[1] + 0.01, z0_stock + 0.325, yaw_deg=5.0, kind="gold", scale=sc * 0.94)
    else:
        _add_harvest_produce_crate(stocks[3], bay_xy[0] - 0.01, bay_xy[1] - 0.10, z0_stock + 0.325, yaw_deg=4.0, kind="gold", scale=sc * 0.92)
        _add_harvest_produce_crate(stocks[3], bay_xy[0] + 0.01, bay_xy[1] + 0.12, z0_stock + 0.325, yaw_deg=-5.0, kind="greens", scale=sc * 0.92)

    return _finalize_farm_plot_stem(
        out_dir,
        stem,
        body_name,
        fp,
        pb,
        em,
        sockets,
        stocks,
        bed_centers,
        z_soil=z_soil,
    )


def build_farm_plot_t1(out_dir: str) -> AssetExportRecord:
    return _build_wave4_farm_plot_tier(out_dir, 1)


def build_farm_plot_t2(out_dir: str) -> AssetExportRecord:
    return _build_wave4_farm_plot_tier(out_dir, 2)


def build_farm_plot_t3(out_dir: str) -> AssetExportRecord:
    return _build_wave4_farm_plot_tier(out_dir, 3)


def build_farm_plot_t4(out_dir: str) -> AssetExportRecord:
    return _build_wave4_farm_plot_tier(out_dir, 4)


def build_farm_plot_t5(out_dir: str) -> AssetExportRecord:
    return _build_wave4_farm_plot_tier(out_dir, 5)


# ===========================================================================
# 3. 6 Modular Basic Food Crops x 3 Growth Stages (`18` GLBs, `1.65u x 1.10u`)
#    Uses `Mat_Foliage_Wheat` for gently wind-swaying foliage (`windStrength=0.036`)
#    and `Mat_Prop_Crop` for rooted fruits/roots/tubers (`windStrength=0.0`).
# ===========================================================================


def _finalize_crop_bed(out_dir: str, stem: str, pb: PartBuilder) -> AssetExportRecord:
    """Clamp strictly inside standardized `1.65u x 1.10u` (`±0.825 x ±0.550`) on `z = 0.000`."""
    has_ground_contact = False
    for v in pb.bm.verts:
        v.co.x = max(-CROP_MAX_HALF_X, min(CROP_MAX_HALF_X, v.co.x))
        v.co.y = max(-CROP_MAX_HALF_Y, min(CROP_MAX_HALF_Y, v.co.y))
        if v.co.z < 0.0:
            v.co.z = 0.0
        if v.co.z <= 0.002:
            has_ground_contact = True
    if not has_ground_contact and len(pb.bm.verts) > 0:
        lowest = min(pb.bm.verts, key=lambda vt: vt.co.z)
        shift = lowest.co.z
        for v in pb.bm.verts:
            v.co.z = max(0.0, v.co.z - shift)
    pb.to_object(f"{stem}_Mesh", smooth_angle_deg=72.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, stem, "crop")


def _add_blade_tuft(
    pb: PartBuilder,
    cx: float,
    cy: float,
    *,
    blades: int,
    h_lo: float,
    h_hi: float,
    spread: float,
    r_base: float,
    palette: Sequence[str],
    rng: random.Random,
) -> None:
    """Low-tri 3-sided tapered sprout blades fanning out from `(cx, cy, 0.0)`."""
    midx = pb._mat_idx("Mat_Foliage_Wheat")
    base_yaw = rng.uniform(0.0, math.tau)
    for b in range(blades):
        ang = base_yaw + (math.tau * b) / blades + rng.uniform(-0.22, 0.22)
        ca, sa = math.cos(ang), math.sin(ang)
        h = rng.uniform(h_lo, h_hi)
        lean = spread * rng.uniform(0.82, 1.18)
        p0 = Vector((cx + ca * 0.012, cy + sa * 0.012, 0.0))
        p1 = Vector((cx + ca * lean * 0.45, cy + sa * lean * 0.45, h * 0.56))
        p2 = Vector((cx + ca * lean, cy + sa * lean, h))
        r0 = [
            pb.bm.verts.new(p0 + Vector((math.cos(ang + k * 2.094) * r_base, math.sin(ang + k * 2.094) * r_base, 0.0)))
            for k in range(3)
        ]
        r1 = [
            pb.bm.verts.new(p1 + Vector((math.cos(ang + k * 2.094) * r_base * 0.80, math.sin(ang + k * 2.094) * r_base * 0.80, 0.0)))
            for k in range(3)
        ]
        vt = pb.bm.verts.new(p2)
        cid0 = pb._color_id(palette[(b + 1) % len(palette)], jitter=0.010)
        cid1 = pb._color_id(palette[b % len(palette)], jitter=0.010)
        for k in range(3):
            kn = (k + 1) % 3
            for vf, cid in (((r0[k], r0[kn], r1[kn], r1[k]), cid0), ((r1[k], r1[kn], vt), cid1)):
                try:
                    f = pb.bm.faces.new(vf)
                    f.material_index = midx
                    f[pb.color_layer] = cid
                    f.normal_update()
                except ValueError:
                    pass


# --- 3.1 WHEAT (`crop_wheat_s1..s3`) ---
# Co-directed upgrade: brighter golden-yellow, much fuller density, tight uniform canopy height!


def _add_plump_golden_wheat_stalk(
    pb: PartBuilder,
    x: float,
    y: float,
    *,
    z0: float,
    z_top: float,
    r_base: float,
    r_ear: float,
    r_shoulder: float,
    tilt_x: float,
    tilt_y: float,
    col_base: str,
    col_body: str,
    col_tip: str,
    yaw_rad: float,
    full_stem: bool,
) -> None:
    """
    Plump upright golden wheat stalk:
      - `full_stem=True` (15 tris, outer perimeter): short warm golden-straw base (`0..22%`) rising
        into a thick sunny butter-gold grain ear (`22..84%`) with a gently rounded sunlit tip (`84..100%`).
      - `full_stem=False` (9 tris, deep interior above golden cushion): lush golden grain crown (`z0..z_top`).
    """
    midx = pb._mat_idx("Mat_Foliage_Wheat")
    span = z_top - z0
    if full_stem:
        p0 = Vector((x, y, z0))
        p1 = Vector((x + tilt_x * 0.25, y + tilt_y * 0.25, z0 + span * 0.22))
        p2 = Vector((x + tilt_x * 0.82, y + tilt_y * 0.82, z0 + span * 0.84))
        p3 = Vector((x + tilt_x, y + tilt_y, z_top))
        r0, r1, r2 = [], [], []
        for k in range(3):
            ang = yaw_rad + k * (math.tau / 3.0)
            ca, sa = math.cos(ang), math.sin(ang)
            r0.append(pb.bm.verts.new(p0 + Vector((ca * r_base, sa * r_base, 0.0))))
            r1.append(pb.bm.verts.new(p1 + Vector((ca * r_ear, sa * r_ear, 0.0))))
            r2.append(pb.bm.verts.new(p2 + Vector((ca * r_shoulder, sa * r_shoulder, 0.0))))
        vt = pb.bm.verts.new(p3)
        for k in range(3):
            kn = (k + 1) % 3
            for vf, cf in (
                ((r0[k], r0[kn], r1[kn], r1[k]), col_base),
                ((r1[k], r1[kn], r2[kn], r2[k]), col_body),
                ((r2[k], r2[kn], vt), col_tip),
            ):
                try:
                    f = pb.bm.faces.new(vf)
                    f.material_index = midx
                    f[pb.color_layer] = pb._color_id(cf, jitter=0.008)
                    f.normal_update()
                except ValueError:
                    pass
    else:
        p0 = Vector((x, y, z0))
        p1 = Vector((x + tilt_x * 0.72, y + tilt_y * 0.72, z0 + span * 0.74))
        p2 = Vector((x + tilt_x, y + tilt_y, z_top))
        r0, r1 = [], []
        for k in range(3):
            ang = yaw_rad + k * (math.tau / 3.0)
            ca, sa = math.cos(ang), math.sin(ang)
            r0.append(pb.bm.verts.new(p0 + Vector((ca * r_ear, sa * r_ear, 0.0))))
            r1.append(pb.bm.verts.new(p1 + Vector((ca * r_shoulder, sa * r_shoulder, 0.0))))
        vt = pb.bm.verts.new(p2)
        for k in range(3):
            kn = (k + 1) % 3
            for vf, cf in (
                ((r0[k], r0[kn], r1[kn], r1[k]), col_body),
                ((r1[k], r1[kn], vt), col_tip),
            ):
                try:
                    f = pb.bm.faces.new(vf)
                    f.material_index = midx
                    f[pb.color_layer] = pb._color_id(cf, jitter=0.008)
                    f.normal_update()
                except ValueError:
                    pass


def build_crop_wheat(out_dir: str, stage: int) -> AssetExportRecord:
    stem = f"crop_wheat_s{stage}"
    clear_scene()
    pb = PartBuilder(seed=2100 + stage)
    rng = random.Random(2100 + stage * 31)

    if stage == 1:
        # s1: Dense 9 x 5 uniform rows of fresh spring-green wheatgrass shoots
        xs = [-0.72 + i * (1.44 / 8.0) for i in range(9)]
        ys = (-0.42, -0.21, 0.0, 0.21, 0.42)
        for ry in ys:
            for cx in xs:
                _add_blade_tuft(
                    pb,
                    cx + rng.uniform(-0.018, 0.018),
                    ry + rng.uniform(-0.016, 0.016),
                    blades=3,
                    h_lo=0.155,
                    h_hi=0.175,
                    spread=0.052,
                    r_base=0.022,
                    palette=SPROUT_GREENS,
                    rng=rng,
                )
    elif stage == 2:
        # s2: Fuller 9 x 5 paired upright stalks w/ uniform height & swelling chartreuse-gold young heads
        xs = [-0.73 + i * (1.46 / 8.0) for i in range(9)]
        ys = (-0.43, -0.215, 0.0, 0.215, 0.43)
        for r_i, ry in enumerate(ys):
            for c_i, cx in enumerate(xs):
                for ox, oy in ((-0.036, -0.024), (0.036, 0.024)):
                    sx = cx + ox + rng.uniform(-0.014, 0.014)
                    sy = ry + oy + rng.uniform(-0.014, 0.014)
                    h = 0.320 + 0.010 * math.sin(sx * 2.2 + sy * 1.8) + rng.uniform(-0.008, 0.008)
                    lx = 0.024 + rng.uniform(-0.010, 0.010)
                    ly = -0.008 + rng.uniform(-0.008, 0.008)
                    pb.add_segmented_limb(
                        ((sx, sy, 0.0), (sx + lx * 0.5, sy + ly * 0.5, h * 0.68), (sx + lx, sy + ly, h)),
                        (0.025, 0.044, 0.020),
                        sides=3,
                        mat_name="Mat_Foliage_Wheat",
                        ring_colors=(
                            WHEAT_S2_LOWER[(c_i + r_i) % len(WHEAT_S2_LOWER)],
                            WHEAT_S2_HEADS[(c_i * 2 + r_i) % len(WHEAT_S2_HEADS)],
                        ),
                        cap_ends=False,
                    )
    else:
        # s3: Plush, full, bright golden-yellow standing wheat blanket w/ uniform wave-leveled canopy!
        xs = [-0.74 + i * (1.48 / 9.0) for i in range(10)]
        ys = (-0.44, -0.264, -0.088, 0.088, 0.264, 0.44)
        # Rich golden interior volume extending cleanly behind outer stalks so zero dark slits show!
        pb.add_box((0.0, 0.0, 0.175), (1.44, 0.84, 0.34), "Mat_Foliage_Wheat", "#EBB926", bevel=0.016)
        for r_i, ry in enumerate(ys):
            for c_i, cx in enumerate(xs):
                is_edge = (r_i in (0, len(ys) - 1) or c_i in (0, len(xs) - 1))
                for k, (ox, oy) in enumerate(((-0.040, -0.024), (0.040, 0.024))):
                    sx = max(-0.77, min(0.77, cx + ox + rng.uniform(-0.010, 0.010)))
                    sy = max(-0.49, min(0.49, ry + oy + rng.uniform(-0.010, 0.010)))
                    # Tight uniform canopy height (`0.470..0.494u`) with a soft natural breeze ripple
                    z_top = 0.482 + 0.008 * math.sin(sx * 2.4 + sy * 1.9) + rng.uniform(-0.005, 0.005)
                    tx = 0.015 + rng.uniform(-0.006, 0.006)
                    ty = -0.008 + rng.uniform(-0.006, 0.006)
                    _add_plump_golden_wheat_stalk(
                        pb,
                        sx,
                        sy,
                        z0=0.0 if is_edge else 0.25,
                        z_top=z_top,
                        r_base=0.036,
                        r_ear=0.062,
                        r_shoulder=0.045,
                        tilt_x=tx,
                        tilt_y=ty,
                        col_base=WHEAT_S3_STRAW_BASE[(c_i + k) % len(WHEAT_S3_STRAW_BASE)],
                        col_body=WHEAT_S3_GOLD_BODY[(c_i + r_i + k) % len(WHEAT_S3_GOLD_BODY)],
                        col_tip=WHEAT_S3_SUNLIT_TIPS[(c_i * 2 + r_i + k) % len(WHEAT_S3_SUNLIT_TIPS)],
                        yaw_rad=rng.uniform(0.0, math.tau),
                        full_stem=is_edge,
                    )
    return _finalize_crop_bed(out_dir, stem, pb)


# --- 3.2 CARROT (`crop_carrot_s1..s3`) ---


def build_crop_carrot(out_dir: str, stage: int) -> AssetExportRecord:
    stem = f"crop_carrot_s{stage}"
    clear_scene()
    pb = PartBuilder(seed=2200 + stage)
    rng = random.Random(2200 + stage * 37)

    xs = [-0.68 + i * (1.36 / 5.0) for i in range(6)]
    for r_i, ry in enumerate(BED_ROW_OFFSETS_3):
        for c_i, cx in enumerate(xs):
            px = cx + rng.uniform(-0.022, 0.022)
            py = ry + rng.uniform(-0.020, 0.020)
            if stage == 1:
                _add_blade_tuft(
                    pb,
                    px,
                    py,
                    blades=3,
                    h_lo=0.11,
                    h_hi=0.15,
                    spread=0.070,
                    r_base=0.018,
                    palette=SPROUT_GREENS,
                    rng=rng,
                )
            elif stage == 2:
                pb.add_frustum((px, py, 0.020), 0.032, 0.026, 0.040, 5, "Mat_Prop_Crop", CARROT_ORANGE[0])
                _add_blade_tuft(
                    pb,
                    px,
                    py,
                    blades=4,
                    h_lo=0.22,
                    h_hi=0.29,
                    spread=0.115,
                    r_base=0.026,
                    palette=CARROT_FRONDS,
                    rng=rng,
                )
            else:
                c_col = CARROT_ORANGE[(c_i + r_i) % len(CARROT_ORANGE)]
                tilt_x = rng.uniform(-5.0, 5.0)
                tilt_y = rng.uniform(-5.0, 5.0)
                pb.add_frustum(
                    (px, py, 0.058),
                    r_bottom=0.054,
                    r_top=0.074,
                    height=0.116,
                    sides=6,
                    mat_name="Mat_Prop_Crop",
                    hex_color=c_col,
                    rot_deg=(tilt_x, tilt_y, 0.0),
                )
                base_ang = rng.uniform(0.0, math.tau)
                for f_i in range(3):
                    ang = base_ang + (math.tau * f_i) / 3.0
                    ca, sa = math.cos(ang), math.sin(ang)
                    fh = rng.uniform(0.21, 0.27)
                    pb.add_segmented_limb(
                        (
                            (px, py, 0.105),
                            (px + ca * 0.060, py + sa * 0.060, 0.105 + fh * 0.58),
                            (px + ca * 0.118, py + sa * 0.118, 0.105 + fh),
                        ),
                        (0.022, 0.038, 0.012),
                        sides=3,
                        mat_name="Mat_Foliage_Wheat",
                        ring_colors=(CARROT_FRONDS[f_i % len(CARROT_FRONDS)], SPROUT_GREENS[f_i % len(SPROUT_GREENS)]),
                        cap_ends=False,
                    )
    return _finalize_crop_bed(out_dir, stem, pb)


# --- 3.3 CORN (`crop_corn_s1..s3`) ---
# Co-directed upgrade: ultra-lush `6 x 3 = 18` staggered stand w/ wide 3D V-ribbed cascading
# strap leaves (`width ~ 0.105u`), dual plump golden husked ears & 3-plume golden tassels (< 1,800 tris)!


def _add_broad_arching_corn_leaf(
    pb: PartBuilder,
    sx: float,
    sy: float,
    z_attach: float,
    *,
    ang_rad: float,
    reach: float,
    rise: float,
    droop: float,
    half_w: float,
    col_base: str,
    col_tip: str,
) -> None:
    """
    Wide, sculpted 3D V-creased arching maize strap leaf (`6` tris: raised center midrib + drooping
    left/right margins so every leaf has true 3D volume from all isometric angles!).
    """
    midx = pb._mat_idx("Mat_Foliage_Wheat")
    ca, sa = math.cos(ang_rad), math.sin(ang_rad)
    px_n, py_n = -sa, ca

    p0_c = Vector((sx + ca * 0.014, sy + sa * 0.014, z_attach + 0.010))
    p0_l = Vector((sx + ca * 0.014 + px_n * half_w * 0.52, sy + sa * 0.014 + py_n * half_w * 0.52, z_attach - 0.008))
    p0_r = Vector((sx + ca * 0.014 - px_n * half_w * 0.52, sy + sa * 0.014 - py_n * half_w * 0.52, z_attach - 0.008))

    p1_c = Vector((sx + ca * reach * 0.54, sy + sa * reach * 0.54, z_attach + rise + 0.016))
    p1_l = Vector((sx + ca * reach * 0.54 + px_n * half_w, sy + sa * reach * 0.54 + py_n * half_w, z_attach + rise - 0.014))
    p1_r = Vector((sx + ca * reach * 0.54 - px_n * half_w, sy + sa * reach * 0.54 - py_n * half_w, z_attach + rise - 0.014))

    p2_t = Vector((sx + ca * reach, sy + sa * reach, max(0.025, z_attach + rise - droop)))

    vc0, vl0, vr0 = pb.bm.verts.new(p0_c), pb.bm.verts.new(p0_l), pb.bm.verts.new(p0_r)
    vc1, vl1, vr1 = pb.bm.verts.new(p1_c), pb.bm.verts.new(p1_l), pb.bm.verts.new(p1_r)
    vt = pb.bm.verts.new(p2_t)

    cid0 = pb._color_id(col_base, jitter=0.010)
    cid1 = pb._color_id(col_tip, jitter=0.010)
    for vf, cid in (
        ((vc0, vl0, vl1, vc1), cid0),
        ((vr0, vc0, vc1, vr1), cid0),
        ((vc1, vl1, vt), cid1),
        ((vr1, vc1, vt), cid1),
    ):
        try:
            f = pb.bm.faces.new(vf)
            f.material_index = midx
            f[pb.color_layer] = cid
            f.normal_update()
        except ValueError:
            pass


def _add_husked_golden_corn_ear(
    pb: PartBuilder,
    sx: float,
    sy: float,
    cz: float,
    *,
    ang_rad: float,
    col_gold: str,
) -> None:
    """Low-tri uncapped plump golden corn cob cradled in bright green husk (`18` tris total)."""
    midx = pb._mat_idx("Mat_Foliage_Wheat")
    ca, sa = math.cos(ang_rad), math.sin(ang_rad)
    nx, ny = -sa, ca
    # Base at stalk node -> angled outward tip
    p0 = Vector((sx + ca * 0.020, sy + sa * 0.020, cz - 0.032))
    p1 = Vector((sx + ca * 0.056, sy + sa * 0.056, cz + 0.026))
    p2 = Vector((sx + ca * 0.088, sy + sa * 0.088, cz + 0.095))
    r0_v, r1_v = [], []
    for k in range(5):
        a = k * (math.tau / 5.0)
        off_xy = math.cos(a)
        off_z = math.sin(a)
        r0_v.append(pb.bm.verts.new(p0 + Vector((nx * off_xy * 0.044, ny * off_xy * 0.044, off_z * 0.036))))
        r1_v.append(pb.bm.verts.new(p1 + Vector((nx * off_xy * 0.046, ny * off_xy * 0.046, off_z * 0.040))))
    vt = pb.bm.verts.new(p2)
    cid_husk = pb._color_id(CORN_LEAF_BRIGHT[1], jitter=0.008)
    cid_gold = pb._color_id(col_gold, jitter=0.008)
    for k in range(5):
        kn = (k + 1) % 5
        for vf, cid in (
            ((r0_v[k], r0_v[kn], r1_v[kn], r1_v[k]), cid_husk),
            ((r1_v[k], r1_v[kn], vt), cid_gold),
        ):
            try:
                f = pb.bm.faces.new(vf)
                f.material_index = midx
                f[pb.color_layer] = cid
                f.normal_update()
            except ValueError:
                pass


def _add_corn_tassel_fan(pb: PartBuilder, px: float, py: float, z0: float, z1: float, base_a: float, col_hex: str) -> None:
    """3-plume golden pollen tassel (`9` tris total)."""
    midx = pb._mat_idx("Mat_Foliage_Wheat")
    cid = pb._color_id(col_hex, jitter=0.010)
    for t_i in range(3):
        ang = base_a + t_i * (math.tau / 3.0)
        ca, sa = math.cos(ang), math.sin(ang)
        nx, ny = -sa, ca
        v0 = pb.bm.verts.new(Vector((px, py, z0)))
        vl = pb.bm.verts.new(Vector((px + ca * 0.032 + nx * 0.018, py + sa * 0.032 + ny * 0.018, (z0 + z1) * 0.52)))
        vr = pb.bm.verts.new(Vector((px + ca * 0.032 - nx * 0.018, py + sa * 0.032 - ny * 0.018, (z0 + z1) * 0.52)))
        vt = pb.bm.verts.new(Vector((px + ca * 0.068, py + sa * 0.068, z1)))
        for vf in ((v0, vr, vl), (vl, vr, vt)):
            try:
                f = pb.bm.faces.new(vf)
                f.material_index = midx
                f[pb.color_layer] = cid
                f.normal_update()
            except ValueError:
                pass


def build_crop_corn(out_dir: str, stage: int) -> AssetExportRecord:
    stem = f"crop_corn_s{stage}"
    clear_scene()
    pb = PartBuilder(seed=2300 + stage)
    rng = random.Random(2300 + stage * 41)

    xs = [-0.62 + i * (1.24 / 5.0) for i in range(6)]
    ys = (-0.34, 0.0, 0.34)

    if stage == 1:
        # s1: Dense 6 x 3 = 18 lush leafy corn shoot whorls w/ 5 broad juvenile strap leaves each!
        for r_i, ry in enumerate(ys):
            for c_i, cx in enumerate(xs):
                stagger = 0.034 if r_i == 1 else -0.017
                px = max(-0.65, min(0.65, cx + stagger + rng.uniform(-0.014, 0.014)))
                py = ry + rng.uniform(-0.014, 0.014)
                h = rng.uniform(0.20, 0.24)
                pb.add_frustum((px, py, h * 0.44), 0.034, 0.022, h * 0.88, 5, "Mat_Foliage_Wheat", CORN_STALK_GREENS[0])
                base_a = rng.uniform(0.0, math.tau)
                for l_i in range(5):
                    _add_broad_arching_corn_leaf(
                        pb,
                        px,
                        py,
                        z_attach=h * (0.32 + 0.12 * (l_i % 3)),
                        ang_rad=base_a + l_i * (math.tau / 5.0),
                        reach=0.145,
                        rise=0.068,
                        droop=0.055,
                        half_w=0.038,
                        col_base=CORN_LEAF_BRIGHT[(l_i + c_i) % len(CORN_LEAF_BRIGHT)],
                        col_tip=SPROUT_GREENS[l_i % len(SPROUT_GREENS)],
                    )
    elif stage == 2:
        # s2: Dense 6 x 3 = 18 vigorous stalks w/ 7 broad overlapping emerald strap leaves filling the canopy!
        for r_i, ry in enumerate(ys):
            for c_i, cx in enumerate(xs):
                stagger = 0.038 if r_i == 1 else -0.018
                px = max(-0.60, min(0.60, cx + stagger + rng.uniform(-0.012, 0.012)))
                py = ry + rng.uniform(-0.012, 0.012)
                h = rng.uniform(0.48, 0.54)
                col_s = CORN_STALK_GREENS[(c_i + r_i) % len(CORN_STALK_GREENS)]
                pb.add_segmented_limb(
                    ((px, py, 0.0), (px + 0.01, py, h * 0.52), (px + 0.018, py, h)),
                    (0.044, 0.036, 0.022),
                    sides=4,
                    mat_name="Mat_Foliage_Wheat",
                    ring_colors=(col_s, CORN_LEAF_BRIGHT[0]),
                    cap_ends=False,
                )
                base_a = rng.uniform(0.0, math.tau)
                for l_i, zf in enumerate((0.16, 0.28, 0.40, 0.52, 0.64, 0.76, 0.88)):
                    _add_broad_arching_corn_leaf(
                        pb,
                        px + 0.01 * zf,
                        py,
                        z_attach=h * zf,
                        ang_rad=base_a + l_i * 0.94,
                        reach=0.205 if zf < 0.78 else 0.160,
                        rise=0.075,
                        droop=0.110 if zf < 0.72 else 0.068,
                        half_w=0.050,
                        col_base=CORN_STALK_GREENS[(l_i + c_i) % len(CORN_STALK_GREENS)],
                        col_tip=CORN_LEAF_BRIGHT[(l_i + r_i) % len(CORN_LEAF_BRIGHT)],
                    )
    else:
        # s3: Ultra-full 6 x 3 = 18 mature corn stalks w/ 7 broad cascading strap leaves,
        # 2 plump husked golden corn ears per stalk & 3-plume golden pollen tassels (~1,710 tris)!
        for r_i, ry in enumerate((-0.32, 0.0, 0.32)):
            for c_i, cx in enumerate(xs):
                stagger = 0.036 if r_i == 1 else -0.018
                px = max(-0.59, min(0.59, cx + stagger + rng.uniform(-0.012, 0.012)))
                py = ry + rng.uniform(-0.012, 0.012)
                h = rng.uniform(0.69, 0.74)
                col_s = CORN_STALK_GREENS[(c_i + r_i) % len(CORN_STALK_GREENS)]
                pb.add_segmented_limb(
                    ((px, py, 0.0), (px + 0.012, py, h * 0.50), (px + 0.020, py, h * 0.87)),
                    (0.048, 0.038, 0.024),
                    sides=4,
                    mat_name="Mat_Foliage_Wheat",
                    ring_colors=(col_s, CORN_LEAF_BRIGHT[0]),
                    cap_ends=False,
                )
                base_a = rng.uniform(0.0, math.tau)
                for l_i, zf in enumerate((0.15, 0.27, 0.39, 0.51, 0.63, 0.74, 0.84)):
                    _add_broad_arching_corn_leaf(
                        pb,
                        px + 0.012 * zf,
                        py,
                        z_attach=h * zf,
                        ang_rad=base_a + l_i * 0.94,
                        reach=0.215 if zf < 0.78 else 0.165,
                        rise=0.074,
                        droop=0.118 if zf < 0.72 else 0.075,
                        half_w=0.052,
                        col_base=CORN_STALK_GREENS[(l_i + r_i) % len(CORN_STALK_GREENS)],
                        col_tip=CORN_LEAF_BRIGHT[(l_i + c_i) % len(CORN_LEAF_BRIGHT)],
                    )
                _add_corn_tassel_fan(
                    pb, px + 0.020, py, h * 0.85, h, base_a, CORN_TASSEL_GOLD[(c_i + r_i) % len(CORN_TASSEL_GOLD)]
                )
                ear_a1 = -0.68 + rng.uniform(-0.32, 0.32)
                ear_a2 = ear_a1 + 2.25
                _add_husked_golden_corn_ear(
                    pb, px + 0.010, py, h * 0.40, ang_rad=ear_a1, col_gold=CORN_COB_GOLD[(c_i + r_i) % len(CORN_COB_GOLD)]
                )
                _add_husked_golden_corn_ear(
                    pb, px + 0.015, py, h * 0.59, ang_rad=ear_a2, col_gold=CORN_COB_GOLD[(c_i + r_i + 1) % len(CORN_COB_GOLD)]
                )
    return _finalize_crop_bed(out_dir, stem, pb)


# --- 3.4 POTATO (`crop_potato_s1..s3`) ---
# Co-directed upgrade:
#  - 3 continuous sculpted hilled soil ridges
#  - `s1`: Vigorous potato sprout clusters (4-5 curved green shoots unfurling broad heart-oval
#          emerald potato sprout leaves directly from the hilled dark-soil ridge!)
#  - `s2`: Branching green stems w/ layered compound oval potato leaves
#  - `s3`: Leafy flowering potato haulms + generous front-facing nests of large, blunt-rounded,
#          lumpy golden-russet potatoes (`length ~ 0.15..0.18u`) resting proudly on the soil ridges!


def _add_hilled_potato_ridges(pb: PartBuilder, *, ridge_h: float) -> None:
    """Three continuous dark-earth hilled potato ridges (`dy = -0.34, 0.0, +0.34`, `30` tris total)."""
    faces = (
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    )
    rx0, rx1 = -0.77, 0.77
    bw, tw = 0.145, 0.068
    for r_i, ry in enumerate(BED_ROW_OFFSETS_3):
        col = SOIL_FURROW_RIDGE_A if (r_i % 2 == 0) else SOIL_TILLED_A
        verts = (
            (rx0, ry - bw, 0.0),
            (rx1, ry - bw, 0.0),
            (rx1, ry + bw, 0.0),
            (rx0, ry + bw, 0.0),
            (rx0 + 0.05, ry - tw, ridge_h),
            (rx1 - 0.05, ry - tw, ridge_h),
            (rx1 - 0.05, ry + tw, ridge_h),
            (rx0 + 0.05, ry + tw, ridge_h),
        )
        pb.add_solid(verts, faces, "Mat_Prop_Crop", col, jitter=0.008)


def _add_potato_leaflet_paddle(
    pb: PartBuilder,
    bx: float,
    by: float,
    bz: float,
    *,
    ang_rad: float,
    length: float,
    half_w: float,
    pitch_up: float,
    col_hex: str,
) -> None:
    """Broad 3D V-creased heart-oval potato leaflet blade (`4` tris, crisp raised center rib!)."""
    midx = pb._mat_idx("Mat_Foliage_Wheat")
    ca, sa = math.cos(ang_rad), math.sin(ang_rad)
    nx, ny = -sa, ca
    p_base = Vector((bx, by, bz))
    p_mid_c = Vector((bx + ca * length * 0.48, by + sa * length * 0.48, bz + pitch_up * 0.75 + 0.012))
    p_mid_l = Vector((bx + ca * length * 0.45 + nx * half_w, by + sa * length * 0.45 + ny * half_w, bz + pitch_up * 0.50 - 0.008))
    p_mid_r = Vector((bx + ca * length * 0.45 - nx * half_w, by + sa * length * 0.45 - ny * half_w, bz + pitch_up * 0.50 - 0.008))
    p_tip = Vector((bx + ca * length, by + sa * length, bz + pitch_up * 0.25))

    v0 = pb.bm.verts.new(p_base)
    vc = pb.bm.verts.new(p_mid_c)
    vl = pb.bm.verts.new(p_mid_l)
    vr = pb.bm.verts.new(p_mid_r)
    vt = pb.bm.verts.new(p_tip)

    cid = pb._color_id(col_hex, jitter=0.010)
    for vf in ((v0, vc, vl), (v0, vr, vc), (vc, vt, vl), (vr, vt, vc)):
        try:
            f = pb.bm.faces.new(vf)
            f.material_index = midx
            f[pb.color_layer] = cid
            f.normal_update()
        except ValueError:
            pass


def _add_blunt_russet_potato_tuber(
    pb: PartBuilder,
    cx: float,
    cy: float,
    cz: float,
    *,
    length: float,
    yaw_deg: float,
    roll_deg: float = 8.0,
    color_idx: int = 0,
) -> None:
    """
    Blunt, plump, round-ended lumpy golden-russet potato (`30` tris w/ `72°` smooth shading):
    3-ring 5-sided asymmetric Yukon/Russet potato profile (`length ~ 0.15..0.18u`) with blunt dome
    shoulder rings at `±0.78 * hl` (zero pointy lemon tips!) and warm ochre/russet potato skin!
    """
    midx = pb._mat_idx("Mat_Prop_Crop")
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    nx, ny = -sa, ca
    tilt_z = math.sin(math.radians(roll_deg)) * length * 0.14

    hl = length * 0.5
    rw = length * 0.40
    rh = length * 0.33
    bend = length * 0.055

    ring_specs = (
        (-0.78, 0.76, 0.72, 0.45),
        (0.02, 1.05, 1.00, 1.00),
        (0.78, 0.80, 0.76, 0.42),
    )
    v_tail = pb.bm.verts.new(Vector((cx - ca * hl, cy - sa * hl, cz - tilt_z)))
    v_head = pb.bm.verts.new(Vector((cx + ca * hl, cy + sa * hl, cz + tilt_z)))
    rings: list[list] = []
    for t_pos, sw, sh, b_w in ring_specs:
        c_pt = Vector((
            cx + ca * (hl * t_pos) + nx * (bend * b_w),
            cy + sa * (hl * t_pos) + ny * (bend * b_w),
            cz + tilt_z * t_pos + rh * 0.05 * b_w,
        ))
        ring_v = []
        for k in range(5):
            ang = k * (math.tau / 5.0) + 0.28
            off_w = math.cos(ang) * rw * sw
            off_h = math.sin(ang) * rh * sh
            if off_h < 0.0:
                off_h *= 0.72
            ring_v.append(pb.bm.verts.new(c_pt + Vector((nx * off_w, ny * off_w, off_h))))
        rings.append(ring_v)

    col_main = POTATO_TUBERS[color_idx % len(POTATO_TUBERS)]
    col_eye = lerp_hex(col_main, POTATO_EYE_RUSSET, 0.22)
    cid_main = pb._color_id(col_main, jitter=0.010)
    cid_eye = pb._color_id(col_eye, jitter=0.010)

    for k in range(5):
        kn = (k + 1) % 5
        try:
            fb = pb.bm.faces.new((v_tail, rings[0][kn], rings[0][k]))
            fb.material_index = midx
            fb[pb.color_layer] = cid_eye
            fb.normal_update()
        except ValueError:
            pass
        for r_i in range(2):
            cid_use = cid_eye if (r_i == 0 and k == 1) else cid_main
            try:
                fq = pb.bm.faces.new((rings[r_i][k], rings[r_i][kn], rings[r_i + 1][kn], rings[r_i + 1][k]))
                fq.material_index = midx
                fq[pb.color_layer] = cid_use
                fq.normal_update()
            except ValueError:
                pass
        try:
            fh = pb.bm.faces.new((rings[2][k], rings[2][kn], v_head))
            fh.material_index = midx
            fh[pb.color_layer] = cid_eye
            fh.normal_update()
        except ValueError:
            pass


def build_crop_potato(out_dir: str, stage: int) -> AssetExportRecord:
    stem = f"crop_potato_s{stage}"
    clear_scene()
    pb = PartBuilder(seed=2400 + stage)
    rng = random.Random(2400 + stage * 43)

    ridge_h = 0.048 if stage == 1 else (0.056 if stage == 2 else 0.062)
    _add_hilled_potato_ridges(pb, ridge_h=ridge_h)

    if stage == 1:
        # s1: 5 x 3 = 15 vigorous green potato sprouts bursting through the 3 hilled soil ridges
        # (4 curving green sprout shoots unfurling broad cupped emerald potato leaves + bright center bud!)
        xs = (-0.60, -0.30, 0.0, 0.30, 0.60)
        for r_i, ry in enumerate(BED_ROW_OFFSETS_3):
            for c_i, cx in enumerate(xs):
                px = cx + rng.uniform(-0.016, 0.016)
                py = ry + rng.uniform(-0.014, 0.014)
                base_a = rng.uniform(0.0, math.tau)
                for s_i in range(4):
                    sa_ang = base_a + s_i * (math.tau / 4.0) + rng.uniform(-0.18, 0.18)
                    sx_t = px + math.cos(sa_ang) * 0.036
                    sy_t = py + math.sin(sa_ang) * 0.032
                    sh = rng.uniform(0.085, 0.120)
                    pb.add_segmented_limb(
                        ((px, py, ridge_h * 0.72), (sx_t, sy_t, ridge_h + sh)),
                        (0.020, 0.014),
                        sides=3,
                        mat_name="Mat_Foliage_Wheat",
                        ring_colors=(POTATO_STEM_GREEN[s_i % 2],),
                        cap_ends=False,
                    )
                    _add_potato_leaflet_paddle(
                        pb,
                        sx_t * 0.4 + px * 0.6,
                        sy_t * 0.4 + py * 0.6,
                        ridge_h + sh * 0.72,
                        ang_rad=sa_ang,
                        length=0.105,
                        half_w=0.052,
                        pitch_up=0.034,
                        col_hex=POTATO_LEAF_GREENS[(c_i + r_i + s_i) % len(POTATO_LEAF_GREENS)],
                    )
                # Fresh bright chartreuse-green emerging inner shoot leaves at center
                for b_i in range(2):
                    ba = base_a + 0.5 + b_i * math.pi
                    _add_potato_leaflet_paddle(
                        pb,
                        px,
                        py,
                        ridge_h + 0.095,
                        ang_rad=ba,
                        length=0.068,
                        half_w=0.034,
                        pitch_up=0.042,
                        col_hex=SPROUT_GREENS[(c_i + b_i) % len(SPROUT_GREENS)],
                    )
    elif stage == 2:
        # s2: 5 x 3 = 15 branching leafy compound-leaf potato plants (layered broad emerald leaflets!)
        xs = (-0.60, -0.30, 0.0, 0.30, 0.60)
        for r_i, ry in enumerate(BED_ROW_OFFSETS_3):
            for c_i, cx in enumerate(xs):
                px = cx + rng.uniform(-0.016, 0.016)
                py = ry + rng.uniform(-0.014, 0.014)
                base_a = rng.uniform(0.0, math.tau)
                for s_i in range(4):
                    ang = base_a + s_i * (math.tau / 4.0)
                    tx = px + math.cos(ang) * 0.055
                    ty = py + math.sin(ang) * 0.050
                    sh = rng.uniform(0.18, 0.23)
                    pb.add_segmented_limb(
                        ((px, py, ridge_h * 0.75), (tx, ty, ridge_h + sh)),
                        (0.024, 0.015),
                        sides=3,
                        mat_name="Mat_Foliage_Wheat",
                        ring_colors=(POTATO_STEM_GREEN[s_i % 2],),
                        cap_ends=False,
                    )
                    for z_frac, l_len, hw, d_ang in (
                        (0.48, 0.115, 0.054, -0.62),
                        (0.56, 0.115, 0.054, 0.62),
                        (0.95, 0.120, 0.056, 0.0),
                    ):
                        _add_potato_leaflet_paddle(
                            pb,
                            px + (tx - px) * z_frac,
                            py + (ty - py) * z_frac,
                            ridge_h + sh * z_frac,
                            ang_rad=ang + d_ang,
                            length=l_len,
                            half_w=hw,
                            pitch_up=0.026,
                            col_hex=POTATO_LEAF_GREENS[(c_i + r_i + s_i + int(z_frac * 4)) % len(POTATO_LEAF_GREENS)],
                        )
    else:
        # s3: 4 x 3 = 12 mature flowering compound-leaf potato haulms + generous exposed clusters
        # of 3 large, blunt-rounded golden-russet potatoes (`0.145..0.180u`) resting on the soil ridges!
        xs = (-0.56, -0.19, 0.19, 0.56)
        for r_i, ry in enumerate(BED_ROW_OFFSETS_3):
            for c_i, cx in enumerate(xs):
                px = cx + rng.uniform(-0.015, 0.015)
                py = ry + rng.uniform(-0.012, 0.012)
                base_a = rng.uniform(0.0, math.tau)
                for s_i in range(3):
                    ang = base_a + s_i * (math.tau / 3.0)
                    tx = px + math.cos(ang) * 0.058
                    ty = py + 0.022 + math.sin(ang) * 0.050
                    sh = rng.uniform(0.21, 0.26)
                    pb.add_segmented_limb(
                        ((px, py + 0.015, ridge_h * 0.78), (tx, ty, ridge_h + sh)),
                        (0.025, 0.015),
                        sides=3,
                        mat_name="Mat_Foliage_Wheat",
                        ring_colors=(POTATO_STEM_GREEN[s_i % 2],),
                        cap_ends=False,
                    )
                    for z_frac, l_len, hw, d_ang in (
                        (0.52, 0.120, 0.056, -0.68),
                        (0.58, 0.120, 0.056, 0.68),
                        (0.96, 0.124, 0.058, 0.0),
                    ):
                        _add_potato_leaflet_paddle(
                            pb,
                            px + (tx - px) * z_frac,
                            py + 0.015 + (ty - py - 0.015) * z_frac,
                            ridge_h + sh * z_frac,
                            ang_rad=ang + d_ang,
                            length=l_len,
                            half_w=hw,
                            pitch_up=0.025,
                            col_hex=POTATO_LEAF_GREENS[(c_i + r_i + s_i + int(z_frac * 5)) % len(POTATO_LEAF_GREENS)],
                        )

                f_col = POTATO_FLOWERS[(c_i + r_i) % len(POTATO_FLOWERS)]
                fx, fy, fz = px + rng.uniform(-0.02, 0.02), py + 0.015, ridge_h + 0.255
                pb.add_frustum((fx, fy, fz), 0.052, 0.044, 0.016, 5, "Mat_Foliage_Wheat", f_col)
                pb.add_box((fx, fy, fz + 0.014), (0.022, 0.022, 0.016), "Mat_Foliage_Wheat", FLOWER_GOLD_CENTER)

                # Cluster of 3 chunky, blunt-rounded Russet & Yukon-Gold potatoes resting clearly on the dark soil!
                tuber_specs = (
                    (-0.064, -0.098, ridge_h * 0.80, 0.176, 16.0 + rng.uniform(-10.0, 10.0), 6.0, 0),
                    (0.078, -0.084, ridge_h * 0.78, 0.158, -28.0 + rng.uniform(-10.0, 10.0), -5.0, 2),
                    (0.010, -0.042, ridge_h * 1.12, 0.142, 48.0 + rng.uniform(-12.0, 12.0), 9.0, 1),
                )
                for ox_t, oy_t, z_t, t_len, t_yaw, t_roll, t_ci in tuber_specs:
                    _add_blunt_russet_potato_tuber(
                        pb,
                        px + ox_t,
                        py + oy_t,
                        z_t,
                        length=t_len,
                        yaw_deg=t_yaw,
                        roll_deg=t_roll,
                        color_idx=c_i + r_i + t_ci,
                    )
    return _finalize_crop_bed(out_dir, stem, pb)


# --- 3.5 CABBAGE (`crop_cabbage_s1..s3`) ---


def build_crop_cabbage(out_dir: str, stage: int) -> AssetExportRecord:
    stem = f"crop_cabbage_s{stage}"
    clear_scene()
    pb = PartBuilder(seed=2500 + stage)
    rng = random.Random(2500 + stage * 47)

    xs = (-0.57, -0.19, 0.19, 0.57)
    for r_i, ry in enumerate(BED_ROW_OFFSETS_3):
        for c_i, cx in enumerate(xs):
            px = cx + rng.uniform(-0.015, 0.015)
            py = ry + rng.uniform(-0.015, 0.015)
            yaw0 = rng.uniform(0.0, 90.0)

            if stage == 1:
                for l_i in range(4):
                    ang = math.radians(yaw0 + l_i * 90.0)
                    lx = px + math.cos(ang) * 0.052
                    ly = py + math.sin(ang) * 0.052
                    pb.add_smooth_ellipsoid(
                        (lx, ly, 0.034),
                        (0.055, 0.040, 0.022),
                        "Mat_Prop_Crop",
                        CABBAGE_OUTER[(l_i + c_i) % len(CABBAGE_OUTER)],
                        u_segs=5,
                        v_segs=2,
                        rot_deg=(0.0, -16.0, math.degrees(ang)),
                    )
                pb.add_smooth_ellipsoid((px, py, 0.044), (0.036, 0.036, 0.032), "Mat_Prop_Crop", CABBAGE_HEART[0], u_segs=5, v_segs=3)
            elif stage == 2:
                for l_i in range(4):
                    ang = math.radians(yaw0 + l_i * 90.0)
                    lx = px + math.cos(ang) * 0.082
                    ly = py + math.sin(ang) * 0.082
                    pb.add_smooth_ellipsoid(
                        (lx, ly, 0.062),
                        (0.085, 0.064, 0.032),
                        "Mat_Prop_Crop",
                        CABBAGE_OUTER[(l_i + r_i) % len(CABBAGE_OUTER)],
                        u_segs=5,
                        v_segs=2,
                        rot_deg=(0.0, -24.0, math.degrees(ang)),
                    )
                pb.add_smooth_ellipsoid((px, py, 0.082), (0.070, 0.070, 0.066), "Mat_Prop_Crop", CABBAGE_HEART[2], u_segs=6, v_segs=3)
            else:
                for l_i in range(5):
                    ang = math.radians(yaw0 + l_i * 72.0)
                    lx = px + math.cos(ang) * 0.104
                    ly = py + math.sin(ang) * 0.104
                    pb.add_smooth_ellipsoid(
                        (lx, ly, 0.068),
                        (0.100, 0.080, 0.036),
                        "Mat_Prop_Crop",
                        CABBAGE_OUTER[(l_i + c_i + r_i) % len(CABBAGE_OUTER)],
                        u_segs=5,
                        v_segs=2,
                        rot_deg=(0.0, -22.0, math.degrees(ang)),
                    )
                pb.add_smooth_ellipsoid(
                    (px, py, 0.118),
                    (0.110, 0.110, 0.104),
                    "Mat_Prop_Crop",
                    CABBAGE_HEART[(c_i + r_i) % len(CABBAGE_HEART)],
                    u_segs=6,
                    v_segs=4,
                    flatten_bottom=0.35,
                )
                pb.add_smooth_ellipsoid(
                    (px + 0.012, py - 0.010, 0.172),
                    (0.074, 0.068, 0.048),
                    "Mat_Prop_Crop",
                    CABBAGE_HEART[1],
                    u_segs=5,
                    v_segs=3,
                    rot_deg=(8.0, -6.0, yaw0),
                )
    return _finalize_crop_bed(out_dir, stem, pb)


# --- 3.6 PUMPKIN (`crop_pumpkin_s1..s3`) ---
# Co-directed upgrade:
#  - `s1` & `s2` kept 100% intact (approved by user!)
#  - `s3` rebuilt with smooth, round 16-segment lathed pumpkins (`8` gentle shallow ribs instead
#    of spiky 6-petal stars!) and natural harvest size variety (2 large hero prize pumpkins +
#    medium & cute companion pumpkins) nestled in lush `s2`-style trailing vines & broad leaves!


def _add_round_storybook_pumpkin(
    pb: PartBuilder,
    cx: float,
    cy: float,
    *,
    radius: float,
    height: float,
    yaw_deg: float,
    tilt_deg: float = 4.0,
    color_idx: int = 0,
) -> None:
    """
    Smooth, plump, genuinely round lathed storybook pumpkin (`16` radial segments x `6` vertical rings
    = `192` tris, zero internal self-intersections!):
      - `r(theta) = radius * (0.955 + 0.045 * cos(8 * theta))` -> 8 gentle, soft vertical pumpkin grooves
        around a plump round sphere-oblate body (`height ~ 1.30 * radius`), dimpled stem basin on top,
        and a chunky curling woody green pumpkin stem!
    """
    midx = pb._mat_idx("Mat_Prop_Crop")
    yaw_rad = math.radians(yaw_deg)
    tilt_rad = math.radians(tilt_deg)
    ct, st = math.cos(tilt_rad), math.sin(tilt_rad)
    cy_w, sy_w = math.cos(yaw_rad), math.sin(yaw_rad)

    def xform(lx: float, ly: float, lz: float) -> Vector:
        # Apply gentle pumpkin tilt about local Y then rotate by yaw_deg
        tx = lx * ct + lz * st
        tz = max(0.0, -lx * st + lz * ct)
        wx = cx + tx * cy_w - ly * sy_w
        wy = cy + tx * sy_w + ly * cy_w
        return Vector((wx, wy, tz))

    n_seg = 16  # 2 segments per rib (crest -> valley -> crest) across 8 gentle ribs!
    # Vertical rings `(r_frac_of_radius, z_frac_of_height, rib_depth_scale)`
    profile = (
        (0.46, 0.02, 0.35),
        (0.86, 0.19, 0.85),
        (1.00, 0.48, 1.00),
        (0.92, 0.77, 0.90),
        (0.62, 0.96, 0.65),
        (0.24, 0.93, 0.30),  # cozy dimpled crown hollow around stem base!
    )

    v_bot = pb.bm.verts.new(xform(0.0, 0.0, 0.0))
    v_top = pb.bm.verts.new(xform(0.0, 0.0, height * 0.89))
    rings: list[list] = []
    for r_frac, z_frac, rib_s in profile:
        rv = []
        for k in range(n_seg):
            th = k * (math.tau / n_seg)
            # 8 soft shallow ribs (even k = rib crest, odd k = shallow valley)
            rib_mod = 1.0 - (0.075 * rib_s if (k % 2 == 1) else 0.0)
            rr = radius * r_frac * rib_mod
            rv.append(pb.bm.verts.new(xform(math.cos(th) * rr, math.sin(th) * rr, height * z_frac)))
        rings.append(rv)

    col_crest = PUMPKIN_ORANGE[color_idx % len(PUMPKIN_ORANGE)]
    col_valley = PUMPKIN_VALLEY[color_idx % len(PUMPKIN_VALLEY)]

    for k in range(n_seg):
        kn = (k + 1) % n_seg
        # Subtle warm orange shading accent along rib valleys for rich painterly volume
        cid_seg = pb._color_id(lerp_hex(col_crest, col_valley, 0.35 if (k % 2 == 1) else 0.08), jitter=0.008)
        try:
            fb = pb.bm.faces.new((v_bot, rings[0][kn], rings[0][k]))
            fb.material_index = midx
            fb[pb.color_layer] = cid_seg
            fb.normal_update()
        except ValueError:
            pass
        for r_i in range(len(rings) - 1):
            try:
                fq = pb.bm.faces.new((rings[r_i][k], rings[r_i][kn], rings[r_i + 1][kn], rings[r_i + 1][k]))
                fq.material_index = midx
                fq[pb.color_layer] = cid_seg
                fq.normal_update()
            except ValueError:
                pass
        try:
            ft = pb.bm.faces.new((rings[-1][k], rings[-1][kn], v_top))
            ft.material_index = midx
            ft[pb.color_layer] = cid_seg
            ft.normal_update()
        except ValueError:
            pass

    # Chunky curved woody green pumpkin peduncle stem curling from the dimpled crown
    s_scale = radius / 0.22
    p_s0 = xform(0.0, 0.0, height * 0.88)
    p_s1 = xform(0.025 * s_scale, 0.0, height + 0.048 * s_scale)
    p_s2 = xform(0.072 * s_scale, 0.018 * s_scale, height + 0.076 * s_scale)
    pb.add_segmented_limb(
        ((p_s0.x, p_s0.y, p_s0.z), (p_s1.x, p_s1.y, p_s1.z), (p_s2.x, p_s2.y, p_s2.z)),
        (0.038 * s_scale, 0.026 * s_scale, 0.016 * s_scale),
        sides=5,
        mat_name="Mat_Prop_Crop",
        ring_colors=(PUMPKIN_STEM, "#65863B"),
        cap_ends=True,
    )


def build_crop_pumpkin(out_dir: str, stage: int) -> AssetExportRecord:
    stem = f"crop_pumpkin_s{stage}"
    clear_scene()
    pb = PartBuilder(seed=2600 + stage)
    rng = random.Random(2600 + stage * 53)

    hill_spots = (
        (-0.52, 0.26),
        (0.02, 0.28),
        (0.54, 0.24),
        (-0.48, -0.26),
        (0.06, -0.28),
        (0.52, -0.24),
    )

    if stage == 1:
        # s1: 6 hill pockets w/ broad twin cotyledon leaves & short curling vine shoots (approved as-is!)
        for idx, (hx, hy) in enumerate(hill_spots):
            pb.add_smooth_ellipsoid((hx, hy, 0.022), (0.11, 0.10, 0.034), "Mat_Prop_Crop", SOIL_FURROW_RIDGE_A, u_segs=6, v_segs=3, flatten_bottom=0.55)
            ang0 = rng.uniform(0.0, math.tau)
            for sgn in (-1.0, 1.0):
                ang = ang0 + (0.0 if sgn > 0 else math.pi)
                lx = hx + math.cos(ang) * 0.058
                ly = hy + math.sin(ang) * 0.058
                pb.add_smooth_ellipsoid(
                    (lx, ly, 0.088),
                    (0.068, 0.054, 0.022),
                    "Mat_Foliage_Wheat",
                    SPROUT_GREENS[(idx + int(sgn > 0)) % len(SPROUT_GREENS)],
                    u_segs=6,
                    v_segs=3,
                    rot_deg=(0.0, -14.0, math.degrees(ang)),
                )
            pb.add_segmented_limb(
                ((hx, hy, 0.02), (hx + math.cos(ang0 + 1.2) * 0.08, hy + math.sin(ang0 + 1.2) * 0.08, 0.05)),
                (0.018, 0.010),
                sides=4,
                mat_name="Mat_Foliage_Wheat",
                ring_colors=(PUMPKIN_VINE[1],),
            )
    elif stage == 2:
        # s2: Trailing emerald vines + broad umbrella pumpkin leaves + bright yellow squash blossoms (approved as-is!)
        for vy in (-0.26, 0.26):
            pb.add_segmented_limb(
                ((-0.68, vy - 0.04, 0.022), (-0.22, vy + 0.06, 0.026), (0.24, vy - 0.05, 0.026), (0.68, vy + 0.03, 0.020)),
                (0.024, 0.022, 0.020, 0.014),
                sides=4,
                mat_name="Mat_Prop_Crop",
                ring_colors=(PUMPKIN_VINE[0], PUMPKIN_VINE[1], PUMPKIN_VINE[1]),
            )
        for idx, (hx, hy) in enumerate(hill_spots):
            for l_i in range(3):
                ang = rng.uniform(0.0, math.tau)
                lx = hx + math.cos(ang) * 0.085
                ly = hy + math.sin(ang) * 0.075
                hz = rng.uniform(0.11, 0.17)
                pb.add_beam_between((hx, hy, 0.02), (lx, ly, hz), 0.020, 0.020, "Mat_Foliage_Wheat", PUMPKIN_VINE[0], bevel=0.0)
                pb.add_smooth_ellipsoid(
                    (lx, ly, hz + 0.010),
                    (0.105, 0.092, 0.026),
                    "Mat_Foliage_Wheat",
                    PUMPKIN_VINE[(idx + l_i) % len(PUMPKIN_VINE)],
                    u_segs=7,
                    v_segs=3,
                    rot_deg=(rng.uniform(-12.0, 12.0), rng.uniform(-12.0, 12.0), math.degrees(ang)),
                )
            if idx % 2 == 0:
                bx, by = hx + 0.04, hy - 0.05
                pb.add_frustum((bx, by, 0.13), 0.018, 0.052, 0.075, 5, "Mat_Foliage_Wheat", SQUASH_BLOSSOM, rot_deg=(12.0, -10.0, 0.0))
    else:
        # s3: Lush `s2`-style winding emerald vines & umbrella leaves cradling 6 round, plump pumpkins
        # with rich natural size variety (2 large hero prize pumpkins + 2 medium + 2 smaller companions)!
        for vy, sgn in ((-0.23, 1.0), (0.23, -1.0)):
            pb.add_segmented_limb(
                (
                    (-0.70, vy + 0.04 * sgn, 0.022),
                    (-0.24, vy - 0.07 * sgn, 0.028),
                    (0.22, vy + 0.06 * sgn, 0.026),
                    (0.70, vy - 0.03 * sgn, 0.020),
                ),
                (0.026, 0.024, 0.022, 0.016),
                sides=4,
                mat_name="Mat_Prop_Crop",
                ring_colors=(PUMPKIN_VINE[0], PUMPKIN_VINE[1], PUMPKIN_VINE[0]),
            )
        # Cross-connecting vine runner
        pb.add_segmented_limb(
            ((-0.26, -0.20, 0.024), (-0.02, 0.02, 0.026), (0.24, 0.22, 0.024)),
            (0.022, 0.020, 0.018),
            sides=4,
            mat_name="Mat_Prop_Crop",
            ring_colors=(PUMPKIN_VINE[1], PUMPKIN_VINE[0]),
        )

        # `(px, py, radius, height, yaw_deg, tilt_deg, color_idx)` — strictly inside `±0.825 x ±0.550`!
        pumpkin_specs = (
            (-0.33, 0.19, 0.275, 0.365, 22.0, 4.5, 0),   # Large Hero Prize Pumpkin #1 (`0.55u` diameter!)
            (0.31, -0.17, 0.260, 0.345, -28.0, 5.0, 1),  # Large Hero Prize Pumpkin #2 (`0.52u` diameter!)
            (0.53, 0.26, 0.205, 0.275, 42.0, 3.5, 3),    # Plump Medium Pumpkin #3
            (-0.55, -0.25, 0.195, 0.262, -16.0, 4.0, 1), # Plump Medium Pumpkin #4
            (-0.10, -0.30, 0.152, 0.210, 58.0, 3.0, 0),  # Round Smaller Companion Pumpkin #5
            (0.12, 0.31, 0.146, 0.202, -46.0, 3.5, 2),   # Round Smaller Companion Pumpkin #6
        )
        for px, py, prad, ph, pyaw, ptilt, cidx in pumpkin_specs:
            _add_round_storybook_pumpkin(
                pb, px, py, radius=prad, height=ph, yaw_deg=pyaw, tilt_deg=ptilt, color_idx=cidx
            )

        # Broad `s2`-style umbrella vine leaves framing the pumpkin patch naturally without burying the big pumpkins
        leaf_spots = (
            (-0.68, 0.05, 0.14, 15.0),
            (-0.65, 0.36, 0.13, 52.0),
            (-0.06, 0.03, 0.15, -25.0),
            (0.02, -0.06, 0.13, 110.0),
            (0.66, -0.04, 0.14, -18.0),
            (0.62, -0.34, 0.12, -62.0),
            (-0.30, -0.38, 0.12, -115.0),
            (0.32, 0.38, 0.13, 74.0),
            (-0.14, 0.39, 0.12, 95.0),
            (0.10, -0.39, 0.11, -85.0),
        )
        for idx, (lx, ly, lz, lyaw) in enumerate(leaf_spots):
            pb.add_beam_between(
                (lx * 0.90, ly * 0.85, 0.02),
                (lx, ly, lz),
                0.018,
                0.018,
                "Mat_Foliage_Wheat",
                PUMPKIN_VINE[0],
                bevel=0.0,
            )
            pb.add_smooth_ellipsoid(
                (lx, ly, lz + 0.010),
                (0.112, 0.096, 0.026),
                "Mat_Foliage_Wheat",
                PUMPKIN_VINE[idx % len(PUMPKIN_VINE)],
                u_segs=7,
                v_segs=3,
                rot_deg=(rng.uniform(-10.0, 10.0), -12.0, lyaw),
            )
    return _finalize_crop_bed(out_dir, stem, pb)


# ===========================================================================
# 4. Batch 1 Builder, Strict Verification & Incremental Manifest Sync
# ===========================================================================


def build_v1_farms_and_crops(out_dir: str, *, include_scaffolds: bool = True) -> list[AssetExportRecord]:
    records: list[AssetExportRecord] = [
        build_farm_plot_lv1(out_dir),
        build_farm_plot_lv2(out_dir),
        build_farm_plot_lv3(out_dir),
        build_farm_plot_lv4(out_dir),
        build_farm_plot_lv5(out_dir),
        build_farm_plot_lv6(out_dir),
        build_farm_plot_lv7(out_dir),
        build_farm_plot_lv8(out_dir),
        build_farm_plot_lv9(out_dir),
        build_farm_plot_lv10(out_dir),
        # Keep `farm_plot_t1..t5` synced in parallel so active TS bindings stay error-free
        build_farm_plot_t1(out_dir),
        build_farm_plot_t2(out_dir),
        build_farm_plot_t3(out_dir),
        build_farm_plot_t4(out_dir),
        build_farm_plot_t5(out_dir),
    ]
    if include_scaffolds:
        records.append(build_scaffold_6x6(out_dir))
        records.append(build_scaffold_7x7(out_dir))
    for builder_fn in (
        build_crop_wheat,
        build_crop_carrot,
        build_crop_corn,
        build_crop_potato,
        build_crop_cabbage,
        build_crop_pumpkin,
    ):
        for stage in (1, 2, 3):
            records.append(builder_fn(out_dir, stage))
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


def verify_batch1_records(out_dir: str, records: Sequence[AssetExportRecord]) -> None:
    expected_beds = {
        "farm_plot_lv1": (1, [4, 4]),
        "farm_plot_lv2": (2, [4, 4]),
        "farm_plot_lv3": (2, [5, 5]),
        "farm_plot_lv4": (3, [5, 5]),
        "farm_plot_lv5": (4, [5, 5]),
        "farm_plot_lv6": (5, [6, 6]),
        "farm_plot_lv7": (6, [6, 6]),
        "farm_plot_lv8": (7, [7, 7]),
        "farm_plot_lv9": (8, [7, 7]),
        "farm_plot_lv10": (8, [7, 7]),
        "farm_plot_t1": (1, [4, 4]),
        "farm_plot_t2": (2, [4, 4]),
        "farm_plot_t3": (4, [5, 5]),
        "farm_plot_t4": (6, [6, 6]),
        "farm_plot_t5": (6, [6, 6]),
    }
    allowed_prefixes = VALID_MAT_PREFIXES + tuple(EMISSIVE_MAT_COLORS.keys())

    for rec in records:
        glb_path = os.path.join(out_dir, rec.file)
        assert os.path.isfile(glb_path) and os.path.getsize(glb_path) > 256, f"{rec.stem}: Missing GLB"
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

        nodes_list = gltf.get("nodes", [])
        node_map = {n.get("name"): n for n in nodes_list}
        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]
        assert -0.02 <= bmin[1] <= 0.03, f"{rec.stem}: Ungrounded min_y={bmin[1]}"

        if rec.stem in expected_beds:
            n_beds, exp_fp = expected_beds[rec.stem]
            assert rec.footprint == exp_fp, f"{rec.stem}: Expected footprint {exp_fp}, got {rec.footprint}"
            half_x = exp_fp[0] * 0.5 + 0.04
            half_z = exp_fp[1] * 0.5 + 0.04
            assert (
                bmin[0] >= -half_x and bmax[0] <= half_x and bmin[2] >= -half_z and bmax[2] <= half_z
            ), f"{rec.stem}: Exceeds {exp_fp} bounds! bbox={rec.bbox_three_yup}"
            assert "Emissive_Window" not in mats and "Mat_Arch_Roof" not in mats, (
                f"{rec.stem}: Open-air farm plot must NOT have roofed buildings or house windows!"
            )
            assert "light_lantern_01" in node_map and "Emissive_Lantern" in mats, (
                f"{rec.stem}: Missing light_lantern_01 or Emissive_Lantern"
            )
            for k in range(1, 5):
                assert f"Stock_Primary_{k}" in node_map, f"{rec.stem}: Missing Stock_Primary_{k}"
                assert "rotation" not in node_map[f"Stock_Primary_{k}"], f"{rec.stem}: Stock_Primary_{k} rotated!"
            for b_i in range(1, n_beds + 1):
                bs_name = f"BedSlot_{b_i}"
                assert bs_name in node_map, f"{rec.stem}: Missing {bs_name}"
                assert "rotation" not in node_map[bs_name], f"{rec.stem}: {bs_name} has non-zero rotation!"
            assert f"BedSlot_{n_beds + 1}" not in node_map, f"{rec.stem}: Unexpected extra BedSlot!"
        elif rec.category == "crop":
            assert (
                bmin[0] >= -CROP_MAX_HALF_X - 0.005
                and bmax[0] <= CROP_MAX_HALF_X + 0.005
                and bmin[2] >= -CROP_MAX_HALF_Y - 0.005
                and bmax[2] <= CROP_MAX_HALF_Y + 0.005
            ), f"{rec.stem}: Exceeds 1.65u x 1.10u standardized bed bounds! bbox={rec.bbox_three_yup}"
            assert rec.triangles <= 2200, f"{rec.stem}: Crop tri count {rec.triangles} exceeds 2,200 budget!"

    rec_by_stem = {r.stem: r for r in records}
    if all(f"farm_plot_t{t}" in rec_by_stem for t in range(1, 6)):
        t_heights = [rec_by_stem[f"farm_plot_t{t}"].bbox_three_yup["max"][1] for t in range(1, 6)]
        for i in range(4):
            assert t_heights[i] < t_heights[i + 1], (
                f"farm_plot_t1..t5 max_y must be strictly monotonic! got {t_heights}"
            )


def merge_records_into_manifest(out_dir: str, records: Sequence[AssetExportRecord]) -> str:
    """Process-safe atomic upsert via `kit.upsert_records_into_manifest`."""
    manifest_path, _ = upsert_records_into_manifest(out_dir, records)
    return manifest_path


def main() -> None:
    out_dir = OUT_MODELS_DIR
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1 :]
        if "--out" in extra:
            idx = extra.index("--out")
            if idx + 1 < len(extra):
                out_dir = extra[idx + 1]

    os.makedirs(out_dir, exist_ok=True)
    t0 = time.time()
    records = build_v1_farms_and_crops(out_dir, include_scaffolds=True)
    verify_batch1_records(out_dir, records)
    if os.path.abspath(out_dir) == os.path.abspath(OUT_MODELS_DIR):
        manifest_path, total_count = upsert_records_into_manifest(out_dir, records)
        manifest_info = f"{manifest_path} (count={total_count})"
    else:
        manifest_info = "(skipped manifest merge for custom --out)"

    elapsed = time.time() - t0
    print(f"\n[Batch 1 Farms & Crops] Exported & verified {len(records)} GLBs in {elapsed:.2f}s -> {manifest_info}")
    print("-" * 98)
    print(f"{'Asset':<26} {'Cat':<10} {'FP':<8} {'Tris':>6} {'Size (X, Y, Z in Three.js)':<26} {'MinY'}")
    print("-" * 98)
    for r in records:
        sz = r.bbox_three_yup["size"]
        bmin = r.bbox_three_yup["min"]
        fp_str = f"{r.footprint[0]}x{r.footprint[1]}" if r.footprint else "-"
        sz_str = f"{sz[0]:.2f} x {sz[1]:.2f} x {sz[2]:.2f}"
        print(f"{r.file:<26} {r.category:<10} {fp_str:<8} {r.triangles:>6} {sz_str:<26} {bmin[1]:+.4f}")
    print("-" * 98)


if __name__ == "__main__":
    main()
