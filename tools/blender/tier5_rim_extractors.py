"""
Trade Frontier — Wave 3 Tiered `t1..t5` Rim Extractors (`tools/blender/tier5_rim_extractors.py`)

Exports 10 standalone `5x5` (`[-2.49, +2.49]`) GLB models (`logging_camp_t1..t5` and
`stone_quarry_t1..t5`) via `build_tier5_rim_extractors(out_dir)` and upserts them into
`public/assets/models/manifest.json` in `main()`.

Key Wave 3 Architectural & Physics Invariants:
- True Human Scale (`villager = 1.45u` tall, `0.56u` wide at shoulders):
  - All `T2..T5` doors `0.62u..0.68u` wide x `1.38u..1.42u` tall (including `stone_quarry_t4`'s forge door!).
  - All wall eaves, covered porch headers, lean-to headers & hanging lanterns `>= 1.58u..1.78u` net clearance.
  - Strictly monotonic Three.js `max_y` (`T1 < T2 < T3 < T4 < T5`) for both families.
- Stone Quarry (`stone_quarry_t1..t5`, carved directly out of locked `RM1` bottomless chasm):
  - Zero-collision `+125°` crane boulder sweep: all West tool-shanty / blacksmith forge walls, eaves,
    chimneys, props, and hanging lanterns sit at `x <= -1.02u`, clearing `Quarry_HoistRock` (`r = 0.22u`)
    by `>= 0.12u` across `theta in [0°, 125°]` at both `drop = 0.46` and `drop = pivotY - 0.44`.
  - Zero-gap pulley cable & zero-levitation anvil stone:
    - Anvil pad top at exact `z = 0.220u` across `T1..T5`.
    - `Quarry_WorkStone` origin at `(dump_x, dump_y, 0.220)` with boulder local `z in [0.000, +0.430]`
      (world `ty in [0.220, 0.650]`) so `scale -> 0.08` stays 100% glued to `ty = 0.220`.
    - `Quarry_HoistRock` parented under `Quarry_CranePivot` at `(bx, by, 0.000)` with identical boulder
      local `z in [-0.220, +0.210]` + iron sling ring `[+0.195, +0.222]`, matching `Quarry_WorkStone`
      at `drop = pivotY - 0.44` (`world ty = 0.440 + [-0.220, +0.210] = [0.220, 0.650]`).
    - Boom-tip pulley sheave wheel centered around local `(bx, by, 0.005)` and `Quarry_HoistCable`
      spanning local `z in [-0.845, +0.025]` with an iron clevis hook at the bottom (`[-0.845, -0.780]`)
      for `0.0 cm` pulley gap and zero boulder bottom poke-through at all `drop in [0.46, 1.44]`.
  - Explicit `Chimney_Socket` (`+0.03u` above forge chimney pot) + `Emissive_Hearth` + `light_hearth_01`
    on `stone_quarry_t4` and `stone_quarry_t5`, clean stone/timber steps up onto `T4..T5`'s `0.50u` East
    loading platform, and `T5`'s East platform lantern mounted mid-span clear of guardrail posts.
- Logging Camp (`logging_camp_t1..t5`, carved directly out of locked `DF1-B` Deep Forest clearing):
  - `T1`: `1.76u`-ridge canvas A-frame shelter (`clear front opening >= 1.62u`) + campfire `Chimney_Socket`.
  - `T2`: Hewn-log forester cabin (`eave = 1.76u`, door `0.64 x 1.38u`, `ridge = 2.24u`) + iron stove flue & `Chimney_Socket`.
  - `T3`: Milled-cedar lodge w/ covered front porch (`wall eave = 1.68u` above floor, `porch header = 1.58u`
    clear above deck, door `0.64 x 1.38u`, `ridge = 2.54u`) + riverstone/iron chimney & `Chimney_Socket`.
  - `T4`: Heavy Timber & Dressed-Stone Forestry Guild Lodge w/ terracotta shingle roof & covered saw-filing
    porch (`wall eave = 1.76u` above floor, door `0.66 x 1.40u`, `ridge = 2.84u`, tall stone chimney & `Chimney_Socket`).
  - `T5`: Grand 2-Tier Stone & Slate Master Forestry Hall (`ridge ~ 3.18u` + upper gable dormer `light_window_03`,
    door `0.68 x 1.42u`, tall masonry chimney & `Chimney_Socket`), plus walkthrough entrance arch with
    `1.18u >= 1.16u` clear inner width and high outboard pier lanterns (`bottom = 1.78u >= 1.62u`).
"""

from __future__ import annotations

import math
import os
import random
import sys
import time
from typing import Sequence

import bpy
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

from bare_sand_kit import (
    add_canonical_wood_torch,
    add_canvas_quad,
    clamp_pb_footprint,
    lerp_hex,
)
from buildings import (
    BRICK_PALETTE,
    CEDAR_PLANK,
    DARK_OAK,
    GOLD_BRASS,
    HONEY_OAK,
    IRON_DARK,
    IVORY_PLASTER,
    SHUTTER_GREEN,
    STEEL_BRIGHT,
    WARM_OAK,
)
from canonical_goods import (
    RAW_BOULDER_TONES,
    WOOD_BARK_TONES,
    add_universal_raw_boulder,
    add_universal_wood_log,
    create_isolated_stock_builders,
    finalize_stock_builders,
)
from handcrafted_buildings import (
    CEDAR_SHINGLE_ROOF,
    CLAY_DAUB,
    DEEP_BARK_TRUNK,
    HONEY_TIMBER,
    LOG_BARK,
    LOG_CUT_END,
    RAWHIDE_CORD,
    THATCH_GOLDEN,
    WARM_TIMBER,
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
from rim_base_plots import (
    _fbm,
    add_angular_buried_stone,
    add_forest_floor_relief,
    add_muted_woodland_fern,
    add_painterly_woodland_shrub,
)

# ---------------------------------------------------------------------------
# Canonical Workyard & Stockpile Coordinates (Aligned 1:1 w/ `buildingStations.ts`)
# ---------------------------------------------------------------------------

# Logging Camp workyard stations (Blender `(bx, by)` -> Three.js `(bx, -by)`)
SKID_X = 1.34
SKID_Y = -1.04
CHOP_X = -0.35
CHOP_Y = -0.02
SAWBUCK_X = -1.00
SAWBUCK_Y = -0.84

# Stone Quarry RM1 chasm, +125° derrick hoist & breaking anvil coordinates
_SQ_T1_PIT_CX = 0.08
_SQ_T1_PIT_CY = 0.30
_SQ_T1_CRANE_X = 0.22
_SQ_T1_CRANE_Y = -0.58
_SQ_T1_SKID_X = 1.24
_SQ_T1_SKID_Y = -1.42
_SQ_T1_COS125 = math.cos(math.radians(125.0))
_SQ_T1_SIN125 = math.sin(math.radians(125.0))
_SQ_T1_DUMP_X = round(
    _SQ_T1_CRANE_X
    + (_SQ_T1_PIT_CX - _SQ_T1_CRANE_X) * _SQ_T1_COS125
    - (_SQ_T1_PIT_CY - _SQ_T1_CRANE_Y) * _SQ_T1_SIN125,
    4,
)  # -0.4206
_SQ_T1_DUMP_Y = round(
    _SQ_T1_CRANE_Y
    + (_SQ_T1_PIT_CX - _SQ_T1_CRANE_X) * _SQ_T1_SIN125
    + (_SQ_T1_PIT_CY - _SQ_T1_CRANE_Y) * _SQ_T1_COS125,
    4,
)  # -1.1994
_SQ_ANVIL_TOP_Z = 0.220  # Exact breaking anvil top elevation across T1..T5!

# Wave 3 Cohesive Forester & Quarryman Palettes
FOREST_BANNER_GREEN = "#2E6F40"
W3_SLATE_STONE = ("#A79F90", "#958E81", "#85888A", "#B6AE9E", "#7B7F82")
W3_DRESSED_CAP = "#C4BCAC"
W3_DRESSED_LIGHT = "#CEC6B6"
W3_MILLED_CEDAR_A = "#C68F56"
W3_MILLED_CEDAR_B = "#B37D47"
W3_MILLED_CEDAR_DARK = "#9A6738"
W3_HEWN_DARK = "#523523"
W3_TERRACOTTA = ("#C85A38", "#B84E2E", "#D36745", "#A94527")
W3_SLATE_ROOF = ("#5A6775", "#4D5966", "#687685", "#434E59")
W3_COBALT_SLATE = ("#3E5873", "#344C64", "#4B6886", "#2C4156")
W3_WROUGHT_IRON = "#32373C"

FORESTER_LOG_TONES = ("#8B5A33", "#A36D41", "#7D4F2C", "#9A653A")
FORESTER_MOSS = ("#55783C", "#486B33", "#608644")
FORESTER_RIVERSTONE = ("#747B80", "#656C72", "#868B89", "#5C6368", "#7E827C")

QUARRY_BLUE_SLATE_ROOF = ("#525F6C", "#62707E", "#45505B", "#6B7A88")
QUARRY_ROUGH_STONE = ("#777F86", "#666E75", "#898F93", "#5B636A", "#93989A")
QUARRY_DARK_PLANK = ("#5C4330", "#4E3828", "#694E39")
QUARRY_HEWN_TIMBER = "#3C291C"
QUARRY_SHUTTER_SLATE = "#4A6680"


# ---------------------------------------------------------------------------
# Core Sockets, Roofs, Framing, Doors, Windows, Lanterns & Stockpile Helpers
# ---------------------------------------------------------------------------


def _beam(
    pb: PartBuilder,
    p0: Sequence[float],
    p1: Sequence[float],
    width: float,
    depth: float,
    mat_name: str,
    hex_color: str,
) -> None:
    """Crisp unbeveled timber/iron structural beam."""
    pb.add_beam_between(p0, p1, width, depth, mat_name, hex_color, bevel=0.0)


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


def _add_crisp_shingle_slope(
    pb: PartBuilder,
    eave_p0: Sequence[float],
    eave_p1: Sequence[float],
    ridge_p0: Sequence[float],
    ridge_p1: Sequence[float],
    palette: Sequence[str],
    *,
    subroof_hex: str = "#5D3B24",
    shingle_w: float = 0.62,
    course_step: float = 0.52,
    shingle_thick: float = 0.046,
    eave_kick_deg: float = 6.0,
) -> None:
    """Crisp 3D staggered shingle slope (sub-deck + bold overlapping courses)."""
    ep0, ep1 = Vector(eave_p0), Vector(eave_p1)
    rp0, rp1 = Vector(ridge_p0), Vector(ridge_p1)
    u_vec = ep1 - ep0
    u_dir = u_vec.normalized()
    v_vec = rp0 - ep0
    slope_len = v_vec.length
    v_dir = v_vec.normalized()
    n_dir = u_dir.cross(v_dir).normalized()
    if n_dir.z < 0.0:
        n_dir = -n_dir

    dn = -n_dir * 0.052
    d0 = ep0 + u_dir * 0.022
    d1 = ep1 - u_dir * 0.022
    d2 = rp1 - u_dir * 0.022
    d3 = rp0 + u_dir * 0.022
    pb.add_solid(
        [
            tuple(d0 + dn),
            tuple(d1 + dn),
            tuple(d2 + dn),
            tuple(d3 + dn),
            tuple(d0),
            tuple(d1),
            tuple(d2),
            tuple(d3),
        ],
        [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
        "Mat_Arch_Timber",
        subroof_hex,
    )

    n_courses = max(2, round(slope_len / course_step))
    actual_step = slope_len / n_courses
    shingle_len = actual_step * 1.16

    for c in range(n_courses):
        t_start = c / n_courses
        row_origin = ep0.lerp(rp0, t_start)
        row_end = ep1.lerp(rp1, t_start)
        row_span = (row_end - row_origin).length
        row_dir = (row_end - row_origin).normalized()
        kick_deg = eave_kick_deg if c == 0 else (eave_kick_deg * 0.45 if c == 1 else 0.0)
        rot_kick = Matrix.Rotation(math.radians(-(3.6 + kick_deg)), 3, row_dir)
        s_v = (rot_kick @ v_dir).normalized()
        s_n = row_dir.cross(s_v).normalized()
        if s_n.z < 0.0:
            s_n = -s_n

        stagger = (shingle_w * 0.5) if (c % 2 == 1) else 0.0
        cursor = 0.0
        s_idx = 0
        while cursor < row_span - 0.04:
            target_w = (shingle_w * 0.55 + stagger) if s_idx == 0 else shingle_w
            if cursor + target_w > row_span - 0.09:
                target_w = row_span - cursor
            w_eff = max(0.08, target_w - 0.012)
            base_pt = row_origin + row_dir * (cursor + target_w * 0.5) + s_n * (0.012 + (c % 2) * 0.005)
            hw, hl, ht = w_eff * 0.5, shingle_len, shingle_thick
            verts = [
                tuple(base_pt - row_dir * hw),
                tuple(base_pt + row_dir * hw),
                tuple(base_pt + row_dir * hw + s_v * hl),
                tuple(base_pt - row_dir * hw + s_v * hl),
                tuple(base_pt - row_dir * hw + s_n * ht),
                tuple(base_pt + row_dir * hw + s_n * ht),
                tuple(base_pt + row_dir * hw + s_v * hl + s_n * ht),
                tuple(base_pt - row_dir * hw + s_v * hl + s_n * ht),
            ]
            col = palette[(c * 3 + s_idx + pb.rng.randrange(len(palette))) % len(palette)]
            pb.add_solid(
                verts,
                [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
                "Mat_Arch_Roof",
                col,
                jitter=0.012,
            )
            cursor += target_w
            s_idx += 1


def _add_crisp_gable_roof(
    pb: PartBuilder,
    ridge_axis: str,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_peak: float,
    palette: Sequence[str],
    bargeboard_hex: str = WARM_OAK,
    overhang: float = 0.16,
    shingle_w: float = 0.62,
    course_step: float = 0.52,
) -> None:
    """Two-slope staggered shingle roof with bargeboards and ridge cap tiles."""
    ridge_hex = palette[min(2, len(palette) - 1)]
    if ridge_axis.upper() == "X":
        rx0, rx1 = x0 - overhang, x1 + overhang
        ey0, ey1 = y0 - overhang, y1 + overhang
        ym = 0.5 * (y0 + y1)
        _add_crisp_shingle_slope(
            pb,
            (rx0, ey0, z_eave),
            (rx1, ey0, z_eave),
            (rx0, ym, z_peak),
            (rx1, ym, z_peak),
            palette,
            shingle_w=shingle_w,
            course_step=course_step,
        )
        _add_crisp_shingle_slope(
            pb,
            (rx1, ey1, z_eave),
            (rx0, ey1, z_eave),
            (rx1, ym, z_peak),
            (rx0, ym, z_peak),
            palette,
            shingle_w=shingle_w,
            course_step=course_step,
        )
        for gx in (rx0 + 0.04, rx1 - 0.04):
            _beam(pb, (gx, ey0 - 0.01, z_eave - 0.01), (gx, ym, z_peak + 0.04), 0.08, 0.10, "Mat_Arch_Timber", bargeboard_hex)
            _beam(pb, (gx, ey1 + 0.01, z_eave - 0.01), (gx, ym, z_peak + 0.04), 0.08, 0.10, "Mat_Arch_Timber", bargeboard_hex)
        span = rx1 - rx0
        n_caps = max(3, round(span / 0.42))
        cw = span / n_caps
        for i in range(n_caps):
            pb.add_box((rx0 + (i + 0.5) * cw, ym, z_peak + 0.04), (cw - 0.014, 0.14, 0.075), "Mat_Arch_Roof", ridge_hex, jitter=0.010)
    else:
        ry0, ry1 = y0 - overhang, y1 + overhang
        ex0, ex1 = x0 - overhang, x1 + overhang
        xm = 0.5 * (x0 + x1)
        _add_crisp_shingle_slope(
            pb,
            (ex0, ry1, z_eave),
            (ex0, ry0, z_eave),
            (xm, ry1, z_peak),
            (xm, ry0, z_peak),
            palette,
            shingle_w=shingle_w,
            course_step=course_step,
        )
        _add_crisp_shingle_slope(
            pb,
            (ex1, ry0, z_eave),
            (ex1, ry1, z_eave),
            (xm, ry0, z_peak),
            (xm, ry1, z_peak),
            palette,
            shingle_w=shingle_w,
            course_step=course_step,
        )
        for gy in (ry0 + 0.04, ry1 - 0.04):
            _beam(pb, (ex0 - 0.01, gy, z_eave - 0.01), (xm, gy, z_peak + 0.04), 0.08, 0.10, "Mat_Arch_Timber", bargeboard_hex)
            _beam(pb, (ex1 + 0.01, gy, z_eave - 0.01), (xm, gy, z_peak + 0.04), 0.08, 0.10, "Mat_Arch_Timber", bargeboard_hex)
        span = ry1 - ry0
        n_caps = max(3, round(span / 0.42))
        cw = span / n_caps
        for i in range(n_caps):
            pb.add_box((xm, ry0 + (i + 0.5) * cw, z_peak + 0.04), (0.14, cw - 0.014, 0.075), "Mat_Arch_Roof", ridge_hex, jitter=0.010)


def _add_sculpted_thatch_gable_roof(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_ridge: float,
    *,
    overhang_x: float = 0.18,
    overhang_front: float = 0.28,
    overhang_back: float = 0.16,
    n_tiers: int = 2,
    timber_hex: str = DARK_OAK,
) -> None:
    """Plush layered golden-straw reed thatch X-ridge gable roof preserving human eave clearance."""
    cx = 0.5 * (x0 + x1)
    cy = 0.5 * (y0 + y1)
    xa0, xb0 = x0 - overhang_x, x1 + overhang_x
    len_u = xb0 - xa0
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]

    def tier_color(ti: int) -> str:
        idx = int(round((ti / max(1, n_tiers - 1)) * (len(THATCH_GOLDEN) - 1)))
        return THATCH_GOLDEN[max(0, min(len(THATCH_GOLDEN) - 1, idx))]

    for sign, eave_y_edge in ((-1.0, y0 - overhang_front), (1.0, y1 + overhang_back)):
        z_slope_eave = z_eave - (0.06 if sign < 0 else 0.0)
        dx_u = len_u * 0.5 - 0.04
        ey_sub = eave_y_edge - sign * 0.03
        pb.add_solid(
            [
                (cx - dx_u, ey_sub, z_slope_eave - 0.05),
                (cx + dx_u, ey_sub, z_slope_eave - 0.05),
                (cx + dx_u, cy, z_ridge - 0.05),
                (cx - dx_u, cy, z_ridge - 0.05),
                (cx - dx_u, ey_sub, z_slope_eave + 0.01),
                (cx + dx_u, ey_sub, z_slope_eave + 0.01),
                (cx + dx_u, cy, z_ridge + 0.01),
                (cx - dx_u, cy, z_ridge + 0.01),
            ],
            faces,
            "Mat_Arch_Timber",
            timber_hex,
        )
        run_y = abs(eave_y_edge - cy)
        for ti in range(n_tiers):
            t0 = max(0.0, (ti / n_tiers) - (0.04 if ti > 0 else 0.0))
            t1 = min(1.0, ((ti + 1) / n_tiers) + 0.035)
            thick_bot = 0.12 - 0.018 * ti
            thick_top = 0.10 - 0.014 * ti
            lift = ti * 0.014
            ya = cy + sign * (run_y * (1.0 - t0) + (0.02 if ti > 0 else 0.0))
            yb = cy + sign * (run_y * (1.0 - t1))
            za = z_slope_eave + (z_ridge - z_slope_eave) * t0 - (0.020 if ti == 0 else 0.0) + lift
            zb = z_slope_eave + (z_ridge - z_slope_eave) * t1 + lift
            col = tier_color(ti)
            pb.add_solid(
                [
                    (xa0, ya, za - 0.01),
                    (xb0, ya, za - 0.01),
                    (xb0, yb, zb - 0.01),
                    (xa0, yb, zb - 0.01),
                    (xa0, ya - sign * 0.02, za + thick_bot),
                    (xb0, ya - sign * 0.02, za + thick_bot),
                    (xb0, yb, zb + thick_top),
                    (xa0, yb, zb + thick_top),
                ],
                faces,
                "Mat_Arch_Roof",
                col,
                jitter=0.010,
            )

    ridge_z = z_ridge + 0.085
    pb.add_frustum((cx, cy, ridge_z), 0.092, 0.092, len_u + 0.04, 7, "Mat_Arch_Roof", "#DFB14F", rot_deg=(0.0, 90.0, 0.0))
    for k in range(3):
        tx = (cx - len_u * 0.34) + (len_u * 0.68 * k / 2.0)
        pb.add_frustum((tx, cy, ridge_z), 0.100, 0.100, 0.040, 7, "Mat_Arch_Timber", timber_hex, rot_deg=(0.0, 90.0, 0.0))


def _add_clean_box_plinth(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    palette: Sequence[str] = W3_SLATE_STONE,
    add_quoins: bool = True,
) -> None:
    """Dressed masonry plinth/lower story with crisp corner quoins."""
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d, h = x1 - x0, y1 - y0, z1 - z0
    pb.add_box((cx, cy, z0 + h * 0.5), (w, d, h), "Mat_Arch_Stone", palette[0])
    pb.add_box((cx, cy, z1 + 0.018), (w + 0.06, d + 0.06, 0.045), "Mat_Arch_Stone", palette[min(3, len(palette) - 1)])
    if add_quoins and h >= 0.24:
        n_q = 3 if h >= 0.65 else 2
        qh = h / n_q
        for qi in range(n_q):
            qz = z0 + (qi + 0.5) * qh
            qw = 0.18 if qi % 2 == 0 else 0.14
            qd = 0.14 if qi % 2 == 0 else 0.18
            for sx in (-1.0, 1.0):
                for sy in (-1.0, 1.0):
                    qx = (x0 if sx < 0 else x1) + sx * 0.018
                    qy = (y0 if sy < 0 else y1) + sy * 0.018
                    pb.add_box((qx, qy, qz), (qw, qd, qh * 0.86), "Mat_Arch_Stone", palette[(qi + 1) % len(palette)])


def _add_timber_framing(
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
    timber_hex: str = WARM_OAK,
    add_braces: bool = False,
) -> None:
    """Proud oak framing posts, sill/plate beams & optional front diagonal braces."""
    proud = 0.038
    h = z1 - z0
    zc = 0.5 * (z0 + z1)
    for cx in (x0, x1):
        for cy in (y0, y1):
            pb.add_box((cx, cy, zc), (0.105, 0.105, h + 0.02), "Mat_Arch_Timber", timber_hex)
    for bz in (z0 + 0.045, z1 - 0.045):
        pb.add_box((0.5 * (x0 + x1), y0 - proud * 0.4, bz), (x1 - x0 + 0.05, proud, 0.09), "Mat_Arch_Timber", timber_hex)
        pb.add_box((0.5 * (x0 + x1), y1 + proud * 0.4, bz), (x1 - x0 + 0.05, proud, 0.09), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x0 - proud * 0.4, 0.5 * (y0 + y1), bz), (proud, y1 - y0 + 0.05, 0.09), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x1 + proud * 0.4, 0.5 * (y0 + y1), bz), (proud, y1 - y0 + 0.05, 0.09), "Mat_Arch_Timber", timber_hex)
    for xp in x_posts:
        pb.add_box((xp, y0 - proud * 0.4, zc), (0.08, proud, h), "Mat_Arch_Timber", timber_hex)
    for yp in y_posts:
        for fx, sgn in ((x0, -1.0), (x1, 1.0)):
            pb.add_box((fx + sgn * proud * 0.4, yp, zc), (proud, 0.08, h), "Mat_Arch_Timber", timber_hex)
    if add_braces and h >= 0.72:
        bz0 = z1 - min(0.48, h * 0.42)
        py = y0 - proud * 0.35
        _beam(pb, (x0 + 0.04, py, bz0), (x0 + 0.34, py, z1 - 0.04), 0.056, 0.056, "Mat_Arch_Timber", timber_hex)
        _beam(pb, (x1 - 0.04, py, bz0), (x1 - 0.34, py, z1 - 0.04), 0.056, 0.056, "Mat_Arch_Timber", timber_hex)


