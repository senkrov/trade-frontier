"""
Trade Frontier — Complete 3D Villager & Hand Tool Overhaul
(`tools/blender/v1_villagers_overhaul.py`)

Replaces boxy cube-headed villager clones with 19 warm, sculpted, distinct painterly
storybook characters and 6 crafted swappable hand tools uniting *Trade Nations*' vibrant
isometric readability with *Quack*'s cozy handcrafted charm.

Locked 13-Node Zero-Rest-Rotation Articulated Hierarchy (`z = 0.000` sole grounding, `-Y` forward):
  - `Hips` (Empty at `(0.0, 0.0, 0.56)`)
    - `Body` (parented to `Hips` at `(0.0, 0.0, 0.0)`)
      - `Head` (parented to `Body` at `(0.0, 0.0, 0.47)`)
      - `Carry_Socket` (Empty parented to `Body` at `(0.0, -0.28, 0.24)`)
      - `Arm_L` (parented to `Body` at `(+0.215, 0.0, 0.40)`)
        - `Forearm_L` (parented to `Arm_L` at `(0.0, 0.0, -0.18)`)
      - `Arm_R` (parented to `Body` at `(-0.215, 0.0, 0.40)`)
        - `Forearm_R` (parented to `Arm_R` at `(0.0, 0.0, -0.18)`)
          - `Tool_Socket` (Empty parented to `Forearm_R` at `(0.0, -0.02, -0.175)`)
    - `Leg_L` (parented to `Hips` at `(+0.095, 0.0, 0.0)`)
      - `Shin_L` (parented to `Leg_L` at `(0.0, 0.0, -0.28)` -> sole flush on `z = 0.000`)
    - `Leg_R` (parented to `Hips` at `(-0.095, 0.0, 0.0)`)
      - `Shin_R` (parented to `Leg_R` at `(0.0, 0.0, -0.28)` -> sole flush on `z = 0.000`)
"""

from __future__ import annotations

import math
import os
import sys
from dataclasses import dataclass
from typing import Callable, Sequence

import bmesh
import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from kit import (  # noqa: E402
    AssetExportRecord,
    PartBuilder,
    clear_scene,
    export_glb_and_record,
    make_transform,
)

# ---------------------------------------------------------------------------
# 1. Storybook Skin, Hair, Metal & Craft Palettes ([#121617, #F5F5F5])
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SkinPalette:
    base: str
    shade: str
    blush: str
    lip: str


SKIN_TONES: dict[str, SkinPalette] = {
    "rosy_fair": SkinPalette("#ECC3A8", "#D1A285", "#E49683", "#C47566"),
    "warm_peach": SkinPalette("#E4B596", "#C99678", "#DC8E79", "#BD6E5E"),
    "sunlit_tan": SkinPalette("#D8A37E", "#BC8662", "#D0826B", "#B26654"),
    "golden_olive": SkinPalette("#CCA07A", "#B0825D", "#C5806A", "#A86252"),
    "rich_sienna": SkinPalette("#B37C57", "#94613F", "#AE6651", "#915040"),
    "deep_umber": SkinPalette("#8C5B3C", "#6E442A", "#8E4D3D", "#733D31"),
}

HAIR_TONES: dict[str, tuple[str, str]] = {
    "chestnut": ("#6B4025", "#875332"),
    "espresso": ("#302119", "#473226"),
    "auburn": ("#964528", "#B55A37"),
    "honey_blonde": ("#C7984A", "#DFB364"),
    "sandy_brown": ("#855C37", "#A17349"),
    "walnut": ("#4F3321", "#69462F"),
    "silver_pewter": ("#8F8981", "#C8C2B8"),
    "salt_pepper": ("#5E5852", "#ABA59C"),
    "elder_silver": ("#BDB7AE", "#DFDAD0"),
}

EYE_DARK = "#221814"
EYE_SCLERA = "#F2E8D8"
GOLD_BRIGHT = "#E5BE58"
GOLD_DEEP = "#C6983E"
IRON_DARK = "#45525A"
IRON_MID = "#697982"
STEEL_BRIGHT = "#B4C2C9"
HICKORY_LIGHT = "#A87449"
HICKORY_MID = "#8F5E38"
HICKORY_DARK = "#6E4628"
LEATHER_DARK = "#3B281D"
LEATHER_MID = "#5E3E29"
LEATHER_TAN = "#875938"
SOLE_DARK = "#211813"

SMOOTH_CHAR_DEG = 62.0
SMOOTH_TOOL_DEG = 52.0


# ---------------------------------------------------------------------------
# 2. Organic Sculpting & Manifold Profile-Loft Primitives
# ---------------------------------------------------------------------------


def _add_sculpted_loft(
    pb: PartBuilder,
    rings: Sequence[tuple[float, float, float, float, float, float]],
    sides: int,
    mat_name: str,
    ring_colors: Sequence[str] | str,
    *,
    pleat_amp: float = 0.0,
    pleat_freq: int = 6,
    cap_bottom: bool = True,
    cap_top: bool = True,
    xform: Matrix | None = None,
    jitter: float = 0.006,
) -> list[bmesh.types.BMFace]:
    """
    Watertight manifold multi-ring organic loft.
    Each ring is `(cx, cy, cz, rx, ry_front, ry_back)` where `-Y` is front and `+Y` is back.
    Uses center-vertex triangle fans on caps for clean smooth shading and zero n-gon slivers.
    """
    if len(rings) < 2:
        return []
    midx = pb._mat_idx(mat_name)
    bm_rings: list[list[bmesh.types.BMVert]] = []

    for cx, cy, cz, rx, ry_f, ry_b in rings:
        r_verts: list[bmesh.types.BMVert] = []
        for s in range(sides):
            ang = (2.0 * math.pi * s) / sides
            ca = math.cos(ang)
            sa = math.sin(ang)
            t_fb = 0.5 * (sa + 1.0)
            ry = ry_f * (1.0 - t_fb) + ry_b * t_fb
            pleat = 1.0 + pleat_amp * math.cos(pleat_freq * ang) if pleat_amp != 0.0 else 1.0
            pt = Vector((cx + ca * rx * pleat, cy + sa * ry * pleat, cz))
            if xform is not None:
                pt = xform @ pt
            r_verts.append(pb.bm.verts.new(pt))
        bm_rings.append(r_verts)

    created: list[bmesh.types.BMFace] = []
    n_seg = len(rings) - 1
    for seg in range(n_seg):
        col_hex = (
            ring_colors
            if isinstance(ring_colors, str)
            else ring_colors[min(seg, len(ring_colors) - 1)]
        )
        cid = pb._color_id(col_hex, jitter=jitter)
        r0 = bm_rings[seg]
        r1 = bm_rings[seg + 1]
        for s in range(sides):
            ns = (s + 1) % sides
            try:
                f = pb.bm.faces.new((r0[s], r0[ns], r1[ns], r1[s]))
                f.material_index = midx
                f[pb.color_layer] = cid
                created.append(f)
            except ValueError:
                continue

    if cap_bottom:
        c0 = rings[0]
        p_bot = Vector((c0[0], c0[1], c0[2]))
        if xform is not None:
            p_bot = xform @ p_bot
        v_bot = pb.bm.verts.new(p_bot)
        col_b = ring_colors if isinstance(ring_colors, str) else ring_colors[0]
        cid_b = pb._color_id(col_b, jitter=jitter)
        for s in range(sides):
            ns = (s + 1) % sides
            try:
                f = pb.bm.faces.new((v_bot, bm_rings[0][ns], bm_rings[0][s]))
                f.material_index = midx
                f[pb.color_layer] = cid_b
                created.append(f)
            except ValueError:
                continue

    if cap_top:
        ct = rings[-1]
        p_top = Vector((ct[0], ct[1], ct[2]))
        if xform is not None:
            p_top = xform @ p_top
        v_top = pb.bm.verts.new(p_top)
        col_t = ring_colors if isinstance(ring_colors, str) else ring_colors[-1]
        cid_t = pb._color_id(col_t, jitter=jitter)
        for s in range(sides):
            ns = (s + 1) % sides
            try:
                f = pb.bm.faces.new((v_top, bm_rings[-1][s], bm_rings[-1][ns]))
                f.material_index = midx
                f[pb.color_layer] = cid_t
                created.append(f)
            except ValueError:
                continue

    if created:
        bmesh.ops.recalc_face_normals(pb.bm, faces=created)
        for f in created:
            f.normal_update()
    return created


def _add_curved_cloth_panel(
    pb: PartBuilder,
    rows: Sequence[tuple[float, float, float, float, float]],
    arc_segs: int,
    thick: float,
    mat_name: str,
    hex_color: str,
    *,
    cy: float = 0.0,
    jitter: float = 0.005,
) -> list[bmesh.types.BMFace]:
    """
    Watertight curved cloth panel hugging an elliptical torso arc (centered around `-90 deg` front `-Y`).
    Each row is `(z, rx, ry, ang_start_deg, ang_end_deg)`. Eliminates flat box-slab aprons & bibs!
    """
    n_rows = len(rows)
    if n_rows < 2:
        return []
    n_cols = arc_segs + 1
    verts: list[tuple[float, float, float]] = []
    # Outer layer followed by inner layer
    for layer_off in (thick, -0.005):
        for z, rx, ry, a0_d, a1_d in rows:
            for ic in range(n_cols):
                u = ic / arc_segs
                ang = math.radians(a0_d + (a1_d - a0_d) * u)
                verts.append(
                    (
                        math.cos(ang) * (rx + layer_off),
                        cy + math.sin(ang) * (ry + layer_off),
                        z,
                    )
                )
    off = n_rows * n_cols
    faces: list[tuple[int, ...]] = []
    for ir in range(n_rows - 1):
        for ic in range(arc_segs):
            a = ir * n_cols + ic
            b = a + 1
            c = a + n_cols + 1
            d = a + n_cols
            faces.append((a, b, c, d))
            faces.append((off + a, off + d, off + c, off + b))
    # Bottom & top edges
    for ic in range(arc_segs):
        a, b = ic, ic + 1
        faces.append((a, off + a, off + b, b))
        t0 = (n_rows - 1) * n_cols + ic
        t1 = t0 + 1
        faces.append((t0, t1, off + t1, off + t0))
    # Left & right side hems
    for ir in range(n_rows - 1):
        l0 = ir * n_cols
        l1 = (ir + 1) * n_cols
        faces.append((l0, l1, off + l1, off + l0))
        r0 = ir * n_cols + arc_segs
        r1 = (ir + 1) * n_cols + arc_segs
        faces.append((r0, off + r0, off + r1, r1))

    return pb.add_solid(verts, faces, mat_name, hex_color, jitter=jitter, recalc_manifold=True)


def _add_braid_chain(
    pb: PartBuilder,
    points: Sequence[tuple[float, float, float]],
    radii: Sequence[float],
    hair_main: str,
    hair_hi: str,
    tie_hex: str | None = "#C94A38",
) -> None:
    """Sculpted woven hair braid along 3D path `points` with optional ribbon tie at tip."""
    for idx, pt in enumerate(points):
        r = radii[min(idx, len(radii) - 1)]
        col = hair_main if idx % 2 == 0 else hair_hi
        pb.add_smooth_ellipsoid(
            pt,
            (r * 1.08, r * 0.94, r * 0.88),
            "Mat_Char_Villager",
            col,
            u_segs=6,
            v_segs=3,
            rot_deg=(0.0, 18.0 if idx % 2 == 0 else -18.0, 0.0),
            wobble=0.03,
            jitter=0.006,
        )
    if tie_hex is not None and len(points) >= 2:
        tx, ty, tz = points[-1]
        tr = radii[-1]
        pb.add_frustum(
            (tx, ty, tz + tr * 0.35),
            tr * 0.78,
            tr * 0.72,
            tr * 0.85,
            6,
            "Mat_Char_Villager",
            tie_hex,
        )


def _add_sculpted_hand(
    pb: PartBuilder,
    side_sign: float,
    skin: SkinPalette,
) -> None:
    """
    Sculpted organic palm, thumb & curled fingers in `Forearm_*` space (`z = -0.124 .. -0.202`).
    `side_sign` is `+1.0` for `Forearm_L` (`+X`) and `-1.0` for `Forearm_R` (`-X`).
    Cradles `Tool_Socket` at `(0.0, -0.020, -0.175)` naturally without cube mittens!
    """
    # Continuous wrist -> cupped palm -> curled 4-finger grip arch
    _add_sculpted_loft(
        pb,
        [
            (0.0, -0.026, -0.200, 0.026, 0.018, 0.016),
            (0.0, -0.023, -0.184, 0.037, 0.028, 0.024),
            (0.0, -0.016, -0.166, 0.040, 0.033, 0.028),
            (0.0, -0.013, -0.146, 0.040, 0.033, 0.030),
            (0.0, -0.008, -0.124, 0.034, 0.030, 0.030),
        ],
        sides=7,
        mat_name="Mat_Char_Villager",
        ring_colors=[skin.shade, skin.base, skin.base, skin.shade],
        cap_top=False,
        jitter=0.004,
    )
    # Distinct opposing thumb curving inward (`-side_sign`) toward grip
    inward = -side_sign
    pb.add_segmented_limb(
        [
            (inward * 0.028, -0.016, -0.145),
            (inward * 0.038, -0.034, -0.162),
            (inward * 0.025, -0.044, -0.176),
        ],
        [0.015, 0.013, 0.010],
        sides=5,
        mat_name="Mat_Char_Villager",
        ring_colors=[skin.base, skin.blush],
        jitter=0.003,
    )


def _add_sculpted_boot(
    pb: PartBuilder,
    boot_hex: str,
    cuff_hex: str,
    *,
    shin_len: float = 0.28,
    laced: bool = False,
    buckle: bool = False,
) -> None:
    """
    Sculpted cuffed leather/suede boot in `Shin_*` space (`z = -0.095 .. -0.280`).
    Features turned cuff, fitted ankle, rounded toe box toward `-Y`, distinct heel & welt,
    and flat sole clamped flush on `z = -0.2800` (`world z = 0.0000`).
    """
    # Folded leather boot cuff
    _add_sculpted_loft(
        pb,
        [
            (0.0, -0.002, -0.136, 0.060, 0.062, 0.060),
            (0.0, -0.002, -0.114, 0.068, 0.071, 0.068),
            (0.0, 0.000, -0.094, 0.063, 0.065, 0.064),
        ],
        sides=8,
        mat_name="Mat_Char_Villager",
        ring_colors=cuff_hex,
        cap_bottom=False,
        jitter=0.006,
    )
    # Continuous ankle shaft -> rounded `-Y` toe box vamp -> dark stitched sole flush at `-0.280`
    _add_sculpted_loft(
        pb,
        [
            (0.0, -0.036, -0.280, 0.063, 0.114, 0.072),
            (0.0, -0.036, -0.256, 0.062, 0.113, 0.071),
            (0.0, -0.030, -0.232, 0.060, 0.105, 0.062),
            (0.0, -0.012, -0.195, 0.055, 0.072, 0.056),
            (0.0, -0.002, -0.130, 0.056, 0.058, 0.057),
        ],
        sides=8,
        mat_name="Mat_Char_Villager",
        ring_colors=[SOLE_DARK, boot_hex, boot_hex, boot_hex],
        cap_top=False,
        jitter=0.006,
    )
    if laced:
        for lz in (-0.155, -0.185):
            pb.add_box((0.0, -0.062, lz), (0.044, 0.014, 0.011), "Mat_Char_Villager", LEATHER_TAN)
    if buckle:
        pb.add_box((0.0, -0.066, -0.192), (0.052, 0.016, 0.024), "Mat_Char_Villager", GOLD_BRIGHT)

    # Guarantee exact flush ground contact at z = -shin_len (-0.2800)
    for v in pb.bm.verts:
        if v.co.z < -shin_len:
            v.co.z = -shin_len


# ---------------------------------------------------------------------------
# 3. Crafted Swappable & Signature Role Tools (Grip at `(0, 0, 0)`, `-Y` Forward)
# ---------------------------------------------------------------------------


