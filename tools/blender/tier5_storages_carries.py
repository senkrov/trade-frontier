"""
Trade Frontier — 5-Tier 100% Open-Air Storage Stockpiles & Yards
(`wood_storage_t1..t5`, `stone_storage_t1..t5`, `wheat_storage_t1..t5`) & All 7
Canonical Hauler Carry Props (`carry_*`)
(`tools/blender/tier5_storages_carries.py`)

Exports 22 standalone `.glb` models via `build_tier5_storages_carries(out_dir)`:
- `wood_storage_t1..t5`  (3x3, ±1.46u, 100% open-air): Bare-Dirt Logs -> Squared Timber Border -> Canonical Fenced Open Racks -> Stone-Curbed Iron-Strapped Cradles -> Flagstone Master Lumberyard
- `stone_storage_t1..t5` (3x3, ±1.46u, 100% open-air): Pebble-Border Split Stone -> Slate Curb Stones -> Canonical Fenced Box-Cribs -> Mossy Dwarf-Wall & Iron Pallet Cribs -> Flagstone Master Stone Yard
- `wheat_storage_t1..t5` (3x3, ±1.46u, 100% open-air): Bare-Dirt Hay Stacks -> Slatted Duckboards -> Canonical Fenced Cedar Deck -> Elevated Riverstone-Pier Dry Platform -> Pastoral Twin-Platform Grain & Wool Yard
- 7 compact villager-hand Hauler carry props (`category="carry"`):
  `carry_wood`, `carry_stone`, `carry_wheat`, `carry_milled_lumber`,
  `carry_cut_stone`, `carry_wool`, `carry_food`.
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

from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from bare_sand_kit import (
    DIRT_CENTER_A,
    clamp_pb_footprint,
    lerp_hex,
)
from buildings import (
    CEDAR_PLANK,
    DARK_OAK,
    GOLD_BRASS,
    HONEY_OAK,
    IRON_DARK,
    IVORY_PLASTER,
    LIMESTONE_PALETTE,
    RIVERSTONE_PALETTE,
    SANDSTONE_WARM,
    TERRACOTTA_ROOF,
    WARM_OAK,
)
from wood_fence_kit import (
    FENCE_CUT_HEX,
    FENCE_POST_HEIGHT,
    FENCE_POST_HEX,
    FENCE_POST_RADIUS_BOT,
    FENCE_POST_RADIUS_TOP,
    FENCE_RAIL_HIGH_HEX,
    FENCE_RAIL_HIGH_R,
    FENCE_RAIL_HIGH_Z,
    FENCE_RAIL_LOW_HEX,
    FENCE_RAIL_LOW_R,
    FENCE_RAIL_LOW_Z,
    FENCE_ROPE_ALT_HEX,
    FENCE_ROPE_HEX,
)
from canonical_goods import (
    CUT_STONE_TONES,
    HAY_BALE_TONES,
    HAY_TWINE_TIMBER,
    LUMBER_PLANKS,
    RAW_BOULDER_TONES,
    STRAP_DARK,
    WOOD_BARK_TONES,
    WOOD_CUT_END,
    add_baked_loaves_tray,
    add_cut_stone_ashlar,
    add_milled_lumber_bundle,
    add_universal_cut_stone_block,
    add_universal_lumber_bundle,
    add_universal_raw_boulder,
    add_universal_raw_boulder_cluster,
    add_universal_wheat_bale,
    add_universal_wood_log,
    add_universal_wool_bundle,
    add_wood_billet,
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
)
from rim_base_plots import _fbm

LOG_BARK = "#6D4427"
LOG_CUT_END = "#E4C48F"
SAWDUST_PALE = "#CCB37F"
DIRT_EDGE_WARM = "#8F744A"
DIRT_MID_EARTH = "#A7895A"
DIRT_SUN_CENTER = "#B89A67"

# Unified Wave 2 Open-Air Stockpile Material Grammar (matching locked wood_fence, stone_wall, path_stone & street_lamp)
SLATE_STONE_PALETTE = ("#A79F90", "#958E81", "#85888A", "#B6AE9E", "#7B7F82")
WARM_FLAGSTONE_PALETTE = ("#B4A894", "#A09583", "#C2B6A2", "#91887A", "#ACA18F")
PALE_ASHLAR_TONES = ("#DCD5C7", "#CFC8B9", "#E5DFD2", "#C5BEB0")
FIELDSTONE_RIVER_TONES = ("#8E8B82", "#7C7E7B", "#9D988D", "#6F7370")
DRESSED_STONE_CAP = "#C4BCAC"
DRESSED_STONE_LIGHT = "#CEC6B6"
MOSS_TUFT_GREEN = "#5A8A3E"
MILLED_CEDAR_LIGHT = "#C68F56"
MILLED_CEDAR_MID = "#B37D47"
MILLED_CEDAR_DARK = "#9A6738"
HEWN_DARK_TIMBER = "#523523"
WROUGHT_IRON_HEX = "#32373C"


# ===========================================================================
# Shared Cohesive 100% Open-Air Yard & Stockpile Helpers (Zero Roofs/Clutter)
# ===========================================================================


def _add_open_ended_pole(
    pb: PartBuilder,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    mat_name: str,
    body_hex: str,
    cap_hex: str = FENCE_CUT_HEX,
    *,
    sides: int = 8,
    cap_start: bool = False,
    cap_end: bool = True,
) -> None:
    """1:1 manifold cylindrical/tapered timber pole skipping buried underground or interior end-cap discs."""
    v0, v1 = Vector(p0), Vector(p1)
    delta = v1 - v0
    if delta.length < 1e-4:
        return
    z_ax = delta.normalized()
    ref = Vector((0.0, 1.0, 0.0)) if abs(z_ax.y) < 0.9 else Vector((1.0, 0.0, 0.0))
    x_ax = ref.cross(z_ax).normalized()
    y_ax = z_ax.cross(x_ax).normalized()
    midx = pb._mat_idx(mat_name)
    cid_body = pb._color_id(body_hex, jitter=0.012)
    cid_cap = pb._color_id(cap_hex, jitter=0.006)

    ring0, ring1 = [], []
    for i in range(sides):
        ang = (math.tau * i) / sides
        ca, sa = math.cos(ang), math.sin(ang)
        ring0.append(pb.bm.verts.new(v0 + (x_ax * ca + y_ax * sa) * r0))
        ring1.append(pb.bm.verts.new(v1 + (x_ax * ca + y_ax * sa) * r1))

    mid = (v0 + v1) * 0.5
    for i in range(sides):
        ni = (i + 1) % sides
        try:
            f = pb.bm.faces.new((ring0[i], ring0[ni], ring1[ni], ring1[i]))
            f.material_index = midx
            f[pb.color_layer] = cid_body
            f.normal_update()
            if (f.calc_center_median() - mid).dot(f.normal) < 0.0:
                f.normal_flip()
        except ValueError:
            pass

    if cap_start:
        try:
            fs = pb.bm.faces.new(tuple(reversed(ring0)))
            fs.material_index = midx
            fs[pb.color_layer] = cid_cap
            fs.normal_update()
            if fs.normal.dot(-z_ax) < 0.0:
                fs.normal_flip()
        except ValueError:
            pass
    if cap_end:
        try:
            fe = pb.bm.faces.new(tuple(ring1))
            fe.material_index = midx
            fe[pb.color_layer] = cid_cap
            fe.normal_update()
            if fe.normal.dot(z_ax) < 0.0:
                fe.normal_flip()
        except ValueError:
            pass


def _add_canonical_3x3_perimeter_fence(
    pb: PartBuilder,
    z0: float = 0.012,
    *,
    with_riverstone_blocks: bool = False,
) -> None:
    """
    Locked Option 2A canonical `wood_fence_kit.py` perimeter fence on ±1.25u with centered -Y road entry
    (exact 1:1 dimensions, bark posts, X-lashed hemp joints & twin honey-cedar rails without buried caps).
    """
    f_min, f_max = -1.25, 1.25
    fence_z = z0
    all_posts = (
        (f_min, f_max),
        (0.0, f_max),
        (f_max, f_max),
        (f_min, 0.0),
        (f_max, 0.0),
        (f_min, f_min),
        (f_max, f_min),
        (-0.56, f_min),
        (0.56, f_min),
    )
    if with_riverstone_blocks:
        block_h = 0.115
        corner_only = ((f_min, f_max), (f_max, f_max), (f_min, f_min), (f_max, f_min), (-0.56, f_min), (0.56, f_min))
        for idx, (bx, by) in enumerate(corner_only):
            pb.add_box(
                (bx, by, z0 + block_h * 0.5),
                (0.22, 0.22, block_h),
                "Mat_Arch_Stone",
                FIELDSTONE_RIVER_TONES[idx % len(FIELDSTONE_RIVER_TONES)],
                jitter=0.010,
            )
        fence_z = z0 + 0.045

    for px, py in all_posts:
        _add_open_ended_pole(
            pb,
            (px, py, fence_z),
            (px, py, fence_z + FENCE_POST_HEIGHT),
            FENCE_POST_RADIUS_BOT,
            FENCE_POST_RADIUS_TOP,
            "Mat_Prop_Log",
            FENCE_POST_HEX,
            FENCE_CUT_HEX,
            sides=8,
            cap_start=False,
            cap_end=True,
        )
        for rz in (FENCE_RAIL_LOW_Z, FENCE_RAIL_HIGH_Z):
            pb.add_frustum(
                (px, py, fence_z + rz),
                FENCE_POST_RADIUS_BOT + 0.006,
                FENCE_POST_RADIUS_BOT + 0.006,
                0.030,
                6,
                "Mat_Prop_Rope",
                FENCE_ROPE_HEX,
                rot_deg=(11.0, 0.0, 15.0),
            )
            pb.add_frustum(
                (px, py, fence_z + rz),
                FENCE_POST_RADIUS_BOT + 0.006,
                FENCE_POST_RADIUS_BOT + 0.006,
                0.030,
                6,
                "Mat_Prop_Rope",
                FENCE_ROPE_ALT_HEX,
                rot_deg=(-11.0, 0.0, -15.0),
            )

    rail_runs = (
        ((f_min, f_max), (f_max, f_max)),
        ((f_min, f_min), (f_min, f_max)),
        ((f_max, f_min), (f_max, f_max)),
        ((f_min, f_min), (-0.56, f_min)),
        ((0.56, f_min), (f_max, f_min)),
    )
    for (x0, y0), (x1, y1) in rail_runs:
        for rz, rr, rcol in (
            (FENCE_RAIL_LOW_Z, FENCE_RAIL_LOW_R, FENCE_RAIL_LOW_HEX),
            (FENCE_RAIL_HIGH_Z, FENCE_RAIL_HIGH_R, FENCE_RAIL_HIGH_HEX),
        ):
            _add_open_ended_pole(
                pb,
                (x0, y0, fence_z + rz),
                (x1, y1, fence_z + rz),
                rr,
                rr,
                "Mat_Arch_Timber",
                rcol,
                FENCE_CUT_HEX,
                sides=8,
                cap_start=False,
                cap_end=False,
            )


def _add_cobble_storage_apron(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    *,
    z0: float = 0.016,
    nx: int = 7,
    ny: int = 7,
    seed: int = 201,
    palette: Sequence[str] = SLATE_STONE_PALETTE,
) -> None:
    """Lean raised 4-sided chamfered flagstone apron (10 tris/stone) matching `path_stone` Voronoi palette."""
    rng = random.Random(seed)
    midx = pb._mat_idx("Mat_GroundNoOutline_Stone")
    dx = (x1 - x0) / max(1, nx)
    dy = (y1 - y0) / max(1, ny)
    for iy in range(ny):
        for ix in range(nx):
            cx = x0 + (ix + 0.5) * dx + rng.uniform(-0.08, 0.08) * dx
            cy = y0 + (iy + 0.5) * dy + rng.uniform(-0.08, 0.08) * dy
            hw = dx * rng.uniform(0.41, 0.46)
            hd = dy * rng.uniform(0.41, 0.46)
            h = rng.uniform(0.018, 0.026)
            col = palette[(ix * 3 + iy * 5 + seed) % len(palette)]
            cid = pb._color_id(col, jitter=0.014)
            vb = [
                pb.bm.verts.new(Vector((cx - hw, cy - hd, z0))),
                pb.bm.verts.new(Vector((cx + hw, cy - hd, z0))),
                pb.bm.verts.new(Vector((cx + hw, cy + hd, z0))),
                pb.bm.verts.new(Vector((cx - hw, cy + hd, z0))),
            ]
            vt = [
                pb.bm.verts.new(Vector((cx - hw * 0.88, cy - hd * 0.88, z0 + h))),
                pb.bm.verts.new(Vector((cx + hw * 0.88, cy - hd * 0.88, z0 + h))),
                pb.bm.verts.new(Vector((cx + hw * 0.88, cy + hd * 0.88, z0 + h))),
                pb.bm.verts.new(Vector((cx - hw * 0.88, cy + hd * 0.88, z0 + h))),
            ]
            quads = [
                (vt[0], vt[1], vt[2], vt[3]),
                (vb[0], vb[1], vt[1], vt[0]),
                (vb[1], vb[2], vt[2], vt[1]),
                (vb[2], vb[3], vt[3], vt[2]),
                (vb[3], vb[0], vt[0], vt[3]),
            ]
            for q in quads:
                try:
                    f = pb.bm.faces.new(q)
                except ValueError:
                    continue
                f.material_index = midx
                f[pb.color_layer] = cid


def _add_t5_paved_yard_floor(pb: PartBuilder, seed: int = 905, accent_hex: str = SAWDUST_PALE) -> None:
    """
    T5 Storage yards share the continuous world-space Voronoi `RoadRibbon_Cobble` floor
    rendered by `roadRibbonBuilder.ts` (`buildingGroundRoadKind(..., lv >= 8) === 2`), so
    connected Stone Paths and adjacent T5 depots mesh with zero seams. Keep the neat dressed
    outer stone edge curbs at `±1.40u` cleanly framing the yard.
    """
    _ = (seed, accent_hex)
    # Neat outer flush stone edge curbs at ±1.40u
    c = 1.40
    pb.add_box((0.0, c, 0.042), (2.84, 0.09, 0.056), "Mat_Arch_Stone", SLATE_STONE_PALETTE[0])
    pb.add_box((-c, 0.0, 0.042), (0.09, 2.84, 0.056), "Mat_Arch_Stone", SLATE_STONE_PALETTE[1])
    pb.add_box((c, 0.0, 0.042), (0.09, 2.84, 0.056), "Mat_Arch_Stone", SLATE_STONE_PALETTE[1])
    pb.add_box((-1.03, -c, 0.042), (0.76, 0.09, 0.056), "Mat_Arch_Stone", SLATE_STONE_PALETTE[2])
    pb.add_box((1.03, -c, 0.042), (0.76, 0.09, 0.056), "Mat_Arch_Stone", SLATE_STONE_PALETTE[2])


def _add_dressed_curb_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    z0: float = 0.014,
    count: int = 6,
    height: float = 0.095,
    thick: float = 0.13,
    seed: int = 31,
) -> None:
    """Neat low dressed slate-buff curb stones edging a storage plot."""
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    seg_len = max(1e-4, math.hypot(dx, dy))
    yaw = math.degrees(math.atan2(dy, dx))
    stone_l = (seg_len / count) * 0.93
    for k in range(count):
        t = (k + 0.5) / count
        cx = x0 + dx * t
        cy = y0 + dy * t
        col = SLATE_STONE_PALETTE[(k + seed) % len(SLATE_STONE_PALETTE)]
        pb.add_box(
            (cx, cy, z0 + height * 0.5),
            (stone_l, thick, height),
            "Mat_Arch_Stone",
            col,
            rot_deg=(0.0, 0.0, yaw),
        )


def _add_mossy_stone_wall_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    z0: float = 0.014,
    wall_h: float = 0.44,
    thick: float = 0.20,
    seed: int = 41,
    end_piers: tuple[bool, bool] = (True, True),
    with_moss: bool = True,
) -> None:
    """Low village dry-stone dwarf-wall perimeter (`stone_wall` Option 3A aesthetic: slate-buff courses + flat coping + moss)."""
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    seg_len = max(1e-4, math.hypot(dx, dy))
    yaw = math.degrees(math.atan2(dy, dx))
    cx_m = 0.5 * (x0 + x1)
    cy_m = 0.5 * (y0 + y1)

    pb.add_box(
        (cx_m, cy_m, z0 + wall_h * 0.24),
        (seg_len, thick * 1.04, wall_h * 0.48),
        "Mat_Arch_Stone",
        SLATE_STONE_PALETTE[seed % len(SLATE_STONE_PALETTE)],
        rot_deg=(0.0, 0.0, yaw),
    )
    pb.add_box(
        (cx_m, cy_m, z0 + wall_h * 0.68),
        (seg_len * 0.99, thick * 0.96, wall_h * 0.42),
        "Mat_Arch_Stone",
        SLATE_STONE_PALETTE[(seed + 2) % len(SLATE_STONE_PALETTE)],
        rot_deg=(0.0, 0.0, yaw),
    )
    n_caps = max(2, int(round(seg_len / 0.48)))
    cap_l = (seg_len / n_caps) * 0.95
    for k in range(n_caps):
        t = (k + 0.5) / n_caps
        pb.add_box(
            (x0 + dx * t, y0 + dy * t, z0 + wall_h - 0.025),
            (cap_l, thick * 1.16, 0.055),
            "Mat_Arch_Stone",
            DRESSED_STONE_CAP if k % 2 == 0 else SLATE_STONE_PALETTE[3],
            rot_deg=(0.0, 0.0, yaw),
        )

    for flag, (px, py) in zip(end_piers, (p0, p1)):
        if flag:
            pb.add_box(
                (px, py, z0 + (wall_h + 0.06) * 0.5),
                (thick * 1.36, thick * 1.36, wall_h + 0.06),
                "Mat_Arch_Stone",
                SLATE_STONE_PALETTE[(seed + 1) % len(SLATE_STONE_PALETTE)],
                bevel=0.016,
            )
            pb.add_box(
                (px, py, z0 + wall_h + 0.08),
                (thick * 1.52, thick * 1.52, 0.055),
                "Mat_Arch_Stone",
                DRESSED_STONE_LIGHT,
            )

    if with_moss:
        for t_m in (0.24, 0.72):
            if seg_len < 0.9 and t_m > 0.5:
                continue
            pb.add_smooth_ellipsoid(
                (x0 + dx * t_m, y0 + dy * t_m, z0 + wall_h + 0.012),
                (0.085, 0.065, 0.026),
                "Mat_Foliage_Moss",
                MOSS_TUFT_GREEN,
                u_segs=5,
                v_segs=3,
                wobble=0.06,
            )


def _add_t5_stone_and_rail_border(
    pb: PartBuilder,
    *,
    z0: float = 0.020,
    plinth_h: float = 0.21,
    post_top_z: float = 0.60,
    twin_rails: bool = True,
    rail_low_hex: str = DARK_OAK,
    rail_high_hex: str = MILLED_CEDAR_MID,
    post_hex: str = HEWN_DARK_TIMBER,
    with_moss: bool = True,
    stone_bollards: bool = False,
    seed: int = 501,
) -> None:
    """
    Cozy T5 open-sky village border on ±1.25u with wide centered -Y front opening (-0.62..+0.62):
    - `twin_rails=True`: Low mossy stone plinth + timber stub posts + twin horizontal rails (`z <= 0.62u` / `0.58u`)
    - `twin_rails=False, stone_bollards=True`: Low dressed slate-buff stone wall + dark-oak cap-rail (`z <= 0.50u`)
      with low carved corner & entry stone bollards (`z <= 0.50u`).
    """
    f = 1.25
    entry_x = 0.62
    segments = (
        ((-f, f), (f, f), 2, True, True),
        ((-f, -f), (-f, f), 2, True, False),
        ((f, -f), (f, f), 2, True, False),
        ((-f, -f), (-entry_x, -f), 1, False, True),
        ((entry_x, -f), (f, -f), 1, True, False),
    )

    for seg_i, (p0, p1, n_spans, inc_s, inc_e) in enumerate(segments):
        x0, y0 = p0
        x1, y1 = p1
        dx, dy = x1 - x0, y1 - y0
        seg_len = max(1e-4, math.hypot(dx, dy))
        yaw = math.degrees(math.atan2(dy, dx))
        cx_m, cy_m = 0.5 * (x0 + x1), 0.5 * (y0 + y1)

        # Stone plinth base course
        pb.add_box(
            (cx_m, cy_m, z0 + plinth_h * 0.5),
            (seg_len, 0.18, plinth_h),
            "Mat_Arch_Stone",
            SLATE_STONE_PALETTE[(seed + seg_i) % len(SLATE_STONE_PALETTE)],
            rot_deg=(0.0, 0.0, yaw),
        )
        pb.add_box(
            (cx_m, cy_m, z0 + plinth_h + 0.018),
            (seg_len * 0.99, 0.21, 0.036),
            "Mat_Arch_Stone",
            DRESSED_STONE_CAP,
            rot_deg=(0.0, 0.0, yaw),
        )

        if with_moss:
            pb.add_smooth_ellipsoid(
                (x0 + dx * 0.33, y0 + dy * 0.33, z0 + plinth_h + 0.038),
                (0.09, 0.065, 0.025),
                "Mat_Foliage_Moss",
                MOSS_TUFT_GREEN,
                u_segs=5,
                v_segs=3,
                wobble=0.06,
            )

        if twin_rails:
            z_base_rail = z0 + plinth_h + 0.036
            span_h = max(0.16, post_top_z - z_base_rail)
            r1_z = z_base_rail + span_h * 0.38
            r2_z = z_base_rail + span_h * 0.78
            pb.add_box(
                (cx_m, cy_m, r1_z),
                (seg_len, 0.068, 0.056),
                "Mat_Arch_Timber",
                rail_low_hex,
                rot_deg=(0.0, 0.0, yaw),
            )
            pb.add_box(
                (cx_m, cy_m, r2_z),
                (seg_len, 0.074, 0.060),
                "Mat_Arch_Timber",
                rail_high_hex,
                rot_deg=(0.0, 0.0, yaw),
            )
        else:
            # Heavy chamfered dark-oak cap-rail resting on low stone blocks (`z <= 0.50u`)
            cap_rail_z = min(0.44, post_top_z - 0.04)
            for k_sup in range(n_spans):
                tm = (k_sup + 0.5) / n_spans
                pb.add_box(
                    (x0 + dx * tm, y0 + dy * tm, z0 + plinth_h + 0.065),
                    (0.14, 0.14, 0.06),
                    "Mat_Arch_Stone",
                    SLATE_STONE_PALETTE[2],
                    rot_deg=(0.0, 0.0, yaw),
                )
            pb.add_box(
                (cx_m, cy_m, cap_rail_z),
                (seg_len, 0.13, 0.072),
                "Mat_Arch_Timber",
                DARK_OAK,
                rot_deg=(0.0, 0.0, yaw),
            )

        # Posts or Carved Stone Bollards
        for i in range(n_spans + 1):
            if i == 0 and not inc_s:
                continue
            if i == n_spans and not inc_e:
                continue
            t = i / n_spans
            px, py = x0 + dx * t, y0 + dy * t
            if stone_bollards:
                bol_h = post_top_z - z0
                pb.add_box(
                    (px, py, z0 + bol_h * 0.44),
                    (0.26, 0.26, bol_h * 0.88),
                    "Mat_Arch_Stone",
                    SLATE_STONE_PALETTE[(seed + i) % len(SLATE_STONE_PALETTE)],
                    bevel=0.018,
                )
                pb.add_box(
                    (px, py, z0 + bol_h - 0.025),
                    (0.29, 0.29, 0.050),
                    "Mat_Arch_Stone",
                    DRESSED_STONE_LIGHT,
                )
            else:
                pb.add_box(
                    (px, py, z0 + (plinth_h + 0.05) * 0.5),
                    (0.23, 0.23, plinth_h + 0.05),
                    "Mat_Arch_Stone",
                    SLATE_STONE_PALETTE[0],
                )
                stub_z0 = z0 + plinth_h + 0.04
                stub_h = max(0.12, post_top_z - stub_z0)
                pb.add_box(
                    (px, py, stub_z0 + stub_h * 0.5),
                    (0.115, 0.115, stub_h),
                    "Mat_Arch_Timber",
                    post_hex,
                )
                pb.add_box(
                    (px, py, post_top_z - 0.02),
                    (0.135, 0.135, 0.032),
                    "Mat_Prop_Iron",
                    WROUGHT_IRON_HEX,
                )


def _add_low_corner_post_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    socket_name: str,
    x: float,
    y: float,
    z0: float = 0.015,
    *,
    top_z: float = 1.02,
    arm_dx: float = 0.0,
    arm_dy: float = -0.11,
    wood_hex: str = DARK_OAK,
    with_stone_foot: bool = True,
) -> None:
    """Compact low corner/gatepost oak lantern post (`z <= 1.08u` total height) keeping open-air yards unobstructed."""
    if with_stone_foot:
        pb.add_box((x, y, z0 + 0.065), (0.17, 0.17, 0.13), "Mat_Arch_Stone", SLATE_STONE_PALETTE[0], bevel=0.015)
    post_h = max(0.40, top_z - z0)
    pb.add_box((x, y, z0 + post_h * 0.5), (0.092, 0.092, post_h), "Mat_Arch_Timber", wood_hex)
    pb.add_box((x, y, top_z + 0.016), (0.118, 0.118, 0.032), "Mat_Arch_Timber", MILLED_CEDAR_MID)
    lx = x + arm_dx
    ly = y + arm_dy
    arm_z = top_z - 0.055
    if abs(arm_dx) > 0.01 or abs(arm_dy) > 0.01:
        pb.add_beam_between((x, y, arm_z), (lx, ly, arm_z), 0.048, 0.048, "Mat_Arch_Timber", wood_hex)
        pb.add_beam_between(
            (x, y, arm_z - 0.14),
            (x + arm_dx * 0.68, y + arm_dy * 0.68, arm_z - 0.01),
            0.036,
            0.036,
            "Mat_Arch_Timber",
            HONEY_OAK,
        )
    pb.add_lantern(em, sockets, socket_name, (lx, ly, arm_z - 0.155), iron_hex=WROUGHT_IRON_HEX, scale=0.76)


def _add_wrought_iron_bollard_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    socket_name: str,
    x: float,
    y: float,
    z0: float = 0.020,
    *,
    stone_pier_h: float = 0.24,
) -> None:
    """Warm wrought-iron corner/entry bollard lantern (`z <= 1.06u`) for T4 stone piers & T5 master yards."""
    pb.add_box((x, y, z0 + stone_pier_h * 0.5), (0.22, 0.22, stone_pier_h), "Mat_Arch_Stone", SLATE_STONE_PALETTE[0], bevel=0.016)
    pb.add_box((x, y, z0 + stone_pier_h + 0.02), (0.25, 0.25, 0.04), "Mat_Arch_Stone", DRESSED_STONE_LIGHT)
    iron_z0 = z0 + stone_pier_h + 0.04
    col_h = 0.34
    pb.add_frustum(
        (x, y, iron_z0 + col_h * 0.5),
        r_bottom=0.058,
        r_top=0.042,
        height=col_h,
        sides=6,
        mat_name="Mat_Prop_Iron",
        hex_color=WROUGHT_IRON_HEX,
    )
    pb.add_box((x, y, iron_z0 + col_h + 0.016), (0.095, 0.095, 0.032), "Mat_Prop_Gold", GOLD_BRASS)
    cage_z = iron_z0 + col_h + 0.18
    pb.add_lantern(em, sockets, socket_name, (x, y, cage_z), iron_hex=WROUGHT_IRON_HEX, scale=0.78)


def _add_wood_retention_rack(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    w: float = 0.88,
    d: float = 0.86,
    rail_h: float = 0.72,
    iron_braced: bool = False,
    stone_plinth: bool = False,
    slatted_floor: bool = False,
) -> float:
    """
    100% open-sky upright wooden side retention rack (`z <= 0.96u`, ZERO overhead crossbeam or roof!):
    - Ground sleeper skids (or dressed stone plinths when `stone_plinth=True`, plus deck slats when `slatted_floor=True`)
    - 4 upright dark-oak side stanchions + twin horizontal honey-cedar side retention bars + rear stop bar
      (leaving front `-Y` face & sky 100% unobstructed!)
    - Forged-iron corner straps & collar bands when `iron_braced=True` (T4/T5).
    Returns `z_stack` where `Stock_*` rests cleanly.
    """
    base_z = z0
    if stone_plinth:
        pl_h = 0.115
        for sy in (-d * 0.34, d * 0.34):
            pb.add_box((cx, cy + sy, z0 + pl_h * 0.5), (w * 0.98, 0.18, pl_h), "Mat_Arch_Stone", SLATE_STONE_PALETTE[0], bevel=0.015)
        base_z = z0 + pl_h

    skid_h = 0.068
    for sy in (-d * 0.34, d * 0.34):
        pb.add_box((cx, cy + sy, base_z + skid_h * 0.5), (w, 0.11, skid_h), "Mat_Arch_Timber", DARK_OAK)
    z_stack = base_z + skid_h

    if slatted_floor:
        n_slats = 4
        slat_w = (w * 0.90) / n_slats * 0.86
        for k in range(n_slats):
            sx = cx - w * 0.42 + (k + 0.5) * (w * 0.84 / n_slats)
            pb.add_box((sx, cy, z_stack + 0.017), (slat_w, d * 0.88, 0.034), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)
        z_stack += 0.034

    post_x = w * 0.46
    post_y = d * 0.34
    for sx in (-post_x, post_x):
        for sy in (-post_y, post_y):
            pb.add_box(
                (cx + sx, cy + sy, base_z + skid_h + rail_h * 0.5),
                (0.082, 0.082, rail_h),
                "Mat_Arch_Timber",
                HEWN_DARK_TIMBER,
            )
            if iron_braced:
                for bz in (0.12, rail_h - 0.05):
                    pb.add_box(
                        (cx + sx, cy + sy, base_z + skid_h + bz),
                        (0.098, 0.098, 0.038),
                        "Mat_Prop_Iron",
                        WROUGHT_IRON_HEX,
                    )
        for rz in (rail_h * 0.38, rail_h * 0.78):
            pb.add_box(
                (cx + sx, cy, base_z + skid_h + rz),
                (0.048, d * 0.82, 0.060),
                "Mat_Arch_Timber",
                MILLED_CEDAR_LIGHT,
            )
        if iron_braced:
            # Diagonal forged-iron side gusset brace
            pb.add_beam_between(
                (cx + sx, cy - post_y + 0.04, base_z + skid_h + 0.06),
                (cx + sx, cy, base_z + skid_h + rail_h * 0.38),
                0.032,
                0.032,
                "Mat_Prop_Iron",
                WROUGHT_IRON_HEX,
            )

    pb.add_box(
        (cx, cy + post_y, base_z + skid_h + rail_h * 0.52),
        (w * 0.92, 0.052, 0.064),
        "Mat_Arch_Timber",
        MILLED_CEDAR_MID,
    )
    if iron_braced:
        pb.add_box(
            (cx, cy + post_y, base_z + skid_h + rail_h * 0.82),
            (w * 0.92, 0.034, 0.034),
            "Mat_Prop_Iron",
            WROUGHT_IRON_HEX,
        )
    return z_stack


def _add_timber_box_crib(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    w: float = 0.90,
    d: float = 0.84,
    crib_h: float = 0.24,
    slatted_floor: bool = False,
    iron_cornered: bool = False,
) -> float:
    """Low notched dark-oak & honey-cedar open-top box-crib (`z <= 0.36u`) framing stone stacks."""
    wall_t = 0.070
    base_z = z0
    if iron_cornered:
        for sy in (-d * 0.34, d * 0.34):
            pb.add_box((cx, cy + sy, z0 + 0.03), (w * 0.96, 0.11, 0.06), "Mat_Arch_Timber", DARK_OAK)
        base_z = z0 + 0.055

    for sx in (-w * 0.46, w * 0.46):
        for sy in (-d * 0.46, d * 0.46):
            post_h = crib_h + 0.045
            pb.add_box((cx + sx, cy + sy, base_z + post_h * 0.5), (0.088, 0.088, post_h), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
            if iron_cornered:
                pb.add_box((cx + sx, cy + sy, base_z + post_h - 0.03), (0.104, 0.104, 0.048), "Mat_Prop_Iron", WROUGHT_IRON_HEX)

    for rz, col in ((crib_h * 0.30, MILLED_CEDAR_DARK), (crib_h * 0.76, MILLED_CEDAR_LIGHT)):
        pb.add_box((cx - w * 0.46, cy, base_z + rz), (wall_t, d * 0.90, crib_h * 0.38), "Mat_Arch_Timber", col)
        pb.add_box((cx + w * 0.46, cy, base_z + rz), (wall_t, d * 0.90, crib_h * 0.38), "Mat_Arch_Timber", col)
        pb.add_box((cx, cy + d * 0.46, base_z + rz), (w * 0.90, wall_t, crib_h * 0.38), "Mat_Arch_Timber", col)
    # Low front retention lip so bottom course remains clearly readable at +45°
    pb.add_box((cx, cy - d * 0.46, base_z + crib_h * 0.26), (w * 0.90, wall_t, crib_h * 0.38), "Mat_Arch_Timber", MILLED_CEDAR_MID)

    if slatted_floor or iron_cornered:
        for k in range(4):
            sx = cx - w * 0.33 + k * (w * 0.66 / 3.0)
            pb.add_box((sx, cy, base_z + 0.022), (0.135, d * 0.84, 0.042), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)
        return base_z + 0.044
    return base_z + 0.008


# ===========================================================================
# Universal 7-Good Isolated Stockpile Builders (`bake_ground_ao=False` via stock kit)
# ===========================================================================


def _populate_wood_storage_stocks(
    z_primary: float,
    z_secondary: float,
    *,
    tier: int = 3,
    primary_xy: tuple[float, float] = (-0.56, 0.16),
    secondary_xy: tuple[float, float] = (0.56, 0.16),
) -> tuple[list[PartBuilder], list[PartBuilder]]:
    """
    Progressive isolated `Stock_Primary_1..4` (Left Bay universal round chestnut-bark timber logs
    with bright pale-cream cut end-grain discs) & `Stock_Secondary_1..4` (Right Bay universal
    twin-strapped planed honey-cedar lumber bundles) scaling smoothly from `T2 -> T3 -> T4 -> T5`!
    """
    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=810 + tier * 5)
    ss = create_isolated_stock_builders("Stock_Secondary", 4, base_seed=850 + tier * 5)

    px, py = primary_xy
    if tier <= 2:
        # T2: Neat 10-log pyramid (4 base + 3 row2 + 2 row3 + 1 crown) resting inside sleeper chocks
        r_log = 0.080
        l_log = 0.82
        step_x = r_log * 2.04
        step_z = r_log * 1.74
        for row_i, cnt in enumerate((4, 3, 2, 1)):
            zr = z_primary + row_i * step_z
            for ci in range(cnt):
                ox = (ci - (cnt - 1) * 0.5) * step_x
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
        # T3: Proud 12-log cordwood stack (4 + 4 + 3 + 1) inside upright retention stanchions
        r_log = 0.081
        l_log = 0.76
        log_y = py - 0.06
        step_x = r_log * 2.04
        step_z = r_log * 1.80
        for row_i, cnt in enumerate((4, 4, 3, 1)):
            zr = z_primary + row_i * step_z
            for ci in range(cnt):
                ox = (ci - (cnt - 1) * 0.5) * step_x
                add_universal_wood_log(
                    sp[row_i],
                    px + ox,
                    log_y,
                    zr,
                    yaw_deg=90.0 + ((row_i + ci) % 3 - 1) * 0.5,
                    length=l_log,
                    r=r_log,
                    bark_hex=WOOD_BARK_TONES[(row_i * 3 + ci) % len(WOOD_BARK_TONES)],
                )
    elif tier == 4:
        # T4: Taller 14-log cordwood stack (4 + 4 + 4 + 2) in heavy iron-strapped cradle
        r_log = 0.081
        l_log = 0.78
        log_y = py - 0.06
        step_x = r_log * 2.04
        step_z = r_log * 1.82
        for row_i, cnt in enumerate((4, 4, 4, 2)):
            zr = z_primary + row_i * step_z
            for ci in range(cnt):
                ox = (ci - (cnt - 1) * 0.5) * step_x
                add_universal_wood_log(
                    sp[row_i],
                    px + ox,
                    log_y,
                    zr,
                    yaw_deg=90.0 + ((row_i + ci) % 3 - 1) * 0.4,
                    length=l_log,
                    r=r_log,
                    bark_hex=WOOD_BARK_TONES[(row_i * 2 + ci) % len(WOOD_BARK_TONES)],
                )
    else:
        # T5: Rich 17-log master cordwood stack (4 + 4 + 4 + 3 + 2 across 5 rows)
        r_log = 0.080
        l_log = 0.80
        log_y = py - 0.06
        step_x = r_log * 2.04
        step_z = r_log * 1.80
        all_specs: list[tuple[int, float, float]] = []
        for row_i, cnt in enumerate((4, 4, 4, 3, 2)):
            zr = z_primary + row_i * step_z
            for ci in range(cnt):
                all_specs.append((row_i, (ci - (cnt - 1) * 0.5) * step_x, zr))
        bounds_idx = (0, 4, 8, 12, 17)
        for stg in range(4):
            for k in range(bounds_idx[stg], bounds_idx[stg + 1]):
                r_i, ox, zr = all_specs[k]
                add_universal_wood_log(
                    sp[stg],
                    px + ox,
                    log_y,
                    zr,
                    yaw_deg=90.0 + ((k % 3) - 1) * 0.4,
                    length=l_log,
                    r=r_log,
                    bark_hex=WOOD_BARK_TONES[(k + r_i) % len(WOOD_BARK_TONES)],
                )

    # Right Bay: Universal twin-strapped planed honey-cedar lumber bundles scaling 7 -> 8 -> 9 -> 10 bundles
    sx, sy = secondary_xy
    lum_y = sy if tier <= 2 else (sy - 0.04)
    tier_h = 0.166
    l_lum = 0.66 if tier <= 3 else 0.68
    w_lum = 0.28 if tier <= 3 else 0.29
    off_lum = 0.154 if tier <= 3 else 0.160

    if tier <= 2:
        add_universal_lumber_bundle(ss[0], sx, lum_y - off_lum, z_secondary, yaw_deg=0.8, length=l_lum, width=w_lum, planks=3)
        add_universal_lumber_bundle(ss[0], sx, lum_y + off_lum, z_secondary, yaw_deg=-0.8, length=l_lum, width=w_lum, planks=3)
        add_universal_lumber_bundle(ss[1], sx - off_lum, lum_y, z_secondary + tier_h, yaw_deg=89.4, length=l_lum, width=w_lum, planks=3)
        add_universal_lumber_bundle(ss[1], sx + off_lum, lum_y, z_secondary + tier_h, yaw_deg=90.6, length=l_lum, width=w_lum, planks=3)
        add_universal_lumber_bundle(ss[2], sx, lum_y + off_lum, z_secondary + tier_h * 2.0, yaw_deg=-0.6, length=l_lum, width=w_lum, planks=3)
        add_universal_lumber_bundle(ss[2], sx, lum_y - off_lum, z_secondary + tier_h * 2.0, yaw_deg=0.6, length=l_lum, width=w_lum, planks=3)
        add_universal_lumber_bundle(ss[3], sx, lum_y, z_secondary + tier_h * 3.0, yaw_deg=90.0, length=l_lum * 0.94, width=w_lum * 1.04, planks=3)
    elif tier == 3:
        for row_i in range(4):
            zr = z_secondary + row_i * tier_h
            if row_i % 2 == 0:
                add_universal_lumber_bundle(ss[row_i], sx, lum_y - off_lum, zr, yaw_deg=0.8, length=l_lum, width=w_lum, planks=3)
                add_universal_lumber_bundle(ss[row_i], sx, lum_y + off_lum, zr, yaw_deg=-0.8, length=l_lum, width=w_lum, planks=3)
            else:
                add_universal_lumber_bundle(ss[row_i], sx - off_lum, lum_y, zr, yaw_deg=89.3, length=l_lum, width=w_lum, planks=3)
                add_universal_lumber_bundle(ss[row_i], sx + off_lum, lum_y, zr, yaw_deg=90.7, length=l_lum, width=w_lum, planks=3)
    elif tier == 4:
        for row_i in range(3):
            zr = z_secondary + row_i * tier_h
            if row_i % 2 == 0:
                add_universal_lumber_bundle(ss[row_i], sx, lum_y - off_lum, zr, yaw_deg=0.7, length=l_lum, width=w_lum, planks=3)
                add_universal_lumber_bundle(ss[row_i], sx, lum_y + off_lum, zr, yaw_deg=-0.7, length=l_lum, width=w_lum, planks=3)
            else:
                add_universal_lumber_bundle(ss[row_i], sx - off_lum, lum_y, zr, yaw_deg=89.4, length=l_lum, width=w_lum, planks=3)
                add_universal_lumber_bundle(ss[row_i], sx + off_lum, lum_y, zr, yaw_deg=90.6, length=l_lum, width=w_lum, planks=3)
        z3 = z_secondary + 3.0 * tier_h
        add_universal_lumber_bundle(ss[3], sx - off_lum, lum_y, z3, yaw_deg=89.5, length=l_lum, width=w_lum, planks=3)
        add_universal_lumber_bundle(ss[3], sx + off_lum, lum_y, z3, yaw_deg=90.5, length=l_lum, width=w_lum, planks=3)
        add_universal_lumber_bundle(ss[3], sx, lum_y, z_secondary + 4.0 * tier_h, yaw_deg=0.0, length=l_lum * 0.94, width=w_lum * 1.04, planks=3)
    else:
        # T5: 5 crisp alternating courses (10 bundles)
        course_targets = (0, 1, 2, 2, 3)
        for row_i, stg in enumerate(course_targets):
            zr = z_secondary + row_i * tier_h
            if row_i % 2 == 0:
                add_universal_lumber_bundle(ss[stg], sx, lum_y - off_lum, zr, yaw_deg=0.6, length=l_lum, width=w_lum, planks=3)
                add_universal_lumber_bundle(ss[stg], sx, lum_y + off_lum, zr, yaw_deg=-0.6, length=l_lum, width=w_lum, planks=3)
            else:
                add_universal_lumber_bundle(ss[stg], sx - off_lum, lum_y, zr, yaw_deg=89.5, length=l_lum, width=w_lum, planks=3)
                add_universal_lumber_bundle(ss[stg], sx + off_lum, lum_y, zr, yaw_deg=90.5, length=l_lum, width=w_lum, planks=3)

    return sp, ss


def _populate_stone_storage_stocks(
    z_primary: float,
    z_secondary: float,
    *,
    tier: int = 3,
    primary_xy: tuple[float, float] = (-0.56, 0.16),
    secondary_xy: tuple[float, float] = (0.56, 0.16),
) -> tuple[list[PartBuilder], list[PartBuilder]]:
    """
    Progressive isolated `Stock_Primary_1..4` (Left Bay organic natural mounds of planar-faceted
    cool blue-grey boulders scaling 6 -> 8 -> 10 -> 12 across T2..T5 — ZERO rectangular brick walls!)
    & `Stock_Secondary_1..4` (Right Bay crisp beveled pale ivory-limestone dressed masonry blocks
    with chiseled top boss panel).
    """
    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=820 + tier * 5)
    ss = create_isolated_stock_builders("Stock_Secondary", 4, base_seed=860 + tier * 5)

    px, py = primary_xy
    # Left Bay: Organic natural mounds of `add_universal_raw_boulder` (6 -> 8 -> 10 -> 12 boulders, bottom-up across sp[0..3])
    if tier <= 2:
        boulder_specs = (
            # (stage, ox, oy, oz, radius, height_scale, yaw_deg, tilt_deg, shape_idx)
            (0, -0.15,  0.11, 0.000, 0.178, 1.05,  18.0,  4.0, 0),
            (0,  0.16,  0.10, 0.000, 0.170, 1.08, -36.0, -3.0, 1),
            (1, -0.14, -0.11, 0.000, 0.172, 1.04,  74.0,  3.0, 2),
            (1,  0.15, -0.11, 0.000, 0.168, 1.06, 132.0, -4.0, 3),
            (2, -0.07,  0.01, 0.140, 0.164, 1.08, -58.0,  5.0, 4),
            (3,  0.10, -0.01, 0.135, 0.154, 1.06,  42.0, -5.0, 1),
        )
    elif tier == 3:
        boulder_specs = (
            (0, -0.15,  0.12, 0.000, 0.175, 1.18,  22.0,  3.0, 1),
            (0,  0.15,  0.12, 0.000, 0.172, 1.16, -40.0, -3.0, 3),
            (1, -0.15, -0.11, 0.000, 0.172, 1.16,  82.0,  4.0, 0),
            (1,  0.15, -0.11, 0.000, 0.168, 1.18, 138.0, -4.0, 4),
            (2, -0.12,  0.04, 0.162, 0.164, 1.12, -64.0,  5.0, 2),
            (2,  0.13,  0.05, 0.160, 0.160, 1.14,  34.0, -4.0, 0),
            (3,  0.01, -0.08, 0.158, 0.158, 1.12, 112.0,  4.0, 3),
            (3, -0.01,  0.01, 0.285, 0.154, 1.10, -24.0, -3.0, 1),
        )
    elif tier == 4:
        boulder_specs = (
            (0, -0.17,  0.13, 0.000, 0.172, 1.12,  16.0,  3.0, 0),
            (0,  0.17,  0.13, 0.000, 0.170, 1.14, -44.0, -3.0, 2),
            (0,  0.00,  0.01, 0.000, 0.176, 1.15,  95.0,  2.0, 3),
            (1, -0.16, -0.12, 0.000, 0.170, 1.12,  68.0,  4.0, 1),
            (1,  0.16, -0.12, 0.000, 0.168, 1.12, 144.0, -4.0, 4),
            (2, -0.13,  0.05, 0.155, 0.165, 1.10, -52.0,  5.0, 4),
            (2,  0.14,  0.04, 0.155, 0.162, 1.12,  38.0, -5.0, 1),
            (2,  0.00, -0.08, 0.152, 0.160, 1.10, 118.0,  4.0, 0),
            (3, -0.07,  0.02, 0.282, 0.154, 1.10, -28.0,  4.0, 3),
            (3,  0.08, -0.01, 0.278, 0.148, 1.08,  64.0, -4.0, 2),
        )
    else:
        boulder_specs = (
            (0, -0.19,  0.14, 0.000, 0.174, 1.12,  14.0,  3.0, 1),
            (0,  0.00,  0.15, 0.000, 0.170, 1.15, -72.0, -2.0, 3),
            (0,  0.19,  0.14, 0.000, 0.172, 1.12,  48.0, -3.0, 0),
            (1, -0.19, -0.13, 0.000, 0.172, 1.10,  84.0,  4.0, 4),
            (1,  0.00, -0.14, 0.000, 0.168, 1.14, -18.0,  3.0, 2),
            (1,  0.19, -0.13, 0.000, 0.170, 1.12, 136.0, -4.0, 1),
            (2, -0.13,  0.07, 0.156, 0.166, 1.12, -56.0,  5.0, 0),
            (2,  0.13,  0.07, 0.156, 0.164, 1.12,  32.0, -4.0, 4),
            (2, -0.12, -0.07, 0.154, 0.162, 1.10, 110.0,  4.0, 3),
            (3,  0.13, -0.07, 0.154, 0.160, 1.10, -122.0, -4.0, 2),
            (3, -0.07,  0.01, 0.292, 0.158, 1.12,  24.0,  4.0, 1),
            (3,  0.08, -0.01, 0.288, 0.150, 1.10, -68.0, -4.0, 3),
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

    # Right Bay: Universal warm pale ivory-limestone Cut Stone blocks (`add_universal_cut_stone_block`)
    sx, sy = secondary_xy
    ah = 0.162 if tier <= 2 else (0.172 if tier == 3 else 0.178)
    boss_step = 0.011
    for k, ox in enumerate((-0.185, 0.185)):
        add_universal_cut_stone_block(
            ss[0], sx + ox, sy + 0.130, z_secondary,
            yaw_deg=0.0, sx=0.34, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[k % len(CUT_STONE_TONES)],
        )
        add_universal_cut_stone_block(
            ss[1], sx + ox, sy - 0.130, z_secondary,
            yaw_deg=0.0, sx=0.34, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[(k + 2) % len(CUT_STONE_TONES)],
        )

    z_a2 = z_secondary + ah + boss_step
    if tier >= 4:
        for oy_d in (-0.14, 0.14):
            ss[2].add_box((sx, sy + oy_d, z_a2 + 0.010), (0.70, 0.044, 0.020), "Mat_Arch_Timber", MILLED_CEDAR_MID)
        z_a2 += 0.020

    if tier <= 2:
        for idx_a, ox in enumerate((-0.15, 0.15)):
            add_universal_cut_stone_block(
                ss[2], sx + ox, sy, z_a2,
                yaw_deg=90.0, sx=0.35, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[(idx_a + 1) % len(CUT_STONE_TONES)],
            )
        add_universal_cut_stone_block(
            ss[3], sx, sy, z_a2 + ah + boss_step,
            yaw_deg=0.4, sx=0.33, sy=0.23, sz=ah * 0.94, hex_color=CUT_STONE_TONES[0],
        )
    elif tier == 3:
        for idx_a, ox in enumerate((-0.155, 0.155)):
            add_universal_cut_stone_block(
                ss[2], sx + ox, sy, z_a2,
                yaw_deg=90.0, sx=0.36, sy=0.22, sz=ah, hex_color=CUT_STONE_TONES[(idx_a + 1) % len(CUT_STONE_TONES)],
            )
        for idx_a, ox in enumerate((-0.17, 0.17)):
            add_universal_cut_stone_block(
                ss[3], sx + ox, sy, z_a2 + ah + boss_step,
                yaw_deg=0.4 - idx_a * 0.8, sx=0.32, sy=0.22, sz=ah * 0.95, hex_color=CUT_STONE_TONES[(idx_a + 2) % len(CUT_STONE_TONES)],
            )
    elif tier == 4:
        for idx_a, ox in enumerate((-0.23, 0.0, 0.23)):
            add_universal_cut_stone_block(
                ss[2], sx + ox, sy, z_a2,
                yaw_deg=90.0, sx=0.36, sy=0.21, sz=ah, hex_color=CUT_STONE_TONES[idx_a % len(CUT_STONE_TONES)],
            )
        z_a3 = z_a2 + ah + boss_step
        for idx_a, ox in enumerate((-0.18, 0.18)):
            add_universal_cut_stone_block(
                ss[3], sx + ox, sy, z_a3,
                yaw_deg=0.0, sx=0.34, sy=0.23, sz=ah * 0.94, hex_color=CUT_STONE_TONES[(idx_a + 1) % len(CUT_STONE_TONES)],
            )
    else:
        # T5: Crisp 4-course master ashlar masonry stack (4 + 3 + 2 + 2 = 11 blocks)
        for idx_a, ox in enumerate((-0.235, 0.0, 0.235)):
            add_universal_cut_stone_block(
                ss[2], sx + ox, sy, z_a2,
                yaw_deg=90.0, sx=0.42, sy=0.21, sz=ah, hex_color=CUT_STONE_TONES[idx_a % len(CUT_STONE_TONES)],
            )
        z_a3 = z_a2 + ah + boss_step
        for ox_d in (-0.18, 0.18):
            ss[3].add_box((sx + ox_d, sy, z_a3 + 0.010), (0.044, 0.42, 0.020), "Mat_Arch_Timber", MILLED_CEDAR_MID)
        z_a3 += 0.020
        for idx_a, ox in enumerate((-0.18, 0.18)):
            add_universal_cut_stone_block(
                ss[3], sx + ox, sy, z_a3,
                yaw_deg=0.0, sx=0.33, sy=0.24, sz=ah * 0.93, hex_color=CUT_STONE_TONES[(idx_a + 1) % len(CUT_STONE_TONES)],
            )
        z_a4 = z_a3 + ah * 0.93 + boss_step
        for idx_a, ox in enumerate((-0.13, 0.13)):
            add_universal_cut_stone_block(
                ss[3], sx + ox, sy, z_a4,
                yaw_deg=90.0, sx=0.30, sy=0.21, sz=ah * 0.88, hex_color=CUT_STONE_TONES[(idx_a + 2) % len(CUT_STONE_TONES)],
            )

    return sp, ss


def _populate_wheat_storage_stocks(
    z_primary: float,
    z_secondary: float,
    *,
    tier: int = 3,
    primary_xy: tuple[float, float] = (-0.56, 0.16),
    secondary_xy: tuple[float, float] = (0.56, 0.16),
) -> tuple[list[PartBuilder], list[PartBuilder]]:
    """
    Progressive isolated `Stock_Primary_1..4` (Left Bay 100% pure blocky rectangular golden wheat bales
    with twin warm strings scaling 5 -> 6 -> 8 -> 10 bales across T2..T5 — ZERO white cone grain sacks,
    ZERO red-banded sheaves!) & `Stock_Secondary_1..4` (Right Bay 100% velvety-smooth fluffy cloud-tufted
    cinched cream wool bundles scaling 5 -> 6 -> 7 -> 9 bundles across T2..T5).
    """
    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=830 + tier * 5)
    ss = create_isolated_stock_builders("Stock_Secondary", 4, base_seed=870 + tier * 5)

    px, py = primary_xy
    # Left Bay: 100% `add_universal_wheat_bale` scaling 5 -> 6 -> 8 -> 10 bales bottom-up across sp[0..3]
    if tier <= 2:
        # T2: 5-bale golden pyramid/stack (3 base + 2 upper)
        bl, bw, bh = 0.41, 0.215, 0.185
        add_universal_wheat_bale(sp[0], px - 0.23, py, z_primary, length=bl, width=bw, height=bh, yaw_deg=90.8, color_idx=0)
        add_universal_wheat_bale(sp[0], px + 0.00, py, z_primary, length=bl, width=bw, height=bh, yaw_deg=89.4, color_idx=1)
        add_universal_wheat_bale(sp[1], px + 0.23, py, z_primary, length=bl, width=bw, height=bh, yaw_deg=90.5, color_idx=2)
        add_universal_wheat_bale(sp[2], px - 0.116, py, z_primary + bh, length=bl * 0.98, width=bw, height=bh, yaw_deg=89.1, color_idx=3)
        add_universal_wheat_bale(sp[3], px + 0.116, py, z_primary + bh, length=bl * 0.98, width=bw, height=bh, yaw_deg=91.0, color_idx=0)
    elif tier == 3:
        # T3: 6-bale golden pyramid (3 base + 2 mid + 1 crown)
        bl, bw, bh = 0.43, 0.220, 0.190
        add_universal_wheat_bale(sp[0], px - 0.235, py, z_primary, length=bl, width=bw, height=bh, yaw_deg=90.8, color_idx=0)
        add_universal_wheat_bale(sp[0], px + 0.000, py, z_primary, length=bl, width=bw, height=bh, yaw_deg=89.4, color_idx=1)
        add_universal_wheat_bale(sp[1], px + 0.235, py, z_primary, length=bl, width=bw, height=bh, yaw_deg=90.5, color_idx=2)
        add_universal_wheat_bale(sp[2], px - 0.118, py, z_primary + bh, length=bl * 0.98, width=bw, height=bh, yaw_deg=89.0, color_idx=3)
        add_universal_wheat_bale(sp[2], px + 0.118, py, z_primary + bh, length=bl * 0.98, width=bw, height=bh, yaw_deg=91.1, color_idx=0)
        add_universal_wheat_bale(sp[3], px + 0.000, py, z_primary + bh * 2.0, length=bl * 0.96, width=bw, height=bh, yaw_deg=90.2, color_idx=2)
    elif tier == 4:
        # T4: 8-bale stepped golden stack (6-bale 3+2+1 rear pyramid + 2 cross-oriented front bales)
        bl, bw, bh = 0.40, 0.215, 0.186
        by_back = py + 0.11
        by_front = py - 0.22
        add_universal_wheat_bale(sp[0], px - 0.230, by_back, z_primary, length=bl, width=bw, height=bh, yaw_deg=90.6, color_idx=0)
        add_universal_wheat_bale(sp[0], px + 0.000, by_back, z_primary, length=bl, width=bw, height=bh, yaw_deg=89.5, color_idx=1)
        add_universal_wheat_bale(sp[1], px + 0.230, by_back, z_primary, length=bl, width=bw, height=bh, yaw_deg=90.4, color_idx=2)
        add_universal_wheat_bale(sp[1], px - 0.170, by_front, z_primary, length=0.32, width=0.205, height=bh, yaw_deg=1.5, color_idx=3)
        add_universal_wheat_bale(sp[2], px + 0.170, by_front, z_primary, length=0.32, width=0.205, height=bh, yaw_deg=-1.8, color_idx=0)
        add_universal_wheat_bale(sp[2], px - 0.116, by_back, z_primary + bh, length=bl * 0.98, width=bw, height=bh, yaw_deg=89.2, color_idx=1)
        add_universal_wheat_bale(sp[3], px + 0.116, by_back, z_primary + bh, length=bl * 0.98, width=bw, height=bh, yaw_deg=90.8, color_idx=2)
        add_universal_wheat_bale(sp[3], px + 0.000, by_back, z_primary + bh * 2.0, length=bl * 0.96, width=bw, height=bh, yaw_deg=90.0, color_idx=3)
    else:
        # T5: 10-bale master stepped golden harvest stack (6-bale 3+2+1 rear pyramid + 4-bale 2+2 front course)
        bl, bw, bh = 0.39, 0.210, 0.188
        by_back = py + 0.13
        by_front = py - 0.21
        add_universal_wheat_bale(sp[0], px - 0.222, by_back, z_primary, length=bl, width=bw, height=bh, yaw_deg=90.6, color_idx=0)
        add_universal_wheat_bale(sp[0], px + 0.000, by_back, z_primary, length=bl, width=bw, height=bh, yaw_deg=89.5, color_idx=1)
        add_universal_wheat_bale(sp[0], px + 0.222, by_back, z_primary, length=bl, width=bw, height=bh, yaw_deg=90.4, color_idx=2)
        add_universal_wheat_bale(sp[1], px - 0.168, by_front, z_primary, length=0.31, width=0.202, height=0.184, yaw_deg=1.2, color_idx=3)
        add_universal_wheat_bale(sp[1], px + 0.168, by_front, z_primary, length=0.31, width=0.202, height=0.184, yaw_deg=-1.4, color_idx=0)
        add_universal_wheat_bale(sp[1], px - 0.112, by_back, z_primary + bh, length=bl * 0.98, width=bw, height=bh, yaw_deg=89.2, color_idx=1)
        add_universal_wheat_bale(sp[2], px + 0.112, by_back, z_primary + bh, length=bl * 0.98, width=bw, height=bh, yaw_deg=90.8, color_idx=2)
        add_universal_wheat_bale(sp[2], px - 0.165, by_front, z_primary + 0.184, length=0.30, width=0.198, height=0.180, yaw_deg=-1.0, color_idx=1)
        add_universal_wheat_bale(sp[3], px + 0.165, by_front, z_primary + 0.184, length=0.30, width=0.198, height=0.180, yaw_deg=1.2, color_idx=3)
        add_universal_wheat_bale(sp[3], px + 0.000, by_back, z_primary + bh * 2.0, length=bl * 0.96, width=bw, height=bh, yaw_deg=90.1, color_idx=0)

    # Right Bay: 100% `add_universal_wool_bundle(..., detailed=False)` scaling 5 -> 6 -> 7 -> 9 bundles
    sx, sy = secondary_xy
    if tier <= 2:
        # T2: 5 fluffy wool bundles (4 base + 1 center crown)
        add_universal_wool_bundle(ss[0], sx - 0.175, sy + 0.135, z_secondary, yaw_deg=-4.0, scale=0.85, detailed=False)
        add_universal_wool_bundle(ss[0], sx + 0.175, sy + 0.135, z_secondary, yaw_deg=5.0, scale=0.85, detailed=False)
        add_universal_wool_bundle(ss[1], sx - 0.175, sy - 0.135, z_secondary, yaw_deg=4.0, scale=0.85, detailed=False)
        add_universal_wool_bundle(ss[2], sx + 0.175, sy - 0.135, z_secondary, yaw_deg=-5.0, scale=0.85, detailed=False)
        add_universal_wool_bundle(ss[3], sx + 0.000, sy + 0.000, z_secondary + 0.188, yaw_deg=86.0, scale=0.84, detailed=False)
    elif tier == 3:
        # T3: 6 fluffy wool bundles (4 base + 2 upper ridge)
        add_universal_wool_bundle(ss[0], sx - 0.182, sy + 0.145, z_secondary, yaw_deg=-3.5, scale=0.87, detailed=False)
        add_universal_wool_bundle(ss[0], sx + 0.182, sy + 0.145, z_secondary, yaw_deg=4.5, scale=0.87, detailed=False)
        add_universal_wool_bundle(ss[1], sx - 0.182, sy - 0.145, z_secondary, yaw_deg=3.0, scale=0.87, detailed=False)
        add_universal_wool_bundle(ss[1], sx + 0.182, sy - 0.145, z_secondary, yaw_deg=-4.0, scale=0.87, detailed=False)
        add_universal_wool_bundle(ss[2], sx + 0.000, sy + 0.135, z_secondary + 0.194, yaw_deg=2.0, scale=0.85, detailed=False)
        add_universal_wool_bundle(ss[3], sx + 0.000, sy - 0.135, z_secondary + 0.194, yaw_deg=-2.5, scale=0.85, detailed=False)
    elif tier == 4:
        # T4: 7 fluffy wool bundles (4 base + 2 mid + 1 apex crown)
        add_universal_wool_bundle(ss[0], sx - 0.186, sy + 0.150, z_secondary, yaw_deg=-3.0, scale=0.88, detailed=False)
        add_universal_wool_bundle(ss[0], sx + 0.186, sy + 0.150, z_secondary, yaw_deg=4.0, scale=0.88, detailed=False)
        add_universal_wool_bundle(ss[1], sx - 0.186, sy - 0.150, z_secondary, yaw_deg=2.5, scale=0.88, detailed=False)
        add_universal_wool_bundle(ss[1], sx + 0.186, sy - 0.150, z_secondary, yaw_deg=-3.5, scale=0.88, detailed=False)
        add_universal_wool_bundle(ss[2], sx + 0.000, sy + 0.140, z_secondary + 0.196, yaw_deg=2.0, scale=0.86, detailed=False)
        add_universal_wool_bundle(ss[2], sx + 0.000, sy - 0.140, z_secondary + 0.196, yaw_deg=-2.0, scale=0.86, detailed=False)
        add_universal_wool_bundle(ss[3], sx + 0.000, sy + 0.000, z_secondary + 0.365, yaw_deg=88.0, scale=0.84, detailed=False)
    else:
        # T5: 9 fluffy wool bundles (6 base in 2x3 grid + 2 mid saddle + 1 proud 3rd-tier apex crown)
        add_universal_wool_bundle(ss[0], sx - 0.176, sy + 0.245, z_secondary, yaw_deg=-2.5, scale=0.84, detailed=False)
        add_universal_wool_bundle(ss[0], sx + 0.176, sy + 0.245, z_secondary, yaw_deg=3.0, scale=0.84, detailed=False)
        add_universal_wool_bundle(ss[0], sx - 0.176, sy + 0.000, z_secondary, yaw_deg=2.0, scale=0.84, detailed=False)
        add_universal_wool_bundle(ss[1], sx + 0.176, sy + 0.000, z_secondary, yaw_deg=-2.0, scale=0.84, detailed=False)
        add_universal_wool_bundle(ss[1], sx - 0.176, sy - 0.245, z_secondary, yaw_deg=3.0, scale=0.84, detailed=False)
        add_universal_wool_bundle(ss[1], sx + 0.176, sy - 0.245, z_secondary, yaw_deg=-3.5, scale=0.84, detailed=False)
        add_universal_wool_bundle(ss[2], sx + 0.000, sy + 0.140, z_secondary + 0.188, yaw_deg=1.5, scale=0.84, detailed=False)
        add_universal_wool_bundle(ss[2], sx + 0.000, sy - 0.140, z_secondary + 0.188, yaw_deg=-1.5, scale=0.84, detailed=False)
        add_universal_wool_bundle(ss[3], sx + 0.000, sy + 0.000, z_secondary + 0.356, yaw_deg=88.0, scale=0.83, detailed=False)

    return sp, ss


# ===========================================================================
# 1. WOOD STORAGE STOCKPILES (`wood_storage_t1..t5`, 3x3 = ±1.46u)
# ===========================================================================

def _ws_smoothstep(e0: float, e1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def _add_full_3x3_dirt_plot(
    pb: PartBuilder,
    accent_centers: Sequence[tuple[float, float]],
    seed: int = 7401,
    accent_hex: str = SAWDUST_PALE,
    accent_strength: float = 0.42,
) -> None:
    """Full 3x3u (±1.46u) Trade Nations–style packed-dirt stockpile plot welding flush to front Dirt Road."""
    midx = pb._mat_idx("Mat_GroundNoOutline_Path")
    coords = (-1.46, -1.36, -1.04, -0.68, -0.32, 0.00, 0.32, 0.68, 1.04, 1.36, 1.46)
    n = len(coords) - 1

    grid = []
    for iy, y in enumerate(coords):
        row = []
        for ix, x in enumerate(coords):
            on_outer = ix == 0 or ix == n or iy == 0 or iy == n
            if on_outer:
                wx, wy = (x * 0.94, y * 0.94) if (ix in (0, n) and iy in (0, n)) else (x, y)
                wz = 0.004
            else:
                wx, wy = x, y
                edge_d = min(1.46 - abs(x), 1.46 - abs(y))
                berm = 0.004 * _ws_smoothstep(0.06, 0.22, edge_d) * _ws_smoothstep(0.55, 0.16, edge_d)
                wz = 0.015 + berm
            row.append(pb.bm.verts.new(Vector((wx, wy, wz))))
        grid.append(row)

    for iy in range(n):
        for ix in range(n):
            v00, v10 = grid[iy][ix], grid[iy][ix + 1]
            v11, v01 = grid[iy + 1][ix + 1], grid[iy + 1][ix]
            cx = 0.25 * (v00.co.x + v10.co.x + v11.co.x + v01.co.x)
            cy = 0.25 * (v00.co.y + v10.co.y + v11.co.y + v01.co.y)
            on_bevel = ix == 0 or ix == n - 1 or iy == 0 or iy == n - 1
            front_road_edge = iy == 0 and abs(cx) < 0.88

            nv = _fbm(cx * 1.45, cy * 1.45, seed + 31, 2)
            acc_t = (
                max(_ws_smoothstep(0.70, 0.12, math.hypot(cx - sx, cy - sy)) for sx, sy in accent_centers)
                if accent_centers
                else 0.0
            )

            if front_road_edge:
                col = DIRT_CENTER_A
            elif on_bevel:
                col = lerp_hex("#6E7D4A", DIRT_EDGE_WARM, 0.68)
            else:
                base = lerp_hex(DIRT_MID_EARTH, DIRT_SUN_CENTER, nv)
                edge_dist = min(1.42 - abs(cx), 1.42 - abs(cy))
                col = lerp_hex(base, DIRT_EDGE_WARM, _ws_smoothstep(0.32, 0.04, edge_dist) * 0.42)
                entry_t = _ws_smoothstep(-0.35, -1.38, cy) * _ws_smoothstep(0.84, 0.12, abs(cx))
                col = lerp_hex(col, DIRT_CENTER_A, entry_t * 0.48)
                if acc_t > 0.05:
                    col = lerp_hex(col, accent_hex, acc_t * accent_strength)

            cid = pb._color_id(col, jitter=0.009)
            for tri in ((v00, v10, v11), (v00, v11, v01)):
                try:
                    f = pb.bm.faces.new(tri)
                except ValueError:
                    continue
                f.material_index = midx
                f[pb.color_layer] = cid
                f.normal_update()
                if f.normal.z < 0.0:
                    f.normal_flip()


def _add_loose_individual_log_border(pb: PartBuilder, seed: int = 8001) -> None:
    """Loose border made of 11 individual logs along the ±1.32u boundaries with a wide front road entry."""
    rng = random.Random(seed)
    z0 = 0.015
    raw_logs = (
        # North edge (3 loose individual logs)
        (-1.28,  1.31, -0.48,  1.33, 0.074, 0),
        (-0.38,  1.32,  0.40,  1.30, 0.072, 2),
        ( 0.50,  1.33,  1.28,  1.29, 0.076, 1),
        # West edge (3 loose individual logs)
        (-1.32,  1.18, -1.30,  0.38, 0.074, 3),
        (-1.33,  0.26, -1.29, -0.48, 0.072, 1),
        (-1.31, -0.60, -1.33, -1.22, 0.068, 0),
        # East edge (3 loose individual logs)
        ( 1.32,  1.16,  1.30,  0.36, 0.074, 2),
        ( 1.31,  0.24,  1.34, -0.50, 0.072, 0),
        ( 1.30, -0.62,  1.32, -1.22, 0.068, 3),
        # Short loose front wing logs framing the centered road entry
        (-1.22, -1.31, -0.64, -1.33, 0.066, 2),
        ( 0.64, -1.32,  1.22, -1.30, 0.066, 1),
    )
    for x0, y0, x1, y1, r, bidx in raw_logs:
        j = rng.uniform(-0.015, 0.015)
        pb.add_round_log(
            (x0 + j, y0 - j, z0 + r * 0.84),
            (x1 - j, y1 + j, z0 + r * 0.84),
            r,
            "Mat_Prop_Log",
            WOOD_BARK_TONES[bidx % len(WOOD_BARK_TONES)],
            LOG_CUT_END,
            sides=7,
        )


def _add_small_wood_pyramid_stack(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    base_count: int = 4,
    r: float = 0.058,
    length: float = 0.64,
    yaw_deg: float = 0.0,
    seed_offset: int = 0,
) -> None:
    """Neat stacked small-wood pyramid (4-3-2-1 = 10 logs) using Logging Camp's `add_yard_timber_log`."""
    a = math.radians(yaw_deg)
    ca, sa = math.cos(a), math.sin(a)
    step_x = r * 2.04
    step_z = r * 1.72
    idx = seed_offset
    for row in range(base_count):
        cnt = base_count - row
        z_row = z0 + row * step_z
        for k in range(cnt):
            lx = (k - 0.5 * (cnt - 1)) * step_x
            wx = cx + lx * ca
            wy = cy + lx * sa
            l_var = length + (((idx * 7) % 5) - 2) * 0.008
            add_universal_wood_log(
                pb,
                wx,
                wy,
                z_row,
                yaw_deg=90.0 + yaw_deg,
                length=l_var,
                r=r,
                bark_hex=WOOD_BARK_TONES[idx % len(WOOD_BARK_TONES)],
            )
            idx += 1


