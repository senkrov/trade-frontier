"""
Trade Frontier — 16 Rich Storybook Woodland Trees (`tools/blender/trees.py`)

4 Species (`oak`, `pine`, `birch`, `willow`) x 4 Growth Stages (`sapling`, `young`, `mature`, `ancient`):
- Strict Compact Inland Scale (buildings & roads remain 100% readable):
    * `sapling` = 0.40u (tender fresh sprout)
    * `young`   = 1.05u (airy young tree)
    * `mature`  = 1.85u (lush medium meadow tree)
    * `ancient` = 2.55u (full inland canopy; outer NE/NW hillside scales 1.30x–1.72x)
- ZERO drooping vertical-ribbed bell/jellyfish domes, ZERO stiff dull cones.
- Airy, overlapping rounded painterly leaf clusters (`add_leafy_cloud_cluster`) on visible
  warm forked branches with unified smooth dome custom split normals (`dome_blend = 0.85`)
  and rich, deep storybook woodland color gradients matching Pass 4A (`_add_deep_forest_tree`):
    warm olive/fir sunlit crowns `#629E44` / `#3D7D47` -> lush woodland emerald `#34733F` -> deep pine shade `#1E4434`.
"""

from __future__ import annotations

import math

from mathutils import Vector

from kit import (
    AssetExportRecord,
    PartBuilder,
    clear_scene,
    export_glb_and_record,
)

STAGE_SPECS = {
    "sapling": {
        "height": 0.40,
        "trunk_r": 0.026,
        "roots": 3,
    },
    "young": {
        "height": 1.05,
        "trunk_r": 0.056,
        "roots": 3,
    },
    "mature": {
        "height": 1.85,
        "trunk_r": 0.092,
        "roots": 4,
    },
    "ancient": {
        "height": 2.55,
        "trunk_r": 0.132,
        "roots": 5,
    },
}

# (deep_shadow, lush_woodland_midtone, sunlit_storybook_crown)
SPECIES_GRADIENT = {
    "oak": ("#1E4434", "#34733F", "#629E44"),
    "pine": ("#15362B", "#235A3B", "#3D7D47"),
    "birch": ("#275736", "#468840", "#7CB048"),
    "willow": ("#1C4E3B", "#377B4C", "#63A354"),
}

SPECIES_CLUSTER_TONES = {
    "oak": ("#285B38", "#34733F", "#4D8A42", "#6BA346"),
    "pine": ("#1A4533", "#235A3B", "#316D41", "#458649"),
    "birch": ("#336B3B", "#468840", "#619D44", "#84B64B"),
    "willow": ("#246144", "#377B4C", "#4D8F50", "#68A657"),
}


def _normalize_bmesh_canopy_height(
    trunk_pb: PartBuilder,
    foliage_pb: PartBuilder,
    target_height: float,
) -> None:
    """Scale foliage Z span cleanly before `to_object` so smooth dome normals stay exact."""
    f_zs = [v.co.z for v in foliage_pb.bm.verts]
    t_zs = [v.co.z for v in trunk_pb.bm.verts]
    if not f_zs:
        return
    cur_max = max(f_zs + t_zs)
    min_fz = min(f_zs)
    if cur_max > min_fz + 0.05 and abs(cur_max - target_height) > 0.01:
        scale = (target_height - min_fz) / (cur_max - min_fz)
        scale = max(0.84, min(1.18, scale))
        for v in foliage_pb.bm.verts:
            v.co.z = min_fz + (v.co.z - min_fz) * scale
        foliage_pb.bm.normal_update()


