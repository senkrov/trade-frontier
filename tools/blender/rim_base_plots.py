"""
Trade Frontier — Locked Base Rim Plots (`tools/blender/rim_base_plots.py`)

Production module for the locked 5x5u unbuilt rim plot bases:
  1. `rim_forest_base.glb` (Locked `DF1-B`: Dappled Woodland Hollow & Root Bank)
     - Whisper-soft polar mossy humus relief (`z = 0.005..0.12u`, zero Z-fighting)
     - Half-buried weathered mossy fallen nurse-log
     - Small angular weathered woodland stones embedded 45–50% deep in mossy root banks
     - Soft rounded painterly woodland shrubs (matching `trees.py`) & muted tucked ferns
     - Paired in `worldScene.ts` with live instanced wind-swaying `DF1B_ALL_TREES`
  2. `rim_rock_base.glb` (Locked `RM1`: Stratified Alpine Granite Slope)
     - ONE cohesive continuous sculpted geological alpine granite ridge rising organically
       out of mossy forest earth -> tilted flat-faceted granite strata -> warm sunlit crest
     - Half-buried angular fractured talus scree stones along the front toe
     - Soft painterly woodland shrubs & tucked ferns around the earth collar
     - Paired in `worldScene.ts` with live instanced wind-swaying `RM1_OUTER_TREES`
       (strictly ZERO trees on top of rocks!)

Also exports exact shared geometry/layout primitives (`DF1B_OUTER_TREES`,
`DF1B_INTERIOR_TREES`, `RM1_OUTER_TREES`, `rm1_bedrock_height`,
`add_geological_bedrock_mass`, `add_forest_floor_relief`, `add_angular_buried_stone`,
`add_painterly_woodland_shrub`, `add_muted_woodland_fern`, `add_nurse_log`) so
`logging_camp_t1..t5` and `stone_quarry_t1..t5` carve directly out of the locked base plots!
"""

from __future__ import annotations

import math
import os
import random
import sys
from typing import Callable, Sequence

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import bmesh
from mathutils import Euler, Vector

from bare_sand_kit import clamp_pb_footprint, lerp_hex
from kit import AssetExportRecord, PartBuilder, clear_scene, export_glb_and_record

# ---------------------------------------------------------------------------
# Locked `DF1-B` & `RM1` Tree Layouts (Blender XY: `-Y` faces town meadow!)
# Format: (model_id, bx, by, scale, yaw_rad)
# ---------------------------------------------------------------------------

# Standing outer old-growth frame of `DF1-B` (remains standing when Logging Camp carves interior!)
DF1B_OUTER_TREES: tuple[tuple[str, float, float, float, float], ...] = (
    ("tree_oak_ancient",  -1.88,  1.82, 1.64, 0.7),
    ("tree_pine_ancient", -0.44,  1.94, 1.74, 2.3),
    ("tree_oak_ancient",   1.02,  1.84, 1.60, 3.8),
    ("tree_pine_ancient",  1.96,  1.34, 1.56, 5.2),
    ("tree_pine_ancient", -1.96,  0.46, 1.58, 1.5),
    ("tree_oak_ancient",   1.84,  0.02, 1.50, 2.9),
    ("tree_pine_mature",  -1.86, -0.86, 1.42, 3.1),
    ("tree_oak_mature",    1.56, -1.24, 1.36, 1.2),
)

# Interior harvestable trees of `DF1-B` (felled into cut stumps & clearing when Logging Camp builds!)
DF1B_INTERIOR_TREES: tuple[tuple[str, float, float, float, float], ...] = (
    ("tree_oak_ancient",  -0.82,  0.88, 1.48, 4.4),
    ("tree_pine_ancient",  0.68,  0.74, 1.52, 0.3),
    ("tree_pine_mature",   0.38, -0.58, 1.34, 4.7),
    ("tree_oak_young",    -1.36, -1.72, 1.12, 2.0),
    ("tree_pine_young",    0.94, -1.78, 1.04, 5.5),
)

DF1B_ALL_TREES: tuple[tuple[str, float, float, float, float], ...] = (
    DF1B_OUTER_TREES + DF1B_INTERIOR_TREES
)

