"""
Trade Frontier — 9 Flora/Environment Props, 5 Articulated Peaceful Wildlife,
10 Articulated Villager Roles (12-Node Rigs), 3 Carry Props & 3 Swappable Tools
(`tools/blender/props_wildlife_chars.py`)

Implements exact Quack (`playquack.xyz`) visual proportions, material prefixes,
`Mat_GroundNoOutline_*` zero-outline integration, `light_lantern_01` socket,
and zero-rest-rotation articulated child joint pivots:
- Villagers: `Hips` -> `Body` (`Head`, `Arm_L`/`Forearm_L`, `Arm_R`/`Forearm_R`/`Tool_Socket`),
  `Leg_L`/`Shin_L`, `Leg_R`/`Shin_R`
- Wildlife: Duck (`Body`, `Head`, `Wing_L`, `Wing_R`), Deer (`Body`, `HeadNeck`, `Head`,
  `Leg_FL`, `Leg_FR`, `Leg_BL`, `Leg_BR`), Rabbit (`Body`, `Head`, `Ear_L`, `Ear_R`),
  Songbird (`Body`, `Head`, `Tail`, `Wing_L`/`WingTip_L`, `Wing_R`/`WingTip_R`).
"""

from __future__ import annotations

import math
from typing import Sequence

import bpy
from mathutils import Vector

from kit import (
    AssetExportRecord,
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
    make_transform,
)

ROCK_SLATE_PALETTE = ("#9AA6AE", "#B2BDC4", "#839099", "#C2CBD1")
MOSS_PALETTE = ("#4EA346", "#68BD4F", "#3C8A40")
BUSH_PALETTE = ("#317A42", "#489C46", "#6BC24D", "#53A847")


# ===========================================================================
# PART A — 9 FLORA & ENVIRONMENT PROPS
# ===========================================================================


def _add_weathered_granite_boulder(
    pb: PartBuilder,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    height: float,
    tilt_deg: tuple[float, float],
    yaw_deg: float,
    moss_cap: bool = True,
) -> None:
    """
    Stratified chiseled-bevel weathered granite boulder with organic moss cap (neither spiky nor egg-like!).
    """
    rng = pb.rng
    col = ROCK_SLATE_PALETTE[rng.randint(0, len(ROCK_SLATE_PALETTE) - 1)]
    pb.add_frustum(
        (cx, cy, height * 0.44),
        r_bottom=rx * 1.04,
        r_top=rx * 0.74,
        height=height * 0.88,
        sides=7,
        mat_name="Mat_Rock_Slate",
        hex_color=col,
        rot_deg=(tilt_deg[0], tilt_deg[1], yaw_deg),
        scale_xy=(1.0, ry / max(0.05, rx)),
        bevel=min(0.06, rx * 0.20),
        jitter=0.016,
    )
    if moss_cap:
        m_col = MOSS_PALETTE[rng.randint(0, len(MOSS_PALETTE) - 1)]
        pb.add_smooth_ellipsoid(
            (cx + rng.uniform(-0.02, 0.02), cy + rng.uniform(-0.02, 0.02), height * 0.86),
            (rx * 0.68, ry * 0.64, height * 0.15),
            "Mat_Rock_Moss",
            m_col,
            u_segs=8,
            v_segs=4,
            rot_deg=(tilt_deg[0] * 0.4, tilt_deg[1] * 0.4, yaw_deg),
            wobble=0.11,
            flatten_bottom=0.5,
            jitter=0.015,
        )


def build_rock_slab_a(out_dir: str) -> AssetExportRecord:
    """Organic 4-boulder mossy granite hillside outcrop (`rock_slab_a.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=301)

    boulders = [
        (-0.22, 0.12, 0.44, 0.36, 0.96, (4.0, -3.0), 18.0, True),
        (0.28, -0.06, 0.38, 0.32, 0.80, (-4.0, 3.5), 64.0, True),
        (-0.08, -0.26, 0.34, 0.28, 0.62, (3.0, 2.0), 118.0, True),
        (0.32, 0.28, 0.28, 0.24, 0.48, (-2.0, -3.0), 210.0, False),
    ]
    for args in boulders:
        _add_weathered_granite_boulder(pb, *args)

    for idx, (kx, ky, krx, kry, kh) in enumerate(
        [
            (-0.56, -0.14, 0.18, 0.14, 0.24),
            (0.54, -0.20, 0.16, 0.13, 0.20),
            (0.08, -0.52, 0.18, 0.14, 0.18),
            (-0.42, 0.42, 0.15, 0.12, 0.18),
        ]
    ):
        _add_weathered_granite_boulder(pb, kx, ky, krx, kry, kh, (0.0, 0.0), idx * 47.0, moss_cap=(idx == 0))

    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("Rock_Slab_A", smooth_angle_deg=42.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "rock_slab_a", "prop", footprint=(2, 2))


def build_rock_slab_b(out_dir: str) -> AssetExportRecord:
    """Companion 3-boulder mossy granite rock cluster (`rock_slab_b.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=302)

    boulders = [
        (-0.14, 0.04, 0.38, 0.31, 0.74, (5.0, 3.0), 34.0, True),
        (0.24, -0.12, 0.31, 0.26, 0.54, (4.0, -3.0), 96.0, True),
        (0.08, 0.24, 0.26, 0.22, 0.40, (-3.0, 4.0), 152.0, False),
    ]
    for args in boulders:
        _add_weathered_granite_boulder(pb, *args)

    for idx, (kx, ky, kr, kh) in enumerate([(-0.42, -0.16, 0.16, 0.20), (0.42, 0.08, 0.14, 0.17), (-0.06, -0.36, 0.16, 0.16)]):
        _add_weathered_granite_boulder(pb, kx, ky, kr, kr * 0.85, kh, (0.0, 0.0), idx * 55.0, moss_cap=False)

    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("Rock_Slab_B", smooth_angle_deg=42.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "rock_slab_b", "prop", footprint=(1, 1))


def build_bush_berry(out_dir: str) -> AssetExportRecord:
    """Soft painterly woodland shrub + subtle crimson woodland berries (`bush_berry.glb`)."""
    clear_scene()
    fol_pb = PartBuilder(seed=303)
    berry_pb = PartBuilder(seed=353)
    rng = fol_pb.rng

    berry_pb.add_frustum((0.0, 0.0, 0.08), 0.09, 0.06, 0.16, 7, "Mat_Trunk_Bush", "#3F2F24")

    crown_c = Vector((0.0, 0.0, 0.26))
    # Overlapping soft smooth leaf billows
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0 + rng.uniform(-0.2, 0.2)
        rad = 0.18 if i < 5 else 0.02
        px = math.cos(ang) * rad
        py = math.sin(ang) * rad
        pz = 0.22 + (0.14 if i == 5 else rng.uniform(-0.03, 0.05))
        fol_pb.add_smooth_ellipsoid(
            (px, py, pz),
            (rng.uniform(0.19, 0.25), rng.uniform(0.18, 0.24), rng.uniform(0.14, 0.19)),
            "Mat_Foliage_Bush",
            BUSH_PALETTE[i % len(BUSH_PALETTE)],
            u_segs=10,
            v_segs=6,
            wobble=0.09,
            flatten_bottom=0.45,
        )

    # Bright cheerful clustered woodland berries
    berry_cols = ("#D9433B", "#EB5E4F", "#C73832")
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for b in range(8):
        ang = b * golden * 1.7 + 0.4
        elev = 0.18 + 0.22 * ((b % 4) / 3.0)
        rad = 0.30 - 0.10 * ((elev - 0.18) / 0.25)
        berry_pb.add_smooth_ellipsoid(
            (math.cos(ang) * rad, math.sin(ang) * rad, elev),
            (0.032, 0.032, 0.030),
            "Mat_Prop_Berry",
            berry_cols[b % len(berry_cols)],
            u_segs=6,
            v_segs=4,
            wobble=0.0,
        )

    for v in fol_pb.bm.verts:
        if v.co.z < 0.02:
            v.co.z = 0.02
    fol_pb.to_object(
        "Wind_Foliage",
        crown_dome_center=crown_c,
        dome_blend=0.86,
        smooth_all=True,
        bake_ground_ao=False,
        foliage_gradient_colors=("#275E3E", "#489A47", "#8ED44E"),
        foliage_z_range=(0.02, 0.50),
    )
    berry_pb.to_object("Bush_Berries", smooth_all=True)
    return export_glb_and_record(out_dir, "bush_berry", "prop", footprint=(1, 1))


def build_bush_fern(out_dir: str) -> AssetExportRecord:
    """Flowy arching spring-emerald woodland fern rosette (`bush_fern.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=304)
    rng = pb.rng

    fern_cols = ("#2D6E42", "#459646", "#64BA4C", "#88D152")
    for tier, count, reach, arch, droop in ((0, 6, 0.44, 0.24, 0.18), (1, 4, 0.30, 0.32, 0.12)):
        for fi in range(count):
            ang = (2.0 * math.pi * fi) / count + tier * 0.52 + rng.uniform(-0.15, 0.15)
            pb.add_sweeping_bough_cluster(
                origin=(0.0, 0.0, 0.05),
                outward_dir=(math.cos(ang), math.sin(ang), 0.12),
                length=reach * rng.uniform(0.9, 1.1),
                width=0.17 if tier == 0 else 0.14,
                thickness=0.045,
                arch_up=arch,
                tip_droop=droop,
                mat_name="Mat_Foliage_Fern",
                hex_color=fern_cols[min(3, tier + (fi % 3))],
                roll_deg=rng.uniform(-6.0, 6.0),
                u_segs=6,
                ring_sides=6,
            )

    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object(
        "Wind_Foliage",
        crown_dome_center=(0.0, 0.0, 0.18),
        dome_blend=0.82,
        smooth_all=True,
        bake_ground_ao=False,
        foliage_gradient_colors=("#27613E", "#469846", "#8AD150"),
        foliage_z_range=(0.0, 0.44),
    )
    return export_glb_and_record(out_dir, "bush_fern", "prop", footprint=(1, 1))


def build_stepping_stones(out_dir: str) -> AssetExportRecord:
    """Loose cluster of organic beveled sandstone pavers (`Mat_GroundNoOutline_Sandstone`, `outlineMask = 0.0`)."""
    clear_scene()
    pb = PartBuilder(seed=305)
    pb.add_stepping_stones(
        [
            (-0.16, -0.14, 0.24, 0.19),
            (0.20, -0.06, 0.20, 0.16),
            (-0.08, 0.20, 0.21, 0.17),
            (0.22, 0.24, 0.15, 0.13),
        ]
    )
    pb.to_object("Stepping_Stones")
    return export_glb_and_record(out_dir, "stepping_stones", "prop", footprint=(1, 1))