def _build_trunk_and_boughs(
    pb: PartBuilder,
    species: str,
    stage: str,
    spec: dict,
) -> list[Vector]:
    """Warm organic curving trunk, grounded roots, and clean visible forked boughs."""
    mat_trunk = f"Mat_Trunk_{species.capitalize()}"
    h = spec["height"]
    r0 = spec["trunk_r"]
    n_roots = spec["roots"]
    rng = pb.rng

    if species == "birch":
        # Crisp bright white bark with sharp dark charcoal notches!
        bark_base = ("#EFEBE1", "#F4F1E8", "#E6E1D5")
        band_dark = "#302E2B"
        r0 *= 0.72
        lean_x = 0.05 * (h / 1.8)
        lean_y = -0.03 * (h / 1.8)
    elif species == "willow":
        bark_base = ("#7A563C", "#6B4A33", "#8A6346")
        band_dark = "#523826"
        r0 *= 1.00
        lean_x = 0.14 * (h / 1.8)
        lean_y = -0.07 * (h / 1.8)
    elif species == "pine":
        bark_base = ("#784F35", "#69432C", "#875A3D")
        band_dark = "#523523"
        r0 *= 0.84
        lean_x = 0.015 * (h / 1.8)
        lean_y = 0.010 * (h / 1.8)
    else:  # oak
        bark_base = ("#754F35", "#845A3D", "#64422C")
        band_dark = "#503523"
        lean_x = 0.04 * (h / 1.8)
        lean_y = -0.025 * (h / 1.8)

    trunk_top_frac = 0.72 if species == "pine" else (0.62 if species == "birch" else 0.54)
    z_top = h * trunk_top_frac

    n_segs = 9 if species == "birch" else 5
    pts: list[tuple[float, float, float]] = []
    radii: list[float] = []
    ring_cols: list[str] = []
    for i in range(n_segs + 1):
        t = i / n_segs
        zt = z_top * t
        flare = 1.26 if i == 0 else (1.08 if i == 1 else 1.0)
        rad = max(0.008, r0 * flare * (1.0 - 0.56 * t))
        sway = math.sin(t * math.pi * 0.9)
        px = lean_x * sway
        py = lean_y * sway
        pts.append((px, py, max(0.004, zt)))
        radii.append(rad)
        if i < n_segs:
            if species == "birch":
                if i == 0:
                    ring_cols.append("#69625A")
                elif i in (2, 4, 6, 8):
                    ring_cols.append(band_dark)
                else:
                    ring_cols.append(bark_base[i % len(bark_base)])
            else:
                ring_cols.append(bark_base[i % len(bark_base)])

    sides = 8 if stage in ("mature", "ancient") else 6
    pb.add_segmented_limb(
        pts,
        radii,
        sides=sides,
        mat_name=mat_trunk,
        ring_colors=ring_cols,
        cap_ends=True,
    )

    # Extra crisp horizontal birch bark notch dashes for unmistakable birch readability
    if species == "birch" and stage != "sapling":
        for bi in (2, 4, 6, 8):
            if bi >= len(pts):
                continue
            bx, by, bz = pts[bi]
            br = radii[bi] * 1.04
            ang = rng.uniform(0.0, math.pi * 2.0)
            pb.add_box(
                (bx + math.cos(ang) * br * 0.6, by + math.sin(ang) * br * 0.6, bz),
                (br * 1.15, br * 0.45, max(0.018, h * 0.016)),
                mat_trunk,
                band_dark,
                rot_deg=(0.0, 0.0, math.degrees(ang)),
                bevel=0.0,
            )

    # Grounded organic flared root toes
    if stage != "sapling":
        eff_roots = min(n_roots, 4)
        root_len = r0 * 2.15
        for ri in range(eff_roots):
            ang = (2.0 * math.pi * ri) / eff_roots + rng.uniform(-0.26, 0.26)
            dx, dy = math.cos(ang), math.sin(ang)
            r_pts = [
                (dx * r0 * 0.36, dy * r0 * 0.36, r0 * 0.78),
                (dx * root_len * 0.58, dy * root_len * 0.58, r0 * 0.34),
                (dx * root_len, dy * root_len, 0.016),
            ]
            r_rads = [r0 * 0.46, r0 * 0.28, r0 * 0.11]
            rcol = "#69625A" if species == "birch" else bark_base[0]
            pb.add_segmented_limb(
                r_pts,
                r_rads,
                sides=5,
                mat_name=mat_trunk,
                ring_colors=[rcol, rcol],
            )

    top_pt = Vector(pts[-1])
    bough_tips: list[Vector] = [top_pt]

    # Visible graceful spreading boughs for oak, birch, and willow
    if species != "pine" and stage != "sapling":
        n_boughs = 3 if stage == "young" else (4 if stage == "mature" else 5)
        for bi in range(n_boughs):
            ang = (2.0 * math.pi * bi) / n_boughs + rng.uniform(-0.24, 0.24)
            start_idx = max(1, int(len(pts) * (0.58 + 0.16 * (bi % 2))))
            p0 = Vector(pts[min(len(pts) - 1, start_idx)])
            reach = h * (0.28 if species == "oak" else (0.34 if species == "willow" else 0.24))
            reach *= rng.uniform(0.86, 1.14)
            rise = h * (0.24 if species == "birch" else (0.19 if species == "oak" else 0.16))
            dx, dy = math.cos(ang), math.sin(ang)
            p1 = p0 + Vector((dx * reach * 0.54, dy * reach * 0.54, rise * 0.66))
            p2 = p0 + Vector((dx * reach, dy * reach, rise * (0.86 if species != "willow" else 0.68)))
            br0 = max(0.012, r0 * 0.40)
            bcol = bark_base[0]
            pb.add_segmented_limb(
                [tuple(p0), tuple(p1), tuple(p2)],
                [br0, br0 * 0.62, max(0.008, br0 * 0.30)],
                sides=5,
                mat_name=mat_trunk,
                ring_colors=[bcol, bcol],
            )
            bough_tips.append(p2)

    return bough_tips


