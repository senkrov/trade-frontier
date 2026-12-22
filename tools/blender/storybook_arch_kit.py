"""
Trade Frontier — Master Storybook 3D Diorama Sculpting Kit (`tools/blender/storybook_arch_kit.py`)

High-craft procedural BMesh sculpting primitives uniting *Trade Nations*' expressive, colorful,
immediately readable silhouettes with *Quack* / *Tiny Glade* miniature architectural charm:
- Curved sway-backed & bell-cast 3D roofs (shingle, barrel-terracotta, slate, plump rolled thatch)
- Flared conical witch-hat turrets, octagonal rotundas, ribbed cupola domes, gambrels, mansards,
  jerkinhead clipped gables, and Dutch crow-step masonry gables
- Battered (inward-tapering) stone walls w/ 3D quoins, open vaulted stone arcades, protruding
  saddle-notched round-log cabins, and decorative Tudor half-timber framing (chevron / X-brace /
  herringbone brick infill)
- Handcrafted storytelling details: round hobbit doors, arched stone portals, cantilevered corner
  oriel bays, stained-glass rose windows, exterior timber staircases, rose-trellis arches, 3D
  braided golden pretzel guild signs, beehive skeps, crooked/corbeled chimneys, and glowing lanterns.
"""

from __future__ import annotations

import math
from typing import Sequence

from mathutils import Euler, Matrix, Vector

from kit import EmissiveBuilder, PartBuilder, make_transform

# ---------------------------------------------------------------------------
# Curated Trade Nations x Quack Master Hex Palettes (strictly inside [#121617, #F5F5F5])
# ---------------------------------------------------------------------------

PAL_CREAM_PLASTER = ("#F1E5CD", "#E9DABD", "#F4EAD6", "#E2D1B2")
PAL_WARM_OCHRE = ("#E5BE78", "#DBAFA0", "#E8C785", "#D6A85E")
PAL_COB_BUTTER = ("#EFE1C0", "#E5D3AD", "#F3E7CB", "#DAC69E")
PAL_BARN_RED = ("#B94835", "#AA3E2D", "#C6533F", "#9B3728")
PAL_SAGE_BOARD = ("#6A8D63", "#5D7F57", "#779B6F", "#52724D")

PAL_DARK_OAK = "#56341E"
PAL_WARM_OAK = "#7C4E2C"
PAL_HONEY_CEDAR = "#A8703D"
PAL_PEEL_LOG = "#C59358"
PAL_BARK_LOG = "#6A4226"
PAL_CUT_END = "#E2C18C"

PAL_LIMESTONE = ("#D4D7D9", "#C5CCD0", "#DDDCD6", "#B7C0C6")
PAL_RIVERSTONE = ("#9FA9AF", "#B4BAB7", "#8B969D", "#C2BEB2", "#7E888F")
PAL_FIELDSTONE = ("#8E8B82", "#A39D90", "#7A7870", "#B2AB9C", "#6D6C66")
PAL_WARM_BRICK = ("#B95138", "#A7442E", "#C65F45", "#963C29", "#CE6A4E")
PAL_PAVER_SAND = ("#CBBBA0", "#BCA98C", "#D7C9B0", "#AD9A7D")

PAL_THATCH_GOLD = ("#DDA94B", "#D19B3E", "#E7B75B", "#C58E35", "#ECC36B")
PAL_THATCH_MOSS = ("#C99841", "#BD8C37", "#D5A64E", "#8B9845", "#728C3D")
PAL_CEDAR_SHINGLE = ("#C67939", "#B86C2F", "#D28745", "#AA6029", "#BF7334")
PAL_MOSSY_SHAKE = ("#9E6A3B", "#8D5D33", "#AD7745", "#688840", "#7D633B")
PAL_TERRACOTTA = ("#CE5736", "#C14D2E", "#D96442", "#B54529", "#D25D3C")
PAL_BLUE_SLATE = ("#395B7B", "#31506E", "#436789", "#2B4762", "#4B7194")
PAL_COPPER_VERDIGRIS = ("#559B84", "#498B75", "#64AA93", "#3F7B67")

PAL_MOSS = ("#558B3E", "#68A048", "#447632", "#78B052")
PAL_FOLIAGE = ("#3B8240", "#4E9A47", "#65B34F", "#2F6D36")
PAL_FLOWERS_WARM = ("#E8564A", "#F2C649", "#F3EAD8", "#EA7D92")
PAL_FLOWERS_WOOD = ("#C978DF", "#F0C74E", "#6CA3E6", "#F2EAD8")
PAL_FLOWERS_VIVID = ("#E5463A", "#F3BF3A", "#3D7FD1", "#F4EDE0")

HEX_GOLD = "#E6BD5D"
HEX_BRASS = "#D1A03E"
HEX_COPPER = "#C87544"
HEX_IRON = "#343D43"
HEX_COBALT = "#2C5EA8"
HEX_CRIMSON = "#C53D33"
HEX_MARIGOLD = "#E9B842"
HEX_CREAM_CLOTH = "#F2E7D1"
HEX_TEAL = "#34758C"


def _local_to_world_xform(
    origin: Sequence[float] = (0.0, 0.0, 0.0),
    yaw_deg: float = 0.0,
) -> Matrix:
    return make_transform(origin, (0.0, 0.0, yaw_deg))


def _apply_xform(pt: Sequence[float], xform: Matrix | None) -> tuple[float, float, float]:
    if xform is None:
        return (float(pt[0]), float(pt[1]), float(pt[2]))
    v = xform @ Vector((pt[0], pt[1], pt[2]))
    return (float(v.x), float(v.y), float(v.z))


# ---------------------------------------------------------------------------
# 1. Walls: Battered Masonry, Polygonal Towers, Saddle-Notch Logs & Rich Tudor
# ---------------------------------------------------------------------------


def add_battered_masonry_box(
    pb: PartBuilder,
    center_xy: tuple[float, float],
    width: float,
    depth: float,
    z0: float,
    z1: float,
    *,
    batter: float = 0.06,
    palette: Sequence[str] = PAL_LIMESTONE,
    core_hex: str | None = None,
    quoins: bool = True,
    rubble_stones: int = 0,
    water_table: bool = True,
    yaw_deg: float = 0.0,
    mat_name: str = "Mat_Arch_Stone",
) -> None:
    """
    Grounded storybook masonry volume tapering gently inward by `batter` from `z0` to `z1`,
    with optional water-table ledge, proud alternating 3D corner quoins, and protruding fieldstones.
    """
    xf = _local_to_world_xform((center_xy[0], center_xy[1], 0.0), yaw_deg)
    hx0, hy0 = width * 0.5 + batter, depth * 0.5 + batter
    hx1, hy1 = width * 0.5, depth * 0.5
    verts = [
        (-hx0, -hy0, z0),
        (hx0, -hy0, z0),
        (hx0, hy0, z0),
        (-hx0, hy0, z0),
        (-hx1, -hy1, z1),
        (hx1, -hy1, z1),
        (hx1, hy1, z1),
        (-hx1, hy1, z1),
    ]
    faces = [
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    ]
    pb.add_solid(verts, faces, mat_name, core_hex or palette[1 % len(palette)], xform=xf, bevel=0.016)

    h = z1 - z0
    if water_table and h >= 0.34:
        pb.add_solid(
            [
                (-hx1 - 0.04, -hy1 - 0.04, z1 - 0.07),
                (hx1 + 0.04, -hy1 - 0.04, z1 - 0.07),
                (hx1 + 0.04, hy1 + 0.04, z1 - 0.07),
                (-hx1 - 0.04, hy1 + 0.04, z1 - 0.07),
                (-hx1 - 0.03, -hy1 - 0.03, z1),
                (hx1 + 0.03, -hy1 - 0.03, z1),
                (hx1 + 0.03, hy1 + 0.03, z1),
                (-hx1 - 0.03, hy1 + 0.03, z1),
            ],
            faces,
            mat_name,
            palette[0],
            xform=xf,
        )

    if quoins and h >= 0.36:
        course_h = 0.19
        n_c = max(2, int((h - 0.08) / course_h))
        for ci in range(n_c):
            t = (ci + 0.5) / n_c
            cz = z0 + 0.04 + ci * course_h + course_h * 0.44
            if cz + course_h * 0.4 > z1 - 0.04:
                break
            cur_hx = hx0 + (hx1 - hx0) * t
            cur_hy = hy0 + (hy1 - hy0) * t
            long_x = ci % 2 == 0
            qx = 0.25 if long_x else 0.16
            qy = 0.16 if long_x else 0.25
            col = palette[ci % len(palette)]
            for sx in (-1.0, 1.0):
                for sy in (-1.0, 1.0):
                    lx = sx * (cur_hx - qx * 0.5 + 0.026)
                    ly = sy * (cur_hy - qy * 0.5 + 0.026)
                    wpos = _apply_xform((lx, ly, cz), xf)
                    pb.add_box(wpos, (qx, qy, course_h * 0.86), mat_name, col, rot_deg=(0.0, 0.0, yaw_deg))

    for ri in range(rubble_stones):
        side = ri % 4
        t = 0.18 + 0.64 * pb.rng.random()
        u = -0.68 + 1.36 * pb.rng.random()
        cur_hx = hx0 + (hx1 - hx0) * t
        cur_hy = hy0 + (hy1 - hy0) * t
        cz = z0 + h * t
        if side == 0:
            lpos = (u * cur_hx * 0.78, -cur_hy - 0.018, cz)
        elif side == 1:
            lpos = (u * cur_hx * 0.78, cur_hy + 0.018, cz)
        elif side == 2:
            lpos = (-cur_hx - 0.018, u * cur_hy * 0.78, cz)
        else:
            lpos = (cur_hx + 0.018, u * cur_hy * 0.78, cz)
        pb.add_smooth_ellipsoid(
            _apply_xform(lpos, xf),
            (0.11, 0.08, 0.075),
            mat_name,
            palette[ri % len(palette)],
            u_segs=6,
            v_segs=4,
            wobble=0.12,
        )