# Exact 8 untouched DF1-B perimeter trees that stay standing when Logging Camp carves its U-shaped forest clearing
DF1B_LOGGING_STANDING_TREES: tuple[tuple[str, float, float, float, float], ...] = (
    ("tree_oak_ancient",  -2.02,  1.98, 1.54, 0.7),
    ("tree_pine_ancient", -0.78,  2.10, 1.62, 2.3),
    ("tree_pine_mature",   0.64,  2.12, 1.42, 3.8),
    ("tree_pine_mature",   1.86,  2.06, 1.36, 5.2),
    ("tree_pine_young",    2.18,  1.18, 1.18, 2.9),
    ("tree_pine_mature",  -2.08,  0.68, 1.38, 1.1),
    ("tree_pine_mature",  -2.12, -0.44, 1.32, 1.5),
    ("tree_oak_young",    -2.06, -1.42, 1.20, 2.0),
)

# Soil-rooted framing pines & oaks of `RM1` (strictly ZERO trees on rocks!)
RM1_OUTER_TREES: tuple[tuple[str, float, float, float, float], ...] = (
    ("tree_pine_ancient", -2.04,  1.88, 1.56, 0.6),
    ("tree_pine_mature",  -1.08,  2.14, 1.38, 1.9),
    ("tree_pine_ancient",  1.26,  2.06, 1.52, 3.3),
    ("tree_pine_ancient",  2.06,  1.66, 1.56, 2.2),
    ("tree_pine_mature",  -2.08,  0.46, 1.38, 3.6),
    ("tree_pine_ancient",  2.08,  0.22, 1.44, 4.8),
    ("tree_oak_mature",   -1.98, -0.96, 1.24, 1.2),
    ("tree_pine_mature",   1.98, -1.04, 1.28, 2.9),
    ("tree_pine_young",   -1.66, -1.86, 1.04, 4.1),
    ("tree_oak_young",     1.64, -1.88, 0.98, 0.8),
)

# Exact 8 untouched RM1 soil-rooted perimeter trees framing the carved mountain Stone Quarry
# (6 rear/flank alpine pines + sunlit SW oak + outer young pines — zero trees on rocks & clear isometric sightline!)
RM1_QUARRY_STANDING_TREES: tuple[tuple[str, float, float, float, float], ...] = (
    ("tree_pine_ancient", -2.08,  1.98, 1.54, 0.6),
    ("tree_pine_mature",  -0.92,  2.18, 1.40, 1.9),
    ("tree_pine_mature",   0.78,  2.16, 1.38, 3.3),
    ("tree_pine_mature",   1.96,  1.98, 1.38, 2.2),
    ("tree_pine_young",    2.18,  1.06, 1.14, 4.8),
    ("tree_pine_mature",  -2.18,  0.64, 1.34, 3.6),
    ("tree_oak_mature",   -2.10, -0.68, 1.22, 1.2),
    ("tree_pine_young",   -2.04, -1.56, 1.08, 4.1),
)


# ---------------------------------------------------------------------------
# Deterministic Noise & Smoothstep Helpers
# ---------------------------------------------------------------------------


def _hash2(ix: int, iy: int, seed: int) -> float:
    n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFFFF) / float(0x1000000)


def _vnoise(x: float, y: float, seed: int = 11) -> float:
    ix = math.floor(x)
    iy = math.floor(y)
    fx = x - ix
    fy = y - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    a = _hash2(ix, iy, seed)
    b = _hash2(ix + 1, iy, seed)
    c = _hash2(ix, iy + 1, seed)
    d = _hash2(ix + 1, iy + 1, seed)
    return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy


def _fbm(x: float, y: float, seed: int = 11, octaves: int = 3) -> float:
    val = 0.0
    amp = 0.54
    freq = 1.0
    norm = 0.0
    for o in range(octaves):
        val += amp * _vnoise(x * freq, y * freq, seed + o * 97)
        norm += amp
        freq *= 2.07
        amp *= 0.48
    return val / max(1e-6, norm)


def _ridged(x: float, y: float, seed: int = 23) -> float:
    n = _vnoise(x, y, seed)
    return 1.0 - abs(n * 2.0 - 1.0)