def _build_oak_foliage(
    fol: PartBuilder,
    stage: str,
    spec: dict,
    bough_tips: list[Vector],
) -> tuple[float, float, float]:
    """Lush, airy painterly Oak crown built from overlapping rounded multi-lobe leaf clusters."""
    h = spec["height"]
    rng = fol.rng
    tones = SPECIES_CLUSTER_TONES["oak"]
    mat = "Mat_Foliage_Oak"
    c_segs = (6, 4)
    l_segs = (6, 3)

    if stage == "sapling":
        fol.add_leafy_cloud_cluster((0.0, 0.0, h * 0.68), h * 0.34, mat, tones, lobes=3, flatten=0.84, spread=0.45, core_segs=c_segs, lobe_segs=l_segs)
        fol.add_leafy_cloud_cluster((0.04, -0.02, h * 0.84), h * 0.24, mat, tones[1:], lobes=2, flatten=0.82, spread=0.40, core_segs=c_segs, lobe_segs=l_segs)
        return (0.0, 0.0, h * 0.66)

    crown_r = h * (0.38 if stage == "young" else (0.43 if stage == "mature" else 0.45))
    crown_z = h * 0.66

    # Place rich organic leaf clouds right at every visible bough tip (leaving airy negative space!)
    for idx, tip in enumerate(bough_tips[1:]):
        rad = crown_r * (0.60 if stage == "young" else 0.55) * rng.uniform(0.90, 1.12)
        fol.add_leafy_cloud_cluster(
            (tip.x, tip.y, tip.z + rad * 0.16),
            rad,
            mat,
            tones if idx % 2 == 0 else tones[1:],
            lobes=2 if stage == "young" else 3,
            flatten=0.78,
            spread=0.50,
            core_segs=c_segs,
            lobe_segs=l_segs,
        )

    # Secondary mid-canopy asymmetrical leaf puffs for lush painterly silhouette
    n_mid = 2 if stage == "young" else (4 if stage == "mature" else 5)
    for i in range(n_mid):
        ang = (2.0 * math.pi * i) / n_mid + 0.38 + rng.uniform(-0.22, 0.22)
        dist = crown_r * rng.uniform(0.42, 0.68)
        lz = crown_z + rng.uniform(-0.08, 0.14) * h
        rad = crown_r * rng.uniform(0.42, 0.54)
        fol.add_leafy_cloud_cluster(
            (math.cos(ang) * dist, math.sin(ang) * dist, lz),
            rad,
            mat,
            tones[1:],
            lobes=2,
            flatten=0.76,
            spread=0.46,
            core_segs=c_segs,
            lobe_segs=l_segs,
        )

    # Bright sunlit upper crown pillows catching warm golden top light
    n_top = 1 if stage == "young" else 2
    for ti in range(n_top):
        ang = ti * 2.2 + 0.4
        dist = 0.0 if n_top == 1 else crown_r * 0.24
        fol.add_leafy_cloud_cluster(
            (math.cos(ang) * dist, math.sin(ang) * dist, h * (0.82 if ti == 0 else 0.78)),
            crown_r * (0.48 if ti == 0 else 0.40),
            mat,
            tones[2:],
            lobes=2 if stage == "young" else 3,
            flatten=0.76,
            spread=0.44,
            core_segs=c_segs,
            lobe_segs=l_segs,
        )

    return (0.0, 0.0, crown_z)