def _add_tool_axe_geom(pb: PartBuilder) -> None:
    """Ergonomic S-curved hickory felling axe with collinear leather grip wrap & bearded honed steel blade."""
    pb.add_segmented_limb(
        [
            (0.0, 0.135, -0.052),
            (0.0, 0.055, -0.021),
            (0.0, -0.055, 0.020),
            (0.0, -0.22, 0.080),
            (0.0, -0.37, 0.138),
            (0.0, -0.455, 0.170),
        ],
        [0.025, 0.020, 0.020, 0.019, 0.022, 0.021],
        sides=8,
        mat_name="Mat_Prop_Axe",
        ring_colors=[HICKORY_DARK, LEATHER_MID, HICKORY_MID, HICKORY_LIGHT, HICKORY_MID],
    )
    # Collinear stitched leather grip sleeve centered cleanly around (0, 0, 0)
    pb.add_segmented_limb(
        [(0.0, 0.048, -0.018), (0.0, -0.048, 0.018)],
        [0.0225, 0.0220],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=LEATHER_MID,
    )
    # Forged dark-iron eye socket & poll (horizontal Y-box tilts -20 deg around +X to match -Y/+Z shaft!)
    pb.add_box((0.0, -0.415, 0.155), (0.050, 0.098, 0.078), "Mat_Prop_Iron", IRON_DARK, rot_deg=(-20.0, 0.0, 0.0), bevel=0.006)
    # Flared bearded steel cheek + bright honed cutting arc
    cheek_v = [
        (-0.018, -0.375, 0.125), (0.018, -0.375, 0.125),
        (0.012, -0.465, 0.145), (-0.012, -0.465, 0.145),
        (-0.008, -0.355, 0.028), (0.008, -0.355, 0.028),
        (0.008, -0.495, 0.058), (-0.008, -0.495, 0.058),
    ]
    cheek_f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    pb.add_solid(cheek_v, cheek_f, "Mat_Prop_Iron", IRON_MID, recalc_manifold=True)
    edge_v = [
        (-0.008, -0.355, 0.028), (0.008, -0.355, 0.028),
        (0.008, -0.495, 0.058), (-0.008, -0.495, 0.058),
        (-0.002, -0.350, 0.004), (0.002, -0.350, 0.004),
        (0.002, -0.505, 0.036), (-0.002, -0.505, 0.036),
    ]
    pb.add_solid(edge_v, cheek_f, "Mat_Prop_Iron", STEEL_BRIGHT, recalc_manifold=True)


def _add_tool_pickaxe_geom(pb: PartBuilder) -> None:
    """Forged quarry pickaxe with contoured ash handle, collinear leather grip, brass-wedged iron eye & twin curved spikes."""
    pb.add_segmented_limb(
        [(0.0, 0.14, -0.055), (0.0, 0.0, 0.0), (0.0, -0.24, 0.092), (0.0, -0.45, 0.172)],
        [0.024, 0.020, 0.020, 0.023],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=[HICKORY_DARK, HICKORY_MID, HICKORY_LIGHT],
    )
    pb.add_segmented_limb(
        [(0.0, 0.046, -0.018), (0.0, -0.046, 0.018)],
        [0.0225, 0.0220],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=LEATHER_MID,
    )
    pb.add_box((0.0, -0.415, 0.158), (0.066, 0.088, 0.072), "Mat_Prop_Iron", IRON_DARK, rot_deg=(-21.0, 0.0, 0.0), bevel=0.006)
    pb.add_box((0.0, -0.455, 0.174), (0.034, 0.022, 0.034), "Mat_Prop_Gold", GOLD_BRIGHT, rot_deg=(-21.0, 0.0, 0.0))
    # Downward curved rock point
    pb.add_segmented_limb(
        [(0.0, -0.415, 0.148), (0.0, -0.405, 0.055), (0.0, -0.365, -0.035), (0.0, -0.325, -0.095)],
        [0.026, 0.021, 0.014, 0.006],
        sides=6,
        mat_name="Mat_Prop_Iron",
        ring_colors=[IRON_DARK, IRON_MID, STEEL_BRIGHT],
    )
    # Upward chisel/adze fluke
    pb.add_segmented_limb(
        [(0.0, -0.415, 0.168), (0.0, -0.435, 0.255), (0.0, -0.415, 0.340), (0.0, -0.385, 0.390)],
        [0.026, 0.021, 0.015, 0.008],
        sides=6,
        mat_name="Mat_Prop_Iron",
        ring_colors=[IRON_DARK, IRON_MID, STEEL_BRIGHT],
    )


def _add_tool_shovel_geom(pb: PartBuilder) -> None:
    """Crafted ash D-handle spade shovel with collinear riveted iron ferrule & dished pointed blade."""
    pb.add_segmented_limb(
        [(0.0, 0.17, -0.062), (0.0, 0.0, 0.0), (0.0, -0.22, 0.078), (0.0, -0.38, 0.134)],
        [0.019, 0.018, 0.018, 0.019],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=[HICKORY_MID, HICKORY_LIGHT, HICKORY_MID],
    )
    # Carved wooden D-handle at rear end
    for sx in (-0.046, 0.046):
        pb.add_beam_between((0.0, 0.165, -0.060), (sx, 0.225, -0.082), 0.020, 0.020, "Mat_Prop_Tool", HICKORY_DARK)
    pb.add_beam_between((-0.052, 0.230, -0.084), (0.052, 0.230, -0.084), 0.024, 0.024, "Mat_Prop_Tool", HICKORY_DARK)
    # Collinear riveted iron socket + foot-tread bar + dished pointed spade blade
    pb.add_segmented_limb(
        [(0.0, -0.37, 0.130), (0.0, -0.46, 0.162)],
        [0.021, 0.024],
        sides=8,
        mat_name="Mat_Prop_Iron",
        ring_colors=IRON_DARK,
    )
    pb.add_box((0.0, -0.458, 0.162), (0.176, 0.026, 0.026), "Mat_Prop_Iron", IRON_DARK, rot_deg=(-19.0, 0.0, 0.0))
    pb.add_box((0.0, -0.535, 0.188), (0.170, 0.155, 0.018), "Mat_Prop_Iron", IRON_MID, rot_deg=(-19.0, 0.0, 0.0))
    # Pointed steel spade tip
    tip_v = [
        (-0.082, -0.605, 0.205), (0.082, -0.605, 0.205), (0.0, -0.680, 0.232),
        (-0.082, -0.605, 0.220), (0.082, -0.605, 0.220), (0.0, -0.680, 0.244),
    ]
    tip_f = [(0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)]
    pb.add_solid(tip_v, tip_f, "Mat_Prop_Iron", STEEL_BRIGHT, recalc_manifold=True)


def _add_tool_hammer_geom(pb: PartBuilder) -> None:
    """
    Forged steel claw/framing hammer on contoured hickory handle (`tool_hammer.glb` & `Prop_Hammer`).
    Grip centered at `(0, 0, 0)`, reaching `y = -0.315` (`Three.js +Z >= 0.315 >= 0.25`)!
    """
    pb.add_segmented_limb(
        [
            (0.0, 0.125, -0.052),
            (0.0, 0.0, 0.0),
            (0.0, -0.15, 0.062),
            (0.0, -0.275, 0.114),
        ],
        [0.023, 0.018, 0.016, 0.019],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=[HICKORY_DARK, HICKORY_MID, HICKORY_LIGHT],
    )
    # Collinear stitched leather grip wrap at (0, 0, 0)
    pb.add_segmented_limb(
        [(0.0, 0.044, -0.018), (0.0, -0.044, 0.018)],
        [0.021, 0.0205],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=LEATHER_MID,
    )
    # Forged iron cheek block around eye (`y = -0.275, z = +0.114`, aligned with `-22 deg` horizontal tilt)
    pb.add_box((0.0, -0.275, 0.114), (0.044, 0.064, 0.054), "Mat_Prop_Iron", IRON_DARK, rot_deg=(-22.0, 0.0, 0.0), bevel=0.005)
    # Collinear octagonal steel neck + bell striking Poll face pointing down-forward
    pb.add_segmented_limb(
        [(0.0, -0.278, 0.098), (0.0, -0.298, 0.048), (0.0, -0.308, 0.024)],
        [0.019, 0.017, 0.026],
        sides=8,
        mat_name="Mat_Prop_Iron",
        ring_colors=[IRON_MID, STEEL_BRIGHT],
    )
    # Twin curved split nail-pulling claws sweeping up & back-curved (`y` reaches `-0.315`!)
    for cx in (-0.012, 0.012):
        pb.add_segmented_limb(
            [
                (cx, -0.270, 0.136),
                (cx, -0.288, 0.180),
                (cx, -0.314, 0.212),
            ],
            [0.011, 0.009, 0.005],
            sides=5,
            mat_name="Mat_Prop_Iron",
            ring_colors=[IRON_MID, STEEL_BRIGHT],
        )


def _add_tool_watering_can_geom(pb: PartBuilder) -> None:
    """Galvanized pewter & brass gardener's watering can w/ rear D-handle centered at `(0, 0, 0)`."""
    pb.add_segmented_limb(
        [
            (0.0, -0.055, 0.066),
            (0.0, 0.022, 0.048),
            (0.0, 0.026, 0.0),
            (0.0, 0.022, -0.048),
            (0.0, -0.055, -0.062),
        ],
        [0.013, 0.014, 0.015, 0.014, 0.013],
        sides=7,
        mat_name="Mat_Prop_Iron",
        ring_colors=IRON_MID,
    )
    cy_d, cz_d = -0.158, 0.020
    _add_sculpted_loft(
        pb,
        [
            (0.0, cy_d, cz_d - 0.105, 0.108, 0.108, 0.108),
            (0.0, cy_d, cz_d + 0.010, 0.104, 0.104, 0.104),
            (0.0, cy_d, cz_d + 0.105, 0.098, 0.098, 0.098),
        ],
        sides=12,
        mat_name="Mat_Prop_Iron",
        ring_colors=["#8F9FA9", "#9FB0BA"],
    )
    for bz, br in ((cz_d - 0.080, 0.109), (cz_d + 0.080, 0.102)):
        pb.add_frustum((0.0, cy_d, bz), br, br, 0.020, 12, "Mat_Prop_Gold", GOLD_BRIGHT)
    # Hooded top splash shield + arched bail handle with turned wood grip
    pb.add_frustum((0.0, cy_d - 0.020, cz_d + 0.110), 0.096, 0.072, 0.018, 12, "Mat_Prop_Iron", STEEL_BRIGHT)
    pb.add_segmented_limb(
        [
            (0.0, cy_d + 0.086, cz_d + 0.105),
            (0.0, cy_d + 0.045, cz_d + 0.175),
            (0.0, cy_d, cz_d + 0.192),
            (0.0, cy_d - 0.045, cz_d + 0.175),
            (0.0, cy_d - 0.086, cz_d + 0.105),
        ],
        [0.012, 0.013, 0.017, 0.013, 0.012],
        sides=7,
        mat_name="Mat_Prop_Iron",
        ring_colors=[IRON_MID, HICKORY_LIGHT, HICKORY_LIGHT, IRON_MID],
    )
    # Tapered spout + brace + domed brass sprinkler rose
    pb.add_segmented_limb(
        [(0.0, cy_d - 0.082, cz_d - 0.058), (0.0, -0.325, cz_d + 0.045), (0.0, -0.430, cz_d + 0.128)],
        [0.032, 0.023, 0.017],
        sides=8,
        mat_name="Mat_Prop_Iron",
        ring_colors=["#8897A1", "#A2B2BC"],
    )
    pb.add_beam_between((0.0, cy_d - 0.088, cz_d + 0.065), (0.0, -0.335, cz_d + 0.058), 0.014, 0.014, "Mat_Prop_Iron", IRON_MID)
    pb.add_frustum((0.0, -0.452, cz_d + 0.146), 0.019, 0.058, 0.046, 10, "Mat_Prop_Gold", GOLD_BRIGHT, rot_deg=(-54.0, 0.0, 0.0))
    pb.add_smooth_ellipsoid((0.0, -0.470, cz_d + 0.160), (0.054, 0.020, 0.054), "Mat_Prop_Gold", GOLD_DEEP, u_segs=10, v_segs=4, rot_deg=(36.0, 0.0, 0.0), wobble=0.0)


def _add_tool_fishing_rod_geom(pb: PartBuilder) -> None:
    """Turned cork-grip bamboo fishing rod w/ collinear brass butt cap, reel, arching pole, line & bobber."""
    pb.add_segmented_limb(
        [(0.0, 0.162, -0.063), (0.0, 0.138, -0.054), (0.0, 0.0, 0.0), (0.0, -0.105, 0.042)],
        [0.022, 0.021, 0.020, 0.018],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=[GOLD_BRIGHT, "#BA8B54", "#CCA068"],
    )
    # Brass fly reel + crank handle
    pb.add_frustum((0.0, -0.062, -0.026), 0.040, 0.040, 0.032, 10, "Mat_Prop_Gold", GOLD_BRIGHT, rot_deg=(0.0, 90.0, 0.0))
    pb.add_box((0.026, -0.062, -0.026), (0.018, 0.052, 0.014), "Mat_Prop_Iron", IRON_DARK)
    # 5-segment arching bamboo pole
    pb.add_segmented_limb(
        [
            (0.0, -0.105, 0.042),
            (0.0, -0.28, 0.125),
            (0.0, -0.46, 0.215),
            (0.0, -0.63, 0.305),
            (0.0, -0.78, 0.375),
        ],
        [0.017, 0.014, 0.011, 0.008, 0.006],
        sides=7,
        mat_name="Mat_Prop_Tool",
        ring_colors=["#9A693C", "#B07D4A", "#C49158", "#CFA066"],
    )
    pb.add_beam_between((0.0, -0.78, 0.375), (0.0, -0.78, 0.145), 0.006, 0.006, "Mat_Prop_Rope", "#EAE2D0")
    pb.add_smooth_ellipsoid((0.0, -0.78, 0.125), (0.026, 0.026, 0.024), "Mat_Prop_Paper", "#F4EAD4", u_segs=8, v_segs=4, wobble=0.0)
    pb.add_smooth_ellipsoid((0.0, -0.78, 0.105), (0.026, 0.026, 0.024), "Mat_Arch_Awning", "#CC3F33", u_segs=8, v_segs=4, wobble=0.0)


def _add_prop_mayor_scroll(pb: PartBuilder) -> None:
    """Cohesive collinear rolled cream charter parchment scroll tied with crimson silk ribbon & gold-stamped red wax seal."""
    # Main rolled parchment tube + wooden roller finials along a single clean axis
    pb.add_segmented_limb(
        [
            (-0.030, 0.095, -0.036),
            (-0.022, 0.072, -0.027),
            (0.0, 0.0, 0.0),
            (0.024, -0.078, 0.030),
            (0.048, -0.155, 0.060),
            (0.056, -0.180, 0.070),
        ],
        [0.015, 0.034, 0.032, 0.032, 0.034, 0.015],
        sides=8,
        mat_name="Mat_Prop_Paper",
        ring_colors=[HICKORY_DARK, "#F2E7CE", "#EADCC0", "#F2E7CE", HICKORY_DARK],
    )
    # Collinear crimson silk ribbon band around middle of scroll + ribbon tails & embossed wax seal
    pb.add_segmented_limb(
        [(0.006, -0.020, 0.008), (0.020, -0.064, 0.025)],
        [0.0355, 0.0355],
        sides=8,
        mat_name="Mat_Arch_Awning",
        ring_colors="#B83230",
    )
    pb.add_beam_between((0.013, -0.052, 0.005), (0.022, -0.075, -0.038), 0.016, 0.008, "Mat_Arch_Awning", "#B83230")
    pb.add_smooth_ellipsoid((0.016, -0.068, 0.002), (0.020, 0.020, 0.014), "Mat_Arch_Awning", "#A62626", u_segs=6, v_segs=3, wobble=0.0)
    pb.add_smooth_ellipsoid((0.018, -0.074, 0.002), (0.011, 0.011, 0.008), "Mat_Prop_Gold", GOLD_BRIGHT, u_segs=6, v_segs=3, wobble=0.0)


def _add_prop_pitchfork(pb: PartBuilder) -> None:
    """Sculpted 3-tine homestead pitchfork with collinear forged iron ferrule & curved steel tines."""
    pb.add_segmented_limb(
        [(0.0, 0.16, -0.062), (0.0, 0.0, 0.0), (0.0, -0.41, 0.158), (0.0, -0.47, 0.182)],
        [0.019, 0.017, 0.018, 0.021],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=[HICKORY_DARK, HICKORY_LIGHT, IRON_DARK],
    )
    pb.add_segmented_limb(
        [(-0.072, -0.48, 0.186), (0.0, -0.47, 0.182), (0.072, -0.48, 0.186)],
        [0.014, 0.017, 0.014],
        sides=6,
        mat_name="Mat_Prop_Iron",
        ring_colors=IRON_DARK,
    )
    for tx in (-0.070, 0.0, 0.070):
        pb.add_segmented_limb(
            [(tx, -0.48, 0.186), (tx, -0.58, 0.228), (tx, -0.68, 0.278)],
            [0.011, 0.009, 0.005],
            sides=6,
            mat_name="Mat_Prop_Iron",
            ring_colors=[IRON_MID, STEEL_BRIGHT],
        )


def _add_prop_baker_peel(pb: PartBuilder) -> None:
    """Smooth maple oven peel paddle with beveled scoop lip."""
    pb.add_segmented_limb(
        [(0.0, 0.16, -0.054), (0.0, 0.0, 0.0), (0.0, -0.40, 0.132)],
        [0.018, 0.016, 0.017],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=[HICKORY_MID, HICKORY_LIGHT],
    )
    _add_sculpted_loft(
        pb,
        [
            (0.0, -0.41, 0.135, 0.045, 0.013, 0.013),
            (0.0, -0.48, 0.158, 0.102, 0.013, 0.013),
            (0.0, -0.60, 0.196, 0.098, 0.011, 0.011),
            (0.0, -0.65, 0.212, 0.068, 0.006, 0.006),
        ],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors="#D9B47C",
    )


