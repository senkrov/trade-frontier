"""
Trade Frontier — Universal 1:1 Canonical 7-Good Prop Library & Isolated Stockpile Helpers
(`tools/blender/canonical_goods.py`)

Single source of truth for ALL 7 economy material props across:
  1. Producer & Workshop output piles (`Stock_Primary_1..4`, `T1..T5`)
  2. Central Storage open-air yards (`Stock_Primary_1..4` & `Stock_Secondary_1..4`, `T1..T5`)
  3. Villager arm carry loads (`carry_*.glb`)

Universal 7-Good Visual Grammar:
  - WOOD:          Round chestnut-bark timber logs with bright pale-cream cut end-grain discs.
  - RAW STONE:     Organic planar-faceted natural cool-grey boulders clustered in natural rock mounds (zero brick walls!).
  - WHEAT:         Blocky rectangular golden-straw bales bound by twin warm hemp strings/twine.
  - MILLED LUMBER: Planed warm golden-honey sawn board bundles bound by twin dark binding straps.
  - CUT STONE:     Crisp beveled warm ivory-limestone dressed masonry blocks with chiseled face panels.
  - WOOL:          Fluffy cloud-tufted cream shearling fleece bundles cinched roundly at the waist with a recessed braided hemp cord (zero protruding box corners!).
  - FOOD:          Plump golden-crust scored artisan loaves with diagonal pale bake-slashes on oak trays.

Each `Stock_*` stage MUST live in its own isolated `PartBuilder` (`bake_ground_ao=False`)
so `kit.py`'s 24-ray BVHTree cavity AO NEVER bakes ghost shadows onto empty ground pads.
"""

from __future__ import annotations

import math
from typing import Sequence

from mathutils import Matrix, Vector

from kit import PartBuilder

# ---------------------------------------------------------------------------
# Universal 7-Good Color Palettes
# ---------------------------------------------------------------------------

WOOD_BARK_TONES = ("#8E5A34", "#A26A3E", "#7C4D2B", "#AF7648")
WOOD_CUT_END = "#EED29E"

# Cool natural blue-grey granite/slate boulders (contrasts against warm earth & pale ivory Cut Stone)
RAW_BOULDER_TONES = ("#7A8691", "#8C98A3", "#68737E", "#98A4AF", "#5D6872")
STONE_RAW_TONES = RAW_BOULDER_TONES
SPLIT_STONE_TONES = RAW_BOULDER_TONES

# Warm pale ivory-limestone dressed masonry blocks
CUT_STONE_TONES = ("#E4DFD4", "#D8D2C6", "#ECE7DD", "#CCC5B8")
CUT_STONE_PANEL_HEX = "#EFECE3"

# Blocky rectangular golden-straw wheat bales + twin warm hemp strings
HAY_BALE_TONES = ("#F2C74B", "#E6B63C", "#F8D463", "#DBA731")
WHEAT_GOLD = HAY_BALE_TONES[0]
WHEAT_GOLD_SHADE = HAY_BALE_TONES[1]
WHEAT_SACK_CREAM = "#F0E6D0"
WHEAT_SACK_OAT = "#E4D6BA"
HAY_TWINE_TIMBER = "#8C5A30"
TWINE_LIGHT = "#C89B62"

# Planed warm honey-cedar sawn lumber planks + twin dark straps
LUMBER_PLANKS = ("#E6BA6C", "#DBA95A", "#F0C67A", "#D29E4E")
STRAP_DARK = "#5E3820"
ROPE_WARM = "#9E6B3B"

# Fluffy cloud-tufted cream wool fleece + warm recessed hemp cinch cord
WOOL_PUFF_TONES = ("#FAF6EC", "#F3EDE0", "#ECE4D3", "#FCF9F2")
WOOL_CREAM = WOOL_PUFF_TONES[0]
WOOL_SHADE = WOOL_PUFF_TONES[1]

# Crusty golden artisan bread loaves
LOAF_CRUST = "#D8923E"
LOAF_TOP = "#EAB660"
LOAF_SLASH = "#FAE0A8"
TRAY_WOOD = "#86522D"


# ---------------------------------------------------------------------------
# 1. WOOD — Universal Round Bark Timber Log (`add_universal_wood_log`)
# ---------------------------------------------------------------------------


