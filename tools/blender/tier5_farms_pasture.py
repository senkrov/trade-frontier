"""
Trade Frontier — Tier 5 Farms, Sheep Pastures & Articulated Sheep
(`tools/blender/tier5_farms_pasture.py`)

Exports 11 standalone `.glb` models via `build_tier5_farms_pasture(out_dir: str)`:
- `wheat_farm_t1..t5`    (`footprint=(4, 4)`, modular 5-tier U3 thick upright patchwork wheat beds:
                          2 small plots -> 3 plots -> 1 continuous field, bare-ground Hay Bale pyramid on `Stock_Primary_1..4`)
- `sheep_pasture_t1..t5` (`footprint=(4, 4)`, airy sunlit open grazing meadow across all 5 tiers:
                          low closed front gate, tiny open-sided 4-post NW golden-thatch hay-feeder,
                          East water trough, NE leafy pasture oak & front-SE `Stock_Primary_1..4` wool bay)
- `wildlife_sheep`       (`category="wildlife"`, zero-rest-rotation articulated rig)
"""

from __future__ import annotations

import json
import math
import os
import random
import struct
import sys
from typing import Callable, Sequence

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
    add_universal_wheat_bale,
    add_universal_wool_bundle,
    add_yard_hay_bale,
    add_yard_wool_bale,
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
from trees import SPECIES_CLUSTER_TONES
from wood_fence_kit import (
    FENCE_CAP_HEX,
    FENCE_POST_HEX,
    FENCE_RAIL_HIGH_H,
    FENCE_RAIL_HIGH_HEX,
    FENCE_RAIL_HIGH_Z,
    FENCE_RAIL_LOW_H,
    FENCE_RAIL_LOW_HEX,
    FENCE_RAIL_LOW_Z,
    FENCE_RAIL_THICK_HIGH,
    FENCE_RAIL_THICK_LOW,
    add_canonical_wood_fence_run,
)

# ---------------------------------------------------------------------------
# Curated Sunlit Storybook Farm & Pastoral Palette
# ---------------------------------------------------------------------------

CREAM_PLASTER = "#F2E6CE"
IVORY_PLASTER = "#F4ECE0"
WARM_TIMBER = "#7C4D2B"
DARK_OAK = "#59351E"
HONEY_TIMBER = "#A66E3D"
CEDAR_DOOR = "#945B32"

STONE_LIGHT = "#D5D9DC"
STONE_MID = "#BDC5CA"
STONE_WARM = "#C8C3B6"
STONE_DARK = "#8E98A0"
LIMESTONE_COURSES = ("#D2D6D9", "#C5CCD1", "#DBDCD7", "#B8C1C7")
RIVERSTONE_COURSES = ("#AEB7BD", "#C2C7C4", "#9AA5AC", "#CBC7BC")

TERRACOTTA_ROOF = ("#CC5635", "#C24E2F", "#D66240", "#B9492C", "#CF5B3A")
CEDAR_SHINGLE_ROOF = ("#C97C3A", "#BC6F31", "#D48945", "#AE642B", "#C47635")
THATCH_GOLDEN = ("#E4BA58", "#DCAD49", "#EBC668", "#D3A140")
COPPER_SLATE_ROOF = ("#345778", "#305272", "#3A5F83", "#2D4D6B")
BRICK_COURSES = ("#B8523A", "#A64530", "#C46044", "#963E2C")

LOG_BARK = "#6D4427"
LOG_CUT_END = "#DFBE8A"
FENCE_POST_STONE = "#9AA3A8"
FENCE_POST_OAK = "#7C4E2E"
FENCE_RAIL_LOW = "#A36B3F"
FENCE_RAIL_HIGH = "#B57948"
FENCE_CUT_WOOD = "#E3C288"
FENCE_ROPE = "#E6D7B8"

WATER_BLUE = "#46B2C8"
GOLD_BRASS = "#E5BC5E"
GOLD_TRIM = "#D4A342"
IRON_DARK = "#363F45"
SHUTTER_BLUE = "#3A6B9C"
SHUTTER_GREEN = "#447C4A"
SHUTTER_TEAL = "#3D7E96"

WHEAT_STEM_GREEN = ("#70A83C", "#7BB444", "#689E37", "#83BC4A")
WHEAT_EAR_PIONEER = ("#D2BE44", "#E5BD40", "#EBC448", "#D7B43B")
WHEAT_EAR_MID = ("#EFC546", "#E5B73B", "#F5CF54", "#DEB034")
WHEAT_EAR_MID_RICH = ("#F2C63F", "#E8B732", "#F8D352", "#E0AC2A")
WHEAT_GOLD = ("#F0C64A", "#E3B23B", "#F7D565", "#D6A12F")
WHEAT_GOLD_RICH = ("#F5C942", "#E6B130", "#FBD965", "#D99E26")
WHEAT_TIP_SUNLIT = ("#F8DA66", "#F2CC50", "#FCE37A", "#ECC244")
WHEAT_TIP_RICH = ("#FAD95A", "#F4C946", "#FDE474", "#EEBE3C")
WHEAT_BASE_GOLD = ("#CFA232", "#DAB03B")
WHEAT_BASE_RICH = ("#CC9C2A", "#D9AA34")
SOIL_TILLED_A = "#745236"
SOIL_TILLED_B = "#68482E"
SOIL_FURROW_RIDGE_A = "#7E5B3D"
SOIL_FURROW_RIDGE_B = "#725034"
SOIL_IRRIGATED_A = "#62432B"
SOIL_IRRIGATED_B = "#553823"
SOIL_IRRIGATED_RIDGE_A = "#6E4D32"
SOIL_IRRIGATED_RIDGE_B = "#61432B"
SOIL_PATCH = "#8F724D"
SOIL_YARD = "#896B47"
PAVER_WARM = ("#D2C3A3", "#C4B391", "#DFD2B6", "#B8A686")

CLOVER_GREENS = ("#4B9A46", "#5DAE4C", "#3D853F", "#6EC052")
FLOWER_BLOOMS = ("#F5CC47", "#F2ECE0", "#E67A72")

CANVAS_CREAM = "#EFE0BA"
CANVAS_OAT = "#E4D1A5"
CANVAS_WEAVE = "#D9C495"
DARK_LEATHER = "#613A23"
DARK_LEATHER_MID = "#6E432A"
RAWHIDE_CORD = "#C6A674"
COBALT_BANNER = "#2B5DA8"
CRIMSON_ACCENT = "#C43C32"


# ---------------------------------------------------------------------------
# Shared Craft, Lighting, Architecture & Fencing Helpers
# ---------------------------------------------------------------------------


def _add_torch(
    pb: PartBuilder,
    em: EmissiveBuilder,
    base_pos: tuple[float, float, float],
    height: float = 0.96,
    *,
    lean_deg: tuple[float, float] = (0.0, 0.0),
    braced_stones: bool = False,
) -> tuple[float, float, float]:
    """Primitive burning wooden fire torch stake returning `light_*` socket pos."""
    bx, by, bz = base_pos
    rx, ry = lean_deg
    tx = bx + math.sin(math.radians(ry)) * height
    ty = by - math.sin(math.radians(rx)) * height
    tz = bz + math.cos(math.radians(rx)) * math.cos(math.radians(ry)) * height

    if braced_stones and bz <= 0.05:
        for si in range(3):
            ang = si * (2.0 * math.pi / 3.0) + 0.4
            pb.add_smooth_ellipsoid(
                (bx + math.cos(ang) * 0.090, by + math.sin(ang) * 0.090, bz + 0.048),
                (0.072, 0.066, 0.052),
                "Mat_Arch_Stone",
                RIVERSTONE_COURSES[si % len(RIVERSTONE_COURSES)],
                u_segs=5, v_segs=3, wobble=0.10, flatten_bottom=0.50,
            )

    pb.add_beam_between((bx, by, bz), (tx, ty, tz), 0.050, 0.044, "Mat_Arch_Timber", LOG_BARK, bevel=0.0)
    pb.add_frustum((tx, ty, tz - 0.065), 0.054, 0.046, 0.075, 6, "Mat_Arch_Awning", DARK_LEATHER)
    pb.add_frustum((tx, ty, tz + 0.02), 0.050, 0.072, 0.13, 6, "Mat_Prop_Iron", "#3D352E")
    pb.add_frustum((tx, ty, tz + 0.155), 0.074, 0.015, 0.20, 6, "Mat_Prop_Flame", "#EE7B28")
    pb.add_frustum((tx + 0.018, ty - 0.010, tz + 0.135), 0.044, 0.011, 0.13, 5, "Mat_Prop_Flame", "#F6B13A", rot_deg=(8.0, 12.0, 0.0))
    em.add_box((tx, ty, tz + 0.125), (0.082, 0.082, 0.095), "Emissive_Lantern")
    return (round(tx, 4), round(ty, 4), round(tz + 0.20, 4))


def _add_lantern_clean(
    pb: PartBuilder,
    em: EmissiveBuilder,
    cage_center: tuple[float, float, float],
    *,
    iron_hex: str = IRON_DARK,
    scale: float = 0.88,
) -> tuple[float, float, float]:
    """Low-tri wrought-iron/brass lantern with glowing `Emissive_Lantern` cage."""
    cx, cy, cz = cage_center
    s = scale
    em.add_tapered_prism((cx, cy, cz), 0.105 * s, 0.135 * s, 0.23 * s, 4, "Emissive_Lantern")
    pb.add_frustum((cx, cy, cz + 0.145 * s), 0.175 * s, 0.032 * s, 0.095 * s, 4, "Mat_Prop_Iron", iron_hex, phase_rad=math.pi / 4.0)
    pb.add_frustum((cx, cy, cz - 0.130 * s), 0.040 * s, 0.112 * s, 0.058 * s, 4, "Mat_Prop_Iron", iron_hex, phase_rad=math.pi / 4.0)
    return (round(cx, 4), round(cy, 4), round(cz, 4))


def _add_post_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    post_xy: tuple[float, float],
    arm_dir: tuple[float, float] = (0.0, -1.0),
    post_h: float = 1.24,
    scale: float = 0.86,
    iron_post: bool = False,
    brass_hood: bool = False,
    z_base: float = 0.0,
) -> tuple[float, float, float]:
    """Compact post-mounted iron/brass lantern with bracket and socket pos."""
    px, py = post_xy
    mat = "Mat_Prop_Iron" if iron_post else "Mat_Arch_Timber"
    col = IRON_DARK if iron_post else DARK_OAK
    h_span = max(0.20, post_h - z_base)
    pb.add_box((px, py, z_base + h_span * 0.5), (0.078, 0.078, h_span), mat, col)
    dx, dy = arm_dir
    dlen = max(1e-4, math.hypot(dx, dy))
    ux, uy = dx / dlen, dy / dlen
    cx, cy = px + ux * 0.17, py + uy * 0.17
    cz = post_h - 0.17
    pb.add_beam_between((px, py, post_h - 0.04), (cx, cy, post_h - 0.04), 0.034, 0.034, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    return _add_lantern_clean(pb, em, (cx, cy, cz), iron_hex=(GOLD_BRASS if brass_hood else IRON_DARK), scale=scale)


def _add_window_clean(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    socket_name: str,
    center: tuple[float, float, float],
    width: float,
    height: float,
    *,
    facing: str = "-Y",
    frame_hex: str = DARK_OAK,
    shutter_hex: str | None = None,
) -> None:
    """Low-tri recessed glowing window (`Emissive_Window`) + proud oak frame & optional shutters."""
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

    def put(lx: float, ly_out: float, lz: float, sx: float, sy_d: float, sz: float, mat: str, col: str) -> None:
        p = base + u_dir * lx + n_dir * ly_out + up * lz
        pb.add_box(p, (sx, sy_d, sz), mat, col, rot_deg=(0.0, 0.0, yaw))

    ft = 0.052
    hw, hh = width * 0.5, height * 0.5
    em.add_box(base + n_dir * 0.022, (width - ft * 0.6, 0.032, height - ft * 0.6), "Emissive_Window", rot_deg=(0.0, 0.0, yaw))
    put(-hw, 0.032, 0.0, ft, 0.070, height + ft, "Mat_Arch_Timber", frame_hex)
    put(hw, 0.032, 0.0, ft, 0.070, height + ft, "Mat_Arch_Timber", frame_hex)
    put(0.0, 0.032, hh, width + ft, 0.074, ft, "Mat_Arch_Timber", frame_hex)
    put(0.0, 0.038, -hh - 0.014, width + ft * 1.6, 0.095, ft, "Mat_Arch_Plinth", STONE_LIGHT)
    put(0.0, 0.042, 0.0, 0.022, 0.020, height - ft, "Mat_Arch_Timber", frame_hex)
    if shutter_hex:
        sw = max(0.13, width * 0.40)
        put(-hw - sw * 0.5 - 0.03, 0.034, 0.0, sw, 0.032, height, "Mat_Arch_Timber", shutter_hex)
        put(hw + sw * 0.5 + 0.03, 0.034, 0.0, sw, 0.032, height, "Mat_Arch_Timber", shutter_hex)
    sp = base + n_dir * 0.18
    sockets[socket_name] = (round(sp.x, 4), round(sp.y, 4), round(sp.z, 4))


def _add_stone_plinth_clean(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    palette: Sequence[str] = LIMESTONE_COURSES,
) -> None:
    """Low-tri dressed masonry plinth with mortar core, string course & corner quoins."""
    cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    w, d, h = x1 - x0, y1 - y0, z1 - z0
    pb.add_box((cx, cy, z0 + h * 0.5), (w, d, h), "Mat_Arch_Plinth", palette[1])
    pb.add_box((cx, cy, z0 + 0.05), (w + 0.08, d + 0.08, 0.10), "Mat_Arch_Stone", STONE_DARK)
    if h >= 0.40:
        pb.add_box((cx, cy, z1 - 0.035), (w + 0.06, d + 0.06, 0.07), "Mat_Arch_Stone", STONE_LIGHT)
    n_c = max(1, min(3, round(h / 0.28)))
    ch = h / n_c
    for ci in range(n_c):
        zc = z0 + (ci + 0.5) * ch
        col = palette[ci % len(palette)]
        for sx in (-1.0, 1.0):
            for sy in (-1.0, 1.0):
                px = (x1 if sx > 0 else x0) - sx * 0.08
                py = (y1 if sy > 0 else y0) - sy * 0.08
                pb.add_box((px, py, zc), (0.20, 0.20, ch * 0.86), "Mat_Arch_Stone", col)


def _add_gable_roof_clean(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_peak: float,
    *,
    shingle_palette: Sequence[str],
    timber_hex: str = DARK_OAK,
    overhang: float = 0.15,
    n_courses: int = 3,
) -> None:
    """Crisp stepped-course storybook X-ridge gable roof with solid sub-deck, bargeboards & ridge cap."""
    rx0, rx1 = x0 - overhang, x1 + overhang
    ey0, ey1 = y0 - overhang, y1 + overhang
    ym = 0.5 * (y0 + y1)
    cx = 0.5 * (rx0 + rx1)
    span_x = rx1 - rx0

    for _sign, ey in ((-1.0, ey0), (1.0, ey1)):
        ep0 = Vector((rx0, ey, z_eave))
        ep1 = Vector((rx1, ey, z_eave))
        rp0 = Vector((rx0, ym, z_peak))
        rp1 = Vector((rx1, ym, z_peak))
        u_dir = (ep1 - ep0).normalized()
        v_dir = (rp0 - ep0).normalized()
        n_dir = u_dir.cross(v_dir).normalized()
        if n_dir.z < 0.0:
            n_dir = -n_dir

        dn = -n_dir * 0.045
        d_verts = [
            tuple(ep0 + dn), tuple(ep1 + dn), tuple(rp1 + dn), tuple(rp0 + dn),
            tuple(ep0), tuple(ep1), tuple(rp1), tuple(rp0),
        ]
        d_faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        pb.add_solid(d_verts, d_faces, "Mat_Arch_Timber", timber_hex)

        n_tiles = max(2, round(span_x / 0.58))
        for c in range(n_courses):
            t0 = c / n_courses
            t1 = min(1.0, (c + 1.15) / n_courses)
            lift = 0.015 + c * 0.012
            thick = 0.040
            for ti in range(n_tiles):
                u0 = ti / n_tiles
                u1 = (ti + 1) / n_tiles
                a0 = ep0.lerp(ep1, u0).lerp(rp0.lerp(rp1, u0), t0) + n_dir * lift
                a1 = ep0.lerp(ep1, u1).lerp(rp0.lerp(rp1, u1), t0) + n_dir * lift
                b0 = ep0.lerp(ep1, u0).lerp(rp0.lerp(rp1, u0), t1) + n_dir * (lift * 0.7)
                b1 = ep0.lerp(ep1, u1).lerp(rp0.lerp(rp1, u1), t1) + n_dir * (lift * 0.7)
                up_e = n_dir * thick
                up_t = n_dir * (thick * 0.55)
                s_verts = [
                    tuple(a0), tuple(a1), tuple(b1), tuple(b0),
                    tuple(a0 + up_e), tuple(a1 + up_e), tuple(b1 + up_t), tuple(b0 + up_t),
                ]
                col = shingle_palette[(c * 3 + ti) % len(shingle_palette)]
                pb.add_solid(s_verts, d_faces, "Mat_Arch_Roof", col, jitter=0.010)

    for gx in (rx0 + 0.035, rx1 - 0.035):
        pb.add_beam_between((gx, ey0, z_eave - 0.02), (gx, ym, z_peak + 0.04), 0.075, 0.095, "Mat_Arch_Timber", timber_hex, bevel=0.0)
        pb.add_beam_between((gx, ey1, z_eave - 0.02), (gx, ym, z_peak + 0.04), 0.075, 0.095, "Mat_Arch_Timber", timber_hex, bevel=0.0)
    pb.add_box((cx, ym, z_peak + 0.04), (span_x + 0.04, 0.14, 0.08), "Mat_Arch_Roof", shingle_palette[min(2, len(shingle_palette) - 1)])


# --- Exact Pass 4A In-Game `wood_fence` Helpers (T3 Wheat Farm) ---


def _add_game_wood_fence_post(pb: PartBuilder, px: float, py: float) -> None:
    """Exact 1-to-1 visual match to `wood_fence.glb` so T3 farm fences mesh seamlessly with player fences!"""
    pb.add_smooth_ellipsoid(
        (px, py, 0.06), (0.15, 0.14, 0.085),
        "Mat_Arch_Plinth", FENCE_POST_STONE,
        u_segs=7, v_segs=3, flatten_bottom=0.55,
    )
    pb.add_frustum((px, py, 0.44), 0.072, 0.068, 0.84, 7, "Mat_Arch_Timber", FENCE_POST_OAK)
    pb.add_frustum((px, py, 0.862), 0.060, 0.060, 0.012, 7, "Mat_Arch_Timber", FENCE_CUT_WOOD)
    pb.add_frustum((px, py, 0.56), 0.086, 0.086, 0.06, 7, "Mat_Prop_Rope", FENCE_ROPE)


def _add_game_wood_fence_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    n_spans: int = 4,
    include_start_post: bool = True,
    include_end_post: bool = True,
) -> None:
    """Exact visual match to connected in-game `wood_fence` + `wood_fence_arm` tiles (Pass 4A)."""
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    span_len = math.hypot(dx, dy)
    if span_len < 0.08:
        return
    ang = math.degrees(math.atan2(dy, dx))
    mx, my = (x0 + x1) * 0.5, (y0 + y1) * 0.5

    for i in range(n_spans + 1):
        if i == 0 and not include_start_post:
            continue
        if i == n_spans and not include_end_post:
            continue
        t = i / n_spans
        _add_game_wood_fence_post(pb, x0 + dx * t, y0 + dy * t)

    # Continuous twin round horizontal rails spanning the run (exact `wood_fence_arm` profile, zero hidden caps!)
    for rz, col in ((0.29, FENCE_RAIL_LOW), (0.58, FENCE_RAIL_HIGH)):
        pb.add_frustum(
            (mx, my, rz), 0.044, 0.044, span_len, 6,
            "Mat_Arch_Timber", col,
            rot_deg=(0.0, 90.0, ang),
        )

    # Twin intermediate vertical pickets per span matching `wood_fence_arm` (`z=0.10..0.72, r=0.034`)
    for i in range(n_spans):
        t0 = i / n_spans
        t1 = (i + 1) / n_spans
        ax, ay = x0 + dx * t0, y0 + dy * t0
        bx, by = x0 + dx * t1, y0 + dy * t1
        for frac in (0.35, 0.65):
            kx = ax + (bx - ax) * frac
            ky = ay + (by - ay) * frac
            pb.add_frustum((kx, ky, 0.41), 0.034, 0.032, 0.62, 6, "Mat_Arch_Timber", FENCE_POST_OAK)
            pb.add_frustum((kx, ky, 0.724), 0.028, 0.028, 0.010, 6, "Mat_Arch_Timber", FENCE_CUT_WOOD)


def _add_rough_split_rail_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    n_spans: int = 3,
    include_start: bool = True,
    include_end: bool = True,
) -> None:
    """Early-frontier bark-on split-rail fence (T2 Wheat Farm & T1 Sheep Pasture): rough bark posts + twin uneven rails."""
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    if math.hypot(dx, dy) < 0.08:
        return
    rng = pb.rng

    pts: list[tuple[float, float]] = []
    for i in range(n_spans + 1):
        t = i / n_spans
        px = x0 + dx * t
        py = y0 + dy * t
        pts.append((px, py))
        if i == 0 and not include_start:
            continue
        if i == n_spans and not include_end:
            continue
        h_post = rng.uniform(0.76, 0.86)
        pb.add_frustum(
            (px, py, h_post * 0.5), 0.060, 0.052, h_post, 6,
            "Mat_Arch_Timber", LOG_BARK,
            rot_deg=(rng.uniform(-2.5, 2.5), rng.uniform(-2.5, 2.5), rng.uniform(0.0, 60.0)),
        )
        pb.add_frustum((px, py, h_post + 0.005), 0.046, 0.046, 0.010, 6, "Mat_Arch_Timber", LOG_CUT_END)
        pb.add_frustum((px, py, 0.54), 0.066, 0.066, 0.045, 6, "Mat_Prop_Rope", RAWHIDE_CORD)

    for i in range(n_spans):
        ax, ay = pts[i]
        bx, by = pts[i + 1]
        pb.add_beam_between(
            (ax, ay, 0.28 + rng.uniform(-0.02, 0.02)),
            (bx, by, 0.28 + rng.uniform(-0.02, 0.02)),
            0.064, 0.060, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0,
        )
        pb.add_beam_between(
            (ax, ay, 0.56 + rng.uniform(-0.02, 0.02)),
            (bx, by, 0.56 + rng.uniform(-0.02, 0.02)),
            0.064, 0.060, "Mat_Arch_Timber", FENCE_RAIL_LOW, bevel=0.0,
        )


def _add_fence_post(
    pb: PartBuilder,
    px: float,
    py: float,
    *,
    height: float = 0.84,
    stone_base: bool = False,
    stone_pier: bool = False,
    pier_h: float = 0.52,
    cap_finial: bool = False,
) -> None:
    """Crisp perimeter fence post or dressed limestone pier."""
    if stone_pier:
        pb.add_box((px, py, pier_h * 0.5), (0.24, 0.24, pier_h), "Mat_Arch_Stone", LIMESTONE_COURSES[0], bevel=0.010)
        pb.add_box((px, py, pier_h + 0.03), (0.28, 0.28, 0.06), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.008)
        if cap_finial:
            pb.add_frustum((px, py, pier_h + 0.10), 0.11, 0.025, 0.09, 4, "Mat_Arch_Stone", STONE_LIGHT, phase_rad=math.pi / 4.0)
        else:
            pb.add_box((px, py, pier_h + 0.18), (0.11, 0.11, 0.28), "Mat_Arch_Timber", DARK_OAK)
        return
    if stone_base:
        pb.add_frustum((px, py, 0.055), 0.13, 0.10, 0.11, 5, "Mat_Arch_Plinth", FENCE_POST_STONE)
    pb.add_frustum((px, py, height * 0.5), 0.066, 0.058, height, 4, "Mat_Arch_Timber", FENCE_POST_OAK, phase_rad=math.pi / 4.0)
    if not stone_base:
        pb.add_frustum((px, py, height * 0.66), 0.076, 0.076, 0.05, 4, "Mat_Prop_Rope", FENCE_ROPE, phase_rad=math.pi / 4.0)


def _add_fence_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    n_spans: int = 3,
    include_start: bool = True,
    include_end: bool = True,
    stone_base: bool = False,
    pickets: bool = True,
    dwarf_wall_h: float = 0.0,
    stone_piers: bool = False,
    all_stone_piers: bool = False,
    pier_h: float = 0.52,
    cap_finials: bool = False,
    rail_hex: str | None = None,
) -> None:
    """Perimeter fence / estate dwarf wall run tuned for clean silhouette."""
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    span_len = math.hypot(dx, dy)
    if span_len < 0.08:
        return
    ang = math.degrees(math.atan2(dy, dx))
    mx, my = (x0 + x1) * 0.5, (y0 + y1) * 0.5

    if dwarf_wall_h > 0.0:
        pb.add_box(
            (mx, my, dwarf_wall_h * 0.5),
            (span_len, 0.15, dwarf_wall_h),
            "Mat_Arch_Stone",
            LIMESTONE_COURSES[1],
            rot_deg=(0.0, 0.0, ang),
        )
        pb.add_box(
            (mx, my, dwarf_wall_h + 0.028),
            (span_len + 0.02, 0.19, 0.056),
            "Mat_Arch_Stone",
            STONE_LIGHT,
            rot_deg=(0.0, 0.0, ang),
            bevel=0.008,
        )

    for i in range(n_spans + 1):
        if i == 0 and not include_start:
            continue
        if i == n_spans and not include_end:
            continue
        t = i / n_spans
        is_end = i == 0 or i == n_spans
        use_pier = all_stone_piers or (stone_piers and is_end)
        _add_fence_post(
            pb,
            x0 + dx * t,
            y0 + dy * t,
            stone_base=stone_base,
            stone_pier=use_pier,
            pier_h=pier_h,
            cap_finial=cap_finials,
        )

    if dwarf_wall_h > 0.0:
        rail_zs = ((max(FENCE_RAIL_HIGH_Z, dwarf_wall_h + 0.14), rail_hex or FENCE_RAIL_HIGH_HEX, FENCE_RAIL_THICK_HIGH, FENCE_RAIL_HIGH_H),)
    else:
        rail_zs = (
            (FENCE_RAIL_LOW_Z, rail_hex or FENCE_RAIL_LOW_HEX, FENCE_RAIL_THICK_LOW, FENCE_RAIL_LOW_H),
            (FENCE_RAIL_HIGH_Z, rail_hex or FENCE_RAIL_HIGH_HEX, FENCE_RAIL_THICK_HIGH, FENCE_RAIL_HIGH_H),
        )
    for rz, rcol, rth, rh in rail_zs:
        pb.add_box((mx, my, rz), (span_len, rth, rh), "Mat_Arch_Timber", rcol, rot_deg=(0.0, 0.0, ang), bevel=0.009)

    if pickets:
        for i in range(n_spans):
            t0 = i / n_spans
            t1 = (i + 1) / n_spans
            ax, ay = x0 + dx * t0, y0 + dy * t0
            bx, by = x0 + dx * t1, y0 + dy * t1
            kx, ky = (ax + bx) * 0.5, (ay + by) * 0.5
            z_bot = max(0.08, dwarf_wall_h)
            pb.add_box((kx, ky, (z_bot + 0.70) * 0.5), (0.048, 0.048, 0.70 - z_bot), "Mat_Arch_Timber", FENCE_POST_OAK)