def _add_prop_crook(pb: PartBuilder) -> None:
    """Spiral-carved wooden shepherd's crook with collinear cream wool hand wrap (stays well clear of z=0 & top)."""
    pb.add_segmented_limb(
        [
            (0.0, 0.15, -0.29),
            (0.0, 0.03, -0.055),
            (0.0, -0.03, 0.055),
            (0.0, -0.17, 0.33),
            (0.0, -0.25, 0.50),
            (0.0, -0.31, 0.60),
            (0.0, -0.40, 0.65),
            (0.0, -0.48, 0.61),
            (0.0, -0.49, 0.52),
            (0.0, -0.41, 0.48),
            (0.0, -0.36, 0.52),
        ],
        [0.019, 0.024, 0.024, 0.021, 0.020, 0.019, 0.018, 0.016, 0.014, 0.012, 0.009],
        sides=6,
        mat_name="Mat_Prop_Tool",
        ring_colors=[HICKORY_DARK, "#F2E9D5", HICKORY_MID, HICKORY_LIGHT, HICKORY_MID, HICKORY_DARK],
    )


def _add_prop_handsaw(pb: PartBuilder) -> None:
    """Millwright's oak D-handle handsaw with brass rivets & gleaming serrated steel blade."""
    pb.add_box((0.0, 0.016, 0.0), (0.026, 0.034, 0.116), "Mat_Prop_Tool", HICKORY_MID)
    pb.add_box((0.0, -0.038, 0.054), (0.026, 0.110, 0.024), "Mat_Prop_Tool", HICKORY_MID)
    pb.add_box((0.0, -0.038, -0.054), (0.026, 0.110, 0.024), "Mat_Prop_Tool", HICKORY_MID)
    pb.add_box((0.0, -0.092, 0.004), (0.032, 0.054, 0.128), "Mat_Prop_Tool", HICKORY_DARK)
    for rz in (-0.022, 0.032):
        pb.add_box((0.0, -0.092, rz), (0.038, 0.015, 0.015), "Mat_Prop_Gold", GOLD_BRIGHT)
    ht = 0.005
    bv = [
        (-ht, -0.10, -0.046), (ht, -0.10, -0.046), (ht, -0.54, 0.024), (-ht, -0.54, 0.024),
        (-ht, -0.10, 0.066), (ht, -0.10, 0.066), (ht, -0.54, 0.086), (-ht, -0.54, 0.086),
    ]
    bf = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    pb.add_solid(bv, bf, "Mat_Prop_Iron", STEEL_BRIGHT, recalc_manifold=True)
    pb.add_beam_between((0.0, -0.10, 0.066), (0.0, -0.54, 0.086), 0.016, 0.015, "Mat_Prop_Iron", IRON_DARK)


def _add_prop_mallet(pb: PartBuilder) -> None:
    """Turned beechwood stonemason's barrel mallet with twin forged iron hoops."""
    pb.add_segmented_limb(
        [(0.0, 0.10, -0.036), (0.0, 0.0, 0.0), (0.0, -0.28, 0.100)],
        [0.020, 0.018, 0.019],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=[HICKORY_DARK, HICKORY_MID],
    )
    pb.add_frustum((0.0, -0.29, 0.104), 0.064, 0.064, 0.168, 10, "Mat_Prop_Tool", "#C48E5A", rot_deg=(-19.0, 0.0, 0.0))
    for dy, dz in ((0.022, 0.062), (-0.022, -0.062)):
        pb.add_frustum((0.0, -0.29 + dy, 0.104 + dz), 0.067, 0.067, 0.020, 10, "Mat_Prop_Iron", IRON_DARK, rot_deg=(-19.0, 0.0, 0.0))


def _add_prop_chisel(pb: PartBuilder) -> None:
    """Forged mason's carving chisel for `Forearm_L` with brass collar & bright flat edge."""
    pb.add_segmented_limb(
        [(0.0, 0.10, 0.036), (0.0, 0.0, 0.0), (0.0, -0.135, -0.048)],
        [0.016, 0.014, 0.013],
        sides=8,
        mat_name="Mat_Prop_Iron",
        ring_colors=[IRON_MID, IRON_DARK],
    )
    pb.add_frustum((0.0, -0.01, -0.004), 0.018, 0.018, 0.026, 8, "Mat_Prop_Gold", GOLD_BRIGHT, rot_deg=(70.0, 0.0, 0.0))
    pb.add_beam_between((0.0, -0.130, -0.046), (0.0, -0.195, -0.070), 0.034, 0.010, "Mat_Prop_Iron", STEEL_BRIGHT)


def _add_prop_grain_scoop(pb: PartBuilder) -> None:
    """Carved wooden miller's grain scoop brimming with soft cream flour."""
    pb.add_segmented_limb(
        [(0.0, 0.09, -0.028), (0.0, 0.0, 0.0), (0.0, -0.13, 0.040)],
        [0.018, 0.017, 0.019],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=HICKORY_MID,
    )
    pb.add_frustum((0.0, -0.23, 0.072), 0.058, 0.068, 0.17, 10, "Mat_Prop_Tool", "#CFA56C", rot_deg=(72.0, 0.0, 0.0))
    pb.add_smooth_ellipsoid((0.0, -0.235, 0.092), (0.048, 0.068, 0.032), "Mat_Prop_Paper", "#F4EFE2", u_segs=8, v_segs=4, wobble=0.04)


def _add_prop_cook_fork(pb: PartBuilder) -> None:
    """Forged 2-prong smokehouse pitmaster meat fork with collinear brass bolster."""
    pb.add_segmented_limb(
        [(0.0, 0.12, -0.042), (0.0, 0.0, 0.0), (0.0, -0.18, 0.063), (0.0, -0.215, 0.076)],
        [0.019, 0.017, 0.017, 0.018],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=[HICKORY_DARK, HICKORY_MID, GOLD_BRIGHT],
    )
    pb.add_beam_between((0.0, -0.21, 0.074), (0.0, -0.35, 0.125), 0.016, 0.016, "Mat_Prop_Iron", IRON_DARK)
    pb.add_segmented_limb(
        [(-0.038, -0.36, 0.128), (0.0, -0.35, 0.125), (0.038, -0.36, 0.128)],
        [0.011, 0.013, 0.011],
        sides=6,
        mat_name="Mat_Prop_Iron",
        ring_colors=IRON_DARK,
    )
    for tx in (-0.036, 0.036):
        pb.add_segmented_limb(
            [(tx, -0.36, 0.128), (tx, -0.50, 0.184)],
            [0.010, 0.005],
            sides=6,
            mat_name="Mat_Prop_Iron",
            ring_colors=[IRON_MID, STEEL_BRIGHT],
        )


def _add_prop_churn_paddle(pb: PartBuilder) -> None:
    """Turned ash butter-churn dasher paddle with cross-slotted creamery blade."""
    pb.add_segmented_limb(
        [(0.0, 0.14, -0.050), (0.0, 0.0, 0.0), (0.0, -0.38, 0.136)],
        [0.017, 0.016, 0.016],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=[HICKORY_MID, "#C4935E"],
    )
    pb.add_box((0.0, -0.44, 0.158), (0.124, 0.145, 0.022), "Mat_Prop_Tool", "#E2BE86", rot_deg=(-19.0, 0.0, 0.0))
    for ox in (-0.034, 0.034):
        pb.add_box((ox, -0.44, 0.158), (0.022, 0.090, 0.026), "Mat_Prop_Tool", HICKORY_MID, rot_deg=(-19.0, 0.0, 0.0))


def _add_prop_weaver_shuttle(pb: PartBuilder) -> None:
    """Polished boat-shaped hardwood loom shuttle carrying a vibrant teal & gold yarn bobbin."""
    _add_sculpted_loft(
        pb,
        [
            (0.0, 0.035, -0.012, 0.008, 0.010, 0.010),
            (0.0, -0.045, 0.016, 0.034, 0.022, 0.022),
            (0.0, -0.140, 0.050, 0.038, 0.024, 0.024),
            (0.0, -0.235, 0.084, 0.034, 0.022, 0.022),
            (0.0, -0.315, 0.112, 0.008, 0.010, 0.010),
        ],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=HICKORY_MID,
    )
    # Recessed yarn bobbin wound with bright teal & gold thread
    pb.add_frustum((0.0, -0.140, 0.056), 0.024, 0.024, 0.115, 8, "Mat_Arch_Awning", "#2F858A", rot_deg=(70.0, 0.0, 0.0))
    pb.add_frustum((0.0, -0.140, 0.056), 0.026, 0.026, 0.032, 8, "Mat_Prop_Gold", GOLD_BRIGHT, rot_deg=(70.0, 0.0, 0.0))


def _add_prop_feed_scoop(pb: PartBuilder) -> None:
    """Stout oak livestock feed scoop filled with golden grain feed."""
    pb.add_segmented_limb(
        [(0.0, 0.11, -0.038), (0.0, 0.0, 0.0), (0.0, -0.22, 0.078)],
        [0.018, 0.017, 0.019],
        sides=8,
        mat_name="Mat_Prop_Tool",
        ring_colors=HICKORY_DARK,
    )
    pb.add_frustum((0.0, -0.31, 0.112), 0.060, 0.078, 0.155, 10, "Mat_Prop_Wood", "#BA834A", rot_deg=(70.0, 0.0, 0.0))
    pb.add_smooth_ellipsoid((0.0, -0.32, 0.130), (0.054, 0.064, 0.030), "Mat_Prop_Crop", "#ECC148", u_segs=8, v_segs=4, wobble=0.05)


TOOL_BUILDERS: dict[str, tuple[str, Callable[[PartBuilder], None]]] = {
    "mayor_scroll": ("Prop_MayorScroll", _add_prop_mayor_scroll),
    "pitchfork": ("Prop_Pitchfork", _add_prop_pitchfork),
    "felling_axe": ("Prop_FellingAxe", _add_tool_axe_geom),
    "pickaxe": ("Prop_Pickaxe", _add_tool_pickaxe_geom),
    "baker_peel": ("Prop_BakerPeel", _add_prop_baker_peel),
    "crook": ("Prop_Crook", _add_prop_crook),
    "handsaw": ("Prop_Handsaw", _add_prop_handsaw),
    "mallet": ("Prop_Mallet", _add_prop_mallet),
    "grain_scoop": ("Prop_GrainScoop", _add_prop_grain_scoop),
    "cook_fork": ("Prop_CookFork", _add_prop_cook_fork),
    "churn_paddle": ("Prop_ChurnPaddle", _add_prop_churn_paddle),
    "weaver_shuttle": ("Prop_WeaverShuttle", _add_prop_weaver_shuttle),
    "feed_scoop": ("Prop_FeedScoop", _add_prop_feed_scoop),
    "hammer": ("Prop_Hammer", _add_tool_hammer_geom),
}


# ---------------------------------------------------------------------------
# 4. Sculpted Storybook Head, Face, Hairstyles & 19 Bespoke Headwear Builders
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class VillagerSpec:
    stem: str
    seed: int
    skin_key: str
    hair_key: str
    face_shape: str  # "balanced", "sturdy", "soft", "lean", "elder"
    facial_hair: str  # "none", "full_beard", "boxed_beard", "imperial", "mustache_curl", "goatee", "braided_beard", "handlebar", "elder_beard", "sideburns"
    hair_style: str  # "short_back", "curls_back", "twin_braids", "nape_bun", "crown_braid_bun", "tousled_full", "braided_tail"
    hat_style: str
    hat_primary: str
    hat_secondary: str
    hat_accent: str
    torso_build: str  # "standard", "broad", "feminine", "lean", "stout"
    tunic_hex: str
    vest_hex: str | None
    collar_hex: str
    sleeve_hex: str
    rolled_sleeves: bool
    puffed_sleeves: bool
    wrist_cuff_hex: str | None
    trouser_hex: str
    boot_hex: str
    boot_cuff_hex: str
    laced_boots: bool = False
    buckled_boots: bool = False
    coat_tails: bool = False
    ankle_skirt_hex: str | None = None
    ankle_skirt_trim: str | None = None
    neckerchief_hex: str | None = None
    shawl_hex: str | None = None
    shawl_trim_hex: str | None = None
    apron_style: str = "none"  # "none", "bib", "wrap_towel", "split_carpenter", "heavy_hide", "dungarees", "half_weaver", "homestead"
    apron_hex: str | None = None
    apron_strap_hex: str | None = None
    outfit_feature: str = "none"  # "none", "mayor_chain", "satchel", "woodsman_harness", "quarry_pad", "porter_yoke", "fleece_vest", "crossbody_pouch", "weaver_sash", "rancher_belt", "elder_waistcoat", "messenger_bag", "carpenter_belt"
    tool_key: str | None = None
    left_chisel: bool = False