def _build_pine_foliage(
    fol: PartBuilder,
    stage: str,
    spec: dict,
) -> tuple[float, float, float]:
    """Cheerful layered evergreen Spruce/Pine built from fluffy rounded bough-cloud tiers (ZERO dull cones!)."""
    h = spec["height"]
    rng = fol.rng
    tones = SPECIES_CLUSTER_TONES["pine"]
    mat = "Mat_Foliage_Pine"
    c_segs = (6, 4)
    l_segs = (6, 3)

    if stage == "sapling":
        fol.add_leafy_cloud_cluster((0.0, 0.0, h * 0.50), h * 0.30, mat, tones, lobes=3, flatten=0.72, spread=0.44, core_segs=c_segs, lobe_segs=l_segs)
        fol.add_leafy_cloud_cluster((0.0, 0.0, h * 0.76), h * 0.21, mat, tones[1:], lobes=2, flatten=0.84, spread=0.34, core_segs=c_segs, lobe_segs=l_segs)
        return (0.0, 0.0, h * 0.56)

    n_tiers = 3 if stage == "young" else (4 if stage == "mature" else 5)
    z_start = h * 0.28
    z_end = h * 0.86
    base_spread = h * (0.31 if stage == "young" else (0.33 if stage == "mature" else 0.34))

    for ti in range(n_tiers):
        frac = ti / max(1, n_tiers - 1)
        zt = z_start + (z_end - z_start) * frac
        tier_r = base_spread * (1.0 - 0.62 * frac)
        n_boughs = max(3, int(round((4 if stage == "young" else 5) - 2.0 * frac)))
        tier_palette = tones[:3] if frac < 0.45 else tones[1:]

        # Soft core hub puff so trunk never pokes awkwardly through gaps
        fol.add_smooth_ellipsoid(
            (0.0, 0.0, zt + tier_r * 0.08),
            (tier_r * 0.74, tier_r * 0.74, tier_r * 0.50),
            mat,
            tier_palette[0],
            u_segs=7,
            v_segs=4,
            wobble=0.08,
            flatten_bottom=0.25,
        )

        # Fluffy radiating rounded spruce bough puffs per whorl (lean & lush!)
        ang_off = ti * 0.62
        for bi in range(n_boughs):
            ang = ang_off + (2.0 * math.pi * bi) / n_boughs + rng.uniform(-0.18, 0.18)
            dist = tier_r * rng.uniform(0.54, 0.72)
            puff_r = tier_r * rng.uniform(0.52, 0.64)
            bx = math.cos(ang) * dist
            by = math.sin(ang) * dist
            bz = zt - tier_r * 0.05 + rng.uniform(-0.02, 0.04) * h
            fol.add_leafy_cloud_cluster(
                (bx, by, bz),
                puff_r,
                mat,
                tier_palette,
                lobes=1,
                flatten=0.68,
                spread=0.42,
                core_segs=c_segs,
                lobe_segs=l_segs,
            )

    # Soft leafy sunlit pine crown leader puff
    fol.add_leafy_cloud_cluster(
        (0.0, 0.0, h * 0.90),
        base_spread * 0.34,
        mat,
        tones[2:],
        lobes=2,
        flatten=0.92,
        spread=0.30,
        core_segs=c_segs,
        lobe_segs=l_segs,
    )
    return (0.0, 0.0, h * 0.56)