def _add_plank_door(
    pb: PartBuilder,
    center_xy_z0: tuple[float, float, float],
    width: float,
    height: float,
    facing: str = "-Y",
    frame_hex: str = DARK_OAK,
    plank_hex: str = HONEY_OAK,
    iron_strapped: bool = True,
) -> None:
    """True human-scale (`>= 0.62..0.68u` W x `1.38..1.42u` H) framed timber/iron-strapped door."""
    cx, cy, z0 = center_xy_z0
    if facing in ("-Y", "+Y"):
        s = -1.0 if facing == "-Y" else 1.0
        # Recessed dark doorway backing + proud timber jambs, lintel & plank leaf
        pb.add_box((cx, cy + s * 0.010, z0 + height * 0.5), (width - 0.02, 0.055, height - 0.01), "Mat_Arch_Timber", "#2D1E14")
        pb.add_box((cx - width * 0.5, cy + s * 0.032, z0 + height * 0.5), (0.082, 0.095, height + 0.02), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx + width * 0.5, cy + s * 0.032, z0 + height * 0.5), (0.082, 0.095, height + 0.02), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx, cy + s * 0.038, z0 + height + 0.038), (width + 0.14, 0.11, 0.088), "Mat_Arch_Timber", frame_hex)
        # 3 vertical plank leaves for crisp readable scale
        leaf_w = (width - 0.07) / 3.0
        for pi in (-1, 0, 1):
            pcol = plank_hex if pi != 0 else lerp_hex(plank_hex, frame_hex, 0.16)
            pb.add_box((cx + pi * leaf_w, cy + s * 0.022, z0 + height * 0.5), (leaf_w - 0.010, 0.044, height - 0.02), "Mat_Arch_Timber", pcol)
        if iron_strapped:
            for hz in (z0 + height * 0.24, z0 + height * 0.76):
                pb.add_box((cx - width * 0.16, cy + s * 0.048, hz), (width * 0.52, 0.022, 0.042), "Mat_Prop_Iron", IRON_DARK)
        pb.add_box((cx + width * 0.28, cy + s * 0.056, z0 + height * 0.48), (0.048, 0.036, 0.068), "Mat_Prop_Gold", GOLD_BRASS)
    else:
        s = -1.0 if facing == "-X" else 1.0
        pb.add_box((cx + s * 0.032, cy - width * 0.5, z0 + height * 0.5), (0.095, 0.082, height + 0.02), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx + s * 0.032, cy + width * 0.5, z0 + height * 0.5), (0.095, 0.082, height + 0.02), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx + s * 0.038, cy, z0 + height + 0.038), (0.11, width + 0.14, 0.088), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx + s * 0.022, cy, z0 + height * 0.5), (0.044, width - 0.06, height - 0.02), "Mat_Arch_Timber", plank_hex)
        if iron_strapped:
            for hz in (z0 + height * 0.24, z0 + height * 0.76):
                pb.add_box((cx + s * 0.048, cy - width * 0.16, hz), (0.022, width * 0.52, 0.042), "Mat_Prop_Iron", IRON_DARK)
        pb.add_box((cx + s * 0.056, cy + width * 0.28, z0 + height * 0.48), (0.036, 0.048, 0.068), "Mat_Prop_Gold", GOLD_BRASS)


def _add_clean_window(
    pb: PartBuilder,
    em: EmissiveBuilder,
    center: Sequence[float],
    w: float,
    h: float,
    facing: str = "-Y",
    shutter_hex: str | None = None,
    frame_hex: str = WARM_OAK,
) -> None:
    """Glowing recessed window (`Emissive_Window`) w/ timber mullion frame, sill & optional shutters."""
    cx, cy, cz = center
    facing_map = {
        "-Y": (Vector((0.0, -1.0, 0.0)), Vector((1.0, 0.0, 0.0)), 0.0),
        "+Y": (Vector((0.0, 1.0, 0.0)), Vector((-1.0, 0.0, 0.0)), 180.0),
        "+X": (Vector((1.0, 0.0, 0.0)), Vector((0.0, 1.0, 0.0)), 90.0),
        "-X": (Vector((-1.0, 0.0, 0.0)), Vector((0.0, -1.0, 0.0)), -90.0),
    }
    n_dir, u_dir, yaw = facing_map[facing]
    up = Vector((0.0, 0.0, 1.0))
    base = Vector((cx, cy, cz))

    def place(lx: float, ly_out: float, lz: float, sx: float, sy: float, sz: float, mat: str, col: str) -> None:
        pb.add_box(base + u_dir * lx + n_dir * ly_out + up * lz, (sx, sy, sz), mat, col, rot_deg=(0.0, 0.0, yaw))

    ft = 0.055
    hw, hh = w * 0.5, h * 0.5
    em.add_box(base + n_dir * 0.024, (w - ft * 0.65, 0.036, h - ft * 0.65), "Emissive_Window", rot_deg=(0.0, 0.0, yaw))
    place(-hw, 0.034, 0.0, ft, 0.08, h + ft, "Mat_Arch_Timber", frame_hex)
    place(hw, 0.034, 0.0, ft, 0.08, h + ft, "Mat_Arch_Timber", frame_hex)
    place(0.0, 0.034, hh, w + ft, 0.085, ft, "Mat_Arch_Timber", frame_hex)
    place(0.0, 0.042, -hh - 0.014, w + ft * 1.8, 0.11, ft, "Mat_Arch_Plinth", "#C4CCD1")
    place(0.0, 0.046, 0.0, 0.024, 0.022, h - ft, "Mat_Arch_Timber", frame_hex)
    place(0.0, 0.046, h * 0.06, w - ft, 0.022, 0.024, "Mat_Arch_Timber", frame_hex)
    if shutter_hex:
        sw = max(0.14, w * 0.38)
        place(-hw - sw * 0.5 - 0.032, 0.036, 0.0, sw, 0.034, h, "Mat_Arch_Timber", shutter_hex)
        place(hw + sw * 0.5 + 0.032, 0.036, 0.0, sw, 0.034, h, "Mat_Arch_Timber", shutter_hex)


def _add_lantern_post(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    sock_name: str,
    base_pos: tuple[float, float, float],
    height: float = 1.98,
    arm_offset: tuple[float, float] = (-0.20, -0.06),
    brass: bool = False,
) -> None:
    """Human-scale yard lantern standard (`height >= 1.96u` -> hanging lantern bottom `>= 1.60u` above base)."""
    bx, by, bz = base_pos
    ax, ay = arm_offset
    pb.add_box((bx, by, bz + 0.08), (0.17, 0.17, 0.16), "Mat_Arch_Stone", W3_SLATE_STONE[1])
    pb.add_box((bx, by, bz + height * 0.5), (0.095, 0.095, height), "Mat_Arch_Timber", DARK_OAK if brass else WARM_OAK)
    top = (bx, by, bz + height - 0.04)
    tip = (bx + ax, by + ay, bz + height - 0.06)
    _beam(pb, top, tip, 0.044, 0.044, "Mat_Prop_Iron", GOLD_BRASS if brass else W3_WROUGHT_IRON)
    _beam(pb, (bx, by, bz + height - 0.24), (bx + ax * 0.55, by + ay * 0.55, bz + height - 0.06), 0.030, 0.030, "Mat_Prop_Iron", W3_WROUGHT_IRON)
    cage = (tip[0], tip[1], tip[2] - 0.15)
    hood_hex = GOLD_BRASS if brass else W3_WROUGHT_IRON
    sockets[sock_name] = pb.add_lantern(em, cage, iron_hex=hood_hex, scale=0.88)