def _smoothstep(e0: float, e1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def _ridge_lobe(
    x: float,
    y: float,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    h: float,
    ang_deg: float,
    sharpness: float = 1.35,
) -> float:
    """Asymmetric natural mountain ridge lobe (crisp crest + broad flared toe)."""
    a = math.radians(ang_deg)
    dx, dy = x - cx, y - cy
    lx = dx * math.cos(a) + dy * math.sin(a)
    ly = -dx * math.sin(a) + dy * math.cos(a)
    d = math.hypot(lx / rx, ly / ry)
    if d >= 1.0:
        return 0.0
    t = 1.0 - d
    return h * (t ** sharpness) * (1.0 + 0.30 * (1.0 - t))


# ---------------------------------------------------------------------------
# Reusable Organic Forest-Floor, Shrub, Stone & Geological Bedrock Primitives
# ---------------------------------------------------------------------------


def add_forest_floor_relief(
    pb: PartBuilder,
    mounds: Sequence[tuple[float, float, float, float, float, str]],
    *,
    seed: int = 101,
) -> None:
    """
    Smooth polar organic woodland humus / mossy root-mound relief cleanly seated at
    `z = 0.005..h` (zero grid-stair triangles, zero coplanar `z=0.000` Z-fighting!).
    """
    midx = pb._mat_idx("Mat_GroundNoOutline_ForestFloor")
    n_ang = 14
    n_rings = 3
    for idx, (mx, my, rx, ry, h, tone_mode) in enumerate(mounds):
        center_z = 0.006 + h * (0.84 + 0.24 * _fbm(mx * 1.4, my * 1.4, seed + idx * 31, 2))
        vc = pb.bm.verts.new(Vector((mx, my, center_z)))
        rings: list[list[bmesh.types.BMVert]] = []
        for r_idx in range(1, n_rings + 1):
            frac = r_idx / n_rings
            ring_v: list[bmesh.types.BMVert] = []
            for a_idx in range(n_ang):
                ang = (math.tau * a_idx) / n_ang
                rad_mod = (
                    0.84
                    + 0.16 * math.sin(ang * 2.0 + seed + idx * 1.7)
                    + 0.10 * math.cos(ang * 3.0 - idx * 1.3)
                )
                wx = mx + math.cos(ang) * rx * frac * rad_mod
                wy = my + math.sin(ang) * ry * frac * rad_mod
                w = max(0.0, 1.0 - frac * frac)
                w = w * w * (3.0 - 2.0 * w)
                n = _fbm(wx * 1.6, wy * 1.6, seed + idx * 31, 2)
                wz = 0.005 + h * w * (0.76 + 0.36 * n)
                ring_v.append(pb.bm.verts.new(Vector((wx, wy, wz))))
            rings.append(ring_v)

        def _paint_face(f: bmesh.types.BMFace) -> None:
            f.material_index = midx
            f.normal_update()
            if f.normal.z < 0.0:
                f.normal_flip()
            fc = f.calc_center_median()
            nt = _fbm(fc.x * 1.8, fc.y * 1.8, seed + 503, 2)
            t_hi = max(0.0, min(1.0, (fc.z - 0.005) / max(0.02, h)))
            if tone_mode == "humus":
                col = lerp_hex("#2A5831", "#4D4935", min(1.0, t_hi * 0.82 + nt * 0.20))
            elif tone_mode == "moss":
                col = lerp_hex("#285A32", "#3E753C", min(1.0, t_hi * 0.70 + nt * 0.30))
            else:
                col = lerp_hex("#2C5835", "#4F5A4B", min(1.0, t_hi * 0.68 + nt * 0.26))
            f[pb.color_layer] = pb._color_id(col, jitter=0.007)

        for a_idx in range(n_ang):
            na = (a_idx + 1) % n_ang
            try:
                _paint_face(pb.bm.faces.new((vc, rings[0][a_idx], rings[0][na])))
            except ValueError:
                pass
        for r_idx in range(n_rings - 1):
            r0, r1 = rings[r_idx], rings[r_idx + 1]
            for a_idx in range(n_ang):
                na = (a_idx + 1) % n_ang
                try:
                    _paint_face(pb.bm.faces.new((r0[a_idx], r1[a_idx], r1[na])))
                except ValueError:
                    pass
                try:
                    _paint_face(pb.bm.faces.new((r0[a_idx], r1[na], r0[na])))
                except ValueError:
                    pass


def add_angular_buried_stone(
    pb: PartBuilder,
    x: float,
    y: float,
    rx: float,
    ry: float,
    h: float,
    *,
    yaw_deg: float = 0.0,
    seed: int = 1,
    sink: float = 0.45,
    mossy: bool = True,
) -> None:
    """
    Crisp natural angular cleavage-faceted stone embedded 45–50% deep into mossy forest soil.
    Never produces smooth round lawn pebbles.
    """
    rng = random.Random(seed)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=1.0)

    planes: list[tuple[Vector, float]] = []
    for _ in range(5):
        a = rng.uniform(0.0, math.tau)
        el = rng.uniform(0.18, 0.82)
        n = Vector((math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el))).normalized()
        planes.append((n, rng.uniform(0.56, 0.78)))

    rot_m = Euler(
        (rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), math.radians(yaw_deg)),
        "XYZ",
    ).to_matrix()
    verts_out: list[Vector] = []
    for v in tmp.verts:
        p = v.co.copy()
        for pn, pd in planes:
            d = p.dot(pn)
            if d > pd:
                p -= pn * ((d - pd) * 0.92)
        p.x *= rx * (1.16 if p.z < 0.0 else 0.92)
        p.y *= ry * (1.16 if p.z < 0.0 else 0.92)
        u = (p.z + 0.82) / 1.64
        p.z = (u - sink) * (h / max(0.25, 1.0 - sink))
        w = rot_m @ p + Vector((x, y, 0.0))
        if w.z < 0.0:
            w.z = 0.0
        verts_out.append(w)

    midx = pb._mat_idx("Mat_Rock_Cliff")
    bm_v = [pb.bm.verts.new(w) for w in verts_out]
    centroid = sum(verts_out, Vector((0.0, 0.0, 0.0))) / max(1, len(verts_out))
    for tf in tmp.faces:
        try:
            f = pb.bm.faces.new([bm_v[v.index] for v in tf.verts])
        except ValueError:
            continue
        f.material_index = midx
        f.normal_update()
        if (f.calc_center_median() - centroid).dot(f.normal) < 0.0:
            f.normal_flip()
        fc = f.calc_center_median()
        nz = f.normal.z
        if mossy and nz > 0.72 and fc.z > h * 0.45 and rng.random() < 0.65:
            fcol = lerp_hex("#456B3D", "#567B48", rng.uniform(0.0, 1.0))
        elif fc.z < h * 0.28:
            fcol = lerp_hex("#47534C", "#596362", rng.uniform(0.0, 1.0))
        elif nz > 0.45:
            fcol = lerp_hex("#7C8486", "#919691", rng.uniform(0.0, 1.0))
        else:
            fcol = lerp_hex("#5A646B", "#6F787E", rng.uniform(0.0, 1.0))
        f[pb.color_layer] = pb._color_id(fcol, jitter=0.012)
    tmp.free()