def build_lantern_post(out_dir: str) -> AssetExportRecord:
    """Freestanding wrought-iron & oak lantern post (`Emissive_Lantern` + `light_lantern_01`)."""
    clear_scene()
    pb = PartBuilder(seed=306)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Dressed stone plinth pier at z=0
    pb.add_box((0.0, 0.0, 0.07), (0.36, 0.36, 0.14), "Mat_Prop_Stone", "#5A6366", bevel=0.016)
    pb.add_box((0.0, 0.0, 0.18), (0.26, 0.26, 0.10), "Mat_Prop_Stone", "#46584D", bevel=0.014)

    # Chamfered dark-oak post + iron collar & gallows arm overhanging toward -Y (front)
    pb.add_box((0.0, 0.04, 1.10), (0.105, 0.105, 1.76), "Mat_Prop_Timber", "#3B2A21", bevel=0.012)
    pb.add_box((0.0, 0.04, 2.01), (0.125, 0.125, 0.08), "Mat_Prop_Iron", "#283033", bevel=0.010)
    pb.add_box((0.0, -0.14, 1.94), (0.065, 0.44, 0.065), "Mat_Prop_Iron", "#283033", bevel=0.008)
    pb.add_beam_between((0.0, 0.04, 1.62), (0.0, -0.22, 1.92), 0.045, 0.045, "Mat_Prop_Iron", "#283033")

    pb.add_lantern(
        em,
        sockets,
        "light_lantern_01",
        cage_center=(0.0, -0.30, 1.66),
        bracket_from=(0.0, -0.30, 1.91),
        scale=1.08,
    )

    pb.to_object("Lantern_Post_Body")
    em.to_object("Lantern_Post_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "lantern_post", "prop", footprint=(1, 1))


def build_reed_clump(out_dir: str) -> AssetExportRecord:
    """Pondside cattail & reed clump (`Mat_GroundNoOutline_Reed`, `outlineMask = 0.0`)."""
    clear_scene()
    pb = PartBuilder(seed=307)
    rng = pb.rng

    reed_cols = ("#3E8E46", "#53A64B", "#72C250", "#2E7340")
    n_blades = 12
    for i in range(n_blades):
        ang = (2.0 * math.pi * i) / n_blades + rng.uniform(-0.2, 0.2)
        r0 = rng.uniform(0.04, 0.16)
        bx, by = math.cos(ang) * r0, math.sin(ang) * r0
        lean = rng.uniform(0.05, 0.16)
        bh = rng.uniform(0.58, 0.94)
        tx, ty = bx + math.cos(ang) * lean, by + math.sin(ang) * lean
        mx, my = 0.5 * (bx + tx) + math.cos(ang) * 0.02, 0.5 * (by + ty) + math.sin(ang) * 0.02

        col = reed_cols[i % len(reed_cols)]
        pb.add_segmented_limb(
            [(bx, by, 0.0), (mx, my, bh * 0.52), (tx, ty, bh)],
            [0.024, 0.019, 0.008],
            sides=4,
            mat_name="Mat_GroundNoOutline_Reed",
            ring_colors=col,
        )

        # Add velvety brown cattail seed heads on 3 tallest central stalks
        if i in (0, 4, 8):
            ch = 0.78 + (i % 3) * 0.05
            cx, cy = bx + math.cos(ang) * lean * 0.75, by + math.sin(ang) * lean * 0.75
            pb.add_frustum(
                (cx, cy, ch),
                r_bottom=0.036,
                r_top=0.034,
                height=0.17,
                sides=6,
                mat_name="Mat_GroundNoOutline_Reed",
                hex_color="#49362A",
                bevel=0.008,
            )
            pb.add_frustum(
                (cx, cy, ch + 0.12),
                r_bottom=0.012,
                r_top=0.005,
                height=0.09,
                sides=4,
                mat_name="Mat_GroundNoOutline_Reed",
                hex_color="#AF9A72",
            )

    obj = pb.to_object("Reed_Clump")
    for v in obj.data.vertices:
        if v.co.z < 0.0:
            v.co.z = 0.0
    obj.data.update()
    return export_glb_and_record(out_dir, "reed_clump", "prop", footprint=(1, 1))


def build_lily_pad(out_dir: str) -> AssetExportRecord:
    """Notched green floating lily pad + coral lotus bloom (`Mat_GroundNoOutline_LilyPad`, `outlineMask = 0.0`)."""
    clear_scene()
    pb = PartBuilder(seed=308)

    def add_notched_pad(cx: float, cy: float, rad: float, yaw_deg: float, col: str) -> None:
        # 9-sector fan disk with classic V-notch wedge omitted!
        n_sec = 9
        notch_half = math.radians(22.0)
        span = 2.0 * math.pi - 2.0 * notch_half
        h = 0.026
        xf = make_transform((cx, cy, 0.0), (0.0, 0.0, yaw_deg))
        for s in range(n_sec):
            a0 = notch_half + (span * s) / n_sec
            a1 = notch_half + (span * (s + 1)) / n_sec
            verts = [
                (0.0, 0.0, 0.0),
                (math.cos(a0) * rad, math.sin(a0) * rad, 0.0),
                (math.cos(a1) * rad, math.sin(a1) * rad, 0.0),
                (0.0, 0.0, h),
                (math.cos(a0) * rad * 0.96, math.sin(a0) * rad * 0.96, h),
                (math.cos(a1) * rad * 0.96, math.sin(a1) * rad * 0.96, h),
            ]
            faces = [(0, 2, 1), (3, 4, 5), (1, 2, 5, 4), (0, 1, 4, 3), (2, 0, 3, 5)]
            pb.add_solid(verts, faces, "Mat_GroundNoOutline_LilyPad", col, xform=xf, jitter=0.012)

    add_notched_pad(-0.05, -0.02, 0.25, 28.0, "#47A346")
    add_notched_pad(0.18, 0.14, 0.14, -125.0, "#60BA4E")

    # Crisp coral-pink lotus blossom floating on cerulean pond water!
    lx, ly = -0.02, 0.02
    for ring, n_pet, p_len, tilt, col in (
        (0, 6, 0.105, 26.0, "#F07E8E"),
        (1, 5, 0.082, 52.0, "#FA9CA8"),
    ):
        for p in range(n_pet):
            ang = math.degrees((2.0 * math.pi * p) / n_pet + ring * 0.5)
            rad_a = math.radians(ang)
            px = lx + math.cos(rad_a) * (p_len * 0.45)
            py = ly + math.sin(rad_a) * (p_len * 0.45)
            pz = 0.042 + ring * 0.024
            pb.add_box(
                (px, py, pz),
                (p_len, 0.052, 0.024),
                "Mat_GroundNoOutline_LilyPad",
                col,
                rot_deg=(0.0, -tilt, ang),
                bevel=0.006,
            )
    # Bright golden stamen heart
    pb.add_frustum((lx, ly, 0.072), 0.036, 0.026, 0.045, 6, "Mat_GroundNoOutline_LilyPad", "#F7D354")

    pb.to_object("Lily_Pad")
    return export_glb_and_record(out_dir, "lily_pad", "prop", footprint=(1, 1))


def build_wildflower_clump(out_dir: str) -> AssetExportRecord:
    """Warm, cheerful clustered meadow wildflowers (`Mat_GroundNoOutline_Wildflower`)."""
    clear_scene()
    pb = PartBuilder(seed=309)
    rng = pb.rng

    stem_cols = ("#3E8C40", "#52A346", "#68BA4E")
    blossom_cols = ("#F5CC47", "#F2ECE0", "#EB725C", "#8882D9", "#F5CC47")

    # Soft basal meadow grass blades
    for b in range(9):
        ang = (2.0 * math.pi * b) / 9.0 + rng.uniform(-0.22, 0.22)
        r0 = rng.uniform(0.03, 0.18)
        bx, by = math.cos(ang) * r0, math.sin(ang) * r0
        tx, ty = bx + math.cos(ang) * 0.14, by + math.sin(ang) * 0.14
        pb.add_beam_between(
            (bx, by, 0.01),
            (tx, ty, rng.uniform(0.09, 0.17)),
            width=0.036,
            depth=0.015,
            mat_name="Mat_GroundNoOutline_Wildflower",
            hex_color=stem_cols[b % len(stem_cols)],
        )

    # 6 understated flowering stems (calm, never confetti!)
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(6):
        ang = i * golden
        rad = 0.05 + 0.22 * math.sqrt((i + 0.4) / 6.0)
        sx = math.cos(ang) * rad * 0.68
        sy = math.sin(ang) * rad * 0.68
        tx = math.cos(ang) * rad
        ty = math.sin(ang) * rad
        fh = rng.uniform(0.16, 0.28)

        pb.add_segmented_limb(
            [(sx, sy, 0.0), (0.5 * (sx + tx), 0.5 * (sy + ty), fh * 0.55), (tx, ty, fh)],
            [0.014, 0.011, 0.008],
            sides=4,
            mat_name="Mat_GroundNoOutline_Wildflower",
            ring_colors=stem_cols[i % len(stem_cols)],
        )
        bcol = blossom_cols[i % len(blossom_cols)]
        pb.add_smooth_ellipsoid(
            (tx, ty, fh + 0.008),
            (0.044, 0.044, 0.024),
            "Mat_GroundNoOutline_Wildflower",
            bcol,
            u_segs=6,
            v_segs=4,
            wobble=0.08,
        )
        pb.add_smooth_ellipsoid(
            (tx, ty, fh + 0.020),
            (0.018, 0.018, 0.014),
            "Mat_GroundNoOutline_Wildflower",
            "#C99F4F",
            u_segs=5,
            v_segs=3,
            wobble=0.0,
        )

    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("Wildflower_Clump", smooth_all=True, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "wildflower_clump", "prop", footprint=(1, 1))


def build_survey_stake(out_dir: str) -> AssetExportRecord:
    """
    Lightweight `1x1` (`0.5u`) frontier clearing survey marker (`survey_stake.glb`):
    chamfered weathered oak surveyor post (~0.72u tall) driven into turf stones,
    bound with rawhide twine and a fluttering warm crimson/ochre cloth ribbon.
    """
    clear_scene()
    pb = PartBuilder(seed=310)

    # Small turf stones wedging the base of the surveyor post (strictly within 0.5u cell)
    base_stones = (
        (-0.085, -0.055, 0.068, 0.056, 0.075, 18.0, "#8B969E"),
        (0.088, -0.040, 0.060, 0.050, 0.065, -34.0, "#A0ABB2"),
        (0.010, 0.082, 0.066, 0.054, 0.072, 62.0, "#7C878F"),
    )
    for sx, sy, rx, ry, sh, yaw, scol in base_stones:
        pb.add_frustum(
            (sx, sy, sh * 0.48),
            r_bottom=rx,
            r_top=rx * 0.72,
            height=sh,
            sides=6,
            mat_name="Mat_Prop_Stone",
            hex_color=scol,
            rot_deg=(0.0, 0.0, yaw),
            scale_xy=(1.0, ry / rx),
            bevel=0.010,
        )

    # Chamfered weathered oak surveyor post (~0.72u tall) with subtle rustic lean
    pb.add_box(
        (0.0, 0.0, 0.31),
        (0.086, 0.086, 0.62),
        "Mat_Prop_Wood",
        "#7D5636",
        rot_deg=(2.5, -2.0, 12.0),
        bevel=0.012,
    )
    # Tapered chamfered top cap peaking cleanly at ~0.72u
    pb.add_frustum(
        (-0.022, -0.026, 0.655),
        r_bottom=0.054,
        r_top=0.010,
        height=0.13,
        sides=4,
        mat_name="Mat_Prop_Wood",
        hex_color="#946844",
        rot_deg=(2.5, -2.0, 57.0),
        bevel=0.004,
    )
    # Crisp surveyor notch & rawhide twine binding near top
    pb.add_frustum(
        (-0.018, -0.022, 0.545),
        r_bottom=0.056,
        r_top=0.056,
        height=0.024,
        sides=8,
        mat_name="Mat_Prop_Cloth",
        hex_color="#B99362",
        rot_deg=(2.5, -2.0, 0.0),
    )
    pb.add_frustum(
        (-0.017, -0.020, 0.520),
        r_bottom=0.055,
        r_top=0.055,
        height=0.020,
        sides=8,
        mat_name="Mat_Prop_Cloth",
        hex_color="#9F7B4D",
        rot_deg=(2.5, -2.0, 0.0),
    )

    # Fluttering warm crimson & ochre survey cloth ribbon tied to the twine collar
    pb.add_box(
        (0.075, -0.032, 0.518),
        (0.165, 0.024, 0.044),
        "Mat_Prop_Cloth",
        "#C94638",
        rot_deg=(8.0, 14.0, -16.0),
        bevel=0.005,
    )
    pb.add_box(
        (0.175, -0.068, 0.482),
        (0.115, 0.020, 0.036),
        "Mat_Prop_Cloth",
        "#DE6049",
        rot_deg=(12.0, 22.0, -28.0),
        bevel=0.004,
    )
    pb.add_box(
        (0.068, 0.024, 0.494),
        (0.130, 0.020, 0.036),
        "Mat_Prop_Cloth",
        "#D8943A",
        rot_deg=(-6.0, 20.0, 18.0),
        bevel=0.004,
    )

    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("Survey_Stake", smooth_angle_deg=38.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "survey_stake", "prop", footprint=(1, 1))


def build_survey_cairn(out_dir: str) -> AssetExportRecord:
    """
    Lightweight `1x1` (`0.5u`) frontier boundary stone marker (`survey_cairn.glb`):
    stacked 4-stone mossy frontier cairn (~0.58u tall) with a small notched wooden
    marker peg & emerald moss cushion.
    """
    clear_scene()
    pb = PartBuilder(seed=311)

    # 4 stacked flat weathered fieldstones tapering upward cleanly
    stones = (
        (0.00, 0.00, 0.185, 0.160, 0.155, 0.078, (2.0, -1.5), 14.0, "#86929A"),
        (-0.010, 0.012, 0.140, 0.120, 0.130, 0.205, (-3.0, 2.5), 52.0, "#9CA8B0"),
        (0.012, -0.008, 0.105, 0.092, 0.110, 0.312, (2.5, 3.0), -26.0, "#B0BBC2"),
        (-0.004, 0.006, 0.074, 0.066, 0.088, 0.402, (-2.0, -2.0), 38.0, "#919DA6"),
    )
    for sx, sy, rx, ry, sh, cz, tilt, yaw, scol in stones:
        pb.add_frustum(
            (sx, sy, cz),
            r_bottom=rx,
            r_top=rx * 0.78,
            height=sh,
            sides=7,
            mat_name="Mat_Prop_Stone",
            hex_color=scol,
            rot_deg=(tilt[0], tilt[1], yaw),
            scale_xy=(1.0, ry / rx),
            bevel=min(0.022, rx * 0.16),
            jitter=0.012,
        )

    # Flanking small base pebble wedges
    pb.add_frustum((-0.145, -0.085, 0.036), 0.068, 0.050, 0.072, 6, "Mat_Prop_Stone", "#7C8890", rot_deg=(0.0, 0.0, 22.0), bevel=0.010)
    pb.add_frustum((0.150, 0.065, 0.034), 0.062, 0.046, 0.068, 6, "Mat_Prop_Stone", "#A2AEB5", rot_deg=(0.0, 0.0, -40.0), bevel=0.010)

    # Emerald moss cushions nestled on base stone shoulder & mid-tier ledge
    pb.add_smooth_ellipsoid(
        (-0.095, 0.072, 0.152),
        (0.088, 0.072, 0.034),
        "Mat_Foliage_Moss",
        "#489143",
        u_segs=8,
        v_segs=4,
        wobble=0.10,
        flatten_bottom=0.45,
    )
    pb.add_smooth_ellipsoid(
        (0.062, -0.056, 0.268),
        (0.062, 0.052, 0.026),
        "Mat_Foliage_Moss",
        "#5AA44C",
        u_segs=7,
        v_segs=4,
        wobble=0.10,
        flatten_bottom=0.45,
    )

    # Small notched wooden marker peg wedged beside the upper cairn peaking at ~0.58u
    pb.add_box(
        (0.072, -0.048, 0.425),
        (0.044, 0.044, 0.305),
        "Mat_Prop_Wood",
        "#7D5636",
        rot_deg=(6.0, 9.0, 22.0),
        bevel=0.007,
    )
    pb.add_box(
        (0.094, -0.062, 0.515),
        (0.048, 0.048, 0.022),
        "Mat_Prop_Wood",
        "#C9A472",
        rot_deg=(6.0, 9.0, 22.0),
        bevel=0.004,
    )

    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("Survey_Cairn", smooth_angle_deg=42.0, bake_ground_ao=True)
    return export_glb_and_record(out_dir, "survey_cairn", "prop", footprint=(1, 1))


# ===========================================================================
# PART B — 5 PEACEFUL WILDLIFE (Facing Blender -Y -> Three.js +Z)
# ===========================================================================


def _build_duck_common(
    out_dir: str,
    stem: str,
    length_scale: float,
    breast_hex: str,
    flank_hex: str,
    wing_hex: str,
    tail_hex: str,
    head_hex: str,
    bill_hex: str,
    neck_ring: bool,
) -> AssetExportRecord:
    """
    Articulated pond duck (~0.55u / ~0.52u long, facing -Y) with zero-rest-rotation nodes:
        Body (hull, breast, upturned tail)
          |- Head   (pivoted at neck base `(0.0, -0.135*s, 0.17*s)` -> dabble-dip & preen)
          |- Wing_L (+X shoulder pivot -> ruffle / flutter)
          `- Wing_R (-X shoulder pivot -> ruffle / flutter)
    """
    clear_scene()
    base_seed = 401 if neck_ring else 402
    body_pb = PartBuilder(seed=base_seed)
    head_pb = PartBuilder(seed=base_seed + 10)
    s = length_scale

    # 1. `Body`: buoyant water-skimming hull, front breast & upturned tail
    body_pb.add_frustum((0.0, 0.02 * s, 0.055 * s), 0.14 * s, 0.175 * s, 0.11 * s, 8, "Mat_Char_Duck", flank_hex, scale_xy=(0.82, 1.28), bevel=0.012)
    body_pb.add_frustum((0.0, 0.01 * s, 0.135 * s), 0.175 * s, 0.135 * s, 0.095 * s, 8, "Mat_Char_Duck", flank_hex, scale_xy=(0.82, 1.24), bevel=0.014)
    # Chestnut/fawn rounded front breast (-Y)
    body_pb.add_box((0.0, -0.13 * s, 0.125 * s), (0.22 * s, 0.14 * s, 0.13 * s), "Mat_Char_Duck", breast_hex, bevel=0.025)
    # Upturned tail feathers (+Y)
    body_pb.add_beam_between((0.0, 0.16 * s, 0.13 * s), (0.0, 0.255 * s, 0.205 * s), 0.11 * s, 0.065 * s, "Mat_Char_Duck", tail_hex, bevel=0.010)
    for v in body_pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    body_obj = body_pb.to_object("Body")

    # 2. `Head` parented to `Body` at neck base `(0.0, -0.135*s, 0.17*s)`
    neck_hex = head_hex if not neck_ring else breast_hex
    # Smooth neck-base joint ball prevents seams when dabbling or preening
    head_pb.add_smooth_ellipsoid(
        (0.0, 0.0, 0.0),
        (0.068 * s, 0.068 * s, 0.050 * s),
        "Mat_Char_Duck",
        neck_hex,
        u_segs=8,
        v_segs=5,
        wobble=0.0,
        jitter=0.0,
    )
    head_pb.add_frustum((0.0, -0.010 * s, 0.042 * s), 0.068 * s, 0.058 * s, 0.10 * s, 8, "Mat_Char_Duck", neck_hex)
    if neck_ring:
        head_pb.add_frustum((0.0, -0.013 * s, 0.082 * s), 0.061 * s, 0.059 * s, 0.028 * s, 8, "Mat_Char_Duck", "#DDD4C5")

    # Plump duck head + flat bill pointing -Y + dark bead eyes
    head_pb.add_frustum((0.0, -0.020 * s, 0.135 * s), 0.068 * s, 0.055 * s, 0.095 * s, 8, "Mat_Char_Duck", head_hex, scale_xy=(0.92, 1.08), bevel=0.014)
    head_pb.add_box((0.0, -0.107 * s, 0.122 * s), (0.068 * s, 0.095 * s, 0.034 * s), "Mat_Char_Duck", bill_hex, rot_deg=(-4.0, 0.0, 0.0), bevel=0.008)
    for ex in (-0.055 * s, 0.055 * s):
        head_pb.add_box((ex, -0.037 * s, 0.145 * s), (0.018 * s, 0.022 * s, 0.022 * s), "Mat_Char_Duck", "#1D2424")
    head_pb.to_object("Head", parent=body_obj, location=(0.0, -0.135 * s, 0.17 * s))

    # 3. `Wing_L` (+X) and `Wing_R` (-X) folded wings pivoted at front shoulder
    speculum_hex = "#2E6A7D" if neck_ring else "#8C6742"
    for side, suffix in ((1.0, "L"), (-1.0, "R")):
        wing_pb = PartBuilder(seed=base_seed + (20 if side > 0 else 30))
        wing_pb.add_box(
            (side * 0.012 * s, 0.105 * s, -0.010 * s),
            (0.055 * s, 0.24 * s, 0.095 * s),
            "Mat_Char_Duck",
            wing_hex,
            rot_deg=(8.0, 0.0, 0.0),
            bevel=0.012,
        )
        wing_pb.add_box(
            (side * 0.030 * s, 0.135 * s, -0.014 * s),
            (0.022 * s, 0.095 * s, 0.042 * s),
            "Mat_Char_Duck",
            speculum_hex,
            rot_deg=(8.0, 0.0, 0.0),
            bevel=0.006,
        )
        wing_pb.to_object(
            f"Wing_{suffix}",
            parent=body_obj,
            location=(side * 0.115 * s, -0.075 * s, 0.155 * s),
        )

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, stem, "wildlife")


