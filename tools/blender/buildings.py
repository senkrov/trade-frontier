"""
Trade Frontier — Core Hero Architectural Buildings (`tools/blender/buildings.py`)

Combines Quack's cozy storybook plaster-and-timber charm with Trade Nations' crisp,
colorful, instantly readable Lv. 1 -> Lv. 2 -> Lv. 3 progression:
1. `town_hall_lv1.glb` (5x5): Cozy Cream & Honey-Oak Starter Lodge w/ Golden-Straw Thatch Roof
2. `house_lv1.glb`     (3x3): Warm Cream & Oak Starter Cottage w/ Bright Golden-Straw Thatch
3. `house_lv2.glb`     (3x3): Ivory Half-Timber Homestead w/ Rich Terracotta Red-Orange Roof & Flower Boxes
4. `house_lv3.glb`     (3x3): Limestone & Ivory Guild Townhouse w/ Popping Cobalt-Blue Roof & Dormer

ZERO rectangular dirt baseplates, ZERO muddy log cabins, ZERO moldy green roof patches!
"""

from __future__ import annotations

import math
from typing import Sequence

from kit import (
    AssetExportRecord,
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
)
from handcrafted_buildings import (
    build_cottage_handcrafted,
    build_cottage_lv1_hut,
    build_town_hall_lv1_pioneer,
)

# ---------------------------------------------------------------------------
# Shared Vibrant Quack-Craft + Trade Nations Architectural Palettes
# ---------------------------------------------------------------------------

CREAM_PLASTER = "#F0E6D0"
IVORY_PLASTER = "#F4ECE0"
SANDSTONE_WARM = "#E6D7B8"

HONEY_OAK = "#A36B3F"
WARM_OAK = "#7C4E2E"
DARK_OAK = "#5C3A22"
CEDAR_PLANK = "#B57948"

THATCH_GOLD = ("#E6BE5C", "#D6A946", "#F0CC70", "#C8983B")
HONEY_ROOF = ("#C98042", "#B86E34", "#D99252", "#A8612C")
TERRACOTTA_ROOF = ("#C95436", "#DC6542", "#B3452A", "#E2744E")
COBALT_ROOF = ("#366396", "#477AB5", "#2B517D", "#588CC7")
CRIMSON_ROOF = ("#BA3434", "#D44440", "#9E2A2A", "#DE554E")

LIMESTONE_PALETTE = ("#C4CCD1", "#B2BCC2", "#D0D7DC", "#A3AEB5")
RIVERSTONE_PALETTE = ("#9AA3A8", "#889299", "#AEB6BB", "#7D878E")
BRICK_PALETTE = ("#C96844", "#B55838", "#D97952", "#A34B2F")
WHEAT_GOLD = ("#F2C849", "#E5B53A", "#FAD866", "#D9A42E")

SHUTTER_TEAL = "#3D7E96"
SHUTTER_BLUE = "#386BA6"
SHUTTER_GREEN = "#438F4C"
AWNING_RED = "#CC3D35"
AWNING_BLUE = "#3467A6"
AWNING_GREEN = "#3F8E4D"
AWNING_CREAM = "#F4ECE0"
SAIL_WHITE = "#F4EFE4"
GOLD_BRASS = "#F0C24B"
IRON_DARK = "#3B4652"
STEEL_BRIGHT = "#BDC7CF"
PAVER_SAND = ("#D9C59E", "#C9B38A", "#E3D1AD", "#BFA67C")


# ---------------------------------------------------------------------------
# Shared Architectural Craft Helpers (imported by civic_farm & industry_hearth)
# ---------------------------------------------------------------------------


