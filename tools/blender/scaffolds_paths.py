"""
Trade Frontier — Scaffolds, Warm Sandstone Paths, Cedar Fences & Dressed Stone Walls
(`tools/blender/scaffolds_paths.py`)

Exports 9 supporting architectural & infrastructure GLB models:
- `scaffold_3x3.glb`, `scaffold_4x4.glb`, `scaffold_5x5.glb`
- `path_dirt.glb`, `path_stone.glb` (strictly `Mat_GroundNoOutline_*`, `outlineMask = 0.0`)
- `wood_fence.glb`, `wood_fence_arm.glb` (modular N/S/E/W honey-cedar fence)
- `stone_wall.glb`, `stone_wall_arm.glb` (modular N/S/E/W clean limestone & emerald-moss wall)
"""

from __future__ import annotations

import math
import bpy

from buildings import (
    AWNING_CREAM,
    BRICK_PALETTE,
    CEDAR_PLANK,
    HONEY_OAK,
    IRON_DARK,
    LIMESTONE_PALETTE,
    PAVER_SAND,
    RIVERSTONE_PALETTE,
    SANDSTONE_WARM,
    WARM_OAK,
)
from kit import (
    AssetExportRecord,
    PartBuilder,
    clear_scene,
    export_glb_and_record,
    get_vc_material,
)

DIRT_PEBBLE_PALETTE = ("#C4A272", "#B29062", "#D1B282", "#A68458")
STONE_PAVER_PALETTE = PAVER_SAND
MOSS_FRESH = "#4FA146"
MOSS_SUN = "#65B84E"
CUT_WOOD = "#DFB77C"


