"""
Trade Frontier — Complete Master Asset Factory (`tools/blender/build_v01.py`)

Usage:
    blender --background --python tools/blender/build_v01.py

Exports all 78 `.glb` models + `manifest.json` into `public/assets/models/`:
- 21 Buildings (7 core types x Lv.1-3)
- 16 Growing Trees (4 species x 4 stages)
- 11 Flora & Environment Props
- 9 Scaffolds, Organic Paths, Fences & Stone Walls
- 5 Articulated Peaceful Wildlife
- 10 Articulated 12-Node Villager Roles + 3 Visible Carry Load Props + 3 Swappable Clearer Tools
"""

from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import fnmatch
import json
import os
import struct
import time

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

from scaffolds_paths import (
    build_path_dirt,
    build_path_stone,
    build_scaffold_3x3,
    build_scaffold_4x4,
    build_scaffold_5x5,
)
from active_play_props import (
    build_forage_berries,
    build_forage_branch,
    build_forage_pebbles,
    build_merchant_wagon,
)
from pond_props import (
    build_pond_driftwood,
    build_pond_lily_leaf,
    build_pond_shore_rocks,
)
from props_wildlife_chars import (
    build_bush_berry,
    build_bush_fern,
    build_lantern_post,
    build_lily_pad,
    build_reed_clump,
    build_rock_slab_a,
    build_rock_slab_b,
    build_stepping_stones,
    build_survey_cairn,
    build_survey_stake,
    build_wildflower_clump,
    build_wildlife_bird,
    build_wildlife_deer,
    build_wildlife_duck_hen,
    build_wildlife_duck_mallard,
    build_wildlife_rabbit,
)
from rim_base_plots import build_rim_base_plots
from subunit_props_obstacles import build_subunit_props_obstacles
from tier5_civic_housing import build_tier5_civic_housing
from tier5_farms_pasture import build_tier5_farms_pasture
from tier5_rim_extractors import build_tier5_rim_extractors
from tier5_storages_carries import build_tier5_storages_carries
from tier5_workshops import build_tier5_workshops
from trees import build_all_trees
from v1_artisan_workshops import build_batch4_workshops
from v1_farms_and_crops import build_v1_farms_and_crops
from v1_livestock import build_batch3_livestock
from v1_storages import build_v1_storages
from v1_trade_chars_carries import build_batch5_trade_chars_carries
from v1_villagers_overhaul import (
    OVERHAULED_TOOL_STEMS,
    OVERHAULED_VILLAGER_STEMS,
    build_v1_villagers_overhaul,
)
from kit import (
    AssetExportRecord,
    EMISSIVE_MAT_COLORS,
    VALID_MAT_PREFIXES,
    write_manifest,
)

BUILDING_TYPES_5TIER = (
    "town_hall",
    "cottage",
    "wheat_farm",
    "farm_plot",
    "logging_camp",
    "stone_quarry",
    "wood_storage",
    "stone_storage",
    "wheat_storage",
    "granary_barn",
    "bakery",
    "sheep_pasture",
    "chicken_coop",
    "cow_pasture",
    "pig_pen",
    "sawmill",
    "stonemason",
    "windmill",
    "smokehouse",
    "dairy",
    "loom",
)

FARM_LEVEL_STEMS = tuple(f"farm_plot_lv{lv}" for lv in range(1, 11))

CROP_SPECIES = ("wheat", "carrot", "corn", "potato", "cabbage", "pumpkin")
CROP_STEMS = tuple(f"crop_{sp}_s{st}" for sp in CROP_SPECIES for st in (1, 2, 3))

PRODUCER_WORKSHOP_STEMS = tuple(
    f"{bt}_t{t}"
    for bt in (
        "wheat_farm",
        "farm_plot",
        "logging_camp",
        "stone_quarry",
        "wood_storage",
        "stone_storage",
        "wheat_storage",
        "granary_barn",
        "bakery",
        "sheep_pasture",
        "chicken_coop",
        "cow_pasture",
        "pig_pen",
        "sawmill",
        "stonemason",
        "windmill",
        "smokehouse",
        "dairy",
        "loom",
    )
    for t in range(1, 6)
) + FARM_LEVEL_STEMS

DUAL_STORAGE_STEMS = tuple(
    f"{bt}_t{t}"
    for bt in ("wood_storage", "stone_storage", "wheat_storage", "granary_barn")
    for t in range(1, 6)
)

EXPECTED_FARM_BED_COUNTS: dict[str, int] = {
    "farm_plot_lv1": 1,
    "farm_plot_lv2": 2,
    "farm_plot_lv3": 2,
    "farm_plot_lv4": 3,
    "farm_plot_lv5": 4,
    "farm_plot_lv6": 5,
    "farm_plot_lv7": 6,
    "farm_plot_lv8": 7,
    "farm_plot_lv9": 8,
    "farm_plot_lv10": 8,
    "farm_plot_t1": 1,
    "farm_plot_t2": 2,
    "farm_plot_t3": 4,
    "farm_plot_t4": 6,
    "farm_plot_t5": 6,
}