def add_universal_wood_log(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    length: float = 0.84,
    r: float = 0.082,
    bark_hex: str | None = None,
    mat_bark: str = "Mat_Prop_Log",
    mat_end: str = "Mat_Prop_LogEnd",
) -> None:
    """Universal 8-sided round chestnut-bark timber log resting on `z0` with bright cut end-grain discs."""
    col = bark_hex or WOOD_BARK_TONES[pb.rng.randrange(len(WOOD_BARK_TONES))]
    rad = math.radians(yaw_deg)
    dx = math.cos(rad) * (length * 0.5 + 0.004)
    dy = math.sin(rad) * (length * 0.5 + 0.004)
    pb.add_frustum(
        (x, y, z0 + r),
        r_bottom=r * 1.03,
        r_top=r * 0.97,
        height=length,
        sides=8,
        mat_name=mat_bark,
        hex_color=col,
        rot_deg=(0.0, 90.0, yaw_deg),
        bevel=0.006,
        jitter=0.008,
    )
    for sgn in (-1.0, 1.0):
        pb.add_frustum(
            (x + sgn * dx, y + sgn * dy, z0 + r),
            r_bottom=r * 0.83,
            r_top=r * 0.83,
            height=0.012,
            sides=8,
            mat_name=mat_end,
            hex_color=WOOD_CUT_END,
            rot_deg=(0.0, 90.0, yaw_deg),
        )


def add_wood_billet(
    pb: PartBuilder,
    x: float,
    y: float,
    z: float,
    yaw_deg: float = 0.0,
    length: float = 0.42,
    r: float = 0.058,
    bark_hex: str | None = None,
) -> None:
    """Compact villager-carry scale universal round timber log (`0.42u` long, `r=0.058u`)."""
    add_universal_wood_log(
        pb,
        x,
        y,
        z,
        yaw_deg=yaw_deg,
        length=length,
        r=r,
        bark_hex=bark_hex,
        mat_bark="Mat_Prop_CarryWood",
        mat_end="Mat_Prop_CarryWood",
    )


def add_yard_timber_log(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    length: float = 0.86,
    r: float = 0.086,
    bark_hex: str | None = None,
) -> None:
    """Yard-scale universal round timber log."""
    add_universal_wood_log(pb, x, y, z0, yaw_deg=yaw_deg, length=length, r=r, bark_hex=bark_hex)


# ---------------------------------------------------------------------------
# 2. RAW STONE — Universal Planar-Faceted Natural Grey Boulder (`add_universal_raw_boulder`)
# ---------------------------------------------------------------------------

# 5 deterministic natural rock polyhedron presets: (aspect_x, aspect_y, aspect_z, crest_dx, crest_dy, ring_profile)
_BOULDER_PRESETS: tuple[
    tuple[float, float, float, float, float, tuple[float, ...]], ...
] = (
    (1.14, 0.94, 0.82, -0.14, 0.08, (1.04, 0.90, 1.10, 0.95, 1.08, 0.88, 1.02)),
    (1.02, 1.12, 0.88, 0.12, -0.10, (0.94, 1.12, 0.92, 1.08, 0.89, 1.06, 0.98)),
    (1.20, 0.88, 0.76, 0.16, 0.06, (1.10, 0.92, 1.04, 0.86, 1.12, 0.94, 0.96)),
    (0.96, 1.04, 0.92, -0.08, -0.14, (1.06, 0.95, 0.90, 1.12, 0.98, 0.88, 1.08)),
    (1.10, 1.00, 0.80, 0.06, 0.14, (0.92, 1.08, 1.02, 0.88, 1.06, 1.10, 0.91)),
)