# ---------------------------------------------------------------------------
# Arching Green-to-Gold Wheat Plumes + Chunky Hay Bale & Wool Bale Pyramids
# ---------------------------------------------------------------------------


def _add_lush_wheat_brush_masked(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    *,
    is_cleared_fn: Callable[[float, float], bool],
    stalk_avoid_fn: Callable[[float, float], bool] | None = None,
    cols: int = 15,
    rows: int = 13,
    height_range: tuple[float, float] = (0.46, 0.62),
    height_scale_fn: Callable[[float, float], float] | None = None,
    jitter_xy: tuple[float, float] = (0.024, 0.014),
    ear_r_scale: float = 1.0,
    sides: int = 6,
    stem_palette: Sequence[str] = WHEAT_STEM_GREEN,
    ear_mid_palette: Sequence[str] = WHEAT_EAR_MID,
    ear_tip_palette: Sequence[str] = WHEAT_TIP_SUNLIT,
    irrigated_soil: bool = False,
    pioneer_wildness: float = 0.0,
) -> None:
    """
    Phase 3C-inspired graceful arching green-stem-to-golden-ear wheat stalks in lush plowed rows:
    - Contiguous dark-loam tilled furrow beds (`Mat_GroundNoOutline_Soil`) with sculpted raised
      plowed ridges so crisp dark soil lines peek cleanly between crop rows
    - Dense rows of curved 4-point `add_segmented_limb` wheat stalks rising from a vibrant green
      lower stem (`#6FA33C`..`#7FB246`) into a plump, sunlit golden tapered wheat ear swaying in
      a cohesive soft `+X / -Y` breeze
    - Base & tip clearance clamping ensures zero stalks clip into clearings, wells, scarecrows,
      fences, walls, or the South-Corner Hay Bale bay
    """
    rng = pb.rng
    # v0.6.0 Mesh Diet: crisp 13x11 rows w/ plump 4-sided 3-point arching wheat stalks (~58% fewer tris, fuller golden grain!)
    cols = min(cols, 13)
    rows = min(rows, 11)
    eff_sides = min(sides, 4)
    eff_ear_scale = ear_r_scale * 1.15
    w = x1 - x0
    d = y1 - y0
    cell_x = w / max(1, cols)
    cell_y = d / max(1, rows)
    jx_amp, jy_amp = jitter_xy

    def _point_blocked(px: float, py: float) -> bool:
        if px < x0 - 0.015 or px > x1 + 0.015 or py < y0 - 0.015 or py > y1 + 0.015:
            return True
        if is_cleared_fn(px, py):
            return True
        if stalk_avoid_fn is not None and stalk_avoid_fn(px, py):
            return True
        return False

    ridge_faces = (
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    )

    for iy in range(rows):
        cy = y0 + (iy + 0.5) * cell_y
        if irrigated_soil:
            soil_col = SOIL_IRRIGATED_A if (iy % 2 == 0) else SOIL_IRRIGATED_B
            ridge_col = SOIL_IRRIGATED_RIDGE_A if (iy % 2 == 0) else SOIL_IRRIGATED_RIDGE_B
        else:
            soil_col = SOIL_TILLED_A if (iy % 2 == 0) else SOIL_TILLED_B
            ridge_col = SOIL_FURROW_RIDGE_A if (iy % 2 == 0) else SOIL_FURROW_RIDGE_B

        # Collect active cells along this row & emit contiguous merged soil beds + sculpted furrow ridges
        active_cols: list[int] = []
        for ix in range(cols):
            cx = x0 + (ix + 0.5) * cell_x
            if not is_cleared_fn(cx, cy):
                active_cols.append(ix)

        if not active_cols:
            continue

        run_start = active_cols[0]
        run_prev = active_cols[0]
        runs: list[tuple[int, int]] = []
        for ix in active_cols[1:]:
            if ix == run_prev + 1:
                run_prev = ix
            else:
                runs.append((run_start, run_prev))
                run_start = ix
                run_prev = ix
        runs.append((run_start, run_prev))

        for ix_a, ix_b in runs:
            rx0 = x0 + ix_a * cell_x - cell_x * 0.03
            rx1 = x0 + (ix_b + 1) * cell_x + cell_x * 0.03
            pb.add_box(
                ((rx0 + rx1) * 0.5, cy, 0.020),
                (rx1 - rx0, cell_y * 1.06, 0.040),
                "Mat_GroundNoOutline_Soil",
                soil_col,
                bevel=0.006,
            )
            # Subtle raised plowed soil furrow ridge running down the crop row centerline
            fx0 = rx0 + 0.015
            fx1 = rx1 - 0.015
            if fx1 - fx0 > 0.07:
                bw = cell_y * 0.36
                tw = cell_y * 0.15
                z_b, z_t = 0.034, 0.070
                taper_x = min(0.028, (fx1 - fx0) * 0.15)
                f_verts = (
                    (fx0, cy - bw, z_b),
                    (fx1, cy - bw, z_b),
                    (fx1, cy + bw, z_b),
                    (fx0, cy + bw, z_b),
                    (fx0 + taper_x, cy - tw, z_t),
                    (fx1 - taper_x, cy - tw, z_t),
                    (fx1 - taper_x, cy + tw, z_t),
                    (fx0 + taper_x, cy + tw, z_t),
                )
                pb.add_solid(f_verts, ridge_faces, "Mat_GroundNoOutline_Soil", ridge_col, jitter=0.008)

        h_lo, h_hi = height_range
        for ix in active_cols:
            cx = x0 + (ix + 0.5) * cell_x
            sx = cx + rng.uniform(-jx_amp, jx_amp)
            sy = cy + rng.uniform(-jy_amp, jy_amp)
            if _point_blocked(sx, sy):
                continue

            # Cohesive soft breeze toward +X / -Y with gentle spatial wind ripple & jitter
            wave = math.sin(sx * 1.55 + sy * 1.15)
            lx = 0.145 + 0.036 * wave + rng.uniform(-0.026, 0.026)
            ly = -0.028 - 0.016 * wave + rng.uniform(-0.022, 0.022)
            if pioneer_wildness > 0.0:
                lx += rng.uniform(-0.055, 0.035) * pioneer_wildness
                ly += rng.uniform(-0.036, 0.036) * pioneer_wildness

            # Gracefully pull back lean near fences, clearings, wells, or props so zero tips clip
            lean_scale = 0.0
            for cand in (1.0, 0.72, 0.45, 0.22, 0.0):
                tx = sx + lx * 1.24 * cand
                ty = sy + ly * 1.24 * cand
                mx = sx + lx * 0.72 * cand
                my = sy + ly * 0.72 * cand
                if not _point_blocked(tx, ty) and not _point_blocked(mx, my):
                    lean_scale = cand
                    break
            lx *= lean_scale
            ly *= lean_scale

            h_sc = height_scale_fn(sx, sy) if height_scale_fn is not None else 1.0
            h_stalk = rng.uniform(h_lo, h_hi) * (1.0 + 0.045 * wave) * h_sc
            z0 = 0.048
            # Slender green lower stem rising smoothly into a plump, softly-bowing golden wheat ear (3-point low-tri curve!)
            pts = (
                (sx, sy, z0),
                (sx + lx * 0.48, sy + ly * 0.48, z0 + h_stalk * 0.62),
                (sx + lx * 1.20, sy + ly * 1.20, z0 + h_stalk * 0.98),
            )
            radii = (
                0.025 * eff_ear_scale,
                0.052 * eff_ear_scale,
                0.015 * eff_ear_scale,
            )
            stem_col = stem_palette[(ix * 3 + iy * 5) % len(stem_palette)]
            tip_col = ear_tip_palette[(ix + iy * 2) % len(ear_tip_palette)]
            pb.add_segmented_limb(
                pts,
                radii,
                sides=eff_sides,
                mat_name="Mat_Foliage_Wheat",
                ring_colors=(stem_col, tip_col),
                cap_ends=True,
                jitter=0.012,
            )


def _add_hay_bale_bay_and_stocks(
    pb: PartBuilder,
    *,
    tier: int,
    col_x: float = 1.06,
    col_y: float = -1.06,
    seed: int = 810,
) -> list[PartBuilder]:
    """
    South-Corner Harvest Collection Bay (`+X, -Y`) + 4 isolated additive `Stock_Primary_1..4`
    builders holding Pass 4A's chunky golden Hay Bale Pyramid via `canonical_goods.add_yard_hay_bale`:
      - Stage 1 (`Stock_Primary_1`): 2 base golden hay bales
      - Stage 2 (`Stock_Primary_2`): 3 more base bales (completing 5-bale base layer!)
      - Stage 3 (`Stock_Primary_3`): 3 second-tier crossed bales (`z0 + 0.215`)
      - Stage 4 (`Stock_Primary_4`): 2 crowning top bales (`z0 + 0.430`, +1 overflowing apex at T5!)
    """
    if tier <= 3:
        # Tamped earth pad + rustic timber sleeper skids (Pass 4A harvest bay!)
        pb.add_smooth_ellipsoid(
            (col_x, col_y, 0.012), (0.70, 0.70, 0.024),
            "Mat_GroundNoOutline_Soil", SOIL_YARD, u_segs=10, v_segs=4, wobble=0.05,
        )
        skid_col = LOG_BARK if tier == 1 else FENCE_POST_OAK
        for dy_s in (-0.32, 0.0, 0.32):
            pb.add_frustum((col_x, col_y + dy_s, 0.042), 0.046, 0.044, 1.04, 7, "Mat_Arch_Timber", skid_col, rot_deg=(0.0, 90.0, 0.0))
        if tier >= 2:
            pb.add_frustum((col_x + 0.04, col_y + 0.62, 0.060), 0.060, 0.056, 1.18, 7, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 90.0, 0.0))
        if tier >= 3:
            pb.add_frustum((col_x - 0.62, col_y - 0.04, 0.060), 0.060, 0.056, 1.18, 7, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0))
        for sx, sy in ((col_x + 0.54, col_y - 0.52), (col_x - 0.50, col_y - 0.50), (col_x + 0.54, col_y + 0.48)):
            pb.add_smooth_ellipsoid(
                (sx, sy, 0.048), (0.105, 0.092, 0.054), "Mat_Arch_Stone",
                RIVERSTONE_COURSES[0 if sx * sy > 0 else 2], u_segs=6, v_segs=4, wobble=0.10, flatten_bottom=0.50,
            )
        for wx, wy, wyaw in ((col_x - 0.16, col_y + 0.12, 18.0), (col_x + 0.16, col_y - 0.08, -28.0)):
            pb.add_box((wx, wy, 0.072), (0.32, 0.036, 0.016), "Mat_Prop_Wheat", WHEAT_GOLD[1], rot_deg=(0.0, 0.0, wyaw))
        z0 = 0.074
    elif tier == 4:
        # T4 Cobblestone harvest bay apron + low stone curbs + heavy oak sleepers
        pb.add_box((col_x, col_y, 0.020), (1.26, 1.26, 0.040), "Mat_GroundNoOutline_Sandstone", PAVER_WARM[1], bevel=0.010)
        for idx, (ox, oy, rx, ry) in enumerate((
            (-0.34, 0.34, 0.24, 0.20), (0.28, 0.32, 0.25, 0.20),
            (-0.32, -0.26, 0.24, 0.21), (0.30, -0.30, 0.24, 0.20),
        )):
            pb.add_box((col_x + ox, col_y + oy, 0.036), (rx * 1.9, ry * 1.9, 0.022), "Mat_GroundNoOutline_Sandstone", PAVER_WARM[idx % len(PAVER_WARM)])
        # Dressed stone inner borders separating bay from wheat beds
        pb.add_box((col_x + 0.02, col_y + 0.65, 0.070), (1.30, 0.11, 0.14), "Mat_Arch_Stone", LIMESTONE_COURSES[0], bevel=0.010)
        pb.add_box((col_x - 0.65, col_y - 0.02, 0.070), (0.11, 1.30, 0.14), "Mat_Arch_Stone", LIMESTONE_COURSES[1], bevel=0.010)
        for dy_s in (-0.30, 0.0, 0.30):
            pb.add_box((col_x, col_y + dy_s, 0.062), (1.02, 0.085, 0.046), "Mat_Arch_Timber", DARK_OAK)
        z0 = 0.082
    else:
        # T5 Grand fitted sandstone paver harvest apron + chamfered limestone coping curbs + oak skids
        pb.add_box((col_x, col_y, 0.022), (1.30, 1.30, 0.044), "Mat_GroundNoOutline_Sandstone", PAVER_WARM[0], bevel=0.012)
        for gx in (-0.40, 0.0, 0.40):
            for gy in (-0.40, 0.0, 0.40):
                p_idx = (round(gx * 5) + round(gy * 5)) % len(PAVER_WARM)
                pb.add_box((col_x + gx, col_y + gy, 0.042), (0.36, 0.36, 0.020), "Mat_GroundNoOutline_Sandstone", PAVER_WARM[p_idx])
        pb.add_box((col_x + 0.02, col_y + 0.66, 0.080), (1.34, 0.13, 0.16), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.012)
        pb.add_box((col_x - 0.66, col_y - 0.02, 0.080), (0.13, 1.34, 0.16), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.012)
        for dy_s in (-0.30, 0.0, 0.30):
            pb.add_box((col_x, col_y + dy_s, 0.072), (1.04, 0.090, 0.048), "Mat_Arch_Timber", WARM_TIMBER)
        z0 = 0.092

    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=seed)

    # Stage 1 (2 base bales — natural diagonal pair)
    add_yard_hay_bale(stocks[0], col_x - 0.24, col_y + 0.23, z0, yaw_deg=2.0, color_idx=1)
    add_yard_hay_bale(stocks[0], col_x + 0.24, col_y - 0.06, z0, yaw_deg=-2.0, color_idx=0)

    # Stage 2 (3 more base bales -> complete 5-bale base layer!)
    add_yard_hay_bale(stocks[1], col_x + 0.24, col_y + 0.23, z0, yaw_deg=-3.0, color_idx=0)
    add_yard_hay_bale(stocks[1], col_x - 0.24, col_y - 0.06, z0, yaw_deg=4.0, color_idx=2)
    add_yard_hay_bale(stocks[1], col_x + 0.02, col_y - 0.34, z0, yaw_deg=5.0, color_idx=1)

    # Stage 3 (3 second-tier crossed golden hay bales at z0 + 0.215)
    add_yard_hay_bale(stocks[2], col_x - 0.25, col_y + 0.07, z0 + 0.215, yaw_deg=88.0, color_idx=0)
    add_yard_hay_bale(stocks[2], col_x + 0.02, col_y + 0.05, z0 + 0.215, yaw_deg=92.0, color_idx=2)
    add_yard_hay_bale(stocks[2], col_x + 0.28, col_y - 0.04, z0 + 0.215, yaw_deg=84.0, color_idx=1)

    # Stage 4 (2 crowning top bales at z0 + 0.430 -> 10-bale pyramid; +1 overflowing apex bale at T5!)
    add_yard_hay_bale(stocks[3], col_x - 0.04, col_y + 0.14, z0 + 0.430, yaw_deg=-5.0, color_idx=2)
    add_yard_hay_bale(stocks[3], col_x + 0.04, col_y - 0.13, z0 + 0.430, yaw_deg=8.0, color_idx=0)
    if tier >= 5:
        add_yard_hay_bale(stocks[3], col_x + 0.01, col_y + 0.01, z0 + 0.640, yaw_deg=76.0, color_idx=3)

    return stocks


# ---------------------------------------------------------------------------
# Farm Props: Scarecrows, Working Hollow Tools, Compact Wells & Estate Gateway
# ---------------------------------------------------------------------------