def add_painterly_woodland_shrub(
    fol_pb: PartBuilder,
    x: float,
    y: float,
    scale: float = 1.0,
    *,
    seed: int = 1,
    tone: str = "deep",
    has_berries: bool = False,
) -> None:
    """Organic low woodland shrub matching `trees.py` rounded painterly leafy-cloud craft."""
    rng = random.Random(seed)
    if tone == "deep":
        pal = ("#1F4E31", "#2B6638", "#3B7A3F", "#4E8D43")
    elif tone == "warm":
        pal = ("#2B6134", "#3B7A3D", "#528F42", "#67A147")
    else:
        pal = ("#1A462F", "#245C37", "#326E3C", "#438042")

    n_puffs = rng.randint(4, 6)
    for k in range(n_puffs):
        ang = (math.tau * k) / n_puffs + rng.uniform(-0.35, 0.35)
        dist = (0.04 if k == 0 else rng.uniform(0.11, 0.21)) * scale
        rx = rng.uniform(0.14, 0.21) * scale
        ry = rng.uniform(0.13, 0.20) * scale
        rz = rng.uniform(0.11, 0.17) * scale
        pz = (0.14 if k == 0 else rng.uniform(0.07, 0.13)) * scale
        col = pal[min(len(pal) - 1, (3 if k == 0 else (1 + (k % 3))))]
        fol_pb.add_smooth_ellipsoid(
            (x + math.cos(ang) * dist, y + math.sin(ang) * dist, pz),
            (rx, ry, rz),
            "Mat_Foliage_Bush",
            col,
            u_segs=6,
            v_segs=4,
            wobble=0.11,
            flatten_bottom=0.58,
            jitter=0.012,
        )
    if has_berries:
        for _ in range(4):
            a = rng.uniform(0.0, math.tau)
            r = rng.uniform(0.12, 0.24) * scale
            fol_pb.add_smooth_ellipsoid(
                (x + math.cos(a) * r, y + math.sin(a) * r, rng.uniform(0.13, 0.22) * scale),
                (0.028, 0.028, 0.028),
                "Mat_Foliage_Berry",
                "#A83834",
                u_segs=4,
                v_segs=3,
            )