def build_wood_storage_t1(out_dir: str) -> AssetExportRecord:
    """t1 (Locked): Full 3x3u dirt stockpile + loose individual-log border + 4 neat small-wood pyramids on bare dirt."""
    clear_scene()
    pb = PartBuilder(seed=8001)

    bays = (
        ( 0.56,  0.54, 0.0, 0),   # Stock_Primary_1: Back-Right neat 10-log pyramid directly on dirt
        (-0.56,  0.54, 0.0, 3),   # Stock_Primary_2: Back-Left neat 10-log pyramid directly on dirt
        ( 0.56, -0.46, 0.0, 1),   # Stock_Primary_3: Front-Right neat 10-log pyramid directly on dirt
        (-0.56, -0.46, 0.0, 2),   # Stock_Primary_4: Front-Left neat 10-log pyramid directly on dirt
    )
    _add_full_3x3_dirt_plot(pb, tuple((b[0], b[1]) for b in bays), seed=8001)
    _add_loose_individual_log_border(pb, seed=8001)

    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=840)
    for stage_i, (bx, by, yaw, off) in enumerate(bays):
        # Rest directly on packed dirt (z0 = 0.014, zero sleepers, zero side bars, zero extra props)
        _add_small_wood_pyramid_stack(
            sp[stage_i],
            bx,
            by,
            0.014,
            base_count=4,
            r=0.058,
            length=0.64,
            yaw_deg=yaw,
            seed_offset=off,
        )

    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T1_Body", smooth_angle_deg=30.0, bake_ground_ao=True)
    finalize_stock_builders(sp, "Stock_Primary")
    return export_glb_and_record(out_dir, "wood_storage_t1", "building", footprint=(3, 3))