def _build_birch_foliage(
    fol: PartBuilder,
    stage: str,
    spec: dict,
    bough_tips: list[Vector],
) -> tuple[float, float, float]:
    """Airy, sparkling sunlit golden-lime Birch foliage clusters on slender white trunks."""
    h = spec["height"]
    rng = fol.rng
    tones = SPECIES_CLUSTER_TONES["birch"]
    mat = "Mat_Foliage_Birch"
    c_segs = (6, 4)
    l_segs = (6, 3)

    if stage == "sapling":
        fol.add_leafy_cloud_cluster((0.02, 0.0, h * 0.68), h * 0.30, mat, tones[1:], lobes=2, flatten=0.82, spread=0.42, core_segs=c_segs, lobe_segs=l_segs)
        fol.add_leafy_cloud_cluster((-0.02, 0.02, h * 0.85), h * 0.21, mat, tones[2:], lobes=2, flatten=0.82, spread=0.38, core_segs=c_segs, lobe_segs=l_segs)
        return (0.0, 0.0, h * 0.68)

    crown_r = h * (0.29 if stage == "young" else (0.33 if stage == "mature" else 0.35))
    crown_z = h * 0.69

    # Delicate airy leaf clusters perched along slender bough tips
    for idx, tip in enumerate(bough_tips[1:]):
        rad = crown_r * rng.uniform(0.48, 0.62)
        fol.add_leafy_cloud_cluster(
            (tip.x, tip.y, tip.z + rad * 0.18),
            rad,
            mat,
            tones[1:] if idx % 2 == 0 else tones,
            lobes=2,
            flatten=0.82,
            spread=0.48,
            core_segs=c_segs,
            lobe_segs=l_segs,
        )

    # Fluttering upper oval birch crown clouds
    n_upper = 2 if stage == "young" else (4 if stage == "mature" else 5)
    for i in range(n_upper):
        frac = i / max(1, n_upper)
        ang = i * 2.399 + 0.25
        dist = crown_r * (0.58 * (1.0 - 0.50 * frac))
        lz = h * (0.62 + 0.26 * frac)
        rad = crown_r * (0.50 - 0.12 * frac) * rng.uniform(0.88, 1.12)
        fol.add_leafy_cloud_cluster(
            (math.cos(ang) * dist, math.sin(ang) * dist, lz),
            rad,
            mat,
            tones[1:] if frac < 0.5 else tones[2:],
            lobes=2,
            flatten=0.84,
            spread=0.46,
            core_segs=c_segs,
            lobe_segs=l_segs,
        )

    return (0.0, 0.0, crown_z)


def _build_willow_foliage(
    fol: PartBuilder,
    stage: str,
    spec: dict,
    bough_tips: list[Vector],
) -> tuple[float, float, float]:
    """
    Graceful, leafy pondside Willow built from airy staggered cascading clusters of rounded
    leaf puffs along arching boughs (ZERO vertical jellyfish ribs or solid bell domes!).
    """
    h = spec["height"]
    rng = fol.rng
    tones = SPECIES_CLUSTER_TONES["willow"]
    mat = "Mat_Foliage_Willow"
    c_segs = (6, 4)
    l_segs = (6, 3)

    if stage == "sapling":
        fol.add_leafy_cloud_cluster((0.03, 0.0, h * 0.66), h * 0.34, mat, tones[1:], lobes=3, flatten=0.82, spread=0.45, core_segs=c_segs, lobe_segs=l_segs)
        fol.add_leafy_cloud_cluster((0.08, -0.04, h * 0.46), h * 0.22, mat, tones, lobes=2, flatten=0.88, spread=0.38, core_segs=c_segs, lobe_segs=l_segs)
        return (0.03, 0.0, h * 0.62)

    crown_r = h * (0.37 if stage == "young" else (0.42 if stage == "mature" else 0.44))
    cx = 0.09 * (h / 1.8)
    cy = -0.05 * (h / 1.8)
    crown_z = h * 0.68

    # Soft billowing upper sunlit willow crown puffs
    fol.add_leafy_cloud_cluster((cx, cy, h * 0.80), crown_r * 0.54, mat, tones[2:], lobes=3, flatten=0.76, spread=0.48, core_segs=c_segs, lobe_segs=l_segs)
    for tip in bough_tips[1:]:
        fol.add_leafy_cloud_cluster(
            (tip.x, tip.y, tip.z + crown_r * 0.12),
            crown_r * 0.46,
            mat,
            tones[1:],
            lobes=2,
            flatten=0.78,
            spread=0.46,
            core_segs=c_segs,
            lobe_segs=l_segs,
        )

    # Graceful staggered weeping trails of smaller rounded leaf puffs drifting outward & down!
    n_drapes = 5 if stage == "young" else (6 if stage == "mature" else 8)
    for di in range(n_drapes):
        ang = (2.0 * math.pi * di) / n_drapes + rng.uniform(-0.18, 0.18)
        reach = crown_r * rng.uniform(0.76, 1.06)
        dx, dy = math.cos(ang), math.sin(ang)
        n_steps = 3
        for si in range(n_steps):
            t = si / max(1, n_steps - 1)
            px = cx + dx * reach * (0.64 + 0.42 * t) + rng.uniform(-0.03, 0.03) * h
            py = cy + dy * reach * (0.64 + 0.42 * t) + rng.uniform(-0.03, 0.03) * h
            pz = h * (0.68 - 0.46 * t) + rng.uniform(-0.02, 0.02) * h
            pz = max(h * 0.16, pz)
            pr = crown_r * (0.31 - 0.11 * t) * rng.uniform(0.90, 1.10)
            col_slice = tones[1:] if t < 0.42 else tones[:3]
            fol.add_smooth_ellipsoid(
                (px, py, pz),
                (pr * 0.90, pr * 0.88, pr * 1.24),
                mat,
                col_slice[(di + si) % len(col_slice)],
                u_segs=6,
                v_segs=3,
                rot_deg=(rng.uniform(-8, 8), rng.uniform(-8, 8), rng.uniform(0, 360)),
                wobble=0.06,
                flatten_bottom=0.10,
            )

    return (cx, cy, crown_z)


