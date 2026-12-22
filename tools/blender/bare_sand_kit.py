"""
Trade Frontier — Shared Full-Boundary Bare Sand & Frontier Grounding Kit
(`tools/blender/bare_sand_kit.py`)

Provides a clean, single-surface, zero-overlap contoured bare warm sand base
harmonized with `roadRibbonBuilder.ts` (`DIRT_PATH`) so buildings expand flush
to their exact plot seams (`±(half - 0.02u)`) with zero grass moat beside adjacent
roads, fences, stone walls, hedges, or neighboring buildings — and zero Z-fighting!
"""

from __future__ import annotations

import math
import random
from typing import Callable, Sequence

from mathutils import Vector

from kit import EmissiveBuilder, PartBuilder

# Warm bare frontier sand tones (calibrated to DIRT_PATH #C19B69 / #B89362)
SAND_BASE = "#CCA978"
SAND_WARM = "#D4B382"
SAND_TRODDEN = "#BA9665"
SAND_VERGE = "#B39968"
SAND_PEBBLE_TONES = ("#B89C74", "#A98F6B", "#C5AC84", "#9E8B6E")
GRASS_TUFT_TONES = ("#4F9744", "#62AB4C")

# Exact `roadRibbonBuilder.ts` DIRT_PATH palette for flush road-matched entry ribbons & hearth pockets
DIRT_CENTER_A = "#C19B69"
DIRT_CENTER_B = "#C7A370"
DIRT_CENTER_C = "#B89362"
DIRT_MOSS_VERGE = "#959258"
DIRT_PEBBLES = ("#C4A272", "#B29062", "#CFAF7E", "#A68458")
ASH_DARK = "#36312C"
SCORCH_EARTH = "#8E7552"
SCORCH_VERGE = "#8A8A54"


def lerp_hex(h0: str, h1: str, t: float) -> str:
    t = max(0.0, min(1.0, t))
    c0 = [int(h0.lstrip("#")[i : i + 2], 16) for i in (0, 2, 4)]
    c1 = [int(h1.lstrip("#")[i : i + 2], 16) for i in (0, 2, 4)]
    out = [int(round(c0[i] + (c1[i] - c0[i]) * t)) for i in range(3)]
    return f"#{out[0]:02X}{out[1]:02X}{out[2]:02X}"