def build_wildlife_duck_mallard(out_dir: str) -> AssetExportRecord:
    return _build_duck_common(
        out_dir=out_dir,
        stem="wildlife_duck_mallard",
        length_scale=1.00,  # ~0.55u long!
        breast_hex="#5E3819",
        flank_hex="#C9C2B4",
        wing_hex="#5A6366",
        tail_hex="#253335",
        head_hex="#214A3B",
        bill_hex="#E2BE6B",
        neck_ring=True,
    )


def build_wildlife_duck_hen(out_dir: str) -> AssetExportRecord:
    return _build_duck_common(
        out_dir=out_dir,
        stem="wildlife_duck_hen",
        length_scale=0.945,  # ~0.52u long!
        breast_hex="#8A5E35",
        flank_hex="#997B54",
        wing_hex="#6E4B2C",
        tail_hex="#523B2F",
        head_hex="#6E4B2C",
        bill_hex="#C98A4B",
        neck_ring=False,
    )


def build_wildlife_deer(out_dir: str) -> AssetExportRecord:
    """
    Graceful articulated woodland deer (~1.25u tall, facing -Y) with zero-rest-rotation nodes:
        Body (torso, chest, cream underbelly, tail)
          |- HeadNeck (Empty at `(0.0, -0.28, 0.72)`) -> Head (neck, head, ears, antlers)
          |- Leg_FL   (`+0.10,  -0.22, 0.56`)
          |- Leg_FR   (`-0.10,  -0.22, 0.56`)
          |- Leg_BL   (`+0.105,  0.26, 0.56`)
          `- Leg_BR   (`-0.105,  0.26, 0.56`)
    """
    clear_scene()
    body_pb = PartBuilder(seed=403)
    head_pb = PartBuilder(seed=453)

    coat = "#9C6644"
    coat_hi = "#B37D56"
    cream = "#DDD4C5"
    hoof = "#2E221D"

    # Torso barrel + chest + cream underbelly & rump patch
    body_pb.add_box((0.0, 0.04, 0.66), (0.30, 0.68, 0.28), "Mat_Char_Deer", coat, bevel=0.045)
    body_pb.add_box((0.0, -0.20, 0.68), (0.28, 0.24, 0.26), "Mat_Char_Deer", coat_hi, bevel=0.040)
    body_pb.add_box((0.0, 0.04, 0.53), (0.22, 0.56, 0.06), "Mat_Char_Deer", cream, bevel=0.015)
    body_pb.add_box((0.0, 0.37, 0.66), (0.16, 0.06, 0.14), "Mat_Char_Deer", cream, bevel=0.015)
    # Cute upturned fawn tail (+Y)
    body_pb.add_beam_between((0.0, 0.36, 0.72), (0.0, 0.45, 0.80), 0.065, 0.055, "Mat_Char_Deer", coat_hi, bevel=0.012)
    body_obj = body_pb.to_object("Body")

    # 4 articulated tapered legs + dark hooves resting squarely on z_world = 0.000
    leg_defs = [
        ("Leg_FL", 0.10, -0.22, 0.56, True),
        ("Leg_FR", -0.10, -0.22, 0.56, True),
        ("Leg_BL", 0.105, 0.26, 0.56, False),
        ("Leg_BR", -0.105, 0.26, 0.56, False),
    ]
    for idx, (leg_name, lx, ly, lz, is_front) in enumerate(leg_defs):
        leg_pb = PartBuilder(seed=460 + idx)
        # Smooth hip/shoulder joint ball nested inside torso so stride swings never show gaps
        leg_pb.add_smooth_ellipsoid(
            (0.0, 0.0, 0.0),
            (0.062, 0.068, 0.062),
            "Mat_Char_Deer",
            coat,
            u_segs=7,
            v_segs=5,
            wobble=0.0,
            jitter=0.0,
        )
        mid_y = 0.010 if is_front else 0.026
        leg_pb.add_segmented_limb(
            [(0.0, 0.0, 0.02), (0.0, mid_y, -0.26), (0.0, 0.0, -0.50)],
            [0.062, 0.040, 0.028],
            sides=6,
            mat_name="Mat_Char_Deer",
            ring_colors=[coat, coat_hi],
        )
        leg_pb.add_box((0.0, -0.01, -0.53), (0.056, 0.068, 0.06), "Mat_Char_Deer", hoof, bevel=0.006)
        for v in leg_pb.bm.verts:
            if v.co.z < -lz:
                v.co.z = -lz
        leg_pb.to_object(leg_name, parent=body_obj, location=(lx, ly, lz))

    # Articulated child node `HeadNeck` at pivot (0.0, -0.28, 0.72) -> reaches z_world = 1.25u!
    pivot = Vector((0.0, -0.28, 0.72))
    # Smooth neck-base joint ball so grazing pitch never detaches from chest
    head_pb.add_smooth_ellipsoid(
        (0.0, 0.0, -0.01),
        (0.092, 0.092, 0.075),
        "Mat_Char_Deer",
        coat_hi,
        u_segs=8,
        v_segs=5,
        wobble=0.0,
        jitter=0.0,
    )
    # Coordinates below are in `HeadNeck` local space (origin = base of neck!)
    head_pb.add_segmented_limb(
        [(0.0, 0.0, -0.02), (0.0, -0.06, 0.16), (0.0, -0.10, 0.32)],
        [0.095, 0.072, 0.058],
        sides=7,
        mat_name="Mat_Char_Deer",
        ring_colors=[coat_hi, coat],
    )
    # Cream throat stripe
    head_pb.add_beam_between((0.0, -0.06, 0.04), (0.0, -0.13, 0.29), 0.065, 0.035, "Mat_Char_Deer", cream)
    # Sculpted deer cranium + tapered muzzle pointing -Y
    head_pb.add_box((0.0, -0.13, 0.35), (0.145, 0.16, 0.125), "Mat_Char_Deer", coat_hi, bevel=0.028)
    head_pb.add_box((0.0, -0.24, 0.325), (0.092, 0.13, 0.082), "Mat_Char_Deer", coat, bevel=0.018)
    head_pb.add_box((0.0, -0.305, 0.335), (0.048, 0.032, 0.036), "Mat_Char_Deer", hoof, bevel=0.006)
    # Eyes
    for ex in (-0.068, 0.068):
        head_pb.add_box((ex, -0.16, 0.365), (0.02, 0.028, 0.028), "Mat_Char_Deer", hoof)
    # Attentive leaf-shaped ears
    for sgn in (-1.0, 1.0):
        head_pb.add_beam_between(
            (sgn * 0.055, -0.09, 0.39),
            (sgn * 0.155, -0.05, 0.48),
            width=0.052,
            depth=0.026,
            mat_name="Mat_Char_Deer",
            hex_color=coat,
            bevel=0.006,
        )
    # Forked velvet antlers peaking at z_local = 0.53 -> z_world = 0.72 + 0.53 = 1.25u!
    for sgn in (-1.0, 1.0):
        head_pb.add_segmented_limb(
            [(sgn * 0.038, -0.11, 0.40), (sgn * 0.085, -0.10, 0.48), (sgn * 0.068, -0.13, 0.53)],
            [0.018, 0.014, 0.009],
            sides=5,
            mat_name="Mat_Char_Deer",
            ring_colors="#523B2F",
        )
        head_pb.add_beam_between(
            (sgn * 0.072, -0.105, 0.46),
            (sgn * 0.115, -0.155, 0.505),
            0.018,
            0.018,
            "Mat_Char_Deer",
            "#523B2F",
        )

    head_neck_empty = bpy.data.objects.new("HeadNeck", None)
    head_neck_empty.empty_display_size = 0.12
    head_neck_empty.parent = body_obj
    head_neck_empty.location = pivot
    bpy.context.collection.objects.link(head_neck_empty)

    head_pb.to_object("Head", parent=head_neck_empty, location=(0.0, 0.0, 0.0))
    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, "wildlife_deer", "wildlife")