def _add_scarecrow(
    pb: PartBuilder,
    x: float,
    y: float,
    *,
    tunic_hex: str = DARK_LEATHER_MID,
    belt_hex: str = RAWHIDE_CORD,
    hat_band_hex: str | None = None,
    guild_ribbons: bool = False,
) -> None:
    """Pass 4A crooked-stick scarecrow evolving from rustic frontier leather -> estate blue -> guild ornate."""
    pb.add_beam_between((x, y, 0.0), (x + 0.03, y - 0.02, 1.30), 0.038, 0.030, "Mat_Arch_Timber", LOG_BARK, bevel=0.0)
    pb.add_beam_between((x - 0.38, y - 0.06, 0.96), (x + 0.40, y + 0.04, 1.00), 0.028, 0.026, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0)
    # Tunic torso & belt
    pb.add_frustum((x + 0.01, y - 0.01, 0.82), 0.165, 0.115, 0.44, 7, "Mat_Arch_Awning", tunic_hex)
    pb.add_frustum((x + 0.01, y - 0.01, 0.76), 0.150, 0.150, 0.036, 7, "Mat_Prop_Rope", belt_hex)
    # Burlap head & tilted wide-brim golden straw hat
    pb.add_smooth_ellipsoid((x + 0.02, y - 0.02, 1.16), (0.12, 0.115, 0.13), "Mat_Prop_Sack", CANVAS_WEAVE, u_segs=7, v_segs=5, wobble=0.05)
    pb.add_frustum((x + 0.02, y - 0.02, 1.28), 0.25, 0.155, 0.046, 8, "Mat_Prop_Wheat", WHEAT_GOLD[1], rot_deg=(8.0, -6.0, 0.0))
    pb.add_frustum((x + 0.02, y - 0.02, 1.39), 0.145, 0.025, 0.21, 8, "Mat_Prop_Wheat", WHEAT_GOLD[0], rot_deg=(8.0, -6.0, 0.0))
    if hat_band_hex:
        pb.add_frustum((x + 0.02, y - 0.02, 1.315), 0.145, 0.135, 0.032, 8, "Mat_Arch_Awning", hat_band_hex, rot_deg=(8.0, -6.0, 0.0))
    if guild_ribbons:
        # Fluttering cobalt & gold guild ribbons from crossbar ends + gold harvest emblem
        pb.add_box((x - 0.34, y - 0.06, 0.82), (0.048, 0.026, 0.28), "Mat_Arch_Awning", COBALT_BANNER, rot_deg=(8.0, 12.0, 0.0))
        pb.add_box((x - 0.31, y - 0.06, 0.84), (0.034, 0.024, 0.22), "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(10.0, 18.0, 0.0))
        pb.add_box((x + 0.36, y + 0.03, 0.85), (0.048, 0.026, 0.28), "Mat_Arch_Awning", COBALT_BANNER, rot_deg=(-8.0, -14.0, 0.0))
        pb.add_box((x + 0.33, y + 0.03, 0.87), (0.034, 0.024, 0.22), "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(-10.0, -20.0, 0.0))
        pb.add_box((x + 0.01, y - 0.15, 0.88), (0.09, 0.022, 0.09), "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(0.0, 45.0, 0.0))


def _add_center_farm_tools(
    pb: PartBuilder,
    work_x: float,
    work_y: float,
    *,
    include_bucket: bool = True,
    stump_hex: str = LOG_BARK,
) -> None:
    """Central trodden earth hollow + warm stepping stones + resting stump + leaning hand-hoe + optional bucket."""
    pb.add_smooth_ellipsoid(
        (work_x, work_y, 0.012), (0.52, 0.48, 0.024),
        "Mat_GroundNoOutline_Soil", SOIL_PATCH, u_segs=10, v_segs=4, wobble=0.05,
    )
    pb.add_stepping_stones(
        [
            (work_x + 0.08, work_y - 0.10, 0.23, 0.16),
            (0.18, -0.22, 0.21, 0.15),
            (0.46, -0.50, 0.21, 0.15),
        ],
        palette=PAVER_WARM,
    )
    # Resting log stump + leaning iron hand-hoe
    st_x, st_y = work_x - 0.26, work_y + 0.24
    pb.add_frustum((st_x, st_y, 0.13), 0.125, 0.115, 0.26, 8, "Mat_Prop_Log", stump_hex)
    pb.add_frustum((st_x, st_y, 0.262), 0.110, 0.110, 0.010, 8, "Mat_Prop_LogEnd", LOG_CUT_END)
    pb.add_beam_between((st_x - 0.08, st_y - 0.10, 0.02), (st_x + 0.14, st_y + 0.08, 0.88), 0.024, 0.022, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)
    pb.add_box((st_x - 0.08, st_y - 0.10, 0.06), (0.14, 0.032, 0.09), "Mat_Prop_Iron", "#5E6870", rot_deg=(0.0, 20.0, -25.0))
    if include_bucket:
        pb.add_frustum((work_x - 0.34, work_y - 0.08, 0.115), 0.092, 0.110, 0.23, 8, "Mat_Prop_Barrel", HONEY_TIMBER)
        pb.add_frustum((work_x - 0.34, work_y - 0.08, 0.218), 0.092, 0.092, 0.012, 8, "Mat_Prop_Water", WATER_BLUE)
        pb.add_frustum((work_x - 0.34, work_y - 0.08, 0.085), 0.102, 0.102, 0.020, 8, "Mat_Prop_Iron", IRON_DARK)


def _add_water_barrel(pb: PartBuilder, x: float, y: float, z0: float = 0.0, scale: float = 1.0) -> None:
    r = 0.145 * scale
    h = 0.34 * scale
    pb.add_frustum((x, y, z0 + h * 0.5), r * 0.92, r * 1.04, h, 8, "Mat_Prop_Barrel", HONEY_TIMBER)
    pb.add_frustum((x, y, z0 + h - 0.02), r * 0.90, r * 0.90, 0.014, 8, "Mat_Prop_Water", WATER_BLUE)
    for hz in (z0 + h * 0.28, z0 + h * 0.74):
        pb.add_frustum((x, y, hz), r * 1.06, r * 1.06, 0.024 * scale, 8, "Mat_Prop_Iron", IRON_DARK)


def _add_compact_pump_well(pb: PartBuilder, wx: float, wy: float) -> None:
    """T4 tiny-footprint north-corner stone-ringed watering trough & hand-pump well (NO roof/hut!)."""
    # Compact riverstone well curb ring
    pb.add_frustum((wx, wy, 0.15), 0.30, 0.28, 0.30, 8, "Mat_Arch_Stone", RIVERSTONE_COURSES[0])
    pb.add_frustum((wx, wy, 0.31), 0.31, 0.31, 0.045, 8, "Mat_Arch_Stone", STONE_LIGHT)
    pb.add_frustum((wx, wy, 0.29), 0.22, 0.22, 0.020, 8, "Mat_Prop_Water", WATER_BLUE)
    # Timber & wrought-iron hand pump column + lever handle + spout
    px, py = wx - 0.12, wy + 0.12
    pb.add_box((px, py, 0.44), (0.11, 0.11, 0.62), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((px, py, 0.77), (0.14, 0.14, 0.05), "Mat_Prop_Iron", IRON_DARK)
    pb.add_beam_between((px, py, 0.62), (px + 0.22, py - 0.20, 0.54), 0.038, 0.038, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    pb.add_beam_between((px - 0.04, py + 0.04, 0.64), (px - 0.26, py + 0.18, 0.80), 0.028, 0.028, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    # Compact wooden watering trough tucked cleanly beside curb
    tx, ty = wx + 0.34, wy - 0.10
    pb.add_box((tx, ty, 0.075), (0.24, 0.46, 0.15), "Mat_Arch_Timber", HONEY_TIMBER)
    for ox in (-0.095, 0.095):
        pb.add_box((tx + ox, ty, 0.18), (0.04, 0.46, 0.08), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((tx, ty, 0.185), (0.15, 0.38, 0.03), "Mat_Prop_Water", WATER_BLUE)


def _add_carved_stone_farm_well(pb: PartBuilder, wx: float, wy: float) -> None:
    """T5 neat carved limestone farm well with open timber windlass & brass trim (NO hut/roof!)."""
    pb.add_frustum((wx, wy, 0.04), 0.38, 0.36, 0.08, 8, "Mat_Arch_Stone", STONE_DARK)
    pb.add_frustum((wx, wy, 0.22), 0.33, 0.31, 0.34, 8, "Mat_Arch_Stone", LIMESTONE_COURSES[0])
    pb.add_frustum((wx, wy, 0.405), 0.36, 0.35, 0.055, 8, "Mat_Arch_Stone", STONE_LIGHT)
    pb.add_frustum((wx, wy, 0.39), 0.24, 0.24, 0.022, 8, "Mat_Prop_Water", WATER_BLUE)
    # Twin slender oak hoist posts + wooden windlass roller + hanging bucket + brass iron arch
    for dx in (-0.28, 0.28):
        pb.add_box((wx + dx, wy, 0.72), (0.068, 0.068, 0.62), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((wx + dx, wy, 1.04), (0.085, 0.085, 0.045), "Mat_Prop_Gold", GOLD_BRASS)
    pb.add_frustum((wx, wy, 0.78), 0.045, 0.045, 0.56, 7, "Mat_Arch_Timber", HONEY_TIMBER, rot_deg=(0.0, 90.0, 0.0))
    pb.add_beam_between((wx + 0.32, wy, 0.78), (wx + 0.42, wy - 0.12, 0.72), 0.024, 0.024, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    pb.add_beam_between((wx, wy, 0.78), (wx, wy, 0.56), 0.018, 0.018, "Mat_Prop_Rope", FENCE_ROPE, bevel=0.0)
    pb.add_frustum((wx, wy, 0.50), 0.072, 0.084, 0.13, 7, "Mat_Prop_Barrel", HONEY_TIMBER)
    # Delicate open wrought-iron & brass top crossbar arch
    pb.add_beam_between((wx - 0.28, wy, 1.04), (wx, wy, 1.18), 0.036, 0.036, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    pb.add_beam_between((wx + 0.28, wy, 1.04), (wx, wy, 1.18), 0.036, 0.036, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    pb.add_smooth_ellipsoid((wx, wy, 1.21), (0.045, 0.045, 0.045), "Mat_Prop_Gold", GOLD_BRASS, u_segs=6, v_segs=4, wobble=0.0)


def _add_estate_harvest_gateway(
    pb: PartBuilder,
    x0: float = 0.56,
    x1: float = 1.74,
    y_line: float = -0.34,
) -> None:
    """
    T5 open timber-and-stone arched harvest gateway flanking the North side of the South-Corner bay
    (connects cleanly to the East limestone wall pier at `(1.74, -0.34)` and frames the overflowing
    Hay Bale Pyramid from behind with ZERO occlusion of the bales!).
    """
    xm = (x0 + x1) * 0.5
    pier_z = 0.84
    arch_top_z = 1.48

    # Twin dressed limestone gateway piers with caps + sturdy oak arch columns
    for px in (x0, x1):
        pb.add_box((px, y_line, pier_z * 0.5), (0.26, 0.26, pier_z), "Mat_Arch_Stone", LIMESTONE_COURSES[0], bevel=0.012)
        pb.add_box((px, y_line, 0.08), (0.30, 0.30, 0.16), "Mat_Arch_Stone", STONE_DARK, bevel=0.010)
        pb.add_box((px, y_line, pier_z + 0.035), (0.31, 0.31, 0.07), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.010)
        pb.add_box((px, y_line, pier_z + 0.24), (0.14, 0.14, 0.42), "Mat_Arch_Timber", DARK_OAK)

    # Graceful segmented arched oak timber lintel + curved knee braces
    pb.add_beam_between((x0, y_line, pier_z + 0.42), (xm, y_line, arch_top_z), 0.10, 0.11, "Mat_Arch_Timber", DARK_OAK, bevel=0.008)
    pb.add_beam_between((x1, y_line, pier_z + 0.42), (xm, y_line, arch_top_z), 0.10, 0.11, "Mat_Arch_Timber", DARK_OAK, bevel=0.008)
    pb.add_beam_between((x0 + 0.04, y_line, pier_z + 0.14), (x0 + 0.34, y_line, pier_z + 0.44), 0.065, 0.065, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0)
    pb.add_beam_between((x1 - 0.04, y_line, pier_z + 0.14), (x1 - 0.34, y_line, pier_z + 0.44), 0.065, 0.065, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0)
    # Crisp copper-slate rain coping along arch gable + central carved stone keystone & gilded wheat crest
    pb.add_beam_between((x0 - 0.08, y_line, pier_z + 0.46), (xm, y_line, arch_top_z + 0.06), 0.18, 0.055, "Mat_Arch_Roof", COPPER_SLATE_ROOF[0], bevel=0.006)
    pb.add_beam_between((x1 + 0.08, y_line, pier_z + 0.46), (xm, y_line, arch_top_z + 0.06), 0.18, 0.055, "Mat_Arch_Roof", COPPER_SLATE_ROOF[1], bevel=0.006)
    pb.add_box((xm, y_line, arch_top_z - 0.04), (0.17, 0.16, 0.20), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.010)
    pb.add_box((xm, y_line - 0.085, arch_top_z - 0.04), (0.11, 0.025, 0.11), "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(0.0, 45.0, 0.0))
    pb.add_frustum((xm, y_line, arch_top_z + 0.16), 0.024, 0.012, 0.18, 6, "Mat_Prop_Gold", GOLD_BRASS)


# ---------------------------------------------------------------------------
# Sheep Pasture Architectural Helpers
# ---------------------------------------------------------------------------


def _add_plank_door_simple(
    pb: PartBuilder,
    center: tuple[float, float, float],
    width: float,
    height: float,
    *,
    facing: str = "-Y",
    double_door: bool = False,
    frame_hex: str = DARK_OAK,
    plank_hex: str = CEDAR_DOOR,
) -> None:
    cx, cy, z0 = center
    sign = -1.0 if facing in ("-Y", "-X") else 1.0
    if facing in ("-Y", "+Y"):
        pb.add_box((cx - width * 0.5, cy + sign * 0.02, z0 + height * 0.5), (0.07, 0.08, height), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx + width * 0.5, cy + sign * 0.02, z0 + height * 0.5), (0.07, 0.08, height), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx, cy + sign * 0.025, z0 + height + 0.03), (width + 0.12, 0.09, 0.075), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx, cy + sign * 0.008, z0 + height * 0.5), (width - 0.04, 0.04, height - 0.02), "Mat_Arch_Timber", plank_hex)
        if double_door:
            pb.add_box((cx, cy + sign * 0.026, z0 + height * 0.5), (0.032, 0.03, height - 0.02), "Mat_Arch_Timber", frame_hex)
    else:
        pb.add_box((cx + sign * 0.02, cy - width * 0.5, z0 + height * 0.5), (0.08, 0.07, height), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx + sign * 0.02, cy + width * 0.5, z0 + height * 0.5), (0.08, 0.07, height), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx + sign * 0.025, cy, z0 + height + 0.03), (0.09, width + 0.12, 0.075), "Mat_Arch_Timber", frame_hex)
        pb.add_box((cx + sign * 0.008, cy, z0 + height * 0.5), (0.04, width - 0.04, height - 0.02), "Mat_Arch_Timber", plank_hex)


def _add_shed_framing(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    timber_hex: str = WARM_TIMBER,
    x_posts: Sequence[float] = (),
    braces: bool = True,
) -> None:
    cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    w, d, h = x1 - x0, y1 - y0, z1 - z0
    t = 0.075
    for zp in (z0 + 0.035, z1 - 0.035):
        pb.add_box((cx, y0 - 0.015, zp), (w + 0.04, t, t), "Mat_Arch_Timber", timber_hex)
        pb.add_box((cx, y1 + 0.015, zp), (w + 0.04, t, t), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x0 - 0.015, cy, zp), (t, d + 0.04, t), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x1 + 0.015, cy, zp), (t, d + 0.04, t), "Mat_Arch_Timber", timber_hex)
    for px in (x0, x1):
        for py in (y0, y1):
            pb.add_box((px, py, z0 + h * 0.5), (t * 1.1, t * 1.1, h), "Mat_Arch_Timber", timber_hex)
    for xp in x_posts:
        pb.add_box((xp, y0 - 0.015, z0 + h * 0.5), (t * 0.85, t * 0.75, h), "Mat_Arch_Timber", timber_hex)
        pb.add_box((xp, y1 + 0.015, z0 + h * 0.5), (t * 0.85, t * 0.75, h), "Mat_Arch_Timber", timber_hex)
    if braces and h >= 0.65:
        br = min(0.32, h * 0.42)
        pb.add_beam_between((x0 + 0.03, y0 - 0.015, z1 - br), (x0 + br, y0 - 0.015, z1 - 0.03), 0.048, 0.048, "Mat_Arch_Timber", timber_hex, bevel=0.0)
        pb.add_beam_between((x1 - 0.03, y0 - 0.015, z1 - br), (x1 - br, y0 - 0.015, z1 - 0.03), 0.048, 0.048, "Mat_Arch_Timber", timber_hex, bevel=0.0)


def _add_thatch_sloped_canopy(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_front: float,
    z_back: float,
    *,
    thatch_palette: Sequence[str] = ("#CFA03C", "#DBA946", "#E6BA56", "#EFC766"),
    pole_hex: str = DARK_OAK,
) -> None:
    """Plush layered golden-straw open-sided lean-to thatch canopy sloping cleanly toward -Y."""
    cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    w, d = x1 - x0, y1 - y0
    tilt_x = math.degrees(math.atan2(z_back - z_front, max(0.2, d)))
    slope_len = math.hypot(d, z_back - z_front)
    mid_z = (z_front + z_back) * 0.5
    pb.add_box((cx, cy, mid_z - 0.03), (w - 0.04, slope_len, 0.05), "Mat_Arch_Timber", pole_hex, rot_deg=(tilt_x, 0.0, 0.0))
    for ti in range(4):
        frac = (ti + 0.5) / 4.0
        ty = y0 + d * frac
        tz = z_front + (z_back - z_front) * frac + 0.052 + ti * 0.016
        pb.add_box(
            (cx, ty, tz),
            (w + 0.08 - ti * 0.015, slope_len * 0.34, 0.115),
            "Mat_Arch_Roof",
            thatch_palette[ti % len(thatch_palette)],
            rot_deg=(tilt_x + 5.0, 0.0, 0.0),
            bevel=0.014,
        )
    # Bundled reed top ridge bolster + twine straps
    pb.add_frustum((cx, y1 - 0.04, z_back + 0.10), 0.072, 0.072, w + 0.08, 7, "Mat_Arch_Roof", "#DFB14F", rot_deg=(0.0, 90.0, 0.0))
    for tx in (x0 + 0.22, cx, x1 - 0.22):
        pb.add_frustum((tx, y1 - 0.04, z_back + 0.10), 0.078, 0.078, 0.036, 7, "Mat_Arch_Timber", pole_hex, rot_deg=(0.0, 90.0, 0.0))


def _add_chimney_simple(pb: PartBuilder, x: float, y: float, z0: float, z1: float, w: float = 0.34, palette: Sequence[str] = BRICK_COURSES) -> None:
    h = z1 - z0
    pb.add_box((x, y, z0 + h * 0.5), (w, w, h), "Mat_Arch_Brick", palette[0])
    pb.add_box((x, y, z1 + 0.03), (w * 1.18, w * 1.18, 0.07), "Mat_Arch_Stone", STONE_LIGHT)
    pb.add_frustum((x, y, z1 + 0.12), 0.085, 0.072, 0.12, 6, "Mat_Arch_Brick", palette[1])


def _finalize_building_outputs(
    out_dir: str,
    stem: str,
    body_name: str,
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    stock_pbs: Sequence[PartBuilder],
) -> AssetExportRecord:
    pb.to_object(body_name)
    em.to_object(f"{stem}_Emissive")
    finalize_stock_builders(stock_pbs, "Stock_Primary")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(4, 4))


# ===========================================================================
# 1. WHEAT FARM T1..T5 (`4x4`, Modular Model-Town Progression)
#    Approved Option U3 Thick Upright Patchwork Wheat Beds on Rich Tilled Soil
#    Bare Ground Under Hay Bales | Zero Water | Exact Canonical `wood_fence`
#    2 Small Plots (T1-T2) -> 3 Plots (T3) -> 1 Continuous Field (T4-T5)
# ===========================================================================

_SOIL_EDGE_VERGE = "#6B6B3F"
_SACK_BURLAP_A = "#D6BF91"
_SACK_BURLAP_B = "#C8AE7E"
_POPPY_RED = "#E04A3A"
_CORNFLOWER_BLUE = "#4A7FD4"


def _in_rect(x: float, y: float, rect: tuple[float, float, float, float], pad: float = 0.0) -> bool:
    x0, x1, y0, y1 = rect
    return (x0 - pad) <= x <= (x1 + pad) and (y0 - pad) <= y <= (y1 + pad)


def _is_farm_dirt_zone(x: float, y: float) -> bool:
    """Shared flush South-Corner Harvest Bay (+X, -Y) + walk lane + center farmer working hollow."""
    if x >= 0.28 and y <= -0.28:
        return True
    if math.hypot(x + 0.14, y - 0.10) < 0.56:
        return True
    t = ((x - (-0.08)) * 0.58 + (y - 0.04) * (-0.54)) / (0.58 * 0.58 + 0.54 * 0.54)
    tc = max(0.0, min(1.0, t))
    px = -0.08 + 0.58 * tc
    py = 0.04 - 0.54 * tc
    return math.hypot(x - px, y - py) < 0.30


def _add_upright_wheat_stalk(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    h: float,
    *,
    r_base: float = 0.026,
    r_mid: float = 0.052,
    r_top: float = 0.035,
    tilt_x: float = 0.0,
    tilt_y: float = 0.0,
    col_stem: str = "#79A73B",
    col_body: str = "#F2C33A",
    col_tip: str = "#FCE26E",
    yaw_rad: float = 0.0,
) -> None:
    """Straight upright 3-sided green-to-gold wheat stalk (15 tris) for crisp outer bed borders."""
    midx = pb._mat_idx("Mat_Foliage_Wheat")
    p0 = Vector((x, y, z0))
    p1 = Vector((x + tilt_x * 0.35, y + tilt_y * 0.35, z0 + h * 0.34))
    p2 = Vector((x + tilt_x * 0.80, y + tilt_y * 0.80, z0 + h * 0.82))
    p3 = Vector((x + tilt_x, y + tilt_y, z0 + h))

    r0, r1, r2 = [], [], []
    for k in range(3):
        ang = yaw_rad + k * (math.tau / 3.0)
        ca, sa = math.cos(ang), math.sin(ang)
        r0.append(pb.bm.verts.new(p0 + Vector((ca * r_base, sa * r_base, 0.0))))
        r1.append(pb.bm.verts.new(p1 + Vector((ca * r_mid, sa * r_mid, 0.0))))
        r2.append(pb.bm.verts.new(p2 + Vector((ca * r_top, sa * r_top, 0.0))))
    vt = pb.bm.verts.new(p3)

    for k in range(3):
        kn = (k + 1) % 3
        for verts_f, col_f, jit in (
            ((r0[k], r0[kn], r1[kn], r1[k]), col_stem, 0.008),
            ((r1[k], r1[kn], r2[kn], r2[k]), col_body, 0.009),
            ((r2[k], r2[kn], vt), col_tip, 0.009),
        ):
            try:
                f = pb.bm.faces.new(verts_f)
                f.material_index = midx
                f[pb.color_layer] = pb._color_id(col_f, jitter=jit)
                f.normal_update()
            except ValueError:
                pass


def _add_upright_grain_crown_tuft(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    h: float,
    *,
    r_mid: float = 0.058,
    tilt_x: float = 0.0,
    tilt_y: float = 0.0,
    col_body: str = "#F2C33A",
    col_tip: str = "#FCE26E",
    yaw_rad: float = 0.0,
) -> None:
    """Compact upright golden wheat-head tuft (9 tris) densely packing full standing wheat beds."""
    midx = pb._mat_idx("Mat_Foliage_Wheat")
    p0 = Vector((x, y, z0))
    p1 = Vector((x + tilt_x * 0.55, y + tilt_y * 0.55, z0 + h * 0.58))
    p2 = Vector((x + tilt_x, y + tilt_y, z0 + h))

    r0, r1 = [], []
    for k in range(3):
        ang = yaw_rad + k * (math.tau / 3.0)
        ca, sa = math.cos(ang), math.sin(ang)
        r0.append(pb.bm.verts.new(p0 + Vector((ca * r_mid * 0.72, sa * r_mid * 0.72, 0.0))))
        r1.append(pb.bm.verts.new(p1 + Vector((ca * r_mid, sa * r_mid, 0.0))))
    vt = pb.bm.verts.new(p2)

    for k in range(3):
        kn = (k + 1) % 3
        for verts_f, col_f in (
            ((r0[k], r0[kn], r1[kn], r1[k]), col_body),
            ((r1[k], r1[kn], vt), col_tip),
        ):
            try:
                f = pb.bm.faces.new(verts_f)
                f.material_index = midx
                f[pb.color_layer] = pb._color_id(col_f, jitter=0.010)
                f.normal_update()
            except ValueError:
                pass


def _add_farm_single_surface_ground(
    pb: PartBuilder,
    cell_kind_fn: Callable[[float, float], str],
    *,
    tier: int,
    half: float = 1.98,
    n_grid: int = 24,
    seed: int = 101,
) -> None:
    """
    Edge-to-edge single-surface manifold farm ground spanning ±1.98u (zero Z-fighting, zero cobble/planks):
      - `"soil"` -> Rich dark chocolate-loam tilled soil beneath wheat plots
      - `"dirt"` -> Exact road-matched `DIRT_PATH` for bare-ground hay bay, alleys, and clearings
    """
    midx_path = pb._mat_idx("Mat_GroundNoOutline_Path")
    midx_soil = pb._mat_idx("Mat_GroundNoOutline_Soil")

    inner = half - 0.10
    coords = [-half] + [-inner + (2.0 * inner) * (i / (n_grid - 2)) for i in range(n_grid - 1)] + [half]
    m = len(coords)

    cell_kinds = [
        [cell_kind_fn(0.5 * (coords[ix] + coords[ix + 1]), 0.5 * (coords[iy] + coords[iy + 1])) for ix in range(m - 1)]
        for iy in range(m - 1)
    ]

    def _touches(viy: int, vix: int, kind: str) -> bool:
        for dy in (-1, 0):
            for dx in (-1, 0):
                cy_i, cx_i = viy + dy, vix + dx
                if 0 <= cy_i < m - 1 and 0 <= cx_i < m - 1 and cell_kinds[cy_i][cx_i] == kind:
                    return True
        return False

    verts = []
    for iy, y in enumerate(coords):
        row_v = []
        for ix, x in enumerate(coords):
            is_road_flush = (iy == 0 or ix == m - 1) and _touches(iy, ix, "dirt")
            on_outer = (iy == 0 or iy == m - 1 or ix == 0 or ix == m - 1)
            if on_outer and not is_road_flush:
                z = 0.002
            elif _touches(iy, ix, "soil") and not _touches(iy, ix, "dirt"):
                z = 0.020 + 0.005 * (0.5 + 0.5 * math.sin(y * 18.0))
            else:
                z = 0.014 + 0.002 * math.sin(x * 2.1 + y * 1.9 + seed)
            row_v.append(pb.bm.verts.new(Vector((x, y, z))))
        verts.append(row_v)

    soil_a = SOIL_IRRIGATED_A if tier >= 4 else SOIL_TILLED_A
    soil_b = SOIL_IRRIGATED_B if tier >= 4 else SOIL_TILLED_B

    dirt_cells: list[tuple[float, float]] = []
    for iy in range(m - 1):
        for ix in range(m - 1):
            kind = cell_kinds[iy][ix]
            v00, v10, v11, v01 = verts[iy][ix], verts[iy][ix + 1], verts[iy + 1][ix + 1], verts[iy + 1][ix]
            mx = 0.25 * (v00.co.x + v10.co.x + v11.co.x + v01.co.x)
            my = 0.25 * (v00.co.y + v10.co.y + v11.co.y + v01.co.y)
            is_outer = (iy == 0 or iy == m - 2 or ix == 0 or ix == m - 2)
            is_road_edge = (iy == 0 or ix == m - 2) and kind == "dirt"

            if kind == "dirt":
                midx = midx_path
                n_val = 0.5 + 0.28 * math.sin(mx * 2.7 + my * 2.1 + seed) + 0.22 * math.cos(mx * 5.9 - my * 4.7)
                base_col = lerp_hex(DIRT_CENTER_C, DIRT_CENTER_B, max(0.0, min(1.0, n_val)))
                col_hex = base_col if (not is_outer or is_road_edge) else lerp_hex(base_col, DIRT_MOSS_VERGE, 0.55)
                if not is_outer:
                    dirt_cells.append((mx, my))
            else:
                midx = midx_soil
                stripe = int(math.floor(my * 3.2))
                base_col = soil_a if (stripe % 2 == 0) else soil_b
                col_hex = lerp_hex(base_col, _SOIL_EDGE_VERGE, 0.38) if is_outer else base_col

            try:
                f = pb.bm.faces.new((v00, v10, v11, v01))
            except ValueError:
                continue
            f.material_index = midx
            f[pb.color_layer] = pb._color_id(col_hex, jitter=0.007)
            f.normal_update()
            if f.normal.z < 0.0:
                f.normal_flip()

    rng = random.Random(seed + 77)
    rng.shuffle(dirt_cells)
    placed = 0
    for px, py in dirt_cells:
        if placed >= 5:
            break
        if abs(px - 1.06) < 0.58 and abs(py + 1.06) < 0.58:
            continue
        r = rng.uniform(0.032, 0.048)
        pb.add_frustum(
            (px, py, 0.016), r, r * 0.82, 0.010, 6,
            "Mat_GroundNoOutline_Path", DIRT_PEBBLES[rng.randrange(len(DIRT_PEBBLES))],
            rot_deg=(0.0, 0.0, rng.uniform(0.0, 180.0)),
        )
        placed += 1


def _add_u3_patchwork_wheat_beds(
    pb: PartBuilder,
    beds: Sequence[tuple[float, float, float, float]],
    is_allowed_fn: Callable[[float, float], bool],
    *,
    tier: int,
    seed: int = 963,
) -> None:
    """
    Thick Upright Patchwork Wheat Beds (Option U3) scaled progressively in height & golden ripeness
    across Tiers 1 -> 5, with strict deep-interior straw cores so zero flat walls peek around clearings.
    """
    rng = random.Random(seed)
    tier_cfg = {
        1: (0.37, 0.42, 0.205, ("#7AA83B", "#8AB442"), "#C89828", "#DFB132", ("#EBB830", "#F3C53C", "#E2AE2A"), ("#F8D654", "#FCE26E", "#F5CE48")),
        2: (0.41, 0.46, 0.208, ("#77A639", "#86B240"), "#CC9926", "#E3B530", ("#F0BD32", "#F5CA3E", "#E6B22B"), ("#FADC5A", "#FDE572", "#F7D34F")),
        3: (0.44, 0.50, 0.218, ("#73A337", "#81AE3E"), "#CF9B24", "#E6B82E", ("#F3C030", "#F8CE3E", "#E9B528"), ("#FDE05E", "#FEE878", "#FAD752")),
        4: (0.47, 0.53, 0.222, ("#6D9E35", "#7CAA3B"), "#D19B22", "#E9BB2C", ("#F6C42E", "#FAD23E", "#ECB826"), ("#FDE466", "#FFEC80", "#FCDB58")),
        5: (0.50, 0.56, 0.225, ("#689933", "#77A639"), "#D49B1E", "#ECBE2A", ("#F8C82C", "#FCD63E", "#EFBA24"), ("#FEE86E", "#FFF08A", "#FDE05E")),
    }
    h_lo, h_hi, pitch, stem_pal, straw_shade, straw_body, gold_rich, gold_top = tier_cfg[tier]
    core_h = h_lo * 0.54
    crown_z0 = core_h * 0.88
    r_scale = pitch / 0.205

    for bi, (bx0, bx1, by0, by1) in enumerate(beds):
        nx = max(3, int(round((bx1 - bx0) / pitch)))
        ny = max(3, int(round((by1 - by0) / pitch)))
        dx = (bx1 - bx0) / nx
        dy = (by1 - by0) / ny

        def _is_deep_interior(ix_c: int, iy_c: int) -> bool:
            cx_i = bx0 + (ix_c + 0.5) * dx
            cy_i = by0 + (iy_c + 0.5) * dy
            if not is_allowed_fn(cx_i, cy_i):
                return False
            for ox_n, oy_n in ((-dx, 0.0), (dx, 0.0), (0.0, -dy), (0.0, dy)):
                if not is_allowed_fn(cx_i + ox_n, cy_i + oy_n):
                    return False
            return True

        for iy in range(1, ny - 1):
            sy_c = by0 + (iy + 0.5) * dy
            active = [ix for ix in range(1, nx - 1) if _is_deep_interior(ix, iy)]
            if not active:
                continue
            runs: list[tuple[int, int]] = []
            rs = rp = active[0]
            for ix in active[1:]:
                if ix == rp + 1:
                    rp = ix
                else:
                    runs.append((rs, rp))
                    rs = rp = ix
            runs.append((rs, rp))
            for ia, ib in runs:
                rx0 = bx0 + ia * dx
                rx1 = bx0 + (ib + 1) * dx
                pb.add_box(
                    (0.5 * (rx0 + rx1), sy_c, 0.045 + core_h * 0.5),
                    (rx1 - rx0 + 0.02, dy * 1.04, core_h),
                    "Mat_Foliage_Wheat", straw_body if ((iy + bi) % 2 == 0) else straw_shade,
                )

        for iy in range(ny):
            sy_c = by0 + (iy + 0.5) * dy
            for ix in range(nx):
                sx_c = bx0 + (ix + 0.5) * dx
                if not is_allowed_fn(sx_c, sy_c):
                    continue
                is_edge = (ix == 0 or ix == nx - 1 or iy == 0 or iy == ny - 1)
                if not is_edge:
                    for ox_n, oy_n in ((-dx, 0.0), (dx, 0.0), (0.0, -dy), (0.0, dy)):
                        if not is_allowed_fn(sx_c + ox_n, sy_c + oy_n):
                            is_edge = True
                            break

                wave = math.sin(sx_c * 2.0 + sy_c * 1.6 + bi)
                if not is_edge:
                    for k, (ox, oy) in enumerate(((-0.044 * r_scale, -0.034 * r_scale), (0.044 * r_scale, 0.034 * r_scale))):
                        sx = sx_c + ox + rng.uniform(-0.018, 0.018)
                        sy = sy_c + oy + rng.uniform(-0.018, 0.018)
                        if not is_allowed_fn(sx, sy):
                            continue
                        _add_upright_grain_crown_tuft(
                            pb, sx, sy, z0=crown_z0,
                            h=rng.uniform(h_lo * 0.58, h_hi * 0.66) + 0.024 * wave,
                            r_mid=0.058 * r_scale,
                            tilt_x=rng.uniform(-0.014, 0.014),
                            tilt_y=rng.uniform(-0.014, 0.014),
                            col_body=gold_rich[(ix + iy + k) % len(gold_rich)],
                            col_tip=gold_top[(ix * 2 + iy + k) % len(gold_top)],
                            yaw_rad=rng.uniform(0.0, math.tau),
                        )
                else:
                    for k, (ox, oy) in enumerate(((-0.036 * r_scale, -0.026 * r_scale), (0.036 * r_scale, 0.026 * r_scale))):
                        sx = sx_c + ox + rng.uniform(-0.016, 0.016)
                        sy = sy_c + oy + rng.uniform(-0.016, 0.016)
                        if not is_allowed_fn(sx, sy):
                            continue
                        _add_upright_wheat_stalk(
                            pb, sx, sy, z0=0.044,
                            h=rng.uniform(h_lo, h_hi) + 0.022 * wave,
                            r_base=0.026 * r_scale, r_mid=0.052 * r_scale, r_top=0.035 * r_scale,
                            tilt_x=rng.uniform(-0.014, 0.014),
                            tilt_y=rng.uniform(-0.014, 0.014),
                            col_stem=stem_pal[(ix + k) % len(stem_pal)],
                            col_body=gold_rich[(ix + iy + k) % len(gold_rich)],
                            col_tip=gold_top[(ix + iy + k) % len(gold_top)],
                            yaw_rad=rng.uniform(0.0, math.tau),
                        )


def _add_bare_ground_hay_stocks(
    *,
    tier: int,
    col_x: float = 1.06,
    col_y: float = -1.06,
    seed: int = 810,
) -> list[PartBuilder]:
    """Chunky golden Hay Bale Pyramid (`Stock_Primary_1..4`) directly on bare `DIRT_PATH` ground (`z0=0.018`)."""
    z0 = 0.018
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=seed)
    add_yard_hay_bale(stocks[0], col_x - 0.24, col_y + 0.23, z0, yaw_deg=2.0, color_idx=1)
    add_yard_hay_bale(stocks[0], col_x + 0.24, col_y - 0.06, z0, yaw_deg=-2.0, color_idx=0)
    add_yard_hay_bale(stocks[1], col_x + 0.24, col_y + 0.23, z0, yaw_deg=-3.0, color_idx=0)
    add_yard_hay_bale(stocks[1], col_x - 0.24, col_y - 0.06, z0, yaw_deg=4.0, color_idx=2)
    add_yard_hay_bale(stocks[1], col_x + 0.02, col_y - 0.34, z0, yaw_deg=5.0, color_idx=1)
    add_yard_hay_bale(stocks[2], col_x - 0.25, col_y + 0.07, z0 + 0.215, yaw_deg=88.0, color_idx=0)
    add_yard_hay_bale(stocks[2], col_x + 0.02, col_y + 0.05, z0 + 0.215, yaw_deg=92.0, color_idx=2)
    add_yard_hay_bale(stocks[2], col_x + 0.28, col_y - 0.04, z0 + 0.215, yaw_deg=84.0, color_idx=1)
    add_yard_hay_bale(stocks[3], col_x - 0.04, col_y + 0.14, z0 + 0.430, yaw_deg=-5.0, color_idx=2)
    add_yard_hay_bale(stocks[3], col_x + 0.04, col_y - 0.13, z0 + 0.430, yaw_deg=8.0, color_idx=0)
    if tier >= 5:
        add_yard_hay_bale(stocks[3], col_x + 0.01, col_y + 0.01, z0 + 0.640, yaw_deg=76.0, color_idx=3)
    return stocks


def _add_minimal_stump_and_hoe(pb: PartBuilder, st_x: float, st_y: float) -> None:
    pb.add_frustum((st_x, st_y, 0.125), 0.120, 0.110, 0.25, 8, "Mat_Prop_Log", LOG_BARK)
    pb.add_frustum((st_x, st_y, 0.252), 0.105, 0.105, 0.010, 8, "Mat_Prop_LogEnd", LOG_CUT_END)
    pb.add_beam_between((st_x - 0.08, st_y - 0.09, 0.02), (st_x + 0.14, st_y + 0.08, 0.86), 0.023, 0.021, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.0)
    pb.add_box((st_x - 0.08, st_y - 0.09, 0.058), (0.14, 0.032, 0.088), "Mat_Prop_Iron", "#5E6870", rot_deg=(0.0, 20.0, -25.0))


def _add_wheat_sheaf_shock(pb: PartBuilder, cx: float, cy: float, *, scale: float = 1.0) -> None:
    s = scale
    for k in range(5):
        ang = k * (math.tau / 5.0) + 0.3
        ca, sa = math.cos(ang), math.sin(ang)
        pb.add_beam_between(
            (cx + ca * 0.14 * s, cy + sa * 0.14 * s, 0.02),
            (cx - ca * 0.05 * s, cy - sa * 0.05 * s, 0.64 * s),
            0.064 * s, 0.048 * s, "Mat_Prop_Wheat", WHEAT_GOLD[k % len(WHEAT_GOLD)], bevel=0.0,
        )
    pb.add_frustum((cx, cy, 0.56 * s), 0.115 * s, 0.075 * s, 0.18 * s, 7, "Mat_Prop_Wheat", WHEAT_GOLD[2])
    pb.add_frustum((cx, cy, 0.38 * s), 0.135 * s, 0.135 * s, 0.042 * s, 7, "Mat_Prop_Rope", RAWHIDE_CORD)


def _add_burlap_grain_sacks(pb: PartBuilder, cx: float, cy: float) -> None:
    for ox, oy, sx, sy, sz, col, yaw in (
        (-0.10,  0.04, 0.13, 0.11, 0.18, _SACK_BURLAP_A,  14.0),
        ( 0.10, -0.05, 0.12, 0.11, 0.15, _SACK_BURLAP_B, -22.0),
        ( 0.00,  0.00, 0.11, 0.10, 0.14, _SACK_BURLAP_A,  48.0),
    ):
        z_c = 0.25 if (ox == 0.0 and oy == 0.0) else (sz * 0.78)
        pb.add_smooth_ellipsoid((cx + ox, cy + oy, z_c), (sx, sy, sz), "Mat_Prop_Sack", col, u_segs=6, v_segs=4, wobble=0.06, rot_deg=(0.0, 0.0, yaw))
        pb.add_frustum((cx + ox, cy + oy, z_c + sz * 0.85), 0.048, 0.032, 0.036, 6, "Mat_Prop_Rope", RAWHIDE_CORD)


def _add_wooden_harvest_handcart(pb: PartBuilder, cx: float, cy: float, yaw_deg: float = -42.0) -> None:
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def pt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, lz)

    pb.add_box(pt(0.0, 0.0, 0.24), (0.52, 0.34, 0.042), "Mat_Arch_Timber", FENCE_POST_HEX, rot_deg=(0.0, 0.0, yaw_deg))
    for sy in (-0.15, 0.15):
        pb.add_box(pt(0.0, sy, 0.34), (0.52, 0.034, 0.17), "Mat_Arch_Timber", FENCE_RAIL_HIGH_HEX, rot_deg=(0.0, 0.0, yaw_deg))
    for sx in (-0.24, 0.24):
        pb.add_box(pt(sx, 0.0, 0.34), (0.034, 0.34, 0.17), "Mat_Arch_Timber", FENCE_RAIL_LOW_HEX, rot_deg=(0.0, 0.0, yaw_deg))
    for sy in (-0.12, 0.12):
        pb.add_beam_between(pt(0.24, sy, 0.24), pt(0.54, sy * 0.90, 0.26), 0.024, 0.022, "Mat_Arch_Timber", FENCE_POST_HEX, bevel=0.0)
    pb.add_beam_between(pt(0.22, -0.11, 0.21), pt(0.22, -0.11, 0.02), 0.022, 0.022, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    pb.add_beam_between(pt(0.22,  0.11, 0.21), pt(0.22,  0.11, 0.02), 0.022, 0.022, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
    for sy in (-0.195, 0.195):
        pb.add_frustum(pt(-0.04, sy, 0.17), 0.17, 0.17, 0.032, 10, "Mat_Prop_Iron", IRON_DARK, rot_deg=(90.0, 0.0, yaw_deg))
        pb.add_frustum(pt(-0.04, sy, 0.17), 0.138, 0.138, 0.038, 10, "Mat_Arch_Timber", FENCE_POST_HEX, rot_deg=(90.0, 0.0, yaw_deg))
        pb.add_frustum(pt(-0.04, sy, 0.17), 0.040, 0.040, 0.052, 7, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, yaw_deg))
    pb.add_smooth_ellipsoid(pt(-0.04, 0.0, 0.41), (0.22, 0.15, 0.12), "Mat_Prop_Wheat", WHEAT_GOLD[1], u_segs=7, v_segs=5, wobble=0.08, rot_deg=(0.0, 0.0, yaw_deg))
    pb.add_smooth_ellipsoid(pt(0.10, 0.02, 0.43), (0.10, 0.095, 0.10), "Mat_Prop_Sack", _SACK_BURLAP_A, u_segs=6, v_segs=4, wobble=0.05, rot_deg=(0.0, 0.0, yaw_deg))


def _add_wildflower_accents(pb: PartBuilder, seed: int = 555) -> None:
    rng = random.Random(seed)
    spots = (
        (-1.25,  1.20), (-0.55,  1.38), ( 0.35,  1.32), ( 1.18,  1.12),
        (-1.25, -0.58), (-0.65, -1.24), ( 0.85,  0.14), ( 1.28,  0.52),
        (-1.38,  0.48), ( 0.45,  0.72), (-1.10, -1.28), ( 0.05,  1.12),
    )
    for idx, (fx, fy) in enumerate(spots):
        col = _POPPY_RED if (idx % 2 == 0) else _CORNFLOWER_BLUE
        pb.add_smooth_ellipsoid(
            (fx, fy, rng.uniform(0.51, 0.56)), (0.046, 0.046, 0.036),
            "Mat_Foliage_Wheat", col, u_segs=5, v_segs=3, wobble=0.05,
        )


def _add_canonical_farm_fence(pb: PartBuilder, *, partial: bool = False) -> None:
    """Exact canonical `wood_fence` artifact run on ±1.75u matching `wood_fence.glb` 1:1 & `isBuildingWallSocket`."""
    f_min, f_max = -1.75, 1.75
    if partial:
        add_canonical_wood_fence_run(pb, (f_min, f_max), (f_max, f_max), n_spans=4, include_start=True, include_end=True)
        add_canonical_wood_fence_run(pb, (f_min, -0.25), (f_min, f_max), n_spans=2, include_start=True, include_end=False)
        add_canonical_wood_fence_run(pb, (f_max, 0.25), (f_max, f_max), n_spans=2, include_start=True, include_end=False)
    else:
        add_canonical_wood_fence_run(pb, (f_min, f_max), (f_max, f_max), n_spans=4, include_start=True, include_end=True)
        add_canonical_wood_fence_run(pb, (f_min, f_min), (f_min, f_max), n_spans=4, include_start=True, include_end=False)
        add_canonical_wood_fence_run(pb, (f_min, f_min), (0.25, f_min), n_spans=2, include_start=False, include_end=True)
        add_canonical_wood_fence_run(pb, (f_max, -0.25), (f_max, f_max), n_spans=2, include_start=True, include_end=False)


def build_wheat_farm_t1(out_dir: str) -> AssetExportRecord:
    """T1 (Lv.1): 2 small upright U3 wheat plots (SW + NE), unfenced, bare-dirt hay bay, 1 clean wood_torch."""
    clear_scene()
    pb = PartBuilder(seed=761)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    beds = (
        (-1.74, -0.34, -1.68, -0.20),  # Plot 1 (SW)
        ( 0.20,  1.74,  0.14,  1.68),  # Plot 2 (NE)
    )

    def cell_kind(x: float, y: float) -> str:
        return "soil" if any(_in_rect(x, y, b, pad=0.14) for b in beds) else "dirt"

    _add_farm_single_surface_ground(pb, cell_kind, tier=1, seed=761)
    _add_u3_patchwork_wheat_beds(pb, beds, lambda x, y: not _is_farm_dirt_zone(x, y), tier=1, seed=761)

    pb.add_round_log((-1.80, 1.80, 0.0), (-1.78, 1.78, 0.66), 0.048, "Mat_Arch_Timber", LOG_BARK, LOG_CUT_END, sides=6)
    pb.add_frustum((-1.79, 1.79, 0.48), 0.056, 0.056, 0.036, 6, "Mat_Prop_Rope", RAWHIDE_CORD)
    _add_minimal_stump_and_hoe(pb, -0.52, 0.44)
    sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, 0.36, -1.66, scale=0.84)

    clamp_pb_footprint(pb, 1.99, 1.99)
    stocks = _add_bare_ground_hay_stocks(tier=1, seed=861)
    return _finalize_building_outputs(out_dir, "wheat_farm_t1", "WheatFarm_T1_Body", pb, em, sockets, stocks)


def build_wheat_farm_t2(out_dir: str) -> AssetExportRecord:
    """T2 (Lv.2-3): 2 fuller plots (SW + NE), partial canonical wood_fence, Scarecrow, 2 clean wood_torches."""
    clear_scene()
    pb = PartBuilder(seed=762)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    beds = (
        (-1.76, -0.20, -1.74, -0.10),  # Plot 1 (SW)
        ( 0.14,  1.60,  0.04,  1.60),  # Plot 2 (NE)
    )

    def cell_kind(x: float, y: float) -> str:
        return "soil" if any(_in_rect(x, y, b, pad=0.14) for b in beds) else "dirt"

    _add_farm_single_surface_ground(pb, cell_kind, tier=2, seed=762)
    _add_u3_patchwork_wheat_beds(pb, beds, lambda x, y: not _is_farm_dirt_zone(x, y), tier=2, seed=762)
    _add_canonical_farm_fence(pb, partial=True)

    sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em,  0.36, -1.64, scale=0.86)
    sockets["light_lantern_02"] = add_canonical_wood_torch(pb, em, -1.48,  1.48, scale=0.86)
    _add_scarecrow(pb, -0.96, 0.88, tunic_hex=DARK_LEATHER_MID)
    _add_minimal_stump_and_hoe(pb, -0.48, 0.38)

    clamp_pb_footprint(pb, 1.99, 1.99)
    stocks = _add_bare_ground_hay_stocks(tier=2, seed=862)
    return _finalize_building_outputs(out_dir, "wheat_farm_t2", "WheatFarm_T2_Body", pb, em, sockets, stocks)


def build_wheat_farm_t3(out_dir: str) -> AssetExportRecord:
    """T3 (Lv.4-5): 3 full distinct plots (NW + NE + SW), full canonical wood_fence, shocks, 3 clean wood_torches."""
    clear_scene()
    pb = PartBuilder(seed=763)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    beds = (
        (-1.60, -0.28,  0.34,  1.60),  # Plot 1 (NW)
        ( 0.08,  1.60,  0.34,  1.60),  # Plot 2 (NE)
        (-1.60, -0.10, -1.60, -0.06),  # Plot 3 (SW)
        ( 0.34,  1.60, -0.18,  0.30),  # East extension of NE plot
    )

    def cell_kind(x: float, y: float) -> str:
        if _is_farm_dirt_zone(x, y):
            return "dirt"
        if -0.24 <= x <= 0.04 and y >= 0.22:
            return "dirt"
        return "soil"

    _add_farm_single_surface_ground(pb, cell_kind, tier=3, seed=763)

    def allowed(x: float, y: float) -> bool:
        if _is_farm_dirt_zone(x, y):
            return False
        if math.hypot(x + 0.44, y - 0.38) < 0.26:
            return False
        if math.hypot(x + 1.06, y - 0.82) < 0.28:
            return False
        if math.hypot(x - 1.12, y - 1.24) < 0.34:
            return False
        if math.hypot(x - 1.38, y - 0.96) < 0.28:
            return False
        return True

    _add_u3_patchwork_wheat_beds(pb, beds, allowed, tier=3, seed=763)
    _add_canonical_farm_fence(pb, partial=False)

    sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em,  0.38, -1.62, scale=0.86)
    sockets["light_lantern_02"] = add_canonical_wood_torch(pb, em,  1.62, -0.38, scale=0.86)
    sockets["light_lantern_03"] = add_canonical_wood_torch(pb, em, -0.10,  1.54, scale=0.86)

    _add_wheat_sheaf_shock(pb, 1.12, 1.24, scale=0.94)
    _add_wheat_sheaf_shock(pb, 1.38, 0.96, scale=0.82)
    _add_scarecrow(pb, -1.06, 0.82, tunic_hex=DARK_LEATHER_MID)
    _add_minimal_stump_and_hoe(pb, -0.44, 0.38)

    clamp_pb_footprint(pb, 1.99, 1.99)
    stocks = _add_bare_ground_hay_stocks(tier=3, seed=863)
    return _finalize_building_outputs(out_dir, "wheat_farm_t3", "WheatFarm_T3_Body", pb, em, sockets, stocks)