def add_universal_raw_boulder(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    radius: float = 0.19,
    height_scale: float = 1.0,
    yaw_deg: float = 0.0,
    tilt_deg: float = 0.0,
    shape_idx: int | None = None,
    hex_color: str | None = None,
    mat_name: str = "Mat_Prop_Stone",
) -> None:
    """
    Universal organic planar-faceted natural grey boulder (`30` triangles, closed manifold).
    Uses flat per-face normals / crisp chiseled rock planes matching the HUD stone icon —
    ZERO rectangular brick boxes!
    """
    s_idx = (pb.rng.randrange(len(_BOULDER_PRESETS)) if shape_idx is None else shape_idx) % len(_BOULDER_PRESETS)
    ax, ay, az, cdx, cdy, prof = _BOULDER_PRESETS[s_idx]
    col = hex_color or RAW_BOULDER_TONES[(s_idx + pb.rng.randrange(len(RAW_BOULDER_TONES))) % len(RAW_BOULDER_TONES)]

    rx = radius * ax
    ry = radius * ay
    h = radius * 1.42 * az * height_scale

    rot_m = (
        Matrix.Rotation(math.radians(yaw_deg), 4, "Z")
        @ Matrix.Rotation(math.radians(tilt_deg), 4, "X")
    )
    origin = Vector((x, y, z0))

    def _pt(lx: float, ly: float, lz: float) -> Vector:
        v = rot_m @ Vector((lx, ly, lz))
        # Clamp bottom slightly so tilted boulders never float above z0
        return Vector((origin.x + v.x, origin.y + v.y, max(z0 - 0.008, origin.z + v.z)))

    n_seg = 7
    base_ring = []
    belly_ring = []
    shoulder_ring = []
    for i in range(n_seg):
        a0 = (i / n_seg) * math.tau
        a1 = ((i + 0.38) / n_seg) * math.tau
        a2 = ((i + 0.72) / n_seg) * math.tau
        p0 = prof[i % n_seg]
        p1 = prof[(i + 2) % n_seg]
        p2 = prof[(i + 4) % n_seg]

        base_ring.append(_pt(math.cos(a0) * rx * 0.78 * p0, math.sin(a0) * ry * 0.78 * p0, 0.0))
        belly_ring.append(_pt(math.cos(a1) * rx * 1.02 * p1, math.sin(a1) * ry * 1.02 * p1, h * 0.36))
        shoulder_ring.append(
            _pt(
                cdx * rx * 0.45 + math.cos(a2) * rx * 0.64 * p2,
                cdy * ry * 0.45 + math.sin(a2) * ry * 0.64 * p2,
                h * 0.76,
            )
        )

    apex = _pt(cdx * rx * 0.65, cdy * ry * 0.65, h)
    bot_center = _pt(0.0, 0.0, 0.0)

    midx = pb._mat_idx(mat_name)
    # Build individual faceted triangles with split vertices per facet or crisp per-facet slight tonal shift
    # so even under 30-38° smooth_angle_deg on the parent PartBuilder, every rock facet stays razor-crisp!
    tri_specs: list[tuple[Vector, Vector, Vector, float]] = []
    for i in range(n_seg):
        ni = (i + 1) % n_seg
        # Bottom cap
        tri_specs.append((bot_center, base_ring[ni], base_ring[i], -0.015))
        # Lower skirt facets (base -> belly)
        tri_specs.append((base_ring[i], base_ring[ni], belly_ring[i], -0.008))
        tri_specs.append((base_ring[ni], belly_ring[ni], belly_ring[i], 0.004))
        # Mid rock facets (belly -> shoulder)
        tri_specs.append((belly_ring[i], belly_ring[ni], shoulder_ring[i], 0.010))
        tri_specs.append((belly_ring[ni], shoulder_ring[ni], shoulder_ring[i], -0.004))
        # Upper crown facets (shoulder -> apex)
        tri_specs.append((shoulder_ring[i], shoulder_ring[ni], apex, 0.016))

    # Detached vertices per planar facet guarantees 100% crisp chiseled rock planes regardless of object smooth_angle_deg!
    for p_a, p_b, p_c, shade_j in tri_specs:
        va = pb.bm.verts.new(p_a)
        vb = pb.bm.verts.new(p_b)
        vc = pb.bm.verts.new(p_c)
        try:
            f = pb.bm.faces.new((va, vb, vc))
        except ValueError:
            continue
        f.material_index = midx
        f[pb.color_layer] = pb._color_id(col, jitter=0.012 + abs(shade_j) * 0.3)
        f.normal_update()