def add_muted_woodland_fern(
    fol_pb: PartBuilder,
    x: float,
    y: float,
    scale: float = 0.8,
    *,
    seed: int = 1,
) -> None:
    """Muted deep-woodland arching fern clump tucked naturally against trunks and fallen logs."""
    rng = random.Random(seed)
    n_fronds = rng.randint(5, 7)
    base_yaw = rng.uniform(0.0, math.tau)
    for k in range(n_fronds):
        ang = base_yaw + (math.tau * k) / n_fronds + rng.uniform(-0.22, 0.22)
        flen = rng.uniform(0.24, 0.36) * scale
        fw = rng.uniform(0.048, 0.068) * scale
        arch = rng.uniform(0.09, 0.15) * scale
        dx, dy = math.cos(ang), math.sin(ang)
        px, py = -dy, dx
        p0 = (x + dx * 0.02, y + dy * 0.02, 0.02)
        p1 = (x + dx * flen * 0.54, y + dy * flen * 0.54, arch)
        p2 = (x + dx * flen, y + dy * flen, arch * 0.42)
        verts = [
            (p0[0] - px * fw * 0.35, p0[1] - py * fw * 0.35, p0[2]),
            (p0[0] + px * fw * 0.35, p0[1] + py * fw * 0.35, p0[2]),
            (p1[0] + px * fw,        p1[1] + py * fw,        p1[2]),
            (p1[0] - px * fw,        p1[1] - py * fw,        p1[2]),
            (p2[0],                  p2[1],                  p2[2]),
        ]
        faces = [(0, 1, 2, 3), (3, 2, 4)]
        col = ("#2B6235", "#35723A", "#417E3F")[k % 3]
        fol_pb.add_solid(verts, faces, "Mat_Foliage_Fern", col, jitter=0.010)


def add_nurse_log(
    pb: PartBuilder,
    fol_pb: PartBuilder,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r: float = 0.115,
    *,
    seed: int = 1,
) -> None:
    """Weathered half-buried mossy fallen nurse-log with broken branch stub & moss cushions."""
    pb.add_round_log(p0, p1, r, "Mat_Prop_Log", "#4E3A2A", "#8B7254", sides=7)
    mx = p0[0] * 0.65 + p1[0] * 0.35
    my = p0[1] * 0.65 + p1[1] * 0.35
    mz = p0[2] * 0.65 + p1[2] * 0.35
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    L = max(0.1, math.hypot(dx, dy))
    nx, ny = -dy / L, dx / L
    pb.add_round_log(
        (mx, my, mz + 0.02),
        (mx + nx * 0.24 + dx * 0.14, my + ny * 0.24 + dy * 0.14, mz + 0.14),
        r * 0.42,
        "Mat_Prop_Log",
        "#4A3626",
        "#7E674C",
        sides=5,
    )
    ang_deg = math.degrees(math.atan2(dy, dx))
    for t in (0.28, 0.64):
        bx = p0[0] + dx * t
        by = p0[1] + dy * t
        bz = p0[2] + (p1[2] - p0[2]) * t + r * 0.72
        fol_pb.add_smooth_ellipsoid(
            (bx, by, bz),
            (L * 0.16, r * 0.85, 0.045),
            "Mat_Foliage_Moss",
            "#3C6E3B" if t < 0.5 else "#497D42",
            u_segs=6,
            v_segs=3,
            wobble=0.10,
            flatten_bottom=0.50,
            rot_deg=(0.0, 0.0, ang_deg),
        )