def build_wheat_farm_t4(out_dir: str) -> AssetExportRecord:
    """T4 (Lv.6-7): 1 continuous full field, same canonical wood_fence, grain sacks, 2 clean street_lamps."""
    clear_scene()
    pb = PartBuilder(seed=764)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    beds = ((-1.60, 1.60, -1.60, 1.60),)

    def cell_kind(x: float, y: float) -> str:
        return "dirt" if _is_farm_dirt_zone(x, y) else "soil"

    _add_farm_single_surface_ground(pb, cell_kind, tier=4, seed=764)

    def allowed(x: float, y: float) -> bool:
        if _is_farm_dirt_zone(x, y):
            return False
        if math.hypot(x + 0.44, y - 0.38) < 0.26:
            return False
        if math.hypot(x - 0.94, y - 0.88) < 0.28:
            return False
        if math.hypot(x + 1.24, y - 1.24) < 0.34:
            return False
        return True

    _add_u3_patchwork_wheat_beds(pb, beds, allowed, tier=4, seed=764)
    _add_canonical_farm_fence(pb, partial=False)

    sockets["light_lantern_01"] = add_canonical_street_lamp(pb, em, 0.38, -1.62, scale=0.76)
    sockets["light_lantern_02"] = add_canonical_street_lamp(pb, em, 1.62, -0.38, scale=0.76)

    _add_scarecrow(pb, 0.94, 0.88, tunic_hex=SHUTTER_BLUE, belt_hex=GOLD_TRIM, hat_band_hex=SHUTTER_BLUE)
    _add_wheat_sheaf_shock(pb, -1.24, 1.24, scale=0.94)
    _add_burlap_grain_sacks(pb, 0.48, -1.16)
    _add_minimal_stump_and_hoe(pb, -0.44, 0.38)

    clamp_pb_footprint(pb, 1.99, 1.99)
    stocks = _add_bare_ground_hay_stocks(tier=4, seed=864)
    return _finalize_building_outputs(out_dir, "wheat_farm_t4", "WheatFarm_T4_Body", pb, em, sockets, stocks)


def build_wheat_farm_t5(out_dir: str) -> AssetExportRecord:
    """T5 (Lv.8-10): 1 continuous tallest field w/ wildflowers, same canonical wood_fence, handcart, 11 bales, 4 street_lamps."""
    clear_scene()
    pb = PartBuilder(seed=765)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    beds = ((-1.60, 1.60, -1.60, 1.60),)
    lamp_back_pts = ((-1.52, 1.52), (1.52, 1.52))
    cart_xy = (-0.54, 0.42)

    def cell_kind(x: float, y: float) -> str:
        if _is_farm_dirt_zone(x, y):
            return "dirt"
        if math.hypot(x - cart_xy[0], y - cart_xy[1]) < 0.46:
            return "dirt"
        return "soil"

    _add_farm_single_surface_ground(pb, cell_kind, tier=5, seed=765)

    def allowed(x: float, y: float) -> bool:
        if _is_farm_dirt_zone(x, y):
            return False
        if math.hypot(x - cart_xy[0], y - cart_xy[1]) < 0.46:
            return False
        if math.hypot(x - 0.94, y - 0.88) < 0.28:
            return False
        for lx, ly in lamp_back_pts:
            if math.hypot(x - lx, y - ly) < 0.26:
                return False
        return True

    _add_u3_patchwork_wheat_beds(pb, beds, allowed, tier=5, seed=765)
    _add_wildflower_accents(pb, seed=765)
    _add_canonical_farm_fence(pb, partial=False)

    sockets["light_lantern_01"] = add_canonical_street_lamp(pb, em,  0.38, -1.62, scale=0.78)
    sockets["light_lantern_02"] = add_canonical_street_lamp(pb, em,  1.62, -0.38, scale=0.78)
    sockets["light_lantern_03"] = add_canonical_street_lamp(pb, em, -1.52,  1.52, scale=0.78)
    sockets["light_lantern_04"] = add_canonical_street_lamp(pb, em,  1.52,  1.52, scale=0.78)

    _add_wooden_harvest_handcart(pb, cart_xy[0], cart_xy[1], yaw_deg=-42.0)
    _add_burlap_grain_sacks(pb, 0.48, -1.16)
    _add_scarecrow(pb, 0.94, 0.88, tunic_hex=COBALT_BANNER, belt_hex=GOLD_BRASS, hat_band_hex=CRIMSON_ACCENT, guild_ribbons=True)

    clamp_pb_footprint(pb, 1.99, 1.99)
    stocks = _add_bare_ground_hay_stocks(tier=5, seed=865)
    return _finalize_building_outputs(out_dir, "wheat_farm_t5", "WheatFarm_T5_Body", pb, em, sockets, stocks)


# ===========================================================================
# 2. SHEEP PASTURE T1..T5 (`4x4`, Open Central Grazing Paddock!)
#    Open-Air T1 (Canvas Tarp) & T2 (Open Thatch Lean-To) -> Enclosed Barns T3..T5
#    Bold Chunky SW Wool Bale Pyramid (`canonical_goods.add_yard_wool_bale`)
# ===========================================================================


def _add_pasture_meadow_accents(pb: PartBuilder) -> None:
    """Flat tiny clover tufts kept at z <= 0.03 so grazing sheep never clip anything."""
    spots = (
        (-0.82, -0.78), (0.72, -0.84), (-0.64, 0.24),
        (0.58, 0.42), (-0.12, -0.38), (0.18, 0.78),
        (0.86, 0.92), (-0.98, -0.18),
    )
    for i, (cx, cy) in enumerate(spots):
        pb.add_frustum((cx, cy, 0.012), 0.13, 0.10, 0.024, 6, "Mat_GroundNoOutline_Clover", CLOVER_GREENS[i % len(CLOVER_GREENS)])
        if i % 3 == 0:
            pb.add_frustum((cx + 0.04, cy - 0.03, 0.026), 0.032, 0.024, 0.018, 5, "Mat_GroundNoOutline_Wildflower", FLOWER_BLOOMS[i % len(FLOWER_BLOOMS)])


def _add_water_trough(
    pb: PartBuilder,
    x: float = 1.46,
    y: float = -0.56,
    *,
    tier: int = 1,
) -> None:
    """East-side trough (`x ~ +1.22..+1.70, y ~ -0.96..-0.16`), evolving to stone/brass fountain trough at T4..T5."""
    if tier <= 2:
        mat = "Mat_Arch_Timber"
        wall_col = LOG_BARK if tier == 1 else HONEY_TIMBER
        pb.add_box((x, y, 0.08), (0.44, 0.78, 0.16), mat, wall_col)
        for sx in (-0.18, 0.18):
            pb.add_box((x + sx, y, 0.22), (0.06, 0.78, 0.14), mat, wall_col)
        for sy in (-0.36, 0.36):
            pb.add_box((x, y + sy, 0.22), (0.32, 0.06, 0.14), mat, wall_col)
        pb.add_box((x, y, 0.23), (0.30, 0.66, 0.04), "Mat_Prop_Water", WATER_BLUE)
        if tier == 2:
            for by in (-0.24, 0.24):
                pb.add_box((x, y + by, 0.18), (0.46, 0.035, 0.20), "Mat_Prop_Iron", IRON_DARK)
    elif tier == 3:
        pb.add_box((x, y, 0.10), (0.46, 0.80, 0.20), "Mat_Arch_Stone", RIVERSTONE_COURSES[0])
        for sx in (-0.19, 0.19):
            pb.add_box((x + sx, y, 0.25), (0.07, 0.80, 0.12), "Mat_Arch_Stone", STONE_MID)
        for sy in (-0.36, 0.36):
            pb.add_box((x, y + sy, 0.25), (0.32, 0.07, 0.12), "Mat_Arch_Stone", STONE_MID)
        pb.add_box((x, y, 0.26), (0.31, 0.66, 0.04), "Mat_Prop_Water", WATER_BLUE)
    else:
        # T4..T5 Stone Fountain Trough w/ central spouting water pedestal (+ gleaming brass finial at T5!)
        pb.add_box((x, y, 0.11), (0.48, 0.84, 0.22), "Mat_Arch_Stone", LIMESTONE_COURSES[0], bevel=0.010)
        for sx in (-0.20, 0.20):
            pb.add_box((x + sx, y, 0.27), (0.075, 0.84, 0.12), "Mat_Arch_Stone", STONE_LIGHT)
        for sy in (-0.38, 0.38):
            pb.add_box((x, y + sy, 0.27), (0.33, 0.075, 0.12), "Mat_Arch_Stone", STONE_LIGHT)
        pb.add_box((x, y, 0.28), (0.32, 0.68, 0.04), "Mat_Prop_Water", WATER_BLUE)
        pb.add_frustum((x, y, 0.42), 0.10, 0.07, 0.28, 8, "Mat_Arch_Stone", STONE_LIGHT)
        pb.add_frustum((x, y, 0.58), 0.08, 0.15, 0.08, 8, "Mat_Arch_Stone", LIMESTONE_COURSES[1])
        pb.add_frustum((x, y, 0.63), 0.11, 0.11, 0.02, 8, "Mat_Prop_Water", WATER_BLUE)
        if tier >= 5:
            pb.add_frustum((x, y, 0.72), 0.042, 0.026, 0.18, 8, "Mat_Prop_Gold", GOLD_BRASS)
            pb.add_smooth_ellipsoid((x, y, 0.83), (0.045, 0.045, 0.045), "Mat_Prop_Gold", GOLD_BRASS, u_segs=6, v_segs=4, wobble=0.0)