def build_wildlife_rabbit(out_dir: str) -> AssetExportRecord:
    """
    Plump articulated meadow cottontail rabbit (~0.42u tall, facing -Y) with zero-rest-rotation nodes:
        Body (haunches, paws, torso, chest, cotton tail, resting on z = 0.000)
          `- Head (pivoted at `(0.0, -0.055, 0.20)` -> nibbling / looking around)
               |- Ear_L (`+0.034, 0.01, 0.095` -> independent perk / twitch)
               `- Ear_R (`-0.034, 0.01, 0.095` -> independent perk / twitch)
    """
    clear_scene()
    body_pb = PartBuilder(seed=404)
    head_pb = PartBuilder(seed=414)

    fur = "#9E8E7E"
    fur_dk = "#857668"
    cream = "#DDD4C5"

    # 1. `Body`: tucked hind haunches & paws resting on z=0 + plump torso, chest & cotton tail
    for sx in (-0.075, 0.075):
        body_pb.add_box((sx, 0.03, 0.035), (0.068, 0.15, 0.07), "Mat_Char_Rabbit", fur_dk, bevel=0.015)
        body_pb.add_box((sx * 0.75, -0.10, 0.028), (0.048, 0.09, 0.056), "Mat_Char_Rabbit", cream, bevel=0.012)

    body_pb.add_frustum((0.0, 0.02, 0.125), 0.115, 0.095, 0.19, 8, "Mat_Char_Rabbit", fur, scale_xy=(0.90, 1.15), bevel=0.024)
    body_pb.add_box((0.0, -0.085, 0.135), (0.11, 0.06, 0.13), "Mat_Char_Rabbit", cream, bevel=0.018)
    body_pb.add_frustum((0.0, 0.145, 0.095), 0.048, 0.040, 0.075, 7, "Mat_Char_Rabbit", cream, bevel=0.016)
    for v in body_pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    body_obj = body_pb.to_object("Body")

    # 2. `Head` parented to `Body` at `(0.0, -0.055, 0.20)`
    head_pb.add_smooth_ellipsoid(
        (0.0, 0.005, 0.002),
        (0.068, 0.068, 0.044),
        "Mat_Char_Rabbit",
        fur,
        u_segs=8,
        v_segs=5,
        wobble=0.0,
        jitter=0.0,
    )
    head_pb.add_frustum((0.0, -0.010, 0.055), 0.078, 0.068, 0.115, 8, "Mat_Char_Rabbit", fur, scale_xy=(0.94, 1.08), bevel=0.020)
    head_pb.add_box((0.0, -0.090, 0.045), (0.030, 0.025, 0.024), "Mat_Char_Rabbit", "#D47A72")
    for ex in (-0.058, 0.058):
        head_pb.add_box((ex, -0.030, 0.068), (0.016, 0.022, 0.022), "Mat_Char_Rabbit", "#241B17")
    head_obj = head_pb.to_object("Head", parent=body_obj, location=(0.0, -0.055, 0.20))

    # 3. `Ear_L` (+X) and `Ear_R` (-X) parented to `Head` -> reaching ~0.42u world Z!
    for sgn, suffix in ((1.0, "L"), (-1.0, "R")):
        ear_pb = PartBuilder(seed=424 if sgn > 0 else 434)
        ear_pb.add_smooth_ellipsoid(
            (0.0, 0.0, 0.0),
            (0.022, 0.016, 0.018),
            "Mat_Char_Rabbit",
            fur,
            u_segs=6,
            v_segs=4,
            wobble=0.0,
            jitter=0.0,
        )
        ear_pb.add_beam_between(
            (0.0, 0.0, 0.0),
            (sgn * 0.018, 0.020, 0.125),
            width=0.042,
            depth=0.022,
            mat_name="Mat_Char_Rabbit",
            hex_color=fur,
            bevel=0.006,
        )
        ear_pb.add_beam_between(
            (0.0, -0.009, 0.010),
            (sgn * 0.016, 0.010, 0.110),
            width=0.022,
            depth=0.010,
            mat_name="Mat_Char_Rabbit",
            hex_color="#C9968B",
        )
        ear_pb.to_object(f"Ear_{suffix}", parent=head_obj, location=(sgn * 0.034, 0.01, 0.095))

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, "wildlife_rabbit", "wildlife")


def _add_wing_panel(
    pb: PartBuilder,
    side: float,
    root_chord: float,
    tip_chord: float,
    span: float,
    sweep: float,
    thickness: float,
    hex_color: str,
    z_offset: float = 0.0,
    dihedral: float = 0.0,
) -> None:
    """
    Flat tapered airfoil plate spanning along +/-X (span), chord along Y (front = -Y),
    thickness along Z. Pivot (local origin) sits at the root leading/trailing midline.
    """
    ht = thickness * 0.5
    sx = side * span
    tz = dihedral
    verts = [
        (0.0, -root_chord * 0.45, z_offset - ht),
        (sx, sweep - tip_chord * 0.45, z_offset + tz - ht),
        (sx, sweep + tip_chord * 0.55, z_offset + tz - ht),
        (0.0, root_chord * 0.55, z_offset - ht),
        (0.0, -root_chord * 0.45, z_offset + ht),
        (sx, sweep - tip_chord * 0.45, z_offset + tz + ht),
        (sx, sweep + tip_chord * 0.55, z_offset + tz + ht),
        (0.0, root_chord * 0.55, z_offset + ht),
    ]
    faces = [
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    ]
    pb.add_solid(verts, faces, "Mat_Char_Bird", hex_color, bevel=0.002)


def build_wildlife_bird(out_dir: str) -> AssetExportRecord:
    """
    Articulated woodland songbird (~0.28u long, ~0.36u wingspan, facing -Y) for real
    flapping vs. open-wing gliding vs. folded perched poses. Zero-rest-rotation child nodes:

        Body (torso, breast, belly, legs)
          |- Head       (neck pivot: crown, cheeks, eyes, sunny beak)    -> pecks / head turns
          |- Tail       (tail-root pivot: fanned notched tail feathers)  -> flicks / fanning
          |- Wing_L     (+X shoulder pivot: inner arm-wing + cream bar)  -> wingbeat / fold
          |    `- WingTip_L (wrist pivot: primaries, lagging wave)
          `- Wing_R     (-X shoulder pivot, mirrored)
               `- WingTip_R

    Rest pose = wings spread level (open glide); folding is a pure runtime rotation.
    """
    clear_scene()
    body_pb = PartBuilder(seed=405)
    head_pb = PartBuilder(seed=406)
    tail_pb = PartBuilder(seed=407)

    slate = "#5A6366"
    slate_dk = "#3F525A"
    slate_hi = "#6E7C82"
    robin = "#D98B6C"
    cream = "#DDD4C5"
    beak = "#E2BE6B"
    leg = "#523B2F"
    eye = "#1E1814"

    # Tiny legs + feet on z=0
    for lx in (-0.022, 0.022):
        body_pb.add_box((lx, -0.005, 0.028), (0.012, 0.012, 0.056), "Mat_Char_Bird", leg)
        body_pb.add_box((lx, -0.018, 0.006), (0.022, 0.036, 0.012), "Mat_Char_Bird", leg)

    # Plump songbird torso + coral-robin breast + cream belly
    body_pb.add_frustum((0.0, 0.0, 0.092), 0.054, 0.048, 0.092, 8, "Mat_Char_Bird", slate, scale_xy=(0.92, 1.32), bevel=0.014)
    body_pb.add_box((0.0, -0.040, 0.088), (0.074, 0.058, 0.070), "Mat_Char_Bird", robin, bevel=0.016)
    body_pb.add_box((0.0, 0.010, 0.054), (0.058, 0.074, 0.026), "Mat_Char_Bird", cream, bevel=0.008)
    # Back saddle (darker slate) so folded wings read cleanly against it
    body_pb.add_box((0.0, 0.018, 0.128), (0.060, 0.070, 0.020), "Mat_Char_Bird", slate_dk, bevel=0.006)
    body_obj = body_pb.to_object("Body")

    # Head (neck pivot) — round crown, robin cheeks, beady eyes, sunny beak (-Y)
    head_pb.add_frustum((0.0, -0.013, 0.020), 0.044, 0.038, 0.068, 8, "Mat_Char_Bird", slate, bevel=0.012)
    head_pb.add_box((0.0, -0.027, 0.007), (0.054, 0.036, 0.036), "Mat_Char_Bird", robin, bevel=0.008)
    for ex in (-0.031, 0.031):
        head_pb.add_box((ex, -0.030, 0.030), (0.010, 0.014, 0.014), "Mat_Char_Bird", eye)
    head_pb.add_beam_between((0.0, -0.050, 0.020), (0.0, -0.092, 0.015), 0.022, 0.020, "Mat_Char_Bird", beak)
    head_pb.to_object("Head", parent=body_obj, location=(0.0, -0.045, 0.125))

    # Tail (tail-root pivot) — centre + two splayed feathers with a notched look (+Y)
    tail_pb.add_beam_between((0.0, 0.0, 0.0), (0.0, 0.092, 0.026), 0.034, 0.012, "Mat_Char_Bird", slate_dk, bevel=0.003)
    for sx in (-1.0, 1.0):
        tail_pb.add_beam_between((sx * 0.008, 0.0, 0.0), (sx * 0.026, 0.084, 0.020), 0.026, 0.010, "Mat_Char_Bird", slate, bevel=0.003)
    tail_obj = tail_pb.to_object("Tail", parent=body_obj, location=(0.0, 0.050, 0.098))
    assert tail_obj is not None

    # Articulated wings: inner arm-wing on the shoulder, primaries on the wrist
    for side, suffix in ((1.0, "L"), (-1.0, "R")):
        inner_pb = PartBuilder(seed=455 if side > 0 else 456)
        tip_pb = PartBuilder(seed=457 if side > 0 else 458)
        _add_wing_panel(inner_pb, side, 0.080, 0.070, 0.088, 0.010, 0.014, slate_hi)
        # Cream wing-bar across the coverts
        _add_wing_panel(inner_pb, side, 0.020, 0.018, 0.080, 0.004, 0.006, cream, z_offset=0.008)
        _add_wing_panel(tip_pb, side, 0.070, 0.030, 0.082, 0.034, 0.010, slate_dk, dihedral=0.004)
        wing_obj = inner_pb.to_object(f"Wing_{suffix}", parent=body_obj, location=(side * 0.046, -0.008, 0.112))
        tip_pb.to_object(f"WingTip_{suffix}", parent=wing_obj, location=(side * 0.088, 0.010, 0.0))

    return export_glb_and_record(out_dir, "wildlife_bird", "wildlife")