def rm1_bedrock_height(x: float, y: float) -> float:
    """Locked `RM1` Stratified Granite Slope mountain heightfield (shared with Stone Quarry cutouts)."""
    h = 0.0
    h = max(h, _ridge_lobe(x, y, -0.14,  0.68, 1.62, 1.32, 2.48,  14.0, sharpness=1.18))
    h = max(h, _ridge_lobe(x, y,  0.74,  0.18, 1.24, 1.08, 1.84, -22.0, sharpness=1.24))
    h = max(h, _ridge_lobe(x, y, -0.72, -0.34, 1.18, 0.98, 1.18,  28.0, sharpness=1.30))
    h = max(h, _ridge_lobe(x, y,  0.18, -0.74, 1.24, 0.92, 0.82, -12.0, sharpness=1.38))
    return h


def add_geological_bedrock_mass(
    pb: PartBuilder,
    height_fn: Callable[[float, float], float],
    *,
    strike_deg: float = 16.0,
    strata_step: float = 0.42,
    strata_strength: float = 0.54,
    seed: int = 8101,
    res: int = 24,
    span: float = 2.40,
    fresh_cut_mask_fn: Callable[[float, float], float] | None = None,
) -> None:
    """
    Sculpts ONE cohesive, terrain-fused geological alpine granite ridge rising smoothly from
    `z = 0.004u` mossy forest earth into tilted flat-faceted granite strata ledges.
    Optional `fresh_cut_mask_fn(x, y) -> [0..1]` paints freshly quarried lighter chisel-cut
    stone faces where a Stone Quarry cuts directly into the mountain!
    """
    strike_rad = math.radians(strike_deg)
    sx, sy = math.cos(strike_rad), math.sin(strike_rad)

    grid_pts: list[list[tuple[float, float, float]]] = []
    for j in range(res + 1):
        row: list[tuple[float, float, float]] = []
        y = -span + (2.0 * span) * (j / res)
        for i in range(res + 1):
            x = -span + (2.0 * span) * (i / res)
            wx = x + (_fbm(x * 0.85, y * 0.85, seed + 11, 2) - 0.5) * 0.52
            wy = y + (_fbm(x * 0.85 + 7.3, y * 0.85 - 4.1, seed + 29, 2) - 0.5) * 0.52
            h_raw = height_fn(wx, wy)
            if h_raw <= 0.006:
                row.append((x, y, 0.004))
                continue

            rock_t = _smoothstep(0.14, 0.45, h_raw)
            crag = (_ridged(wx * 1.45, wy * 1.45, seed + 53) - 0.42) * 0.28 * rock_t
            h_crag = max(0.0, h_raw + crag)

            tilt_bias = (wx * sx + wy * sy) * 0.18
            s_val = (h_crag + tilt_bias) / strata_step
            s_floor = math.floor(s_val)
            s_frac = s_val - s_floor
            s_terrace = s_floor + _smoothstep(0.0, 0.34, s_frac) * 0.84 + s_frac * 0.16
            h_strat = max(0.0, s_terrace * strata_step - tilt_bias)
            h_final = h_crag * (1.0 - strata_strength * rock_t) + h_strat * (strata_strength * rock_t)

            if h_final < 0.03:
                h_final = 0.004
            row.append((x, y, h_final))
        grid_pts.append(row)

    verts: list[tuple[float, float, float]] = []
    vmap: dict[tuple[int, int], int] = {}
    tris: list[tuple[int, int, int]] = []

    def _vid(jj: int, ii: int) -> int:
        key = (jj, ii)
        if key not in vmap:
            vmap[key] = len(verts)
            verts.append(grid_pts[jj][ii])
        return vmap[key]

    for j in range(res):
        for i in range(res):
            p00 = grid_pts[j][i]
            p10 = grid_pts[j][i + 1]
            p11 = grid_pts[j + 1][i + 1]
            p01 = grid_pts[j + 1][i]
            if max(p00[2], p10[2], p11[2], p01[2]) <= 0.025:
                continue
            v00 = _vid(j, i)
            v10 = _vid(j, i + 1)
            v11 = _vid(j + 1, i + 1)
            v01 = _vid(j + 1, i)
            if abs(p00[2] - p11[2]) < abs(p10[2] - p01[2]):
                if max(p00[2], p10[2], p11[2]) > 0.025:
                    tris.append((v00, v10, v11))
                if max(p00[2], p11[2], p01[2]) > 0.025:
                    tris.append((v00, v11, v01))
            else:
                if max(p00[2], p10[2], p01[2]) > 0.025:
                    tris.append((v00, v10, v01))
                if max(p10[2], p11[2], p01[2]) > 0.025:
                    tris.append((v10, v11, v01))

    midx_rock = pb._mat_idx("Mat_Rock_Cliff")
    midx_earth = pb._mat_idx("Mat_GroundNoOutline_RockEarth")
    bm_v = [pb.bm.verts.new(Vector(p)) for p in verts]

    for a, b, c in tris:
        try:
            f = pb.bm.faces.new((bm_v[a], bm_v[b], bm_v[c]))
        except ValueError:
            continue
        f.normal_update()
        if f.normal.z < 0.0:
            f.normal_flip()
        fc = f.calc_center_median()
        nz = f.normal.z
        w_n = _fbm(fc.x * 1.4, fc.y * 1.4, seed + 191, 2)
        strata_band = math.sin((fc.z + (fc.x * sx + fc.y * sy) * 0.16) * 9.5 + w_n * 2.2) * 0.5 + 0.5
        cut_t = fresh_cut_mask_fn(fc.x, fc.y) if fresh_cut_mask_fn is not None else 0.0

        if fc.z < 0.14 and nz > 0.68 and cut_t < 0.3:
            f.material_index = midx_earth
            col = lerp_hex("#2E5C35", "#515E55", _smoothstep(0.01, 0.14, fc.z) * 0.72 + w_n * 0.28)
        elif fc.z < 0.24 and nz > 0.78 and cut_t < 0.3:
            f.material_index = midx_earth
            col = lerp_hex("#3F5F40", "#616C68", w_n * 0.65 + 0.2)
        else:
            f.material_index = midx_rock
            elev_t = _smoothstep(0.18, 2.25, fc.z)
            base_granite = lerp_hex(
                "#505A61",
                "#89908E",
                min(1.0, elev_t * 0.68 + strata_band * 0.24 + w_n * 0.16),
            )
            if nz < 0.48:
                col = lerp_hex("#454F57", base_granite, 0.58 + strata_band * 0.26)
            elif nz > 0.78 and fc.z < 1.55 and w_n > 0.44 and cut_t < 0.25:
                moss_t = _smoothstep(0.78, 0.92, nz) * _smoothstep(0.44, 0.74, w_n) * 0.78
                col = lerp_hex(base_granite, "#486C3F", moss_t)
            elif fc.z > 1.55 and nz > 0.50:
                col = lerp_hex(base_granite, "#A1A59D", _smoothstep(1.55, 2.35, fc.z) * 0.55)
            else:
                col = base_granite
            if cut_t > 0.05:
                # Freshly quarried lighter warm chisel-split granite tint inside excavated cut!
                col = lerp_hex(col, "#A7ABA5" if nz > 0.55 else "#7D858B", cut_t * 0.55)

        f[pb.color_layer] = pb._color_id(col, jitter=0.010)