def _add_banner(
    pb: PartBuilder,
    pos: tuple[float, float, float],
    banner_hex: str,
    trim_hex: str = GOLD_BRASS,
    facing: str = "-Y",
    w: float = 0.28,
    h: float = 0.56,
) -> None:
    x, y, z = pos
    if facing in ("-Y", "+Y"):
        pb.add_box((x, y, z + h * 0.52), (w + 0.08, 0.04, 0.04), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((x, y, z + 0.02), (w, 0.028, h), "Mat_Prop_Banner", banner_hex)
        pb.add_box((x, y, z - h * 0.44), (w + 0.01, 0.032, 0.055), "Mat_Prop_Gold", trim_hex)
    else:
        pb.add_box((x, y, z + h * 0.52), (0.04, w + 0.08, 0.04), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((x, y, z + 0.02), (0.028, w, h), "Mat_Prop_Banner", banner_hex)
        pb.add_box((x, y, z - h * 0.44), (0.032, w + 0.01, 0.055), "Mat_Prop_Gold", trim_hex)


def _add_log_skid(
    pb: PartBuilder,
    cx: float = SKID_X,
    cy: float = SKID_Y,
    w: float = 1.08,
    d: float = 0.96,
    *,
    rustic: bool = False,
) -> float:
    """Grounded timber log-cradle skid (`1.08u x 0.96u`) for `Stock_Primary_1..4`. Returns deck Z."""
    runner_col = DEEP_BARK_TRUNK if rustic else DARK_OAK
    plank_col = WARM_TIMBER if rustic else HONEY_OAK
    for sx in (-w * 0.34, w * 0.34):
        pb.add_box((cx + sx, cy, 0.032), (0.086, d, 0.064), "Mat_Arch_Timber", runner_col)
    for sy in (-d * 0.34, 0.0, d * 0.34):
        pb.add_box((cx, cy + sy, 0.078), (w, 0.115, 0.028), "Mat_Arch_Timber", plank_col)
    for px in (-0.46, 0.46):
        for py in (-0.34, 0.34):
            pb.add_frustum((cx + px, cy + py, 0.28), 0.036, 0.030, 0.56, 6, "Mat_Arch_Timber", runner_col)
            collar_mat = "Mat_Prop_Rope" if rustic else "Mat_Prop_Iron"
            collar_col = RAWHIDE_CORD if rustic else IRON_DARK
            pb.add_frustum((cx + px, cy + py, 0.49), 0.040, 0.040, 0.036, 6, collar_mat, collar_col)
    return 0.092


def _populate_log_stockpile(cx: float = SKID_X, cy: float = SKID_Y, deck_z: float = 0.092) -> None:
    """Bold 9-log full-length Universal Timber Log pyramid (`Stock_Primary_1..4`)."""
    builders = create_isolated_stock_builders("Stock_Primary", 4, base_seed=810)
    add_universal_wood_log(builders[0], cx - 0.095, cy, deck_z, yaw_deg=90.0, length=0.91, r=0.091, bark_hex=WOOD_BARK_TONES[0])
    add_universal_wood_log(builders[0], cx + 0.095, cy, deck_z, yaw_deg=90.0, length=0.89, r=0.090, bark_hex=WOOD_BARK_TONES[1])
    add_universal_wood_log(builders[1], cx - 0.285, cy, deck_z, yaw_deg=90.0, length=0.93, r=0.092, bark_hex=WOOD_BARK_TONES[2])
    add_universal_wood_log(builders[1], cx + 0.285, cy, deck_z, yaw_deg=90.0, length=0.88, r=0.089, bark_hex=WOOD_BARK_TONES[3])
    add_universal_wood_log(builders[2], cx - 0.190, cy, deck_z + 0.158, yaw_deg=90.0, length=0.90, r=0.090, bark_hex=WOOD_BARK_TONES[1])
    add_universal_wood_log(builders[2], cx,         cy, deck_z + 0.158, yaw_deg=90.0, length=0.92, r=0.091, bark_hex=WOOD_BARK_TONES[0])
    add_universal_wood_log(builders[2], cx + 0.190, cy, deck_z + 0.158, yaw_deg=90.0, length=0.87, r=0.089, bark_hex=WOOD_BARK_TONES[2])
    add_universal_wood_log(builders[3], cx - 0.095, cy, deck_z + 0.312, yaw_deg=90.0, length=0.89, r=0.089, bark_hex=WOOD_BARK_TONES[3])
    add_universal_wood_log(builders[3], cx + 0.095, cy, deck_z + 0.312, yaw_deg=90.0, length=0.91, r=0.088, bark_hex=WOOD_BARK_TONES[1])
    finalize_stock_builders(builders, "Stock_Primary")


# Progressive T1..T5 natural faceted quarry boulder mound specs (`6 -> 7 -> 8 -> 9 -> 10` boulders)
_QUARRY_SKID_BOULDER_SPECS: dict[
    int, tuple[tuple[int, float, float, float, float, float, float, float, int, int], ...]
] = {
    1: (
        (0, -0.18, -0.12, 0.000, 0.195, 0.98,  18.0,  4.0, 0, 0),
        (0,  0.18, -0.11, 0.000, 0.186, 1.02, -34.0, -3.0, 1, 1),
        (1, -0.16,  0.14, 0.000, 0.190, 0.96,  72.0,  3.0, 2, 2),
        (1,  0.17,  0.14, 0.000, 0.182, 1.00, 128.0, -4.0, 3, 3),
        (2, -0.07,  0.00, 0.138, 0.172, 1.04, -58.0,  5.0, 4, 1),
        (3,  0.11,  0.02, 0.134, 0.160, 1.00,  46.0, -5.0, 1, 3),
    ),
    2: (
        (0, -0.20, -0.13, 0.000, 0.196, 1.00,  24.0,  4.0, 1, 0),
        (0,  0.19, -0.12, 0.000, 0.188, 1.02, -28.0, -3.0, 0, 3),
        (1, -0.18,  0.15, 0.000, 0.192, 0.98,  82.0,  3.0, 3, 2),
        (1,  0.18,  0.15, 0.000, 0.186, 1.00, 136.0, -4.0, 2, 1),
        (1,  0.00, -0.18, 0.000, 0.148, 0.95, -12.0,  3.0, 4, 0),
        (2, -0.08,  0.01, 0.142, 0.176, 1.04, -52.0,  5.0, 4, 1),
        (3,  0.11,  0.02, 0.138, 0.165, 1.02,  50.0, -5.0, 0, 3),
    ),
    3: (
        (0, -0.21, -0.13, 0.000, 0.198, 1.02,  16.0,  4.0, 0, 1),
        (0,  0.20, -0.13, 0.000, 0.192, 1.00, -36.0, -3.0, 2, 0),
        (1, -0.20,  0.15, 0.000, 0.195, 1.00,  76.0,  3.0, 1, 2),
        (1,  0.20,  0.15, 0.000, 0.190, 1.02, 142.0, -4.0, 3, 3),
        (1,  0.00, -0.01, 0.000, 0.176, 0.98,  40.0,  2.0, 4, 0),
        (2, -0.11,  0.01, 0.144, 0.176, 1.04, -64.0,  5.0, 3, 1),
        (2,  0.12,  0.02, 0.140, 0.170, 1.00,  32.0, -4.0, 1, 3),
        (3,  0.01,  0.02, 0.246, 0.150, 1.02, 108.0,  4.0, 0, 1),
    ),
    4: (
        (0, -0.22, -0.14, 0.000, 0.196, 1.02,  22.0,  4.0, 1, 0),
        (0,  0.00, -0.15, 0.000, 0.178, 1.00, -14.0, -3.0, 4, 3),
        (0,  0.22, -0.13, 0.000, 0.192, 1.02, -42.0,  3.0, 0, 1),
        (1, -0.21,  0.15, 0.000, 0.194, 1.00,  86.0, -3.0, 2, 2),
        (1,  0.01,  0.16, 0.000, 0.180, 1.04, 132.0,  4.0, 3, 0),
        (1,  0.21,  0.14, 0.000, 0.190, 1.00, -76.0, -4.0, 1, 1),
        (2, -0.12,  0.00, 0.148, 0.180, 1.04, -54.0,  5.0, 3, 1),
        (2,  0.13,  0.01, 0.145, 0.175, 1.02,  38.0, -5.0, 0, 3),
        (3,  0.00,  0.01, 0.255, 0.158, 1.04,  96.0,  4.0, 1, 0),
    ),
    5: (
        (0, -0.23, -0.14, 0.000, 0.200, 1.04,  28.0,  4.0, 0, 1),
        (0,  0.00, -0.15, 0.000, 0.184, 1.02, -18.0, -3.0, 3, 3),
        (0,  0.23, -0.14, 0.000, 0.196, 1.04, -46.0,  3.0, 1, 0),
        (1, -0.22,  0.15, 0.000, 0.198, 1.02,  92.0, -3.0, 2, 2),
        (1,  0.00,  0.16, 0.000, 0.186, 1.04, 144.0,  4.0, 4, 1),
        (1,  0.22,  0.15, 0.000, 0.194, 1.02, -82.0, -4.0, 0, 0),
        (2, -0.13, -0.01, 0.152, 0.184, 1.05, -60.0,  5.0, 3, 1),
        (2,  0.13,  0.01, 0.150, 0.180, 1.04,  42.0, -5.0, 1, 3),
        (3,  0.00,  0.10, 0.158, 0.166, 1.02, 116.0, -4.0, 2, 2),
        (3, -0.01, -0.02, 0.264, 0.160, 1.05,  14.0,  5.0, 0, 3),
    ),
}


def _populate_stone_stockpile(
    cx: float = _SQ_T1_SKID_X,
    cy: float = _SQ_T1_SKID_Y,
    deck_z: float = 0.092,
    *,
    tier: int = 1,
) -> None:
    """Isolated progressive quarry boulder mound (`Stock_Primary_1..4`) on right-front stone skid."""
    builders = create_isolated_stock_builders("Stock_Primary", 4, base_seed=860 + tier)
    specs = _QUARRY_SKID_BOULDER_SPECS.get(tier, _QUARRY_SKID_BOULDER_SPECS[5])
    for st_idx, ox, oy, oz, rad, hsc, yaw, tilt, si, ti in specs:
        add_universal_raw_boulder(
            builders[st_idx],
            cx + ox,
            cy + oy,
            deck_z + oz,
            radius=rad,
            height_scale=hsc,
            yaw_deg=yaw,
            tilt_deg=tilt,
            shape_idx=si,
            hex_color=RAW_BOULDER_TONES[ti % len(RAW_BOULDER_TONES)],
        )
    finalize_stock_builders(builders, "Stock_Primary")


def _add_chopping_block(pb: PartBuilder, x: float = CHOP_X, y: float = CHOP_Y) -> None:
    """Gnarled oak chopping block w/ flared roots, iron felling axe & split kindling at `(-0.35, -0.02)`."""
    pb.add_frustum((x, y, 0.22), 0.32, 0.27, 0.44, 10, "Mat_Prop_Log", DEEP_BARK_TRUNK)
    pb.add_frustum((x, y, 0.442), 0.258, 0.258, 0.016, 10, "Mat_Prop_LogEnd", LOG_CUT_END)
    for ri in range(5):
        ang = ri * (2.0 * math.pi / 5.0) + 0.25
        _beam(
            pb,
            (x + math.cos(ang) * 0.20, y + math.sin(ang) * 0.20, 0.16),
            (x + math.cos(ang) * 0.35, y + math.sin(ang) * 0.35, 0.02),
            0.064,
            0.042,
            "Mat_Prop_Log",
            DEEP_BARK_TRUNK,
        )
    pb.add_box((x + 0.04, y, 0.51), (0.18, 0.036, 0.14), "Mat_Prop_Iron", "#6A757D", rot_deg=(0.0, 20.0, 14.0), bevel=0.006)
    _beam(pb, (x + 0.04, y, 0.51), (x + 0.36, y - 0.08, 0.95), 0.034, 0.028, "Mat_Arch_Timber", HONEY_TIMBER)
    for fx, fy, fyaw in (
        (x - 0.34, y - 0.18, 28.0),
        (x - 0.18, y - 0.35, -34.0),
        (x + 0.34, y - 0.32, 62.0),
    ):
        pb.add_frustum((fx, fy, 0.055), 0.052, 0.048, 0.28, 6, "Mat_Prop_Log", DEEP_BARK_TRUNK, rot_deg=(0.0, 90.0, fyaw))
        pb.add_box((fx, fy, 0.084), (0.26, 0.072, 0.022), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 0.0, fyaw))


def _add_sawhorse(pb: PartBuilder, cx: float = SAWBUCK_X, cy: float = SAWBUCK_Y, with_saw: bool = True) -> None:
    """Lashed X-frame sawbuck holding a freshly felled round timber log + bucksaw at `(-1.00, -0.84)`."""
    for sx in (cx - 0.38, cx + 0.38):
        _beam(pb, (sx, cy - 0.30, 0.0), (sx, cy + 0.28, 0.72), 0.054, 0.048, "Mat_Arch_Timber", DEEP_BARK_TRUNK)
        _beam(pb, (sx, cy + 0.30, 0.0), (sx, cy - 0.28, 0.72), 0.054, 0.048, "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((sx, cy, 0.37), 0.070, 0.070, 0.050, 7, "Mat_Prop_Rope", RAWHIDE_CORD)
    _beam(pb, (cx - 0.44, cy, 0.28), (cx + 0.44, cy, 0.28), 0.040, 0.040, "Mat_Arch_Timber", DARK_OAK)
    pb.add_round_log((cx - 0.60, cy, 0.55), (cx + 0.60, cy, 0.55), 0.110, "Mat_Prop_Log", WARM_TIMBER, LOG_CUT_END, sides=9)
    if with_saw:
        _beam(pb, (cx + 0.48, cy - 0.30, 0.04), (cx + 0.38, cy - 0.16, 0.70), 0.024, 0.022, "Mat_Arch_Timber", HONEY_TIMBER)
        pb.add_box((cx + 0.43, cy - 0.23, 0.35), (0.022, 0.10, 0.54), "Mat_Prop_Iron", "#7A858C", rot_deg=(-14.0, 8.0, 0.0))


# ---------------------------------------------------------------------------
# Shared Smooth Per-Vertex Dirt Clearings & South-Trailing Rim Aprons
# ---------------------------------------------------------------------------

RIM_DIRT_DEEP = "#AE8755"
RIM_DIRT_MID = "#C19B66"
RIM_DIRT_WARM = "#CEA974"
RIM_DIRT_EDGE_BEVEL = "#987549"
RIM_DIRT_BASE_Z = 0.0145
RIM_DIRT_EDGE_Z = 0.0010
RIM_DIRT_FLAT_AO = 0.96
RIM_DIRT_EDGE_AO = 0.82

_RIM_DIRT_SEAM_Y = -0.68
_RIM_TRAIL_MAX_EXTENT = 2.49
_RIM_DIRT_U_FRACS: tuple[float, ...] = (
    0.00, 0.04, 0.10, 0.18, 0.26, 0.34, 0.42, 0.50,
    0.58, 0.66, 0.74, 0.82, 0.90, 0.96, 1.00,
)


def _rim_smoothstep(e0: float, e1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def _rim_u_edge_factor(u: float) -> float:
    d = min(u, 1.0 - u)
    if d >= 0.10:
        return 0.0
    t = 1.0 - d / 0.10
    return t * t * (3.0 - 2.0 * t)


def _eval_rim_dirt_vertex(
    x: float,
    y: float,
    *,
    road_t: float,
    edge_t: float,
    kind: str,
) -> tuple[str, float, float]:
    """Deterministic smooth per-vertex watercolor grading matching `RoadRibbon_Dirt` & `RimCampApron`."""
    w_noise = (
        0.5
        + 0.28 * math.sin(x * 1.45 + y * 0.95)
        + 0.22 * math.cos(x * 0.80 - y * 1.30)
    )
    w_noise = max(0.0, min(1.0, w_noise))
    fine = 0.5 + 0.5 * math.sin(x * 3.1 - y * 2.6)
    if w_noise < 0.5:
        col = lerp_hex(RIM_DIRT_DEEP, RIM_DIRT_MID, w_noise * 2.0)
    else:
        col = lerp_hex(RIM_DIRT_MID, RIM_DIRT_WARM, (w_noise - 0.5) * 2.0)
    col = lerp_hex(col, RIM_DIRT_DEEP, fine * 0.07)

    interior_w = max(0.0, 1.0 - road_t)
    if kind == "logging":
        depth_t = _rim_smoothstep(-1.40, 1.25, y)
        col = lerp_hex(col, "#B28956", depth_t * 0.26 * interior_w)
        d_chop = math.hypot(x - CHOP_X, y - CHOP_Y)
        d_saw = math.hypot(x - SAWBUCK_X, y - SAWBUCK_Y)
        sawdust_t = max(
            _rim_smoothstep(0.72, 0.14, d_chop),
            _rim_smoothstep(0.64, 0.14, d_saw) * 0.88,
        )
        if sawdust_t > 0.001:
            col = lerp_hex(col, "#D5B378", sawdust_t * 0.40 * interior_w)
    else:
        depth_t = _rim_smoothstep(-1.75, -0.75, y)
        col = lerp_hex(col, "#B48D5C", depth_t * 0.18 * interior_w)
        d_dump = math.hypot(x - _SQ_T1_DUMP_X, y - _SQ_T1_DUMP_Y)
        d_pit = math.hypot(x - _SQ_T1_PIT_CX, y - (_SQ_T1_PIT_CY - 0.92))
        gravel_t = max(
            _rim_smoothstep(0.72, 0.12, d_dump),
            _rim_smoothstep(0.65, 0.15, d_pit) * 0.54,
        )
        if gravel_t > 0.001:
            col = lerp_hex(col, "#C5B8A0", gravel_t * 0.44 * interior_w)

    if road_t > 0.001:
        col = lerp_hex(col, RIM_DIRT_MID, _rim_smoothstep(0.0, 1.0, road_t))

    edge_c = max(0.0, min(1.0, edge_t))
    if edge_c > 0.001:
        col = lerp_hex(col, RIM_DIRT_EDGE_BEVEL, edge_c * 0.72)
    pz = RIM_DIRT_BASE_Z + (RIM_DIRT_EDGE_Z - RIM_DIRT_BASE_Z) * edge_c
    ao = RIM_DIRT_FLAT_AO + (RIM_DIRT_EDGE_AO - RIM_DIRT_FLAT_AO) * edge_c
    return col, pz, ao


def _append_smooth_dirt_grid(
    pb: PartBuilder,
    grid: list[list],
    midx: int,
    fallback_cid: int,
) -> None:
    """Triangulate a per-vertex-colored dirt grid with guaranteed upward (+Z) winding."""
    ny = len(grid) - 1
    nx = len(grid[0]) - 1
    for iy in range(ny):
        row0 = grid[iy]
        row1 = grid[iy + 1]
        for ix in range(nx):
            v00, v10 = row0[ix], row0[ix + 1]
            v11, v01 = row1[ix + 1], row1[ix]
            tris = ((v00, v10, v11), (v00, v11, v01)) if ((ix + iy) % 2 == 0) else ((v00, v10, v01), (v10, v11, v01))
            for tri in tris:
                try:
                    f = pb.bm.faces.new(tri)
                except ValueError:
                    continue
                f.material_index = midx
                f[pb.color_layer] = fallback_cid
                f.normal_update()
                if f.normal.z < 0.0:
                    f.normal_flip()


def _export_rim_dirt_trails(
    *,
    kind: str,
    xl_seam: float,
    xr_seam: float,
    seed: int,
) -> None:
    """Export `DirtTrail_NE`, `DirtTrail_NW`, and `DirtTrail_Corner` within `±2.49u` (`worldScene.ts` apron seam)."""
    nv = 16
    y_seam = _RIM_DIRT_SEAM_Y
    lim = _RIM_TRAIL_MAX_EXTENT

    def _build_band_trail(node_name: str, span_fn, trail_seed: int) -> None:
        tpb = PartBuilder(seed=trail_seed)
        midx = tpb._mat_idx("Mat_GroundNoOutline_Path")
        fallback_cid = tpb._color_id(RIM_DIRT_MID)
        grid = []
        for iv in range(nv + 1):
            v = iv / nv
            y = y_seam + (-lim - y_seam) * v
            xl, xr = span_fn(v)
            road_t = _rim_smoothstep(0.34, 0.96, v)
            row = []
            for u in _RIM_DIRT_U_FRACS:
                px = max(-lim, min(lim, xl + (xr - xl) * u))
                edge_t = _rim_u_edge_factor(u)
                col, pz, ao = _eval_rim_dirt_vertex(px, y, road_t=road_t, edge_t=edge_t, kind=kind)
                vert = tpb.bm.verts.new(Vector((px, y, pz)))
                tpb.set_vert_color(vert, col)
                tpb.set_vert_ao(vert, ao)
                row.append(vert)
            grid.append(row)
        _append_smooth_dirt_grid(tpb, grid, midx, fallback_cid)
        tpb.to_object(node_name, smooth_all=True, bake_ground_ao=False)

    if kind == "logging":
        def ne_span(v: float) -> tuple[float, float]:
            xl = xl_seam + (-0.55 - xl_seam) * _rim_smoothstep(0.14, 0.96, v)
            xr = xr_seam + (2.35 - xr_seam) * _rim_smoothstep(0.08, 0.95, v)
            return (xl, xr)

        def nw_span(v: float) -> tuple[float, float]:
            xl = xl_seam + (-2.35 - xl_seam) * _rim_smoothstep(0.24, 0.96, v)
            xr = xr_seam + (0.55 - xr_seam) * _rim_smoothstep(0.32, 0.98, v)
            return (xl, xr)

        p1_l, p1_mid, p1_r = (-0.75, -1.90), (1.30, -1.62), (2.16, -0.70)
    else:
        def ne_span(v: float) -> tuple[float, float]:
            xl = (
                xl_seam
                - 0.10 * math.sin(v * math.pi) * (1.0 - v)
                + (-0.76 - xl_seam) * _rim_smoothstep(0.44, 0.99, v)
            )
            xr = xr_seam + (2.35 - xr_seam) * _rim_smoothstep(0.05, 0.94, v)
            return (xl, xr)

        def nw_span(v: float) -> tuple[float, float]:
            xl = xl_seam + (-2.35 - xl_seam) * _rim_smoothstep(0.26, 0.98, v)
            xr = (
                xr_seam
                + 0.34 * math.sin(min(1.0, v / 0.68) * math.pi)
                + (0.74 - xr_seam) * _rim_smoothstep(0.54, 1.00, v)
            )
            return (xl, xr)

        p1_l, p1_mid, p1_r = (-0.76, -1.96), (1.32, -1.64), (2.06, -0.70)

    _build_band_trail("DirtTrail_NE", ne_span, seed + 701)
    _build_band_trail("DirtTrail_NW", nw_span, seed + 702)

    cpb = PartBuilder(seed=seed + 703)
    midx = cpb._mat_idx("Mat_GroundNoOutline_Path")
    fallback_cid = cpb._color_id(RIM_DIRT_MID)
    cgrid = []
    for iv in range(nv + 1):
        v = iv / nv
        omt = 1.0 - v
        road_t = _rim_smoothstep(0.34, 0.96, v)
        row = []
        for u in _RIM_DIRT_U_FRACS:
            p0x = xl_seam + (xr_seam - xl_seam) * u
            p0y = y_seam
            if u <= 0.5:
                s = u / 0.5
                p2x = 0.70 + (lim - 0.70) * s
                p2y = -lim
                p1x = p1_l[0] + (p1_mid[0] - p1_l[0]) * s
                p1y = p1_l[1] + (p1_mid[1] - p1_l[1]) * s
            else:
                s = (u - 0.5) / 0.5
                p2x = lim
                p2y = -lim + (lim - 0.70) * s
                p1x = p1_mid[0] + (p1_r[0] - p1_mid[0]) * s
                p1y = p1_mid[1] + (p1_r[1] - p1_mid[1]) * s
            px = max(-lim, min(lim, omt * omt * p0x + 2.0 * omt * v * p1x + v * v * p2x))
            py = max(-lim, min(y_seam, omt * omt * p0y + 2.0 * omt * v * p1y + v * v * p2y))
            edge_t = _rim_u_edge_factor(u)
            col, pz, ao = _eval_rim_dirt_vertex(px, py, road_t=road_t, edge_t=edge_t, kind=kind)
            vert = cpb.bm.verts.new(Vector((px, py, pz)))
            cpb.set_vert_color(vert, col)
            cpb.set_vert_ao(vert, ao)
            row.append(vert)
        cgrid.append(row)
    _append_smooth_dirt_grid(cpb, cgrid, midx, fallback_cid)
    cpb.to_object("DirtTrail_Corner", smooth_all=True, bake_ground_ao=False)


def _w3_add_cobble_apron(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    *,
    z0: float = 0.016,
    nx: int = 6,
    ny: int = 3,
    seed: int = 301,
) -> None:
    """Lean 4-sided raised Voronoi-toned flagstone apron matching `path_stone`."""
    rng = random.Random(seed)
    midx = pb._mat_idx("Mat_GroundNoOutline_Stone")
    dx = (x1 - x0) / max(1, nx)
    dy = (y1 - y0) / max(1, ny)
    for iy in range(ny):
        for ix in range(nx):
            cx = x0 + (ix + 0.5) * dx + rng.uniform(-0.08, 0.08) * dx
            cy = y0 + (iy + 0.5) * dy + rng.uniform(-0.08, 0.08) * dy
            hw = dx * rng.uniform(0.40, 0.45)
            hd = dy * rng.uniform(0.40, 0.45)
            h = rng.uniform(0.018, 0.026)
            col = W3_SLATE_STONE[(ix * 3 + iy * 5 + seed) % len(W3_SLATE_STONE)]
            cid = pb._color_id(col, jitter=0.012)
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
            for q in (
                (vt[0], vt[1], vt[2], vt[3]),
                (vb[0], vb[1], vt[1], vt[0]),
                (vb[1], vb[2], vt[2], vt[1]),
                (vb[2], vb[3], vt[3], vt[2]),
                (vb[3], vb[0], vt[0], vt[3]),
            ):
                try:
                    f = pb.bm.faces.new(q)
                except ValueError:
                    continue
                f.material_index = midx
                f[pb.color_layer] = cid


def _w3_add_hanging_carriage_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    sock_name: str,
    anchor: tuple[float, float, float],
    *,
    drop: float = 0.14,
    bracket_from: tuple[float, float, float] | None = None,
    scale: float = 0.86,
) -> None:
    """Hanging wrought-iron lantern; keep `anchor[2] - drop - 0.18*scale >= 1.58u` above floor/ground!"""
    ax, ay, az = anchor
    if bracket_from is not None:
        _beam(pb, bracket_from, (ax, ay, az), 0.038, 0.038, "Mat_Prop_Iron", W3_WROUGHT_IRON)
    _beam(pb, (ax, ay, az), (ax, ay, az - drop + 0.08), 0.026, 0.026, "Mat_Prop_Iron", W3_WROUGHT_IRON)
    sockets[sock_name] = pb.add_lantern(em, (ax, ay, az - drop), iron_hex=W3_WROUGHT_IRON, scale=scale)


def _w3_add_covered_log_rack(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    *,
    z0: float = 0.015,
    front_h: float = 1.66,
    back_h: float = 1.38,
    roof_palette: Sequence[str] = CEDAR_SHINGLE_ROOF,
    stone_feet: bool = False,
    store_planks: bool = False,
    empty_interior: bool = False,
    roof_overhang_x: float = 0.07,
) -> None:
    """Human-scale open-fronted timber rack/lean-to sheltering stacked logs, drying planks, or quarry tools."""
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d = x1 - x0, y1 - y0
    for px in (x0 + 0.06, x1 - 0.06):
        for py, ph in ((y0 + 0.06, front_h), (y1 - 0.06, back_h)):
            if stone_feet:
                pb.add_box((px, py, z0 + 0.07), (0.15, 0.15, 0.14), "Mat_Arch_Stone", W3_SLATE_STONE[1])
            pb.add_box((px, py, z0 + ph * 0.5), (0.09, 0.09, ph), "Mat_Arch_Timber", W3_HEWN_DARK)
    _beam(pb, (x0 + 0.06, y0 + 0.06, z0 + front_h - 0.04), (x1 - 0.06, y0 + 0.06, z0 + front_h - 0.04), 0.09, 0.09, "Mat_Arch_Timber", DARK_OAK)
    _beam(pb, (x0 + 0.06, y1 - 0.06, z0 + back_h - 0.04), (x1 - 0.06, y1 - 0.06, z0 + back_h - 0.04), 0.09, 0.09, "Mat_Arch_Timber", DARK_OAK)

    dy = (y1 + 0.06) - (y0 - 0.07)
    dz = back_h - front_h
    pitch = math.degrees(math.atan2(dz, dy))
    slen = math.hypot(dy, dz)
    pb.add_box((cx, cy, z0 + 0.5 * (front_h + back_h) + 0.03), (w + roof_overhang_x * 1.8, slen, 0.04), "Mat_Arch_Timber", DARK_OAK, rot_deg=(pitch, 0.0, 0.0))
    for i in range(3):
        t = (2 - i + 0.5) / 3.0
        pb.add_box(
            (cx, (y0 - 0.07) + dy * t, z0 + front_h + dz * t + 0.062 + i * 0.005),
            (w + roof_overhang_x * 2.0, (slen / 3.0) * 1.08, 0.042),
            "Mat_Arch_Roof",
            roof_palette[i % len(roof_palette)],
            rot_deg=(pitch, 0.0, 0.0),
        )

    if empty_interior:
        # Back tool-board & plank floor for open quarry tool lean-to
        pb.add_box((cx, y1 - 0.06, z0 + 0.52), (w - 0.14, 0.05, 0.96), "Mat_Arch_Timber", W3_MILLED_CEDAR_B)
        pb.add_box((cx, cy + 0.02, z0 + 0.025), (w - 0.14, d - 0.12, 0.045), "Mat_Arch_Timber", DARK_OAK)
        return

    for sy in (cy - d * 0.28, cy + d * 0.28):
        pb.add_box((cx, sy, z0 + 0.035), (w - 0.16, 0.09, 0.07), "Mat_Arch_Timber", DARK_OAK)
    if store_planks:
        for ti in range(3):
            pz = z0 + 0.11 + ti * 0.17
            col = W3_MILLED_CEDAR_A if ti % 2 == 0 else W3_MILLED_CEDAR_B
            for ox in (-w * 0.20, w * 0.20):
                pb.add_box((cx + ox, cy, pz), (w * 0.34, d * 0.72, 0.098), "Mat_Arch_Timber", col)
    else:
        for row_i, cnt in ((0, 3), (1, 2)):
            rz = z0 + 0.13 + row_i * 0.145
            for k in range(cnt):
                ox = (k - 0.5 * (cnt - 1)) * 0.21
                pb.add_round_log(
                    (cx + ox, cy - d * 0.36, rz),
                    (cx + ox, cy + d * 0.36, rz),
                    0.082,
                    "Mat_Prop_Log",
                    WOOD_BARK_TONES[(row_i + k) % len(WOOD_BARK_TONES)],
                    LOG_CUT_END,
                    sides=7,
                )


def _w3_add_elevated_log_skid(
    pb: PartBuilder,
    cx: float = SKID_X,
    cy: float = SKID_Y,
    *,
    elevated: bool = False,
    iron_bound: bool = False,
) -> float:
    """Grounded (`T2`) or elevated heavy-timber cribbing loading skid (`T3..T5`) for `Stock_Primary_1..4`."""
    w, d = 0.98, 0.94
    if not elevated:
        return _add_log_skid(pb, cx, cy, w=1.06, d=d, rustic=True)

    for sx in (-w * 0.36, w * 0.36):
        pb.add_box((cx + sx, cy, 0.045), (0.11, d, 0.09), "Mat_Arch_Timber", W3_HEWN_DARK)
    for sy in (-d * 0.34, 0.0, d * 0.34):
        pb.add_box((cx, cy + sy, 0.125), (w, 0.12, 0.075), "Mat_Arch_Timber", DARK_OAK)
    for k in range(4):
        px = cx - 0.33 + k * 0.22
        pb.add_box((px, cy, 0.18), (0.16, d * 0.90, 0.036), "Mat_Arch_Timber", W3_MILLED_CEDAR_A if k % 2 == 0 else W3_MILLED_CEDAR_B)
    for px in (-0.45, 0.45):
        for py in (-0.36, 0.36):
            pb.add_box((cx + px, cy + py, 0.40), (0.074, 0.074, 0.44), "Mat_Arch_Timber", W3_HEWN_DARK)
            if iron_bound:
                pb.add_box((cx + px, cy + py, 0.56), (0.088, 0.088, 0.042), "Mat_Prop_Iron", W3_WROUGHT_IRON)
                pb.add_box((cx + px, cy + py, 0.24), (0.088, 0.088, 0.042), "Mat_Prop_Iron", W3_WROUGHT_IRON)
    return 0.200


# ===========================================================================
# 1. LOGGING CAMP (`logging_camp_t1..t5`, 5x5, DEEP FOREST RIM)
# ===========================================================================


def _add_logging_cutout_clearing(pb: PartBuilder, fpb: PartBuilder, seed: int = 6301) -> None:
    """Smooth packed-earth workyard clearing (`y in [-0.68, +1.42]`) stitched to `DirtTrail_*` + DF1-B edge flora."""
    midx = pb._mat_idx("Mat_GroundNoOutline_Path")
    fallback_cid = pb._color_id(RIM_DIRT_MID)
    y_min = _RIM_DIRT_SEAM_Y
    y_max = 1.42
    xl_seam, xr_seam = -1.62, 1.82
    ny = 14

    def core_x_span(ty: float) -> tuple[float, float]:
        xl = xl_seam - 0.10 * math.sin(min(1.0, ty / 0.65) * math.pi) + 0.56 * _rim_smoothstep(0.42, 1.0, ty)
        xr = xr_seam - 0.68 * _rim_smoothstep(0.28, 1.0, ty)
        if ty > 0.80:
            t_cap = (ty - 0.80) / 0.20
            shrink = 1.0 - math.sqrt(max(0.0, 1.0 - t_cap * t_cap))
            xm = 0.5 * (xl + xr)
            hw = max(0.18, 0.5 * (xr - xl) * (1.0 - 0.62 * shrink))
            xl, xr = xm - hw, xm + hw
        return (xl, xr)

    grid = []
    for iy in range(ny + 1):
        ty = iy / ny
        y = y_min + (y_max - y_min) * ty
        xl, xr = core_x_span(ty)
        back_edge = _rim_smoothstep(0.82, 1.0, ty)
        row = []
        for u in _RIM_DIRT_U_FRACS:
            px = xl + (xr - xl) * u
            edge_t = max(_rim_u_edge_factor(u), back_edge)
            col, pz, ao = _eval_rim_dirt_vertex(px, y, road_t=0.0, edge_t=edge_t, kind="logging")
            vert = pb.bm.verts.new(Vector((px, y, pz)))
            pb.set_vert_color(vert, col)
            pb.set_vert_ao(vert, ao)
            row.append(vert)
        grid.append(row)

    _append_smooth_dirt_grid(pb, grid, midx, fallback_cid)
    _export_rim_dirt_trails(kind="logging", xl_seam=xl_seam, xr_seam=xr_seam, seed=seed)

    add_forest_floor_relief(
        pb,
        (
            (-1.80,  1.26, 0.72, 0.68, 0.085, "moss"),
            ( 1.58,  0.98, 0.82, 0.76, 0.085, "humus"),
            (-1.92, -1.20, 0.58, 0.50, 0.075, "moss"),
            ( 1.90, -0.04, 0.60, 0.56, 0.080, "moss"),
        ),
        seed=seed + 11,
    )
    add_angular_buried_stone(pb, -1.82,  1.34, 0.22, 0.18, 0.16, yaw_deg=24.0, seed=seed + 1, sink=0.46, mossy=True)
    add_angular_buried_stone(pb,  1.46,  1.18, 0.20, 0.16, 0.15, yaw_deg=-32.0, seed=seed + 2, sink=0.48, mossy=True)
    add_angular_buried_stone(pb, -1.94, -1.42, 0.18, 0.14, 0.13, yaw_deg=48.0, seed=seed + 3, sink=0.50, mossy=False)

    add_painterly_woodland_shrub(fpb, -1.90,  1.14, 0.86, seed=seed + 21, tone="deep")
    add_painterly_woodland_shrub(fpb,  1.78,  0.66, 0.88, seed=seed + 22, tone="pine")
    add_painterly_woodland_shrub(fpb,  0.34,  1.64, 0.86, seed=seed + 23, tone="deep")
    add_painterly_woodland_shrub(fpb, -1.88, -1.24, 0.84, seed=seed + 24, tone="warm", has_berries=True)
    add_muted_woodland_fern(fpb, -1.82, -0.36, 0.76, seed=seed + 25)
    add_muted_woodland_fern(fpb,  1.70,  0.24, 0.74, seed=seed + 26)
    add_muted_woodland_fern(fpb,  0.52,  1.52, 0.72, seed=seed + 27)


def _add_fresh_axe_stump(
    pb: PartBuilder,
    x: float,
    y: float,
    r_bot: float,
    r_top: float,
    h: float,
    *,
    with_chips: bool = True,
    seed: int = 1,
) -> None:
    rng = random.Random(seed)
    chip_pal = ("#D9BA7C", "#CEAD6E", "#E1C68D")
    pb.add_frustum((x, y, h * 0.5), r_bot, r_top, h, 9, "Mat_Prop_Log", DEEP_BARK_TRUNK)
    pb.add_frustum((x, y, h + 0.004), r_top * 0.94, r_top * 0.92, 0.012, 9, "Mat_Prop_LogEnd", LOG_CUT_END)
    pb.add_frustum((x, y, h + 0.010), r_top * 0.56, r_top * 0.54, 0.008, 8, "Mat_Prop_LogEnd", "#CE9E65")
    for k in range(4):
        ang = k * (math.pi * 0.5) + rng.uniform(-0.35, 0.35)
        dx, dy = math.cos(ang), math.sin(ang)
        pb.add_beam_between(
            (x + dx * r_top * 0.65, y + dy * r_top * 0.65, h * 0.42),
            (x + dx * (r_bot * 1.48), y + dy * (r_bot * 1.48), 0.02),
            r_bot * 0.24,
            r_bot * 0.16,
            "Mat_Prop_Log",
            DEEP_BARK_TRUNK,
        )
    if with_chips:
        for _ in range(5):
            a = rng.uniform(0.0, math.tau)
            d = rng.uniform(r_bot * 1.15, r_bot * 1.95)
            pb.add_box(
                (x + math.cos(a) * d, y + math.sin(a) * d, 0.022),
                (rng.uniform(0.06, 0.11), rng.uniform(0.03, 0.06), 0.016),
                "Mat_Prop_LogEnd",
                chip_pal[rng.randrange(len(chip_pal))],
                rot_deg=(rng.uniform(-8, 8), rng.uniform(-8, 8), rng.uniform(0, 180)),
            )


def _add_woodcutter_campfire(pb: PartBuilder, em: EmissiveBuilder, sockets: dict, cx: float, cy: float) -> tuple[float, float, float]:
    """Low riverstone woodcutter campfire ring + `Emissive_Hearth` + `light_hearth_01`; returns `Chimney_Socket`."""
    stone_pal = ("#6A7073", "#585E62", "#7B8081", "#62686B")
    pb.add_frustum((cx, cy, 0.015), 0.25, 0.23, 0.030, 9, "Mat_GroundNoOutline_Ash", "#353331")
    for k in range(7):
        ang = (math.tau * k) / 7.0 + 0.2
        pb.add_smooth_ellipsoid(
            (cx + math.cos(ang) * 0.24, cy + math.sin(ang) * 0.24, 0.055),
            (0.082, 0.068, 0.058),
            "Mat_Rock_Stone",
            stone_pal[k % len(stone_pal)],
            u_segs=6,
            v_segs=4,
            wobble=0.12,
            flatten_bottom=0.50,
        )
    for yaw in (20.0, 78.0, 138.0):
        a = math.radians(yaw)
        pb.add_round_log(
            (cx - math.cos(a) * 0.17, cy - math.sin(a) * 0.17, 0.048),
            (cx + math.cos(a) * 0.17, cy + math.sin(a) * 0.17, 0.088),
            0.032,
            "Mat_Prop_Log",
            "#3F2B1D",
            "#5B3E28",
            sides=6,
        )
    em.add_tapered_prism((cx, cy, 0.095), 0.095, 0.035, 0.11, 6, "Emissive_Hearth")
    em.add_tapered_prism((cx + 0.02, cy - 0.01, 0.155), 0.055, 0.010, 0.11, 5, "Emissive_Lantern")
    sockets["light_hearth_01"] = (round(cx, 4), round(cy, 4), 0.28)
    return (round(cx, 4), round(cy, 4), 0.34)


def _forester_add_saddle_notched_log_walls(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    n_courses: int = 6,
    notch_ext: float = 0.13,
    z_peak: float | None = None,
) -> None:
    """Human-scale saddle-notched hewn pine-log cabin walls with warm clay chinking & projecting corner log-ends."""
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d, h = x1 - x0, y1 - y0, z1 - z0
    pb.add_box((cx, cy, z0 + h * 0.5), (w - 0.06, d - 0.06, h - 0.02), "Mat_Arch_Plaster", CLAY_DAUB)

    dz = h / n_courses
    log_r = dz * 0.52
    x_len = w + notch_ext * 2.0
    y_len = d + notch_ext * 2.0
    cap_sz = log_r * 1.44

    for ci in range(n_courses):
        cz = z0 + (ci + 0.5) * dz
        zx = cz - dz * 0.14
        zy = min(z1 - log_r * 0.55, cz + dz * 0.14)
        col_x = FORESTER_LOG_TONES[ci % len(FORESTER_LOG_TONES)]
        col_y = FORESTER_LOG_TONES[(ci + 1) % len(FORESTER_LOG_TONES)]
        for py in (y0, y1):
            pb.add_frustum((cx, py, zx), log_r, log_r, x_len, 6, "Mat_Prop_Log", col_x, rot_deg=(0.0, 90.0, 0.0))
            for sx in (-1.0, 1.0):
                ex = cx + sx * (x_len * 0.5 + 0.006)
                pb.add_box((ex, py, zx), (0.014, cap_sz, cap_sz), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(30.0, 0.0, 0.0))
        for px in (x0, x1):
            pb.add_frustum((px, cy, zy), log_r, log_r, y_len, 6, "Mat_Prop_Log", col_y, rot_deg=(90.0, 0.0, 0.0))
            for sy in (-1.0, 1.0):
                ey = cy + sy * (y_len * 0.5 + 0.006)
                pb.add_box((px, ey, zy), (cap_sz, 0.014, cap_sz), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 30.0, 0.0))

    if z_peak is not None and z_peak > z1 + 0.08:
        pb.add_gable_prism("X", x0, x1, y0 + 0.02, y1 - 0.02, z1 - 0.02, z_peak - 0.02, "Mat_Arch_Timber", FORESTER_LOG_TONES[1])


def _forester_add_stone_chimney(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    z_top: float,
    *,
    base_w: float = 0.42,
    palette: Sequence[str] = FORESTER_RIVERSTONE,
    iron_flue_cap: bool = False,
) -> tuple[float, float, float]:
    """Stout tapered stone chimney finishing at `z_top`; returns `Chimney_Socket` `(x, y, z_top + 0.03)`."""
    cap_reserve = 0.24 if iron_flue_cap else 0.14
    shaft_h = max(0.30, (z_top - z0) - cap_reserve)
    n_tiers = 4
    dz = shaft_h / n_tiers
    for ti in range(n_tiers):
        frac = ti / max(1, n_tiers - 1)
        sc = 1.04 - 0.22 * frac
        cz = z0 + (ti + 0.5) * dz
        wt = base_w * sc
        pb.add_box((x, y, cz), (wt, wt * 0.94, dz * 1.04), "Mat_Arch_Stone", palette[ti % len(palette)])
    tw = base_w * 0.80
    z_cap_base = z0 + shaft_h
    pb.add_box((x, y, z_cap_base + 0.03), (tw * 1.16, tw * 1.10, 0.06), "Mat_Arch_Stone", W3_DRESSED_CAP)
    if iron_flue_cap:
        pb.add_frustum((x, y, z_cap_base + 0.14), 0.088, 0.078, 0.18, 7, "Mat_Prop_Iron", W3_WROUGHT_IRON)
        pb.add_frustum((x, y, z_top - 0.025), 0.13, 0.026, 0.05, 7, "Mat_Prop_Iron", W3_WROUGHT_IRON)
    else:
        pb.add_frustum((x, y, z_top - 0.045), 0.092, 0.078, 0.11, 7, "Mat_Arch_Brick", BRICK_PALETTE[0])
    return (round(x, 4), round(y, 4), round(z_top + 0.03, 4))


def _forester_add_corduroy_entry(pb: PartBuilder, cx: float, y_start: float, y_end: float, n_logs: int = 3) -> None:
    """Rustic woodland split-log corduroy path sleepers."""
    for i in range(n_logs):
        t = (i + 0.5) / n_logs
        ly = y_start + (y_end - y_start) * t
        lw = 0.88 + 0.08 * math.sin(i * 1.9)
        col = FORESTER_LOG_TONES[i % len(FORESTER_LOG_TONES)]
        pb.add_frustum((cx + ((i % 2) - 0.5) * 0.05, ly, 0.020), 0.046, 0.044, lw, 5, "Mat_Prop_Log", col, rot_deg=(0.0, 90.0, ((i % 3) - 1) * 2.5))


def build_logging_camp_t1(out_dir: str) -> AssetExportRecord:
    """
    `logging_camp_t1` (Lv.1): Carved directly out of locked `DF1-B` Deep Forest rim plot —
    human-scale diagonally angled (`+26°`) pioneer forester A-frame canvas shelter (`ridge = 1.76u`,
    clear front opening `>= 1.66u` so a `1.45u` Lumberjack steps right inside), riverstone campfire
    ring with explicit `Chimney_Socket`, 3-rail log-rolling skidway, fresh axe-cut stumps, gnarled oak
    chopping block, lashed sawbuck, canonical `wood_torch`, and 9-log `Stock_Primary_1..4` timber skid.
    """
    clear_scene()
    pb = PartBuilder(seed=6301)
    fpb = PartBuilder(seed=6351)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_logging_cutout_clearing(pb, fpb, seed=6301)

    _add_fresh_axe_stump(pb,  0.76,  0.62, 0.27, 0.21, 0.32, with_chips=True, seed=631)
    _add_fresh_axe_stump(pb,  1.84,  0.02, 0.26, 0.20, 0.28, with_chips=True, seed=632)
    _add_fresh_axe_stump(pb, -1.98,  0.54, 0.24, 0.18, 0.27, with_chips=True, seed=633)
    _add_fresh_axe_stump(pb, -1.86, -0.86, 0.22, 0.17, 0.24, with_chips=True, seed=634)
    _add_fresh_axe_stump(pb, -1.86, -1.46, 0.17, 0.13, 0.20, with_chips=True, seed=635)

    # Human-scale Pioneer Forester A-Frame Canvas Shelter (`ridge_z = 1.76u`, clear front opening `1.68u >= 1.52u`)
    hcx, hcy, hyaw = -1.18, 0.50, 26.0
    hw, hd, ridge_z = 0.68, 0.54, 1.76
    a_rad = math.radians(hyaw)
    ca, sa = math.cos(a_rad), math.sin(a_rad)

    def tp(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (hcx + lx * ca - ly * sa, hcy + lx * sa + ly * ca, lz)

    # Low knee-wall side stakes (`z = 0.0..0.34u`) + crossed peeled-pine A-frame poles rising to `1.88u` tips
    for ly in (-hd, hd):
        for sgn in (-1.0, 1.0):
            pb.add_frustum(tp(sgn * (hw + 0.04), ly, 0.18), 0.036, 0.032, 0.36, 6, "Mat_Arch_Timber", DEEP_BARK_TRUNK)
        pb.add_beam_between(tp(-hw - 0.04, ly, 0.30), tp(0.07, ly, ridge_z + 0.12), 0.058, 0.058, "Mat_Arch_Timber", DEEP_BARK_TRUNK)
        pb.add_beam_between(tp( hw + 0.04, ly, 0.30), tp(-0.07, ly, ridge_z + 0.12), 0.058, 0.058, "Mat_Arch_Timber", DEEP_BARK_TRUNK)
        pb.add_frustum(tp(0.0, ly, ridge_z + 0.01), 0.072, 0.072, 0.062, 7, "Mat_Prop_Rope", RAWHIDE_CORD)
    pb.add_beam_between(tp(0.0, -hd - 0.22, ridge_z), tp(0.0, hd + 0.16, ridge_z), 0.064, 0.064, "Mat_Arch_Timber", DARK_OAK)
    for sgn in (-1.0, 1.0):
        pb.add_beam_between(tp(sgn * (hw + 0.04), -hd - 0.12, 0.32), tp(sgn * (hw + 0.04), hd + 0.12, 0.32), 0.046, 0.046, "Mat_Arch_Timber", LOG_BARK)

    # Split-plank interior floor & rear closing canvas gable flap
    pb.add_box(tp(0.0, 0.04, 0.026), (hw * 1.72, hd * 1.62, 0.038), "Mat_Arch_Timber", "#725538", rot_deg=(0.0, 0.0, hyaw))
    pb.add_solid(
        [
            tp(-hw, hd - 0.04, 0.02),
            tp( hw, hd - 0.04, 0.02),
            tp(0.0, hd - 0.04, ridge_z - 0.03),
            tp(-hw, hd + 0.04, 0.02),
            tp( hw, hd + 0.04, 0.02),
            tp(0.0, hd + 0.04, ridge_z - 0.03),
        ],
        [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)],
        "Mat_Arch_Awning",
        "#BFA984",
    )

    # Taut weathered tan canvas tarp slopes from `z = 0.32u` side rails up to `ridge_z + 0.04 = 1.80u`
    PLAIN_TAN_CANVAS = "#D2BE98"
    for side in (-1.0, 1.0):
        ex = (-hw - 0.10) if side < 0 else (hw + 0.10)
        ly0, ly1 = -hd - 0.16, hd + 0.16
        add_canvas_quad(
            pb,
            tp(ex, ly0, 0.30),
            tp(ex, ly1, 0.30),
            tp(0.0, ly1, ridge_z + 0.04),
            tp(0.0, ly0, ridge_z + 0.04),
            PLAIN_TAN_CANVAS,
            thick=0.042,
        )
        for sy in (-hd * 0.72, hd * 0.72):
            sx_peg = ex + side * 0.14
            pb.add_beam_between(tp(ex, sy, 0.30), tp(sx_peg, sy, 0.03), 0.018, 0.018, "Mat_Prop_Rope", RAWHIDE_CORD)
            pb.add_frustum(tp(sx_peg, sy, 0.06), 0.020, 0.015, 0.13, 5, "Mat_Prop_Wood", DARK_OAK)

    # Interior woodcutter barrel, crate & stacked firewood
    pb.add_frustum(tp(-0.24, 0.18, 0.18), 0.115, 0.125, 0.36, 9, "Mat_Prop_Barrel", WARM_OAK)
    pb.add_frustum(tp(-0.24, 0.18, 0.26), 0.128, 0.128, 0.020, 9, "Mat_Prop_Iron", IRON_DARK)
    pb.add_box(tp(0.22, 0.16, 0.14), (0.25, 0.22, 0.22), "Mat_Prop_Crate", CEDAR_PLANK, rot_deg=(0, 0, hyaw - 12))

    # 3-Rail Stepped Log-Rolling Skidway on East side
    for sx in (0.58, 1.02, 1.44):
        pb.add_beam_between((sx, 0.42, 0.28), (sx, -0.32, 0.10), 0.058, 0.058, "Mat_Prop_Log", DEEP_BARK_TRUNK)
        pb.add_frustum((sx, 0.42, 0.14), 0.048, 0.044, 0.28, 6, "Mat_Prop_Log", DARK_OAK)
    for ly, lz, tone in ((0.26, 0.33, LOG_BARK), (0.02, 0.26, "#C9985A"), (-0.20, 0.20, WARM_TIMBER)):
        pb.add_round_log((0.46, ly, lz), (1.56, ly, lz), 0.098, "Mat_Prop_Log", tone, LOG_CUT_END, sides=8)

    # Stone Campfire Ring + Explicit `Chimney_Socket` + Canonical `wood_torch`
    chim_loc = _add_woodcutter_campfire(pb, em, sockets, -0.02, 0.64)
    _add_chimney_socket(chim_loc)
    sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, 0.58, -1.66)

    # Canonical Workyard Stations & 9-Log `Stock_Primary_1..4` Skid
    _add_chopping_block(pb, CHOP_X, CHOP_Y)
    _add_sawhorse(pb, SAWBUCK_X, SAWBUCK_Y, with_saw=True)
    for dy in (-0.34, 0.34):
        pb.add_round_log((SKID_X - 0.56, SKID_Y + dy, 0.058), (SKID_X + 0.56, SKID_Y + dy, 0.058), 0.058, "Mat_Prop_Log", DEEP_BARK_TRUNK, LOG_CUT_END, sides=7)
    for sx in (-0.54, 0.54):
        for sy in (-0.38, 0.38):
            pb.add_frustum((SKID_X + sx, SKID_Y + sy, 0.18), 0.036, 0.030, 0.38, 6, "Mat_Prop_Log", DARK_OAK)
    _populate_log_stockpile(SKID_X, SKID_Y, 0.115)

    clamp_pb_footprint(pb, 2.46, 2.46)
    clamp_pb_footprint(fpb, 2.46, 2.46)
    _clamp_emissive_footprint(em, 2.46, 2.46)
    pb.to_object("LoggingCamp_T1_Body", smooth_angle_deg=34.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("LoggingCamp_T1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "logging_camp_t1", "building", footprint=(5, 5))


def build_logging_camp_t2(out_dir: str) -> AssetExportRecord:
    """
    `logging_camp_t2` (Lv.2-3): Hewn-log forester cabin (`wall eave = 1.60u >= 1.56u` above floor,
    world eave `1.76u`, door `0.64u x 1.38u`, golden thatch `ridge = 2.24u`), compact cast-iron
    stove-pipe flue (`z_top = 2.44u`) + explicit `Chimney_Socket`, covered log rack & human-scale lanterns.
    """
    clear_scene()
    pb = PartBuilder(seed=6302)
    fpb = PartBuilder(seed=6352)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_logging_cutout_clearing(pb, fpb, seed=6302)
    _add_fresh_axe_stump(pb,  1.84,  0.02, 0.25, 0.19, 0.27, with_chips=True, seed=632)
    _add_fresh_axe_stump(pb, -1.98,  0.54, 0.24, 0.18, 0.26, with_chips=False, seed=633)
    _add_fresh_axe_stump(pb, -1.86, -0.86, 0.22, 0.17, 0.23, with_chips=False, seed=634)
    _add_fresh_axe_stump(pb, -1.86, -1.46, 0.17, 0.13, 0.19, with_chips=False, seed=635)

    # 1. Human-Scale Saddle-Notched Hewn-Log Forester Cabin (`z_plinth=0.16`, `z_eave=1.76`, `z_ridge=2.24`)
    x0, x1, y0, y1 = -1.62, 0.06, 0.42, 1.36
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    _add_clean_box_plinth(pb, x0 - 0.03, x1 + 0.03, y0 - 0.03, y1 + 0.03, 0.0, 0.16, palette=W3_SLATE_STONE, add_quoins=False)
    _forester_add_saddle_notched_log_walls(pb, x0, x1, y0, y1, 0.16, 1.76, n_courses=6, notch_ext=0.12, z_peak=2.22)
    _add_sculpted_thatch_gable_roof(
        pb, x0, x1, y0, y1, z_eave=1.74, z_ridge=2.24, overhang_x=0.18, overhang_front=0.28, overhang_back=0.16, n_tiers=2, timber_hex=DARK_OAK
    )
    for px in (x0 + 0.12, x1 - 0.12):
        pb.add_frustum((px, y0 - 0.22, 0.84), 0.056, 0.050, 1.68, 7, "Mat_Arch_Timber", LOG_BARK)

    # Human-scale `0.64u x 1.38u` door + stone threshold step + glowing cabin window
    door_x = -1.16
    pb.add_box((door_x, y0 - 0.16, 0.08), (0.82, 0.28, 0.16), "Mat_Arch_Stone", W3_SLATE_STONE[2])
    _add_plank_door(pb, (door_x, y0 - 0.02, 0.16), 0.64, 1.38, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    _add_clean_window(pb, em, (-0.32, y0 - 0.02, 1.06), 0.42, 0.44, facing="-Y", shutter_hex=SHUTTER_GREEN)
    sockets["light_window_01"] = (-0.32, round(y0 - 0.20, 4), 1.06)

    # Compact Cast-Iron Woodstove Pipe Flue + Rain Cap (`z_top = 2.44u`) + `Chimney_Socket` (`2.47u`)
    flue_x, flue_y = -1.36, 0.68
    pb.add_box((flue_x, flue_y, 2.02), (0.26, 0.26, 0.16), "Mat_Arch_Stone", FORESTER_RIVERSTONE[1])
    pb.add_frustum((flue_x, flue_y, 2.24), 0.078, 0.070, 0.34, 8, "Mat_Prop_Iron", W3_WROUGHT_IRON)
    pb.add_frustum((flue_x, flue_y, 2.20), 0.092, 0.092, 0.032, 8, "Mat_Prop_Iron", STEEL_BRIGHT)
    pb.add_frustum((flue_x, flue_y, 2.415), 0.125, 0.024, 0.05, 8, "Mat_Prop_Iron", W3_WROUGHT_IRON)
    _add_chimney_socket((flue_x, flue_y, 2.47))

    # 2. Covered Log Rack, Workyard Stations, `Stock_Primary_1..4` Skid & Human-Scale Lanterns (`bottom >= 1.59u`)
    _w3_add_covered_log_rack(pb, 0.36, 1.48, 0.40, 1.18, front_h=1.58, back_h=1.32, roof_palette=THATCH_GOLDEN, stone_feet=False, store_planks=False)
    _add_chopping_block(pb, CHOP_X, CHOP_Y)
    _add_sawhorse(pb, SAWBUCK_X, SAWBUCK_Y, with_saw=True)
    deck_z = _w3_add_elevated_log_skid(pb, SKID_X, SKID_Y, elevated=False, iron_bound=False)
    _populate_log_stockpile(SKID_X, SKID_Y, deck_z)

    _add_lantern_post(pb, em, sockets, "light_lantern_01", (0.52, -1.64, 0.0), height=1.96, arm_offset=(-0.18, -0.06))
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_02", (-0.72, y0 - 0.26, 1.88), drop=0.14, bracket_from=(-0.72, y0 - 0.04, 1.88), scale=0.84
    )

    clamp_pb_footprint(pb, 2.46, 2.46)
    clamp_pb_footprint(fpb, 2.46, 2.46)
    _clamp_emissive_footprint(em, 2.46, 2.46)
    pb.to_object("LoggingCamp_T2_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("LoggingCamp_T2_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "logging_camp_t2", "building", footprint=(5, 5))


def build_logging_camp_t3(out_dir: str) -> AssetExportRecord:
    """
    `logging_camp_t3` (Lv.4-5): Milled-cedar plank timber lodge w/ covered front porch (`wall eave = 1.68u`
    above floor, `porch header = 1.58u >= 1.56u` clear above `0.22u` deck, door `0.64u x 1.38u`,
    `ridge = 2.54u`), riverstone/iron stove chimney (`z_top = 2.74u`) + `Chimney_Socket`, & elevated log skid.
    """
    clear_scene()
    pb = PartBuilder(seed=6303)
    fpb = PartBuilder(seed=6353)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_logging_cutout_clearing(pb, fpb, seed=6303)
    _add_fresh_axe_stump(pb,  1.84,  0.02, 0.24, 0.18, 0.25, with_chips=False, seed=632)
    _add_fresh_axe_stump(pb, -1.98,  0.54, 0.23, 0.18, 0.24, with_chips=False, seed=633)
    _add_fresh_axe_stump(pb, -1.86, -0.86, 0.21, 0.16, 0.22, with_chips=False, seed=634)

    # 1. Milled-Cedar Plank Timber Lodge (`z_plinth=0.22`, `z_eave=1.90`, `z_ridge=2.54`)
    x0, x1, y0, y1 = -1.66, 0.10, 0.42, 1.38
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    _add_clean_box_plinth(pb, x0 - 0.03, x1 + 0.03, y0 - 0.03, y1 + 0.03, 0.0, 0.22, palette=W3_SLATE_STONE, add_quoins=False)
    n_bands = 6
    wall_h = 1.90 - 0.22
    for k in range(n_bands):
        pz = 0.22 + (k + 0.5) * (wall_h / n_bands)
        pcol = W3_MILLED_CEDAR_A if k % 2 == 0 else W3_MILLED_CEDAR_B
        pb.add_box((cx, cy, pz), (x1 - x0, y1 - y0, (wall_h / n_bands) * 0.94), "Mat_Arch_Timber", pcol)
    _add_timber_framing(pb, x0, x1, y0, y1, 0.22, 1.90, x_posts=(-0.74,), y_posts=(cy,), timber_hex=W3_HEWN_DARK, add_braces=True)
    pb.add_gable_prism("X", x0, x1, y0, y1, 1.90, 2.52, "Mat_Arch_Timber", W3_MILLED_CEDAR_B)
    _add_crisp_gable_roof(pb, "X", x0, x1, y0, y1, 1.88, 2.54, CEDAR_SHINGLE_ROOF, W3_HEWN_DARK, overhang=0.16, shingle_w=0.64, course_step=0.52)

    # Covered West Front Porch (`x in [-1.64, -0.76]`, `y in [0.00, 0.42]`, deck `z = 0.22`, header bottom `z = 1.80 -> 1.58u` clear!)
    px0, px1, py0 = -1.64, -0.76, 0.00
    pcx = 0.5 * (px0 + px1)
    pb.add_box((pcx, 0.21, 0.11), (px1 - px0, 0.42, 0.22), "Mat_Arch_Timber", W3_MILLED_CEDAR_DARK)
    pb.add_box((pcx, -0.14, 0.055), (0.76, 0.24, 0.11), "Mat_Arch_Stone", W3_SLATE_STONE[2])
    for px in (px0 + 0.06, px1 - 0.06):
        pb.add_box((px, py0 + 0.05, 0.22 + 0.81), (0.09, 0.09, 1.62), "Mat_Arch_Timber", W3_HEWN_DARK)
    _beam(pb, (px0 + 0.04, py0 + 0.05, 1.845), (px1 - 0.04, py0 + 0.05, 1.845), 0.09, 0.09, "Mat_Arch_Timber", W3_HEWN_DARK)
    _add_crisp_shingle_slope(
        pb, (px0 - 0.06, py0 - 0.04, 1.86), (px1 + 0.06, py0 - 0.04, 1.86), (px0 - 0.06, y0 + 0.02, 2.10), (px1 + 0.06, y0 + 0.02, 2.10),
        CEDAR_SHINGLE_ROOF, shingle_w=0.46, course_step=0.42,
    )

    # Human-scale `0.64u x 1.38u` door + shuttered glowing windows
    _add_plank_door(pb, (pcx, y0, 0.22), 0.64, 1.38, facing="-Y", frame_hex=W3_HEWN_DARK, plank_hex=HONEY_OAK)
    _add_clean_window(pb, em, (-0.28, y0, 1.12), 0.44, 0.46, facing="-Y", shutter_hex=SHUTTER_GREEN)
    _add_clean_window(pb, em, (x0, cy, 1.12), 0.40, 0.44, facing="-X", shutter_hex=SHUTTER_GREEN)
    sockets["light_window_01"] = (-0.28, round(y0 - 0.18, 4), 1.12)
    sockets["light_window_02"] = (round(x0 - 0.18, 4), round(cy, 4), 1.12)

    # Riverstone & Iron-Capped Stove Chimney (`z_top = 2.74u`) + `Chimney_Socket` (`2.77u`)
    chim_sock = _forester_add_stone_chimney(pb, -1.42, 0.62, z0=1.80, z_top=2.74, base_w=0.38, palette=FORESTER_RIVERSTONE, iron_flue_cap=True)
    _add_chimney_socket(chim_sock)

    # 2. Covered Drying Rack, Workyard Stations, Elevated Log Skid & Human-Scale Lanterns
    _w3_add_covered_log_rack(pb, 0.38, 1.52, 0.38, 1.18, front_h=1.62, back_h=1.34, roof_palette=CEDAR_SHINGLE_ROOF, stone_feet=True, store_planks=False)
    _add_chopping_block(pb, CHOP_X, CHOP_Y)
    _add_sawhorse(pb, SAWBUCK_X, SAWBUCK_Y, with_saw=True)
    deck_z = _w3_add_elevated_log_skid(pb, SKID_X, SKID_Y, elevated=True, iron_bound=False)
    _populate_log_stockpile(SKID_X, SKID_Y, deck_z)

    _add_lantern_post(pb, em, sockets, "light_lantern_01", (0.50, -1.66, 0.0), height=1.98, arm_offset=(-0.18, -0.06))
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_02", (px1 + 0.08, py0 - 0.06, 1.96), drop=0.12, bracket_from=(px1 - 0.04, py0 + 0.04, 1.94), scale=0.84
    )

    clamp_pb_footprint(pb, 2.46, 2.46)
    clamp_pb_footprint(fpb, 2.46, 2.46)
    _clamp_emissive_footprint(em, 2.46, 2.46)
    pb.to_object("LoggingCamp_T3_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("LoggingCamp_T3_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "logging_camp_t3", "building", footprint=(5, 5))


def build_logging_camp_t4(out_dir: str) -> AssetExportRecord:
    """
    `logging_camp_t4` (Lv.6-7): Heavy Timber & Dressed-Stone Forestry Guild Lodge w/ warm terracotta
    shingle roof (`wall eave = 1.76u >= 1.72u` above `0.24u` floor, world eave `2.00u`, door `0.66u x 1.40u`,
    `ridge = 2.84u`, tall stone chimney `z_top = 3.06u` + `Chimney_Socket`), covered saw-filing porch,
    and iron-bound elevated `Stock_Primary_1..4` log skid.
    """
    clear_scene()
    pb = PartBuilder(seed=6304)
    fpb = PartBuilder(seed=6354)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_logging_cutout_clearing(pb, fpb, seed=6304)
    _add_fresh_axe_stump(pb,  1.84, 0.02, 0.23, 0.18, 0.24, with_chips=False, seed=632)
    _add_fresh_axe_stump(pb, -1.98, 0.54, 0.22, 0.17, 0.23, with_chips=False, seed=633)
    _forester_add_corduroy_entry(pb, cx=-0.06, y_start=-2.32, y_end=-1.64, n_logs=4)

    # 1. Heavy Timber & Dressed-Stone Forestry Guild Lodge (`z_floor=0.24`, `z_eave=2.00`, `z_ridge=2.84`)
    x0, x1, y0, y1 = -1.70, 0.14, 0.42, 1.40
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    # Dressed quarry-stone lower story (`0.00..0.76`) + heavy timber-framed milled-cedar upper walls (`0.76..2.00`)
    _add_clean_box_plinth(pb, x0 - 0.02, x1 + 0.02, y0 - 0.02, y1 + 0.02, 0.0, 0.76, palette=W3_SLATE_STONE, add_quoins=True)
    n_bands = 5
    uh = 2.00 - 0.76
    for k in range(n_bands):
        pz = 0.76 + (k + 0.5) * (uh / n_bands)
        pcol = W3_MILLED_CEDAR_A if k % 2 == 0 else W3_MILLED_CEDAR_B
        pb.add_box((cx, cy, pz), (x1 - x0, y1 - y0, (uh / n_bands) * 0.94), "Mat_Arch_Timber", pcol)
    _add_timber_framing(pb, x0, x1, y0, y1, 0.76, 2.00, x_posts=(-0.76,), y_posts=(cy,), timber_hex=W3_HEWN_DARK, add_braces=True)
    pb.add_gable_prism("X", x0, x1, y0, y1, 2.00, 2.82, "Mat_Arch_Timber", W3_MILLED_CEDAR_A)
    _add_crisp_gable_roof(pb, "X", x0, x1, y0, y1, 1.98, 2.84, W3_TERRACOTTA, W3_HEWN_DARK, overhang=0.18, shingle_w=0.64, course_step=0.52)

    # Covered Saw-Filing Front Porch (`x in [-1.72, -0.76]`, `y in [-0.04, 0.42]`, deck `z = 0.24`, header bottom `1.84 -> 1.60u` clear!)
    px0, px1, py0 = -1.72, -0.76, -0.04
    pcx = 0.5 * (px0 + px1)
    _add_clean_box_plinth(pb, px0, px1, py0, y0, 0.0, 0.24, palette=W3_SLATE_STONE, add_quoins=False)
    pb.add_box((pcx, py0 - 0.14, 0.06), (0.80, 0.26, 0.12), "Mat_Arch_Stone", W3_DRESSED_CAP)
    for px in (px0 + 0.07, px1 - 0.07):
        pb.add_box((px, py0 + 0.06, 0.24 + 0.82), (0.10, 0.10, 1.64), "Mat_Arch_Timber", W3_HEWN_DARK)
    _beam(pb, (px0 + 0.05, py0 + 0.06, 1.885), (px1 - 0.05, py0 + 0.06, 1.885), 0.095, 0.095, "Mat_Arch_Timber", W3_HEWN_DARK)
    _add_crisp_shingle_slope(
        pb, (px0 - 0.06, py0 - 0.05, 1.90), (px1 + 0.06, py0 - 0.05, 1.90), (px0 - 0.06, y0 + 0.02, 2.18), (px1 + 0.06, y0 + 0.02, 2.18),
        W3_TERRACOTTA, shingle_w=0.46, course_step=0.42,
    )
    # Saw-filing vise bench tucked along West side of porch + mounted crosscut saw blade
    pb.add_box((px0 + 0.13, 0.20, 0.24 + 0.38), (0.20, 0.34, 0.06), "Mat_Arch_Timber", HONEY_OAK)
    for by_l in (0.07, 0.33):
        pb.add_box((px0 + 0.13, by_l, 0.24 + 0.19), (0.16, 0.05, 0.38), "Mat_Arch_Timber", W3_HEWN_DARK)
    pb.add_box((px0 + 0.14, 0.20, 0.24 + 0.46), (0.04, 0.28, 0.09), "Mat_Prop_Iron", STEEL_BRIGHT)

    # Human-scale `0.66u x 1.40u` guild door + shuttered mullioned windows + forestry guild banner
    _add_plank_door(pb, (-1.18, y0, 0.24), 0.66, 1.40, facing="-Y", frame_hex=W3_HEWN_DARK, plank_hex=HONEY_OAK, iron_strapped=True)
    _add_clean_window(pb, em, (-0.26, y0, 1.24), 0.50, 0.48, facing="-Y", shutter_hex=SHUTTER_GREEN)
    _add_clean_window(pb, em, (x0, cy, 1.24), 0.42, 0.46, facing="-X", shutter_hex=SHUTTER_GREEN)
    sockets["light_window_01"] = (-0.26, round(y0 - 0.18, 4), 1.24)
    sockets["light_window_02"] = (round(x0 - 0.18, 4), round(cy, 4), 1.24)
    _add_banner(pb, (0.02, y0 - 0.05, 1.34), FOREST_BANNER_GREEN, GOLD_BRASS, facing="-Y", w=0.22, h=0.46)

    # Tall Dressed-Stone & Brick-Crowned Chimney (`z_top = 3.06u`) + `Chimney_Socket` (`3.09u`)
    chim_sock = _forester_add_stone_chimney(pb, -1.44, 0.64, z0=1.90, z_top=3.06, base_w=0.42, palette=W3_SLATE_STONE, iron_flue_cap=False)
    _add_chimney_socket(chim_sock)

    # 2. Terracotta-Roofed Timber Drying Rack, Workyard Stations, `Stock_Primary_1..4` & Lanterns
    _w3_add_covered_log_rack(
        pb, 0.42, 1.54, 0.36, 1.18, front_h=1.66, back_h=1.38, roof_palette=W3_TERRACOTTA, stone_feet=True, store_planks=True
    )
    _add_chopping_block(pb, CHOP_X, CHOP_Y)
    _add_sawhorse(pb, SAWBUCK_X, SAWBUCK_Y, with_saw=True)
    deck_z = _w3_add_elevated_log_skid(pb, SKID_X, SKID_Y, elevated=True, iron_bound=True)
    _populate_log_stockpile(SKID_X, SKID_Y, deck_z)

    _add_lantern_post(pb, em, sockets, "light_lantern_01", (0.50, -1.68, 0.0), height=2.00, arm_offset=(-0.18, -0.06))
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_02", (px1 + 0.08, py0 - 0.06, 2.00), drop=0.12, bracket_from=(px1 - 0.04, py0 + 0.05, 1.98), scale=0.86
    )

    clamp_pb_footprint(pb, 2.46, 2.46)
    clamp_pb_footprint(fpb, 2.46, 2.46)
    _clamp_emissive_footprint(em, 2.46, 2.46)
    pb.to_object("LoggingCamp_T4_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("LoggingCamp_T4_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "logging_camp_t4", "building", footprint=(5, 5))