def add_universal_raw_boulder_cluster(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float = 0.014,
    *,
    scale: float = 1.0,
    seed_offset: int = 0,
    mat_name: str = "Mat_Prop_Stone",
) -> None:
    """Natural 6-boulder quarried rock mound (`4` base boulders + `2` nestled upper boulders, ~180 tris)."""
    s = scale
    specs = (
        (-0.18 * s, -0.12 * s, 0.00 * s, 0.195 * s, 0.96, 18.0, 4.0, 0),
        (0.19 * s, -0.11 * s, 0.00 * s, 0.185 * s, 1.02, -34.0, -3.0, 1),
        (-0.15 * s, 0.15 * s, 0.00 * s, 0.190 * s, 0.94, 72.0, 3.0, 2),
        (0.17 * s, 0.14 * s, 0.00 * s, 0.180 * s, 0.98, 128.0, -4.0, 3),
        (-0.06 * s, -0.01 * s, 0.155 * s, 0.170 * s, 1.04, -62.0, 6.0, 4),
        (0.11 * s, 0.03 * s, 0.145 * s, 0.155 * s, 0.98, 44.0, -5.0, 1),
    )
    for ox, oy, oz, rad, hsc, yaw, tilt, si in specs:
        add_universal_raw_boulder(
            pb,
            cx + ox,
            cy + oy,
            z0 + oz,
            radius=rad,
            height_scale=hsc,
            yaw_deg=yaw + seed_offset * 23.0,
            tilt_deg=tilt,
            shape_idx=si + seed_offset,
            hex_color=RAW_BOULDER_TONES[(si + seed_offset) % len(RAW_BOULDER_TONES)],
            mat_name=mat_name,
        )


def add_split_stone_block(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    sx: float,
    sy: float,
    sz: float,
    *,
    yaw_deg: float = 0.0,
    hex_color: str | None = None,
    mat_name: str = "Mat_Prop_Stone",
    bevel: float = 0.019,
    jitter: float = 0.010,
) -> None:
    """Universal raw stone unit: maps legacy rectangular split-stone calls to a natural faceted boulder of matching footprint."""
    rad = max(0.08, min(sx, sy) * 0.52)
    hsc = max(0.68, min(1.32, sz / max(0.08, rad * 1.20)))
    add_universal_raw_boulder(
        pb,
        x,
        y,
        z0,
        radius=rad,
        height_scale=hsc,
        yaw_deg=yaw_deg,
        hex_color=hex_color,
        mat_name=mat_name,
    )


def add_running_bond_split_stone_stack(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float = 0.014,
    *,
    seed_offset: int = 0,
    scale: float = 1.0,
) -> None:
    """Universal raw stone pile (replaces legacy 3-course brick stack with a natural 6-boulder mound)."""
    add_universal_raw_boulder_cluster(pb, cx, cy, z0, scale=scale, seed_offset=seed_offset)


def add_raw_stone_chunk(
    pb: PartBuilder,
    x: float,
    y: float,
    z: float,
    yaw_deg: float = 0.0,
    r: float = 0.12,
    hex_color: str | None = None,
) -> None:
    """Compact villager-carry scale universal faceted boulder."""
    add_universal_raw_boulder(
        pb,
        x,
        y,
        z,
        radius=r * 1.15,
        yaw_deg=yaw_deg,
        hex_color=hex_color,
        mat_name="Mat_Prop_CarryStone",
    )


def add_yard_stone_block(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    r: float = 0.185,
    height: float | None = None,
    hex_color: str | None = None,
) -> None:
    """Yard-scale universal faceted raw boulder."""
    hsc = 1.0 if height is None else max(0.72, min(1.28, height / max(0.08, r * 1.18)))
    add_universal_raw_boulder(pb, x, y, z0, radius=r, height_scale=hsc, yaw_deg=yaw_deg, hex_color=hex_color)


# ---------------------------------------------------------------------------
# 3. CUT STONE — Universal Crisp Beveled Pale-Limestone Dressed Block (`add_universal_cut_stone_block`)
# ---------------------------------------------------------------------------