# ---------------------------------------------------------------------------
# Production Asset Builders (`rim_forest_base.glb` & `rim_rock_base.glb`)
# ---------------------------------------------------------------------------


def build_rim_forest_base(out_dir: str) -> AssetExportRecord:
    """Locked `DF1-B` Deep Forest base ground relief, nurse-log, buried root stones & woodland shrubs."""
    clear_scene()
    pb = PartBuilder(seed=3201)
    fpb = PartBuilder(seed=3251)

    add_forest_floor_relief(
        pb,
        (
            (-0.65, -0.68, 1.38, 1.18, 0.12, "moss"),
            ( 0.78,  0.15, 1.25, 1.15, 0.10, "humus"),
            (-0.18, -1.48, 1.10, 0.84, 0.09, "humus"),
        ),
        seed=3201,
    )
    add_nurse_log(pb, fpb, (-0.98, -1.12, 0.075), (-0.12, -1.46, 0.068), r=0.115, seed=324)
    add_angular_buried_stone(pb, -0.26, -0.84, 0.28, 0.22, 0.21, yaw_deg=18.0, seed=321, sink=0.45, mossy=True)
    add_angular_buried_stone(pb,  0.04, -0.96, 0.16, 0.13, 0.12, yaw_deg=-26.0, seed=322, sink=0.50, mossy=True)
    add_angular_buried_stone(pb, -1.12, -1.56, 0.20, 0.16, 0.14, yaw_deg=54.0, seed=323, sink=0.48, mossy=False)
    add_angular_buried_stone(pb,  0.54, -1.54, 0.18, 0.14, 0.13, yaw_deg=-15.0, seed=324, sink=0.48, mossy=True)

    add_painterly_woodland_shrub(fpb, -1.56, -0.34, 0.98, seed=341, tone="deep")
    add_painterly_woodland_shrub(fpb, -0.58, -1.64, 0.78, seed=342, tone="warm", has_berries=True)
    add_painterly_woodland_shrub(fpb,  0.24, -1.24, 0.94, seed=343, tone="deep")
    add_painterly_woodland_shrub(fpb,  1.24, -0.76, 0.90, seed=344, tone="pine")
    add_muted_woodland_fern(fpb, -0.84, -1.32, 0.82, seed=345)
    add_muted_woodland_fern(fpb, -0.10, -0.74, 0.78, seed=346)
    add_muted_woodland_fern(fpb,  0.76, -1.38, 0.70, seed=347)

    clamp_pb_footprint(pb, 2.46, 2.46)
    clamp_pb_footprint(fpb, 2.46, 2.46)
    pb.to_object("Rim_Forest_Floor", smooth_angle_deg=24.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "rim_forest_base", "prop", footprint=(5, 5))