# ===========================================================================
# PART C — SHARED TOOL GEOMETRY (Grip at `(0, 0, 0)` matching `Tool_Socket`,
#   `-Y` forward, `+Z` up) & 12-NODE ARTICULATED VILLAGERS (`1.45u` Tall)
# ===========================================================================


def _add_tool_axe_geom(pb: PartBuilder) -> None:
    """Woodcutter's felling axe centered on hand grip `(0, 0, 0)`."""
    pb.add_beam_between(
        (0.0, 0.13, -0.045),
        (0.0, -0.45, 0.155),
        width=0.036,
        depth=0.048,
        mat_name="Mat_Prop_Axe",
        hex_color="#916244",
        bevel=0.006,
    )
    # Pommel swell at butt end
    pb.add_box((0.0, 0.135, -0.047), (0.044, 0.036, 0.056), "Mat_Prop_Axe", "#754B31", rot_deg=(-19.0, 0.0, 0.0), bevel=0.005)
    # Forged iron collar, steel cheek & bright honed cutting edge
    pb.add_box((0.0, -0.41, 0.141), (0.052, 0.11, 0.085), "Mat_Prop_Axe", "#3F525A", rot_deg=(-19.0, 0.0, 0.0), bevel=0.006)
    pb.add_box((0.0, -0.42, 0.071), (0.034, 0.155, 0.115), "Mat_Prop_Axe", "#5A6366", rot_deg=(-19.0, 0.0, 0.0), bevel=0.006)
    pb.add_box((0.0, -0.425, 0.021), (0.018, 0.170, 0.035), "Mat_Prop_Axe", "#B0BCC2", rot_deg=(-19.0, 0.0, 0.0))


def _add_tool_pickaxe_geom(pb: PartBuilder) -> None:
    """Miner's forged iron pickaxe centered on hand grip `(0, 0, 0)`."""
    pb.add_beam_between(
        (0.0, 0.14, -0.052),
        (0.0, -0.46, 0.172),
        width=0.036,
        depth=0.046,
        mat_name="Mat_Prop_Tool",
        hex_color="#916244",
        bevel=0.006,
    )
    pb.add_box((0.0, -0.42, 0.157), (0.068, 0.09, 0.075), "Mat_Prop_Iron", "#3F525A", rot_deg=(-20.5, 0.0, 0.0), bevel=0.006)
    # Curved double pick spikes (downward point & upward adze fluke)
    pb.add_segmented_limb(
        [(0.0, -0.42, 0.157), (0.0, -0.40, 0.035), (0.0, -0.35, -0.075)],
        [0.026, 0.020, 0.010],
        sides=5,
        mat_name="Mat_Prop_Iron",
        ring_colors=["#5A6366", "#9AA6AE"],
    )
    pb.add_segmented_limb(
        [(0.0, -0.42, 0.157), (0.0, -0.44, 0.270), (0.0, -0.41, 0.355)],
        [0.026, 0.020, 0.011],
        sides=5,
        mat_name="Mat_Prop_Iron",
        ring_colors=["#5A6366", "#9AA6AE"],
    )


def _add_tool_shovel_geom(pb: PartBuilder) -> None:
    """Frontier iron-blade spade/shovel centered on hand grip `(0, 0, 0)`."""
    # Ash wood shaft + T-handle grip
    pb.add_beam_between(
        (0.0, 0.22, -0.076),
        (0.0, -0.44, 0.152),
        width=0.034,
        depth=0.034,
        mat_name="Mat_Prop_Tool",
        hex_color="#946542",
        bevel=0.005,
    )
    pb.add_box((0.0, 0.23, -0.080), (0.125, 0.032, 0.032), "Mat_Prop_Tool", "#7A4F30", bevel=0.006)
    # Iron ferrule socket + shoulder tread + broad digging spade blade
    pb.add_box((0.0, -0.41, 0.141), (0.048, 0.090, 0.048), "Mat_Prop_Iron", "#46545C", rot_deg=(-19.0, 0.0, 0.0), bevel=0.006)
    pb.add_box((0.0, -0.455, 0.160), (0.185, 0.026, 0.030), "Mat_Prop_Iron", "#4E5D66", rot_deg=(-19.0, 0.0, 0.0), bevel=0.004)
    pb.add_box((0.0, -0.54, 0.186), (0.175, 0.175, 0.020), "Mat_Prop_Iron", "#6A7A82", rot_deg=(-19.0, 0.0, 0.0), bevel=0.005)
    pb.add_box((0.0, -0.64, 0.220), (0.130, 0.055, 0.014), "Mat_Prop_Iron", "#AAB8C0", rot_deg=(-19.0, 0.0, 0.0), bevel=0.003)


def _add_tool_pitchfork_geom(pb: PartBuilder) -> None:
    """Farmer's three-tine iron pitchfork centered on hand grip `(0, 0, 0)`."""
    pb.add_beam_between((0.0, 0.18, -0.068), (0.0, -0.50, 0.190), 0.032, 0.032, "Mat_Prop_Tool", "#916244", bevel=0.005)
    pb.add_box((0.0, -0.50, 0.190), (0.17, 0.030, 0.030), "Mat_Prop_Iron", "#46584D", bevel=0.004)
    for tx in (-0.068, 0.0, 0.068):
        pb.add_beam_between((tx, -0.50, 0.190), (tx, -0.70, 0.270), 0.018, 0.018, "Mat_Prop_Iron", "#879699", bevel=0.003)


def _add_tool_baker_peel_geom(pb: PartBuilder) -> None:
    """Baker's maple oven peel paddle centered on hand grip `(0, 0, 0)`."""
    pb.add_beam_between((0.0, 0.18, -0.058), (0.0, -0.44, 0.142), 0.030, 0.030, "Mat_Prop_Tool", "#916244", bevel=0.005)
    pb.add_box((0.0, -0.55, 0.180), (0.20, 0.24, 0.026), "Mat_Prop_Tool", "#D4B07A", rot_deg=(-18.0, 0.0, 0.0), bevel=0.006)


def _add_tool_crook_geom(pb: PartBuilder) -> None:
    """Curved wooden shepherd's crook centered on hand grip `(0, 0, 0)`."""
    pb.add_segmented_limb(
        [
            (0.0, 0.17, -0.32),
            (0.0, 0.0, 0.0),
            (0.0, -0.18, 0.34),
            (0.0, -0.26, 0.52),
            (0.0, -0.31, 0.62),
            (0.0, -0.40, 0.68),
            (0.0, -0.49, 0.65),
            (0.0, -0.51, 0.56),
            (0.0, -0.44, 0.51),
        ],
        [0.020, 0.022, 0.022, 0.021, 0.020, 0.019, 0.018, 0.016, 0.014],
        sides=7,
        mat_name="Mat_Prop_Tool",
        ring_colors=["#7A4E2F", "#94623D", "#A8734A", "#94623D", "#8A5937", "#7D4F30", "#7D4F30", "#75482B"],
    )
    # Cozy cream wool grip wrap around hand origin
    pb.add_frustum((0.0, 0.0, 0.0), 0.027, 0.027, 0.095, 8, "Mat_Prop_Rope", "#EFE5CF", rot_deg=(28.0, 0.0, 0.0), bevel=0.004)


def _add_tool_handsaw_geom(pb: PartBuilder) -> None:
    """Steel-and-oak carpentry handsaw centered on D-handle grip `(0, 0, 0)`."""
    # Ergonomic oak D-handle framing the palm
    pb.add_box((0.0, 0.015, 0.0), (0.028, 0.036, 0.120), "Mat_Prop_Tool", "#8F5C38", bevel=0.006)
    pb.add_box((0.0, -0.040, 0.056), (0.028, 0.115, 0.026), "Mat_Prop_Tool", "#8F5C38", bevel=0.005)
    pb.add_box((0.0, -0.040, -0.056), (0.028, 0.115, 0.026), "Mat_Prop_Tool", "#8F5C38", bevel=0.005)
    pb.add_box((0.0, -0.095, 0.005), (0.034, 0.058, 0.132), "Mat_Prop_Tool", "#7D4E2E", bevel=0.006)
    # Brass handle rivets
    for rz in (-0.024, 0.034):
        pb.add_box((0.0, -0.095, rz), (0.040, 0.016, 0.016), "Mat_Prop_Gold", "#E2BE6B")

    # Tapered gleaming steel saw blade extending along -Y
    ht = 0.006
    blade_verts = [
        (-ht, -0.10, -0.048),
        (ht, -0.10, -0.048),
        (ht, -0.56, 0.024),
        (-ht, -0.56, 0.024),
        (-ht, -0.10, 0.068),
        (ht, -0.10, 0.068),
        (ht, -0.56, 0.088),
        (-ht, -0.56, 0.088),
    ]
    blade_faces = [
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    ]
    pb.add_solid(blade_verts, blade_faces, "Mat_Prop_Iron", "#B2C0C7")
    # Dark steel reinforcing spine along top back
    pb.add_beam_between((0.0, -0.10, 0.068), (0.0, -0.56, 0.088), 0.018, 0.016, "Mat_Prop_Iron", "#5E6E78", bevel=0.002)
    # Crisp serrated saw teeth along bottom edge
    for ti in range(6):
        t = (ti + 0.5) / 6.0
        ty = -0.14 - t * 0.38
        tz = -0.042 + t * 0.062
        pb.add_box((0.0, ty, tz - 0.012), (0.010, 0.036, 0.024), "Mat_Prop_Iron", "#8F9EA6", rot_deg=(40.0, 0.0, 0.0))


def _add_tool_mallet_geom(pb: PartBuilder) -> None:
    """Turned beechwood stonemason's round-barrel mallet centered on hand grip `(0, 0, 0)`."""
    pb.add_beam_between(
        (0.0, 0.10, -0.035),
        (0.0, -0.28, 0.100),
        width=0.034,
        depth=0.034,
        mat_name="Mat_Prop_Tool",
        hex_color="#916244",
        bevel=0.006,
    )
    # Heavy turned beechwood mallet barrel perpendicular to handle
    pb.add_frustum((0.0, -0.29, 0.104), 0.066, 0.066, 0.175, 10, "Mat_Prop_Tool", "#BA8654", rot_deg=(-19.0, 0.0, 0.0), bevel=0.014)
    # Iron reinforcing hoops near both striking faces
    pb.add_frustum((0.0, -0.268, 0.168), 0.068, 0.068, 0.022, 10, "Mat_Prop_Iron", "#465259", rot_deg=(-19.0, 0.0, 0.0), bevel=0.003)
    pb.add_frustum((0.0, -0.312, 0.040), 0.068, 0.068, 0.022, 10, "Mat_Prop_Iron", "#465259", rot_deg=(-19.0, 0.0, 0.0), bevel=0.003)