def _add_proud_wall_framing(
    pb: PartBuilder,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    x_posts: Sequence[float] = (),
    y_posts: Sequence[float] = (),
    mid_girt_z: float | None = None,
    timber_hex: str = WARM_OAK,
    proud: float = 0.045,
    add_braces: bool = False,
) -> None:
    """Proud beveled oak corner posts, sill/plate beams, intermediate studs & optional diagonal braces."""
    post_t = 0.115
    h = z1 - z0
    zc = 0.5 * (z0 + z1)

    for cx in (x0, x1):
        for cy in (y0, y1):
            sx = cx + (-proud * 0.35 if cx == x0 else proud * 0.35)
            sy = cy + (-proud * 0.35 if cy == y0 else proud * 0.35)
            pb.add_box(
                (sx, sy, zc),
                (post_t, post_t, h + 0.02),
                "Mat_Arch_Timber",
                timber_hex,
                bevel=0.010,
            )

    beam_h = 0.095
    beam_zs = [z0 + beam_h * 0.5, z1 - beam_h * 0.5]
    if mid_girt_z is not None:
        beam_zs.append(mid_girt_z)

    for bz in beam_zs:
        for fy, sign in ((y0, -1.0), (y1, 1.0)):
            pb.add_box(
                (0.5 * (x0 + x1), fy + sign * (proud * 0.5), bz),
                (x1 - x0 + proud * 1.4, proud, beam_h),
                "Mat_Arch_Timber",
                timber_hex,
                bevel=0.008,
            )
        for fx, sign in ((x0, -1.0), (x1, 1.0)):
            pb.add_box(
                (fx + sign * (proud * 0.5), 0.5 * (y0 + y1), bz),
                (proud, y1 - y0 + proud * 1.4, beam_h),
                "Mat_Arch_Timber",
                timber_hex,
                bevel=0.008,
            )

    stud_w = 0.085
    for xp in x_posts:
        for fy, sign in ((y0, -1.0), (y1, 1.0)):
            pb.add_box(
                (xp, fy + sign * (proud * 0.5), zc),
                (stud_w, proud, h),
                "Mat_Arch_Timber",
                timber_hex,
                bevel=0.007,
            )

    for yp in y_posts:
        for fx, sign in ((x0, -1.0), (x1, 1.0)):
            pb.add_box(
                (fx + sign * (proud * 0.5), yp, zc),
                (proud, stud_w, h),
                "Mat_Arch_Timber",
                timber_hex,
                bevel=0.007,
            )

    if add_braces and h >= 0.85:
        bz0 = z1 - min(0.55, h * 0.45)
        for fy, sign in ((y0, -1.0), (y1, 1.0)):
            py = fy + sign * (proud * 0.45)
            pb.add_beam_between((x0 + 0.04, py, bz0), (x0 + 0.40, py, z1 - 0.05), 0.062, "Mat_Arch_Timber", timber_hex)
            pb.add_beam_between((x1 - 0.04, py, bz0), (x1 - 0.40, py, z1 - 0.05), 0.062, "Mat_Arch_Timber", timber_hex)