def _build_scaffold(out_dir: str, stem: str, span: int, seed: int) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=seed)

    half = span * 0.5 - 0.36
    levels = 1 if span == 3 else 2
    top_h = 1.66 if span == 3 else (2.44 if span == 4 else (2.82 if span == 5 else 2.54))

    if span <= 3:
        grid_pts: tuple[float, ...] = (-half, half)
    elif span <= 5:
        grid_pts = (-half, 0.0, half)
    else:
        grid_pts = (-half, -half * 0.34, half * 0.34, half)
    pole_coords = [
        (px, py)
        for px in grid_pts
        for py in grid_pts
        if abs(px) >= half - 0.01 or abs(py) >= half - 0.01
    ]

    for idx, (px, py) in enumerate(pole_coords):
        pb.add_smooth_ellipsoid(
            (px, py, 0.11),
            (0.18, 0.17, 0.13),
            "Mat_Arch_Plinth",
            RIVERSTONE_PALETTE[idx % len(RIVERSTONE_PALETTE)],
            u_segs=8,
            v_segs=5,
            flatten_bottom=0.55,
        )
        h_jit = pb.rng.uniform(-0.07, 0.12)
        pb.add_round_log((px, py, 0.05), (px, py, top_h + h_jit), 0.058, "Mat_Arch_Timber", HONEY_OAK, CUT_WOOD, sides=8)
        for lv in range(levels):
            lz = 0.94 + lv * 1.02
            if lz < top_h:
                pb.add_frustum((px, py, lz), 0.082, 0.082, 0.08, 8, "Mat_Prop_Rope", SANDSTONE_WARM)

    for lv in range(levels):
        lz = 0.94 + lv * 1.02
        for fy in (-half, half):
            pb.add_round_log((-half - 0.14, fy, lz), (half + 0.14, fy, lz), 0.044, "Mat_Arch_Timber", WARM_OAK, CUT_WOOD, sides=7)
        for fx in (-half, half):
            pb.add_round_log((fx, -half - 0.14, lz), (fx, half + 0.14, lz), 0.044, "Mat_Arch_Timber", WARM_OAK, CUT_WOOD, sides=7)

        for p_off in (-0.12, 0.12):
            pb.add_box((0.0, -half + p_off, lz + 0.055), (half * 2.0 + 0.14, 0.20, 0.052), "Mat_Arch_Timber", CUT_WOOD if p_off < 0 else CEDAR_PLANK, bevel=0.006)
            pb.add_box((half - p_off, 0.0, lz + 0.055), (0.20, half * 2.0 + 0.14, 0.052), "Mat_Arch_Timber", CEDAR_PLANK if p_off < 0 else CUT_WOOD, bevel=0.006)

        z_bot = 0.18 + lv * 1.02
        pb.add_round_log((-half, half, z_bot), (half, half, lz), 0.036, "Mat_Arch_Timber", CEDAR_PLANK, CUT_WOOD, sides=6)
        pb.add_round_log((-half, -half, z_bot), (-half, half, lz), 0.036, "Mat_Arch_Timber", CEDAR_PLANK, CUT_WOOD, sides=6)

    # Leaning wooden ladder on front-left (-Y)
    lx = -half * 0.54
    for sx in (lx - 0.16, lx + 0.16):
        pb.add_round_log((sx, -half - 0.34, 0.0), (sx, -half + 0.02, 1.26), 0.030, "Mat_Arch_Timber", WARM_OAK, CUT_WOOD, sides=6)
    for r in range(5):
        t = (r + 0.5) / 5.0
        pb.add_round_log((lx - 0.18, -half - 0.34 + 0.36 * t, 1.26 * t), (lx + 0.18, -half - 0.34 + 0.36 * t, 1.26 * t), 0.022, "Mat_Arch_Timber", CUT_WOOD, CUT_WOOD, sides=6)

    # Overhead rope pulley arm + stacked limestone, golden planks, warm kiln bricks & cream canvas drop-cloth
    pb.add_round_log((half, half, top_h - 0.16), (half - 0.56, half - 0.56, top_h + 0.22), 0.052, "Mat_Arch_Timber", WARM_OAK, CUT_WOOD, sides=7)
    pb.add_frustum((half - 0.48, half - 0.48, top_h + 0.12), 0.12, 0.12, 0.06, 10, "Mat_Prop_Iron", IRON_DARK, rot_deg=(90.0, 0.0, 45.0))
    pb.add_box((half - 0.48, half - 0.48, top_h - 0.42), (0.035, 0.035, 1.06), "Mat_Prop_Rope", SANDSTONE_WARM)

    pb.add_box((-0.34, 0.28, 0.14), (0.70, 0.46, 0.28), "Mat_Arch_Plinth", LIMESTONE_PALETTE[0], bevel=0.016)
    pb.add_box((-0.28, 0.28, 0.40), (0.54, 0.36, 0.24), "Mat_Arch_Plinth", LIMESTONE_PALETTE[2], bevel=0.016)
    for tier in range(3):
        pb.add_box((0.46, -0.22, 0.08 + tier * 0.11), (0.80, 0.44, 0.08), "Mat_Prop_Planks", CUT_WOOD if tier % 2 == 0 else CEDAR_PLANK, bevel=0.006)
    pb.add_box((0.44, 0.44, 0.16), (0.50, 0.40, 0.32), "Mat_Arch_Chimney", BRICK_PALETTE[0], bevel=0.014)
    pb.add_canvas_tarp(
        [(-half + 0.02, half - 0.64, 1.02), (-half + 0.72, half - 0.64, 1.02), (-half + 0.72, half - 0.02, 0.96), (-half + 0.02, half - 0.02, 0.96)],
        "Mat_Prop_Canvas",
        AWNING_CREAM,
        sag=0.08,
    )

    pb.to_object(f"Scaffold_{span}x{span}", smooth_angle_deg=38.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, stem, "scaffold", footprint=(span, span))


def build_scaffold_3x3(out_dir: str) -> AssetExportRecord:
    return _build_scaffold(out_dir, "scaffold_3x3", 3, seed=601)


def build_scaffold_4x4(out_dir: str) -> AssetExportRecord:
    return _build_scaffold(out_dir, "scaffold_4x4", 4, seed=602)


def build_scaffold_5x5(out_dir: str) -> AssetExportRecord:
    return _build_scaffold(out_dir, "scaffold_5x5", 5, seed=603)


def build_scaffold_6x6(out_dir: str) -> AssetExportRecord:
    return _build_scaffold(out_dir, "scaffold_6x6", 6, seed=604)


def build_scaffold_7x7(out_dir: str) -> AssetExportRecord:
    return _build_scaffold(out_dir, "scaffold_7x7", 7, seed=605)