def add_bare_sand_base(
    pb: PartBuilder,
    half_x: float = 2.48,
    half_y: float = 2.48,
    *,
    main_hex: str = SAND_BASE,
    verge_hex: str = SAND_VERGE,
    seed: int = 10,
    n_in: int = 8,
    corner_chamfer: float = 0.14,
    pebble_count: int = 9,
    pebble_keepout_rect: tuple[float, float, float, float] | None = None,
) -> None:
    """
    Single-surface, zero-overlap full-boundary bare warm sand clearing:
    - Gently beveled perimeter edge sloping cleanly from z=0.002 at ±half up to z=0.018
      so it welds flush into Dirt/Cobble Roads & Fences/Hedges while sitting softly on grass.
    - Zero coplanar overlapping layers (100% Z-fighting & shadow-acne free).
    - Subtle warm sunlit sand-tone drift + optional sparse edge pebbles.
    """
    inner_x = max(0.2, half_x - 0.14)
    inner_y = max(0.2, half_y - 0.14)
    xs = [-half_x] + [-inner_x + (2.0 * inner_x) * (i / n_in) for i in range(n_in + 1)] + [half_x]
    ys = [-half_y] + [-inner_y + (2.0 * inner_y) * (i / n_in) for i in range(n_in + 1)] + [half_y]
    mx, my = len(xs), len(ys)

    midx = pb._mat_idx("Mat_GroundNoOutline_Sand")
    grid_v = []
    for iy, y in enumerate(ys):
        row = []
        for ix, x in enumerate(xs):
            on_edge = (ix == 0 or ix == mx - 1 or iy == 0 or iy == my - 1)
            px, py = x, y
            if (ix in (0, mx - 1)) and (iy in (0, my - 1)):
                px = math.copysign(max(0.1, half_x - corner_chamfer), x)
                py = math.copysign(max(0.1, half_y - corner_chamfer), y)
            if on_edge:
                pz = 0.002
            else:
                ripple = 0.003 * math.sin(px * 1.9 + seed) * math.cos(py * 1.7 - seed * 0.5)
                pz = 0.018 + ripple
            row.append(pb.bm.verts.new(Vector((px, py, pz))))
        grid_v.append(row)

    for iy in range(my - 1):
        for ix in range(mx - 1):
            v00 = grid_v[iy][ix]
            v10 = grid_v[iy][ix + 1]
            v11 = grid_v[iy + 1][ix + 1]
            v01 = grid_v[iy + 1][ix]
            cx = 0.25 * (v00.co.x + v10.co.x + v11.co.x + v01.co.x)
            cy = 0.25 * (v00.co.y + v10.co.y + v11.co.y + v01.co.y)
            is_skirt = (ix == 0 or ix == mx - 2 or iy == 0 or iy == my - 2)
            if is_skirt:
                col_hex = verge_hex
            else:
                drift = 0.5 + 0.5 * math.sin(cx * 1.35 + cy * 0.95 + seed * 0.7)
                col_hex = lerp_hex(main_hex, SAND_WARM, drift * 0.55)
            try:
                f = pb.bm.faces.new((v00, v10, v11, v01))
            except ValueError:
                continue
            f.material_index = midx
            f[pb.color_layer] = pb._color_id(col_hex, jitter=0.008)
            f.normal_update()
            if f.normal.z < 0.0:
                f.normal_flip()

    if pebble_count > 0:
        rng = random.Random(seed)
        r_min = min(half_x, half_y) * 0.66
        r_max = min(half_x, half_y) * 0.90
        placed = 0
        attempts = 0
        while placed < pebble_count and attempts < pebble_count * 6:
            attempts += 1
            ang = rng.uniform(0.0, 2.0 * math.pi)
            dist = rng.uniform(r_min, r_max)
            px = max(-half_x + 0.18, min(half_x - 0.18, math.cos(ang) * dist))
            py = max(-half_y + 0.18, min(half_y - 0.18, math.sin(ang) * dist))
            if pebble_keepout_rect is not None:
                kx0, kx1, ky0, ky1 = pebble_keepout_rect
                if kx0 <= px <= kx1 and ky0 <= py <= ky1:
                    continue
            pb.add_smooth_ellipsoid(
                (px, py, 0.032),
                (rng.uniform(0.055, 0.095), rng.uniform(0.045, 0.080), rng.uniform(0.022, 0.035)),
                "Mat_GroundNoOutline_Sand",
                SAND_PEBBLE_TONES[rng.randrange(len(SAND_PEBBLE_TONES))],
                u_segs=5,
                v_segs=3,
                wobble=0.10,
            )
            placed += 1


def add_subtle_corner_tuft(pb: PartBuilder, cx: float, cy: float, scale: float = 1.0) -> None:
    """Tiny sparse dry-edge meadow tuft at an outer sand corner so solo placement blends organically."""
    s = scale
    for ox, oy, rx, ry, rz, ci in (
        (0.0, 0.0, 0.13, 0.11, 0.08, 0),
        (0.09, -0.05, 0.10, 0.09, 0.065, 1),
        (-0.07, 0.06, 0.09, 0.08, 0.06, 1),
    ):
        pb.add_smooth_ellipsoid(
            (cx + ox * s, cy + oy * s, 0.045 * s),
            (rx * s, ry * s, rz * s),
            "Mat_Foliage_Tuft",
            GRASS_TUFT_TONES[ci],
            u_segs=5,
            v_segs=3,
            wobble=0.12,
        )


def add_canvas_quad(
    pb: PartBuilder,
    p0: Sequence[float],
    p1: Sequence[float],
    p2: Sequence[float],
    p3: Sequence[float],
    col: str,
    thick: float = 0.048,
) -> None:
    v0, v1, v2, v3 = Vector(p0), Vector(p1), Vector(p2), Vector(p3)
    n = (v1 - v0).cross(v3 - v0)
    n = n.normalized() if n.length > 1e-6 else Vector((0.0, 0.0, 1.0))
    if n.z < 0.0:
        n = -n
    off = n * thick
    verts = [
        tuple(v0), tuple(v1), tuple(v2), tuple(v3),
        tuple(v0 + off), tuple(v1 + off), tuple(v2 + off), tuple(v3 + off),
    ]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    pb.add_solid(verts, faces, "Mat_Arch_Awning", col)