def _build_head_and_hat(pb: PartBuilder, spec: VillagerSpec) -> None:
    skin = SKIN_TONES[spec.skin_key]
    hair_main, hair_hi = HAIR_TONES[spec.hair_key]

    jw, cw, nose_s = {
        "balanced": (1.00, 1.00, 1.00),
        "sturdy": (1.10, 1.06, 1.12),
        "soft": (0.90, 0.97, 0.88),
        "lean": (0.92, 0.95, 0.94),
        "elder": (0.98, 1.03, 1.16),
    }[spec.face_shape]

    # 1. Capsule-rounded neck pivot + neck column (`z = -0.038 .. +0.068`) -> zero neck gap under ±45° yaw / ±26° pitch
    _add_sculpted_loft(
        pb,
        [
            (0.0, 0.004, -0.038, 0.034, 0.032, 0.034),
            (0.0, 0.004, -0.012, 0.062, 0.060, 0.062),
            (0.0, 0.003, 0.025, 0.061, 0.058, 0.060),
            (0.0, 0.002, 0.068, 0.056, 0.053, 0.056),
        ],
        sides=8,
        mat_name="Mat_Char_Villager",
        ring_colors=skin.shade,
        cap_top=False,
        jitter=0.003,
    )

    # 2. Organic sculpted cranium, cheekbones & tapered jaw (10-sided multi-ring loft)
    _add_sculpted_loft(
        pb,
        [
            (0.0, -0.016, 0.046, 0.056 * jw, 0.064, 0.054),
            (0.0, -0.010, 0.086, 0.102 * jw, 0.108, 0.096),
            (0.0, -0.005, 0.132, 0.121 * cw, 0.117, 0.114),
            (0.0, -0.002, 0.176, 0.118, 0.110, 0.118),
            (0.0, 0.001, 0.220, 0.116, 0.113, 0.118),
            (0.0, 0.005, 0.264, 0.092, 0.090, 0.096),
            (0.0, 0.006, 0.290, 0.042, 0.042, 0.046),
        ],
        sides=10,
        mat_name="Mat_Char_Villager",
        ring_colors=[skin.shade, skin.base, skin.base, skin.base, skin.base, skin.base],
        jitter=0.004,
    )

    # 3. Rosy storybook cheek contours, sculpted nose, expressive eyes, brows, mouth & ears
    for sx in (-1.0, 1.0):
        # Warm rosy cheek pillow
        pb.add_smooth_ellipsoid(
            (sx * 0.066 * cw, -0.095, 0.132),
            (0.035, 0.022, 0.026),
            "Mat_Char_Villager",
            skin.blush,
            u_segs=6,
            v_segs=3,
            wobble=0.0,
            jitter=0.003,
        )
        # Cupped ear
        pb.add_smooth_ellipsoid(
            (sx * 0.118 * cw, 0.002, 0.162),
            (0.019, 0.026, 0.035),
            "Mat_Char_Villager",
            skin.shade,
            u_segs=6,
            v_segs=4,
            rot_deg=(0.0, 0.0, sx * -12.0),
            wobble=0.0,
            jitter=0.003,
        )
        # Soft almond sclera cushion + appealing vertical-oval dark espresso iris (no blocky eyelid beam!)
        ex = sx * 0.046
        pb.add_smooth_ellipsoid(
            (ex, -0.098, 0.175),
            (0.020, 0.011, 0.017),
            "Mat_Char_Villager",
            EYE_SCLERA,
            u_segs=6,
            v_segs=4,
            wobble=0.0,
            jitter=0.0,
        )
        pb.add_smooth_ellipsoid(
            (sx * 0.044, -0.103, 0.175),
            (0.014, 0.010, 0.017),
            "Mat_Char_Villager",
            EYE_DARK,
            u_segs=6,
            v_segs=4,
            wobble=0.0,
            jitter=0.0,
        )
        # Expressive sculpted eyebrow
        brow_thick = 0.018 if spec.face_shape in ("sturdy", "elder") else (0.011 if spec.face_shape == "soft" else 0.014)
        brow_lift = 0.006 if spec.face_shape == "soft" else 0.002
        brow_col = hair_hi if spec.face_shape == "elder" else hair_main
        pb.add_segmented_limb(
            [
                (sx * 0.022, -0.111, 0.201),
                (sx * 0.048, -0.109, 0.205 + brow_lift),
                (sx * 0.074, -0.097, 0.198),
            ],
            [brow_thick * 0.55, brow_thick * 0.62, brow_thick * 0.45],
            sides=5,
            mat_name="Mat_Char_Villager",
            ring_colors=brow_col,
            jitter=0.003,
        )

    # Sculpted nose bridge + warm rosy nose tip
    pb.add_segmented_limb(
        [(0.0, -0.111, 0.176), (0.0, -0.128, 0.156), (0.0, -0.138 * nose_s, 0.143)],
        [0.014, 0.018 * nose_s, 0.021 * nose_s],
        sides=6,
        mat_name="Mat_Char_Villager",
        ring_colors=[skin.base, skin.blush],
        jitter=0.003,
    )

    # Friendly sculpted mouth smile line for clean-shaven / light-stubble characters
    if spec.facial_hair in ("none", "sideburns"):
        pb.add_segmented_limb(
            [(-0.024, -0.111, 0.104), (0.0, -0.117, 0.099), (0.024, -0.111, 0.104)],
            [0.006, 0.008, 0.006],
            sides=5,
            mat_name="Mat_Char_Villager",
            ring_colors=skin.lip,
            jitter=0.002,
        )

    # 4. Base Nape & Temple Hair Cap (hugs back/sides of cranium so ZERO hats ever float!)
    pb.add_smooth_ellipsoid(
        (0.0, 0.036, 0.195),
        (0.123, 0.104, 0.098),
        "Mat_Char_Villager",
        hair_main,
        u_segs=8,
        v_segs=4,
        wobble=0.03,
        jitter=0.006,
    )
    for sx in (-1.0, 1.0):
        pb.add_smooth_ellipsoid(
            (sx * 0.106, -0.020, 0.205),
            (0.026, 0.045, 0.044),
            "Mat_Char_Villager",
            hair_main,
            u_segs=6,
            v_segs=3,
            wobble=0.03,
        )

    # Specific sculpted hair silhouettes
    if spec.hair_style == "curls_back":
        for ang_d in (-46, -22, 0, 22, 46):
            rad = math.radians(ang_d)
            pb.add_smooth_ellipsoid(
                (math.sin(rad) * 0.108, math.cos(rad) * 0.098 + 0.02, 0.128),
                (0.036, 0.032, 0.034),
                "Mat_Char_Villager",
                hair_hi if abs(ang_d) == 22 else hair_main,
                u_segs=6,
                v_segs=3,
                wobble=0.04,
            )
    elif spec.hair_style == "twin_braids":
        for sx in (-1.0, 1.0):
            _add_braid_chain(
                pb,
                [
                    (sx * 0.112, 0.020, 0.135),
                    (sx * 0.124, -0.010, 0.092),
                    (sx * 0.128, -0.038, 0.048),
                    (sx * 0.124, -0.058, 0.008),
                ],
                [0.034, 0.030, 0.026, 0.022],
                hair_main,
                hair_hi,
                tie_hex=spec.hat_secondary,
            )
    elif spec.hair_style == "nape_bun":
        pb.add_smooth_ellipsoid(
            (0.0, 0.132, 0.145),
            (0.062, 0.054, 0.058),
            "Mat_Char_Villager",
            hair_main,
            u_segs=7,
            v_segs=4,
            wobble=0.03,
        )
        pb.add_frustum((0.0, 0.115, 0.145), 0.056, 0.056, 0.018, 8, "Mat_Char_Villager", spec.hat_accent, rot_deg=(90.0, 0.0, 0.0))
    elif spec.hair_style == "crown_braid_bun":
        # Full hatless female homesteader hairstyle: fuller swept auburn hair crown + tight woven crown braid + low braided bun!
        pb.add_smooth_ellipsoid(
            (0.0, 0.004, 0.270),
            (0.132, 0.132, 0.125),
            "Mat_Char_Villager",
            hair_main,
            u_segs=10,
            v_segs=5,
            wobble=0.03,
        )
        for sx in (-1.0, 1.0):
            pb.add_segmented_limb(
                [(0.0, -0.112, 0.278), (sx * 0.072, -0.102, 0.248), (sx * 0.116, -0.045, 0.192)],
                [0.028, 0.030, 0.024],
                sides=6,
                mat_name="Mat_Char_Villager",
                ring_colors=[hair_hi, hair_main],
            )
        # Tight, cohesive overlapping woven crown braid wreath + dainty meadow hair ribbon + plump low nape bun (peaks at z_local = 0.402 -> 1.432u)
        crown_pts = []
        for bi in range(9):
            ang = -0.80 * math.pi + (1.60 * math.pi * bi) / 8.0
            crown_pts.append((math.sin(ang) * 0.106, -math.cos(ang) * 0.042 + 0.008, 0.285 + 0.092 * math.cos(ang * 0.52)))
        _add_braid_chain(pb, crown_pts, [0.024] * 9, hair_main, hair_hi, tie_hex=None)
        pb.add_frustum((0.0, -0.002, 0.282), 0.128, 0.124, 0.020, 10, "Mat_Char_Villager", spec.hat_primary, rot_deg=(14.0, 0.0, 0.0))
        pb.add_smooth_ellipsoid((0.0, 0.138, 0.142), (0.068, 0.056, 0.062), "Mat_Char_Villager", hair_main, u_segs=7, v_segs=4, wobble=0.04)
        pb.add_smooth_ellipsoid((0.0, 0.146, 0.142), (0.046, 0.048, 0.044), "Mat_Char_Villager", hair_hi, u_segs=6, v_segs=3, wobble=0.04)
    elif spec.hair_style == "tousled_full":
        # Youthful hatless tousled layered hair locks peaking at z_local = 0.402 (world 1.432u)
        pb.add_smooth_ellipsoid(
            (0.0, 0.010, 0.258),
            (0.132, 0.130, 0.112),
            "Mat_Char_Villager",
            hair_main,
            u_segs=9,
            v_segs=5,
            wobble=0.05,
        )
        locks = (
            (-0.045, -0.092, 0.305, (-0.085, -0.125, 0.238), 0.034),
            (0.025, -0.098, 0.315, (0.055, -0.132, 0.245), 0.036),
            (0.082, -0.068, 0.290, (0.118, -0.085, 0.215), 0.030),
            (-0.022, -0.015, 0.352, (-0.055, -0.055, 0.392), 0.032),
            (0.035, 0.010, 0.356, (0.062, -0.020, 0.396), 0.030),
            (0.0, 0.055, 0.342, (0.015, 0.095, 0.378), 0.032),
        )
        for idx_l, (x0, y0, z0, p1, r0) in enumerate(locks):
            pb.add_segmented_limb(
                [(x0, y0, z0), p1],
                [r0, r0 * 0.48],
                sides=5,
                mat_name="Mat_Char_Villager",
                ring_colors=hair_hi if idx_l % 2 == 1 else hair_main,
            )
    elif spec.hair_style == "braided_tail":
        _add_braid_chain(
            pb,
            [(0.0, 0.122, 0.150), (0.0, 0.142, 0.100), (0.0, 0.148, 0.050)],
            [0.034, 0.029, 0.023],
            hair_main,
            hair_hi,
            tie_hex=GOLD_BRIGHT,
        )

    # 5. Distinct Sculpted Facial Hair
    if spec.facial_hair == "sideburns":
        for sx in (-1.0, 1.0):
            pb.add_smooth_ellipsoid((sx * 0.108 * jw, -0.036, 0.142), (0.022, 0.032, 0.046), "Mat_Char_Villager", hair_main, u_segs=6, v_segs=3, wobble=0.03)
    elif spec.facial_hair in ("mustache_curl", "handlebar"):
        span = 0.082 if spec.facial_hair == "handlebar" else 0.068
        lift = 0.012 if spec.facial_hair == "handlebar" else 0.018
        for sx in (-1.0, 1.0):
            pb.add_segmented_limb(
                [
                    (0.0, -0.128, 0.124),
                    (sx * span * 0.55, -0.122, 0.118),
                    (sx * span, -0.104, 0.118 + lift),
                ],
                [0.018, 0.016, 0.009],
                sides=5,
                mat_name="Mat_Char_Villager",
                ring_colors=[hair_main, hair_hi],
            )
        if spec.facial_hair == "handlebar":
            pb.add_smooth_ellipsoid((0.0, -0.095, 0.062), (0.032, 0.034, 0.032), "Mat_Char_Villager", hair_main, u_segs=6, v_segs=3, wobble=0.03)
    elif spec.facial_hair == "goatee":
        for sx in (-1.0, 1.0):
            pb.add_segmented_limb(
                [(0.0, -0.126, 0.123), (sx * 0.052, -0.116, 0.112)],
                [0.016, 0.011],
                sides=5,
                mat_name="Mat_Char_Villager",
                ring_colors=hair_main,
            )
        pb.add_smooth_ellipsoid((0.0, -0.092, 0.055), (0.040, 0.042, 0.038), "Mat_Char_Villager", hair_main, u_segs=6, v_segs=3, wobble=0.03)
    elif spec.facial_hair == "imperial":
        # Mayor's silver-streaked trimmed imperial beard + curled mustache
        pb.add_smooth_ellipsoid((0.0, -0.072, 0.068), (0.088, 0.076, 0.056), "Mat_Char_Villager", hair_main, u_segs=7, v_segs=4, wobble=0.03)
        pb.add_smooth_ellipsoid((0.0, -0.098, 0.038), (0.048, 0.048, 0.038), "Mat_Char_Villager", hair_hi, u_segs=6, v_segs=3, wobble=0.02)
        for sx in (-1.0, 1.0):
            pb.add_segmented_limb(
                [(0.0, -0.128, 0.124), (sx * 0.048, -0.122, 0.118), (sx * 0.076, -0.105, 0.128)],
                [0.018, 0.015, 0.009],
                sides=5,
                mat_name="Mat_Char_Villager",
                ring_colors=hair_hi,
            )
    elif spec.facial_hair in ("full_beard", "boxed_beard", "elder_beard"):
        is_elder = spec.facial_hair == "elder_beard"
        is_full = spec.facial_hair == "full_beard"
        drop_z = 0.002 if is_elder else (0.022 if is_full else 0.044)
        rad_z = 0.088 if is_elder else (0.074 if is_full else 0.056)
        pb.add_smooth_ellipsoid(
            (0.0, -0.068, 0.045 + drop_z * 0.5),
            (0.108 * jw, 0.086, rad_z),
            "Mat_Char_Villager",
            hair_main,
            u_segs=10,
            v_segs=5,
            wobble=0.05,
        )
        for sx in (-1.0, 1.0):
            pb.add_smooth_ellipsoid(
                (sx * 0.086 * jw, -0.042, 0.098),
                (0.038, 0.048, 0.052),
                "Mat_Char_Villager",
                hair_main,
                u_segs=8,
                v_segs=4,
                wobble=0.04,
            )
            pb.add_segmented_limb(
                [(0.0, -0.130, 0.124), (sx * 0.064, -0.114, 0.110)],
                [0.021, 0.014],
                sides=6,
                mat_name="Mat_Char_Villager",
                ring_colors=hair_hi,
            )
        if is_elder:
            pb.add_smooth_ellipsoid((0.0, -0.092, -0.012), (0.064, 0.054, 0.048), "Mat_Char_Villager", hair_hi, u_segs=8, v_segs=4, wobble=0.04)
    elif spec.facial_hair == "braided_beard":
        pb.add_smooth_ellipsoid((0.0, -0.068, 0.072), (0.096, 0.074, 0.050), "Mat_Char_Villager", hair_main, u_segs=9, v_segs=4, wobble=0.04)
        for sx in (-1.0, 1.0):
            pb.add_segmented_limb([(0.0, -0.128, 0.124), (sx * 0.058, -0.114, 0.110)], [0.018, 0.013], sides=6, mat_name="Mat_Char_Villager", ring_colors=hair_main)
        _add_braid_chain(
            pb,
            [(0.0, -0.102, 0.050), (0.0, -0.112, 0.016), (0.0, -0.116, -0.016)],
            [0.032, 0.026, 0.020],
            hair_main,
            hair_hi,
            tie_hex=GOLD_BRIGHT,
        )

    # 6. Signature Role Headwear (snug sweatband at z = 0.228..0.242 -> ZERO floating gaps!)
    hs = spec.hat_style
    c1, c2, acc = spec.hat_primary, spec.hat_secondary, spec.hat_accent

    if hs == "none":
        return

    if hs == "mayor_tricorn":
        # Dignified frontier Mayor's velvet tricorn w/ gold braid trim & sweeping cream plume (peaks at z = 0.45 -> 1.48u)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.002, 0.228, 0.126, 0.124, 0.126),
                (0.0, 0.002, 0.305, 0.122, 0.120, 0.122),
                (0.0, 0.002, 0.345, 0.088, 0.088, 0.088),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
            cap_bottom=False,
        )
        # 3 cocked upturned tricorn brims (front point toward -Y, two rear-side wings)
        for ang_d in (0.0, 122.0, -122.0):
            rad = math.radians(ang_d)
            dx, dy = math.sin(rad), -math.cos(rad)
            tx, ty = math.cos(rad), math.sin(rad)
            p_l = (-tx * 0.175 + dx * 0.045, -ty * 0.175 + dy * 0.045, 0.268)
            p_m = (dx * 0.185, dy * 0.185, 0.348)
            p_r = (tx * 0.175 + dx * 0.045, ty * 0.175 + dy * 0.045, 0.268)
            pb.add_segmented_limb([p_l, p_m, p_r], [0.024, 0.032, 0.024], sides=5, mat_name="Mat_Char_Villager", ring_colors=c2)
            pb.add_segmented_limb(
                [(p_l[0], p_l[1], p_l[2] + 0.018), (p_m[0], p_m[1], p_m[2] + 0.018), (p_r[0], p_r[1], p_r[2] + 0.018)],
                [0.011, 0.013, 0.011],
                sides=4,
                mat_name="Mat_Char_Villager",
                ring_colors=acc,
            )
        # Gold cockade rosette + sweeping cream feather plume on +X side
        pb.add_smooth_ellipsoid((0.118, -0.068, 0.300), (0.018, 0.028, 0.028), "Mat_Char_Villager", acc, u_segs=6, v_segs=3, wobble=0.0)
        pb.add_segmented_limb(
            [(0.122, -0.055, 0.308), (0.145, 0.015, 0.395), (0.125, 0.095, 0.446), (0.095, 0.145, 0.422)],
            [0.014, 0.028, 0.024, 0.010],
            sides=6,
            mat_name="Mat_Char_Villager",
            ring_colors=["#F4EFE2", "#EAE0CA"],
        )

    elif hs == "peaked_cap":
        # Soft woodland settler peaked cap (z_max = 0.42 -> 1.45u)
        pb.add_frustum((0.0, 0.002, 0.246), 0.130, 0.134, 0.048, 10, "Mat_Char_Villager", c2)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.002, 0.264, 0.136, 0.134, 0.136),
                (0.0, 0.014, 0.335, 0.128, 0.118, 0.132),
                (0.0, 0.028, 0.405, 0.068, 0.064, 0.072),
                (0.0, 0.036, 0.420, 0.022, 0.022, 0.022),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )
        # Soft stitched front visor
        pb.add_smooth_ellipsoid((0.0, -0.122, 0.240), (0.096, 0.054, 0.016), "Mat_Char_Villager", c2, u_segs=9, v_segs=4, rot_deg=(10.0, 0.0, 0.0), wobble=0.0)

    elif hs == "straw_sunhat":
        # Wide-brim woven golden straw sunhat w/ dark ribbon & wheat sprig (z_max = 0.43 -> 1.46u)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.000, 0.232, 0.128, 0.126, 0.128),
                (0.0, 0.000, 0.252, 0.252, 0.245, 0.248),
                (0.0, 0.000, 0.270, 0.244, 0.236, 0.240),
                (0.0, 0.000, 0.262, 0.134, 0.132, 0.134),
            ],
            sides=14,
            mat_name="Mat_Char_Villager",
            ring_colors=[c1, acc, c1],
        )
        # Ribbon hatband + woven crown
        pb.add_frustum((0.0, 0.0, 0.282), 0.136, 0.132, 0.038, 12, "Mat_Char_Villager", c2)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.0, 0.298, 0.132, 0.130, 0.132),
                (0.0, 0.0, 0.375, 0.118, 0.114, 0.118),
                (0.0, 0.0, 0.428, 0.072, 0.068, 0.072),
            ],
            sides=12,
            mat_name="Mat_Char_Villager",
            ring_colors=[c1, acc],
        )

    elif hs == "knit_toque":
        # Ribbed slouched wool woodsman toque w/ yarn fold & pom (z_max = 0.45 -> 1.48u)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.000, 0.228, 0.132, 0.130, 0.134),
                (0.0, 0.000, 0.288, 0.138, 0.135, 0.138),
            ],
            sides=12,
            mat_name="Mat_Char_Villager",
            ring_colors=c2,
            pleat_amp=0.035,
            pleat_freq=8,
        )
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.002, 0.282, 0.130, 0.128, 0.130),
                (0.012, 0.018, 0.355, 0.112, 0.108, 0.114),
                (0.024, 0.042, 0.422, 0.056, 0.054, 0.058),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )
        pb.add_smooth_ellipsoid((0.028, 0.052, 0.432), (0.030, 0.030, 0.026), "Mat_Char_Villager", acc, u_segs=8, v_segs=4, wobble=0.05)

    elif hs == "quarry_helmet":
        # Molded leather & riveted iron quarry helmet w/ brass carbide lamp emblem (z_max = 0.43 -> 1.46u)
        _add_sculpted_loft(
            pb,
            [
                (0.0, -0.004, 0.232, 0.132, 0.130, 0.132),
                (0.0, -0.006, 0.252, 0.165, 0.175, 0.158),
                (0.0, -0.004, 0.270, 0.140, 0.142, 0.140),
            ],
            sides=12,
            mat_name="Mat_Char_Villager",
            ring_colors=c2,
        )
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.0, 0.266, 0.136, 0.134, 0.136),
                (0.0, 0.0, 0.355, 0.122, 0.120, 0.122),
                (0.0, 0.0, 0.415, 0.072, 0.070, 0.072),
            ],
            sides=12,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )
        # Central leather reinforcing ridge + front brass lamp housing
        pb.add_beam_between((0.0, -0.115, 0.32), (0.0, 0.115, 0.32), 0.032, 0.115, "Mat_Char_Villager", LEATHER_DARK)
        pb.add_frustum((0.0, -0.142, 0.312), 0.038, 0.032, 0.032, 8, "Mat_Prop_Gold", acc, rot_deg=(90.0, 0.0, 0.0))
        pb.add_smooth_ellipsoid((0.0, -0.158, 0.312), (0.022, 0.010, 0.022), "Mat_Prop_Paper", "#F5ECC8", u_segs=8, v_segs=4, wobble=0.0)

    elif hs == "bandana_cap":
        # Knotted porter / pitmaster / carpenter cloth cap w/ headband & trailing knot tails (z_max = 0.42 -> 1.45u)
        pb.add_frustum((0.0, 0.0, 0.248), 0.132, 0.135, 0.048, 12, "Mat_Char_Villager", c2)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.002, 0.266, 0.132, 0.130, 0.132),
                (0.0, 0.010, 0.348, 0.118, 0.114, 0.120),
                (0.0, 0.018, 0.415, 0.056, 0.054, 0.058),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )
        # Rear cloth knot + twin fluttering knot tails
        pb.add_smooth_ellipsoid((0.0, 0.142, 0.244), (0.028, 0.024, 0.026), "Mat_Char_Villager", c2, u_segs=7, v_segs=4, wobble=0.0)
        for sx in (-1.0, 1.0):
            pb.add_segmented_limb(
                [(0.0, 0.145, 0.240), (sx * 0.042, 0.165, 0.185)],
                [0.016, 0.009],
                sides=5,
                mat_name="Mat_Char_Villager",
                ring_colors=c2,
            )
        if acc == "pencil":
            # Carpenter's yellow pencil tucked cleanly over right ear!
            pb.add_beam_between((-0.134, -0.065, 0.232), (-0.134, 0.055, 0.252), 0.014, 0.014, "Mat_Prop_Tool", "#E8BE4A")
            pb.add_box((-0.134, -0.072, 0.230), (0.012, 0.016, 0.012), "Mat_Char_Villager", "#302620")

    elif hs == "baker_toque":
        # Crisp headband + tall fluted puff baker's toque (z_max = 0.46 -> 1.49u)
        pb.add_frustum((0.0, 0.0, 0.256), 0.128, 0.134, 0.064, 12, "Mat_Char_Villager", c2)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.002, 0.286, 0.134, 0.132, 0.134),
                (0.0, 0.005, 0.355, 0.174, 0.168, 0.174),
                (0.0, 0.008, 0.420, 0.156, 0.150, 0.156),
                (0.0, 0.008, 0.458, 0.085, 0.082, 0.085),
            ],
            sides=14,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
            pleat_amp=0.045,
            pleat_freq=7,
        )

    elif hs == "wool_beret":
        # Tilted sculpted wool beret w/ woven band & top stem (z_max = 0.42 -> 1.45u)
        pb.add_frustum((0.0, 0.0, 0.246), 0.130, 0.134, 0.042, 10, "Mat_Char_Villager", c2)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.002, 0.264, 0.134, 0.132, 0.134),
                (0.026, 0.006, 0.322, 0.186, 0.176, 0.182),
                (0.022, 0.006, 0.378, 0.135, 0.128, 0.132),
                (0.014, 0.004, 0.402, 0.052, 0.050, 0.052),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
            cap_bottom=False,
        )
        pb.add_beam_between((0.014, 0.004, 0.398), (0.022, 0.008, 0.420), 0.016, 0.016, "Mat_Char_Villager", c2)

    elif hs in ("visor_cap", "tweed_flatcap"):
        # Leather-visored craftsman cap or Elder's herringbone tweed flat cap (z_max = 0.415 -> 1.445u)
        is_flat = hs == "tweed_flatcap"
        pb.add_frustum((0.0, 0.0, 0.246), 0.131, 0.134, 0.044, 12, "Mat_Char_Villager", c2)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.002, 0.264, 0.135, 0.134, 0.135),
                (0.0, -0.008 if is_flat else 0.004, 0.328, 0.154, 0.156, 0.148),
                (0.0, -0.004 if is_flat else 0.008, 0.392, 0.106, 0.108, 0.102),
                (0.0, 0.0, 0.412, 0.036, 0.036, 0.036),
            ],
            sides=12,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )
        # Stitched curved visor projecting over forehead (-Y)
        pb.add_smooth_ellipsoid(
            (0.0, -0.132, 0.242),
            (0.104, 0.058, 0.016),
            "Mat_Char_Villager",
            acc if not is_flat else c2,
            u_segs=10,
            v_segs=4,
            rot_deg=(11.0, 0.0, 0.0),
            wobble=0.0,
        )

    elif hs == "mason_skullcap":
        # Stitched saddle-leather mason skullcap w/ limestone button (z_max = 0.42 -> 1.45u)
        pb.add_frustum((0.0, 0.0, 0.246), 0.132, 0.136, 0.044, 12, "Mat_Char_Villager", c2)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.0, 0.264, 0.136, 0.134, 0.136),
                (0.0, 0.0, 0.344, 0.124, 0.122, 0.124),
                (0.0, 0.0, 0.408, 0.064, 0.062, 0.064),
            ],
            sides=12,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )
        pb.add_smooth_ellipsoid((0.0, 0.0, 0.414), (0.024, 0.024, 0.012), "Mat_Char_Villager", acc, u_segs=8, v_segs=4, wobble=0.0)

    elif hs == "miller_cap":
        # Soft slouching cream-oat miller's cap (z_max = 0.43 -> 1.46u)
        pb.add_frustum((0.0, 0.0, 0.248), 0.134, 0.140, 0.050, 12, "Mat_Char_Villager", c2)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.002, 0.270, 0.140, 0.138, 0.140),
                (-0.016, 0.015, 0.348, 0.132, 0.126, 0.134),
                (-0.032, 0.028, 0.422, 0.062, 0.060, 0.064),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )

    elif hs == "dairy_kerchief":
        # Neat tied buttermilk & cornflower dairymaid kerchief bonnet (z_max = 0.41 -> 1.44u)
        pb.add_frustum((0.0, 0.0, 0.246), 0.131, 0.135, 0.042, 12, "Mat_Char_Villager", c2)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.004, 0.262, 0.134, 0.130, 0.136),
                (0.0, 0.022, 0.342, 0.126, 0.115, 0.134),
                (0.0, 0.042, 0.406, 0.062, 0.056, 0.068),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )
        # Folded kerchief side tabs framing temples
        for sx in (-1.0, 1.0):
            pb.add_smooth_ellipsoid((sx * 0.126, 0.015, 0.220), (0.020, 0.042, 0.044), "Mat_Char_Villager", c1, u_segs=7, v_segs=4, wobble=0.0)

    elif hs == "ranch_hat":
        # Shaped frontier cattleman ranch hat w/ upturned side brims & brass buckle band (z_max = 0.44 -> 1.47u)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.0, 0.232, 0.128, 0.126, 0.128),
                (0.0, -0.005, 0.252, 0.228, 0.232, 0.218),
                (0.0, -0.005, 0.272, 0.220, 0.224, 0.210),
                (0.0, 0.0, 0.264, 0.134, 0.132, 0.134),
            ],
            sides=14,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )
        # Upturned western side brim curls on ±X
        for sx in (-1.0, 1.0):
            pb.add_segmented_limb(
                [(sx * 0.212, -0.08, 0.268), (sx * 0.224, 0.0, 0.288), (sx * 0.212, 0.08, 0.268)],
                [0.016, 0.020, 0.016],
                sides=6,
                mat_name="Mat_Char_Villager",
                ring_colors=c1,
            )
        pb.add_frustum((0.0, 0.0, 0.282), 0.136, 0.132, 0.034, 12, "Mat_Char_Villager", c2)
        pb.add_box((-0.095, -0.098, 0.282), (0.028, 0.022, 0.032), "Mat_Prop_Gold", acc, rot_deg=(0.0, 0.0, -42.0))
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.0, 0.296, 0.132, 0.132, 0.132),
                (0.0, 0.0, 0.378, 0.112, 0.118, 0.114),
                (0.0, 0.0, 0.436, 0.068, 0.082, 0.078),
            ],
            sides=12,
            mat_name="Mat_Char_Villager",
            ring_colors=c1,
        )


