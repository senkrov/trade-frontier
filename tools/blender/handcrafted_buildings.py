"""
Trade Frontier — Pass 4 Co-Directed Handcrafted 3D Building Library
(`tools/blender/handcrafted_buildings.py`)

Directly inspired by classic *Trade Nations* building silhouettes & civic warmth,
translated into crisp miniature storybook 3D craftsmanship (`Quack` dollhouse
joinery, tailored staggered shingle roofs, beveled stone quoins, delicate window
mullions, and zero rectangular dirt baseplates).

Every model adheres strictly to:
- True-Isometric front facing Blender `-Y` (Three.js `+Z`)
- Exact footprint bounds `[-fw/2 + 0.04, +fw/2 - 0.04]` & grounded `z = 0.000`
- Valid `quackShader.ts` material prefixes (`Mat_Arch_*`, `Mat_Prop_*`,
  `Mat_Foliage_*`, `Mat_GroundNoOutline_*`, `Emissive_Window`, `Emissive_Lantern`,
  `Emissive_Hearth`) and `COLOR_0` vertex colors on non-emissive geometry.
"""

from __future__ import annotations

import math
import os
import sys
from typing import Sequence

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from kit import (
    AssetExportRecord,
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
)

# ---------------------------------------------------------------------------
# Curated Trade Nations × Quack Storybook Material Palette
# ---------------------------------------------------------------------------

CREAM_PLASTER = "#F2E6CE"
CREAM_SHADE = "#E3D3B5"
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
THATCH_SHADE = "#C7963A"
CLAY_DAUB = "#E9D6B0"
LINEN_HOMESPUN = "#E6D5B4"
CANVAS_CREAM = "#EFE0BA"
CANVAS_OAT = "#E4D1A5"
CANVAS_WEAVE = "#D9C495"
CANVAS_LEATHER = "#6B4229"
DARK_LEATHER = "#613A23"
DARK_LEATHER_MID = "#6E432A"
DARK_LEATHER_DEEP = "#4E2E1B"
RAWHIDE_CORD = "#C6A674"
CANVAS_OCHRE = "#C88E3F"
FRONTIER_RUST = "#A94834"
SAGE_CLOTH = "#5B7A54"
COPPER_SLATE_ROOF = ("#345778", "#305272", "#3A5F83", "#2D4D6B")
BRICK_COURSES = ("#B8523A", "#A64530", "#C46044", "#963E2C")
LOG_BARK = "#6D4427"
LOG_CUT_END = "#DFBE8A"
WATER_BLUE = "#4E9EBD"

COBALT_BANNER = "#2B5DA8"
COBALT_BANNER_DK = "#1F4682"
CRIMSON_ACCENT = "#C43C32"
GOLD_BRASS = "#E5BC5E"
GOLD_TRIM = "#D4A342"
IRON_DARK = "#363F45"

SHUTTER_BLUE = "#3A6B9C"
SHUTTER_GREEN = "#447C4A"
FLOWER_GREENS = ("#3D8542", "#529E48", "#6BBA50")
FLOWER_BLOOMS = ("#E65A4F", "#F2C84B", "#F2E9D8", "#E87A90")
PAVER_WARM = ("#D2C3A3", "#C4B391", "#DFD2B6", "#B8A686")


# ---------------------------------------------------------------------------
# Reusable Handcrafted Architectural Joinery Helpers
# ---------------------------------------------------------------------------


def _add_dressed_stone_wall(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    quoin_inset: float = 0.032,
) -> None:
    """
    Crisp ground-story dressed limestone masonry base with water-table lip
    and individual alternating corner quoins (Trade Nations civic solidity!).
    """
    cx = (x0 + x1) * 0.5
    cy = (y0 + y1) * 0.5
    w = x1 - x0
    d = y1 - y0
    h = z1 - z0

    # Stepped chamfered foundation footing
    pb.add_box(
        (cx, cy, z0 + 0.09),
        (w + 0.14, d + 0.14, 0.18),
        "Mat_Arch_Stone",
        STONE_DARK,
        bevel=0.018,
    )
    # Main dressed ashlar core
    pb.add_box(
        (cx, cy, z0 + h * 0.5),
        (w, d, h),
        "Mat_Arch_Stone",
        STONE_MID,
        bevel=0.014,
    )
    # Horizontal moulded stone string-course cap
    pb.add_box(
        (cx, cy, z1 - 0.045),
        (w + 0.09, d + 0.09, 0.09),
        "Mat_Arch_Stone",
        STONE_LIGHT,
        bevel=0.014,
    )

    # Alternating beveled corner quoins on all 4 corners
    course_h = 0.21
    n_courses = max(2, int((h - 0.16) / course_h))
    for ci in range(n_courses):
        cz = z0 + 0.18 + ci * course_h + course_h * 0.45
        if cz + course_h * 0.45 > z1 - 0.08:
            break
        long_x = ci % 2 == 0
        qx = 0.30 if long_x else 0.19
        qy = 0.19 if long_x else 0.30
        col = LIMESTONE_COURSES[ci % len(LIMESTONE_COURSES)]
        for sx in (-1.0, 1.0):
            for sy in (-1.0, 1.0):
                px = (x1 if sx > 0 else x0) - sx * (qx * 0.5 - quoin_inset)
                py = (y1 if sy > 0 else y0) - sy * (qy * 0.5 - quoin_inset)
                pb.add_box(
                    (px, py, cz),
                    (qx, qy, course_h * 0.88),
                    "Mat_Arch_Stone",
                    col,
                )


def _add_timber_corbels(
    pb: PartBuilder,
    xs: Sequence[float],
    y_wall: float,
    y_dir: float,
    z_top: float,
    timber_hex: str = DARK_OAK,
) -> None:
    """Delicate sculpted timber corbel brackets supporting a jettied upper floor."""
    for x in xs:
        pb.add_box(
            (x, y_wall + y_dir * 0.07, z_top - 0.05),
            (0.085, 0.16, 0.09),
            "Mat_Arch_Timber",
            timber_hex,
        )
        pb.add_beam_between(
            (x, y_wall + y_dir * 0.01, z_top - 0.22),
            (x, y_wall + y_dir * 0.13, z_top - 0.05),
            width=0.068,
            depth=0.068,
            mat_name="Mat_Arch_Timber",
            hex_color=timber_hex,
        )


def _add_tudor_framing(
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
    timber_hex: str = WARM_TIMBER,
    corner_braces: bool = True,
    proud: float = 0.030,
) -> None:
    """Clean, slender dollhouse-scale half-timber framing with proud beams."""
    cx = (x0 + x1) * 0.5
    cy = (y0 + y1) * 0.5
    w = x1 - x0
    d = y1 - y0
    h = z1 - z0
    t = 0.088

    # Sill & top wall plates
    for zp in (z0 + 0.045, z1 - 0.045):
        pb.add_box((cx, y0 - proud * 0.45, zp), (w + proud * 2, t, t), "Mat_Arch_Timber", timber_hex)
        pb.add_box((cx, y1 + proud * 0.45, zp), (w + proud * 2, t, t), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x0 - proud * 0.45, cy, zp), (t, d + proud * 2, t), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x1 + proud * 0.45, cy, zp), (t, d + proud * 2, t), "Mat_Arch_Timber", timber_hex)

    # Corner posts
    for px in (x0, x1):
        for py in (y0, y1):
            ox = -proud * 0.35 if px == x0 else proud * 0.35
            oy = -proud * 0.35 if py == y0 else proud * 0.35
            pb.add_box((px + ox, py + oy, z0 + h * 0.5), (t * 1.15, t * 1.15, h + 0.02), "Mat_Arch_Timber", timber_hex)

    # Interior vertical studs
    for xp in x_posts:
        pb.add_box((xp, y0 - proud * 0.4, z0 + h * 0.5), (t * 0.88, t * 0.8, h), "Mat_Arch_Timber", timber_hex)
        pb.add_box((xp, y1 + proud * 0.4, z0 + h * 0.5), (t * 0.88, t * 0.8, h), "Mat_Arch_Timber", timber_hex)
    for yp in y_posts:
        pb.add_box((x0 - proud * 0.4, yp, z0 + h * 0.5), (t * 0.8, t * 0.88, h), "Mat_Arch_Timber", timber_hex)
        pb.add_box((x1 + proud * 0.4, yp, z0 + h * 0.5), (t * 0.8, t * 0.88, h), "Mat_Arch_Timber", timber_hex)

    # Diagonal Tudor knee braces at outer corners
    if corner_braces and h >= 0.72:
        br = min(0.46, h * 0.55)
        for fy in (y0 - proud * 0.4, y1 + proud * 0.4):
            pb.add_beam_between((x0 + 0.04, fy, z1 - 0.06 - br), (x0 + 0.04 + br * 0.88, fy, z1 - 0.06), 0.064, 0.060, "Mat_Arch_Timber", timber_hex)
            pb.add_beam_between((x1 - 0.04, fy, z1 - 0.06 - br), (x1 - 0.04 - br * 0.88, fy, z1 - 0.06), 0.064, 0.060, "Mat_Arch_Timber", timber_hex)
        for fx in (x0 - proud * 0.4, x1 + proud * 0.4):
            pb.add_beam_between((fx, y0 + 0.04, z1 - 0.06 - br), (fx, y0 + 0.04 + br * 0.88, z1 - 0.06), 0.060, 0.064, "Mat_Arch_Timber", timber_hex)
            pb.add_beam_between((fx, y1 - 0.04, z1 - 0.06 - br), (fx, y1 - 0.04 - br * 0.88, z1 - 0.06), 0.060, 0.064, "Mat_Arch_Timber", timber_hex)


def _add_arched_civic_door(
    pb: PartBuilder,
    cx: float,
    y_face: float,
    z_base: float,
    width: float = 0.92,
    height: float = 1.18,
) -> None:
    """
    Handcrafted arched stone civic portal with recessed plank double doors,
    wrought-iron strap hinges, brass ring knockers & stone keystone!
    """
    # Deep recessed door surround jambs
    jamb_w = 0.13
    for sx in (-1.0, 1.0):
        pb.add_box(
            (cx + sx * (width * 0.5 + jamb_w * 0.45), y_face - 0.04, z_base + height * 0.44),
            (jamb_w, 0.15, height * 0.88),
            "Mat_Arch_Stone",
            STONE_LIGHT,
            bevel=0.012,
        )

    # Segmented semicircular stone voussoir arch + prominent central keystone
    arch_r = width * 0.5 + 0.06
    arch_cz = z_base + height * 0.78
    n_voussoirs = 7
    for i in range(n_voussoirs):
        ang = math.pi * (i + 0.5) / n_voussoirs  # 0 (right) -> pi (left)
        vx = cx + math.cos(ang) * arch_r
        vz = arch_cz + math.sin(ang) * arch_r * 0.74
        is_key = i == n_voussoirs // 2
        rot_y = math.degrees(ang - math.pi * 0.5)
        pb.add_box(
            (vx, y_face - (0.06 if is_key else 0.042), vz),
            (0.16 if is_key else 0.14, 0.17 if is_key else 0.14, 0.22 if is_key else 0.15),
            "Mat_Arch_Stone",
            STONE_LIGHT if is_key else LIMESTONE_COURSES[i % len(LIMESTONE_COURSES)],
            rot_deg=(0.0, rot_y, 0.0),
            bevel=0.012,
        )

    # Recessed dark timber door frame & plank double leaves
    pb.add_box((cx, y_face + 0.03, z_base + height * 0.50), (width, 0.08, height), "Mat_Arch_Timber", DARK_OAK)
    leaf_w = (width - 0.06) * 0.5
    for sx in (-1.0, 1.0):
        lx = cx + sx * (leaf_w * 0.5 + 0.012)
        pb.add_box(
            (lx, y_face - 0.002, z_base + height * 0.48),
            (leaf_w, 0.055, height * 0.92),
            "Mat_Arch_Timber",
            CEDAR_DOOR,
            bevel=0.008,
        )
        # Decorative dark vertical plank grooves
        for gx in (-0.11, 0.11):
            pb.add_box((lx + gx, y_face - 0.030, z_base + height * 0.48), (0.016, 0.012, height * 0.86), "Mat_Arch_Timber", DARK_OAK)
        # Wrought-iron strap hinges
        for hz in (z_base + height * 0.24, z_base + height * 0.66):
            pb.add_box(
                (lx + sx * 0.05, y_face - 0.034, hz),
                (leaf_w * 0.66, 0.018, 0.040),
                "Mat_Prop_Iron",
                IRON_DARK,
                bevel=0.004,
            )
        # Gleaming brass door handle ring
        pb.add_frustum(
            (cx + sx * 0.085, y_face - 0.044, z_base + height * 0.45),
            0.036, 0.036, 0.022, 8,
            "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(90.0, 0.0, 0.0),
        )