def add_matched_dirt_path_ribbon(
    pb: PartBuilder,
    cx: float,
    y_start: float,
    y_end: float,
    w_start: float,
    w_end: float,
    *,
    seed: int = 11,
    pebbles: int = 3,
) -> None:
    """
    Single-surface, zero-Z-fighting worn-earth entry path matching `roadRibbonBuilder.ts` (`DIRT_PATH`):
    warm earth center (`#C19B69 / #B89362`) with `#959258` soft mossy verge sloping to `z=0.002` along
    grass edges while remaining flush (`z=0.014`) right at the street boundary (`y = y_end`).
    """
    midx = pb._mat_idx("Mat_GroundNoOutline_Path")
    ny = 7
    nx = 6
    v_fracs = [0.0, 0.14, 0.30, 0.50, 0.70, 0.86, 1.0]

    grid = []
    for iy in range(ny + 1):
        ty = iy / ny
        y = y_start + (y_end - y_start) * ty
        half_w = 0.5 * (w_start + (w_end - w_start) * ty)
        pin_street = 1.0 - max(0.0, (ty - 0.82) / 0.18)
        row = []
        for ix, uf in enumerate(v_fracs):
            s = (uf - 0.5) * 2.0
            wob = pin_street * (0.022 * math.sin(y * 7.5 + seed) + 0.012 * math.cos(y * 13.0 - seed)) * abs(s)
            x = cx + s * half_w + wob
            is_side_verge = (ix == 0 or ix == nx)
            is_back_edge = (iy == 0)
            if is_side_verge:
                z = 0.002
            elif is_back_edge:
                z = 0.008
            else:
                z = 0.014 + 0.003 * math.sin(uf * math.pi)
            row.append(pb.bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iy in range(ny):
        for ix in range(nx):
            v00, v10, v11, v01 = grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]
            is_verge_quad = (ix == 0 or ix == nx - 1)
            mx = 0.25 * (v00.co.x + v10.co.x + v11.co.x + v01.co.x)
            my = 0.25 * (v00.co.y + v10.co.y + v11.co.y + v01.co.y)
            n_val = 0.5 + 0.28 * math.sin(mx * 2.7 + my * 2.1 + seed) + 0.22 * math.cos(mx * 5.9 - my * 4.7)
            base_col = lerp_hex(DIRT_CENTER_C, DIRT_CENTER_B, max(0.0, min(1.0, n_val)))
            col_hex = lerp_hex(base_col, DIRT_MOSS_VERGE, 0.62) if is_verge_quad else base_col
            try:
                f = pb.bm.faces.new((v00, v10, v11, v01))
            except ValueError:
                continue
            f.material_index = midx
            f[pb.color_layer] = pb._color_id(col_hex, jitter=0.006)
            f.normal_update()
            if f.normal.z < 0.0:
                f.normal_flip()

    rng = random.Random(seed + 77)
    for _ in range(pebbles):
        ty = rng.uniform(0.18, 0.86)
        y = y_start + (y_end - y_start) * ty
        half_w = 0.5 * (w_start + (w_end - w_start) * ty)
        x = cx + rng.uniform(-half_w * 0.55, half_w * 0.55)
        r = rng.uniform(0.032, 0.052)
        pb.add_frustum(
            (x, y, 0.016), r, r * 0.82, 0.011, 6,
            "Mat_GroundNoOutline_Path", DIRT_PEBBLES[rng.randrange(len(DIRT_PEBBLES))],
            rot_deg=(0.0, 0.0, rng.uniform(0.0, 180.0)),
        )