# ---------------------------------------------------------------------------
# 5. Tailored Torso, Layered Garments, Arms & Articulated Legs/Skirts
# ---------------------------------------------------------------------------


def _build_body(pb: PartBuilder, spec: VillagerSpec) -> None:
    """
    Builds `Body` mesh at `Hips (0, 0, 0.56)`.
    Front chest/apron stays cleanly at `y >= -0.136` around `z = 0.22..0.42` so `Carry_Socket`
    at `(0.0, -0.28, 0.24)` holds every `carry_*.glb` snugly with zero clipping!
    """
    waist_w, chest_w, depth_s = {
        "standard": (0.160, 0.194, 1.00),
        "broad": (0.176, 0.212, 1.06),
        "feminine": (0.138, 0.174, 0.94),
        "lean": (0.146, 0.178, 0.94),
        "stout": (0.178, 0.204, 1.08),
    }[spec.torso_build]

    # 1. Pelvis bowl (`z = -0.058 .. +0.055`) bridging Leg_L/Leg_R seamlessly
    pelvis_col = spec.ankle_skirt_hex if spec.ankle_skirt_hex else (
        "#3B5E8C" if spec.apron_style == "dungarees" else spec.trouser_hex
    )
    pb.add_smooth_ellipsoid(
        (0.0, 0.002, -0.005),
        (waist_w * 0.96, 0.106 * depth_s, 0.064),
        "Mat_Char_Villager",
        pelvis_col,
        u_segs=8,
        v_segs=4,
        wobble=0.0,
        jitter=0.004,
    )

    # 2. Pleated Tunic Skirt / Coat Tails / Homestead Hip Peplum
    skirt_col = spec.ankle_skirt_hex or (spec.vest_hex if spec.coat_tails and spec.vest_hex else spec.tunic_hex)
    skirt_bot_z = -0.088 if spec.ankle_skirt_hex else (-0.115 if spec.coat_tails else -0.078)
    skirt_flare = 1.18 if spec.ankle_skirt_hex else (1.18 if spec.coat_tails else 1.12)
    _add_sculpted_loft(
        pb,
        [
            (0.0, 0.004, skirt_bot_z, waist_w * skirt_flare, 0.118 * depth_s, 0.130 * depth_s),
            (0.0, 0.002, -0.015, waist_w * 1.06, 0.114 * depth_s, 0.120 * depth_s),
            (0.0, 0.000, 0.068, waist_w * 0.99, 0.108 * depth_s, 0.112 * depth_s),
        ],
        sides=10,
        mat_name="Mat_Char_Villager",
        ring_colors=skirt_col,
        pleat_amp=0.036,
        pleat_freq=5,
        cap_top=False,
        jitter=0.006,
    )
    if spec.coat_tails and spec.vest_hex:
        # Mayor's split velvet-trimmed rear coat tails (`+Y` & `±X`, clear in front for leg swing!)
        for sx in (-0.095, 0.095):
            pb.add_box((sx, 0.112, -0.115), (0.135, 0.036, 0.18), "Mat_Char_Villager", spec.vest_hex, rot_deg=(-8.0, 0.0, 0.0))
            pb.add_box((sx, 0.120, -0.198), (0.138, 0.038, 0.026), "Mat_Char_Villager", spec.collar_hex, rot_deg=(-8.0, 0.0, 0.0))

    # 3. Sculpted Ribcage, Bust/Chest & Seamless Tailored Shoulder Mantle (`z = 0.062 .. 0.465`)
    main_upper_col = spec.vest_hex if spec.vest_hex else spec.tunic_hex
    bust_f = 0.122 if spec.torso_build == "feminine" else 0.118 * depth_s
    shoulder_w = max(chest_w * 1.06, 0.198 if spec.torso_build in ("feminine", "lean") else 0.210)
    _add_sculpted_loft(
        pb,
        [
            (0.0, 0.000, 0.062, waist_w, 0.108 * depth_s, 0.112 * depth_s),
            (0.0, -0.002, 0.185, (waist_w + chest_w) * 0.50, 0.114 * depth_s, 0.118 * depth_s),
            (0.0, -0.004, 0.305, chest_w, bust_f, 0.120 * depth_s),
            (0.0, 0.000, 0.398, shoulder_w, 0.108 * depth_s, 0.112 * depth_s),
            (0.0, 0.002, 0.456, 0.106, 0.088, 0.092),
        ],
        sides=10,
        mat_name="Mat_Char_Villager",
        ring_colors=[main_upper_col, main_upper_col, main_upper_col, spec.tunic_hex if spec.vest_hex and not spec.coat_tails else main_upper_col],
        cap_bottom=False,
        jitter=0.006,
    )

    # Curved body-hugging inner shirt V-placket / laced bodice panel & upturned collar ring cradling neck (`z = 0.47`)
    if spec.vest_hex is not None and spec.apron_style not in ("bib", "heavy_hide", "split_carpenter") and spec.shawl_hex is None:
        _add_curved_cloth_panel(
            pb,
            [
                (0.20, (waist_w + chest_w) * 0.50, 0.114 * depth_s, -104.0, -76.0),
                (0.32, chest_w, bust_f, -112.0, -68.0),
                (0.43, shoulder_w * 0.84, 0.102 * depth_s, -118.0, -62.0),
            ],
            arc_segs=4,
            thick=0.009,
            mat_name="Mat_Char_Villager",
            hex_color=spec.tunic_hex,
        )
    pb.add_frustum(
        (0.0, 0.002, 0.462),
        0.084,
        0.078,
        0.042,
        8,
        "Mat_Char_Villager",
        spec.collar_hex,
    )

    # 4. Waist Belt & Brass/Iron Buckle (unless covered by full wrap apron)
    if spec.apron_style not in ("dungarees", "wrap_towel"):
        belt_col = "#7A2D28" if spec.outfit_feature == "weaver_sash" else LEATHER_DARK
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.0, 0.052, waist_w * 1.05, 0.115 * depth_s, 0.118 * depth_s),
                (0.0, 0.0, 0.098, waist_w * 1.04, 0.114 * depth_s, 0.117 * depth_s),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=belt_col,
            cap_bottom=False,
            cap_top=False,
        )
        pb.add_box((0.0, -0.116 * depth_s, 0.075), (0.056, 0.018, 0.052), "Mat_Prop_Gold", GOLD_BRIGHT)

    # 5. Neckerchief / Curved Draped Woven Shawl
    if spec.neckerchief_hex is not None:
        pb.add_frustum((0.0, -0.006, 0.448), 0.096, 0.084, 0.044, 8, "Mat_Char_Villager", spec.neckerchief_hex)
        _add_curved_cloth_panel(
            pb,
            [
                (0.345, chest_w * 0.88, bust_f, -95.0, -85.0),
                (0.435, shoulder_w * 0.72, 0.098 * depth_s, -118.0, -62.0),
            ],
            arc_segs=2,
            thick=0.010,
            mat_name="Mat_Char_Villager",
            hex_color=spec.neckerchief_hex,
        )

    if spec.shawl_hex is not None:
        # Smoothly draped woven frontier homesteader shawl wrapping shoulders & V-point front (zero blocky cross-beams!)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.008, 0.345, shoulder_w * 1.04, 0.120, 0.130),
                (0.0, 0.004, 0.408, shoulder_w * 1.03, 0.114, 0.122),
                (0.0, 0.004, 0.460, 0.098, 0.092, 0.098),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=[spec.shawl_trim_hex or spec.shawl_hex, spec.shawl_hex],
            cap_bottom=False,
        )
        _add_curved_cloth_panel(
            pb,
            [
                (0.255, chest_w * 0.94, bust_f, -98.0, -82.0),
                (0.355, shoulder_w * 1.04, 0.122, -135.0, -45.0),
            ],
            arc_segs=6,
            thick=0.017,
            mat_name="Mat_Char_Villager",
            hex_color=spec.shawl_hex,
        )

    # 6. Curved Body-Hugging Cloth & Leather Role Aprons (<= 0.136 front projection for Carry_Socket fit!)
    fy = -0.116 * depth_s
    if spec.apron_style == "dungarees" and spec.apron_hex:
        _add_curved_cloth_panel(
            pb,
            [
                (0.11, waist_w * 1.03, 0.112 * depth_s, -128.0, -52.0),
                (0.24, chest_w * 0.96, bust_f, -122.0, -58.0),
                (0.35, chest_w * 0.92, bust_f * 0.96, -118.0, -62.0),
            ],
            arc_segs=5,
            thick=0.016,
            mat_name="Mat_Char_Villager",
            hex_color=spec.apron_hex,
        )
        for sx in (-0.072, 0.072):
            pb.add_beam_between((sx, fy - 0.006, 0.345), (sx * 1.15, -0.01, 0.445), 0.032, 0.016, "Mat_Char_Villager", spec.apron_hex)
            pb.add_beam_between((sx * 1.15, -0.01, 0.445), (sx * 0.95, 0.108, 0.11), 0.030, 0.016, "Mat_Char_Villager", spec.apron_hex)
            pb.add_smooth_ellipsoid((sx, fy - 0.016, 0.335), (0.013, 0.007, 0.013), "Mat_Prop_Gold", GOLD_BRIGHT, u_segs=6, v_segs=3, wobble=0.0)
    elif spec.apron_style in ("bib", "heavy_hide") and spec.apron_hex:
        _add_curved_cloth_panel(
            pb,
            [
                (-0.08, waist_w * 1.14, 0.120 * depth_s, -134.0, -46.0),
                (0.08, waist_w * 1.05, 0.115 * depth_s, -132.0, -48.0),
                (0.23, (waist_w + chest_w) * 0.50, 0.116 * depth_s, -122.0, -58.0),
                (0.36, chest_w * 0.95, bust_f, -118.0, -62.0),
            ],
            arc_segs=5,
            thick=0.017,
            mat_name="Mat_Char_Villager",
            hex_color=spec.apron_hex,
        )
        strap_c = spec.apron_strap_hex or LEATHER_MID
        for sx in (-0.070, 0.070):
            pb.add_beam_between((sx, fy - 0.006, 0.355), (sx * 1.10, -0.02, 0.445), 0.026, 0.014, "Mat_Char_Villager", strap_c)
            if spec.apron_style == "heavy_hide":
                pb.add_box((sx, fy - 0.014, 0.340), (0.028, 0.012, 0.022), "Mat_Prop_Gold", GOLD_BRIGHT)
    elif spec.apron_style == "wrap_towel" and spec.apron_hex:
        _add_sculpted_loft(
            pb,
            [
                (0.0, -0.004, -0.085, waist_w * 1.13, 0.123, 0.118),
                (0.0, -0.002, 0.095, waist_w * 1.05, 0.118, 0.116),
            ],
            sides=10,
            mat_name="Mat_Char_Villager",
            ring_colors=spec.apron_hex,
            cap_top=False,
        )
        _add_curved_cloth_panel(
            pb,
            [
                (0.09, waist_w * 1.05, 0.118, -124.0, -56.0),
                (0.23, chest_w * 0.96, bust_f, -120.0, -60.0),
                (0.33, chest_w * 0.94, bust_f, -116.0, -64.0),
            ],
            arc_segs=4,
            thick=0.010,
            mat_name="Mat_Char_Villager",
            hex_color=spec.apron_hex,
        )
        pb.add_segmented_limb(
            [(0.155, -0.055, 0.075), (0.172, -0.062, -0.015), (0.162, -0.050, -0.085)],
            [0.022, 0.026, 0.020],
            sides=6,
            mat_name="Mat_Char_Villager",
            ring_colors=["#C84E35", "#F3EDE0"],
        )
    elif spec.apron_style == "split_carpenter" and spec.apron_hex:
        _add_curved_cloth_panel(
            pb,
            [
                (0.10, waist_w * 1.04, 0.114 * depth_s, -124.0, -56.0),
                (0.34, chest_w * 0.94, bust_f, -118.0, -62.0),
            ],
            arc_segs=4,
            thick=0.011,
            mat_name="Mat_Char_Villager",
            hex_color=spec.apron_hex,
        )
        for a0, a1, sx in ((-132.0, -94.0, -0.062), (-86.0, -48.0, 0.062)):
            _add_curved_cloth_panel(
                pb,
                [
                    (-0.085, waist_w * 1.13, 0.120 * depth_s, a0, a1),
                    (0.095, waist_w * 1.04, 0.114 * depth_s, a0, a1),
                ],
                arc_segs=2,
                thick=0.011,
                mat_name="Mat_Char_Villager",
                hex_color=spec.apron_hex,
            )
            pb.add_beam_between((sx * 1.1, fy - 0.006, 0.34), (sx * 1.25, -0.02, 0.445), 0.026, 0.014, "Mat_Char_Villager", spec.apron_strap_hex or LEATHER_DARK)
        pb.add_box((0.045, fy - 0.016, 0.285), (0.022, 0.012, 0.052), "Mat_Prop_Tool", "#E8BE4A")
    elif spec.apron_style in ("half_weaver", "homestead") and spec.apron_hex:
        _add_curved_cloth_panel(
            pb,
            [
                (-0.115, waist_w * 1.22, 0.126 * depth_s, -134.0, -46.0),
                (-0.010, waist_w * 1.12, 0.118 * depth_s, -130.0, -50.0),
                (0.075, waist_w * 1.04, 0.114 * depth_s, -126.0, -54.0),
            ],
            arc_segs=4,
            thick=0.010,
            mat_name="Mat_Char_Villager",
            hex_color=spec.apron_hex,
        )
        if spec.apron_strap_hex:
            _add_curved_cloth_panel(
                pb,
                [
                    (-0.132, waist_w * 1.24, 0.128 * depth_s, -134.0, -46.0),
                    (-0.112, waist_w * 1.22, 0.126 * depth_s, -134.0, -46.0),
                ],
                arc_segs=4,
                thick=0.011,
                mat_name="Mat_Char_Villager",
                hex_color=spec.apron_strap_hex,
            )

    # 7. Signature Role Outfit Features (Chains, Harnesses, Yokes, Pouches, Fleece, Toolbelts)
    feat = spec.outfit_feature
    if feat == "mayor_chain":
        # Mayor's burgundy velvet coat lapels + sculpted gold chain & sun medallion
        for sx in (-1.0, 1.0):
            pb.add_beam_between((sx * 0.095, fy - 0.005, 0.43), (sx * 0.055, fy - 0.008, 0.20), 0.042, 0.020, "Mat_Char_Villager", spec.collar_hex)
            pb.add_segmented_limb(
                [(sx * 0.135, -0.065, 0.435), (sx * 0.095, fy - 0.014, 0.33), (0.0, fy - 0.018, 0.245)],
                [0.016, 0.017, 0.018],
                sides=6,
                mat_name="Mat_Prop_Gold",
                ring_colors=GOLD_BRIGHT,
            )
        pb.add_frustum((0.0, fy - 0.020, 0.222), 0.036, 0.036, 0.018, 10, "Mat_Prop_Gold", GOLD_DEEP, rot_deg=(90.0, 0.0, 0.0))
        pb.add_smooth_ellipsoid((0.0, fy - 0.028, 0.222), (0.022, 0.008, 0.022), "Mat_Prop_Gold", GOLD_BRIGHT, u_segs=8, v_segs=4, wobble=0.0)

    elif feat == "satchel":
        pb.add_box((waist_w + 0.028, -0.015, 0.015), (0.062, 0.125, 0.115), "Mat_Char_Villager", LEATHER_MID, rot_deg=(0.0, 0.0, -6.0))
        pb.add_box((waist_w + 0.058, -0.015, 0.035), (0.016, 0.032, 0.034), "Mat_Prop_Gold", GOLD_BRIGHT)

    elif feat == "woodsman_harness":
        for sx in (-1.0, 1.0):
            pb.add_beam_between((sx * 0.145, fy - 0.008, 0.43), (-sx * 0.135, fy - 0.008, 0.10), 0.042, 0.020, "Mat_Char_Villager", LEATHER_DARK)
            pb.add_beam_between((sx * 0.145, 0.118, 0.43), (-sx * 0.135, 0.118, 0.10), 0.042, 0.020, "Mat_Char_Villager", LEATHER_DARK)
        pb.add_frustum((0.0, fy - 0.014, 0.265), 0.032, 0.032, 0.018, 10, "Mat_Prop_Gold", GOLD_BRIGHT, rot_deg=(90.0, 0.0, 0.0))

    elif feat == "quarry_pad":
        # Riveted leather shoulder guard on -X (right) shoulder + hip wedge pouch
        pb.add_smooth_ellipsoid((-0.185, 0.0, 0.415), (0.088, 0.096, 0.054), "Mat_Char_Villager", LEATHER_MID, u_segs=9, v_segs=5, rot_deg=(0.0, -18.0, 0.0), wobble=0.0)
        pb.add_beam_between((-0.155, fy - 0.006, 0.41), (0.140, fy - 0.006, 0.09), 0.038, 0.018, "Mat_Char_Villager", LEATHER_DARK)
        pb.add_box((waist_w + 0.024, 0.02, 0.04), (0.055, 0.105, 0.095), "Mat_Char_Villager", LEATHER_MID)

    elif feat == "porter_yoke":
        # Sculpted padded leather shoulder yoke + wooden pack frame & rolled rope on upper back (+Y)
        _add_sculpted_loft(
            pb,
            [
                (0.0, 0.004, 0.388, chest_w * 1.12, 0.118, 0.128),
                (0.0, 0.004, 0.448, 0.135, 0.104, 0.116),
            ],
            sides=12,
            mat_name="Mat_Char_Villager",
            ring_colors=LEATHER_MID,
        )
        # Wooden porter back-frame rails & crossbar (`y = +0.125 .. +0.185`)
        for fx in (-0.095, 0.095):
            pb.add_beam_between((fx, 0.132, 0.10), (fx, 0.138, 0.44), 0.030, 0.028, "Mat_Prop_Wood", HICKORY_MID)
        for fz in (0.16, 0.36):
            pb.add_beam_between((-0.115, 0.136, fz), (0.115, 0.136, fz), 0.028, 0.028, "Mat_Prop_Wood", HICKORY_LIGHT)
        pb.add_frustum((0.0, 0.165, 0.26), 0.056, 0.056, 0.21, 9, "Mat_Prop_Rope", "#DFCEA8", rot_deg=(0.0, 90.0, 0.0))

    elif feat == "fleece_vest":
        # Cozy curly sheepskin fleece collar & hem puffs + woven crossbody pouch
        fleece_cols = ("#F4ECDC", "#EAE0CC")
        for idx_f, fx in enumerate((-0.11, -0.04, 0.04, 0.11)):
            fc = fleece_cols[idx_f % 2]
            pb.add_smooth_ellipsoid((fx, -0.104, 0.425), (0.050, 0.038, 0.036), "Mat_Char_Villager", fc, u_segs=6, v_segs=3, wobble=0.05)
            pb.add_smooth_ellipsoid((fx, 0.106, 0.425), (0.052, 0.038, 0.036), "Mat_Char_Villager", fc, u_segs=6, v_segs=3, wobble=0.05)
            pb.add_smooth_ellipsoid((fx * 1.18, -0.108, 0.115), (0.048, 0.030, 0.030), "Mat_Char_Villager", fc, u_segs=6, v_segs=3, wobble=0.05)
        pb.add_beam_between((-0.14, fy - 0.006, 0.42), (0.155, -0.02, 0.04), 0.034, 0.018, "Mat_Char_Villager", LEATHER_TAN)
        pb.add_smooth_ellipsoid((waist_w + 0.028, -0.01, 0.015), (0.042, 0.072, 0.064), "Mat_Char_Villager", "#C99655", u_segs=6, v_segs=4, wobble=0.03)

    elif feat == "weaver_sash":
        pb.add_beam_between((-0.135, fy - 0.008, 0.425), (0.145, fy - 0.008, 0.085), 0.054, 0.020, "Mat_Char_Villager", "#B84937")
        pb.add_beam_between((-0.135, fy - 0.011, 0.425), (0.145, fy - 0.011, 0.085), 0.022, 0.022, "Mat_Prop_Gold", "#E5B64E")

    elif feat == "rancher_belt":
        pb.add_smooth_ellipsoid((0.0, -0.122 * depth_s, 0.075), (0.046, 0.014, 0.034), "Mat_Prop_Gold", GOLD_BRIGHT, u_segs=9, v_segs=4, wobble=0.0)
        pb.add_box((-waist_w - 0.020, 0.01, 0.03), (0.045, 0.085, 0.085), "Mat_Char_Villager", LEATHER_MID)

    elif feat == "elder_waistcoat":
        for bz in (0.16, 0.24, 0.32):
            pb.add_smooth_ellipsoid((0.0, fy - 0.008, bz), (0.013, 0.008, 0.013), "Mat_Prop_Gold", GOLD_BRIGHT, u_segs=6, v_segs=3, wobble=0.0)
        pb.add_smooth_ellipsoid((waist_w + 0.022, -0.02, 0.03), (0.036, 0.052, 0.052), "Mat_Char_Villager", LEATHER_TAN, u_segs=7, v_segs=4, wobble=0.03)

    elif feat == "messenger_bag":
        pb.add_beam_between((0.142, fy - 0.006, 0.425), (-0.155, -0.015, 0.035), 0.038, 0.018, "Mat_Char_Villager", LEATHER_TAN)
        pb.add_beam_between((0.142, 0.112, 0.425), (-0.155, 0.035, 0.035), 0.038, 0.018, "Mat_Char_Villager", LEATHER_TAN)
        pb.add_box((-waist_w - 0.032, -0.01, 0.005), (0.068, 0.145, 0.125), "Mat_Char_Villager", LEATHER_MID, rot_deg=(0.0, 0.0, 6.0))
        pb.add_box((-waist_w - 0.065, -0.01, 0.022), (0.016, 0.036, 0.036), "Mat_Prop_Gold", GOLD_BRIGHT)

    elif feat == "carpenter_belt":
        # Multi-pocket leather carpenter toolbelt w/ twin nail pouches & steel framing L-square!
        for sx in (-1.0, 1.0):
            pb.add_box((sx * (waist_w + 0.025), -0.025, 0.028), (0.058, 0.108, 0.098), "Mat_Char_Villager", LEATHER_MID)
            pb.add_box((sx * (waist_w + 0.042), -0.025, 0.018), (0.036, 0.072, 0.058), "Mat_Char_Villager", LEATHER_TAN)
        # Steel carpenter's L-square tucked in +X pouch
        pb.add_box((waist_w + 0.056, -0.042, 0.095), (0.010, 0.022, 0.115), "Mat_Prop_Iron", STEEL_BRIGHT)
        pb.add_box((waist_w + 0.056, -0.008, 0.142), (0.010, 0.088, 0.020), "Mat_Prop_Iron", STEEL_BRIGHT)


