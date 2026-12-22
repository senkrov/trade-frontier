"""
Trade Frontier — Civic Upgrades & Wheat Farms (`tools/blender/buildings_civic_farm.py`)

1. `town_hall_lv2.glb`  (5x5): Half-Timber Ivory Guild Hall w/ Terracotta Cross-Gable & Bell Turret
2. `town_hall_lv3.glb`  (5x5): Limestone & Ivory Magistracy Keep w/ Popping Cobalt Roof & Clocktower
3. `wheat_farm_lv1.glb` (4x4): Tidy Honey-Timber Raised Wheat Beds, Vibrant Golden Wheat & Cream Seed Lean-To
4. `wheat_farm_lv2.glb` (4x4): Split-Rail Homestead w/ 3 Golden Wheat Plots, Scarecrow & Terracotta Tool Shed
5. `wheat_farm_lv3.glb` (4x4): Signature Limestone Windmill w/ Cobalt Cap & Bright White `Windmill_Sails`
"""

from __future__ import annotations

import math

from mathutils import Vector

from buildings import (
    AWNING_BLUE,
    AWNING_CREAM,
    AWNING_RED,
    BRICK_PALETTE,
    CEDAR_PLANK,
    COBALT_ROOF,
    CREAM_PLASTER,
    DARK_OAK,
    GOLD_BRASS,
    HONEY_OAK,
    HONEY_ROOF,
    IRON_DARK,
    IVORY_PLASTER,
    LIMESTONE_PALETTE,
    RIVERSTONE_PALETTE,
    SAIL_WHITE,
    SHUTTER_BLUE,
    SHUTTER_GREEN,
    SHUTTER_TEAL,
    TERRACOTTA_ROOF,
    WARM_OAK,
    WHEAT_GOLD,
    _add_chimney,
    _add_dormer,
    _add_pavers,
    _add_plank_door,
    _add_proud_wall_framing,
    _add_wood_crate,
    _add_wooden_barrel,
)
from kit import (
    AssetExportRecord,
    EmissiveBuilder,
    PartBuilder,
    add_light_sockets,
    clear_scene,
    export_glb_and_record,
)
from handcrafted_buildings import (
    build_town_hall_handcrafted,
    build_town_hall_t1_primitive,
    build_wheat_farm_lv1_primitive,
)


# ===========================================================================
# 1. TOWN HALL Lv. 2 (5x5 — Ivory Half-Timber Guild Hall w/ Terracotta Roof)
# ===========================================================================