def _add_clockface(
    pb: PartBuilder,
    center: tuple[float, float, float],
    facing: str,
    radius: float = 0.28,
) -> None:
    """
    Crisp miniature storybook clockface (dark timber bezel, gleaming brass inner rim,
    warm ivory dial, 12 hour markers & wrought-iron 10:10 hands!).
    """
    cx, cy, cz = center
    if facing == "-Y":
        nx, ny = 0.0, -1.0
        tx, ty = 1.0, 0.0
        rot_disc = (90.0, 0.0, 0.0)
    elif facing == "+Y":
        nx, ny = 0.0, 1.0
        tx, ty = -1.0, 0.0
        rot_disc = (90.0, 0.0, 0.0)
    elif facing == "-X":
        nx, ny = -1.0, 0.0
        tx, ty = 0.0, -1.0
        rot_disc = (0.0, 90.0, 0.0)
    else:  # "+X"
        nx, ny = 1.0, 0.0
        tx, ty = 0.0, 1.0
        rot_disc = (0.0, 90.0, 0.0)

    def pt(u: float, v: float, out: float) -> tuple[float, float, float]:
        return (cx + tx * u + nx * out, cy + ty * u + ny * out, cz + v)

    # Outer carved oak frame + brass bezel + ivory dial face
    pb.add_frustum(pt(0, 0, 0.018), radius * 1.15, radius * 1.12, 0.055, 16, "Mat_Arch_Timber", DARK_OAK, rot_deg=rot_disc)
    pb.add_frustum(pt(0, 0, 0.036), radius * 1.03, radius * 1.01, 0.032, 16, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=rot_disc)
    pb.add_frustum(pt(0, 0, 0.048), radius * 0.90, radius * 0.90, 0.020, 16, "Mat_Prop_Dial", CREAM_PLASTER, rot_deg=rot_disc)

    # 12 crisp clock ticks (cardinal 12/3/6/9 slightly bolder)
    for h in range(12):
        ang = (h / 12.0) * math.pi * 2.0
        is_card = h % 3 == 0
        r_in = radius * (0.64 if is_card else 0.72)
        r_out = radius * 0.84
        p0 = pt(math.sin(ang) * r_in, math.cos(ang) * r_in, 0.062)
        p1 = pt(math.sin(ang) * r_out, math.cos(ang) * r_out, 0.062)
        pb.add_beam_between(p0, p1, 0.022 if is_card else 0.014, 0.014, "Mat_Prop_Iron", IRON_DARK)

    # Friendly classic 10:10 wrought-iron hour & minute hands + central brass pin
    p_mid = pt(0, 0, 0.070)
    p_hour = pt(-radius * 0.44, radius * 0.24, 0.070)
    p_min = pt(radius * 0.56, radius * 0.34, 0.074)
    pb.add_beam_between(p_mid, p_hour, 0.028, 0.016, "Mat_Prop_Iron", IRON_DARK)
    pb.add_beam_between(p_mid, p_min, 0.020, 0.014, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum(pt(0, 0, 0.078), 0.032, 0.026, 0.022, 8, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=rot_disc)


def _add_heraldic_banner(
    pb: PartBuilder,
    x: float,
    y: float,
    z_top: float,
    width: float = 0.34,
    length: float = 0.78,
    banner_hex: str = COBALT_BANNER,
    trim_hex: str = GOLD_BRASS,
) -> None:
    """Crisp hanging royal heraldic swallowtail banner with brass cross-rod & crest."""
    # Cross-rod & finials
    pb.add_box((x, y, z_top), (width + 0.14, 0.038, 0.038), "Mat_Prop_Gold", GOLD_TRIM, bevel=0.006)
    for sx in (-1.0, 1.0):
        pb.add_smooth_ellipsoid((x + sx * (width * 0.5 + 0.075), y, z_top), (0.032, 0.032, 0.032), "Mat_Prop_Gold", GOLD_BRASS, u_segs=6, v_segs=4, wobble=0.0)

    # Main banner body (clean crisp cloth sheet with slight wave)
    upper_h = length * 0.76
    pb.add_box((x, y - 0.01, z_top - upper_h * 0.5 - 0.02), (width, 0.030, upper_h), "Mat_Arch_Awning", banner_hex, bevel=0.005)
    # Gold side & top trim borders
    pb.add_box((x, y - 0.014, z_top - 0.055), (width * 0.92, 0.032, 0.035), "Mat_Prop_Gold", trim_hex)
    for sx in (-1.0, 1.0):
        pb.add_box((x + sx * (width * 0.44), y - 0.014, z_top - upper_h * 0.5 - 0.02), (0.028, 0.032, upper_h * 0.94), "Mat_Prop_Gold", trim_hex)
    # Central golden diamond civic crest
    pb.add_box((x, y - 0.022, z_top - upper_h * 0.44), (0.12, 0.022, 0.12), "Mat_Prop_Gold", trim_hex, rot_deg=(0.0, 45.0, 0.0), bevel=0.004)
    # Swallowtail twin lower tips
    tail_z = z_top - upper_h - 0.02
    for sx in (-1.0, 1.0):
        pb.add_box(
            (x + sx * (width * 0.25), y - 0.01, tail_z - length * 0.10),
            (width * 0.42, 0.028, length * 0.22),
            "Mat_Arch_Awning",
            banner_hex,
            rot_deg=(0.0, sx * 10.0, 0.0),
            bevel=0.004,
        )


def _add_pyramidal_spire_roof(
    pb: PartBuilder,
    cx: float,
    cy: float,
    half_w: float,
    z_base: float,
    z_tip: float,
    shingle_palette: Sequence[str],
    trim_hex: str = DARK_OAK,
) -> None:
    """
    Tailored 4-sided pitched storybook spire roof with flared eaves,
    stepped shingle courses, and crisp hip ridge ribs.
    """
    # Flared eave fascia molding
    pb.add_box((cx, cy, z_base + 0.035), (half_w * 2.18, half_w * 2.18, 0.075), "Mat_Arch_Timber", trim_hex, bevel=0.008)

    # Smooth 4-sided stepped pyramidal shingle courses (subtle tonal gradient, crisp eaves)
    n_tiers = 6
    h_tot = z_tip - z_base
    for ti in range(n_tiers):
        t0 = ti / n_tiers
        t1 = (ti + 1) / n_tiers
        # Gentle storybook concave flare near eaves!
        f0 = (1.0 - t0) ** 0.86
        f1 = (1.0 - t1) ** 0.86
        # Tiny stepped shingle lip overhang at each course base
        hw0 = max(0.03, half_w * 1.15 * f0)
        hw1 = max(0.01, half_w * 1.11 * f1)
        za = z_base + 0.04 + t0 * (h_tot - 0.04)
        zb = z_base + 0.04 + t1 * (h_tot - 0.04)
        col = shingle_palette[ti % len(shingle_palette)]

        verts = [
            (cx - hw0, cy - hw0, za),
            (cx + hw0, cy - hw0, za),
            (cx + hw0, cy + hw0, za),
            (cx - hw0, cy + hw0, za),
            (cx - hw1, cy - hw1, zb),
            (cx + hw1, cy - hw1, zb),
            (cx + hw1, cy + hw1, zb),
            (cx - hw1, cy + hw1, zb),
        ]
        faces = [
            (0, 3, 2, 1),
            (4, 5, 6, 7),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (2, 3, 7, 6),
            (3, 0, 4, 7),
        ]
        pb.add_solid(verts, faces, "Mat_Arch_Roof", col)

    # Crisp dark timber hip ridge ribs along all 4 pyramid corners
    eave_r = half_w * 1.16
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pb.add_beam_between(
                (cx + sx * eave_r, cy + sy * eave_r, z_base + 0.05),
                (cx, cy, z_tip + 0.02),
                width=0.054,
                depth=0.054,
                mat_name="Mat_Arch_Timber",
                hex_color=trim_hex,
            )


def _add_flower_planter(
    pb: PartBuilder,
    x: float,
    y: float,
    z: float,
    w: float = 0.52,
    d: float = 0.22,
    along_x: bool = True,
) -> None:
    """Miniature carved stone flower planter with lush leafy mounds & vibrant blooms."""
    bw, bd = (w, d) if along_x else (d, w)
    pb.add_box((x, y, z + 0.11), (bw, bd, 0.22), "Mat_Arch_Stone", STONE_WARM, bevel=0.012)
    pb.add_box((x, y, z + 0.22), (bw + 0.04, bd + 0.04, 0.05), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.008)
    for i in range(4):
        frac = -0.34 + 0.68 * (i / 3.0)
        fx = x + (frac * w if along_x else 0.0)
        fy = y + (0.0 if along_x else frac * w)
        pb.add_smooth_ellipsoid(
            (fx, fy, z + 0.28),
            (0.095, 0.095, 0.075),
            "Mat_Foliage_Flowerbox",
            FLOWER_GREENS[i % len(FLOWER_GREENS)],
            u_segs=7, v_segs=5, wobble=0.08,
        )
        pb.add_smooth_ellipsoid(
            (fx + 0.02, fy - 0.02, z + 0.35),
            (0.044, 0.044, 0.036),
            "Mat_Prop_Flowers",
            FLOWER_BLOOMS[i % len(FLOWER_BLOOMS)],
            u_segs=6, v_segs=4, wobble=0.0,
        )


def _add_notice_board(pb: PartBuilder, x: float, y: float, z: float, yaw_deg: float = 14.0) -> None:
    """Cozy village proclamation notice board with pitched rain-cap & pinned parchment notes."""
    rad = math.radians(yaw_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def loc(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        return (x + lx * ca - ly * sa, y + lx * sa + ly * ca, z + lz)

    # Twin timber posts
    for px in (-0.28, 0.28):
        pb.add_box(loc(px, 0.0, 0.44), (0.068, 0.068, 0.88), "Mat_Arch_Timber", DARK_OAK, rot_deg=(0, 0, yaw_deg), bevel=0.006)
    # Recessed timber board & cross frame
    pb.add_box(loc(0.0, 0.0, 0.54), (0.58, 0.055, 0.40), "Mat_Arch_Timber", HONEY_TIMBER, rot_deg=(0, 0, yaw_deg), bevel=0.008)
    pb.add_box(loc(0.0, 0.0, 0.74), (0.66, 0.09, 0.055), "Mat_Arch_Timber", DARK_OAK, rot_deg=(0, 0, yaw_deg), bevel=0.006)
    pb.add_box(loc(0.0, 0.0, 0.34), (0.64, 0.08, 0.05), "Mat_Arch_Timber", DARK_OAK, rot_deg=(0, 0, yaw_deg), bevel=0.006)
    # Little pitched shingle rain hood
    pb.add_box(loc(0.0, -0.05, 0.83), (0.72, 0.20, 0.055), "Mat_Arch_Roof", TERRACOTTA_ROOF[0], rot_deg=(24.0, 0.0, yaw_deg), bevel=0.006)
    pb.add_box(loc(0.0, 0.05, 0.83), (0.72, 0.20, 0.055), "Mat_Arch_Roof", TERRACOTTA_ROOF[1], rot_deg=(-24.0, 0.0, yaw_deg), bevel=0.006)
    # 3 pinned parchment notices + red wax seals
    for nx, nz, tilt in ((-0.16, 0.56, 5.0), (0.02, 0.52, -4.0), (0.17, 0.58, 3.0)):
        pb.add_box(loc(nx, -0.036, nz), (0.13, 0.012, 0.16), "Mat_Prop_Paper", CREAM_PLASTER, rot_deg=(0.0, tilt, yaw_deg))
        pb.add_box(loc(nx, -0.044, nz + 0.055), (0.028, 0.012, 0.028), "Mat_Prop_Wax", CRIMSON_ACCENT, rot_deg=(0.0, 0.0, yaw_deg))


def _add_tapered_brick_chimney(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    z1: float,
    w: float = 0.44,
    d: float = 0.44,
) -> None:
    """Clean tapered warm kiln-brick chimney with decorative corbelled stone crown & pot."""
    h = z1 - z0
    n_tiers = max(4, int(round(h / 0.42)))
    dz = h / n_tiers
    for i in range(n_tiers):
        frac = i / max(1, n_tiers - 1)
        scale = 1.06 - 0.18 * frac
        pb.add_box(
            (x, y, z0 + (i + 0.5) * dz),
            (w * scale, d * scale, dz * 1.04),
            "Mat_Arch_Brick",
            BRICK_COURSES[i % len(BRICK_COURSES)],
            bevel=0.012,
        )
    # Stepped corbelled limestone crown & chimney flue pot
    pb.add_box((x, y, z1 + 0.035), (w * 0.98, d * 0.98, 0.075), "Mat_Arch_Stone", STONE_MID, bevel=0.010)
    pb.add_box((x, y, z1 + 0.105), (w * 1.08, d * 1.08, 0.085), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.012)
    pb.add_frustum((x, y, z1 + 0.22), 0.11, 0.095, 0.16, 10, "Mat_Arch_Brick", BRICK_COURSES[0])
    pb.add_frustum((x, y, z1 + 0.305), 0.12, 0.11, 0.035, 10, "Mat_Arch_Brick", BRICK_COURSES[1])


def _add_roof_dormer(
    pb: PartBuilder,
    em: EmissiveBuilder,
    cx: float,
    y_face: float,
    z_base: float,
    width: float = 0.68,
    height: float = 0.64,
    depth: float = 0.72,
    roof_palette: Sequence[str] = TERRACOTTA_ROOF,
) -> None:
    """Delicate storybook gabled dormer window with warm glowing panes & shingle roof."""
    pb.add_box((cx, y_face + depth * 0.5, z_base + height * 0.5), (width, depth, height), "Mat_Arch_Plaster", CREAM_PLASTER, bevel=0.010)
    pb.add_gable_prism("Y", cx - width * 0.5, cx + width * 0.5, y_face, y_face + depth, z_base + height, z_base + height + width * 0.48, "Mat_Arch_Plaster", CREAM_PLASTER)
    # Slender corner posts on dormer
    for sx in (-1.0, 1.0):
        pb.add_box((cx + sx * (width * 0.5), y_face - 0.01, z_base + height * 0.5), (0.06, 0.06, height), "Mat_Arch_Timber", DARK_OAK, bevel=0.005)
    pb.add_gable_roof(
        "Y",
        cx - width * 0.5,
        cx + width * 0.5,
        y_face - 0.06,
        y_face + depth + 0.14,
        z_base + height - 0.02,
        z_base + height + width * 0.50,
        shingle_palette=roof_palette,
        timber_hex=DARK_OAK,
        overhang=0.08,
        shingle_w=0.30,
        shingle_h=0.28,
    )
    pb.add_recessed_window(em, (cx, y_face, z_base + height * 0.52), width * 0.58, height * 0.62, facing="-Y", frame_hex=DARK_OAK, mullions=True)


# ===========================================================================
# BUILDING #1 — TOWN HALL (5x5 Meadow Centerpiece)
#   Direct Trade Nations Civic Guildhall silhouette translated into crisp
#   Quack miniature 3D joinery:
#   - Dressed limestone ground floor w/ corner quoins & wide stone stairs
#   - Projecting front-gabled grand entry portico w/ arched oak double doors
#   - Twin cobalt-and-gold heraldic banners & warm wrought-iron entry lanterns
#   - Slightly jettied Tudor half-timbered upper story w/ sculpted timber corbels
#   - Steep terracotta shingle cross-gabled roof w/ twin dormers & brick chimney
#   - Iconic central Clock & Belfry Tower (3 readable clockfaces, open timber
#     belfry housing gleaming brass town bell, flared spire & brass weathervane!)
# ===========================================================================


def build_town_hall_handcrafted(
    out_dir: str,
    stem: str = "town_hall_v2_review",
) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=401)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Center whole building cleanly inside the 5x5 plot (y_off shifts slightly rearwards
    # so front courtyard & stepping stones stay comfortably within [-2.35, +2.05])
    yo = 0.24

    # 1. Ground Story — Dressed Limestone Civic Hall (x: -1.78..1.78, y: -0.92..1.34 + yo)
    _add_dressed_stone_wall(pb, -1.78, 1.78, -0.92 + yo, 1.34 + yo, 0.0, 1.38)

    # Projecting Grand Entry Portico Base (x: -0.92..0.92, y: -1.54..-0.88 + yo)
    _add_dressed_stone_wall(pb, -0.92, 0.92, -1.54 + yo, -0.88 + yo, 0.0, 1.38, quoin_inset=0.024)

    # Welcoming stepped civic entry stairs (facing -Y) with low stone cheek walls!
    pb.add_box((0.0, -1.70 + yo, 0.14), (1.36, 0.34, 0.28), "Mat_Arch_Stone", STONE_MID, bevel=0.014)
    pb.add_box((0.0, -1.94 + yo, 0.075), (1.46, 0.24, 0.15), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.012)
    for sx in (-1.0, 1.0):
        # Low stone stair cheek walls + plinth caps
        pb.add_box((sx * 0.74, -1.78 + yo, 0.24), (0.16, 0.56, 0.48), "Mat_Arch_Stone", STONE_MID, bevel=0.012)
        pb.add_box((sx * 0.74, -1.78 + yo, 0.50), (0.21, 0.62, 0.07), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.010)
        # Warm wrought-iron courtyard lamp posts right on the stair cheek pedestals!
        pb.add_box((sx * 0.74, -1.96 + yo, 0.80), (0.065, 0.065, 0.58), "Mat_Prop_Iron", IRON_DARK)
        sockets[f"light_lantern_0{1 if sx < 0 else 2}"] = pb.add_lantern(
            em, (sx * 0.74, -1.96 + yo, 1.18), scale=0.88
        )

    # Grand Arched Stone Civic Double Doorway in projecting front portico
    _add_arched_civic_door(pb, 0.0, -1.54 + yo, 0.22, width=0.92, height=1.10)

    # Ground-floor warm leaded mullioned windows with wooden shutters & flowerboxes
    for sx in (-1.0, 1.0):
        pb.add_shuttered_window(em, (sx * 1.35, -0.92 + yo, 0.80), 0.46, 0.54, facing="-Y", frame_hex=DARK_OAK, shutter_hex=SHUTTER_BLUE)
        pb.add_shuttered_window(em, (sx * 1.78, -0.26 + yo, 0.80), 0.44, 0.54, facing="+X" if sx > 0 else "-X", frame_hex=DARK_OAK, shutter_hex=SHUTTER_BLUE)
        pb.add_shuttered_window(em, (sx * 1.78, 0.66 + yo, 0.80), 0.44, 0.54, facing="+X" if sx > 0 else "-X", frame_hex=DARK_OAK, shutter_hex=SHUTTER_BLUE)
        pb.add_shuttered_window(em, (sx * 0.92, 1.34 + yo, 0.80), 0.46, 0.52, facing="+Y", frame_hex=DARK_OAK, shutter_hex=SHUTTER_BLUE)

    # 2. Jettied Upper Story — Warm Cream Plaster & Crisp Tudor Half-Timbering (z: 1.38..2.46)
    u_x0, u_x1 = -1.88, 1.88
    u_y0, u_y1 = -1.02 + yo, 1.44 + yo
    u_z0, u_z1 = 1.38, 2.46
    pb.add_box(
        (0.0, (u_y0 + u_y1) * 0.5, (u_z0 + u_z1) * 0.5),
        (u_x1 - u_x0, u_y1 - u_y0, u_z1 - u_z0),
        "Mat_Arch_Plaster",
        CREAM_PLASTER,
        bevel=0.012,
    )
    _add_tudor_framing(
        pb, u_x0, u_x1, u_y0, u_y1, u_z0, u_z1,
        x_posts=(-0.92, 0.92),
        y_posts=(0.21 + yo,),
        timber_hex=WARM_TIMBER,
        corner_braces=True,
    )
    _add_timber_corbels(pb, (-1.62, -1.16, 1.16, 1.62), -0.92 + yo, -1.0, u_z0)
    _add_timber_corbels(pb, (-1.62, -0.82, 0.0, 0.82, 1.62), 1.34 + yo, 1.0, u_z0)

    # Projecting Front Civic Gable Wing (x: -0.98..0.98, y: -1.64..-0.96 + yo)
    pb.add_box((0.0, -1.30 + yo, (u_z0 + u_z1) * 0.5), (1.96, 0.68, u_z1 - u_z0), "Mat_Arch_Plaster", CREAM_PLASTER, bevel=0.012)
    _add_tudor_framing(
        pb, -0.98, 0.98, -1.64 + yo, -0.96 + yo, u_z0, u_z1,
        x_posts=(-0.44, 0.44),
        timber_hex=WARM_TIMBER,
        corner_braces=True,
    )
    _add_timber_corbels(pb, (-0.78, -0.28, 0.28, 0.78), -1.54 + yo, -1.0, u_z0)

    # Twin cobalt-and-gold heraldic banners hung cleanly proud of the upper portico!
    _add_heraldic_banner(pb, -0.72, -1.69 + yo, 2.24, width=0.29, length=0.74, banner_hex=COBALT_BANNER)
    _add_heraldic_banner(pb, 0.72, -1.69 + yo, 2.24, width=0.29, length=0.74, banner_hex=COBALT_BANNER)

    # Center upper arched civic council window + carved balcony rail
    pb.add_recessed_window(em, (0.0, -1.64 + yo, 1.94), 0.58, 0.62, facing="-Y", frame_hex=DARK_OAK, mullions=True)
    pb.add_box((0.0, -1.72 + yo, 1.59), (0.74, 0.14, 0.07), "Mat_Arch_Timber", DARK_OAK)
    for bx in (-0.30, -0.15, 0.0, 0.15, 0.30):
        pb.add_box((bx, -1.76 + yo, 1.72), (0.036, 0.036, 0.22), "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((0.0, -1.76 + yo, 1.83), (0.72, 0.05, 0.045), "Mat_Arch_Timber", DARK_OAK)

    for sx in (-1.0, 1.0):
        pb.add_recessed_window(em, (sx * 1.40, -1.02 + yo, 1.94), 0.44, 0.50, facing="-Y", frame_hex=DARK_OAK, mullions=True)
        pb.add_recessed_window(em, (sx * 1.88, -0.34 + yo, 1.94), 0.42, 0.48, facing="+X" if sx > 0 else "-X", frame_hex=DARK_OAK, mullions=True)
        pb.add_recessed_window(em, (sx * 1.88, 0.78 + yo, 1.94), 0.42, 0.48, facing="+X" if sx > 0 else "-X", frame_hex=DARK_OAK, mullions=True)
        pb.add_recessed_window(em, (sx * 0.94, 1.44 + yo, 1.94), 0.46, 0.48, facing="+Y", frame_hex=DARK_OAK, mullions=True)
    pb.add_recessed_window(em, (0.0, 1.44 + yo, 1.94), 0.48, 0.50, facing="+Y", frame_hex=DARK_OAK, mullions=True)

    # 3. Steep Cross-Gabled Terracotta Clay Shingle Roofs (Main Hall + Front Civic Pediment)
    pb.add_gable_prism("X", u_x0, u_x1, u_y0, u_y1, u_z1, 3.72, "Mat_Arch_Plaster", CREAM_PLASTER)
    for gx in (u_x0 - 0.018, u_x1 + 0.018):
        pb.add_box((gx, 0.21 + yo, 3.06), (0.06, 0.08, 1.18), "Mat_Arch_Timber", WARM_TIMBER)
        pb.add_recessed_window(em, (gx + (0.02 if gx > 0 else -0.02), 0.21 + yo, 2.94), 0.36, 0.38, facing="+X" if gx > 0 else "-X", frame_hex=DARK_OAK, mullions=True)
    pb.add_gable_roof(
        "X", u_x0, u_x1, u_y0, u_y1, u_z1 - 0.04, 3.74,
        shingle_palette=TERRACOTTA_ROOF,
        timber_hex=DARK_OAK,
        overhang=0.22,
        shingle_w=0.33,
        shingle_h=0.31,
    )

    # Intersecting Front Civic Pediment Gable Roof (facing -Y, ridge along Y)
    pb.add_gable_prism("Y", -0.98, 0.98, -1.64 + yo, 0.24 + yo, u_z1, 3.44, "Mat_Arch_Plaster", CREAM_PLASTER)
    pb.add_box((0.0, -1.655 + yo, 2.94), (0.075, 0.05, 0.92), "Mat_Arch_Timber", WARM_TIMBER)
    pb.add_beam_between((-0.44, -1.655 + yo, 2.52), (0.0, -1.655 + yo, 2.92), 0.06, 0.05, "Mat_Arch_Timber", WARM_TIMBER)
    pb.add_beam_between((0.44, -1.655 + yo, 2.52), (0.0, -1.655 + yo, 2.92), 0.06, 0.05, "Mat_Arch_Timber", WARM_TIMBER)
    pb.add_frustum((0.0, -1.68 + yo, 2.92), 0.16, 0.15, 0.04, 12, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(90.0, 0.0, 0.0))
    pb.add_gable_roof(
        "Y", -0.98, 0.98, -1.64 + yo, 0.22 + yo, u_z1 - 0.04, 3.46,
        shingle_palette=TERRACOTTA_ROOF,
        timber_hex=DARK_OAK,
        overhang=0.18,
        shingle_w=0.31,
        shingle_h=0.30,
    )

    # Twin clean front roof dormers comfortably clear of the pediment overhang!
    _add_roof_dormer(pb, em, -1.48, -0.76 + yo, 2.74, width=0.48, height=0.48, depth=0.56)
    _add_roof_dormer(pb, em, 1.48, -0.76 + yo, 2.74, width=0.48, height=0.48, depth=0.56)

    # 4. Iconic Trade Nations Central Clock & Open-Belfry Tower (4-sided clockfaces!)
    tw_y = 0.16 + yo
    tw_half = 0.56
    pb.add_box((0.0, tw_y, 3.86), (tw_half * 2, tw_half * 2, 1.54), "Mat_Arch_Plaster", CREAM_PLASTER, bevel=0.012)
    _add_tudor_framing(
        pb, -tw_half, tw_half, tw_y - tw_half, tw_y + tw_half, 3.48, 4.62,
        timber_hex=DARK_OAK, corner_braces=False, proud=0.028,
    )
    # Crisp moulded timber cornice collar below belfry
    pb.add_box((0.0, tw_y, 4.64), (tw_half * 2.22, tw_half * 2.22, 0.10), "Mat_Arch_Timber", DARK_OAK, bevel=0.010)

    # Readable miniature clockfaces on ALL 4 faces!
    _add_clockface(pb, (0.0, tw_y - tw_half, 4.10), "-Y", radius=0.31)
    _add_clockface(pb, (0.0, tw_y + tw_half, 4.10), "+Y", radius=0.29)
    _add_clockface(pb, (tw_half, tw_y, 4.10), "+X", radius=0.29)
    _add_clockface(pb, (-tw_half, tw_y, 4.10), "-X", radius=0.29)

    # Airy Open 4-Post Timber Belfry Cupola (z: 4.68 -> 5.38) showcasing gleaming Brass Town Bell!
    bf_half = 0.45
    bf_z0, bf_z1 = 4.68, 5.38
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pb.add_box(
                (sx * bf_half, tw_y + sy * bf_half, (bf_z0 + bf_z1) * 0.5),
                (0.09, 0.09, bf_z1 - bf_z0),
                "Mat_Arch_Timber",
                DARK_OAK,
            )
            # Graceful corner arch brackets under eaves
            pb.add_beam_between(
                (sx * bf_half, tw_y + sy * bf_half, bf_z1 - 0.24),
                (sx * (bf_half - 0.18), tw_y + sy * bf_half, bf_z1 - 0.04),
                0.048, 0.048, "Mat_Arch_Timber", WARM_TIMBER,
            )
            pb.add_beam_between(
                (sx * bf_half, tw_y + sy * bf_half, bf_z1 - 0.24),
                (sx * bf_half, tw_y + sy * (bf_half - 0.18), bf_z1 - 0.04),
                0.048, 0.048, "Mat_Arch_Timber", WARM_TIMBER,
            )
    # Warm honey-timber belfry deck + crisp balustrade rails
    pb.add_box((0.0, tw_y, bf_z0 + 0.025), (bf_half * 2.02, bf_half * 2.02, 0.05), "Mat_Arch_Timber", HONEY_TIMBER)
    for sy in (-1.0, 1.0):
        pb.add_box((0.0, tw_y + sy * bf_half, bf_z0 + 0.12), (bf_half * 2, 0.05, 0.10), "Mat_Arch_Timber", HONEY_TIMBER)
    for sx in (-1.0, 1.0):
        pb.add_box((sx * bf_half, tw_y, bf_z0 + 0.12), (0.05, bf_half * 2, 0.10), "Mat_Arch_Timber", HONEY_TIMBER)
    # Prominent gleaming brass town bell suspended cleanly in the open belfry!
    pb.add_box((0.0, tw_y, bf_z1 - 0.08), (bf_half * 1.9, 0.075, 0.075), "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_frustum((0.0, tw_y, bf_z0 + 0.38), 0.23, 0.105, 0.34, 14, "Mat_Prop_Gold", GOLD_BRASS)
    pb.add_frustum((0.0, tw_y, bf_z0 + 0.22), 0.25, 0.225, 0.05, 14, "Mat_Prop_Gold", GOLD_TRIM)
    pb.add_smooth_ellipsoid((0.0, tw_y, bf_z0 + 0.17), (0.062, 0.062, 0.062), "Mat_Prop_Gold", GOLD_BRASS, u_segs=6, v_segs=4, wobble=0.0)
    # Warm belfry interior lantern glow at night
    em.add_box((0.0, tw_y, bf_z1 - 0.14), (0.14, 0.14, 0.12), "Emissive_Lantern")

    # Steep flared pyramidal royal-slate spire roof (contrasts regally against terracotta main roof!)
    _add_pyramidal_spire_roof(
        pb, 0.0, tw_y, half_w=0.53, z_base=bf_z1, z_tip=bf_z1 + 1.02,
        shingle_palette=COPPER_SLATE_ROOF, trim_hex=DARK_OAK,
    )
    # Gleaming brass finial rod + fluttering royal-blue & gold civic weathervane pennant!
    spire_tip = bf_z1 + 1.02
    pb.add_frustum((0.0, tw_y, spire_tip + 0.18), 0.028, 0.018, 0.42, 8, "Mat_Prop_Gold", GOLD_BRASS)
    pb.add_smooth_ellipsoid((0.0, tw_y, spire_tip + 0.04), (0.072, 0.072, 0.072), "Mat_Prop_Gold", GOLD_BRASS, u_segs=8, v_segs=6, wobble=0.0)
    pb.add_box((0.20, tw_y, spire_tip + 0.28), (0.38, 0.026, 0.18), "Mat_Arch_Awning", COBALT_BANNER)
    pb.add_box((0.18, tw_y, spire_tip + 0.28), (0.12, 0.032, 0.07), "Mat_Prop_Gold", GOLD_BRASS)

    # 5. Tall Kiln-Brick Hearth Chimney (rear-right slope -> matches evening smoke emitter!)
    _add_tapered_brick_chimney(pb, 1.44, 1.06 + yo, 0.24, 3.88, w=0.46, d=0.46)

    # 6. Cozy Storybook Courtyard Details (centered comfortably inside 5x5, ZERO dirt slab!)
    _add_notice_board(pb, -1.56, -1.48 + yo, 0.0, yaw_deg=18.0)
    # Tidy oak civic supply barrels & crate tucked cleanly by front-right corner
    pb.add_frustum((1.48, -1.44 + yo, 0.23), 0.16, 0.16, 0.46, 10, "Mat_Prop_Barrel", HONEY_TIMBER, bevel=0.010)
    for hz in (0.12, 0.34):
        pb.add_frustum((1.48, -1.44 + yo, hz), 0.172, 0.172, 0.032, 10, "Mat_Prop_Iron", IRON_DARK)
    pb.add_box((1.78, -1.24 + yo, 0.17), (0.34, 0.34, 0.34), "Mat_Prop_Crate", CEDAR_DOOR, rot_deg=(0, 0, -16), bevel=0.008)
    # Low sculpted courtyard corner garden shrubs flanking front steps (clean, zero clutter!)
    for sx, sy_off in ((-1.12, -1.60), (1.12, -1.60)):
        pb.add_smooth_ellipsoid((sx, sy_off + yo, 0.18), (0.20, 0.18, 0.17), "Mat_Foliage_Shrub", FLOWER_GREENS[0], u_segs=7, v_segs=5, wobble=0.08)
        pb.add_smooth_ellipsoid((sx + sx * 0.08, sy_off + 0.08 + yo, 0.14), (0.14, 0.14, 0.13), "Mat_Foliage_Shrub", FLOWER_GREENS[1], u_segs=6, v_segs=4, wobble=0.08)
        pb.add_smooth_ellipsoid((sx - sx * 0.05, sy_off - 0.06 + yo, 0.26), (0.05, 0.05, 0.045), "Mat_Prop_Flowers", FLOWER_BLOOMS[0 if sx < 0 else 1], u_segs=6, v_segs=4, wobble=0.0)

    # Organic warm sandstone stepping pavers welcoming villagers up to the grand stairs (comfortably inside 5x5!)
    pb.add_stepping_stones(
        [
            (-0.34, -2.18 + yo, 0.32, 0.22),
            (0.28, -2.16 + yo, 0.30, 0.21),
            (-0.04, -2.30 + yo, 0.26, 0.17),
            (-0.70, -2.22 + yo, 0.22, 0.16),
            (0.68, -2.20 + yo, 0.22, 0.16),
        ],
        palette=PAVER_WARM,
    )

    # Window & Belfry Light Sockets (Dusk/Night warm glow pools)
    sockets["light_window_01"] = (-1.35, -1.08 + yo, 0.80)
    sockets["light_window_02"] = (1.35, -1.08 + yo, 0.80)
    sockets["light_window_03"] = (0.0, -1.78 + yo, 1.94)
    sockets["light_window_04"] = (1.92, -0.26 + yo, 0.80)
    sockets["light_window_05"] = (-1.92, -0.26 + yo, 0.80)
    sockets["light_lantern_03"] = (0.0, tw_y, bf_z0 + 0.42)

    pb.to_object("TownHall_Handcrafted_Body")
    em.to_object("TownHall_Handcrafted_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(5, 5))


# ===========================================================================
# BUILDING #2 — COTTAGE (3x3 Cozy Village Homestead)
#   Direct Trade Nations starter village cottage translated into crisp
#   Quack miniature 3D joinery:
#   - Rugged riverstone plinth foundation w/ beveled corner stones
#   - Cream-ivory plaster & slender warm-oak Tudor half-timber body
#   - Steep warm amber-cedar staggered shingle roof w/ crisp front dormer
#   - Covered timber front-left entry porch w/ arched plank oak door & lantern
#   - Forest-green shutters & overflowing flowerboxes on leaded windows
#   - Stone-base kiln-brick hearth chimney on rear-right, firewood shelter,
#     rainwater barrel, blooming garden shrub & organic stepping stones!
# ===========================================================================


def _add_cottage_door(
    pb: PartBuilder,
    cx: float,
    y_face: float,
    z_base: float,
    width: float = 0.56,
    height: float = 0.94,
) -> None:
    """Cozy arched-head cottage plank oak door with iron hinges & brass ring pull."""
    # Dark oak side jambs & lintel arch beam
    j = 0.068
    for sx in (-1.0, 1.0):
        pb.add_box((cx + sx * (width * 0.5 + j * 0.4), y_face - 0.025, z_base + height * 0.48), (j, 0.095, height * 0.96), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((cx, y_face - 0.032, z_base + height + 0.025), (width + j * 2.2, 0.11, 0.09), "Mat_Arch_Timber", DARK_OAK, bevel=0.008)
    # Stone threshold sill
    pb.add_box((cx, y_face - 0.04, z_base + 0.02), (width + 0.18, 0.14, 0.045), "Mat_Arch_Stone", STONE_LIGHT)
    # Recessed warm cedar plank door leaf
    pb.add_box((cx, y_face + 0.005, z_base + height * 0.50), (width, 0.055, height * 0.96), "Mat_Arch_Timber", CEDAR_DOOR)
    # Plank seams
    for gx in (-0.14, 0.0, 0.14):
        pb.add_box((cx + gx, y_face - 0.022, z_base + height * 0.50), (0.015, 0.012, height * 0.90), "Mat_Arch_Timber", DARK_OAK)
    # Little upper peep-pane timber frame
    pb.add_box((cx, y_face - 0.028, z_base + height * 0.72), (0.18, 0.022, 0.18), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((cx, y_face - 0.030, z_base + height * 0.72), (0.12, 0.016, 0.12), "Mat_Prop_Iron", IRON_DARK)
    # Wrought-iron strap hinges (left side) & gleaming brass knob (right side)
    for hz in (z_base + height * 0.24, z_base + height * 0.64):
        pb.add_box((cx - width * 0.22, y_face - 0.028, hz), (width * 0.44, 0.016, 0.036), "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((cx + width * 0.30, y_face - 0.038, z_base + height * 0.45), 0.030, 0.030, 0.020, 8, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=(90.0, 0.0, 0.0))


def _add_firewood_rack(pb: PartBuilder, x: float, y: float, z: float) -> None:
    """Tidy cottage lean-to firewood log stack with bright cut log ends."""
    # Lean-to timber side cheeks & sloped rain hood (compact 0.48u length)
    for sy in (-0.21, 0.21):
        pb.add_box((x, y + sy, z + 0.24), (0.22, 0.042, 0.48), "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((x - 0.02, y, z + 0.50), (0.30, 0.50, 0.042), "Mat_Arch_Timber", WARM_TIMBER, rot_deg=(0.0, -16.0, 0.0))
    # 3 stacked rows of split hearth logs (bark cylinder + pale cut end caps)
    rows = (
        (0.082, (-0.13, -0.044, 0.044, 0.13)),
        (0.185, (-0.088, 0.0, 0.088)),
        (0.282, (-0.044, 0.044)),
    )
    for rz, ys in rows:
        for ly in ys:
            pb.add_frustum((x, y + ly, z + rz), 0.048, 0.046, 0.20, 7, "Mat_Prop_Log", LOG_BARK, rot_deg=(0.0, 90.0, 0.0))
            pb.add_frustum((x - 0.102, y + ly, z + rz), 0.041, 0.041, 0.010, 7, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 90.0, 0.0))


def build_cottage_handcrafted(
    out_dir: str,
    stem: str = "cottage_v2_review",
) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=402)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Grounded proportions centered harmoniously inside 3x3 ([-1.38, +1.38])
    yo = 0.08
    x0, x1 = -1.04, 1.04
    y0, y1 = -0.64 + yo, 0.88 + yo
    cx = 0.0
    cy = (y0 + y1) * 0.5  # +0.20

    # 1. Riverstone Plinth Foundation (z: 0.0 -> 0.34)
    pb.add_box((cx, cy, 0.08), (x1 - x0 + 0.12, y1 - y0 + 0.12, 0.16), "Mat_Arch_Stone", STONE_DARK, bevel=0.014)
    pb.add_box((cx, cy, 0.17), (x1 - x0, y1 - y0, 0.34), "Mat_Arch_Stone", STONE_WARM, bevel=0.010)
    pb.add_box((cx, cy, 0.33), (x1 - x0 + 0.07, y1 - y0 + 0.07, 0.06), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.008)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            px = (x1 if sx > 0 else x0) - sx * 0.10
            py = (y1 if sy > 0 else y0) - sy * 0.10
            pb.add_box((px, py, 0.17), (0.25, 0.25, 0.28), "Mat_Arch_Stone", RIVERSTONE_COURSES[0 if sx * sy > 0 else 1])

    # 2. Warm Cream-Ivory Plaster & Slender Oak Half-Timber Walls (z: 0.34 -> 1.56)
    z0, z1 = 0.34, 1.56
    pb.add_box((cx, cy, (z0 + z1) * 0.5), (x1 - x0, y1 - y0, z1 - z0), "Mat_Arch_Plaster", CREAM_PLASTER, bevel=0.010)
    _add_tudor_framing(
        pb, x0, x1, y0, y1, z0, z1,
        x_posts=(0.04,),
        y_posts=(cy,),
        timber_hex=WARM_TIMBER,
        corner_braces=True,
        proud=0.026,
    )

    # 3. Covered Timber Front-Left Porch (x: -0.94..-0.02, y: -1.10..-0.64 + yo)
    door_x = -0.48
    pb.add_box((door_x, -0.88 + yo, 0.095), (0.94, 0.48, 0.19), "Mat_Arch_Stone", STONE_MID, bevel=0.012)
    pb.add_box((door_x, -1.16 + yo, 0.045), (0.68, 0.18, 0.09), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.008)
    for px in (-0.88, -0.08):
        pb.add_box((px, -1.04 + yo, 0.72), (0.078, 0.078, 1.06), "Mat_Arch_Timber", DARK_OAK)
        pb.add_box((px, -1.04 + yo, 0.22), (0.115, 0.115, 0.08), "Mat_Arch_Stone", STONE_LIGHT)
        pb.add_beam_between((px, -1.04 + yo, 1.04), (px, -0.82 + yo, 1.24), 0.045, 0.045, "Mat_Arch_Timber", WARM_TIMBER)
    pb.add_box((door_x, -1.04 + yo, 1.23), (0.94, 0.08, 0.08), "Mat_Arch_Timber", DARK_OAK)
    pb.add_shingle_slope(
        (-0.98, -1.14 + yo, 1.22), (0.02, -1.14 + yo, 1.22),
        (-0.98, -0.64 + yo, 1.54), (0.02, -0.64 + yo, 1.54),
        shingle_palette=CEDAR_SHINGLE_ROOF,
        shingle_w=0.29,
        shingle_h=0.28,
    )
    sockets["light_lantern_01"] = pb.add_lantern(em, (-0.08, -1.10 + yo, 1.10), scale=0.84)
    _add_cottage_door(pb, door_x, y0, 0.19, width=0.56, height=0.94)

    # 4. Forest-Green Shuttered Windows w/ Overflowing Flowerboxes (All 4 facades!)
    pb.add_shuttered_window(em, (0.54, y0, 0.98), 0.44, 0.48, facing="-Y", frame_hex=DARK_OAK, shutter_hex=SHUTTER_GREEN)
    pb.add_shuttered_window(em, (x1, 0.06 + yo, 0.98), 0.42, 0.46, facing="+X", frame_hex=DARK_OAK, shutter_hex=SHUTTER_GREEN)
    pb.add_shuttered_window(em, (x0, 0.34 + yo, 0.98), 0.40, 0.46, facing="-X", frame_hex=DARK_OAK, shutter_hex=SHUTTER_GREEN)
    pb.add_shuttered_window(em, (-0.36, y1, 0.98), 0.42, 0.46, facing="+Y", frame_hex=DARK_OAK, shutter_hex=SHUTTER_GREEN)

    # 5. Steep Warm Amber-Cedar Shingle Gable Roof (z: 1.54 -> ridge 2.86) + Attic Gables + Proud Front Dormer!
    pb.add_gable_prism("X", x0, x1, y0, y1, z1, 2.82, "Mat_Arch_Plaster", CREAM_PLASTER)
    for gx in (x0 - 0.015, x1 + 0.015):
        pb.add_box((gx, cy, 2.18), (0.055, 0.072, 1.18), "Mat_Arch_Timber", WARM_TIMBER)
        pb.add_recessed_window(
            em, (gx + (0.018 if gx > 0 else -0.018), cy, 2.04),
            0.30, 0.34, facing="+X" if gx > 0 else "-X", frame_hex=DARK_OAK, mullions=True,
        )
    pb.add_gable_roof(
        "X", x0, x1, y0, y1, z1 - 0.04, 2.86,
        shingle_palette=CEDAR_SHINGLE_ROOF,
        timber_hex=DARK_OAK,
        overhang=0.19,
        shingle_w=0.31,
        shingle_h=0.29,
    )
    # Crisp proud storybook front roof dormer (y_face sits proud of main roof slope so full window glows!)
    _add_roof_dormer(
        pb, em, 0.46, -0.62 + yo, 1.84,
        width=0.52, height=0.46, depth=0.66,
        roof_palette=CEDAR_SHINGLE_ROOF,
    )

    # 6. Dressed Stone-Base & Kiln-Brick Hearth Chimney (Rear-Right wall x=+0.74, y=+0.84+yo -> z_pot=3.24)
    ch_x, ch_y = 0.74, 0.84 + yo
    # Coursed fieldstone chimney breast stepping cleanly into brick stack
    for ci, (cz, ch_h, cw, cd) in enumerate((
        (0.18, 0.36, 0.56, 0.50),
        (0.54, 0.36, 0.52, 0.46),
        (0.88, 0.34, 0.48, 0.44),
        (1.18, 0.28, 0.45, 0.42),
    )):
        pb.add_box((ch_x, ch_y + 0.04, cz), (cw, cd, ch_h), "Mat_Arch_Stone", RIVERSTONE_COURSES[ci % len(RIVERSTONE_COURSES)], bevel=0.010)
    pb.add_box((ch_x, ch_y + 0.04, 1.35), (0.50, 0.46, 0.065), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.008)
    _add_tapered_brick_chimney(pb, ch_x, ch_y, 1.38, 2.94, w=0.40, d=0.40)

    # 7. Cozy Yard Life Details (strictly inside [-1.40, +1.40], ZERO dirt slab!)
    # Left-side covered firewood rack cleanly forward of left shuttered window
    _add_firewood_rack(pb, -1.16, -0.34 + yo, 0.0)
    # Front-right rainwater oak barrel w/ iron hoops & sparkling water surface
    pb.add_frustum((1.14, -0.54 + yo, 0.21), 0.145, 0.145, 0.42, 10, "Mat_Prop_Barrel", HONEY_TIMBER, bevel=0.008)
    for hz in (0.11, 0.31):
        pb.add_frustum((1.14, -0.54 + yo, hz), 0.154, 0.154, 0.026, 10, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((1.14, -0.54 + yo, 0.415), 0.125, 0.125, 0.014, 10, "Mat_Prop_Water", WATER_BLUE)
    # Lush blooming garden bush tucked at front-right corner (blooms visible from Hero angle!)
    pb.add_smooth_ellipsoid((0.90, -0.88 + yo, 0.16), (0.18, 0.16, 0.15), "Mat_Foliage_Shrub", FLOWER_GREENS[0], u_segs=7, v_segs=5, wobble=0.08)
    pb.add_smooth_ellipsoid((1.03, -0.80 + yo, 0.13), (0.13, 0.12, 0.12), "Mat_Foliage_Shrub", FLOWER_GREENS[1], u_segs=6, v_segs=4, wobble=0.08)
    pb.add_smooth_ellipsoid((0.86, -0.95 + yo, 0.24), (0.048, 0.048, 0.044), "Mat_Prop_Flowers", FLOWER_BLOOMS[0], u_segs=6, v_segs=4, wobble=0.0)
    pb.add_smooth_ellipsoid((0.98, -0.90 + yo, 0.25), (0.046, 0.046, 0.042), "Mat_Prop_Flowers", FLOWER_BLOOMS[1], u_segs=6, v_segs=4, wobble=0.0)
    pb.add_smooth_ellipsoid((1.07, -0.84 + yo, 0.22), (0.042, 0.042, 0.038), "Mat_Prop_Flowers", FLOWER_BLOOMS[3], u_segs=6, v_segs=4, wobble=0.0)
    # Tiny terracotta potted flower resting right by the left porch post!
    pb.add_frustum((-0.90, -0.92 + yo, 0.26), 0.060, 0.078, 0.12, 8, "Mat_Arch_Brick", BRICK_COURSES[0])
    pb.add_smooth_ellipsoid((-0.90, -0.92 + yo, 0.36), (0.072, 0.072, 0.062), "Mat_Foliage_Shrub", FLOWER_GREENS[1], u_segs=6, v_segs=4, wobble=0.06)
    pb.add_smooth_ellipsoid((-0.90, -0.95 + yo, 0.41), (0.036, 0.036, 0.032), "Mat_Prop_Flowers", FLOWER_BLOOMS[3], u_segs=6, v_segs=4, wobble=0.0)

    # Organic warm sandstone stepping pavers leading to porch step (safely inside 3x3!)
    pb.add_stepping_stones(
        [
            (-0.48, -1.28 + yo, 0.20, 0.12),
            (-0.14, -1.26 + yo, 0.17, 0.11),
            (-0.78, -1.22 + yo, 0.16, 0.10),
        ],
        palette=PAVER_WARM,
    )

    # Warm dusk/night window glow sockets
    sockets["light_window_01"] = (0.54, y0 - 0.14, 0.98)
    sockets["light_window_02"] = (x1 + 0.14, 0.06 + yo, 0.98)
    sockets["light_window_03"] = (0.46, -0.74 + yo, 2.08)

    pb.to_object("Cottage_Handcrafted_Body")
    em.to_object("Cottage_Handcrafted_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(3, 3))


# ===========================================================================
# Reusable Primitive / Early-Civilization (Tier 1: Lv.1-3) Helpers
#   Lush sculpted layered reed-thatch (ZERO harsh stripes!), rough-hewn round
#   timber posts, riverstone hearths & woven wattle craftsmanship!
# ===========================================================================


def _add_sculpted_thatch_roof(
    pb: PartBuilder,
    ridge_axis: str,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_ridge: float,
    *,
    overhang: float = 0.26,
    n_tiers: int = 4,
    cross_horns: bool = True,
    timber_hex: str = DARK_OAK,
) -> None:
    """
    Handcrafted plush layered golden-straw reed thatch gable roof:
    - Solid warm timber soffit deck underneath (zero light leaks)
    - Smooth sun-gradient flowing reed-blanket tiers stepping from thick cushioned
      scalloped eave bundles up to a sunlit ridge (ZERO checkerboard & ZERO harsh stripes!)
    - Bundled reed ridge bolster roll w/ twine bindings & optional crossed wooden ridge horns
    - Projecting round-log purlin ends beneath gable overhangs
    """
    cx = (x0 + x1) * 0.5
    cy = (y0 + y1) * 0.5
    span_x = (x1 - x0) + overhang * 2.0
    span_y = (y1 - y0) + overhang * 2.0
    # Warm sun-bleached top -> deeper honey-gold shadowed eaves (monotonic vertical gradient!)
    tier_gradient = ("#CF9C3E", "#D8A747", "#E1B352", "#E8BE5E", "#ECC568")

    def tier_color(ti: int) -> str:
        idx = int(round((ti / max(1, n_tiers - 1)) * (len(tier_gradient) - 1)))
        return tier_gradient[max(0, min(len(tier_gradient) - 1, idx))]

    def build_slope(sign: float) -> None:
        if ridge_axis == "X":
            half_run = span_y * 0.5
            len_u = span_x
            eave_y = cy + sign * (half_run - 0.04)
            ridge_y = cy
            dx_u = len_u * 0.5 - 0.04
            soffit_v = [
                (cx - dx_u, eave_y, z_eave - 0.07),
                (cx + dx_u, eave_y, z_eave - 0.07),
                (cx + dx_u, ridge_y, z_ridge - 0.07),
                (cx - dx_u, ridge_y, z_ridge - 0.07),
                (cx - dx_u, eave_y, z_eave + 0.01),
                (cx + dx_u, eave_y, z_eave + 0.01),
                (cx + dx_u, ridge_y, z_ridge + 0.01),
                (cx - dx_u, ridge_y, z_ridge + 0.01),
            ]
            soffit_f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
            pb.add_solid(soffit_v, soffit_f, "Mat_Arch_Timber", timber_hex)

            for ti in range(n_tiers):
                t0 = max(0.0, (ti / n_tiers) - (0.04 if ti > 0 else 0.0))
                t1 = min(1.0, ((ti + 1) / n_tiers) + 0.035)
                thick_bot = 0.145 - 0.015 * ti
                thick_top = 0.115 - 0.012 * ti
                lift = ti * 0.016
                ya = cy + sign * (half_run * (1.0 - t0) + (0.022 if ti > 0 else 0.0))
                yb = cy + sign * (half_run * (1.0 - t1))
                za = z_eave + (z_ridge - z_eave) * t0 - (0.032 if ti == 0 else 0.0) + lift
                zb = z_eave + (z_ridge - z_eave) * t1 + lift

                # Continuous sculpted reed tier slab (smooth, zero vertical grid seams!)
                xa0 = cx - len_u * 0.5
                xb0 = cx + len_u * 0.5
                col = tier_color(ti)
                verts = [
                    (xa0, ya, za - 0.01),
                    (xb0, ya, za - 0.01),
                    (xb0, yb, zb - 0.01),
                    (xa0, yb, zb - 0.01),
                    (xa0, ya - sign * 0.025, za + thick_bot),
                    (xb0, ya - sign * 0.025, za + thick_bot),
                    (xb0, yb, zb + thick_top),
                    (xa0, yb, zb + thick_top),
                ]
                faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
                pb.add_solid(verts, faces, "Mat_Arch_Roof", col, bevel=0.016)

                # Soft staggered hand-trimmed reed-bundle overhangs along lower lip of each course
                bundle_w = 0.38
                n_b = max(3, int(round(len_u / bundle_w)))
                bw = len_u / n_b
                stagger = (bw * 0.45) if (ti % 2 == 1) else 0.0
                for bi in range(n_b):
                    bx0 = max(xa0 + 0.02, xa0 + bi * bw + stagger - bw * 0.45)
                    bx1 = min(xb0 - 0.02, bx0 + bw * 0.72)
                    if bx1 - bx0 < 0.14:
                        continue
                    out_bump = 0.028 + ((bi * 5 + ti * 3) % 3) * 0.010
                    b_thick = thick_bot * 0.56
                    # Gentle organic vertical reed taper hugging the lower lip of the tier
                    y_tip = ya + sign * out_bump
                    y_back = ya + (yb - ya) * 0.34
                    z_back = za + (zb - za) * 0.34
                    bverts = [
                        (bx0, y_tip, za - 0.012),
                        (bx1, y_tip, za - 0.012),
                        (bx1, y_back, z_back),
                        (bx0, y_back, z_back),
                        (bx0, y_tip - sign * 0.015, za + b_thick),
                        (bx1, y_tip - sign * 0.015, za + b_thick),
                        (bx1, y_back, z_back + b_thick * 0.85),
                        (bx0, y_back, z_back + b_thick * 0.85),
                    ]
                    pb.add_solid(bverts, faces, "Mat_Arch_Roof", col, jitter=0.012, bevel=0.010)
        else:
            half_run = span_x * 0.5
            len_u = span_y
            eave_x = cx + sign * (half_run - 0.04)
            ridge_x = cx
            dy_u = len_u * 0.5 - 0.04
            soffit_v = [
                (eave_x, cy - dy_u, z_eave - 0.07),
                (eave_x, cy + dy_u, z_eave - 0.07),
                (ridge_x, cy + dy_u, z_ridge - 0.07),
                (ridge_x, cy - dy_u, z_ridge - 0.07),
                (eave_x, cy - dy_u, z_eave + 0.01),
                (eave_x, cy + dy_u, z_eave + 0.01),
                (ridge_x, cy + dy_u, z_ridge + 0.01),
                (ridge_x, cy - dy_u, z_ridge + 0.01),
            ]
            soffit_f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
            pb.add_solid(soffit_v, soffit_f, "Mat_Arch_Timber", timber_hex)

            for ti in range(n_tiers):
                t0 = max(0.0, (ti / n_tiers) - (0.04 if ti > 0 else 0.0))
                t1 = min(1.0, ((ti + 1) / n_tiers) + 0.035)
                thick_bot = 0.132 - 0.014 * ti
                thick_top = 0.102 - 0.010 * ti
                lift = ti * 0.014
                xa = cx + sign * (half_run * (1.0 - t0) + (0.020 if ti > 0 else 0.0))
                xb = cx + sign * (half_run * (1.0 - t1))
                za = z_eave + (z_ridge - z_eave) * t0 - (0.026 if ti == 0 else 0.0) + lift
                zb = z_eave + (z_ridge - z_eave) * t1 + lift
                ya0 = cy - len_u * 0.5
                yb0 = cy + len_u * 0.5
                col = tier_color(ti)
                verts = [
                    (xa, ya0, za - 0.01),
                    (xa, yb0, za - 0.01),
                    (xb, yb0, zb - 0.01),
                    (xb, ya0, zb - 0.01),
                    (xa - sign * 0.022, ya0, za + thick_bot),
                    (xa - sign * 0.022, yb0, za + thick_bot),
                    (xb, yb0, zb + thick_top),
                    (xb, ya0, zb + thick_top),
                ]
                faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
                pb.add_solid(verts, faces, "Mat_Arch_Roof", col, bevel=0.014)

    build_slope(-1.0)
    build_slope(1.0)

    # Plump bundled reed ridge cap roll + dark twine bindings + rustic crossed wooden horns!
    ridge_z = z_ridge + 0.115
    if ridge_axis == "X":
        pb.add_frustum((cx, cy, ridge_z), 0.112, 0.112, span_x + 0.06, 8, "Mat_Arch_Roof", "#DFB14F", rot_deg=(0.0, 90.0, 0.0))
        n_ties = max(2, int(round(span_x / 0.80)))
        for k in range(n_ties):
            tx = (cx - span_x * 0.36) + (span_x * 0.72 * k / max(1, n_ties - 1))
            pb.add_frustum((tx, cy, ridge_z), 0.120, 0.120, 0.042, 8, "Mat_Arch_Timber", timber_hex, rot_deg=(0.0, 90.0, 0.0))
        if cross_horns:
            for ex in (cx - span_x * 0.45, cx + span_x * 0.45):
                pb.add_beam_between((ex, cy - 0.24, ridge_z - 0.16), (ex, cy + 0.16, ridge_z + 0.26), 0.056, 0.056, "Mat_Arch_Timber", timber_hex)
                pb.add_beam_between((ex, cy + 0.24, ridge_z - 0.16), (ex, cy - 0.16, ridge_z + 0.26), 0.056, 0.056, "Mat_Arch_Timber", timber_hex)
        for sy in (-1.0, 1.0):
            pb.add_frustum((cx, cy + sy * (span_y * 0.34), z_eave + (z_ridge - z_eave) * 0.28 - 0.04), 0.052, 0.052, span_x + 0.10, 7, "Mat_Arch_Timber", WARM_TIMBER, rot_deg=(0.0, 90.0, 0.0))
    else:
        pb.add_frustum((cx, cy, ridge_z), 0.100, 0.100, span_y + 0.04, 8, "Mat_Arch_Roof", "#DFB14F", rot_deg=(90.0, 0.0, 0.0))
        if cross_horns:
            ey = cy - span_y * 0.44
            pb.add_beam_between((cx - 0.20, ey, ridge_z - 0.14), (cx + 0.14, ey, ridge_z + 0.22), 0.048, 0.048, "Mat_Arch_Timber", timber_hex)
            pb.add_beam_between((cx + 0.20, ey, ridge_z - 0.14), (cx - 0.14, ey, ridge_z + 0.22), 0.048, 0.048, "Mat_Arch_Timber", timber_hex)


def _add_riverstone_chimney(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    z1: float,
    base_w: float = 0.56,
) -> None:
    """Primitive stacked riverstone chimney (no kiln-fired bricks yet!) with organic stone blocks & cap."""
    h = z1 - z0
    n_tiers = max(6, int(round(h / 0.30)))
    dz = h / n_tiers
    for i in range(n_tiers):
        frac = i / max(1, n_tiers - 1)
        scale = 1.06 - 0.34 * frac
        yaw = ((i % 3) - 1) * 3.0
        cz = z0 + (i + 0.5) * dz
        w_t = base_w * scale
        pb.add_box(
            (x, y, cz),
            (w_t, w_t * 0.94, dz * 1.06),
            "Mat_Arch_Stone",
            RIVERSTONE_COURSES[i % len(RIVERSTONE_COURSES)],
            rot_deg=(0.0, 0.0, yaw),
            bevel=0.016,
        )
        # Organic protruding corner riverstones every other course so it reads hand-stacked!
        if i % 2 == 0:
            for sx, sy in ((-1.0, 1.0), (1.0, -1.0)):
                pb.add_box(
                    (x + sx * w_t * 0.40, y + sy * w_t * 0.38, cz),
                    (w_t * 0.34, w_t * 0.32, dz * 0.88),
                    "Mat_Arch_Stone",
                    RIVERSTONE_COURSES[(i + (1 if sx > 0 else 2)) % len(RIVERSTONE_COURSES)],
                    bevel=0.014,
                )
    top_w = base_w * 0.72
    pb.add_box((x, y, z1 + 0.03), (top_w * 1.18, top_w * 1.12, 0.07), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.012)
    for sx in (-1.0, 1.0):
        pb.add_box((x + sx * (top_w * 0.38), y, z1 + 0.12), (0.08, top_w * 0.72, 0.13), "Mat_Arch_Stone", STONE_MID)
    pb.add_box((x, y, z1 + 0.21), (top_w * 1.14, top_w * 1.06, 0.06), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.010)


# ===========================================================================
# TIER 1 (Lv.1-3) PRIMITIVE BUILDING #1 — FOUNDING FRONTIER HALL (5x5)
#   Humble early-civilization founding meeting hall & timber longhouse:
#   - Low riverstone footing boulders + rough-hewn timber sill logs (no stone story!)
#   - 1-story sun-baked wattle-and-daub walls framed by round peeled oak logs
#     & lower split-plank wainscoting
#   - Lush sculpted golden-straw layered reed thatch roof w/ crossed ridge horns
#   - Rough round-log thatched entry porch, split-plank double doors & lanterns
#   - Stacked riverstone chimney (no bricks yet!), rough-hewn wooden flagpole w/
#     homespun frontier pennant, settler campfire ring & split-log bench, crates &
#     grain sack — unmistakably a beginning frontier civilization!
# ===========================================================================


def build_town_hall_t1_primitive(
    out_dir: str,
    stem: str = "town_hall_t1_review",
) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=411)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Clean centered 5x5 layout honoring 0.5u subunit edge breathing room
    yo = 0.22
    x0, x1 = -1.56, 1.56
    y0, y1 = -0.78 + yo, 1.04 + yo
    cx = 0.0
    cy = (y0 + y1) * 0.5  # +0.35

    # 1. Low Fieldstone Footing & Rough-Hewn Timber Sill Beams (z: 0.0 -> 0.24)
    pb.add_box((cx, cy, 0.10), (x1 - x0 + 0.16, y1 - y0 + 0.16, 0.20), "Mat_Arch_Stone", STONE_WARM, bevel=0.016)
    # Chunky irregular riverstone footing stones embedded around base corners & edges
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            pb.add_box(
                (sx * 1.54, cy + sy * 0.90, 0.13),
                (0.32, 0.30, 0.24),
                "Mat_Arch_Stone",
                RIVERSTONE_COURSES[0 if sx * sy > 0 else 2],
                bevel=0.018,
            )
    # Heavy horizontal sill logs resting atop fieldstone footing
    for sy_log in (y0 - 0.02, y1 + 0.02):
        pb.add_frustum((cx, sy_log, 0.23), 0.075, 0.075, (x1 - x0) + 0.26, 8, "Mat_Arch_Timber", LOG_BARK, rot_deg=(0.0, 90.0, 0.0))
    for sx_log in (x0 - 0.02, x1 + 0.02):
        pb.add_frustum((sx_log, cy, 0.23), 0.075, 0.075, (y1 - y0) + 0.26, 8, "Mat_Arch_Timber", LOG_BARK, rot_deg=(90.0, 0.0, 0.0))

    # 2. Humble 1-Story Clay-Daub Hall w/ Low Fieldstone Base & Round Bark-On Oak Logs (ZERO sawn wainscoting!)
    z0, z1 = 0.24, 1.40
    pb.add_box((cx, cy, (z0 + z1) * 0.5), (x1 - x0, y1 - y0, z1 - z0), "Mat_Arch_Plaster", CLAY_DAUB, bevel=0.014)
    # Rugged fieldstone damp-course base skirting around lower clay-daub wall
    pb.add_box((cx, cy, 0.36), (x1 - x0 + 0.06, y1 - y0 + 0.06, 0.26), "Mat_Arch_Stone", STONE_WARM, bevel=0.014)

    # Sturdy round peeled-oak corner & bay wall posts + wall top plates
    for px in (x0, -0.68, 0.68, x1):
        for py in (y0, y1):
            pb.add_frustum((px, py, (z0 + z1) * 0.5), 0.080 if abs(px) > 1.0 else 0.064, 0.074 if abs(px) > 1.0 else 0.060, z1 - z0 + 0.06, 8, "Mat_Arch_Timber", LOG_BARK)
    for py in (cy,):
        for px in (x0, x1):
            pb.add_frustum((px, py, (z0 + z1) * 0.5), 0.064, 0.060, z1 - z0 + 0.04, 8, "Mat_Arch_Timber", LOG_BARK)
    # Top wall plate logs + corner knee braces
    for py in (y0 - 0.02, y1 + 0.02):
        pb.add_frustum((cx, py, z1 - 0.03), 0.068, 0.068, (x1 - x0) + 0.20, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 90.0, 0.0))
    for px in (x0 - 0.02, x1 + 0.02):
        pb.add_frustum((px, cy, z1 - 0.03), 0.068, 0.068, (y1 - y0) + 0.20, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0))
    for fy in (y0 - 0.02, y1 + 0.02):
        pb.add_beam_between((x0 + 0.04, fy, z1 - 0.42), (x0 + 0.42, fy, z1 - 0.04), 0.056, 0.052, "Mat_Arch_Timber", WARM_TIMBER)
        pb.add_beam_between((x1 - 0.04, fy, z1 - 0.42), (x1 - 0.42, fy, z1 - 0.04), 0.056, 0.052, "Mat_Arch_Timber", WARM_TIMBER)

    # 3. Projecting Rustic Riverstone Porch Stoop, Round-Log Posts & Heavy Oak Doors (ZERO milled deck planks!)
    pb.add_box((0.0, -1.04 + yo, 0.11), (1.48, 0.56, 0.22), "Mat_Arch_Stone", STONE_MID, bevel=0.016)
    pb.add_box((0.0, -1.40 + yo, 0.055), (1.14, 0.22, 0.11), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.012)
    for sx in (-1.0, 1.0):
        pb.add_frustum((sx * 0.66, -1.26 + yo, 0.80), 0.070, 0.062, 1.16, 8, "Mat_Arch_Timber", LOG_BARK)
        pb.add_box((sx * 0.66, -1.26 + yo, 0.24), (0.16, 0.16, 0.10), "Mat_Arch_Stone", STONE_LIGHT)
        pb.add_beam_between((sx * 0.66, -1.26 + yo, 1.08), (sx * 0.66, -0.96 + yo, 1.35), 0.048, 0.048, "Mat_Arch_Timber", WARM_TIMBER)
        pb.add_beam_between((sx * 0.66, -1.26 + yo, 1.10), (sx * 0.36, -1.26 + yo, 1.35), 0.048, 0.048, "Mat_Arch_Timber", WARM_TIMBER)
    pb.add_frustum((0.0, -1.26 + yo, 1.36), 0.062, 0.062, 1.52, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 90.0, 0.0))

    # Rustic heavy hewn-oak double doors with wooden latch bars
    door_w, door_h = 0.86, 1.02
    pb.add_box((0.0, y0 - 0.015, 0.22 + door_h * 0.5), (door_w + 0.16, 0.10, door_h + 0.08), "Mat_Arch_Timber", DARK_OAK)
    leaf_w = (door_w - 0.05) * 0.5
    for sx in (-1.0, 1.0):
        lx = sx * (leaf_w * 0.5 + 0.012)
        pb.add_box((lx, y0 - 0.025, 0.22 + door_h * 0.49), (leaf_w, 0.055, door_h * 0.94), "Mat_Arch_Timber", CEDAR_DOOR)
        for hz in (0.46, 0.92):
            pb.add_box((lx, y0 - 0.056, hz), (leaf_w * 0.86, 0.022, 0.055), "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((sx * 0.08, y0 - 0.066, 0.70), 0.032, 0.032, 0.022, 8, "Mat_Prop_Iron", IRON_DARK, rot_deg=(90.0, 0.0, 0.0))

    # Primitive burning wooden frontier torches flanking the riverstone entry steps (NO glass lanterns!)
    sockets["light_lantern_01"] = _add_primitive_torch(pb, em, (-0.94, -1.42 + yo, 0.0), height=1.08, lean_deg=(4.0, -4.0))
    sockets["light_lantern_02"] = _add_primitive_torch(pb, em, (0.94, -1.42 + yo, 0.0), height=1.08, lean_deg=(4.0, 4.0))

    # 4. Humble Rough-Timber Shuttered Windows (Warm natural oak shutters — NO royal blue!)
    for sx in (-1.0, 1.0):
        pb.add_shuttered_window(em, (sx * 1.14, y0, 0.92), 0.40, 0.42, facing="-Y", frame_hex=DARK_OAK, shutter_hex=CEDAR_DOOR, flower_colors=None)
        pb.add_shuttered_window(em, (sx * 1.56, -0.24 + yo, 0.92), 0.38, 0.42, facing="+X" if sx > 0 else "-X", frame_hex=DARK_OAK, shutter_hex=CEDAR_DOOR, flower_colors=None)
        pb.add_shuttered_window(em, (sx * 1.56, 0.56 + yo, 0.92), 0.38, 0.42, facing="+X" if sx > 0 else "-X", frame_hex=DARK_OAK, shutter_hex=CEDAR_DOOR, flower_colors=None)
        pb.add_shuttered_window(em, (sx * 0.78, y1, 0.92), 0.40, 0.42, facing="+Y", frame_hex=DARK_OAK, shutter_hex=CEDAR_DOOR, flower_colors=None)

    # 5. Sculpted Layered Golden-Straw Thatch Roofs (Main Longhouse + Clean Front Porch Gable!)
    pb.add_gable_prism("X", x0, x1, y0, y1, z1, 2.58, "Mat_Arch_Plaster", CLAY_DAUB)
    for gx in (x0 - 0.015, x1 + 0.015):
        pb.add_box((gx, cy, 1.96), (0.055, 0.08, 1.08), "Mat_Arch_Timber", WARM_TIMBER)
        pb.add_box((gx, cy, 2.02), (0.06, 0.24, 0.22), "Mat_Arch_Timber", DARK_OAK)
    _add_sculpted_thatch_roof(
        pb, "X", x0, x1, y0, y1, z_eave=1.36, z_ridge=2.62,
        overhang=0.28, n_tiers=4, cross_horns=True,
    )
    # Intersecting thatched front entry porch gable terminating cleanly inside main roof slope!
    pb.add_gable_prism("Y", -0.72, 0.72, -1.28 + yo, -0.46 + yo, 1.36, 2.06, "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((0.0, -1.29 + yo, 1.72), (0.062, 0.05, 0.66), "Mat_Arch_Timber", DARK_OAK)
    _add_sculpted_thatch_roof(
        pb, "Y", -0.72, 0.72, -1.28 + yo, -0.52 + yo, z_eave=1.35, z_ridge=2.08,
        overhang=0.16, n_tiers=3, cross_horns=True,
    )

    # 6. Stacked Riverstone Hearth Chimney (Rear-Right x=+1.22, y=+0.92+yo, z_cap=3.16)
    _add_riverstone_chimney(pb, 1.22, 0.92 + yo, 0.0, 2.95, base_w=0.58)

    # 7. Early-Civilization Settler Courtyard Life (strictly inside [-2.28, +2.28], ZERO dirt slab!)
    # Rough-hewn wooden frontier flagpole + homespun cloth pennant (front-left, clean margin!)
    fp_x, fp_y = -1.78, -1.52 + yo
    pb.add_frustum((fp_x, fp_y, 1.82), 0.056, 0.032, 3.64, 7, "Mat_Arch_Timber", LOG_BARK)
    for bi in range(5):
        ang = bi * (math.pi * 2.0 / 5.0)
        pb.add_smooth_ellipsoid(
            (fp_x + math.cos(ang) * 0.14, fp_y + math.sin(ang) * 0.14, 0.09),
            (0.11, 0.09, 0.08), "Mat_Arch_Stone", RIVERSTONE_COURSES[bi % len(RIVERSTONE_COURSES)],
            u_segs=6, v_segs=4, wobble=0.10,
        )
    pb.add_box((fp_x + 0.30, fp_y, 3.36), (0.58, 0.028, 0.32), "Mat_Arch_Awning", FRONTIER_RUST, rot_deg=(0.0, 0.0, -8.0))
    pb.add_box((fp_x + 0.30, fp_y, 3.36), (0.52, 0.032, 0.11), "Mat_Arch_Awning", LINEN_HOMESPUN, rot_deg=(0.0, 0.0, -8.0))
    pb.add_smooth_ellipsoid((fp_x, fp_y, 3.66), (0.062, 0.062, 0.062), "Mat_Arch_Timber", HONEY_TIMBER, u_segs=6, v_segs=4, wobble=0.0)

    # Community Stone Campfire Ring & Split-Log Gathering Bench (front-right courtyard!)
    cf_x, cf_y = 1.38, -1.42 + yo
    for si in range(8):
        ang = si * (math.pi * 2.0 / 8.0)
        pb.add_smooth_ellipsoid(
            (cf_x + math.cos(ang) * 0.28, cf_y + math.sin(ang) * 0.28, 0.08),
            (0.10, 0.085, 0.075), "Mat_Arch_Stone", RIVERSTONE_COURSES[si % len(RIVERSTONE_COURSES)],
            u_segs=6, v_segs=4, wobble=0.10,
        )
    # Dark ash hearth bed, crossed charred logs & delicate sculpted flame tongue
    pb.add_frustum((cf_x, cf_y, 0.035), 0.21, 0.21, 0.05, 8, "Mat_Prop_Iron", "#4A4642")
    pb.add_frustum((cf_x, cf_y, 0.09), 0.044, 0.038, 0.42, 6, "Mat_Prop_Log", DARK_OAK, rot_deg=(76.0, 0.0, 25.0))
    pb.add_frustum((cf_x, cf_y, 0.10), 0.044, 0.038, 0.42, 6, "Mat_Prop_Log", LOG_BARK, rot_deg=(76.0, 0.0, 115.0))
    pb.add_frustum((cf_x, cf_y, 0.14), 0.088, 0.020, 0.15, 7, "Mat_Prop_Flame", "#E87A2E")
    em.add_box((cf_x, cf_y, 0.12), (0.09, 0.09, 0.09), "Emissive_Hearth")
    sockets["light_hearth_01"] = (cf_x, cf_y, 0.34)
    # Rough split-log community bench right beside the fire!
    pb.add_frustum((1.88, -1.04 + yo, 0.20), 0.11, 0.11, 0.72, 7, "Mat_Prop_Log", HONEY_TIMBER, rot_deg=(90.0, 0.0, -28.0))
    pb.add_box((1.88, -1.04 + yo, 0.27), (0.16, 0.70, 0.04), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 0.0, -28.0))

    # Starter supply crate & tied linen sack tucked cleanly by front-left wall (clear of flagpole!)
    pb.add_box((-1.32, -1.04 + yo, 0.16), (0.34, 0.34, 0.32), "Mat_Prop_Crate", CEDAR_DOOR, rot_deg=(0.0, 0.0, 12.0))
    pb.add_smooth_ellipsoid((-1.72, -0.82 + yo, 0.20), (0.17, 0.14, 0.21), "Mat_Prop_Sack", LINEN_HOMESPUN, u_segs=7, v_segs=5, wobble=0.06)
    pb.add_frustum((1.36, -0.94 + yo, 0.18), 0.14, 0.15, 0.36, 8, "Mat_Prop_Log", LOG_BARK)
    pb.add_frustum((1.36, -0.94 + yo, 0.362), 0.132, 0.132, 0.012, 8, "Mat_Prop_LogEnd", LOG_CUT_END)

    # Organic warm flat riverstone stepping stones leading up to front porch steps
    pb.add_stepping_stones(
        [
            (-0.28, -1.76 + yo, 0.28, 0.19),
            (0.28, -1.74 + yo, 0.26, 0.18),
            (0.02, -1.96 + yo, 0.24, 0.16),
            (-0.62, -1.90 + yo, 0.20, 0.14),
        ],
        palette=PAVER_WARM,
    )

    # Warm evening window glow sockets
    sockets["light_window_01"] = (-1.14, y0 - 0.14, 0.92)
    sockets["light_window_02"] = (1.14, y0 - 0.14, 0.92)
    sockets["light_window_03"] = (1.70, -0.24 + yo, 0.92)

    pb.to_object("TownHall_T1_Primitive_Body")
    em.to_object("TownHall_T1_Primitive_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(5, 5))


# ===========================================================================
# TIER 1 (Lv.1) PIONEER FOUNDER'S CAMP — TOWN HALL Lv.1 (5x5)
#   True Day-1 wilderness landing camp — unmistakably humble & primitive:
#   - Open-front lashed round-oak timber pavilion w/ sun-warmed cream-linen
#     & frontier-rust stretched canvas A-frame canopy + taut guy-ropes & pegs
#   - Half-height woven-wattle windbreak walls & split-plank timber platform
#   - Visible interior Founder's Map Table w/ unrolled parchment map & lantern,
#     plus unloaded starter crates, barrel & tied linen grain sacks
#   - Front-right stone campfire ring w/ 3-pole wooden cooking tripod & hanging
#     cast-iron kettle + two split-log benches
#   - Rock-cairn timber flagpole w/ triangular frontier pennant, fresh-cut
#     stacked pine logs, chopping stump w/ wedged axe & flat riverstone pavers!
# ===========================================================================


def _add_primitive_torch(
    pb: PartBuilder,
    em: EmissiveBuilder,
    base_pos: tuple[float, float, float],
    height: float = 0.96,
    lean_deg: tuple[float, float] = (0.0, 0.0),
    braced_stones: bool = True,
) -> tuple[float, float, float]:
    """
    Authentic Day-1 primitive burning wooden torch stake (NO glass or iron lantern!):
    Rough peeled-bark stake bound w/ rawhide at a charred pitch-soaked fire cup,
    sculpted orange flame petals & warm Emissive_Lantern core. Returns light socket pos.
    """
    bx, by, bz = base_pos
    rx, ry = lean_deg
    # Subtle lean offset at top of stake
    tx = bx + math.sin(math.radians(ry)) * height
    ty = by - math.sin(math.radians(rx)) * height
    tz = bz + math.cos(math.radians(rx)) * math.cos(math.radians(ry)) * height

    if braced_stones and bz <= 0.05:
        for si in range(4):
            ang = si * (math.pi * 0.5) + 0.4
            pb.add_smooth_ellipsoid(
                (bx + math.cos(ang) * 0.095, by + math.sin(ang) * 0.095, bz + 0.05),
                (0.075, 0.068, 0.055),
                "Mat_Arch_Stone",
                RIVERSTONE_COURSES[si % len(RIVERSTONE_COURSES)],
                u_segs=6, v_segs=4, wobble=0.10,
            )

    # Rough tapered bark-on torch pole
    pb.add_beam_between((bx, by, bz), (tx, ty, tz), 0.052, 0.046, "Mat_Arch_Timber", LOG_BARK)
    # Charred pitch-wrapped torch head cup + leather binding collar
    pb.add_frustum((tx, ty, tz - 0.07), 0.056, 0.048, 0.08, 7, "Mat_Arch_Awning", CANVAS_LEATHER)
    pb.add_frustum((tx, ty, tz + 0.02), 0.052, 0.074, 0.14, 7, "Mat_Prop_Iron", "#3D352E")
    # Sculpted licking warm flame petals + glowing fire core
    pb.add_frustum((tx, ty, tz + 0.16), 0.078, 0.016, 0.21, 7, "Mat_Prop_Flame", "#EE7B28")
    pb.add_frustum((tx + 0.02, ty - 0.01, tz + 0.14), 0.046, 0.012, 0.14, 6, "Mat_Prop_Flame", "#F6B13A", rot_deg=(8.0, 12.0, 0.0))
    em.add_box((tx, ty, tz + 0.13), (0.085, 0.085, 0.10), "Emissive_Lantern")
    return (tx, ty, tz + 0.20)


def _add_dark_leather_hide_wall(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    z0: float,
    z1: float,
    *,
    n_stakes: int = 4,
    thick: float = 0.068,
) -> None:
    """
    Primitive dark tanned-leather / cured-hide tent skirt stretched tightly between
    rough bark-on wooden stakes with subtle stitched hide sections, bottom leather
    peg loops & rawhide cord lashings — grounded directly onto grass (ZERO pale
    drywall paneling, ZERO concrete slab, ZERO milled lumber!).
    """
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    seg_len = math.hypot(dx, dy)
    if seg_len < 0.05:
        return
    h = z1 - z0
    ang_deg = math.degrees(math.atan2(dy, dx))
    nx, ny = -dy / seg_len, dx / seg_len

    # Subtle stitched dark-leather hide panels (rich warm dark-umber tanned leather!)
    n_hides = max(2, int(round(seg_len / 0.56)))
    hide_cols = (DARK_LEATHER, DARK_LEATHER_MID, DARK_LEATHER_DEEP)
    for hi in range(n_hides):
        t0 = hi / n_hides
        t1 = (hi + 1) / n_hides
        tm = (t0 + t1) * 0.5
        hx = x0 + dx * tm
        hy = y0 + dy * tm
        hw = (seg_len / n_hides) + 0.015
        # Slight natural outward flare at bottom where hide meets grass!
        pb.add_box(
            (hx, hy, z0 + h * 0.50),
            (hw, thick, h),
            "Mat_Arch_Awning",
            hide_cols[hi % len(hide_cols)],
            rot_deg=(0.0, 0.0, ang_deg),
            bevel=0.010,
        )
        # Subtle stitched dark-hide bottom mud-flap trim hugging the grass
        pb.add_box(
            (hx, hy, z0 + 0.045),
            (hw, thick + 0.024, 0.09),
            "Mat_Arch_Awning",
            DARK_LEATHER_DEEP,
            rot_deg=(0.0, 0.0, ang_deg),
        )
        # Subtle rawhide stitch seam between hides
        if hi > 0:
            sx = x0 + dx * t0
            sy = y0 + dy * t0
            for sz in (z0 + h * 0.28, z0 + h * 0.54, z0 + h * 0.80):
                pb.add_box(
                    (sx + nx * (thick * 0.42), sy + ny * (thick * 0.42), sz),
                    (0.055, 0.018, 0.018),
                    "Mat_Prop_Rope",
                    RAWHIDE_CORD,
                    rot_deg=(0.0, 0.0, ang_deg),
                )
                pb.add_box(
                    (sx - nx * (thick * 0.42), sy - ny * (thick * 0.42), sz),
                    (0.055, 0.018, 0.018),
                    "Mat_Prop_Rope",
                    RAWHIDE_CORD,
                    rot_deg=(0.0, 0.0, ang_deg),
                )

    # Rough bark-on vertical tent stakes with rawhide top lashings
    for i in range(n_stakes):
        t = i / max(1, n_stakes - 1)
        sx = x0 + dx * t
        sy = y0 + dy * t
        pb.add_frustum((sx, sy, z0 + h * 0.5), 0.036, 0.030, h + 0.06, 7, "Mat_Arch_Timber", LOG_BARK)
        pb.add_frustum((sx, sy, z1 - 0.05), 0.042, 0.042, 0.045, 7, "Mat_Prop_Rope", RAWHIDE_CORD)
    # Single rough horizontal peeled sapling eave pole along top of leather skirt
    pb.add_beam_between(
        (x0, y0, z1 + 0.01),
        (x1, y1, z1 + 0.01),
        width=0.054, depth=0.054,
        mat_name="Mat_Arch_Timber",
        hex_color=DARK_OAK,
    )


def _add_pitched_canvas_roof(
    pb: PartBuilder,
    ridge_axis: str,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_ridge: float,
    *,
    overhang_u: float = 0.24,
    overhang_v: float = 0.24,
    sag: float = 0.055,
    cross_horns: bool = True,
    add_guy_ropes: bool = True,
    guy_sides: tuple[float, ...] = (-1.0, 1.0),
    panel_colors: tuple[str, ...] | None = None,
    ridge_color: str = CANVAS_WEAVE,
) -> None:
    """
    Reusable Tier-1 Frontier Construction Helper (Zero circus stripes!):
    Organic sun-warmed unbleached linen canvas pitched roof over exposed peeled-oak
    rafters, stitched leather corner reinforcements, subtle catenary cloth drape,
    hemp ridge-lashings & taut staked guy-ropes!
    """
    cx = (x0 + x1) * 0.5
    cy = (y0 + y1) * 0.5
    thick = 0.056

    if ridge_axis == "X":
        rx0, rx1 = x0 - overhang_u, x1 + overhang_u
        span_x = rx1 - rx0
        # Exposed ridgepole + crossed end horns
        pb.add_frustum((cx, cy, z_ridge + 0.02), 0.058, 0.058, span_x + 0.36, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 90.0, 0.0))
        if cross_horns:
            for ex in (rx0 + 0.14, rx1 - 0.14):
                pb.add_beam_between((ex, cy - 0.20, z_ridge - 0.14), (ex, cy + 0.15, z_ridge + 0.22), 0.046, 0.046, "Mat_Arch_Timber", DARK_OAK)
                pb.add_beam_between((ex, cy + 0.20, z_ridge - 0.14), (ex, cy - 0.15, z_ridge + 0.22), 0.046, 0.046, "Mat_Arch_Timber", DARK_OAK)

        # Exposed interior peeled-oak rafters tucked cleanly beneath the sagged canvas (zero poke-through!)
        n_rafters = max(3, int(round(span_x / 0.76)) + 1)
        for ri in range(n_rafters):
            rx = rx0 + 0.14 + (span_x - 0.28) * (ri / max(1, n_rafters - 1))
            for sgn in (-1.0, 1.0):
                ey = (y0 - overhang_v) if sgn < 0 else (y1 + overhang_v)
                pb.add_beam_between((rx, ey, z_eave - 0.08), (rx, cy, z_ridge - 0.05), 0.042, 0.042, "Mat_Arch_Timber", WARM_TIMBER)

        # Stretched unbleached linen canvas slopes w/ gentle catenary sag & subtle stitched cloth panels
        n_panels = 3
        pw = span_x / n_panels
        panel_cols = panel_colors if panel_colors is not None else (CANVAS_CREAM, CANVAS_OAT, CANVAS_CREAM)
        for sgn in (-1.0, 1.0):
            ey = (y0 - overhang_v) if sgn < 0 else (y1 + overhang_v)
            my = (ey + cy) * 0.5
            mz = (z_eave + z_ridge) * 0.5 - sag
            for pi in range(n_panels):
                xa = rx0 + pi * pw
                xb = xa + pw
                col = panel_cols[pi % len(panel_cols)]
                for (ya, za, yb, zb) in (
                    (ey, z_eave - 0.02, my, mz),
                    (my, mz, cy, z_ridge + 0.04),
                ):
                    verts = [
                        (xa, ya, za), (xb, ya, za), (xb, yb, zb), (xa, yb, zb),
                        (xa, ya, za + thick), (xb, ya, za + thick), (xb, yb, zb + thick), (xa, yb, zb + thick),
                    ]
                    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
                    pb.add_solid(verts, faces, "Mat_Arch_Awning", col, bevel=0.006)
            # Subtle stitched leather hem & corner patches (earthy craftsmanship, zero circus valance!)
            pb.add_box((cx, ey + sgn * 0.01, z_eave - 0.015), (span_x + 0.01, 0.036, 0.052), "Mat_Arch_Awning", CANVAS_LEATHER)
            for corner_x in (rx0 + 0.10, rx1 - 0.10):
                pb.add_box((corner_x, ey + sgn * 0.012, z_eave + 0.03), (0.20, 0.050, 0.075), "Mat_Arch_Awning", CANVAS_LEATHER)

            if add_guy_ropes and sgn in guy_sides:
                for gx, sx_out in ((rx0 + 0.08, -1.0), (rx1 - 0.08, 1.0)):
                    peg_x = gx + sx_out * 0.20
                    peg_y = ey + sgn * 0.30
                    pb.add_beam_between((gx, ey, z_eave - 0.01), (peg_x, peg_y, 0.10), 0.017, 0.017, "Mat_Prop_Rope", "#C8A978")
                    pb.add_frustum((peg_x, peg_y, 0.09), 0.024, 0.018, 0.19, 6, "Mat_Arch_Timber", DARK_OAK, rot_deg=(-sgn * 14.0, sx_out * 12.0, 0.0))

        # Stitched weathered leather-and-weave ridge saddle cap + hemp lashing bands
        pb.add_box((cx, cy, z_ridge + 0.082), (span_x + 0.02, 0.22, 0.052), "Mat_Arch_Awning", ridge_color, bevel=0.008)
        for bx in (rx0 + 0.28, cx, rx1 - 0.28):
            pb.add_box((bx, cy, z_ridge + 0.086), (0.065, 0.25, 0.058), "Mat_Arch_Awning", CANVAS_LEATHER)

    else:  # ridge along Y (perpendicular intersecting porch/wing canvas!)
        ry0, ry1 = y0 - overhang_u, y1
        span_y = ry1 - ry0
        cy_p = (ry0 + ry1) * 0.5
        pb.add_frustum((cx, cy_p, z_ridge + 0.02), 0.050, 0.050, span_y + 0.16, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0))
        if cross_horns:
            ey_h = ry0 + 0.12
            pb.add_beam_between((cx - 0.16, ey_h, z_ridge - 0.12), (cx + 0.12, ey_h, z_ridge + 0.18), 0.040, 0.040, "Mat_Arch_Timber", DARK_OAK)
            pb.add_beam_between((cx + 0.16, ey_h, z_ridge - 0.12), (cx - 0.12, ey_h, z_ridge + 0.18), 0.040, 0.040, "Mat_Arch_Timber", DARK_OAK)
        for sgn in (-1.0, 1.0):
            ex = (x0 - overhang_v) if sgn < 0 else (x1 + overhang_v)
            mx = (ex + cx) * 0.5
            mz = (z_eave + z_ridge) * 0.5 - sag * 0.55
            for (xa, za, xb, zb) in (
                (ex, z_eave - 0.02, mx, mz),
                (mx, mz, cx, z_ridge + 0.03),
            ):
                verts = [
                    (xa, ry0, za), (xa, ry1, za), (xb, ry1, zb), (xb, ry0, zb),
                    (xa, ry0, za + thick), (xa, ry1, za + thick), (xb, ry1, zb + thick), (xb, ry0, zb + thick),
                ]
                faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
                pb.add_solid(verts, faces, "Mat_Arch_Awning", CANVAS_OAT, bevel=0.006)
            pb.add_box((ex + sgn * 0.01, cy_p, z_eave - 0.012), (0.034, span_y + 0.01, 0.046), "Mat_Arch_Awning", CANVAS_LEATHER)
            pb.add_beam_between((ex, ry0 + 0.10, z_eave - 0.06), (cx, ry0 + 0.10, z_ridge - 0.04), 0.038, 0.038, "Mat_Arch_Timber", WARM_TIMBER)
        pb.add_box((cx, cy_p, z_ridge + 0.070), (0.18, span_y + 0.02, 0.046), "Mat_Arch_Awning", CANVAS_LEATHER, bevel=0.006)


def build_town_hall_lv1_pioneer(
    out_dir: str,
    stem: str = "town_hall_lv1_review",
) -> AssetExportRecord:
    """
    Town Hall Lv.1 (5x5) — Humble Single-Story Pioneer Chief Tent & Campfire Pit:
    True Day-1 wilderness encampment (clearly larger than a 3x3 Settler Hut, yet
    low, grounded, and basic — ZERO two-story bulk, ZERO concrete slab, ZERO
    milled lumber, ZERO glass lanterns!):
    - Single low-slung unbleached-linen A-frame Chief Tent (eave=0.88, ridge=2.16)
      w/ rich dark tanned-leather lower hide walls laced to rough bark-on poles
    - Open-front indoor-outdoor flow directly onto grass w/ woven rug, Founder's
      Map Table & clay tallow lamp, stowed crates/barrel/sacks
    - Front-right stone campfire pit w/ 3-pole kettle tripod & split-log benches,
      twin primitive burning fire torches, simple lashed flagstick, axe stump & logs!
    """
    clear_scene()
    pb = PartBuilder(seed=416)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Grounded low-slung Chief Tent (2.42 x 1.62 -> noticeably larger than 3x3 Hut's 1.64 x 1.36!)
    px0, px1 = -1.46, 0.96
    py0, py1 = -0.18, 1.44
    pcx = (px0 + px1) * 0.5   # -0.25
    pcy = (py0 + py1) * 0.5   # +0.63
    pw = px1 - px0            # 2.42
    pd = py1 - py0            # 1.62
    eave_z = 1.04
    ridge_z = 2.16

    # 1. Direct-to-Grass Grounding: Organic Corner Riverstones, Woven Earth Rug & Log Threshold (ZERO slab!)
    for sx, sy in (
        (px0 - 0.02, py0 + 0.02), (px1 + 0.02, py0 + 0.02),
        (px0 - 0.02, py1 + 0.02), (px1 + 0.02, py1 + 0.02),
    ):
        pb.add_smooth_ellipsoid(
            (sx, sy, 0.065), (0.17, 0.15, 0.08), "Mat_Arch_Stone",
            RIVERSTONE_COURSES[0 if sx * sy > 0 else 2], u_segs=7, v_segs=4, wobble=0.10,
        )
    # Warm woven frontier rug laid directly on the ground inside the open tent clearing
    pb.add_box((pcx, pcy - 0.26, 0.018), (1.76, 1.08, 0.026), "Mat_Arch_Awning", FRONTIER_RUST)
    pb.add_box((pcx, pcy - 0.26, 0.028), (1.48, 0.84, 0.018), "Mat_Arch_Awning", CANVAS_OCHRE)
    pb.add_box((pcx, pcy - 0.26, 0.036), (1.12, 0.54, 0.014), "Mat_Arch_Awning", CANVAS_WEAVE)
    # Rough peeled round-log threshold edge at front of tent
    pb.add_frustum((pcx, py0 - 0.04, 0.045), 0.055, 0.055, 1.78, 7, "Mat_Arch_Timber", LOG_BARK, rot_deg=(0.0, 90.0, 0.0))

    # 2. Dark Tanned-Leather Lower Hide Walls stretched on Rough Bark-On Stakes (Rear & Sides; Wide Open Front!)
    _add_dark_leather_hide_wall(pb, (px0 + 0.04, py1 - 0.04), (px1 - 0.04, py1 - 0.04), 0.0, eave_z, n_stakes=6)
    _add_dark_leather_hide_wall(pb, (px0 + 0.04, py0 + 0.04), (px0 + 0.04, py1 - 0.04), 0.0, eave_z, n_stakes=4)
    _add_dark_leather_hide_wall(pb, (px1 - 0.04, py0 + 0.04), (px1 - 0.04, py1 - 0.04), 0.0, eave_z, n_stakes=4)
    # Short dark-leather front cheek panels + rolled-back dark-leather entrance flaps framing open interior!
    _add_dark_leather_hide_wall(pb, (px0 + 0.04, py0 + 0.04), (px0 + 0.34, py0 + 0.04), 0.0, eave_z, n_stakes=2)
    _add_dark_leather_hide_wall(pb, (px1 - 0.34, py0 + 0.04), (px1 - 0.04, py0 + 0.04), 0.0, eave_z, n_stakes=2)
    for fx in (px0 + 0.36, px1 - 0.36):
        pb.add_frustum((fx, py0 - 0.02, 0.54), 0.088, 0.115, 0.96, 7, "Mat_Arch_Awning", DARK_LEATHER_MID)
        pb.add_frustum((fx, py0 - 0.02, 0.52), 0.105, 0.105, 0.055, 7, "Mat_Prop_Rope", RAWHIDE_CORD)

    # 3. Grounded Round-Oak A-Frame Tent Poles, Ridgepole & Unbleached-Linen Canvas Roof!
    for sx in (px0 + 0.04, px1 - 0.04):
        # Tall center ridgepole posts at left & right gable ends + diagonal gable hide triangles
        pb.add_frustum((sx, pcy, ridge_z * 0.5), 0.064, 0.052, ridge_z + 0.06, 8, "Mat_Arch_Timber", LOG_BARK)
        # Upper dark-leather stitched gable end-cloth closing left & right gable triangles!
        pb.add_gable_prism("X", sx - 0.03, sx + 0.03, py0 + 0.06, py1 - 0.06, eave_z - 0.02, ridge_z - 0.04, "Mat_Arch_Awning", DARK_LEATHER)
    # Front eave pole & rolled-up spare storm canvas tied cleanly along front overhang
    pb.add_frustum((pcx, py0 + 0.04, eave_z), 0.052, 0.052, pw + 0.34, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 90.0, 0.0))
    pb.add_frustum((pcx, py0 - 0.01, eave_z - 0.05), 0.064, 0.064, 1.62, 8, "Mat_Arch_Awning", CANVAS_WEAVE, rot_deg=(0.0, 90.0, 0.0))
    for strap_x in (pcx - 0.52, pcx, pcx + 0.52):
        pb.add_frustum((strap_x, py0 - 0.01, eave_z - 0.05), 0.072, 0.072, 0.042, 8, "Mat_Arch_Awning", DARK_LEATHER_DEEP, rot_deg=(0.0, 90.0, 0.0))

    # Main low-slung unbleached-linen stretched canvas A-frame roof w/ leather hems & guy-ropes!
    _add_pitched_canvas_roof(
        pb, "X", px0, px1, py0, py1, z_eave=eave_z, z_ridge=ridge_z,
        overhang_u=0.24, overhang_v=0.22, sag=0.028, cross_horns=True,
        add_guy_ropes=True, guy_sides=(1.0,),
    )
    # Front-left & front-right corner guy-ropes staked neatly outward (clear of campfire & front path!)
    for gx, sx_out in ((px0 - 0.16, -1.0), (px1 + 0.16, 1.0)):
        peg_x = gx + sx_out * 0.24
        peg_y = py0 - 0.18
        pb.add_beam_between((gx, py0 - 0.20, eave_z - 0.01), (peg_x, peg_y, 0.09), 0.017, 0.017, "Mat_Prop_Rope", RAWHIDE_CORD)
        pb.add_frustum((peg_x, peg_y, 0.08), 0.024, 0.018, 0.18, 6, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, sx_out * 14.0, 0.0))

    # 4. Humble Sunlit Interior Storytelling (Clearly Visible Under Open Front Eave!)
    # Low rough-hewn wooden Founder's Map Table pulled cleanly forward so map & tallow flame shine!
    tx, ty = pcx - 0.06, py0 + 0.16
    pb.add_box((tx, ty, 0.50), (0.90, 0.48, 0.064), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.008)
    for sx in (-0.34, 0.34):
        pb.add_beam_between((tx + sx, ty - 0.17, 0.02), (tx + sx, ty + 0.17, 0.48), 0.048, 0.048, "Mat_Arch_Timber", DARK_OAK)
        pb.add_beam_between((tx + sx, ty + 0.17, 0.02), (tx + sx, ty - 0.17, 0.48), 0.048, 0.048, "Mat_Arch_Timber", DARK_OAK)
    pb.add_box((tx - 0.06, ty, 0.540), (0.50, 0.32, 0.014), "Mat_Prop_Paper", "#F9EED6", rot_deg=(0.0, 0.0, 6.0))
    pb.add_frustum((tx - 0.31, ty - 0.02, 0.550), 0.024, 0.024, 0.34, 7, "Mat_Prop_Paper", "#E8D4AA", rot_deg=(90.0, 0.0, 6.0))
    pb.add_box((tx - 0.04, ty, 0.551), (0.12, 0.08, 0.008), "Mat_Prop_Ink", FRONTIER_RUST, rot_deg=(0.0, 0.0, 18.0))
    # Tiny glowing terracotta tallow oil-bowl lamp on map table
    pb.add_frustum((tx + 0.28, ty - 0.08, 0.558), 0.048, 0.064, 0.052, 8, "Mat_Arch_Brick", BRICK_COURSES[0])
    pb.add_frustum((tx + 0.28, ty - 0.08, 0.625), 0.036, 0.010, 0.090, 6, "Mat_Prop_Flame", "#F29D35")
    em.add_box((tx + 0.28, ty - 0.08, 0.615), (0.046, 0.046, 0.055), "Emissive_Lantern")
    sockets["light_window_01"] = (tx + 0.22, ty - 0.18, 0.72)

    # Stowed pioneer supplies neatly tucked inside back of tent
    pb.add_box((px0 + 0.42, py1 - 0.34, 0.18), (0.36, 0.34, 0.34), "Mat_Prop_Crate", CEDAR_DOOR, rot_deg=(0.0, 0.0, 10.0))
    pb.add_frustum((px1 - 0.40, py1 - 0.34, 0.22), 0.155, 0.155, 0.42, 10, "Mat_Prop_Barrel", HONEY_TIMBER)
    for hz in (0.12, 0.32):
        pb.add_frustum((px1 - 0.40, py1 - 0.34, hz), 0.165, 0.165, 0.024, 10, "Mat_Prop_Iron", IRON_DARK)
    pb.add_smooth_ellipsoid((pcx + 0.12, py1 - 0.36, 0.18), (0.20, 0.16, 0.22), "Mat_Prop_Sack", LINEN_HOMESPUN, u_segs=7, v_segs=5, wobble=0.06)

    # 5. Outdoor Stone Campfire Pit, 3-Pole Kettle Tripod & Split-Log Benches (Front-Right Clearing!)
    cf_x, cf_y = 0.96, -1.12
    for si in range(9):
        ang = si * (math.pi * 2.0 / 9.0)
        pb.add_smooth_ellipsoid(
            (cf_x + math.cos(ang) * 0.32, cf_y + math.sin(ang) * 0.32, 0.085),
            (0.11, 0.095, 0.08), "Mat_Arch_Stone", RIVERSTONE_COURSES[si % len(RIVERSTONE_COURSES)],
            u_segs=6, v_segs=4, wobble=0.10,
        )
    pb.add_frustum((cf_x, cf_y, 0.035), 0.24, 0.24, 0.05, 8, "Mat_Prop_Iron", "#4A4642")
    pb.add_frustum((cf_x, cf_y, 0.09), 0.044, 0.038, 0.44, 6, "Mat_Prop_Log", DARK_OAK, rot_deg=(76.0, 0.0, 20.0))
    pb.add_frustum((cf_x, cf_y, 0.10), 0.044, 0.038, 0.44, 6, "Mat_Prop_Log", LOG_BARK, rot_deg=(76.0, 0.0, 110.0))
    pb.add_frustum((cf_x, cf_y, 0.16), 0.094, 0.022, 0.18, 7, "Mat_Prop_Flame", "#EC7C2D")
    em.add_box((cf_x, cf_y, 0.13), (0.10, 0.10, 0.10), "Emissive_Hearth")
    sockets["light_hearth_01"] = (cf_x, cf_y, 0.42)

    # 3-Pole Lashed Wooden Cooking Tripod + Cast-Iron Camp Kettle!
    apex = (cf_x, cf_y, 1.06)
    for ti in range(3):
        ang = ti * (math.pi * 2.0 / 3.0) + 0.35
        foot = (cf_x + math.cos(ang) * 0.52, cf_y + math.sin(ang) * 0.52, 0.0)
        pb.add_beam_between(foot, (apex[0] - math.cos(ang) * 0.05, apex[1] - math.sin(ang) * 0.05, apex[2] + 0.08), 0.036, 0.036, "Mat_Arch_Timber", LOG_BARK)
    pb.add_beam_between(apex, (cf_x, cf_y, 0.54), 0.018, 0.018, "Mat_Prop_Iron", IRON_DARK)
    pb.add_smooth_ellipsoid((cf_x, cf_y, 0.42), (0.145, 0.145, 0.125), "Mat_Prop_Iron", IRON_DARK, u_segs=8, v_segs=6, wobble=0.0)
    pb.add_frustum((cf_x, cf_y, 0.52), 0.115, 0.125, 0.04, 8, "Mat_Prop_Iron", "#4A5258")

    # Two warm split-log benches flanking the outdoor campfire pit
    pb.add_frustum((1.68, -0.78, 0.19), 0.11, 0.11, 0.72, 7, "Mat_Prop_Log", HONEY_TIMBER, rot_deg=(90.0, 0.0, -24.0))
    pb.add_box((1.68, -0.78, 0.26), (0.16, 0.68, 0.04), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 0.0, -24.0))
    pb.add_frustum((0.62, -1.82, 0.19), 0.11, 0.11, 0.74, 7, "Mat_Prop_Log", HONEY_TIMBER, rot_deg=(0.0, 90.0, 18.0))
    pb.add_box((0.62, -1.82, 0.26), (0.70, 0.16, 0.04), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 0.0, 18.0))

    # 6. Humble Frontier Camp Perimeter (Twin Fire Torches, Hand-Sewn Pennant Stick, Axe Stump & Cut Logs!)
    # Primitive burning wooden fire torches cleanly flanking the tent corners (zero overlap w/ tripod!)
    sockets["light_lantern_01"] = _add_primitive_torch(pb, em, (-1.18, -0.52, 0.0), height=1.02, lean_deg=(4.0, -4.0))
    sockets["light_lantern_02"] = _add_primitive_torch(pb, em, (0.94, -0.36, 0.0), height=0.98, lean_deg=(3.0, 4.0))

    # Simple rock-braced rough wooden flagstick w/ tapered hand-sewn frontier pennant (front-left)
    fp_x, fp_y = -1.72, -0.86
    pb.add_frustum((fp_x, fp_y, 1.44), 0.048, 0.028, 2.88, 7, "Mat_Arch_Timber", LOG_BARK)
    for bi in range(5):
        ang = bi * (math.pi * 2.0 / 5.0)
        pb.add_smooth_ellipsoid(
            (fp_x + math.cos(ang) * 0.14, fp_y + math.sin(ang) * 0.14, 0.085),
            (0.11, 0.095, 0.08), "Mat_Arch_Stone", RIVERSTONE_COURSES[bi % len(RIVERSTONE_COURSES)],
            u_segs=6, v_segs=4, wobble=0.10,
        )
    # Tapered cloth pennant tied w/ rawhide loops (organic triangular silhouette!)
    p_verts = [
        (fp_x + 0.04, fp_y - 0.014, 2.50), (fp_x + 0.56, fp_y - 0.044, 2.61), (fp_x + 0.04, fp_y - 0.014, 2.75),
        (fp_x + 0.04, fp_y + 0.014, 2.50), (fp_x + 0.56, fp_y - 0.016, 2.61), (fp_x + 0.04, fp_y + 0.014, 2.75),
    ]
    p_faces = [(0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)]
    pb.add_solid(p_verts, p_faces, "Mat_Arch_Awning", FRONTIER_RUST)
    pb.add_box((fp_x + 0.11, fp_y - 0.005, 2.62), (0.09, 0.034, 0.22), "Mat_Arch_Awning", CANVAS_OCHRE, rot_deg=(0.0, 0.0, -5.0))
    for tz_l in (2.54, 2.71):
        pb.add_frustum((fp_x + 0.01, fp_y, tz_l), 0.042, 0.042, 0.028, 7, "Mat_Prop_Rope", RAWHIDE_CORD)
    pb.add_smooth_ellipsoid((fp_x, fp_y, 2.90), (0.052, 0.052, 0.052), "Mat_Arch_Timber", HONEY_TIMBER, u_segs=6, v_segs=4, wobble=0.0)

    # Chopping stump with wedged iron camp axe (front-left)
    st_x, st_y = -1.38, -1.46
    pb.add_frustum((st_x, st_y, 0.18), 0.16, 0.15, 0.36, 8, "Mat_Prop_Log", LOG_BARK)
    pb.add_frustum((st_x, st_y, 0.362), 0.145, 0.145, 0.012, 8, "Mat_Prop_LogEnd", LOG_CUT_END)
    pb.add_box((st_x + 0.02, st_y, 0.42), (0.14, 0.032, 0.11), "Mat_Prop_Iron", "#6A757D", rot_deg=(0.0, -18.0, 22.0))
    pb.add_beam_between((st_x + 0.02, st_y, 0.42), (st_x + 0.24, st_y - 0.10, 0.74), 0.032, 0.028, "Mat_Arch_Timber", HONEY_TIMBER)

    # Stacked freshly felled pine logs resting neatly on grass (rear-right yard)
    for lx_off, lz in ((-0.12, 0.11), (0.12, 0.11), (0.0, 0.27)):
        pb.add_frustum((1.54 + lx_off, 0.66, lz), 0.095, 0.092, 0.94, 8, "Mat_Prop_Log", LOG_BARK, rot_deg=(90.0, 0.0, 0.0))
        pb.add_frustum((1.54 + lx_off, 0.188, lz), 0.084, 0.084, 0.010, 8, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(90.0, 0.0, 0.0))

    # Organic warm flat riverstone stepping stones curving to tent entrance & campfire pit
    pb.add_stepping_stones(
        [
            (-0.56, -0.78, 0.28, 0.19),
            (-0.22, -1.16, 0.28, 0.19),
            (0.16, -1.42, 0.24, 0.17),
            (-0.74, -1.44, 0.22, 0.15),
            (-0.32, -1.74, 0.24, 0.16),
        ],
        palette=PAVER_WARM,
    )

    pb.to_object("TownHall_Lv1_Pioneer_Body")
    em.to_object("TownHall_Lv1_Pioneer_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(5, 5))


# ===========================================================================
# TIER 1 (Lv.1-3) BUILDING #2 — SETTLER TENT-HUT / PIONEER DWELLING (3x3)
#   Exact matching Tier-1 Frontier craft DNA (unbleached-linen A-frame canvas
#   roof, dark tanned-leather lower hide skirts, rough bark-on poles, crossed
#   ridge horns, guy-ropes, grounded straight onto grass + burning fire torch!)
# ===========================================================================


def build_cottage_lv1_hut(
    out_dir: str,
    stem: str = "cottage_lv1_review",
) -> AssetExportRecord:
    clear_scene()
    pb = PartBuilder(seed=420)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Compact low settler tent-hut comfortably inside 3x3 (clearly smaller than Town Hall Lv.1!)
    yo = 0.08
    x0, x1 = -0.82, 0.82
    y0, y1 = -0.58 + yo, 0.78 + yo
    cx = 0.0
    cy = (y0 + y1) * 0.5  # +0.18
    d = y1 - y0           # 1.36
    eave_z = 0.64
    ridge_z = 1.84

    # 1. Grounded Straight on Grass w/ Corner Grounding Stones & Woven Welcome Mat (ZERO concrete slab!)
    for sx in (x0 - 0.02, x1 + 0.02):
        for sy in (y0 + 0.02, y1 + 0.02):
            pb.add_smooth_ellipsoid(
                (sx, sy, 0.06), (0.14, 0.13, 0.075), "Mat_Arch_Stone",
                RIVERSTONE_COURSES[0 if sx * sy > 0 else 2], u_segs=6, v_segs=4, wobble=0.10,
            )
    pb.add_box((cx, y0 + 0.14, 0.016), (0.66, 0.52, 0.024), "Mat_Arch_Awning", FRONTIER_RUST)
    pb.add_box((cx, y0 + 0.14, 0.026), (0.48, 0.34, 0.016), "Mat_Arch_Awning", CANVAS_OCHRE)
    # Rough bark-on log doorstep threshold
    pb.add_frustum((cx, y0 - 0.06, 0.042), 0.052, 0.052, 0.76, 7, "Mat_Arch_Timber", LOG_BARK, rot_deg=(0.0, 90.0, 0.0))

    # 2. Dark Tanned-Leather Lower Hide Skirts stretched on Bark-On Stakes (ZERO pale paneling!)
    _add_dark_leather_hide_wall(pb, (x0 + 0.03, y0 + 0.04), (x0 + 0.03, y1 - 0.04), 0.0, eave_z, n_stakes=4)
    _add_dark_leather_hide_wall(pb, (x1 - 0.03, y0 + 0.04), (x1 - 0.03, y1 - 0.04), 0.0, eave_z, n_stakes=4)
    _add_dark_leather_hide_wall(pb, (x0 + 0.03, y1 - 0.04), (x1 - 0.03, y1 - 0.04), 0.0, eave_z, n_stakes=4)
    _add_dark_leather_hide_wall(pb, (x0 + 0.03, y0 + 0.04), (-0.33, y0 + 0.04), 0.0, eave_z, n_stakes=2)
    _add_dark_leather_hide_wall(pb, (0.33, y0 + 0.04), (x1 - 0.03, y0 + 0.04), 0.0, eave_z, n_stakes=2)

    # 3. Peeled Round-Oak Gable A-Frame Poles, Ridgepole & Crossed Wooden Ridge Horns!
    for sx in (x0 + 0.03, x1 - 0.03):
        pb.add_frustum((sx, cy, eave_z), 0.044, 0.044, d + 0.42, 7, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0))

    ry0, ry1 = y0 - 0.26, y1 + 0.16
    span_y = ry1 - ry0
    cy_r = (ry0 + ry1) * 0.5
    pb.add_frustum((cx, cy_r - 0.03, ridge_z + 0.02), 0.052, 0.052, span_y + 0.26, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0))
    for gy, is_front in ((y0 + 0.03, True), (y1 - 0.03, False)):
        pb.add_beam_between((x0 - 0.14, gy, eave_z - 0.08), (cx + 0.14, gy, ridge_z + 0.20), 0.048, 0.048, "Mat_Arch_Timber", DARK_OAK)
        pb.add_beam_between((x1 + 0.14, gy, eave_z - 0.08), (cx - 0.14, gy, ridge_z + 0.20), 0.048, 0.048, "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((cx, gy, 1.24), 0.042, 0.042, 0.92, 7, "Mat_Arch_Timber", WARM_TIMBER, rot_deg=(0.0, 90.0, 0.0))
        if is_front:
            for dx in (-0.33, 0.33):
                pb.add_frustum((dx, gy, 0.62), 0.048, 0.042, 1.24, 7, "Mat_Arch_Timber", LOG_BARK)
                pb.add_frustum((dx, gy, 1.20), 0.054, 0.054, 0.045, 7, "Mat_Prop_Rope", RAWHIDE_CORD)

    # 4. Dark-Leather Gable Infills, Rolled Rear Air-Vent Flap & Warm Firelit Interior!
    pb.add_gable_prism("Y", x0 + 0.04, x1 - 0.04, y1 - 0.07, y1 - 0.01, eave_z - 0.02, ridge_z - 0.02, "Mat_Arch_Awning", DARK_LEATHER)
    # Primitive rear smoke/air vent slit w/ rolled-up canvas flap & twig toggle (ZERO stone window sill!)
    em.add_box((cx, y1 - 0.004, 1.00), (0.20, 0.025, 0.14), "Emissive_Window")
    pb.add_frustum((cx, y1 + 0.03, 1.09), 0.038, 0.038, 0.28, 7, "Mat_Arch_Awning", CANVAS_OAT, rot_deg=(0.0, 90.0, 0.0))
    for vx in (cx - 0.08, cx + 0.08):
        pb.add_frustum((vx, y1 + 0.03, 1.09), 0.043, 0.043, 0.026, 7, "Mat_Prop_Rope", RAWHIDE_CORD, rot_deg=(0.0, 90.0, 0.0))
    pb.add_gable_prism("Y", -0.42, 0.42, y0 + 0.01, y0 + 0.07, 1.24, ridge_z - 0.02, "Mat_Arch_Awning", DARK_LEATHER_MID)
    # Side dark-leather triangular infills flanking doorway (exact slope clip — zero poke-through!)
    for sx in (-1.0, 1.0):
        x_in = sx * 0.33
        x_out = sx * 0.78
        z_bot = eave_z - 0.02
        z_in_top = 1.24
        z_out_top = eave_z + 0.06
        ya, yb = y0 + 0.03, y0 + 0.072
        xa, xb = (x_out, x_in) if sx < 0 else (x_in, x_out)
        za_t, zb_t = (z_out_top, z_in_top) if sx < 0 else (z_in_top, z_out_top)
        t_verts = [
            (xa, ya, z_bot), (xb, ya, z_bot), (xb, ya, zb_t), (xa, ya, za_t),
            (xa, yb, z_bot), (xb, yb, z_bot), (xb, yb, zb_t), (xa, yb, za_t),
        ]
        t_faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        pb.add_solid(t_verts, t_faces, "Mat_Arch_Awning", DARK_LEATHER)
    # Cozy shadowed tent depth + warm glowing hearthlit interior screen
    pb.add_box((cx, y0 + 0.38, 0.62), (0.72, 0.05, 1.04), "Mat_Arch_Timber", DARK_OAK)
    em.add_box((cx, y0 + 0.34, 0.58), (0.46, 0.04, 0.70), "Emissive_Window")

    # Parted & Tied-Back Canvas Doorway Flaps cinched w/ rawhide leather bands!
    for sx in (-1.0, 1.0):
        pb.add_frustum((sx * 0.35, y0 - 0.03, 0.86), 0.068, 0.108, 0.70, 7, "Mat_Arch_Awning", CANVAS_CREAM)
        pb.add_frustum((sx * 0.35, y0 - 0.03, 0.46), 0.074, 0.064, 0.42, 7, "Mat_Arch_Awning", CANVAS_OAT)
        pb.add_frustum((sx * 0.35, y0 - 0.03, 0.66), 0.084, 0.084, 0.052, 7, "Mat_Arch_Awning", DARK_LEATHER_DEEP)

    # 5. Steep Grounded Unbleached-Linen Canvas A-Frame Tent Roof (Exact Match to Town Hall Lv.1!)
    ov_x = 0.22
    thick = 0.050
    sag = 0.026
    n_panels = 3
    panel_l = span_y / n_panels
    panel_cols = (CANVAS_CREAM, CANVAS_OAT, CANVAS_CREAM)
    for sgn in (-1.0, 1.0):
        ex = (x0 - ov_x) if sgn < 0 else (x1 + ov_x)
        mx = (ex + cx) * 0.5
        mz = (eave_z + ridge_z) * 0.5 - sag
        pb.add_beam_between((ex, cy_r, eave_z - 0.08), (cx, cy_r, ridge_z - 0.05), 0.036, 0.036, "Mat_Arch_Timber", WARM_TIMBER)
        for pi in range(n_panels):
            ya = ry0 + pi * panel_l
            yb = ya + panel_l
            col = panel_cols[pi % len(panel_cols)]
            for (xa, za, xb, zb) in (
                (ex, eave_z - 0.02, mx, mz),
                (mx, mz, cx, ridge_z + 0.04),
            ):
                verts = [
                    (xa, ya, za), (xa, yb, za), (xb, yb, zb), (xb, ya, zb),
                    (xa, ya, za + thick), (xa, yb, za + thick), (xb, yb, zb + thick), (xb, ya, zb + thick),
                ]
                faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
                pb.add_solid(verts, faces, "Mat_Arch_Awning", col, bevel=0.006)
        pb.add_box((ex + sgn * 0.01, cy_r, eave_z - 0.014), (0.036, span_y + 0.01, 0.046), "Mat_Arch_Awning", DARK_LEATHER)
        for cy_c in (ry0 + 0.10, ry1 - 0.10):
            pb.add_box((ex + sgn * 0.012, cy_c, eave_z + 0.026), (0.048, 0.18, 0.064), "Mat_Arch_Awning", DARK_LEATHER)
        for gy_r in (ry0 + 0.24, ry1 - 0.24):
            peg_x = ex + sgn * 0.21
            pb.add_beam_between((ex, gy_r, eave_z - 0.01), (peg_x, gy_r, 0.08), 0.016, 0.016, "Mat_Prop_Rope", RAWHIDE_CORD)
            pb.add_frustum((peg_x, gy_r, 0.075), 0.022, 0.016, 0.17, 6, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, sgn * 16.0, 0.0))

    # Stitched canvas & dark-leather ridge saddle cap + bindings
    pb.add_box((cx, cy_r, ridge_z + 0.072), (0.20, span_y + 0.02, 0.046), "Mat_Arch_Awning", CANVAS_WEAVE, bevel=0.006)
    for by in (ry0 + 0.24, cy_r, ry1 - 0.24):
        pb.add_box((cx, by, ridge_z + 0.076), (0.23, 0.060, 0.052), "Mat_Arch_Awning", DARK_LEATHER)

    # Primitive upright burning wooden fire torch planted in stones beside front-left doorway!
    sockets["light_lantern_01"] = _add_primitive_torch(pb, em, (-0.54, y0 - 0.34, 0.0), height=0.90, lean_deg=(4.0, -3.0))

    # 6. Humble Frontier Dwelling Yard Details (strictly inside [-1.28, +1.28], ZERO clutter!)
    for (ly_off, lz) in ((-0.055, 0.065), (0.055, 0.065), (0.0, 0.150)):
        pb.add_frustum((-0.80, y0 - 0.24 + ly_off, lz), 0.048, 0.046, 0.34, 7, "Mat_Prop_Log", LOG_BARK, rot_deg=(0.0, 90.0, 10.0))
        pb.add_frustum((-0.965, y0 - 0.27 + ly_off, lz), 0.041, 0.041, 0.010, 7, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 90.0, 10.0))
    pb.add_frustum((0.90, y0 - 0.18, 0.14), 0.115, 0.135, 0.28, 9, "Mat_Prop_Barrel", HONEY_TIMBER)
    pb.add_frustum((0.90, y0 - 0.18, 0.265), 0.115, 0.115, 0.014, 9, "Mat_Prop_Water", WATER_BLUE)
    pb.add_frustum((0.90, y0 - 0.18, 0.10), 0.128, 0.128, 0.022, 9, "Mat_Prop_Iron", IRON_DARK)
    pb.add_smooth_ellipsoid((0.64, y0 - 0.24, 0.14), (0.11, 0.11, 0.15), "Mat_Arch_Brick", BRICK_COURSES[0], u_segs=7, v_segs=5, wobble=0.04)
    pb.add_frustum((0.64, y0 - 0.24, 0.27), 0.052, 0.062, 0.08, 7, "Mat_Arch_Brick", BRICK_COURSES[1])

    pb.add_stepping_stones(
        [
            (-0.10, y0 - 0.38, 0.22, 0.14),
            (0.24, y0 - 0.44, 0.18, 0.12),
            (-0.04, y0 - 0.62, 0.18, 0.11),
        ],
        palette=PAVER_WARM,
    )

    sockets["light_window_01"] = (cx, y0 - 0.12, 0.72)

    pb.to_object("Cottage_Lv1_Hut_Body")
    em.to_object("Cottage_Lv1_Hut_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(3, 3))


# ===========================================================================
# TIER 1 (Lv.1-3) BUILDING #3 — PRIMITIVE WHEAT FARM / HOMESTEAD PLOT (4x4)
#   Matching beginning-civilization pioneer aesthetic:
#   - Rough bark-on crooked stick & branch perimeter fences tied w/ rawhide
#     (ZERO milled planks or lumber curbs!)
#   - Hand-tilled organic mounded dark-loam furrow ridges directly in grass,
#     bursting w/ lush sunlit golden wheat stalks & tender green shoots
#   - Matching unbleached-linen canvas & dark tanned-leather Seed Lean-To
#     housing bundled sheaves, linen grain sacks, wooden hoe & water bucket
#   - Primitive crooked-stick scarecrow in straw hat & burning wooden fire torch!
# ===========================================================================

WHEAT_GOLD_T1 = ("#F0C64A", "#E3B23B", "#F7D565", "#D6A12F")
SOIL_TILLED_A = "#745236"
SOIL_TILLED_B = "#68482E"


# Exact color constants mirrored from `tools/blender/scaffolds_paths.py` (`wood_fence` / `wood_fence_arm`)
FENCE_POST_STONE = "#9AA3A8"
FENCE_POST_OAK = "#7C4E2E"
FENCE_RAIL_LOW = "#A36B3F"
FENCE_RAIL_HIGH = "#B57948"
FENCE_CUT_WOOD = "#E3C288"
FENCE_ROPE = "#E6D7B8"


def _add_game_wood_fence_post(pb: PartBuilder, px: float, py: float) -> None:
    """Exact 1-to-1 visual match to `wood_fence.glb` (`scaffolds_paths.py`) so farm fences mesh seamlessly!"""
    pb.add_smooth_ellipsoid(
        (px, py, 0.06), (0.15, 0.14, 0.085),
        "Mat_Arch_Plinth", FENCE_POST_STONE,
        u_segs=8, v_segs=4, flatten_bottom=0.55,
    )
    pb.add_round_log((px, py, 0.02), (px, py, 0.86), 0.072, "Mat_Arch_Timber", FENCE_POST_OAK, FENCE_CUT_WOOD, sides=8)
    pb.add_frustum((px, py, 0.56), 0.086, 0.086, 0.06, 8, "Mat_Prop_Rope", FENCE_ROPE)


def _add_game_wood_fence_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    n_spans: int = 4,
    include_start_post: bool = True,
    include_end_post: bool = True,
) -> None:
    """
    Exact visual match to connected in-game `wood_fence` + `wood_fence_arm` tiles:
    - Posts at regular grid intervals (0.86u warm-oak round logs, stone base, rope collar at z=0.56)
    - Twin horizontal honey/cedar round rails at z=0.29 and z=0.58 (r=0.044)
    - Twin intermediate vertical pickets per span (z=0.10..0.72, r=0.034)
    """
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    if math.hypot(dx, dy) < 0.08:
        return

    for i in range(n_spans + 1):
        if i == 0 and not include_start_post:
            continue
        if i == n_spans and not include_end_post:
            continue
        t = i / n_spans
        _add_game_wood_fence_post(pb, x0 + dx * t, y0 + dy * t)

    # Twin horizontal rails + intermediate pickets per span matching `wood_fence_arm`!
    for i in range(n_spans):
        t0 = i / n_spans
        t1 = (i + 1) / n_spans
        ax, ay = x0 + dx * t0, y0 + dy * t0
        bx, by = x0 + dx * t1, y0 + dy * t1
        for rz, col in ((0.29, FENCE_RAIL_LOW), (0.58, FENCE_RAIL_HIGH)):
            pb.add_round_log((ax, ay, rz), (bx, by, rz), 0.044, "Mat_Arch_Timber", col, FENCE_CUT_WOOD, sides=7)
        for frac in (0.35, 0.65):
            kx = ax + (bx - ax) * frac
            ky = ay + (by - ay) * frac
            pb.add_round_log((kx, ky, 0.10), (kx, ky, 0.72), 0.034, "Mat_Arch_Timber", FENCE_POST_OAK, FENCE_CUT_WOOD, sides=6)


def _add_lush_wheat_brush_masked(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    *,
    is_cleared_fn,
    cols: int = 12,
    rows: int = 12,
) -> None:
    """
    Low, thick, lush brush of golden wheat (classic storybook Trade Nations density!):
    - Rich tilled soil base cleanly tucked underneath
    - Tight shoulder-to-shoulder upward-flaring golden wheat brush tufts (thick & plush AT THE TOP,
      height ~0.26-0.38u — cleanly LOW below the 0.86u wooden fence!)
    - Textured cluster of plump upright golden wheat ears across the top of every brush clump
      (ZERO skinny waving spikes, ZERO thin tops, ZERO bald gaps!)
    """
    rng = pb.rng
    w = x1 - x0
    d = y1 - y0
    cell_x = w / max(1, cols)
    cell_y = d / max(1, rows)

    for iy in range(rows):
        cy = y0 + (iy + 0.5) * cell_y
        soil_col = SOIL_TILLED_A if (iy % 2 == 0) else SOIL_TILLED_B
        for ix in range(cols):
            cx = x0 + (ix + 0.5) * cell_x
            if is_cleared_fn(cx, cy):
                continue

            # Warm dark-loam tilled soil floor cleanly supporting the wheat brush
            pb.add_box(
                (cx, cy, 0.024),
                (cell_x * 1.06, cell_y * 1.06, 0.048),
                "Mat_GroundNoOutline_Soil",
                soil_col,
                bevel=0.008,
            )

            # Thick, low, upward-flaring lush golden wheat brush tuft (wider & fuller at TOP!)
            h_body = rng.uniform(0.24, 0.30)
            jx = rng.uniform(-0.025, 0.025)
            jy = rng.uniform(-0.025, 0.025)
            bx, by = cx + jx, cy + jy
            yaw = rng.uniform(0.0, 60.0)
            base_col = "#CFA232" if (ix + iy) % 2 == 0 else "#DAB03B"
            pb.add_frustum(
                (bx, by, 0.04 + h_body * 0.5),
                cell_x * 0.56,
                cell_x * 0.68,
                h_body,
                6,
                "Mat_Foliage_Wheat",
                base_col,
                rot_deg=(rng.uniform(-4.0, 4.0), rng.uniform(-4.0, 4.0), yaw),
            )

            # Lush textured crown of 4 plump, softly-tapered golden grain-ear tufts across the top!
            for ti in range(4):
                ang = (ti * math.pi * 0.5) + math.radians(yaw + rng.uniform(-18.0, 18.0))
                rad = rng.uniform(0.04, 0.105)
                tx = bx + math.cos(ang) * rad
                ty = by + math.sin(ang) * rad
                if is_cleared_fn(tx, ty):
                    continue
                ear_h = rng.uniform(0.13, 0.185)
                ear_r = rng.uniform(0.058, 0.076)
                ear_col = WHEAT_GOLD_T1[(ix + iy + ti) % len(WHEAT_GOLD_T1)]
                pb.add_frustum(
                    (tx, ty, 0.04 + h_body + ear_h * 0.36),
                    ear_r * 1.02,
                    ear_r * 0.58,
                    ear_h,
                    5,
                    "Mat_Foliage_Wheat",
                    ear_col,
                    rot_deg=(rng.uniform(-7.0, 7.0), rng.uniform(-7.0, 7.0), rng.uniform(0.0, 60.0)),
                )


def _add_hay_bale(
    pb: PartBuilder,
    cx: float,
    cy: float,
    cz: float,
    *,
    length: float = 0.44,
    width: float = 0.25,
    height: float = 0.22,
    yaw_deg: float = 0.0,
    tilt_deg: float = 0.0,
    color_idx: int = 0,
) -> None:
    """Simple, unmistakable golden-straw hay bale bound with two crisp twine straps."""
    bale_col = WHEAT_GOLD_T1[color_idx % len(WHEAT_GOLD_T1)]
    bale_end = WHEAT_GOLD_T1[(color_idx + 1) % len(WHEAT_GOLD_T1)]
    rot = (0.0, tilt_deg, yaw_deg)
    pb.add_box((cx, cy, cz), (length, width, height), "Mat_Prop_Wheat", bale_col, rot_deg=rot, bevel=0.028)
    rad = math.radians(yaw_deg)
    ux, uy = math.cos(rad), math.sin(rad)
    for sign in (-1.0, 1.0):
        bx = cx + ux * (sign * length * 0.26)
        by = cy + uy * (sign * length * 0.26)
        pb.add_box(
            (bx, by, cz),
            (0.032, width + 0.018, height + 0.018),
            "Mat_Arch_Timber",
            WARM_TIMBER,
            rot_deg=rot,
        )
        ex = cx + ux * (sign * length * 0.48)
        ey = cy + uy * (sign * length * 0.48)
        pb.add_box(
            (ex, ey, cz),
            (0.036, width * 0.86, height * 0.84),
            "Mat_Prop_Wheat",
            bale_end,
            rot_deg=rot,
            bevel=0.014,
        )


def build_wheat_farm_lv1_primitive(
    out_dir: str,
    stem: str = "wheat_farm_lv1_review",
) -> AssetExportRecord:
    """
    Wheat Farm Lv.1 (4x4) — Low Thick Golden Wheat Brush, Exact In-Game Fence & Hay Bales:
    - Low, thick, lush brush of golden wheat surrounding a small center working hollow
      (NO thin wavy stalks, NO hut!) with the stick scarecrow standing clearly visible!
    - Exact 1-to-1 in-game `wood_fence` + `wood_fence_arm` fencing placed on the VERY
      OUTSIDE perimeter of the 4x4 plot (`±1.84`) so user-placed fences mesh seamlessly!
    - Burning wooden fire torches mounted cleanly outside the corner fence posts
    - Dedicated South-Corner Harvest Collection Bay (+X, -Y) with 3 live-toggled pure
      golden hay-bale stacks (Empty -> Small -> Medium -> Large)!
    """
    clear_scene()
    pb = PartBuilder(seed=452)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Exact outer plot perimeter fence line (`±1.79` -> outer torches sit cleanly at `±1.90`,
    # total bbox <= ±1.99 strictly inside 4x4 bounds with zero bleed!)
    f_min, f_max = -1.79, 1.79
    # South Corner Collection Spot center (Hero Bottom-Most Corner: Blender +X, -Y!)
    col_x, col_y = 1.04, -1.04
    # Small central carved-out farmer working patch surrounded by lush low golden wheat brush!
    work_x, work_y = -0.18, 0.14

    def is_cleared(x: float, y: float) -> bool:
        # 1. South-corner hay bale collection bay (+X, -Y)
        if x > 0.32 and y < -0.32:
            return True
        # 2. Small center working patch where the farmer stands/tends
        if math.hypot((x - work_x) * 1.05, (y - work_y) * 1.05) < 0.56:
            return True
        # 3. Slim trodden step path connecting center patch -> south hay bale bay
        t = ((x - (-0.08)) * 0.52 + (y - (0.02)) * (-0.48)) / (0.52 * 0.52 + 0.48 * 0.48)
        t_c = max(0.0, min(1.0, t))
        px = -0.08 + 0.52 * t_c
        py = 0.02 - 0.48 * t_c
        if math.hypot(x - px, y - py) < 0.24:
            return True
        return False

    # 1. Thick, Low, Lush Golden Wheat Brush right up to the outer perimeter fence!
    _add_lush_wheat_brush_masked(
        pb, -1.68, 1.68, -1.68, 1.68,
        is_cleared_fn=is_cleared,
        cols=12, rows=12,
    )

    # 2. Exact In-Game `wood_fence` + `wood_fence_arm` Perimeter on VERY OUTSIDE of 4x4 Plot!
    _add_game_wood_fence_run(pb, (f_min, f_max), (f_max, f_max), n_spans=4, include_start_post=True, include_end_post=True)
    _add_game_wood_fence_run(pb, (f_min, f_min), (f_min, f_max), n_spans=4, include_start_post=True, include_end_post=False)
    _add_game_wood_fence_run(pb, (f_min, f_min), (0.32, f_min), n_spans=2, include_start_post=False, include_end_post=True)
    _add_game_wood_fence_run(pb, (f_max, -0.32), (f_max, f_max), n_spans=2, include_start_post=True, include_end_post=False)

    # 3. Multiple Primitive Burning Fire Torches Lashed OUTSIDE the Corner Fence Posts!
    # Upright stakes cleanly tucked at `±1.89` so max extent stays <= ±1.99 strictly inside 4x4!
    sockets["light_lantern_01"] = _add_primitive_torch(pb, em, (f_min - 0.10, f_max + 0.10, 0.0), height=1.00, lean_deg=(0.0, 0.0), braced_stones=False)
    sockets["light_lantern_02"] = _add_primitive_torch(pb, em, (f_min - 0.10, f_min - 0.10, 0.0), height=1.00, lean_deg=(0.0, 0.0), braced_stones=False)
    sockets["light_lantern_03"] = _add_primitive_torch(pb, em, (f_max + 0.10, f_max + 0.10, 0.0), height=1.00, lean_deg=(0.0, 0.0), braced_stones=False)
    sockets["light_lantern_04"] = _add_primitive_torch(pb, em, (0.32, f_min - 0.11, 0.0), height=0.98, lean_deg=(0.0, 0.0), braced_stones=False)
    sockets["light_hearth_01"] = _add_primitive_torch(pb, em, (f_max + 0.11, -0.32, 0.0), height=0.98, lean_deg=(0.0, 0.0), braced_stones=False)
    # Rawhide tie-straps lashing each corner torch stake cleanly onto the outer corner fence post!
    for tx, ty, fx, fy in (
        (f_min - 0.10, f_max + 0.10, f_min, f_max),
        (f_min - 0.10, f_min - 0.10, f_min, f_min),
        (f_max + 0.10, f_max + 0.10, f_max, f_max),
        (0.32, f_min - 0.11, 0.32, f_min),
        (f_max + 0.11, -0.32, f_max, -0.32),
    ):
        pb.add_beam_between((fx, fy, 0.68), (tx, ty, 0.68), 0.042, 0.036, "Mat_Prop_Rope", FENCE_ROPE)

    # 4. Small Center Farmer Working Patch (Soft trodden earth + humble rustic tools!)
    pb.add_smooth_ellipsoid(
        (work_x, work_y, 0.012), (0.54, 0.50, 0.026),
        "Mat_GroundNoOutline_Soil", "#8F724D", u_segs=10, v_segs=4, wobble=0.05,
    )
    pb.add_stepping_stones(
        [
            (work_x + 0.08, work_y - 0.10, 0.23, 0.16),
            (0.18, -0.22, 0.21, 0.15),
            (0.46, -0.50, 0.21, 0.15),
        ],
        palette=PAVER_WARM,
    )
    # Small farmer's resting stump, leaning hand-hoe & wooden water bucket on NW edge of patch
    st_x, st_y = work_x - 0.28, work_y + 0.26
    pb.add_frustum((st_x, st_y, 0.13), 0.125, 0.115, 0.26, 8, "Mat_Prop_Log", LOG_BARK)
    pb.add_frustum((st_x, st_y, 0.262), 0.110, 0.110, 0.010, 8, "Mat_Prop_LogEnd", LOG_CUT_END)
    pb.add_beam_between((st_x - 0.08, st_y - 0.10, 0.02), (st_x + 0.14, st_y + 0.08, 0.88), 0.024, 0.022, "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((st_x - 0.08, st_y - 0.10, 0.06), (0.14, 0.032, 0.09), "Mat_Prop_Iron", "#5E6870", rot_deg=(0.0, 20.0, -25.0))
    pb.add_frustum((work_x - 0.34, work_y - 0.08, 0.115), 0.092, 0.110, 0.23, 8, "Mat_Prop_Barrel", HONEY_TIMBER)
    pb.add_frustum((work_x - 0.34, work_y - 0.08, 0.218), 0.092, 0.092, 0.012, 8, "Mat_Prop_Water", WATER_BLUE)
    pb.add_frustum((work_x - 0.34, work_y - 0.08, 0.085), 0.102, 0.102, 0.020, 8, "Mat_Prop_Iron", IRON_DARK)

    # Rustic Crooked-Stick Scarecrow standing clearly visible above the low golden wheat brush!
    sc_x, sc_y = -1.04, 0.44
    pb.add_beam_between((sc_x, sc_y, -0.02), (sc_x + 0.03, sc_y - 0.02, 1.30), 0.038, 0.030, "Mat_Arch_Timber", LOG_BARK)
    pb.add_beam_between((sc_x - 0.38, sc_y - 0.06, 0.96), (sc_x + 0.40, sc_y + 0.04, 1.00), 0.028, 0.026, "Mat_Arch_Timber", WARM_TIMBER)
    pb.add_frustum((sc_x + 0.01, sc_y - 0.01, 0.82), 0.165, 0.115, 0.44, 7, "Mat_Arch_Awning", DARK_LEATHER_MID)
    pb.add_frustum((sc_x + 0.01, sc_y - 0.01, 0.76), 0.150, 0.150, 0.036, 7, "Mat_Prop_Rope", RAWHIDE_CORD)
    pb.add_smooth_ellipsoid((sc_x + 0.02, sc_y - 0.02, 1.16), (0.12, 0.115, 0.13), "Mat_Prop_Sack", CANVAS_WEAVE, u_segs=7, v_segs=5, wobble=0.05)
    pb.add_frustum((sc_x + 0.02, sc_y - 0.02, 1.28), 0.25, 0.155, 0.046, 8, "Mat_Prop_Wheat", WHEAT_GOLD_T1[1], rot_deg=(8.0, -6.0, 0.0))
    pb.add_frustum((sc_x + 0.02, sc_y - 0.02, 1.39), 0.145, 0.025, 0.21, 8, "Mat_Prop_Wheat", WHEAT_GOLD_T1[0], rot_deg=(8.0, -6.0, 0.0))

    # 5. VERY SOUTH CORNER COLLECTION SPOT (Tamped earth + timber sleeper skids + inner curb logs!)
    pb.add_smooth_ellipsoid(
        (col_x, col_y, 0.012), (0.72, 0.72, 0.026),
        "Mat_GroundNoOutline_Soil", "#896B47", u_segs=10, v_segs=4, wobble=0.05,
    )
    for dy_s in (-0.32, 0.0, 0.32):
        pb.add_frustum((col_x, col_y + dy_s, 0.042), 0.046, 0.044, 1.04, 7, "Mat_Arch_Timber", FENCE_POST_OAK, rot_deg=(0.0, 90.0, 0.0))
    pb.add_frustum((col_x + 0.04, col_y + 0.64, 0.062), 0.062, 0.058, 1.22, 7, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 90.0, 0.0))
    pb.add_frustum((col_x - 0.64, col_y - 0.04, 0.062), 0.062, 0.058, 1.22, 7, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0))
    for sx, sy in ((col_x + 0.56, col_y - 0.54), (col_x - 0.52, col_y - 0.52), (col_x + 0.56, col_y + 0.50)):
        pb.add_smooth_ellipsoid(
            (sx, sy, 0.052), (0.11, 0.095, 0.058), "Mat_Arch_Stone",
            RIVERSTONE_COURSES[0 if sx * sy > 0 else 2], u_segs=6, v_segs=4, wobble=0.10,
        )
    for wx, wy, wyaw in ((col_x - 0.16, col_y + 0.12, 18.0), (col_x + 0.16, col_y - 0.08, -28.0)):
        pb.add_box((wx, wy, 0.072), (0.32, 0.036, 0.016), "Mat_Prop_Wheat", WHEAT_GOLD_T1[1], rot_deg=(0.0, 0.0, wyaw))

    # 6. DYNAMIC SOUTH-CORNER PURE GOLDEN HAY BALE STACKS (Small / Medium / Large!)
    bale_z0 = 0.175

    # --- Stage 1: Small Stack (2 golden hay bales) ---
    pb_low = PartBuilder(seed=453)
    _add_hay_bale(pb_low, col_x - 0.12, col_y + 0.12, bale_z0, yaw_deg=6.0, color_idx=0)
    _add_hay_bale(pb_low, col_x + 0.12, col_y - 0.14, bale_z0, yaw_deg=-14.0, color_idx=1)

    # --- Stage 2: Medium Stack (5 golden hay bales, 2 tiers) ---
    pb_med = PartBuilder(seed=454)
    _add_hay_bale(pb_med, col_x - 0.22, col_y + 0.16, bale_z0, yaw_deg=4.0, color_idx=1)
    _add_hay_bale(pb_med, col_x + 0.24, col_y + 0.14, bale_z0, yaw_deg=-3.0, color_idx=0)
    _add_hay_bale(pb_med, col_x - 0.02, col_y - 0.16, bale_z0, yaw_deg=8.0, color_idx=2)
    _add_hay_bale(pb_med, col_x - 0.08, col_y + 0.08, bale_z0 + 0.215, yaw_deg=86.0, color_idx=0)
    _add_hay_bale(pb_med, col_x + 0.16, col_y + 0.02, bale_z0 + 0.215, yaw_deg=94.0, color_idx=2)

    # --- Stage 3: Large Stack (10 golden hay bales, 3-tier pyramid) ---
    pb_full = PartBuilder(seed=455)
    _add_hay_bale(pb_full, col_x - 0.23, col_y + 0.22, bale_z0, yaw_deg=2.0, color_idx=1)
    _add_hay_bale(pb_full, col_x + 0.23, col_y + 0.22, bale_z0, yaw_deg=-3.0, color_idx=0)
    _add_hay_bale(pb_full, col_x - 0.23, col_y - 0.06, bale_z0, yaw_deg=4.0, color_idx=2)
    _add_hay_bale(pb_full, col_x + 0.23, col_y - 0.06, bale_z0, yaw_deg=-2.0, color_idx=1)
    _add_hay_bale(pb_full, col_x + 0.02, col_y - 0.32, bale_z0, yaw_deg=6.0, color_idx=0)
    _add_hay_bale(pb_full, col_x - 0.18, col_y + 0.06, bale_z0 + 0.215, yaw_deg=88.0, color_idx=0)
    _add_hay_bale(pb_full, col_x + 0.08, col_y + 0.06, bale_z0 + 0.215, yaw_deg=92.0, color_idx=2)
    _add_hay_bale(pb_full, col_x + 0.28, col_y - 0.08, bale_z0 + 0.215, yaw_deg=82.0, color_idx=1)
    _add_hay_bale(pb_full, col_x - 0.04, col_y + 0.12, bale_z0 + 0.430, yaw_deg=-6.0, color_idx=2)
    _add_hay_bale(pb_full, col_x + 0.04, col_y - 0.10, bale_z0 + 0.430, yaw_deg=10.0, color_idx=0)

    pb.to_object("WheatFarm_Lv1_Primitive_Body")
    em.to_object("WheatFarm_Lv1_Primitive_Emissive")
    pb_low.to_object("WheatPile_Low")
    pb_med.to_object("WheatPile_Med")
    pb_full.to_object("WheatPile_Full")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(4, 4))