def _add_pasture_fence_and_gate(
    pb: PartBuilder,
    *,
    tier: int,
    gate_x0: float = -0.34,
    gate_x1: float = 0.64,
) -> None:
    """Perimeter pen fence (`±1.75u`, exact subunit alignment!) leaving open front gate (`gate_x0..gate_x1` at `y = -1.75`)."""
    f_min, f_max = -1.75, 1.75

    if tier <= 3:
        # Exact canonical twin-rail frontier wooden fence matching player-placeable `wood_fence` 1:1!
        add_canonical_wood_fence_run(pb, (f_min, f_max), (f_max, f_max), n_spans=4, include_start=True, include_end=True)
        add_canonical_wood_fence_run(pb, (f_min, f_min), (f_min, f_max), n_spans=4, include_start=True, include_end=False)
        add_canonical_wood_fence_run(pb, (f_max, f_min), (f_max, f_max), n_spans=4, include_start=True, include_end=False)
        add_canonical_wood_fence_run(pb, (f_min, f_min), (gate_x0, f_min), n_spans=2, include_start=False, include_end=True)
        add_canonical_wood_fence_run(pb, (gate_x1, f_min), (f_max, f_min), n_spans=2, include_start=True, include_end=False)
    else:
        stone_base = True
        dwarf_h = 0.22
        stone_piers = True
        pickets = False
        _add_fence_run(pb, (f_min, f_max), (f_max, f_max), n_spans=4, stone_base=stone_base, pickets=pickets, dwarf_wall_h=dwarf_h, stone_piers=stone_piers)
        _add_fence_run(pb, (f_min, f_min), (f_min, f_max), n_spans=4, include_end=False, stone_base=stone_base, pickets=pickets, dwarf_wall_h=dwarf_h, stone_piers=stone_piers)
        _add_fence_run(pb, (f_max, f_min), (f_max, f_max), n_spans=4, include_end=False, stone_base=stone_base, pickets=pickets, dwarf_wall_h=dwarf_h, stone_piers=stone_piers)
        _add_fence_run(pb, (f_min, f_min), (gate_x0, f_min), n_spans=2, include_start=False, stone_base=stone_base, pickets=pickets, dwarf_wall_h=dwarf_h, stone_piers=stone_piers)
        _add_fence_run(pb, (gate_x1, f_min), (f_max, f_min), n_spans=2, include_end=False, stone_base=stone_base, pickets=pickets, dwarf_wall_h=dwarf_h, stone_piers=stone_piers)

    # Wooden lychgate (T3..T4) -> grand arched copper-slate lychgate (T5)
    gx_mid = (gate_x0 + gate_x1) * 0.5
    g_span = gate_x1 - gate_x0
    if tier >= 3:
        h_post = 1.16 if tier < 5 else 1.28
        for gx in (gate_x0, gate_x1):
            if tier >= 4:
                pb.add_box((gx, f_min, 0.22), (0.22, 0.22, 0.44), "Mat_Arch_Stone", LIMESTONE_COURSES[0])
            pb.add_box((gx, f_min, h_post * 0.5), (0.14, 0.14, h_post), "Mat_Arch_Timber", DARK_OAK)
        if tier == 3:
            pb.add_box((gx_mid, f_min, h_post + 0.04), (g_span + 0.24, 0.14, 0.10), "Mat_Arch_Timber", DARK_OAK)
            pb.add_box((gx_mid, f_min - 0.07, h_post + 0.15), (g_span + 0.28, 0.22, 0.055), "Mat_Arch_Roof", CEDAR_SHINGLE_ROOF[0], rot_deg=(24.0, 0.0, 0.0))
            pb.add_box((gx_mid, f_min + 0.07, h_post + 0.15), (g_span + 0.28, 0.22, 0.055), "Mat_Arch_Roof", CEDAR_SHINGLE_ROOF[1], rot_deg=(-24.0, 0.0, 0.0))
        elif tier == 4:
            pb.add_box((gx_mid, f_min, h_post + 0.04), (g_span + 0.26, 0.15, 0.11), "Mat_Arch_Timber", DARK_OAK)
            pb.add_box((gx_mid, f_min - 0.08, h_post + 0.16), (g_span + 0.30, 0.24, 0.06), "Mat_Arch_Roof", TERRACOTTA_ROOF[0], rot_deg=(24.0, 0.0, 0.0))
            pb.add_box((gx_mid, f_min + 0.08, h_post + 0.16), (g_span + 0.30, 0.24, 0.06), "Mat_Arch_Roof", TERRACOTTA_ROOF[1], rot_deg=(-24.0, 0.0, 0.0))
        else:
            # T5 Grand Arched Lychgate with curved timber arch braces & copper-slate roof!
            pb.add_beam_between((gate_x0, f_min, h_post - 0.22), (gx_mid, f_min, h_post + 0.12), 0.09, 0.10, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
            pb.add_beam_between((gate_x1, f_min, h_post - 0.22), (gx_mid, f_min, h_post + 0.12), 0.09, 0.10, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
            pb.add_box((gx_mid, f_min, h_post + 0.08), (g_span + 0.28, 0.15, 0.09), "Mat_Arch_Timber", DARK_OAK)
            pb.add_box((gx_mid, f_min - 0.09, h_post + 0.22), (g_span + 0.36, 0.26, 0.065), "Mat_Arch_Roof", COPPER_SLATE_ROOF[0], rot_deg=(24.0, 0.0, 0.0))
            pb.add_box((gx_mid, f_min + 0.09, h_post + 0.22), (g_span + 0.36, 0.26, 0.065), "Mat_Arch_Roof", COPPER_SLATE_ROOF[1], rot_deg=(-24.0, 0.0, 0.0))
            pb.add_frustum((gx_mid, f_min, h_post + 0.36), 0.025, 0.012, 0.16, 6, "Mat_Prop_Gold", GOLD_BRASS)

    pb.add_stepping_stones([(gx_mid - 0.14, -1.66, 0.24, 0.14), (gx_mid + 0.18, -1.48, 0.22, 0.14), (-0.58, -1.16, 0.22, 0.14)], palette=PAVER_WARM)


def _add_organic_worn_dirt_patch(
    pb: PartBuilder,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    *,
    yaw_deg: float = 0.0,
    seed: int = 1,
    center_hex: str = "#A7895A",
    edge_hex: str = "#6B8E44",
    z_top: float = 0.014,
    z_outer: float = 0.004,
    mat_name: str = "Mat_GroundNoOutline_Path",
    edge_blend_hex: str | None = "#8C784E",
    edge_blend_t: float = 0.62,
) -> None:
    """Flat organic 2-ring feathered ground patch blending naturally into meadow or packed earth (zero Z-fighting!)."""
    midx = pb._mat_idx(mat_name)
    a = math.radians(yaw_deg)
    ca, sa = math.cos(a), math.sin(a)
    n = 8
    angles = [(math.tau * i) / n for i in range(n)]
    rf = [1.0 + 0.12 * math.sin(ang * 2.0 + seed) + 0.07 * math.cos(ang * 3.0 - seed * 0.7) for ang in angles]

    def mv(lx: float, ly: float, lz: float):
        return pb.bm.verts.new(Vector((cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, lz)))

    v_c = mv(0.0, 0.0, z_top)
    inner = [mv(math.cos(ang) * rx * f * 0.66, math.sin(ang) * ry * f * 0.66, z_top - 0.001) for ang, f in zip(angles, rf)]
    outer = [mv(math.cos(ang) * rx * f, math.sin(ang) * ry * f, z_outer) for ang, f in zip(angles, rf)]

    cid_in = pb._color_id(center_hex, jitter=0.008)
    out_hex = lerp_hex(edge_hex, edge_blend_hex, edge_blend_t) if edge_blend_hex is not None else edge_hex
    cid_out = pb._color_id(out_hex, jitter=0.008)

    for i in range(n):
        j = (i + 1) % n
        for verts, cid in (
            ((v_c, inner[i], inner[j]), cid_in),
            ((inner[i], outer[i], outer[j], inner[j]), cid_out),
        ):
            try:
                f = pb.bm.faces.new(verts)
            except ValueError:
                continue
            f.material_index = midx
            f[pb.color_layer] = cid
            f.normal_update()
            if f.normal.z < 0.0:
                f.normal_flip()


def _add_fence_corner_tufts(pb: PartBuilder, seed: int = 5801) -> None:
    """Tiny subtle grass & wildflower tufts tucked strictly at fence-post bases (outside sheep roam ±1.32u!)."""
    rng = random.Random(seed)
    tuft_pts = (
        (-1.66, -0.10), (-1.66, 0.36), (1.66, 1.24), (1.66, 0.48),
        (0.46, 1.66), (1.18, 1.66), (-0.18, 1.66), (1.46, -1.66),
    )
    flower_cols = ("#F4E67A", "#FFF7E2", "#E9A9C5")
    for idx, (tx, ty) in enumerate(tuft_pts):
        for bi in range(2):
            ox = rng.uniform(-0.07, 0.07)
            oy = rng.uniform(-0.07, 0.07)
            pb.add_smooth_ellipsoid(
                (tx + ox, ty + oy, 0.036),
                (rng.uniform(0.065, 0.095), rng.uniform(0.055, 0.085), rng.uniform(0.048, 0.074)),
                "Mat_Foliage_Bush",
                "#539A3D" if bi == 0 else "#6DB245",
                u_segs=5, v_segs=3, flatten_bottom=0.55, wobble=0.08,
            )
        if idx % 3 == 0:
            pb.add_smooth_ellipsoid(
                (tx + 0.03, ty - 0.03, 0.076), (0.032, 0.032, 0.022),
                "Mat_Foliage_Bush", flower_cols[(idx // 3) % len(flower_cols)],
                u_segs=5, v_segs=3, wobble=0.04,
            )


def _add_hollowed_log_water_trough_t1(pb: PartBuilder, x: float = 1.40, y: float = 0.36) -> None:
    """Hand-carved hollowed dark-bark timber water trough cradled on notched log saddles + wooden pail."""
    for sy in (-0.24, 0.24):
        pb.add_round_log((x - 0.22, y + sy, 0.055), (x + 0.22, y + sy, 0.055), 0.056, "Mat_Prop_Log", DARK_OAK, LOG_CUT_END, sides=6)
    pb.add_box((x, y, 0.135), (0.34, 0.78, 0.13), "Mat_Prop_Log", LOG_BARK, bevel=0.020)
    for sx in (-0.145, 0.145):
        pb.add_box((x + sx, y, 0.235), (0.068, 0.78, 0.11), "Mat_Prop_Log", LOG_BARK, bevel=0.012)
    for sy in (-0.36, 0.36):
        pb.add_box((x, y + sy, 0.235), (0.35, 0.072, 0.11), "Mat_Prop_Log", WARM_TIMBER, bevel=0.012)
    pb.add_box((x, y, 0.252), (0.24, 0.65, 0.032), "Mat_Prop_Water", WATER_BLUE)
    pb.add_box((x - 0.03, y + 0.08, 0.270), (0.08, 0.22, 0.006), "Mat_Prop_Water", "#79CFE0")
    bx, by = x + 0.02, y - 0.50
    pb.add_frustum((bx, by, 0.11), 0.095, 0.118, 0.22, 7, "Mat_Prop_Wood", HONEY_TIMBER)
    pb.add_frustum((bx, by, 0.17), 0.114, 0.114, 0.022, 7, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((bx, by, 0.205), 0.098, 0.098, 0.012, 7, "Mat_Prop_Water", WATER_BLUE)


def _add_closed_double_farm_gate(pb: PartBuilder, x0: float, x1: float, y: float = -1.75) -> None:
    """Closed rustic double-leaf split paddock gate meeting at center with iron hinges & drop-bar latch."""
    xm = 0.5 * (x0 + x1)
    for px in (x0, x1):
        pb.add_box((px, y, 0.38), (0.125, 0.125, 0.76), "Mat_Arch_Timber", FENCE_POST_HEX, bevel=0.010)
        pb.add_box((px, y, 0.775), (0.145, 0.145, 0.042), "Mat_Arch_Timber", FENCE_CAP_HEX, bevel=0.008)
    for lx0, lx1, diag_up_right in ((x0 + 0.08, xm - 0.018, True), (xm + 0.018, x1 - 0.08, False)):
        lm = 0.5 * (lx0 + lx1)
        lw = lx1 - lx0
        for sx in (lx0, lx1):
            pb.add_box((sx, y, 0.34), (0.052, 0.052, 0.54), "Mat_Arch_Timber", FENCE_POST_HEX, bevel=0.005)
        for rz, col in ((0.16, FENCE_RAIL_LOW_HEX), (0.36, FENCE_RAIL_HIGH_HEX), (0.55, FENCE_RAIL_HIGH_HEX)):
            pb.add_box((lm, y, rz), (lw, 0.042, 0.062), "Mat_Arch_Timber", col, bevel=0.004)
        p_a = (lx0 + 0.02, y, 0.17 if diag_up_right else 0.54)
        p_b = (lx1 - 0.02, y, 0.54 if diag_up_right else 0.17)
        pb.add_beam_between(p_a, p_b, 0.032, 0.044, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.003)
    for px, sgn in ((x0, 1.0), (x1, -1.0)):
        for hz in (0.18, 0.52):
            pb.add_box((px + sgn * 0.08, y - 0.030, hz), (0.11, 0.016, 0.034), "Mat_Prop_Iron", IRON_DARK)
    pb.add_box((xm, y - 0.034, 0.44), (0.18, 0.024, 0.044), "Mat_Prop_Iron", IRON_DARK, bevel=0.003)


def _add_notched_se_pasture_fence_t1(pb: PartBuilder) -> None:
    """
    Canonical `wood_fence` perimeter (`±1.75u`) jogging cleanly INWARD around the open `1.07x1.07u`
    SE Hauler wool corner (`x in [+0.68, +1.75], y in [-1.75, -0.68]`), with closed double-leaf front gate!
    """
    f_min, f_max = -1.75, 1.75
    nx, ny = 0.68, -0.68
    _add_pasture_option2a_fence_run(pb, (f_min, f_max), (f_max, f_max), n_spans=4, include_start=True, include_end=True)
    _add_pasture_option2a_fence_run(pb, (f_min, f_min), (f_min, f_max), n_spans=4, include_start=True, include_end=False)
    _add_pasture_option2a_fence_run(pb, (f_max, ny), (f_max, f_max), n_spans=3, include_start=True, include_end=False)
    _add_pasture_option2a_fence_run(pb, (nx, ny), (f_max, ny), n_spans=1, include_start=True, include_end=False)
    _add_pasture_option2a_fence_run(pb, (nx, f_min), (nx, ny), n_spans=1, include_start=True, include_end=False)
    _add_pasture_option2a_fence_run(pb, (f_min, f_min), (-0.78, f_min), n_spans=1, include_start=False, include_end=False)
    _add_pasture_option2a_fence_run(pb, (0.22, f_min), (nx, f_min), n_spans=1, include_start=False, include_end=False)
    _add_closed_double_farm_gate(pb, -0.78, 0.22, f_min)


def _add_tiny_oak_sapling_t1(pb: PartBuilder, fpb: PartBuilder, cx: float, cy: float) -> None:
    """Tender young staked Lv.1 oak sapling (`h ~ 0.86u`) foreshadowing later-level shade oak!"""
    pb.add_beam_between((cx, cy, 0.0), (cx + 0.04, cy - 0.03, 0.48), 0.044, 0.026, "Mat_Prop_Log", LOG_BARK)
    pb.add_beam_between((cx + 0.03, cy - 0.02, 0.34), (cx + 0.17, cy - 0.11, 0.56), 0.022, 0.014, "Mat_Prop_Log", LOG_BARK)
    pb.add_beam_between((cx + 0.03, cy - 0.02, 0.38), (cx - 0.13, cy + 0.10, 0.58), 0.022, 0.014, "Mat_Prop_Log", LOG_BARK)
    pb.add_beam_between((cx - 0.08, cy - 0.06, 0.0), (cx - 0.04, cy - 0.04, 0.42), 0.020, 0.016, "Mat_Arch_Timber", WARM_TIMBER)
    pb.add_box((cx - 0.01, cy - 0.04, 0.32), (0.09, 0.045, 0.020), "Mat_Prop_Rope", "#9A8258", rot_deg=(0, 0, 22))
    pal = SPECIES_CLUSTER_TONES["oak"]
    pal_young = (pal[1], pal[2], pal[3], "#84BF4E")
    fpb.add_leafy_cloud_cluster((cx + 0.06, cy - 0.04, 0.68), 0.22, "Mat_Foliage_Oak", pal_young, lobes=4, flatten=0.82, spread=0.45, core_segs=(5, 4), lobe_segs=(4, 3))
    fpb.add_leafy_cloud_cluster((cx - 0.09, cy + 0.08, 0.62), 0.16, "Mat_Foliage_Oak", pal_young, lobes=3, flatten=0.84, spread=0.42, core_segs=(5, 4), lobe_segs=(4, 3))


_PASTURE_BURIED_DIRS: tuple[Vector, ...] = tuple(
    Vector(
        (
            math.cos(i * 2.39996323) * math.sqrt(max(0.0, 1.0 - (-0.05 + 1.05 * ((i + 0.5) / 36.0)) ** 2)),
            math.sin(i * 2.39996323) * math.sqrt(max(0.0, 1.0 - (-0.05 + 1.05 * ((i + 0.5) / 36.0)) ** 2)),
            -0.05 + 1.05 * ((i + 0.5) / 36.0),
        )
    ).normalized()
    for i in range(36)
)


def _strip_buried_pasture_faces(pb: PartBuilder) -> None:
    """
    Culls strictly invisible polygons on `SheepPasture_T*_Body` without altering a single
    visible surface, silhouette, color, or split normal:
      1. Flat `-Z` underside caps (`normal.z < -0.96`), which are 100% back-facing to every
         camera above `+16°` and hard-creased (`90° > 32°`) from vertical side walls.
      2. Faces whose entire surface (centroid + all inset corners + edge midpoints) lies
         strictly embedded inside another closed solid primitive (`back-face` hit or `<= 7.5cm` overlap).
    """
    import bmesh
    from mathutils.bvhtree import BVHTree

    pb.bm.verts.ensure_lookup_table()
    pb.bm.faces.ensure_lookup_table()
    pb.bm.normal_update()

    occ_faces = [
        f
        for f in pb.bm.faces
        if len(f.verts) >= 3
        and not pb.mat_names[f.material_index].startswith(("Mat_GroundNoOutline_", "Mat_Prop_Flame"))
    ]
    if len(occ_faces) < 4:
        return

    vmap: dict[int, int] = {}
    verts: list[Vector] = []
    polys: list[tuple[int, ...]] = []
    for f in occ_faces:
        p_idx = []
        for v in f.verts:
            vi = vmap.get(v.index)
            if vi is None:
                vi = len(verts)
                vmap[v.index] = vi
                verts.append(v.co.copy())
            p_idx.append(vi)
        polys.append(tuple(p_idx))

    bvh = BVHTree.FromPolygons(verts, polys, all_triangles=False)
    to_del = []
    flat_decal_prefixes = (
        "Mat_Prop_Flame",
        "Mat_GroundNoOutline_Path",
        "Mat_GroundNoOutline_Clover",
        "Mat_GroundNoOutline_Wildflower",
    )

    for f in pb.bm.faces:
        mname = pb.mat_names[f.material_index]
        if mname.startswith(flat_decal_prefixes):
            continue
        n = f.normal
        if n.length < 1e-6:
            continue
        if n.z < -0.96:
            to_del.append(f)
            continue
        pts = [v.co for v in f.verts]
        c = f.calc_center_median()
        samples = [c]
        n_pts = len(pts)
        for k, pt in enumerate(pts):
            samples.append(c * 0.10 + pt * 0.90)
            pt2 = pts[(k + 1) % n_pts]
            samples.append(c * 0.10 + (pt + pt2) * 0.45)

        exposed = False
        for sp in samples:
            orig = sp + n * 0.0018
            for d in _PASTURE_BURIED_DIRS:
                if d.dot(n) <= 0.08:
                    continue
                hit, hnorm, _, hdist = bvh.ray_cast(orig, d, 1.2)
                if hit is None or (hnorm.dot(d) < 0.0 and hdist > 0.075):
                    exposed = True
                    break
            if exposed:
                break
        if not exposed:
            to_del.append(f)

    if to_del:
        bmesh.ops.delete(pb.bm, geom=to_del, context="FACES")
        loose = [v for v in pb.bm.verts if not v.link_faces]
        if loose:
            bmesh.ops.delete(pb.bm, geom=loose, context="VERTS")
        pb.bm.verts.ensure_lookup_table()
        pb.bm.faces.ensure_lookup_table()


def _populate_se_universal_wool_stocks(
    cx: float,
    cy: float,
    z0: float,
    *,
    tier: int,
    seed: int,
) -> list[PartBuilder]:
    """
    Universal Front-SE wool bundle stockpile (`Stock_Primary_1..4`, `bake_ground_ao=False`):
      - `T1..T2`: `6` well-spaced fluffy cloud-tufted cinched wool bundles (`2 + 2 + 1 + 1`)
      - `T3..T4`: `7` well-spaced fluffy cloud-tufted cinched wool bundles (`2 + 2 + 2 + 1`)
      - `T5`:     `8` well-spaced fluffy cloud-tufted cinched wool bundles (`2 + 2 + 2 + 2`)
    Every bundle calls `canonical_goods.add_universal_wool_bundle(..., detailed=False)` directly
    with crisp breathing gaps so zero bundles interpenetrate or clip back/side crib rails.
    """
    stocks = create_isolated_stock_builders("Stock_Primary", 4, base_seed=seed)

    # Layer 1 (Base 2x2 grid oriented along X, shifted slightly toward open front-SE side)
    add_universal_wool_bundle(stocks[0], cx - 0.165, cy - 0.155, z0, yaw_deg=3.5, scale=0.84, detailed=False)
    add_universal_wool_bundle(stocks[0], cx + 0.210, cy - 0.145, z0, yaw_deg=-4.5, scale=0.84, detailed=False)
    add_universal_wool_bundle(stocks[1], cx - 0.160, cy + 0.132, z0, yaw_deg=-3.5, scale=0.84, detailed=False)
    add_universal_wool_bundle(stocks[1], cx + 0.208, cy + 0.136, z0, yaw_deg=5.0, scale=0.84, detailed=False)

    # Layer 2 (Crossed along Y at z0 + 0.205 bridging front & back rows cleanly)
    if tier <= 2:
        # 6 total bundles across 4 additive stages (2 + 2 + 1 + 1)
        add_universal_wool_bundle(stocks[2], cx - 0.122, cy - 0.008, z0 + 0.205, yaw_deg=87.0, scale=0.82, detailed=False)
        add_universal_wool_bundle(stocks[3], cx + 0.168, cy - 0.002, z0 + 0.205, yaw_deg=-88.0, scale=0.82, detailed=False)
    elif tier <= 4:
        # 7 total bundles across 4 additive stages (2 + 2 + 2 + 1)
        add_universal_wool_bundle(stocks[2], cx - 0.122, cy - 0.010, z0 + 0.205, yaw_deg=88.0, scale=0.82, detailed=False)
        add_universal_wool_bundle(stocks[2], cx + 0.168, cy - 0.004, z0 + 0.205, yaw_deg=-87.0, scale=0.82, detailed=False)
        add_universal_wool_bundle(stocks[3], cx + 0.022, cy - 0.008, z0 + 0.402, yaw_deg=4.0, scale=0.80, detailed=False)
    else:
        # 8 total bundles across 4 additive stages (2 + 2 + 2 + 2 orthogonal crib stack)
        add_universal_wool_bundle(stocks[2], cx - 0.122, cy - 0.010, z0 + 0.205, yaw_deg=88.0, scale=0.82, detailed=False)
        add_universal_wool_bundle(stocks[2], cx + 0.168, cy - 0.004, z0 + 0.205, yaw_deg=-87.0, scale=0.82, detailed=False)
        add_universal_wool_bundle(stocks[3], cx + 0.022, cy - 0.130, z0 + 0.400, yaw_deg=3.0, scale=0.80, detailed=False)
        add_universal_wool_bundle(stocks[3], cx + 0.022, cy + 0.124, z0 + 0.400, yaw_deg=-4.0, scale=0.80, detailed=False)

    return stocks


def _add_se_bare_wool_stocks_t1(cx: float = 1.38, cy: float = -1.38, seed: int = 860) -> list[PartBuilder]:
    """Open SE South-Corner bare-dirt wool bay holding 6 plump `Stock_Primary_1..4` universal wool bundles."""
    return _populate_se_universal_wool_stocks(cx, cy, 0.015, tier=1, seed=seed)


def build_sheep_pasture_t1(out_dir: str) -> AssetExportRecord:
    """
    T1 (Lv.1, Locked Option 2): Humble open-sky grass-base paddock with canonical twin-rail fence
    notched cleanly around an open SE South-Corner Hauler wool bay, closed double-leaf wooden farm
    gate, tender staked oak sapling (foreshadowing later-level shade oak!) + 2-log hay corner,
    hollowed-log water trough, and 1 front wood torch.
    """
    clear_scene()
    pb = PartBuilder(seed=5801)
    fpb = PartBuilder(seed=5851)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    wool_xy = (1.38, -1.38)
    trough_xy = (1.40, 0.36)
    # Subtle organic worn-dirt patches ONLY at gate entry, SE wool bay, NW hay corner & East trough
    _add_organic_worn_dirt_patch(pb, -0.28, -1.72, 0.56, 0.28, yaw_deg=0.0, seed=5802, center_hex=DIRT_CENTER_A)
    _add_organic_worn_dirt_patch(pb, -0.28, -1.32, 0.48, 0.34, yaw_deg=4.0, seed=5803)
    _add_organic_worn_dirt_patch(pb, wool_xy[0], wool_xy[1], 0.58, 0.54, yaw_deg=5.0, seed=5804)
    _add_organic_worn_dirt_patch(pb, wool_xy[0], wool_xy[1] - 0.32, 0.44, 0.26, yaw_deg=0.0, seed=5807, center_hex=DIRT_CENTER_A)
    _add_organic_worn_dirt_patch(pb, -1.04, 1.04, 0.56, 0.48, yaw_deg=-8.0, seed=5805)
    _add_organic_worn_dirt_patch(pb, trough_xy[0], trough_xy[1], 0.38, 0.48, yaw_deg=3.0, seed=5806, center_hex="#8C7652")

    _add_fence_corner_tufts(pb, seed=5801)
    _add_notched_se_pasture_fence_t1(pb)
    _add_hollowed_log_water_trough_t1(pb, trough_xy[0], trough_xy[1])

    # Tender staked Lv.1 oak sapling + crisp 2-log ground hay feeder frame (fill lives in Trough_Feed_1..3!)
    _add_tiny_oak_sapling_t1(pb, fpb, -1.34, 1.34)
    pb.add_round_log((-1.30, 0.72, 0.045), (-0.66, 0.72, 0.045), 0.045, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=6)
    pb.add_round_log((-0.68, 0.72, 0.045), (-0.68, 1.24, 0.045), 0.045, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=6)

    tf1, tf2, tf3 = PartBuilder(seed=5881), PartBuilder(seed=5882), PartBuilder(seed=5883)
    fcx, fcy, fcz = -0.99, 1.06, 0.014
    add_universal_wheat_bale(tf1, -0.05, -0.10, 0.0, length=0.39, width=0.21, height=0.15, yaw_deg=6.0, color_idx=0)
    tf1.add_box((-0.18, -0.18, 0.005), (0.28, 0.044, 0.012), "Mat_Prop_Wheat", HAY_BALE_TONES[1], rot_deg=(0, 0, 18.0))
    add_universal_wheat_bale(tf2, 0.05, 0.14, 0.0, length=0.39, width=0.21, height=0.16, yaw_deg=-10.0, color_idx=1)
    tf2.add_box((0.15, -0.18, 0.005), (0.25, 0.044, 0.012), "Mat_Prop_Wheat", HAY_BALE_TONES[2], rot_deg=(0, 0, -22.0))
    add_universal_wheat_bale(tf3, 0.00, 0.02, 0.145, length=0.36, width=0.20, height=0.14, yaw_deg=4.0, color_idx=2)

    sockets["light_lantern_01"] = add_canonical_wood_torch(pb, em, 0.42, -1.89, scale=0.86)
    stocks = _add_se_bare_wool_stocks_t1(wool_xy[0], wool_xy[1], seed=860)

    clamp_pb_footprint(pb, 1.96, 1.96)
    clamp_pb_footprint(fpb, 1.94, 1.94)
    _strip_buried_pasture_faces(pb)
    pb.to_object("SheepPasture_T1_Body", smooth_angle_deg=30.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.84, bake_ground_ao=True)
    em.to_object("sheep_pasture_t1_Emissive")
    finalize_stock_builders(stocks, "Stock_Primary")
    for k, tf_pb in enumerate((tf1, tf2, tf3), start=1):
        tf_pb.to_object(f"Trough_Feed_{k}", location=(fcx, fcy, fcz), smooth_angle_deg=32.0, bake_ground_ao=False)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "sheep_pasture_t1", "building", footprint=(4, 4))


# ---------------------------------------------------------------------------
# Unified T2..T5 Open Pastoral Sheep Meadow:
#   - Notched `±1.75u` perimeter (wood fence T2-T3 -> low mossy stone + twin rails T4 ->
#     ankle/knee-high 0.44u Cotswold dry-stone wall + 0.56u oak rail T5; ZERO high walls!)
#   - Closed front pasture gate across `[-0.78, +0.22]` at `y = -1.75` (ZERO overhead lintel/arch!)
#   - Very small, low, 100% open-sided 4-post golden-thatch hay-feeder shelter in NW corner
#     (`z_peak = 1.14..1.36u`, footprint `<= 1.04x0.90u`, ZERO barn walls!)
#   - East low drinking water trough (`x ~ +1.38, y ~ +0.34`)
#   - Rear-NE leafy pasture oak (`x ~ +1.34, y ~ +1.34`) growing from staked sapling -> shady meadow oak
#   - Open-sky front-SE wool collection bay (`(+1.38, -1.38)`, `Stock_Primary_1..4`)
# ---------------------------------------------------------------------------

_COTSWOLD_STONE_TONES = ("#C6B79B", "#B6A78D", "#D2C4A9", "#9E9587", "#AEA18B")
_COTSWOLD_MORTAR = "#7A7061"
_PASTURE_MOSS_TONES = ("#5C9240", "#4B7C37", "#6EA348")
_PASTURE_THATCH_TONES = ("#E8BF5A", "#DCAD48", "#F1CC6B", "#CFA03D")
_PASTURE_OAK_CLUSTERS = ("#2F6B3E", "#438942", "#55A346", "#8ED14B")
_PASTURE_OAK_GRADIENT = ("#2F6B3E", "#55A346", "#8ED14B")


def _add_pasture_earth_patch(
    pb: PartBuilder,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    *,
    yaw_deg: float = 0.0,
    seed: int = 1,
    center_hex: str = "#A7895A",
) -> None:
    """Warm grounded earth decal directly under structures (zero green fringe on transparent UI thumbs)."""
    _add_organic_worn_dirt_patch(
        pb,
        cx,
        cy,
        rx,
        ry,
        yaw_deg=yaw_deg,
        seed=seed,
        center_hex=center_hex,
        edge_hex="#927B53",
    )


def _add_pasture_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    post_xy: tuple[float, float],
    *,
    arm_dir: tuple[float, float] = (0.0, -1.0),
    post_h: float = 0.96,
    scale: float = 0.80,
    iron_post: bool = False,
    brass_hood: bool = False,
    z_base: float = 0.0,
) -> tuple[float, float, float]:
    """Low cozy fencepost/gatepost lantern kept strictly inside ±1.95u plot bounds."""
    px, py = post_xy
    mat = "Mat_Prop_Iron" if iron_post else "Mat_Arch_Timber"
    col = IRON_DARK if iron_post else DARK_OAK
    h_span = max(0.16, post_h - z_base)
    pb.add_box((px, py, z_base + h_span * 0.5), (0.072, 0.072, h_span), mat, col)
    dx, dy = arm_dir
    dlen = max(1e-4, math.hypot(dx, dy))
    ux, uy = dx / dlen, dy / dlen
    cx, cy = px + ux * 0.115, py + uy * 0.115
    cz = post_h - 0.15
    pb.add_beam_between((px, py, post_h - 0.035), (cx, cy, post_h - 0.035), 0.030, 0.030, "Mat_Prop_Iron", IRON_DARK, bevel=0.0)
    return _add_lantern_clean(pb, em, (cx, cy, cz), iron_hex=(GOLD_BRASS if brass_hood else IRON_DARK), scale=scale)


def _add_pasture_option2a_fence_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    n_spans: int = 4,
    include_start: bool = True,
    include_end: bool = True,
) -> None:
    """
    Exact 1:1 visual match to `wood_fence_kit.py` Option 2A (tapered bark posts `h=0.72u`,
    pale cut tops, hemp lashings & twin peeled honey-cedar round rails at `0.25u` & `0.52u`)
    without hidden buried end-cap discs inside posts/underground.
    """
    from wood_fence_kit import (
        FENCE_CUT_HEX,
        FENCE_POST_HEIGHT,
        FENCE_POST_RADIUS_BOT,
        FENCE_POST_RADIUS_TOP,
        FENCE_RAIL_HIGH_R,
        FENCE_RAIL_LOW_R,
        FENCE_ROPE_ALT_HEX,
        FENCE_ROPE_HEX,
    )

    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    span_len = math.hypot(dx, dy)
    if span_len < 0.08:
        return
    ang = math.degrees(math.atan2(dy, dx))
    mx, my = 0.5 * (x0 + x1), 0.5 * (y0 + y1)

    for i in range(n_spans + 1):
        if i == 0 and not include_start:
            continue
        if i == n_spans and not include_end:
            continue
        t = i / n_spans
        px, py = x0 + dx * t, y0 + dy * t
        post_faces = pb.add_frustum(
            (px, py, FENCE_POST_HEIGHT * 0.5),
            FENCE_POST_RADIUS_BOT,
            FENCE_POST_RADIUS_TOP,
            FENCE_POST_HEIGHT,
            7,
            "Mat_Prop_Log",
            FENCE_POST_HEX,
        )
        cut_cid = pb._color_id(FENCE_CUT_HEX)
        for pf in post_faces:
            if pf.normal.z > 0.9:
                pf[pb.color_layer] = cut_cid
        for rz, rcol, tilt in (
            (FENCE_RAIL_LOW_Z, FENCE_ROPE_HEX, 11.0),
            (FENCE_RAIL_HIGH_Z, FENCE_ROPE_ALT_HEX, -11.0),
        ):
            pb.add_frustum(
                (px, py, rz),
                FENCE_POST_RADIUS_BOT + 0.006,
                FENCE_POST_RADIUS_BOT + 0.006,
                0.032,
                6,
                "Mat_Prop_Rope",
                rcol,
                rot_deg=(tilt, 0.0, 15.0),
            )

    for rz, rr, rcol in (
        (FENCE_RAIL_LOW_Z, FENCE_RAIL_LOW_R, FENCE_RAIL_LOW_HEX),
        (FENCE_RAIL_HIGH_Z, FENCE_RAIL_HIGH_R, FENCE_RAIL_HIGH_HEX),
    ):
        pb.add_frustum(
            (mx, my, rz),
            rr,
            rr,
            span_len,
            7,
            "Mat_Arch_Timber",
            rcol,
            rot_deg=(0.0, 90.0, ang),
        )


def _add_stone_attached_moss(
    pb: PartBuilder,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    idx: int = 0,
) -> None:
    """Soft moss cushion strictly embedded onto stonework (never floating in open grass)."""
    pb.add_smooth_ellipsoid(
        center,
        radii,
        "Mat_Rock_Moss",
        _PASTURE_MOSS_TONES[idx % len(_PASTURE_MOSS_TONES)],
        u_segs=4,
        v_segs=2,
        wobble=0.12,
        flatten_bottom=0.45,
    )


def _add_low_closed_pasture_gate(
    pb: PartBuilder,
    *,
    tier: int,
    x0: float = -0.78,
    x1: float = 0.22,
    y: float = -1.75,
) -> None:
    """
    Closed double-leaf rustic village pasture gate across `x in [-0.78, +0.22], y = -1.75`
    with ZERO overhead lintel and ZERO stone arch across all tiers T2..T5!
    """
    xm = 0.5 * (x0 + x1)
    for pi, (px, sgn) in enumerate(((x0, 1.0), (x1, -1.0))):
        if tier == 2:
            # Option 1A wood_gate hewn timber gateposts + low side knee brace
            pb.add_box((px, y, 0.40), (0.128, 0.128, 0.80), "Mat_Arch_Timber", FENCE_POST_HEX, bevel=0.010)
            pb.add_box((px, y, 0.818), (0.150, 0.150, 0.038), "Mat_Arch_Timber", FENCE_CAP_HEX, bevel=0.008)
            pb.add_beam_between((px + sgn * 0.16, y, 0.52), (px, y, 0.72), 0.038, 0.038, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0)
        elif tier == 3:
            # Sturdy chamfered oak gateposts w/ riverstone foot collar (no lintel!)
            pb.add_frustum((px, y, 0.055), 0.125, 0.105, 0.11, 6, "Mat_Arch_Stone", RIVERSTONE_COURSES[pi % 2])
            pb.add_box((px, y, 0.43), (0.136, 0.136, 0.84), "Mat_Arch_Timber", DARK_OAK, bevel=0.012)
            pb.add_frustum((px, y, 0.875), 0.098, 0.024, 0.055, 4, "Mat_Arch_Timber", HONEY_TIMBER, phase_rad=math.pi / 4.0)
        elif tier == 4:
            # Low mossy fieldstone base + chamfered dark-oak upper gatepost (z_top ~ 0.84u)
            pb.add_box((px, y, 0.16), (0.23, 0.23, 0.32), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[pi % 3], bevel=0.014)
            pb.add_box((px, y, 0.335), (0.255, 0.255, 0.042), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[2], bevel=0.010)
            _add_stone_attached_moss(pb, (px - sgn * 0.07, y - 0.08, 0.352), (0.052, 0.040, 0.022), pi)
            pb.add_box((px, y, 0.58), (0.128, 0.128, 0.46), "Mat_Arch_Timber", DARK_OAK, bevel=0.010)
            pb.add_box((px, y, 0.825), (0.152, 0.152, 0.038), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.008)
        else:
            # T5 Low mossy Cotswold dry-stone gateposts (exact z_top = 0.78u, ZERO overhead arch!)
            _add_box_trimmed(pb, (px, y, 0.06), (0.29, 0.29, 0.12), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[3])
            _add_box_trimmed(pb, (px, y, 0.38), (0.25, 0.25, 0.56), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[0], keep_top=False)
            for ci, cz in enumerate((0.20, 0.38, 0.55)):
                _add_box_trimmed(
                    pb,
                    (px + (0.012 if ci % 2 == 0 else -0.012), y, cz),
                    (0.265, 0.262, 0.13),
                    "Mat_Arch_Stone",
                    _COTSWOLD_STONE_TONES[(pi + ci) % len(_COTSWOLD_STONE_TONES)],
                    keep_top=False,
                )
            _add_box_trimmed(pb, (px, y, 0.69), (0.285, 0.285, 0.052), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[1], keep_top=False)
            _add_box_trimmed(pb, (px, y, 0.748), (0.310, 0.310, 0.064), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[2], keep_top=True)
            _add_stone_attached_moss(pb, (px - sgn * 0.08, y - 0.08, 0.778), (0.062, 0.048, 0.024), pi)
            _add_stone_attached_moss(pb, (px + sgn * 0.09, y - 0.11, 0.125), (0.058, 0.044, 0.024), pi + 1)

    # Closed double-leaf wooden / oak-and-iron gate doors meeting cleanly at xm
    inset = 0.085 if tier <= 3 else (0.105 if tier == 4 else 0.135)
    for lx0, lx1, diag_up in ((x0 + inset, xm - 0.016, True), (xm + 0.016, x1 - inset, False)):
        lm = 0.5 * (lx0 + lx1)
        lw = lx1 - lx0
        stile_col = FENCE_POST_HEX if tier == 2 else DARK_OAK
        for sx in (lx0, lx1):
            pb.add_box((sx, y, 0.35), (0.050, 0.050, 0.54), "Mat_Arch_Timber", stile_col, bevel=0.005)
        if tier <= 3:
            r_cols = (FENCE_RAIL_LOW_HEX, FENCE_RAIL_HIGH_HEX, FENCE_RAIL_HIGH_HEX) if tier == 2 else (HONEY_TIMBER, HONEY_TIMBER, DARK_OAK)
            for rz, col in zip((0.15, 0.36, 0.56), r_cols):
                pb.add_box((lm, y, rz), (lw, 0.042, 0.060), "Mat_Arch_Timber", col, bevel=0.005)
            pa = (lx0 + 0.02, y, 0.16 if diag_up else 0.55)
            pb_pt = (lx1 - 0.02, y, 0.55 if diag_up else 0.16)
            pb.add_beam_between(pa, pb_pt, 0.034, 0.042, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.003)
            if tier == 3:
                # Cross-braced X oak pasture gate
                pa2 = (lx0 + 0.02, y, 0.55 if diag_up else 0.16)
                pb2 = (lx1 - 0.02, y, 0.16 if diag_up else 0.55)
                pb.add_beam_between(pa2, pb2, 0.030, 0.038, "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.003)
        else:
            # T4-T5 Carved honey-oak lower panel + dark-oak rails + wrought-iron vertical spindles
            _add_box_trimmed(pb, (lm, y, 0.21), (lw - 0.02, 0.036, 0.20), "Mat_Arch_Timber", HONEY_TIMBER, keep_top=False, keep_ends_x=False)
            for rz in (0.11, 0.32, 0.58):
                pb.add_box((lm, y, rz), (lw, 0.048, 0.052), "Mat_Arch_Timber", DARK_OAK, bevel=0.005)
            for bi in range(3):
                bx = lx0 + 0.08 + bi * ((lw - 0.16) / 2.0)
                _add_box_trimmed(pb, (bx, y, 0.45), (0.022, 0.022, 0.24), "Mat_Prop_Iron", IRON_DARK, keep_top=False)

    # Wrought-iron strap hinges & central drop-latch
    hinge_off = 0.085 if tier <= 3 else (0.105 if tier == 4 else 0.14)
    for px, sgn in ((x0, 1.0), (x1, -1.0)):
        for hz in (0.17, 0.53):
            pb.add_box((px + sgn * hinge_off, y - 0.028, hz), (0.11, 0.016, 0.032), "Mat_Prop_Iron", IRON_DARK)
    pb.add_box((xm, y - 0.032, 0.45), (0.17, 0.022, 0.044), "Mat_Prop_Iron", IRON_DARK, bevel=0.003)
    if tier >= 5:
        pb.add_frustum((xm, y - 0.046, 0.45), 0.026, 0.026, 0.014, 6, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(90.0, 0.0, 0.0))


def _add_t4_mossy_stone_twin_rail_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    n_spans: int,
    include_start: bool = True,
    include_end: bool = True,
    seed: int = 410,
) -> None:
    """
    T4 Cozy village low mossy fieldstone base (`h = 0.22u`) topped with twin honey-cedar
    split rails (`z_top = 0.62u`) and chamfered dark-oak posts.
    """
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    length = math.hypot(dx, dy)
    if length < 0.08:
        return
    yaw = math.degrees(math.atan2(dy, dx))
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    rng = random.Random(seed)

    # Low warm fieldstone base (`h = 0.22u`) with individual coping stones & attached moss tufts
    pb.add_box((cx, cy, 0.095), (length, 0.165, 0.19), "Mat_Arch_Stone", _COTSWOLD_MORTAR, rot_deg=(0.0, 0.0, yaw))
    n_blocks = max(2, int(round(length / 0.58)))
    seg_l = length / n_blocks
    ux, uy = dx / length, dy / length
    nx_perp, ny_perp = -uy, ux
    for bi in range(n_blocks):
        t = (bi + 0.5) / n_blocks
        bx, by = x0 + dx * t, y0 + dy * t
        pb.add_box(
            (bx, by, 0.10),
            (seg_l * 0.94, 0.195, 0.18),
            "Mat_Arch_Stone",
            _COTSWOLD_STONE_TONES[(bi + seed) % len(_COTSWOLD_STONE_TONES)],
            rot_deg=(0.0, 0.0, yaw),
        )
        pb.add_box(
            (bx, by, 0.202),
            (seg_l * 0.92, 0.215, 0.036),
            "Mat_Arch_Stone",
            _COTSWOLD_STONE_TONES[(bi + 2) % len(_COTSWOLD_STONE_TONES)],
            rot_deg=(0.0, 0.0, yaw),
        )
        if bi % 3 == 0:
            side = 1.0 if (bi % 2 == 0) else -1.0
            _add_stone_attached_moss(
                pb,
                (bx + nx_perp * 0.055 * side, by + ny_perp * 0.055 * side, 0.222),
                (0.058, 0.042, 0.020),
                bi,
            )

    # Twin honey-cedar split rails (`z = 0.39u` and `z = 0.58u`, so `z_top = 0.62u`!)
    for rz, rcol in ((0.39, FENCE_RAIL_LOW_HEX), (0.58, FENCE_RAIL_HIGH_HEX)):
        pb.add_box(
            (cx, cy, rz),
            (length, 0.056, 0.076),
            "Mat_Arch_Timber",
            rcol,
            rot_deg=(0.0, 0.0, yaw),
        )

    # Sturdy dark-oak posts rising cleanly through low fieldstone collars
    for pi in range(n_spans + 1):
        if pi == 0 and not include_start:
            continue
        if pi == n_spans and not include_end:
            continue
        t = pi / n_spans
        px, py = x0 + dx * t, y0 + dy * t
        pb.add_box((px, py, 0.125), (0.23, 0.23, 0.25), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[(pi + 1) % len(_COTSWOLD_STONE_TONES)])
        pb.add_box((px, py, 0.44), (0.106, 0.106, 0.42), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((px, py, 0.662), (0.128, 0.128, 0.032), "Mat_Arch_Timber", HONEY_TIMBER)
        if rng.random() < 0.32:
            _add_stone_attached_moss(pb, (px + 0.07, py - 0.07, 0.252), (0.048, 0.040, 0.018), pi)


def _add_box_trimmed(
    pb: PartBuilder,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    mat_name: str,
    hex_color: str,
    *,
    rot_deg: tuple[float, float, float] = (0.0, 0.0, 0.0),
    keep_top: bool = True,
    keep_ends_x: bool = True,
) -> None:
    """Exact `pb.add_box` geometry omitting strictly buried `-Z` bottom and optional covered `+Z` / `±X` faces."""
    from kit import make_transform

    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    verts = (
        (-hx, -hy, -hz),
        (hx, -hy, -hz),
        (hx, hy, -hz),
        (-hx, hy, -hz),
        (-hx, -hy, hz),
        (hx, -hy, hz),
        (hx, hy, hz),
        (-hx, hy, hz),
    )
    faces: list[tuple[int, int, int, int]] = [
        (0, 1, 5, 4),  # -Y front
        (2, 3, 7, 6),  # +Y back
    ]
    if keep_top:
        faces.append((4, 5, 6, 7))
    if keep_ends_x:
        faces.append((1, 2, 6, 5))
        faces.append((3, 0, 4, 7))
    pb.add_solid(verts, faces, mat_name, hex_color, xform=make_transform(center, rot_deg))


def _add_t5_cotswold_drystone_pastoral_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    n_spans: int,
    include_start: bool = True,
    include_end: bool = True,
    seed: int = 510,
) -> None:
    """
    T5 Storybook ankle/knee-high mossy Cotswold dry-stone pastoral wall (`wall_h = 0.44u` ONLY —
    warm weathered buff/slate fieldstones with green moss tufts and a single low dark-oak cap rail
    at `z = 0.56u`, NEVER high castle walls!).
    """
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    length = math.hypot(dx, dy)
    if length < 0.08:
        return
    yaw = math.degrees(math.atan2(dy, dx))
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    ux, uy = dx / length, dy / length
    nx_perp, ny_perp = -uy, ux

    # Recessed warm dry-stone mortar core (`h = 0.40u`, top & ends buried under coping/piers)
    _add_box_trimmed(
        pb, (cx, cy, 0.20), (length, 0.175, 0.40),
        "Mat_Arch_Stone", _COTSWOLD_MORTAR, rot_deg=(0.0, 0.0, yaw),
        keep_top=False, keep_ends_x=False,
    )

    # Two warm staggered dry-stone fieldstone courses + flat rustic coping stones (`wall_h = 0.44u`)
    n_stones = max(1, int(round(length / 1.05)))
    for ci, (zc, hc, stagger) in enumerate(((0.10, 0.18, 0.0), (0.28, 0.17, 0.28))):
        for si in range(n_stones):
            t0 = max(0.0, (si + stagger) / n_stones)
            t1 = min(1.0, (si + 1.0 + stagger) / n_stones)
            if t1 - t0 < 0.08:
                continue
            tm = 0.5 * (t0 + t1)
            sl = (t1 - t0) * length
            sx, sy = x0 + dx * tm, y0 + dy * tm
            _add_box_trimmed(
                pb,
                (sx, sy, zc),
                (sl * 0.94, 0.215 - ci * 0.010, hc),
                "Mat_Arch_Stone",
                _COTSWOLD_STONE_TONES[(si * 2 + ci + seed) % len(_COTSWOLD_STONE_TONES)],
                rot_deg=(0.0, 0.0, yaw),
                keep_top=(ci == 0),
                keep_ends_x=(n_stones > 1),
            )

    n_caps = max(1, int(round(length / 0.88)))
    cap_l = length / n_caps
    for ki in range(n_caps):
        t = (ki + 0.5) / n_caps
        kx, ky = x0 + dx * t, y0 + dy * t
        _add_box_trimmed(
            pb,
            (kx, ky, 0.408),
            (cap_l * 0.93, 0.238, 0.064),
            "Mat_Arch_Stone",
            _COTSWOLD_STONE_TONES[(ki + 2) % len(_COTSWOLD_STONE_TONES)],
            rot_deg=(0.0, 0.0, yaw),
            keep_top=True,
            keep_ends_x=(n_caps > 1),
        )
        if ki % 3 == 1:
            side = 1.0 if (ki % 2 == 1) else -1.0
            _add_stone_attached_moss(
                pb,
                (kx + nx_perp * 0.06 * side, ky + ny_perp * 0.06 * side, 0.442),
                (0.064, 0.046, 0.022),
                ki + seed,
            )

    # Single low dark-oak pastoral cap rail at `z = 0.56u` held on short oak saddle blocks
    _add_box_trimmed(
        pb,
        (cx, cy, 0.56),
        (length, 0.060, 0.056),
        "Mat_Arch_Timber",
        DARK_OAK,
        rot_deg=(0.0, 0.0, yaw),
        keep_top=True,
        keep_ends_x=False,
    )

    for pi in range(n_spans + 1):
        if pi == 0 and not include_start:
            continue
        if pi == n_spans and not include_end:
            continue
        t = pi / n_spans
        px, py = x0 + dx * t, y0 + dy * t
        # Low compact Cotswold stone pier (`z = 0.48u`) + short dark-oak rail post (`z = 0.60u`)
        _add_box_trimmed(pb, (px, py, 0.23), (0.245, 0.245, 0.46), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[(pi + 1) % len(_COTSWOLD_STONE_TONES)], keep_top=False)
        _add_box_trimmed(pb, (px, py, 0.472), (0.270, 0.270, 0.044), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[2], keep_top=True)
        _add_box_trimmed(pb, (px, py, 0.548), (0.095, 0.095, 0.12), "Mat_Arch_Timber", DARK_OAK, keep_top=True)
        if pi % 3 == 0:
            _add_stone_attached_moss(pb, (px - 0.08, py - 0.08, 0.032), (0.058, 0.048, 0.024), pi + 1)


def _add_notched_se_pasture_perimeter(pb: PartBuilder, *, tier: int) -> None:
    """
    Notched `±1.75u` pasture perimeter jogging cleanly inward around the open front-SE wool bay
    (`x in [+0.68, +1.75], y in [-1.75, -0.68]`) with a low closed gate across `x in [-0.78, +0.22], y = -1.75`.
    """
    f_min, f_max = -1.75, 1.75
    nx, ny = 0.68, -0.68
    gx0, gx1 = -0.78, 0.22

    if tier <= 3:
        _add_pasture_option2a_fence_run(pb, (f_min, f_max), (f_max, f_max), n_spans=4, include_start=True, include_end=True)
        _add_pasture_option2a_fence_run(pb, (f_min, f_min), (f_min, f_max), n_spans=4, include_start=True, include_end=False)
        _add_pasture_option2a_fence_run(pb, (f_max, ny), (f_max, f_max), n_spans=3, include_start=True, include_end=False)
        _add_pasture_option2a_fence_run(pb, (nx, ny), (f_max, ny), n_spans=1, include_start=True, include_end=False)
        _add_pasture_option2a_fence_run(pb, (nx, f_min), (nx, ny), n_spans=1, include_start=True, include_end=False)
        _add_pasture_option2a_fence_run(pb, (f_min, f_min), (gx0, f_min), n_spans=1, include_start=False, include_end=False)
        _add_pasture_option2a_fence_run(pb, (gx1, f_min), (nx, f_min), n_spans=1, include_start=False, include_end=False)
        if tier == 3:
            # Subtle riverstone foot collars at outer corner posts for T3 pastoral craft
            for cx_p, cy_p in ((f_min, f_max), (f_max, f_max), (f_min, f_min), (nx, ny)):
                pb.add_frustum((cx_p, cy_p, 0.042), 0.115, 0.092, 0.084, 6, "Mat_Arch_Stone", RIVERSTONE_COURSES[0])
    elif tier == 4:
        _add_t4_mossy_stone_twin_rail_run(pb, (f_min, f_max), (f_max, f_max), n_spans=4, include_start=True, include_end=True, seed=411)
        _add_t4_mossy_stone_twin_rail_run(pb, (f_min, f_min), (f_min, f_max), n_spans=4, include_start=True, include_end=False, seed=412)
        _add_t4_mossy_stone_twin_rail_run(pb, (f_max, ny), (f_max, f_max), n_spans=3, include_start=True, include_end=False, seed=413)
        _add_t4_mossy_stone_twin_rail_run(pb, (nx, ny), (f_max, ny), n_spans=1, include_start=True, include_end=False, seed=414)
        _add_t4_mossy_stone_twin_rail_run(pb, (nx, f_min), (nx, ny), n_spans=1, include_start=True, include_end=False, seed=415)
        _add_t4_mossy_stone_twin_rail_run(pb, (f_min, f_min), (gx0, f_min), n_spans=1, include_start=False, include_end=False, seed=416)
        _add_t4_mossy_stone_twin_rail_run(pb, (gx1, f_min), (nx, f_min), n_spans=1, include_start=False, include_end=False, seed=417)
    else:
        _add_t5_cotswold_drystone_pastoral_run(pb, (f_min, f_max), (f_max, f_max), n_spans=4, include_start=True, include_end=True, seed=511)
        _add_t5_cotswold_drystone_pastoral_run(pb, (f_min, f_min), (f_min, f_max), n_spans=4, include_start=True, include_end=False, seed=512)
        _add_t5_cotswold_drystone_pastoral_run(pb, (f_max, ny), (f_max, f_max), n_spans=3, include_start=True, include_end=False, seed=513)
        _add_t5_cotswold_drystone_pastoral_run(pb, (nx, ny), (f_max, ny), n_spans=1, include_start=True, include_end=False, seed=514)
        _add_t5_cotswold_drystone_pastoral_run(pb, (nx, f_min), (nx, ny), n_spans=1, include_start=True, include_end=False, seed=515)
        _add_t5_cotswold_drystone_pastoral_run(pb, (f_min, f_min), (gx0, f_min), n_spans=1, include_start=False, include_end=False, seed=516)
        _add_t5_cotswold_drystone_pastoral_run(pb, (gx1, f_min), (nx, f_min), n_spans=1, include_start=False, include_end=False, seed=517)

    _add_low_closed_pasture_gate(pb, tier=tier, x0=gx0, x1=gx1, y=f_min)


def _add_mini_thatch_gable_roof(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    *,
    z_eave: float,
    z_peak_total: float,
    overhang: float = 0.085,
    timber_hex: str = DARK_OAK,
    n_courses: int = 2,
    with_moss: bool = False,
) -> None:
    """
    Cute, plump, compact 2-slope pitched golden-thatch mini-roof for the open-sided
    4-post hay-feeder shelter (`z_peak_total` includes top of bundled reed ridge roll!).
    """
    rx0, rx1 = x0 - overhang, x1 + overhang
    ey0, ey1 = y0 - overhang, y1 + overhang
    cx = 0.5 * (rx0 + rx1)
    ym = 0.5 * (y0 + y1)
    span_x = rx1 - rx0
    z_ridge_deck = z_peak_total - 0.068

    d_faces = ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))
    for ey in (ey0, ey1):
        ep0 = Vector((rx0, ey, z_eave))
        ep1 = Vector((rx1, ey, z_eave))
        rp0 = Vector((rx0, ym, z_ridge_deck))
        rp1 = Vector((rx1, ym, z_ridge_deck))
        u_dir = (ep1 - ep0).normalized()
        v_dir = (rp0 - ep0).normalized()
        n_dir = u_dir.cross(v_dir).normalized()
        if n_dir.z < 0.0:
            n_dir = -n_dir

        # Thin warm timber sub-rafter deck (open underside, zero solid gable walls!)
        dn = -n_dir * 0.028
        pb.add_solid(
            (
                tuple(ep0 + dn), tuple(ep1 + dn), tuple(rp1 + dn), tuple(rp0 + dn),
                tuple(ep0), tuple(ep1), tuple(rp1), tuple(rp0),
            ),
            d_faces,
            "Mat_Arch_Timber",
            timber_hex,
        )

        # Plump stepped golden-straw thatch layers with soft rounded eave thickness
        for c in range(n_courses):
            t0 = (c / n_courses) * 0.88
            t1 = min(1.0, (c + 1.12) / n_courses)
            a0 = ep0.lerp(rp0, t0) + n_dir * (0.008 + c * 0.012)
            a1 = ep1.lerp(rp1, t0) + n_dir * (0.008 + c * 0.012)
            b0 = ep0.lerp(rp0, t1) + n_dir * (0.005 + c * 0.008)
            b1 = ep1.lerp(rp1, t1) + n_dir * (0.005 + c * 0.008)
            up_e = n_dir * 0.056
            up_t = n_dir * 0.036
            pb.add_solid(
                (
                    tuple(a0), tuple(a1), tuple(b1), tuple(b0),
                    tuple(a0 + up_e), tuple(a1 + up_e), tuple(b1 + up_t), tuple(b0 + up_t),
                ),
                d_faces,
                "Mat_Arch_Roof",
                _PASTURE_THATCH_TONES[c % len(_PASTURE_THATCH_TONES)],
                jitter=0.010,
            )

    # Open gable rafters & cute open king-post tie (airy see-through triangle, NO solid gable wall!)
    for gx in (x0, x1):
        pb.add_beam_between((gx, ey0 + 0.02, z_eave - 0.01), (gx, ym, z_ridge_deck + 0.01), 0.046, 0.052, "Mat_Arch_Timber", timber_hex, bevel=0.0)
        pb.add_beam_between((gx, ey1 - 0.02, z_eave - 0.01), (gx, ym, z_ridge_deck + 0.01), 0.046, 0.052, "Mat_Arch_Timber", timber_hex, bevel=0.0)
        pb.add_beam_between((gx, ym, z_eave), (gx, ym, z_ridge_deck), 0.038, 0.038, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0)

    # Bundled golden-straw ridge bolster + cinched twine/hazel straps (`z_top == z_peak_total`)
    r_bolster = 0.046
    z_bolster = z_peak_total - r_bolster
    pb.add_frustum(
        (cx, ym, z_bolster),
        r_bolster,
        r_bolster,
        span_x + 0.02,
        5,
        "Mat_Arch_Roof",
        "#E5B953",
        rot_deg=(0.0, 90.0, 0.0),
    )
    for tx in (rx0 + 0.14, cx, rx1 - 0.14):
        pb.add_frustum(
            (tx, ym, z_bolster),
            r_bolster + 0.006,
            r_bolster + 0.006,
            0.030,
            5,
            "Mat_Prop_Rope",
            timber_hex,
            rot_deg=(0.0, 90.0, 0.0),
        )

    if with_moss:
        _add_stone_attached_moss(pb, (rx0 + 0.16, ey0 + 0.10, z_eave + 0.068), (0.072, 0.052, 0.024), 0)
        _add_stone_attached_moss(pb, (rx1 - 0.18, ey1 - 0.10, z_eave + 0.068), (0.068, 0.050, 0.022), 2)