def _build_arm_pair(
    body_obj: bpy.types.Object,
    spec: VillagerSpec,
) -> tuple[bpy.types.Object, bpy.types.Object]:
    """
    Builds `Arm_L`/`Forearm_L` and `Arm_R`/`Forearm_R` using single watertight capsule-ended
    lofts (`±0.045u` hemispherical joint caps at shoulder & elbow) and sculpted thumb+finger hands.
    Zero internal overlapping spheres -> half the triangles & zero joint gaps under extreme bends!
    """
    skin = SKIN_TONES[spec.skin_key]
    forearm_cloth = skin.base if spec.rolled_sleeves else spec.sleeve_hex
    forearm_objs: list[bpy.types.Object] = []

    for idx_s, (suffix, sx, side_sign) in enumerate((("L", 0.215, 1.0), ("R", -0.215, -1.0))):
        arm_pb = PartBuilder(seed=spec.seed + 20 + idx_s * 10)
        puff_r = 0.066 if spec.puffed_sleeves else 0.060
        # Single continuous capsule-ended upper sleeve (`z = -0.218` elbow dome up to tucked shoulder dome)
        _add_sculpted_loft(
            arm_pb,
            [
                (0.0, -0.003, -0.218, 0.028, 0.028, 0.028),
                (0.0, -0.003, -0.184, 0.052, 0.052, 0.052),
                (0.0, -0.002, -0.105, puff_r * 0.96, puff_r * 0.95, puff_r * 0.95),
                (-side_sign * 0.018, 0.0, -0.008, puff_r * 1.02, puff_r * 0.98, puff_r * 0.98),
                (-side_sign * 0.030, 0.0, 0.030, puff_r * 0.78, puff_r * 0.76, puff_r * 0.76),
                (-side_sign * 0.036, 0.0, 0.044, 0.026, 0.026, 0.026),
            ],
            sides=8,
            mat_name="Mat_Char_Villager",
            ring_colors=[forearm_cloth, spec.sleeve_hex, spec.sleeve_hex, spec.sleeve_hex, spec.sleeve_hex],
            jitter=0.005,
        )
        if spec.rolled_sleeves:
            _add_sculpted_loft(
                arm_pb,
                [
                    (0.0, -0.004, -0.168, 0.060, 0.061, 0.060),
                    (0.0, -0.004, -0.132, 0.062, 0.063, 0.062),
                ],
                sides=8,
                mat_name="Mat_Char_Villager",
                ring_colors=spec.collar_hex if spec.puffed_sleeves else spec.sleeve_hex,
            )
        arm_obj = arm_pb.to_object(
            f"Arm_{suffix}",
            parent=body_obj,
            location=(sx, 0.0, 0.40),
            smooth_angle_deg=SMOOTH_CHAR_DEG,
            bake_ground_ao=False,
        )

        # `Forearm_*` at `(0.0, 0.0, -0.18)`: capsule-domed elbow (`z = +0.038`) tapering to wrist (`z = -0.128`)
        fa_pb = PartBuilder(seed=spec.seed + 25 + idx_s * 10)
        _add_sculpted_loft(
            fa_pb,
            [
                (0.0, -0.010, -0.128, 0.038, 0.037, 0.036),
                (0.0, -0.006, -0.065, 0.047, 0.047, 0.046),
                (0.0, 0.000, 0.000, 0.051, 0.051, 0.050),
                (0.0, 0.000, 0.026, 0.040, 0.040, 0.040),
                (0.0, 0.000, 0.040, 0.020, 0.020, 0.020),
            ],
            sides=8,
            mat_name="Mat_Char_Villager",
            ring_colors=forearm_cloth,
            cap_bottom=False,
            jitter=0.004,
        )
        if spec.wrist_cuff_hex is not None:
            _add_sculpted_loft(
                fa_pb,
                [
                    (0.0, -0.010, -0.128, 0.044, 0.043, 0.042),
                    (0.0, -0.007, -0.082, 0.049, 0.048, 0.047),
                ],
                sides=8,
                mat_name="Mat_Char_Villager",
                ring_colors=spec.wrist_cuff_hex,
            )
        elif not spec.rolled_sleeves:
            _add_sculpted_loft(
                fa_pb,
                [
                    (0.0, -0.010, -0.126, 0.045, 0.044, 0.043),
                    (0.0, -0.009, -0.102, 0.047, 0.046, 0.045),
                ],
                sides=8,
                mat_name="Mat_Char_Villager",
                ring_colors=spec.collar_hex,
            )

        _add_sculpted_hand(fa_pb, side_sign, skin)
        fa_obj = fa_pb.to_object(
            f"Forearm_{suffix}",
            parent=arm_obj,
            location=(0.0, 0.0, -0.18),
            smooth_angle_deg=SMOOTH_CHAR_DEG,
            bake_ground_ao=False,
        )
        forearm_objs.append(fa_obj)

    return (forearm_objs[0], forearm_objs[1])