# ===========================================================================
# TIER 1 (Lv.1-3) BUILDING #4 — OUTDOOR BREAD HEARTH / BAKERY Lv.1 (3x3)
#   True Day-1 open-air pioneer hearth (ZERO enclosed building walls, ZERO
#   slatted lumber, ZERO glass lanterns, ZERO concrete slab!):
#   - Hand-molded sun-baked clay-cob beehive bread oven atop a stacked
#     riverstone base w/ glowing orange ember mouth facing Hero view + top vent
#   - Open front riverstone fire-apron, leaning wooden bread peel & glowing coals
#   - Compact rough-hewn split-log bread table holding freshly baked golden-crust
#     loaves & dough-kneading bowl beneath a small open tilted unbleached-linen
#     canvas & dark-leather rain-fly (exact Tier-1 DNA, ZERO hut walls!)
#   - Neatly stacked baking cordwood, wooden water bucket, stepping stones &
#     primitive burning wooden fire torch!
# ===========================================================================

COB_OVEN_WARM = "#C88A55"
COB_OVEN_MID = "#B97946"
COB_OVEN_SOOT = "#5C473A"
BREAD_CRUST_A = "#D68A38"
BREAD_CRUST_B = "#E39F4B"
BREAD_FLOUR = "#F0E4CA"