def _add_nw_thatch_hay_feeder(pb: PartBuilder, *, tier: int) -> None:
    """
    Very small, low, 100% open-sided 4-post golden-thatch hay-feeder shelter tucked in
    the rear-NW corner (`x in [-1.64, -0.60], y in [+0.73, +1.63]`, footprint `<= 1.04x0.90u`,
    `z_peak = 1.14 / 1.24 / 1.30 / 1.36u`, ZERO solid house walls, ZERO barn!).
    """
    cfg = {
        # tier: (x0, x1, y0, y1, z_eave, z_peak, overhang)
        2: (-1.48, -0.76, 0.88, 1.48, 0.78, 1.14, 0.080),
        3: (-1.50, -0.74, 0.86, 1.50, 0.84, 1.24, 0.085),
        4: (-1.51, -0.73, 0.85, 1.51, 0.88, 1.30, 0.090),
        5: (-1.52, -0.72, 0.84, 1.52, 0.92, 1.36, 0.095),
    }
    x0, x1, y0, y1, z_eave, z_peak, ovh = cfg[tier]
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d = x1 - x0, y1 - y0

    _add_pasture_earth_patch(pb, cx, cy, 0.54, 0.46, yaw_deg=-4.0, seed=5810 + tier)

    # Low grounding pad on T4-T5 (warm fieldstone / Cotswold stone curb, z <= 0.075u)
    z_floor = 0.0
    if tier == 4:
        pb.add_box((cx, cy, 0.028), (w + 0.14, d + 0.12, 0.056), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[1], bevel=0.014)
        _add_stone_attached_moss(pb, (x0 - 0.03, y0 - 0.02, 0.056), (0.055, 0.042, 0.020), 1)
        z_floor = 0.056
    elif tier >= 5:
        pb.add_box((cx, cy, 0.035), (w + 0.16, d + 0.14, 0.070), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[0], bevel=0.016)
        for sx_c, sy_c in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
            pb.add_box((sx_c, sy_c, 0.042), (0.17, 0.17, 0.084), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[2], bevel=0.012)
        _add_stone_attached_moss(pb, (x1 + 0.04, y0 - 0.03, 0.070), (0.058, 0.044, 0.022), 0)
        z_floor = 0.070

    # 4 slender open-air corner timber posts + perimeter eave plates (ALL 4 SIDES OPEN!)
    post_col = LOG_BARK if tier == 2 else (WARM_TIMBER if tier == 3 else DARK_OAK)
    for px in (x0, x1):
        for py in (y0, y1):
            if tier == 2:
                pb.add_frustum((px, py, 0.035), 0.085, 0.070, 0.07, 5, "Mat_Arch_Stone", RIVERSTONE_COURSES[0])
                pb.add_round_log((px, py, 0.06), (px, py, z_eave), 0.044, "Mat_Prop_Log", LOG_BARK, LOG_CUT_END, sides=6)
            else:
                if tier == 3:
                    pb.add_frustum((px, py, 0.04), 0.095, 0.078, 0.08, 6, "Mat_Arch_Stone", RIVERSTONE_COURSES[1])
                pw = 0.078 if tier == 3 else (0.086 if tier == 4 else 0.092)
                z_p0 = max(z_floor, 0.07 if tier == 3 else z_floor)
                pb.add_box((px, py, 0.5 * (z_p0 + z_eave)), (pw, pw, z_eave - z_p0), "Mat_Arch_Timber", post_col, bevel=0.008)

    # Clean eave ring beams + dainty corner knee-braces (`T3..T5`)
    beam_t = 0.054 if tier == 2 else 0.064
    for py in (y0, y1):
        pb.add_box((cx, py, z_eave - 0.028), (w + 0.06, beam_t, beam_t), "Mat_Arch_Timber", post_col, bevel=0.006)
    for px in (x0, x1):
        pb.add_box((px, cy, z_eave - 0.028), (beam_t, d + 0.06, beam_t), "Mat_Arch_Timber", post_col, bevel=0.006)

    if tier >= 3:
        br = 0.16 if tier == 3 else 0.19
        for py in (y0, y1):
            pb.add_beam_between((x0 + 0.02, py, z_eave - br), (x0 + br, py, z_eave - 0.03), 0.036, 0.036, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0)
            pb.add_beam_between((x1 - 0.02, py, z_eave - br), (x1 - br, py, z_eave - 0.03), 0.036, 0.036, "Mat_Arch_Timber", WARM_TIMBER, bevel=0.0)

    # Pitched 2-slope golden-thatch mini-roof
    _add_mini_thatch_gable_roof(
        pb,
        x0,
        x1,
        y0,
        y1,
        z_eave=z_eave,
        z_peak_total=z_peak,
        overhang=ovh,
        timber_hex=DARK_OAK if tier >= 3 else WARM_TIMBER,
        n_courses=(2 if tier == 2 else 3),
        with_moss=False,
    )

    # Central slatted wooden hay-manger / V-rack overflowing with bright golden hay!
    mw = 0.52 if tier == 2 else 0.56
    md = 0.28 if tier == 2 else 0.32
    if tier == 2:
        # Rustic crossed-stick V-hay-rack
        for dx in (-mw * 0.44, mw * 0.44):
            pb.add_beam_between((cx + dx, cy - 0.12, 0.02), (cx + dx, cy + 0.13, 0.46), 0.038, 0.038, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
            pb.add_beam_between((cx + dx, cy + 0.12, 0.02), (cx + dx, cy - 0.13, 0.46), 0.038, 0.038, "Mat_Arch_Timber", DARK_OAK, bevel=0.0)
        pb.add_box((cx, cy, 0.20), (mw, 0.18, 0.08), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.006)
        for sy, tilt in ((-0.11, 20.0), (0.11, -20.0)):
            pb.add_box((cx, cy + sy, 0.40), (mw + 0.04, 0.034, 0.042), "Mat_Arch_Timber", FENCE_RAIL_HIGH_HEX)
            for si in range(5):
                sx = cx - mw * 0.40 + si * (mw * 0.20)
                pb.add_box((sx, cy + sy * 0.72, 0.31), (0.026, 0.026, 0.22), "Mat_Arch_Timber", HONEY_TIMBER, rot_deg=(tilt, 0.0, 0.0))
    else:
        # T3-T5 Slatted timber (& carved stone curb at T5) hay-manger crib
        if tier >= 5:
            pb.add_box((cx, cy, z_floor + 0.075), (mw + 0.06, md + 0.04, 0.15), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[2], bevel=0.012)
            pb.add_box((cx, cy, z_floor + 0.175), (mw + 0.02, md, 0.07), "Mat_Arch_Timber", DARK_OAK, bevel=0.008)
        else:
            pb.add_box((cx, cy, z_floor + 0.10), (mw, md, 0.16), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.008)
            pb.add_box((cx, cy, z_floor + 0.185), (mw + 0.03, md + 0.03, 0.038), "Mat_Arch_Timber", DARK_OAK, bevel=0.006)
        for sx in (-mw * 0.46, mw * 0.46):
            for sy in (-md * 0.44, md * 0.44):
                _add_box_trimmed(pb, (cx + sx, cy + sy, z_floor + 0.25), (0.046, 0.046, 0.42), "Mat_Arch_Timber", DARK_OAK, keep_top=True)
        for sy in (-md * 0.44, md * 0.44):
            _add_box_trimmed(pb, (cx, cy + sy, z_floor + 0.44), (mw + 0.02, 0.038, 0.042), "Mat_Arch_Timber", HONEY_TIMBER, keep_top=True)
            for si in range(4):
                sx = cx - mw * 0.30 + si * (mw * 0.20)
                _add_box_trimmed(pb, (sx, cy + sy, z_floor + 0.31), (0.026, 0.026, 0.22), "Mat_Arch_Timber", FENCE_RAIL_HIGH_HEX, keep_top=False)

    # Dynamic 3-stage `Trough_Feed_1..3` builders (center-pivoted at manger `(cx, cy, z_bale)`, `bake_ground_ao=False`!)
    z_bale = 0.25 if tier == 2 else (z_floor + 0.25)
    tf1 = PartBuilder(seed=5880 + tier * 3)
    tf2 = PartBuilder(seed=5881 + tier * 3)
    tf3 = PartBuilder(seed=5882 + tier * 3)
    tf1.add_box((0.0, 0.0, 0.038), (0.36, 0.18, 0.072), "Mat_Prop_Wheat", HAY_BALE_TONES[1], bevel=0.012)
    add_universal_wheat_bale(tf2, 0.0, 0.0, 0.065, length=0.38, width=0.20, height=0.14, yaw_deg=3.0, color_idx=0)
    tf3.add_smooth_ellipsoid((0.0, 0.0, 0.205), (0.21, 0.125, 0.058), "Mat_Prop_Wheat", HAY_BALE_TONES[2], u_segs=7, v_segs=4, wobble=0.05)
    for ox, oy, wyaw in ((-0.12, -0.12, 18.0), (0.11, -0.13, -22.0)):
        tf3.add_box((ox, oy, 0.185), (0.20, 0.038, 0.026), "Mat_Prop_Wheat", HAY_BALE_TONES[2], rot_deg=(12.0, -8.0, wyaw))

    # T4-T5 tiny wooden milk-pail & pale mineral salt-lick block tucked right beside the front-west post
    if tier >= 4:
        bx, by = x0 + 0.04, y0 - 0.11
        pb.add_frustum((bx, by, 0.085), 0.068, 0.084, 0.17, 7, "Mat_Prop_Wood", HONEY_TIMBER)
        pb.add_frustum((bx, by, 0.13), 0.080, 0.080, 0.018, 7, "Mat_Prop_Iron", IRON_DARK)
        # Mineral salt block on tiny cedar block beside front-east post
        sx_b, sy_b = x1 - 0.14, y0 - 0.02
        pb.add_box((sx_b, sy_b, z_floor + 0.03), (0.13, 0.13, 0.06), "Mat_Arch_Timber", DARK_OAK, bevel=0.006)
        pb.add_box((sx_b, sy_b, z_floor + 0.105), (0.10, 0.10, 0.095), "Mat_Prop_Stone", "#EAD6CB", bevel=0.014, rot_deg=(0.0, 0.0, 12.0))
    return ((cx, cy, z_bale), (tf1, tf2, tf3))


def _add_pasture_water_trough(
    pb: PartBuilder,
    x: float = 1.38,
    y: float = 0.34,
    *,
    tier: int = 2,
) -> None:
    """Low East-side drinking water trough (`x ~ +1.38, y ~ +0.34`) evolving organically across T2..T5."""
    _add_pasture_earth_patch(pb, x, y, 0.36, 0.46, yaw_deg=2.0, seed=5830 + tier, center_hex="#8C7652")
    if tier == 2:
        # Hewn honey-timber water trough on notched log skids w/ iron bands
        for sy in (-0.25, 0.25):
            pb.add_round_log((x - 0.20, y + sy, 0.045), (x + 0.20, y + sy, 0.045), 0.046, "Mat_Prop_Log", DARK_OAK, LOG_CUT_END, sides=6)
        pb.add_box((x, y, 0.13), (0.38, 0.74, 0.14), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.012)
        for sx in (-0.16, 0.16):
            pb.add_box((x + sx, y, 0.23), (0.058, 0.74, 0.10), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.008)
        for sy in (-0.34, 0.34):
            pb.add_box((x, y + sy, 0.23), (0.28, 0.058, 0.10), "Mat_Arch_Timber", WARM_TIMBER, bevel=0.008)
        for by in (-0.22, 0.22):
            pb.add_box((x, y + by, 0.18), (0.40, 0.030, 0.18), "Mat_Prop_Iron", IRON_DARK)
        pb.add_box((x, y, 0.245), (0.27, 0.62, 0.032), "Mat_Prop_Water", WATER_BLUE)
        pb.add_box((x - 0.02, y + 0.06, 0.263), (0.07, 0.20, 0.005), "Mat_Prop_Water", "#79CFE0")
    elif tier == 3:
        # Riverstone-curbed honey-timber water trough
        for sy in (-0.36, -0.12, 0.12, 0.36):
            for sx in (-0.20, 0.20):
                pb.add_smooth_ellipsoid(
                    (x + sx, y + sy, 0.065),
                    (0.075, 0.095, 0.068),
                    "Mat_Arch_Stone",
                    RIVERSTONE_COURSES[int(abs(sy * 10) + (1 if sx > 0 else 0)) % len(RIVERSTONE_COURSES)],
                    u_segs=5,
                    v_segs=3,
                    wobble=0.10,
                    flatten_bottom=0.45,
                )
        pb.add_box((x, y, 0.14), (0.36, 0.74, 0.15), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.012)
        for sx in (-0.155, 0.155):
            pb.add_box((x + sx, y, 0.245), (0.056, 0.74, 0.10), "Mat_Arch_Timber", DARK_OAK, bevel=0.008)
        for sy in (-0.34, 0.34):
            pb.add_box((x, y + sy, 0.245), (0.26, 0.056, 0.10), "Mat_Arch_Timber", DARK_OAK, bevel=0.008)
        pb.add_box((x, y, 0.26), (0.25, 0.62, 0.034), "Mat_Prop_Water", WATER_BLUE)
        pb.add_box((x - 0.02, y - 0.05, 0.279), (0.08, 0.22, 0.005), "Mat_Prop_Water", "#7ED3E3")
    else:
        # T4 Mossy carved riverstone spring-trough -> T5 Cotswold stone spring-fed drinking trough (kept low!)
        pal = RIVERSTONE_COURSES if tier == 4 else _COTSWOLD_STONE_TONES
        pb.add_box((x, y, 0.11), (0.44, 0.78, 0.20), "Mat_Prop_Stone", pal[0])
        for sx in (-0.18, 0.18):
            pb.add_box((x + sx, y, 0.245), (0.075, 0.78, 0.11), "Mat_Prop_Stone", pal[1])
        for sy in (-0.35, 0.35):
            pb.add_box((x, y + sy, 0.245), (0.30, 0.075, 0.11), "Mat_Prop_Stone", pal[2])
        pb.add_box((x, y, 0.265), (0.29, 0.63, 0.036), "Mat_Prop_Water", WATER_BLUE)
        pb.add_box((x - 0.02, y + 0.04, 0.285), (0.09, 0.24, 0.006), "Mat_Prop_Water", "#84D7E6")
        # Low rustic stone spring-head block on outer (+X) rim trickling fresh water into basin (z <= 0.48u!)
        sh = 0.42 if tier == 4 else 0.48
        pb.add_box((x + 0.17, y, sh * 0.5), (0.14, 0.20, sh), "Mat_Prop_Stone", pal[2])
        pb.add_frustum((x + 0.08, y, sh - 0.07), 0.024, 0.020, 0.12, 6, "Mat_Prop_Iron", IRON_DARK, rot_deg=(0.0, -78.0, 0.0))
        pb.add_beam_between((x + 0.02, y, sh - 0.08), (x - 0.01, y, 0.27), 0.024, 0.024, "Mat_Prop_Water", "#79CFE0", bevel=0.0)
        _add_stone_attached_moss(pb, (x - 0.18, y - 0.32, 0.032), (0.062, 0.050, 0.024), 0)
        _add_stone_attached_moss(pb, (x + 0.17, y + 0.09, sh + 0.006), (0.052, 0.042, 0.020), 2)


def _scale_pasture_canopy_z(fpb: PartBuilder, target_height: float) -> None:
    """Normalize `fpb` canopy top Z cleanly before `to_object` without touching `pb`."""
    f_zs = [v.co.z for v in fpb.bm.verts]
    if not f_zs:
        return
    cur_max = max(f_zs)
    min_fz = min(f_zs)
    if cur_max > min_fz + 0.05 and abs(cur_max - target_height) > 0.005:
        scale = max(0.75, min(1.25, (target_height - min_fz) / (cur_max - min_fz)))
        for v in fpb.bm.verts:
            v.co.z = min_fz + (v.co.z - min_fz) * scale
        fpb.bm.normal_update()


def _add_ne_pasture_tree(
    pb: PartBuilder,
    fpb: PartBuilder,
    *,
    tier: int,
    cx: float = 1.34,
    cy: float = 1.34,
) -> tuple[float, float, float]:
    """
    Cozy leafy pasture oak in the Rear-NE corner (`x = +1.34, y = +1.34`) growing organically
    from a small staked sapling (`T2`) -> fuller young sapling (`T3`) -> shady young oak (`T4`)
    -> lush compact meadow oak (`T5`, `z ~ 2.28u`), returning `crown_dome_center`.
    """
    if tier == 2:
        # Small staked pasture sapling (`z_top ~ 1.04u`)
        pb.add_beam_between((cx, cy, 0.0), (cx + 0.03, cy + 0.02, 0.56), 0.046, 0.028, "Mat_Trunk_Oak", "#754F35")
        pb.add_beam_between((cx + 0.02, cy + 0.02, 0.42), (cx + 0.15, cy - 0.08, 0.68), 0.024, 0.015, "Mat_Trunk_Oak", "#754F35")
        pb.add_beam_between((cx + 0.02, cy + 0.02, 0.45), (cx - 0.11, cy + 0.11, 0.70), 0.024, 0.015, "Mat_Trunk_Oak", "#754F35")
        pb.add_beam_between((cx - 0.09, cy - 0.07, 0.0), (cx - 0.05, cy - 0.04, 0.48), 0.022, 0.018, "Mat_Arch_Timber", WARM_TIMBER)
        pb.add_box((cx - 0.02, cy - 0.02, 0.36), (0.09, 0.045, 0.020), "Mat_Prop_Rope", "#9A8258", rot_deg=(0.0, 0.0, 26.0))
        fpb.add_leafy_cloud_cluster((cx + 0.04, cy + 0.02, 0.82), 0.22, "Mat_Foliage_Oak", _PASTURE_OAK_CLUSTERS, lobes=4, flatten=0.82, spread=0.45, core_segs=(5, 4), lobe_segs=(4, 3))
        fpb.add_leafy_cloud_cluster((cx + 0.14, cy - 0.07, 0.72), 0.16, "Mat_Foliage_Oak", _PASTURE_OAK_CLUSTERS, lobes=3, flatten=0.84, spread=0.42, core_segs=(5, 4), lobe_segs=(4, 3))
        fpb.add_leafy_cloud_cluster((cx - 0.09, cy + 0.10, 0.74), 0.17, "Mat_Foliage_Oak", _PASTURE_OAK_CLUSTERS, lobes=3, flatten=0.84, spread=0.42, core_segs=(5, 4), lobe_segs=(4, 3))
        _scale_pasture_canopy_z(fpb, 1.04)
        return (cx, cy, 0.76)

    # T3..T5 Sculpted curving warm-bark oak trunk + flared roots + visible forked boughs + rounded cloud puffs
    t_cfg = {
        # tier: (target_h, r0, z_split, crown_r, n_roots)
        3: (1.54, 0.052, 0.88, 0.30, 3),
        4: (1.94, 0.070, 1.10, 0.37, 3),
        5: (2.28, 0.088, 1.18, 0.42, 4),
    }
    target_h, r0, z_split, cr, n_roots = t_cfg[tier]
    bark_cols = ("#754F35", "#845A3D", "#66432C", "#754F35")
    pts = [
        (cx, cy, 0.004),
        (cx + 0.02, cy + 0.02, z_split * 0.35),
        (cx + 0.05, cy + 0.04, z_split * 0.72),
        (cx + 0.06, cy + 0.05, z_split),
    ]
    rads = [r0 * 1.25, r0 * 0.96, r0 * 0.76, r0 * 0.58]
    pb.add_segmented_limb(pts, rads, sides=6, mat_name="Mat_Trunk_Oak", ring_colors=bark_cols[:3], cap_ends=True)

    for ri in range(n_roots):
        ang = (math.tau * ri) / n_roots + 0.35
        rl = r0 * 2.0
        dx_r, dy_r = math.cos(ang), math.sin(ang)
        pb.add_segmented_limb(
            (
                (cx + dx_r * r0 * 0.35, cy + dy_r * r0 * 0.35, r0 * 0.72),
                (cx + dx_r * rl, cy + dy_r * rl, 0.014),
            ),
            (r0 * 0.44, r0 * 0.14),
            sides=4,
            mat_name="Mat_Trunk_Oak",
            ring_colors=("#754F35",),
        )

    top_x, top_y = pts[-1][0], pts[-1][1]
    bough_specs = [
        (0.22, 0.16, 0.34),
        (-0.20, 0.18, 0.32),
        (0.16, -0.20, 0.30),
    ]
    if tier >= 4:
        bough_specs.append((-0.16, -0.14, 0.28))
    scale_b = 0.80 if tier == 3 else (1.0 if tier == 4 else 1.18)

    # Central sunlit crown puff + surrounding bough puffs
    fpb.add_leafy_cloud_cluster(
        (top_x + 0.02, top_y + 0.02, z_split + 0.44 * scale_b),
        cr * 1.04,
        "Mat_Foliage_Oak",
        _PASTURE_OAK_CLUSTERS,
        lobes=5,
        flatten=0.80,
        spread=0.46,
        core_segs=(5, 3),
        lobe_segs=(4, 2),
    )
    for bi, (bx_o, by_o, bz_o) in enumerate(bough_specs):
        tx = top_x + bx_o * scale_b
        ty = top_y + by_o * scale_b
        tz = z_split + bz_o * scale_b
        pb.add_segmented_limb(
            ((top_x, top_y, z_split * 0.94), (tx, ty, tz)),
            (r0 * 0.40, r0 * 0.18),
            sides=4,
            mat_name="Mat_Trunk_Oak",
            ring_colors=(bark_cols[bi % len(bark_cols)],),
            cap_ends=True,
        )
        fpb.add_leafy_cloud_cluster(
            (tx, ty, tz + 0.10),
            cr * (0.84 if bi < 2 else 0.78),
            "Mat_Foliage_Oak",
            _PASTURE_OAK_CLUSTERS,
            lobes=3,
            flatten=0.82,
            spread=0.44,
            core_segs=(5, 3),
            lobe_segs=(4, 2),
        )
    if tier >= 5:
        fpb.add_leafy_cloud_cluster(
            (top_x + 0.10, top_y + 0.10, z_split + 0.66),
            cr * 0.86,
            "Mat_Foliage_Oak",
            _PASTURE_OAK_CLUSTERS,
            lobes=3,
            flatten=0.80,
            spread=0.44,
            core_segs=(5, 3),
            lobe_segs=(4, 2),
        )

    _scale_pasture_canopy_z(fpb, target_h)
    return (top_x, top_y, z_split + 0.25 * scale_b)


def _add_se_corner_wool_depot(
    pb: PartBuilder,
    *,
    tier: int,
    cx: float = 1.38,
    cy: float = -1.38,
    seed: int = 862,
) -> list[PartBuilder]:
    """
    Open-sky Front-SE corner wool collection bay (`Stock_Primary_1..4`, `bake_ground_ao=False`)
    outside the notched pen for direct Hauler pickups across T2..T5 (ZERO roof!).
    """
    if tier == 2:
        # T2 Slatted honey-cedar wool skid on warm earth patch
        _add_pasture_earth_patch(pb, cx, cy, 0.54, 0.50, yaw_deg=4.0, seed=seed + 1, center_hex=DIRT_CENTER_A)
        for sx in (-0.30, 0.0, 0.30):
            pb.add_box((cx + sx, cy, 0.015), (0.075, 0.68, 0.030), "Mat_Arch_Timber", DARK_OAK)
        for dy in (-0.24, -0.08, 0.08, 0.24):
            pb.add_box((cx, cy + dy, 0.042), (0.82, 0.12, 0.026), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.004)
        z0 = 0.056
    elif tier == 3:
        # T3 Raised milled-cedar wool pallet with low back/inner L-rail (front-SE open for Haulers!)
        _add_pasture_earth_patch(pb, cx, cy, 0.55, 0.52, yaw_deg=3.0, seed=seed + 2, center_hex=DIRT_CENTER_A)
        for sx in (-0.32, 0.0, 0.32):
            pb.add_box((cx + sx, cy, 0.020), (0.082, 0.70, 0.040), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((cx, cy, 0.052), (0.86, 0.72, 0.028), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.006)
        for px, py in ((cx - 0.40, cy + 0.33), (cx + 0.40, cy + 0.33), (cx - 0.40, cy - 0.33)):
            pb.add_box((px, py, 0.145), (0.058, 0.058, 0.23), "Mat_Arch_Timber", DARK_OAK, bevel=0.005)
        pb.add_box((cx, cy + 0.33, 0.21), (0.82, 0.038, 0.044), "Mat_Arch_Timber", FENCE_RAIL_HIGH_HEX)
        pb.add_box((cx - 0.40, cy, 0.21), (0.038, 0.68, 0.044), "Mat_Arch_Timber", FENCE_RAIL_HIGH_HEX)
        z0 = 0.068
    elif tier == 4:
        # T4 Warm flagstone-apron cedar wool crib
        pb.add_stepping_stones(
            [
                (cx - 0.26, cy + 0.22, 0.28, 0.22),
                (cx + 0.24, cy + 0.24, 0.27, 0.22),
                (cx - 0.24, cy - 0.22, 0.27, 0.22),
                (cx + 0.24, cy - 0.24, 0.28, 0.23),
            ],
            palette=PAVER_WARM,
        )
        pb.add_box((cx, cy, 0.044), (0.86, 0.74, 0.034), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[1], bevel=0.010)
        pb.add_box((cx, cy, 0.072), (0.80, 0.68, 0.028), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.006)
        for px, py in ((cx - 0.38, cy + 0.32), (cx + 0.38, cy + 0.32), (cx - 0.38, cy - 0.32)):
            pb.add_box((px, py, 0.16), (0.064, 0.064, 0.22), "Mat_Arch_Timber", DARK_OAK, bevel=0.006)
        pb.add_box((cx, cy + 0.32, 0.22), (0.78, 0.042, 0.046), "Mat_Arch_Timber", HONEY_TIMBER)
        pb.add_box((cx - 0.38, cy, 0.22), (0.042, 0.66, 0.046), "Mat_Arch_Timber", HONEY_TIMBER)
        z0 = 0.088
    else:
        # T5 Warm Cotswold cobblestone wool bay apron with low timber cradle rails (z <= 0.26u, ZERO roof!)
        ax0, ax1 = 0.80, 1.82
        ay0, ay1 = -1.82, -0.80
        pb.add_box((0.5 * (ax0 + ax1), 0.5 * (ay0 + ay1), 0.012), (ax1 - ax0, ay1 - ay0, 0.024), "Mat_GroundNoOutline_Cobble", _COTSWOLD_MORTAR, bevel=0.008)
        rng = random.Random(seed + 19)
        for iy in range(3):
            for ix in range(3):
                px = ax0 + 0.19 + ix * 0.32 + rng.uniform(-0.018, 0.018)
                py = ay0 + 0.19 + iy * 0.32 + rng.uniform(-0.018, 0.018)
                # Skip cobbles covered beneath the solid 0.88x0.76 stone pallet ([0.94..1.82] x [-1.76..-1.00])
                if ix >= 1 and iy >= 1:
                    continue
                pb.add_box(
                    (px, py, 0.024),
                    (0.27, 0.27, 0.022),
                    "Mat_GroundNoOutline_Cobble",
                    _COTSWOLD_STONE_TONES[(ix * 2 + iy * 3) % len(_COTSWOLD_STONE_TONES)],
                    rot_deg=(0.0, 0.0, rng.uniform(-4.0, 4.0)),
                    bevel=0.008,
                )
        pb.add_box((cx, cy, 0.046), (0.88, 0.76, 0.044), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[0], bevel=0.012)
        pb.add_box((cx, cy, 0.080), (0.82, 0.70, 0.028), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.006)
        for px, py in ((cx - 0.39, cy + 0.33), (cx + 0.39, cy + 0.33), (cx - 0.39, cy - 0.33), (cx + 0.39, cy - 0.33)):
            pb.add_box((px, py, 0.145), (0.095, 0.095, 0.16), "Mat_Arch_Stone", _COTSWOLD_STONE_TONES[2], bevel=0.010)
        pb.add_box((cx, cy + 0.33, 0.24), (0.80, 0.048, 0.046), "Mat_Arch_Timber", DARK_OAK, bevel=0.006)
        pb.add_box((cx - 0.39, cy, 0.24), (0.048, 0.68, 0.046), "Mat_Arch_Timber", DARK_OAK, bevel=0.006)
        z0 = 0.096

    return _populate_se_universal_wool_stocks(cx, cy, z0, tier=tier, seed=seed)


def _finalize_open_pasture_tier(
    out_dir: str,
    tier: int,
    pb: PartBuilder,
    fpb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    stocks: Sequence[PartBuilder],
    dome_center: tuple[float, float, float],
    trough_info: tuple[tuple[float, float, float], Sequence[PartBuilder]] | None = None,
) -> AssetExportRecord:
    stem = f"sheep_pasture_t{tier}"
    clamp_pb_footprint(pb, 1.96, 1.96)
    clamp_pb_footprint(fpb, 1.94, 1.94)
    _strip_buried_pasture_faces(pb)
    pb.to_object(f"SheepPasture_T{tier}_Body", smooth_angle_deg=32.0, bake_ground_ao=True)
    fpb.to_object(
        "Wind_Foliage",
        crown_dome_center=dome_center,
        dome_blend=0.85,
        bake_ground_ao=True,
        foliage_gradient_colors=_PASTURE_OAK_GRADIENT,
    )
    em.to_object(f"{stem}_Emissive")
    finalize_stock_builders(stocks, "Stock_Primary")
    if trough_info is not None:
        t_loc, t_pbs = trough_info
        for k, tf_pb in enumerate(t_pbs, start=1):
            tf_pb.to_object(f"Trough_Feed_{k}", location=t_loc, smooth_angle_deg=32.0, bake_ground_ao=False)
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(4, 4))


def build_sheep_pasture_t2(out_dir: str) -> AssetExportRecord:
    """
    T2 (Lv.2-3): Open pastoral meadow w/ canonical Option 2A notched fence + closed Option 1A wood_gate,
    tiny rustic 4-post golden-thatch hay-rack feeder (`z_peak = 1.14u`) in NW corner, timber water trough (East),
    small staked sapling (NE), slatted honey-cedar wool skid (front-SE), and 1 low gatepost lantern.
    """
    clear_scene()
    pb = PartBuilder(seed=512)
    fpb = PartBuilder(seed=562)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_pasture_earth_patch(pb, -0.28, -1.66, 0.54, 0.26, yaw_deg=0.0, seed=5812, center_hex=DIRT_CENTER_A)
    pb.add_stepping_stones([(-0.40, -1.55, 0.21, 0.13), (-0.14, -1.46, 0.19, 0.13)], palette=PAVER_WARM)

    _add_notched_se_pasture_perimeter(pb, tier=2)
    trough_info = _add_nw_thatch_hay_feeder(pb, tier=2)
    _add_pasture_water_trough(pb, 1.38, 0.34, tier=2)
    dome_c = _add_ne_pasture_tree(pb, fpb, tier=2, cx=1.34, cy=1.34)

    sockets["light_lantern_01"] = _add_pasture_lantern(
        pb, em, (0.22, -1.75), arm_dir=(0.0, -1.0), post_h=0.98, scale=0.80, z_base=0.82
    )

    stocks = _add_se_corner_wool_depot(pb, tier=2, cx=1.38, cy=-1.38, seed=862)
    return _finalize_open_pasture_tier(out_dir, 2, pb, fpb, em, sockets, stocks, dome_c, trough_info)


def build_sheep_pasture_t3(out_dir: str) -> AssetExportRecord:
    """
    T3 (Lv.4-5): Open pastoral meadow w/ canonical Option 2A fence + sturdy cross-braced closed oak gate
    (no lintel!), neat open-sided 4-post golden-thatch hay-manger shelter (`z_peak = 1.24u`) in NW corner,
    riverstone-curbed timber trough (East), fuller leafy pasture sapling (NE), raised cedar wool pallet
    with low back rail (front-SE), and 2 low fencepost lanterns.
    """
    clear_scene()
    pb = PartBuilder(seed=513)
    fpb = PartBuilder(seed=563)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_pasture_earth_patch(pb, -0.28, -1.66, 0.56, 0.28, yaw_deg=0.0, seed=5822, center_hex=DIRT_CENTER_A)
    pb.add_stepping_stones([(-0.40, -1.55, 0.22, 0.14), (-0.14, -1.46, 0.20, 0.14)], palette=PAVER_WARM)

    _add_notched_se_pasture_perimeter(pb, tier=3)
    trough_info = _add_nw_thatch_hay_feeder(pb, tier=3)
    _add_pasture_water_trough(pb, 1.38, 0.34, tier=3)
    dome_c = _add_ne_pasture_tree(pb, fpb, tier=3, cx=1.34, cy=1.34)

    sockets["light_lantern_01"] = _add_pasture_lantern(
        pb, em, (0.22, -1.75), arm_dir=(0.0, -1.0), post_h=1.02, scale=0.82, z_base=0.84
    )
    sockets["light_lantern_02"] = _add_pasture_lantern(
        pb, em, (-0.74, 0.86), arm_dir=(0.92, -0.38), post_h=0.90, scale=0.78, z_base=0.72
    )

    stocks = _add_se_corner_wool_depot(pb, tier=3, cx=1.38, cy=-1.38, seed=864)
    return _finalize_open_pasture_tier(out_dir, 3, pb, fpb, em, sockets, stocks, dome_c, trough_info)


def build_sheep_pasture_t4(out_dir: str) -> AssetExportRecord:
    """
    T4 (Lv.6-7): Cozy village low mossy fieldstone base (`h = 0.22u`) + twin honey-cedar split rails
    (`z_top = 0.62u`) + closed oak & wrought-iron pasture gate, open-sided heavy-oak & plump mossy-golden-thatch
    hay-feeder shelter (`z_peak = 1.30u`) in NW corner, mossy carved riverstone spring-trough (East),
    shady young pasture oak (NE), flagstone-apron cedar wool crib (front-SE), and 2 warm post lanterns.
    """
    clear_scene()
    pb = PartBuilder(seed=514)
    fpb = PartBuilder(seed=564)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_pasture_earth_patch(pb, -0.28, -1.66, 0.56, 0.28, yaw_deg=0.0, seed=5832, center_hex=DIRT_CENTER_A)
    pb.add_stepping_stones([(-0.40, -1.55, 0.23, 0.14), (-0.14, -1.46, 0.21, 0.14)], palette=PAVER_WARM)

    _add_notched_se_pasture_perimeter(pb, tier=4)
    trough_info = _add_nw_thatch_hay_feeder(pb, tier=4)
    _add_pasture_water_trough(pb, 1.38, 0.34, tier=4)
    dome_c = _add_ne_pasture_tree(pb, fpb, tier=4, cx=1.34, cy=1.34)

    sockets["light_lantern_01"] = _add_pasture_lantern(
        pb, em, (0.22, -1.75), arm_dir=(0.0, -1.0), post_h=1.02, scale=0.84, iron_post=True, z_base=0.82
    )
    sockets["light_lantern_02"] = _add_pasture_lantern(
        pb, em, (-0.73, 0.85), arm_dir=(0.92, -0.38), post_h=0.94, scale=0.80, iron_post=True, z_base=0.76
    )

    stocks = _add_se_corner_wool_depot(pb, tier=4, cx=1.38, cy=-1.38, seed=866)
    return _finalize_open_pasture_tier(out_dir, 4, pb, fpb, em, sockets, stocks, dome_c, trough_info)


def build_sheep_pasture_t5(out_dir: str) -> AssetExportRecord:
    """
    T5 (Lv.8-10): Storybook small-town meadow paddock — ankle/knee-high mossy Cotswold dry-stone pastoral
    wall (`wall_h = 0.44u` + single low dark-oak cap rail at `z = 0.56u`) + closed carved-oak & iron double
    gate between low mossy stone gateposts (`z = 0.78u`, NO arch!), open-sided oak-beam & layered golden-thatch
    hay-feeder shelter (`z_peak = 1.36u`) in NW corner, stone spring-fed trough (East), lush compact meadow oak
    (`z ~ 2.28u`, NE), cobblestone front-SE wool bay w/ low timber cradle rails, and 3 warm low post lanterns.
    """
    clear_scene()
    pb = PartBuilder(seed=515)
    fpb = PartBuilder(seed=565)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    _add_pasture_earth_patch(pb, -0.28, -1.66, 0.58, 0.28, yaw_deg=0.0, seed=5842, center_hex=DIRT_CENTER_A)
    pb.add_stepping_stones([(-0.40, -1.55, 0.24, 0.15), (-0.14, -1.45, 0.22, 0.15)], palette=PAVER_WARM)

    _add_notched_se_pasture_perimeter(pb, tier=5)
    trough_info = _add_nw_thatch_hay_feeder(pb, tier=5)
    _add_pasture_water_trough(pb, 1.38, 0.34, tier=5)
    dome_c = _add_ne_pasture_tree(pb, fpb, tier=5, cx=1.34, cy=1.34)

    sockets["light_lantern_01"] = _add_pasture_lantern(
        pb, em, (0.22, -1.75), arm_dir=(0.0, -1.0), post_h=1.02, scale=0.84, iron_post=True, brass_hood=True, z_base=0.78
    )
    sockets["light_lantern_02"] = _add_pasture_lantern(
        pb, em, (-0.72, 0.84), arm_dir=(0.92, -0.38), post_h=0.96, scale=0.82, iron_post=True, brass_hood=True, z_base=0.78
    )
    sockets["light_lantern_03"] = _add_pasture_lantern(
        pb, em, (1.75, -0.68), arm_dir=(-0.5, -0.7), post_h=0.96, scale=0.84, iron_post=True, brass_hood=True, z_base=0.48
    )

    stocks = _add_se_corner_wool_depot(pb, tier=5, cx=1.38, cy=-1.38, seed=868)
    return _finalize_open_pasture_tier(out_dir, 5, pb, fpb, em, sockets, stocks, dome_c, trough_info)


# ===========================================================================
# 3. WILDLIFE_SHEEP (`category="wildlife"`, Zero-Rest-Rotation Articulated Rig)
# ===========================================================================


def build_wildlife_sheep(out_dir: str) -> AssetExportRecord:
    """
    Articulated grazing meadow Sheep (facing -Y -> Three.js +Z) with zero-rest-rotation nodes:
        Body (plump layered cream wool torso + bobbed tail)
          |- Head (`(0.0, -0.26, 0.42)` -> charcoal snout, eyes, cream wool forelock)
          |    |- Ear_L (`(+0.10, -0.03, 0.04)`)
          |    `- Ear_R (`(-0.10, -0.03, 0.04)`)
          |- Leg_FL (`(+0.10, -0.16, 0.22)`)
          |- Leg_FR (`(-0.10, -0.16, 0.22)`)
          |- Leg_BL (`(+0.10, +0.16, 0.22)`)
          `- Leg_BR (`(-0.10, +0.16, 0.22)`)
    """
    clear_scene()
    body_pb = PartBuilder(seed=520)
    head_pb = PartBuilder(seed=521)

    wool_hi = "#F6F3E8"
    wool_mid = "#EDE8D8"
    wool_shade = "#E3DDD0"
    face_charcoal = "#3B3532"
    ear_inner = "#9E7368"
    hoof_dark = "#241E1B"

    # 1. `Body`: cloud-cluster fleece torso + cute bobbed tail (+Y rear)
    body_pb.add_smooth_ellipsoid((0.0, 0.01, 0.35), (0.205, 0.285, 0.185), "Mat_Prop_Wool", wool_hi, u_segs=9, v_segs=6, wobble=0.045)
    body_pb.add_smooth_ellipsoid((0.085, -0.07, 0.40), (0.135, 0.15, 0.125), "Mat_Prop_Wool", wool_hi, u_segs=7, v_segs=5, wobble=0.05)
    body_pb.add_smooth_ellipsoid((-0.085, 0.06, 0.39), (0.135, 0.15, 0.125), "Mat_Prop_Wool", wool_mid, u_segs=7, v_segs=5, wobble=0.05)
    body_pb.add_smooth_ellipsoid((0.0, 0.14, 0.42), (0.145, 0.135, 0.12), "Mat_Prop_Wool", wool_hi, u_segs=7, v_segs=5, wobble=0.05)
    body_pb.add_smooth_ellipsoid((0.0, -0.18, 0.39), (0.145, 0.12, 0.13), "Mat_Prop_Wool", wool_mid, u_segs=7, v_segs=5, wobble=0.04)
    # Cute puffy tail (+Y)
    body_pb.add_smooth_ellipsoid((0.0, 0.30, 0.33), (0.068, 0.072, 0.062), "Mat_Prop_Wool", wool_shade, u_segs=6, v_segs=4, wobble=0.04)
    body_obj = body_pb.to_object("Body")

    # 2. `Head` parented to `Body` at `(0.0, -0.26, 0.42)`
    # Smooth neck-base joint ball prevents seams during grazing pitch
    head_pb.add_smooth_ellipsoid((0.0, 0.02, -0.01), (0.082, 0.082, 0.072), "Mat_Prop_Wool", wool_mid, u_segs=7, v_segs=5, wobble=0.0, jitter=0.0)
    # Charcoal face & tapered snout pointing -Y
    head_pb.add_smooth_ellipsoid((0.0, -0.08, 0.00), (0.092, 0.125, 0.090), "Mat_Char_Wildlife", face_charcoal, u_segs=8, v_segs=5, wobble=0.02)
    head_pb.add_box((0.0, -0.195, -0.015), (0.065, 0.045, 0.052), "Mat_Char_Wildlife", hoof_dark, bevel=0.008)
    # Expressive bead eyes
    for ex in (-0.072, 0.072):
        head_pb.add_box((ex, -0.115, 0.025), (0.022, 0.026, 0.026), "Mat_Char_Wildlife", "#1C1816")
    # Fluffy wool forelock crown
    head_pb.add_smooth_ellipsoid((0.0, -0.04, 0.082), (0.088, 0.082, 0.062), "Mat_Prop_Wool", wool_hi, u_segs=7, v_segs=5, wobble=0.05)
    head_obj = head_pb.to_object("Head", parent=body_obj, location=(0.0, -0.26, 0.42))

    # 3. `Ear_L` (+X) and `Ear_R` (-X) parented to `Head` (droop baked into geometry -> zero rest rotation!)
    for sgn, suffix in ((1.0, "L"), (-1.0, "R")):
        ear_pb = PartBuilder(seed=522 if sgn > 0 else 523)
        ear_pb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.022, 0.020, 0.018), "Mat_Char_Wildlife", face_charcoal, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        ear_pb.add_beam_between(
            (0.0, 0.0, 0.0),
            (sgn * 0.088, 0.015, -0.036),
            width=0.036, depth=0.048,
            mat_name="Mat_Char_Wildlife", hex_color=face_charcoal, bevel=0.006,
        )
        ear_pb.add_beam_between(
            (sgn * 0.016, -0.018, -0.006),
            (sgn * 0.078, -0.004, -0.034),
            width=0.018, depth=0.028,
            mat_name="Mat_Char_Wildlife", hex_color=ear_inner, bevel=0.0,
        )
        ear_pb.to_object(f"Ear_{suffix}", parent=head_obj, location=(sgn * 0.095, -0.035, 0.042))

    # 4. `Leg_FL`, `Leg_FR`, `Leg_BL`, `Leg_BR` parented to `Body` reaching `z_world = 0.000`
    leg_defs = (
        ("Leg_FL", 0.10, -0.16, 0.22),
        ("Leg_FR", -0.10, -0.16, 0.22),
        ("Leg_BL", 0.10, 0.16, 0.22),
        ("Leg_BR", -0.10, 0.16, 0.22),
    )
    for idx, (leg_name, lx, ly, lz) in enumerate(leg_defs):
        leg_pb = PartBuilder(seed=524 + idx)
        # Shoulder/hip joint ball nested cleanly inside fleece
        leg_pb.add_smooth_ellipsoid((0.0, 0.0, 0.0), (0.042, 0.042, 0.042), "Mat_Char_Wildlife", face_charcoal, u_segs=6, v_segs=4, wobble=0.0, jitter=0.0)
        leg_pb.add_frustum((0.0, 0.0, -0.095), 0.032, 0.038, 0.19, 6, "Mat_Char_Wildlife", face_charcoal)
        leg_pb.add_box((0.0, -0.006, -0.200), (0.048, 0.056, 0.040), "Mat_Char_Wildlife", hoof_dark, bevel=0.004)
        for v in leg_pb.bm.verts:
            if v.co.z < -lz:
                v.co.z = -lz
        leg_pb.to_object(leg_name, parent=body_obj, location=(lx, ly, lz))

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, "wildlife_sheep", "wildlife")