def build_rim_rock_base(out_dir: str) -> AssetExportRecord:
    """Locked `RM1` Rocky Mountain continuous stratified alpine granite slope, talus scree & collar shrubs."""
    clear_scene()
    pb = PartBuilder(seed=8101)
    fpb = PartBuilder(seed=8151)

    add_geological_bedrock_mass(
        pb,
        rm1_bedrock_height,
        strike_deg=16.0,
        strata_step=0.42,
        strata_strength=0.54,
        seed=8101,
        res=24,
    )
    add_angular_buried_stone(pb, -0.84, -1.24, 0.36, 0.26, 0.30, yaw_deg=22.0, seed=811, sink=0.40, mossy=True)
    add_angular_buried_stone(pb,  0.54, -1.36, 0.32, 0.24, 0.25, yaw_deg=-34.0, seed=812, sink=0.42, mossy=False)
    add_angular_buried_stone(pb, -0.18, -1.58, 0.24, 0.19, 0.18, yaw_deg=48.0, seed=813, sink=0.46, mossy=False)
    add_angular_buried_stone(pb,  1.06, -1.04, 0.26, 0.20, 0.22, yaw_deg=-15.0, seed=814, sink=0.42, mossy=True)

    add_painterly_woodland_shrub(fpb, -1.48, -1.34, 0.90, seed=815, tone="pine")
    add_painterly_woodland_shrub(fpb,  1.44, -1.26, 0.86, seed=816, tone="deep")
    add_painterly_woodland_shrub(fpb, -1.56,  1.16, 0.96, seed=817, tone="pine")
    add_muted_woodland_fern(fpb, -1.14, -1.52, 0.82, seed=818)
    add_muted_woodland_fern(fpb,  0.94, -1.54, 0.74, seed=819)

    clamp_pb_footprint(pb, 2.46, 2.46)
    clamp_pb_footprint(fpb, 2.46, 2.46)
    pb.to_object("Rim_Rock_Bedrock", smooth_angle_deg=24.0, bake_ground_ao=True)
    fpb.to_object("Wind_Foliage", smooth_angle_deg=55.0, dome_blend=0.78, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "rim_rock_base", "prop", footprint=(5, 5))


def build_rim_base_plots(out_dir: str) -> list[AssetExportRecord]:
    return [
        build_rim_forest_base(out_dir),
        build_rim_rock_base(out_dir),
    ]


if __name__ == "__main__":
    project_root = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    models_dir = os.path.join(project_root, "public", "assets", "models")
    recs = build_rim_base_plots(models_dir)
    for r in recs:
        print(f"[RimBase] {r.stem:20s} tris={r.triangles:5d} verts={r.vertices:5d}")
