"""
Trade Frontier — Subunit Props, Modular 0.5u Borders, Lighting, 2x1 Gates/Bench & 4 Obstacles
(`tools/blender/subunit_props_obstacles.py`)

Exports 15 standalone `.glb` models calibrated directly to the `0.5u` (`1x1` subunit)
and `1.0u x 0.5u` (`2x1` subunit) grid:
1. `0.5u x 0.5u` Modular Borders (neighbor spacing = exact `0.50u`):
   - `wood_fence`, `wood_fence_arm`
   - `stone_wall`, `stone_wall_arm`
   - `trimmed_hedge`, `trimmed_hedge_arm`
2. `0.5u x 0.5u` Street & Camp Lighting:
   - `wood_torch` (separate `"Flame"` object + `light_lantern_01` socket)
   - `street_lamp` (`Emissive_Lantern` + `light_lantern_01` socket)
3. `1.0u x 0.5u` (`2x1` Rotatable Constructs):
   - `wood_gate`
   - `stone_gate`
   - `wood_bench`
4. Clearable Wild Ground Obstacles (`0.5u` `1x1` vs `1.0u` `2x2`):
   - `obstacle_brambles`
   - `obstacle_field_stone`
   - `obstacle_dense_shrub`
   - `obstacle_mossy_boulder`
"""

from __future__ import annotations

import math
import os
import random
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from buildings import (
    CEDAR_PLANK,
    DARK_OAK,
    GOLD_BRASS,
    HONEY_OAK,
    IRON_DARK,
    LIMESTONE_PALETTE,
    RIVERSTONE_PALETTE,
    SANDSTONE_WARM,
    WARM_OAK,
)
from wood_fence_kit import (
    FENCE_CUT_HEX,
    FENCE_POST_HEX,
    FENCE_RAIL_HIGH_HEX,
    FENCE_RAIL_HIGH_Z,
    FENCE_RAIL_LOW_HEX,
    FENCE_RAIL_LOW_Z,
    FENCE_ROPE_ALT_HEX,
    FENCE_ROPE_HEX,
    add_canonical_wood_fence_arm,
    add_canonical_wood_fence_post,
)
import bpy
from kit import (
    AssetExportRecord,
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
    get_vc_material,
)

CUT_WOOD = "#DFB77C"
MOSS_FRESH = "#4FA146"
MOSS_SUN = "#65B84E"
MOSS_DEEP = "#3C8A40"
ROCK_SLATE_PALETTE = ("#9AA6AE", "#B2BDC4", "#839099", "#C2CBD1")
BOXWOOD_DARK = "#36783A"
BOXWOOD_MID = "#489844"
BOXWOOD_TOP = "#62B64D"
FLOWER_DOTS = ("#F2C849", "#EA7FA0", "#F4EFE4")
BUSH_PALETTE = ("#317A42", "#489C46", "#6BC24D", "#53A847")


def _clamp_pb_bounds(
    pb: PartBuilder,
    x_min: float,
    x_max: float,
    y_min: float,
    y_max: float,
    z_min: float = 0.0,
) -> None:
    """Clamp all BMesh vertices strictly inside footprint bounds and flush on ground."""
    for v in pb.bm.verts:
        if v.co.x < x_min:
            v.co.x = x_min
        elif v.co.x > x_max:
            v.co.x = x_max
        if v.co.y < y_min:
            v.co.y = y_min
        elif v.co.y > y_max:
            v.co.y = y_max
        if v.co.z < z_min:
            v.co.z = z_min


# ===========================================================================
# 1. 0.5u x 0.5u Modular Borders (neighbor spacing = exact 0.50u)
# ===========================================================================


def build_wood_fence(out_dir: str) -> AssetExportRecord:
    """Canonical honey-cedar frontier fence post (`0.5u x 0.5u`, `h = 0.72u`, shared with all buildings)."""
    clear_scene()
    pb = PartBuilder(seed=901)

    add_canonical_wood_fence_post(pb, 0.0, 0.0, z0=0.0, with_stones=True)

    _clamp_pb_bounds(pb, -0.24, 0.24, -0.24, 0.24, 0.0)
    pb.to_object("Wood_Fence_Post", smooth_angle_deg=38.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "wood_fence", "wall", footprint=(0.5, 0.5))


def build_wood_fence_arm(out_dir: str) -> AssetExportRecord:
    """Directional `+X` twin split-rail connector (`x = 0.0 -> +0.255u`, heights `0.25u` & `0.52u`, zero pickets)."""
    clear_scene()
    pb = PartBuilder(seed=902)

    add_canonical_wood_fence_arm(pb, length=0.255)

    _clamp_pb_bounds(pb, 0.0, 0.255, -0.24, 0.24, 0.0)
    pb.to_object("Wood_Fence_Arm", smooth_angle_deg=38.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "wood_fence_arm", "wall", footprint=(0.5, 0.5))


# Gritty mossy village cobblestone palette (locked Asset #17 Option 3A, shared with Stone Gate)
COBBLE_VILLAGE_WALL = (
    "#A29A8C",  # warm weathered buff-grey
    "#848885",  # dusty village slate
    "#B0A696",  # sunlit sandstone cobble
    "#6E7270",  # gritty dark granite
    "#928C80",  # warm riverstone mid
    "#787D7B",  # cool fieldstone shadow
)
COBBLE_MORTAR_EARTH = "#433E37"
COBBLE_CAP_BASE = "#7B7971"
COBBLE_CAP_TOP = "#9B9588"
COBBLE_MOSS_DEEP = "#3B6A2E"
COBBLE_MOSS_DAMP = "#4C7E36"
COBBLE_MOSS_OLIVE = "#5B8E3E"


def add_village_cobble_stone(
    pb: PartBuilder,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    col: str,
    *,
    wobble: float = 0.13,
) -> None:
    pb.add_smooth_ellipsoid(
        center,
        radii,
        "Mat_Arch_Stone",
        col,
        u_segs=7,
        v_segs=4,
        wobble=wobble,
        flatten_bottom=0.30,
    )


def add_village_crevice_moss(
    pb: PartBuilder,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    col: str = COBBLE_MOSS_DAMP,
) -> None:
    pb.add_smooth_ellipsoid(
        center,
        radii,
        "Mat_Rock_Moss",
        col,
        u_segs=6,
        v_segs=4,
        wobble=0.14,
        flatten_bottom=0.45,
    )


def add_village_cobble_pier(
    pb: PartBuilder,
    cx: float,
    cy: float,
    *,
    seed: int = 1781,
    height_scale: float = 1.0,
    width_scale: float = 1.0,
    with_cap: bool = True,
) -> None:
    """Locked Asset #17 Option 3A mossy village cobblestone pier w/ two-step chiseled hearthstone cap."""
    rng = random.Random(seed)
    hs = height_scale
    ws = width_scale

    pb.add_box(
        (cx, cy, 0.310 * hs),
        (0.184 * ws, 0.184 * ws, 0.620 * hs),
        "Mat_Arch_Stone",
        COBBLE_MORTAR_EARTH,
        bevel=0.015,
    )

    tiers = (
        (0.086, 0.095, 0.092, 0.088, 0.086, 8, 0.39),
        (0.240, 0.090, 0.088, 0.084, 0.082, 8, 0.00),
        (0.390, 0.086, 0.084, 0.080, 0.078, 8, 0.41),
        (0.532, 0.082, 0.080, 0.076, 0.074, 8, 0.02),
    )
    for ti, (zc, rr, rx, ry, rz, cnt, ph) in enumerate(tiers):
        for i in range(cnt):
            ang = (2.0 * math.pi * i) / cnt + ph + rng.uniform(-0.10, 0.10)
            px = cx + math.cos(ang) * (rr * ws) + rng.uniform(-0.006, 0.006)
            py = cy + math.sin(ang) * (rr * ws) + rng.uniform(-0.006, 0.006)
            pz = zc * hs + rng.uniform(-0.010, 0.010)
            col = COBBLE_VILLAGE_WALL[(ti * 3 + i * 2) % len(COBBLE_VILLAGE_WALL)]
            add_village_cobble_stone(
                pb,
                (px, py, pz),
                (
                    rx * ws * rng.uniform(0.93, 1.07),
                    ry * ws * rng.uniform(0.93, 1.07),
                    rz * hs * rng.uniform(0.93, 1.06),
                ),
                col,
                wobble=0.13,
            )

    if with_cap:
        pb.add_box(
            (cx, cy, 0.622 * hs),
            (0.296 * ws, 0.296 * ws, 0.056),
            "Mat_Arch_Stone",
            COBBLE_CAP_BASE,
            bevel=0.018,
            jitter=0.008,
        )
        pb.add_box(
            (cx, cy, 0.622 * hs + 0.060),
            (0.336 * ws, 0.336 * ws, 0.076),
            "Mat_Arch_Stone",
            COBBLE_CAP_TOP,
            rot_deg=(0.7, -0.6, 1.2),
            bevel=0.026,
            jitter=0.012,
        )

    add_village_crevice_moss(pb, (cx - 0.130 * ws, cy - 0.126 * ws, 0.034), (0.070 * ws, 0.062 * ws, 0.034), COBBLE_MOSS_DEEP)
    add_village_crevice_moss(pb, (cx + 0.124 * ws, cy + 0.120 * ws, 0.030), (0.060 * ws, 0.054 * ws, 0.028), COBBLE_MOSS_DAMP)
    add_village_crevice_moss(pb, (cx - 0.118 * ws, cy - 0.048 * ws, 0.612 * hs), (0.054 * ws, 0.042 * ws, 0.024), COBBLE_MOSS_OLIVE)