def build_wood_storage_t2(out_dir: str) -> AssetExportRecord:
    """t2: 100% open-air bare-dirt yard with squared dark-oak border timbers (z<=0.12u), ground sleepers, logs & milled lumber, 1 low lantern."""
    clear_scene()
    pb = PartBuilder(seed=8002)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.56, 0.12)
    sec_xy = (0.56, 0.12)
    _add_full_3x3_dirt_plot(pb, (pri_xy, sec_xy), seed=8002)

    # Tidy notched squared dark-oak ground border timbers along ±1.30u (z <= 0.12u, centered front entry -0.58..+0.58)
    z0 = 0.015
    bh = 0.086
    pb.add_box((0.0, 1.30, z0 + bh * 0.5), (2.68, 0.12, bh), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
    pb.add_box((-1.30, 0.0, z0 + bh * 0.5), (0.12, 2.68, bh), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
    pb.add_box((1.30, 0.0, z0 + bh * 0.5), (0.12, 2.68, bh), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
    pb.add_box((-0.94, -1.30, z0 + bh * 0.5), (0.74, 0.12, bh), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((0.94, -1.30, z0 + bh * 0.5), (0.74, 0.12, bh), "Mat_Arch_Timber", DARK_OAK)
    for cx, cy in ((-1.30, 1.30), (1.30, 1.30), (-1.30, -1.30), (1.30, -1.30), (-0.58, -1.30), (0.58, -1.30)):
        pb.add_box((cx, cy, z0 + 0.050), (0.15, 0.15, 0.100), "Mat_Arch_Timber", DARK_OAK)

    # Neat dark-oak ground sleepers + chock blocks under Left Bay logs & slatted sleeper pallet under Right Bay lumber
    for sy in (-0.26, 0.26):
        pb.add_box((pri_xy[0], pri_xy[1] + sy, z0 + 0.030), (0.86, 0.105, 0.060), "Mat_Arch_Timber", DARK_OAK)
        for sx_ch in (-0.39, 0.39):
            pb.add_box((pri_xy[0] + sx_ch, pri_xy[1] + sy, z0 + 0.076), (0.070, 0.105, 0.034), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
        pb.add_box((sec_xy[0], sec_xy[1] + sy, z0 + 0.030), (0.84, 0.105, 0.060), "Mat_Arch_Timber", DARK_OAK)
    for k in range(5):
        sx = sec_xy[0] - 0.32 + k * 0.16
        pb.add_box((sx, sec_xy[1], z0 + 0.074), (0.115, 0.76, 0.028), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)

    _add_low_corner_post_lantern(
        pb, em, sockets, "light_lantern_01", 0.62, -1.28, z0, top_z=0.98, arm_dx=-0.10, arm_dy=-0.05
    )

    sp, ss = _populate_wood_storage_stocks(z0 + 0.060, z0 + 0.088, tier=2, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T2_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("WoodStorage_T2_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wood_storage_t2", "building", footprint=(3, 3))


def build_wood_storage_t3(out_dir: str) -> AssetExportRecord:
    """t3: 100% open-air yard + canonical Option 2A fence (±1.25u) + open-sky upright side retention racks (z<=0.92u) + 2 low fencepost lanterns."""
    clear_scene()
    pb = PartBuilder(seed=8003)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.56, 0.16)
    sec_xy = (0.56, 0.16)
    _add_full_3x3_dirt_plot(pb, (pri_xy, sec_xy), seed=8003)
    _add_canonical_3x3_perimeter_fence(pb, z0=0.012, with_riverstone_blocks=False)

    z0 = 0.015
    z_pri = _add_wood_retention_rack(pb, pri_xy[0], pri_xy[1], z0, w=0.86, d=0.84, rail_h=0.76, iron_braced=False, slatted_floor=False)
    z_sec = _add_wood_retention_rack(pb, sec_xy[0], sec_xy[1], z0, w=0.84, d=0.82, rail_h=0.76, iron_braced=False, slatted_floor=True)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.25, z0, top_z=0.98, arm_dx=0.09, arm_dy=-0.06, with_stone_foot=False)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.25, z0, top_z=0.98, arm_dx=-0.09, arm_dy=-0.06, with_stone_foot=False)

    sp, ss = _populate_wood_storage_stocks(z_pri, z_sec, tier=3, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T3_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("WoodStorage_T3_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wood_storage_t3", "building", footprint=(3, 3))


def build_wood_storage_t4(out_dir: str) -> AssetExportRecord:
    """t4: 100% open-air stone-curbed yard + flagstone front apron + riverstone-anchored Option 2A fence + iron-strapped log cradles & raised lumber skids."""
    clear_scene()
    pb = PartBuilder(seed=8004)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.56, 0.18)
    sec_xy = (0.56, 0.18)
    _add_full_3x3_dirt_plot(pb, (pri_xy, sec_xy), seed=8004)
    _add_cobble_storage_apron(pb, -0.84, 0.84, -1.41, -0.55, z0=0.016, nx=5, ny=3, seed=804)

    z0 = 0.015
    _add_dressed_curb_run(pb, (-1.26, 1.26), (1.26, 1.26), z0=z0, count=7, height=0.088, seed=41)
    _add_dressed_curb_run(pb, (-1.26, -1.26), (-1.26, 1.26), z0=z0, count=7, height=0.088, seed=43)
    _add_dressed_curb_run(pb, (1.26, -1.26), (1.26, 1.26), z0=z0, count=7, height=0.088, seed=45)
    _add_canonical_3x3_perimeter_fence(pb, z0=z0, with_riverstone_blocks=True)

    # Heavy dark-oak & forged-iron-strapped open-sky log cradle (Left) & raised timber lumber skid (Right)
    for sy in (-0.30, 0.30):
        pb.add_box((pri_xy[0], pri_xy[1] + sy, z0 + 0.024), (0.90, 0.16, 0.048), "Mat_Arch_Stone", FIELDSTONE_RIVER_TONES[0])
        pb.add_box((sec_xy[0], sec_xy[1] + sy, z0 + 0.032), (0.88, 0.16, 0.064), "Mat_Arch_Stone", FIELDSTONE_RIVER_TONES[1])
    z_pri = _add_wood_retention_rack(pb, pri_xy[0], pri_xy[1], z0 + 0.046, w=0.88, d=0.88, rail_h=0.77, iron_braced=True, slatted_floor=False)
    z_sec = _add_wood_retention_rack(pb, sec_xy[0], sec_xy[1], z0 + 0.062, w=0.86, d=0.84, rail_h=0.74, iron_braced=True, slatted_floor=True)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.25, z0 + 0.11, top_z=1.02, arm_dx=0.09, arm_dy=-0.06, with_stone_foot=False)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.25, z0 + 0.11, top_z=1.02, arm_dx=-0.09, arm_dy=-0.06, with_stone_foot=False)

    sp, ss = _populate_wood_storage_stocks(z_pri, z_sec, tier=4, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T4_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("WoodStorage_T4_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wood_storage_t4", "building", footprint=(3, 3))


def build_wood_storage_t5(out_dir: str) -> AssetExportRecord:
    """t5: 100% open-sky master village lumberyard — full flagstone floor, low mossy stone & twin-rail border (z<=0.62u), stone & iron retention racks (z<=0.96u), 2 bollard lanterns."""
    clear_scene()
    pb = PartBuilder(seed=8005)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.56, 0.18)
    sec_xy = (0.56, 0.18)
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
    z_pri = _add_wood_retention_rack(
        pb, pri_xy[0], pri_xy[1], z0, w=0.88, d=0.90, rail_h=0.73, iron_braced=True, stone_plinth=True, slatted_floor=False
    )
    z_sec = _add_wood_retention_rack(
        pb, sec_xy[0], sec_xy[1], z0, w=0.86, d=0.86, rail_h=0.72, iron_braced=True, stone_plinth=True, slatted_floor=True
    )

    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_01", -0.62, -1.25, z0=0.024, stone_pier_h=0.25)
    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_02", 0.62, -1.25, z0=0.024, stone_pier_h=0.25)

    sp, ss = _populate_wood_storage_stocks(z_pri, z_sec, tier=5, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WoodStorage_T5_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("WoodStorage_T5_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wood_storage_t5", "building", footprint=(3, 3))


# ===========================================================================
# 2. STONE STORAGE STOCKPILES (`stone_storage_t1..t5`, 3x3 = ±1.46u)
# ===========================================================================

STONE_GRIT_DUST = "#9E9B91"
PEBBLE_BORDER_TONES = ("#747F87", "#859098", "#6B747B", "#939DA4", "#8C897F", "#7D8387")


def _add_low_flat_pebble(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    rx: float,
    ry: float,
    h: float,
    *,
    yaw_deg: float = 0.0,
    hex_color: str = "#859098",
    seed: int = 1,
) -> None:
    """Calm, low, weathered river/quarry pebble (6-sided flat-topped — NEVER spiky!)."""
    rng = random.Random(seed)
    midx = pb._mat_idx("Mat_Rock_Stone")
    cid = pb._color_id(hex_color, jitter=0.012)
    a_yaw = math.radians(yaw_deg)
    ca, sa = math.cos(a_yaw), math.sin(a_yaw)
    sides = 6

    angles = [(math.tau * i) / sides + rng.uniform(-0.14, 0.14) for i in range(sides)]
    rfacs = [rng.uniform(0.86, 1.14) for _ in range(sides)]
    top_sx = rng.uniform(-0.08, 0.08) * rx
    top_sy = rng.uniform(-0.08, 0.08) * ry

    def mv(lx: float, ly: float, lz: float):
        return pb.bm.verts.new(Vector((cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, lz)))

    r_bot, r_mid, r_top = [], [], []
    for ang, rf in zip(angles, rfacs):
        ux, uy = math.cos(ang), math.sin(ang)
        r_bot.append(mv(ux * rx * rf * 0.92, uy * ry * rf * 0.92, z0 - 0.004))
        r_mid.append(mv(ux * rx * rf * 1.03, uy * ry * rf * 1.03, z0 + h * 0.52))
        r_top.append(mv(top_sx + ux * rx * rf * 0.66, top_sy + uy * ry * rf * 0.66, z0 + h))
    v_top_c = mv(top_sx, top_sy, z0 + h * 1.04)
    v_bot_c = mv(0.0, 0.0, z0 - 0.004)

    def face(vs):
        try:
            f = pb.bm.faces.new(vs)
        except ValueError:
            return
        f.material_index = midx
        f[pb.color_layer] = cid
        f.normal_update()

    for i in range(sides):
        j = (i + 1) % sides
        face((r_bot[i], r_bot[j], r_mid[j], r_mid[i]))
        face((r_mid[i], r_mid[j], r_top[j], r_top[i]))
        face((v_top_c, r_top[i], r_top[j]))
        face((v_bot_c, r_bot[j], r_bot[i]))


def _add_small_pebble_border(pb: PartBuilder, seed: int = 8601) -> None:
    """
    Loose, organic border of smaller weathered pebbles lining the ±1.34u perimeter edges,
    with varied small pebble clusters and a wide open centered road entrance (-0.64..+0.64).
    """
    rng = random.Random(seed)
    z0 = 0.012
    idx = 0

    def place_pebble_run(p0: tuple[float, float], p1: tuple[float, float], count: int) -> None:
        nonlocal idx
        x0, y0 = p0
        x1, y1 = p1
        dx, dy = x1 - x0, y1 - y0
        seg_len = max(1e-4, math.hypot(dx, dy))
        ux, uy = dx / seg_len, dy / seg_len
        nx, ny = -uy, ux
        base_yaw = math.degrees(math.atan2(uy, ux))

        for k in range(count):
            t = (k + 0.5) / count + rng.uniform(-0.028, 0.028)
            t = max(0.02, min(0.98, t))
            off_n = rng.uniform(-0.048, 0.048)
            px = x0 + dx * t + nx * off_n
            py = y0 + dy * t + ny * off_n
            # Primary small pebble
            rx = rng.uniform(0.072, 0.112)
            ry = rng.uniform(0.052, 0.080)
            h = rng.uniform(0.040, 0.066)
            _add_low_flat_pebble(
                pb,
                px,
                py,
                z0,
                rx,
                ry,
                h,
                yaw_deg=base_yaw + rng.uniform(-24.0, 24.0),
                hex_color=PEBBLE_BORDER_TONES[idx % len(PEBBLE_BORDER_TONES)],
                seed=seed + idx * 13,
            )
            idx += 1
            # Occasional tiny companion pebble tucked naturally beside it (adds organic gravel-edge texture!)
            if k % 2 == 0:
                sgn = 1.0 if (k % 4 == 0) else -1.0
                sx = px + ux * rng.uniform(-0.07, 0.07) + nx * sgn * rng.uniform(0.055, 0.088)
                sy = py + uy * rng.uniform(-0.07, 0.07) + ny * sgn * rng.uniform(0.055, 0.088)
                if abs(sx) <= 1.39 and abs(sy) <= 1.39:
                    _add_low_flat_pebble(
                        pb,
                        sx,
                        sy,
                        z0,
                        rng.uniform(0.044, 0.068),
                        rng.uniform(0.038, 0.056),
                        rng.uniform(0.028, 0.046),
                        yaw_deg=rng.uniform(0.0, 180.0),
                        hex_color=PEBBLE_BORDER_TONES[(idx + 2) % len(PEBBLE_BORDER_TONES)],
                        seed=seed + idx * 19,
                    )
                    idx += 1

    # North, West, East full perimeter edges + short Front wings flanking the wide road entrance
    place_pebble_run((-1.32,  1.33), ( 1.32,  1.33), count=11)
    place_pebble_run((-1.33,  1.22), (-1.33, -1.24), count=10)
    place_pebble_run(( 1.33,  1.22), ( 1.33, -1.24), count=10)
    place_pebble_run((-1.26, -1.33), (-0.64, -1.33), count=3)
    place_pebble_run(( 0.64, -1.33), ( 1.26, -1.33), count=3)


def build_stone_storage_t1(out_dir: str) -> AssetExportRecord:
    """t1 (Locked): Full 3x3u dirt stockpile + smaller pebbles lining perimeter + 4 neat split-stone stacks on bare dirt."""
    clear_scene()
    pb = PartBuilder(seed=8601)

    bays = (
        ( 0.56,  0.54, 0),   # Stock_Primary_1: Back-Right neat split-stone stack directly on dirt
        (-0.56,  0.54, 2),   # Stock_Primary_2: Back-Left neat split-stone stack directly on dirt
        ( 0.56, -0.46, 1),   # Stock_Primary_3: Front-Right neat split-stone stack directly on dirt
        (-0.56, -0.46, 3),   # Stock_Primary_4: Front-Left neat split-stone stack directly on dirt
    )
    _add_full_3x3_dirt_plot(
        pb,
        tuple((b[0], b[1]) for b in bays),
        seed=8601,
        accent_hex=STONE_GRIT_DUST,
        accent_strength=0.45,
    )
    _add_small_pebble_border(pb, seed=8601)

    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=880)
    for stage_i, (bx, by, off) in enumerate(bays):
        add_universal_raw_boulder_cluster(sp[stage_i], bx, by, z0=0.014, scale=0.88, seed_offset=off)

    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T1_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    finalize_stock_builders(sp, "Stock_Primary")
    return export_glb_and_record(out_dir, "stone_storage_t1", "building", footprint=(3, 3))



def build_stone_storage_t2(out_dir: str) -> AssetExportRecord:
    """t2: 100% open-air bare-dirt yard edged with low dressed slate-buff curb stones (z<=0.11u), quarry stone & pale ashlar on timber sleepers, 1 low lantern."""
    clear_scene()
    pb = PartBuilder(seed=8602)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.56, 0.12)
    sec_xy = (0.56, 0.12)
    _add_full_3x3_dirt_plot(pb, (pri_xy, sec_xy), seed=8602, accent_hex=STONE_GRIT_DUST, accent_strength=0.45)

    z0 = 0.014
    _add_dressed_curb_run(pb, (-1.30, 1.30), (1.30, 1.30), z0=z0, count=8, height=0.092, seed=61)
    _add_dressed_curb_run(pb, (-1.30, -1.30), (-1.30, 1.30), z0=z0, count=8, height=0.092, seed=63)
    _add_dressed_curb_run(pb, (1.30, -1.30), (1.30, 1.30), z0=z0, count=8, height=0.092, seed=65)
    _add_dressed_curb_run(pb, (-1.28, -1.30), (-0.58, -1.30), z0=z0, count=3, height=0.092, seed=67)
    _add_dressed_curb_run(pb, (0.58, -1.30), (1.28, -1.30), z0=z0, count=3, height=0.092, seed=69)

    # Sturdy timber sleepers & chamfered slate bedding pad under Primary split-stone & Secondary pale ashlar stacks
    _add_cobble_storage_apron(pb, pri_xy[0] - 0.44, pri_xy[0] + 0.44, pri_xy[1] - 0.38, pri_xy[1] + 0.38, z0=z0, nx=4, ny=3, seed=862)
    for bx_s, by_s in (pri_xy, sec_xy):
        for sy in (-0.23, 0.23):
            pb.add_box((bx_s, by_s + sy, z0 + 0.036), (0.84, 0.105, 0.048), "Mat_Arch_Timber", DARK_OAK)
    for k in range(4):
        pb.add_box((sec_xy[0] - 0.30 + k * 0.20, sec_xy[1], z0 + 0.072), (0.135, 0.68, 0.026), "Mat_Arch_Timber", MILLED_CEDAR_MID)

    _add_low_corner_post_lantern(
        pb, em, sockets, "light_lantern_01", 0.62, -1.28, z0, top_z=0.98, arm_dx=-0.10, arm_dy=-0.05
    )

    sp, ss = _populate_stone_storage_stocks(z0 + 0.060, z0 + 0.085, tier=2, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T2_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    em.to_object("StoneStorage_T2_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_storage_t2", "building", footprint=(3, 3))


def build_stone_storage_t3(out_dir: str) -> AssetExportRecord:
    """t3: 100% open-air yard + canonical Option 2A wooden fence (±1.25u) + low notched open-top box-cribs (z<=0.36u) + 2 low fencepost lanterns."""
    clear_scene()
    pb = PartBuilder(seed=8603)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.56, 0.16)
    sec_xy = (0.56, 0.16)
    _add_full_3x3_dirt_plot(pb, (pri_xy, sec_xy), seed=8603, accent_hex=STONE_GRIT_DUST, accent_strength=0.45)
    _add_canonical_3x3_perimeter_fence(pb, z0=0.012, with_riverstone_blocks=False)

    z0 = 0.015
    z_pri = _add_timber_box_crib(pb, pri_xy[0], pri_xy[1], z0, w=0.90, d=0.84, crib_h=0.24, slatted_floor=False, iron_cornered=False)
    z_sec = _add_timber_box_crib(pb, sec_xy[0], sec_xy[1], z0, w=0.90, d=0.80, crib_h=0.24, slatted_floor=True, iron_cornered=False)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.25, z0, top_z=0.98, arm_dx=0.09, arm_dy=-0.06, with_stone_foot=False)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.25, z0, top_z=0.98, arm_dx=-0.09, arm_dy=-0.06, with_stone_foot=False)

    sp, ss = _populate_stone_storage_stocks(z_pri, z_sec, tier=3, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T3_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    em.to_object("StoneStorage_T3_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_storage_t3", "building", footprint=(3, 3))


def build_stone_storage_t4(out_dir: str) -> AssetExportRecord:
    """t4: 100% open-air earth yard + flagstone front apron + mossy dry-stone dwarf-wall (wall_h=0.44u) + iron-cornered stone pallet cribs + 2 low stone-pier lanterns."""
    clear_scene()
    pb = PartBuilder(seed=8604)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.56, 0.18)
    sec_xy = (0.56, 0.18)
    _add_full_3x3_dirt_plot(pb, (pri_xy, sec_xy), seed=8604, accent_hex=STONE_GRIT_DUST, accent_strength=0.45)
    _add_cobble_storage_apron(pb, -0.84, 0.84, -1.41, -0.55, z0=0.016, nx=5, ny=3, seed=864)

    z0 = 0.015
    f = 1.25
    _add_mossy_stone_wall_run(pb, (-f, f), (f, f), z0=z0, wall_h=0.44, seed=21, end_piers=(True, True), with_moss=True)
    _add_mossy_stone_wall_run(pb, (-f, -f), (-f, f), z0=z0, wall_h=0.44, seed=23, end_piers=(True, False), with_moss=True)
    _add_mossy_stone_wall_run(pb, (f, -f), (f, f), z0=z0, wall_h=0.44, seed=25, end_piers=(True, False), with_moss=True)
    _add_mossy_stone_wall_run(pb, (-f, -f), (-0.58, -f), z0=z0, wall_h=0.44, seed=27, end_piers=(False, True), with_moss=True)
    _add_mossy_stone_wall_run(pb, (0.58, -f), (f, -f), z0=z0, wall_h=0.44, seed=29, end_piers=(True, False), with_moss=True)

    z_pri = _add_timber_box_crib(pb, pri_xy[0], pri_xy[1], z0, w=0.92, d=0.86, crib_h=0.23, slatted_floor=True, iron_cornered=True)
    z_sec = _add_timber_box_crib(pb, sec_xy[0], sec_xy[1], z0, w=0.90, d=0.82, crib_h=0.23, slatted_floor=True, iron_cornered=True)

    # 2 low stone-pier lanterns mounted directly atop the twin front entry stone piers (±0.58, -1.25)
    for idx_l, lx in enumerate((-0.58, 0.58), start=1):
        pier_top = z0 + 0.44 + 0.11
        pb.add_frustum((lx, -f, pier_top + 0.08), 0.055, 0.042, 0.16, 6, "Mat_Prop_Iron", WROUGHT_IRON_HEX)
        pb.add_lantern(em, sockets, f"light_lantern_0{idx_l}", (lx, -f, pier_top + 0.28), iron_hex=WROUGHT_IRON_HEX, scale=0.76)

    sp, ss = _populate_stone_storage_stocks(z_pri, z_sec, tier=4, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T4_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    em.to_object("StoneStorage_T4_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_storage_t4", "building", footprint=(3, 3))


def build_stone_storage_t5(out_dir: str) -> AssetExportRecord:
    """t5: 100% open-sky master village stone yard — full flagstone floor, dressed stone & dark-oak cap-rail border (z<=0.50u) w/ carved bollards, stone & heavy-oak pallet plinths (z=0.14u), 2 bollard lanterns."""
    clear_scene()
    pb = PartBuilder(seed=8605)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.56, 0.18)
    sec_xy = (0.56, 0.18)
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

    # Twin low dressed-stone & heavy-oak pallet plinths (z_stack = 0.14u) with forged-iron corner chocks
    z0 = 0.030
    for bx_p, by_p in (pri_xy, sec_xy):
        pb.add_box((bx_p, by_p, z0 + 0.032), (0.94, 0.88, 0.064), "Mat_Arch_Stone", DRESSED_STONE_CAP, bevel=0.015)
        for sy in (-0.28, 0.28):
            pb.add_box((bx_p, by_p + sy, z0 + 0.088), (0.90, 0.11, 0.046), "Mat_Arch_Timber", DARK_OAK)
        for sx in (-0.43, 0.43):
            for sy in (-0.40, 0.40):
                pb.add_box((bx_p + sx, by_p + sy, z0 + 0.125), (0.075, 0.075, 0.12), "Mat_Prop_Iron", WROUGHT_IRON_HEX)
    z_stack = 0.140

    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_01", -0.62, -1.25, z0=0.024, stone_pier_h=0.26)
    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_02", 0.62, -1.25, z0=0.024, stone_pier_h=0.26)

    sp, ss = _populate_stone_storage_stocks(z_stack, z_stack, tier=5, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("StoneStorage_T5_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    em.to_object("StoneStorage_T5_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_storage_t5", "building", footprint=(3, 3))


# ===========================================================================
# 3. WHEAT & WOOL STORAGE STOCKPILES (`wheat_storage_t1..t5`, 3x3 = ±1.46u)
# ===========================================================================

CHAFF_GOLD_DUST = "#D3B260"


def _add_neat_hay_bale_stack(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float = 0.014,
    *,
    seed_offset: int = 0,
) -> None:
    """Neat 6-bale golden Hay Bale stack (3 base + 2 mid + 1 crown) using `add_universal_wheat_bale`."""
    bl, bw, bh = 0.39, 0.205, 0.165
    for k, (ox, yaw) in enumerate(((-0.212, 91.5), (0.000, 89.2), (0.212, 90.8))):
        add_universal_wheat_bale(
            pb,
            cx + ox,
            cy,
            z0,
            length=bl,
            width=bw,
            height=bh,
            yaw_deg=yaw,
            color_idx=(k + seed_offset) % len(HAY_BALE_TONES),
        )
    z1 = z0 + bh - 0.004
    for k, (ox, yaw) in enumerate(((-0.106, 88.8), (0.106, 91.4))):
        add_universal_wheat_bale(
            pb,
            cx + ox,
            cy,
            z1,
            length=bl * 0.98,
            width=bw,
            height=bh,
            yaw_deg=yaw,
            color_idx=(k + seed_offset + 2) % len(HAY_BALE_TONES),
        )
    z2 = z1 + bh - 0.004
    add_universal_wheat_bale(
        pb,
        cx,
        cy,
        z2,
        length=bl * 0.96,
        width=bw,
        height=bh,
        yaw_deg=90.5 if seed_offset % 2 == 0 else 89.0,
        color_idx=(seed_offset + 1) % len(HAY_BALE_TONES),
    )


def build_wheat_storage_t1(out_dir: str) -> AssetExportRecord:
    """t1 (Locked): Plain borderless 3x3u dirt stockpile + 4 neat bare-ground golden Hay Bale stacks."""
    clear_scene()
    pb = PartBuilder(seed=9101)

    bays = (
        ( 0.60,  0.54, 0),   # Stock_Primary_1: Back-Right neat 6-bale stack on plain dirt
        (-0.60,  0.54, 2),   # Stock_Primary_2: Back-Left neat 6-bale stack on plain dirt
        ( 0.60, -0.50, 1),   # Stock_Primary_3: Front-Right neat 6-bale stack on plain dirt
        (-0.60, -0.50, 3),   # Stock_Primary_4: Front-Left neat 6-bale stack on plain dirt
    )
    _add_full_3x3_dirt_plot(
        pb,
        tuple((b[0], b[1]) for b in bays),
        seed=9101,
        accent_hex=CHAFF_GOLD_DUST,
        accent_strength=0.40,
    )

    sp = create_isolated_stock_builders("Stock_Primary", 4, base_seed=910)
    for stage_i, (bx, by, off) in enumerate(bays):
        _add_neat_hay_bale_stack(sp[stage_i], bx, by, z0=0.014, seed_offset=off)

    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WheatStorage_T1_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    finalize_stock_builders(sp, "Stock_Primary")
    return export_glb_and_record(out_dir, "wheat_storage_t1", "building", footprint=(3, 3))



def build_wheat_storage_t2(out_dir: str) -> AssetExportRecord:
    """t2: 100% open-air borderless bare-dirt yard with low slatted honey-cedar duckboards (z=0.08u), golden wheat & snowy wool stacks, 1 low lantern."""
    clear_scene()
    pb = PartBuilder(seed=9102)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.56, 0.12)
    sec_xy = (0.56, 0.12)
    _add_full_3x3_dirt_plot(pb, (pri_xy, sec_xy), seed=9102, accent_hex=CHAFF_GOLD_DUST, accent_strength=0.40)

    # Low slatted honey-cedar duckboards (z_top = 0.080u) keeping wheat bales/sacks & wool bales dry
    z0 = 0.015
    for bx_d, by_d in (pri_xy, sec_xy):
        for sy in (-0.28, 0.28):
            pb.add_box((bx_d, by_d + sy, z0 + 0.018), (0.90, 0.09, 0.036), "Mat_Arch_Timber", DARK_OAK)
        for k in range(6):
            sx = bx_d - 0.38 + k * (0.76 / 5.0)
            pb.add_box((sx, by_d, z0 + 0.0505), (0.108, 0.78, 0.029), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)

    _add_low_corner_post_lantern(
        pb, em, sockets, "light_lantern_01", 0.92, -1.16, z0, top_z=0.98, arm_dx=-0.10, arm_dy=-0.05
    )

    sp, ss = _populate_wheat_storage_stocks(0.080, 0.080, tier=2, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WheatStorage_T2_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("WheatStorage_T2_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wheat_storage_t2", "building", footprint=(3, 3))


def build_wheat_storage_t3(out_dir: str) -> AssetExportRecord:
    """t3: 100% open-air yard + canonical Option 2A wooden fence (±1.25u) + raised milled-cedar slatted granary deck (z=0.14u) & low side/divider rails (z<=0.44u)."""
    clear_scene()
    pb = PartBuilder(seed=9103)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.54, 0.18)
    sec_xy = (0.54, 0.18)
    _add_full_3x3_dirt_plot(pb, (pri_xy, sec_xy), seed=9103, accent_hex=CHAFF_GOLD_DUST, accent_strength=0.40)
    _add_canonical_3x3_perimeter_fence(pb, z0=0.012, with_riverstone_blocks=False)

    # Raised milled-cedar slatted granary deck (z_deck = 0.140u) + low timber side, rear & center-divider rails (z <= 0.44u)
    z0 = 0.015
    for fx_p in (-0.96, 0.0, 0.96):
        for fy_p in (-0.24, 0.74):
            pb.add_box((fx_p, fy_p, z0 + 0.044), (0.15, 0.15, 0.088), "Mat_Arch_Stone", SLATE_STONE_PALETTE[1])
    pb.add_box((0.0, 0.25, z0 + 0.095), (2.06, 1.08, 0.024), "Mat_Arch_Timber", DARK_OAK)
    for k in range(10):
        sx = -0.945 + k * 0.21
        pb.add_box((sx, 0.25, 0.128), (0.175, 1.12, 0.024), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT if k % 2 == 0 else MILLED_CEDAR_MID)
    deck_z = 0.140

    for rx in (-1.00, 0.0, 1.00):
        for ry in (-0.26, 0.76):
            pb.add_box((rx, ry, deck_z + 0.135), (0.078, 0.078, 0.27), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
        pb.add_box((rx, 0.25, deck_z + 0.19), (0.048, 1.02, 0.052), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)
    pb.add_box((0.0, 0.76, deck_z + 0.19), (2.00, 0.048, 0.052), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.25, z0, top_z=0.98, arm_dx=0.09, arm_dy=-0.06, with_stone_foot=False)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.25, z0, top_z=0.98, arm_dx=-0.09, arm_dy=-0.06, with_stone_foot=False)

    sp, ss = _populate_wheat_storage_stocks(deck_z, deck_z, tier=3, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WheatStorage_T3_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("WheatStorage_T3_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wheat_storage_t3", "building", footprint=(3, 3))


def build_wheat_storage_t4(out_dir: str) -> AssetExportRecord:
    """t4: 100% open-air stone-curbed yard + flagstone front apron + riverstone-anchored Option 2A fence + elevated riverstone-pier cedar platform (z=0.18u) & low double-slat rails (z<=0.54u)."""
    clear_scene()
    pb = PartBuilder(seed=9104)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.55, 0.20)
    sec_xy = (0.55, 0.20)
    _add_full_3x3_dirt_plot(pb, (pri_xy, sec_xy), seed=9104, accent_hex=CHAFF_GOLD_DUST, accent_strength=0.40)
    _add_cobble_storage_apron(pb, -0.84, 0.84, -1.41, -0.55, z0=0.016, nx=5, ny=3, seed=914)

    z0 = 0.015
    _add_dressed_curb_run(pb, (-1.26, 1.26), (1.26, 1.26), z0=z0, count=7, height=0.088, seed=71)
    _add_dressed_curb_run(pb, (-1.26, -1.26), (-1.26, 1.26), z0=z0, count=7, height=0.088, seed=73)
    _add_dressed_curb_run(pb, (1.26, -1.26), (1.26, 1.26), z0=z0, count=7, height=0.088, seed=75)
    _add_canonical_3x3_perimeter_fence(pb, z0=z0, with_riverstone_blocks=True)

    # Elevated riverstone-pier & honey-cedar dry granary platform (z_deck = 0.180u)
    for fx_p in (-0.98, -0.32, 0.32, 0.98):
        for fy_p in (-0.26, 0.78):
            pb.add_box((fx_p, fy_p, z0 + 0.060), (0.18, 0.18, 0.120), "Mat_Arch_Stone", FIELDSTONE_RIVER_TONES[(int(abs(fx_p * 10)) + int(abs(fy_p * 10))) % 4], bevel=0.015)
    pb.add_box((0.0, 0.26, 0.145), (2.10, 1.14, 0.032), "Mat_Arch_Timber", DARK_OAK)
    for k in range(10):
        sx = -0.96 + k * (1.92 / 9.0)
        pb.add_box((sx, 0.26, 0.168), (0.178, 1.18, 0.024), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT if k % 2 == 0 else MILLED_CEDAR_MID)
    deck_z = 0.180

    # Neat low double-slat cedar retention rails (z <= 0.54u, ZERO roof or shed, open -Y front!)
    for rx in (-1.02, 0.0, 1.02):
        post_h = 0.33 if rx != 0.0 else 0.28
        for ry in (-0.28, 0.80):
            pb.add_box((rx, ry, deck_z + post_h * 0.5), (0.082, 0.082, post_h), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
        for rz_off in (0.12, 0.25):
            if rx == 0.0 and rz_off > 0.20:
                continue
            pb.add_box((rx, 0.26, deck_z + rz_off), (0.048, 1.08, 0.050), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)
    for rz_off in (0.12, 0.25):
        pb.add_box((0.0, 0.80, deck_z + rz_off), (2.04, 0.048, 0.050), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)

    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_01", -0.56, -1.25, z0 + 0.11, top_z=1.02, arm_dx=0.09, arm_dy=-0.06, with_stone_foot=False)
    _add_low_corner_post_lantern(pb, em, sockets, "light_lantern_02", 0.56, -1.25, z0 + 0.11, top_z=1.02, arm_dx=-0.09, arm_dy=-0.06, with_stone_foot=False)

    sp, ss = _populate_wheat_storage_stocks(deck_z, deck_z, tier=4, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WheatStorage_T4_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("WheatStorage_T4_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wheat_storage_t4", "building", footprint=(3, 3))


def build_wheat_storage_t5(out_dir: str) -> AssetExportRecord:
    """t5: 100% open-sky cozy village grain & wool yard — flagstone yard, low mossy fieldstone & honey-cedar twin-rail border (z<=0.58u), twin raised stone-pier & cedar dry platforms (z=0.20u) w/ iron brackets & slatted side cradles (z<=0.62u), 2 bollard lanterns."""
    clear_scene()
    pb = PartBuilder(seed=9105)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    pri_xy = (-0.57, 0.20)
    sec_xy = (0.57, 0.20)
    _add_t5_paved_yard_floor(pb, seed=9105, accent_hex=CHAFF_GOLD_DUST)
    _add_t5_stone_and_rail_border(
        pb,
        z0=0.024,
        plinth_h=0.19,
        post_top_z=0.56,
        twin_rails=True,
        rail_low_hex=MILLED_CEDAR_MID,
        rail_high_hex=MILLED_CEDAR_LIGHT,
        post_hex=DARK_OAK,
        with_moss=True,
        stone_bollards=False,
        seed=915,
    )

    # Twin raised dressed stone-pier & planed-cedar dry platforms (z_deck = 0.20u) + forged-iron brackets & slatted side cradles (z <= 0.62u)
    z_base = 0.030
    deck_z = 0.200
    plat_w, plat_d = 0.92, 1.06
    for bx_p, by_p in (pri_xy, sec_xy):
        for sx_p in (-plat_w * 0.40, plat_w * 0.40):
            for sy_p in (-plat_d * 0.40, plat_d * 0.40):
                pb.add_box((bx_p + sx_p, by_p + sy_p, z_base + 0.058), (0.19, 0.19, 0.116), "Mat_Arch_Stone", FIELDSTONE_RIVER_TONES[0], bevel=0.015)
        pb.add_box((bx_p, by_p, 0.158), (plat_w * 0.96, plat_d * 0.94, 0.032), "Mat_Arch_Timber", DARK_OAK)
        for k in range(5):
            sx = bx_p - plat_w * 0.38 + k * (plat_w * 0.76 / 4.0)
            pb.add_box((sx, by_p, 0.186), (0.155, plat_d, 0.028), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT if k % 2 == 0 else MILLED_CEDAR_MID)

        # Forged-iron corner brackets & low slatted cedar side/back cradles (z_top = 0.585u <= 0.62u, open -Y front!)
        cradle_h = 0.385
        for sx_c in (-plat_w * 0.44, plat_w * 0.44):
            for sy_c in (-plat_d * 0.44, plat_d * 0.44):
                pb.add_box((bx_p + sx_c, by_p + sy_c, deck_z + cradle_h * 0.5), (0.076, 0.076, cradle_h), "Mat_Arch_Timber", HEWN_DARK_TIMBER)
                pb.add_box((bx_p + sx_c, by_p + sy_c, deck_z + 0.035), (0.098, 0.098, 0.055), "Mat_Prop_Iron", WROUGHT_IRON_HEX)
                pb.add_box((bx_p + sx_c, by_p + sy_c, deck_z + cradle_h - 0.025), (0.094, 0.094, 0.036), "Mat_Prop_Iron", WROUGHT_IRON_HEX)
            for rz_c in (0.13, 0.28):
                pb.add_box((bx_p + sx_c, by_p, deck_z + rz_c), (0.045, plat_d * 0.88, 0.052), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)
        for rz_c in (0.13, 0.28):
            pb.add_box((bx_p, by_p + plat_d * 0.44, deck_z + rz_c), (plat_w * 0.88, 0.045, 0.052), "Mat_Arch_Timber", MILLED_CEDAR_LIGHT)

    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_01", -0.62, -1.25, z0=0.024, stone_pier_h=0.25)
    _add_wrought_iron_bollard_lantern(pb, em, sockets, "light_lantern_02", 0.62, -1.25, z0=0.024, stone_pier_h=0.25)

    sp, ss = _populate_wheat_storage_stocks(deck_z, deck_z, tier=5, primary_xy=pri_xy, secondary_xy=sec_xy)
    clamp_pb_footprint(pb, 1.46, 1.46)
    pb.to_object("WheatStorage_T5_Body", smooth_angle_deg=28.0, bake_ground_ao=True)
    em.to_object("WheatStorage_T5_Emissive")
    finalize_stock_builders(sp, "Stock_Primary")
    finalize_stock_builders(ss, "Stock_Secondary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wheat_storage_t5", "building", footprint=(3, 3))



# ===========================================================================
# 4. ALL 7 CANONICAL HAULER CARRY PROPS (`category="carry"`, Villager-Hand Scale)
# ===========================================================================


def build_carry_wood(out_dir: str) -> AssetExportRecord:
    """Compact villager-hand bundle of 3 universal round wood billets (`carry_wood.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=521)
    add_wood_billet(pb, 0.0, -0.062, 0.0, yaw_deg=0.0, bark_hex=WOOD_BARK_TONES[0])
    add_wood_billet(pb, 0.0, 0.062, 0.0, yaw_deg=1.5, bark_hex=WOOD_BARK_TONES[1])
    add_wood_billet(pb, 0.0, 0.0, 0.098, yaw_deg=-1.5, bark_hex=WOOD_BARK_TONES[2])
    pb.to_object("Carry_Wood", smooth_angle_deg=68.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "carry_wood", "carry")


def build_carry_stone(out_dir: str) -> AssetExportRecord:
    """Compact villager-hand pair of universal natural planar-faceted grey boulders (`carry_stone.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=522)
    add_universal_raw_boulder(
        pb,
        -0.04,
        -0.02,
        0.0,
        radius=0.165,
        yaw_deg=18.0,
        shape_idx=0,
        hex_color=RAW_BOULDER_TONES[0],
        mat_name="Mat_Prop_CarryStone",
    )
    add_universal_raw_boulder(
        pb,
        0.11,
        0.05,
        0.0,
        radius=0.115,
        yaw_deg=-42.0,
        shape_idx=2,
        hex_color=RAW_BOULDER_TONES[2],
        mat_name="Mat_Prop_CarryStone",
    )
    pb.to_object("Carry_Stone", smooth_angle_deg=68.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "carry_stone", "carry")


def build_carry_wheat(out_dir: str) -> AssetExportRecord:
    """Compact villager-hand universal blocky rectangular golden wheat bale with twin strings (`carry_wheat.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=523)
    add_universal_wheat_bale(
        pb,
        0.0,
        0.0,
        0.0,
        length=0.38,
        width=0.23,
        height=0.20,
        yaw_deg=3.0,
        mat_wheat="Mat_Prop_CarryWheat",
    )
    pb.to_object("Carry_Wheat", smooth_angle_deg=68.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "carry_wheat", "carry")


def build_carry_milled_lumber(out_dir: str) -> AssetExportRecord:
    """Compact villager-hand universal twin-strapped planed golden-cedar plank bundle (`carry_milled_lumber.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=524)
    add_milled_lumber_bundle(pb, 0.0, 0.0, 0.0, yaw_deg=0.0)
    pb.to_object("Carry_MilledLumber", smooth_angle_deg=68.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "carry_milled_lumber", "carry")


def build_carry_cut_stone(out_dir: str) -> AssetExportRecord:
    """Compact villager-hand universal beveled warm ivory-limestone dressed ashlar block (`carry_cut_stone.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=525)
    add_cut_stone_ashlar(pb, 0.0, 0.0, 0.0, yaw_deg=2.0)
    pb.to_object("Carry_CutStone", smooth_angle_deg=68.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "carry_cut_stone", "carry")


def build_carry_wool(out_dir: str) -> AssetExportRecord:
    """Compact villager-hand universal velvety-smooth fluffy cloud-tufted cinched cream wool bundle (`carry_wool.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=526)
    add_universal_wool_bundle(pb, 0.0, 0.0, 0.0, yaw_deg=4.0, scale=0.88, detailed=True)
    pb.to_object("Carry_Wool", smooth_angle_deg=68.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "carry_wool", "carry")


def build_carry_food(out_dir: str) -> AssetExportRecord:
    """Compact villager-hand universal oak baker's tray with scored golden artisan loaves (`carry_food.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=527)
    add_baked_loaves_tray(pb, 0.0, 0.0, 0.0, yaw_deg=0.0)
    pb.to_object("Carry_Food", smooth_angle_deg=68.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "carry_food", "carry")


# ===========================================================================
# Master Export Entry Point & Self-Verification
# ===========================================================================


def build_tier5_storages_carries(out_dir: str) -> list[AssetExportRecord]:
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
        build_wheat_storage_t1(out_dir),
        build_wheat_storage_t2(out_dir),
        build_wheat_storage_t3(out_dir),
        build_wheat_storage_t4(out_dir),
        build_wheat_storage_t5(out_dir),
        build_carry_wood(out_dir),
        build_carry_stone(out_dir),
        build_carry_wheat(out_dir),
        build_carry_milled_lumber(out_dir),
        build_carry_cut_stone(out_dir),
        build_carry_wool(out_dir),
        build_carry_food(out_dir),
    ]



def _parse_glb_json(filepath: str) -> dict:
    with open(filepath, "rb") as fh:
        magic, version, _total_len = struct.unpack("<4sII", fh.read(12))
        if magic != b"glTF" or version != 2:
            raise AssertionError(f"{filepath}: Invalid GLB header ({magic!r}, v{version})")
        chunk_len, chunk_type = struct.unpack("<I4s", fh.read(8))
        if chunk_type != b"JSON":
            raise AssertionError(f"{filepath}: Expected JSON chunk first")
        return json.loads(fh.read(chunk_len).decode("utf-8"))


def _verify_records(out_dir: str, records: list[AssetExportRecord]) -> None:
    assert len(records) == 22, f"Expected 22 records, got {len(records)}"
    allowed_prefixes = VALID_MAT_PREFIXES + tuple(EMISSIVE_MAT_COLORS.keys())
    required_stocks = [f"Stock_Primary_{i}" for i in range(1, 5)] + [
        f"Stock_Secondary_{i}" for i in range(1, 5)
    ]

    for rec in records:
        glb_path = os.path.join(out_dir, rec.file)
        assert os.path.isfile(glb_path) and os.path.getsize(glb_path) > 256, f"{rec.stem}: Missing GLB"
        gltf = _parse_glb_json(glb_path)
        gltf_mats = [m["name"] for m in gltf.get("materials", [])]
        for mname in gltf_mats:
            assert mname.startswith(allowed_prefixes), f"{rec.stem}: Illegal material '{mname}'"

        for mesh_def in gltf.get("meshes", []):
            for prim in mesh_def.get("primitives", []):
                attrs = prim.get("attributes", {})
                mat_i = prim.get("material")
                mname = gltf_mats[mat_i] if mat_i is not None else ""
                assert "POSITION" in attrs and "NORMAL" in attrs, f"{rec.stem}: Missing POSITION/NORMAL"
                if not mname.startswith("Emissive_"):
                    assert "COLOR_0" in attrs, f"{rec.stem}: Missing COLOR_0 on '{mname}'"

        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]
        assert -0.02 <= bmin[1] <= 0.02, f"{rec.stem}: Ungrounded min_y={bmin[1]}"

        if rec.category == "building":
            assert rec.footprint == [3, 3], f"{rec.stem}: Expected [3, 3] footprint, got {rec.footprint}"
            bare_t1_storage = rec.stem in ("wood_storage_t1", "stone_storage_t1", "wheat_storage_t1")
            max_bound = 1.49
            assert (
                bmin[0] >= -max_bound and bmax[0] <= max_bound and bmin[2] >= -max_bound and bmax[2] <= max_bound
            ), f"{rec.stem}: Exceeds ±{max_bound}u bounds! bbox={rec.bbox_three_yup}"

            node_names = {n.get("name") for n in gltf.get("nodes", [])}
            expected_stocks = (
                [f"Stock_Primary_{i}" for i in range(1, 5)]
                if bare_t1_storage
                else required_stocks
            )
            missing_stocks = [s for s in expected_stocks if s not in node_names]
            assert not missing_stocks, f"{rec.stem}: Missing stock nodes {missing_stocks}"
            if not bare_t1_storage:
                assert "light_lantern_01" in node_names, f"{rec.stem}: Missing light_lantern_01"
                assert "Emissive_Lantern" in gltf_mats, f"{rec.stem}: Missing Emissive_Lantern"


if __name__ == "__main__":
    project_root = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    test_out_dir = os.path.join(project_root, ".tmp", "test_3d")
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1 :]
        if "--out" in extra:
            idx = extra.index("--out")
            if idx + 1 < len(extra):
                test_out_dir = extra[idx + 1]
    os.makedirs(test_out_dir, exist_ok=True)
    t0 = time.time()
    recs = build_tier5_storages_carries(test_out_dir)
    elapsed = time.time() - t0
    print(f"\n[Tier5 Storages & Carries] Exported {len(recs)}/22 GLBs in {test_out_dir} ({elapsed:.2f}s):")
    print("-" * 102)
    print(f"{'Asset':<28} {'Cat':<10} {'Tris':>6} {'Size (X, Y, Z)':<22} {'Bounds X / Z':<22} {'MinY'}")
    print("-" * 102)
    for r in recs:
        sz = r.bbox_three_yup["size"]
        bmin = r.bbox_three_yup["min"]
        bmax = r.bbox_three_yup["max"]
        sz_str = f"{sz[0]:.2f} x {sz[1]:.2f} x {sz[2]:.2f}"
        bnd_str = f"[{bmin[0]:+.2f},{bmax[0]:+.2f}] [{bmin[2]:+.2f},{bmax[2]:+.2f}]"
        print(f"{r.file:<28} {r.category:<10} {r.triangles:>6} {sz_str:<22} {bnd_str:<22} {bmin[1]:+.3f}")
    print("-" * 102)
    _verify_records(test_out_dir, recs)
    print("VERIFICATION PASSED: All 22 Storage & Carry GLBs verified!")