def _add_tool_chisel_geom(pb: PartBuilder) -> None:
    """Small forged-iron mason's carving chisel centered on left-hand grip `(0, 0, 0)`."""
    pb.add_beam_between(
        (0.0, 0.105, 0.038),
        (0.0, -0.135, -0.048),
        width=0.024,
        depth=0.024,
        mat_name="Mat_Prop_Iron",
        hex_color="#4B5961",
        bevel=0.004,
    )
    # Brass grip collar & mushroomed struck head
    pb.add_box((0.0, 0.108, 0.040), (0.032, 0.020, 0.032), "Mat_Prop_Iron", "#6A7A82", rot_deg=(20.0, 0.0, 0.0), bevel=0.003)
    pb.add_box((0.0, -0.010, -0.004), (0.030, 0.028, 0.030), "Mat_Prop_Gold", "#DDBE85", rot_deg=(20.0, 0.0, 0.0), bevel=0.003)
    # Honed bright flat chisel blade tip
    pb.add_beam_between(
        (0.0, -0.130, -0.046),
        (0.0, -0.195, -0.070),
        width=0.036,
        depth=0.012,
        mat_name="Mat_Prop_Iron",
        hex_color="#B8C5CC",
        bevel=0.002,
    )


def _build_villager(
    out_dir: str,
    stem: str,
    seed: int,
    tunic_hex: str,
    vest_hex: str,
    sleeve_hex: str,
    trouser_hex: str,
    boot_hex: str,
    hat_style: str,
    hat_hex: str,
    hair_hex: str,
    has_beard: bool = False,
    gold_chain: bool = False,
    leather_harness: bool = False,
    apron_hex: str | None = None,
    apron_strap_hex: str | None = None,
    fleece_vest: bool = False,
    rolled_sleeves: bool = False,
    shoulder_yoke: bool = False,
    tool_style: str | None = None,
    left_tool_style: str | None = None,
    felling_axe: bool = False,
) -> AssetExportRecord:
    """
    1.45u grounded medieval villager (1:2.6 head-to-body ratio, facing -Y) with
    12-node zero-rest-rotation articulated hierarchy:

        Hips (Empty at (0.0, 0.0, 0.56))
         |- Body (parented to Hips at (0.0, 0.0, 0.0))
         |   |- Head      (parented to Body at (0.0, 0.0, 0.47))
         |   |- Arm_L     (parented to Body at (+0.215, 0.0, 0.40))
         |   |   `- Forearm_L (parented to Arm_L at (0.0, 0.0, -0.18))
         |   `- Arm_R     (parented to Body at (-0.215, 0.0, 0.40))
         |       `- Forearm_R (parented to Arm_R at (0.0, 0.0, -0.18))
         |           `- Tool_Socket (Empty at (0.0, -0.02, -0.175))
         |- Leg_L (parented to Hips at (+0.095, 0.0, 0.0))
         |   `- Shin_L (parented to Leg_L at (0.0, 0.0, -0.28) -> sole on z=0.000!)
         `- Leg_R (parented to Hips at (-0.095, 0.0, 0.0))
             `- Shin_R (parented to Leg_R at (0.0, 0.0, -0.28) -> sole on z=0.000!)
    """
    clear_scene()
    skin = "#D8B094"
    skin_shade = "#C49A7E"
    dark_eye = "#241B17"
    hip_z = 0.56
    knee_drop = 0.28
    shin_len = hip_z - knee_drop  # 0.28 -> world z=0.000

    # 0. `Hips` Root Empty at (0.0, 0.0, 0.56)
    hips_empty = bpy.data.objects.new("Hips", None)
    hips_empty.empty_display_size = 0.14
    hips_empty.location = Vector((0.0, 0.0, hip_z))
    bpy.context.collection.objects.link(hips_empty)

    # 1. `Body` (parented to `Hips` at (0.0, 0.0, 0.0))
    body_pb = PartBuilder(seed=seed)
    # Flared tunic skirt / coat tails (z_local -0.08 .. +0.08)
    body_pb.add_frustum((0.0, 0.0, -0.01), 0.205, 0.175, 0.15, 8, "Mat_Char_Villager", tunic_hex, scale_xy=(1.02, 0.82), bevel=0.014)
    # Leather belt + brass buckle
    body_pb.add_box((0.0, 0.0, 0.075), (0.35, 0.27, 0.055), "Mat_Char_Villager", "#3B2A21", bevel=0.008)
    body_pb.add_box((0.0, -0.138, 0.075), (0.065, 0.022, 0.062), "Mat_Char_Villager", "#CBA062")
    # Chest & vest/jerkin/coat (z_local +0.10 .. +0.45)
    body_pb.add_box((0.0, 0.0, 0.275), (0.36, 0.25, 0.35), "Mat_Char_Villager", vest_hex, bevel=0.025)
    # Inner linen shirt V-neck / collar front (-Y)
    body_pb.add_box((0.0, -0.122, 0.36), (0.13, 0.028, 0.16), "Mat_Char_Villager", tunic_hex if stem != "villager_mayor" else "#DDD4C5", bevel=0.006)

    if fleece_vest:
        # Cozy cream sheepskin fleece collar & hem trim for Shepherd
        for fx in (-0.11, -0.055, 0.0, 0.055, 0.11):
            body_pb.add_smooth_ellipsoid(
                (fx, -0.115, 0.435),
                (0.058, 0.048, 0.042),
                "Mat_Char_Villager",
                "#F3ECDC",
                u_segs=7,
                v_segs=4,
                wobble=0.04,
            )
            body_pb.add_smooth_ellipsoid(
                (fx, 0.112, 0.435),
                (0.060, 0.046, 0.040),
                "Mat_Char_Villager",
                "#EAE1CD",
                u_segs=7,
                v_segs=4,
                wobble=0.04,
            )
            body_pb.add_smooth_ellipsoid(
                (fx * 1.25, -0.118, 0.125),
                (0.052, 0.036, 0.034),
                "Mat_Char_Villager",
                "#EFE6D3",
                u_segs=6,
                v_segs=4,
                wobble=0.04,
            )

    if gold_chain:
        # Mayor's ceremonial gold chain of office (#DDBE85) draped across chest
        body_pb.add_beam_between((-0.14, -0.132, 0.42), (0.0, -0.142, 0.25), 0.036, 0.026, "Mat_Char_Villager", "#DDBE85")
        body_pb.add_beam_between((0.14, -0.132, 0.42), (0.0, -0.142, 0.25), 0.036, 0.026, "Mat_Char_Villager", "#DDBE85")
        body_pb.add_frustum((0.0, -0.145, 0.22), 0.038, 0.038, 0.024, 6, "Mat_Char_Villager", "#CBA062", rot_deg=(90.0, 0.0, 0.0))

    if leather_harness:
        # Crossed leather baldric harness (#4A3028)
        body_pb.add_beam_between((-0.15, -0.132, 0.43), (0.14, -0.132, 0.11), 0.048, 0.024, "Mat_Char_Villager", "#4A3028")
        body_pb.add_beam_between((0.15, -0.132, 0.43), (-0.14, -0.132, 0.11), 0.048, 0.024, "Mat_Char_Villager", "#4A3028")
        body_pb.add_beam_between((-0.15, 0.132, 0.43), (0.14, 0.132, 0.11), 0.048, 0.024, "Mat_Char_Villager", "#4A3028")

    if apron_hex is not None:
        # Tied cloth/leather front apron bib + skirt
        body_pb.add_box((0.0, -0.134, 0.14), (0.24, 0.026, 0.34), "Mat_Char_Villager", apron_hex, bevel=0.008)
        body_pb.add_box((0.0, -0.130, 0.34), (0.19, 0.024, 0.14), "Mat_Char_Villager", apron_hex, bevel=0.006)
        if apron_strap_hex is not None:
            # Craftsman leather bib straps & waist pouch detail
            for sx in (-0.085, 0.085):
                body_pb.add_beam_between((sx, -0.134, 0.39), (sx * 1.15, -0.04, 0.455), 0.030, 0.018, "Mat_Char_Villager", apron_strap_hex, bevel=0.003)
            body_pb.add_box((0.0, -0.148, 0.18), (0.13, 0.022, 0.085), "Mat_Char_Villager", apron_strap_hex, bevel=0.005)

    if shoulder_yoke:
        # Padded leather porter shoulder yoke + pack straps for Hauler!
        body_pb.add_box((0.0, 0.0, 0.445), (0.44, 0.28, 0.075), "Mat_Char_Villager", "#523B2F", bevel=0.014)
        body_pb.add_box((0.0, 0.145, 0.28), (0.26, 0.08, 0.28), "Mat_Char_Villager", "#7E5338", bevel=0.014)

    body_obj = body_pb.to_object("Body", parent=hips_empty, location=(0.0, 0.0, 0.0))

    # 2. `Head` (parented to `Body` at neck pivot (0, 0, 0.47) -> z_world = 1.03 .. 1.45u!)
    head_pb = PartBuilder(seed=seed + 10)
    # Neck tucked slightly into collar (-0.015 .. +0.065) so nods/turns never open a gap
    head_pb.add_frustum((0.0, 0.0, 0.025), 0.068, 0.065, 0.08, 8, "Mat_Char_Villager", skin_shade)
    head_pb.add_box((0.0, -0.01, 0.175), (0.24, 0.23, 0.24), "Mat_Char_Villager", skin, bevel=0.042)
    # Nose & ears + eyes (-Y front!)
    head_pb.add_box((0.0, -0.132, 0.165), (0.048, 0.042, 0.052), "Mat_Char_Villager", skin_shade, bevel=0.010)
    for sx in (-0.125, 0.125):
        head_pb.add_box((sx, -0.005, 0.170), (0.028, 0.048, 0.058), "Mat_Char_Villager", skin_shade, bevel=0.008)
    for ex in (-0.058, 0.058):
        head_pb.add_box((ex, -0.124, 0.188), (0.026, 0.020, 0.030), "Mat_Char_Villager", dark_eye)

    # Hair back & sides
    head_pb.add_box((0.0, 0.035, 0.205), (0.252, 0.18, 0.19), "Mat_Char_Villager", hair_hex, bevel=0.030)
    if has_beard:
        head_pb.add_box((0.0, -0.075, 0.095), (0.21, 0.14, 0.105), "Mat_Char_Villager", hair_hex, bevel=0.022)

    # Role Headwear peaking cleanly at z_local = 0.42 -> z_world = 1.03 + 0.42 = 1.450u!
    if hat_style == "chaperon":
        # Slate medieval chaperon bourrelet roll + pleated crown + gold brooch (z_max = 0.42)
        head_pb.add_frustum((0.0, -0.005, 0.285), 0.155, 0.162, 0.085, 10, "Mat_Char_Villager", hat_hex, bevel=0.022)
        head_pb.add_frustum((0.01, 0.0, 0.365), 0.135, 0.085, 0.11, 8, "Mat_Char_Villager", "#3F525A", bevel=0.018)
        # Draped liripipe tail on +X shoulder side + gold badge on front
        head_pb.add_beam_between((0.13, 0.02, 0.28), (0.17, 0.05, 0.12), 0.055, 0.038, "Mat_Char_Villager", hat_hex, bevel=0.008)
        head_pb.add_box((-0.06, -0.155, 0.29), (0.042, 0.024, 0.042), "Mat_Char_Villager", "#DDBE85")
    elif hat_style == "knit_cap":
        # Ribbed lumberjack wool toque/beanie cuff + crown peaking at z_local = 0.42
        head_pb.add_frustum((0.0, -0.005, 0.275), 0.142, 0.145, 0.075, 10, "Mat_Char_Villager", "#3B522B", bevel=0.016)
        head_pb.add_frustum((0.0, 0.005, 0.355), 0.132, 0.055, 0.13, 9, "Mat_Char_Villager", hat_hex, bevel=0.020)
    elif hat_style == "straw_hat":
        # Woven wide-brim golden farmer sunhat peaking at z_local = 0.42
        head_pb.add_frustum((0.0, -0.005, 0.285), 0.235, 0.220, 0.045, 12, "Mat_Char_Villager", hat_hex, bevel=0.010)
        head_pb.add_frustum((0.0, -0.005, 0.312), 0.138, 0.134, 0.030, 10, "Mat_Char_Villager", "#7E5338")
        head_pb.add_frustum((0.0, -0.005, 0.368), 0.132, 0.095, 0.104, 10, "Mat_Char_Villager", "#D9B96E", bevel=0.018)
    elif hat_style == "miner_cap":
        # Sturdy leather quarryman cap with brass lamp medallion peaking at z_local = 0.42
        head_pb.add_frustum((0.0, -0.005, 0.280), 0.155, 0.148, 0.070, 10, "Mat_Char_Villager", hat_hex, bevel=0.016)
        head_pb.add_frustum((0.0, -0.005, 0.362), 0.142, 0.092, 0.116, 10, "Mat_Char_Villager", "#4A392C", bevel=0.020)
        head_pb.add_frustum((0.0, -0.152, 0.315), 0.038, 0.036, 0.026, 8, "Mat_Char_Villager", "#DDBE85", rot_deg=(90.0, 0.0, 0.0))
    elif hat_style == "baker_toque":
        # Pleated cream linen baker's toque peaking cleanly at z_local = 0.42
        head_pb.add_frustum((0.0, -0.005, 0.285), 0.136, 0.142, 0.075, 10, "Mat_Char_Villager", "#DDD4C5", bevel=0.012)
        head_pb.add_frustum((0.0, 0.005, 0.362), 0.158, 0.132, 0.116, 10, "Mat_Char_Villager", hat_hex, bevel=0.024)
    elif hat_style == "porter_cap":
        # Knotted porter cloth headband & cap peaking at z_local = 0.42
        head_pb.add_frustum((0.0, -0.005, 0.275), 0.145, 0.142, 0.065, 10, "Mat_Char_Villager", "#8A5E35", bevel=0.014)
        head_pb.add_frustum((0.0, 0.010, 0.355), 0.132, 0.072, 0.13, 9, "Mat_Char_Villager", hat_hex, bevel=0.020)
    elif hat_style == "shepherd_beret":
        # Sage-green wool shepherd's beret with snug band & top stem peaking at z_local = 0.42
        head_pb.add_frustum((0.0, -0.005, 0.278), 0.144, 0.148, 0.056, 10, "Mat_Char_Villager", "#3D6E45", bevel=0.010)
        head_pb.add_frustum((0.020, 0.010, 0.348), 0.182, 0.135, 0.102, 11, "Mat_Char_Villager", hat_hex, rot_deg=(0.0, 4.5, 0.0), bevel=0.022)
        head_pb.add_frustum((0.015, 0.005, 0.402), 0.022, 0.016, 0.036, 6, "Mat_Char_Villager", "#3D6E45", bevel=0.004)
    elif hat_style == "craftsman_cap":
        # Pine-green craftsman peaked flat cap with leather visor peaking at z_local = 0.42
        head_pb.add_frustum((0.0, -0.005, 0.278), 0.146, 0.144, 0.056, 10, "Mat_Char_Villager", "#214F34", bevel=0.010)
        head_pb.add_frustum((0.0, 0.008, 0.358), 0.156, 0.118, 0.124, 10, "Mat_Char_Villager", hat_hex, bevel=0.024)
        head_pb.add_box((0.0, -0.145, 0.275), (0.195, 0.095, 0.022), "Mat_Char_Villager", "#473324", rot_deg=(8.0, 0.0, 0.0), bevel=0.006)
    elif hat_style == "mason_cap":
        # Sturdy brown leather mason skullcap with stitched band peaking at z_local = 0.42
        head_pb.add_frustum((0.0, -0.005, 0.278), 0.150, 0.146, 0.060, 10, "Mat_Char_Villager", "#523520", bevel=0.012)
        head_pb.add_frustum((0.0, -0.005, 0.360), 0.146, 0.092, 0.120, 10, "Mat_Char_Villager", hat_hex, bevel=0.022)
        head_pb.add_frustum((0.0, -0.005, 0.412), 0.032, 0.026, 0.016, 8, "Mat_Char_Villager", "#CFCBC0")
    else:
        # Soft medieval linen/felt peasant cap peaking at z_local = 0.42
        head_pb.add_frustum((0.0, -0.005, 0.275), 0.145, 0.138, 0.065, 9, "Mat_Char_Villager", "#6E563E", bevel=0.014)
        head_pb.add_frustum((0.0, 0.015, 0.355), 0.132, 0.068, 0.13, 8, "Mat_Char_Villager", hat_hex, bevel=0.022)

    head_pb.to_object("Head", parent=body_obj, location=(0.0, 0.0, 0.47))

    # 3. Articulated Arms (`Arm_L`/`Forearm_L` on +X, `Arm_R`/`Forearm_R`/`Tool_Socket` on -X)
    effective_tool = "axe" if felling_axe else tool_style
    lower_arm_hex = skin if rolled_sleeves else tunic_hex

    for suffix, sx in (("L", 0.215), ("R", -0.215)):
        arm_seed = seed + (20 if sx > 0 else 30)
        arm_pb = PartBuilder(seed=arm_seed)
        # Smooth rounded shoulder ball tucked into torso shoulder
        arm_pb.add_smooth_ellipsoid(
            (0.0, 0.0, 0.0),
            (0.064, 0.064, 0.058),
            "Mat_Char_Villager",
            sleeve_hex,
            u_segs=8,
            v_segs=5,
            wobble=0.0,
            jitter=0.0,
        )
        # Upper sleeve from z=0 down to elbow z=-0.18
        arm_pb.add_frustum((0.0, -0.002, -0.09), 0.055, 0.064, 0.19, 8, "Mat_Char_Villager", sleeve_hex, bevel=0.010)
        if rolled_sleeves:
            # Plump rolled linen cuff band just above elbow
            arm_pb.add_frustum((0.0, -0.004, -0.155), 0.064, 0.064, 0.048, 8, "Mat_Char_Villager", sleeve_hex, bevel=0.010)
        # Rounded elbow joint cap at z=-0.18 (overlaps Forearm origin seamlessly during bend!)
        arm_pb.add_smooth_ellipsoid(
            (0.0, -0.004, -0.18),
            (0.055, 0.055, 0.052),
            "Mat_Char_Villager",
            sleeve_hex if not rolled_sleeves else lower_arm_hex,
            u_segs=8,
            v_segs=5,
            wobble=0.0,
            jitter=0.0,
        )
        arm_obj = arm_pb.to_object(f"Arm_{suffix}", parent=body_obj, location=(sx, 0.0, 0.40))

        # `Forearm_L` / `Forearm_R` parented to `Arm_*` at elbow (0.0, 0.0, -0.18)
        forearm_pb = PartBuilder(seed=arm_seed + 5)
        # Rounded elbow socket cap at local (0, 0, 0) -> zero gaps across -1.5..+0.4 rad bends!
        forearm_pb.add_smooth_ellipsoid(
            (0.0, 0.0, 0.0),
            (0.052, 0.052, 0.050),
            "Mat_Char_Villager",
            lower_arm_hex,
            u_segs=8,
            v_segs=5,
            wobble=0.0,
            jitter=0.0,
        )
        # Lower sleeve/forearm from z=0 down to wrist z=-0.13
        forearm_pb.add_frustum((0.0, -0.008, -0.065), 0.047, 0.053, 0.132, 8, "Mat_Char_Villager", lower_arm_hex, bevel=0.008)
        if not rolled_sleeves:
            # Subtle sleeve wrist cuff
            forearm_pb.add_frustum((0.0, -0.012, -0.118), 0.054, 0.052, 0.028, 8, "Mat_Char_Villager", sleeve_hex, bevel=0.005)
        # Mitten hand down to z=-0.200
        forearm_pb.add_box((0.0, -0.018, -0.160), (0.074, 0.078, 0.080), "Mat_Char_Villager", skin, bevel=0.018)
        forearm_obj = forearm_pb.to_object(f"Forearm_{suffix}", parent=arm_obj, location=(0.0, 0.0, -0.18))

        if suffix == "L" and left_tool_style == "chisel":
            chisel_pb = PartBuilder(seed=seed + 92)
            _add_tool_chisel_geom(chisel_pb)
            chisel_pb.to_object("Prop_Chisel", parent=forearm_obj, location=(0.0, -0.02, -0.175), bake_ground_ao=False)

        if suffix == "R":
            # `Tool_Socket` Empty parented to `Forearm_R` at (0.0, -0.02, -0.175)
            tool_socket = bpy.data.objects.new("Tool_Socket", None)
            tool_socket.empty_display_size = 0.08
            tool_socket.parent = forearm_obj
            tool_socket.location = Vector((0.0, -0.02, -0.175))
            bpy.context.collection.objects.link(tool_socket)

            if effective_tool == "axe":
                tool_pb = PartBuilder(seed=seed + 99)
                _add_tool_axe_geom(tool_pb)
                tool_pb.to_object("Prop_FellingAxe", parent=tool_socket, location=(0.0, 0.0, 0.0), bake_ground_ao=False)
            elif effective_tool == "pickaxe":
                tool_pb = PartBuilder(seed=seed + 98)
                _add_tool_pickaxe_geom(tool_pb)
                tool_pb.to_object("Prop_Pickaxe", parent=tool_socket, location=(0.0, 0.0, 0.0), bake_ground_ao=False)
            elif effective_tool == "pitchfork":
                tool_pb = PartBuilder(seed=seed + 97)
                _add_tool_pitchfork_geom(tool_pb)
                tool_pb.to_object("Prop_Pitchfork", parent=tool_socket, location=(0.0, 0.0, 0.0), bake_ground_ao=False)
            elif effective_tool == "baker_peel":
                tool_pb = PartBuilder(seed=seed + 96)
                _add_tool_baker_peel_geom(tool_pb)
                tool_pb.to_object("Prop_BakerPeel", parent=tool_socket, location=(0.0, 0.0, 0.0), bake_ground_ao=False)
            elif effective_tool == "crook":
                tool_pb = PartBuilder(seed=seed + 95)
                _add_tool_crook_geom(tool_pb)
                tool_pb.to_object("Prop_Crook", parent=tool_socket, location=(0.0, 0.0, 0.0), bake_ground_ao=False)
            elif effective_tool == "handsaw":
                tool_pb = PartBuilder(seed=seed + 94)
                _add_tool_handsaw_geom(tool_pb)
                tool_pb.to_object("Prop_Handsaw", parent=tool_socket, location=(0.0, 0.0, 0.0), bake_ground_ao=False)
            elif effective_tool == "mallet":
                tool_pb = PartBuilder(seed=seed + 93)
                _add_tool_mallet_geom(tool_pb)
                tool_pb.to_object("Prop_Mallet", parent=tool_socket, location=(0.0, 0.0, 0.0), bake_ground_ao=False)

    # 4. Articulated Legs (`Leg_L`/`Shin_L` on +X, `Leg_R`/`Shin_R` on -X) -> soles on exact z = 0.000!
    for suffix, lx in (("L", 0.095), ("R", -0.095)):
        leg_seed = seed + (40 if lx > 0 else 50)
        leg_pb = PartBuilder(seed=leg_seed)
        # Smooth hip socket ball tucked inside tunic skirt
        leg_pb.add_smooth_ellipsoid(
            (0.0, 0.0, 0.0),
            (0.074, 0.074, 0.066),
            "Mat_Char_Villager",
            trouser_hex,
            u_segs=8,
            v_segs=5,
            wobble=0.0,
            jitter=0.0,
        )
        # Upper trouser thigh from z=0 down to knee z=-0.28
        leg_pb.add_frustum((0.0, 0.0, -0.14), 0.062, 0.074, 0.28, 8, "Mat_Char_Villager", trouser_hex, bevel=0.008)
        # Smooth rounded knee cap ball at z=-0.28 (overlaps Shin origin across 0..+1.6 rad bends!)
        leg_pb.add_smooth_ellipsoid(
            (0.0, -0.004, -knee_drop),
            (0.062, 0.064, 0.058),
            "Mat_Char_Villager",
            trouser_hex,
            u_segs=8,
            v_segs=5,
            wobble=0.0,
            jitter=0.0,
        )
        leg_obj = leg_pb.to_object(f"Leg_{suffix}", parent=hips_empty, location=(lx, 0.0, 0.0))

        # `Shin_L` / `Shin_R` parented to `Leg_*` at knee (0.0, 0.0, -0.28)
        shin_pb = PartBuilder(seed=leg_seed + 5)
        shin_pb.add_smooth_ellipsoid(
            (0.0, 0.0, 0.0),
            (0.058, 0.060, 0.055),
            "Mat_Char_Villager",
            trouser_hex,
            u_segs=8,
            v_segs=5,
            wobble=0.0,
            jitter=0.0,
        )
        # Lower trouser calf (0.0 .. -0.115)
        shin_pb.add_frustum((0.0, 0.0, -0.058), 0.056, 0.060, 0.125, 8, "Mat_Char_Villager", trouser_hex, bevel=0.008)
        # Cuffed leather boot (-0.115 .. -0.280 -> world z=0.000!) pointing -Y
        shin_pb.add_box((0.0, 0.0, -0.118), (0.132, 0.138, 0.044), "Mat_Char_Villager", boot_hex, bevel=0.010)
        shin_pb.add_box((0.0, 0.0, -0.175), (0.122, 0.128, 0.112), "Mat_Char_Villager", boot_hex, bevel=0.012)
        shin_pb.add_box((0.0, -0.028, -0.245), (0.122, 0.185, 0.070), "Mat_Char_Villager", boot_hex, bevel=0.012)
        # Clamp boot bottom vertices to exact -0.280 so world Z min == 0.0000
        for v in shin_pb.bm.verts:
            if v.co.z < -shin_len:
                v.co.z = -shin_len
        shin_pb.to_object(f"Shin_{suffix}", parent=leg_obj, location=(0.0, 0.0, -knee_drop))

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, stem, "villager")


