"""
Trade Frontier — 22-Model Handcrafted 3D Villager Variant Expansion
(`tools/blender/v1_villager_variants.py`)

Expands the 19-model base villager cast to 41 handcrafted, zero-rest-rotation 13-node
painterly storybook characters (`z = 0.000` sole grounding, `-Y` forward, 24-ray BVH `_AO`):
  - 4 additional Townsfolk (`villager_townsfolk_e..h`) -> 8 distinct roaming townsfolk
  - 18 Role Co-Worker & Multi-Building Variants covering EVERY worker, hauler & builder role:
      * Farmers:      `villager_farmer_b`, `villager_farmer_c`
      * Lumberjacks:  `villager_lumberjack_b`, `villager_lumberjack_c`
      * Stone Miners: `villager_miner_b`, `villager_miner_c`
      * Haulers:      `villager_hauler_b`, `villager_hauler_c`
      * Builders:     `villager_builder_b`
      * Specialists:  `villager_baker_b`, `villager_miller_b`, `villager_sawyer_b`,
                      `villager_stonemason_b`, `villager_shepherd_b`, `villager_rancher_b`,
                      `villager_cook_b`, `villager_dairyman_b`, `villager_weaver_b`

Supports race-free parallel batch export:
    blender --background --python-exit-code 1 --python tools/blender/v1_villager_variants.py -- \\
        --stems villager_townsfolk_e,villager_townsfolk_f --no-manifest \\
        --record-json .tmp/villager_batch_1.json

And atomic single-step manifest merge:
    python3 tools/blender/v1_villager_variants.py --merge-manifest .tmp/villager_batch_*.json
"""

from __future__ import annotations

import json
import os
import sys
import time
from typing import Any, Sequence

sys.dont_write_bytecode = True

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")

GOLD_BRIGHT = "#E5BE58"