def _add_plank_door(
    pb: PartBuilder,
    center_xy_z0: tuple[float, float, float],
    width: float,
    height: float,
    facing: str = "-Y",
    double_door: bool = False,
    frame_hex: str = WARM_OAK,
    plank_hex: str = HONEY_OAK,
) -> None:
    """Cozy framed timber plank door with iron strap hinges & ring handle."""
    cx, cy, z0 = center_xy_z0
    if facing in ("-Y", "+Y"):
        sign = -1.0 if facing == "-Y" else 1.0
        ft = 0.075
        pb.add_box((cx - width * 0.5, cy + sign * 0.025, z0 + height * 0.5), (ft, 0.095, height), "Mat_Arch_Timber", frame_hex, bevel=0.008)
        pb.add_box((cx + width * 0.5, cy + sign * 0.025, z0 + height * 0.5), (ft, 0.095, height), "Mat_Arch_Timber", frame_hex, bevel=0.008)
        pb.add_box((cx, cy + sign * 0.03, z0 + height + ft * 0.42), (width + ft * 1.45, 0.105, ft * 1.1), "Mat_Arch_Timber", frame_hex, bevel=0.008)
        # Plank panel
        n_planks = 6 if double_door else 4
        pw = (width - ft * 0.8) / n_planks
        for pi in range(n_planks):
            px = cx - (width - ft * 0.8) * 0.5 + (pi + 0.5) * pw
            pcol = plank_hex if pi % 2 == 0 else CEDAR_PLANK
            pb.add_box((px, cy + sign * 0.008, z0 + height * 0.5), (pw * 0.92, 0.045, height - 0.02), "Mat_Arch_Timber", pcol, bevel=0.005)
        if double_door:
            pb.add_box((cx, cy + sign * 0.028, z0 + height * 0.5), (0.04, 0.04, height - 0.02), "Mat_Arch_Timber", frame_hex)
        # Iron hinges & brass handle
        for hz in (z0 + height * 0.28, z0 + height * 0.74):
            pb.add_box((cx - width * 0.34, cy + sign * 0.036, hz), (width * 0.24, 0.022, 0.04), "Mat_Prop_Iron", IRON_DARK)
            if double_door:
                pb.add_box((cx + width * 0.34, cy + sign * 0.036, hz), (width * 0.24, 0.022, 0.04), "Mat_Prop_Iron", IRON_DARK)
        hx = cx + (0.08 if double_door else width * 0.26)
        pb.add_smooth_ellipsoid((hx, cy + sign * 0.052, z0 + height * 0.48), (0.034, 0.034, 0.034), "Mat_Prop_Gold", GOLD_BRASS, u_segs=6, v_segs=4, wobble=0.0)
    else:
        sign = -1.0 if facing == "-X" else 1.0
        ft = 0.075
        pb.add_box((cx + sign * 0.025, cy - width * 0.5, z0 + height * 0.5), (0.095, ft, height), "Mat_Arch_Timber", frame_hex, bevel=0.008)
        pb.add_box((cx + sign * 0.025, cy + width * 0.5, z0 + height * 0.5), (0.095, ft, height), "Mat_Arch_Timber", frame_hex, bevel=0.008)
        pb.add_box((cx + sign * 0.03, cy, z0 + height + ft * 0.42), (0.105, width + ft * 1.45, ft * 1.1), "Mat_Arch_Timber", frame_hex, bevel=0.008)
        pb.add_box((cx + sign * 0.008, cy, z0 + height * 0.5), (0.045, width - ft * 0.8, height - 0.02), "Mat_Arch_Timber", plank_hex, bevel=0.005)
        pb.add_smooth_ellipsoid((cx + sign * 0.052, cy + width * 0.24, z0 + height * 0.48), (0.034, 0.034, 0.034), "Mat_Prop_Gold", GOLD_BRASS, u_segs=6, v_segs=4, wobble=0.0)


def _add_chimney(
    pb: PartBuilder,
    x: float,
    y: float,
    z0: float,
    z1: float,
    w: float = 0.42,
    d: float = 0.42,
    palette: Sequence[str] = BRICK_PALETTE,
    cap_hex: str = "#D0D7DC",
) -> None:
    """Clean tapered masonry or warm kiln-brick chimney with corbelled cap."""
    h = z1 - z0
    n_tiers = max(3, int(round(h / 0.42)))
    dz = h / n_tiers
    for ti in range(n_tiers):
        frac = ti / max(1, n_tiers - 1)
        tw = w * (1.0 - 0.14 * frac)
        td = d * (1.0 - 0.14 * frac)
        pb.add_box(
            (x, y, z0 + (ti + 0.5) * dz),
            (tw, td, dz * 1.02),
            "Mat_Arch_Stone",
            palette[ti % len(palette)],
            bevel=0.014,
            jitter=0.014,
        )
    # Corbelled stone cap & chimney pot
    pb.add_box((x, y, z1 + 0.05), (w * 0.98, d * 0.98, 0.11), "Mat_Arch_Stone", cap_hex, bevel=0.014)
    pb.add_frustum((x, y, z1 + 0.17), 0.10, 0.085, 0.14, 8, "Mat_Arch_Brick", palette[0])