def build_logging_camp_t5(out_dir: str) -> AssetExportRecord:
    """
    `logging_camp_t5` (Lv.8-10): Grand 2-Tier Stone & Slate Master Forestry Hall (`ridge ~ 3.18u` +
    front upper gable dormer w/ `light_window_03`, door `0.68u x 1.42u`, tall masonry chimney
    `z_top = 3.42u` + `Chimney_Socket`), plus walkthrough timber-and-stone entrance arch with
    `1.18u >= 1.16u` clear inner width and high outboard pier lanterns (`bottom = 1.78u >= 1.62u`)!
    """
    clear_scene()
    pb = PartBuilder(seed=6305)
    fpb = PartBuilder(seed=6355)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_logging_cutout_clearing(pb, fpb, seed=6305)
    _add_fresh_axe_stump(pb, 1.84, 0.02, 0.22, 0.17, 0.22, with_chips=False, seed=632)
    _w3_add_cobble_apron(pb, -0.78, 0.62, -2.28, -1.58, z0=0.015, nx=5, ny=3, seed=635)

    # 1. Walkthrough Stone & Heavy-Timber Entrance Arch (`ax0=-0.88, ax1=0.72, ay=-2.02`: clear inner width `= 1.24u >= 1.16u`!)
    ax0, ax1, ay = -0.88, 0.72, -2.02
    acx = 0.5 * (ax0 + ax1)
    for idx, ax in enumerate((ax0, ax1)):
        _add_clean_box_plinth(pb, ax - 0.15, ax + 0.15, ay - 0.15, ay + 0.15, 0.0, 0.42, palette=W3_SLATE_STONE, add_quoins=False)
        pb.add_box((ax, ay, 0.42 + 0.88), (0.18, 0.18, 1.76), "Mat_Arch_Timber", W3_HEWN_DARK)
        pb.add_box((ax, ay, 1.24), (0.21, 0.21, 0.05), "Mat_Prop_Iron", W3_WROUGHT_IRON)
    arch_span = (ax1 - ax0) + 0.48
    pb.add_box((acx, ay, 2.20), (arch_span, 0.20, 0.16), "Mat_Arch_Timber", W3_HEWN_DARK)
    _beam(pb, (ax0 + 0.08, ay, 1.80), (ax0 + 0.36, ay, 2.14), 0.075, 0.075, "Mat_Arch_Timber", WARM_OAK)
    _beam(pb, (ax1 - 0.08, ay, 1.80), (ax1 - 0.36, ay, 2.14), 0.075, 0.075, "Mat_Arch_Timber", WARM_OAK)
    _add_crisp_gable_roof(
        pb, "X", ax0 - 0.16, ax1 + 0.16, ay - 0.16, ay + 0.16, 2.26, 2.50, W3_COBALT_SLATE, W3_HEWN_DARK, overhang=0.08, shingle_w=0.44, course_step=0.34
    )

    # 2. Grand 2-Tier Stone & Slate Master Forestry Hall (`z_floor=0.26`, `z_eave=2.14`, `z_ridge=3.18`)
    x0, x1, y0, y1 = -1.72, 0.18, 0.42, 1.42
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    # Tier 1: Dressed stone masonry ground story (`0.00..1.04`)
    _add_clean_box_plinth(pb, x0 - 0.02, x1 + 0.02, y0 - 0.02, y1 + 0.02, 0.0, 1.04, palette=W3_SLATE_STONE, add_quoins=True)
    # Tier 2: Timber-framed upper guild hall story (`1.04..2.14`, slightly proud jetty `+0.03u`)
    jx0, jx1, jy0, jy1 = x0 - 0.03, x1 + 0.03, y0 - 0.03, y1 + 0.03
    pb.add_box((cx, cy, 1.59), (jx1 - jx0 - 0.04, jy1 - jy0 - 0.04, 1.08), "Mat_Arch_Plaster", IVORY_PLASTER)
    _add_timber_framing(pb, jx0, jx1, jy0, jy1, 1.04, 2.14, x_posts=(-1.18, -0.26), y_posts=(cy,), timber_hex=W3_HEWN_DARK, add_braces=True)
    pb.add_gable_prism("X", jx0, jx1, jy0, jy1, 2.14, 3.16, "Mat_Arch_Plaster", IVORY_PLASTER)
    for gx in (jx0, jx1):
        _beam(pb, (gx, jy0, 2.14), (gx, cy, 3.16), 0.09, 0.09, "Mat_Arch_Timber", W3_HEWN_DARK)
        _beam(pb, (gx, jy1, 2.14), (gx, cy, 3.16), 0.09, 0.09, "Mat_Arch_Timber", W3_HEWN_DARK)
    _add_crisp_gable_roof(pb, "X", jx0, jx1, jy0, jy1, 2.12, 3.18, W3_COBALT_SLATE, W3_HEWN_DARK, overhang=0.18, shingle_w=0.62, course_step=0.50)

    # Upper Front Gable Dormer (`cx = -0.26`, peak `= 3.04u`) w/ glowing window + `light_window_03`!
    dcx, dy0, dz0, dw, dd, dh = -0.26, jy0 + 0.02, 2.20, 0.66, 0.54, 0.52
    dcy = dy0 + dd * 0.5
    pb.add_box((dcx, dcy, dz0 + dh * 0.5), (dw, dd, dh), "Mat_Arch_Plaster", IVORY_PLASTER)
    _add_timber_framing(pb, dcx - dw * 0.5, dcx + dw * 0.5, dy0, dy0 + dd, dz0, dz0 + dh, timber_hex=W3_HEWN_DARK, add_braces=False)
    pb.add_gable_prism("Y", dcx - dw * 0.5, dcx + dw * 0.5, dy0, dy0 + dd, dz0 + dh, dz0 + dh + 0.30, "Mat_Arch_Plaster", IVORY_PLASTER)
    _add_crisp_gable_roof(
        pb, "Y", dcx - dw * 0.5, dcx + dw * 0.5, dy0, dy0 + dd, dz0 + dh - 0.02, dz0 + dh + 0.32, W3_COBALT_SLATE, W3_HEWN_DARK, overhang=0.08, shingle_w=0.40, course_step=0.34
    )
    _add_clean_window(pb, em, (dcx, dy0 - 0.01, dz0 + dh * 0.50), 0.34, 0.36, facing="-Y", shutter_hex=SHUTTER_GREEN, frame_hex=W3_HEWN_DARK)
    sockets["light_window_03"] = (dcx, round(dy0 - 0.18, 4), round(dz0 + dh * 0.50, 4))

    # Covered Stone-and-Timber Master Entry Porch (`x in [-1.72, -0.76]`, `y in [-0.06, 0.42]`, deck `z = 0.26`, header bottom `1.88 -> 1.62u` clear!)
    px0, px1, py0 = -1.72, -0.76, -0.06
    pcx = 0.5 * (px0 + px1)
    _add_clean_box_plinth(pb, px0, px1, py0, y0, 0.0, 0.26, palette=W3_SLATE_STONE, add_quoins=False)
    pb.add_box((pcx, py0 - 0.14, 0.065), (0.84, 0.26, 0.13), "Mat_Arch_Stone", W3_DRESSED_LIGHT)
    for px in (px0 + 0.08, px1 - 0.08):
        pb.add_box((px, py0 + 0.07, 0.26 + 0.12), (0.18, 0.18, 0.24), "Mat_Arch_Stone", W3_DRESSED_CAP)
        pb.add_box((px, py0 + 0.07, 0.50 + 0.71), (0.105, 0.105, 1.42), "Mat_Arch_Timber", W3_HEWN_DARK)
    _beam(pb, (px0 + 0.05, py0 + 0.07, 1.93), (px1 - 0.05, py0 + 0.07, 1.93), 0.10, 0.10, "Mat_Arch_Timber", W3_HEWN_DARK)
    _add_crisp_shingle_slope(
        pb, (px0 - 0.06, py0 - 0.05, 1.95), (px1 + 0.06, py0 - 0.05, 1.95), (px0 - 0.06, jy0 + 0.02, 2.24), (px1 + 0.06, jy0 + 0.02, 2.24),
        W3_COBALT_SLATE, shingle_w=0.46, course_step=0.40,
    )

    # Human-scale `0.68u x 1.42u` Master Guild Door + Ground/Upper Windows + Forestry Guild Standards
    _add_plank_door(pb, (-1.22, y0, 0.26), 0.68, 1.42, facing="-Y", frame_hex=W3_HEWN_DARK, plank_hex=HONEY_OAK, iron_strapped=True)
    _add_clean_window(pb, em, (-0.26, jy0, 1.46), 0.52, 0.50, facing="-Y", shutter_hex=SHUTTER_GREEN, frame_hex=W3_HEWN_DARK)
    _add_clean_window(pb, em, (jx0, cy, 1.46), 0.44, 0.48, facing="-X", shutter_hex=SHUTTER_GREEN, frame_hex=W3_HEWN_DARK)
    sockets["light_window_01"] = (-0.26, round(jy0 - 0.18, 4), 1.46)
    sockets["light_window_02"] = (round(jx0 - 0.18, 4), round(cy, 4), 1.46)
    _add_banner(pb, (0.04, jy0 - 0.05, 1.48), FOREST_BANNER_GREEN, GOLD_BRASS, facing="-Y", w=0.24, h=0.52)

    # Tall Dressed-Masonry Chimney (`z_top = 3.42u`) + `Chimney_Socket` (`3.45u`)
    chim_sock = _forester_add_stone_chimney(pb, -1.46, 0.64, z0=2.05, z_top=3.42, base_w=0.44, palette=W3_SLATE_STONE, iron_flue_cap=False)
    _add_chimney_socket(chim_sock)

    # 3. Slate-Roofed Drying Rack, Front-West Notched Log Cradle, Workyard Stations & `Stock_Primary_1..4`
    _w3_add_covered_log_rack(
        pb, 0.44, 1.58, 0.36, 1.18, front_h=1.70, back_h=1.42, roof_palette=W3_COBALT_SLATE, stone_feet=True, store_planks=True
    )
    cr_cx = -1.60
    for by_c in (-1.68, -1.26):
        pb.add_box((cr_cx, by_c, 0.055), (0.48, 0.10, 0.11), "Mat_Arch_Timber", W3_HEWN_DARK)
        for sx in (-0.21, 0.21):
            pb.add_frustum((cr_cx + sx, by_c, 0.18), 0.034, 0.028, 0.26, 5, "Mat_Prop_Log", FORESTER_LOG_TONES[2])
    for lx_off, lz, lcol in ((-0.10, 0.17, FORESTER_LOG_TONES[0]), (0.10, 0.17, FORESTER_LOG_TONES[1]), (0.0, 0.29, "#C79658")):
        pb.add_frustum((cr_cx + lx_off, -1.47, lz), 0.080, 0.080, 0.62, 6, "Mat_Prop_Log", lcol, rot_deg=(90.0, 0.0, 0.0))
        pb.add_box((cr_cx + lx_off, -1.785, lz), (0.11, 0.012, 0.11), "Mat_Prop_LogEnd", LOG_CUT_END)

    _add_chopping_block(pb, CHOP_X, CHOP_Y)
    _add_sawhorse(pb, SAWBUCK_X, SAWBUCK_Y, with_saw=True)
    deck_z = _w3_add_elevated_log_skid(pb, SKID_X, SKID_Y, elevated=True, iron_bound=True)
    _populate_log_stockpile(SKID_X, SKID_Y, deck_z)

    # 4. High Outboard Pier Lanterns on Walkthrough Entrance Arch (`bottom = 1.78u >= 1.62u`, zero inner arch intrusion!)
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_01", (ax0 - 0.16, ay - 0.12, 2.06), drop=0.12, bracket_from=(ax0 - 0.06, ay - 0.06, 2.10), scale=0.88
    )
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_02", (ax1 + 0.16, ay - 0.12, 2.06), drop=0.12, bracket_from=(ax1 + 0.06, ay - 0.06, 2.10), scale=0.88
    )
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_03", (px1 + 0.08, py0 - 0.06, 2.04), drop=0.12, bracket_from=(px1 - 0.05, py0 + 0.06, 2.02), scale=0.86
    )

    clamp_pb_footprint(pb, 2.46, 2.46)
    clamp_pb_footprint(fpb, 2.46, 2.46)
    _clamp_emissive_footprint(em, 2.46, 2.46)
    pb.to_object("LoggingCamp_T5_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("LoggingCamp_T5_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "logging_camp_t5", "building", footprint=(5, 5))