def _build_variant_specs() -> dict[str, Any]:
    from v1_villagers_overhaul import VillagerSpec

    return {
        # ------------------------------------------------------------------
        # A. 4 Additional Roaming / Clearing Townsfolk (8 total with base 4)
        # ------------------------------------------------------------------
        "villager_townsfolk_e": VillagerSpec(
            stem="villager_townsfolk_e",
            seed=701,
            skin_key="rich_sienna",
            hair_key="espresso",
            face_shape="soft",
            facial_hair="none",
            hair_style="twin_braids",
            hat_style="dairy_kerchief",
            hat_primary="#E6B95C",
            hat_secondary="#8E3845",
            hat_accent=GOLD_BRIGHT,
            torso_build="feminine",
            tunic_hex="#EBE1CC",
            vest_hex="#33736B",
            collar_hex="#EBE1CC",
            sleeve_hex="#EBE1CC",
            rolled_sleeves=True,
            puffed_sleeves=True,
            wrist_cuff_hex=None,
            trouser_hex="#8E4636",
            boot_hex="#3D291E",
            boot_cuff_hex="#54382A",
            ankle_skirt_hex="#A44C38",
            ankle_skirt_trim="#E3BC67",
            apron_style="homestead",
            apron_hex="#E8DEC7",
            apron_strap_hex="#33736B",
        ),
        "villager_townsfolk_f": VillagerSpec(
            stem="villager_townsfolk_f",
            seed=702,
            skin_key="rosy_fair",
            hair_key="honey_blonde",
            face_shape="lean",
            facial_hair="none",
            hair_style="tousled_full",
            hat_style="peaked_cap",
            hat_primary="#385E8A",
            hat_secondary="#274363",
            hat_accent="#C98A3C",
            torso_build="lean",
            tunic_hex="#D9A348",
            vest_hex="#46586B",
            collar_hex="#EBE1CC",
            sleeve_hex="#E0AF58",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#4C3E32",
            boot_hex="#3B2A1E",
            boot_cuff_hex="#523B2B",
            laced_boots=True,
            outfit_feature="satchel",
        ),
        "villager_townsfolk_g": VillagerSpec(
            stem="villager_townsfolk_g",
            seed=703,
            skin_key="deep_umber",
            hair_key="elder_silver",
            face_shape="elder",
            facial_hair="none",
            hair_style="crown_braid_bun",
            hat_style="none",
            hat_primary="#6E3552",
            hat_secondary="#E5D8BF",
            hat_accent=GOLD_BRIGHT,
            torso_build="feminine",
            tunic_hex="#E8DEC8",
            vest_hex="#6E3552",
            collar_hex="#E8DEC8",
            sleeve_hex="#E8DEC8",
            rolled_sleeves=False,
            puffed_sleeves=True,
            wrist_cuff_hex="#6E3552",
            trouser_hex="#2E5442",
            boot_hex="#38271E",
            boot_cuff_hex="#4D362A",
            ankle_skirt_hex="#2E5442",
            ankle_skirt_trim="#DFB85C",
            shawl_hex="#7D3B56",
            shawl_trim_hex="#DFB85C",
            apron_style="homestead",
            apron_hex="#E6DAC2",
            apron_strap_hex="#6E3552",
        ),
        "villager_townsfolk_h": VillagerSpec(
            stem="villager_townsfolk_h",
            seed=704,
            skin_key="golden_olive",
            hair_key="walnut",
            face_shape="balanced",
            facial_hair="goatee",
            hair_style="curls_back",
            hat_style="wool_beret",
            hat_primary="#4E6E3B",
            hat_secondary="#38522A",
            hat_accent="#D99B3C",
            torso_build="standard",
            tunic_hex="#B55B38",
            vest_hex="#56693B",
            collar_hex="#EBE0CA",
            sleeve_hex="#C46A45",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#4F4033",
            boot_hex="#3D2B1F",
            boot_cuff_hex="#573E2D",
            neckerchief_hex="#DFAC48",
            outfit_feature="messenger_bag",
        ),
        # ------------------------------------------------------------------
        # B. Dual-Worker / Multi-Building Core Producer & Hauler Variants
        # ------------------------------------------------------------------
        "villager_farmer_b": VillagerSpec(
            stem="villager_farmer_b",
            seed=705,
            skin_key="warm_peach",
            hair_key="auburn",
            face_shape="soft",
            facial_hair="none",
            hair_style="twin_braids",
            hat_style="straw_sunhat",
            hat_primary="#E6BE52",
            hat_secondary="#2D756D",
            hat_accent="#D4A63B",
            torso_build="feminine",
            tunic_hex="#EBE1CD",
            vest_hex=None,
            collar_hex="#EBE1CD",
            sleeve_hex="#EBE1CD",
            rolled_sleeves=True,
            puffed_sleeves=True,
            wrist_cuff_hex=None,
            trouser_hex="#4C6E42",
            boot_hex="#4D3624",
            boot_cuff_hex="#664830",
            neckerchief_hex="#C95838",
            apron_style="dungarees",
            apron_hex="#4C6E42",
            tool_key="pitchfork",
        ),
        "villager_farmer_c": VillagerSpec(
            stem="villager_farmer_c",
            seed=706,
            skin_key="rich_sienna",
            hair_key="salt_pepper",
            face_shape="elder",
            facial_hair="sideburns",
            hair_style="short_back",
            hat_style="straw_sunhat",
            hat_primary="#DFB44A",
            hat_secondary="#7A3628",
            hat_accent="#C99B36",
            torso_build="stout",
            tunic_hex="#DFC896",
            vest_hex="#7D4A2B",
            collar_hex="#DFC896",
            sleeve_hex="#DFC896",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#3E5475",
            boot_hex="#453022",
            boot_cuff_hex="#5E422F",
            neckerchief_hex="#337550",
            apron_style="dungarees",
            apron_hex="#3E5475",
            tool_key="pitchfork",
        ),
        "villager_lumberjack_b": VillagerSpec(
            stem="villager_lumberjack_b",
            seed=707,
            skin_key="sunlit_tan",
            hair_key="auburn",
            face_shape="balanced",
            facial_hair="none",
            hair_style="braided_tail",
            hat_style="knit_toque",
            hat_primary="#C98D32",
            hat_secondary="#9E6B24",
            hat_accent="#2F6E44",
            torso_build="feminine",
            tunic_hex="#316E46",
            vest_hex="#99422C",
            collar_hex="#473022",
            sleeve_hex="#3D7F53",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#4D3A2A",
            boot_hex="#38271D",
            boot_cuff_hex="#4F3728",
            laced_boots=True,
            outfit_feature="woodsman_harness",
            tool_key="felling_axe",
        ),
        "villager_lumberjack_c": VillagerSpec(
            stem="villager_lumberjack_c",
            seed=708,
            skin_key="deep_umber",
            hair_key="espresso",
            face_shape="sturdy",
            facial_hair="handlebar",
            hair_style="short_back",
            hat_style="knit_toque",
            hat_primary="#B03A2E",
            hat_secondary="#822920",
            hat_accent="#E0AE48",
            torso_build="broad",
            tunic_hex="#C98E3A",
            vest_hex="#5C3B26",
            collar_hex="#3E281B",
            sleeve_hex="#D49C48",
            rolled_sleeves=False,
            puffed_sleeves=False,
            wrist_cuff_hex="#3E281B",
            trouser_hex="#42362C",
            boot_hex="#2E221A",
            boot_cuff_hex="#473427",
            laced_boots=True,
            outfit_feature="woodsman_harness",
            tool_key="felling_axe",
        ),
        "villager_miner_b": VillagerSpec(
            stem="villager_miner_b",
            seed=709,
            skin_key="rich_sienna",
            hair_key="espresso",
            face_shape="balanced",
            facial_hair="none",
            hair_style="nape_bun",
            hat_style="quarry_helmet",
            hat_primary="#4A5A69",
            hat_secondary="#7A8996",
            hat_accent=GOLD_BRIGHT,
            torso_build="feminine",
            tunic_hex="#3E6E7D",
            vest_hex="#5E4635",
            collar_hex="#C99242",
            sleeve_hex="#4B7E8E",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#3A444F",
            boot_hex="#2E2622",
            boot_cuff_hex="#453A34",
            laced_boots=True,
            outfit_feature="quarry_pad",
            tool_key="pickaxe",
        ),
        "villager_miner_c": VillagerSpec(
            stem="villager_miner_c",
            seed=710,
            skin_key="rosy_fair",
            hair_key="silver_pewter",
            face_shape="elder",
            facial_hair="full_beard",
            hair_style="short_back",
            hat_style="quarry_helmet",
            hat_primary="#785336",
            hat_secondary="#596670",
            hat_accent="#D9A84C",
            torso_build="stout",
            tunic_hex="#B06835",
            vest_hex="#3D4B59",
            collar_hex="#B06835",
            sleeve_hex="#BF7541",
            rolled_sleeves=False,
            puffed_sleeves=False,
            wrist_cuff_hex="#3B291E",
            trouser_hex="#363E47",
            boot_hex="#2B2420",
            boot_cuff_hex="#403630",
            laced_boots=True,
            outfit_feature="quarry_pad",
            tool_key="pickaxe",
        ),
        "villager_hauler_b": VillagerSpec(
            stem="villager_hauler_b",
            seed=711,
            skin_key="sunlit_tan",
            hair_key="sandy_brown",
            face_shape="sturdy",
            facial_hair="sideburns",
            hair_style="short_back",
            hat_style="bandana_cap",
            hat_primary="#325F8C",
            hat_secondary="#D4963B",
            hat_accent=GOLD_BRIGHT,
            torso_build="stout",
            tunic_hex="#E5DAC0",
            vest_hex="#8F4B2E",
            collar_hex="#E5DAC0",
            sleeve_hex="#E5DAC0",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#4F4032",
            boot_hex="#3B2A1E",
            boot_cuff_hex="#543D2C",
            laced_boots=True,
            outfit_feature="porter_yoke",
        ),
        "villager_hauler_c": VillagerSpec(
            stem="villager_hauler_c",
            seed=712,
            skin_key="warm_peach",
            hair_key="chestnut",
            face_shape="soft",
            facial_hair="none",
            hair_style="braided_tail",
            hat_style="bandana_cap",
            hat_primary="#C98C32",
            hat_secondary="#2D6E68",
            hat_accent=GOLD_BRIGHT,
            torso_build="feminine",
            tunic_hex="#EAE0C8",
            vest_hex="#2D6E68",
            collar_hex="#EAE0C8",
            sleeve_hex="#3B827B",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#544233",
            boot_hex="#3D2B1F",
            boot_cuff_hex="#573E2D",
            laced_boots=True,
            outfit_feature="porter_yoke",
        ),
        "villager_builder_b": VillagerSpec(
            stem="villager_builder_b",
            seed=713,
            skin_key="rosy_fair",
            hair_key="honey_blonde",
            face_shape="balanced",
            facial_hair="none",
            hair_style="braided_tail",
            hat_style="bandana_cap",
            hat_primary="#9E3B46",
            hat_secondary="#D9A344",
            hat_accent="pencil",
            torso_build="feminine",
            tunic_hex="#4B7B85",
            vest_hex="#855835",
            collar_hex="#EBE0CA",
            sleeve_hex="#588A94",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#49535E",
            boot_hex="#3B2A1E",
            boot_cuff_hex="#543C2B",
            laced_boots=True,
            outfit_feature="carpenter_belt",
            tool_key="hammer",
        ),
        # ------------------------------------------------------------------
        # C. Workshop & Livestock Specialist Variants (all 9 remaining roles)
        # ------------------------------------------------------------------
        "villager_baker_b": VillagerSpec(
            stem="villager_baker_b",
            seed=714,
            skin_key="rich_sienna",
            hair_key="espresso",
            face_shape="soft",
            facial_hair="none",
            hair_style="nape_bun",
            hat_style="baker_toque",
            hat_primary="#ECE4D2",
            hat_secondary="#DCD1BC",
            hat_accent=GOLD_BRIGHT,
            torso_build="feminine",
            tunic_hex="#ECE4D2",
            vest_hex=None,
            collar_hex="#ECE4D2",
            sleeve_hex="#ECE4D2",
            rolled_sleeves=True,
            puffed_sleeves=True,
            wrist_cuff_hex=None,
            trouser_hex="#694838",
            boot_hex="#3D2B1F",
            boot_cuff_hex="#543B2B",
            neckerchief_hex="#A84252",
            apron_style="wrap_towel",
            apron_hex="#E5DAC4",
            tool_key="baker_peel",
        ),
        "villager_miller_b": VillagerSpec(
            stem="villager_miller_b",
            seed=715,
            skin_key="golden_olive",
            hair_key="chestnut",
            face_shape="soft",
            facial_hair="none",
            hair_style="twin_braids",
            hat_style="miller_cap",
            hat_primary="#E6DBC4",
            hat_secondary="#B8A37E",
            hat_accent=GOLD_BRIGHT,
            torso_build="feminine",
            tunic_hex="#E3CCA0",
            vest_hex="#597349",
            collar_hex="#EBE2CE",
            sleeve_hex="#E8DCC4",
            rolled_sleeves=True,
            puffed_sleeves=True,
            wrist_cuff_hex=None,
            trouser_hex="#5E4D3B",
            boot_hex="#453224",
            boot_cuff_hex="#5E4432",
            neckerchief_hex="#B86B35",
            apron_style="bib",
            apron_hex="#ECE4D2",
            apron_strap_hex="#6E4E30",
            tool_key="grain_scoop",
        ),
        "villager_sawyer_b": VillagerSpec(
            stem="villager_sawyer_b",
            seed=716,
            skin_key="deep_umber",
            hair_key="espresso",
            face_shape="sturdy",
            facial_hair="boxed_beard",
            hair_style="short_back",
            hat_style="visor_cap",
            hat_primary="#8C482C",
            hat_secondary="#63311D",
            hat_accent="#3B281D",
            torso_build="broad",
            tunic_hex="#E0BE78",
            vest_hex="#356145",
            collar_hex="#E0BE78",
            sleeve_hex="#E6C786",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#4C3E32",
            boot_hex="#36261C",
            boot_cuff_hex="#4D3628",
            apron_style="split_carpenter",
            apron_hex="#7A4426",
            apron_strap_hex="#4A2816",
            tool_key="handsaw",
        ),
        "villager_stonemason_b": VillagerSpec(
            stem="villager_stonemason_b",
            seed=717,
            skin_key="warm_peach",
            hair_key="auburn",
            face_shape="balanced",
            facial_hair="none",
            hair_style="nape_bun",
            hat_style="mason_skullcap",
            hat_primary="#4E5B69",
            hat_secondary="#38424D",
            hat_accent="#D4CFC4",
            torso_build="feminine",
            tunic_hex="#6B7F8C",
            vest_hex="#8A5E3B",
            collar_hex="#7D919E",
            sleeve_hex="#758A96",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#454E57",
            boot_hex="#382B22",
            boot_cuff_hex="#4F3D31",
            apron_style="heavy_hide",
            apron_hex="#CFC9BC",
            apron_strap_hex="#5E3E26",
            tool_key="mallet",
            left_chisel=True,
        ),
        "villager_shepherd_b": VillagerSpec(
            stem="villager_shepherd_b",
            seed=718,
            skin_key="golden_olive",
            hair_key="elder_silver",
            face_shape="elder",
            facial_hair="elder_beard",
            hair_style="short_back",
            hat_style="wool_beret",
            hat_primary="#48688A",
            hat_secondary="#334B66",
            hat_accent=GOLD_BRIGHT,
            torso_build="stout",
            tunic_hex="#A3663B",
            vest_hex="#E8DEC7",
            collar_hex="#48688A",
            sleeve_hex="#B57446",
            rolled_sleeves=False,
            puffed_sleeves=False,
            wrist_cuff_hex="#48688A",
            trouser_hex="#544434",
            boot_hex="#453224",
            boot_cuff_hex="#5E4432",
            laced_boots=True,
            outfit_feature="fleece_vest",
            tool_key="crook",
        ),
        "villager_rancher_b": VillagerSpec(
            stem="villager_rancher_b",
            seed=719,
            skin_key="rich_sienna",
            hair_key="espresso",
            face_shape="balanced",
            facial_hair="none",
            hair_style="braided_tail",
            hat_style="ranch_hat",
            hat_primary="#6E4528",
            hat_secondary="#3D2616",
            hat_accent=GOLD_BRIGHT,
            torso_build="feminine",
            tunic_hex="#E3CAA0",
            vest_hex="#5A3924",
            collar_hex="#E3CAA0",
            sleeve_hex="#E3CAA0",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#473A2E",
            boot_hex="#3B271B",
            boot_cuff_hex="#543826",
            buckled_boots=True,
            neckerchief_hex="#2F7A73",
            outfit_feature="rancher_belt",
            tool_key="feed_scoop",
        ),
        "villager_cook_b": VillagerSpec(
            stem="villager_cook_b",
            seed=720,
            skin_key="warm_peach",
            hair_key="auburn",
            face_shape="balanced",
            facial_hair="mustache_curl",
            hair_style="short_back",
            hat_style="bandana_cap",
            hat_primary="#4E6B3A",
            hat_secondary="#3B2920",
            hat_accent=GOLD_BRIGHT,
            torso_build="stout",
            tunic_hex="#C97336",
            vest_hex=None,
            collar_hex="#9E5424",
            sleeve_hex="#D48042",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#47382C",
            boot_hex="#302219",
            boot_cuff_hex="#473326",
            apron_style="heavy_hide",
            apron_hex="#593B2A",
            apron_strap_hex="#382419",
            tool_key="cook_fork",
        ),
        "villager_dairyman_b": VillagerSpec(
            stem="villager_dairyman_b",
            seed=721,
            skin_key="sunlit_tan",
            hair_key="walnut",
            face_shape="balanced",
            facial_hair="sideburns",
            hair_style="curls_back",
            hat_style="tweed_flatcap",
            hat_primary="#4E6D8C",
            hat_secondary="#385069",
            hat_accent="#DFB85C",
            torso_build="standard",
            tunic_hex="#EAE1CD",
            vest_hex="#54755E",
            collar_hex="#EAE1CD",
            sleeve_hex="#EAE1CD",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#455463",
            boot_hex="#3D2B1F",
            boot_cuff_hex="#543C2C",
            apron_style="bib",
            apron_hex="#ECE4D2",
            apron_strap_hex="#4E6D8C",
            tool_key="churn_paddle",
        ),
        "villager_weaver_b": VillagerSpec(
            stem="villager_weaver_b",
            seed=722,
            skin_key="rosy_fair",
            hair_key="chestnut",
            face_shape="lean",
            facial_hair="goatee",
            hair_style="tousled_full",
            hat_style="wool_beret",
            hat_primary="#6E3B61",
            hat_secondary="#4F2945",
            hat_accent=GOLD_BRIGHT,
            torso_build="lean",
            tunic_hex="#48688C",
            vest_hex="#8A4858",
            collar_hex="#EAE0CA",
            sleeve_hex="#EAE0CA",
            rolled_sleeves=True,
            puffed_sleeves=False,
            wrist_cuff_hex=None,
            trouser_hex="#473B42",
            boot_hex="#3B291F",
            boot_cuff_hex="#523B2D",
            apron_style="half_weaver",
            apron_hex="#E6DAC2",
            apron_strap_hex="#6E3B61",
            outfit_feature="weaver_sash",
            tool_key="weaver_shuttle",
        ),
    }


