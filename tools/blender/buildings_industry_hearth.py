"""
Trade Frontier — Industry, Storage & Hearth/Bakery Buildings (`tools/blender/buildings_industry_hearth.py`)

12 Buildings across 4 Core Production & Civic Lines (Lv. 1 -> Lv. 2 -> Lv. 3):
- `lumberjack_camp_lv1..3` (5x5, FOREST): Green/Cream Forester Tent -> Terracotta Saw-Shed -> Crimson Waterwheel Sawmill (`Sawmill_Wheel`)
- `quarry_lv1..3`          (5x5, ROCK):   Clean Limestone Cut & Tripod -> Terracotta Shed & Jib Derrick -> Cobalt Mason Guild & Crane
- `stockpile_lv1..3`       (4x4, GRASS):  Honey-Cedar Open Deck -> Terracotta Timber Pavilion -> Cobalt Guild Warehouse w/ Striped Awning
- `communal_hearth_lv1..3` (3x3, GRASS):  Bright Riverstone Campfire Hearth -> Terracotta Hearth Kitchen -> Crimson Guild Bakery w/ Pretzel Sign
"""

from __future__ import annotations

import math

from buildings import (
    AWNING_BLUE,
    AWNING_CREAM,
    AWNING_GREEN,
    AWNING_RED,
    BRICK_PALETTE,
    CEDAR_PLANK,
    COBALT_ROOF,
    CREAM_PLASTER,
    CRIMSON_ROOF,
    DARK_OAK,
    GOLD_BRASS,
    HONEY_OAK,
    HONEY_ROOF,
    IRON_DARK,
    IVORY_PLASTER,
    LIMESTONE_PALETTE,
    RIVERSTONE_PALETTE,
    SANDSTONE_WARM,
    SHUTTER_BLUE,
    SHUTTER_GREEN,
    SHUTTER_TEAL,
    STEEL_BRIGHT,
    TERRACOTTA_ROOF,
    WARM_OAK,
    WHEAT_GOLD,
    _add_chimney,
    _add_cordwood_stack,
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
    build_bakery_lv1_firepit,
    build_bakery_lv2_cob_oven,
    build_logging_camp_lv1_primitive,
    build_stone_quarry_lv1_primitive,
)


# ---------------------------------------------------------------------------
# Shared Clean Industry Prop Helpers
# ---------------------------------------------------------------------------


def _add_log_pyramid(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0, length: float = 1.05, along_x: bool = True) -> None:
    """Tidy pyramid of peeled golden-pine timber logs."""
    cols = (CEDAR_PLANK, HONEY_OAK, "#C48A54")
    rows = ((0.10, 4), (0.26, 3), (0.41, 2), (0.55, 1))
    idx = 0
    for rz, cnt in rows:
        for i in range(cnt):
            off = (i - (cnt - 1) * 0.5) * 0.19
            if along_x:
                pb.add_round_log((cx - length * 0.5, cy + off, z0 + rz), (cx + length * 0.5, cy + off, z0 + rz), 0.095, "Mat_Prop_Wood", cols[idx % 3])
            else:
                pb.add_round_log((cx + off, cy - length * 0.5, z0 + rz), (cx + off, cy + length * 0.5, z0 + rz), 0.095, "Mat_Prop_Wood", cols[idx % 3])
            idx += 1


def _add_plank_stack(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0, w: float = 1.15, d: float = 0.62) -> None:
    """Crisp stacked milled cedar planks."""
    for li in range(4):
        col = "#D49B62" if li % 2 == 0 else CEDAR_PLANK
        pb.add_box((cx, cy, z0 + 0.06 + li * 0.105), (w, d, 0.085), "Mat_Prop_Wood", col, bevel=0.008)


def _add_ashlar_pallet(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0) -> None:
    """Clean wooden pallet stacked with bright dressed pale limestone blocks."""
    pb.add_box((cx, cy, z0 + 0.05), (0.94, 0.72, 0.10), "Mat_Prop_Wood", HONEY_OAK, bevel=0.008)
    for bi, (ox, oy, oz) in enumerate((
        (-0.22, -0.14, 0.22), (0.22, -0.14, 0.22),
        (-0.22, 0.16, 0.22), (0.22, 0.16, 0.22),
        (-0.08, 0.0, 0.46), (0.26, 0.04, 0.46),
    )):
        pb.add_box(
            (cx + ox, cy + oy, z0 + oz),
            (0.36, 0.26, 0.22),
            "Mat_Arch_Stone",
            LIMESTONE_PALETTE[bi % len(LIMESTONE_PALETTE)],
            bevel=0.012,
        )


def _add_granite_cliff_face(pb: PartBuilder, cx: float, cy: float, w: float, h: float, d: float = 0.92) -> None:
    """Natural chiseled, stepped pale granite/limestone crags with snug organic moss cushions (zero boxy blocks!)."""
    n_cols = max(3, int(round(w / 0.74)))
    cw = w / n_cols
    rng = pb.rng
    for i in range(n_cols):
        px = cx - w * 0.5 + (i + 0.5) * cw + rng.uniform(-0.08, 0.08)
        py = cy + rng.uniform(-0.12, 0.10)
        # Tapered organic stepped height profile (tallest near center/back, natural crags at sides)
        edge_taper = 1.0 - 0.24 * abs((i + 0.5) / n_cols - 0.5) * 2.0
        ch = h * edge_taper * rng.uniform(0.84, 1.10)
        rx = cw * rng.uniform(0.56, 0.68)
        ry = d * rng.uniform(0.46, 0.58)
        col = LIMESTONE_PALETTE[i % len(LIMESTONE_PALETTE)]

        # Main chiseled tapered granite pillar
        pb.add_frustum(
            (px, py, ch * 0.48),
            r_bottom=rx * 1.08,
            r_top=rx * 0.72,
            height=ch * 0.96,
            sides=7,
            mat_name="Mat_Rock_Cliff",
            hex_color=col,
            rot_deg=(rng.uniform(-4, 4), rng.uniform(-4, 4), rng.uniform(0, 360)),
            scale_xy=(1.0, ry / max(0.1, rx)),
            bevel=0.055,
            jitter=0.015,
        )
        # Lower stepped granite bench boulder jutting naturally forward
        sub_h = ch * rng.uniform(0.42, 0.56)
        pb.add_frustum(
            (px + rng.uniform(-0.10, 0.10), py - ry * 0.62, sub_h * 0.48),
            r_bottom=rx * 0.76,
            r_top=rx * 0.58,
            height=sub_h * 0.96,
            sides=7,
            mat_name="Mat_Rock_Cliff",
            hex_color=LIMESTONE_PALETTE[(i + 1) % len(LIMESTONE_PALETTE)],
            rot_deg=(rng.uniform(-3, 3), rng.uniform(-3, 3), rng.uniform(0, 360)),
            scale_xy=(1.0, 0.78),
            bevel=0.04,
            jitter=0.012,
        )
        # Snug irregular spring-emerald moss pad hugging only part of the granite crest
        if i % 2 == 0 or ch > h * 0.85:
            pb.add_smooth_ellipsoid(
                (px + rng.uniform(-0.08, 0.08), py + rng.uniform(-0.06, 0.06), ch * 0.95),
                (rx * 0.66, ry * 0.60, 0.11),
                "Mat_Foliage_Moss",
                "#54A646" if i % 2 == 0 else "#68BD4F",
                u_segs=9,
                v_segs=5,
                wobble=0.10,
                flatten_bottom=0.55,
            )