def build_path_dirt(out_dir: str) -> AssetExportRecord:
    """
    Asset #13 (Locked Option 1 — Clean Sunlit Packed-Earth Trail, 1.0x1.0u exact tile bounds):
    Full-boundary (`[-0.50, +0.50] x [-0.50, +0.50]`) smooth vertex-colored warm golden-ochre packed-earth
    tile matching `src/render/roadRibbonBuilder.ts` 1:1 for the Build Drawer icon & placement preview ghost
    (strictly `Mat_GroundNoOutline_DirtPath`, `outlineMask = 0.0`).
    """
    clear_scene()

    def _hex_rgb(h: str) -> tuple[float, float, float]:
        s = h.lstrip("#")
        return (int(s[0:2], 16) / 255.0, int(s[2:4], 16) / 255.0, int(s[4:6], 16) / 255.0)

    def _srgb_lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    def _lerp(a: tuple[float, float, float], b: tuple[float, float, float], t: float) -> tuple[float, float, float]:
        t = max(0.0, min(1.0, t))
        return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)

    def _smoothstep(e0: float, e1: float, x: float) -> float:
        t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
        return t * t * (3.0 - 2.0 * t)

    c_deep = _hex_rgb("#B6905D")
    c_mid = _hex_rgb("#C19C68")
    c_warm = _hex_rgb("#CBA874")
    c_rim = _hex_rgb("#9B7E52")

    # 8x8 subdivided exact [-0.50, +0.50] tile with gently beveled 0.024u profile (clean in UI thumb & ghost!)
    subs = 8
    cols = subs + 1
    verts: list[tuple[float, float, float]] = []
    vcols: list[tuple[float, float, float, float]] = []
    tris: list[tuple[int, int, int]] = []

    for iy in range(cols):
        v = iy / subs
        py = -0.50 + v * 1.00
        for ix in range(cols):
            u = ix / subs
            px = -0.50 + u * 1.00
            edist = min(u, 1.0 - u, v, 1.0 - v)
            taper = _smoothstep(0.0, 0.14, edist)
            pz = 0.002 + taper * 0.022
            n = max(0.0, min(1.0, 0.5 + 0.28 * math.sin(px * 2.2 + py * 1.7 + 0.4) + 0.22 * math.cos(px * 4.6 - py * 3.9)))
            col = _lerp(c_deep, c_mid, n * 2.0) if n < 0.5 else _lerp(c_mid, c_warm, (n - 0.5) * 2.0)
            col = _lerp(col, c_warm, _smoothstep(0.18, 0.48, edist) * 0.20)
            rim_t = 1.0 - _smoothstep(0.0, 0.14, edist)
            if rim_t > 0.001:
                col = _lerp(col, c_rim, rim_t * 0.65)
            verts.append((px, py, pz))
            vcols.append((_srgb_lin(col[0]), _srgb_lin(col[1]), _srgb_lin(col[2]), 1.0))

    for iy in range(subs):
        for ix in range(subs):
            a = iy * cols + ix
            b = a + 1
            c = a + cols + 1
            d = a + cols
            tris.append((a, b, c))
            tris.append((a, c, d))

    mesh = bpy.data.meshes.new("Path_Dirt_Mesh")
    mesh.from_pydata(verts, [], tris)
    mesh.materials.append(get_vc_material("Mat_GroundNoOutline_DirtPath", roughness=0.92))
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.update()

    ca = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
    loop_colors: list[float] = []
    for loop in mesh.loops:
        loop_colors.extend(vcols[loop.vertex_index])
    ca.data.foreach_set("color", loop_colors)
    mesh.update()

    obj = bpy.data.objects.new("Path_Dirt", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return export_glb_and_record(out_dir, "path_dirt", "path", footprint=(1, 1))


def build_path_stone(out_dir: str) -> AssetExportRecord:
    """
    Asset #19 (Locked Option 3B — Weathered Slate-Buff Flagstone Road, 1.0x1.0u exact tile bounds):
    Full-boundary (`[-0.50, +0.50] x [-0.50, +0.50]`) soft ash-earth mortar bed with continuous
    organic Voronoi weathered slate-buff flagstones matching `src/render/roadRibbonBuilder.ts` 1:1
    for the Build Drawer icon & placement preview ghost (`Mat_GroundNoOutline_StonePath`).
    """
    clear_scene()

    def _hex_rgb(h: str) -> tuple[float, float, float]:
        s = h.lstrip("#")
        return (int(s[0:2], 16) / 255.0, int(s[2:4], 16) / 255.0, int(s[4:6], 16) / 255.0)

    def _srgb_lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    def _rgb_lin(rgb: tuple[float, float, float], mult: float = 1.0) -> tuple[float, float, float, float]:
        return (
            _srgb_lin(max(0.0, min(1.0, rgb[0] * mult))),
            _srgb_lin(max(0.0, min(1.0, rgb[1] * mult))),
            _srgb_lin(max(0.0, min(1.0, rgb[2] * mult))),
            1.0,
        )

    def _lerp(a: tuple[float, float, float], b: tuple[float, float, float], t: float) -> tuple[float, float, float]:
        t = max(0.0, min(1.0, t))
        return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)

    def _smoothstep(e0: float, e1: float, x: float) -> float:
        t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
        return t * t * (3.0 - 2.0 * t)

    def _hash2d(ix: int, iz: int, salt: int) -> float:
        h = ((ix * 374761393) ^ (iz * 668265263) ^ (salt * 2147483647)) & 0xFFFFFFFF
        h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
        return ((h ^ (h >> 16)) & 0xFFFFFFFF) / 4294967296.0

    def _clip_hp(poly: list[tuple[float, float]], nx: float, nz: float, d: float) -> list[tuple[float, float]]:
        if not poly:
            return []
        out: list[tuple[float, float]] = []
        n = len(poly)
        for i in range(n):
            ax, az = poly[i]
            bx, bz = poly[(i + 1) % n]
            da = nx * ax + nz * az - d
            db = nx * bx + nz * bz - d
            in_a, in_b = da <= 1e-7, db <= 1e-7
            if in_a and in_b:
                out.append((bx, bz))
            elif in_a and not in_b:
                t = da / (da - db)
                out.append((ax + (bx - ax) * t, az + (bz - az) * t))
            elif not in_a and in_b:
                t = da / (da - db)
                out.append((ax + (bx - ax) * t, az + (bz - az) * t))
                out.append((bx, bz))
        return out

    bed_a = _hex_rgb("#767167")
    bed_b = _hex_rgb("#857F74")
    rim_col = _hex_rgb("#615C54")
    stone_pal = tuple(_hex_rgb(h) for h in ("#B5AEA0", "#A3A49C", "#C0B9AB", "#949792", "#ACA79C"))
    spacing, jitter, inset, relief, bevel_f, salt = 0.260, 0.32, 0.010, 0.0065, 0.14, 1932

    verts: list[tuple[float, float, float]] = []
    vcols: list[tuple[float, float, float, float]] = []
    tris: list[tuple[int, int, int]] = []

    # 1. Exact [-0.50, +0.50] beveled mortar base bed (`z = 0.002 -> 0.018`)
    subs = 8
    cols = subs + 1
    base_z = 0.018
    for iy in range(cols):
        v = iy / subs
        py = -0.50 + v * 1.00
        for ix in range(cols):
            u = ix / subs
            px = -0.50 + u * 1.00
            edist = min(u, 1.0 - u, v, 1.0 - v)
            taper = _smoothstep(0.0, 0.14, edist)
            pz = 0.002 + taper * (base_z - 0.002)
            n = max(0.0, min(1.0, 0.5 + 0.30 * math.sin(px * 1.9 + py * 1.6) + 0.20 * math.cos(px * 4.3 - py * 3.7)))
            col = _lerp(bed_a, bed_b, n)
            rim_t = 1.0 - _smoothstep(0.0, 0.16, edist)
            if rim_t > 0.001:
                col = _lerp(col, rim_col, rim_t * 0.55)
            verts.append((px, py, pz))
            vcols.append(_rgb_lin(col, 1.0))

    for iy in range(subs):
        for ix in range(subs):
            a = iy * cols + ix
            b = a + 1
            c = a + cols + 1
            d = a + cols
            tris.append((a, b, c))
            tris.append((a, c, d))

    # 2. Continuous Voronoi worn slate-buff flagstones clipped cleanly inside [-0.472, +0.472]
    def _seed(gx: int, gz: int) -> tuple[float, float]:
        rs = 0.42 if (gz & 1) else 0.0
        jx = (_hash2d(gx, gz, salt + 11) - 0.5) * 2.0 * jitter
        jz = (_hash2d(gx, gz, salt + 29) - 0.5) * 2.0 * jitter
        return ((gx + 0.5 + rs + jx) * spacing, (gz + 0.5 + jz) * spacing)

    pad = 0.006
    for gz in range(-3, 4):
        for gx in range(-3, 4):
            px, pz = _seed(gx, gz)
            if abs(px) > 0.62 or abs(pz) > 0.62:
                continue
            r = spacing * 1.15
            poly = [(px - r, pz - r), (px + r, pz - r), (px + r, pz + r), (px - r, pz + r)]
            for dz in (-2, -1, 0, 1, 2):
                for dx in (-2, -1, 0, 1, 2):
                    if dx == 0 and dz == 0:
                        continue
                    qx, qz = _seed(gx + dx, gz + dz)
                    vx, vz = qx - px, qz - pz
                    dist = math.hypot(vx, vz)
                    if dist < 1e-5:
                        continue
                    nx, nz = vx / dist, vz / dist
                    mx, mz = 0.5 * (px + qx) - nx * inset, 0.5 * (pz + qz) - nz * inset
                    poly = _clip_hp(poly, nx, nz, nx * mx + nz * mz)
                    if len(poly) < 3:
                        break
                if len(poly) < 3:
                    break
            if len(poly) < 3:
                continue
            for nx, nz, lim in ((-1.0, 0.0, 0.50 - pad), (1.0, 0.0, 0.50 - pad), (0.0, -1.0, 0.50 - pad), (0.0, 1.0, 0.50 - pad)):
                poly = _clip_hp(poly, nx, nz, lim)
                if len(poly) < 3:
                    break
            if len(poly) < 3:
                continue
            area = 0.5 * abs(sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly))))
            if area < spacing * spacing * 0.09:
                continue

            hc = _hash2d(gx, gz, salt + 71)
            hh = _hash2d(gx, gz, salt + 97)
            drift = 0.5 + 0.5 * math.sin(px * 0.9 + pz * 0.7)
            rgb = _lerp(stone_pal[int(hc * len(stone_pal)) % len(stone_pal)], stone_pal[0], drift * 0.22)
            top_z = base_z + relief * (0.75 + hh * 0.55)

            n = len(poly)
            cx = sum(p[0] for p in poly) / n
            cz = sum(p[1] for p in poly) / n
            c_top = _rgb_lin(rgb, 1.0)
            c_sk = _rgb_lin(rgb, 0.80)
            bidx = len(verts)
            verts.append((cx, -cz, top_z))
            vcols.append(c_top)
            s = 1.0 - bevel_f
            for x, z in poly:
                verts.append((cx + (x - cx) * s, -(cz + (z - cz) * s), top_z))
                vcols.append(c_top)
            for x, z in poly:
                verts.append((x, -z, 0.002))
                vcols.append(c_sk)
            for i in range(n):
                nxt = (i + 1) % n
                tris.append((bidx, bidx + 1 + nxt, bidx + 1 + i))
                t0, t1 = bidx + 1 + i, bidx + 1 + nxt
                b0, b1 = bidx + 1 + n + i, bidx + 1 + n + nxt
                tris.append((t0, t1, b1))
                tris.append((t0, b1, b0))

    mesh = bpy.data.meshes.new("Path_Stone_Mesh")
    mesh.from_pydata(verts, [], tris)
    mesh.materials.append(get_vc_material("Mat_GroundNoOutline_StonePath", roughness=0.92))
    for poly_f in mesh.polygons:
        poly_f.use_smooth = False
    mesh.update()

    ca = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
    loop_colors: list[float] = []
    for loop in mesh.loops:
        loop_colors.extend(vcols[loop.vertex_index])
    ca.data.foreach_set("color", loop_colors)
    mesh.update()

    obj = bpy.data.objects.new("Path_Stone", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return export_glb_and_record(out_dir, "path_stone", "path", footprint=(1, 1))


def build_wood_fence(out_dir: str) -> AssetExportRecord:
    """Clean warm honey-cedar fence post (`1x1`)."""
    clear_scene()
    pb = PartBuilder(seed=621)
    pb.add_smooth_ellipsoid((0.0, 0.0, 0.06), (0.17, 0.16, 0.09), "Mat_Arch_Plinth", RIVERSTONE_PALETTE[0], u_segs=8, v_segs=4, flatten_bottom=0.55)
    pb.add_round_log((0.0, 0.0, 0.02), (0.0, 0.0, 0.86), 0.072, "Mat_Arch_Timber", WARM_OAK, CUT_WOOD, sides=8)
    pb.add_frustum((0.0, 0.0, 0.56), 0.086, 0.086, 0.06, 8, "Mat_Prop_Rope", SANDSTONE_WARM)
    pb.to_object("Wood_Fence_Post", smooth_angle_deg=38.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "wood_fence", "wall", footprint=(1, 1))


def build_wood_fence_arm(out_dir: str) -> AssetExportRecord:
    """Directional `+X` half-span (0.0 -> 0.50u) honey-cedar split-rail connector."""
    clear_scene()
    pb = PartBuilder(seed=622)
    for rz, col in ((0.29, HONEY_OAK), (0.58, CEDAR_PLANK)):
        pb.add_round_log((0.0, 0.0, rz), (0.51, 0.0, rz), 0.044, "Mat_Arch_Timber", col, CUT_WOOD, sides=7)
    pb.add_round_log((0.35, 0.0, 0.10), (0.35, 0.0, 0.72), 0.034, "Mat_Arch_Timber", WARM_OAK, CUT_WOOD, sides=6)
    pb.to_object("Wood_Fence_Arm", smooth_angle_deg=38.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "wood_fence_arm", "wall", footprint=(1, 1))


def build_stone_wall(out_dir: str) -> AssetExportRecord:
    """Clean pale dressed limestone & riverstone wall pier with fresh emerald moss (`1x1`)."""
    clear_scene()
    pb = PartBuilder(seed=623)
    for cz, rx, ry, rz, col in (
        (0.14, 0.24, 0.24, 0.16, LIMESTONE_PALETTE[0]),
        (0.39, 0.22, 0.22, 0.15, LIMESTONE_PALETTE[2]),
        (0.63, 0.21, 0.21, 0.14, LIMESTONE_PALETTE[1]),
    ):
        pb.add_smooth_ellipsoid((0.0, 0.0, cz), (rx, ry, rz), "Mat_Arch_Plinth", col, u_segs=9, v_segs=5, wobble=0.07, flatten_bottom=0.4)
    pb.add_box((0.0, 0.0, 0.80), (0.42, 0.42, 0.09), "Mat_Arch_Plinth", LIMESTONE_PALETTE[2], bevel=0.022)
    pb.add_smooth_ellipsoid((0.04, 0.02, 0.87), (0.16, 0.14, 0.055), "Mat_Rock_Moss", MOSS_FRESH, u_segs=8, v_segs=4, wobble=0.10)
    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("Stone_Wall_Pier", smooth_angle_deg=42.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "stone_wall", "wall", footprint=(1, 1))


def build_stone_wall_arm(out_dir: str) -> AssetExportRecord:
    """Directional `+X` half-span (0.0 -> 0.50u) pale limestone wall segment."""
    clear_scene()
    pb = PartBuilder(seed=624)
    for bx, bz, rx, ry, rz, col in (
        (0.16, 0.13, 0.18, 0.17, 0.15, LIMESTONE_PALETTE[0]),
        (0.38, 0.13, 0.17, 0.17, 0.15, LIMESTONE_PALETTE[1]),
        (0.26, 0.37, 0.25, 0.16, 0.14, LIMESTONE_PALETTE[2]),
        (0.16, 0.59, 0.18, 0.15, 0.13, LIMESTONE_PALETTE[0]),
        (0.38, 0.59, 0.17, 0.15, 0.13, LIMESTONE_PALETTE[2]),
    ):
        pb.add_smooth_ellipsoid((bx, 0.0, bz), (rx, ry, rz), "Mat_Arch_Plinth", col, u_segs=8, v_segs=5, wobble=0.07, flatten_bottom=0.35)
    pb.add_box((0.25, 0.0, 0.74), (0.52, 0.32, 0.08), "Mat_Arch_Plinth", LIMESTONE_PALETTE[2], bevel=0.018)
    pb.add_smooth_ellipsoid((0.28, 0.02, 0.80), (0.15, 0.12, 0.05), "Mat_Rock_Moss", MOSS_SUN, u_segs=7, v_segs=4, wobble=0.10)
    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("Stone_Wall_Arm", smooth_angle_deg=42.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "stone_wall_arm", "wall", footprint=(1, 1))


def build_all_scaffolds_and_paths(out_dir: str) -> list[AssetExportRecord]:
    return [
        build_scaffold_3x3(out_dir),
        build_scaffold_4x4(out_dir),
        build_scaffold_5x5(out_dir),
        build_path_dirt(out_dir),
        build_path_stone(out_dir),
        build_wood_fence(out_dir),
        build_wood_fence_arm(out_dir),
        build_stone_wall(out_dir),
        build_stone_wall_arm(out_dir),
    ]