def build_stone_wall(out_dir: str) -> AssetExportRecord:
    """
    Asset #17 (Locked Option 3A — Gritty Mossy Village Cobblestone Pier, 0.5u x 0.5u, h ~ 0.72u):
    Full-wrap warm/cool village cobblestones over deeply recessed dark-earth mortar, two-step chiseled
    overhanging hearthstone cap, and subtle creeping base & shoulder moss.
    """
    clear_scene()
    pb = PartBuilder(seed=1781)

    add_village_cobble_pier(pb, 0.0, 0.0, seed=1781, height_scale=1.0, width_scale=1.0, with_cap=True)

    _clamp_pb_bounds(pb, -0.18, 0.18, -0.18, 0.18, 0.0)
    pb.to_object("Stone_Wall_Pier", smooth_angle_deg=34.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "stone_wall", "wall", footprint=(0.5, 0.5))


def build_stone_wall_arm(out_dir: str) -> AssetExportRecord:
    """
    Asset #17 (Locked Option 3A — Directional `+X` Mossy Village Cobblestone Bay Arm, 0.0 -> +0.255u, h ~ 0.58u):
    Dense rounded village cobblestones with organic cobble crown ridge & subtle creeping damp moss.
    """
    clear_scene()
    pb = PartBuilder(seed=1782)

    pb.add_box((0.1275, 0.0, 0.236), (0.255, 0.136, 0.472), "Mat_Arch_Stone", COBBLE_MORTAR_EARTH)

    p = COBBLE_VILLAGE_WALL
    bay_cobbles = (
        # Tier 1
        (0.058, -0.058, 0.080, 0.080, 0.072, 0.078, p[0]),
        (0.160, -0.060, 0.082, 0.090, 0.074, 0.080, p[3]),
        (0.242, -0.058, 0.078, 0.064, 0.072, 0.076, p[1]),
        (0.068,  0.058, 0.082, 0.084, 0.072, 0.078, p[4]),
        (0.172,  0.060, 0.080, 0.088, 0.074, 0.078, p[2]),
        (0.244,  0.058, 0.082, 0.060, 0.072, 0.076, p[5]),
        # Tier 2
        (0.042, -0.054, 0.214, 0.068, 0.070, 0.074, p[2]),
        (0.136, -0.056, 0.212, 0.088, 0.070, 0.076, p[5]),
        (0.228, -0.054, 0.216, 0.076, 0.070, 0.074, p[0]),
        (0.052,  0.054, 0.212, 0.076, 0.070, 0.074, p[1]),
        (0.152,  0.056, 0.216, 0.088, 0.070, 0.076, p[3]),
        (0.236,  0.054, 0.212, 0.068, 0.070, 0.074, p[4]),
        # Tier 3
        (0.064, -0.050, 0.346, 0.084, 0.066, 0.070, p[3]),
        (0.168, -0.050, 0.348, 0.086, 0.066, 0.072, p[1]),
        (0.244, -0.050, 0.344, 0.060, 0.066, 0.068, p[2]),
        (0.048,  0.050, 0.348, 0.072, 0.066, 0.070, p[5]),
        (0.145,  0.050, 0.344, 0.086, 0.066, 0.070, p[0]),
        (0.232,  0.050, 0.346, 0.072, 0.066, 0.070, p[4]),
        # Tier 4
        (0.046, -0.046, 0.462, 0.070, 0.062, 0.062, p[4]),
        (0.142, -0.046, 0.464, 0.086, 0.062, 0.064, p[0]),
        (0.230, -0.046, 0.460, 0.072, 0.062, 0.062, p[3]),
        (0.062,  0.046, 0.464, 0.080, 0.062, 0.062, p[2]),
        (0.162,  0.046, 0.460, 0.084, 0.062, 0.064, p[1]),
        (0.240,  0.046, 0.462, 0.062, 0.062, 0.062, p[5]),
    )
    for cx, cy, cz, rx, ry, rz, col in bay_cobbles:
        add_village_cobble_stone(pb, (cx, cy, cz), (rx, ry, rz), col, wobble=0.14)

    # Organic hand-fitted rounded cobble crown ridge (`h ~ 0.58u`)
    add_village_cobble_stone(pb, (0.055,  0.004, 0.524), (0.074, 0.106, 0.048), p[2], wobble=0.12)
    add_village_cobble_stone(pb, (0.148, -0.004, 0.528), (0.078, 0.108, 0.050), p[0], wobble=0.12)
    add_village_cobble_stone(pb, (0.228,  0.002, 0.522), (0.068, 0.104, 0.046), p[4], wobble=0.12)

    add_village_crevice_moss(pb, (0.115, -0.100, 0.028), (0.060, 0.042, 0.026), COBBLE_MOSS_DAMP)
    add_village_crevice_moss(pb, (0.185,  0.084, 0.492), (0.050, 0.036, 0.022), COBBLE_MOSS_OLIVE)

    _clamp_pb_bounds(pb, 0.0, 0.255, -0.15, 0.15, 0.0)
    pb.to_object("Stone_Wall_Arm", smooth_angle_deg=36.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "stone_wall_arm", "wall", footprint=(0.5, 0.5))


# Asset #20 (Locked Option 1B — Low Cozy Warm-Sunlit Boxwood Hedge, Full 0.50u Bounds, h = 0.40u)
HEDGE_1B_PALETTE = ("#23562B", "#377D38", "#52A243", "#6BB94F")
HEDGE_1B_HEIGHT = 0.40
HEDGE_1B_PROFILE: tuple[tuple[float, float], ...] = (
    (0.246, 0.000),
    (0.250, 0.072),
    (0.246, 0.210),
    (0.230, 0.328),
    (0.186, 0.380),
    (0.108, 0.396),
    (0.000, 0.400),
)


def _hedge_hex_rgb(h: str) -> tuple[float, float, float]:
    s = h.lstrip("#")
    return (int(s[0:2], 16) / 255.0, int(s[2:4], 16) / 255.0, int(s[4:6], 16) / 255.0)