def _build_leg_pair(hips_empty: bpy.types.Object, spec: VillagerSpec) -> None:
    """
    Builds `Leg_L`/`Shin_L` (`+0.095`) and `Leg_R`/`Shin_R` (`-0.095`) grounded flush on `z = 0.000`
    with capsule-domed hip and knee joints for zero gaps across `0..+1.65 rad` bends.
    For `ankle_skirt_hex` (`villager_townsfolk_b`), builds articulated divided pleated skirt panels!
    """
    knee_drop = 0.28
    shin_len = 0.28
    leg_col = "#3B5E8C" if spec.apron_style == "dungarees" else spec.trouser_hex

    for idx_l, (suffix, lx, side_sign) in enumerate((("L", 0.095, 1.0), ("R", -0.095, -1.0))):
        leg_pb = PartBuilder(seed=spec.seed + 40 + idx_l * 10)
        if spec.ankle_skirt_hex is not None:
            inw = -side_sign * 0.024
            _add_sculpted_loft(
                leg_pb,
                [
                    (inw, -0.004, -knee_drop - 0.052, 0.068, 0.072, 0.070),
                    (inw, -0.004, -knee_drop, 0.125, 0.135, 0.132),
                    (inw * 0.8, -0.002, -0.14, 0.118, 0.128, 0.126),
                    (inw * 0.5, 0.000, 0.00, 0.106, 0.115, 0.115),
                    (inw * 0.4, 0.000, 0.044, 0.064, 0.068, 0.068),
                ],
                sides=8,
                mat_name="Mat_Char_Villager",
                ring_colors=spec.ankle_skirt_hex,
                pleat_amp=0.04,
                pleat_freq=4,
            )
        else:
            _add_sculpted_loft(
                leg_pb,
                [
                    (0.0, -0.004, -knee_drop - 0.044, 0.032, 0.033, 0.032),
                    (0.0, -0.003, -knee_drop, 0.060, 0.062, 0.060),
                    (0.0, -0.001, -0.14, 0.068, 0.070, 0.068),
                    (0.0, 0.000, 0.00, 0.074, 0.075, 0.074),
                    (0.0, 0.000, 0.046, 0.042, 0.042, 0.042),
                ],
                sides=8,
                mat_name="Mat_Char_Villager",
                ring_colors=leg_col,
                jitter=0.005,
            )
            if spec.apron_style == "dungarees" and suffix == "L":
                leg_pb.add_box((0.0, -0.061, -0.225), (0.064, 0.012, 0.068), "Mat_Char_Villager", "#8C6A46")

        leg_obj = leg_pb.to_object(
            f"Leg_{suffix}",
            parent=hips_empty,
            location=(lx, 0.0, 0.0),
            smooth_angle_deg=SMOOTH_CHAR_DEG,
            bake_ground_ao=False,
        )

        # `Shin_*` at `(0.0, 0.0, -0.28)` -> sole flush on `z_local = -0.280` (`world z = 0.000`)
        shin_pb = PartBuilder(seed=spec.seed + 45 + idx_l * 10)
        if spec.ankle_skirt_hex is not None:
            inw = -side_sign * 0.024
            _add_sculpted_loft(
                shin_pb,
                [
                    (inw, -0.010, -0.202, 0.135, 0.146, 0.142),
                    (inw, -0.008, -0.175, 0.130, 0.140, 0.136),
                    (inw, 0.000, 0.000, 0.118, 0.126, 0.124),
                    (inw, 0.000, 0.046, 0.068, 0.072, 0.070),
                ],
                sides=8,
                mat_name="Mat_Char_Villager",
                ring_colors=[spec.ankle_skirt_trim or "#EFE6D2", spec.ankle_skirt_hex, spec.ankle_skirt_hex],
                pleat_amp=0.045,
                pleat_freq=4,
            )
        else:
            _add_sculpted_loft(
                shin_pb,
                [
                    (0.0, 0.0, -0.105, 0.054, 0.056, 0.055),
                    (0.0, 0.0, 0.000, 0.058, 0.060, 0.058),
                    (0.0, 0.0, 0.042, 0.032, 0.033, 0.032),
                ],
                sides=8,
                mat_name="Mat_Char_Villager",
                ring_colors=leg_col,
                cap_bottom=False,
                jitter=0.004,
            )

        _add_sculpted_boot(
            shin_pb,
            spec.boot_hex,
            spec.boot_cuff_hex,
            shin_len=shin_len,
            laced=spec.laced_boots,
            buckle=spec.buckled_boots,
        )
        shin_pb.to_object(
            f"Shin_{suffix}",
            parent=leg_obj,
            location=(0.0, 0.0, -knee_drop),
            smooth_angle_deg=SMOOTH_CHAR_DEG,
            bake_ground_ao=False,
        )


# ---------------------------------------------------------------------------
# 6. Locked 13-Node Villager Assembler & 19 Character Specs
# ---------------------------------------------------------------------------


def _build_overhauled_villager(out_dir: str, spec: VillagerSpec) -> AssetExportRecord:
    """Builds and exports a single 13-node zero-rest-rotation villager `.glb`."""
    clear_scene()

    # 1. `Hips` Root Empty at `(0.0, 0.0, 0.56)`
    hips_empty = bpy.data.objects.new("Hips", None)
    hips_empty.empty_display_size = 0.14
    hips_empty.location = Vector((0.0, 0.0, 0.56))
    bpy.context.collection.objects.link(hips_empty)

    # 2. `Body` parented to `Hips` at `(0.0, 0.0, 0.0)`
    body_pb = PartBuilder(seed=spec.seed)
    _build_body(body_pb, spec)
    body_obj = body_pb.to_object(
        "Body",
        parent=hips_empty,
        location=(0.0, 0.0, 0.0),
        smooth_angle_deg=SMOOTH_CHAR_DEG,
        bake_ground_ao=False,
    )

    # 3. `Carry_Socket` Empty parented to `Body` at `(0.0, -0.28, 0.24)`
    carry_socket = bpy.data.objects.new("Carry_Socket", None)
    carry_socket.empty_display_size = 0.10
    carry_socket.parent = body_obj
    carry_socket.location = Vector((0.0, -0.28, 0.24))
    bpy.context.collection.objects.link(carry_socket)

    # 4. `Head` parented to `Body` at `(0.0, 0.0, 0.47)`
    head_pb = PartBuilder(seed=spec.seed + 10)
    _build_head_and_hat(head_pb, spec)
    head_pb.to_object(
        "Head",
        parent=body_obj,
        location=(0.0, 0.0, 0.47),
        smooth_angle_deg=SMOOTH_CHAR_DEG,
        bake_ground_ao=False,
    )

    # 5. `Arm_L`/`Forearm_L` & `Arm_R`/`Forearm_R` + `Tool_Socket` + `Prop_*`
    forearm_l, forearm_r = _build_arm_pair(body_obj, spec)

    if spec.left_chisel:
        chisel_pb = PartBuilder(seed=spec.seed + 92)
        _add_prop_chisel(chisel_pb)
        chisel_pb.to_object(
            "Prop_Chisel",
            parent=forearm_l,
            location=(0.0, -0.02, -0.175),
            smooth_angle_deg=SMOOTH_TOOL_DEG,
            bake_ground_ao=False,
        )

    tool_socket = bpy.data.objects.new("Tool_Socket", None)
    tool_socket.empty_display_size = 0.08
    tool_socket.parent = forearm_r
    tool_socket.location = Vector((0.0, -0.02, -0.175))
    bpy.context.collection.objects.link(tool_socket)

    if spec.tool_key is not None:
        prop_name, builder_fn = TOOL_BUILDERS[spec.tool_key]
        tool_pb = PartBuilder(seed=spec.seed + 95)
        builder_fn(tool_pb)
        tool_pb.to_object(
            prop_name,
            parent=tool_socket,
            location=(0.0, 0.0, 0.0),
            smooth_angle_deg=SMOOTH_TOOL_DEG,
            bake_ground_ao=False,
        )

    # 6. `Leg_L`/`Shin_L` & `Leg_R`/`Shin_R` grounded flush at `z = 0.000`
    _build_leg_pair(hips_empty, spec)

    bpy.context.view_layer.update()
    return export_glb_and_record(out_dir, spec.stem, "villager")