def build_villager_mayor(out_dir: str) -> AssetExportRecord:
    return _build_villager(
        out_dir=out_dir,
        stem="villager_mayor",
        seed=501,
        tunic_hex="#2C60BA",
        vest_hex="#234E9E",
        sleeve_hex="#366FD1",
        trouser_hex="#263B59",
        boot_hex="#2E221C",
        hat_style="chaperon",
        hat_hex="#223D6E",
        hair_hex="#8E867E",
        has_beard=True,
        gold_chain=True,
    )


def build_villager_idle(out_dir: str) -> AssetExportRecord:
    return _build_villager(
        out_dir=out_dir,
        stem="villager_idle",
        seed=502,
        tunic_hex="#3C948E",
        vest_hex="#2F7A75",
        sleeve_hex="#F0E6D0",
        trouser_hex="#6E523A",
        boot_hex="#473324",
        hat_style="peasant_cap",
        hat_hex="#B57A48",
        hair_hex="#6E4423",
        has_beard=False,
    )


def build_villager_lumberjack(out_dir: str) -> AssetExportRecord:
    return _build_villager(
        out_dir=out_dir,
        stem="villager_lumberjack",
        seed=503,
        tunic_hex="#CC3A34",
        vest_hex="#B52E28",
        sleeve_hex="#DE4D43",
        trouser_hex="#59412E",
        boot_hex="#3B291E",
        hat_style="knit_cap",
        hat_hex="#348244",
        hair_hex="#5C3A24",
        has_beard=True,
        leather_harness=True,
        felling_axe=True,
    )