def add_universal_cut_stone_block(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    sx: float = 0.36,
    sy: float = 0.23,
    sz: float = 0.18,
    hex_color: str | None = None,
    mat_name: str = "Mat_Arch_Stone",
) -> None:
    """
    Universal crisp beveled warm ivory-limestone dressed masonry block with chiseled top/front
    drafted margin relief so Cut Stone reads immediately as crafted architectural ashlar.
    """
    col = hex_color or CUT_STONE_TONES[pb.rng.randrange(len(CUT_STONE_TONES))]
    rot = (0.0, 0.0, yaw_deg)
    pb.add_box(
        (x, y, z0 + sz * 0.5),
        (sx, sy, sz),
        mat_name,
        col,
        rot_deg=rot,
        bevel=min(0.022, min(sx, sy, sz) * 0.13),
        jitter=0.006,
    )
    # Subtle raised drafted top boss panel (12 tris, crisp masonry signature!)
    pb.add_box(
        (x, y, z0 + sz + 0.005),
        (sx * 0.78, sy * 0.72, 0.012),
        mat_name,
        CUT_STONE_PANEL_HEX,
        rot_deg=rot,
        bevel=0.004,
    )


def add_cut_stone_ashlar(
    pb: PartBuilder,
    x: float,
    y: float,
    z: float,
    yaw_deg: float = 0.0,
    hex_color: str | None = None,
) -> None:
    """Villager-carry scale universal dressed pale-limestone ashlar block (`0.29u x 0.19u x 0.155u`)."""
    add_universal_cut_stone_block(
        pb,
        x,
        y,
        z,
        yaw_deg=yaw_deg,
        sx=0.29,
        sy=0.19,
        sz=0.155,
        hex_color=hex_color,
    )


def add_yard_cut_ashlar(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    sx: float = 0.36,
    sy: float = 0.23,
    sz: float = 0.185,
    hex_color: str | None = None,
) -> None:
    """Yard-scale universal dressed pale-limestone ashlar block."""
    add_universal_cut_stone_block(pb, x, y, z0, yaw_deg=yaw_deg, sx=sx, sy=sy, sz=sz, hex_color=hex_color)


# ---------------------------------------------------------------------------
# 4. WHEAT — Universal Blocky Rectangular Golden Bale w/ Twin Strings (`add_universal_wheat_bale`)
# ---------------------------------------------------------------------------


def add_universal_wheat_bale(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    length: float = 0.44,
    width: float = 0.25,
    height: float = 0.22,
    yaw_deg: float = 0.0,
    tilt_deg: float = 0.0,
    color_idx: int = 0,
    mat_wheat: str = "Mat_Prop_Wheat",
) -> None:
    """
    Universal blocky rectangular golden-straw bale (`0.44u x 0.25u x 0.22u` default)
    bound cleanly by twin warm hemp strings/twine wrapping around the bale.
    """
    cz = z0 + height * 0.5
    bale_col = HAY_BALE_TONES[color_idx % len(HAY_BALE_TONES)]
    bale_end = HAY_BALE_TONES[(color_idx + 1) % len(HAY_BALE_TONES)]
    rot = (0.0, tilt_deg, yaw_deg)
    pb.add_box(
        (cx, cy, cz),
        (length, width, height),
        mat_wheat,
        bale_col,
        rot_deg=rot,
        bevel=min(0.024, min(width, height) * 0.13),
    )
    rad = math.radians(yaw_deg)
    ux, uy = math.cos(rad), math.sin(rad)
    twine_t = max(0.024, length * 0.072)
    for sign in (-1.0, 1.0):
        bx = cx + ux * (sign * length * 0.26)
        by = cy + uy * (sign * length * 0.26)
        pb.add_box(
            (bx, by, cz),
            (twine_t, width + 0.018, height + 0.018),
            "Mat_Prop_Rope",
            HAY_TWINE_TIMBER,
            rot_deg=rot,
            bevel=0.004,
        )
        ex = cx + ux * (sign * length * 0.485)
        ey = cy + uy * (sign * length * 0.485)
        pb.add_box(
            (ex, ey, cz),
            (0.032, width * 0.86, height * 0.84),
            mat_wheat,
            bale_end,
            rot_deg=rot,
            bevel=0.010,
        )


def add_yard_hay_bale(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    *,
    length: float = 0.44,
    width: float = 0.25,
    height: float = 0.22,
    yaw_deg: float = 0.0,
    tilt_deg: float = 0.0,
    color_idx: int = 0,
) -> None:
    """Yard-scale universal rectangular golden wheat/hay bale with twin strings."""
    add_universal_wheat_bale(
        pb,
        cx,
        cy,
        z0,
        length=length,
        width=width,
        height=height,
        yaw_deg=yaw_deg,
        tilt_deg=tilt_deg,
        color_idx=color_idx,
    )