def _hedge_srgb_lin(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _hedge_smoothstep(e0: float, e1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def _hedge_lerp(a: tuple[float, float, float], b: tuple[float, float, float], t: float) -> tuple[float, float, float]:
    t = max(0.0, min(1.0, t))
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def _sample_hedge_1b_vc(
    x: float,
    y: float,
    z: float,
    mottle_amp: float = 0.095,
) -> tuple[float, float, float, float]:
    c_base, c_mid, c_top, c_sun = (_hedge_hex_rgb(h) for h in HEDGE_1B_PALETTE)
    t = max(0.0, min(1.0, z / HEDGE_1B_HEIGHT))
    base_skirt = 0.06
    if t < base_skirt:
        rgb = _hedge_lerp(c_base, c_mid, _hedge_smoothstep(0.0, base_skirt, t) * 0.45)
    elif t < 0.56:
        rgb = _hedge_lerp(c_base, c_mid, _hedge_smoothstep(base_skirt * 0.6, 0.56, t))
    else:
        rgb = _hedge_lerp(c_mid, c_top, _hedge_smoothstep(0.52, 0.92, t))
    rgb = _hedge_lerp(rgb, c_sun, _hedge_smoothstep(0.84, 1.0, t) * 0.52)
    dapple = (
        0.55 * math.sin(x * 16.5 + y * 13.0 + z * 11.0) * math.cos(y * 14.5 - z * 9.5)
        + 0.45 * math.sin(x * 26.0 - y * 22.0 + z * 19.0)
    )
    mult = (1.0 + dapple * mottle_amp) * (0.80 + 0.20 * _hedge_smoothstep(0.0, 0.26, t))
    return (
        _hedge_srgb_lin(max(0.04, min(0.95, rgb[0] * mult))),
        _hedge_srgb_lin(max(0.04, min(0.95, rgb[1] * mult))),
        _hedge_srgb_lin(max(0.04, min(0.95, rgb[2] * mult))),
        1.0,
    )


def _create_hedge_vc_object(
    name: str,
    verts: list[tuple[float, float, float]],
    vcols: list[tuple[float, float, float, float]],
    tris: list[tuple[int, int, int]],
) -> None:
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    mesh.from_pydata(verts, [], tris)
    mesh.materials.append(get_vc_material("Mat_Foliage_Box", roughness=0.92))
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.update()

    ca = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
    loop_colors: list[float] = []
    for loop in mesh.loops:
        loop_colors.extend(vcols[loop.vertex_index])
    ca.data.foreach_set("color", loop_colors)
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)


def build_trimmed_hedge(out_dir: str) -> AssetExportRecord:
    """
    Asset #20 (Locked Option 1B — Low Cozy Warm-Sunlit Boxwood Hedge, exact 0.50u x 0.50u bounds, h = 0.40u):
    Basic, smooth, full-boundary manicured boxwood cushion (`[-0.25, +0.25]`) sitting flush against
    paths, gates, and buildings — works cleanly standalone and meshes seamlessly into spans, corners & 2x2 blocks.
    """
    clear_scene()
    n_u = 20
    p_xy = 0.34
    wave_amp = 0.016
    top_wave = 0.0035

    verts: list[tuple[float, float, float]] = []
    vcols: list[tuple[float, float, float, float]] = []
    tris: list[tuple[int, int, int]] = []

    rings = HEDGE_1B_PROFILE[:-1]
    n_v = len(rings)
    for iv, (rw, pz) in enumerate(rings):
        for iu in range(n_u):
            th = (iu / n_u) * math.tau
            cx, sy_raw = math.cos(th), math.sin(th)
            sx = math.copysign(abs(cx) ** p_xy, cx)
            sy = math.copysign(abs(sy_raw) ** p_xy, sy_raw)
            w = 1.0 + (wave_amp * math.sin(th * 4.0 + iv * 1.1) if 1 <= iv <= 4 else 0.0)
            x = max(-0.250, min(0.250, rw * sx * w))
            y = max(-0.250, min(0.250, rw * sy * w))
            z = pz + (top_wave * math.cos(th * 4.0 + iv) if iv == 3 or iv == 4 else 0.0)
            verts.append((x, y, max(0.0, z)))
            vcols.append(_sample_hedge_1b_vc(x, y, z, mottle_amp=0.095))

    apex_idx = len(verts)
    verts.append((0.0, 0.0, HEDGE_1B_HEIGHT))
    vcols.append(_sample_hedge_1b_vc(0.0, 0.0, HEDGE_1B_HEIGHT, mottle_amp=0.0475))
    bot_idx = len(verts)
    verts.append((0.0, 0.0, 0.0))
    vcols.append(_sample_hedge_1b_vc(0.0, 0.0, 0.0, mottle_amp=0.0475))

    for iv in range(n_v - 1):
        r0, r1 = iv * n_u, (iv + 1) * n_u
        for iu in range(n_u):
            nxt = (iu + 1) % n_u
            tris.append((r0 + iu, r0 + nxt, r1 + nxt))
            tris.append((r0 + iu, r1 + nxt, r1 + iu))
    top_r = (n_v - 1) * n_u
    for iu in range(n_u):
        nxt = (iu + 1) % n_u
        tris.append((top_r + iu, top_r + nxt, apex_idx))
        tris.append((bot_idx, nxt, iu))

    _create_hedge_vc_object("Trimmed_Hedge", verts, vcols, tris)
    return export_glb_and_record(out_dir, "trimmed_hedge", "wall", footprint=(0.5, 0.5))


def build_trimmed_hedge_arm(out_dir: str) -> AssetExportRecord:
    """
    Asset #20 (Locked Option 1B — Seamless `+X` Full-Width Boxwood Arm, `x = 0.0 -> +0.255u`, `±0.249u`, `h = 0.399u`):
    Sweeps the exact Option 1B cross-section with `0.001u` anti-Z-fight inset so adjacent hedges fuse cleanly.
    """
    clear_scene()
    eps = 0.0010
    sec: list[tuple[float, float]] = []
    for rw, pz in HEDGE_1B_PROFILE[:-1]:
        sec.append((-(rw - eps), max(0.0, pz - eps)))
    sec.append((0.0, HEDGE_1B_HEIGHT - eps))
    for rw, pz in reversed(HEDGE_1B_PROFILE[:-1]):
        sec.append(((rw - eps), max(0.0, pz - eps)))

    n_p = len(sec)
    xs = (0.0, 0.085, 0.170, 0.255)
    verts: list[tuple[float, float, float]] = []
    vcols: list[tuple[float, float, float, float]] = []
    tris: list[tuple[int, int, int]] = []
    for px in xs:
        for py, pz in sec:
            verts.append((px, py, pz))
            vcols.append(_sample_hedge_1b_vc(px, py, pz, mottle_amp=0.095))

    for ix in range(len(xs) - 1):
        s0, s1 = ix * n_p, (ix + 1) * n_p
        for ip in range(n_p - 1):
            tris.append((s0 + ip, s1 + ip, s1 + ip + 1))
            tris.append((s0 + ip, s1 + ip + 1, s0 + ip + 1))
        tris.append((s0 + n_p - 1, s1 + n_p - 1, s1))
        tris.append((s0 + n_p - 1, s1, s0))

    _create_hedge_vc_object("Trimmed_Hedge_Arm", verts, vcols, tris)
    return export_glb_and_record(out_dir, "trimmed_hedge_arm", "wall", footprint=(0.5, 0.5))


# ===========================================================================
# 2. 0.5u x 0.5u Street & Camp Lighting (`emitsNightLight`)
# ===========================================================================


def build_wood_torch(out_dir: str) -> AssetExportRecord:
    """
    Asset #16 (Locked Option 2A — Tall X-Lashed Tripod & Open-Ribbed Iron Brazier, 0.5u x 0.5u):
    Three tapered dark-bark poles (`h = 1.09u`) lashed at mid-height (`z = 0.585u`) with hemp rope,
    flaring cleanly outside a ribbed forged-iron fire basket clamped to the poles with iron collars,
    plus separate `"Flame"` node (pivoted at `z = 1.01u`), `Emissive_Hearth` embers, and `light_lantern_01` socket.
    """
    clear_scene()
    pb = PartBuilder(seed=911)
    em = EmissiveBuilder()
    flame_pb = PartBuilder(seed=912)

    iron_mid = "#3C444D"
    # Back leg at 135°, flanking front legs at 255° & 15° -> crisp symmetrical cradle from +45° iso
    tripod_angles = tuple((2.0 * math.pi * i) / 3.0 + math.radians(135.0) for i in range(3))

    for ang in tripod_angles:
        bx, by = math.cos(ang) * 0.172, math.sin(ang) * 0.172
        tx, ty = -math.cos(ang) * 0.148, -math.sin(ang) * 0.148
        pb.add_round_log(
            (bx, by, 0.0),
            (tx, ty, 1.09),
            0.032,
            "Mat_Prop_Log",
            FENCE_POST_HEX,
            FENCE_CUT_HEX,
            sides=7,
            taper=0.80,
        )

    # Thick double hemp-rope lashing locking the tripod crossing (`z = 0.585u`)
    pb.add_frustum((0.0, 0.0, 0.585), 0.076, 0.076, 0.068, 8, "Mat_Prop_Rope", FENCE_ROPE_HEX)
    pb.add_frustum((0.0, 0.0, 0.585), 0.080, 0.080, 0.026, 8, "Mat_Prop_Rope", FENCE_ROPE_ALT_HEX)

    # Open-ribbed forged iron brazier basket nestled cleanly inside the 3 outer cradle poles
    pb.add_frustum((0.0, 0.0, 0.925), 0.052, 0.106, 0.092, 8, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((0.0, 0.0, 1.025), 0.114, 0.122, 0.032, 8, "Mat_Prop_Iron", iron_mid)
    for rib in range(6):
        ang = (2.0 * math.pi * rib) / 6.0 + math.radians(15.0)
        pb.add_beam_between(
            (math.cos(ang) * 0.074, math.sin(ang) * 0.074, 0.90),
            (math.cos(ang) * 0.120, math.sin(ang) * 0.120, 1.07),
            0.018,
            0.018,
            "Mat_Prop_Iron",
            IRON_DARK,
            bevel=0.002,
        )

    # Forged-iron mounting collars clamping the outer rim snugly to each cradling pole (`z = 1.025u`)
    t_clamp = 1.025 / 1.09
    for ang in tripod_angles:
        opp = ang + math.pi
        cx = (math.cos(ang) * 0.172) * (1.0 - t_clamp) + (math.cos(opp) * 0.148) * t_clamp
        cy = (math.sin(ang) * 0.172) * (1.0 - t_clamp) + (math.sin(opp) * 0.148) * t_clamp
        pb.add_frustum((cx, cy, 1.025), 0.032, 0.032, 0.032, 7, "Mat_Prop_Iron", iron_mid)

    # Glowing charcoal ember bed inside bowl
    em.add_tapered_prism((0.0, 0.0, 0.995), 0.076, 0.094, 0.054, 7, "Emissive_Hearth")

    _clamp_pb_bounds(pb, -0.22, 0.22, -0.22, 0.22, 0.0)
    pb.to_object("Wood_Torch_Body", smooth_angle_deg=38.0, bake_ground_ao=True)
    em.to_object("Wood_Torch_Embers")

    # Separate `"Flame"` object pivoted at bowl center (z = 1.01u) with bake_ground_ao=False
    s = 1.08
    flame_pb.add_smooth_ellipsoid((0.0, 0.0, 0.042 * s), (0.068 * s, 0.068 * s, 0.056 * s), "Mat_Prop_Flame", "#EC7424", u_segs=7, v_segs=5, wobble=0.05)
    flame_pb.add_frustum((0.0, 0.0, 0.118 * s), 0.064 * s, 0.011 * s, 0.198 * s, 7, "Mat_Prop_Flame", "#F38D2E")
    flame_pb.add_frustum((0.022 * s, -0.014 * s, 0.095 * s), 0.040 * s, 0.009 * s, 0.148 * s, 6, "Mat_Prop_Flame", "#F8B83C", rot_deg=(9.0, 12.0, 0.0))
    flame_pb.add_frustum((-0.018 * s, 0.016 * s, 0.088 * s), 0.036 * s, 0.009 * s, 0.132 * s, 6, "Mat_Prop_Flame", "#FBD052", rot_deg=(-8.0, -10.0, 0.0))
    flame_pb.to_object("Flame", location=(0.0, 0.0, 1.01), smooth_all=True, bake_ground_ao=False)

    add_light_sockets({"light_lantern_01": (0.0, 0.0, 1.15)})
    return export_glb_and_record(out_dir, "wood_torch", "prop", footprint=(0.5, 0.5))


def _add_square_hanging_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    cx: float,
    cy: float,
    top_ring_z: float,
    scale: float = 1.0,
) -> float:
    """Axis-aligned 4-sided forged-iron hanging carriage lantern with corner mullions & warm glass."""
    s = scale
    iron_matte = "#323840"
    iron_edge = "#464E58"
    brass_warm = "#C8A050"

    pb.add_box((cx, cy, top_ring_z - 0.026 * s), (0.024 * s, 0.024 * s, 0.056 * s), "Mat_Prop_Iron", iron_edge, bevel=0.003)
    hood_top_z = top_ring_z - 0.054 * s
    pb.add_frustum((cx, cy, hood_top_z - 0.012 * s), 0.028 * s, 0.010 * s, 0.030 * s, 8, "Mat_Prop_Brass", brass_warm)
    pb.add_frustum((cx, cy, hood_top_z - 0.065 * s), 0.148 * s, 0.036 * s, 0.086 * s, 4, "Mat_Prop_Iron", iron_matte, rot_deg=(0, 0, 45))

    glass_top_z = hood_top_z - 0.108 * s
    glass_h = 0.215 * s
    glass_cz = glass_top_z - glass_h * 0.5
    glass_bot_z = glass_top_z - glass_h

    pb.add_box((cx, cy, glass_top_z), (0.192 * s, 0.192 * s, 0.024 * s), "Mat_Prop_Iron", iron_edge, bevel=0.004)
    pb.add_box((cx, cy, glass_bot_z), (0.146 * s, 0.146 * s, 0.026 * s), "Mat_Prop_Iron", iron_matte, bevel=0.004)
    pb.add_frustum((cx, cy, glass_bot_z - 0.026 * s), 0.016 * s, 0.062 * s, 0.034 * s, 4, "Mat_Prop_Iron", iron_matte, rot_deg=(0, 0, 45))

    em.add_box((cx, cy, glass_cz), (0.142 * s, 0.142 * s, glass_h - 0.014 * s), "Emissive_Lantern")

    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pb.add_beam_between(
                (cx + sx * 0.064 * s, cy + sy * 0.064 * s, glass_bot_z + 0.006 * s),
                (cx + sx * 0.084 * s, cy + sy * 0.084 * s, glass_top_z - 0.006 * s),
                0.018 * s,
                0.018 * s,
                "Mat_Prop_Iron",
                iron_matte,
                bevel=0.002,
            )
    return glass_cz


def build_street_lamp(out_dir: str) -> AssetExportRecord:
    """Locked Option 1: Classic Timber-Gallows Hanging Street Lamp (cut-stone plinth, milled-oak post & braced arm, hanging carriage lantern, h ~ 1.90u)."""
    clear_scene()
    pb = PartBuilder(seed=2201)
    em = EmissiveBuilder()

    stone_slate = "#9D9C94"
    stone_buff = "#B2ACA0"
    stone_light = "#C0B9AB"
    oak_dark = "#5A3D24"
    oak_frame = "#6E4B2C"
    cedar_mid = "#B48347"
    cedar_warm = "#C59355"
    iron_matte = "#323840"
    iron_edge = "#464E58"

    # Stepped weathered cut-stone plinth (`z = 0.0..0.34u`) matching Cobble 3B & Stonemason
    pb.add_box((0.0, 0.0, 0.085), (0.33, 0.33, 0.17), "Mat_Arch_Stone", stone_slate, bevel=0.018, jitter=0.006)
    pb.add_box((0.0, 0.0, 0.245), (0.245, 0.245, 0.16), "Mat_Arch_Stone", stone_buff, bevel=0.016, jitter=0.005)
    pb.add_box((0.0, 0.0, 0.338), (0.270, 0.270, 0.042), "Mat_Arch_Stone", stone_light, bevel=0.012, jitter=0.004)

    # Offset slightly toward -X so the hanging lantern balances cleanly inside the 0.5u plot
    px = -0.055
    # Forged-iron base shoe + sturdy chamfered dark-oak post (`h = 1.90u`)
    pb.add_box((px, 0.0, 0.405), (0.145, 0.145, 0.10), "Mat_Prop_Iron", iron_matte, bevel=0.008)
    pb.add_box((px, 0.0, 1.115), (0.105, 0.105, 1.48), "Mat_Prop_Wood", oak_dark, bevel=0.012)
    # Warm honey-cedar mid-shaft trim collar + forged-iron banding straps
    pb.add_box((px, 0.0, 0.92), (0.116, 0.116, 0.24), "Mat_Prop_Wood", cedar_mid, bevel=0.010)
    for bz in (0.795, 1.045, 1.56):
        pb.add_box((px, 0.0, bz), (0.124, 0.124, 0.032), "Mat_Prop_Iron", iron_edge, bevel=0.004)
    # Beveled timber post cap (`z = 1.88u`)
    pb.add_box((px, 0.0, 1.875), (0.142, 0.142, 0.046), "Mat_Prop_Wood", oak_frame, bevel=0.010)

    # Mortised horizontal milled-oak gallows arm extending toward `+X` + diagonal knee brace
    pb.add_box((0.055, 0.0, 1.765), (0.37, 0.082, 0.076), "Mat_Prop_Wood", cedar_warm, bevel=0.010)
    pb.add_beam_between((px + 0.02, 0.0, 1.50), (0.135, 0.0, 1.755), 0.058, 0.058, "Mat_Prop_Wood", oak_frame, bevel=0.008)
    # Forged iron strap clasping arm end
    pb.add_box((0.185, 0.0, 1.765), (0.044, 0.094, 0.088), "Mat_Prop_Iron", iron_matte, bevel=0.004)

    # Warm glowing 4-sided carriage lantern hanging cleanly at `(0.175, 0.0)`
    lx = 0.175
    lcz = _add_square_hanging_lantern(pb, em, lx, 0.0, 1.725, scale=1.06)

    _clamp_pb_bounds(pb, -0.24, 0.28, -0.22, 0.22, 0.0)
    pb.to_object("Street_Lamp_Body", smooth_angle_deg=38.0, bake_ground_ao=True)
    em.to_object("Street_Lamp_Emissive")
    add_light_sockets({"light_lantern_01": (lx, 0.0, lcz)})
    return export_glb_and_record(out_dir, "street_lamp", "prop", footprint=(0.5, 0.5))


# ===========================================================================
# 3. 1.0u x 0.5u (2x1 Rotatable Constructs)
# ===========================================================================


def _add_ajar_gate_door(
    pb: PartBuilder,
    hinge_x: float,
    hinge_y: float,
    width: float,
    height: float,
    inward_x_sign: float,
    swing_angle_deg: float,
    plank_cols: tuple[str, str],
    iron_studded: bool = False,
) -> None:
    """Build a swung-open ajar plank gate leaf hinged at `(hinge_x, hinge_y)` opening toward `+Y`."""
    rad = math.radians(swing_angle_deg)
    ux = inward_x_sign * math.cos(rad)
    uy = math.sin(rad)
    rot_z = math.degrees(math.atan2(uy, ux))

    # 3 vertical timber planks along local leaf span
    n_planks = 3
    pw = width / n_planks
    for pi in range(n_planks):
        d = (pi + 0.5) * pw
        px = hinge_x + ux * d
        py = hinge_y + uy * d
        pb.add_box(
            (px, py, 0.04 + height * 0.5),
            (pw - 0.006, 0.036, height),
            "Mat_Arch_Timber",
            plank_cols[pi % len(plank_cols)],
            rot_deg=(0.0, 0.0, rot_z),
            bevel=0.004,
            jitter=0.010,
        )

    # Two horizontal iron hinge straps + optional iron studs
    mid_d = width * 0.5
    mx = hinge_x + ux * mid_d
    my = hinge_y + uy * mid_d
    for hz in (0.18, 0.52):
        pb.add_box(
            (mx, my, hz),
            (width * 0.88, 0.048, 0.038),
            "Mat_Prop_Iron",
            IRON_DARK,
            rot_deg=(0.0, 0.0, rot_z),
            bevel=0.003,
        )
        if iron_studded:
            for sd in (0.22, 0.50, 0.78):
                sx = hinge_x + ux * (width * sd)
                sy = hinge_y + uy * (width * sd)
                pb.add_box(
                    (sx, sy, hz),
                    (0.022, 0.056, 0.022),
                    "Mat_Prop_Iron",
                    "#54626E",
                    rot_deg=(0.0, 0.0, rot_z),
                )


def build_wood_gate(out_dir: str) -> AssetExportRecord:
    """
    Asset #15 (Locked Option 1A — Closed Double Cross-Braced Timber Ranch Gate, 1.0u x 0.5u):
    Stout dark-bark round gateposts (`x = ±0.39u`, `h = 0.86u`) with X-lashed hemp fence ties
    and twin full-width cross-braced honey-cedar doors meeting at a forged-iron center latch.
    """
    clear_scene()
    pb = PartBuilder(seed=921)

    cedar_light = "#D1A266"
    iron_mid = "#4A525C"

    for sx in (-0.39, 0.39):
        pb.add_round_log(
            (sx, 0.0, 0.0),
            (sx, 0.0, 0.86),
            0.082,
            "Mat_Prop_Log",
            FENCE_POST_HEX,
            FENCE_CUT_HEX,
            sides=8,
            taper=0.86,
        )
        for rz, rad in ((FENCE_RAIL_LOW_Z, 0.088), (FENCE_RAIL_HIGH_Z, 0.086)):
            pb.add_frustum((sx, 0.0, rz), rad, rad, 0.032, 8, "Mat_Prop_Rope", FENCE_ROPE_HEX, rot_deg=(11.0, 0.0, 15.0))
            pb.add_frustum((sx, 0.0, rz), rad, rad, 0.032, 8, "Mat_Prop_Rope", FENCE_ROPE_ALT_HEX, rot_deg=(-11.0, 0.0, -15.0))
        pb.add_frustum((sx, 0.0, 0.74), 0.080, 0.079, 0.036, 8, "Mat_Prop_Rope", FENCE_ROPE_HEX)

    # Twin full-width (`0.30u` each) cross-braced cedar ranch doors meeting at center seam (`x = ±0.014u`)
    for side in (-1.0, 1.0):
        x_hinge = side * 0.305
        x_nose = side * 0.014
        pb.add_box((x_hinge, 0.0, 0.38), (0.044, 0.048, 0.56), "Mat_Arch_Timber", FENCE_RAIL_LOW_HEX, bevel=0.006)
        pb.add_box((x_nose + side * 0.020, 0.0, 0.40), (0.044, 0.048, 0.60), "Mat_Arch_Timber", FENCE_RAIL_LOW_HEX, bevel=0.006)
        xm = 0.5 * (x_hinge + x_nose)
        span = abs(x_hinge - x_nose)
        pb.add_box((xm, 0.0, 0.19), (span, 0.044, 0.064), "Mat_Arch_Timber", FENCE_RAIL_LOW_HEX, bevel=0.006)
        pb.add_box((xm, 0.0, 0.41), (span, 0.042, 0.058), "Mat_Arch_Timber", FENCE_RAIL_HIGH_HEX, bevel=0.006)
        pb.add_box((xm, 0.0, 0.63), (span, 0.046, 0.068), "Mat_Arch_Timber", cedar_light, bevel=0.007)
        pb.add_beam_between(
            (x_hinge, 0.0, 0.21),
            (x_nose + side * 0.020, 0.0, 0.61),
            0.036,
            0.048,
            "Mat_Arch_Timber",
            "#B6834A",
            bevel=0.005,
        )
        for hz in (0.21, 0.61):
            pb.add_box((side * 0.325, 0.0, hz), (0.115, 0.062, 0.034), "Mat_Prop_Iron", IRON_DARK, bevel=0.004)

    # Central wrought-iron crossbar latch & handle plate bridging the center seam (`z = 0.48u`)
    pb.add_box((0.0, 0.0, 0.48), (0.115, 0.068, 0.032), "Mat_Prop_Iron", IRON_DARK, bevel=0.004)
    for sy in (-0.038, 0.038):
        pb.add_box((0.0, sy, 0.48), (0.040, 0.018, 0.056), "Mat_Prop_Iron", iron_mid, bevel=0.003)

    _clamp_pb_bounds(pb, -0.48, 0.48, -0.24, 0.24, 0.0)
    pb.to_object("Wood_Gate", smooth_angle_deg=38.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "wood_gate", "wall", footprint=(1.0, 0.5))


def _add_cobble_gate_pillar(
    pb: PartBuilder,
    cx: float,
    height: float,
    *,
    seed: int = 1810,
    with_cap: bool = True,
) -> None:
    """Stout mossy village cobblestone gatepost centered at `x = ±0.385u` matching locked Stone Wall Option 3A."""
    rng = random.Random(seed)
    pb.add_box((cx, 0.0, height * 0.5), (0.115, 0.165, height), "Mat_Arch_Stone", COBBLE_MORTAR_EARTH, bevel=0.012)

    n_tiers = max(4, int(round(height / 0.165)))
    dz = height / n_tiers
    for ti in range(n_tiers):
        zc = (ti + 0.5) * dz
        t = ti / max(1, n_tiers - 1)
        rx_ring = 0.056 - 0.008 * t
        ry_ring = 0.088 - 0.010 * t
        srx = 0.062 - 0.006 * t
        sry = 0.072 - 0.006 * t
        srz = dz * 0.56
        ph = 0.38 if (ti % 2 == 0) else 0.0
        for i in range(6):
            ang = (2.0 * math.pi * i) / 6.0 + ph + rng.uniform(-0.08, 0.08)
            px = cx + math.cos(ang) * rx_ring + rng.uniform(-0.004, 0.004)
            py = math.sin(ang) * ry_ring + rng.uniform(-0.005, 0.005)
            pz = zc + rng.uniform(-0.008, 0.008)
            col = COBBLE_VILLAGE_WALL[(ti * 3 + i * 2 + (0 if cx < 0 else 1)) % len(COBBLE_VILLAGE_WALL)]
            add_village_cobble_stone(
                pb,
                (px, py, pz),
                (srx * rng.uniform(0.92, 1.07), sry * rng.uniform(0.92, 1.07), srz * rng.uniform(0.94, 1.06)),
                col,
                wobble=0.13,
            )

    if with_cap:
        cz_base = height + 0.020
        pb.add_box((cx, 0.0, cz_base), (0.190, 0.275, 0.052), "Mat_Arch_Stone", COBBLE_CAP_BASE, bevel=0.015, jitter=0.006)
        pb.add_box(
            (cx, 0.0, cz_base + 0.054),
            (0.205, 0.305, 0.068),
            "Mat_Arch_Stone",
            COBBLE_CAP_TOP,
            rot_deg=(0.5, -0.5 if cx < 0 else 0.5, 0.8),
            bevel=0.020,
            jitter=0.008,
        )

    sx_out = -1.0 if cx < 0 else 1.0
    add_village_crevice_moss(pb, (cx + sx_out * 0.068, -0.118, 0.032), (0.048, 0.056, 0.032), COBBLE_MOSS_DEEP)
    add_village_crevice_moss(pb, (cx - sx_out * 0.056,  0.112, 0.028), (0.044, 0.050, 0.028), COBBLE_MOSS_DAMP)
    add_village_crevice_moss(pb, (cx + sx_out * 0.052, -0.095, height * 0.88), (0.040, 0.042, 0.022), COBBLE_MOSS_OLIVE)


def _add_cobble_gate_double_doors(pb: PartBuilder, *, door_h: float = 0.64) -> None:
    """Closed full-width arched-top heavy oak double doors w/ iron hinge straps, studs & center ring pulls."""
    iron_mid = "#4A525C"
    iron_stud = "#5A6570"
    oak_tones = ("#8E5A31", "#7A4B28", "#A0693B", "#7A4B28")
    planks_per_leaf = 4
    leaf_w = 0.274
    pw = leaf_w / planks_per_leaf

    for side in (-1.0, 1.0):
        x_outer = side * 0.286
        x_inner = side * 0.012
        xm = 0.5 * (x_outer + x_inner)

        for pi in range(planks_per_leaf):
            frac = (pi + 0.5) / planks_per_leaf
            px = x_outer + (x_inner - x_outer) * frac
            ph = door_h + 0.095 * math.sin(frac * math.pi * 0.5)
            pb.add_box((px, 0.0, 0.04 + ph * 0.5), (pw - 0.006, 0.048, ph), "Mat_Arch_Timber", oak_tones[pi % 4], bevel=0.006, jitter=0.006)

        pb.add_box((xm, 0.0, 0.085), (leaf_w, 0.058, 0.052), "Mat_Arch_Timber", DARK_OAK, bevel=0.006)
        for hz in (0.20, 0.52):
            pb.add_box((xm + side * 0.018, 0.0, hz), (leaf_w * 0.90, 0.062, 0.040), "Mat_Prop_Iron", IRON_DARK, bevel=0.004)
            for sd in (0.20, 0.52, 0.80):
                sx = x_outer + (x_inner - x_outer) * sd
                pb.add_box((sx, 0.0, hz), (0.022, 0.072, 0.022), "Mat_Prop_Iron", iron_stud)

        for sy in (-0.036, 0.036):
            pb.add_box((side * 0.056, sy, 0.42), (0.034, 0.016, 0.058), "Mat_Prop_Iron", iron_mid, bevel=0.003)
            pb.add_frustum((side * 0.056, sy + math.copysign(0.014, sy), 0.39), 0.022, 0.022, 0.014, 8, "Mat_Prop_Iron", IRON_DARK, rot_deg=(90.0, 0.0, 0.0))

    pb.add_box((0.0, 0.0, 0.44), (0.092, 0.070, 0.026), "Mat_Prop_Iron", IRON_DARK, bevel=0.003)


def build_stone_gate(out_dir: str) -> AssetExportRecord:
    """
    Asset #18A (Locked Option 1 — Cobblestone Gate, 1.0u x 0.5u, h ~ 0.91u):
    Open-top twin mossy village cobblestone gateposts (`x = ±0.385u`) with two-step chiseled caps
    flanking closed arched-top heavy oak double doors with forged-iron hinge straps & ring pulls.
    """
    clear_scene()
    pb = PartBuilder(seed=1801)

    for sx in (-0.385, 0.385):
        _add_cobble_gate_pillar(pb, sx, height=0.80, seed=1811 if sx < 0 else 1812, with_cap=True)
    _add_cobble_gate_double_doors(pb, door_h=0.64)

    _clamp_pb_bounds(pb, -0.48, 0.48, -0.24, 0.24, 0.0)
    pb.to_object("Stone_Gate", smooth_angle_deg=34.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "stone_gate", "wall", footprint=(1.0, 0.5))


def build_stone_arch_gate(out_dir: str) -> AssetExportRecord:
    """
    Asset #18B (Locked Option 2 — Arched Cobblestone Gate, 1.0u x 0.5u, h ~ 1.32u):
    Twin mossy village cobblestone gateposts (`x = ±0.385u`) supporting a tight radial voussoir stone
    archway crowned with a proud central keystone & creeping moss over closed iron-strapped double doors.
    """
    clear_scene()
    pb = PartBuilder(seed=1802)

    for sx in (-0.385, 0.385):
        _add_cobble_gate_pillar(pb, sx, height=0.84, seed=1821 if sx < 0 else 1822, with_cap=False)
        pb.add_box((sx, 0.0, 0.875), (0.200, 0.285, 0.072), "Mat_Arch_Stone", COBBLE_CAP_BASE, bevel=0.016, jitter=0.008)

    arch_cz = 0.845
    arch_r = 0.368
    for theta_deg, col in (
        (-64.0, COBBLE_VILLAGE_WALL[1]),
        (-32.0, COBBLE_VILLAGE_WALL[0]),
        ( 32.0, COBBLE_VILLAGE_WALL[4]),
        ( 64.0, COBBLE_VILLAGE_WALL[3]),
    ):
        th = math.radians(theta_deg)
        ax = arch_r * math.sin(th)
        az = arch_cz + arch_r * math.cos(th)
        pb.add_box(
            (ax, 0.0, az),
            (0.222, 0.256, 0.148),
            "Mat_Arch_Stone",
            col,
            rot_deg=(0.0, theta_deg, 0.0),
            bevel=0.020,
            jitter=0.008,
        )

    pb.add_box((0.0, 0.0, arch_cz + arch_r + 0.014), (0.196, 0.280, 0.198), "Mat_Arch_Stone", COBBLE_CAP_TOP, bevel=0.022, jitter=0.007)
    add_village_crevice_moss(pb, (-0.235, -0.055, 1.225), (0.068, 0.058, 0.024), COBBLE_MOSS_OLIVE)
    add_village_crevice_moss(pb, ( 0.355,  0.078, 0.915), (0.052, 0.048, 0.024), COBBLE_MOSS_DAMP)

    _add_cobble_gate_double_doors(pb, door_h=0.72)

    _clamp_pb_bounds(pb, -0.48, 0.48, -0.24, 0.24, 0.0)
    pb.to_object("Stone_Arch_Gate", smooth_angle_deg=34.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "stone_arch_gate", "wall", footprint=(1.0, 0.5))


def build_wood_bench(out_dir: str) -> AssetExportRecord:
    """
    Asset #21 (Locked Option 1A — Frontier Carpenter's Milled-Cedar Bench, 1.0u x 0.5u rotatable):
    Chunky seasoned dark-oak trestle frames (`#5A3D24` / `#6E4B2C`) matching Cottage & Wooden Gate,
    3 thick hand-planed honey-cedar seat planks (`z_top = 0.342u`), 2 wide reclined backrest boards
    (`h = 0.652u`), tenoned wooden armrests, and forged-iron corner brackets & rear backrest straps.
    """
    clear_scene()
    pb = PartBuilder(seed=2111)

    oak_dark = "#5A3D24"
    oak_frame = "#6E4B2C"
    cedar_mid = "#B48347"
    cedar_warm = "#C59355"
    cedar_light = "#D2A468"
    iron_forged = "#363C44"
    iron_rivet = "#4E5660"

    for sx in (-0.350, 0.350):
        pb.add_beam_between((sx, -0.158, 0.0), (sx, -0.136, 0.448), 0.062, 0.060, "Mat_Prop_Wood", oak_dark, bevel=0.008)
        pb.add_beam_between((sx,  0.158, 0.0), (sx,  0.138, 0.312), 0.062, 0.060, "Mat_Prop_Wood", oak_dark, bevel=0.008)
        pb.add_beam_between((sx,  0.138, 0.298), (sx, 0.178, 0.652), 0.056, 0.056, "Mat_Prop_Wood", oak_dark, bevel=0.008)
        pb.add_box((sx, 0.002, 0.288), (0.056, 0.300, 0.054), "Mat_Prop_Wood", oak_frame, bevel=0.007)
        pb.add_box((sx, 0.000, 0.112), (0.048, 0.290, 0.044), "Mat_Prop_Wood", oak_frame, bevel=0.006)
        pb.add_beam_between((sx, -0.164, 0.452), (sx, 0.146, 0.468), 0.072, 0.040, "Mat_Prop_Wood", oak_frame, bevel=0.008)
        pb.add_box((sx, -0.140, 0.288), (0.068, 0.042, 0.044), "Mat_Prop_Iron", iron_forged, bevel=0.004)
        pb.add_box((sx,  0.140, 0.288), (0.068, 0.042, 0.044), "Mat_Prop_Iron", iron_forged, bevel=0.004)

    pb.add_box((0.0, 0.015, 0.112), (0.72, 0.048, 0.048), "Mat_Prop_Wood", oak_dark, bevel=0.006)
    pb.add_box((0.0, 0.000, 0.288), (0.050, 0.270, 0.046), "Mat_Prop_Wood", oak_dark, bevel=0.006)

    for sy, col in ((-0.108, cedar_light), (0.000, cedar_warm), (0.108, cedar_mid)):
        pb.add_box((0.0, sy, 0.324), (0.88, 0.096, 0.038), "Mat_Prop_Wood", col, bevel=0.008, jitter=0.007)
        for sx in (-0.350, 0.350):
            pb.add_box((sx, sy, 0.344), (0.018, 0.018, 0.008), "Mat_Prop_Iron", iron_rivet)

    for by, bz, col in ((0.144, 0.478, cedar_warm), (0.164, 0.606, cedar_light)):
        pb.add_box((0.0, by, bz), (0.88, 0.040, 0.110), "Mat_Prop_Wood", col, rot_deg=(-9.5, 0.0, 0.0), bevel=0.008, jitter=0.007)
    for sx in (-0.350, 0.350):
        pb.add_beam_between((sx, 0.125, 0.435), (sx, 0.152, 0.635), 0.028, 0.016, "Mat_Prop_Iron", iron_forged, bevel=0.003)

    _clamp_pb_bounds(pb, -0.45, 0.45, -0.20, 0.20, 0.0)
    pb.to_object("Wood_Bench", smooth_angle_deg=38.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "wood_bench", "prop", footprint=(1.0, 0.5))


# ===========================================================================
# 4. Clearable Wild Ground Obstacles (`0.5u` 1x1 vs `1.0u` 2x2)
# ===========================================================================


def build_obstacle_brambles(out_dir: str) -> AssetExportRecord:
    """Low thorny berry & dry vine tangle (`±0.23u`, `h ~ 0.34u`)."""
    clear_scene()
    pb = PartBuilder(seed=931)
    rng = pb.rng

    # Arching thorny bramble canes crisscrossing inside ±0.22u
    canes = (
        ((-0.18, -0.12, 0.0), (-0.06, -0.04, 0.24), (0.08, 0.04, 0.31), (0.20, 0.10, 0.02), "#5C3F28"),
        ((0.16, -0.16, 0.0), (0.05, -0.05, 0.26), (-0.08, 0.06, 0.22), (-0.19, 0.14, 0.01), "#4A3220"),
        ((-0.14, 0.15, 0.0), (-0.02, 0.05, 0.29), (0.09, -0.04, 0.23), (0.18, -0.14, 0.02), "#6A4B30"),
        ((0.02, -0.19, 0.0), (0.00, -0.06, 0.21), (-0.02, 0.07, 0.34), (-0.03, 0.19, 0.03), "#543924"),
    )
    for p0, p1, p2, p3, col in canes:
        pb.add_segmented_limb((p0, p1, p2, p3), (0.020, 0.017, 0.014, 0.010), 5, "Mat_Trunk_Bush", col, cap_ends=True)

    # Low tangled bramble leaf clusters & wild dark-berry clusters
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0 + rng.uniform(-0.2, 0.2)
        rad = rng.uniform(0.06, 0.14)
        pb.add_smooth_ellipsoid(
            (math.cos(ang) * rad, math.sin(ang) * rad, rng.uniform(0.08, 0.20)),
            (0.072, 0.058, 0.046),
            "Mat_Foliage_Bush",
            ("#3A7A3A", "#4C9242", "#2F6636")[i % 3],
            u_segs=6,
            v_segs=4,
            wobble=0.08,
            flatten_bottom=0.35,
        )

    for bx, by, bz, col in (
        (-0.06, -0.05, 0.23, "#9E2E42"),
        (0.07, 0.04, 0.28, "#BA3B4D"),
        (0.01, -0.09, 0.18, "#88263A"),
        (-0.09, 0.07, 0.21, "#BA3B4D"),
        (0.09, -0.06, 0.24, "#9E2E42"),
    ):
        pb.add_smooth_ellipsoid((bx, by, bz), (0.024, 0.024, 0.022), "Mat_Prop_Berry", col, u_segs=6, v_segs=4, wobble=0.0)

    _clamp_pb_bounds(pb, -0.23, 0.23, -0.23, 0.23, 0.0)
    pb.to_object("Obstacle_Brambles", smooth_all=True, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "obstacle_brambles", "prop", footprint=(0.5, 0.5))


def build_obstacle_field_stone(out_dir: str) -> AssetExportRecord:
    """Cluster of 3 rough half-buried meadow fieldstones (`±0.23u`, `h ~ 0.28u`)."""
    clear_scene()
    pb = PartBuilder(seed=932)

    stones = (
        (-0.04, 0.03, 0.145, 0.115, 0.28, (6.0, -5.0), 28.0, ROCK_SLATE_PALETTE[0], True),
        (0.11, -0.05, 0.105, 0.090, 0.20, (-5.0, 6.0), 94.0, ROCK_SLATE_PALETTE[2], False),
        (-0.08, -0.10, 0.090, 0.078, 0.15, (4.0, 4.0), 162.0, ROCK_SLATE_PALETTE[1], False),
        (0.08, 0.11, 0.055, 0.046, 0.09, (0.0, 0.0), 42.0, ROCK_SLATE_PALETTE[3], False),
    )
    for cx, cy, rx, ry, h, tilt, yaw, col, has_moss in stones:
        pb.add_frustum(
            (cx, cy, h * 0.44),
            r_bottom=rx * 1.04,
            r_top=rx * 0.72,
            height=h * 0.88,
            sides=7,
            mat_name="Mat_Rock_Slate",
            hex_color=col,
            rot_deg=(tilt[0], tilt[1], yaw),
            scale_xy=(1.0, ry / rx),
            bevel=min(0.026, rx * 0.18),
            jitter=0.015,
        )
        if has_moss:
            pb.add_smooth_ellipsoid(
                (cx + 0.015, cy - 0.01, h * 0.84),
                (rx * 0.60, ry * 0.56, 0.036),
                "Mat_Rock_Moss",
                MOSS_FRESH,
                u_segs=7,
                v_segs=4,
                wobble=0.09,
                flatten_bottom=0.45,
            )

    _clamp_pb_bounds(pb, -0.23, 0.23, -0.23, 0.23, 0.0)
    pb.to_object("Obstacle_Field_Stone", smooth_angle_deg=42.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "obstacle_field_stone", "prop", footprint=(0.5, 0.5))


def build_obstacle_dense_shrub(out_dir: str) -> AssetExportRecord:
    """Lush overgrown wild bush clump (`±0.46u`, `h ~ 0.72u`) w/ berries & curled ferns."""
    clear_scene()
    fol_pb = PartBuilder(seed=933)
    berry_pb = PartBuilder(seed=934)
    rng = fol_pb.rng

    # Woody lower stem & curled fern skirt fronds
    berry_pb.add_frustum((0.0, 0.0, 0.11), 0.11, 0.075, 0.22, 7, "Mat_Trunk_Bush", "#493527")
    fern_cols = ("#2D6E42", "#459646", "#64BA4C")
    for fi in range(6):
        ang = (2.0 * math.pi * fi) / 6.0 + 0.28 + rng.uniform(-0.14, 0.14)
        fol_pb.add_sweeping_bough_cluster(
            origin=(0.0, 0.0, 0.06),
            outward_dir=(math.cos(ang), math.sin(ang), 0.14),
            length=0.38,
            width=0.16,
            thickness=0.045,
            arch_up=0.20,
            tip_droop=0.14,
            mat_name="Mat_Foliage_Fern",
            hex_color=fern_cols[fi % len(fern_cols)],
            roll_deg=rng.uniform(-5.0, 5.0),
            u_segs=6,
            ring_sides=5,
        )

    # Multi-lobed lush overgrown shrub billows (strictly within ±0.45u, z <= 0.72u)
    lobes = (
        (0.0, 0.0, 0.44, 0.28, 0.27, 0.27),
        (-0.20, -0.14, 0.30, 0.22, 0.21, 0.19),
        (0.21, -0.12, 0.32, 0.21, 0.20, 0.18),
        (-0.15, 0.20, 0.33, 0.22, 0.21, 0.19),
        (0.18, 0.18, 0.29, 0.20, 0.19, 0.17),
        (0.02, -0.02, 0.56, 0.18, 0.18, 0.16),
    )
    for idx, (lx, ly, lz, rx, ry, rz) in enumerate(lobes):
        fol_pb.add_smooth_ellipsoid(
            (lx, ly, lz),
            (rx, ry, rz),
            "Mat_Foliage_Bush",
            BUSH_PALETTE[idx % len(BUSH_PALETTE)],
            u_segs=8,
            v_segs=5,
            wobble=0.07,
            flatten_bottom=0.35,
        )

    # Cheerful crimson woodland berries nestled across sunlit lobes
    berry_cols = ("#D9433B", "#EB5E4F", "#C73832")
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for b in range(10):
        ang = b * golden * 1.7 + 0.3
        elev = 0.26 + 0.30 * ((b % 5) / 4.0)
        rad = 0.34 - 0.14 * ((elev - 0.26) / 0.30)
        berry_pb.add_smooth_ellipsoid(
            (math.cos(ang) * rad, math.sin(ang) * rad, elev),
            (0.034, 0.034, 0.032),
            "Mat_Prop_Berry",
            berry_cols[b % len(berry_cols)],
            u_segs=6,
            v_segs=4,
            wobble=0.0,
        )

    _clamp_pb_bounds(fol_pb, -0.46, 0.46, -0.46, 0.46, 0.02)
    fol_pb.to_object(
        "Wind_Foliage",
        crown_dome_center=(0.0, 0.0, 0.36),
        dome_blend=0.84,
        smooth_all=True,
        bake_ground_ao=False,
        foliage_gradient_colors=("#275E3E", "#489A47", "#8ED44E"),
        foliage_z_range=(0.02, 0.72),
    )
    _clamp_pb_bounds(berry_pb, -0.46, 0.46, -0.46, 0.46, 0.0)
    berry_pb.to_object("Obstacle_Dense_Shrub_Berries", smooth_all=True, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "obstacle_dense_shrub", "prop", footprint=(1.0, 1.0))


def build_obstacle_mossy_boulder(out_dir: str) -> AssetExportRecord:
    """Weathered granite boulder (`±0.46u`, `h ~ 0.76u`) draped with thick emerald moss cap."""
    clear_scene()
    pb = PartBuilder(seed=935)

    # Stratified weathered granite boulder + companion shoulder outcrops (strictly inside ±0.45u)
    boulders = (
        (-0.05, 0.03, 0.35, 0.30, 0.72, (4.0, -3.5), 24.0, ROCK_SLATE_PALETTE[0]),
        (0.22, -0.13, 0.21, 0.18, 0.44, (-4.0, 4.0), 82.0, ROCK_SLATE_PALETTE[2]),
        (-0.20, -0.17, 0.18, 0.15, 0.32, (3.0, 3.0), 146.0, ROCK_SLATE_PALETTE[1]),
        (0.16, 0.22, 0.15, 0.13, 0.26, (-2.0, -3.0), 210.0, ROCK_SLATE_PALETTE[3]),
    )
    for cx, cy, rx, ry, h, tilt, yaw, col in boulders:
        pb.add_frustum(
            (cx, cy, h * 0.44),
            r_bottom=rx * 1.04,
            r_top=rx * 0.74,
            height=h * 0.88,
            sides=7,
            mat_name="Mat_Rock_Slate",
            hex_color=col,
            rot_deg=(tilt[0], tilt[1], yaw),
            scale_xy=(1.0, ry / rx),
            bevel=min(0.048, rx * 0.18),
            jitter=0.015,
        )

    # Thick draped emerald moss cap (`Mat_Foliage_Moss`) crowning the granite
    pb.add_smooth_ellipsoid(
        (-0.04, 0.03, 0.66),
        (0.24, 0.20, 0.095),
        "Mat_Foliage_Moss",
        MOSS_FRESH,
        u_segs=9,
        v_segs=5,
        rot_deg=(3.0, -3.0, 22.0),
        wobble=0.10,
        flatten_bottom=0.45,
    )
    pb.add_smooth_ellipsoid(
        (0.14, -0.07, 0.46),
        (0.14, 0.12, 0.068),
        "Mat_Foliage_Moss",
        MOSS_SUN,
        u_segs=8,
        v_segs=4,
        rot_deg=(-6.0, 6.0, 74.0),
        wobble=0.10,
        flatten_bottom=0.45,
    )

    _clamp_pb_bounds(pb, -0.46, 0.46, -0.46, 0.46, 0.0)
    pb.to_object("Obstacle_Mossy_Boulder", smooth_angle_deg=42.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "obstacle_mossy_boulder", "prop", footprint=(1.0, 1.0))


# ===========================================================================
# Master Export Function & Standalone Self-Verification
# ===========================================================================


def build_subunit_props_obstacles(out_dir: str) -> list[AssetExportRecord]:
    return [
        build_wood_fence(out_dir),
        build_wood_fence_arm(out_dir),
        build_stone_wall(out_dir),
        build_stone_wall_arm(out_dir),
        build_trimmed_hedge(out_dir),
        build_trimmed_hedge_arm(out_dir),
        build_wood_torch(out_dir),
        build_street_lamp(out_dir),
        build_wood_gate(out_dir),
        build_stone_gate(out_dir),
        build_stone_arch_gate(out_dir),
        build_wood_bench(out_dir),
        build_obstacle_brambles(out_dir),
        build_obstacle_field_stone(out_dir),
        build_obstacle_dense_shrub(out_dir),
        build_obstacle_mossy_boulder(out_dir),
    ]


def _verify_exports(out_dir: str, records: list[AssetExportRecord]) -> None:
    assert len(records) == 16, f"Expected 16 assets, got {len(records)}"
    eps = 0.002

    for rec in records:
        glb_path = os.path.join(out_dir, rec.file)
        assert os.path.isfile(glb_path) and os.path.getsize(glb_path) > 256, f"Missing GLB {glb_path}"
        bmin = rec.bbox_three_yup["min"]
        bmax = rec.bbox_three_yup["max"]
        size = rec.bbox_three_yup["size"]

        # Note: Three.js Y-up maps Blender (X, Y, Z) -> (X, Z, -Y)
        min_x, max_x = bmin[0], bmax[0]
        min_y, max_y = bmin[1], bmax[1]
        min_z, max_z = bmin[2], bmax[2]

        if rec.stem != "wood_fence_arm":
            assert -0.01 <= min_y <= 0.04, f"{rec.stem}: ungrounded min_y={min_y}"

        if rec.stem.endswith("_arm"):
            assert min_x >= -eps and max_x <= 0.255 + eps, f"{rec.stem}: arm X out of [0, 0.255]: [{min_x}, {max_x}]"
            assert min_z >= -0.25 - eps and max_z <= 0.25 + eps, f"{rec.stem}: arm Y(Z) out of ±0.25: [{min_z}, {max_z}]"
        elif rec.footprint == [0.5, 0.5]:
            assert min_x >= -0.25 - eps and max_x <= 0.25 + eps, f"{rec.stem}: X out of ±0.25: [{min_x}, {max_x}]"
            assert min_z >= -0.25 - eps and max_z <= 0.25 + eps, f"{rec.stem}: Y(Z) out of ±0.25: [{min_z}, {max_z}]"
        elif rec.footprint == [1.0, 0.5]:
            assert min_x >= -0.50 - eps and max_x <= 0.50 + eps, f"{rec.stem}: 2x1 X out of ±0.50: [{min_x}, {max_x}]"
            assert min_z >= -0.25 - eps and max_z <= 0.25 + eps, f"{rec.stem}: 2x1 Y(Z) out of ±0.25: [{min_z}, {max_z}]"
        elif rec.footprint == [1.0, 1.0]:
            assert min_x >= -0.48 - eps and max_x <= 0.48 + eps, f"{rec.stem}: 1x1 X out of ±0.48: [{min_x}, {max_x}]"
            assert min_z >= -0.48 - eps and max_z <= 0.48 + eps, f"{rec.stem}: 1x1 Y(Z) out of ±0.48: [{min_z}, {max_z}]"

        if rec.stem == "wood_torch":
            assert "Flame" in rec.nodes, f"wood_torch missing 'Flame' node: {rec.nodes}"
            assert "Mat_Prop_Flame" in rec.materials, f"wood_torch missing Mat_Prop_Flame: {rec.materials}"
            assert "light_lantern_01" in rec.sockets_three_yup, f"wood_torch missing light socket: {rec.sockets_three_yup}"
        if rec.stem == "street_lamp":
            assert "Emissive_Lantern" in rec.materials, f"street_lamp missing Emissive_Lantern: {rec.materials}"
            assert "light_lantern_01" in rec.sockets_three_yup, f"street_lamp missing light socket: {rec.sockets_three_yup}"

        print(
            f"  [OK] {rec.stem:<22} cat={rec.category:<4} fp={rec.footprint} "
            f"tris={rec.triangles:<4} size=({size[0]:.3f}, {size[1]:.3f}, {size[2]:.3f}) "
            f"x=[{min_x:.3f},{max_x:.3f}] z=[{min_z:.3f},{max_z:.3f}]"
        )


if __name__ == "__main__":
    project_root = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    test_out = os.path.join(project_root, ".tmp", "test_3f")
    os.makedirs(test_out, exist_ok=True)
    exported = build_subunit_props_obstacles(test_out)
    _verify_exports(test_out, exported)
    print(f"Verified all {len(exported)} subunit props/obstacles in {test_out}")