def build_town_hall_lv2(out_dir: str) -> AssetExportRecord:
    """1.5-story half-timber ivory guild hall with rich terracotta cross-gable roof & golden bell turret."""
    clear_scene()
    pb = PartBuilder(seed=201)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Riverstone foundation plinth & stepped entrance terrace
    pb.add_stone_plinth(-1.78, 1.78, -1.24, 1.38, 0.0, 0.42, palette=RIVERSTONE_PALETTE)
    pb.add_stone_plinth(-1.12, 1.12, -1.78, -1.20, 0.0, 0.28, palette=RIVERSTONE_PALETTE)

    # Crisp ivory plaster main hall + warm oak half-timber framing
    pb.add_box((0.0, 0.07, 1.24), (3.44, 2.52, 1.70), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.014)
    _add_proud_wall_framing(
        pb, -1.72, 1.72, -1.19, 1.33, 0.40, 2.10,
        x_posts=(-0.64, 0.64), y_posts=(0.07,), mid_girt_z=1.34,
        timber_hex=WARM_OAK, add_braces=True,
    )

    # Main rich terracotta gable roof
    pb.add_gable_prism("X", -1.72, 1.72, -1.19, 1.33, 2.10, 3.66, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.72, 1.72, -1.19, 1.33, 2.08, 3.68,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=WARM_OAK,
        overhang=0.24, shingle_w=0.26, shingle_h=0.28,
    )

    # Front cross-gable portico projection
    pb.add_box((0.0, -1.12, 1.54), (1.42, 0.54, 1.48), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.010)
    pb.add_gable_prism("Y", -0.71, 0.71, -1.39, -0.30, 2.28, 3.24, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "Y", -0.71, 0.71, -1.44, -0.22, 2.24, 3.26,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=WARM_OAK,
        overhang=0.18, shingle_w=0.22, shingle_h=0.24,
    )

    # Central timber bell-and-clock turret crowning the ridge!
    pb.add_box((0.0, 0.05, 3.74), (0.86, 0.86, 0.92), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.010)
    for tx in (-0.38, 0.38):
        for ty in (-0.38, 0.38):
            pb.add_box((tx, ty + 0.05, 4.44), (0.09, 0.09, 0.56), "Mat_Arch_Timber", WARM_OAK, bevel=0.006)
    pb.add_frustum((0.0, 0.05, 4.38), 0.17, 0.07, 0.28, 10, "Mat_Prop_Gold", GOLD_BRASS)
    pb.add_frustum((0.0, 0.05, 5.07), 0.62, 0.05, 0.78, 4, "Mat_Arch_Roof", TERRACOTTA_ROOF[0], rot_deg=(0, 0, 45))
    pb.add_frustum((0.0, 0.05, 5.58), 0.04, 0.02, 0.32, 6, "Mat_Prop_Gold", GOLD_BRASS)

    # Columned porch & entry steps
    for px in (-0.96, -0.44, 0.44, 0.96):
        pb.add_box((px, -1.68, 1.02), (0.11, 0.11, 1.54), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    pb.add_shingle_slope(
        (-1.12, -1.84, 1.66), (1.12, -1.84, 1.66),
        (-1.12, -1.16, 2.08), (1.12, -1.16, 2.08),
        shingle_palette=TERRACOTTA_ROOF, shingle_w=0.24, shingle_h=0.24,
    )
    pb.add_box((0.0, -1.88, 0.10), (1.04, 0.28, 0.20), "Mat_Arch_Stone", LIMESTONE_PALETTE[0], bevel=0.010)

    # Double entry doors, shuttered windows, flower boxes & crimson guild banners
    _add_plank_door(pb, (0.0, -1.19, 0.40), 0.88, 1.24, facing="-Y", double_door=True, frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    pb.add_shuttered_window(em, (-1.18, -1.19, 1.18), 0.46, 0.52, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_shuttered_window(em, (1.18, -1.19, 1.18), 0.46, 0.52, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_recessed_window(em, (0.0, -1.39, 2.54), 0.44, 0.46, facing="-Y", frame_hex=WARM_OAK, mullions=True)
    pb.add_shuttered_window(em, (-1.72, 0.07, 1.18), 0.48, 0.52, facing="-X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_shuttered_window(em, (1.72, 0.07, 1.18), 0.48, 0.52, facing="+X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)
    pb.add_recessed_window(em, (-1.72, 0.07, 2.52), 0.38, 0.40, facing="-X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (1.72, 0.07, 2.52), 0.38, 0.40, facing="+X", frame_hex=WARM_OAK, mullions=True)

    # Crimson & gold hanging banners flanking front portico
    for bx in (-0.64, 0.64):
        pb.add_box((bx, -1.44, 1.88), (0.28, 0.035, 0.56), "Mat_Arch_Awning", AWNING_RED, bevel=0.005)
        pb.add_box((bx, -1.46, 1.92), (0.12, 0.025, 0.16), "Mat_Prop_Gold", GOLD_BRASS)

    _add_chimney(pb, 1.44, 1.06, 0.34, 3.96, w=0.48, d=0.48, palette=BRICK_PALETTE)
    _add_wooden_barrel(pb, -1.58, -1.42, 0.0, 0.92)
    _add_wood_crate(pb, 1.62, -1.38, 0.0, 0.36, -12.0)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-0.98, -1.86, 1.54), scale=1.02)
    sockets["light_lantern_02"] = pb.add_lantern(em, (0.98, -1.86, 1.54), scale=1.02)
    sockets["light_window_01"] = (-1.18, -1.36, 1.18)
    sockets["light_window_02"] = (1.18, -1.36, 1.18)

    _add_pavers(pb, [
        (-0.26, -2.02, 0.32, 0.22),
        (0.26, -2.06, 0.30, 0.22),
        (0.0, -2.18, 0.28, 0.18),
    ])

    pb.to_object("TownHall_Lv2_Body")
    em.to_object("TownHall_Lv2_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "town_hall_lv2", "building", footprint=(5, 5))


# ===========================================================================
# 2. TOWN HALL Lv. 3 (5x5 — Grand Limestone & Cobalt-Blue Magistracy Keep)
# ===========================================================================


def build_town_hall_lv3(out_dir: str) -> AssetExportRecord:
    """Signature Trade Nations Guild Keep: pale limestone lower hall, ivory upper story, popping cobalt roof & clocktower."""
    clear_scene()
    pb = PartBuilder(seed=202)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Dressed pale limestone ground story + grand entry terrace
    pb.add_stone_plinth(-1.86, 1.86, -1.32, 1.44, 0.0, 1.42, palette=LIMESTONE_PALETTE)
    pb.add_stone_plinth(-1.14, 1.14, -1.84, -1.28, 0.0, 0.26, palette=LIMESTONE_PALETTE)
    pb.add_box((0.0, 0.06, 1.44), (3.84, 2.86, 0.12), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.014)

    # Jettying crisp ivory & warm oak upper guild story
    pb.add_box((0.0, 0.06, 2.14), (3.76, 2.78, 1.32), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(
        pb, -1.88, 1.88, -1.33, 1.45, 1.48, 2.80,
        x_posts=(-0.92, 0.0, 0.92), y_posts=(0.06,),
        timber_hex=WARM_OAK, add_braces=True,
    )

    # Popping cobalt-blue shingled main gable roof + twin dormers!
    pb.add_gable_prism("X", -1.88, 1.88, -1.33, 1.45, 2.80, 4.38, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.88, 1.88, -1.33, 1.45, 2.76, 4.40,
        shingle_palette=COBALT_ROOF, timber_hex=WARM_OAK,
        overhang=0.24, shingle_w=0.26, shingle_h=0.28,
    )
    _add_dormer(pb, em, -1.10, -1.24, 2.92, 0.76, 0.66, 0.72, roof_palette=COBALT_ROOF)
    _add_dormer(pb, em, 1.10, -1.24, 2.92, 0.76, 0.66, 0.72, roof_palette=COBALT_ROOF)

    # Grand central stone-and-timber Clocktower with bright golden clockface & cobalt spire!
    pb.add_stone_plinth(-0.62, 0.62, -1.52, -0.42, 0.0, 2.88, palette=LIMESTONE_PALETTE)
    pb.add_box((0.0, -0.97, 3.68), (1.28, 1.14, 1.56), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(pb, -0.64, 0.64, -1.54, -0.40, 2.88, 4.46, timber_hex=WARM_OAK)
    # Steep popping cobalt spire + golden weathervane finial
    pb.add_frustum((0.0, -0.97, 5.11), 0.96, 0.06, 1.38, 4, "Mat_Arch_Roof", COBALT_ROOF[1], rot_deg=(0, 0, 45))
    pb.add_frustum((0.0, -0.97, 5.96), 0.045, 0.02, 0.42, 6, "Mat_Prop_Gold", GOLD_BRASS)
    pb.add_box((0.14, -0.97, 6.10), (0.34, 0.03, 0.14), "Mat_Prop_Gold", GOLD_BRASS)

    # Golden framed glowing clockface on front & sides of tower!
    for c_pos, c_rot in (
        ((0.0, -1.56, 3.74), (90, 0, 0)),
        ((-0.66, -0.97, 3.74), (90, 0, -90)),
        ((0.66, -0.97, 3.74), (90, 0, 90)),
    ):
        pb.add_frustum(c_pos, 0.34, 0.34, 0.06, 12, "Mat_Prop_Gold", GOLD_BRASS, rot_deg=c_rot)
        em.add_box(c_pos, (0.48, 0.08, 0.48) if c_rot[2] == 0 else (0.08, 0.48, 0.48), "Emissive_Window")

    # Grand stone archway entry, double oak doors & crisp crimson guild banners
    _add_plank_door(pb, (0.0, -1.52, 0.24), 0.88, 1.24, facing="-Y", double_door=True, frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    pb.add_box((0.0, -1.94, 0.10), (1.16, 0.28, 0.20), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.010)
    for bx in (-0.82, 0.82):
        pb.add_box((bx, -1.40, 2.02), (0.32, 0.04, 0.72), "Mat_Arch_Awning", AWNING_RED, bevel=0.005)
        pb.add_box((bx, -1.42, 2.10), (0.14, 0.03, 0.18), "Mat_Prop_Gold", GOLD_BRASS)

    # Glowing shuttered windows across both stories
    for wx in (-1.28, 1.28):
        pb.add_shuttered_window(em, (wx, -1.32, 0.82), 0.46, 0.52, facing="-Y", frame_hex=DARK_OAK, shutter_hex=SHUTTER_BLUE)
        pb.add_shuttered_window(em, (wx, -1.33, 2.14), 0.48, 0.54, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)
    for sx, face in ((-1.88, "-X"), (1.88, "+X")):
        pb.add_shuttered_window(em, (sx, -0.48, 2.14), 0.46, 0.52, facing=face, frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)
        pb.add_shuttered_window(em, (sx, 0.62, 2.14), 0.46, 0.52, facing=face, frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)

    _add_chimney(pb, 1.56, 1.18, 0.24, 4.62, w=0.48, d=0.48, palette=LIMESTONE_PALETTE)
    pb.add_hanging_signboard((1.88, -0.92, 1.62), facing="+X", accent_hex=GOLD_BRASS)

    # Twin wrought-iron civic streetlamps flanking the grand entrance!
    for lx, sname in ((-1.26, "light_lantern_01"), (1.26, "light_lantern_02")):
        pb.add_box((lx, -1.88, 0.86), (0.09, 0.09, 1.72), "Mat_Prop_Iron", IRON_DARK, bevel=0.008)
        sockets[sname] = pb.add_lantern(em, (lx, -1.88, 1.82), scale=1.08)
    sockets["light_window_01"] = (-1.28, -1.50, 2.14)
    sockets["light_window_02"] = (1.28, -1.50, 2.14)

    _add_pavers(pb, [
        (-0.32, -2.06, 0.32, 0.22),
        (0.32, -2.06, 0.32, 0.22),
        (0.0, -2.20, 0.28, 0.18),
    ])

    pb.to_object("TownHall_Lv3_Body")
    em.to_object("TownHall_Lv3_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "town_hall_lv3", "building", footprint=(5, 5))


# ===========================================================================
# Wheat Farm Shared Helpers (Vibrant Sunlit Golden Wheat Plumes!)
# ===========================================================================


def _add_raised_wheat_bed(
    pb: PartBuilder,
    cx: float,
    cy: float,
    w: float,
    d: float,
    ripe: bool = True,
) -> None:
    """Clean honey-oak raised bed filled with rich warm earth & vibrant sunlit golden wheat stalks."""
    soil_col = "#7A583B"
    # Clean honey-timber bed curb
    pb.add_box((cx, cy - d * 0.5, 0.11), (w + 0.08, 0.09, 0.22), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    pb.add_box((cx, cy + d * 0.5, 0.11), (w + 0.08, 0.09, 0.22), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    pb.add_box((cx - w * 0.5, cy, 0.11), (0.09, d, 0.22), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    pb.add_box((cx + w * 0.5, cy, 0.11), (0.09, d, 0.22), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    pb.add_box((cx, cy, 0.09), (w - 0.04, d - 0.04, 0.16), "Mat_GroundNoOutline_Soil", soil_col)

    # Lush arching golden wheat plumes (or fresh emerald sprout tufts if sprouting)
    nx = max(3, int(round(w / 0.24)))
    ny = max(2, int(round(d / 0.26)))
    rng = pb.rng
    for ix in range(nx):
        for iy in range(ny):
            sx = cx - (w * 0.42) + (w * 0.84 * (ix + 0.5)) / nx + rng.uniform(-0.03, 0.03)
            sy = cy - (d * 0.42) + (d * 0.84 * (iy + 0.5)) / ny + rng.uniform(-0.03, 0.03)
            if ripe:
                h_stalk = rng.uniform(0.56, 0.76)
                lean_x = rng.uniform(0.06, 0.14)
                lean_y = rng.uniform(-0.08, 0.08)
                col = WHEAT_GOLD[(ix + iy) % len(WHEAT_GOLD)]
                pb.add_segmented_limb(
                    [(sx, sy, 0.16), (sx + lean_x * 0.45, sy + lean_y * 0.45, 0.16 + h_stalk * 0.62), (sx + lean_x, sy + lean_y, 0.16 + h_stalk)],
                    [0.034, 0.052, 0.024],
                    sides=6,
                    mat_name="Mat_Foliage_Wheat",
                    ring_colors=["#78A842", col],
                )
            else:
                pb.add_smooth_ellipsoid(
                    (sx, sy, 0.24),
                    (0.11, 0.10, 0.14),
                    "Mat_Foliage_Crop",
                    "#58AD44" if (ix + iy) % 2 == 0 else "#77C44D",
                    u_segs=7,
                    v_segs=4,
                    wobble=0.10,
                )


def _add_wheat_sheaf(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0, scale: float = 1.0) -> None:
    """Bundled golden wheat sheaf cinched with warm rope."""
    r = 0.16 * scale
    h = 0.56 * scale
    pb.add_frustum((cx, cy, z0 + h * 0.24), r * 1.18, r * 0.62, h * 0.48, 8, "Mat_Prop_Wheat", WHEAT_GOLD[1])
    pb.add_frustum((cx, cy, z0 + h * 0.72), r * 0.62, r * 1.10, h * 0.56, 8, "Mat_Prop_Wheat", WHEAT_GOLD[0])
    pb.add_frustum((cx, cy, z0 + h * 0.46), r * 0.72, r * 0.72, 0.055 * scale, 8, "Mat_Prop_Wood", AWNING_RED)


def _add_split_rail_run(pb: PartBuilder, p0: tuple[float, float], p1: tuple[float, float], posts: int = 3) -> None:
    v0 = Vector((p0[0], p0[1], 0.0))
    v1 = Vector((p1[0], p1[1], 0.0))
    for i in range(posts):
        p = v0.lerp(v1, i / max(1, posts - 1))
        pb.add_box((p.x, p.y, 0.30), (0.09, 0.09, 0.60), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    for rz in (0.22, 0.46):
        pb.add_beam_between((p0[0], p0[1], rz), (p1[0], p1[1], rz), 0.055, "Mat_Arch_Timber", CEDAR_PLANK)


# ===========================================================================
# 3. WHEAT FARM Lv. 1 (4x4 — Clean Raised Timber Beds & Cream Seed Shelter)
# ===========================================================================


def build_wheat_farm_lv1(out_dir: str) -> AssetExportRecord:
    """Tidy honey-timber raised beds bursting with sunlit golden wheat & warm cream-canvas seed shelter."""
    clear_scene()
    pb = PartBuilder(seed=203)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Two lush golden wheat beds + one fresh green sprouting bed
    _add_raised_wheat_bed(pb, -0.78, -0.72, 1.66, 1.18, ripe=True)
    _add_raised_wheat_bed(pb, -0.78, 0.74, 1.66, 1.16, ripe=True)
    _add_raised_wheat_bed(pb, 0.94, 0.74, 1.14, 1.16, ripe=False)

    # Clean L-shaped honey-oak corner fence
    _add_split_rail_run(pb, (-1.78, 1.62), (1.64, 1.62), posts=5)
    _add_split_rail_run(pb, (-1.78, -1.52), (-1.78, 1.62), posts=4)

    # Tidy starter seed-rack lean-to with crisp cream & green striped canvas canopy (ZERO grey tarp!)
    for px, py, h in ((0.46, -1.36, 1.24), (1.52, -1.36, 1.24), (0.46, -0.34, 1.54), (1.52, -0.34, 1.54)):
        pb.add_box((px, py, h * 0.5), (0.09, 0.09, h), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    pb.add_striped_awning(
        (0.99, -0.30), 1.22, 1.16, 1.58, 0.30,
        facing="-Y", stripe_a=AWNING_CREAM, stripe_b="#E3BA54", timber_hex=HONEY_OAK, stripes=5,
    )

    # Stacked golden sheaves, grain sack & warm work lantern
    _add_wheat_sheaf(pb, 0.74, -0.84, 0.0, 1.05)
    _add_wheat_sheaf(pb, 1.12, -0.74, 0.0, 0.98)
    _add_wooden_barrel(pb, 1.38, -1.16, 0.0, 0.85)
    pb.add_smooth_ellipsoid((0.68, -1.24, 0.22), (0.20, 0.16, 0.24), "Mat_Prop_Sack", CREAM_PLASTER, u_segs=8, v_segs=5)

    sockets["light_lantern_01"] = pb.add_lantern(em, (0.46, -1.44, 1.16), scale=0.88)
    _add_pavers(pb, [(0.16, -0.72, 0.24, 0.20), (0.18, -0.16, 0.24, 0.20), (0.20, 0.42, 0.24, 0.20)])

    pb.to_object("WheatFarm_Lv1_Body")
    em.to_object("WheatFarm_Lv1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wheat_farm_lv1", "building", footprint=(4, 4))


# ===========================================================================
# 4. WHEAT FARM Lv. 2 (4x4 — Fenced Homestead w/ Terracotta Tool Shed)
# ===========================================================================


def build_wheat_farm_lv2(out_dir: str) -> AssetExportRecord:
    """Split-rail cedar farmstead with 3 golden wheat strips, terracotta timber tool shed & straw scarecrow."""
    clear_scene()
    pb = PartBuilder(seed=204)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Three lush golden wheat strips
    _add_raised_wheat_bed(pb, -0.90, -0.88, 1.48, 1.12, ripe=True)
    _add_raised_wheat_bed(pb, -0.90, 0.64, 1.48, 1.24, ripe=True)
    _add_raised_wheat_bed(pb, 0.84, 0.86, 1.44, 0.94, ripe=True)

    # Split-rail perimeter fencing
    _add_split_rail_run(pb, (-1.80, 1.62), (1.74, 1.62), posts=5)
    _add_split_rail_run(pb, (-1.80, -1.62), (-1.80, 1.62), posts=5)
    _add_split_rail_run(pb, (-1.80, -1.62), (-0.12, -1.62), posts=3)

    # Charming ivory-and-oak farm tool & sheaf shed with rich terracotta shingled roof!
    pb.add_stone_plinth(0.24, 1.68, -1.42, -0.06, 0.0, 0.22, palette=RIVERSTONE_PALETTE)
    pb.add_box((0.96, -0.74, 0.88), (1.36, 1.28, 1.32), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.010)
    _add_proud_wall_framing(pb, 0.28, 1.64, -1.38, -0.10, 0.20, 1.54, timber_hex=WARM_OAK)
    pb.add_gable_prism("X", 0.28, 1.64, -1.38, -0.10, 1.54, 2.38, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", 0.28, 1.64, -1.38, -0.10, 1.50, 2.40,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=WARM_OAK,
        overhang=0.20, shingle_w=0.22, shingle_h=0.22,
    )
    _add_plank_door(pb, (0.96, -1.38, 0.20), 0.56, 0.96, facing="-Y", frame_hex=WARM_OAK, plank_hex=HONEY_OAK)
    pb.add_shuttered_window(em, (0.28, -0.74, 0.90), 0.38, 0.42, facing="-X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_GREEN, flower_colors=None)

    # Cheerful straw scarecrow guarding the golden wheat!
    pb.add_box((-0.02, 0.42, 0.62), (0.06, 0.06, 1.24), "Mat_Arch_Timber", HONEY_OAK)
    pb.add_box((-0.02, 0.42, 0.92), (0.62, 0.055, 0.055), "Mat_Arch_Timber", HONEY_OAK)
    pb.add_box((-0.02, 0.42, 0.84), (0.26, 0.16, 0.34), "Mat_Arch_Awning", AWNING_BLUE, bevel=0.01)
    pb.add_smooth_ellipsoid((-0.02, 0.42, 1.12), (0.12, 0.12, 0.12), "Mat_Prop_Wheat", WHEAT_GOLD[0], u_segs=8, v_segs=5)
    pb.add_frustum((-0.02, 0.42, 1.20), 0.22, 0.06, 0.14, 8, "Mat_Prop_Wheat", WHEAT_GOLD[2])

    # Stacked sheaves & timber water trough
    _add_wheat_sheaf(pb, 1.48, 0.16, 0.0, 1.05)
    _add_wheat_sheaf(pb, 1.12, 0.20, 0.0, 0.96)
    pb.add_box((0.06, -1.32, 0.18), (0.24, 0.56, 0.26), "Mat_Arch_Timber", HONEY_OAK, bevel=0.010)
    pb.add_box((0.06, -1.32, 0.28), (0.18, 0.48, 0.05), "Mat_Prop_Water", "#46B2C8")

    sockets["light_lantern_01"] = pb.add_lantern(em, (0.34, -1.52, 1.22), scale=0.90)
    sockets["light_window_01"] = (0.14, -0.74, 0.90)
    _add_pavers(pb, [(0.96, -1.68, 0.30, 0.22), (0.48, -1.72, 0.26, 0.18)])

    pb.to_object("WheatFarm_Lv2_Body")
    em.to_object("WheatFarm_Lv2_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wheat_farm_lv2", "building", footprint=(4, 4))


# ===========================================================================
# 5. WHEAT FARM Lv. 3 (4x4 — Signature Trade Nations Stone Windmill!)
# ===========================================================================


def build_wheat_farm_lv3(out_dir: str) -> AssetExportRecord:
    """Signature limestone & cobalt-capped Windmill with bright white `Windmill_Sails` & lush golden wheat!"""
    clear_scene()
    pb = PartBuilder(seed=205)
    sails_pb = PartBuilder(seed=206)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Lush golden wheat fields framing the left & rear of the windmill
    _add_raised_wheat_bed(pb, -0.96, -0.76, 1.42, 1.16, ripe=True)
    _add_raised_wheat_bed(pb, -0.96, 0.72, 1.42, 1.20, ripe=True)
    _add_split_rail_run(pb, (-1.82, 1.56), (0.14, 1.56), posts=4)
    _add_split_rail_run(pb, (-1.82, -1.52), (-1.82, 1.56), posts=4)

    # Tapered dressed pale limestone Windmill tower (center mx = 0.62, my = 0.12)
    mx, my = 0.62, 0.12
    pb.add_frustum((mx, my, 0.21), 1.04, 0.94, 0.42, 12, "Mat_Arch_Stone", LIMESTONE_PALETTE[0])
    pb.add_frustum((mx, my, 1.14), 0.92, 0.78, 1.44, 12, "Mat_Arch_Stone", LIMESTONE_PALETTE[2])
    # Stone cornice ring + crisp ivory timber mill-cap story
    pb.add_frustum((mx, my, 1.90), 0.84, 0.84, 0.12, 12, "Mat_Arch_Stone", LIMESTONE_PALETTE[1])
    pb.add_frustum((mx, my, 2.42), 0.78, 0.72, 0.92, 12, "Mat_Arch_Plaster", IVORY_PLASTER)
    # Warm oak belt & radial timber braces around upper cap
    pb.add_frustum((mx, my, 2.89), 0.78, 0.78, 0.10, 12, "Mat_Arch_Timber", WARM_OAK)

    # Popping cobalt-blue conical shingle roof cap + golden finial!
    for ti in range(4):
        frac = ti / 4.0
        r_bot = 0.90 * (1.0 - frac * 0.76)
        r_top = 0.90 * (1.0 - (frac + 0.25) * 0.76)
        z_t = 3.06 + ti * 0.28
        pb.add_frustum((mx, my, z_t), r_bot, max(0.05, r_top), 0.30, 12, "Mat_Arch_Roof", COBALT_ROOF[ti % len(COBALT_ROOF)])
    pb.add_frustum((mx, my, 4.18), 0.045, 0.02, 0.28, 6, "Mat_Prop_Gold", GOLD_BRASS)

    # Mill doorway, glowing windows & grain sacks
    _add_plank_door(pb, (mx, my - 0.88, 0.06), 0.56, 0.98, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    pb.add_recessed_window(em, (mx + 0.78, my, 1.24), 0.36, 0.42, facing="+X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (mx - 0.76, my, 2.38), 0.34, 0.38, facing="-X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (mx + 0.76, my, 2.38), 0.34, 0.38, facing="+X", frame_hex=WARM_OAK, mullions=True)

    # Windmill timber hub shaft projecting cleanly forward (-Y)
    hub_y = my - 0.94
    hub_z = 2.48
    pb.add_frustum((mx, my - 0.62, hub_z), 0.14, 0.11, 0.46, 10, "Mat_Arch_Timber", WARM_OAK, rot_deg=(90, 0, 0))

    # Separate rotating `Windmill_Sails` object (origin at hub, bright crisp white sails on warm oak lattice!)
    sail_len = 1.28
    sails_pb.add_frustum((0.0, 0.0, 0.0), 0.15, 0.12, 0.18, 10, "Mat_Arch_Timber", DARK_OAK, rot_deg=(90, 0, 0))
    for i in range(4):
        ang = math.radians(i * 90.0 + 28.0)
        ca, sa = math.cos(ang), math.sin(ang)
        # Main oak spar
        sails_pb.add_beam_between((0.0, -0.02, 0.0), (ca * sail_len, -0.02, sa * sail_len), 0.062, "Mat_Arch_Timber", HONEY_OAK)
        # Bright crisp white canvas sail panel (`#F4EFE4`) + crimson trim ribbon!
        perp_x, perp_z = -sa, ca
        s0, s1 = 0.24, sail_len - 0.04
        w_sail = 0.34
        p00 = (ca * s0 + perp_x * 0.04, -0.045, sa * s0 + perp_z * 0.04)
        p10 = (ca * s1 + perp_x * 0.04, -0.045, sa * s1 + perp_z * 0.04)
        p11 = (ca * s1 + perp_x * (0.04 + w_sail), -0.02, sa * s1 + perp_z * (0.04 + w_sail))
        p01 = (ca * s0 + perp_x * (0.04 + w_sail), -0.02, sa * s0 + perp_z * (0.04 + w_sail))
        v_s = [
            p00, p10, p11, p01,
            (p00[0], p00[1] + 0.032, p00[2]),
            (p10[0], p10[1] + 0.032, p10[2]),
            (p11[0], p11[1] + 0.032, p11[2]),
            (p01[0], p01[1] + 0.032, p01[2]),
        ]
        f_s = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        sails_pb.add_solid(v_s, f_s, "Mat_Arch_Awning", SAIL_WHITE)
        # Cross battens for storybook timber lattice detail
        for frac in (0.34, 0.62, 0.88):
            r_cur = s0 + (s1 - s0) * frac
            sails_pb.add_beam_between(
                (ca * r_cur, -0.025, sa * r_cur),
                (ca * r_cur + perp_x * (w_sail + 0.05), -0.01, sa * r_cur + perp_z * (w_sail + 0.05)),
                0.028, "Mat_Arch_Timber", WARM_OAK,
            )

    # Harvested wheat sheaves & flour sacks beside door
    _add_wheat_sheaf(pb, -0.04, -0.96, 0.0, 1.05)
    pb.add_smooth_ellipsoid((1.34, -0.78, 0.22), (0.20, 0.16, 0.24), "Mat_Prop_Sack", CREAM_PLASTER, u_segs=8, v_segs=5)
    pb.add_smooth_ellipsoid((1.58, -0.52, 0.20), (0.18, 0.15, 0.22), "Mat_Prop_Sack", SANDSTONE_WARM := "#E6D7B8", u_segs=8, v_segs=5)
    _ = SANDSTONE_WARM

    sockets["light_lantern_01"] = pb.add_lantern(em, (mx - 0.56, my - 1.02, 1.18), scale=0.94)
    sockets["light_window_01"] = (mx + 0.94, my, 1.24)
    _add_pavers(pb, [(mx, my - 1.24, 0.30, 0.22), (mx - 0.24, my - 1.54, 0.26, 0.20)])

    pb.to_object("WheatFarm_Lv3_Body")
    sails_pb.to_object("Windmill_Sails", location=(mx, hub_y, hub_z), bake_ground_ao=False)
    em.to_object("WheatFarm_Lv3_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "wheat_farm_lv3", "building", footprint=(4, 4))


def build_civic_and_farm_buildings(out_dir: str) -> list[AssetExportRecord]:
    return [
        build_town_hall_t1_primitive(out_dir, stem="town_hall_lv2"),
        build_town_hall_handcrafted(out_dir, stem="town_hall_lv3"),
        build_wheat_farm_lv1_primitive(out_dir, stem="wheat_farm_lv1"),
        build_wheat_farm_lv2(out_dir),
        build_wheat_farm_lv3(out_dir),
    ]