def add_wheat_sheaf_sack(
    pb: PartBuilder,
    x: float,
    y: float,
    z: float,
    yaw_deg: float = 0.0,
    as_sack: bool = False,
) -> None:
    """Universalized to the rectangular golden wheat bale with twin strings (legacy alias)."""
    _ = as_sack
    add_universal_wheat_bale(
        pb,
        x,
        y,
        z,
        length=0.36,
        width=0.22,
        height=0.19,
        yaw_deg=yaw_deg,
        mat_wheat="Mat_Prop_CarryWheat",
    )


def add_yard_grain_sack(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    scale: float = 1.0,
) -> None:
    """Universalized to the rectangular golden wheat bale with twin strings."""
    add_universal_wheat_bale(
        pb,
        x,
        y,
        z0,
        length=0.42 * scale,
        width=0.24 * scale,
        height=0.21 * scale,
        yaw_deg=yaw_deg,
    )


# ---------------------------------------------------------------------------
# 5. MILLED LUMBER — Universal Twin-Strapped Planed Plank Bundle (`add_universal_lumber_bundle`)
# ---------------------------------------------------------------------------


def add_universal_lumber_bundle(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    length: float = 0.68,
    width: float = 0.28,
    planks: int = 3,
    plank_h: float = 0.046,
) -> None:
    """Universal stack of planed warm honey-cedar sawn boards bound by twin dark straps."""
    step_z = plank_h * 1.14
    for i in range(planks):
        pb.add_box(
            (x, y, z0 + plank_h * 0.5 + i * step_z),
            (length, width, plank_h),
            "Mat_Prop_Wood",
            LUMBER_PLANKS[i % len(LUMBER_PLANKS)],
            rot_deg=(0.0, 0.0, yaw_deg),
            bevel=0.006,
            jitter=0.006,
        )
    total_h = (planks - 1) * step_z + plank_h + 0.012
    rad = math.radians(yaw_deg)
    strap_w = max(0.034, length * 0.062)
    for sx in (-length * 0.26, length * 0.26):
        pb.add_box(
            (x + math.cos(rad) * sx, y + math.sin(rad) * sx, z0 + total_h * 0.5),
            (strap_w, width + 0.018, total_h),
            "Mat_Prop_Rope",
            STRAP_DARK,
            rot_deg=(0.0, 0.0, yaw_deg),
            bevel=0.005,
        )


def add_milled_lumber_bundle(
    pb: PartBuilder,
    x: float,
    y: float,
    z: float,
    yaw_deg: float = 0.0,
) -> None:
    """Villager-carry scale universal twin-strapped planed lumber bundle (`0.44u x 0.20u`)."""
    add_universal_lumber_bundle(pb, x, y, z, yaw_deg=yaw_deg, length=0.44, width=0.20, planks=3, plank_h=0.036)


def add_yard_lumber_stack(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    length: float = 0.68,
    width: float = 0.28,
    planks: int = 3,
) -> None:
    """Yard-scale universal twin-strapped planed lumber bundle."""
    add_universal_lumber_bundle(pb, x, y, z0, yaw_deg=yaw_deg, length=length, width=width, planks=planks)


# ---------------------------------------------------------------------------
# 6. WOOL — Universal Fluffy Cloud-Tufted Cinched Fleece Bundle (`add_universal_wool_bundle`)
# ---------------------------------------------------------------------------