def add_polygon_room(
    pb: PartBuilder,
    center_xy: tuple[float, float],
    r_bottom: float,
    r_top: float,
    z0: float,
    z1: float,
    *,
    sides: int = 8,
    wall_palette: Sequence[str] = PAL_COB_BUTTER,
    timber_frame: bool = False,
    timber_hex: str = PAL_DARK_OAK,
    mat_name: str = "Mat_Arch_Plaster",
    phase_deg: float = 22.5,
) -> None:
    """Octagonal / cylindrical / 10-12-sided tower or rotunda room with optional corner posts & ring beams."""
    cx, cy = center_xy
    ph = math.radians(phase_deg)
    pb.add_frustum(
        (cx, cy, 0.5 * (z0 + z1)),
        r_bottom,
        r_top,
        z1 - z0,
        sides,
        mat_name,
        wall_palette[0],
        phase_rad=ph,
        jitter=0.012,
    )
    if timber_frame:
        pts_bot = [
            (cx + math.cos(ph + 2.0 * math.pi * i / sides) * (r_bottom + 0.02),
             cy + math.sin(ph + 2.0 * math.pi * i / sides) * (r_bottom + 0.02),
             z0 + 0.03)
            for i in range(sides)
        ]
        pts_top = [
            (cx + math.cos(ph + 2.0 * math.pi * i / sides) * (r_top + 0.02),
             cy + math.sin(ph + 2.0 * math.pi * i / sides) * (r_top + 0.02),
             z1 - 0.03)
            for i in range(sides)
        ]
        for i in range(sides):
            ni = (i + 1) % sides
            pb.add_beam_between(pts_bot[i], pts_top[i], 0.072, 0.072, "Mat_Arch_Timber", timber_hex)
            pb.add_beam_between(pts_top[i], pts_top[ni], 0.068, 0.068, "Mat_Arch_Timber", timber_hex)
            pb.add_beam_between(pts_bot[i], pts_bot[ni], 0.068, 0.068, "Mat_Arch_Timber", timber_hex)


def add_saddle_notch_log_box(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    log_r: float = 0.078,
    overhang: float = 0.13,
    log_hex: str = PAL_BARK_LOG,
    alt_hex: str = PAL_WARM_OAK,
    chinking_hex: str = "#DFCFAF",
) -> None:
    """Authentic stacked round-log cabin walls with proud crossed saddle-notched log ends at all 4 corners."""
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    pb.add_box((cx, cy, 0.5 * (z0 + z1)), (x1 - x0 - 0.03, y1 - y0 - 0.03, z1 - z0), "Mat_Arch_Plaster", chinking_hex)
    step = log_r * 1.62
    n_courses = max(3, int((z1 - z0) / step))
    for ci in range(n_courses):
        zc_x = z0 + log_r * 0.85 + ci * step
        zc_y = min(z1 - log_r * 0.6, zc_x + step * 0.5)
        col = log_hex if ci % 2 == 0 else alt_hex
        if zc_x <= z1 - log_r * 0.35:
            for py in (y0, y1):
                pb.add_round_log((x0 - overhang, py, zc_x), (x1 + overhang, py, zc_x), log_r, "Mat_Prop_Log", col, PAL_CUT_END, sides=7, taper=1.0)
        if zc_y <= z1 - log_r * 0.35:
            for px in (x0, x1):
                pb.add_round_log((px, y0 - overhang, zc_y), (px, y1 + overhang, zc_y), log_r, "Mat_Prop_Log", col, PAL_CUT_END, sides=7, taper=1.0)


def add_tudor_box(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    *,
    wall_hex: str = "#F1E5CD",
    timber_hex: str = PAL_DARK_OAK,
    brace_style: str = "knee",  # "knee" | "x_cross" | "chevron" | "herringbone_brick"
    x_bays: int = 2,
    y_bays: int = 2,
) -> None:
    """Crisp half-timbered upper/main story box with proud oak posts and expressive bracing styles."""
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d, h = x1 - x0, y1 - y0, z1 - z0
    infill_mat = "Mat_Arch_Brick" if brace_style == "herringbone_brick" else "Mat_Arch_Plaster"
    infill_col = PAL_WARM_BRICK[0] if brace_style == "herringbone_brick" else wall_hex
    pb.add_box((cx, cy, z0 + h * 0.5), (w, d, h), infill_mat, infill_col)

    proud = 0.028
    t = 0.080
    for zp in (z0 + t * 0.45, z1 - t * 0.45):
        for py in (y0 - proud * 0.4, y1 + proud * 0.4):
            pb.add_box((cx, py, zp), (w + proud * 2.0, t, t), "Mat_Arch_Timber", timber_hex)
        for px in (x0 - proud * 0.4, x1 + proud * 0.4):
            pb.add_box((px, cy, zp), (t, d + proud * 2.0, t), "Mat_Arch_Timber", timber_hex)

    xs = [x0 + w * i / max(1, x_bays) for i in range(max(1, x_bays) + 1)]
    ys = [y0 + d * i / max(1, y_bays) for i in range(max(1, y_bays) + 1)]
    for xp in xs:
        for py in (y0 - proud * 0.4, y1 + proud * 0.4):
            pb.add_box((xp, py, z0 + h * 0.5), (t * 0.92, t * 0.85, h), "Mat_Arch_Timber", timber_hex)
    for yp in ys:
        for px in (x0 - proud * 0.4, x1 + proud * 0.4):
            pb.add_box((px, yp, z0 + h * 0.5), (t * 0.85, t * 0.92, h), "Mat_Arch_Timber", timber_hex)

    if brace_style == "x_cross" and len(xs) >= 2:
        for bi in range(len(xs) - 1):
            if len(xs) >= 4 and bi == 1:
                continue  # leave middle bay clear for door/window
            ax, bx = xs[bi] + 0.04, xs[bi + 1] - 0.04
            for py in (y0 - proud * 0.35, y1 + proud * 0.35):
                pb.add_beam_between((ax, py, z0 + 0.07), (bx, py, z1 - 0.07), 0.052, 0.052, "Mat_Arch_Timber", timber_hex)
                pb.add_beam_between((ax, py, z1 - 0.07), (bx, py, z0 + 0.07), 0.052, 0.052, "Mat_Arch_Timber", timber_hex)
    elif brace_style == "chevron" and len(xs) >= 2:
        for bi in range(len(xs) - 1):
            mx = 0.5 * (xs[bi] + xs[bi + 1])
            for py in (y0 - proud * 0.35, y1 + proud * 0.35):
                pb.add_beam_between((xs[bi] + 0.04, py, z0 + 0.08), (mx, py, z1 - 0.08), 0.052, 0.052, "Mat_Arch_Timber", timber_hex)
                pb.add_beam_between((xs[bi + 1] - 0.04, py, z0 + 0.08), (mx, py, z1 - 0.08), 0.052, 0.052, "Mat_Arch_Timber", timber_hex)
    elif h >= 0.55:
        br = min(0.36, h * 0.52)
        for py in (y0 - proud * 0.35, y1 + proud * 0.35):
            pb.add_beam_between((x0 + 0.04, py, z1 - 0.06 - br), (x0 + 0.04 + br, py, z1 - 0.06), 0.054, 0.054, "Mat_Arch_Timber", timber_hex)
            pb.add_beam_between((x1 - 0.04, py, z1 - 0.06 - br), (x1 - 0.04 - br, py, z1 - 0.06), 0.054, 0.054, "Mat_Arch_Timber", timber_hex)