EXPECTED_ASSET_STEMS = [
    # 105 Standalone 5-Tier Buildings (21 types x t1..t5, preserving legacy wheat_farm & wheat_storage)
    *[f"{bt}_t{t}" for bt in BUILDING_TYPES_5TIER for t in range(1, 6)],
    # 10 Individual Level Open-Air Farm Plots (farm_plot_lv1..lv10)
    *FARM_LEVEL_STEMS,
    # 18 Modular Basic Food Crops (6 crops x 3 growth stages)
    *CROP_STEMS,
    # 16 Growing Trees
    "tree_oak_sapling",
    "tree_oak_young",
    "tree_oak_mature",
    "tree_oak_ancient",
    "tree_pine_sapling",
    "tree_pine_young",
    "tree_pine_mature",
    "tree_pine_ancient",
    "tree_birch_sapling",
    "tree_birch_young",
    "tree_birch_mature",
    "tree_birch_ancient",
    "tree_willow_sapling",
    "tree_willow_young",
    "tree_willow_mature",
    "tree_willow_ancient",
    # 16 Flora & Environment Props
    "rock_slab_a",
    "rock_slab_b",
    "rim_forest_base",
    "rim_rock_base",
    "bush_berry",
    "bush_fern",
    "stepping_stones",
    "lantern_post",
    "reed_clump",
    "lily_pad",
    "pond_shore_rocks",
    "pond_lily_leaf",
    "pond_driftwood",
    "wildflower_clump",
    "survey_stake",
    "survey_cairn",
    # 7 Scaffolds & Organic Paths
    "scaffold_3x3",
    "scaffold_4x4",
    "scaffold_5x5",
    "scaffold_6x6",
    "scaffold_7x7",
    "path_dirt",
    "path_stone",
    # 16 Subunit Borders, Rotatable Gates/Benches, Lighting & Wild Obstacles
    "wood_fence",
    "wood_fence_arm",
    "stone_wall",
    "stone_wall_arm",
    "trimmed_hedge",
    "trimmed_hedge_arm",
    "wood_torch",
    "street_lamp",
    "wood_gate",
    "stone_gate",
    "stone_arch_gate",
    "wood_bench",
    "obstacle_brambles",
    "obstacle_field_stone",
    "obstacle_dense_shrub",
    "obstacle_mossy_boulder",
    # 9 Active-Play, Town Well, World Trade & Fishing Landmarks / Props
    "town_well",
    "prop_water_barrel",
    "merchant_wagon",
    "forage_berries",
    "forage_branch",
    "forage_pebbles",
    "frontier_market_stall",
    "coastal_trade_pier",
    "trade_boat",
    "prop_fishing_bobber",
    # 13 Articulated Peaceful Wildlife & Livestock Animals
    "wildlife_duck_mallard",
    "wildlife_duck_hen",
    "wildlife_deer",
    "wildlife_rabbit",
    "wildlife_bird",
    "wildlife_sheep",
    "livestock_chicken",
    "livestock_chick",
    "livestock_lamb",
    "livestock_cow",
    "livestock_calf",
    "livestock_pig",
    "livestock_piglet",
    # 41 Villager Roles & Townsfolk Variants + 18 Canonical Carry Props + 7 Swappable Tools
    "villager_mayor",
    "villager_idle",
    "villager_lumberjack",
    "villager_lumberjack_b",
    "villager_lumberjack_c",
    "villager_farmer",
    "villager_farmer_b",
    "villager_farmer_c",
    "villager_miner",
    "villager_miner_b",
    "villager_miner_c",
    "villager_hauler",
    "villager_hauler_b",
    "villager_hauler_c",
    "villager_baker",
    "villager_baker_b",
    "villager_shepherd",
    "villager_shepherd_b",
    "villager_sawyer",
    "villager_sawyer_b",
    "villager_stonemason",
    "villager_stonemason_b",
    "villager_miller",
    "villager_miller_b",
    "villager_cook",
    "villager_cook_b",
    "villager_dairyman",
    "villager_dairyman_b",
    "villager_weaver",
    "villager_weaver_b",
    "villager_rancher",
    "villager_rancher_b",
    "villager_townsfolk_b",
    "villager_townsfolk_c",
    "villager_townsfolk_d",
    "villager_townsfolk_e",
    "villager_townsfolk_f",
    "villager_townsfolk_g",
    "villager_townsfolk_h",
    "villager_builder",
    "villager_builder_b",
    "carry_wood",
    "carry_stone",
    "carry_wheat",
    "carry_milled_lumber",
    "carry_cut_stone",
    "carry_wool",
    "carry_food",
    "carry_crop_crate",
    "carry_flour_sack",
    "carry_feed_sack",
    "carry_eggs_basket",
    "carry_milk_churn",
    "carry_meat_crate",
    "carry_dairy_crate",
    "carry_cloth_bolt",
    "carry_woodcraft",
    "carry_stonework",
    "carry_fish_basket",
    "tool_axe",
    "tool_pickaxe",
    "tool_shovel",
    "tool_watering_can",
    "tool_water_bucket",
    "tool_fishing_rod",
    "tool_hammer",
]