# ===========================================================================
# 2. STONE QUARRY (`stone_quarry_t1..t5`, 5x5, ROCKY MOUNTAIN RIM)
# ===========================================================================


def _sq_smoothstep(e0: float, e1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def _sq_t1_add_alpine_granite_crag(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z_base: float,
    rx: float,
    ry: float,
    height: float,
    *,
    yaw_deg: float = 16.0,
    tilt_x_deg: float = 5.0,
    tilt_y_deg: float = -4.0,
    ridge_shift: tuple[float, float] = (0.08, 0.06),
    top_scale: float = 0.28,
    sides: int = 8,
    seed: int = 9001,
) -> None:
    """Solid, broad, flat-faceted alpine granite ridge slab matching locked `RM1`'s planar rock style."""
    rng = random.Random(seed)
    rot_m = Euler((math.radians(tilt_x_deg), math.radians(tilt_y_deg), math.radians(yaw_deg)), "XYZ").to_matrix()

    radii = [0.86 + rng.uniform(0.0, 0.26) for _ in range(sides)]
    radii = [0.62 * radii[i] + 0.19 * radii[(i - 1) % sides] + 0.19 * radii[(i + 1) % sides] for i in range(sides)]

    rsx, rsy = ridge_shift
    ring_specs = (
        (-0.10 * height, 1.18, 0.00,             0.00),
        ( 0.40 * height, 0.84, rsx * 0.35 * rx,  rsy * 0.35 * ry),
        ( 0.56 * height, 0.64, rsx * 0.60 * rx,  rsy * 0.60 * ry),
        ( 0.90 * height, top_scale, rsx * rx,    rsy * ry),
    )

    bm_rings = []
    for r_idx, (rz, r_mult, ox, oy) in enumerate(ring_specs):
        r_verts = []
        for k in range(sides):
            ang = (math.tau * k) / sides + rng.uniform(-0.06, 0.06)
            lx = math.cos(ang) * rx * radii[k] * r_mult + ox
            ly = math.sin(ang) * ry * radii[k] * r_mult + oy
            strata_dip = 0.08 * height * math.cos(ang - 0.35) if r_idx >= 1 else 0.0
            wp = rot_m @ Vector((lx, ly, rz + strata_dip)) + Vector((cx, cy, z_base))
            wp.z = max(0.004, wp.z)
            r_verts.append(pb.bm.verts.new(wp))
        bm_rings.append(r_verts)

    apex_world = rot_m @ Vector((rsx * rx * 1.08, rsy * ry * 1.08, 1.02 * height)) + Vector((cx, cy, z_base))
    apex_world.z = max(0.03, apex_world.z)
    v_top = pb.bm.verts.new(apex_world)
    midx = pb._mat_idx("Mat_Rock_Cliff")

    def _paint(f, is_cap: bool) -> None:
        f.material_index = midx
        f.normal_update()
        fc = f.calc_center_median()
        if is_cap and f.normal.z < 0.0:
            f.normal_flip()
            f.normal_update()
        elif not is_cap:
            out_dir = Vector((fc.x - cx, fc.y - cy, 0.0))
            if out_dir.length > 1e-4 and f.normal.dot(out_dir) < 0.0:
                f.normal_flip()
                f.normal_update()
        up = max(0.0, min(1.0, f.normal.z))
        h_t = _sq_smoothstep(0.18, 1.85, fc.z)
        if fc.z < 0.14 and not is_cap:
            col = lerp_hex("#496440", "#616C62", _sq_smoothstep(0.01, 0.14, fc.z))
        elif is_cap or up > 0.64:
            col = lerp_hex("#7F8687", "#999E96", h_t * 0.78)
        else:
            col = lerp_hex("#5B656D", "#7E868A", h_t * 0.62)
        f[pb.color_layer] = pb._color_id(col, jitter=0.009)

    for r_idx in range(len(bm_rings) - 1):
        r_lo, r_hi = bm_rings[r_idx], bm_rings[r_idx + 1]
        for k in range(sides):
            nk = (k + 1) % sides
            try:
                f = pb.bm.faces.new((r_lo[k], r_lo[nk], r_hi[nk], r_hi[k]))
                _paint(f, is_cap=False)
            except ValueError:
                pass
    top_r = bm_rings[-1]
    for k in range(sides):
        nk = (k + 1) % sides
        try:
            f = pb.bm.faces.new((top_r[k], top_r[nk], v_top))
            _paint(f, is_cap=True)
        except ValueError:
            pass


def _sq_t1_add_polar_pit_basin(pb: PartBuilder, seed: int = 9111) -> None:
    """
    Zero-aliasing 18-sector concentric polar granite pit basin plunging into velvety pitch-black abyss.
    West-Southwest rim sector (`theta_crane in [15°, 110°]`) is sculpted low (`z <= 0.135u`) so
    `Quarry_HoistRock` (`r = 0.22u`) clears the pit lip even at `drop = pivotY - 0.44` (`ty_bot = 0.22u`)!
    """
    n_sec = 18
    rx_pit, ry_pit = 0.90, 0.78
    midx_rock = pb._mat_idx("Mat_Rock_Cliff")
    midx_void = pb._mat_idx("Mat_GroundNoOutline_PitAbyss")

    sec_shape = []
    for k in range(n_sec):
        ang = (math.tau * k) / n_sec + 0.14
        ca, sa = math.cos(ang), math.sin(ang)
        wob = 1.0 + 0.07 * math.sin(ang * 2.0 - 0.5) + 0.05 * math.cos(ang * 3.0 + 0.7)
        back_t = _sq_smoothstep(-0.20, 0.85, sa)
        # Keep SW/W crane-sweep ramp low (`ca < 0.10` & `sa < 0.28`) while preserving dramatic North/NE walls!
        crane_chute = _sq_smoothstep(0.35, -0.35, ca) * _sq_smoothstep(0.38, -0.22, sa)
        front_dip = 1.0 - 0.24 * _sq_smoothstep(-0.15, -0.95, sa) * _sq_smoothstep(-0.35, 0.55, ca)
        z_rim = (0.36 + 0.76 * back_t) * front_dip * (1.0 - 0.68 * crane_chute)
        front_tuck = 1.0 - 0.26 * _sq_smoothstep(-0.15, -0.92, sa)
        sec_shape.append((ca, sa, wob, z_rim, front_tuck))

    ring_defs = (
        (0.48, "void",    0.00),
        (0.64, "deep",    0.14),
        (0.79, "mid",     0.46),
        (0.94, "rim_in",  1.00),
        (1.28, "rim_out", 0.82),
        (1.58, "slope",   0.34),
        (1.88, "skirt",   0.00),
    )

    bm_rings = []
    for r_idx, (rmult, tag, zf) in enumerate(ring_defs):
        r_verts = []
        for ca, sa, wob, z_rim, front_tuck in sec_shape:
            eff_r = rmult if rmult <= 1.0 else (1.0 + (rmult - 1.0) * front_tuck)
            px = max(-2.22, min(2.22, _SQ_T1_PIT_CX + ca * rx_pit * wob * eff_r))
            py = max(-2.12, min(2.18, _SQ_T1_PIT_CY + sa * ry_pit * wob * eff_r))
            if tag == "void":
                pz = 0.014
            elif tag == "skirt":
                pz = 0.004
            elif tag in ("rim_out", "slope"):
                n_h = 0.92 + 0.16 * _fbm(px * 1.1, py * 1.1, seed + r_idx * 17, 2)
                pz = max(0.015, z_rim * zf * n_h)
            else:
                pz = 0.014 + (z_rim - 0.014) * zf
            # Guarantee crane-sweep corridor (`r in [0.46, 1.28]` from crane pivot `(0.22, -0.58)` on `-X` side) stays `<= 0.115u`!
            d_crane = math.hypot(px - _SQ_T1_CRANE_X, py - _SQ_T1_CRANE_Y)
            if px < 0.12 and py < 0.42 and 0.46 <= d_crane <= 1.28:
                pz = min(pz, 0.115)
            r_verts.append(pb.bm.verts.new(Vector((px, py, pz))))
        bm_rings.append(r_verts)

    v_center = pb.bm.verts.new(Vector((_SQ_T1_PIT_CX, _SQ_T1_PIT_CY, 0.014)))
    void_cid = pb._color_id("#040507", jitter=0.0)
    for k in range(n_sec):
        nk = (k + 1) % n_sec
        try:
            fv = pb.bm.faces.new((v_center, bm_rings[0][k], bm_rings[0][nk]))
            fv.material_index = midx_void
            fv.normal_update()
            if fv.normal.z < 0.0:
                fv.normal_flip()
            fv[pb.color_layer] = void_cid
        except ValueError:
            pass

    rim_in_idx = 3
    for b_idx in range(len(ring_defs) - 1):
        tag_lo = ring_defs[b_idx][1]
        r_lo, r_hi = bm_rings[b_idx], bm_rings[b_idx + 1]
        for k in range(n_sec):
            nk = (k + 1) % n_sec
            try:
                f = pb.bm.faces.new((r_lo[k], r_lo[nk], r_hi[nk], r_hi[k]))
            except ValueError:
                continue
            f.normal_update()
            if f.normal.z < -0.15:
                f.normal_flip()
                f.normal_update()
            fc = f.calc_center_median()
            up = max(0.0, min(1.0, f.normal.z))
            n_var = _fbm(fc.x * 1.4, fc.y * 1.4, seed + 101, 2)

            if b_idx < rim_in_idx:
                depth_t = 1.0 - (b_idx + 0.5) / rim_in_idx
                if b_idx == 0:
                    f.material_index = midx_void
                    f[pb.color_layer] = pb._color_id("#06080B", jitter=0.0)
                else:
                    f.material_index = midx_rock
                    top_c = lerp_hex("#697379", "#878D8A", up * 0.55)
                    mid_c = "#2B343C"
                    deep_c = "#0B0F14"
                    col = lerp_hex(top_c, mid_c, depth_t / 0.50) if depth_t < 0.50 else lerp_hex(mid_c, deep_c, (depth_t - 0.50) / 0.50)
                    f[pb.color_layer] = pb._color_id(col, jitter=0.006 if depth_t < 0.6 else 0.002)
            elif tag_lo == "rim_in":
                f.material_index = midx_rock
                col = lerp_hex("#7C8486", "#939892", _sq_smoothstep(0.32, 1.35, fc.z) * 0.72 + n_var * 0.25)
                f[pb.color_layer] = pb._color_id(col, jitter=0.009)
            elif tag_lo == "rim_out":
                f.material_index = midx_rock
                col = lerp_hex("#606B68", "#7E8687", _sq_smoothstep(0.18, 0.95, fc.z) * 0.75 + up * 0.25)
                f[pb.color_layer] = pb._color_id(col, jitter=0.009)
            else:
                f.material_index = midx_rock
                col = lerp_hex("#49683F", "#606E5C", _sq_smoothstep(0.01, 0.26, fc.z))
                f[pb.color_layer] = pb._color_id(col, jitter=0.008)


def _sq_t1_add_dirt_yard_and_foliage(pb: PartBuilder, fpb: PartBuilder, seed: int = 9101, *, has_west_hut: bool = False) -> None:
    """Smooth packed-earth & gravel-dust quarry clearing stitched to `DirtTrail_*` + edge shrubs & ferns."""
    midx = pb._mat_idx("Mat_GroundNoOutline_Path")
    fallback_cid = pb._color_id(RIM_DIRT_MID)
    y_min = _RIM_DIRT_SEAM_Y
    y_max = -0.44
    xl_seam, xr_seam = -1.36, 1.56
    ny = 4

    grid = []
    for iy in range(ny + 1):
        ty = iy / ny
        y = y_min + (y_max - y_min) * ty
        xl = xl_seam + 0.34 * ty
        xr = xr_seam - 0.36 * ty
        back_edge = _rim_smoothstep(0.50, 1.0, ty)
        row = []
        for u in _RIM_DIRT_U_FRACS:
            px = xl + (xr - xl) * u
            edge_t = max(_rim_u_edge_factor(u), back_edge)
            col, pz, ao = _eval_rim_dirt_vertex(px, y, road_t=0.0, edge_t=edge_t, kind="quarry")
            vert = pb.bm.verts.new(Vector((px, y, pz)))
            pb.set_vert_color(vert, col)
            pb.set_vert_ao(vert, ao)
            row.append(vert)
        grid.append(row)

    _append_smooth_dirt_grid(pb, grid, midx, fallback_cid)
    _export_rim_dirt_trails(kind="quarry", xl_seam=xl_seam, xr_seam=xr_seam, seed=seed)

    if not has_west_hut:
        add_painterly_woodland_shrub(fpb, -1.94, -0.34, 0.88, seed=seed + 11, tone="pine")
        add_angular_buried_stone(pb, -1.84, -0.64, 0.24, 0.19, 0.18, yaw_deg=22.0, seed=seed + 21, sink=0.46, mossy=True)
    add_painterly_woodland_shrub(fpb, -1.72,  1.34, 0.92, seed=seed + 12, tone="pine")
    add_painterly_woodland_shrub(fpb,  1.92, -0.26, 0.90, seed=seed + 13, tone="deep")
    add_painterly_woodland_shrub(fpb,  1.78,  0.66, 0.86, seed=seed + 16, tone="pine")
    add_muted_woodland_fern(fpb, -1.96, -1.36, 0.72, seed=seed + 14)
    add_muted_woodland_fern(fpb,  1.98, -0.56, 0.72, seed=seed + 15)
    add_muted_woodland_fern(fpb, -1.98, -1.78, 0.68, seed=seed + 17)
    add_angular_buried_stone(pb,  1.80, -0.68, 0.25, 0.20, 0.19, yaw_deg=-32.0, seed=seed + 22, sink=0.45, mossy=True)
    for sx, sy, sr, sh in ((2.06, -1.24, 0.13, 0.18), (2.06, 0.24, 0.19, 0.22)):
        pb.add_frustum((sx, sy, sh * 0.5), sr, sr * 0.78, sh, 7, "Mat_Prop_Log", DEEP_BARK_TRUNK)
        pb.add_frustum((sx, sy, sh + 0.004), sr * 0.72, sr * 0.72, 0.010, 7, "Mat_Prop_LogEnd", LOG_CUT_END)


def _sq_add_rm1_base_and_chasm(pb: PartBuilder, fpb: PartBuilder, *, tier: int, seed: int) -> None:
    """Shared RM1 bottomless polar chasm (`(0.08, 0.30)`) + alpine granite crags + vanishing pit ladder."""
    _sq_t1_add_dirt_yard_and_foliage(pb, fpb, seed=seed, has_west_hut=(tier >= 2))
    _sq_t1_add_polar_pit_basin(pb, seed=9111)
    # Monotonic rear crag height for T1..T3 (`2.08 -> 2.24 -> 2.40`), while T4/T5 forge chimneys top out at `2.68 -> 3.00`!
    rear_crag_h = {1: 1.92, 2: 2.07, 3: 2.23, 4: 2.12, 5: 2.20}[tier]
    _sq_t1_add_alpine_granite_crag(
        pb, -0.06, 1.60, 0.14, rx=1.42, ry=0.76, height=rear_crag_h,
        yaw_deg=12.0, tilt_x_deg=4.0, tilt_y_deg=-5.0, ridge_shift=(-0.08, 0.16), top_scale=0.24, sides=8, seed=9121,
    )
    _sq_t1_add_alpine_granite_crag(
        pb, 1.06, 1.14, 0.08, rx=1.04, ry=0.72, height=1.34 + 0.04 * (tier - 1),
        yaw_deg=-18.0, tilt_x_deg=4.0, tilt_y_deg=6.0, ridge_shift=(0.08, 0.12), top_scale=0.32, sides=8, seed=9122,
    )
    _sq_t1_add_alpine_granite_crag(
        pb, -1.16, 1.16, 0.08, rx=0.90, ry=0.64, height=1.18 + 0.04 * (tier - 1),
        yaw_deg=24.0, tilt_x_deg=-4.0, tilt_y_deg=-5.0, ridge_shift=(-0.10, 0.10), top_scale=0.36, sides=8, seed=9123,
    )
    if tier <= 3:
        _sq_t1_add_alpine_granite_crag(
            pb, 1.42, 0.06, 0.00, rx=0.66, ry=0.54, height=0.46,
            yaw_deg=-24.0, tilt_x_deg=4.0, tilt_y_deg=10.0, ridge_shift=(0.10, 0.08), top_scale=0.58, sides=6, seed=9124,
        )
    if tier == 1:
        # T1 West rock shoulder tucked Westward (`cx = -1.62`, `max_x <= -1.04`) so crane sweep clears 100%
        _sq_t1_add_alpine_granite_crag(
            pb, -1.62, -0.04, 0.00, rx=0.50, ry=0.48, height=0.42,
            yaw_deg=28.0, tilt_x_deg=-4.0, tilt_y_deg=-8.0, ridge_shift=(-0.08, 0.08), top_scale=0.56, sides=6, seed=9125,
        )

    # Vanishing wooden pit ladder descending the inner NW granite wall into pitch black
    lx0, ly0, lx1, ly1, lz_top = -0.36, 0.68, -0.62, 0.94, 0.78
    dx_v, dy_v = ly1 - ly0, -(lx1 - lx0)
    ll = max(0.01, math.hypot(dx_v, dy_v))
    lpx, lpy = (dx_v / ll) * 0.095, (dy_v / ll) * 0.095
    lxm, lym, lzm = 0.5 * (lx0 + lx1), 0.5 * (ly0 + ly1), 0.5 * (0.02 + lz_top)
    for s in (-1.0, 1.0):
        pb.add_beam_between((lxm + lpx * s, lym + lpy * s, lzm), (lx1 + lpx * s, ly1 + lpy * s, lz_top), 0.028, 0.028, "Mat_Prop_Timber", WARM_OAK)
        pb.add_beam_between((lx0 + lpx * s, ly0 + lpy * s, 0.02), (lxm + lpx * s, lym + lpy * s, lzm), 0.024, 0.024, "Mat_Prop_Timber", "#161310")
    for r in range(6):
        t = (r + 0.45) / 6.0
        rx, ry, rz = lx0 + (lx1 - lx0) * t, ly0 + (ly1 - ly0) * t, 0.03 + (lz_top - 0.06) * t
        pb.add_beam_between((rx - lpx, ry - lpy, rz), (rx + lpx, ry + lpy, rz), 0.020, 0.020, "Mat_Prop_Timber", lerp_hex("#120F0D", WARM_TIMBER, min(1.0, t * 1.2)))


def _sq_add_pit_rim_engineering(pb: PartBuilder, tier: int) -> None:
    """
    Progressive pit rim engineering (`T2..T5`):
    - North/NE timber shoring & dressed stone collar blocks (kept strictly outside the `-X` crane sweep!).
    - `T4..T5` raised `0.50u` East loading platform WITH clean 3-step timber/stone access stairs from front yard!
    """
    for ang_deg in (42.0, 72.0, 102.0, 132.0):
        rad = math.radians(ang_deg)
        px = _SQ_T1_PIT_CX + math.cos(rad) * 0.78
        py = _SQ_T1_PIT_CY + math.sin(rad) * 0.68
        pb.add_box((px, py, 0.62), (0.085, 0.085, 0.64), "Mat_Arch_Timber", W3_HEWN_DARK)
    for cz in (0.64, 0.84):
        _beam(pb, (-0.48, 0.82, cz), (0.62, 0.84, cz), 0.075, 0.075, "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((0.06, 0.90, 0.88), (1.14, 0.20, 0.042), "Mat_Arch_Timber", W3_MILLED_CEDAR_A)

    if tier >= 3:
        # Collar blocks along East, North & NW rim (`ang_deg in [-25°..155°]`, leaving West sweep chute unobstructed!)
        collar_angles = (-25.0, 5.0, 35.0, 65.0, 95.0, 125.0, 155.0)
        for idx, ang_deg in enumerate(collar_angles):
            rad = math.radians(ang_deg)
            cx = _SQ_T1_PIT_CX + math.cos(rad) * 0.88
            cy = _SQ_T1_PIT_CY + math.sin(rad) * 0.76
            bz = 0.76 if math.sin(rad) > 0.1 else 0.42
            pb.add_box(
                (cx, cy, bz),
                (0.36, 0.22, 0.22),
                "Mat_Arch_Stone",
                W3_SLATE_STONE[idx % len(W3_SLATE_STONE)],
                rot_deg=(0.0, 0.0, ang_deg + 90.0),
            )

    if tier >= 4:
        # Raised `0.50u` East loading platform (`x in [0.90, 1.70], y in [-0.52, +0.30]`) + 3-Step Front Stairs (`y in [-0.90, -0.52]`)!
        px0, px1, py0, py1 = 0.90, 1.70, -0.52, 0.30
        pcx, pcy = 0.5 * (px0 + px1), 0.5 * (py0 + py1)
        if tier == 5:
            _add_clean_box_plinth(pb, px0 + 0.06, px1, py0, py1, 0.0, 0.48, palette=W3_SLATE_STONE, add_quoins=True)
        else:
            for lx in (px0 + 0.08, px1 - 0.08):
                for ly in (py0 + 0.08, py1 - 0.08):
                    pb.add_box((lx, ly, 0.24), (0.10, 0.10, 0.48), "Mat_Arch_Timber", W3_HEWN_DARK)
            _beam(pb, (px1 - 0.08, py0 + 0.08, 0.12), (px0 + 0.08, py0 + 0.08, 0.46), 0.075, 0.075, "Mat_Arch_Timber", DARK_OAK)
        for k in range(5):
            kx = px0 + 0.08 + k * ((px1 - px0 - 0.16) / 4.0)
            pb.add_box((kx, pcy, 0.50), (0.13, py1 - py0, 0.042), "Mat_Arch_Timber", W3_MILLED_CEDAR_A if k % 2 == 0 else W3_MILLED_CEDAR_B)
        # East outer guardrail (`x = px1 - 0.06`)
        for gy in (py0 + 0.06, py1 - 0.06):
            pb.add_box((px1 - 0.06, gy, 0.68), (0.07, 0.07, 0.34), "Mat_Arch_Timber", W3_HEWN_DARK)
        _beam(pb, (px1 - 0.06, py0 + 0.06, 0.82), (px1 - 0.06, py1 - 0.06, 0.82), 0.052, 0.052, "Mat_Arch_Timber", W3_MILLED_CEDAR_A)

        # Clean 3-step timber (T4) / dressed-stone (T5) staircase leading up from front yard (`y = -0.90 -> -0.52`) onto `z = 0.50`!
        st_cx, st_w = 1.24, 0.54
        if tier == 4:
            for sx_s in (st_cx - st_w * 0.5, st_cx + st_w * 0.5):
                _beam(pb, (sx_s, -0.90, 0.03), (sx_s, py0 + 0.02, 0.48), 0.055, 0.075, "Mat_Arch_Timber", W3_HEWN_DARK)
            for si, (sy_s, sz_s) in enumerate(((-0.84, 0.125), (-0.72, 0.250), (-0.60, 0.375))):
                pb.add_box((st_cx, sy_s, sz_s), (st_w - 0.04, 0.13, 0.042), "Mat_Arch_Timber", W3_MILLED_CEDAR_A if si % 2 == 0 else W3_MILLED_CEDAR_B)
        else:
            for si, (sy_s, sd_s, sh_s) in enumerate(((-0.72, 0.40, 0.125), (-0.66, 0.28, 0.250), (-0.59, 0.15, 0.375))):
                pb.add_box((st_cx, sy_s, sh_s * 0.5), (st_w, sd_s, sh_s), "Mat_Arch_Stone", W3_SLATE_STONE[si % len(W3_SLATE_STONE)])
                pb.add_box((st_cx, sy_s - sd_s * 0.5 + 0.07, sh_s + 0.012), (st_w + 0.04, 0.14, 0.024), "Mat_Arch_Stone", W3_DRESSED_CAP)

    if tier == 5:
        _beam(pb, (-0.54, 0.76, 0.58), (0.64, 0.76, 0.58), 0.10, 0.10, "Mat_Arch_Timber", W3_HEWN_DARK)
        pts = [(-0.56, 0.96, 1.04), (-0.16, 1.04, 1.08), (0.28, 1.04, 1.08), (0.68, 0.94, 1.02)]
        for sx, sy, sz in pts:
            pb.add_box((sx, sy, sz + 0.15), (0.045, 0.045, 0.30), "Mat_Prop_Iron", W3_WROUGHT_IRON)
        for i in range(len(pts) - 1):
            _beam(pb, (pts[i][0], pts[i][1], pts[i][2] + 0.27), (pts[i + 1][0], pts[i + 1][1], pts[i + 1][2] + 0.27), 0.028, 0.028, "Mat_Prop_Iron", W3_WROUGHT_IRON)


def _sq_add_breaking_pad_and_stockpile(pb: PartBuilder, *, tier: int) -> None:
    """
    Stone-breaking anvil pad at `(_SQ_T1_DUMP_X, _SQ_T1_DUMP_Y) = (-0.4206, -1.1994)` with flat top
    surface at EXACT `z = 0.220u` across `T1..T5`, plus `Stock_Primary_1..4` boulder skid at `(+1.24, -1.42)`.
    """
    dx, dy = _SQ_T1_DUMP_X, _SQ_T1_DUMP_Y
    if tier == 1:
        # Log-pinned gravel & flat riverstone breaking anvil (`top = 0.220u` exact!)
        pb.add_smooth_ellipsoid((dx, dy, 0.065), (0.42, 0.38, 0.11), "Mat_Rock_Cliff", "#7E827C", u_segs=8, v_segs=4, wobble=0.10, flatten_bottom=0.55)
        pb.add_frustum((dx, dy, 0.135), 0.31, 0.28, 0.170, 8, "Mat_Arch_Stone", W3_SLATE_STONE[1], scale_xy=(1.08, 0.95))
        for sx, sy in ((dx - 0.35, dy + 0.26), (dx + 0.28, dy + 0.28), (dx - 0.36, dy - 0.18)):
            pb.add_frustum((sx, sy, 0.10), 0.032, 0.028, 0.20, 6, "Mat_Prop_Log", DARK_OAK)
        pb.add_round_log((dx - 0.34, dy + 0.26, 0.085), (dx + 0.28, dy + 0.28, 0.085), 0.056, "Mat_Prop_Log", DEEP_BARK_TRUNK, LOG_CUT_END, sides=7)
    elif tier == 2:
        pb.add_box((dx, dy, 0.10), (0.68, 0.60, 0.20), "Mat_Arch_Timber", W3_HEWN_DARK)
        pb.add_box((dx, dy, 0.11), (0.56, 0.48, 0.22), "Mat_Arch_Stone", W3_SLATE_STONE[1])
    elif tier == 3:
        pb.add_box((dx, dy, 0.10), (0.70, 0.62, 0.20), "Mat_Arch_Timber", WARM_OAK)
        pb.add_box((dx, dy, 0.16), (0.72, 0.64, 0.038), "Mat_Prop_Iron", W3_WROUGHT_IRON)
        pb.add_box((dx, dy, 0.11), (0.58, 0.50, 0.22), "Mat_Arch_Stone", W3_SLATE_STONE[0])
    else:
        pb.add_box((dx, dy, 0.06), (0.76, 0.68, 0.12), "Mat_Arch_Stone", W3_SLATE_STONE[2])
        pb.add_box((dx, dy, 0.16), (0.64, 0.56, 0.12), "Mat_Arch_Stone", W3_DRESSED_CAP)

    # Low split cobbles beside the anvil toe (`z_max <= 0.12u`, well below `0.22u` anvil plane)
    add_universal_raw_boulder(pb, dx - 0.46, dy + 0.06, 0.010, radius=0.086, height_scale=0.84, yaw_deg=26.0 + tier * 19.0, shape_idx=(tier + 1) % 5, hex_color=RAW_BOULDER_TONES[1])
    add_universal_raw_boulder(pb, dx + 0.45, dy - 0.06, 0.010, radius=0.078, height_scale=0.82, yaw_deg=-42.0 + tier * 15.0, shape_idx=(tier + 3) % 5, hex_color=RAW_BOULDER_TONES[3])

    cx, cy = _SQ_T1_SKID_X, _SQ_T1_SKID_Y
    if tier == 1:
        for dy_s in (-0.34, 0.34):
            pb.add_round_log((cx - 0.52, cy + dy_s, 0.050), (cx + 0.52, cy + dy_s, 0.050), 0.050, "Mat_Prop_Log", DEEP_BARK_TRUNK, LOG_CUT_END, sides=7)
        for k in range(5):
            px = cx - 0.38 + k * 0.19
            pb.add_box((px, cy, 0.088), (0.15, 0.84, 0.032), "Mat_Arch_Timber", DARK_OAK if k % 2 == 0 else WARM_TIMBER)
        for sx in (-0.48, 0.48):
            for sy in (-0.40, 0.40):
                pb.add_frustum((cx + sx, cy + sy, 0.115), 0.034, 0.030, 0.23, 6, "Mat_Prop_Log", DEEP_BARK_TRUNK)
        _populate_stone_stockpile(cx, cy, deck_z=0.102, tier=1)
    else:
        for sx in (-0.36, 0.36):
            pb.add_box((cx + sx, cy, 0.04), (0.10, 0.92, 0.08), "Mat_Arch_Timber", W3_HEWN_DARK)
        for k in range(5):
            px = cx - 0.38 + k * 0.19
            pb.add_box((px, cy, 0.095), (0.15, 0.86, 0.032), "Mat_Arch_Timber", W3_MILLED_CEDAR_A if k % 2 == 0 else W3_MILLED_CEDAR_B)
        for px in (-0.48, 0.48):
            for py in (-0.40, 0.40):
                pb.add_box((cx + px, cy + py, 0.13), (0.068, 0.068, 0.22), "Mat_Arch_Timber", W3_HEWN_DARK)
                if tier >= 3:
                    pb.add_box((cx + px, cy + py, 0.21), (0.078, 0.078, 0.028), "Mat_Prop_Iron", W3_WROUGHT_IRON)
        _populate_stone_stockpile(cx, cy, deck_z=0.109, tier=tier)


def _build_exact_quarry_boulder(
    pb: PartBuilder,
    *,
    z_min: float,
    z_max: float,
    tier: int,
    extra_yaw_deg: float = 0.0,
) -> None:
    """
    Build a chunky planar-faceted natural grey quarry boulder (`r_xy <= 0.212u`) normalized to
    exact local `[z_min, z_max]` so `Quarry_HoistRock` (`[-0.220, +0.210]`) and `Quarry_WorkStone`
    (`[0.000, +0.430]` at `origin_z = 0.220`, pre-rotated `+125°`) match to the sub-millimeter!
    """
    before_verts = set(pb.bm.verts)
    add_universal_raw_boulder(
        pb,
        0.0,
        0.0,
        0.0,
        radius=0.192,
        height_scale=1.55,
        yaw_deg=18.0 + tier * 15.0 + extra_yaw_deg,
        tilt_deg=0.0,
        shape_idx=1,
        hex_color=RAW_BOULDER_TONES[1],
    )
    new_verts = [v for v in pb.bm.verts if v not in before_verts]
    raw_z_min = min(v.co.z for v in new_verts)
    raw_z_max = max(v.co.z for v in new_verts)
    span = max(1e-5, raw_z_max - raw_z_min)
    target_span = z_max - z_min
    for v in new_verts:
        t = (v.co.z - raw_z_min) / span
        v.co.z = z_min + t * target_span


def _sq_export_tiered_derrick_crane(pb: PartBuilder, *, tier: int, pivot_z: float) -> None:
    """
    Stationary derrick mast on `Body` + 4 ZERO-rest-rotation dynamic nodes:
      1. `Quarry_CranePivot` at `(0.22, -0.58, pivot_z)` with pulley sheave centered right at `(bx, by, 0.005)`
      2. `Quarry_HoistCable` (child of `Quarry_CranePivot`) at `(bx, by, 0.0)` spanning `z in [-0.845, +0.025]`
         with iron clevis hook `[-0.845, -0.780]` (`0.0 cm` pulley gap, zero bottom boulder pierce!)
      3. `Quarry_HoistRock` (child of `Quarry_CranePivot`) at `(bx, by, 0.0)` with boulder `z in [-0.220, +0.210]`
         and iron sling ring `[+0.196, +0.222]`
      4. `Quarry_WorkStone` (top-level) at `(-0.4206, -1.1994, 0.220)` with boulder `z in [0.000, +0.430]`!
    """
    kx, ky = _SQ_T1_CRANE_X, _SQ_T1_CRANE_Y
    mast_top = pivot_z - 0.02

    # Stationary mast & base on `Body` (all wide braces kept cleanly out of the `-X` boulder sweep!)
    if tier == 1:
        pb.add_frustum((kx, ky, mast_top * 0.5), 0.106, 0.092, mast_top, 7, "Mat_Prop_Log", DEEP_BARK_TRUNK)
        for bx_s, by_s, br, bh, yaw in (
            (kx - 0.16, ky - 0.10, 0.19, 0.22,  15.0),
            (kx + 0.18, ky - 0.12, 0.19, 0.23, -28.0),
            (kx + 0.06, ky + 0.15, 0.18, 0.21,  42.0),
        ):
            add_angular_buried_stone(pb, bx_s, by_s, br, br * 0.86, bh, yaw_deg=yaw, seed=9130 + int(abs(bx_s * 20)), sink=0.44, mossy=True)
    elif tier == 2:
        pb.add_box((kx, ky, 0.06), (0.50, 0.50, 0.12), "Mat_Arch_Stone", W3_SLATE_STONE[1])
        pb.add_box((kx, ky, mast_top * 0.5), (0.14, 0.14, mast_top), "Mat_Arch_Timber", W3_HEWN_DARK)
        for sx, sy in ((-0.20, -0.20), (0.24, -0.20), (0.04, 0.22)):
            _beam(pb, (kx + sx, ky + sy, 0.08), (kx + sx * 0.18, ky + sy * 0.18, 0.78), 0.068, 0.068, "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((kx + 0.15, ky - 0.10, 0.62), 0.075, 0.075, 0.18, 8, "Mat_Arch_Timber", HONEY_OAK, rot_deg=(0.0, 90.0, 0.0))
    elif tier == 3:
        _add_clean_box_plinth(pb, kx - 0.25, kx + 0.25, ky - 0.25, ky + 0.25, 0.0, 0.38, palette=W3_SLATE_STONE, add_quoins=False)
        pb.add_box((kx, ky, 0.38 + (mast_top - 0.38) * 0.5), (0.16, 0.16, mast_top - 0.38), "Mat_Arch_Timber", W3_MILLED_CEDAR_B)
        for bz in (0.70, 1.08):
            pb.add_box((kx, ky, bz), (0.19, 0.19, 0.05), "Mat_Prop_Iron", W3_WROUGHT_IRON)
        for sx, sy in ((-0.19, -0.19), (0.20, -0.19), (-0.18, 0.19), (0.20, 0.19)):
            _beam(pb, (kx + sx, ky + sy, 0.38), (kx + sx * 0.20, ky + sy * 0.20, 0.92), 0.062, 0.062, "Mat_Arch_Timber", W3_HEWN_DARK)
    elif tier == 4:
        pb.add_frustum((kx, ky, 0.21), 0.33, 0.30, 0.42, 8, "Mat_Arch_Stone", W3_SLATE_STONE[0])
        pb.add_frustum((kx, ky, 0.45), 0.31, 0.31, 0.06, 8, "Mat_Prop_Iron", W3_WROUGHT_IRON)
        pb.add_box((kx, ky, 0.48 + (mast_top - 0.48) * 0.5), (0.18, 0.18, mast_top - 0.48), "Mat_Arch_Timber", W3_HEWN_DARK)
        for sx, sy in ((-0.19, -0.19), (0.20, -0.19), (-0.18, 0.19), (0.20, 0.19)):
            _beam(pb, (kx + sx, ky + sy, 0.46), (kx + sx * 0.22, ky + sy * 0.22, 1.04), 0.055, 0.055, "Mat_Prop_Iron", W3_WROUGHT_IRON)
    else:
        pb.add_frustum((kx, ky, 0.11), 0.38, 0.36, 0.22, 8, "Mat_Arch_Stone", W3_SLATE_STONE[2])
        pb.add_frustum((kx, ky, 0.36), 0.32, 0.30, 0.30, 8, "Mat_Arch_Stone", W3_DRESSED_CAP)
        pb.add_frustum((kx, ky, 0.54), 0.31, 0.31, 0.07, 8, "Mat_Prop_Iron", W3_WROUGHT_IRON)
        pb.add_box((kx, ky, 0.58 + (mast_top - 0.58) * 0.5), (0.19, 0.19, mast_top - 0.58), "Mat_Arch_Timber", W3_HEWN_DARK)
        for bz in (0.86, 1.18, 1.44):
            pb.add_box((kx, ky, bz), (0.22, 0.22, 0.055), "Mat_Prop_Iron", W3_WROUGHT_IRON)

    # Rotating jib `Quarry_CranePivot`
    bx = _SQ_T1_PIT_CX - kx
    by = _SQ_T1_PIT_CY - ky
    reach = math.hypot(bx, by)
    ux, uy = bx / reach, by / reach
    px, py = -uy, ux
    sheave_rot_z = math.degrees(math.atan2(by, bx)) - 90.0

    cpb = PartBuilder(seed=655 + tier)

    def pt(along: float, side: float, z: float) -> tuple[float, float, float]:
        return (ux * along + px * side, uy * along + py * side, z)

    if tier == 1:
        cpb.add_frustum((0.0, 0.0, 0.10), 0.098, 0.084, 0.58, 7, "Mat_Prop_Log", DEEP_BARK_TRUNK)
        cpb.add_round_log(pt(-0.10, 0.0, 0.06), pt(reach + 0.05, 0.0, 0.20), 0.054, "Mat_Prop_Log", WARM_OAK, LOG_CUT_END, sides=7)
        cpb.add_beam_between(pt(0.0, 0.0, 0.36), pt(reach - 0.03, 0.0, 0.20), 0.024, 0.024, "Mat_Prop_Rope", RAWHIDE_CORD)
        cpb.add_frustum(pt(0.0, 0.0, 0.34), 0.096, 0.096, 0.046, 7, "Mat_Prop_Iron", IRON_DARK)
    else:
        king_h = 0.52 + 0.05 * tier
        cpb.add_box((0.0, 0.0, king_h * 0.38), (0.16, 0.16, king_h), "Mat_Arch_Timber", W3_HEWN_DARK)
        if tier >= 3:
            cpb.add_box((0.0, 0.0, king_h * 0.74), (0.19, 0.19, 0.055), "Mat_Prop_Iron", W3_WROUGHT_IRON)
        tail = -0.34 if tier >= 3 else -0.16
        if tier == 5:
            for s_off in (-0.065, 0.065):
                _beam(cpb, pt(tail, s_off, 0.20), pt(reach + 0.06, s_off, 0.22), 0.052, 0.11, "Mat_Arch_Timber", W3_HEWN_DARK)
                _beam(cpb, pt(tail, s_off, 0.26), pt(reach + 0.05, s_off, 0.28), 0.056, 0.024, "Mat_Prop_Iron", GOLD_BRASS)
        else:
            boom_col = W3_MILLED_CEDAR_B if tier == 3 else W3_HEWN_DARK
            _beam(cpb, pt(tail, 0.0, 0.19), pt(reach + 0.06, 0.0, 0.22), 0.10, 0.11, "Mat_Arch_Timber", boom_col)
            if tier >= 3:
                _beam(cpb, pt(tail, 0.0, 0.25), pt(reach + 0.04, 0.0, 0.28), 0.105, 0.024, "Mat_Prop_Iron", W3_WROUGHT_IRON)
        _beam(cpb, pt(0.04, 0.0, -0.18), pt(reach * 0.68, 0.0, 0.19), 0.072, 0.072, "Mat_Arch_Timber", DARK_OAK)
        tie_mat = "Mat_Prop_Iron" if tier >= 3 else "Mat_Prop_Rope"
        tie_col = W3_WROUGHT_IRON if tier >= 3 else RAWHIDE_CORD
        _beam(cpb, pt(0.0, 0.0, king_h * 0.80), pt(reach - 0.02, 0.0, 0.22), 0.026, 0.026, tie_mat, tie_col)
        if tier >= 3:
            _beam(cpb, pt(0.0, 0.0, king_h * 0.80), pt(tail + 0.04, 0.0, 0.20), 0.026, 0.026, "Mat_Prop_Iron", W3_WROUGHT_IRON)
            cw_mat = "Mat_Arch_Stone" if tier >= 4 else "Mat_Arch_Timber"
            cw_col = W3_DRESSED_CAP if tier >= 4 else DARK_OAK
            cpb.add_box(pt(tail + 0.04, 0.0, 0.05), (0.26, 0.24, 0.20), cw_mat, cw_col, rot_deg=(0.0, 0.0, sheave_rot_z + 90.0))
            cpb.add_box(pt(tail + 0.04, 0.0, 0.05), (0.28, 0.26, 0.04), "Mat_Prop_Iron", W3_WROUGHT_IRON, rot_deg=(0.0, 0.0, sheave_rot_z + 90.0))

    # Boom-tip pulley cheek hanger & sheave wheel centered right around local `(bx, by, 0.005)`!
    for s_cheek in (-0.036, 0.036):
        _beam(cpb, pt(reach, s_cheek, 0.21), pt(reach, s_cheek, -0.01), 0.018, 0.048, "Mat_Prop_Iron", W3_WROUGHT_IRON)
    sheave_mat = "Mat_Prop_Gold" if tier == 5 else "Mat_Prop_Iron"
    sheave_col = GOLD_BRASS if tier == 5 else STEEL_BRIGHT
    cpb.add_frustum(pt(reach, 0.0, 0.005), 0.076, 0.076, 0.048, 10, sheave_mat, sheave_col, rot_deg=(0.0, 90.0, sheave_rot_z))

    crane_obj = cpb.to_object(
        "Quarry_CranePivot",
        location=(kx, ky, pivot_z),
        smooth_angle_deg=32.0,
        bake_ground_ao=False,
    )

    # `Quarry_HoistCable`: spans local `z in [-0.845, +0.025]` (`+0.025` embedded inside pulley sheave, clevis hook at bottom!)
    cab_pb = PartBuilder(seed=661 + tier)
    cab_mat = "Mat_Prop_Rope" if tier <= 2 else "Mat_Prop_Iron"
    cab_col = RAWHIDE_CORD if tier <= 2 else W3_WROUGHT_IRON
    cab_pb.add_frustum((0.0, 0.0, -0.3825), 0.021, 0.021, 0.815, 7, cab_mat, cab_col)
    # Forged iron clevis collar & hook at bottom (`z in [-0.845, -0.780]`)
    cab_pb.add_box((0.0, 0.0, -0.792), (0.048, 0.040, 0.026), "Mat_Prop_Iron", W3_WROUGHT_IRON)
    cab_pb.add_beam_between((0.0, 0.0, -0.800), (0.022, 0.0, -0.835), 0.020, 0.020, "Mat_Prop_Iron", STEEL_BRIGHT)
    cab_pb.add_beam_between((0.022, 0.0, -0.835), (-0.016, 0.0, -0.842), 0.018, 0.018, "Mat_Prop_Iron", STEEL_BRIGHT)
    cab_pb.to_object("Quarry_HoistCable", parent=crane_obj, location=(bx, by, 0.0), bake_ground_ao=False)

    # `Quarry_HoistRock`: boulder local `z in [-0.220, +0.210]` + iron/rope sling & top ring `[+0.196, +0.222]`
    hr_pb = PartBuilder(seed=671 + tier)
    _build_exact_quarry_boulder(hr_pb, z_min=-0.220, z_max=0.210, tier=tier)
    sling_mat = "Mat_Prop_Rope" if tier <= 2 else "Mat_Prop_Iron"
    sling_col = RAWHIDE_CORD if tier <= 2 else W3_WROUGHT_IRON
    for sx in (-1.0, 1.0):
        hr_pb.add_beam_between((sx * 0.165, 0.0, -0.09), (sx * 0.150, 0.0, 0.09), 0.020, 0.020, sling_mat, sling_col)
        hr_pb.add_beam_between((sx * 0.150, 0.0, 0.09), (0.0, 0.0, 0.205), 0.020, 0.020, sling_mat, sling_col)
    hr_pb.add_frustum((0.0, 0.0, 0.209), 0.036, 0.036, 0.026, 8, "Mat_Prop_Iron", GOLD_BRASS if tier == 5 else W3_WROUGHT_IRON)
    hr_pb.to_object("Quarry_HoistRock", parent=crane_obj, location=(bx, by, 0.0), bake_ground_ao=False)

    # `Quarry_WorkStone`: origin right on the `z = 0.220` anvil surface, boulder local `z in [0.000, +0.430]`, pre-rotated `+125°`!
    ws_pb = PartBuilder(seed=671 + tier)
    _build_exact_quarry_boulder(ws_pb, z_min=0.000, z_max=0.430, tier=tier, extra_yaw_deg=125.0)
    ws_pb.to_object("Quarry_WorkStone", location=(_SQ_T1_DUMP_X, _SQ_T1_DUMP_Y, _SQ_ANVIL_TOP_Z), bake_ground_ao=False)


def _sq_add_rough_quarry_stone_base(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z1: float,
    *,
    dressed_quoins: bool = False,
) -> None:
    """Rugged rough-split (T4) or dressed quarry-stone (T5) lower hut masonry."""
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d = x1 - x0, y1 - y0
    pb.add_box((cx, cy, z1 * 0.5), (w, d, z1), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[0])
    pb.add_box((cx, cy, z1 - 0.022), (w + 0.05, d + 0.05, 0.045), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[4])
    if dressed_quoins:
        n_q = 3
        qh = (z1 - 0.05) / n_q
        for qi in range(n_q):
            qz = 0.025 + (qi + 0.5) * qh
            qw, qd = (0.17, 0.13) if qi % 2 == 0 else (0.13, 0.17)
            for sx in (-1.0, 1.0):
                for sy in (-1.0, 1.0):
                    qx = (x0 if sx < 0 else x1) + sx * 0.012
                    qy = (y0 if sy < 0 else y1) + sy * 0.012
                    pb.add_box((qx, qy, qz), (qw, qd, qh * 0.86), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[(qi + 2) % len(QUARRY_ROUGH_STONE)])


def _sq_add_forge_hearth_and_chimney(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    *,
    cx: float,
    cy: float,
    east_wall_x: float,
    z_top: float,
    iron_flue: bool,
) -> tuple[float, float, float]:
    """
    Quarry blacksmith coal-forge hearth (`Emissive_Hearth` + `light_hearth_01`) visible on `+X`
    pit-facing wall (`x <= -1.04u`) + stone/iron chimney rising to `z_top`. Returns `Chimney_Socket`.
    """
    # Glowing arched forge coal hearth hood recessed into `+X` masonry (`east_wall_x = -1.10`)
    pb.add_box((east_wall_x + 0.02, cy, 0.34), (0.08, 0.44, 0.52), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[2])
    pb.add_box((east_wall_x + 0.03, cy, 0.58), (0.10, 0.48, 0.08), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[4])
    em.add_box((east_wall_x + 0.045, cy, 0.30), (0.045, 0.26, 0.24), "Emissive_Hearth")
    pb.add_frustum((east_wall_x + 0.05, cy, 0.32), 0.050, 0.012, 0.13, 6, "Mat_Prop_Flame", "#EE7B28")
    sockets["light_hearth_01"] = (round(east_wall_x + 0.16, 4), round(cy, 4), 0.34)

    # Chimney shaft centered at `(cx, cy)` (`x in [-1.45, -1.11]`, 100% clear of crane arc & West RM1 pine!)
    if iron_flue:
        pb.add_box((cx, cy, 1.46), (0.34, 0.34, 1.56), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[1])
        pb.add_box((cx, cy, 2.26), (0.38, 0.38, 0.06), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[4])
        pb.add_frustum((cx, cy, 2.46), 0.092, 0.082, 0.34, 8, "Mat_Prop_Iron", W3_WROUGHT_IRON)
        pb.add_frustum((cx, cy, 2.44), 0.104, 0.104, 0.032, 8, "Mat_Prop_Iron", STEEL_BRIGHT)
        pb.add_frustum((cx, cy, z_top - 0.03), 0.135, 0.028, 0.06, 8, "Mat_Prop_Iron", W3_WROUGHT_IRON)
    else:
        for ti, (z_lo, z_hi, sc) in enumerate(((0.80, 1.68, 1.00), (1.68, 2.34, 0.92), (2.34, z_top - 0.18, 0.84))):
            pb.add_box((cx, cy, 0.5 * (z_lo + z_hi)), (0.36 * sc, 0.36 * sc, z_hi - z_lo + 0.02), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[ti % len(QUARRY_ROUGH_STONE)])
        pb.add_box((cx, cy, z_top - 0.145), (0.36, 0.36, 0.06), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[4])
        for sy_p in (-0.11, 0.11):
            pb.add_box((cx, cy + sy_p, z_top - 0.075), (0.25, 0.055, 0.08), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[1])
        pb.add_box((cx, cy, z_top - 0.02), (0.34, 0.34, 0.04), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[4])

    return (round(cx, 4), round(cy, 4), round(z_top + 0.03, 4))


def build_stone_quarry_t1(out_dir: str) -> AssetExportRecord:
    """
    `stone_quarry_t1` (Lv.1): Open-pit RM1 pioneer quarry (`max_y ~ 2.08u`) — polar bottomless chasm,
    interlocking alpine granite crags, vanishing wooden pit ladder, boulder-wedged rope-stayed derrick
    crane (`pivot_z = 1.30u`) with zero-gap pulley cable & exact `0.220u` anvil stone handoff,
    canonical `wood_torch`, and 6-boulder `Stock_Primary_1..4` stone skid.
    """
    clear_scene()
    pb = PartBuilder(seed=9101)
    fpb = PartBuilder(seed=9151)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _sq_add_rm1_base_and_chasm(pb, fpb, tier=1, seed=9101)
    _sq_add_breaking_pad_and_stockpile(pb, tier=1)
    pb.add_box((-1.54, -1.36, 0.10), (0.24, 0.20, 0.19), "Mat_Prop_Crate", DARK_OAK, rot_deg=(0, 0, 18))
    sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, 0.46, -1.90)

    _sq_export_tiered_derrick_crane(pb, tier=1, pivot_z=1.30)
    clamp_pb_footprint(pb, 2.44, 2.44)
    clamp_pb_footprint(fpb, 2.44, 2.44)
    _clamp_emissive_footprint(em, 2.44, 2.44)
    pb.to_object("StoneQuarry_T1_Body", smooth_angle_deg=24.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("StoneQuarry_T1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_quarry_t1", "building", footprint=(5, 5))


def build_stone_quarry_t2(out_dir: str) -> AssetExportRecord:
    """
    `stone_quarry_t2` (Lv.2-3): Timber-shored upper pit ledges, squared-oak hoist derrick (`pivot_z = 1.40u`),
    and human-scale open-fronted West timber tool lean-to (`front_h = 1.72u`, roof `max_x = -1.04 <= -1.02u`,
    hanging lanterns `bottom >= 1.59u`, `max_y ~ 2.24u`).
    """
    clear_scene()
    pb = PartBuilder(seed=9102)
    fpb = PartBuilder(seed=9152)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _sq_add_rm1_base_and_chasm(pb, fpb, tier=2, seed=9102)
    _sq_add_pit_rim_engineering(pb, tier=2)
    _sq_add_breaking_pad_and_stockpile(pb, tier=2)

    # Human-Scale Open-Fronted West Tool Lean-To (`x in [-1.92, -1.10]`, roof overhang `0.06 -> max_x = -1.04 <= -1.02u`!)
    _w3_add_covered_log_rack(
        pb, -1.92, -1.10, -0.34, 0.42,
        front_h=1.72, back_h=1.44, roof_palette=CEDAR_SHINGLE_ROOF, stone_feet=False, empty_interior=True, roof_overhang_x=0.06,
    )
    pb.add_box((-1.64, 0.04, 0.14), (0.30, 0.24, 0.22), "Mat_Prop_Crate", DARK_OAK, rot_deg=(0.0, 0.0, 10.0))
    _beam(pb, (-1.34, 0.16, 0.05), (-1.24, 0.22, 0.72), 0.028, 0.028, "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((-1.26, 0.21, 0.70), (0.24, 0.04, 0.05), "Mat_Prop_Iron", W3_WROUGHT_IRON, rot_deg=(0.0, 16.0, 20.0))

    # Lanterns (`bottom >= 1.60u` and West lantern `x_max <= -1.05u` completely clear of crane sweep!)
    _add_lantern_post(pb, em, sockets, "light_lantern_01", (0.58, -1.88, 0.0), height=1.98, arm_offset=(-0.18, -0.06))
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_02", (-1.20, -0.44, 1.86), drop=0.12, bracket_from=(-1.20, -0.32, 1.78), scale=0.84
    )

    _sq_export_tiered_derrick_crane(pb, tier=2, pivot_z=1.40)
    clamp_pb_footprint(pb, 2.44, 2.44)
    clamp_pb_footprint(fpb, 2.44, 2.44)
    _clamp_emissive_footprint(em, 2.44, 2.44)
    pb.to_object("StoneQuarry_T2_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("StoneQuarry_T2_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_quarry_t2", "building", footprint=(5, 5))


def build_stone_quarry_t3(out_dir: str) -> AssetExportRecord:
    """
    `stone_quarry_t3` (Lv.4-5): Dressed stone pit collar, counterweight cedar derrick (`pivot_z = 1.50u`),
    and human-scale West stone-base mason shed (`sx0=-1.96, sx1=-1.10`, roof `max_x = -1.04 <= -1.02u`,
    `wall eave = 1.62u >= 1.58u` above `0.22u` plinth, `0.62u x 1.38u` door + stone step, `max_y ~ 2.40u`).
    """
    clear_scene()
    pb = PartBuilder(seed=9103)
    fpb = PartBuilder(seed=9153)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _sq_add_rm1_base_and_chasm(pb, fpb, tier=3, seed=9103)
    _sq_add_pit_rim_engineering(pb, tier=3)
    _sq_add_breaking_pad_and_stockpile(pb, tier=3)

    # Human-Scale West Mason's Tool Hut (`sx0=-1.96, sx1=-1.10`, `sy0=-0.34, sy1=+0.54`, `z_floor=0.22`, `z_eave=1.84`, `z_peak=2.34`)
    sx0, sx1, sy0, sy1 = -1.96, -1.10, -0.34, 0.54
    scx, scy = 0.5 * (sx0 + sx1), 0.5 * (sy0 + sy1)
    _add_clean_box_plinth(pb, sx0, sx1, sy0, sy1, 0.0, 0.22, palette=W3_SLATE_STONE, add_quoins=False)
    wall_h = 1.84 - 0.22
    for k in range(5):
        pz = 0.22 + (k + 0.5) * (wall_h / 5.0)
        pb.add_box((scx, scy, pz), (sx1 - sx0, sy1 - sy0, (wall_h / 5.0) * 0.94), "Mat_Arch_Timber", W3_MILLED_CEDAR_A if k % 2 == 0 else W3_MILLED_CEDAR_B)
    _add_timber_framing(pb, sx0, sx1, sy0, sy1, 0.22, 1.84, timber_hex=W3_HEWN_DARK, add_braces=False)
    pb.add_gable_prism("Y", sx0, sx1, sy0, sy1, 1.84, 2.32, "Mat_Arch_Timber", W3_MILLED_CEDAR_B)
    _add_crisp_gable_roof(pb, "Y", sx0, sx1, sy0, sy1, 1.82, 2.34, CEDAR_SHINGLE_ROOF, W3_HEWN_DARK, overhang=0.06, shingle_w=0.48, course_step=0.40)

    # Human-scale `0.62u x 1.38u` front door + stone threshold step + pit-facing glowing window
    pb.add_box((scx, sy0 - 0.14, 0.06), (0.72, 0.24, 0.12), "Mat_Arch_Stone", W3_SLATE_STONE[2])
    _add_plank_door(pb, (scx, sy0, 0.22), 0.62, 1.38, facing="-Y", frame_hex=W3_HEWN_DARK, plank_hex=HONEY_OAK)
    _add_clean_window(pb, em, (sx1, scy + 0.04, 1.12), 0.40, 0.42, facing="+X")
    sockets["light_window_01"] = (round(sx1 + 0.14, 4), round(scy + 0.04, 4), 1.12)

    _add_lantern_post(pb, em, sockets, "light_lantern_01", (0.56, -1.90, 0.0), height=2.00, arm_offset=(-0.18, -0.06))
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_02", (-1.20, sy0 - 0.12, 1.90), drop=0.12, bracket_from=(-1.20, sy0 - 0.02, 1.92), scale=0.84
    )

    _sq_export_tiered_derrick_crane(pb, tier=3, pivot_z=1.50)
    clamp_pb_footprint(pb, 2.44, 2.44)
    clamp_pb_footprint(fpb, 2.44, 2.44)
    _clamp_emissive_footprint(em, 2.44, 2.44)
    pb.to_object("StoneQuarry_T3_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("StoneQuarry_T3_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_quarry_t3", "building", footprint=(5, 5))


def build_stone_quarry_t4(out_dir: str) -> AssetExportRecord:
    """
    `stone_quarry_t4` (Lv.6-7): Multi-ledge stone chasm + `0.50u` East timber loading platform WITH
    3-step stairs + guild hoist derrick (`pivot_z = 1.60u`) + human-scale West quarry blacksmith &
    tool-forge hut (`sx0=-1.98, sx1=-1.10`, roof `max_x = -1.04 <= -1.02u`, `wall eave = 1.66u >= 1.58u`
    above `0.16u` floor, REAL `0.62u x 1.38u` iron-strapped door + step, glowing forge hearth + window,
    stone/iron forge flue `z_top = 2.68u` + explicit `Chimney_Socket` at `2.71u`).
    """
    clear_scene()
    pb = PartBuilder(seed=9104)
    fpb = PartBuilder(seed=9154)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _sq_add_rm1_base_and_chasm(pb, fpb, tier=4, seed=9104)
    _sq_add_pit_rim_engineering(pb, tier=4)
    _sq_add_breaking_pad_and_stockpile(pb, tier=4)
    _w3_add_cobble_apron(pb, -0.74, 0.72, -2.26, -1.56, z0=0.015, nx=5, ny=2, seed=914)

    # 1. Human-Scale Quarry Blacksmith & Tool-Forge Shanty (`sx0=-1.98, sx1=-1.10`, `sy0=-0.34, sy1=+0.58`)
    sx0, sx1, sy0, sy1 = -1.98, -1.10, -0.34, 0.58
    scx, scy = 0.5 * (sx0 + sx1), 0.5 * (sy0 + sy1)
    z_floor = 0.16
    z_stone = 0.78
    z_eave = 1.82  # 1.66u >= 1.58u above 0.16u floor!
    z_peak = 2.38

    _sq_add_rough_quarry_stone_base(pb, sx0, sx1, sy0, sy1, z_stone, dressed_quoins=False)
    uh = z_eave - z_stone
    for bi in range(4):
        bz = z_stone + (bi + 0.5) * (uh / 4.0)
        pb.add_box((scx, scy, bz), (sx1 - sx0, sy1 - sy0, (uh / 4.0) * 0.94), "Mat_Arch_Timber", QUARRY_DARK_PLANK[bi % len(QUARRY_DARK_PLANK)])
    _add_timber_framing(pb, sx0, sx1, sy0, sy1, z_stone, z_eave, timber_hex=QUARRY_HEWN_TIMBER, add_braces=True)
    pb.add_gable_prism("Y", sx0, sx1, sy0, sy1, z_eave, z_peak - 0.02, "Mat_Arch_Timber", QUARRY_DARK_PLANK[1])
    _add_crisp_gable_roof(
        pb, "Y", sx0, sx1, sy0, sy1, z_eave - 0.02, z_peak, QUARRY_BLUE_SLATE_ROOF, QUARRY_HEWN_TIMBER, overhang=0.06, shingle_w=0.46, course_step=0.38
    )

    # REAL Human-Scale `0.62u x 1.38u` Iron-Strapped Forge Door + Stone Step on `-Y` Front Wall!
    pb.add_box((scx, sy0 - 0.15, 0.08), (0.76, 0.26, 0.16), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[4])
    _add_plank_door(pb, (scx, sy0, z_floor), 0.62, 1.38, facing="-Y", frame_hex=QUARRY_HEWN_TIMBER, plank_hex=QUARRY_DARK_PLANK[2], iron_strapped=True)

    # Glowing Forge Hearth + Stone/Iron Forge Flue (`z_top = 2.68u`) + Explicit `Chimney_Socket` (`2.71u`)!
    chim_sock = _sq_add_forge_hearth_and_chimney(
        pb, em, sockets, cx=-1.28, cy=0.34, east_wall_x=sx1, z_top=2.68, iron_flue=True
    )
    _add_chimney_socket(chim_sock)

    # Pit-facing & West mullioned forge windows (`Emissive_Window` + `light_window_*`)
    _add_clean_window(pb, em, (sx1, -0.08, 1.24), 0.36, 0.38, facing="+X", frame_hex=QUARRY_HEWN_TIMBER)
    _add_clean_window(pb, em, (sx0, 0.12, 1.24), 0.36, 0.38, facing="-X", frame_hex=QUARRY_HEWN_TIMBER)
    sockets["light_window_01"] = (round(sx1 + 0.14, 4), -0.08, 1.24)
    sockets["light_window_02"] = (round(sx0 - 0.14, 4), 0.12, 1.24)

    # Blacksmith anvil (`x <= -1.06u`, clear of door & crane sweep!) + quenching tub (`x = -1.94`)
    pb.add_frustum((-1.18, -0.66, 0.10), 0.11, 0.10, 0.20, 7, "Mat_Arch_Timber", QUARRY_HEWN_TIMBER)
    pb.add_box((-1.18, -0.66, 0.24), (0.22, 0.11, 0.10), "Mat_Prop_Iron", W3_WROUGHT_IRON)
    pb.add_frustum((-1.92, -0.56, 0.13), 0.11, 0.12, 0.26, 7, "Mat_Prop_Barrel", WARM_OAK)
    pb.add_frustum((-1.92, -0.56, 0.20), 0.122, 0.122, 0.022, 7, "Mat_Prop_Iron", W3_WROUGHT_IRON)

    # Lanterns (`bottom >= 1.62u` & West lantern `x_max <= -1.06u`)
    _add_lantern_post(pb, em, sockets, "light_lantern_01", (0.56, -1.90, 0.0), height=2.02, arm_offset=(-0.18, -0.06))
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_02", (-1.20, sy0 - 0.12, 1.94), drop=0.12, bracket_from=(-1.20, sy0 - 0.02, 1.96), scale=0.86
    )

    _sq_export_tiered_derrick_crane(pb, tier=4, pivot_z=1.60)
    clamp_pb_footprint(pb, 2.44, 2.44)
    clamp_pb_footprint(fpb, 2.44, 2.44)
    _clamp_emissive_footprint(em, 2.44, 2.44)
    pb.to_object("StoneQuarry_T4_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("StoneQuarry_T4_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_quarry_t4", "building", footprint=(5, 5))


def build_stone_quarry_t5(out_dir: str) -> AssetExportRecord:
    """
    `stone_quarry_t5` (Lv.8-10): Monumental stone-collared & iron-stanchioned quarry chasm + `0.50u`
    dressed-stone East loading quay WITH 3-step ashlar stairs & mid-span high bracket lantern
    (100% clear of guardrail posts, `bottom = 2.07u` world / `1.57u` above platform deck) + master
    twin-beam derrick crane (`pivot_z = 1.70u`) + human-scale Dressed Quarry-Stone & Blue-Slate
    Quarrymaster's Guild Forge (`sx0=-2.00, sx1=-1.10`, roof `max_x = -1.04 <= -1.02u`, `wall eave = 1.76u`
    above `0.18u` floor, `0.66u x 1.42u` door + slate hood + stone steps, glowing forge hearth &
    mullioned windows, stout stone chimney `z_top = 3.00u` + explicit `Chimney_Socket` at `3.03u`).
    """
    clear_scene()
    pb = PartBuilder(seed=9105)
    fpb = PartBuilder(seed=9155)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _sq_add_rm1_base_and_chasm(pb, fpb, tier=5, seed=9105)
    _sq_add_pit_rim_engineering(pb, tier=5)
    _sq_add_breaking_pad_and_stockpile(pb, tier=5)
    _w3_add_cobble_apron(pb, -0.84, 0.78, -2.28, -1.46, z0=0.015, nx=6, ny=3, seed=915)

    # 1. Human-Scale Dressed Quarry-Stone & Blue-Slate Quarrymaster's Guild Forge (`sx0=-2.00, sx1=-1.10`, `sy0=-0.34, sy1=+0.66`)
    sx0, sx1, sy0, sy1 = -2.00, -1.10, -0.34, 0.66
    scx, scy = 0.5 * (sx0 + sx1), 0.5 * (sy0 + sy1)
    z_floor = 0.18
    z_stone = 0.88
    z_eave = 1.94  # 1.76u >= 1.58u above 0.18u floor!
    z_peak = 2.60

    _sq_add_rough_quarry_stone_base(pb, sx0, sx1, sy0, sy1, z_stone, dressed_quoins=True)
    uh = z_eave - z_stone
    for bi in range(4):
        bz = z_stone + (bi + 0.5) * (uh / 4.0)
        pb.add_box((scx, scy, bz), (sx1 - sx0, sy1 - sy0, (uh / 4.0) * 0.94), "Mat_Arch_Timber", QUARRY_DARK_PLANK[bi % len(QUARRY_DARK_PLANK)])
    _add_timber_framing(pb, sx0, sx1, sy0, sy1, z_stone, z_eave, y_posts=(scy,), timber_hex=QUARRY_HEWN_TIMBER, add_braces=True)
    pb.add_gable_prism("Y", sx0, sx1, sy0, sy1, z_eave, z_peak - 0.02, "Mat_Arch_Timber", QUARRY_DARK_PLANK[1])
    _add_crisp_gable_roof(
        pb, "Y", sx0, sx1, sy0, sy1, z_eave - 0.02, z_peak, QUARRY_BLUE_SLATE_ROOF, QUARRY_HEWN_TIMBER, overhang=0.06, shingle_w=0.46, course_step=0.38
    )
    ridge_len = (sy1 - sy0) + 0.16
    pb.add_box((scx, scy, z_peak + 0.045), (0.12, ridge_len, 0.08), "Mat_Arch_Timber", QUARRY_HEWN_TIMBER)
    for ry_b in (scy - ridge_len * 0.34, scy, scy + ridge_len * 0.34):
        pb.add_box((scx, ry_b, z_peak + 0.05), (0.135, 0.04, 0.088), "Mat_Prop_Iron", W3_WROUGHT_IRON)

    # Human-scale `0.66u x 1.42u` Quarrymaster Door + 2-Step Stone Stoop + Slate Entry Hood (`>= 1.60u` clear above stoop!)
    pb.add_box((scx, sy0 - 0.14, 0.09), (0.82, 0.26, 0.18), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[4])
    pb.add_box((scx, sy0 - 0.30, 0.045), (0.76, 0.16, 0.09), "Mat_Arch_Stone", QUARRY_ROUGH_STONE[2])
    _add_plank_door(pb, (scx, sy0, z_floor), 0.66, 1.42, facing="-Y", frame_hex=QUARRY_HEWN_TIMBER, plank_hex=QUARRY_DARK_PLANK[2], iron_strapped=True)
    pb.add_box((scx, sy0 - 0.13, 1.84), (0.78, 0.26, 0.048), "Mat_Arch_Roof", QUARRY_BLUE_SLATE_ROOF[0], rot_deg=(16.0, 0.0, 0.0))

    # Glowing Forge Hearth + Tall Dressed Quarry-Stone Chimney (`z_top = 3.00u`) + Explicit `Chimney_Socket` (`3.03u`)!
    chim_sock = _sq_add_forge_hearth_and_chimney(
        pb, em, sockets, cx=-1.28, cy=0.40, east_wall_x=sx1, z_top=3.00, iron_flue=False
    )
    _add_chimney_socket(chim_sock)

    # Glowing Mullioned Windows (`+X` pit-facing, `-X` west, and `-Y` upper gable attic window!)
    _add_clean_window(pb, em, (sx1, -0.06, 1.32), 0.40, 0.42, facing="+X", shutter_hex=QUARRY_SHUTTER_SLATE, frame_hex=QUARRY_HEWN_TIMBER)
    _add_clean_window(pb, em, (scx, sy0 - 0.01, 2.22), 0.32, 0.32, facing="-Y", frame_hex=QUARRY_HEWN_TIMBER)
    _add_clean_window(pb, em, (sx0, 0.16, 1.32), 0.38, 0.42, facing="-X", frame_hex=QUARRY_HEWN_TIMBER)
    sockets["light_window_01"] = (round(sx1 + 0.14, 4), -0.06, 1.32)
    sockets["light_window_02"] = (round(scx, 4), round(sy0 - 0.16, 4), 2.22)
    sockets["light_window_03"] = (round(sx0 - 0.14, 4), 0.16, 1.32)

    # Lanterns:
    # 1) Front-east gable bracket lantern (`x = -1.20`, `x_max <= -1.05u`, `bottom = 1.76u >= 1.56u`)
    _w3_add_hanging_carriage_lantern(
        pb, em, sockets, "light_lantern_01", (-1.20, sy0 - 0.12, 2.02), drop=0.12, bracket_from=(-1.20, sy0 - 0.02, 2.04), scale=0.86
    )
    # 2) Front yard brass-trimmed standard (`bottom = 1.70u >= 1.56u`)
    _add_lantern_post(pb, em, sockets, "light_lantern_02", (0.58, -1.90, 0.0), height=2.06, arm_offset=(-0.18, -0.06), brass=True)
    # 3) East `0.50u` quay lantern standard mounted mid-span at `(1.62, -0.14, 0.50)` (100% clear of guardrail posts `-0.46` & `+0.24`,
    #    hanging out over the platform at `(1.38, -0.14, 2.24)` -> `bottom = 2.08u` world = `1.58u >= 1.56u` above platform deck!)
    _add_lantern_post(pb, em, sockets, "light_lantern_03", (1.62, -0.14, 0.50), height=1.95, arm_offset=(-0.24, 0.0), brass=True)

    _sq_export_tiered_derrick_crane(pb, tier=5, pivot_z=1.70)
    clamp_pb_footprint(pb, 2.44, 2.44)
    clamp_pb_footprint(fpb, 2.44, 2.44)
    _clamp_emissive_footprint(em, 2.44, 2.44)
    pb.to_object("StoneQuarry_T5_Body", smooth_angle_deg=26.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    em.to_object("StoneQuarry_T5_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stone_quarry_t5", "building", footprint=(5, 5))


# ===========================================================================
# Batch Builder & CLI Entrypoint (`upsert_records_into_manifest`)
# ===========================================================================


def build_tier5_rim_extractors(out_dir: str) -> list[AssetExportRecord]:
    """Export all 10 standalone `logging_camp_t1..t5` & `stone_quarry_t1..t5` 5x5 GLB models."""
    return [
        build_logging_camp_t1(out_dir),
        build_logging_camp_t2(out_dir),
        build_logging_camp_t3(out_dir),
        build_logging_camp_t4(out_dir),
        build_logging_camp_t5(out_dir),
        build_stone_quarry_t1(out_dir),
        build_stone_quarry_t2(out_dir),
        build_stone_quarry_t3(out_dir),
        build_stone_quarry_t4(out_dir),
        build_stone_quarry_t5(out_dir),
    ]


def main() -> None:
    t0 = time.time()
    cli_args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    target_out = os.path.abspath(cli_args[0]) if cli_args else OUT_MODELS_DIR
    records = build_tier5_rim_extractors(target_out)
    manifest_path, total_count = upsert_records_into_manifest(target_out, records)
    dt = time.time() - t0
    print(f"\n[tier5_rim_extractors] Exported {len(records)}/10 GLBs in {dt:.1f}s -> {manifest_path} (total={total_count}):")
    for rec in records:
        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]
        sz = rec.bbox_three_yup["size"]
        print(
            f"  - {rec.stem:16s} | tris={rec.triangles:5d} "
            f"| min_y={bmin[1]:+.4f} max_y={bmax[1]:.4f} "
            f"| size=({sz[0]:.4f}, {sz[1]:.4f}, {sz[2]:.4f}) "
            f"| chim={'Chimney_Socket' in rec.nodes}"
        )


if __name__ == "__main__":
    main()