def _add_wheat_sack_cluster(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0) -> None:
    """Plump warm burlap grain sacks bursting with golden wheat."""
    for ox, oy, sx, sz, col in (
        (-0.20, -0.10, 0.21, 0.28, CREAM_PLASTER),
        (0.18, -0.06, 0.20, 0.26, SANDSTONE_WARM),
        (0.0, 0.18, 0.22, 0.29, CREAM_PLASTER),
    ):
        pb.add_smooth_ellipsoid((cx + ox, cy + oy, z0 + sz * 0.85), (sx, sx * 0.85, sz), "Mat_Prop_Sack", col, u_segs=8, v_segs=5)
        pb.add_frustum((cx + ox, cy + oy, z0 + sz * 1.55), 0.075, 0.11, 0.07, 7, "Mat_Prop_Wheat", WHEAT_GOLD[0])


def _add_bread_loaf_rack(pb: PartBuilder, cx: float, cy: float, z0: float = 0.0) -> None:
    """Cozy bakery wooden stall topped with warm golden loaves & rolls."""
    pb.add_box((cx, cy, z0 + 0.34), (0.86, 0.40, 0.07), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    for lx in (-0.36, 0.36):
        pb.add_box((cx + lx, cy, z0 + 0.17), (0.07, 0.32, 0.34), "Mat_Arch_Timber", WARM_OAK, bevel=0.006)
    for ox, col in ((-0.26, "#E39D46"), (0.0, "#D48835"), (0.26, "#EBB054")):
        pb.add_smooth_ellipsoid((cx + ox, cy, z0 + 0.44), (0.11, 0.085, 0.068), "Mat_Prop_Bread", col, u_segs=8, v_segs=5, flatten_bottom=0.5)


# ===========================================================================
# 1. LUMBERJACK CAMP Lv. 1 (5x5, FOREST — Forester Tent, Chop Block & Sawbuck)
# ===========================================================================


def build_lumberjack_camp_lv1(out_dir: str) -> AssetExportRecord:
    """Clean starter forester camp with crisp forest-green & cream striped canvas tent, sawbuck & logs."""
    clear_scene()
    pb = PartBuilder(seed=301)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Tidy forest-green & cream striped timber tent shelter (ZERO grey tarp!)
    for px, py, h in ((-1.64, 0.12, 1.48), (-0.16, 0.12, 1.48), (-1.64, 1.46, 1.18), (-0.16, 1.46, 1.18)):
        pb.add_box((px, py, h * 0.5), (0.10, 0.10, h), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    pb.add_striped_awning(
        (-0.90, 0.06), 1.72, 1.54, 1.56, 0.36,
        facing="+Y", stripe_a=AWNING_GREEN, stripe_b=AWNING_CREAM, timber_hex=HONEY_OAK, stripes=7,
    )
    _add_wooden_barrel(pb, -1.32, 0.64, 0.0, 0.90)
    _add_wood_crate(pb, -0.58, 0.72, 0.0, 0.36, 12.0)

    # Wide oak chopping block with gleaming steel axe embedded!
    pb.add_frustum((0.46, -0.52, 0.23), 0.34, 0.30, 0.46, 10, "Mat_Prop_Wood", HONEY_OAK)
    pb.add_frustum((0.46, -0.52, 0.46), 0.28, 0.28, 0.03, 10, "Mat_Prop_Wood", "#E0B97C")
    pb.add_beam_between((0.52, -0.52, 0.48), (0.86, -0.44, 0.96), 0.034, "Mat_Prop_Wood", CEDAR_PLANK)
    pb.add_box((0.52, -0.52, 0.54), (0.18, 0.04, 0.14), "Mat_Prop_Iron", STEEL_BRIGHT, rot_deg=(0, 22, 0), bevel=0.006)

    # X-frame timber sawbuck holding a freshly cut log
    for sx in (-1.18, -0.42):
        pb.add_beam_between((sx, -1.06, 0.0), (sx, -0.46, 0.74), 0.065, "Mat_Arch_Timber", WARM_OAK)
        pb.add_beam_between((sx, -0.46, 0.0), (sx, -1.06, 0.74), 0.065, "Mat_Arch_Timber", WARM_OAK)
    pb.add_round_log((-1.42, -0.76, 0.56), (-0.18, -0.76, 0.56), 0.11, "Mat_Prop_Wood", CEDAR_PLANK)

    # Tidy peeled log pyramid & work lantern post
    _add_log_pyramid(pb, 1.18, 0.62, 0.0, length=1.22, along_x=False)
    pb.add_box((1.52, -1.26, 0.86), (0.10, 0.10, 1.72), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    sockets["light_lantern_01"] = pb.add_lantern(em, (1.52, -1.26, 1.82), scale=0.96)
    _add_pavers(pb, [(0.12, -1.36, 0.30, 0.22), (0.68, -1.42, 0.28, 0.20)])

    pb.to_object("LumberjackCamp_Lv1_Body")
    em.to_object("LumberjackCamp_Lv1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "lumberjack_camp_lv1", "building", footprint=(5, 5))


# ===========================================================================
# 2. LUMBERJACK CAMP Lv. 2 (5x5, FOREST — Covered Terracotta Saw-Shed)
# ===========================================================================


def build_lumberjack_camp_lv2(out_dir: str) -> AssetExportRecord:
    """Vibrant cream-and-oak open sawmill shed with rich terracotta shingled roof & timber stacks."""
    clear_scene()
    pb = PartBuilder(seed=302)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Riverstone base & open-fronted timber saw-shed on back-left
    pb.add_stone_plinth(-1.76, 0.62, 0.02, 1.56, 0.0, 0.24, palette=RIVERSTONE_PALETTE)
    # Back and side cream plaster walls + cozy glowing side window
    pb.add_box((-0.57, 1.46, 0.98), (2.28, 0.16, 1.48), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.010)
    pb.add_box((-1.66, 0.78, 0.98), (0.16, 1.44, 1.48), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.010)
    pb.add_shuttered_window(em, (-1.74, 0.78, 1.04), 0.42, 0.44, facing="-X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_GREEN, flower_colors=None)
    # Sturdy front oak support posts
    for px in (-1.66, -0.56, 0.52):
        pb.add_box((px, 0.10, 0.98), (0.12, 0.12, 1.48), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    pb.add_box((-0.57, 0.10, 1.68), (2.32, 0.13, 0.12), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    pb.add_gable_prism("X", -1.70, 0.56, 0.08, 1.50, 1.72, 2.74, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.70, 0.56, 0.08, 1.50, 1.68, 2.76,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=WARM_OAK,
        overhang=0.22, shingle_w=0.24, shingle_h=0.24,
    )

    # Gleaming saw-table inside open shed
    pb.add_box((-0.56, 0.74, 0.62), (1.36, 0.54, 0.10), "Mat_Arch_Timber", HONEY_OAK, bevel=0.008)
    pb.add_frustum((-0.56, 0.74, 0.68), 0.24, 0.24, 0.03, 14, "Mat_Prop_Iron", STEEL_BRIGHT, rot_deg=(90, 0, 0))
    pb.add_round_log((-1.18, 0.74, 0.74), (-0.02, 0.74, 0.74), 0.09, "Mat_Prop_Wood", CEDAR_PLANK)

    # Covered cordwood & plank shed on right with terracotta roof
    for px in (0.94, 1.84):
        for py, h in ((-0.26, 1.32), (1.38, 1.58)):
            pb.add_box((px, py, h * 0.5), (0.09, 0.09, h), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    pb.add_shingle_slope(
        (0.84, -0.38, 1.28), (1.94, -0.38, 1.28),
        (0.84, 1.48, 1.64), (1.94, 1.48, 1.64),
        shingle_palette=TERRACOTTA_ROOF, shingle_w=0.22, shingle_h=0.22,
    )
    _add_log_pyramid(pb, 1.38, 0.60, 0.0, length=1.22, along_x=False)

    # Front sawn plank stack, chop stump & warm lanterns
    _add_plank_stack(pb, -0.96, -1.04, 0.0, w=1.24, d=0.64)
    pb.add_frustum((0.46, -1.08, 0.22), 0.30, 0.27, 0.44, 10, "Mat_Prop_Wood", HONEY_OAK)
    _add_wooden_barrel(pb, 1.42, -1.16, 0.0, 0.88)

    sockets["light_lantern_01"] = pb.add_lantern(em, (0.52, -0.02, 1.52), scale=0.96)
    sockets["light_lantern_02"] = pb.add_lantern(em, (-1.66, -0.02, 1.52), scale=0.92)
    sockets["light_window_01"] = (-1.90, 0.78, 1.04)
    _add_pavers(pb, [(-0.08, -1.44, 0.30, 0.22), (0.48, -1.62, 0.28, 0.20)])

    pb.to_object("LumberjackCamp_Lv2_Body")
    em.to_object("LumberjackCamp_Lv2_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "lumberjack_camp_lv2", "building", footprint=(5, 5))


# ===========================================================================
# 3. LUMBERJACK CAMP Lv. 3 (5x5, FOREST — Crimson Waterwheel Sawmill!)
# ===========================================================================


def build_lumberjack_camp_lv3(out_dir: str) -> AssetExportRecord:
    """Signature Waterwheel Sawmill: pale limestone & ivory millhouse, crimson shingle roof & rotating `Sawmill_Wheel`."""
    clear_scene()
    pb = PartBuilder(seed=303)
    wheel_pb = PartBuilder(seed=304)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Dressed pale limestone ground floor + ivory half-timber upper millhouse
    pb.add_stone_plinth(-1.66, 0.72, -0.32, 1.52, 0.0, 0.84, palette=LIMESTONE_PALETTE)
    pb.add_box((-0.47, 0.60, 1.48), (2.30, 1.76, 1.32), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(
        pb, -1.62, 0.68, -0.28, 1.48, 0.84, 2.14,
        x_posts=(-0.47,), y_posts=(0.60,), timber_hex=WARM_OAK, add_braces=True,
    )

    # Crisp crimson-red shingled gable roof + front dormer!
    pb.add_gable_prism("X", -1.62, 0.68, -0.28, 1.48, 2.14, 3.42, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.62, 0.68, -0.28, 1.48, 2.10, 3.44,
        shingle_palette=CRIMSON_ROOF, timber_hex=WARM_OAK,
        overhang=0.22, shingle_w=0.24, shingle_h=0.26,
    )
    _add_dormer(pb, em, -0.47, -0.22, 2.22, 0.72, 0.62, 0.66, roof_palette=CRIMSON_ROOF)
    _add_chimney(pb, -1.32, 1.24, 0.24, 3.74, w=0.42, d=0.42, palette=BRICK_PALETTE)

    # Mill doorway, shuttered glowing windows & hanging guild signboard
    _add_plank_door(pb, (-0.98, -0.28, 0.14), 0.64, 1.06, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    pb.add_shuttered_window(em, (0.14, -0.28, 1.46), 0.44, 0.48, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_GREEN)
    pb.add_shuttered_window(em, (-1.62, 0.60, 1.46), 0.46, 0.48, facing="-X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_GREEN)
    pb.add_hanging_signboard((-0.18, -0.32, 1.62), facing="-Y", accent_hex=GOLD_BRASS)

    # Stone millrace water trough beside +X wall (with clear cerulean water!)
    pb.add_stone_plinth(0.76, 1.62, -0.36, 1.56, 0.0, 0.34, palette=LIMESTONE_PALETTE)
    pb.add_box((1.19, 0.60, 0.32), (0.64, 1.72, 0.06), "Mat_Prop_Water", "#46B2C8")

    # Separate rotating `Sawmill_Wheel` mounted cleanly on +X mill shaft!
    wx, wy, wz = 1.14, 0.60, 1.18
    pb.add_frustum((0.72, wy, wz), 0.12, 0.12, 0.56, 8, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0, 90, 0))
    wheel_r = 0.88
    n_paddles = 10
    wheel_pb.add_frustum((0.0, 0.0, 0.0), 0.18, 0.18, 0.42, 10, "Mat_Arch_Timber", DARK_OAK, rot_deg=(0, 90, 0))
    for i in range(n_paddles):
        ang = (2.0 * math.pi * i) / n_paddles
        ny, nz = math.cos(ang), math.sin(ang)
        # Paired oak spokes
        for sx in (-0.15, 0.15):
            wheel_pb.add_beam_between((sx, 0.0, 0.0), (sx, ny * wheel_r, nz * wheel_r), 0.045, "Mat_Arch_Timber", WARM_OAK)
        # Rim segment & paddle board
        ang2 = (2.0 * math.pi * (i + 1)) / n_paddles
        ny2, nz2 = math.cos(ang2), math.sin(ang2)
        for sx in (-0.16, 0.16):
            wheel_pb.add_beam_between((sx, ny * wheel_r * 0.84, nz * wheel_r * 0.84), (sx, ny2 * wheel_r * 0.84, nz2 * wheel_r * 0.84), 0.055, "Mat_Arch_Timber", HONEY_OAK)
        wheel_pb.add_box((0.0, ny * wheel_r * 0.92, nz * wheel_r * 0.92), (0.38, 0.16, 0.045), "Mat_Prop_Wood", CEDAR_PLANK, rot_deg=(math.degrees(ang), 0, 0), bevel=0.006)

    # Foreground log chute, stacked lumber & golden log pyramid
    _add_plank_stack(pb, -0.84, -1.24, 0.0, w=1.28, d=0.62)
    _add_log_pyramid(pb, 0.86, -1.24, 0.0, length=1.18, along_x=True)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-1.42, -0.44, 1.32), scale=0.98)
    sockets["light_lantern_02"] = pb.add_lantern(em, (0.58, -0.44, 1.32), scale=0.98)
    sockets["light_window_01"] = (0.14, -0.44, 1.46)
    _add_pavers(pb, [(-0.98, -0.74, 0.30, 0.22), (-0.42, -0.82, 0.26, 0.20)])

    pb.to_object("LumberjackCamp_Lv3_Body")
    wheel_pb.to_object("Sawmill_Wheel", location=(wx, wy, wz), bake_ground_ao=False)
    em.to_object("LumberjackCamp_Lv3_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "lumberjack_camp_lv3", "building", footprint=(5, 5))


# ===========================================================================
# 4. QUARRY Lv. 1 (5x5, ROCK — Clean Pale Limestone Cut & A-Frame Tripod Hoist)
# ===========================================================================


def build_quarry_lv1(out_dir: str) -> AssetExportRecord:
    """Bright pale limestone quarry face with warm honey-oak A-frame tripod hoist & cut stone blocks."""
    clear_scene()
    pb = PartBuilder(seed=305)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Chiseled pale granite/limestone face & stepped quarry bench along rear
    _add_granite_cliff_face(pb, 0.0, 1.32, 3.55, 1.56, d=0.88)
    pb.add_stone_plinth(-1.42, 1.42, 0.28, 1.02, 0.0, 0.34, palette=LIMESTONE_PALETTE)

    # Sturdy honey-oak tripod A-frame hoist lifting a bright cut limestone block!
    apex = (-0.24, -0.18, 2.28)
    for leg in ((-1.18, -0.96, 0.0), (0.72, -0.96, 0.0), (-0.24, 0.72, 0.32)):
        pb.add_beam_between(leg, apex, 0.095, "Mat_Arch_Timber", HONEY_OAK)
    pb.add_frustum((apex[0], apex[1], apex[2] - 0.22), 0.14, 0.14, 0.07, 10, "Mat_Prop_Iron", IRON_DARK, rot_deg=(90, 0, 0))
    pb.add_beam_between((apex[0], apex[1], apex[2] - 0.22), (apex[0], apex[1], 0.96), 0.024, "Mat_Prop_Rope", SANDSTONE_WARM)
    pb.add_box((apex[0], apex[1], 0.72), (0.52, 0.44, 0.42), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.014)

    # Tidy ashlar stone pallet, wooden wheelbarrow & lantern post
    _add_ashlar_pallet(pb, 1.18, -0.96, 0.0)
    pb.add_box((-1.26, -1.24, 0.30), (0.58, 0.42, 0.24), "Mat_Prop_Wood", CEDAR_PLANK, bevel=0.010)
    pb.add_frustum((-0.88, -1.24, 0.16), 0.15, 0.15, 0.06, 10, "Mat_Prop_Wood", WARM_OAK, rot_deg=(90, 0, 0))
    pb.add_box((-1.58, -1.16, 0.86), (0.10, 0.10, 1.72), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    sockets["light_lantern_01"] = pb.add_lantern(em, (-1.58, -1.16, 1.82), scale=0.96)
    _add_pavers(pb, [(0.16, -1.48, 0.32, 0.22), (-0.36, -1.56, 0.28, 0.20)])

    pb.to_object("Quarry_Lv1_Body")
    em.to_object("Quarry_Lv1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "quarry_lv1", "building", footprint=(5, 5))


# ===========================================================================
# 5. QUARRY Lv. 2 (5x5, ROCK — Terraced Quarry, Timber Jib Derrick & Terracotta Shed)
# ===========================================================================


def build_quarry_lv2(out_dir: str) -> AssetExportRecord:
    """Stepped pale limestone quarry wall, warm oak jib derrick hoist & terracotta stonecutter shed."""
    clear_scene()
    pb = PartBuilder(seed=306)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Stepped pale granite/limestone face & working terrace
    _add_granite_cliff_face(pb, 0.12, 1.38, 3.62, 1.92, d=0.92)
    pb.add_stone_plinth(-0.24, 1.74, 0.16, 1.06, 0.0, 0.48, palette=LIMESTONE_PALETTE)

    # Cozy ivory & oak stonecutter shelter w/ rich terracotta roof on left
    pb.add_stone_plinth(-1.76, -0.46, -0.42, 0.94, 0.0, 0.24, palette=RIVERSTONE_PALETTE)
    pb.add_box((-1.11, 0.26, 0.88), (1.22, 1.28, 1.28), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.010)
    _add_proud_wall_framing(pb, -1.72, -0.50, -0.38, 0.90, 0.22, 1.52, timber_hex=WARM_OAK)
    pb.add_gable_prism("X", -1.72, -0.50, -0.38, 0.90, 1.52, 2.28, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.72, -0.50, -0.38, 0.90, 1.48, 2.30,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=WARM_OAK,
        overhang=0.18, shingle_w=0.22, shingle_h=0.22,
    )
    _add_plank_door(pb, (-1.11, -0.38, 0.22), 0.52, 0.94, facing="-Y", frame_hex=WARM_OAK, plank_hex=HONEY_OAK)
    pb.add_recessed_window(em, (-0.50, 0.26, 0.88), 0.36, 0.40, facing="+X", frame_hex=WARM_OAK, mullions=True)

    # Counterweighted timber jib derrick hoist on right!
    mx, my = 0.62, 0.04
    pb.add_stone_plinth(mx - 0.34, mx + 0.34, my - 0.34, my + 0.34, 0.0, 0.46, palette=LIMESTONE_PALETTE)
    pb.add_box((mx, my, 1.62), (0.16, 0.16, 2.42), "Mat_Arch_Timber", WARM_OAK, bevel=0.010)
    boom_tip = (mx + 1.04, my - 0.98, 2.66)
    pb.add_beam_between((mx, my, 1.18), boom_tip, 0.10, "Mat_Arch_Timber", HONEY_OAK)
    pb.add_beam_between((mx, my, 2.74), boom_tip, 0.032, "Mat_Prop_Rope", SANDSTONE_WARM)
    pb.add_beam_between(boom_tip, (boom_tip[0], boom_tip[1], 1.18), 0.024, "Mat_Prop_Rope", SANDSTONE_WARM)
    pb.add_box((boom_tip[0], boom_tip[1], 0.94), (0.50, 0.42, 0.40), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.012)
    # Stone counterweight crate
    pb.add_box((mx - 0.44, my + 0.36, 1.06), (0.44, 0.44, 0.38), "Mat_Prop_Wood", CEDAR_PLANK, bevel=0.010)

    # Dressed limestone pallets & lanterns
    _add_ashlar_pallet(pb, -0.96, -1.26, 0.0)
    _add_ashlar_pallet(pb, 0.36, -1.32, 0.0)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-0.54, -0.52, 1.24), scale=0.96)
    sockets["light_lantern_02"] = pb.add_lantern(em, (mx + 0.16, my - 0.16, 2.42), scale=0.92)
    sockets["light_window_01"] = (-0.36, 0.26, 0.88)
    _add_pavers(pb, [(-1.11, -0.74, 0.28, 0.20), (-0.28, -0.92, 0.28, 0.20)])

    pb.to_object("Quarry_Lv2_Body")
    em.to_object("Quarry_Lv2_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "quarry_lv2", "building", footprint=(5, 5))


# ===========================================================================
# 6. QUARRY Lv. 3 (5x5, ROCK — Master Mason Guild w/ Cobalt Roof & Great Crane)
# ===========================================================================


def build_quarry_lv3(out_dir: str) -> AssetExportRecord:
    """Signature Master Mason Guild & Crane Quarry: limestone cliff arch, cobalt-roofed workshop & great crane."""
    clear_scene()
    pb = PartBuilder(seed=307)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # High pale granite cliff wall with recessed vaulted quarry arch on back-right
    _add_granite_cliff_face(pb, 0.72, 1.40, 2.54, 2.42, d=0.92)
    pb.add_box((0.72, 0.96, 0.64), (0.86, 0.26, 1.12), "Mat_Arch_Stone", IRON_DARK, bevel=0.015)
    pb.add_box((0.72, 0.92, 1.26), (1.06, 0.32, 0.18), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.014)

    # Dressed limestone & ivory Mason Guild House with popping cobalt-blue roof!
    pb.add_stone_plinth(-1.78, -0.16, -0.46, 1.38, 0.0, 0.92, palette=LIMESTONE_PALETTE)
    pb.add_box((-0.97, 0.46, 1.50), (1.56, 1.76, 1.16), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(pb, -1.75, -0.19, -0.42, 1.34, 0.92, 2.08, y_posts=(0.46,), timber_hex=WARM_OAK, add_braces=True)
    pb.add_gable_prism("Y", -1.75, -0.19, -0.42, 1.34, 2.08, 3.12, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "Y", -1.75, -0.19, -0.42, 1.34, 2.04, 3.14,
        shingle_palette=COBALT_ROOF, timber_hex=WARM_OAK,
        overhang=0.20, shingle_w=0.22, shingle_h=0.24,
    )
    _add_plank_door(pb, (-0.97, -0.46, 0.12), 0.58, 0.98, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    pb.add_shuttered_window(em, (-0.97, -0.42, 1.54), 0.44, 0.46, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)
    pb.add_recessed_window(em, (-0.19, 0.46, 1.54), 0.44, 0.46, facing="+X", frame_hex=WARM_OAK, mullions=True)
    _add_chimney(pb, -1.56, 1.12, 0.24, 3.42, w=0.40, d=0.40, palette=LIMESTONE_PALETTE)
    pb.add_hanging_signboard((-0.24, -0.46, 1.48), facing="-Y", accent_hex=GOLD_BRASS)

    # Heavy counterweighted timber Guild Crane hoisting dressed limestone block!
    cx, cy = 0.84, -0.02
    pb.add_stone_plinth(cx - 0.42, cx + 0.42, cy - 0.42, cy + 0.42, 0.0, 0.56, palette=LIMESTONE_PALETTE)
    pb.add_box((cx, cy, 1.94), (0.20, 0.20, 2.94), "Mat_Arch_Timber", WARM_OAK, bevel=0.012)
    tip = (cx + 0.96, cy - 1.12, 3.12)
    back = (cx - 0.58, cy + 0.64, 2.44)
    pb.add_beam_between((cx, cy, 1.52), tip, 0.12, "Mat_Arch_Timber", HONEY_OAK)
    pb.add_beam_between(back, tip, 0.095, "Mat_Arch_Timber", HONEY_OAK)
    pb.add_beam_between((cx, cy, 3.36), tip, 0.036, "Mat_Prop_Iron", IRON_DARK)
    pb.add_beam_between((cx, cy, 3.36), back, 0.036, "Mat_Prop_Iron", IRON_DARK)
    pb.add_box((back[0], back[1], back[2] - 0.34), (0.50, 0.50, 0.46), "Mat_Arch_Stone", LIMESTONE_PALETTE[0], bevel=0.014)
    pb.add_beam_between(tip, (tip[0], tip[1], 1.28), 0.026, "Mat_Prop_Iron", IRON_DARK)
    pb.add_box((tip[0], tip[1], 1.02), (0.56, 0.48, 0.46), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.014)

    # Quarry timber rail & dressed stone flatcar + ashlar pallets
    for rx in (-0.16, 0.36):
        pb.add_beam_between((rx, -1.58, 0.05), (rx, 0.48, 0.05), 0.045, "Mat_Prop_Iron", IRON_DARK)
    pb.add_box((0.10, -1.16, 0.24), (0.64, 0.78, 0.12), "Mat_Prop_Wood", HONEY_OAK, bevel=0.008)
    pb.add_box((0.10, -1.16, 0.48), (0.48, 0.52, 0.34), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.012)
    _add_ashlar_pallet(pb, -1.18, -1.32, 0.0)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-1.56, -0.58, 1.26), scale=0.98)
    sockets["light_lantern_02"] = pb.add_lantern(em, (cx - 0.32, cy - 0.46, 1.56), scale=0.98)
    sockets["light_window_01"] = (-0.97, -0.58, 1.54)
    _add_pavers(pb, [(-0.97, -0.80, 0.30, 0.22), (-0.42, -1.46, 0.28, 0.20)])

    pb.to_object("Quarry_Lv3_Body")
    em.to_object("Quarry_Lv3_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "quarry_lv3", "building", footprint=(5, 5))


# ===========================================================================
# 7. STOCKPILE Lv. 1 (4x4, GRASS — Clean Honey-Cedar Timber Depot Deck)
# ===========================================================================


def build_stockpile_lv1(out_dir: str) -> AssetExportRecord:
    """Tidy honey-timber storage deck with clean honey-cedar sloped canopy sheltering 3 bright resource bays."""
    clear_scene()
    pb = PartBuilder(seed=308)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Raised warm honey-oak plank platform on corner riverstones
    pb.add_box((0.0, 0.04, 0.14), (3.16, 2.76, 0.16), "Mat_Arch_Timber", CEDAR_PLANK, bevel=0.012)
    for cx in (-1.46, 1.46):
        for cy in (-1.22, 1.30):
            pb.add_box((cx, cy, 0.08), (0.28, 0.28, 0.16), "Mat_Arch_Stone", RIVERSTONE_PALETTE[0], bevel=0.010)

    # Clean sloped honey-cedar shingle canopy sheltering rear half of the yard
    for px in (-1.46, 0.0, 1.46):
        pb.add_box((px, 1.26, 0.96), (0.11, 0.11, 1.62), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
        pb.add_box((px, -0.18, 0.82), (0.11, 0.11, 1.34), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    pb.add_shingle_slope(
        (-1.64, -0.34, 1.40), (1.64, -0.34, 1.40),
        (-1.64, 1.44, 1.84), (1.64, 1.44, 1.84),
        shingle_palette=HONEY_ROOF, shingle_w=0.24, shingle_h=0.24,
    )

    # 3 distinct crisp Trade Nations resource bays: Golden Logs, Pale Limestone, Plump Wheat Sacks!
    _add_log_pyramid(pb, -0.96, 0.56, 0.22, length=1.08, along_x=False)
    _add_ashlar_pallet(pb, 0.04, 0.56, 0.22)
    _add_wheat_sack_cluster(pb, 1.02, 0.54, 0.22)
    _add_wood_crate(pb, -0.98, -0.76, 0.22, 0.42, 8.0)
    _add_wooden_barrel(pb, -0.36, -0.84, 0.22, 0.92)
    _add_wooden_barrel(pb, 0.06, -0.80, 0.22, 0.86)

    # Warm handcart parked at front-right
    pb.add_box((0.94, -0.82, 0.42), (0.74, 0.48, 0.22), "Mat_Prop_Wood", HONEY_OAK, bevel=0.010)
    for wy in (-1.10, -0.54):
        pb.add_frustum((0.94, wy, 0.26), 0.18, 0.18, 0.06, 10, "Mat_Prop_Wood", WARM_OAK, rot_deg=(90, 0, 0))

    sockets["light_lantern_01"] = pb.add_lantern(em, (1.46, -0.30, 1.32), scale=0.92)
    _add_pavers(pb, [(0.0, -1.56, 0.34, 0.22), (-0.42, -1.68, 0.28, 0.20)])

    pb.to_object("Stockpile_Lv1_Body")
    em.to_object("Stockpile_Lv1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stockpile_lv1", "building", footprint=(4, 4))


# ===========================================================================
# 8. STOCKPILE Lv. 2 (4x4, GRASS — Ivory & Terracotta Covered Storehouse)
# ===========================================================================


def build_stockpile_lv2(out_dir: str) -> AssetExportRecord:
    """Cozy ivory half-timber covered storehouse pavilion with rich terracotta shingle roof & full bays."""
    clear_scene()
    pb = PartBuilder(seed=309)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Riverstone plinth
    pb.add_stone_plinth(-1.54, 1.54, -1.24, 1.36, 0.0, 0.28, palette=RIVERSTONE_PALETTE)

    # Closed ivory plaster rear loft + open-fronted timber loading bay
    pb.add_box((0.0, 0.56, 1.10), (2.94, 1.48, 1.64), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(
        pb, -1.47, 1.47, -0.18, 1.30, 0.26, 1.92,
        x_posts=(-0.48, 0.48), y_posts=(0.56,), timber_hex=WARM_OAK, add_braces=True,
    )
    # Front pavilion pillars supporting sweeping terracotta roof
    for px in (-1.46, -0.48, 0.48, 1.46):
        pb.add_box((px, -1.16, 1.08), (0.12, 0.12, 1.62), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    pb.add_box((0.0, -1.16, 1.86), (3.04, 0.13, 0.12), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)

    # Rich terracotta shingled gable roof + loft hoist beam
    pb.add_gable_prism("X", -1.47, 1.47, -1.18, 1.30, 1.92, 3.24, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.47, 1.47, -1.18, 1.30, 1.88, 3.26,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=WARM_OAK,
        overhang=0.22, shingle_w=0.24, shingle_h=0.26,
    )
    # Double storehouse doors + side glowing windows
    _add_plank_door(pb, (0.0, -0.18, 0.26), 1.02, 1.24, facing="-Y", double_door=True, frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    pb.add_recessed_window(em, (-1.47, 0.56, 1.18), 0.42, 0.44, facing="-X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (1.47, 0.56, 1.18), 0.42, 0.44, facing="+X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (-1.47, 0.06, 2.34), 0.36, 0.38, facing="-X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (1.47, 0.06, 2.34), 0.36, 0.38, facing="+X", frame_hex=WARM_OAK, mullions=True)

    # Brimming front loading dock bays
    _add_log_pyramid(pb, -0.96, -0.68, 0.28, length=0.78, along_x=False)
    _add_wheat_sack_cluster(pb, 0.96, -0.68, 0.28)
    _add_wood_crate(pb, -0.92, -1.46, 0.0, 0.36, 10.0)
    _add_wooden_barrel(pb, 0.94, -1.46, 0.0, 0.88)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-0.52, -1.28, 1.54), scale=0.94)
    sockets["light_lantern_02"] = pb.add_lantern(em, (0.52, -1.28, 1.54), scale=0.94)
    sockets["light_window_01"] = (-1.62, 0.56, 1.18)
    _add_pavers(pb, [(0.0, -1.54, 0.36, 0.24), (0.0, -1.80, 0.30, 0.20)])

    pb.to_object("Stockpile_Lv2_Body")
    em.to_object("Stockpile_Lv2_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stockpile_lv2", "building", footprint=(4, 4))


# ===========================================================================
# 9. STOCKPILE Lv. 3 (4x4, GRASS — Grand Cobalt Guild Warehouse w/ Striped Awning)
# ===========================================================================


def build_stockpile_lv3(out_dir: str) -> AssetExportRecord:
    """Signature Trade Nations Guild Warehouse: limestone base, ivory loft, cobalt roof, cupola & striped dock awning."""
    clear_scene()
    pb = PartBuilder(seed=310)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Dressed pale limestone ground floor & front loading step
    pb.add_stone_plinth(-1.60, 1.60, -1.06, 1.44, 0.0, 1.24, palette=LIMESTONE_PALETTE)
    pb.add_stone_plinth(-1.54, 1.54, -1.62, -1.04, 0.0, 0.24, palette=LIMESTONE_PALETTE)
    pb.add_box((0.0, 0.19, 1.26), (3.28, 2.58, 0.10), "Mat_Arch_Stone", LIMESTONE_PALETTE[2], bevel=0.012)

    # Crisp ivory half-timber upper loft
    pb.add_box((0.0, 0.19, 1.84), (3.20, 2.50, 1.12), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(
        pb, -1.60, 1.60, -1.06, 1.44, 1.28, 2.40,
        x_posts=(-0.54, 0.54), y_posts=(0.19,), timber_hex=WARM_OAK, add_braces=True,
    )

    # Vibrant popping cobalt-blue shingled roof + central trade cupola w/ golden weathervane!
    pb.add_gable_prism("X", -1.60, 1.60, -1.06, 1.44, 2.40, 3.74, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.60, 1.60, -1.06, 1.44, 2.36, 3.76,
        shingle_palette=COBALT_ROOF, timber_hex=WARM_OAK,
        overhang=0.22, shingle_w=0.24, shingle_h=0.26,
    )
    # Central louvered roof cupola
    pb.add_box((0.0, 0.19, 3.84), (0.68, 0.68, 0.62), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.008)
    pb.add_frustum((0.0, 0.19, 4.42), 0.54, 0.04, 0.56, 4, "Mat_Arch_Roof", COBALT_ROOF[1], rot_deg=(0, 0, 45))
    pb.add_frustum((0.0, 0.19, 4.82), 0.035, 0.02, 0.28, 6, "Mat_Prop_Gold", GOLD_BRASS)

    # Crisp crimson-and-cream striped loading dock awning!
    pb.add_striped_awning(
        (0.0, -1.06), 2.74, 0.68, 1.56, 0.28,
        facing="-Y", stripe_a=AWNING_RED, stripe_b=AWNING_CREAM, timber_hex=WARM_OAK, stripes=9,
    )

    # Grand double warehouse doors, loft pulley beam & glowing windows
    _add_plank_door(pb, (0.0, -1.06, 0.22), 1.06, 1.18, facing="-Y", double_door=True, frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    pb.add_beam_between((0.0, -1.02, 2.24), (0.0, -1.58, 2.24), 0.095, "Mat_Arch_Timber", WARM_OAK)
    pb.add_frustum((0.0, -1.50, 2.10), 0.11, 0.11, 0.06, 10, "Mat_Prop_Iron", IRON_DARK, rot_deg=(0, 90, 0))
    pb.add_shuttered_window(em, (-1.04, -1.06, 1.84), 0.44, 0.48, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)
    pb.add_shuttered_window(em, (1.04, -1.06, 1.84), 0.44, 0.48, facing="-Y", frame_hex=WARM_OAK, shutter_hex=SHUTTER_BLUE)
    pb.add_recessed_window(em, (-1.60, 0.19, 1.84), 0.44, 0.48, facing="-X", frame_hex=WARM_OAK, mullions=True)
    pb.add_recessed_window(em, (1.60, 0.19, 1.84), 0.44, 0.48, facing="+X", frame_hex=WARM_OAK, mullions=True)

    # Dock cargo: crates, barrels & golden wheat sacks
    _add_wood_crate(pb, -1.12, -1.36, 0.24, 0.40, 6.0)
    _add_wooden_barrel(pb, -0.68, -1.36, 0.24, 0.86)
    _add_wheat_sack_cluster(pb, 1.04, -1.34, 0.24)
    pb.add_hanging_signboard((1.50, -0.62, 1.48), facing="+X", accent_hex=GOLD_BRASS)

    sockets["light_lantern_01"] = pb.add_lantern(em, (-1.28, -1.24, 1.48), scale=0.96)
    sockets["light_lantern_02"] = pb.add_lantern(em, (1.28, -1.24, 1.48), scale=0.96)
    sockets["light_window_01"] = (-1.04, -1.22, 1.84)
    sockets["light_window_02"] = (1.04, -1.22, 1.84)
    _add_pavers(pb, [(0.0, -1.72, 0.32, 0.20), (-0.40, -1.78, 0.24, 0.16)])

    pb.to_object("Stockpile_Lv3_Body")
    em.to_object("Stockpile_Lv3_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "stockpile_lv3", "building", footprint=(4, 4))


# ===========================================================================
# 10. COMMUNAL HEARTH Lv. 1 (3x3, GRASS — Bright Open Stone Campfire Hearth)
# ===========================================================================


def build_communal_hearth_lv1(out_dir: str) -> AssetExportRecord:
    """Clean pale riverstone village campfire hearth with bright crackling embers, iron kettle & bread table."""
    clear_scene()
    pb = PartBuilder(seed=311)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Clean circular pale riverstone hearth ring
    n_stones = 10
    for i in range(n_stones):
        ang = (2.0 * math.pi * i) / n_stones
        pb.add_smooth_ellipsoid(
            (math.cos(ang) * 0.56, math.sin(ang) * 0.56 + 0.08, 0.14),
            (0.20, 0.17, 0.15),
            "Mat_Arch_Stone",
            RIVERSTONE_PALETTE[i % len(RIVERSTONE_PALETTE)],
            u_segs=8,
            v_segs=5,
            wobble=0.08,
            flatten_bottom=0.5,
        )

    # Bright crackling glowing fire bed & oak logs + iron tripod soup kettle!
    pb.add_round_log((-0.30, -0.06, 0.12), (0.30, 0.22, 0.16), 0.055, "Mat_Prop_Wood", WARM_OAK)
    pb.add_round_log((-0.26, 0.24, 0.12), (0.28, -0.08, 0.16), 0.055, "Mat_Prop_Wood", HONEY_OAK)
    em.add_tapered_prism((0.0, 0.08, 0.22), 0.30, 0.14, 0.28, 7, "Emissive_Hearth")
    em.add_tapered_prism((0.0, 0.08, 0.42), 0.14, 0.02, 0.18, 6, "Emissive_Hearth")

    apex = (0.0, 0.08, 1.34)
    for ang_deg in (30, 150, 270):
        a = math.radians(ang_deg)
        pb.add_beam_between((math.cos(a) * 0.62, math.sin(a) * 0.62 + 0.08, 0.04), apex, 0.048, "Mat_Arch_Timber", HONEY_OAK)
    pb.add_beam_between(apex, (0.0, 0.08, 0.78), 0.022, "Mat_Prop_Iron", IRON_DARK)
    pb.add_smooth_ellipsoid((0.0, 0.08, 0.62), (0.24, 0.24, 0.20), "Mat_Prop_Iron", IRON_DARK, u_segs=10, v_segs=6)

    # Cozy golden-bread serving bench, split-log seating & firewood stack
    _add_bread_loaf_rack(pb, -0.78, -0.78, 0.0)
    pb.add_box((0.76, -0.76, 0.24), (0.76, 0.26, 0.08), "Mat_Arch_Timber", CEDAR_PLANK, rot_deg=(0, 0, -24), bevel=0.008)
    _add_cordwood_stack(pb, 0.94, 0.72, 0.0, along_x=False)
    _add_wooden_barrel(pb, -0.96, 0.68, 0.0, 0.84)

    # Warm corner lantern post
    pb.add_box((-1.14, -0.14, 0.72), (0.085, 0.085, 1.44), "Mat_Arch_Timber", WARM_OAK, bevel=0.008)
    sockets["light_hearth_01"] = (0.0, 0.08, 0.44)
    sockets["light_lantern_01"] = pb.add_lantern(em, (-1.14, -0.14, 1.52), scale=0.88)
    _add_pavers(pb, [(0.0, -0.96, 0.28, 0.20), (0.0, -1.26, 0.26, 0.18)])

    pb.to_object("CommunalHearth_Lv1_Body")
    em.to_object("CommunalHearth_Lv1_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "communal_hearth_lv1", "building", footprint=(3, 3))


# ===========================================================================
# 11. COMMUNAL HEARTH Lv. 2 (3x3, GRASS — Terracotta Hearth Kitchen w/ Striped Awning)
# ===========================================================================


def build_communal_hearth_lv2(out_dir: str) -> AssetExportRecord:
    """Charming ivory half-timber hearth kitchen with terracotta roof, striped red-and-cream awning & glowing oven."""
    clear_scene()
    pb = PartBuilder(seed=312)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Riverstone plinth & crisp ivory half-timber kitchen body
    pb.add_stone_plinth(-1.08, 0.92, -0.82, 0.98, 0.0, 0.28, palette=RIVERSTONE_PALETTE)
    pb.add_box((-0.08, 0.08, 0.94), (1.92, 1.72, 1.32), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(pb, -1.04, 0.88, -0.78, 0.94, 0.26, 1.60, x_posts=(-0.08,), timber_hex=WARM_OAK, add_braces=True)

    # Rich terracotta shingled gable roof
    pb.add_gable_prism("X", -1.04, 0.88, -0.78, 0.94, 1.60, 2.74, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.04, 0.88, -0.78, 0.94, 1.56, 2.76,
        shingle_palette=TERRACOTTA_ROOF, timber_hex=WARM_OAK,
        overhang=0.20, shingle_w=0.22, shingle_h=0.24,
    )

    # Prominent warm terracotta-brick bake oven & tall chimney on +X side with glowing hearth fire!
    pb.add_box((1.06, 0.14, 0.56), (0.64, 0.88, 0.92), "Mat_Arch_Brick", BRICK_PALETTE[0], bevel=0.016)
    pb.add_smooth_ellipsoid((1.06, 0.14, 1.02), (0.34, 0.42, 0.26), "Mat_Arch_Brick", BRICK_PALETTE[2], u_segs=10, v_segs=6, flatten_bottom=0.5)
    em.add_box((1.06, -0.30, 0.56), (0.32, 0.12, 0.30), "Emissive_Hearth")
    _add_chimney(pb, 0.94, 0.54, 0.92, 3.16, w=0.42, d=0.42, palette=BRICK_PALETTE)

    # Cheerful red-and-cream striped shop awning over the golden bread counter!
    pb.add_striped_awning(
        (0.28, -0.78), 1.12, 0.58, 1.38, 0.24,
        facing="-Y", stripe_a=AWNING_RED, stripe_b=AWNING_CREAM, timber_hex=WARM_OAK, stripes=5,
    )
    _add_bread_loaf_rack(pb, 0.30, -1.04, 0.0)

    # Entry door & warm glowing kitchen windows
    _add_plank_door(pb, (-0.54, -0.78, 0.26), 0.52, 0.94, facing="-Y", frame_hex=WARM_OAK, plank_hex=HONEY_OAK)
    pb.add_recessed_window(em, (0.30, -0.78, 0.88), 0.52, 0.40, facing="-Y", frame_hex=WARM_OAK, mullions=True)
    pb.add_shuttered_window(em, (-1.04, 0.08, 0.90), 0.42, 0.44, facing="-X", frame_hex=WARM_OAK, shutter_hex=SHUTTER_TEAL)

    sockets["light_hearth_01"] = (1.06, -0.44, 0.58)
    sockets["light_lantern_01"] = pb.add_lantern(em, (-0.96, -0.96, 1.24), scale=0.90)
    sockets["light_window_01"] = (0.30, -0.94, 0.88)
    _add_pavers(pb, [(-0.54, -1.12, 0.26, 0.18), (-0.12, -1.26, 0.22, 0.16)])

    pb.to_object("CommunalHearth_Lv2_Body")
    em.to_object("CommunalHearth_Lv2_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "communal_hearth_lv2", "building", footprint=(3, 3))


# ===========================================================================
# 12. COMMUNAL HEARTH Lv. 3 (3x3, GRASS — Signature Crimson Guild Bakery!)
# ===========================================================================


def build_communal_hearth_lv3(out_dir: str) -> AssetExportRecord:
    """Signature Trade Nations Guild Bakery: limestone & ivory craft, crisp crimson roof, dormer, pretzel sign & glowing oven."""
    clear_scene()
    pb = PartBuilder(seed=313)
    em = EmissiveBuilder()
    sockets: dict[str, tuple[float, float, float]] = {}

    # Dressed pale limestone lower wall + crisp ivory half-timber upper bakery
    pb.add_stone_plinth(-1.12, 0.86, -0.86, 1.00, 0.0, 0.96, palette=LIMESTONE_PALETTE)
    pb.add_box((-0.13, 0.07, 1.50), (1.94, 1.82, 1.08), "Mat_Arch_Plaster", IVORY_PLASTER, bevel=0.012)
    _add_proud_wall_framing(pb, -1.10, 0.84, -0.84, 0.98, 0.96, 2.04, x_posts=(-0.13,), timber_hex=WARM_OAK, add_braces=True)

    # Crisp crimson-red shingled gable roof + gabled dormer!
    pb.add_gable_prism("X", -1.10, 0.84, -0.84, 0.98, 2.04, 3.24, "Mat_Arch_Plaster", IVORY_PLASTER)
    pb.add_gable_roof(
        "X", -1.10, 0.84, -0.84, 0.98, 2.00, 3.26,
        shingle_palette=CRIMSON_ROOF, timber_hex=WARM_OAK,
        overhang=0.22, shingle_w=0.22, shingle_h=0.24,
    )
    _add_dormer(pb, em, -0.14, -0.80, 2.12, 0.68, 0.58, 0.62, roof_palette=CRIMSON_ROOF)

    # Grand glowing terracotta-brick Bakery oven & corbelled brick chimney on +X side!
    pb.add_box((1.06, 0.14, 0.62), (0.68, 0.96, 1.04), "Mat_Arch_Brick", BRICK_PALETTE[0], bevel=0.016)
    pb.add_smooth_ellipsoid((1.06, 0.14, 1.14), (0.36, 0.46, 0.30), "Mat_Arch_Brick", BRICK_PALETTE[2], u_segs=10, v_segs=6, flatten_bottom=0.5)
    em.add_box((1.06, -0.34, 0.60), (0.36, 0.14, 0.34), "Emissive_Hearth")
    _add_chimney(pb, 0.92, 0.62, 1.04, 3.68, w=0.44, d=0.44, palette=BRICK_PALETTE)

    # Crisp red-and-cream striped bakery awning & golden loaf display stall!
    pb.add_striped_awning(
        (0.24, -0.86), 1.16, 0.54, 1.44, 0.24,
        facing="-Y", stripe_a=AWNING_RED, stripe_b=AWNING_CREAM, timber_hex=WARM_OAK, stripes=5,
    )
    _add_bread_loaf_rack(pb, 0.26, -1.06, 0.0)

    # Hanging golden pretzel guild signboard!
    pb.add_hanging_signboard((-0.14, -0.86, 1.62), facing="-Y", accent_hex=GOLD_BRASS)

    # Bakery entrance & glowing shuttered windows
    _add_plank_door(pb, (-0.60, -0.86, 0.12), 0.56, 0.98, facing="-Y", frame_hex=DARK_OAK, plank_hex=HONEY_OAK)
    pb.add_recessed_window(em, (0.26, -0.86, 0.80), 0.56, 0.44, facing="-Y", frame_hex=DARK_OAK, mullions=True)
    pb.add_shuttered_window(em, (-1.10, 0.07, 1.50), 0.44, 0.48, facing="-X", frame_hex=WARM_OAK, shutter_hex=AWNING_RED)

    sockets["light_hearth_01"] = (1.06, -0.48, 0.62)
    sockets["light_lantern_01"] = pb.add_lantern(em, (-1.02, -1.04, 1.28), scale=0.94)
    sockets["light_lantern_02"] = pb.add_lantern(em, (0.76, -1.04, 1.28), scale=0.92)
    sockets["light_window_01"] = (0.26, -1.02, 0.80)
    _add_pavers(pb, [(-0.60, -1.14, 0.24, 0.16), (-0.18, -1.24, 0.22, 0.14)])

    pb.to_object("CommunalHearth_Lv3_Body")
    em.to_object("CommunalHearth_Lv3_Emissive")
    add_light_sockets(sockets)
    return export_glb_and_record(out_dir, "communal_hearth_lv3", "building", footprint=(3, 3))


def build_industry_and_hearth_buildings(out_dir: str) -> list[AssetExportRecord]:
    return [
        build_logging_camp_lv1_primitive(out_dir, stem="lumberjack_camp_lv1"),
        build_lumberjack_camp_lv2(out_dir),
        build_lumberjack_camp_lv3(out_dir),
        build_stone_quarry_lv1_primitive(out_dir, stem="quarry_lv1"),
        build_quarry_lv2(out_dir),
        build_quarry_lv3(out_dir),
        build_stockpile_lv1(out_dir),
        build_stockpile_lv2(out_dir),
        build_stockpile_lv3(out_dir),
        build_bakery_lv1_firepit(out_dir, stem="communal_hearth_lv1"),
        build_bakery_lv2_cob_oven(out_dir, stem="communal_hearth_lv2"),
        build_communal_hearth_lv3(out_dir),
    ]