def add_dirt_path_with_left_hearth_alcove(
    pb: PartBuilder,
    cx: float,
    y_start: float,
    y_end: float,
    hearth_xy: tuple[float, float],
    *,
    seed: int = 31,
) -> None:
    """
    Single continuous manifold worn-earth surface combining:
      - Straight road-matched `DIRT_PATH` spur (`w ~ 0.92u`) running flush to `y = y_end`
      - Organic rounded left hearth alcove cradling `hearth_xy` with charred ash vertex tint
        baked directly into the single surface (ZERO overlapping planes, ZERO Z-fighting).
    """
    midx = pb._mat_idx("Mat_GroundNoOutline_Path")
    hx, hy = hearth_xy
    ny = 10
    nx = 10
    u_fracs = [0.0, 0.11, 0.22, 0.34, 0.46, 0.58, 0.70, 0.80, 0.90, 0.96, 1.0]

    grid = []
    for iy in range(ny + 1):
        ty = iy / ny
        y = y_start + (y_end - y_start) * ty
        pin_street = 1.0 - max(0.0, (ty - 0.82) / 0.18)

        dy_h = (y - hy) / 0.46
        bulge = math.exp(-(dy_h * dy_h)) * pin_street
        x_left = (cx - 0.46) - 0.82 * bulge
        x_right = cx + 0.46 + 0.03 * ty

        row = []
        for ix, uf in enumerate(u_fracs):
            wob = pin_street * (0.018 * math.sin(y * 7.2 + seed)) * (1.0 if ix in (0, nx) else 0.0)
            x = x_left + (x_right - x_left) * uf + wob
            is_side_verge = (ix == 0 or ix == nx)
            is_back_edge = (iy == 0)
            if is_side_verge:
                z = 0.002
            elif is_back_edge:
                z = 0.008
            else:
                z = 0.014 + 0.003 * math.sin(uf * math.pi)
            row.append(pb.bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iy in range(ny):
        for ix in range(nx):
            v00, v10, v11, v01 = grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]
            is_verge_quad = (ix == 0 or ix == nx - 1)
            mx = 0.25 * (v00.co.x + v10.co.x + v11.co.x + v01.co.x)
            my = 0.25 * (v00.co.y + v10.co.y + v11.co.y + v01.co.y)
            n_val = 0.5 + 0.28 * math.sin(mx * 2.7 + my * 2.1 + seed) + 0.22 * math.cos(mx * 5.9 - my * 4.7)
            base_col = lerp_hex(DIRT_CENTER_C, DIRT_CENTER_B, max(0.0, min(1.0, n_val)))
            dist_h = math.hypot(mx - hx, my - hy)
            if dist_h < 0.24:
                col_hex = ASH_DARK
            elif dist_h < 0.36:
                t_ash = (dist_h - 0.24) / 0.12
                col_hex = lerp_hex(ASH_DARK, base_col, t_ash)
            elif is_verge_quad:
                col_hex = lerp_hex(base_col, DIRT_MOSS_VERGE, 0.62)
            else:
                col_hex = base_col
            try:
                f = pb.bm.faces.new((v00, v10, v11, v01))
            except ValueError:
                continue
            f.material_index = midx
            f[pb.color_layer] = pb._color_id(col_hex, jitter=0.006)
            f.normal_update()
            if f.normal.z < 0.0:
                f.normal_flip()

    rng = random.Random(seed + 55)
    for px, py in ((cx + 0.18, -0.78), (cx - 0.14, -1.16), (cx + 0.22, -1.32)):
        r = rng.uniform(0.032, 0.048)
        pb.add_frustum(
            (px, py, 0.016), r, r * 0.82, 0.010, 6,
            "Mat_GroundNoOutline_Path", DIRT_PEBBLES[rng.randrange(len(DIRT_PEBBLES))],
            rot_deg=(0.0, 0.0, rng.uniform(0.0, 180.0)),
        )


def clamp_pb_footprint(pb: PartBuilder, half_x: float, half_y: float) -> None:
    for v in pb.bm.verts:
        v.co.x = max(-half_x, min(half_x, v.co.x))
        v.co.y = max(-half_y, min(half_y, v.co.y))
        if v.co.z < 0.0:
            v.co.z = 0.0


# Canonical placeable artifact lighting palette (exact match to `wood_torch.glb` & `street_lamp.glb`)
_TORCH_RIVERSTONES = ("#AEB7BD", "#C2C7C4", "#9AA5AC", "#CBC7BC")
_IRON_DARK = "#363F45"
_GOLD_BRASS = "#E5BC5E"