VILLAGER_12_NODES = (
    "Hips",
    "Body",
    "Head",
    "Arm_L",
    "Forearm_L",
    "Arm_R",
    "Forearm_R",
    "Tool_Socket",
    "Leg_L",
    "Shin_L",
    "Leg_R",
    "Shin_R",
)

VILLAGER_REQUIRED_NODES = VILLAGER_12_NODES + ("Carry_Socket",)

VILLAGER_REQUIRED_EDGES: tuple[tuple[str, str], ...] = (
    ("Hips", "Body"),
    ("Hips", "Leg_L"),
    ("Hips", "Leg_R"),
    ("Body", "Head"),
    ("Body", "Carry_Socket"),
    ("Body", "Arm_L"),
    ("Body", "Arm_R"),
    ("Arm_L", "Forearm_L"),
    ("Arm_R", "Forearm_R"),
    ("Forearm_R", "Tool_Socket"),
    ("Leg_L", "Shin_L"),
    ("Leg_R", "Shin_R"),
)

VILLAGER_EXPECTED_TRANSLATIONS_YUP: dict[str, tuple[float, float, float]] = {
    "Hips": (0.0, 0.56, 0.0),
    "Body": (0.0, 0.0, 0.0),
    "Head": (0.0, 0.47, 0.0),
    "Carry_Socket": (0.0, 0.24, 0.28),
    "Arm_L": (0.215, 0.40, 0.0),
    "Forearm_L": (0.0, -0.18, 0.0),
    "Arm_R": (-0.215, 0.40, 0.0),
    "Forearm_R": (0.0, -0.18, 0.0),
    "Tool_Socket": (0.0, -0.175, 0.02),
    "Leg_L": (0.095, 0.0, 0.0),
    "Shin_L": (0.0, -0.28, 0.0),
    "Leg_R": (-0.095, 0.0, 0.0),
    "Shin_R": (0.0, -0.28, 0.0),
}

VILLAGER_MAX_BYTES = 180 * 1024
VILLAGER_MAX_TRIS = 3000

WILDLIFE_REQUIRED_NODES: dict[str, tuple[str, ...]] = {
    "wildlife_duck_mallard": ("Body", "Head", "Wing_L", "Wing_R"),
    "wildlife_duck_hen": ("Body", "Head", "Wing_L", "Wing_R"),
    "wildlife_deer": ("Body", "HeadNeck", "Head", "Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR"),
    "wildlife_rabbit": ("Body", "Head", "Ear_L", "Ear_R"),
    "wildlife_bird": ("Body", "Head", "Tail", "Wing_L", "WingTip_L", "Wing_R", "WingTip_R"),
    "wildlife_sheep": ("Body", "Head", "Ear_L", "Ear_R", "Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR"),
    "livestock_chicken": ("Body", "Head", "Wing_L", "Wing_R", "Leg_L", "Leg_R", "Tail"),
    "livestock_chick": ("Body", "Head", "Wing_L", "Wing_R", "Leg_L", "Leg_R", "Tail"),
    "livestock_lamb": ("Body", "Head", "Ear_L", "Ear_R", "Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR"),
    "livestock_cow": ("Body", "Head", "Ear_L", "Ear_R", "Tail", "Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR"),
    "livestock_calf": ("Body", "Head", "Ear_L", "Ear_R", "Tail", "Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR"),
    "livestock_pig": ("Body", "Head", "Ear_L", "Ear_R", "Tail", "Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR"),
    "livestock_piglet": ("Body", "Head", "Ear_L", "Ear_R", "Tail", "Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR"),
}


def _parse_glb_json(filepath: str) -> dict:
    with open(filepath, "rb") as fh:
        magic, version, _total_len = struct.unpack("<4sII", fh.read(12))
        if magic != b"glTF" or version != 2:
            raise AssertionError(f"{filepath}: Invalid GLB header ({magic!r}, v{version})")
        chunk_len, chunk_type = struct.unpack("<I4s", fh.read(8))
        if chunk_type != b"JSON":
            raise AssertionError(f"{filepath}: Expected JSON chunk first")
        raw_json = fh.read(chunk_len)
        return json.loads(raw_json.decode("utf-8"))