VARIANT_VILLAGER_STEMS: tuple[str, ...] = (
    "villager_townsfolk_e",
    "villager_townsfolk_f",
    "villager_townsfolk_g",
    "villager_townsfolk_h",
    "villager_farmer_b",
    "villager_farmer_c",
    "villager_lumberjack_b",
    "villager_lumberjack_c",
    "villager_miner_b",
    "villager_miner_c",
    "villager_hauler_b",
    "villager_hauler_c",
    "villager_builder_b",
    "villager_baker_b",
    "villager_miller_b",
    "villager_sawyer_b",
    "villager_stonemason_b",
    "villager_shepherd_b",
    "villager_rancher_b",
    "villager_cook_b",
    "villager_dairyman_b",
    "villager_weaver_b",
)


def _record_to_dict(rec: Any) -> dict[str, Any]:
    return {
        "stem": rec.stem,
        "file": rec.file,
        "category": rec.category,
        "footprint": rec.footprint,
        "vertices": rec.vertices,
        "triangles": rec.triangles,
        "bbox": rec.bbox_three_yup,
        "materials": rec.materials,
        "sockets": rec.sockets_three_yup,
        "nodes": rec.nodes,
    }


def merge_record_dicts_into_manifest(
    out_dir: str,
    record_dicts: Sequence[dict[str, Any]],
) -> str:
    manifest_path = os.path.join(out_dir, "manifest.json")
    if os.path.isfile(manifest_path):
        with open(manifest_path, "r", encoding="utf-8") as fh:
            manifest = json.load(fh)
    else:
        manifest = {
            "version": 1,
            "generator": "tools/blender/build_hero.py (Blender 4.3.2)",
            "models": {},
        }

    models = manifest.setdefault("models", {})
    for rec in record_dicts:
        models[rec["stem"]] = {
            "file": rec["file"],
            "path": f"/assets/models/{rec['file']}",
            "category": rec["category"],
            "footprint": rec["footprint"],
            "vertices": rec["vertices"],
            "triangles": rec["triangles"],
            "bbox": rec["bbox"],
            "materials": rec["materials"],
            "sockets": rec["sockets"],
            "nodes": rec["nodes"],
        }

    sorted_models = dict(sorted(models.items()))
    manifest["models"] = sorted_models
    manifest["list"] = [entry["file"] for entry in sorted_models.values()]
    manifest["count"] = len(manifest["list"])
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")
    return manifest_path