def _add_baked_loaf(
    pb: PartBuilder,
    cx: float,
    cy: float,
    cz: float,
    *,
    scale: float = 1.0,
    yaw_deg: float = 0.0,
    color_hex: str = BREAD_CRUST_A,
) -> None:
    """Plump rustic hand-shaped golden sourdough bread loaf with flour-dusted slash lines."""
    pb.add_smooth_ellipsoid(
        (cx, cy, cz + 0.055 * scale),
        (0.14 * scale, 0.095 * scale, 0.072 * scale),
        "Mat_Prop_Food",
        color_hex,
        u_segs=8, v_segs=5, wobble=0.05, flatten_bottom=0.45,
    )
    # Subtle flour-dusted top scoring slashes
    rad = math.radians(yaw_deg)
    ux, uy = math.cos(rad), math.sin(rad)
    for s in (-0.042 * scale, 0.0, 0.042 * scale):
        pb.add_box(
            (cx + ux * s, cy + uy * s, cz + 0.106 * scale),
            (0.018 * scale, 0.085 * scale, 0.012 * scale),
            "Mat_Prop_Paper",
            BREAD_FLOUR,
            rot_deg=(0.0, 0.0, yaw_deg + 24.0),
        )


def build_bakery_lv1_firepit(
    out_dir: str,
    stem: str = "bakery_lv1_review",
) -> AssetExportRecord:
    """
    Outdoor Hearth / Bakery Lv.1 (3x3) — True Day-1 Open-Air Campfire Baking Pit:
    Even more primitive than the Lv.2 clay beehive oven (ZERO dome oven, ZERO canopy/hut,
    ZERO milled lumber, ZERO glass lanterns!):
    - Chunky stacked riverstone campfire ring w/ crackling oak firelogs, glowing embers
      & bright licking flames
    - Forked bark-on crossbar rack suspending a blackened cast-iron baking cauldron over
      the fire + flat heated hearthstone griddle slab baking golden flatbreads by the coals!
    - 100% open-air rough split-log bread table (scored golden loaves + wooden flour bowl
      + leaning wooden bread peel), split-log seating bench, cordwood stack, water bucket,
      grain barrel, stepping stones & primitive burning wooden fire torch!
    """
    clear_scene()
    pb = PartBuilder(seed=460)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # 1. Centerpiece Open-Air Riverstone Campfire Baking Pit (cx=+0.12, cy=+0.16)
    fx, fy = 0.12, 0.16
    # Chunky irregular riverstone fire-ring grounded directly into grass
    n_stones = 11
    for si in range(n_stones):
        ang = si * (2.0 * math.pi / n_stones)
        sx = fx + math.cos(ang) * 0.50
        sy = fy + math.sin(ang) * 0.50
        pb.add_smooth_ellipsoid(
            (sx, sy, 0.115),
            (0.165, 0.145, 0.125),
            "Mat_Arch_Stone",
            RIVERSTONE_COURSES[si % len(RIVERSTONE_COURSES)],
            u_segs=7, v_segs=4, wobble=0.11, flatten_bottom=0.50,
        )
    # Second partial stone wind-break arc along the rear (+Y) rim to hold baking heat!
    for bi in range(5):
        ang = math.radians(38.0 + bi * 26.0)
        sx = fx + math.cos(ang) * 0.52
        sy = fy + math.sin(ang) * 0.52
        pb.add_smooth_ellipsoid(
            (sx, sy, 0.255),
            (0.145, 0.125, 0.110),
            "Mat_Arch_Stone",
            RIVERSTONE_COURSES[(bi + 2) % len(RIVERSTONE_COURSES)],
            u_segs=7, v_segs=4, wobble=0.10,
        )

    # Charred ash bed, crossed burning oak firelogs, glowing orange coals & sculpted licking flames!
    pb.add_frustum((fx, fy, 0.045), 0.42, 0.42, 0.07, 10, "Mat_Prop_Iron", "#3B342F")
    pb.add_frustum((fx, fy, 0.075), 0.28, 0.20, 0.06, 9, "Mat_Prop_Flame", "#B84A1E")
    pb.add_frustum((fx, fy, 0.115), 0.054, 0.048, 0.62, 7, "Mat_Prop_Log", DARK_OAK, rot_deg=(78.0, 0.0, 24.0))
    pb.add_frustum((fx, fy, 0.125), 0.054, 0.048, 0.62, 7, "Mat_Prop_Log", LOG_BARK, rot_deg=(78.0, 0.0, 114.0))
    pb.add_frustum((fx, fy, 0.132), 0.046, 0.042, 0.52, 7, "Mat_Prop_Log", DARK_OAK, rot_deg=(76.0, 0.0, 68.0))
    em.add_tapered_prism((fx, fy, 0.145), 0.125, 0.065, 0.13, 7, "Emissive_Hearth")
    pb.add_frustum((fx, fy, 0.24), 0.145, 0.024, 0.28, 7, "Mat_Prop_Flame", "#EC7A2B")
    pb.add_frustum((fx + 0.07, fy - 0.05, 0.21), 0.098, 0.018, 0.21, 6, "Mat_Prop_Flame", "#F6B33A", rot_deg=(8.0, 10.0, 0.0))
    pb.add_frustum((fx - 0.07, fy + 0.04, 0.20), 0.090, 0.018, 0.19, 6, "Mat_Prop_Flame", "#F29430", rot_deg=(-8.0, -10.0, 0.0))
    sockets["light_hearth_01"] = (fx, fy, 0.52)

    # Rustic 2-Pole Forked Bark-On Crossbar Rack Suspending Cast-Iron Dutch Baking Pot over Fire!
    for sx_p in (fx - 0.64, fx + 0.64):
        # Twin crossed A-frame sapling legs lashed w/ rawhide at top (super authentic camp cooking!)
        pb.add_beam_between((sx_p, fy - 0.22, -0.02), (sx_p, fy + 0.08, 1.16), 0.042, 0.036, "Mat_Arch_Timber", LOG_BARK)
        pb.add_beam_between((sx_p, fy + 0.22, -0.02), (sx_p, fy - 0.08, 1.16), 0.042, 0.036, "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((sx_p, fy, 1.02), 0.058, 0.058, 0.055, 7, "Mat_Prop_Rope", RAWHIDE_CORD)
    # Horizontal peeled bark crossbar resting across both A-frame forks
    pb.add_beam_between((fx - 0.78, fy, 1.05), (fx + 0.78, fy, 1.05), 0.044, 0.044, "Mat_Arch_Timber", WARM_TIMBER)
    # Iron chain/hook & wide blackened cast-iron camp baking pot / kettle!
    pb.add_beam_between((fx - 0.06, fy, 1.05), (fx - 0.06, fy, 0.66), 0.020, 0.020, "Mat_Prop_Iron", IRON_DARK)
    pb.add_smooth_ellipsoid((fx - 0.06, fy, 0.52), (0.20, 0.20, 0.155), "Mat_Prop_Iron", IRON_DARK, u_segs=10, v_segs=6, wobble=0.0)
    pb.add_frustum((fx - 0.06, fy, 0.65), 0.165, 0.180, 0.042, 10, "Mat_Prop_Iron", "#4A5258")
    pb.add_smooth_ellipsoid((fx - 0.06, fy, 0.69), (0.042, 0.042, 0.035), "Mat_Prop_Iron", IRON_DARK, u_segs=6, v_segs=4, wobble=0.0)

    # Flat Heated Riverstone Hearth Baking Slab tucked right against the front-right coals w/ Baking Bread!
    gx, gy = fx + 0.28, fy - 0.42
    pb.add_box((gx, gy, 0.14), (0.44, 0.30, 0.07), "Mat_Arch_Stone", STONE_LIGHT, rot_deg=(0.0, 0.0, 26.0), bevel=0.014)
    _add_baked_loaf(pb, gx - 0.07, gy - 0.02, 0.175, scale=0.76, yaw_deg=26.0, color_hex=BREAD_CRUST_B)
    _add_baked_loaf(pb, gx + 0.10, gy + 0.04, 0.175, scale=0.68, yaw_deg=18.0, color_hex=BREAD_CRUST_A)

    # 2. 100% Open-Air Rough Split-Log Bread Prep & Cooling Table (Left Side — ZERO white covering!)
    bx, by = -0.84, 0.12
    pb.add_box((bx, by, 0.48), (0.50, 0.84, 0.075), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.012)
    pb.add_box((bx, by, 0.45), (0.52, 0.86, 0.042), "Mat_Arch_Timber", LOG_BARK, bevel=0.008)
    for sy_leg in (by - 0.27, by + 0.27):
        pb.add_frustum((bx, sy_leg, 0.22), 0.112, 0.102, 0.44, 8, "Mat_Prop_Log", LOG_BARK)

    # Freshly Baked Golden Hearth Loaves + Wooden Dough Bowl dusted w/ Flour!
    _add_baked_loaf(pb, bx + 0.04, by - 0.24, 0.518, scale=1.06, yaw_deg=10.0, color_hex=BREAD_CRUST_A)
    _add_baked_loaf(pb, bx - 0.05, by + 0.02, 0.518, scale=0.98, yaw_deg=-16.0, color_hex=BREAD_CRUST_B)
    _add_baked_loaf(pb, bx + 0.07, by + 0.24, 0.518, scale=0.90, yaw_deg=24.0, color_hex=BREAD_CRUST_A)
    pb.add_frustum((bx - 0.11, by + 0.26, 0.565), 0.095, 0.120, 0.092, 9, "Mat_Arch_Timber", DARK_OAK)
    pb.add_smooth_ellipsoid((bx - 0.11, by + 0.26, 0.605), (0.100, 0.100, 0.040), "Mat_Prop_Paper", BREAD_FLOUR, u_segs=7, v_segs=4, wobble=0.05)

    # Hand-carved wooden bread peel leaning casually against front of bread table
    pb.add_beam_between((bx + 0.26, by - 0.46, 0.02), (bx + 0.18, by - 0.34, 0.96), 0.024, 0.022, "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((bx + 0.27, by - 0.48, 0.12), (0.20, 0.024, 0.20), "Mat_Arch_Timber", LOG_CUT_END, rot_deg=(12.0, -8.0, 14.0), bevel=0.008)

    # 3. Cozy Campfire Hearth Perimeter (Split-Log Bench, Cordwood, Water Bucket, Grain Barrel & Fire Torch!)
    # Split-log bench on front-right beside the glowing firepit
    pb.add_frustum((0.76, -0.78, 0.19), 0.105, 0.105, 0.68, 7, "Mat_Prop_Log", HONEY_TIMBER, rot_deg=(0.0, 90.0, 28.0))
    pb.add_box((0.76, -0.78, 0.255), (0.64, 0.15, 0.038), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 0.0, 28.0))
    # Stacked baking firewood logs behind-right of firepit
    for lx_off, lz in ((-0.10, 0.09), (0.10, 0.09), (0.0, 0.22)):
        pb.add_frustum((0.88 + lx_off, 0.80, lz), 0.080, 0.076, 0.56, 7, "Mat_Prop_Log", LOG_BARK, rot_deg=(90.0, 0.0, 14.0))
        pb.add_frustum((0.88 + lx_off - 0.068, 0.525, lz), 0.068, 0.068, 0.010, 7, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(90.0, 0.0, 14.0))
    # Wooden water bucket & sturdy iron-banded wooden grain barrel
    pb.add_frustum((1.02, -0.16, 0.13), 0.105, 0.125, 0.26, 9, "Mat_Prop_Barrel", HONEY_TIMBER)
    pb.add_frustum((1.02, -0.16, 0.248), 0.105, 0.105, 0.014, 9, "Mat_Prop_Water", WATER_BLUE)
    pb.add_frustum((1.02, -0.16, 0.10), 0.116, 0.116, 0.020, 9, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((-0.82, 0.88, 0.20), 0.155, 0.165, 0.40, 10, "Mat_Prop_Barrel", HONEY_TIMBER)
    for hz in (0.11, 0.29):
        pb.add_frustum((-0.82, 0.88, hz), 0.168, 0.168, 0.024, 10, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((-0.82, 0.88, 0.402), 0.145, 0.145, 0.014, 10, "Mat_Arch_Timber", LOG_CUT_END)

    # Primitive Burning Wooden Fire Torch cleanly planted at front-left!
    sockets["light_lantern_01"] = _add_primitive_torch(pb, em, (-0.74, -0.88, 0.0), height=0.94, lean_deg=(4.0, -3.0))

    # Organic warm sandstone stepping stones leading up to the campfire hearth & open bread bench
    pb.add_stepping_stones(
        [
            (0.06, -0.82, 0.26, 0.18),
            (-0.26, -0.96, 0.24, 0.16),
            (0.24, -1.08, 0.22, 0.15),
            (-0.34, -0.46, 0.22, 0.16),
        ],
        palette=PAVER_WARM,
    )

    pb.to_object("Bakery_Lv1_Firepit_Body")
    em.to_object("Bakery_Lv1_Firepit_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(3, 3))


def build_bakery_lv2_cob_oven(
    out_dir: str,
    stem: str = "bakery_lv2_review",
) -> AssetExportRecord:
    """
    Clay Beehive Hearth / Bakery Lv.2 (3x3) — Upgraded Permanent Clay-Cob Beehive Bread Oven:
    - Open-air stacked riverstone hearth base + smooth hand-molded terracotta clay-cob
      beehive bread oven w/ glowing stone-arched firebox mouth & open clay smoke flue!
    - 100% open-air rough split-log bread cooling bench + rustic 2-tier wooden bread rack
      (ZERO flat white canopy covering!), stacked cordwood, water bucket, grain barrel & torch!
    """
    clear_scene()
    pb = PartBuilder(seed=461)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # 1. Open-Air Stacked Riverstone & Sun-Baked Clay-Cob Beehive Bread Oven (Center-Right Rear!)
    ox, oy = 0.30, 0.24
    for tier_i, (tz, ring_r, stone_r) in enumerate(((0.12, 0.52, 0.16), (0.31, 0.48, 0.145), (0.48, 0.45, 0.13))):
        n_st = 9 if tier_i < 2 else 8
        for si in range(n_st):
            ang = si * (2.0 * math.pi / n_st) + tier_i * 0.32
            sx = ox + math.cos(ang) * ring_r
            sy = oy + math.sin(ang) * ring_r
            pb.add_smooth_ellipsoid(
                (sx, sy, tz),
                (stone_r * 1.15, stone_r * 0.96, stone_r * 0.88),
                "Mat_Arch_Stone",
                RIVERSTONE_COURSES[(si + tier_i) % len(RIVERSTONE_COURSES)],
                u_segs=7, v_segs=4, wobble=0.10, flatten_bottom=0.45 if tier_i == 0 else 0.0,
            )
    pb.add_frustum((ox, oy, 0.28), 0.48, 0.45, 0.54, 10, "Mat_Arch_Stone", STONE_WARM)
    pb.add_box((ox, oy - 0.54, 0.54), (0.58, 0.32, 0.09), "Mat_Arch_Stone", STONE_LIGHT, bevel=0.016)
    for lx_off, lz in ((-0.12, 0.11), (0.0, 0.11), (0.12, 0.11), (-0.06, 0.22), (0.06, 0.22)):
        pb.add_frustum((ox + lx_off, oy - 0.34, lz), 0.052, 0.050, 0.34, 7, "Mat_Prop_Log", LOG_BARK, rot_deg=(90.0, 0.0, 0.0))
        pb.add_frustum((ox + lx_off, oy - 0.512, lz), 0.044, 0.044, 0.010, 7, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(90.0, 0.0, 0.0))

    # Hand-Molded Smooth Sun-Baked Clay-Cob Beehive Oven Dome (z: 0.56 -> 1.44)!
    pb.add_smooth_ellipsoid(
        (ox, oy, 0.88), (0.50, 0.49, 0.46),
        "Mat_Arch_Plaster", COB_OVEN_WARM,
        u_segs=16, v_segs=9, wobble=0.025, flatten_bottom=0.65,
    )
    pb.add_frustum((ox, oy + 0.04, 1.28), 0.23, 0.16, 0.28, 12, "Mat_Arch_Plaster", COB_OVEN_MID)
    pb.add_frustum((ox, oy + 0.04, 1.43), 0.185, 0.175, 0.08, 12, "Mat_Arch_Plaster", "#9F673D")
    pb.add_frustum((ox, oy + 0.04, 1.472), 0.115, 0.115, 0.014, 10, "Mat_Prop_Iron", "#2C231E")

    # Proud Protruding Arched Stone Oven Mouth Facing Front (-Y) w/ Glowing Embers & Baking Loaf!
    mouth_y = oy - 0.50
    pb.add_box((ox, oy - 0.40, 0.74), (0.44, 0.24, 0.34), "Mat_Arch_Plaster", COB_OVEN_MID, bevel=0.024)
    for ai in range(7):
        ang = math.radians(12.0 + ai * 26.0)
        ax = ox + math.cos(ang) * 0.23
        az = 0.65 + math.sin(ang) * 0.25
        pb.add_box(
            (ax, mouth_y - 0.02, az), (0.105, 0.17, 0.105),
            "Mat_Arch_Stone", RIVERSTONE_COURSES[ai % len(RIVERSTONE_COURSES)],
            rot_deg=(0.0, math.degrees(ang) - 90.0, 0.0), bevel=0.012,
        )
    pb.add_box((ox, mouth_y + 0.04, 0.75), (0.36, 0.12, 0.30), "Mat_Prop_Iron", "#2C221D")
    em.add_box((ox, mouth_y + 0.00, 0.72), (0.30, 0.09, 0.22), "Emissive_Hearth")
    pb.add_frustum((ox - 0.05, mouth_y - 0.03, 0.72), 0.080, 0.018, 0.16, 6, "Mat_Prop_Flame", "#F0822D")
    pb.add_frustum((ox + 0.06, mouth_y - 0.02, 0.71), 0.060, 0.015, 0.13, 6, "Mat_Prop_Flame", "#F7B63C")
    _add_baked_loaf(pb, ox + 0.14, oy - 0.60, 0.585, scale=0.76, yaw_deg=-15.0, color_hex=BREAD_CRUST_B)
    sockets["light_hearth_01"] = (ox, mouth_y - 0.18, 0.76)

    # Hand-Carved Wooden Bread Peel leaning against right flank of beehive oven
    pb.add_beam_between((ox + 0.58, oy - 0.32, 0.03), (ox + 0.36, oy - 0.16, 1.12), 0.026, 0.024, "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((ox + 0.59, oy - 0.33, 0.13), (0.22, 0.024, 0.22), "Mat_Arch_Timber", LOG_CUT_END, rot_deg=(12.0, -14.0, 32.0), bevel=0.008)

    # 2. Open-Air Rustic Split-Log Baker's Bench & 2-Tier Cooling Shelf (Left Side — ZERO flat white canopy!)
    bx, by = -0.80, 0.08
    pb.add_box((bx, by, 0.48), (0.54, 0.90, 0.075), "Mat_Arch_Timber", HONEY_TIMBER, bevel=0.012)
    pb.add_box((bx, by, 0.45), (0.56, 0.92, 0.042), "Mat_Arch_Timber", LOG_BARK, bevel=0.008)
    for sy_leg in (by - 0.30, by + 0.30):
        pb.add_frustum((bx, sy_leg, 0.22), 0.115, 0.105, 0.44, 8, "Mat_Prop_Log", LOG_BARK)
    # Sturdy lower cross-shelf tucked between log stumps holding extra cooling loaves
    pb.add_box((bx, by, 0.22), (0.44, 0.68, 0.045), "Mat_Arch_Timber", WARM_TIMBER, bevel=0.008)
    _add_baked_loaf(pb, bx + 0.08, by - 0.14, 0.244, scale=0.88, yaw_deg=8.0, color_hex=BREAD_CRUST_B)
    _add_baked_loaf(pb, bx + 0.06, by + 0.14, 0.244, scale=0.86, yaw_deg=-12.0, color_hex=BREAD_CRUST_A)

    # Freshly Baked Crusty Golden Bread Loaves + Flour-Dusted Dough Bowl right on open tabletop!
    _add_baked_loaf(pb, bx + 0.06, by - 0.26, 0.518, scale=1.08, yaw_deg=12.0, color_hex=BREAD_CRUST_A)
    _add_baked_loaf(pb, bx - 0.04, by + 0.00, 0.518, scale=1.02, yaw_deg=-18.0, color_hex=BREAD_CRUST_B)
    _add_baked_loaf(pb, bx + 0.09, by + 0.26, 0.518, scale=0.94, yaw_deg=26.0, color_hex=BREAD_CRUST_A)
    pb.add_frustum((bx - 0.11, by + 0.28, 0.565), 0.095, 0.122, 0.095, 9, "Mat_Arch_Timber", DARK_OAK)
    pb.add_smooth_ellipsoid((bx - 0.11, by + 0.28, 0.605), (0.102, 0.102, 0.042), "Mat_Prop_Paper", BREAD_FLOUR, u_segs=7, v_segs=4, wobble=0.05)

    # 3. Grounded Hearth Clearing Props (Firewood Stack, Grain Barrel, Water Bucket & Fire Torch!)
    for lx_off, lz in ((-0.10, 0.09), (0.10, 0.09), (0.0, 0.22)):
        pb.add_frustum((0.96 + lx_off, 0.72, lz), 0.080, 0.076, 0.58, 7, "Mat_Prop_Log", LOG_BARK, rot_deg=(90.0, 0.0, 12.0))
        pb.add_frustum((0.96 + lx_off - 0.060, 0.435, lz), 0.068, 0.068, 0.010, 7, "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(90.0, 0.0, 12.0))
    pb.add_frustum((0.94, -0.46, 0.13), 0.105, 0.125, 0.26, 9, "Mat_Prop_Barrel", HONEY_TIMBER)
    pb.add_frustum((0.94, -0.46, 0.248), 0.105, 0.105, 0.014, 9, "Mat_Prop_Water", WATER_BLUE)
    pb.add_frustum((0.94, -0.46, 0.10), 0.116, 0.116, 0.020, 9, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((-0.78, 0.88, 0.20), 0.155, 0.165, 0.40, 10, "Mat_Prop_Barrel", HONEY_TIMBER)
    for hz in (0.11, 0.29):
        pb.add_frustum((-0.78, 0.88, hz), 0.168, 0.168, 0.024, 10, "Mat_Prop_Iron", IRON_DARK)
    pb.add_frustum((-0.78, 0.88, 0.402), 0.145, 0.145, 0.014, 10, "Mat_Arch_Timber", LOG_CUT_END)

    # Primitive Burning Wooden Fire Torch planted cleanly in stones at front-left!
    sockets["light_lantern_01"] = _add_primitive_torch(pb, em, (-0.72, -0.92, 0.0), height=0.94, lean_deg=(4.0, -3.0))

    pb.add_stepping_stones(
        [
            (0.22, -0.82, 0.26, 0.18),
            (-0.18, -0.94, 0.24, 0.16),
            (0.46, -1.04, 0.22, 0.15),
            (-0.22, -0.50, 0.22, 0.16),
        ],
        palette=PAVER_WARM,
    )

    pb.to_object("Bakery_Lv2_CobOven_Body")
    em.to_object("Bakery_Lv2_CobOven_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(3, 3))


# ===========================================================================
# TIER 1 (Lv.1-3) BUILDING #5 — PRIMITIVE LOGGING CAMP Lv.1 (5x5, FOREST RIM)
#   Matching beginning-civilization pioneer aesthetic (exact sibling DNA to
#   Town Hall Lv.1 & Settler Hut Lv.1 — ZERO milled planks, ZERO flat white
#   tarps, ZERO glass lanterns, ZERO green-and-white stripes!):
#   - Low pitched unbleached-linen canvas & dark tanned-leather Woodcutter's
#     A-frame Tent (rear-left, opening straight toward the camp clearing)
#   - Wide gnarled oak chopping block w/ embedded iron felling axe & wood chips
#   - Lashed bark-on X-frame sawbuck holding a freshly felled round timber log
#   - Sturdy bark-on log cradle rack piled high w/ freshly felled timber logs
#     + freshly sawn giant tree stump & woodland mossy boulders along forest rim
#   - Twin primitive burning wooden fire torches & warm stepping stones!
# ===========================================================================


# Deep shady old-growth forest palette for outer-rim Logging Camp & Stone Quarry
DEEP_PINE_FOLIAGE = ("#1A4232", "#24573B", "#316D43", "#438748")
DEEP_OAK_FOLIAGE = ("#1E4934", "#2B623D", "#3B7A43", "#509048")
DEEP_FERN_FOLIAGE = ("#215236", "#2E6A40", "#3D8047")
DEEP_BARK_TRUNK = "#523523"
FOREST_HUMUS_DARK = "#4A3E2D"
FOREST_HUMUS_MID = "#584A36"
FOREST_MOSS_SHADE = "#395232"
QUARRY_GRANITE = ("#747F87", "#859098", "#657078", "#939DA4")
QUARRY_SLATE_FLOOR = "#595753"


def _add_deep_forest_tree(
    pb: PartBuilder,
    x: float,
    y: float,
    *,
    height: float = 2.45,
    kind: str = "pine",
    canopy_scale: float = 1.0,
) -> None:
    """
    Lush, shady, deeper-emerald old-growth woodland tree embedded along the outer edges
    of rim Logging Camps & Stone Quarries so they feel nested inside the thicker, darker forest!
    Uses airy overlapping painterly leaf cloud clusters (ZERO stiff cones or ribbed domes!).
    """
    rng = pb.rng
    r_base = (0.11 if kind == "oak" else 0.095) * (height / 2.3)
    lean_x = rng.uniform(-0.07, 0.07)
    lean_y = rng.uniform(-0.07, 0.07)

    # Flared dark-bark roots grounded securely into forest earth
    for ri in range(4):
        ang = ri * (math.pi * 0.5) + rng.uniform(0.15, 0.65)
        pb.add_beam_between(
            (x + math.cos(ang) * r_base * 0.6, y + math.sin(ang) * r_base * 0.6, 0.14),
            (x + math.cos(ang) * r_base * 2.2, y + math.sin(ang) * r_base * 2.2, -0.02),
            r_base * 0.55, r_base * 0.30, "Mat_Trunk_Woodland", DEEP_BARK_TRUNK,
        )

    # Organic curving dark-bark trunk
    trunk_top_z = height * (0.76 if kind == "pine" else 0.58)
    pb.add_segmented_limb(
        [
            (x, y, -0.02),
            (x + lean_x * 0.45, y + lean_y * 0.45, trunk_top_z * 0.52),
            (x + lean_x, y + lean_y, trunk_top_z),
        ],
        [r_base * 1.15, r_base * 0.82, r_base * 0.46],
        sides=7,
        mat_name="Mat_Trunk_Woodland",
        ring_colors=[DEEP_BARK_TRUNK, LOG_BARK],
    )

    tx = x + lean_x
    ty = y + lean_y
    if kind == "pine":
        # Full, sweeping layered evergreen cloud boughs (broad shady storybook old-growth pine!)
        tiers = (
            (0.36, 0.68 * canopy_scale, 5, 0.64),
            (0.58, 0.54 * canopy_scale, 5, 0.68),
            (0.78, 0.39 * canopy_scale, 4, 0.76),
        )
        for z_frac, rad, lobes, flat in tiers:
            cz = height * z_frac
            pb.add_leafy_cloud_cluster(
                (tx + rng.uniform(-0.04, 0.04), ty + rng.uniform(-0.04, 0.04), cz),
                rad,
                "Mat_Foliage_Canopy",
                DEEP_PINE_FOLIAGE,
                lobes=min(lobes, 3),
                flatten=flat,
                spread=0.46,
                core_segs=(6, 4),
                lobe_segs=(5, 3),
            )
        # Soft woodland crown tuft
        pb.add_smooth_ellipsoid(
            (tx, ty, height * 0.94),
            (0.24 * canopy_scale, 0.24 * canopy_scale, 0.28 * canopy_scale),
            "Mat_Foliage_Canopy",
            DEEP_PINE_FOLIAGE[2],
            u_segs=6, v_segs=3, wobble=0.08,
        )
    else:
        # Broad shady old-growth woodland oak w/ 3 forked leafy bough clusters
        for bi in range(3):
            ang = bi * (2.0 * math.pi / 3.0) + rng.uniform(0.0, 0.5)
            bx = tx + math.cos(ang) * 0.30 * canopy_scale
            by = ty + math.sin(ang) * 0.30 * canopy_scale
            bz = height * rng.uniform(0.64, 0.74)
            pb.add_beam_between((tx, ty, trunk_top_z * 0.85), (bx, by, bz - 0.14), r_base * 0.48, r_base * 0.32, "Mat_Trunk_Woodland", DEEP_BARK_TRUNK)
            pb.add_leafy_cloud_cluster(
                (bx, by, bz),
                0.48 * canopy_scale,
                "Mat_Foliage_Canopy",
                DEEP_OAK_FOLIAGE,
                lobes=3,
                flatten=0.78,
                spread=0.42,
                core_segs=(6, 4),
                lobe_segs=(5, 3),
            )
        pb.add_leafy_cloud_cluster(
            (tx, ty, height * 0.84),
            0.44 * canopy_scale,
            "Mat_Foliage_Canopy",
            DEEP_OAK_FOLIAGE,
            lobes=3,
            flatten=0.80,
            spread=0.40,
            core_segs=(6, 4),
            lobe_segs=(5, 3),
        )


def _add_woodland_fern(pb: PartBuilder, x: float, y: float, scale: float = 1.0) -> None:
    """Shady deep-green woodland fern clump tucked around roots & mossy boulders."""
    for fi in range(3):
        ang = fi * (2.0 * math.pi / 3.0) + pb.rng.uniform(-0.22, 0.22)
        fx = x + math.cos(ang) * 0.14 * scale
        fy = y + math.sin(ang) * 0.14 * scale
        pb.add_smooth_ellipsoid(
            (fx, fy, 0.09 * scale),
            (0.18 * scale, 0.095 * scale, 0.080 * scale),
            "Mat_Foliage_Shrub",
            DEEP_FERN_FOLIAGE[fi % len(DEEP_FERN_FOLIAGE)],
            u_segs=5, v_segs=3,
            rot_deg=(0.0, -18.0, math.degrees(ang)),
            wobble=0.08,
        )


def _add_felled_log_stack(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float = 0.0,
    *,
    length: float = 1.24,
    along_x: bool = False,
) -> None:
    """Sturdy bark-on round-log pyramid cradled between four driven bark-on retaining stakes."""
    bark_cols = (LOG_BARK, DARK_OAK, WARM_TIMBER)
    for s_end in (-length * 0.36, length * 0.36):
        for s_side in (-0.42, 0.42):
            px, py = (cx + s_end, cy + s_side) if along_x else (cx + s_side, cy + s_end)
            pb.add_beam_between((px, py, z0 - 0.02), (px, py, z0 + 0.64), 0.044, 0.038, "Mat_Arch_Timber", DARK_OAK)
            pb.add_frustum((px, py, z0 + 0.56), 0.048, 0.048, 0.038, 6, "Mat_Prop_Rope", RAWHIDE_CORD)
    for s_end in (-length * 0.34, length * 0.34):
        if along_x:
            pb.add_frustum((cx + s_end, cy, z0 + 0.042), 0.044, 0.042, 0.84, 7, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90.0, 0.0, 0.0))
        else:
            pb.add_frustum((cx, cy + s_end, z0 + 0.042), 0.044, 0.042, 0.84, 7, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 90.0, 0.0))

    rows = ((0.145, 4), (0.315, 3), (0.475, 2), (0.620, 1))
    idx = 0
    for rz, cnt in rows:
        for i in range(cnt):
            off = (i - (cnt - 1) * 0.5) * 0.195
            col = bark_cols[idx % len(bark_cols)]
            l_jit = length * (0.94 + ((idx * 7) % 5) * 0.025)
            if along_x:
                pb.add_round_log((cx - l_jit * 0.5, cy + off, z0 + rz), (cx + l_jit * 0.5, cy + off, z0 + rz), 0.095, "Mat_Prop_Log", col, LOG_CUT_END, sides=8)
            else:
                pb.add_round_log((cx + off, cy - l_jit * 0.5, z0 + rz), (cx + off, cy + l_jit * 0.5, z0 + rz), 0.095, "Mat_Prop_Log", col, LOG_CUT_END, sides=8)
            idx += 1


def build_logging_camp_lv1_primitive(
    out_dir: str,
    stem: str = "logging_camp_lv1_review",
) -> AssetExportRecord:
    """
    Logging Camp Lv.1 (5x5, FOREST) — Deep-Woodland Shaded Woodcutter's Clearing:
    - Embedded tall deep-emerald old-growth woodland trees, shady ferns, mossy rocks
      & feathered dark pine-needle humus floor around the outer rear & sides so the
      camp always feels nestled inside the thicker, darker forest!
    - Low pitched weathered-canvas & dark tanned-leather Woodcutter's A-frame Tent
    - Wide gnarled oak chopping block w/ embedded iron axe & freshly split kindling
    - Lashed bark-on X-frame sawbuck holding a freshly cut log + iron bucksaw
    - Bark-on timber log-cradle piled w/ felled logs + giant cut stump & twin torches!
    """
    clear_scene()
    pb = PartBuilder(seed=473)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # 0. Organic Shaded Deep-Forest Floor (Feathered dark pine-needle humus & mossy shade — ZERO box!)
    for (fx, fy, rx, ry, col) in (
        (-0.20, 0.40, 1.92, 1.64, FOREST_MOSS_SHADE),
        (-0.75, 0.72, 1.38, 1.24, FOREST_HUMUS_DARK),
        (0.88, 0.54, 1.22, 1.18, FOREST_HUMUS_DARK),
        (-0.12, -0.58, 1.38, 0.96, FOREST_HUMUS_MID),
        (0.55, -0.46, 0.98, 0.82, FOREST_HUMUS_DARK),
    ):
        pb.add_smooth_ellipsoid(
            (fx, fy, 0.008), (rx, ry, 0.024),
            "Mat_GroundNoOutline_Soil", col,
            u_segs=12, v_segs=3, wobble=0.05,
        )

    # 1. Surrounding Deep Old-Growth Forest Rim Trees & Woodland Understory (strictly inside 5x5!)
    _add_deep_forest_tree(pb, -1.72, 1.60, height=2.65, kind="pine", canopy_scale=0.88)
    _add_deep_forest_tree(pb, -0.24, 1.74, height=2.45, kind="oak", canopy_scale=0.86)
    _add_deep_forest_tree(pb, 1.62, 1.56, height=2.72, kind="pine", canopy_scale=0.90)
    _add_deep_forest_tree(pb, -1.78, 0.14, height=2.12, kind="pine", canopy_scale=0.78)
    # Lush shady woodland ferns & mossy forest boulders tucking the clearing into the woods!
    for (ux, uy, usc) in (
        (-1.66, 1.22, 1.15), (-0.82, 1.72, 1.05), (0.64, 1.74, 1.12),
        (1.86, 1.08, 1.05), (-1.92, -0.46, 0.96), (1.84, -0.18, 0.92),
    ):
        _add_woodland_fern(pb, ux, uy, scale=usc)
    for (bx, by, brx, bry, brz, ci) in (
        (1.66, 1.26, 0.28, 0.22, 0.18, 0),
        (0.92, 1.72, 0.24, 0.19, 0.15, 2),
        (-1.92, 0.78, 0.22, 0.18, 0.14, 1),
    ):
        pb.add_smooth_ellipsoid((bx, by, brz * 0.7), (brx, bry, brz), "Mat_Arch_Stone", QUARRY_GRANITE[ci], u_segs=7, v_segs=4, wobble=0.10, flatten_bottom=0.45)

    # 2. Rear-Left Low Pitched Weathered-Canvas & Dark-Leather Woodcutter's Tent (Open Front!)
    tx0, tx1 = -1.52, -0.16
    ty0, ty1 = 0.20, 1.32
    tcx = (tx0 + tx1) * 0.5
    tcy = (ty0 + ty1) * 0.5
    eave_z = 0.84
    ridge_z = 1.82

    for sx, sy in ((tx0, ty0), (tx1, ty0), (tx0, ty1), (tx1, ty1)):
        pb.add_smooth_ellipsoid(
            (sx, sy, 0.06), (0.14, 0.13, 0.072), "Mat_Arch_Stone",
            QUARRY_GRANITE[0 if sx * sy > 0 else 2], u_segs=6, v_segs=4, wobble=0.10,
        )
    pb.add_box((tcx, tcy - 0.10, 0.020), (1.04, 0.78, 0.024), "Mat_Arch_Awning", "#C7B284")
    pb.add_frustum((tcx, ty0 - 0.04, 0.044), 0.048, 0.048, 1.12, 7, "Mat_Arch_Timber", DEEP_BARK_TRUNK, rot_deg=(0.0, 90.0, 0.0))

    _add_dark_leather_hide_wall(pb, (tx0 + 0.04, ty1 - 0.04), (tx1 - 0.04, ty1 - 0.04), 0.0, eave_z, n_stakes=4)
    _add_dark_leather_hide_wall(pb, (tx0 + 0.04, ty0 + 0.04), (tx0 + 0.04, ty1 - 0.04), 0.0, eave_z, n_stakes=3)
    _add_dark_leather_hide_wall(pb, (tx1 - 0.04, ty0 + 0.04), (tx1 - 0.04, ty1 - 0.04), 0.0, eave_z, n_stakes=3)
    for fx in (tx0 + 0.09, tx1 - 0.09):
        pb.add_frustum((fx, ty0 - 0.01, 0.43), 0.075, 0.094, 0.78, 7, "Mat_Arch_Awning", DARK_LEATHER_DEEP)
        pb.add_frustum((fx, ty0 - 0.01, 0.43), 0.090, 0.090, 0.046, 7, "Mat_Prop_Rope", RAWHIDE_CORD)
    for sx in (tx0 + 0.04, tx1 - 0.04):
        pb.add_frustum((sx, tcy, ridge_z * 0.5), 0.056, 0.046, ridge_z + 0.04, 8, "Mat_Arch_Timber", DEEP_BARK_TRUNK)
        pb.add_gable_prism("X", sx - 0.028, sx + 0.028, ty0 + 0.05, ty1 - 0.05, eave_z - 0.02, ridge_z - 0.03, "Mat_Arch_Awning", DARK_LEATHER_DEEP)
    pb.add_frustum((tcx, ty0 + 0.04, eave_z), 0.046, 0.046, (tx1 - tx0) + 0.26, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0.0, 90.0, 0.0))

    # Pitched woodland-shaded weathered canvas A-frame roof w/ crossed bark horns!
    _add_pitched_canvas_roof(
        pb, "X", tx0, tx1, ty0, ty1, z_eave=eave_z, z_ridge=ridge_z,
        overhang_u=0.18, overhang_v=0.20, sag=0.026, cross_horns=True,
        add_guy_ropes=False,
        panel_colors=("#BEB092", "#B2A282", "#BEB092"),
        ridge_color="#988664",
    )
    # Taut front-left & front-right corner guy ropes cleanly clear of trees & sawbuck
    for gx, sx_out in ((tx0 - 0.12, -1.0), (tx1 + 0.12, 1.0)):
        peg_x = gx + sx_out * 0.18
        peg_y = ty0 - 0.24
        pb.add_beam_between((gx, ty0 - 0.16, eave_z - 0.01), (peg_x, peg_y, 0.08), 0.016, 0.016, "Mat_Prop_Rope", RAWHIDE_CORD)
        pb.add_frustum((peg_x, peg_y, 0.075), 0.020, 0.016, 0.16, 6, "Mat_Arch_Timber", DARK_OAK)

    # Stowed woodcutter gear visible inside open shelter
    pb.add_frustum((tx0 + 0.30, ty1 - 0.32, 0.20), 0.145, 0.155, 0.40, 10, "Mat_Prop_Barrel", WARM_TIMBER)
    for hz in (0.11, 0.29):
        pb.add_frustum((tx0 + 0.30, ty1 - 0.32, hz), 0.158, 0.158, 0.024, 10, "Mat_Prop_Iron", IRON_DARK)
    pb.add_box((tx1 - 0.36, ty1 - 0.32, 0.16), (0.34, 0.32, 0.32), "Mat_Prop_Crate", DARK_LEATHER_MID, rot_deg=(0.0, 0.0, -10.0))
    for rz in (0.055, 0.102):
        pb.add_frustum((tcx, ty0 + 0.24, rz), 0.138, 0.138, 0.042, 10, "Mat_Prop_Rope", RAWHIDE_CORD)

    # 3. Wide Gnarled Oak Chopping Block w/ Embedded Iron Felling Axe (`(0.46, -0.52)`)
    cx_b, cy_b = 0.46, -0.52
    pb.add_frustum((cx_b, cy_b, 0.22), 0.34, 0.29, 0.44, 10, "Mat_Prop_Log", DEEP_BARK_TRUNK)
    pb.add_frustum((cx_b, cy_b, 0.442), 0.275, 0.275, 0.016, 10, "Mat_Prop_LogEnd", LOG_CUT_END)
    for ri in range(5):
        ang = ri * (2.0 * math.pi / 5.0) + 0.25
        pb.add_beam_between(
            (cx_b + math.cos(ang) * 0.22, cy_b + math.sin(ang) * 0.22, 0.16),
            (cx_b + math.cos(ang) * 0.42, cy_b + math.sin(ang) * 0.42, 0.02),
            0.068, 0.044, "Mat_Prop_Log", DEEP_BARK_TRUNK,
        )
    pb.add_box((cx_b + 0.04, cy_b, 0.51), (0.18, 0.036, 0.14), "Mat_Prop_Iron", "#6A757D", rot_deg=(0.0, 20.0, 14.0), bevel=0.006)
    pb.add_beam_between((cx_b + 0.04, cy_b, 0.51), (cx_b + 0.38, cy_b - 0.08, 0.96), 0.034, 0.028, "Mat_Arch_Timber", HONEY_TIMBER)
    for (fx, fy, fyaw) in ((cx_b - 0.40, cy_b - 0.18, 28.0), (cx_b - 0.22, cy_b - 0.42, -34.0), (cx_b + 0.38, cy_b - 0.36, 62.0)):
        pb.add_frustum((fx, fy, 0.055), 0.056, 0.052, 0.30, 6, "Mat_Prop_Log", DEEP_BARK_TRUNK, rot_deg=(0.0, 90.0, fyaw))
        pb.add_box((fx, fy, 0.088), (0.28, 0.078, 0.024), "Mat_Prop_LogEnd", LOG_CUT_END, rot_deg=(0.0, 0.0, fyaw))

    # 4. Lashed Bark-On X-Frame Sawbuck Holding Freshly Felled Log (`(-0.78, -0.76)`)
    sb_y = -0.76
    for sx in (-1.16, -0.40):
        pb.add_beam_between((sx, sb_y - 0.32, -0.02), (sx, sb_y + 0.30, 0.74), 0.054, 0.048, "Mat_Arch_Timber", DEEP_BARK_TRUNK)
        pb.add_beam_between((sx, sb_y + 0.32, -0.02), (sx, sb_y - 0.30, 0.74), 0.054, 0.048, "Mat_Arch_Timber", DARK_OAK)
        pb.add_frustum((sx, sb_y, 0.38), 0.072, 0.072, 0.052, 7, "Mat_Prop_Rope", RAWHIDE_CORD)
    pb.add_beam_between((-1.24, sb_y, 0.28), (-0.32, sb_y, 0.28), 0.040, 0.040, "Mat_Arch_Timber", DARK_OAK)
    pb.add_round_log((-1.44, sb_y, 0.56), (-0.12, sb_y, 0.56), 0.115, "Mat_Prop_Log", WARM_TIMBER, LOG_CUT_END, sides=9)
    pb.add_beam_between((-0.24, sb_y - 0.34, 0.04), (-0.34, sb_y - 0.16, 0.72), 0.024, 0.022, "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((-0.29, sb_y - 0.25, 0.36), (0.022, 0.10, 0.56), "Mat_Prop_Iron", "#7A858C", rot_deg=(-14.0, 8.0, 0.0))

    # 5. Rear-Right Sturdy Timber Log-Cradle Stack & Giant Freshly Cut Woodland Stump!
    _add_felled_log_stack(pb, 1.18, 0.54, 0.0, length=1.20, along_x=False)
    fs_x, fs_y = 0.42, 1.32
    pb.add_frustum((fs_x, fs_y, 0.20), 0.33, 0.25, 0.40, 9, "Mat_Prop_Log", DEEP_BARK_TRUNK)
    pb.add_frustum((fs_x, fs_y, 0.402), 0.235, 0.235, 0.014, 9, "Mat_Prop_LogEnd", LOG_CUT_END)
    for ri in range(4):
        ang = ri * (math.pi * 0.5) + 0.4
        pb.add_beam_between(
            (fs_x + math.cos(ang) * 0.20, fs_y + math.sin(ang) * 0.20, 0.14),
            (fs_x + math.cos(ang) * 0.42, fs_y + math.sin(ang) * 0.42, 0.02),
            0.060, 0.038, "Mat_Prop_Log", DEEP_BARK_TRUNK,
        )

    # 6. Twin Primitive Burning Wooden Fire Torches Lighting the Shady Forest Clearing!
    sockets["light_lantern_01"] = _add_primitive_torch(pb, em, (1.80, -1.36, 0.0), height=1.02, lean_deg=(3.0, 4.0))
    sockets["light_lantern_02"] = _add_primitive_torch(pb, em, (-1.68, -1.16, 0.0), height=1.00, lean_deg=(3.0, -4.0))

    pb.add_stepping_stones(
        [
            (-0.10, -1.36, 0.30, 0.21),
            (0.48, -1.38, 0.28, 0.20),
            (-0.74, -1.44, 0.26, 0.18),
            (0.06, -0.88, 0.24, 0.18),
            (0.46, 0.36, 0.26, 0.18),
        ],
        palette=PAVER_WARM,
    )

    pb.to_object("LoggingCamp_Lv1_Primitive_Body")
    em.to_object("LoggingCamp_Lv1_Primitive_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(5, 5))


# ===========================================================================
# TIER 1 (Lv.1-3) BUILDING #6 — PRIMITIVE STONE QUARRY Lv.1 (5x5, ROCK RIM)
#   Carved straight into a dark, forested rocky hillside:
#   - Embedded deep shady old-growth evergreens, woodland ferns & dark-granite
#     craggy cliff wall w/ lush deep-emerald moss cushions along rear/sides
#   - Shaded slate-gravel & dark forest-humus working quarry floor (ZERO box!)
#   - Lashed 3-pole bark-on pine timber tripod hoist lifting a freshly split
#     rough granite boulder on braided hemp rope (`(-0.24, -0.18)`)
#   - Stacked rough quarry boulders on timber skids (`(+1.18, -0.96)`), wooden
#     stone-sled & iron pickaxe/sledgehammer, plus twin burning fire torches!
# ===========================================================================


def _add_dark_granite_crag(
    pb: PartBuilder,
    cx: float,
    cy: float,
    w: float,
    h: float,
    d: float = 0.88,
) -> None:
    """
    Organic layered mountain granite quarry cliff outcrop (natural asymmetric rocky ridge
    rising into a dramatic peak with stepped quarry faces, mossy rear talus slopes & boulder
    buttresses — ZERO uniform pipe/column silhouettes from any camera angle!).
    """
    rng = pb.rng
    # Sculpted irregular granite ridge masses: (x_frac, y_off, rx, ry, h_frac, col_idx)
    ridge_masses = (
        (-0.42, -0.06, 0.56, 0.48, 0.62, 2),
        (-0.18,  0.10, 0.68, 0.56, 0.90, 0),
        ( 0.06,  0.16, 0.72, 0.62, 1.06, 1),
        ( 0.30,  0.04, 0.64, 0.54, 0.78, 2),
        ( 0.46, -0.14, 0.50, 0.44, 0.52, 0),
    )
    for idx, (xf, y_off, rx, ry, hf, ci) in enumerate(ridge_masses):
        px = cx + xf * w
        py = cy + y_off
        ch = h * hf
        # Broad tapered rock massif body
        pb.add_frustum(
            (px, py, ch * 0.50),
            r_bottom=rx * 1.18,
            r_top=rx * 0.60,
            height=ch * 0.94,
            sides=7,
            mat_name="Mat_Rock_Cliff",
            hex_color=QUARRY_GRANITE[ci],
            rot_deg=(rng.uniform(-5.0, 4.0), rng.uniform(-5.0, 5.0), rng.uniform(0.0, 360.0)),
            scale_xy=(1.08, ry / max(0.2, rx)),
            bevel=0.042,
        )
        # Rear sloping talus rock shoulder so Rear-Right view looks like a natural wooded hillside!
        pb.add_smooth_ellipsoid(
            (px + rng.uniform(-0.08, 0.08), py + ry * 0.66, ch * 0.34),
            (rx * 0.84, ry * 0.78, ch * 0.40),
            "Mat_Rock_Cliff",
            QUARRY_GRANITE[(ci + 2) % len(QUARRY_GRANITE)],
            u_segs=7, v_segs=4, wobble=0.12, flatten_bottom=0.45,
        )
        # Stepped front quarried rock shelf / cleaved granite face
        pb.add_frustum(
            (px + rng.uniform(-0.06, 0.06), py - ry * 0.52, ch * 0.24),
            r_bottom=rx * 0.82,
            r_top=rx * 0.64,
            height=ch * 0.48,
            sides=6,
            mat_name="Mat_Rock_Cliff",
            hex_color=QUARRY_GRANITE[(ci + 1) % len(QUARRY_GRANITE)],
            rot_deg=(0.0, 0.0, rng.uniform(0.0, 360.0)),
            bevel=0.030,
        )
        # Lush deep-emerald woodland moss cap hugging the uneven rocky ridge crest
        pb.add_smooth_ellipsoid(
            (px, py + 0.04, ch * 0.92),
            (rx * 0.64, ry * 0.56, 0.13),
            "Mat_Foliage_Moss",
            DEEP_PINE_FOLIAGE[1] if idx % 2 == 0 else DEEP_OAK_FOLIAGE[2],
            u_segs=8, v_segs=4, wobble=0.11, flatten_bottom=0.52,
        )
    # Extra lower mossy woodland talus boulders tucked along the back slope
    for bx, by, br, ci in (
        (cx - w * 0.28, cy + 0.58, 0.34, 2),
        (cx + w * 0.14, cy + 0.64, 0.38, 0),
        (cx + w * 0.40, cy + 0.42, 0.30, 1),
    ):
        pb.add_smooth_ellipsoid(
            (bx, by, br * 0.55),
            (br * 1.20, br * 0.96, br * 0.72),
            "Mat_Rock_Cliff",
            QUARRY_GRANITE[ci],
            u_segs=7, v_segs=4, wobble=0.12, flatten_bottom=0.45,
        )
        pb.add_smooth_ellipsoid(
            (bx, by, br * 0.92),
            (br * 0.76, br * 0.62, 0.09),
            "Mat_Foliage_Moss",
            DEEP_OAK_FOLIAGE[1],
            u_segs=6, v_segs=3, wobble=0.10, flatten_bottom=0.50,
        )


def build_stone_quarry_lv1_primitive(
    out_dir: str,
    stem: str = "stone_quarry_lv1_review",
) -> AssetExportRecord:
    """
    Stone Quarry Lv.1 (5x5, ROCK RIM) — Deep-Forest Mountain Granite Pit:
    - Embedded tall deep-emerald woodland evergreens & ferns framing a rugged
      mossy dark-granite quarry cliff wall (feels carved deep into the forest hills!)
    - Feathered dark slate-gravel & forest-humus working floor (ZERO concrete slab!)
    - Primitive 3-pole lashed bark-on pine timber tripod hoist lifting a rough
      chiseled granite boulder (`(-0.24, -0.18)` matching `buildingStations.ts`!)
    - Rough split-boulder timber skid (`(+1.18, -0.96)`), wooden rock-sled,
      iron pickaxe & sledgehammer, mossy rim boulders & twin burning fire torches!
    """
    clear_scene()
    pb = PartBuilder(seed=481)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # 0. Feathered Dark Woodland & Slate-Gravel Quarry Basin Floor (ZERO rectangular slab!)
    for (fx, fy, rx, ry, col) in (
        (0.0, 0.34, 1.98, 1.66, FOREST_MOSS_SHADE),
        (-0.32, 0.24, 1.56, 1.32, QUARRY_SLATE_FLOOR),
        (0.68, -0.48, 1.24, 1.06, FOREST_HUMUS_DARK),
        (-0.56, -0.68, 1.20, 0.96, QUARRY_SLATE_FLOOR),
    ):
        pb.add_smooth_ellipsoid(
            (fx, fy, 0.008), (rx, ry, 0.024),
            "Mat_GroundNoOutline_Soil", col,
            u_segs=12, v_segs=3, wobble=0.05,
        )

    # 1. Steep Mossy Dark-Granite Quarry Cliff Face along Rear Rim (`y ~ +1.28`)
    _add_dark_granite_crag(pb, -0.04, 1.28, 3.16, 1.58, d=0.84)
    # Quarried stepped stone work-shelf jutting cleanly out at base of cliff (`z=0..0.30`)
    for si, (sx, sy, sw, sd, sh) in enumerate((
        (-0.96, 0.72, 0.88, 0.62, 0.28),
        (0.08, 0.68, 0.96, 0.58, 0.32),
        (1.02, 0.74, 0.82, 0.56, 0.26),
    )):
        pb.add_box((sx, sy, sh * 0.5), (sw, sd, sh), "Mat_Arch_Stone", QUARRY_GRANITE[si % len(QUARRY_GRANITE)], rot_deg=(0.0, 0.0, (si - 1) * 5.0), bevel=0.022)

    # 2. Surrounding Deep Shady Woodland Pines & Oaks Hugging the Quarry Rim!
    _add_deep_forest_tree(pb, -1.72, 1.56, height=2.68, kind="pine", canopy_scale=0.88)
    _add_deep_forest_tree(pb, 1.66, 1.54, height=2.62, kind="pine", canopy_scale=0.88)
    _add_deep_forest_tree(pb, -1.68, 0.36, height=2.16, kind="oak", canopy_scale=0.80)
    _add_deep_forest_tree(pb, 1.76, 0.74, height=2.24, kind="pine", canopy_scale=0.78)
    # Shady woodland ferns & loose split granite scree framing the quarry perimeter
    for (ux, uy, usc) in (
        (-1.66, 0.96, 1.15), (1.66, 0.92, 1.12), (-1.86, -0.52, 1.02),
        (1.86, -0.46, 0.96), (-0.84, 1.74, 1.04), (0.86, 1.72, 1.06),
    ):
        _add_woodland_fern(pb, ux, uy, scale=usc)
    for (rx, ry, rr, ci) in (
        (-1.46, 0.44, 0.22, 0), (-1.22, 0.12, 0.14, 2),
        (1.42, 0.40, 0.20, 1), (0.88, 0.14, 0.15, 3),
    ):
        pb.add_smooth_ellipsoid((rx, ry, rr * 0.62), (rr * 1.15, rr * 0.92, rr * 0.78), "Mat_Arch_Stone", QUARRY_GRANITE[ci], u_segs=7, v_segs=4, wobble=0.11, flatten_bottom=0.45)

    # 3. Primitive 3-Pole Lashed Bark-On Timber Tripod Hoist (`(-0.24, -0.18)` matching buildingStations!)
    apex = (-0.24, -0.18, 2.22)
    legs = ((-1.10, -0.90, -0.02), (0.64, -0.90, -0.02), (-0.24, 0.68, 0.26))
    for lx, ly, lz in legs:
        # Extend poles slightly past the apex lash for authentic rustic pioneer joinery!
        dx, dy, dz = apex[0] - lx, apex[1] - ly, apex[2] - lz
        top_pt = (apex[0] + dx * 0.12, apex[1] + dy * 0.12, apex[2] + dz * 0.12)
        pb.add_beam_between((lx, ly, lz), top_pt, 0.084, 0.068, "Mat_Arch_Timber", DEEP_BARK_TRUNK)
        if lz < 0.1:
            pb.add_smooth_ellipsoid((lx, ly, 0.07), (0.16, 0.14, 0.09), "Mat_Arch_Stone", QUARRY_GRANITE[2], u_segs=6, v_segs=4, wobble=0.10)
    # Thick rawhide lashing collar binding the 3 tripod legs + rustic wooden winch pulley & hemp rope!
    pb.add_frustum((apex[0], apex[1], apex[2] - 0.02), 0.145, 0.145, 0.14, 8, "Mat_Prop_Rope", RAWHIDE_CORD)
    pb.add_frustum((apex[0], apex[1], apex[2] - 0.22), 0.135, 0.135, 0.075, 10, "Mat_Arch_Timber", WARM_TIMBER, rot_deg=(90.0, 0.0, 0.0))
    pb.add_beam_between((apex[0], apex[1], apex[2] - 0.22), (apex[0], apex[1], 0.90), 0.026, 0.026, "Mat_Prop_Rope", RAWHIDE_CORD)
    # Heavy chiseled rough granite block suspended in hemp sling!
    pb.add_box((apex[0], apex[1], 0.68), (0.50, 0.44, 0.40), "Mat_Arch_Stone", QUARRY_GRANITE[1], rot_deg=(4.0, -3.0, 12.0), bevel=0.024)
    pb.add_box((apex[0], apex[1], 0.68), (0.53, 0.045, 0.43), "Mat_Prop_Rope", RAWHIDE_CORD, rot_deg=(4.0, -3.0, 12.0))
    pb.add_box((apex[0], apex[1], 0.68), (0.045, 0.47, 0.43), "Mat_Prop_Rope", RAWHIDE_CORD, rot_deg=(4.0, -3.0, 12.0))

    # 4. Rough Split-Stone Timber Skid Pile (`(+1.18, -0.96)` aligned w/ `buildingStations.ts` inspect!)
    sx_p, sy_p = 1.18, -0.96
    for dy_s in (-0.22, 0.22):
        pb.add_frustum((sx_p, sy_p + dy_s, 0.048), 0.052, 0.050, 0.96, 7, "Mat_Arch_Timber", DEEP_BARK_TRUNK, rot_deg=(0.0, 90.0, -8.0))
    for bi, (ox, oy, oz, bw, bd, bh, byaw) in enumerate((
        (-0.22, -0.14, 0.20, 0.36, 0.28, 0.22, 6.0),
        (0.20, -0.12, 0.20, 0.34, 0.28, 0.22, -10.0),
        (-0.18, 0.16, 0.20, 0.35, 0.26, 0.22, -5.0),
        (0.22, 0.16, 0.20, 0.32, 0.26, 0.22, 12.0),
        (-0.04, 0.02, 0.42, 0.38, 0.30, 0.22, 18.0),
        (0.24, -0.02, 0.40, 0.28, 0.24, 0.20, -14.0),
    )):
        pb.add_box(
            (sx_p + ox, sy_p + oy, oz), (bw, bd, bh),
            "Mat_Arch_Stone", QUARRY_GRANITE[bi % len(QUARRY_GRANITE)],
            rot_deg=(0.0, 0.0, byaw), bevel=0.020,
        )

    # 5. Primitive Lashed Timber Rock-Sled, Iron Pickaxe & Sledgehammer (Front-Left Yard!)
    sl_x, sl_y = -1.24, -1.16
    for dy_r in (-0.18, 0.18):
        pb.add_frustum((sl_x, sl_y + dy_r, 0.052), 0.052, 0.048, 0.78, 7, "Mat_Arch_Timber", DEEP_BARK_TRUNK, rot_deg=(0.0, 90.0, 12.0))
    pb.add_box((sl_x, sl_y, 0.12), (0.56, 0.42, 0.055), "Mat_Arch_Timber", WARM_TIMBER, rot_deg=(0.0, 0.0, 12.0), bevel=0.008)
    pb.add_smooth_ellipsoid((sl_x - 0.10, sl_y + 0.02, 0.24), (0.18, 0.15, 0.14), "Mat_Arch_Stone", QUARRY_GRANITE[0], u_segs=7, v_segs=4, wobble=0.10)
    pb.add_smooth_ellipsoid((sl_x + 0.14, sl_y - 0.04, 0.22), (0.14, 0.13, 0.12), "Mat_Arch_Stone", QUARRY_GRANITE[3], u_segs=6, v_segs=4, wobble=0.10)
    # Iron miner's pickaxe wedged/leaning on a rough quarry boulder beside sled
    pb.add_smooth_ellipsoid((-0.78, -1.26, 0.14), (0.20, 0.17, 0.16), "Mat_Arch_Stone", QUARRY_GRANITE[2], u_segs=7, v_segs=4, wobble=0.10)
    pb.add_beam_between((-0.80, -1.26, 0.24), (-0.58, -1.12, 0.78), 0.028, 0.026, "Mat_Arch_Timber", HONEY_TIMBER)
    pb.add_box((-0.79, -1.26, 0.28), (0.34, 0.042, 0.052), "Mat_Prop_Iron", "#5F6A73", rot_deg=(12.0, -18.0, 32.0), bevel=0.006)

    # 6. Twin Primitive Burning Wooden Fire Torches Lighting the Shady Mountain Quarry!
    sockets["light_lantern_01"] = _add_primitive_torch(pb, em, (-1.66, -1.20, 0.0), height=1.02, lean_deg=(4.0, -3.0))
    sockets["light_lantern_02"] = _add_primitive_torch(pb, em, (1.82, -0.50, 0.0), height=1.00, lean_deg=(3.0, 4.0))

    pb.add_stepping_stones(
        [
            (0.18, -1.46, 0.30, 0.21),
            (-0.34, -1.52, 0.28, 0.20),
            (0.46, -0.34, 0.24, 0.18),
            (-0.92, -0.18, 0.26, 0.18),
        ],
        palette=PAVER_WARM,
    )

    pb.to_object("StoneQuarry_Lv1_Primitive_Body")
    em.to_object("StoneQuarry_Lv1_Primitive_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, stem, "building", footprint=(5, 5))


if __name__ == "__main__":
    import argparse

    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--building",
        default="wheat_farm_lv1",
        choices=[
            "town_hall_lv1",
            "lock_town_hall_lv1",
            "cottage_lv1",
            "lock_cottage_lv1",
            "wheat_farm_lv1",
            "lock_wheat_farm_lv1",
            "bakery_lv1",
            "lock_bakery_lv1",
            "bakery_lv2",
            "lock_bakery_lv2",
            "logging_camp_lv1",
            "lock_logging_camp_lv1",
            "stone_quarry_lv1",
            "lock_stone_quarry_lv1",
            "town_hall_t1",
            "town_hall",
            "cottage",
            "lock_town_hall_lv2",
        ],
    )
    args = ap.parse_args(argv)

    project_root = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    review_dir = os.path.join(project_root, ".tmp", "review")
    models_dir = os.path.join(project_root, "public", "assets", "models")
    os.makedirs(review_dir, exist_ok=True)

    if args.building == "town_hall_lv1":
        rec = build_town_hall_lv1_pioneer(review_dir, "town_hall_lv1_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "lock_town_hall_lv1":
        rec = build_town_hall_lv1_pioneer(models_dir, "town_hall_lv1")
        print(f"[Handcrafted] LOCKED {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "cottage_lv1":
        rec = build_cottage_lv1_hut(review_dir, "cottage_lv1_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "lock_cottage_lv1":
        rec = build_cottage_lv1_hut(models_dir, "house_lv1")
        print(f"[Handcrafted] LOCKED {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "wheat_farm_lv1":
        rec = build_wheat_farm_lv1_primitive(review_dir, "wheat_farm_lv1_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "lock_wheat_farm_lv1":
        rec = build_wheat_farm_lv1_primitive(models_dir, "wheat_farm_lv1")
        print(f"[Handcrafted] LOCKED {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "bakery_lv1":
        rec = build_bakery_lv1_firepit(review_dir, "bakery_lv1_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "lock_bakery_lv1":
        rec = build_bakery_lv1_firepit(models_dir, "communal_hearth_lv1")
        print(f"[Handcrafted] LOCKED {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "bakery_lv2":
        rec = build_bakery_lv2_cob_oven(review_dir, "bakery_lv2_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "lock_bakery_lv2":
        rec = build_bakery_lv2_cob_oven(models_dir, "communal_hearth_lv2")
        print(f"[Handcrafted] LOCKED {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "logging_camp_lv1":
        rec = build_logging_camp_lv1_primitive(review_dir, "logging_camp_lv1_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "lock_logging_camp_lv1":
        rec = build_logging_camp_lv1_primitive(models_dir, "lumberjack_camp_lv1")
        print(f"[Handcrafted] LOCKED {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "stone_quarry_lv1":
        rec = build_stone_quarry_lv1_primitive(review_dir, "stone_quarry_lv1_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "lock_stone_quarry_lv1":
        rec = build_stone_quarry_lv1_primitive(models_dir, "quarry_lv1")
        print(f"[Handcrafted] LOCKED {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "lock_town_hall_lv2":
        rec = build_town_hall_t1_primitive(models_dir, "town_hall_lv2")
        print(f"[Handcrafted] LOCKED {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "town_hall_t1":
        rec = build_town_hall_t1_primitive(review_dir, "town_hall_t1_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "town_hall":
        rec = build_town_hall_handcrafted(review_dir, "town_hall_v2_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
    elif args.building == "cottage":
        rec = build_cottage_handcrafted(review_dir, "cottage_v2_review")
        print(f"[Handcrafted] Exported {rec.file}: tris={rec.triangles}, bbox={rec.bbox_three_yup}")