VILLAGER_SPECS: dict[str, VillagerSpec] = {
    "villager_mayor": VillagerSpec(
        stem="villager_mayor",
        seed=601,
        skin_key="warm_peach",
        hair_key="silver_pewter",
        face_shape="balanced",
        facial_hair="imperial",
        hair_style="short_back",
        hat_style="mayor_tricorn",
        hat_primary="#1E3F7A",
        hat_secondary="#7A2438",
        hat_accent=GOLD_BRIGHT,
        torso_build="standard",
        tunic_hex="#C9963A",
        vest_hex="#21488A",
        collar_hex="#7A2438",
        sleeve_hex="#26529C",
        rolled_sleeves=False,
        puffed_sleeves=False,
        wrist_cuff_hex="#7A2438",
        trouser_hex="#21334F",
        boot_hex="#291E19",
        boot_cuff_hex="#3B2920",
        buckled_boots=True,
        coat_tails=True,
        outfit_feature="mayor_chain",
        tool_key="mayor_scroll",
    ),
    "villager_idle": VillagerSpec(
        stem="villager_idle",
        seed=602,
        skin_key="warm_peach",
        hair_key="chestnut",
        face_shape="balanced",
        facial_hair="none",
        hair_style="short_back",
        hat_style="peaked_cap",
        hat_primary="#9E6A3A",
        hat_secondary="#6B4524",
        hat_accent=GOLD_BRIGHT,
        torso_build="standard",
        tunic_hex="#2F7D58",
        vest_hex="#7A4E2F",
        collar_hex="#EFE5CE",
        sleeve_hex="#EFE5CE",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#5C4532",
        boot_hex="#473324",
        boot_cuff_hex="#5E432F",
        outfit_feature="satchel",
    ),
    "villager_farmer": VillagerSpec(
        stem="villager_farmer",
        seed=603,
        skin_key="sunlit_tan",
        hair_key="sandy_brown",
        face_shape="balanced",
        facial_hair="sideburns",
        hair_style="short_back",
        hat_style="straw_sunhat",
        hat_primary="#ECC454",
        hat_secondary="#6E3526",
        hat_accent="#DFB03E",
        torso_build="standard",
        tunic_hex="#F2EAD7",
        vest_hex=None,
        collar_hex="#F2EAD7",
        sleeve_hex="#F2EAD7",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#3B5E8C",
        boot_hex="#523A28",
        boot_cuff_hex="#694B34",
        neckerchief_hex="#C94636",
        apron_style="dungarees",
        apron_hex="#3B5E8C",
        tool_key="pitchfork",
    ),
    "villager_lumberjack": VillagerSpec(
        stem="villager_lumberjack",
        seed=604,
        skin_key="warm_peach",
        hair_key="walnut",
        face_shape="sturdy",
        facial_hair="full_beard",
        hair_style="short_back",
        hat_style="knit_toque",
        hat_primary="#38854D",
        hat_secondary="#296339",
        hat_accent="#D94436",
        torso_build="broad",
        tunic_hex="#8F2620",
        vest_hex="#C83B32",
        collar_hex="#4A3224",
        sleeve_hex="#D6483E",
        rolled_sleeves=False,
        puffed_sleeves=False,
        wrist_cuff_hex="#4A3224",
        trouser_hex="#543D2B",
        boot_hex="#3B291E",
        boot_cuff_hex="#4F3728",
        laced_boots=True,
        outfit_feature="woodsman_harness",
        tool_key="felling_axe",
    ),
    "villager_miner": VillagerSpec(
        stem="villager_miner",
        seed=605,
        skin_key="golden_olive",
        hair_key="espresso",
        face_shape="sturdy",
        facial_hair="boxed_beard",
        hair_style="short_back",
        hat_style="quarry_helmet",
        hat_primary="#5A4535",
        hat_secondary="#75838D",
        hat_accent=GOLD_BRIGHT,
        torso_build="broad",
        tunic_hex="#C98A35",
        vest_hex="#455768",
        collar_hex="#C98A35",
        sleeve_hex="#566B7E",
        rolled_sleeves=False,
        puffed_sleeves=False,
        wrist_cuff_hex="#3B281D",
        trouser_hex="#33404D",
        boot_hex="#2B2522",
        boot_cuff_hex="#3D342F",
        laced_boots=True,
        outfit_feature="quarry_pad",
        tool_key="pickaxe",
    ),
    "villager_hauler": VillagerSpec(
        stem="villager_hauler",
        seed=606,
        skin_key="rich_sienna",
        hair_key="espresso",
        face_shape="balanced",
        facial_hair="none",
        hair_style="curls_back",
        hat_style="bandana_cap",
        hat_primary="#2E8048",
        hat_secondary="#D99B38",
        hat_accent=GOLD_BRIGHT,
        torso_build="standard",
        tunic_hex="#EAE0C8",
        vest_hex="#368C50",
        collar_hex="#EAE0C8",
        sleeve_hex="#459E5E",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#5E4733",
        boot_hex="#3B2A1E",
        boot_cuff_hex="#543C2B",
        laced_boots=True,
        outfit_feature="porter_yoke",
    ),
    "villager_baker": VillagerSpec(
        stem="villager_baker",
        seed=607,
        skin_key="rosy_fair",
        hair_key="auburn",
        face_shape="balanced",
        facial_hair="mustache_curl",
        hair_style="curls_back",
        hat_style="baker_toque",
        hat_primary="#F4EFE4",
        hat_secondary="#E3DAC8",
        hat_accent=GOLD_BRIGHT,
        torso_build="stout",
        tunic_hex="#F3EDE0",
        vest_hex=None,
        collar_hex="#F3EDE0",
        sleeve_hex="#F3EDE0",
        rolled_sleeves=True,
        puffed_sleeves=True,
        wrist_cuff_hex=None,
        trouser_hex="#5C4432",
        boot_hex="#3D2B1F",
        boot_cuff_hex="#523A2A",
        neckerchief_hex="#C84E35",
        apron_style="wrap_towel",
        apron_hex="#EAE2D0",
        tool_key="baker_peel",
    ),
    "villager_shepherd": VillagerSpec(
        stem="villager_shepherd",
        seed=608,
        skin_key="warm_peach",
        hair_key="honey_blonde",
        face_shape="balanced",
        facial_hair="none",
        hair_style="curls_back",
        hat_style="wool_beret",
        hat_primary="#4E8C58",
        hat_secondary="#35683E",
        hat_accent=GOLD_BRIGHT,
        torso_build="standard",
        tunic_hex="#3F7D52",
        vest_hex="#EFE6D2",
        collar_hex="#CF853E",
        sleeve_hex="#488A5C",
        rolled_sleeves=False,
        puffed_sleeves=False,
        wrist_cuff_hex="#CF853E",
        trouser_hex="#5E4A36",
        boot_hex="#473324",
        boot_cuff_hex="#5E4430",
        laced_boots=True,
        outfit_feature="fleece_vest",
        tool_key="crook",
    ),
    "villager_sawyer": VillagerSpec(
        stem="villager_sawyer",
        seed=609,
        skin_key="sunlit_tan",
        hair_key="chestnut",
        face_shape="balanced",
        facial_hair="goatee",
        hair_style="short_back",
        hat_style="visor_cap",
        hat_primary="#2F6E48",
        hat_secondary="#215235",
        hat_accent="#422D1F",
        torso_build="standard",
        tunic_hex="#EFE5CE",
        vest_hex="#3C734E",
        collar_hex="#EFE5CE",
        sleeve_hex="#EFE5CE",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#544132",
        boot_hex="#38271D",
        boot_cuff_hex="#4D3628",
        apron_style="split_carpenter",
        apron_hex="#8F4E2C",
        apron_strap_hex="#59301A",
        tool_key="handsaw",
    ),
    "villager_stonemason": VillagerSpec(
        stem="villager_stonemason",
        seed=610,
        skin_key="golden_olive",
        hair_key="salt_pepper",
        face_shape="sturdy",
        facial_hair="full_beard",
        hair_style="short_back",
        hat_style="mason_skullcap",
        hat_primary="#785032",
        hat_secondary="#523520",
        hat_accent="#D4CFC4",
        torso_build="broad",
        tunic_hex="#54708A",
        vest_hex="#455E75",
        collar_hex="#6885A1",
        sleeve_hex="#63809C",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#43505C",
        boot_hex="#382B22",
        boot_cuff_hex="#4D3B2F",
        apron_style="heavy_hide",
        apron_hex="#D4CFC4",
        apron_strap_hex="#634229",
        tool_key="mallet",
        left_chisel=True,
    ),
    "villager_miller": VillagerSpec(
        stem="villager_miller",
        seed=611,
        skin_key="warm_peach",
        hair_key="sandy_brown",
        face_shape="balanced",
        facial_hair="sideburns",
        hair_style="short_back",
        hat_style="miller_cap",
        hat_primary="#EAE0CA",
        hat_secondary="#C4AF8A",
        hat_accent=GOLD_BRIGHT,
        torso_build="stout",
        tunic_hex="#DFC48C",
        vest_hex="#A36E3E",
        collar_hex="#F4EDE0",
        sleeve_hex="#EDE2CA",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#69533E",
        boot_hex="#453224",
        boot_cuff_hex="#5C4330",
        neckerchief_hex="#AD5A38",
        apron_style="bib",
        apron_hex="#F4EFE4",
        apron_strap_hex="#8C5E38",
        tool_key="grain_scoop",
    ),
    "villager_cook": VillagerSpec(
        stem="villager_cook",
        seed=612,
        skin_key="deep_umber",
        hair_key="espresso",
        face_shape="sturdy",
        facial_hair="braided_beard",
        hair_style="braided_tail",
        hat_style="bandana_cap",
        hat_primary="#A8382B",
        hat_secondary="#3B2922",
        hat_accent=GOLD_BRIGHT,
        torso_build="broad",
        tunic_hex="#B54234",
        vest_hex=None,
        collar_hex="#8F3024",
        sleeve_hex="#C44C3D",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#453428",
        boot_hex="#2E2119",
        boot_cuff_hex="#423025",
        apron_style="heavy_hide",
        apron_hex="#4A3123",
        apron_strap_hex="#2E1E15",
        tool_key="cook_fork",
    ),
    "villager_dairyman": VillagerSpec(
        stem="villager_dairyman",
        seed=613,
        skin_key="rosy_fair",
        hair_key="honey_blonde",
        face_shape="soft",
        facial_hair="none",
        hair_style="twin_braids",
        hat_style="dairy_kerchief",
        hat_primary="#F4EFE2",
        hat_secondary="#4A6E94",
        hat_accent=GOLD_BRIGHT,
        torso_build="feminine",
        tunic_hex="#F4EFE2",
        vest_hex="#486B8F",
        collar_hex="#F4EFE2",
        sleeve_hex="#F4EFE2",
        rolled_sleeves=True,
        puffed_sleeves=True,
        wrist_cuff_hex=None,
        trouser_hex="#3E5469",
        boot_hex="#3B2B20",
        boot_cuff_hex="#523C2D",
        apron_style="bib",
        apron_hex="#F5F2EA",
        apron_strap_hex="#4A6E94",
        tool_key="churn_paddle",
    ),
    "villager_weaver": VillagerSpec(
        stem="villager_weaver",
        seed=614,
        skin_key="golden_olive",
        hair_key="espresso",
        face_shape="soft",
        facial_hair="none",
        hair_style="nape_bun",
        hat_style="wool_beret",
        hat_primary="#A84635",
        hat_secondary="#2B666B",
        hat_accent=GOLD_BRIGHT,
        torso_build="feminine",
        tunic_hex="#2E6E73",
        vest_hex="#9E4B38",
        collar_hex="#EDE2CC",
        sleeve_hex="#EDE2CC",
        rolled_sleeves=False,
        puffed_sleeves=True,
        wrist_cuff_hex="#2E6E73",
        trouser_hex="#523E38",
        boot_hex="#3A291F",
        boot_cuff_hex="#523A2C",
        apron_style="half_weaver",
        apron_hex="#EADCC2",
        apron_strap_hex="#A84635",
        outfit_feature="weaver_sash",
        tool_key="weaver_shuttle",
    ),
    "villager_rancher": VillagerSpec(
        stem="villager_rancher",
        seed=615,
        skin_key="sunlit_tan",
        hair_key="walnut",
        face_shape="balanced",
        facial_hair="handlebar",
        hair_style="short_back",
        hat_style="ranch_hat",
        hat_primary="#9E6B3E",
        hat_secondary="#4F311C",
        hat_accent=GOLD_BRIGHT,
        torso_build="standard",
        tunic_hex="#DFC18D",
        vest_hex="#754627",
        collar_hex="#DFC18D",
        sleeve_hex="#DFC18D",
        rolled_sleeves=False,
        puffed_sleeves=False,
        wrist_cuff_hex="#5C3820",
        trouser_hex="#4F3D2D",
        boot_hex="#3D291C",
        boot_cuff_hex="#593C28",
        buckled_boots=True,
        neckerchief_hex="#B83D32",
        outfit_feature="rancher_belt",
        tool_key="feed_scoop",
    ),
    "villager_townsfolk_b": VillagerSpec(
        stem="villager_townsfolk_b",
        seed=616,
        skin_key="warm_peach",
        hair_key="auburn",
        face_shape="soft",
        facial_hair="none",
        hair_style="crown_braid_bun",
        hat_style="none",
        hat_primary="#558258",
        hat_secondary="#EFE6D2",
        hat_accent=GOLD_BRIGHT,
        torso_build="feminine",
        tunic_hex="#F2E9D5",
        vest_hex="#9E3B4E",
        collar_hex="#F2E9D5",
        sleeve_hex="#F2E9D5",
        rolled_sleeves=False,
        puffed_sleeves=True,
        wrist_cuff_hex="#9E3B4E",
        trouser_hex="#7D3242",
        boot_hex="#3D291E",
        boot_cuff_hex="#523729",
        ankle_skirt_hex="#7D3242",
        ankle_skirt_trim="#DFB95B",
        shawl_hex="#558258",
        shawl_trim_hex="#DFB95B",
        apron_style="homestead",
        apron_hex="#EFE6D2",
        apron_strap_hex="#558258",
    ),
    "villager_townsfolk_c": VillagerSpec(
        stem="villager_townsfolk_c",
        seed=617,
        skin_key="warm_peach",
        hair_key="elder_silver",
        face_shape="elder",
        facial_hair="elder_beard",
        hair_style="short_back",
        hat_style="tweed_flatcap",
        hat_primary="#785E45",
        hat_secondary="#54402E",
        hat_accent="#54402E",
        torso_build="stout",
        tunic_hex="#EDE3CC",
        vest_hex="#D49B38",
        collar_hex="#8A5A2E",
        sleeve_hex="#EDE3CC",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#4F3D2F",
        boot_hex="#3B2A1E",
        boot_cuff_hex="#523A2A",
        outfit_feature="elder_waistcoat",
    ),
    "villager_townsfolk_d": VillagerSpec(
        stem="villager_townsfolk_d",
        seed=618,
        skin_key="sunlit_tan",
        hair_key="chestnut",
        face_shape="lean",
        facial_hair="none",
        hair_style="tousled_full",
        hat_style="none",
        hat_primary="#467D8A",
        hat_secondary="#5C7D47",
        hat_accent=GOLD_BRIGHT,
        torso_build="lean",
        tunic_hex="#467D8A",
        vest_hex="#5C7D47",
        collar_hex="#5C7D47",
        sleeve_hex="#538D9B",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#594736",
        boot_hex="#473324",
        boot_cuff_hex="#614632",
        laced_boots=True,
        neckerchief_hex="#E3A83B",
        outfit_feature="messenger_bag",
    ),
    "villager_builder": VillagerSpec(
        stem="villager_builder",
        seed=619,
        skin_key="golden_olive",
        hair_key="walnut",
        face_shape="balanced",
        facial_hair="boxed_beard",
        hair_style="short_back",
        hat_style="bandana_cap",
        hat_primary="#3E5F7A",
        hat_secondary="#C98B32",
        hat_accent="pencil",
        torso_build="standard",
        tunic_hex="#DF9F3A",
        vest_hex="#6B452B",
        collar_hex="#DF9F3A",
        sleeve_hex="#E5A845",
        rolled_sleeves=True,
        puffed_sleeves=False,
        wrist_cuff_hex=None,
        trouser_hex="#485561",
        boot_hex="#3D2B1F",
        boot_cuff_hex="#573E2D",
        laced_boots=True,
        outfit_feature="carpenter_belt",
        tool_key="hammer",
    ),
}

OVERHAULED_VILLAGER_STEMS: tuple[str, ...] = tuple(VILLAGER_SPECS.keys())

OVERHAULED_TOOL_STEMS: tuple[str, ...] = (
    "tool_axe",
    "tool_pickaxe",
    "tool_shovel",
    "tool_watering_can",
    "tool_fishing_rod",
    "tool_hammer",
)


# ---------------------------------------------------------------------------
# 7. Public Villager, Swappable Tool & Carry-Fit Polish Entry Points
# ---------------------------------------------------------------------------


def build_villager_by_stem(out_dir: str, stem: str) -> AssetExportRecord:
    return _build_overhauled_villager(out_dir, VILLAGER_SPECS[stem])


def build_villager_mayor(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_mayor")


def build_villager_idle(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_idle")


def build_villager_farmer(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_farmer")


def build_villager_lumberjack(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_lumberjack")


def build_villager_miner(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_miner")


def build_villager_hauler(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_hauler")


def build_villager_baker(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_baker")


def build_villager_shepherd(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_shepherd")


def build_villager_sawyer(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_sawyer")


def build_villager_stonemason(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_stonemason")


def build_villager_miller(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_miller")


def build_villager_cook(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_cook")


def build_villager_dairyman(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_dairyman")


def build_villager_weaver(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_weaver")


def build_villager_rancher(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_rancher")


def build_villager_townsfolk_b(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_townsfolk_b")


def build_villager_townsfolk_c(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_townsfolk_c")


def build_villager_townsfolk_d(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_townsfolk_d")


def build_villager_builder(out_dir: str) -> AssetExportRecord:
    return build_villager_by_stem(out_dir, "villager_builder")


def _export_standalone_tool(
    out_dir: str,
    stem: str,
    obj_name: str,
    seed: int,
    geom_fn: Callable[[PartBuilder], None],
) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=seed)
    geom_fn(pb)
    pb.to_object(obj_name, smooth_angle_deg=SMOOTH_TOOL_DEG, bake_ground_ao=False)
    return export_glb_and_record(out_dir, stem, "tool")


def build_tool_axe(out_dir: str) -> AssetExportRecord:
    return _export_standalone_tool(out_dir, "tool_axe", "Tool_Axe", 631, _add_tool_axe_geom)


def build_tool_pickaxe(out_dir: str) -> AssetExportRecord:
    return _export_standalone_tool(out_dir, "tool_pickaxe", "Tool_Pickaxe", 632, _add_tool_pickaxe_geom)


def build_tool_shovel(out_dir: str) -> AssetExportRecord:
    return _export_standalone_tool(out_dir, "tool_shovel", "Tool_Shovel", 633, _add_tool_shovel_geom)


def build_tool_watering_can(out_dir: str) -> AssetExportRecord:
    return _export_standalone_tool(out_dir, "tool_watering_can", "Tool_WateringCan", 634, _add_tool_watering_can_geom)


def build_tool_fishing_rod(out_dir: str) -> AssetExportRecord:
    return _export_standalone_tool(out_dir, "tool_fishing_rod", "Tool_FishingRod", 635, _add_tool_fishing_rod_geom)


def build_tool_hammer(out_dir: str) -> AssetExportRecord:
    return _export_standalone_tool(out_dir, "tool_hammer", "Tool_Hammer", 636, _add_tool_hammer_geom)


TOOL_EXPORT_FNS: dict[str, Callable[[str], AssetExportRecord]] = {
    "tool_axe": build_tool_axe,
    "tool_pickaxe": build_tool_pickaxe,
    "tool_shovel": build_tool_shovel,
    "tool_watering_can": build_tool_watering_can,
    "tool_fishing_rod": build_tool_fishing_rod,
    "tool_hammer": build_tool_hammer,
}


def build_carry_cloth_bolt_fitted(out_dir: str) -> AssetExportRecord:
    """
    Polished `carry_cloth_bolt.glb` aligned across the arms (`X` axis, `yaw_deg=0.0`) so it sits
    snugly in `Carry_Socket (0.0, -0.28, 0.24)` without poking backward into the villager's chest!
    """
    from v1_artisan_workshops import HOMESPUN_BOLT_PALETTE, HOMESPUN_FLAX, HOMESPUN_RUSSET
    from v1_storages import _add_woven_cloth_bolt

    clear_scene()
    pb = PartBuilder(seed=8208)
    _add_woven_cloth_bolt(pb, 0.0, -0.068, 0.0, color_hex=HOMESPUN_BOLT_PALETTE[0], yaw_deg=0.0, length=0.38, r=0.068)
    _add_woven_cloth_bolt(pb, 0.0, 0.068, 0.0, color_hex=HOMESPUN_RUSSET, yaw_deg=0.0, length=0.38, r=0.068)
    _add_woven_cloth_bolt(pb, 0.0, 0.0, 0.122, color_hex=HOMESPUN_FLAX, yaw_deg=0.0, length=0.36, r=0.064)
    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("Carry_carry_cloth_bolt", smooth_angle_deg=36.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "carry_cloth_bolt", "carry")


def build_carry_stone_fitted(out_dir: str) -> AssetExportRecord:
    """
    Polished `carry_stone.glb` tucked to `±0.145u` depth so raw boulders cradle snugly against
    the chest at `Carry_Socket (0.0, -0.28, 0.24)` with zero sternum clipping.
    """
    from canonical_goods import RAW_BOULDER_TONES, add_universal_raw_boulder

    clear_scene()
    pb = PartBuilder(seed=522)
    add_universal_raw_boulder(
        pb,
        -0.055,
        -0.010,
        0.0,
        radius=0.142,
        yaw_deg=18.0,
        shape_idx=0,
        hex_color=RAW_BOULDER_TONES[0],
        mat_name="Mat_Prop_CarryStone",
    )
    add_universal_raw_boulder(
        pb,
        0.105,
        0.015,
        0.0,
        radius=0.108,
        yaw_deg=-42.0,
        shape_idx=2,
        hex_color=RAW_BOULDER_TONES[2],
        mat_name="Mat_Prop_CarryStone",
    )
    for v in pb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    pb.to_object("Carry_Stone", smooth_angle_deg=68.0, bake_ground_ao=False)
    return export_glb_and_record(out_dir, "carry_stone", "carry")


def build_v1_villagers_overhaul(
    out_dir: str,
    only_stems: set[str] | None = None,
) -> list[AssetExportRecord]:
    """Exports all 19 overhauled villagers, 6 swappable tools, and 2 Carry_Socket-fitted carry props."""
    records: list[AssetExportRecord] = []
    for stem in OVERHAULED_VILLAGER_STEMS:
        if only_stems is None or stem in only_stems:
            records.append(build_villager_by_stem(out_dir, stem))
    for t_stem, fn in TOOL_EXPORT_FNS.items():
        if only_stems is None or t_stem in only_stems:
            records.append(fn(out_dir))
    if only_stems is None or "carry_cloth_bolt" in only_stems:
        records.append(build_carry_cloth_bolt_fitted(out_dir))
    if only_stems is None or "carry_stone" in only_stems:
        records.append(build_carry_stone_fitted(out_dir))
    return records