def _parse_extra_args() -> list[str]:
    if "--" in sys.argv:
        return sys.argv[sys.argv.index("--") + 1 :]
    return sys.argv[1:]


def main() -> None:
    extra = _parse_extra_args()
    out_dir = OUT_MODELS_DIR
    stems_filter: list[str] | None = None
    no_manifest = False
    record_json_path: str | None = None
    merge_files: list[str] = []

    i = 0
    while i < len(extra):
        arg = extra[i]
        if arg == "--out" and i + 1 < len(extra):
            out_dir = os.path.abspath(extra[i + 1])
            i += 2
        elif arg == "--stems" and i + 1 < len(extra):
            stems_filter = [s.strip() for s in extra[i + 1].split(",") if s.strip()]
            i += 2
        elif arg == "--no-manifest":
            no_manifest = True
            i += 1
        elif arg == "--record-json" and i + 1 < len(extra):
            record_json_path = os.path.abspath(extra[i + 1])
            i += 2
        elif arg == "--merge-manifest":
            i += 1
            while i < len(extra) and not extra[i].startswith("--"):
                merge_files.append(os.path.abspath(extra[i]))
                i += 1
        else:
            i += 1

    if merge_files:
        all_dicts: list[dict[str, Any]] = []
        for path in merge_files:
            with open(path, "r", encoding="utf-8") as fh:
                payload = json.load(fh)
            if isinstance(payload, list):
                all_dicts.extend(payload)
        manifest_path = merge_record_dicts_into_manifest(out_dir, all_dicts)
        print(
            f"[v1_villager_variants] Merged {len(all_dicts)} variant records into {manifest_path}"
        )
        return

    from v1_villagers_overhaul import _build_overhauled_villager

    specs = _build_variant_specs()
    target_stems = stems_filter if stems_filter is not None else list(VARIANT_VILLAGER_STEMS)
    unknown = [s for s in target_stems if s not in specs]
    if unknown:
        raise ValueError(f"Unknown villager variant stems: {unknown}")

    os.makedirs(out_dir, exist_ok=True)
    t0 = time.time()
    exported_dicts: list[dict[str, Any]] = []
    for stem in target_stems:
        rec = _build_overhauled_villager(out_dir, specs[stem])
        exported_dicts.append(_record_to_dict(rec))
        print(
            f"  [OK] {rec.stem}.glb ({rec.vertices} verts, {rec.triangles} tris, nodes={len(rec.nodes)})"
        )

    if record_json_path is not None:
        os.makedirs(os.path.dirname(record_json_path), exist_ok=True)
        with open(record_json_path, "w", encoding="utf-8") as fh:
            json.dump(exported_dicts, fh, indent=2)

    if not no_manifest:
        manifest_path = merge_record_dicts_into_manifest(out_dir, exported_dicts)
        print(f"Updated manifest: {manifest_path}")

    print(
        f"[v1_villager_variants] Exported {len(exported_dicts)} villager GLBs in {time.time() - t0:.2f}s"
    )


if __name__ == "__main__":
    main()