# ---------------------------------------------------------------------------
# 2. Expressive Storybook Roofs: Sway-Back, Plump Thatch, Flared Turrets,
#    Gambrel, Mansard, Jerkinhead, Crow-Step & Ribbed Cupola Domes
# ---------------------------------------------------------------------------


def add_swayback_gable_roof(
    pb: PartBuilder,
    ridge_axis: str,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_ridge: float,
    *,
    palette: Sequence[str] = PAL_CEDAR_SHINGLE,
    gable_wall_hex: str = "#F1E5CD",
    timber_hex: str = PAL_DARK_OAK,
    overhang: float = 0.18,
    sway: float = 0.065,
    bell_flare: float = 0.075,
    eave_drop_neg: float = 0.0,
    eave_ext_neg: float = 0.0,
    eave_drop_pos: float = 0.0,
    eave_ext_pos: float = 0.0,
    barrel_tiles: bool = False,
    ridge_crest_hex: str | None = None,
) -> None:
    """
    Handcrafted storybook gable roof with gentle mid-ridge sway-back sag, bell-cast flared eaves,
    optional asymmetric catslide sweep (`eave_drop_neg`/`eave_ext_neg`), gable infill walls,
    carved bargeboards, rafter tails, and staggered 3D tile/shingle courses!
    """
    along_x = ridge_axis.upper() == "X"
    pb.add_gable_prism(ridge_axis, x0, x1, y0, y1, z_eave, z_ridge - sway - 0.02, "Mat_Arch_Plaster", gable_wall_hex)

    u0 = (x0 if along_x else y0) - overhang
    u1 = (x1 if along_x else y1) + overhang
    v_mid = 0.5 * ((y0 + y1) if along_x else (x0 + x1))
    v_neg_wall = y0 if along_x else x0
    v_pos_wall = y1 if along_x else x1

    n_u = max(5, int(round((u1 - u0) / 0.36)))
    n_s = 5  # 5 chord segments down each slope for smooth bell-cast flare!

    def _pt(u: float, side_sgn: float, s_frac: float, z_off: float = 0.0) -> tuple[float, float, float]:
        # u_norm in [-1, 1] along ridge -> parabolic sway dip in center, lifted gable peaks!
        u_norm = ((u - u0) / max(1e-4, u1 - u0)) * 2.0 - 1.0
        rz = z_ridge - sway * (1.0 - u_norm * u_norm)
        drop = eave_drop_neg if side_sgn < 0 else eave_drop_pos
        ext = eave_ext_neg if side_sgn < 0 else eave_ext_pos
        ez = z_eave - 0.03 - drop
        v_eave = (v_neg_wall - overhang - ext) if side_sgn < 0 else (v_pos_wall + overhang + ext)
        v_cur = v_mid + (v_eave - v_mid) * s_frac
        # Bell-cast upward curve near s_frac -> 1.0
        bell = bell_flare * (s_frac ** 2.4)
        z_cur = rz + (ez - rz) * s_frac + bell * (1.0 - 0.35 * s_frac) + z_off
        return (u, v_cur, z_cur) if along_x else (v_cur, u, z_cur)

    thick = 0.065
    for side_sgn in (-1.0, 1.0):
        for iu in range(n_u):
            ua = u0 + (u1 - u0) * (iu / n_u)
            ub = u0 + (u1 - u0) * ((iu + 1) / n_u)
            for iseg in range(n_s):
                sa = iseg / n_s
                sb = (iseg + 1) / n_s
                # Slight shingle step overlap so every course catches directional sunlight!
                step_lift = 0.014
                t00 = _pt(ua, side_sgn, sa, thick)
                t10 = _pt(ub, side_sgn, sa, thick)
                t11 = _pt(ub, side_sgn, sb, thick + step_lift)
                t01 = _pt(ua, side_sgn, sb, thick + step_lift)
                b00 = _pt(ua, side_sgn, sa, 0.0)
                b10 = _pt(ub, side_sgn, sa, 0.0)
                b11 = _pt(ub, side_sgn, sb, 0.0)
                b01 = _pt(ua, side_sgn, sb, 0.0)
                col = palette[(iu * 3 + iseg * 2 + (0 if side_sgn < 0 else 1)) % len(palette)]
                pb.add_solid(
                    [b00, b10, b11, b01, t00, t10, t11, t01],
                    [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
                    "Mat_Arch_Roof",
                    col,
                    jitter=0.012,
                )
                if barrel_tiles and iseg % 2 == 1:
                    pm = _pt(0.5 * (ua + ub), side_sgn, sa, thick + 0.018)
                    pn = _pt(0.5 * (ua + ub), side_sgn, sb, thick + 0.024)
                    pb.add_beam_between(pm, pn, 0.065, 0.048, "Mat_Arch_Roof", palette[(iu + 1) % len(palette)])

        # Bargeboard rafters at both gable ends
        for u_end in (u0 + 0.03, u1 - 0.03):
            pb.add_beam_between(_pt(u_end, side_sgn, 0.0, 0.03), _pt(u_end, side_sgn, 1.0, 0.03), 0.072, 0.085, "Mat_Arch_Timber", timber_hex)

    # Swayed ridgebeam cap + optional ornamental cresting
    for iu in range(n_u):
        ua = u0 + (u1 - u0) * (iu / n_u)
        ub = u0 + (u1 - u0) * ((iu + 1) / n_u)
        ra = _pt(ua, -1.0, 0.0, thick + 0.02)
        rb = _pt(ub, -1.0, 0.0, thick + 0.02)
        pb.add_beam_between(ra, rb, 0.11, 0.08, "Mat_Arch_Roof" if ridge_crest_hex else "Mat_Arch_Timber", ridge_crest_hex or timber_hex)


def add_plump_thatch_roof(
    pb: PartBuilder,
    ridge_axis: str,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_ridge: float,
    *,
    palette: Sequence[str] = PAL_THATCH_GOLD,
    gable_hex: str = "#E6D3AC",
    overhang: float = 0.24,
    catslide_neg_drop: float = 0.0,
    catslide_neg_ext: float = 0.0,
    cross_spars: bool = True,
) -> None:
    """Thick, pillowy rolled golden-straw thatch roof with plump rounded eaves & bundled X-ridge spars."""
    add_swayback_gable_roof(
        pb,
        ridge_axis,
        x0,
        x1,
        y0,
        y1,
        z_eave,
        z_ridge,
        palette=palette,
        gable_wall_hex=gable_hex,
        timber_hex=PAL_BARK_LOG,
        overhang=overhang,
        sway=0.075,
        bell_flare=0.04,
        eave_drop_neg=catslide_neg_drop,
        eave_ext_neg=catslide_neg_ext,
        ridge_crest_hex=palette[0],
    )
    along_x = ridge_axis.upper() == "X"
    u0 = (x0 if along_x else y0) - overhang
    u1 = (x1 if along_x else y1) + overhang
    v_neg = (y0 if along_x else x0) - overhang - catslide_neg_ext
    v_pos = (y1 if along_x else x1) + overhang
    v_mid = 0.5 * ((y0 + y1) if along_x else (x0 + x1))

    # Plump rolled thatch bolster logs along both eaves for cushioned storybook softness!
    p_neg_a = (u0, v_neg + 0.03, z_eave - catslide_neg_drop) if along_x else (v_neg + 0.03, u0, z_eave - catslide_neg_drop)
    p_neg_b = (u1, v_neg + 0.03, z_eave - catslide_neg_drop) if along_x else (v_neg + 0.03, u1, z_eave - catslide_neg_drop)
    p_pos_a = (u0, v_pos - 0.03, z_eave) if along_x else (v_pos - 0.03, u0, z_eave)
    p_pos_b = (u1, v_pos - 0.03, z_eave) if along_x else (v_pos - 0.03, u1, z_eave)
    pb.add_round_log(p_neg_a, p_neg_b, 0.088, "Mat_Arch_Roof", palette[1], palette[0], sides=7, taper=1.0)
    pb.add_round_log(p_pos_a, p_pos_b, 0.088, "Mat_Arch_Roof", palette[1], palette[0], sides=7, taper=1.0)

    if cross_spars:
        n_sp = max(3, int((u1 - u0) / 0.55))
        for i in range(n_sp):
            u = u0 + 0.24 + (u1 - u0 - 0.48) * (i / max(1, n_sp - 1))
            u_norm = ((u - u0) / max(1e-4, u1 - u0)) * 2.0 - 1.0
            rz = z_ridge - 0.075 * (1.0 - u_norm * u_norm) + 0.07
            a1 = (u - 0.04, v_mid - 0.22, rz - 0.16) if along_x else (v_mid - 0.22, u - 0.04, rz - 0.16)
            a2 = (u - 0.04, v_mid + 0.10, rz + 0.06) if along_x else (v_mid + 0.10, u - 0.04, rz + 0.06)
            b1 = (u + 0.04, v_mid + 0.22, rz - 0.16) if along_x else (v_mid + 0.22, u + 0.04, rz - 0.16)
            b2 = (u + 0.04, v_mid - 0.10, rz + 0.06) if along_x else (v_mid - 0.10, u + 0.04, rz + 0.06)
            pb.add_beam_between(a1, a2, 0.036, 0.036, "Mat_Arch_Timber", PAL_HONEY_CEDAR)
            pb.add_beam_between(b1, b2, 0.036, 0.036, "Mat_Arch_Timber", PAL_HONEY_CEDAR)


def add_flared_conical_roof(
    pb: PartBuilder,
    center_xy: tuple[float, float],
    r_eave: float,
    z_eave: float,
    z_apex: float,
    *,
    sides: int = 10,
    palette: Sequence[str] = PAL_MOSSY_SHAKE,
    flare_power: float = 1.65,
    finial_hex: str | None = HEX_GOLD,
    phase_deg: float = 18.0,
) -> None:
    """Curved bell-cast witch-hat / turret / rotunda conical roof built from 5 flared frustum tiers."""
    cx, cy = center_xy
    h = max(0.18, z_apex - z_eave)
    tiers = 5
    ph = math.radians(phase_deg)
    for ti in range(tiers):
        t0 = ti / tiers
        t1 = (ti + 1) / tiers
        rb = r_eave * ((1.0 - t0) ** flare_power) + 0.02 * (1.0 - t0)
        rt = max(0.025, r_eave * ((1.0 - t1) ** flare_power))
        za = z_eave + h * t0
        zb = z_eave + h * t1
        # Slight skirt overhang lip per tier for layered shingle silhouette
        pb.add_frustum(
            (cx, cy, 0.5 * (za + zb)),
            rb * 1.03,
            rt,
            (zb - za) * 1.04,
            sides,
            "Mat_Arch_Roof",
            palette[ti % len(palette)],
            phase_rad=ph + (0.0 if ti % 2 == 0 else math.pi / sides),
            jitter=0.012,
        )
    if finial_hex:
        pb.add_frustum((cx, cy, z_apex + 0.05), 0.045, 0.012, 0.14, 6, "Mat_Prop_Gold", finial_hex)
        pb.add_smooth_ellipsoid((cx, cy, z_apex + 0.01), (0.055, 0.055, 0.055), "Mat_Prop_Gold", finial_hex, u_segs=6, v_segs=4, wobble=0.0)


def add_ribbed_cupola_dome(
    pb: PartBuilder,
    center_xy: tuple[float, float],
    radius: float,
    z_base: float,
    height: float,
    *,
    sides: int = 8,
    dome_palette: Sequence[str] = PAL_TERRACOTTA,
    rib_hex: str = PAL_LIMESTONE[0],
    lantern_crown: bool = True,
) -> float:
    """Octagonal Renaissance-storybook ribbed cupola dome + optional topped lantern cupola; returns top Z."""
    cx, cy = center_xy
    ph = math.pi / sides
    tiers = 4
    for ti in range(tiers):
        a0 = (math.pi * 0.5) * (ti / tiers)
        a1 = (math.pi * 0.5) * ((ti + 1) / tiers)
        rb = radius * math.cos(a0)
        rt = max(0.14 if lantern_crown else 0.03, radius * math.cos(a1))
        za = z_base + height * math.sin(a0)
        zb = z_base + height * math.sin(a1)
        pb.add_frustum((cx, cy, 0.5 * (za + zb)), rb, rt, zb - za, sides, "Mat_Arch_Roof", dome_palette[ti % len(dome_palette)], phase_rad=ph)
        for si in range(sides):
            ang = ph + 2.0 * math.pi * si / sides
            p0 = (cx + math.cos(ang) * (rb + 0.02), cy + math.sin(ang) * (rb + 0.02), za)
            p1 = (cx + math.cos(ang) * (rt + 0.02), cy + math.sin(ang) * (rt + 0.02), zb)
            pb.add_beam_between(p0, p1, 0.052, 0.052, "Mat_Arch_Stone", rib_hex)

    top_z = z_base + height
    if lantern_crown:
        pb.add_frustum((cx, cy, top_z + 0.14), 0.22, 0.21, 0.28, sides, "Mat_Arch_Stone", rib_hex, phase_rad=ph)
        add_flared_conical_roof(pb, (cx, cy), 0.28, top_z + 0.28, top_z + 0.62, sides=sides, palette=PAL_COPPER_VERDIGRIS, finial_hex=HEX_GOLD)
        return top_z + 0.74
    return top_z


def add_gambrel_roof(
    pb: PartBuilder,
    ridge_axis: str,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_knuckle: float,
    z_ridge: float,
    *,
    palette: Sequence[str] = PAL_CEDAR_SHINGLE,
    gable_hex: str = "#F1E5CD",
    timber_hex: str = PAL_DARK_OAK,
    overhang: float = 0.16,
) -> None:
    """Double-pitch Dutch barn / loft cottage gambrel roof (steep lower mansard cheek + cozy upper ridge)."""
    along_x = ridge_axis.upper() == "X"
    u0_w, u1_w = (x0, x1) if along_x else (y0, y1)
    v0_w, v1_w = (y0, y1) if along_x else (x0, x1)
    vm = 0.5 * (v0_w + v1_w)
    half_v = 0.5 * (v1_w - v0_w)
    kn_off = half_v * 0.62

    # Gable infill pentagons
    for u_face, flip in ((u0_w, False), (u1_w, True)):
        ring = [
            (v0_w, z_eave),
            (vm - kn_off, z_knuckle),
            (vm, z_ridge - 0.02),
            (vm + kn_off, z_knuckle),
            (v1_w, z_eave),
        ]
        pts3 = [(u_face, v, z) if along_x else (v, u_face, z) for (v, z) in ring]
        # Extrude thin gable wall slab inward
        du = 0.08 if not flip else -0.08
        pts3_in = [(p[0] + (du if along_x else 0.0), p[1] + (0.0 if along_x else du), p[2]) for p in pts3]
        pb.add_solid(
            pts3 + pts3_in,
            [(0, 4, 3, 2, 1), (5, 6, 7, 8, 9), (0, 1, 6, 5), (1, 2, 7, 6), (2, 3, 8, 7), (3, 4, 9, 8), (4, 0, 5, 9)],
            "Mat_Arch_Plaster",
            gable_hex,
        )

    u0, u1 = u0_w - overhang, u1_w + overhang
    segments = [
        (v0_w - overhang, z_eave - 0.04, vm - kn_off - 0.04, z_knuckle + 0.02),
        (vm - kn_off - 0.02, z_knuckle, vm, z_ridge + 0.04),
        (v1_w + overhang, z_eave - 0.04, vm + kn_off + 0.04, z_knuckle + 0.02),
        (vm + kn_off + 0.02, z_knuckle, vm, z_ridge + 0.04),
    ]
    n_u = max(4, int(round((u1 - u0) / 0.38)))
    for si, (va, za, vb, zb) in enumerate(segments):
        for iu in range(n_u):
            ua = u0 + (u1 - u0) * (iu / n_u)
            ub = u0 + (u1 - u0) * ((iu + 1) / n_u)
            p0 = (ua, va, za) if along_x else (va, ua, za)
            p1 = (ub, va, za) if along_x else (va, ub, za)
            p2 = (ub, vb, zb) if along_x else (vb, ub, zb)
            p3 = (ua, vb, zb) if along_x else (vb, ua, zb)
            up = (0.0, 0.0, 0.06)
            pb.add_solid(
                [p0, p1, p2, p3,
                 (p0[0], p0[1], p0[2] + up[2]), (p1[0], p1[1], p1[2] + up[2]),
                 (p2[0], p2[1], p2[2] + up[2]), (p3[0], p3[1], p3[2] + up[2])],
                [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
                "Mat_Arch_Roof",
                palette[(iu + si * 2) % len(palette)],
                jitter=0.012,
            )
        for u_end in (u0 + 0.03, u1 - 0.03):
            pa = (u_end, va, za + 0.03) if along_x else (va, u_end, za + 0.03)
            pb_pt = (u_end, vb, zb + 0.03) if along_x else (vb, u_end, zb + 0.03)
            pb.add_beam_between(pa, pb_pt, 0.068, 0.076, "Mat_Arch_Timber", timber_hex)

    ra = (u0, vm, z_ridge + 0.07) if along_x else (vm, u0, z_ridge + 0.07)
    rb = (u1, vm, z_ridge + 0.07) if along_x else (vm, u1, z_ridge + 0.07)
    pb.add_beam_between(ra, rb, 0.10, 0.08, "Mat_Arch_Timber", timber_hex)


def add_mansard_roof(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_eave: float,
    z_deck: float,
    z_crest: float,
    *,
    palette: Sequence[str] = PAL_BLUE_SLATE,
    trim_hex: str = PAL_LIMESTONE[0],
    crest_hex: str = HEX_GOLD,
    overhang: float = 0.14,
) -> None:
    """French-storybook 4-sided dual-pitch mansard roof with molded stone cornice & gilded crest rail."""
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    hx0, hy0 = 0.5 * (x1 - x0) + overhang, 0.5 * (y1 - y0) + overhang
    hx1, hy1 = hx0 * 0.68, hy0 * 0.68
    hx2, hy2 = hx1 * 0.34, hy1 * 0.34
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]

    # Molded cornice collar
    pb.add_box((cx, cy, z_eave), (hx0 * 2.02, hy0 * 2.02, 0.07), "Mat_Arch_Stone", trim_hex)
    # Steep lower mansard skirt (layered in 3 bands for crisp slate courses!)
    for bi in range(3):
        t0, t1 = bi / 3.0, (bi + 1) / 3.0
        ax, ay = hx0 + (hx1 - hx0) * t0, hy0 + (hy1 - hy0) * t0
        bx, by = hx0 + (hx1 - hx0) * t1, hy0 + (hy1 - hy0) * t1
        za, zb = z_eave + (z_deck - z_eave) * t0, z_eave + (z_deck - z_eave) * t1
        pb.add_solid(
            [(cx - ax, cy - ay, za), (cx + ax, cy - ay, za), (cx + ax, cy + ay, za), (cx - ax, cy + ay, za),
             (cx - bx, cy - by, zb), (cx + bx, cy - by, zb), (cx + bx, cy + by, zb), (cx - bx, cy + by, zb)],
            faces,
            "Mat_Arch_Roof",
            palette[bi % len(palette)],
            jitter=0.010,
        )
    # Molded knuckle curb + shallow upper hip cap
    pb.add_box((cx, cy, z_deck + 0.02), (hx1 * 2.04, hy1 * 2.04, 0.055), "Mat_Arch_Stone", trim_hex)
    pb.add_solid(
        [(cx - hx1, cy - hy1, z_deck + 0.04), (cx + hx1, cy - hy1, z_deck + 0.04),
         (cx + hx1, cy + hy1, z_deck + 0.04), (cx - hx1, cy + hy1, z_deck + 0.04),
         (cx - hx2, cy - hy2, z_crest), (cx + hx2, cy - hy2, z_crest),
         (cx + hx2, cy + hy2, z_crest), (cx - hx2, cy + hy2, z_crest)],
        faces,
        "Mat_Arch_Roof",
        palette[-1],
    )
    pb.add_box((cx, cy, z_crest + 0.03), (hx2 * 2.06, hy2 * 2.06, 0.06), "Mat_Prop_Gold", crest_hex)


def add_crowstep_gable(
    pb: PartBuilder,
    facing: str,  # "-Y" | "+Y" | "-X" | "+X"
    center_xy: tuple[float, float],
    span: float,
    z_eave: float,
    z_top: float,
    *,
    steps: int = 5,
    wall_hex: str = PAL_WARM_BRICK[0],
    cap_hex: str = PAL_LIMESTONE[0],
    thickness: float = 0.16,
    mat_name: str = "Mat_Arch_Brick",
) -> None:
    """Iconic stepped Dutch / Flemish crow-stepped front parapet gable with dressed limestone capstones."""
    along_x = facing in ("-Y", "+Y")
    cx, cy = center_xy
    for si in range(steps):
        frac = 1.0 - (si / steps)
        cur_w = max(0.28, span * frac)
        za = z_eave + (z_top - z_eave) * (si / steps)
        zb = z_eave + (z_top - z_eave) * ((si + 1) / steps)
        sz = (cur_w, thickness, zb - za) if along_x else (thickness, cur_w, zb - za)
        cap_sz = (cur_w + 0.07, thickness + 0.05, 0.048) if along_x else (thickness + 0.05, cur_w + 0.07, 0.048)
        pb.add_box((cx, cy, 0.5 * (za + zb)), sz, mat_name, wall_hex)
        pb.add_box((cx, cy, zb + 0.018), cap_sz, "Mat_Arch_Stone", cap_hex)


# ---------------------------------------------------------------------------
# 3. Open Stone Arcades, Hobbit/Arched Doors, Oriel Bays, Stairs & Trade Signs
# ---------------------------------------------------------------------------


def add_open_stone_arcade(
    pb: PartBuilder,
    axis: str,  # "X" or "Y"
    start_u: float,
    end_u: float,
    fixed_v: float,
    z0: float,
    z_top: float,
    *,
    bays: int = 3,
    depth: float = 0.24,
    stone_palette: Sequence[str] = PAL_LIMESTONE,
) -> None:
    """
    True open-air multi-bay vaulted stone arcade (columns + bases/capitals + segmented semicircular
    voussoir arches + spandrel cornice) so players see right into loggias and courtyards!
    """
    along_x = axis.upper() == "X"
    total = end_u - start_u
    bay_w = total / max(1, bays)
    col_h = (z_top - z0) * 0.58
    arch_r = bay_w * 0.44

    for i in range(bays + 1):
        u = start_u + i * bay_w
        pos_base = (u, fixed_v, z0 + 0.06) if along_x else (fixed_v, u, z0 + 0.06)
        pos_col = (u, fixed_v, z0 + 0.12 + col_h * 0.5) if along_x else (fixed_v, u, z0 + 0.12 + col_h * 0.5)
        pos_cap = (u, fixed_v, z0 + 0.12 + col_h + 0.05) if along_x else (fixed_v, u, z0 + 0.12 + col_h + 0.05)
        pb.add_box(pos_base, (0.22, depth + 0.04, 0.12) if along_x else (depth + 0.04, 0.22, 0.12), "Mat_Arch_Stone", stone_palette[1])
        pb.add_frustum(pos_col, 0.088, 0.078, col_h, 8, "Mat_Arch_Stone", stone_palette[0])
        pb.add_box(pos_cap, (0.21, depth + 0.03, 0.10) if along_x else (depth + 0.03, 0.21, 0.10), "Mat_Arch_Stone", stone_palette[2])

    arch_cz = z0 + 0.14 + col_h
    for bi in range(bays):
        uc = start_u + (bi + 0.5) * bay_w
        n_v = 7
        for vi in range(n_v):
            ang = math.pi * (vi + 0.5) / n_v
            du = math.cos(ang) * arch_r
            dz = math.sin(ang) * arch_r * 0.78
            is_key = vi == n_v // 2
            pos = (uc + du, fixed_v, arch_cz + dz) if along_x else (fixed_v, uc + du, arch_cz + dz)
            rot = (0.0, math.degrees(ang - math.pi * 0.5), 0.0) if along_x else (math.degrees(math.pi * 0.5 - ang), 0.0, 0.0)
            vw = 0.15 if is_key else 0.13
            vh = 0.20 if is_key else 0.15
            sz = (vw, depth + (0.04 if is_key else 0.0), vh) if along_x else (depth + (0.04 if is_key else 0.0), vw, vh)
            pb.add_box(pos, sz, "Mat_Arch_Stone", stone_palette[0] if is_key else stone_palette[(bi + vi) % len(stone_palette)], rot_deg=rot)

    cornice_pos = (0.5 * (start_u + end_u), fixed_v, z_top - 0.05) if along_x else (fixed_v, 0.5 * (start_u + end_u), z_top - 0.05)
    cornice_sz = (total + 0.24, depth + 0.06, 0.10) if along_x else (depth + 0.06, total + 0.24, 0.10)
    pb.add_box(cornice_pos, cornice_sz, "Mat_Arch_Stone", stone_palette[0])


def add_round_hobbit_door(
    pb: PartBuilder,
    center: tuple[float, float, float],
    *,
    radius: float = 0.40,
    facing: str = "-Y",
    door_hex: str = PAL_HONEY_CEDAR,
    stone_ring: bool = True,
) -> None:
    """Charming circular woodland storybook door with stone/timber arch ring, iron hinges & central brass knob!"""
    cx, cy, cz = center
    rot = (90.0, 0.0, 0.0) if facing in ("-Y", "+Y") else (0.0, 90.0, 0.0)
    ny = -1.0 if facing == "-Y" else (1.0 if facing == "+Y" else 0.0)
    nx = -1.0 if facing == "-X" else (1.0 if facing == "+X" else 0.0)

    pb.add_frustum((cx + nx * 0.02, cy + ny * 0.02, cz), radius, radius, 0.08, 12, "Mat_Arch_Timber", door_hex, rot_deg=rot)
    if stone_ring:
        n_stones = 9
        for i in range(n_stones):
            ang = -0.15 * math.pi + 1.30 * math.pi * (i / (n_stones - 1))
            du = math.cos(ang) * (radius + 0.055)
            dz = math.sin(ang) * (radius + 0.055)
            pos = (cx + (du if ny != 0 else nx * 0.04), cy + (ny * 0.04 if ny != 0 else du), cz + dz)
            pb.add_smooth_ellipsoid(pos, (0.085, 0.085, 0.075), "Mat_Arch_Stone", PAL_RIVERSTONE[i % len(PAL_RIVERSTONE)], u_segs=6, v_segs=4, wobble=0.08)
    pb.add_smooth_ellipsoid((cx + nx * 0.07, cy + ny * 0.07, cz), (0.036, 0.036, 0.036), "Mat_Prop_Gold", HEX_GOLD, u_segs=6, v_segs=4, wobble=0.0)


def add_oriel_corner_bay(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    socket_name: str,
    corner_xy: tuple[float, float],
    z_corbel_bot: float,
    z_sill: float,
    z_eave: float,
    z_spire: float,
    *,
    radius: float = 0.36,
    roof_palette: Sequence[str] = PAL_TERRACOTTA,
    wall_hex: str = "#F1E5CD",
    timber_hex: str = PAL_DARK_OAK,
) -> None:
    """Cantilevered octagonal corbeled corner oriel turret window w/ glowing glass & miniature witch-hat spire!"""
    cx, cy = corner_xy
    # Stepped inverted conical stone/timber corbel bracket
    pb.add_frustum((cx, cy, 0.5 * (z_corbel_bot + z_sill)), 0.09, radius * 0.96, z_sill - z_corbel_bot, 8, "Mat_Arch_Stone", PAL_LIMESTONE[0])
    add_polygon_room(pb, (cx, cy), radius, radius, z_sill, z_eave, sides=8, wall_palette=(wall_hex,), timber_frame=True, timber_hex=timber_hex)
    em.add_tapered_prism((cx, cy, 0.5 * (z_sill + z_eave)), radius * 1.01, radius * 1.01, (z_eave - z_sill) * 0.56, 8, "Emissive_Window")
    sockets[socket_name] = (round(cx + 0.14, 4), round(cy - 0.14, 4), round(0.5 * (z_sill + z_eave), 4))
    add_flared_conical_roof(pb, (cx, cy), radius + 0.10, z_eave, z_spire, sides=8, palette=roof_palette, finial_hex=HEX_GOLD)


def add_stained_rose_window(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    socket_name: str | None,
    center: tuple[float, float, float],
    *,
    radius: float = 0.24,
    facing: str = "-Y",
    frame_hex: str = PAL_LIMESTONE[0],
) -> None:
    """Circular wheel/ox-eye storybook gable window with carved stone surround & 4 radial timber spokes."""
    cx, cy, cz = center
    along_x = facing in ("-Y", "+Y")
    out = -1.0 if facing in ("-Y", "-X") else 1.0
    rot = (90.0, 0.0, 0.0) if along_x else (0.0, 90.0, 0.0)
    pos_frame = (cx, cy + out * 0.02, cz) if along_x else (cx + out * 0.02, cy, cz)
    pos_glass = (cx, cy + out * 0.032, cz) if along_x else (cx + out * 0.032, cy, cz)

    pb.add_frustum(pos_frame, radius + 0.05, radius + 0.045, 0.06, 12, "Mat_Arch_Stone", frame_hex, rot_deg=rot)
    em.add_tapered_prism(pos_glass, radius * 0.88, radius * 0.88, 0.03, 12, "Emissive_Window", rot_deg=rot)
    for ang_deg in (0.0, 45.0, 90.0, 135.0):
        ang = math.radians(ang_deg)
        du, dz = math.cos(ang) * radius * 0.88, math.sin(ang) * radius * 0.88
        p0 = (cx - du, cy + out * 0.046, cz - dz) if along_x else (cx + out * 0.046, cy - du, cz - dz)
        p1 = (cx + du, cy + out * 0.046, cz + dz) if along_x else (cx + out * 0.046, cy + du, cz + dz)
        pb.add_beam_between(p0, p1, 0.022, 0.022, "Mat_Arch_Timber", PAL_DARK_OAK)
    if socket_name:
        sockets[socket_name] = (
            round(cx + (0.0 if along_x else out * 0.16), 4),
            round(cy + (out * 0.16 if along_x else 0.0), 4),
            round(cz, 4),
        )


def add_wooden_exterior_stair(
    pb: PartBuilder,
    start_xyz: tuple[float, float, float],
    end_xyz: tuple[float, float, float],
    *,
    width: float = 0.42,
    steps: int = 6,
    timber_hex: str = PAL_WARM_OAK,
    tread_hex: str = PAL_HONEY_CEDAR,
    handrail_side: float = 1.0,  # -1.0, +1.0, or 0.0 for both
) -> None:
    """Handcrafted exterior wooden staircase with twin stringers, plank treads, newel posts & handrail."""
    p0 = Vector(start_xyz)
    p1 = Vector(end_xyz)
    horiz = Vector((p1.x - p0.x, p1.y - p0.y, 0.0))
    if horiz.length < 1e-4:
        return
    fwd = horiz.normalized()
    side = Vector((-fwd.y, fwd.x, 0.0))
    hw = width * 0.5

    for sgn in (-1.0, 1.0):
        off = side * (sgn * (hw - 0.03))
        pb.add_beam_between(p0 + off, p1 + off, 0.055, 0.08, "Mat_Arch_Timber", timber_hex)

    for i in range(steps):
        t = (i + 0.5) / steps
        mid = p0.lerp(p1, t)
        yaw = math.degrees(math.atan2(fwd.y, fwd.x))
        pb.add_box((mid.x, mid.y, mid.z + 0.02), (horiz.length / steps * 0.95, width, 0.036), "Mat_Arch_Timber", tread_hex, rot_deg=(0.0, 0.0, yaw))

    sides_to_rail = (-1.0, 1.0) if handrail_side == 0.0 else (handrail_side,)
    for sgn in sides_to_rail:
        off = side * (sgn * (hw - 0.025))
        bot_post = p0 + off
        top_post = p1 + off
        pb.add_box((bot_post.x, bot_post.y, bot_post.z + 0.22), (0.055, 0.055, 0.44), "Mat_Arch_Timber", PAL_DARK_OAK)
        pb.add_box((top_post.x, top_post.y, top_post.z + 0.22), (0.055, 0.055, 0.44), "Mat_Arch_Timber", PAL_DARK_OAK)
        pb.add_beam_between(bot_post + Vector((0, 0, 0.40)), top_post + Vector((0, 0, 0.40)), 0.044, 0.044, "Mat_Arch_Timber", PAL_DARK_OAK)


def add_rose_trellis_arch(
    pb: PartBuilder,
    center_xy: tuple[float, float],
    *,
    span: float = 0.74,
    z_top: float = 1.24,
    along_x: bool = True,
    timber_hex: str = PAL_WARM_OAK,
    blooms: Sequence[str] = PAL_FLOWERS_WARM,
) -> None:
    """Storybook garden trellis archway draped with lush climbing vine clusters & colorful blossoms."""
    cx, cy = center_xy
    hs = span * 0.5
    for sgn in (-1.0, 1.0):
        px = cx + (sgn * hs if along_x else 0.0)
        py = cy + (0.0 if along_x else sgn * hs)
        pb.add_box((px, py, z_top * 0.42), (0.068, 0.068, z_top * 0.84), "Mat_Arch_Timber", timber_hex)

    n_seg = 6
    arch_base_z = z_top * 0.80
    arch_rise = z_top * 0.22
    pts = []
    for i in range(n_seg + 1):
        ang = math.pi * (1.0 - i / n_seg)
        u = math.cos(ang) * hs
        z = arch_base_z + math.sin(ang) * arch_rise
        pts.append((cx + (u if along_x else 0.0), cy + (0.0 if along_x else u), z))
    for i in range(n_seg):
        pb.add_beam_between(pts[i], pts[i + 1], 0.062, 0.062, "Mat_Arch_Timber", timber_hex)
        mx = 0.5 * (pts[i][0] + pts[i + 1][0])
        my = 0.5 * (pts[i][1] + pts[i + 1][1])
        mz = 0.5 * (pts[i][2] + pts[i + 1][2])
        pb.add_smooth_ellipsoid((mx, my, mz + 0.04), (0.11, 0.11, 0.08), "Mat_Foliage_Bush", PAL_FOLIAGE[i % len(PAL_FOLIAGE)], u_segs=6, v_segs=4, wobble=0.10)
        pb.add_smooth_ellipsoid((mx, my - 0.04, mz + 0.07), (0.045, 0.045, 0.042), "Mat_Prop_Flower", blooms[i % len(blooms)], u_segs=5, v_segs=3, wobble=0.0)


def add_pretzel_guild_sign(
    pb: PartBuilder,
    anchor_xyz: tuple[float, float, float],
    *,
    jut_dir: str = "-Y",
    scale: float = 1.0,
    gilded: bool = True,
) -> None:
    """3D sculpted golden pretzel trade emblem suspended from a wrought-iron scrollwork bracket!"""
    ax, ay, az = anchor_xyz
    dx = -1.0 if jut_dir == "-X" else (1.0 if jut_dir == "+X" else 0.0)
    dy = -1.0 if jut_dir == "-Y" else (1.0 if jut_dir == "+Y" else 0.0)
    reach = 0.42 * scale
    tip = (ax + dx * reach, ay + dy * reach, az)
    pb.add_beam_between((ax, ay, az), tip, 0.036, 0.036, "Mat_Prop_Iron", HEX_IRON)
    pb.add_beam_between((ax, ay, az - 0.22 * scale), (ax + dx * reach * 0.65, ay + dy * reach * 0.65, az), 0.028, 0.028, "Mat_Prop_Iron", HEX_IRON)

    # 3D Pretzel double-loop knot hanging below `tip`
    px, py, pz = ax + dx * reach * 0.76, ay + dy * reach * 0.76, az - 0.18 * scale
    col = HEX_GOLD if gilded else "#D4883A"
    mat = "Mat_Prop_Gold" if gilded else "Mat_Prop_Crate"
    along_y = dx == 0.0  # jutting along -Y -> pretzel faces +-X or +-Y; make pretzel face -Y / +X cleanly!
    n_pts = 15
    pts = []
    rads = []
    for i in range(n_pts):
        t = -1.15 * math.pi + 2.30 * math.pi * (i / (n_pts - 1))
        # Classic cardioid/pretzel knot parametric curve
        u = (0.14 * math.sin(t) + 0.07 * math.sin(2.0 * t)) * scale * 1.15
        z = (0.11 * math.cos(t) - 0.045 * math.cos(2.0 * t)) * scale * 1.15
        if not along_y:
            pts.append((px, py + u, pz + z))
        else:
            pts.append((px + u, py, pz + z))
        rads.append(0.026 * scale)
    pb.add_segmented_limb(pts, rads, 6, mat, col, cap_ends=True, jitter=0.0)


def add_beehive_skep(
    pb: PartBuilder,
    pos_xyz: tuple[float, float, float],
    *,
    scale: float = 1.0,
) -> None:
    """Cozy coiled-straw cottage beehive skep on a low timber stand."""
    x, y, z = pos_xyz
    pb.add_box((x, y, z + 0.04 * scale), (0.32 * scale, 0.32 * scale, 0.08 * scale), "Mat_Arch_Timber", PAL_WARM_OAK)
    for ti in range(4):
        rb = (0.15 - ti * 0.024) * scale
        rt = max(0.03, (0.13 - ti * 0.026) * scale)
        pb.add_frustum((x, y, z + (0.11 + ti * 0.065) * scale), rb, rt, 0.068 * scale, 9, "Mat_Arch_Roof", PAL_THATCH_GOLD[ti % len(PAL_THATCH_GOLD)])


def add_storybook_chimney(
    pb: PartBuilder,
    cx: float,
    cy: float,
    z0: float,
    z_top: float,
    *,
    style: str = "riverstone",  # "riverstone" | "brick_corbel" | "crooked_cob" | "twin_pot_manor"
    base_w: float = 0.44,
    mossy: bool = False,
) -> tuple[float, float, float]:
    """
    Sculpts a distinctive storybook chimney finishing at `z_top` and returns the exact
    `(sx, sy, z_top + 0.03)` position for `add_named_empty("Chimney_Socket", ...)`.
    """
    pot_h = 0.16
    shaft_top = max(z0 + 0.35, z_top - pot_h)
    if style == "crooked_cob":
        # 3-segment gently leaning organic storybook stone/cob flue!
        pts = [
            (cx, cy, z0),
            (cx + 0.03, cy - 0.02, z0 + (shaft_top - z0) * 0.45),
            (cx - 0.04, cy + 0.02, shaft_top),
            (cx - 0.06, cy + 0.03, z_top),
        ]
        rads = [base_w * 0.56, base_w * 0.46, base_w * 0.38, base_w * 0.28]
        pb.add_segmented_limb(pts, rads, 7, "Mat_Arch_Stone", PAL_RIVERSTONE, cap_ends=True)
        if mossy:
            pb.add_smooth_ellipsoid((cx + 0.05, cy - 0.05, z0 + (shaft_top - z0) * 0.55), (0.12, 0.10, 0.06), "Mat_Foliage_Moss", PAL_MOSS[0], u_segs=5, v_segs=3, wobble=0.1)
        return (round(cx - 0.06, 4), round(cy + 0.03, 4), round(z_top + 0.03, 4))

    pal = PAL_RIVERSTONE if style == "riverstone" else PAL_WARM_BRICK
    mat = "Mat_Arch_Stone" if style == "riverstone" else "Mat_Arch_Brick"
    add_battered_masonry_box(
        pb,
        (cx, cy),
        base_w * 0.84,
        base_w * 0.84,
        z0,
        shaft_top,
        batter=0.055,
        palette=pal,
        quoins=(style != "riverstone"),
        rubble_stones=(5 if style == "riverstone" else 0),
        water_table=True,
        mat_name=mat,
    )
    # Corbeled stone/brick neck collar
    pb.add_box((cx, cy, shaft_top + 0.025), (base_w * 0.98, base_w * 0.98, 0.06), "Mat_Arch_Stone", PAL_LIMESTONE[0])
    if mossy:
        pb.add_smooth_ellipsoid((cx - base_w * 0.24, cy - base_w * 0.24, shaft_top + 0.06), (0.13, 0.11, 0.055), "Mat_Foliage_Moss", PAL_MOSS[1], u_segs=5, v_segs=3, wobble=0.1)

    if style == "twin_pot_manor":
        for sx in (-0.11, 0.11):
            pb.add_frustum((cx + sx, cy, shaft_top + 0.04 + (pot_h - 0.04) * 0.5), 0.075, 0.062, pot_h - 0.04, 8, "Mat_Arch_Roof", PAL_TERRACOTTA[0])
            pb.add_frustum((cx + sx, cy, z_top - 0.015), 0.078, 0.078, 0.03, 8, "Mat_Prop_Gold", HEX_BRASS)
    else:
        pb.add_frustum((cx, cy, shaft_top + 0.04 + (pot_h - 0.04) * 0.5), 0.105, 0.088, pot_h - 0.04, 8, "Mat_Arch_Roof", PAL_TERRACOTTA[0])
    return (round(cx, 4), round(cy, 4), round(z_top + 0.03, 4))


def add_hanging_lantern(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    socket_name: str,
    lantern_xyz: tuple[float, float, float],
    *,
    bracket_from: tuple[float, float, float] | None = None,
    brass: bool = True,
    scale: float = 0.85,
) -> None:
    """Warm carriage / gallows lantern (`Emissive_Lantern` + `light_lantern_*` socket)."""
    lx, ly, lz = lantern_xyz
    frame_mat = "Mat_Prop_Gold" if brass else "Mat_Prop_Iron"
    frame_col = HEX_GOLD if brass else HEX_IRON
    if bracket_from is not None:
        pb.add_beam_between(bracket_from, (lx, ly, lz + 0.12 * scale), 0.030, 0.030, frame_mat, frame_col)
    pb.add_frustum((lx, ly, lz - 0.07 * scale), 0.055 * scale, 0.075 * scale, 0.03 * scale, 6, frame_mat, frame_col)
    em.add_tapered_prism((lx, ly, lz), 0.065 * scale, 0.072 * scale, 0.12 * scale, 6, "Emissive_Lantern")
    pb.add_frustum((lx, ly, lz + 0.09 * scale), 0.098 * scale, 0.022 * scale, 0.075 * scale, 6, frame_mat, frame_col)
    sockets[socket_name] = (round(lx, 4), round(ly - 0.06, 4), round(lz, 4))


def add_shuttered_window(
    pb: PartBuilder,
    em: EmissiveBuilder,
    sockets: dict[str, tuple[float, float, float]],
    socket_name: str | None,
    center: tuple[float, float, float],
    width: float = 0.42,
    height: float = 0.40,
    *,
    facing: str = "-Y",
    shutter_hex: str | None = HEX_COBALT,
    flowerbox_blooms: Sequence[str] | None = PAL_FLOWERS_WARM,
    striped_awning: tuple[str, str] | None = None,
    arched: bool = False,
) -> None:
    """Crisp recessed glowing window with timber mullions, painted shutters, flowerbox & optional awning."""
    cx, cy, cz = center
    along_x = facing in ("-Y", "+Y")
    out = -1.0 if facing in ("-Y", "-X") else 1.0

    def _p(du: float, dout: float, dz: float) -> tuple[float, float, float]:
        return (cx + du, cy + out * dout, cz + dz) if along_x else (cx + out * dout, cy + du, cz + dz)

    def _sz(wu: float, dp: float, hz: float) -> tuple[float, float, float]:
        return (wu, dp, hz) if along_x else (dp, wu, hz)

    pb.add_box(_p(0.0, 0.018, 0.0), _sz(width + 0.08, 0.05, height + 0.08), "Mat_Arch_Timber", PAL_DARK_OAK)
    em.add_box(_p(0.0, 0.030, 0.0), _sz(width * 0.86, 0.03, height * 0.84), "Emissive_Window")
    pb.add_box(_p(0.0, 0.044, 0.0), _sz(0.024, 0.02, height * 0.86), "Mat_Arch_Timber", PAL_DARK_OAK)
    pb.add_box(_p(0.0, 0.044, 0.0), _sz(width * 0.86, 0.02, 0.024), "Mat_Arch_Timber", PAL_DARK_OAK)

    if arched:
        pb.add_box(_p(0.0, 0.036, height * 0.5 + 0.045), _sz(width * 0.72, 0.06, 0.07), "Mat_Arch_Stone", PAL_LIMESTONE[0])

    if shutter_hex:
        sw = max(0.11, width * 0.36)
        for sgn in (-1.0, 1.0):
            pb.add_box(_p(sgn * (width * 0.5 + sw * 0.5 + 0.025), 0.028, 0.0), _sz(sw, 0.032, height * 0.94), "Mat_Arch_Timber", shutter_hex)

    if flowerbox_blooms:
        pb.add_box(_p(0.0, 0.07, -height * 0.5 - 0.055), _sz(width + 0.14, 0.12, 0.095), "Mat_Arch_Timber", PAL_WARM_OAK)
        for bi in range(3):
            du = (bi - 1) * (width * 0.32)
            pb.add_smooth_ellipsoid(_p(du, 0.08, -height * 0.5 + 0.01), (0.075, 0.075, 0.05), "Mat_Foliage_Flowerbox", PAL_FOLIAGE[bi % len(PAL_FOLIAGE)], u_segs=5, v_segs=3, wobble=0.06)
            pb.add_smooth_ellipsoid(_p(du, 0.09, -height * 0.5 + 0.045), (0.038, 0.038, 0.034), "Mat_Prop_Flower", flowerbox_blooms[bi % len(flowerbox_blooms)], u_segs=5, v_segs=3, wobble=0.0)

    if striped_awning:
        ca, cb = striped_awning
        n_st = 5
        aw_w = width + 0.24
        sw = aw_w / n_st
        for si in range(n_st):
            du = -aw_w * 0.5 + (si + 0.5) * sw
            p_hi = _p(du, 0.03, height * 0.5 + 0.08)
            p_lo = _p(du, 0.24, height * 0.5 - 0.06)
            pb.add_beam_between(p_hi, p_lo, sw * 1.04 if along_x else 0.035, 0.035 if along_x else sw * 1.04, "Mat_Arch_Awning", ca if si % 2 == 0 else cb)

    if socket_name:
        sockets[socket_name] = _p(0.0, 0.16, 0.0)


def add_striped_market_canopy(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z_front: float,
    z_back: float,
    *,
    stripe_a: str = HEX_CRIMSON,
    stripe_b: str = HEX_CREAM_CLOTH,
    stripes: int = 7,
    posts_front: bool = True,
    timber_hex: str = PAL_WARM_OAK,
) -> None:
    """Cheerful *Trade Nations* sloped striped cloth veranda/stall canopy with scalloped front valance!"""
    w = x1 - x0
    sw = w / max(2, stripes)
    for si in range(stripes):
        xa = x0 + si * sw
        xb = xa + sw
        xc = 0.5 * (xa + xb)
        col = stripe_a if si % 2 == 0 else stripe_b
        verts = [
            (xa, y0, z_front),
            (xb, y0, z_front),
            (xb, y1, z_back),
            (xa, y1, z_back),
            (xa, y0, z_front + 0.036),
            (xb, y0, z_front + 0.036),
            (xb, y1, z_back + 0.036),
            (xa, y1, z_back + 0.036),
        ]
        pb.add_solid(verts, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], "Mat_Arch_Awning", col)
        # Cute front hanging valance tab
        pb.add_box((xc, y0 + 0.015, z_front - 0.04), (sw * 0.92, 0.028, 0.08), "Mat_Arch_Awning", col)

    if posts_front:
        for px in (x0 + 0.05, x1 - 0.05):
            pb.add_box((px, y0 + 0.05, z_front * 0.5), (0.068, 0.068, z_front), "Mat_Arch_Timber", timber_hex)