def add_canonical_wood_torch(
    pb: PartBuilder,
    em: EmissiveBuilder,
    px: float,
    py: float,
    *,
    scale: float = 0.86,
) -> tuple[float, float, float]:
    """Exact 1:1 visual match to placeable `wood_torch.glb` (riverstone collar, iron-banded oak stake, iron brazier, flame)."""
    s = scale
    for i in range(4):
        ang = i * (math.pi * 0.5) + 0.45
        pb.add_smooth_ellipsoid(
            (px + math.cos(ang) * 0.080 * s, py + math.sin(ang) * 0.080 * s, 0.038 * s),
            (0.056 * s, 0.048 * s, 0.038 * s),
            "Mat_Arch_Plinth",
            _TORCH_RIVERSTONES[i % len(_TORCH_RIVERSTONES)],
            u_segs=5,
            v_segs=3,
            wobble=0.08,
            flatten_bottom=0.5,
        )
    pb.add_frustum((px, py, 0.51 * s), 0.054 * s, 0.042 * s, 1.02 * s, 7, "Mat_Prop_Wood", "#6B4125")
    for bz, br in ((0.32, 0.056), (0.86, 0.052)):
        pb.add_frustum((px, py, bz * s), br * s, br * s, 0.052 * s, 7, "Mat_Prop_Iron", _IRON_DARK)
    pb.add_frustum((px, py, 0.985 * s), 0.046 * s, 0.114 * s, 0.11 * s, 7, "Mat_Prop_Iron", _IRON_DARK)
    pb.add_frustum((px, py, 1.075 * s), 0.120 * s, 0.132 * s, 0.030 * s, 7, "Mat_Prop_Iron", "#2C353B")
    em.add_box((px, py, 1.05 * s), (0.086 * s, 0.086 * s, 0.070 * s), "Emissive_Lantern")
    pb.add_frustum((px, py, 1.17 * s), 0.068 * s, 0.012 * s, 0.21 * s, 6, "Mat_Prop_Flame", "#F28B2E")
    pb.add_frustum(
        (px + 0.018 * s, py - 0.010 * s, 1.15 * s),
        0.040 * s,
        0.010 * s,
        0.145 * s,
        5,
        "Mat_Prop_Flame",
        "#F7B63C",
    )
    return (round(px, 4), round(py, 4), round(1.22 * s, 4))


def add_canonical_street_lamp(
    pb: PartBuilder,
    em: EmissiveBuilder,
    px: float,
    py: float,
    *,
    scale: float = 0.78,
) -> tuple[float, float, float]:
    """Exact 1:1 visual match to placeable `street_lamp.glb` (wrought-iron & brass post + hex lantern)."""
    s = scale
    pb.add_frustum((px, py, 0.08 * s), 0.112 * s, 0.082 * s, 0.16 * s, 8, "Mat_Prop_Iron", _IRON_DARK)
    pb.add_frustum((px, py, 0.22 * s), 0.072 * s, 0.052 * s, 0.14 * s, 8, "Mat_Prop_Iron", _IRON_DARK)
    pb.add_frustum((px, py, 0.31 * s), 0.060 * s, 0.060 * s, 0.040 * s, 8, "Mat_Prop_Brass", _GOLD_BRASS)
    pb.add_frustum((px, py, 0.90 * s), 0.044 * s, 0.032 * s, 1.14 * s, 8, "Mat_Prop_Iron", _IRON_DARK)
    pb.add_frustum((px, py, 0.96 * s), 0.046 * s, 0.046 * s, 0.034 * s, 8, "Mat_Prop_Brass", _GOLD_BRASS)
    pb.add_frustum((px, py, 1.49 * s), 0.052 * s, 0.052 * s, 0.042 * s, 8, "Mat_Prop_Brass", _GOLD_BRASS)
    for i in range(4):
        ang = (math.pi * 0.5) * i + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        pb.add_beam_between(
            (px + ca * 0.034 * s, py + sa * 0.034 * s, 1.49 * s),
            (px + ca * 0.120 * s, py + sa * 0.120 * s, 1.62 * s),
            0.018 * s,
            0.018 * s,
            "Mat_Prop_Iron",
            _IRON_DARK,
            bevel=0.0,
        )
    pb.add_frustum((px, py, 1.635 * s), 0.066 * s, 0.118 * s, 0.062 * s, 6, "Mat_Prop_Iron", _IRON_DARK)
    em.add_box((px, py, 1.78 * s), (0.165 * s, 0.165 * s, 0.22 * s), "Emissive_Lantern")
    for k in range(4):
        ang = (math.pi * 0.5) * k + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        pb.add_beam_between(
            (px + ca * 0.100 * s, py + sa * 0.100 * s, 1.66 * s),
            (px + ca * 0.122 * s, py + sa * 0.122 * s, 1.90 * s),
            0.017 * s,
            0.017 * s,
            "Mat_Prop_Iron",
            _IRON_DARK,
            bevel=0.0,
        )
    pb.add_frustum((px, py, 1.94 * s), 0.158 * s, 0.034 * s, 0.090 * s, 6, "Mat_Prop_Iron", _IRON_DARK)
    pb.add_frustum((px, py, 2.02 * s), 0.026 * s, 0.008 * s, 0.072 * s, 6, "Mat_Prop_Brass", _GOLD_BRASS)
    return (round(px, 4), round(py, 4), round(1.80 * s, 4))


BAKED_EARTH = "#85674A"