def verify_v01_library(out_dir: str, records: list[AssetExportRecord]) -> None:
    expected_count = len(EXPECTED_ASSET_STEMS)
    rec_map = {r.stem: r for r in records}
    missing = [s for s in EXPECTED_ASSET_STEMS if s not in rec_map]
    extra = [s for s in rec_map if s not in EXPECTED_ASSET_STEMS]
    if missing or extra or len(records) != expected_count:
        raise AssertionError(
            f"Expected exact {expected_count} assets! missing={missing}, extra={extra}, count={len(records)}"
        )

    allowed_prefixes = VALID_MAT_PREFIXES + tuple(EMISSIVE_MAT_COLORS.keys())

    for stem in EXPECTED_ASSET_STEMS:
        rec = rec_map[stem]
        glb_path = os.path.join(out_dir, rec.file)
        if not os.path.isfile(glb_path) or os.path.getsize(glb_path) < 256:
            raise AssertionError(f"{stem}: Missing or tiny GLB at {glb_path}")

        gltf = _parse_glb_json(glb_path)
        gltf_mats = [m["name"] for m in gltf.get("materials", [])]
        for mname in gltf_mats:
            if not mname.startswith(allowed_prefixes):
                raise AssertionError(f"{stem}: Illegal material name '{mname}'")

        for mesh_def in gltf.get("meshes", []):
            for prim in mesh_def.get("primitives", []):
                attrs = prim.get("attributes", {})
                mat_i = prim.get("material")
                mname = gltf_mats[mat_i] if mat_i is not None else ""
                if "POSITION" not in attrs or "NORMAL" not in attrs:
                    raise AssertionError(f"{stem}: Missing POSITION/NORMAL on '{mname}'")
                if not mname.startswith("Emissive_") and "COLOR_0" not in attrs:
                    raise AssertionError(f"{stem}: Missing COLOR_0 attribute on '{mname}'")

        nodes_list = gltf.get("nodes", [])
        node_map = {n.get("name"): n for n in nodes_list}

        # Ground contact audit (elevated fence/wall arms, grip-centered tools, and bank-embedded pond shore rocks)
        min_y = rec.bbox_three_yup["min"][1]
        if not stem.endswith("_arm") and rec.category != "tool":
            min_allowed = -0.09 if stem == "pond_shore_rocks" else -0.06
            if min_y < min_allowed or min_y > 0.08:
                raise AssertionError(
                    f"{stem}: Ungrounded Three.js min_y={min_y} (bbox={rec.bbox_three_yup})"
                )

        if rec.category == "building":
            half_x = rec.footprint[0] * 0.5
            half_z = rec.footprint[1] * 0.5
            bmin = rec.bbox_three_yup["min"]
            bmax = rec.bbox_three_yup["max"]
            # Allow slight 0.04u bevel margin (and Windmill_Sails rotor projection up to ±2.45u on [4, 4])
            margin = 0.46 if stem.startswith("windmill_") else 0.04
            if (
                bmin[0] < -half_x - margin
                or bmax[0] > half_x + margin
                or bmin[2] < -half_z - margin
                or bmax[2] > half_z + margin
            ):
                raise AssertionError(
                    f"{stem}: Exceeds {rec.footprint} plot bounds! bbox={rec.bbox_three_yup}"
                )
            bare_t1_storage = stem in (
                "wood_storage_t1",
                "stone_storage_t1",
                "wheat_storage_t1",
                "granary_barn_t1",
            )
            if not bare_t1_storage:
                if "light_lantern_01" not in node_map:
                    raise AssertionError(f"{stem}: Missing light_lantern_01 socket")
                if "Emissive_Lantern" not in gltf_mats:
                    raise AssertionError(f"{stem}: Missing Emissive_Lantern")
            if stem in PRODUCER_WORKSHOP_STEMS:
                for k in range(1, 5):
                    if f"Stock_Primary_{k}" not in node_map:
                        raise AssertionError(f"{stem}: Missing Stock_Primary_{k} node")
            if stem in DUAL_STORAGE_STEMS and stem != "wheat_storage_t1":
                for k in range(1, 5):
                    if f"Stock_Secondary_{k}" not in node_map:
                        raise AssertionError(f"{stem}: Missing Stock_Secondary_{k} node")
            if stem in EXPECTED_FARM_BED_COUNTS:
                n_beds = EXPECTED_FARM_BED_COUNTS[stem]
                for b_i in range(1, n_beds + 1):
                    bs_name = f"BedSlot_{b_i}"
                    if bs_name not in node_map:
                        raise AssertionError(f"{stem}: Missing {bs_name} Empty anchor")
                    if "rotation" in node_map[bs_name]:
                        raise AssertionError(f"{stem}: {bs_name} has non-zero rest rotation")
                if f"BedSlot_{n_beds + 1}" in node_map:
                    raise AssertionError(f"{stem}: Unexpected extra BedSlot_{n_beds + 1}")
                if "Emissive_Window" in gltf_mats or "Mat_Arch_Roof" in gltf_mats:
                    raise AssertionError(f"{stem}: Open-air farm plot must have zero roofed structures!")
            if stem.startswith(("sheep_pasture_", "chicken_coop_", "cow_pasture_", "pig_pen_")):
                for k in range(1, 4):
                    if f"Trough_Feed_{k}" not in node_map:
                        raise AssertionError(f"{stem}: Missing Trough_Feed_{k} dynamic node")
            if stem.startswith("windmill_"):
                if "Windmill_Sails" not in node_map:
                    raise AssertionError(f"{stem}: Missing Windmill_Sails dynamic rotor node")
                if "rotation" in node_map["Windmill_Sails"]:
                    raise AssertionError(f"{stem}: Windmill_Sails has non-zero rest rotation")
            if stem.startswith("smokehouse_"):
                for req_n in ("Flame", "light_hearth_01", "Chimney_Socket"):
                    if req_n not in node_map:
                        raise AssertionError(f"{stem}: Missing smokehouse node '{req_n}'")
            if stem.startswith("wheat_farm_") and "Windmill_Sails" in node_map:
                raise AssertionError(f"{stem}: Unexpected Windmill_Sails on farmstead")
            if stem.startswith("stone_quarry_"):
                quarry_nodes = (
                    "Quarry_CranePivot",
                    "Quarry_HoistCable",
                    "Quarry_HoistRock",
                    "Quarry_WorkStone",
                )
                for qn in quarry_nodes:
                    if qn not in node_map:
                        raise AssertionError(f"{stem}: Missing dynamic quarry node '{qn}'")
                    if "rotation" in node_map[qn]:
                        raise AssertionError(f"{stem}: Quarry node '{qn}' has non-zero rest rotation")
                pivot_children = {
                    nodes_list[ci].get("name")
                    for ci in node_map["Quarry_CranePivot"].get("children", [])
                }
                for child_name in ("Quarry_HoistCable", "Quarry_HoistRock"):
                    if child_name not in pivot_children:
                        raise AssertionError(
                            f"{stem}: Expected '{child_name}' parented under 'Quarry_CranePivot', got {sorted(pivot_children)}"
                        )
            if stem.startswith("sawmill_"):
                sawmill_tier = int(stem.rsplit("_t", 1)[1])
                saw_node = "Sawmill_Saw" if sawmill_tier <= 3 else "Sawmill_Blade"
                for sn in ("Sawmill_Wheel", "Sawmill_Carriage", saw_node):
                    if sn not in node_map:
                        raise AssertionError(f"{stem}: Missing dynamic sawmill node '{sn}'")
                    if "rotation" in node_map[sn]:
                        raise AssertionError(f"{stem}: Sawmill node '{sn}' has non-zero rest rotation")
                if "Mat_Prop_Water" in gltf_mats:
                    raise AssertionError(f"{stem}: Unexpected Mat_Prop_Water on dry-ground sawmill")

        elif rec.category == "crop":
            bmin = rec.bbox_three_yup["min"]
            bmax = rec.bbox_three_yup["max"]
            if bmin[0] < -0.830 or bmax[0] > 0.830 or bmin[2] < -0.555 or bmax[2] > 0.555:
                raise AssertionError(
                    f"{stem}: Crop exceeds standardized 1.65u x 1.10u bed bounds! bbox={rec.bbox_three_yup}"
                )

        elif stem == "trade_boat":
            for k in range(1, 5):
                cn = f"Cargo_{k}"
                if cn not in node_map:
                    raise AssertionError(f"trade_boat: Missing dynamic '{cn}' node")
                if "rotation" in node_map[cn]:
                    raise AssertionError(f"trade_boat: '{cn}' has non-zero rest rotation")

        elif rec.category == "path":
            if not all(m.startswith("Mat_GroundNoOutline_") for m in gltf_mats):
                raise AssertionError(f"{stem}: Must exclusively use Mat_GroundNoOutline_* ({gltf_mats})")

        elif rec.category == "villager":
            file_bytes = os.path.getsize(glb_path)
            if file_bytes > VILLAGER_MAX_BYTES:
                raise AssertionError(
                    f"{stem}: Exceeds villager byte budget ({file_bytes} B > {VILLAGER_MAX_BYTES} B)"
                )
            if rec.triangles > VILLAGER_MAX_TRIS:
                raise AssertionError(
                    f"{stem}: Exceeds villager triangle budget ({rec.triangles} > {VILLAGER_MAX_TRIS} tris)"
                )
            if abs(min_y) > 0.002:
                raise AssertionError(
                    f"{stem}: Expected villager boot soles flush at z=0.000, got min_y={min_y}"
                )
            for rn in VILLAGER_REQUIRED_NODES:
                if rn not in node_map:
                    raise AssertionError(f"{stem}: Missing articulated node '{rn}'")
                if "rotation" in node_map[rn]:
                    raise AssertionError(f"{stem}: Node '{rn}' has non-zero rest rotation")
                exp_t = VILLAGER_EXPECTED_TRANSLATIONS_YUP[rn]
                act_t = node_map[rn].get("translation", [0.0, 0.0, 0.0])
                if any(abs(act_t[i] - exp_t[i]) > 1e-3 for i in range(3)):
                    raise AssertionError(
                        f"{stem}: Node '{rn}' translation {act_t} != expected {list(exp_t)}"
                    )
            for n in nodes_list:
                nname = n.get("name", "")
                if nname.startswith("Prop_") and "rotation" in n:
                    raise AssertionError(f"{stem}: Built-in prop '{nname}' has non-zero rest rotation")
            for parent_name, child_name in VILLAGER_REQUIRED_EDGES:
                child_names = {
                    nodes_list[ci].get("name")
                    for ci in node_map[parent_name].get("children", [])
                }
                if child_name not in child_names:
                    raise AssertionError(
                        f"{stem}: Expected '{child_name}' parented under '{parent_name}', got {sorted(child_names)}"
                    )
            if stem == "villager_stonemason":
                forearm_l_children = {
                    nodes_list[ci].get("name")
                    for ci in node_map["Forearm_L"].get("children", [])
                }
                if "Prop_Chisel" not in forearm_l_children:
                    raise AssertionError(f"{stem}: Missing Prop_Chisel parented under Forearm_L")
            height_y = rec.bbox_three_yup["size"][1]
            if height_y < 1.415 or height_y > 1.505:
                raise AssertionError(f"{stem}: Expected villager height ~1.42u-1.50u, got {height_y}u")

        elif rec.category == "wildlife":
            req_nodes = WILDLIFE_REQUIRED_NODES.get(stem, ())
            for rn in req_nodes:
                if rn not in node_map:
                    raise AssertionError(f"{stem}: Missing articulated wildlife node '{rn}'")
                if "rotation" in node_map[rn]:
                    raise AssertionError(f"{stem}: Wildlife node '{rn}' has non-zero rest rotation")

        elif rec.category == "tool":
            # Swappable tools are grip-centered at (0, 0, 0) in Tool_Socket frame (bucket hangs downward -Y from bail grip)
            bmin = rec.bbox_three_yup["min"]
            bmax = rec.bbox_three_yup["max"]
            if stem != "tool_water_bucket" and (bmin[1] > 0.05 or bmax[1] < -0.05 or bmin[2] > 0.05 or bmax[2] < 0.25):
                raise AssertionError(f"{stem}: Tool grip not centered at (0,0,0) forward +Z! bbox={rec.bbox_three_yup}")
            for n in nodes_list:
                if "rotation" in n:
                    raise AssertionError(f"{stem}: Tool node '{n.get('name')}' has non-zero rest rotation")