def add_universal_wool_bundle(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    scale: float = 1.0,
    detailed: bool = True,
) -> None:
    """
    Universal fluffy cloud-tufted cream shearling fleece bundle cinched cleanly around the
    recessed waist with a round braided hemp cord (ZERO flat boxes, ZERO protruding corners!).
    Matches our live sheep's fluffy cream wool aesthetic.
    """
    s = scale
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def _lxy(lx: float, ly: float) -> tuple[float, float]:
        return (x + ca * lx - sa * ly, y + sa * lx + ca * ly)

    # 1. Twin main pillowy bolsters bulging out on Left (-X) and Right (+X) of the waist cinch
    bolster_z = z0 + 0.118 * s
    u_main = 10 if detailed else 7
    v_main = 6 if detailed else 4
    for idx_b, sgn in enumerate((-1.0, 1.0)):
        bx, by = _lxy(sgn * 0.090 * s, 0.0)
        pb.add_smooth_ellipsoid(
            (bx, by, bolster_z),
            (0.118 * s, 0.146 * s, 0.124 * s),
            "Mat_Prop_Wool",
            WOOL_PUFF_TONES[idx_b % len(WOOL_PUFF_TONES)],
            u_segs=u_main,
            v_segs=v_main,
            rot_deg=(0.0, 0.0, yaw_deg),
            flatten_bottom=0.26,
            wobble=0.0,
            jitter=0.003,
        )

    # 2. Four plump overlapping cloud-tuft puffs crowning both bolsters for a soft shearling cloud silhouette
    tuft_specs = (
        (-0.102, 0.044, 0.184, 0.082, 0.088, 0.072, 0),
        (-0.108, -0.046, 0.180, 0.080, 0.086, 0.070, 3),
        (0.102, -0.044, 0.184, 0.082, 0.088, 0.072, 3),
        (0.108, 0.046, 0.180, 0.080, 0.086, 0.070, 1),
    )
    u_tuft = 8 if detailed else 6
    v_tuft = 5 if detailed else 4
    for lx, ly, lz, rx, ry, rz, ci in tuft_specs:
        tx, ty = _lxy(lx * s, ly * s)
        pb.add_smooth_ellipsoid(
            (tx, ty, z0 + lz * s),
            (rx * s, ry * s, rz * s),
            "Mat_Prop_Wool",
            WOOL_PUFF_TONES[ci % len(WOOL_PUFF_TONES)],
            u_segs=u_tuft,
            v_segs=v_tuft,
            rot_deg=(0.0, 0.0, yaw_deg),
            wobble=0.0,
            jitter=0.003,
        )

    # 3. Recessed round braided hemp cinch cord tucked cleanly inside the waist valley (r=0.114 < 0.146 bolster!)
    cord_r = 0.114 * s
    cord_rings = ((-0.012 * s, ROPE_WARM), (0.012 * s, TWINE_LIGHT)) if detailed else ((0.0, ROPE_WARM),)
    for cord_off, cord_hex in cord_rings:
        cx_c, cy_c = _lxy(cord_off, 0.0)
        pb.add_frustum(
            (cx_c, cy_c, z0 + 0.120 * s),
            r_bottom=cord_r,
            r_top=cord_r,
            height=(0.022 if detailed else 0.034) * s,
            sides=12 if detailed else 9,
            mat_name="Mat_Prop_Rope",
            hex_color=cord_hex,
            rot_deg=(0.0, 90.0, yaw_deg),
            scale_xy=(0.88, 1.02),
        )
    # Cute round tied hemp knot nestled on top-front of the waist crease
    kx, ky = _lxy(0.0, -0.094 * s)
    pb.add_smooth_ellipsoid(
        (kx, ky, z0 + 0.182 * s),
        (0.026 * s, 0.024 * s, 0.022 * s),
        "Mat_Prop_Rope",
        ROPE_WARM,
        u_segs=7,
        v_segs=4,
        rot_deg=(0.0, 0.0, yaw_deg),
    )


def add_wool_fleece_bale(
    pb: PartBuilder,
    x: float,
    y: float,
    z: float,
    yaw_deg: float = 0.0,
) -> None:
    """Villager-carry scale universal fluffy cloud-tufted cinched fleece bundle."""
    add_universal_wool_bundle(pb, x, y, z, yaw_deg=yaw_deg, scale=0.82, detailed=True)


def add_yard_wool_bale(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    scale: float = 1.0,
) -> None:
    """Yard-scale universal fluffy cloud-tufted cinched fleece bundle."""
    add_universal_wool_bundle(pb, x, y, z0, yaw_deg=yaw_deg, scale=scale, detailed=False)


# ---------------------------------------------------------------------------
# 7. FOOD — Universal Scored Golden Artisan Bread Loaves & Tray
# ---------------------------------------------------------------------------