# ===========================================================================
# Module Export Entrypoint & Self-Verification
# ===========================================================================


def build_tier5_farms_pasture(out_dir: str) -> list[AssetExportRecord]:
    return [
        build_wheat_farm_t1(out_dir),
        build_wheat_farm_t2(out_dir),
        build_wheat_farm_t3(out_dir),
        build_wheat_farm_t4(out_dir),
        build_wheat_farm_t5(out_dir),
        build_sheep_pasture_t1(out_dir),
        build_sheep_pasture_t2(out_dir),
        build_sheep_pasture_t3(out_dir),
        build_sheep_pasture_t4(out_dir),
        build_sheep_pasture_t5(out_dir),
        build_wildlife_sheep(out_dir),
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


def _verify_exports(out_dir: str, records: list[AssetExportRecord]) -> None:
    expected_stems = {
        "wheat_farm_t1", "wheat_farm_t2", "wheat_farm_t3", "wheat_farm_t4", "wheat_farm_t5",
        "sheep_pasture_t1", "sheep_pasture_t2", "sheep_pasture_t3", "sheep_pasture_t4", "sheep_pasture_t5",
        "wildlife_sheep",
    }
    got = {r.stem for r in records}
    if got != expected_stems or len(records) != 11:
        raise AssertionError(f"Expected 11 assets, got {sorted(got)}")

    allowed_prefixes = VALID_MAT_PREFIXES + tuple(EMISSIVE_MAT_COLORS.keys())
    for rec in records:
        glb_path = os.path.join(out_dir, rec.file)
        if not os.path.isfile(glb_path):
            raise AssertionError(f"Missing GLB: {glb_path}")
        max_tris = 18000 if rec.stem.startswith("wheat_farm_") else 5450
        if rec.triangles > max_tris:
            raise AssertionError(f"{rec.stem}: Tri count {rec.triangles} exceeds {max_tris:,}!")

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
        if bmin[1] < -0.02 or bmin[1] > 0.04:
            raise AssertionError(f"{rec.stem}: Grounding min_y={bmin[1]} out of [-0.02, 0.04]")

        if rec.category == "building":
            bound_lim = 2.00 if rec.stem.startswith("wheat_farm_") else 1.98
            if bmin[0] < -bound_lim or bmax[0] > bound_lim or bmin[2] < -bound_lim or bmax[2] > bound_lim:
                raise AssertionError(f"{rec.stem}: Exceeds ±{bound_lim}u 4x4 bounds! min={bmin}, max={bmax}")
            for sn in ("Stock_Primary_1", "Stock_Primary_2", "Stock_Primary_3", "Stock_Primary_4"):
                if sn not in node_map:
                    raise AssertionError(f"{rec.stem}: Missing stock node '{sn}'")
            if "light_lantern_01" not in node_map or "Emissive_Lantern" not in mats:
                raise AssertionError(f"{rec.stem}: Missing light_lantern_01 or Emissive_Lantern")
            if rec.stem.startswith("wheat_farm_"):
                if "Mat_GroundNoOutline_Path" not in mats or "Mat_GroundNoOutline_Soil" not in mats:
                    raise AssertionError(f"{rec.stem}: Missing modular dirt/soil ground materials")
                if "Mat_Prop_Water" in mats:
                    raise AssertionError(f"{rec.stem}: Unexpected Mat_Prop_Water on dry modular wheat farm")
            elif rec.stem == "sheep_pasture_t1":
                if "Mat_GroundNoOutline_Path" not in mats:
                    raise AssertionError(f"{rec.stem}: Missing organic worn dirt patches (Mat_GroundNoOutline_Path)")
            elif "Mat_GroundNoOutline_Sandstone" not in mats:
                raise AssertionError(f"{rec.stem}: Missing Mat_GroundNoOutline_Sandstone pavers")
            if "Windmill_Sails" in node_map:
                raise AssertionError(f"{rec.stem}: Windmill_Sails must NOT be present!")
            if rec.stem.startswith("sheep_pasture_") and "Emissive_Window" in mats:
                raise AssertionError(f"{rec.stem}: Open pastoral meadow must NOT contain enclosed barn Emissive_Window!")
        else:
            req_nodes = ("Body", "Head", "Ear_L", "Ear_R", "Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR")
            for rn in req_nodes:
                if rn not in node_map:
                    raise AssertionError(f"{rec.stem}: Missing wildlife node '{rn}'")
                if "rotation" in node_map[rn]:
                    raise AssertionError(f"{rec.stem}: Node '{rn}' has non-zero rest rotation")
            req_edges = (
                ("Body", "Head"),
                ("Head", "Ear_L"),
                ("Head", "Ear_R"),
                ("Body", "Leg_FL"),
                ("Body", "Leg_FR"),
                ("Body", "Leg_BL"),
                ("Body", "Leg_BR"),
            )
            for p_name, c_name in req_edges:
                child_names = {nodes_list[ci].get("name") for ci in node_map[p_name].get("children", [])}
                if c_name not in child_names:
                    raise AssertionError(f"{rec.stem}: Expected '{c_name}' under '{p_name}', got {sorted(child_names)}")


if __name__ == "__main__":
    project_root = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    test_out = os.path.join(project_root, ".tmp", "test_3b")
    recs = build_tier5_farms_pasture(test_out)
    print(f"[tier5_farms_pasture] Exported {len(recs)}/11 GLBs to {test_out}:")
    for r in recs:
        sz = r.bbox_three_yup["size"]
        bmin = r.bbox_three_yup["min"]
        bmax = r.bbox_three_yup["max"]
        print(
            f"  {r.file:<24} tris={r.triangles:>5}  min_y={bmin[1]:.4f}  "
            f"x=[{bmin[0]:.3f},{bmax[0]:.3f}]  z=[{bmin[2]:.3f},{bmax[2]:.3f}]  size={sz[0]:.2f}x{sz[1]:.2f}x{sz[2]:.2f}"
        )
    _verify_exports(test_out, recs)
    print("[tier5_farms_pasture] ALL 11 CHECKS PASSED!")