def _load_records_from_manifest(out_dir: str) -> list[AssetExportRecord]:
    manifest_path = os.path.join(out_dir, "manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as fh:
        payload = json.load(fh)
    models = payload.get("models", {})
    out: list[AssetExportRecord] = []
    for stem in EXPECTED_ASSET_STEMS:
        if stem not in models:
            continue
        m = models[stem]
        out.append(
            AssetExportRecord(
                stem=stem,
                file=m["file"],
                category=m["category"],
                footprint=m.get("footprint"),
                vertices=m["vertices"],
                triangles=m["triangles"],
                bbox_three_yup=m["bbox"],
                materials=m["materials"],
                sockets_three_yup=m.get("sockets", {}),
                nodes=m.get("nodes", []),
            )
        )
    for stem, m in models.items():
        if stem not in EXPECTED_ASSET_STEMS:
            out.append(
                AssetExportRecord(
                    stem=stem,
                    file=m["file"],
                    category=m["category"],
                    footprint=m.get("footprint"),
                    vertices=m["vertices"],
                    triangles=m["triangles"],
                    bbox_three_yup=m["bbox"],
                    materials=m["materials"],
                    sockets_three_yup=m.get("sockets", {}),
                    nodes=m.get("nodes", []),
                )
            )
    return out


def _parse_only_stems(argv: list[str]) -> set[str] | None:
    raw_tokens: list[str] = []
    idx = 0
    while idx < len(argv):
        arg = argv[idx]
        if arg == "--only" and idx + 1 < len(argv):
            raw_tokens.extend(t.strip() for t in argv[idx + 1].split(",") if t.strip())
            idx += 2
            continue
        if arg.startswith("--only="):
            raw_tokens.extend(t.strip() for t in arg.split("=", 1)[1].split(",") if t.strip())
        idx += 1
    if not raw_tokens:
        return None

    matched: set[str] = set()
    for tok in raw_tokens:
        if tok == "villagers":
            matched.update(OVERHAULED_VILLAGER_STEMS)
            continue
        if tok == "tools":
            matched.update(OVERHAULED_TOOL_STEMS)
            continue
        pattern = f"{tok}*" if tok.endswith("_") else tok
        hits = [s for s in EXPECTED_ASSET_STEMS if fnmatch.fnmatchcase(s, pattern)]
        if not hits:
            raise ValueError(f"--only pattern '{tok}' did not match any stem in EXPECTED_ASSET_STEMS")
        matched.update(hits)
    return matched


def _merge_and_order_records(
    existing_records: list[AssetExportRecord],
    updated_records: list[AssetExportRecord],
) -> list[AssetExportRecord]:
    by_stem: dict[str, AssetExportRecord] = {r.stem: r for r in existing_records}
    for rec in updated_records:
        by_stem[rec.stem] = rec
    expected_set = set(EXPECTED_ASSET_STEMS)
    ordered = [by_stem[s] for s in EXPECTED_ASSET_STEMS if s in by_stem]
    for s, rec in by_stem.items():
        if s not in expected_set:
            ordered.append(rec)
    return ordered


def main() -> None:
    t0 = time.time()
    total_expected = len(EXPECTED_ASSET_STEMS)

    if "--verify-existing" in sys.argv:
        print(f"[Asset Factory] Auditing existing {total_expected} GLB models + manifest.json in {OUT_MODELS_DIR} ...")
        records = _load_records_from_manifest(OUT_MODELS_DIR)
        verify_v01_library(OUT_MODELS_DIR, records)
        manifest_path = write_manifest(OUT_MODELS_DIR, records)
        elapsed = time.time() - t0
        print(f"[Asset Factory] SUCCESS: Verified {len(records)}/{total_expected} existing .glb files + {manifest_path} in {elapsed:.2f}s!")
        return

    only_stems = _parse_only_stems(sys.argv)
    if only_stems is not None:
        print(f"[Asset Factory] Selective --only build for {len(only_stems)} assets: {sorted(only_stems)}")
        overhaul_supported = set(OVERHAULED_VILLAGER_STEMS) | set(OVERHAULED_TOOL_STEMS) | {
            "carry_cloth_bolt",
            "carry_stone",
        }
        existing_records = _load_records_from_manifest(OUT_MODELS_DIR)
        new_records: list[AssetExportRecord] = []
        if only_stems & overhaul_supported:
            new_records.extend(build_v1_villagers_overhaul(OUT_MODELS_DIR, only_stems=only_stems))
        remaining = only_stems - {r.stem for r in new_records}
        if remaining:
            raise ValueError(f"--only contains stems outside selective builders: {sorted(remaining)}")
        records = _merge_and_order_records(existing_records, new_records)
        manifest_path = write_manifest(OUT_MODELS_DIR, records)
        verify_v01_library(OUT_MODELS_DIR, records)
        elapsed = time.time() - t0
        print(
            f"[Asset Factory] SUCCESS: Built {len(new_records)} selective GLBs & verified full {len(records)}/{total_expected} library + {manifest_path} in {elapsed:.2f}s!"
        )
        for r in new_records:
            sz = r.bbox_three_yup["size"]
            fbytes = os.path.getsize(os.path.join(OUT_MODELS_DIR, r.file))
            print(
                f"  {r.file:<28} {r.category:<10} tris={r.triangles:>5}  bytes={fbytes:>7}  size=({sz[0]:.3f}, {sz[1]:.3f}, {sz[2]:.3f})"
            )
        return

    print(f"[Asset Factory] Building all {total_expected} GLB models into {OUT_MODELS_DIR} ...")

    # Remove stale legacy GLB files not in EXPECTED_ASSET_STEMS before rebuilding
    expected_files = {f"{s}.glb" for s in EXPECTED_ASSET_STEMS}
    for fname in os.listdir(OUT_MODELS_DIR):
        if fname.endswith(".glb") and fname not in expected_files:
            os.remove(os.path.join(OUT_MODELS_DIR, fname))

    raw_records: list[AssetExportRecord] = []
    raw_records.extend(build_tier5_civic_housing(OUT_MODELS_DIR))
    raw_records.extend(build_tier5_farms_pasture(OUT_MODELS_DIR))
    raw_records.extend(build_tier5_rim_extractors(OUT_MODELS_DIR))
    raw_records.extend(build_tier5_storages_carries(OUT_MODELS_DIR))
    raw_records.extend(build_tier5_workshops(OUT_MODELS_DIR))
    raw_records.extend(build_rim_base_plots(OUT_MODELS_DIR))
    raw_records.extend(build_subunit_props_obstacles(OUT_MODELS_DIR))
    raw_records.extend(build_all_trees(OUT_MODELS_DIR))
    raw_records.extend([
        build_scaffold_3x3(OUT_MODELS_DIR),
        build_scaffold_4x4(OUT_MODELS_DIR),
        build_scaffold_5x5(OUT_MODELS_DIR),
        build_path_dirt(OUT_MODELS_DIR),
        build_path_stone(OUT_MODELS_DIR),
    ])
    raw_records.extend([
        build_rock_slab_a(OUT_MODELS_DIR),
        build_rock_slab_b(OUT_MODELS_DIR),
        build_bush_berry(OUT_MODELS_DIR),
        build_bush_fern(OUT_MODELS_DIR),
        build_stepping_stones(OUT_MODELS_DIR),
        build_lantern_post(OUT_MODELS_DIR),
        build_reed_clump(OUT_MODELS_DIR),
        build_lily_pad(OUT_MODELS_DIR),
        build_pond_shore_rocks(OUT_MODELS_DIR),
        build_pond_lily_leaf(OUT_MODELS_DIR),
        build_pond_driftwood(OUT_MODELS_DIR),
        build_wildflower_clump(OUT_MODELS_DIR),
        build_survey_stake(OUT_MODELS_DIR),
        build_survey_cairn(OUT_MODELS_DIR),
        build_merchant_wagon(OUT_MODELS_DIR),
        build_forage_berries(OUT_MODELS_DIR),
        build_forage_branch(OUT_MODELS_DIR),
        build_forage_pebbles(OUT_MODELS_DIR),
        build_wildlife_duck_mallard(OUT_MODELS_DIR),
        build_wildlife_duck_hen(OUT_MODELS_DIR),
        build_wildlife_deer(OUT_MODELS_DIR),
        build_wildlife_rabbit(OUT_MODELS_DIR),
        build_wildlife_bird(OUT_MODELS_DIR),
    ])
    # v1.0 Remade & New Batches 1–5 (run after legacy tier5_* so redesigned wood_storage,
    # stone_storage & sheep_pasture cleanly overwrite superseded v0.6.2 files while keeping
    # legacy wheat_farm_t1..t5 & wheat_storage_t1..t5 intact!)
    raw_records.extend(build_v1_farms_and_crops(OUT_MODELS_DIR, include_scaffolds=True))
    raw_records.extend(build_v1_storages(OUT_MODELS_DIR))
    raw_records.extend(build_batch3_livestock(OUT_MODELS_DIR))
    raw_records.extend(build_batch4_workshops(OUT_MODELS_DIR))
    raw_records.extend(build_batch5_trade_chars_carries(OUT_MODELS_DIR))
    # Sculpted 19-Villager & 6-Tool Overhaul (authoritative for all villager_*, tool_*, & fitted carries)
    raw_records.extend(build_v1_villagers_overhaul(OUT_MODELS_DIR))

    latest_by_stem: dict[str, AssetExportRecord] = {}
    for rec in raw_records:
        latest_by_stem[rec.stem] = rec
    expected_set = set(EXPECTED_ASSET_STEMS)
    records: list[AssetExportRecord] = [
        latest_by_stem[s] for s in EXPECTED_ASSET_STEMS if s in latest_by_stem
    ]
    for s, rec in latest_by_stem.items():
        if s not in expected_set:
            records.append(rec)

    manifest_path = write_manifest(OUT_MODELS_DIR, records)
    verify_v01_library(OUT_MODELS_DIR, records)

    elapsed = time.time() - t0
    print(f"\n[Asset Factory] SUCCESS: Verified {total_expected}/{total_expected} .glb files + {manifest_path} in {elapsed:.2f}s!")
    print("-" * 98)
    print(f"{'Asset':<30} {'Cat':<10} {'Tris':>6} {'Size (X, Y, Z in Three.js)':<26} {'Sockets'}")
    print("-" * 98)
    for r in records:
        sz = r.bbox_three_yup["size"]
        sz_str = f"{sz[0]:.2f} x {sz[1]:.2f} x {sz[2]:.2f}"
        socks = ", ".join(sorted(r.sockets_three_yup.keys())) if r.sockets_three_yup else "-"
        print(f"{r.file:<30} {r.category:<10} {r.triangles:>6} {sz_str:<26} {socks}")
    print("-" * 98)


if __name__ == "__main__":
    main()