def _add_wooden_barrel(pb: PartBuilder, x: float, y: float, z0: float = 0.0, scale: float = 1.0) -> None:
    r = 0.16 * scale
    h = 0.36 * scale
    pb.add_frustum((x, y, z0 + h * 0.26), r * 0.88, r, h * 0.52, 10, "Mat_Prop_Wood", HONEY_OAK)
    pb.add_frustum((x, y, z0 + h * 0.75), r, r * 0.88, h * 0.50, 10, "Mat_Prop_Wood", CEDAR_PLANK)
    for hz in (z0 + h * 0.24, z0 + h * 0.74):
        pb.add_frustum((x, y, hz), r * 1.02, r * 1.02, 0.032 * scale, 10, "Mat_Prop_Iron", IRON_DARK)


def _add_wood_crate(pb: PartBuilder, x: float, y: float, z0: float = 0.0, size: float = 0.36, yaw: float = 0.0) -> None:
    pb.add_box((x, y, z0 + size * 0.5), (size, size, size), "Mat_Prop_Wood", CEDAR_PLANK, rot_deg=(0, 0, yaw), bevel=0.012)
    pb.add_box((x, y, z0 + size * 0.5), (size * 1.05, size * 0.24, size * 1.04), "Mat_Prop_Wood", HONEY_OAK, rot_deg=(0, 0, yaw), bevel=0.008)


def _add_cordwood_stack(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0, along_x: bool = True) -> None:
    """Tidy warm firewood log pile."""
    cols = (HONEY_OAK, CEDAR_PLANK, WARM_OAK)
    rows = ((0.06, 4), (0.16, 3), (0.25, 2))
    idx = 0
    for rz, count in rows:
        for i in range(count):
            off = (i - (count - 1) * 0.5) * 0.115
            if along_x:
                pb.add_round_log((cx - 0.24, cy + off, z0 + rz), (cx + 0.24, cy + off, z0 + rz), 0.056, "Mat_Prop_Wood", cols[idx % 3])
            else:
                pb.add_round_log((cx + off, cy - 0.24, z0 + rz), (cx + off, cy + 0.24, z0 + rz), 0.056, "Mat_Prop_Wood", cols[idx % 3])
            idx += 1


def _add_dormer(
    pb: PartBuilder,
    em: EmissiveBuilder,
    cx: float,
    y_face: float,
    z_base: float,
    width: float,
    height: float,
    depth: float,
    roof_palette: Sequence[str],
    wall_hex: str = IVORY_PLASTER,
    timber_hex: str = WARM_OAK,
) -> None:
    """Charming gabled roof dormer facing -Y with glowing window & shingled cap."""
    pb.add_box((cx, y_face + depth * 0.5, z_base + height * 0.5), (width, depth, height), "Mat_Arch_Plaster", wall_hex, bevel=0.010)
    pb.add_gable_prism("Y", cx - width * 0.5, cx + width * 0.5, y_face, y_face + depth, z_base + height, z_base + height + width * 0.46, "Mat_Arch_Plaster", wall_hex)
    pb.add_gable_roof(
        "Y",
        cx - width * 0.5,
        cx + width * 0.5,
        y_face - 0.06,
        y_face + depth + 0.14,
        z_base + height - 0.02,
        z_base + height + width * 0.48,
        shingle_palette=roof_palette,
        timber_hex=timber_hex,
        overhang=0.09,
        shingle_w=0.20,
        shingle_h=0.22,
    )
    pb.add_recessed_window(em, (cx, y_face, z_base + height * 0.54), width * 0.56, height * 0.58, facing="-Y", frame_hex=timber_hex, mullions=True)


def _add_pavers(pb: PartBuilder, stones: Sequence[tuple[float, float, float, float]]) -> None:
    """Organic warm sandstone stepping stones (NO square dirt baseplate!)."""
    pb.add_stepping_stones(stones, palette=PAVER_SAND)


# ===========================================================================
# 1. TOWN HALL Lv. 1 (5x5 — Cozy Starter Frontier Hall w/ Golden Thatch Roof)
# ===========================================================================