def build_villager_farmer(out_dir: str) -> AssetExportRecord:
    return _build_villager(
        out_dir=out_dir,
        stem="villager_farmer",
        seed=504,
        tunic_hex="#F0E7D2",
        vest_hex="#DE9A2E",
        sleeve_hex="#F0E7D2",
        trouser_hex="#6E5338",
        boot_hex="#4A3525",
        hat_style="straw_hat",
        hat_hex="#F2CB57",
        hair_hex="#7D5430",
        has_beard=False,
        apron_hex="#E8BD4B",
        tool_style="pitchfork",
    )


def build_villager_miner(out_dir: str) -> AssetExportRecord:
    return _build_villager(
        out_dir=out_dir,
        stem="villager_miner",
        seed=505,
        tunic_hex="#57738E",
        vest_hex="#3F5A73",
        sleeve_hex="#6B88A3",
        trouser_hex="#334354",
        boot_hex="#282320",
        hat_style="miner_cap",
        hat_hex="#BCC6CE",
        hair_hex="#473427",
        has_beard=True,
        leather_harness=True,
        tool_style="pickaxe",
    )


def build_villager_hauler(out_dir: str) -> AssetExportRecord:
    return _build_villager(
        out_dir=out_dir,
        stem="villager_hauler",
        seed=506,
        tunic_hex="#34914B",
        vest_hex="#27733C",
        sleeve_hex="#47A85C",
        trouser_hex="#614934",
        boot_hex="#3B2A1E",
        hat_style="porter_cap",
        hat_hex="#A36B3F",
        hair_hex="#5C3A24",
        has_beard=False,
        shoulder_yoke=True,
    )


def build_villager_baker(out_dir: str) -> AssetExportRecord:
    return _build_villager(
        out_dir=out_dir,
        stem="villager_baker",
        seed=507,
        tunic_hex="#C95D3A",
        vest_hex="#B54D2E",
        sleeve_hex="#F2EAD8",
        trouser_hex="#5E4634",
        boot_hex="#3B2A1E",
        hat_style="baker_toque",
        hat_hex="#F4F0E6",
        hair_hex="#6E4423",
        has_beard=False,
        apron_hex="#F2EAD8",
        tool_style="baker_peel",
    )


def build_villager_shepherd(out_dir: str) -> AssetExportRecord:
    """Shepherd in ochre-terracotta tunic, cream sheepskin fleece vest, sage beret & wooden crook."""
    return _build_villager(
        out_dir=out_dir,
        stem="villager_shepherd",
        seed=508,
        tunic_hex="#CF7D3E",
        vest_hex="#EFE6D3",
        sleeve_hex="#CF7D3E",
        trouser_hex="#5E4A36",
        boot_hex="#473324",
        hat_style="shepherd_beret",
        hat_hex="#5A965E",
        hair_hex="#6E4B2C",
        has_beard=False,
        fleece_vest=True,
        tool_style="crook",
    )


def build_villager_sawyer(out_dir: str) -> AssetExportRecord:
    """Sawyer with rolled cream linen sleeves, chestnut woodworker apron, pine-green cap & handsaw."""
    return _build_villager(
        out_dir=out_dir,
        stem="villager_sawyer",
        seed=509,
        tunic_hex="#EFE5CF",
        vest_hex="#4C7D52",
        sleeve_hex="#EFE5CF",
        trouser_hex="#544132",
        boot_hex="#36261C",
        hat_style="craftsman_cap",
        hat_hex="#2F6E47",
        hair_hex="#7A4C2A",
        has_beard=False,
        apron_hex="#8A4B2B",
        apron_strap_hex="#5E321C",
        rolled_sleeves=True,
        tool_style="handsaw",
    )


def build_villager_stonemason(out_dir: str) -> AssetExportRecord:
    """Stonemason in slate-blue tunic, limestone-dusted leather apron, leather cap, mallet & left chisel."""
    return _build_villager(
        out_dir=out_dir,
        stem="villager_stonemason",
        seed=510,
        tunic_hex="#5B7894",
        vest_hex="#4A647D",
        sleeve_hex="#6B87A3",
        trouser_hex="#475461",
        boot_hex="#382B22",
        hat_style="mason_cap",
        hat_hex="#7D5435",
        hair_hex="#5A4636",
        has_beard=True,
        apron_hex="#CFCBC0",
        apron_strap_hex="#6E492F",
        tool_style="mallet",
        left_tool_style="chisel",
    )


def build_tool_axe(out_dir: str) -> AssetExportRecord:
    """Standalone swappable felling axe (`tool_axe.glb`), grip centered at `(0, 0, 0)` for `Tool_Socket`."""
    clear_scene()
    pb = PartBuilder(seed=531)
    _add_tool_axe_geom(pb)
    pb.to_object("Tool_Axe", bake_ground_ao=False)
    return export_glb_and_record(out_dir, "tool_axe", "tool")


def build_tool_pickaxe(out_dir: str) -> AssetExportRecord:
    """Standalone swappable pickaxe (`tool_pickaxe.glb`), grip centered at `(0, 0, 0)` for `Tool_Socket`."""
    clear_scene()
    pb = PartBuilder(seed=532)
    _add_tool_pickaxe_geom(pb)
    pb.to_object("Tool_Pickaxe", bake_ground_ao=False)
    return export_glb_and_record(out_dir, "tool_pickaxe", "tool")


def build_tool_shovel(out_dir: str) -> AssetExportRecord:
    """Standalone swappable iron spade/shovel (`tool_shovel.glb`), grip centered at `(0, 0, 0)` for `Tool_Socket`."""
    clear_scene()
    pb = PartBuilder(seed=533)
    _add_tool_shovel_geom(pb)
    pb.to_object("Tool_Shovel", bake_ground_ao=False)
    return export_glb_and_record(out_dir, "tool_shovel", "tool")


def build_carry_wood(out_dir: str) -> AssetExportRecord:
    """Tied bundle of 3 warm pine logs carried in a Hauler's arms (`carry_wood.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=521)
    for ox, oz, col in ((-0.065, 0.06, "#966037"), (0.065, 0.06, "#AB7244"), (0.0, 0.165, "#BD824E")):
        pb.add_frustum((ox, 0.0, oz), 0.062, 0.058, 0.44, 7, "Mat_Prop_CarryWood", col, rot_deg=(0.0, 90.0, 0.0), bevel=0.008)
        for sgn in (-1.0, 1.0):
            pb.add_frustum((ox + sgn * 0.222, 0.0, oz), 0.048, 0.048, 0.012, 7, "Mat_Prop_CarryWood", "#EBD09B", rot_deg=(0.0, 90.0, 0.0))
    pb.add_box((0.0, 0.0, 0.11), (0.05, 0.16, 0.22), "Mat_Prop_Rope", "#E3CCA0", bevel=0.006)
    pb.to_object("Carry_Wood")
    return export_glb_and_record(out_dir, "carry_wood", "carry")


def build_carry_stone(out_dir: str) -> AssetExportRecord:
    """Timber mason's tray holding bright dressed pale limestone blocks (`carry_stone.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=522)
    pb.add_box((0.0, 0.0, 0.03), (0.36, 0.28, 0.06), "Mat_Prop_CarryStone", "#8A5A36", bevel=0.006)
    pb.add_box((-0.07, 0.0, 0.145), (0.17, 0.21, 0.17), "Mat_Prop_CarryStone", "#B8C3CA", bevel=0.014)
    pb.add_box((0.09, 0.02, 0.135), (0.14, 0.18, 0.15), "Mat_Prop_CarryStone", "#CBD4DA", bevel=0.014)
    pb.add_box((0.0, -0.02, 0.255), (0.16, 0.16, 0.11), "Mat_Prop_CarryStone", "#A3B0B8", bevel=0.012)
    pb.to_object("Carry_Stone")
    return export_glb_and_record(out_dir, "carry_stone", "carry")


def build_carry_wheat(out_dir: str) -> AssetExportRecord:
    """Plump tied cream flour sack & vibrant golden wheat sheaf (`carry_wheat.glb`)."""
    clear_scene()
    pb = PartBuilder(seed=523)
    pb.add_frustum((-0.05, 0.0, 0.14), 0.14, 0.10, 0.28, 8, "Mat_Prop_CarryWheat", "#F0E6D0", bevel=0.018)
    pb.add_frustum((-0.05, 0.0, 0.29), 0.06, 0.085, 0.05, 7, "Mat_Prop_Rope", "#A36B3F")
    pb.add_frustum((0.12, 0.0, 0.15), 0.085, 0.11, 0.30, 7, "Mat_Prop_CarryWheat", "#F5CC4C", rot_deg=(0.0, 14.0, 0.0), bevel=0.012)
    pb.add_frustum((0.12, 0.0, 0.15), 0.088, 0.088, 0.04, 7, "Mat_Prop_Rope", "#CC3D35", rot_deg=(0.0, 14.0, 0.0))
    pb.to_object("Carry_Wheat")
    return export_glb_and_record(out_dir, "carry_wheat", "carry")


def build_v01_extra_chars_and_carries(out_dir: str) -> list[AssetExportRecord]:
    return [
        build_villager_farmer(out_dir),
        build_villager_miner(out_dir),
        build_villager_hauler(out_dir),
        build_villager_baker(out_dir),
        build_villager_shepherd(out_dir),
        build_villager_sawyer(out_dir),
        build_villager_stonemason(out_dir),
        build_carry_wood(out_dir),
        build_carry_stone(out_dir),
        build_carry_wheat(out_dir),
        build_tool_axe(out_dir),
        build_tool_pickaxe(out_dir),
        build_tool_shovel(out_dir),
    ]


def build_all_props_wildlife_chars(out_dir: str) -> list[AssetExportRecord]:
    return [
        # 11 Flora & Environment Props
        build_rock_slab_a(out_dir),
        build_rock_slab_b(out_dir),
        build_bush_berry(out_dir),
        build_bush_fern(out_dir),
        build_stepping_stones(out_dir),
        build_lantern_post(out_dir),
        build_reed_clump(out_dir),
        build_lily_pad(out_dir),
        build_wildflower_clump(out_dir),
        build_survey_stake(out_dir),
        build_survey_cairn(out_dir),
        # 5 Peaceful Wildlife
        build_wildlife_duck_mallard(out_dir),
        build_wildlife_duck_hen(out_dir),
        build_wildlife_deer(out_dir),
        build_wildlife_rabbit(out_dir),
        build_wildlife_bird(out_dir),
        # 3 Restyled Villagers
        build_villager_mayor(out_dir),
        build_villager_idle(out_dir),
        build_villager_lumberjack(out_dir),
    ]