def build_tree_asset(
    out_dir: str,
    species: str,
    stage: str,
    seed: int,
) -> AssetExportRecord:
    """Build and export one bright leafy painterly tree `.glb`."""
    clear_scene()
    spec = STAGE_SPECS[stage]
    trunk_pb = PartBuilder(seed=seed)
    fol_pb = PartBuilder(seed=seed + 1000)

    bough_tips = _build_trunk_and_boughs(trunk_pb, species, stage, spec)
    if species == "oak":
        dome_c = _build_oak_foliage(fol_pb, stage, spec, bough_tips)
    elif species == "pine":
        dome_c = _build_pine_foliage(fol_pb, stage, spec)
    elif species == "birch":
        dome_c = _build_birch_foliage(fol_pb, stage, spec, bough_tips)
    elif species == "willow":
        dome_c = _build_willow_foliage(fol_pb, stage, spec, bough_tips)
    else:
        raise ValueError(f"Unknown species '{species}'")

    _normalize_bmesh_canopy_height(trunk_pb, fol_pb, spec["height"])

    # Ground trunk roots cleanly at z = 0.0 and foliage safely above z = 0.04u
    for v in trunk_pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    trunk_pb.bm.normal_update()
    for v in fol_pb.bm.verts:
        if v.co.z < 0.04:
            v.co.z = 0.04
    fol_pb.bm.normal_update()

    f_zs = [v.co.z for v in fol_pb.bm.verts]
    z_range = (min(f_zs) if f_zs else 0.1, max(f_zs) if f_zs else spec["height"])

    trunk_pb.to_object(
        "Trunk_Mesh",
        smooth_all=True,
        bake_ground_ao=True,
    )
    fol_pb.to_object(
        "Wind_Foliage",
        crown_dome_center=dome_c,
        dome_blend=0.85,
        smooth_all=True,
        bake_ground_ao=False,
        foliage_gradient_colors=SPECIES_GRADIENT[species],
        foliage_z_range=z_range,
    )

    name = f"tree_{species}_{stage}"
    return export_glb_and_record(out_dir, name, "tree", footprint=(1, 1))


def build_all_trees(out_dir: str) -> list[AssetExportRecord]:
    records: list[AssetExportRecord] = []
    seed = 100
    for species in ("oak", "pine", "birch", "willow"):
        for stage in ("sapling", "young", "mature", "ancient"):
            records.append(build_tree_asset(out_dir, species, stage, seed))
            seed += 17
    return records