def add_smooth_warped_dirt_surface(
    pb: PartBuilder,
    y_min: float,
    y_max: float,
    x_bounds_fn: Callable[[float], tuple[float, float]],
    *,
    hearth_xy: tuple[float, float] | None = None,
    seed: int = 411,
    pebble_spots: Sequence[tuple[float, float]] = (),
    scorched_radius: float = 0.40,
    scorched_outer: float = 0.60,
    ny: int = 20,
) -> None:
    """
    Silky-smooth, zero-stair-step single-surface manifold worn-earth patch over a natural meadow grass base:
      - Sweeps flush (`z=0.014`, full `DIRT_PATH` color) at `y = y_min` (street edge)
      - Smoothly tapers every grass-facing side & rounded back cap to `z=0.002` with soft `DIRT_MOSS_VERGE`
      - Optional localized scorched/ash-darkened hearth earth baked directly into vertex colors (zero Z-fighting!)
    """
    midx = pb._mat_idx("Mat_GroundNoOutline_Path")
    u_fracs = [0.0, 0.08, 0.18, 0.30, 0.42, 0.54, 0.66, 0.78, 0.90, 0.96, 1.0]
    nx = len(u_fracs) - 1

    grid = []
    for iy in range(ny + 1):
        ty = iy / ny
        y = y_min + (y_max - y_min) * ty
        xl, xr = x_bounds_fn(y)
        if ty > 0.86:
            t_cap = (ty - 0.86) / 0.14
            shrink = 1.0 - math.sqrt(max(0.0, 1.0 - t_cap * t_cap))
            xm_r = 0.5 * (xl + xr)
            hw_r = max(0.04, 0.5 * (xr - xl) * (1.0 - 0.72 * shrink))
            xl, xr = xm_r - hw_r, xm_r + hw_r

        pin_street = 1.0 - max(0.0, (0.14 - ty) / 0.14)
        row = []
        for ix, uf in enumerate(u_fracs):
            wob = pin_street * (0.016 * math.sin(y * 6.5 + seed)) * (1.0 if ix in (0, nx) else 0.0)
            x = xl + (xr - xl) * uf + wob
            is_grass_edge = (ix == 0 or ix == nx or iy == ny)
            z = 0.002 if is_grass_edge else (0.014 + 0.002 * math.sin(uf * math.pi))
            row.append(pb.bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iy in range(ny):
        for ix in range(nx):
            v00, v10, v11, v01 = grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]
            mx = 0.25 * (v00.co.x + v10.co.x + v11.co.x + v01.co.x)
            my = 0.25 * (v00.co.y + v10.co.y + v11.co.y + v01.co.y)
            is_verge = (ix == 0 or ix == nx - 1 or iy == ny - 1)
            n_val = 0.5 + 0.28 * math.sin(mx * 2.7 + my * 2.1 + seed) + 0.22 * math.cos(mx * 5.9 - my * 4.7)
            base_col = lerp_hex(DIRT_CENTER_C, DIRT_CENTER_B, max(0.0, min(1.0, n_val)))
            col_hex = lerp_hex(base_col, DIRT_MOSS_VERGE, 0.58) if is_verge else base_col

            if hearth_xy is not None:
                d_h = math.hypot(mx - hearth_xy[0], my - hearth_xy[1])
                if d_h < scorched_radius:
                    t_a = d_h / max(1e-4, scorched_radius)
                    hearth_tint = lerp_hex(ASH_DARK, BAKED_EARTH, t_a * 0.85)
                    col_hex = hearth_tint if not is_verge else lerp_hex(hearth_tint, col_hex, 0.45)
                elif d_h < scorched_outer:
                    t_b = (d_h - scorched_radius) / max(1e-4, scorched_outer - scorched_radius)
                    col_hex = lerp_hex(BAKED_EARTH, col_hex, t_b)

            try:
                f = pb.bm.faces.new((v00, v10, v11, v01))
            except ValueError:
                continue
            f.material_index = midx
            f[pb.color_layer] = pb._color_id(col_hex, jitter=0.006)
            f.normal_update()
            if f.normal.z < 0.0:
                f.normal_flip()

    rng = random.Random(seed + 71)
    for px, py in pebble_spots:
        r = rng.uniform(0.030, 0.044)
        pb.add_frustum(
            (px, py, 0.016), r, r * 0.82, 0.010, 6,
            "Mat_GroundNoOutline_Path", DIRT_PEBBLES[rng.randrange(len(DIRT_PEBBLES))],
            rot_deg=(0.0, 0.0, rng.uniform(0.0, 180.0)),
        )