def build_town_hall_lv1(out_dir: str) -> AssetExportRecord:
    """Sun-washed cream plaster & honey-oak starter hall with bright golden-straw gable roof & bell post."""
    clear_scene()
    pb = PartBuilder(seed=101)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Clean light riverstone plinth (zero dirt slab!)
    pb.add_stone_plinth(-1.62, 1.62, -1.12, 1.24, 0.0, 0.30, palette=RIVERSTONE_PALETTE)
    pb.add_stone_plinth(-1.05, 1.05, -1.68, -1.10, 0.0, 0.22, palette=RIVERSTONE_PALETTE)

    # Warm cream plaster hall body + honey-oak half-timber framing
    pb.add_box((0.0, 0.06, 1.04), (3.16, 2.28, 1.50), "Mat_Arch_Plaster", CREAM_PLASTER, bevel=0.014)
    _add_proud_wall_framing(
        pb, -1.58, 1.58, -1.08, 1.20, 0.28, 1.78,
        x_posts=(-0.56, 0.56), y_posts=(0.06,),
        timber_hex=HONEY_OAK, add_braces=True,
    )

    # Gable walls & bright golden-straw thatch roof (ZERO green mold!)
    pb.add_gable_prism("X", -1.58, 1.58, -1.08, 1.20, 1.78, 3.16, "Mat_Arch_Plaster", CREAM_PLASTER)
    pb.add_thatch_gable_roof(
        "X", -1.58, 1.58, -1.08, 1.20, 1.74, 3.18,
        thatch_palette=THATCH_GOLD, pole_hex=WARM_OAK, overhang=0.26,
    )

    # Welcoming front timber veranda with crisp honey-cedar porch roof
    for px in (-0.98, -0.38, 0.38, 0.98):
        pb.add_box((px, -1.62, 0.92), (0.11, 0.11, 1.40), "Mat_Arch_Timber", HONEY_OAK, bevel=0.010)
    pb.add_box((0.0, -1.62, 1.58), (2.12, 0.12, 0.10), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    pb.add_shingle_slope(
        (-1.12, -1.78, 1.52), (1.12, -1.78, 1.52),
        (-1.12, -1.06, 1.94), (1.12, -1.06, 1.94),
        shingle_palette=HONEY_ROOF, shingle_w=0.24, shingle_h=0.24,
    )
    # Front timber entry steps
    pb.add_box((0.0, -1.80, 0.08), (0.92, 0.26, 0.16), "Mat_Arch_Stone", LIMESTONE_PALETTE[0], bevel=0.010)

    # Double plank entry door + warm glowing shuttered windows + flower boxes
    _add_plank_door(pb, (0.0, -1.08, 0.28), 0.84, 1.18, facing="-Y", double_door=True, frame_hex=WARM_OAK, plank_hex=CEDAR_PLANK)
    pb.add_shuttered_window(em, (-1.04, -1.08, 1.04), 0.44, 0.50, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_shuttered_window(em, (1.04, -1.08, 1.04), 0.44, 0.50, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_shuttered_window(em, (-1.58, 0.06, 1.04), 0.48, 0.52, facing="-X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_shuttered_window(em, (1.58, 0.06, 1.04), 0.48, 0.52, facing="+X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_recessed_window(em, (-1.58, 0.06, 2.24), 0.36, 0.36, facing="-X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (1.58, 0.06, 2.24), 0.36, 0.36, facing="+X", frame_hex=WARM_OAK, mullions=True)

    # Warm brick side chimney
    _add_chimney(pb, 1.30, 0.92, 0.26, 3.44, w=0.46, d=0.46, palette=BRICK_PALETTE)

    # Charming oak town-bell post & cheerful blue frontier pennant on front-right
    pb.add_box((1.62, -1.52, 0.92), (0.12, 0.12, 1.84), "Mat_Arch_Timber", WARM_OAK, bevel=0.010)
    pb.add_box((1.38, -1.52, 1.76), (0.62, 0.10, 0.10), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    pb.add_frustum((1.22, -1.52, 1.58), 0.12, 0.055, 0.20, 10, "Mat_Prop_Gold", GOLD_BRASS)
    # Pennant pole & crisp royal-blue banner
    pb.add_frustum((-1.62, -1.54, 1.225), 0.045, 0.032, 2.45, 8, "Mat_Arch_Timber", HONEY_OAK)
    pb.add_box((-1.32, -1.54, 2.16), (0.56, 0.035, 0.30), "Mat_Arch_Awning", AWNING_BLUE, bevel=0.006)
    pb.add_box((-1.32, -1.54, 2.16), (0.16, 0.045, 0.14), "Mat_Prop_Gold", GOLD_BRASS)

    # Tidy starter supply barrels, crate & porch lanterns
    _add_wooden_barrel(pb, -1.42, -1.32, 0.0, 0.95)
    _add_wood_crate(pb, -1.80, -1.10, 0.0, 0.34, 14.0)
    _add_wooden_barrel(pb, 1.48, -1.16, 0.0, 0.88)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-0.98, -1.78, 1.42), scale=1.0)
    sockets["light_lantern_02"] = pb.add_lantern(em, (0.98, -1.78, 1.42), scale=1.0)
    sockets["light_window_01"] = (-1.04, -1.24, 1.04)
    sockets["light_window_02"] = (1.04, -1.24, 1.04)

    _add_pavers(pb, [
        (-0.24, -1.96, 0.32, 0.22),
        (0.24, -2.02, 0.30, 0.22),
        (-0.04, -2.16, 0.26, 0.18),
    ])

    pb.to_object("TownHall_Lv1_Body")
    em.to_object("TownHall_Lv1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "town_hall_lv1", "building", footprint=(5, 5))


# ===========================================================================
# 2. HOUSE Lv. 1 (3x3 — Cozy Cream & Golden-Straw Thatch Starter Cottage)
# ===========================================================================


def build_house_lv1(out_dir: str) -> AssetExportRecord:
    """Clean, warm cream-daub & honey-oak cottage with plump bright golden-straw thatch roof."""
    clear_scene()
    pb = PartBuilder(seed=102)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Clean light riverstone foundation plinth
    pb.add_stone_plinth(-1.02, 1.02, -0.88, 0.92, 0.0, 0.24, palette=RIVERSTONE_PALETTE)

    # Warm cream plaster walls + clean honey-oak framing
    pb.add_box((0.0, 0.02, 0.82), (1.98, 1.74, 1.18), "Mat_Arch_Plaster", CREAM_PLASTER, bevel=0.012)
    _add_proud_wall_framing(
        pb, -0.99, 0.99, -0.85, 0.89, 0.22, 1.42,
        x_posts=(0.0,), y_posts=(0.02,), timber_hex=HONEY_OAK,
    )

    # Gable walls & sunny golden-straw thatch roof (ZERO green mold!)
    pb.add_gable_prism("X", -0.99, 0.99, -0.85, 0.89, 1.42, 2.44, "Mat_Arch_Plaster", CREAM_PLASTER)
    pb.add_thatch_gable_roof(
        "X", -0.99, 0.99, -0.85, 0.89, 1.38, 2.48,
        thatch_palette=THATCH_GOLD, pole_hex=WARM_OAK, overhang=0.22,
    )

    # Cozy entry door, shuttered window w/ blooms & stone chimney
    _add_plank_door(pb, (-0.42, -0.85, 0.22), 0.56, 0.96, facing="-Y", frame_hex=WARM_OAK, plank_hex=CEDAR_PLANK)
    pb.add_shuttered_window(em, (0.46, -0.85, 0.84), 0.40, 0.44, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_GREEN)
    pb.add_recessed_window(em, (-0.99, 0.02, 0.84), 0.40, 0.44, facing="-X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (0.99, 0.02, 0.84), 0.40, 0.44, facing="+X", frame_hex=WARM_OAK, mullions=True)

    _add_chimney(pb, 0.78, 0.62, 0.22, 2.74, w=0.36, d=0.36, palette=RIVERSTONE_PALETTE)
    _add_cordwood_stack(pb, -1.16, 0.12, 0.0, along_x=False)
    _add_wooden_barrel(pb, 1.12, -0.52, 0.0, 0.78)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-0.84, -1.04, 1.18), scale=0.88)
    sockets["light_window_01"] = (0.46, -1.00, 0.84)

    _add_pavers(pb, [(-0.42, -1.18, 0.28, 0.20), (-0.12, -1.32, 0.24, 0.18)])

    pb.to_object("House_Lv1_Body")
    em.to_object("House_Lv1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "house_lv1", "building", footprint=(3, 3))


# ===========================================================================
# 3. HOUSE Lv. 2 (3x3 — Ivory Half-Timber Homestead w/ Rich Terracotta Roof)
# ===========================================================================


def build_house_lv2(out_dir: str) -> AssetExportRecord:
    """Cozy Quack-inspired 1.5-story ivory plaster & oak half-timber cottage with rich terracotta roof."""
    clear_scene()
    pb = PartBuilder(seed=103)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Riverstone foundation plinth
    pb.add_stone_plinth(-1.12, 1.12, -0.98, 1.00, 0.0, 0.34, palette=RIVERSTONE_PALETTE)

    # Crisp ivory plaster body + rich warm oak half-timber framing with diagonal braces
    pb.add_box((0.0, 0.01, 1.06), (2.16, 1.90, 1.46), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(
        pb, -1.08, 1.08, -0.94, 0.96, 0.32, 1.78,
        x_posts=(-0.02,), y_posts=(0.01,), mid_girt_z=1.18,
        timber_hex=WARM_OAK, add_braces=True,
    )

    # Steep storybook gable + rich terracotta red-orange shingled roof!
    pb.add_gable_prism("X", -1.08, 1.08, -0.94, 0.96, 1.78, 3.06, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.08, 1.08, -0.94, 0.96, 1.76, 3.08,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=WARM_OAK,
        overhang=0.22, shingle_w=0.24, shingle_h=0.26,
    )

    # Cozy timber porch awning over entry door
    for px in (-0.82, -0.06):
        pb.add_box((px, -1.28, 0.72), (0.085, 0.085, 1.24), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    pb.add_shingle_slope(
        (-0.92, -1.36, 1.26), (0.04, -1.36, 1.26),
        (-0.92, -0.92, 1.62), (0.04, -0.92, 1.62),
        shingle_palette=TERRACOTTA_ROOF, shingle_w=0.22, shingle_h=0.22,
    )

    # Entry door, painted teal shutters & blooming flower boxes
    _add_plank_door(pb, (-0.44, -0.94, 0.32), 0.56, 1.00, facing="-Y", frame_hex=WARM_OAK, plank_hex=HONEY_OAK)
    pb.add_shuttered_window(em, (0.50, -0.94, 0.96), 0.44, 0.48, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_shuttered_window(em, (-1.08, 0.01, 0.96), 0.44, 0.48, facing="-X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_shuttered_window(em, (1.08, 0.01, 0.96), 0.44, 0.48, facing="+X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_recessed_window(em, (-1.08, 0.01, 2.22), 0.34, 0.36, facing="-X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (1.08, 0.01, 2.22), 0.34, 0.36, facing="+X", frame_hex=WARM_OAK, mullions=True)

    # Warm brick side chimney + rain barrel
    _add_chimney(pb, 0.88, 0.72, 0.30, 3.36, w=0.40, d=0.40, palette=BRICK_PALETTE)
    _add_wooden_barrel(pb, 1.20, -0.62, 0.0, 0.84)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-0.06, -1.36, 1.18), scale=0.90)
    sockets["light_window_01"] = (0.50, -1.10, 0.96)

    _add_pavers(pb, [(-0.46, -1.28, 0.24, 0.16), (-0.18, -1.32, 0.20, 0.14)])

    pb.to_object("House_Lv2_Body")
    em.to_object("House_Lv2_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "house_lv2", "building", footprint=(3, 3))


# ===========================================================================
# 4. HOUSE Lv. 3 (3x3 — Limestone & Ivory Guild Townhouse w/ Cobalt-Blue Roof)
# ===========================================================================


def build_house_lv3(out_dir: str) -> AssetExportRecord:
    """Handsome 2-story guild townhouse: dressed light limestone base, ivory upper floor, popping cobalt roof & dormer."""
    clear_scene()
    pb = PartBuilder(seed=104)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Dressed pale limestone ground floor (1st story)
    pb.add_stone_plinth(-1.14, 1.14, -1.00, 1.02, 0.0, 1.24, palette=LIMESTONE_PALETTE)
    # Stone stringcourse trim separating stories
    pb.add_box((0.0, 0.01, 1.26), (2.36, 2.08, 0.10), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.012)

    # Jettying crisp ivory half-timber upper story
    pb.add_box((0.0, 0.01, 1.88), (2.30, 2.04, 1.16), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(
        pb, -1.15, 1.15, -1.01, 1.03, 1.30, 2.46,
        x_posts=(-0.38, 0.38), y_posts=(0.01,),
        timber_hex=WARM_OAK, add_braces=True,
    )

    # Popping cobalt-blue shingled gable roof + front dormer!
    pb.add_gable_prism("X", -1.15, 1.15, -1.01, 1.03, 2.46, 3.74, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.15, 1.15, -1.01, 1.03, 2.44, 3.76,
        shingle_palette=COBALT_ROOF, timber_hex=WARM_OAK,
        overhang=0.22, shingle_w=0.24, shingle_h=0.26,
    )
    _add_dormer(pb, em, 0.28, -0.96, 2.52, 0.72, 0.64, 0.68, roof_palette=COBALT_ROOF)

    # Front porch awning with crisp cobalt roof & turned timber posts
    for px in (-0.88, -0.08):
        pb.add_box((px, -1.32, 0.62), (0.09, 0.09, 1.18), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    pb.add_shingle_slope(
        (-0.98, -1.40, 1.18), (0.02, -1.40, 1.18),
        (-0.98, -0.98, 1.54), (0.02, -0.98, 1.54),
        shingle_palette=COBALT_ROOF, shingle_w=0.22, shingle_h=0.22,
    )

    # Entry door & warm glowing shuttered windows across both stories
    _add_plank_door(pb, (-0.48, -1.00, 0.14), 0.58, 1.02, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    pb.add_shuttered_window(em, (0.54, -1.00, 0.74), 0.44, 0.48, facing="-Y", frame_hex=DARK_OAK, shutter_hex=SHUTTER_BLUE)
    pb.add_shuttered_window(em, (-0.54, -1.01, 1.88), 0.44, 0.50, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)
    pb.add_shuttered_window(em, (0.54, -1.01, 1.88), 0.44, 0.50, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)
    pb.add_shuttered_window(em, (-1.15, 0.01, 1.88), 0.46, 0.50, facing="-X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)
    pb.add_shuttered_window(em, (1.15, 0.01, 1.88), 0.46, 0.50, facing="+X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)

    # Dressed stone chimney
    _add_chimney(pb, -0.92, 0.80, 0.20, 4.02, w=0.42, d=0.42, palette=LIMESTONE_PALETTE)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-0.08, -1.40, 1.14), scale=0.92)
    sockets["light_window_01"] = (0.54, -1.16, 1.88)

    _add_pavers(pb, [(-0.48, -1.28, 0.24, 0.16), (-0.18, -1.32, 0.20, 0.14)])

    pb.to_object("House_Lv3_Body")
    em.to_object("House_Lv3_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "house_lv3", "building", footprint=(3, 3))


def build_all_buildings(out_dir: str) -> list[AssetExportRecord]:
    return [
        build_town_hall_lv1_pioneer(out_dir, stem="town_hall_lv1"),
        build_cottage_lv1_hut(out_dir, stem="house_lv1"),
        build_cottage_handcrafted(out_dir, stem="house_lv2"),
        build_house_lv3(out_dir),
    ]