def add_universal_bread_loaf(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    scale: float = 1.0,
    crust_hex: str = LOAF_TOP,
) -> None:
    """Single plump golden-crust scored artisan loaf resting on `z0`."""
    s = scale
    pb.add_smooth_ellipsoid(
        (x, y, z0 + 0.056 * s),
        (0.084 * s, 0.108 * s, 0.064 * s),
        "Mat_Prop_Wood",
        crust_hex,
        u_segs=9,
        v_segs=5,
        rot_deg=(0.0, 0.0, yaw_deg),
        flatten_bottom=0.45,
    )
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    for off_y in (-0.024 * s, 0.024 * s):
        sx = x - sa * off_y
        sy = y + ca * off_y
        pb.add_smooth_ellipsoid(
            (sx, sy, z0 + 0.112 * s),
            (0.044 * s, 0.013 * s, 0.010 * s),
            "Mat_Prop_Wood",
            LOAF_SLASH,
            u_segs=6,
            v_segs=4,
            rot_deg=(0.0, 0.0, yaw_deg + 24.0),
        )


def add_baked_loaves_tray(
    pb: PartBuilder,
    x: float,
    y: float,
    z: float,
    yaw_deg: float = 0.0,
) -> None:
    """Villager-carry scale wooden baker's tray holding crusty scored golden loaves."""
    pb.add_box(
        (x, y, z + 0.024),
        (0.34, 0.23, 0.048),
        "Mat_Prop_Wood",
        TRAY_WOOD,
        rot_deg=(0.0, 0.0, yaw_deg),
        bevel=0.007,
    )
    rad = math.radians(yaw_deg)
    for idx_l, lx in enumerate((-0.078, 0.078)):
        cx = x + math.cos(rad) * lx
        cy = y + math.sin(rad) * lx
        add_universal_bread_loaf(
            pb,
            cx,
            cy,
            z + 0.046,
            yaw_deg=yaw_deg,
            scale=0.84,
            crust_hex=LOAF_TOP if idx_l == 0 else LOAF_CRUST,
        )


def add_yard_bread_display(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    *,
    yaw_deg: float = 0.0,
    scale: float = 1.0,
) -> None:
    """Yard-scale wooden bread tray (`0.42u x 0.28u`) piled with 3 scored golden artisan loaves."""
    pb.add_box(
        (x, y, z0 + 0.028 * scale),
        (0.42 * scale, 0.28 * scale, 0.056 * scale),
        "Mat_Prop_Wood",
        TRAY_WOOD,
        rot_deg=(0.0, 0.0, yaw_deg),
        bevel=0.008,
    )
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    for lx, ly, lz, lcol in (
        (-0.105 * scale, 0.02 * scale, 0.054 * scale, LOAF_TOP),
        (0.105 * scale, 0.02 * scale, 0.054 * scale, LOAF_CRUST),
        (0.0, -0.04 * scale, 0.102 * scale, LOAF_TOP),
    ):
        cx = x + ca * lx - sa * ly
        cy = y + sa * lx + ca * ly
        add_universal_bread_loaf(pb, cx, cy, z0 + lz, yaw_deg=yaw_deg, scale=scale, crust_hex=lcol)


# ---------------------------------------------------------------------------
# Isolated Additive Stockpile Builders (`Stock_Primary_1..4` / `Stock_Secondary_1..4`)
# ---------------------------------------------------------------------------


def create_isolated_stock_builders(
    prefix: str = "Stock_Primary",
    count: int = 4,
    base_seed: int = 800,
) -> list[PartBuilder]:
    """Allocate `count` isolated `PartBuilder` instances for additive `Stock_*` layers."""
    _ = prefix
    return [PartBuilder(seed=base_seed + i * 17) for i in range(count)]


def finalize_stock_builders(
    builders: Sequence[PartBuilder],
    prefix: str = "Stock_Primary",
) -> list[object]:
    """
    Convert populated stock `PartBuilder` instances into `Stock_Primary_1..4` scene objects
    with `bake_ground_ao=False` (each layer bakes internal self-cavity AO without casting
    ghost AO onto the building base or neighboring hidden stock layers).
    """
    objs = []
    for idx, pb in enumerate(builders):
        if len(pb.bm.verts) == 0:
            pb.bm.free()
            continue
        objs.append(
            pb.to_object(
                f"{prefix}_{idx + 1}",
                smooth_angle_deg=68.0,
                bake_ground_ao=False,
            )
        )
    return objs
