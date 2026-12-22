import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BuildingType, TreeGrowthStage, TreeSpecies } from '../core';
import {
  FOLIAGE_SHADOW_LAYER,
  SHADOW_CASTER_LAYER,
  type LightSocketKind,
  type RegisteredLightSocket,
} from './lightingSystem';
import {
  createQuackMaterial,
  type QuackMaterialKind,
  type QuackSharedUniforms,
} from './quackShader';

export const BUILDING_MODEL_PREFIXES = [
  'town_hall_',
  'town_well',
  'cottage_',
  'farm_plot_',
  'wheat_farm_',
  'logging_camp_',
  'stone_quarry_',
  'wood_storage_',
  'stone_storage_',
  'granary_barn_',
  'wheat_storage_',
  'chicken_coop_',
  'sheep_pasture_',
  'cow_pasture_',
  'pig_pen_',
  'windmill_',
  'bakery_',
  'smokehouse_',
  'dairy_',
  'loom_',
  'sawmill_',
  'stonemason_',
] as const;

export const HERO_SLICE_MODEL_IDS = [
  // Standalone 10-Level Individual Buildings (`lv1..lv10`) & 5-Tier Buildings (`t1..t5`)
  'town_hall_lv1',
  'town_hall_lv2',
  'town_hall_lv3',
  'town_hall_lv4',
  'town_hall_lv5',
  'town_hall_lv6',
  'town_hall_lv7',
  'town_hall_lv8',
  'town_hall_lv9',
  'town_hall_lv10',
  'town_hall_t1',
  'town_hall_t2',
  'town_hall_t3',
  'town_hall_t4',
  'town_hall_t5',
  'cottage_lv1',
  'cottage_lv2',
  'cottage_lv3',
  'cottage_lv4',
  'cottage_lv5',
  'cottage_lv6',
  'cottage_lv7',
  'cottage_lv8',
  'cottage_lv9',
  'cottage_lv10',
  'cottage_t1',
  'cottage_t2',
  'cottage_t3',
  'cottage_t4',
  'cottage_t5',
  'farm_plot_t1',
  'farm_plot_t2',
  'farm_plot_t3',
  'farm_plot_t4',
  'farm_plot_t5',
  'farm_plot_lv1',
  'farm_plot_lv2',
  'farm_plot_lv3',
  'farm_plot_lv4',
  'farm_plot_lv5',
  'farm_plot_lv6',
  'farm_plot_lv7',
  'farm_plot_lv8',
  'farm_plot_lv9',
  'farm_plot_lv10',
  'wheat_farm_t1',
  'wheat_farm_t2',
  'wheat_farm_t3',
  'wheat_farm_t4',
  'wheat_farm_t5',
  'logging_camp_lv1',
  'logging_camp_lv2',
  'logging_camp_lv3',
  'logging_camp_lv4',
  'logging_camp_lv5',
  'logging_camp_lv6',
  'logging_camp_lv7',
  'logging_camp_lv8',
  'logging_camp_lv9',
  'logging_camp_lv10',
  'logging_camp_t1',
  'logging_camp_t2',
  'logging_camp_t3',
  'logging_camp_t4',
  'logging_camp_t5',
  'stone_quarry_lv1',
  'stone_quarry_lv2',
  'stone_quarry_lv3',
  'stone_quarry_lv4',
  'stone_quarry_lv5',
  'stone_quarry_lv6',
  'stone_quarry_lv7',
  'stone_quarry_lv8',
  'stone_quarry_lv9',
  'stone_quarry_lv10',
  'stone_quarry_t1',
  'stone_quarry_t2',
  'stone_quarry_t3',
  'stone_quarry_t4',
  'stone_quarry_t5',
  'wood_storage_t1',
  'wood_storage_t2',
  'wood_storage_t3',
  'wood_storage_t4',
  'wood_storage_t5',
  'stone_storage_t1',
  'stone_storage_t2',
  'stone_storage_t3',
  'stone_storage_t4',
  'stone_storage_t5',
  'granary_barn_t1',
  'granary_barn_t2',
  'granary_barn_t3',
  'granary_barn_t4',
  'granary_barn_t5',
  'wheat_storage_t1',
  'wheat_storage_t2',
  'wheat_storage_t3',
  'wheat_storage_t4',
  'wheat_storage_t5',
  'chicken_coop_t1',
  'chicken_coop_t2',
  'chicken_coop_t3',
  'chicken_coop_t4',
  'chicken_coop_t5',
  'sheep_pasture_t1',
  'sheep_pasture_t2',
  'sheep_pasture_t3',
  'sheep_pasture_t4',
  'sheep_pasture_t5',
  'cow_pasture_t1',
  'cow_pasture_t2',
  'cow_pasture_t3',
  'cow_pasture_t4',
  'cow_pasture_t5',
  'pig_pen_t1',
  'pig_pen_t2',
  'pig_pen_t3',
  'pig_pen_t4',
  'pig_pen_t5',
  'windmill_lv1',
  'windmill_lv2',
  'windmill_lv3',
  'windmill_lv4',
  'windmill_lv5',
  'windmill_lv6',
  'windmill_lv7',
  'windmill_lv8',
  'windmill_lv9',
  'windmill_lv10',
  'windmill_t1',
  'windmill_t2',
  'windmill_t3',
  'windmill_t4',
  'windmill_t5',
  'bakery_lv1',
  'bakery_lv2',
  'bakery_lv3',
  'bakery_lv4',
  'bakery_lv5',
  'bakery_lv6',
  'bakery_lv7',
  'bakery_lv8',
  'bakery_lv9',
  'bakery_lv10',
  'bakery_t1',
  'bakery_t2',
  'bakery_t3',
  'bakery_t4',
  'bakery_t5',
  'smokehouse_t1',
  'smokehouse_t2',
  'smokehouse_t3',
  'smokehouse_t4',
  'smokehouse_t5',
  'dairy_t1',
  'dairy_t2',
  'dairy_t3',
  'dairy_t4',
  'dairy_t5',
  'loom_t1',
  'loom_t2',
  'loom_t3',
  'loom_t4',
  'loom_t5',
  'sawmill_lv1',
  'sawmill_lv2',
  'sawmill_lv3',
  'sawmill_lv4',
  'sawmill_lv5',
  'sawmill_lv6',
  'sawmill_lv7',
  'sawmill_lv8',
  'sawmill_lv9',
  'sawmill_lv10',
  'sawmill_t1',
  'sawmill_t2',
  'sawmill_t3',
  'sawmill_t4',
  'sawmill_t5',
  'stonemason_lv1',
  'stonemason_lv2',
  'stonemason_lv3',
  'stonemason_lv4',
  'stonemason_lv5',
  'stonemason_lv6',
  'stonemason_lv7',
  'stonemason_lv8',
  'stonemason_lv9',
  'stonemason_lv10',
  'stonemason_t1',
  'stonemason_t2',
  'stonemason_t3',
  'stonemason_t4',
  'stonemason_t5',
  'town_well',
  // 18 Plantable 3-Stage Crop Bed Meshes (6 crops x s1..s3)
  'crop_wheat_s1',
  'crop_wheat_s2',
  'crop_wheat_s3',
  'crop_carrot_s1',
  'crop_carrot_s2',
  'crop_carrot_s3',
  'crop_corn_s1',
  'crop_corn_s2',
  'crop_corn_s3',
  'crop_potato_s1',
  'crop_potato_s2',
  'crop_potato_s3',
  'crop_cabbage_s1',
  'crop_cabbage_s2',
  'crop_cabbage_s3',
  'crop_pumpkin_s1',
  'crop_pumpkin_s2',
  'crop_pumpkin_s3',
  // 16 Trees (4 species x 4 stages; 1:1 manifest parity, while willow is skipped by boot & background stream)
  'tree_oak_sapling',
  'tree_oak_young',
  'tree_oak_mature',
  'tree_oak_ancient',
  'tree_pine_sapling',
  'tree_pine_young',
  'tree_pine_mature',
  'tree_pine_ancient',
  'tree_birch_sapling',
  'tree_birch_young',
  'tree_birch_mature',
  'tree_birch_ancient',
  'tree_willow_sapling',
  'tree_willow_young',
  'tree_willow_mature',
  'tree_willow_ancient',
  // Flora & Environment Props
  'rock_slab_a',
  'rock_slab_b',
  'rim_forest_base',
  'rim_rock_base',
  'bush_berry',
  'bush_fern',
  'stepping_stones',
  'lantern_post',
  'reed_clump',
  'lily_pad',
  'pond_shore_rocks',
  'pond_lily_leaf',
  'pond_driftwood',
  'wildflower_clump',
  'survey_stake',
  'survey_cairn',
  // Scaffolds & Organic Paths
  'scaffold_3x3',
  'scaffold_4x4',
  'scaffold_5x5',
  'scaffold_6x6',
  'scaffold_7x7',
  'path_dirt',
  'path_stone',
  // Subunit Borders, Rotatable Gates/Benches, Lighting & Obstacles
  'wood_fence',
  'wood_fence_arm',
  'stone_wall',
  'stone_wall_arm',
  'trimmed_hedge',
  'trimmed_hedge_arm',
  'wood_torch',
  'street_lamp',
  'wood_gate',
  'stone_gate',
  'stone_arch_gate',
  'wood_bench',
  'obstacle_brambles',
  'obstacle_field_stone',
  'obstacle_dense_shrub',
  'obstacle_mossy_boulder',
  // Active-Play & Traveling Cart Props (retired stall/pier/boat kept strictly for 247-model manifest.json parity)
  'merchant_wagon',
  'frontier_market_stall',
  'coastal_trade_pier',
  'trade_boat',
  'prop_fishing_bobber',
  'prop_water_barrel',
  'forage_berries',
  'forage_branch',
  'forage_pebbles',
  // Wildlife & Multi-Species Livestock
  'wildlife_duck_mallard',
  'wildlife_duck_hen',
  'wildlife_deer',
  'wildlife_rabbit',
  'wildlife_bird',
  'wildlife_sheep',
  'livestock_chicken',
  'livestock_chick',
  'livestock_lamb',
  'livestock_cow',
  'livestock_calf',
  'livestock_pig',
  'livestock_piglet',
  // Villager Roles + Carry Props + Swappable Tools
  'villager_mayor',
  'villager_idle',
  'villager_lumberjack',
  'villager_farmer',
  'villager_miner',
  'villager_hauler',
  'villager_baker',
  'villager_shepherd',
  'villager_sawyer',
  'villager_stonemason',
  'villager_miller',
  'villager_cook',
  'villager_dairyman',
  'villager_weaver',
  'villager_rancher',
  'villager_townsfolk_b',
  'villager_townsfolk_c',
  'villager_townsfolk_d',
  'villager_builder',
  // Deferred Multi-Character Villager Variants (streamed in background after cold boot!)
  'villager_townsfolk_e',
  'villager_townsfolk_f',
  'villager_townsfolk_g',
  'villager_townsfolk_h',
  'villager_farmer_b',
  'villager_farmer_c',
  'villager_lumberjack_b',
  'villager_lumberjack_c',
  'villager_miner_b',
  'villager_miner_c',
  'villager_hauler_b',
  'villager_hauler_c',
  'villager_builder_b',
  'villager_baker_b',
  'villager_miller_b',
  'villager_sawyer_b',
  'villager_stonemason_b',
  'villager_shepherd_b',
  'villager_rancher_b',
  'villager_cook_b',
  'villager_dairyman_b',
  'villager_weaver_b',
  'carry_wood',
  'carry_stone',
  'carry_wheat',
  'carry_milled_lumber',
  'carry_cut_stone',
  'carry_wool',
  'carry_food',
  'carry_crop_crate',
  'carry_flour_sack',
  'carry_feed_sack',
  'carry_eggs_basket',
  'carry_milk_churn',
  'carry_meat_crate',
  'carry_dairy_crate',
  'carry_cloth_bolt',
  'carry_woodcraft',
  'carry_stonework',
  'carry_fish_basket',
  'tool_axe',
  'tool_pickaxe',
  'tool_shovel',
  'tool_watering_can',
  'tool_water_bucket',
  'tool_fishing_rod',
  'tool_hammer',
] as const;

export type HeroModelId = (typeof HERO_SLICE_MODEL_IDS)[number] | string;

/** Building families with dedicated individual `lv1..lv10` GLB models. */
export const PER_LEVEL_BUILDING_TYPES: ReadonlySet<BuildingType> = new Set<BuildingType>([
  'TOWN_HALL',
  'COTTAGE',
  'BAKERY',
  'WINDMILL',
  'SAWMILL',
  'FARM_PLOT',
  'LOGGING_CAMP',
  'STONE_QUARRY',
  'STONEMASON',
]);

const PER_LEVEL_LEGACY_TIER_ALIASES: readonly string[] = Array.from(
  PER_LEVEL_BUILDING_TYPES,
).flatMap((type) => {
  const slug = type.toLowerCase();
  return [1, 2, 3, 4, 5].map((t) => `${slug}_t${t}`);
});

/** Retired or superseded models kept in `HERO_SLICE_MODEL_IDS` solely for `manifest.json` parity (never preloaded/streamed). */
const RETIRED_UNUSED_MODEL_IDS = new Set<string>([
  'frontier_market_stall',
  'coastal_trade_pier',
  'trade_boat',
  'wheat_farm_t1',
  'wheat_farm_t2',
  'wheat_farm_t3',
  'wheat_farm_t4',
  'wheat_farm_t5',
  'wheat_storage_t1',
  'wheat_storage_t2',
  'wheat_storage_t3',
  'wheat_storage_t4',
  'wheat_storage_t5',
  ...PER_LEVEL_LEGACY_TIER_ALIASES,
]);

function bootEssentialPriority(id: string): number {
  if (id.startsWith('villager_') || id === 'merchant_wagon' || id.startsWith('forage_')) {
    return 0;
  }
  if (
    id.endsWith('_t1') ||
    id.endsWith('_lv1') ||
    id === 'town_well' ||
    id === 'tool_water_bucket' ||
    id === 'prop_water_barrel' ||
    id.startsWith('scaffold_') ||
    id.startsWith('path_') ||
    id.startsWith('wood_fence') ||
    id === 'wood_gate'
  ) {
    return 1;
  }
  if (
    id.startsWith('wildlife_') ||
    id.startsWith('livestock_') ||
    id.startsWith('tree_') ||
    id.startsWith('obstacle_') ||
    id.startsWith('crop_')
  ) {
    return 2;
  }
  return 3;
}

const DEFERRED_VILLAGER_VARIANT_IDS = new Set<string>([
  'villager_townsfolk_e',
  'villager_townsfolk_f',
  'villager_townsfolk_g',
  'villager_townsfolk_h',
  'villager_farmer_b',
  'villager_farmer_c',
  'villager_lumberjack_b',
  'villager_lumberjack_c',
  'villager_miner_b',
  'villager_miner_c',
  'villager_hauler_b',
  'villager_hauler_c',
  'villager_builder_b',
  'villager_baker_b',
  'villager_miller_b',
  'villager_sawyer_b',
  'villager_stonemason_b',
  'villager_shepherd_b',
  'villager_rancher_b',
  'villager_cook_b',
  'villager_dairyman_b',
  'villager_weaver_b',
]);

/**
 * Compact cold-boot asset subset (~12.4 MB vs 37.9 MB full set):
 * includes 100% of wilderness, flora, paths, props, base 19 villagers, wildlife, scaffolds,
 * and Tier-1 (`_t1`) starter buildings; prioritized so villagers, Traveling Cart,
 * Nature Finds, and Tier-1 structures load first even on slow networks!
 */
export const BOOT_ESSENTIAL_MODEL_IDS: readonly string[] = HERO_SLICE_MODEL_IDS.filter(
  (id) =>
    !/_t[2-5]$/.test(id) &&
    !/_lv([2-9]|10)$/.test(id) &&
    !id.startsWith('tree_willow_') &&
    !RETIRED_UNUSED_MODEL_IDS.has(id) &&
    !DEFERRED_VILLAGER_VARIANT_IDS.has(id),
).sort((a, b) => bootEssentialPriority(a) - bootEssentialPriority(b));

/**
 * Maps building levels 1–10 onto the 5 standalone visual tiers (`t1..t5`):
 * - `Lv.1`    -> Tier 1 (primitive frontier starter camp / tent / tarp)
 * - `Lv.2–3`  -> Tier 2 (rustic notched-log & golden-thatch timber cabins)
 * - `Lv.4–5`  -> Tier 3 (clay-daub & cedar-shingle / half-timber village)
 * - `Lv.6–7`  -> Tier 4 (dressed limestone & cantilevered upper-story guild)
 * - `Lv.8–10` -> Tier 5 (masterwork civic stone/slate & brass-trimmed estate)
 */
export function buildingTierForLevel(level: number): 1 | 2 | 3 | 4 | 5 {
  if (level <= 1) return 1;
  if (level <= 3) return 2;
  if (level <= 5) return 3;
  if (level <= 7) return 4;
  return 5;
}

export function buildingModelIdFor(type: BuildingType, level: number): string {
  if (type === 'TOWN_WELL') return 'town_well';
  if (PER_LEVEL_BUILDING_TYPES.has(type)) {
    const lv = Math.max(1, Math.min(10, Math.floor(level)));
    return `${type.toLowerCase()}_lv${lv}`;
  }
  return `${type.toLowerCase()}_t${buildingTierForLevel(level)}`;
}

export function isBuildingModelId(modelId: string): boolean {
  if (modelId.startsWith('scaffold_')) return true;
  return BUILDING_MODEL_PREFIXES.some((prefix) => modelId.startsWith(prefix));
}

export const VILLAGER_MODEL_IDS = [
  'villager_mayor',
  'villager_idle',
  'villager_lumberjack',
  'villager_farmer',
  'villager_miner',
  'villager_hauler',
  'villager_baker',
  'villager_shepherd',
  'villager_sawyer',
  'villager_stonemason',
  'villager_miller',
  'villager_cook',
  'villager_dairyman',
  'villager_weaver',
  'villager_rancher',
  'villager_townsfolk_b',
  'villager_townsfolk_c',
  'villager_townsfolk_d',
  'villager_builder',
] as const;

export type VillagerModelId = (typeof VILLAGER_MODEL_IDS)[number];

/**
 * Deferred 22-model multi-character villager cast variants streamed smoothly in the
 * background after cold boot (zero cold-boot payload growth; falls back seamlessly to
 * its preloaded base archetype in `resolveFallbackModelId` until streamed).
 */
export const VILLAGER_VARIANT_MODEL_IDS = [
  'villager_townsfolk_e',
  'villager_townsfolk_f',
  'villager_townsfolk_g',
  'villager_townsfolk_h',
  'villager_farmer_b',
  'villager_farmer_c',
  'villager_lumberjack_b',
  'villager_lumberjack_c',
  'villager_miner_b',
  'villager_miner_c',
  'villager_hauler_b',
  'villager_hauler_c',
  'villager_builder_b',
  'villager_baker_b',
  'villager_miller_b',
  'villager_sawyer_b',
  'villager_stonemason_b',
  'villager_shepherd_b',
  'villager_rancher_b',
  'villager_cook_b',
  'villager_dairyman_b',
  'villager_weaver_b',
] as const;

export type VillagerVariantModelId = (typeof VILLAGER_VARIANT_MODEL_IDS)[number];

export const ALL_VILLAGER_MODEL_IDS = [
  ...VILLAGER_MODEL_IDS,
  ...VILLAGER_VARIANT_MODEL_IDS,
] as const;

export type AnyVillagerModelId = (typeof ALL_VILLAGER_MODEL_IDS)[number];

export const VILLAGER_SWAPPABLE_TOOL_IDS = [
  'tool_axe',
  'tool_pickaxe',
  'tool_shovel',
  'tool_watering_can',
  'tool_water_bucket',
  'tool_fishing_rod',
  'tool_hammer',
] as const;

export type VillagerSwappableToolId = (typeof VILLAGER_SWAPPABLE_TOOL_IDS)[number];

const ARTICULATED_RIG_NODE_NAMES_LOWER = new Set<string>([
  'hips',
  'body',
  'chest',
  'head',
  'arm_l',
  'forearm_l',
  'arm_r',
  'forearm_r',
  'leg_l',
  'shin_l',
  'leg_r',
  'shin_r',
  'tool_socket',
  'carry_socket',
]);

export function isDynamicNodeName(name: string): boolean {
  return (
    ARTICULATED_RIG_NODE_NAMES_LOWER.has(name.toLowerCase()) ||
    name.startsWith('Stock_') ||
    name.startsWith('WheatPile_') ||
    name.startsWith('BedSlot_') ||
    name.startsWith('Trough_Feed_') ||
    name.startsWith('Cargo_') ||
    name.startsWith('Quarry_') ||
    name.startsWith('DirtTrail_') ||
    name === 'Windmill_Sails' ||
    name === 'Sawmill_Wheel' ||
    name === 'Sawmill_Saw' ||
    name === 'Sawmill_Blade' ||
    name === 'Sawmill_Carriage' ||
    name === 'Sawmill_Capstan' ||
    name === 'Sawmill_Beam' ||
    name === 'Sawmill_PumpBar' ||
    name.startsWith('Rotor_') ||
    name === 'Flame' ||
    name.startsWith('Prop_') ||
    name.startsWith('Bucket_') ||
    name.startsWith('Barrel_') ||
    name.startsWith('Well_')
  );
}

export function hasDynamicAncestor(
  obj: THREE.Object3D,
  stopAt?: THREE.Object3D,
): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur && cur !== stopAt) {
    if (isDynamicNodeName(cur.name)) return true;
    cur = cur.parent;
  }
  return false;
}

export interface LocalLightSocket {
  readonly localPosition: THREE.Vector3;
  readonly radius: number;
  readonly kind: LightSocketKind;
}

export interface TemplateMeshPart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;
  readonly localMatrix: THREE.Matrix4;
  readonly castsShadow: boolean;
  readonly isFoliageShadow: boolean;
}

const VOXEL_RES = 10;

export interface CoarseOccupancyGrid {
  readonly min: THREE.Vector3;
  readonly size: THREE.Vector3;
  readonly bits: Uint32Array;
}

export interface LoadedAssetTemplate {
  readonly id: string;
  readonly root: THREE.Group;
  readonly sockets: readonly LocalLightSocket[];
  readonly localBounds: THREE.Box3;
  readonly occupancy: CoarseOccupancyGrid | null;
  readonly instancedParts: readonly TemplateMeshPart[];
  readonly isFallback: boolean;
}

export function treeModelId(species: TreeSpecies, stage: TreeGrowthStage): string {
  return `tree_${species.toLowerCase()}_${stage.toLowerCase()}`;
}

interface MaterialClassification {
  readonly kind: QuackMaterialKind;
  readonly castsShadow: boolean;
  readonly sheen: number;
  readonly windStrength?: number;
  readonly windHeightRef?: number;
}

function surfaceSheenForMaterialName(name: string): number {
  if (name.includes('Gold') || name.includes('Brass')) return 0.76;
  if (name.includes('Water')) return 0.68;
  if (name.includes('Iron')) return 0.50;
  if (name.startsWith('Mat_Arch_Roof')) return 0.22;
  if (
    name.startsWith('Mat_Arch_Stone') ||
    name.startsWith('Mat_Arch_Plinth') ||
    name.startsWith('Mat_Arch_Brick') ||
    name.startsWith('Mat_Rock_')
  ) {
    return 0.17;
  }
  if (
    name.startsWith('Mat_Arch_Timber') ||
    name.includes('Wood') ||
    name.includes('Barrel') ||
    name.includes('Crate') ||
    name.includes('Log')
  ) {
    return 0.14;
  }
  return 0.03;
}

export function classifyGroundMaterialKind(rawName: string): 'road' | 'ground' {
  const name = rawName.trim();
  if (
    name === 'Mat_GroundNoOutline_Path' ||
    name === 'Mat_GroundNoOutline_DirtPath' ||
    name === 'Mat_GroundNoOutline_Cobble' ||
    name === 'Mat_GroundNoOutline_StonePath' ||
    name === 'Mat_GroundNoOutline_Stone' ||
    name === 'Mat_GroundNoOutline_Sandstone' ||
    name === 'Mat_GroundNoOutline_Sand' ||
    name === 'Mat_GroundNoOutline_Soil' ||
    name === 'Mat_GroundNoOutline_Ash'
  ) {
    return 'road';
  }
  return 'ground';
}

function classifyMaterialName(rawName: string, modelId: string): MaterialClassification {
  const name = rawName.trim();
  if (name.startsWith('Emissive_Window')) {
    return { kind: 'emissive_window', castsShadow: false, sheen: 0.0 };
  }
  if (name.startsWith('Emissive_Lantern')) {
    return { kind: 'emissive_lantern', castsShadow: false, sheen: 0.0 };
  }
  if (name.startsWith('Emissive_Hearth')) {
    return { kind: 'emissive_hearth', castsShadow: false, sheen: 0.0 };
  }
  if (name.startsWith('Mat_Prop_Flame')) {
    return { kind: 'emissive_flame', castsShadow: false, sheen: 0.0 };
  }
  if (name.startsWith('Mat_GroundNoOutline_')) {
    const kind = classifyGroundMaterialKind(name);
    const sheen =
      kind === 'road' &&
      (name.includes('Cobble') || name.includes('Stone') || name.includes('Sandstone'))
        ? 0.08
        : 0.05;
    return { kind, castsShadow: false, sheen };
  }
  if (name.startsWith('Mat_Arch_')) {
    return { kind: 'arch', castsShadow: true, sheen: surfaceSheenForMaterialName(name) };
  }
  if (name.startsWith('Mat_Foliage_Wheat')) {
    return {
      kind: 'foliage',
      castsShadow: true,
      sheen: 0.0,
      windStrength: 0.036,
      windHeightRef: 0.85,
    };
  }
  if (name.startsWith('Mat_Foliage_Canopy')) {
    // Embedded full-height woodland trees inside lumberjack_camp_lv1 & quarry_lv1 breathe naturally!
    return {
      kind: 'foliage',
      castsShadow: true,
      sheen: 0.0,
      windStrength: 0.042,
      windHeightRef: 2.35,
    };
  }
  if (name.startsWith('Mat_Foliage_')) {
    const isBuildingAttachment =
      name.includes('Flowerbox') ||
      name.includes('Box') ||
      name.includes('Shrub') ||
      name.includes('Moss') ||
      isBuildingModelId(modelId) ||
      modelId.startsWith('trimmed_hedge');
    const isSmallBush =
      modelId.startsWith('bush_') ||
      modelId.startsWith('forage_') ||
      modelId === 'obstacle_brambles' ||
      modelId === 'obstacle_dense_shrub';
    return {
      kind: 'foliage',
      castsShadow: true,
      sheen: 0.0,
      windStrength: isBuildingAttachment ? 0.0 : isSmallBush ? 0.028 : 0.055,
      windHeightRef: isSmallBush ? 0.85 : 2.8,
    };
  }
  if (
    name.startsWith('Mat_Trunk_') ||
    name.startsWith('Mat_Rock_') ||
    name.startsWith('Mat_Prop_') ||
    name.startsWith('Mat_Char_')
  ) {
    return {
      kind: 'prop',
      castsShadow: true,
      sheen: surfaceSheenForMaterialName(name),
    };
  }

  if (modelId === 'stepping_stones') {
    return { kind: 'road', castsShadow: false, sheen: 0.08 };
  }
  if (
    modelId === 'wildflower_clump' ||
    modelId === 'reed_clump' ||
    modelId === 'lily_pad' ||
    modelId === 'pond_lily_leaf'
  ) {
    return { kind: 'ground', castsShadow: false, sheen: 0.05 };
  }
  return { kind: 'prop', castsShadow: true, sheen: 0.1 };
}

export function attachMaterialPropsAttribute(
  geo: THREE.BufferGeometry,
  sheen: number,
  windStrength = 0.0,
  windHeightRef = 2.2,
): void {
  const posAttr = geo.getAttribute('position');
  if (!posAttr) return;
  const count = posAttr.count;
  const aoAttr = geo.getAttribute('_ao');
  const colAttr = geo.getAttribute('color');
  const hasAlphaAo = !aoAttr && Boolean(colAttr && colAttr.itemSize === 4);
  const propsArr = new Float32Array(count * 4);

  for (let i = 0; i < count; i += 1) {
    // Support both packed v0.6.0 `COLOR_0.a` 24-ray BVH AO and legacy separate `_AO` float buffers
    const ao = aoAttr ? aoAttr.getX(i) : hasAlphaAo ? colAttr.getW(i) : 1.0;
    const p4 = i * 4;
    // Store occlusion = `1 - ao` + exact per-vertex wind parameters `(aoOcc, sheen, windStrength, windHeightRef)`
    // so main pass and unified override shadow pass share 100% bit-identical vertex displacement!
    propsArr[p4] = Math.max(0, Math.min(0.70, 1.0 - ao));
    propsArr[p4 + 1] = sheen;
    propsArr[p4 + 2] = windStrength;
    propsArr[p4 + 3] = windHeightRef;
  }

  geo.setAttribute('aMaterialProps', new THREE.BufferAttribute(propsArr, 4));
  if (aoAttr) {
    geo.deleteAttribute('_ao');
  }
}

function isIdentityTransform(obj: THREE.Object3D): boolean {
  return (
    Math.abs(obj.position.x) < 1e-6 &&
    Math.abs(obj.position.y) < 1e-6 &&
    Math.abs(obj.position.z) < 1e-6 &&
    Math.abs(obj.quaternion.x) < 1e-6 &&
    Math.abs(obj.quaternion.y) < 1e-6 &&
    Math.abs(obj.quaternion.z) < 1e-6 &&
    Math.abs(obj.quaternion.w - 1) < 1e-6 &&
    Math.abs(obj.scale.x - 1) < 1e-6 &&
    Math.abs(obj.scale.y - 1) < 1e-6 &&
    Math.abs(obj.scale.z - 1) < 1e-6
  );
}

/**
 * Merges multiple compatible vertex-colored BufferGeometries (position, normal, color, aMaterialProps)
 * into one unified BufferGeometry so buildings with 15-21 material slots render in 2-3 draw calls!
 */
function mergeCompatibleGeometries(geos: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  for (const g of geos) {
    const vCount = g.getAttribute('position').count;
    const idx = g.getIndex();
    totalVerts += vCount;
    totalIndices += idx ? idx.count : vCount;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const matProps = new Float32Array(totalVerts * 4);
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (const g of geos) {
    const posAttr = g.getAttribute('position');
    const normAttr = g.getAttribute('normal');
    const colAttr = g.getAttribute('color');
    const propAttr = g.getAttribute('aMaterialProps');
    const vCount = posAttr.count;

    for (let i = 0; i < vCount; i += 1) {
      const p3 = (vOffset + i) * 3;
      const p4 = (vOffset + i) * 4;
      positions[p3] = posAttr.getX(i);
      positions[p3 + 1] = posAttr.getY(i);
      positions[p3 + 2] = posAttr.getZ(i);

      if (normAttr) {
        normals[p3] = normAttr.getX(i);
        normals[p3 + 1] = normAttr.getY(i);
        normals[p3 + 2] = normAttr.getZ(i);
      } else {
        normals[p3 + 1] = 1.0;
      }

      if (colAttr) {
        colors[p3] = colAttr.getX(i);
        colors[p3 + 1] = colAttr.getY(i);
        colors[p3 + 2] = colAttr.getZ(i);
      } else {
        colors[p3] = 1.0;
        colors[p3 + 1] = 1.0;
        colors[p3 + 2] = 1.0;
      }

      if (propAttr) {
        matProps[p4] = propAttr.getX(i);
        matProps[p4 + 1] = propAttr.getY(i);
        matProps[p4 + 2] = propAttr.itemSize >= 4 ? propAttr.getZ(i) : 0.0;
        matProps[p4 + 3] = propAttr.itemSize >= 4 ? propAttr.getW(i) : 2.2;
      } else {
        matProps[p4 + 3] = 2.2;
      }
    }

    const idx = g.getIndex();
    if (idx) {
      for (let j = 0; j < idx.count; j += 1) {
        indices[iOffset + j] = idx.getX(j) + vOffset;
      }
      iOffset += idx.count;
    } else {
      for (let j = 0; j < vCount; j += 1) {
        indices[iOffset + j] = vOffset + j;
      }
      iOffset += vCount;
    }

    vOffset += vCount;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setAttribute('aMaterialProps', new THREE.BufferAttribute(matProps, 4));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function setVoxelBit(bits: Uint32Array, vx: number, vy: number, vz: number): void {
  if (vx < 0 || vx >= VOXEL_RES || vy < 0 || vy >= VOXEL_RES || vz < 0 || vz >= VOXEL_RES) return;
  const linear = (vy * VOXEL_RES + vz) * VOXEL_RES + vx;
  bits[linear >>> 5]! |= 1 << (linear & 31);
}

function buildCoarseOccupancyGrid(root: THREE.Object3D, bounds: THREE.Box3): CoarseOccupancyGrid | null {
  const size = new THREE.Vector3();
  bounds.getSize(size);
  if (size.x < 0.05 || size.y < 0.05 || size.z < 0.05) return null;

  const bits = new Uint32Array(Math.ceil((VOXEL_RES * VOXEL_RES * VOXEL_RES) / 32));
  const invX = VOXEL_RES / size.x;
  const invY = VOXEL_RES / size.y;
  const invZ = VOXEL_RES / size.z;
  const tmpV = new THREE.Vector3();

  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || hasDynamicAncestor(obj, root)) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const mat = mesh.matrixWorld;
    for (let i = 0; i < pos.count; i += 1) {
      tmpV.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(mat);
      const vx = Math.min(VOXEL_RES - 1, Math.max(0, Math.floor((tmpV.x - bounds.min.x) * invX)));
      const vy = Math.min(VOXEL_RES - 1, Math.max(0, Math.floor((tmpV.y - bounds.min.y) * invY)));
      const vz = Math.min(VOXEL_RES - 1, Math.max(0, Math.floor((tmpV.z - bounds.min.z) * invZ)));
      setVoxelBit(bits, vx, vy, vz);
      // Slight horizontal 1-cell dilation around upper spires/roofs so cursor picking feels generous
      if (vy >= 3) {
        setVoxelBit(bits, vx - 1, vy, vz);
        setVoxelBit(bits, vx + 1, vy, vz);
        setVoxelBit(bits, vx, vy, vz - 1);
        setVoxelBit(bits, vx, vy, vz + 1);
      }
    }
  });

  return {
    min: bounds.min.clone(),
    size,
    bits,
  };
}

/**
 * Fast `< 0.001ms` ray-vs-coarse-occupancy test in building-local space (replaces brute-force
 * 24,412-triangle JS mesh raycasts on desktop mouse hover!).
 */
export function rayHitsCoarseOccupancy(
  grid: CoarseOccupancyGrid,
  localOrigin: THREE.Vector3,
  localDir: THREE.Vector3,
): boolean {
  const minX = grid.min.x;
  const minY = grid.min.y;
  const minZ = grid.min.z;
  const maxX = minX + grid.size.x;
  const maxY = minY + grid.size.y;
  const maxZ = minZ + grid.size.z;

  const invDx = Math.abs(localDir.x) > 1e-7 ? 1 / localDir.x : 1e7;
  const invDy = Math.abs(localDir.y) > 1e-7 ? 1 / localDir.y : 1e7;
  const invDz = Math.abs(localDir.z) > 1e-7 ? 1 / localDir.z : 1e7;

  const t1 = (minX - localOrigin.x) * invDx;
  const t2 = (maxX - localOrigin.x) * invDx;
  const t3 = (minY - localOrigin.y) * invDy;
  const t4 = (maxY - localOrigin.y) * invDy;
  const t5 = (minZ - localOrigin.z) * invDz;
  const t6 = (maxZ - localOrigin.z) * invDz;

  const tEnter = Math.max(0, Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
  const tExit = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));
  if (tExit < tEnter) return false;

  const steps = 20;
  const dt = (tExit - tEnter) / steps;
  const scaleX = VOXEL_RES / grid.size.x;
  const scaleY = VOXEL_RES / grid.size.y;
  const scaleZ = VOXEL_RES / grid.size.z;

  for (let s = 0; s <= steps; s += 1) {
    const t = tEnter + s * dt;
    const px = localOrigin.x + localDir.x * t;
    const py = localOrigin.y + localDir.y * t;
    const pz = localOrigin.z + localDir.z * t;
    const vx = Math.min(VOXEL_RES - 1, Math.max(0, Math.floor((px - minX) * scaleX)));
    const vy = Math.min(VOXEL_RES - 1, Math.max(0, Math.floor((py - minY) * scaleY)));
    const vz = Math.min(VOXEL_RES - 1, Math.max(0, Math.floor((pz - minZ) * scaleZ)));
    const linear = (vy * VOXEL_RES + vz) * VOXEL_RES + vx;
    if ((grid.bits[linear >>> 5]! & (1 << (linear & 31))) !== 0) {
      return true;
    }
  }
  return false;
}

/**
 * Compact flat-array Triangle BVH for pixel-accurate `< 0.01ms` ray-mesh picking on buildings
 * with zero per-hover GC allocations.
 */
export interface MeshTriangleBvh {
  readonly triCount: number;
  readonly nodeCount: number;
  /** 6 floats per node: `[minX, minY, minZ, maxX, maxY, maxZ]`. */
  readonly nodeBounds: Float32Array;
  /**
   * 2 ints per node:
   * - Leaf (`meta[n*2 + 1] > 0`): `[triStart, triCount]`
   * - Internal (`meta[n*2 + 1] < 0`): `[leftChildIdx, -rightChildIdx]`
   */
  readonly nodeMeta: Int32Array;
  /** 9 floats per reordered triangle: `[v0x, v0y, v0z, e1x, e1y, e1z, e2x, e2y, e2z]`. */
  readonly triPositions: Float32Array;
}

const BVH_LEAF_MAX_TRIS = 6;
const BVH_MAX_DEPTH = 32;
const TRIANGLE_BVH_CACHE = new WeakMap<THREE.BufferGeometry, MeshTriangleBvh>();
const BVH_TRAVERSAL_STACK = new Int32Array(128);
const BVH_TRAVERSAL_DIST = new Float32Array(128);
const TMP_BVH_INV_MAT = new THREE.Matrix4();
const TMP_BVH_LOCAL_RAY = new THREE.Ray();
const TMP_BVH_HIT = new THREE.Vector3();

export function buildMeshTriangleBvh(geo: THREE.BufferGeometry): MeshTriangleBvh {
  const posAttr = geo.getAttribute('position');
  if (!posAttr) {
    return {
      triCount: 0,
      nodeCount: 0,
      nodeBounds: new Float32Array(0),
      nodeMeta: new Int32Array(0),
      triPositions: new Float32Array(0),
    };
  }
  const indexAttr = geo.getIndex();
  const triCount = indexAttr
    ? Math.floor(indexAttr.count / 3)
    : Math.floor(posAttr.count / 3);
  if (triCount <= 0) {
    return {
      triCount: 0,
      nodeCount: 0,
      nodeBounds: new Float32Array(0),
      nodeMeta: new Int32Array(0),
      triPositions: new Float32Array(0),
    };
  }

  const rawTris = new Float32Array(triCount * 9);
  const triBounds = new Float32Array(triCount * 6);
  const triCentroids = new Float32Array(triCount * 3);
  const triIdx = new Uint32Array(triCount);

  for (let t = 0; t < triCount; t += 1) {
    triIdx[t] = t;
    const baseIdx = t * 3;
    const i0 = indexAttr ? indexAttr.getX(baseIdx) : baseIdx;
    const i1 = indexAttr ? indexAttr.getX(baseIdx + 1) : baseIdx + 1;
    const i2 = indexAttr ? indexAttr.getX(baseIdx + 2) : baseIdx + 2;

    const x0 = posAttr.getX(i0);
    const y0 = posAttr.getY(i0);
    const z0 = posAttr.getZ(i0);
    const x1 = posAttr.getX(i1);
    const y1 = posAttr.getY(i1);
    const z1 = posAttr.getZ(i1);
    const x2 = posAttr.getX(i2);
    const y2 = posAttr.getY(i2);
    const z2 = posAttr.getZ(i2);

    const p9 = t * 9;
    rawTris[p9] = x0;
    rawTris[p9 + 1] = y0;
    rawTris[p9 + 2] = z0;
    rawTris[p9 + 3] = x1 - x0;
    rawTris[p9 + 4] = y1 - y0;
    rawTris[p9 + 5] = z1 - z0;
    rawTris[p9 + 6] = x2 - x0;
    rawTris[p9 + 7] = y2 - y0;
    rawTris[p9 + 8] = z2 - z0;

    const minX = x0 < x1 ? (x0 < x2 ? x0 : x2) : x1 < x2 ? x1 : x2;
    const minY = y0 < y1 ? (y0 < y2 ? y0 : y2) : y1 < y2 ? y1 : y2;
    const minZ = z0 < z1 ? (z0 < z2 ? z0 : z2) : z1 < z2 ? z1 : z2;
    const maxX = x0 > x1 ? (x0 > x2 ? x0 : x2) : x1 > x2 ? x1 : x2;
    const maxY = y0 > y1 ? (y0 > y2 ? y0 : y2) : y1 > y2 ? y1 : y2;
    const maxZ = z0 > z1 ? (z0 > z2 ? z0 : z2) : z1 > z2 ? z1 : z2;

    const b6 = t * 6;
    triBounds[b6] = minX;
    triBounds[b6 + 1] = minY;
    triBounds[b6 + 2] = minZ;
    triBounds[b6 + 3] = maxX;
    triBounds[b6 + 4] = maxY;
    triBounds[b6 + 5] = maxZ;

    const c3 = t * 3;
    triCentroids[c3] = 0.5 * (minX + maxX);
    triCentroids[c3 + 1] = 0.5 * (minY + maxY);
    triCentroids[c3 + 2] = 0.5 * (minZ + maxZ);
  }

  const maxNodes = Math.max(1, 2 * triCount);
  const nodeBoundsTmp = new Float32Array(maxNodes * 6);
  const nodeMetaTmp = new Int32Array(maxNodes * 2);
  let nextNode = 0;

  const buildNode = (start: number, count: number, depth: number): number => {
    const nodeIdx = nextNode;
    nextNode += 1;

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let i = start; i < start + count; i += 1) {
      const tb = triIdx[i]! * 6;
      const tMinX = triBounds[tb]!;
      const tMinY = triBounds[tb + 1]!;
      const tMinZ = triBounds[tb + 2]!;
      const tMaxX = triBounds[tb + 3]!;
      const tMaxY = triBounds[tb + 4]!;
      const tMaxZ = triBounds[tb + 5]!;
      if (tMinX < minX) minX = tMinX;
      if (tMinY < minY) minY = tMinY;
      if (tMinZ < minZ) minZ = tMinZ;
      if (tMaxX > maxX) maxX = tMaxX;
      if (tMaxY > maxY) maxY = tMaxY;
      if (tMaxZ > maxZ) maxZ = tMaxZ;
    }

    const nb = nodeIdx * 6;
    nodeBoundsTmp[nb] = minX - 1e-5;
    nodeBoundsTmp[nb + 1] = minY - 1e-5;
    nodeBoundsTmp[nb + 2] = minZ - 1e-5;
    nodeBoundsTmp[nb + 3] = maxX + 1e-5;
    nodeBoundsTmp[nb + 4] = maxY + 1e-5;
    nodeBoundsTmp[nb + 5] = maxZ + 1e-5;

    if (count <= BVH_LEAF_MAX_TRIS || depth >= BVH_MAX_DEPTH) {
      nodeMetaTmp[nodeIdx * 2] = start;
      nodeMetaTmp[nodeIdx * 2 + 1] = count;
      return nodeIdx;
    }

    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMinZ = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;
    let cMaxZ = -Infinity;
    for (let i = start; i < start + count; i += 1) {
      const tc = triIdx[i]! * 3;
      const cx = triCentroids[tc]!;
      const cy = triCentroids[tc + 1]!;
      const cz = triCentroids[tc + 2]!;
      if (cx < cMinX) cMinX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cz < cMinZ) cMinZ = cz;
      if (cx > cMaxX) cMaxX = cx;
      if (cy > cMaxY) cMaxY = cy;
      if (cz > cMaxZ) cMaxZ = cz;
    }

    const ex = cMaxX - cMinX;
    const ey = cMaxY - cMinY;
    const ez = cMaxZ - cMinZ;
    let axis = 0;
    let maxExtent = ex;
    if (ey > maxExtent) {
      axis = 1;
      maxExtent = ey;
    }
    if (ez > maxExtent) {
      axis = 2;
      maxExtent = ez;
    }

    let leftCount: number;
    if (maxExtent < 1e-6) {
      leftCount = count >> 1;
    } else {
      const splitPos =
        axis === 0
          ? 0.5 * (cMinX + cMaxX)
          : axis === 1
            ? 0.5 * (cMinY + cMaxY)
            : 0.5 * (cMinZ + cMaxZ);
      let lo = start;
      let hi = start + count - 1;
      while (lo <= hi) {
        const cVal = triCentroids[triIdx[lo]! * 3 + axis]!;
        if (cVal < splitPos) {
          lo += 1;
        } else {
          const tmp = triIdx[lo]!;
          triIdx[lo] = triIdx[hi]!;
          triIdx[hi] = tmp;
          hi -= 1;
        }
      }
      leftCount = lo - start;
      if (leftCount === 0 || leftCount === count) {
        leftCount = count >> 1;
      }
    }

    const leftIdx = buildNode(start, leftCount, depth + 1);
    const rightIdx = buildNode(start + leftCount, count - leftCount, depth + 1);
    nodeMetaTmp[nodeIdx * 2] = leftIdx;
    nodeMetaTmp[nodeIdx * 2 + 1] = -rightIdx;
    return nodeIdx;
  };

  buildNode(0, triCount, 0);

  const triPositions = new Float32Array(triCount * 9);
  for (let i = 0; i < triCount; i += 1) {
    const src = triIdx[i]! * 9;
    const dst = i * 9;
    triPositions[dst] = rawTris[src]!;
    triPositions[dst + 1] = rawTris[src + 1]!;
    triPositions[dst + 2] = rawTris[src + 2]!;
    triPositions[dst + 3] = rawTris[src + 3]!;
    triPositions[dst + 4] = rawTris[src + 4]!;
    triPositions[dst + 5] = rawTris[src + 5]!;
    triPositions[dst + 6] = rawTris[src + 6]!;
    triPositions[dst + 7] = rawTris[src + 7]!;
    triPositions[dst + 8] = rawTris[src + 8]!;
  }

  return {
    triCount,
    nodeCount: nextNode,
    nodeBounds: nodeBoundsTmp.slice(0, nextNode * 6),
    nodeMeta: nodeMetaTmp.slice(0, nextNode * 2),
    triPositions,
  };
}

function getOrBuildMeshTriangleBvh(geo: THREE.BufferGeometry): MeshTriangleBvh {
  let cached = TRIANGLE_BVH_CACHE.get(geo);
  if (!cached) {
    cached = buildMeshTriangleBvh(geo);
    TRIANGLE_BVH_CACHE.set(geo, cached);
  }
  return cached;
}

function intersectAabbSlab(
  nodeBounds: Float32Array,
  base: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  invDx: number,
  invDy: number,
  invDz: number,
  maxT: number,
): number {
  let tMin = 0;
  let tMax = maxT;

  const minX = nodeBounds[base]!;
  const maxX = nodeBounds[base + 3]!;
  if (Math.abs(dx) < 1e-12) {
    if (ox < minX || ox > maxX) return Infinity;
  } else {
    let t0 = (minX - ox) * invDx;
    let t1 = (maxX - ox) * invDx;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMax < tMin) return Infinity;
  }

  const minY = nodeBounds[base + 1]!;
  const maxY = nodeBounds[base + 4]!;
  if (Math.abs(dy) < 1e-12) {
    if (oy < minY || oy > maxY) return Infinity;
  } else {
    let t0 = (minY - oy) * invDy;
    let t1 = (maxY - oy) * invDy;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMax < tMin) return Infinity;
  }

  const minZ = nodeBounds[base + 2]!;
  const maxZ = nodeBounds[base + 5]!;
  if (Math.abs(dz) < 1e-12) {
    if (oz < minZ || oz > maxZ) return Infinity;
  } else {
    let t0 = (minZ - oz) * invDz;
    let t1 = (maxZ - oz) * invDz;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMax < tMin) return Infinity;
  }

  return tMin;
}

/**
 * Nearest-child-first iterative ray-vs-Triangle-BVH query in mesh-local space.
 * Returns nearest hit distance `t >= 0` or `null` if no triangle is hit.
 */
export function raycastMeshTriangleBvh(
  localRay: THREE.Ray,
  bvh: MeshTriangleBvh,
  side: THREE.Side = THREE.DoubleSide,
  maxT = Infinity,
): number | null {
  if (bvh.nodeCount === 0 || bvh.triCount === 0) return null;

  const ox = localRay.origin.x;
  const oy = localRay.origin.y;
  const oz = localRay.origin.z;
  const dx = localRay.direction.x;
  const dy = localRay.direction.y;
  const dz = localRay.direction.z;
  const invDx = Math.abs(dx) >= 1e-12 ? 1 / dx : 0;
  const invDy = Math.abs(dy) >= 1e-12 ? 1 / dy : 0;
  const invDz = Math.abs(dz) >= 1e-12 ? 1 / dz : 0;

  let bestT = maxT;
  const nodeBounds = bvh.nodeBounds;
  const nodeMeta = bvh.nodeMeta;
  const triPositions = bvh.triPositions;

  const rootDist = intersectAabbSlab(
    nodeBounds,
    0,
    ox,
    oy,
    oz,
    dx,
    dy,
    dz,
    invDx,
    invDy,
    invDz,
    bestT,
  );
  if (rootDist === Infinity) return null;

  let sp = 0;
  BVH_TRAVERSAL_STACK[sp] = 0;
  BVH_TRAVERSAL_DIST[sp] = rootDist;
  sp += 1;

  while (sp > 0) {
    sp -= 1;
    if (BVH_TRAVERSAL_DIST[sp]! > bestT) continue;

    const nodeIdx = BVH_TRAVERSAL_STACK[sp]!;
    const m0 = nodeMeta[nodeIdx * 2]!;
    const m1 = nodeMeta[nodeIdx * 2 + 1]!;

    if (m1 > 0) {
      const end = m0 + m1;
      for (let t = m0; t < end; t += 1) {
        const base = t * 9;
        const v0x = triPositions[base]!;
        const v0y = triPositions[base + 1]!;
        const v0z = triPositions[base + 2]!;
        const e1x = triPositions[base + 3]!;
        const e1y = triPositions[base + 4]!;
        const e1z = triPositions[base + 5]!;
        const e2x = triPositions[base + 6]!;
        const e2y = triPositions[base + 7]!;
        const e2z = triPositions[base + 8]!;

        const px = dy * e2z - dz * e2y;
        const py = dz * e2x - dx * e2z;
        const pz = dx * e2y - dy * e2x;

        const det = e1x * px + e1y * py + e1z * pz;
        if (side === THREE.FrontSide) {
          if (det <= 1e-8) continue;
        } else if (side === THREE.BackSide) {
          if (det >= -1e-8) continue;
        } else {
          if (det > -1e-8 && det < 1e-8) continue;
        }

        const invDet = 1 / det;
        const tx = ox - v0x;
        const ty = oy - v0y;
        const tz = oz - v0z;
        const u = (tx * px + ty * py + tz * pz) * invDet;
        if (u < -1e-6 || u > 1 + 1e-6) continue;

        const qx = ty * e1z - tz * e1y;
        const qy = tz * e1x - tx * e1z;
        const qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * invDet;
        if (v < -1e-6 || u + v > 1 + 1e-6) continue;

        const hitT = (e2x * qx + e2y * qy + e2z * qz) * invDet;
        if (hitT >= 0 && hitT < bestT) {
          bestT = hitT;
        }
      }
    } else {
      const leftIdx = m0;
      const rightIdx = -m1;
      const dLeft = intersectAabbSlab(
        nodeBounds,
        leftIdx * 6,
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        invDx,
        invDy,
        invDz,
        bestT,
      );
      const dRight = intersectAabbSlab(
        nodeBounds,
        rightIdx * 6,
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        invDx,
        invDy,
        invDz,
        bestT,
      );

      if (dLeft !== Infinity && dRight !== Infinity) {
        if (dLeft <= dRight) {
          if (sp + 1 < BVH_TRAVERSAL_STACK.length) {
            BVH_TRAVERSAL_STACK[sp] = rightIdx;
            BVH_TRAVERSAL_DIST[sp] = dRight;
            sp += 1;
            BVH_TRAVERSAL_STACK[sp] = leftIdx;
            BVH_TRAVERSAL_DIST[sp] = dLeft;
            sp += 1;
          }
        } else if (sp + 1 < BVH_TRAVERSAL_STACK.length) {
          BVH_TRAVERSAL_STACK[sp] = leftIdx;
          BVH_TRAVERSAL_DIST[sp] = dLeft;
          sp += 1;
          BVH_TRAVERSAL_STACK[sp] = rightIdx;
          BVH_TRAVERSAL_DIST[sp] = dRight;
          sp += 1;
        }
      } else if (dLeft !== Infinity) {
        if (sp < BVH_TRAVERSAL_STACK.length) {
          BVH_TRAVERSAL_STACK[sp] = leftIdx;
          BVH_TRAVERSAL_DIST[sp] = dLeft;
          sp += 1;
        }
      } else if (dRight !== Infinity) {
        if (sp < BVH_TRAVERSAL_STACK.length) {
          BVH_TRAVERSAL_STACK[sp] = rightIdx;
          BVH_TRAVERSAL_DIST[sp] = dRight;
          sp += 1;
        }
      }
    }
  }

  return bestT < maxT ? bestT : null;
}

/**
 * Raycasts a world-space ray against all **visible** descendant meshes of `root` using lazily
 * cached flat-array Triangle BVHs. Manually skips invisible nodes and their entire subtrees
 * (so hidden `Stock_Primary_1..4`, hidden `DirtTrail_*`, and hidden crop stages never intercept
 * rays), with zero per-call GC allocations.
 *
 * Returns exact minimum world-space distance from `worldRay.origin`, or `null` if no visible
 * triangle was hit.
 */
export function raycastObjectTriangleBvh(
  worldRay: THREE.Ray,
  root: THREE.Object3D,
): number | null {
  if (!root.visible || root.userData?.isPickProxy) return null;
  root.updateWorldMatrix(true, false);

  let bestWorldDist = Infinity;

  const visit = (node: THREE.Object3D, isRoot: boolean): void => {
    if (!node.visible || node.userData?.isPickProxy) return;
    if (!isRoot) {
      node.updateWorldMatrix(false, false);
    }

    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && !(node as THREE.InstancedMesh).isInstancedMesh) {
      const geo = mesh.geometry;
      if (geo && geo.getAttribute('position')) {
        const det = mesh.matrixWorld.determinant();
        if (Math.abs(det) > 1e-12) {
          TMP_BVH_INV_MAT.copy(mesh.matrixWorld).invert();
          TMP_BVH_LOCAL_RAY.copy(worldRay).applyMatrix4(TMP_BVH_INV_MAT);
          const bvh = getOrBuildMeshTriangleBvh(geo);
          let side: THREE.Side = THREE.DoubleSide;
          if (!Array.isArray(mesh.material) && mesh.material) {
            side = mesh.material.side;
          } else if (Array.isArray(mesh.material) && mesh.material.length > 0) {
            const firstSide = mesh.material[0]!.side;
            side = mesh.material.every((m) => m.side === firstSide)
              ? firstSide
              : THREE.DoubleSide;
          }
          if (det < 0) {
            if (side === THREE.FrontSide) side = THREE.BackSide;
            else if (side === THREE.BackSide) side = THREE.FrontSide;
          }

          const localT = raycastMeshTriangleBvh(TMP_BVH_LOCAL_RAY, bvh, side);
          if (localT !== null) {
            TMP_BVH_HIT.copy(TMP_BVH_LOCAL_RAY.origin)
              .addScaledVector(TMP_BVH_LOCAL_RAY.direction, localT)
              .applyMatrix4(mesh.matrixWorld);
            const worldDist = TMP_BVH_HIT.distanceTo(worldRay.origin);
            if (worldDist < bestWorldDist) {
              bestWorldDist = worldDist;
            }
          }
        }
      }
    }

    const children = node.children;
    for (let i = 0; i < children.length; i += 1) {
      visit(children[i]!, false);
    }
  };

  visit(root, true);
  return bestWorldDist < Infinity ? bestWorldDist : null;
}

const MODEL_FETCH_TIMEOUT_MS = 7_000;
const MODEL_FETCH_RETRY_DELAY_MS = 250;
const BOOT_PRELOAD_CONCURRENCY = 8;
const BOOT_PRELOAD_MAX_WAIT_MS = 9_500;

async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  maxWaitMs?: number,
): Promise<void> {
  if (items.length === 0) return;
  let nextIdx = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const poolPromise = Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIdx < items.length) {
        const idx = nextIdx;
        nextIdx += 1;
        await worker(items[idx]!);
      }
    }),
  ).then(() => undefined);

  if (!maxWaitMs || maxWaitMs <= 0) {
    await poolPromise;
    return;
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, maxWaitMs);
  });
  try {
    await Promise.race([poolPromise, timeoutPromise]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function fetchArrayBufferWithTimeout(
  url: string,
  timeoutMs: number,
): Promise<ArrayBuffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    return await resp.arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

export interface BootPreloadOptions {
  readonly concurrency?: number;
  readonly maxWaitMs?: number;
  readonly onProgress?: (loaded: number, total: number) => void;
}

/**
 * Clean fallback mapping for Shared Asset Contract v1.0 models that may still be
 * in-flight from the parallel Blender pipeline: zero HTTP 404s and automatic
 * instant promotion to the real GLB the moment it lands in `manifest.json`!
 */
export function resolveFallbackModelId(id: string): string | null {
  const lvMatch = id.match(/^([a-z_]+)_lv([2-9]|10)$/);
  if (lvMatch) {
    return `${lvMatch[1]}_lv1`;
  }
  const tierMatch = id.match(/_t([1-5])$/);
  const tierSuffix = tierMatch ? `_t${tierMatch[1]}` : '_t1';
  if (id === 'farm_plot_lv1') return 'wheat_farm_t1';
  if (id.startsWith('farm_plot_')) return `wheat_farm${tierSuffix}`;
  if (id.startsWith('granary_barn_')) return `wheat_storage${tierSuffix}`;
  if (
    id.startsWith('chicken_coop_') ||
    id.startsWith('cow_pasture_') ||
    id.startsWith('pig_pen_')
  ) {
    return `sheep_pasture${tierSuffix}`;
  }
  if (id.startsWith('windmill_') || id.startsWith('smokehouse_')) {
    return id.endsWith('_lv1') ? 'bakery_lv1' : `bakery${tierSuffix}`;
  }
  if (id.startsWith('dairy_') || id.startsWith('loom_')) {
    return `cottage${tierSuffix}`;
  }
  if (id === 'scaffold_6x6') return 'scaffold_5x5';
  if (id === 'livestock_chicken' || id === 'livestock_chick') return 'wildlife_duck_hen';
  if (
    id === 'livestock_lamb' ||
    id === 'livestock_cow' ||
    id === 'livestock_calf' ||
    id === 'livestock_pig' ||
    id === 'livestock_piglet'
  ) {
    return 'wildlife_sheep';
  }
  if (id === 'frontier_market_stall' || id === 'trade_boat') return 'merchant_wagon';
  if (id === 'coastal_trade_pier') return 'wood_storage_t1';
  if (id === 'prop_fishing_bobber') return 'lily_pad';
  if (
    id === 'villager_mayor' ||
    id === 'villager_townsfolk_b' ||
    id === 'villager_townsfolk_c' ||
    id === 'villager_townsfolk_d' ||
    id === 'villager_townsfolk_e' ||
    id === 'villager_townsfolk_f' ||
    id === 'villager_townsfolk_g' ||
    id === 'villager_townsfolk_h'
  ) {
    return 'villager_idle';
  }
  const roleVariantMatch = id.match(/^(villager_[a-z]+)_[bc]$/);
  if (roleVariantMatch) {
    return roleVariantMatch[1]!;
  }
  if (id === 'villager_builder') return 'villager_sawyer';
  if (id === 'villager_miller' || id === 'villager_cook') return 'villager_baker';
  if (id === 'villager_dairyman') return 'villager_farmer';
  if (id === 'villager_weaver' || id === 'villager_rancher') return 'villager_shepherd';
  if (id === 'tool_hammer') return 'tool_axe';
  if (id === 'tool_watering_can' || id === 'tool_fishing_rod') return 'tool_shovel';
  if (id.startsWith('carry_')) {
    if (id.includes('wood')) return 'carry_milled_lumber';
    if (id.includes('stone')) return 'carry_cut_stone';
    if (id.includes('cloth')) return 'carry_wool';
    if (id.includes('dairy') || id.includes('meat') || id.includes('milk') || id.includes('eggs') || id.includes('fish')) {
      return 'carry_food';
    }
    return 'carry_wheat';
  }
  return null;
}

export class AssetRegistry {
  private readonly loader = new GLTFLoader();
  private readonly sharedUniforms: QuackSharedUniforms;
  private readonly templates = new Map<string, LoadedAssetTemplate>();
  private readonly loadingPromises = new Map<string, Promise<LoadedAssetTemplate>>();
  private readonly createdMaterials: THREE.Material[] = [];
  private readonly createdGeometries: THREE.BufferGeometry[] = [];
  private readonly sharedConsolidationMats = new Map<string, THREE.ShaderMaterial>();
  private manifestIds: Set<string> | null = null;
  private manifestPromise: Promise<Set<string> | null> | null = null;
  private disposed = false;

  constructor(sharedUniforms: QuackSharedUniforms) {
    this.sharedUniforms = sharedUniforms;
  }

  private async ensureManifestLoaded(
    baseUrl: string,
    timeoutMs = 3500,
  ): Promise<Set<string> | null> {
    if (this.manifestIds !== null) return this.manifestIds;
    if (this.manifestPromise) return this.manifestPromise;
    if (typeof fetch !== 'function') return null;

    this.manifestPromise = (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.max(15, timeoutMs));
        try {
          const resp = await fetch(`${baseUrl}/manifest.json`, { signal: controller.signal });
          if (!resp.ok) return null;
          const json = (await resp.json()) as { readonly list?: readonly string[] };
          if (!Array.isArray(json.list)) return null;
          const set = new Set<string>();
          for (const entry of json.list) {
            if (typeof entry === 'string') {
              set.add(entry.replace(/\.glb$/i, ''));
            }
          }
          this.manifestIds = set;
          return set;
        } finally {
          clearTimeout(timer);
        }
      } catch {
        return null;
      } finally {
        this.manifestPromise = null;
      }
    })();
    return this.manifestPromise;
  }

  public async preloadHeroSliceAssets(
    baseUrl = '/assets/models',
  ): Promise<void> {
    const manifest = await this.ensureManifestLoaded(baseUrl);
    const toLoad = manifest
      ? HERO_SLICE_MODEL_IDS.filter((id) => manifest.has(id))
      : HERO_SLICE_MODEL_IDS;
    await runWithConcurrency(
      toLoad,
      BOOT_PRELOAD_CONCURRENCY,
      async (id) => {
        await this.loadModel(id, baseUrl);
      },
    );
  }

  public async preloadBootEssentials(
    baseUrl = '/assets/models',
    options?: BootPreloadOptions,
  ): Promise<void> {
    const totalBudgetMs = options?.maxWaitMs ?? BOOT_PRELOAD_MAX_WAIT_MS;
    const t0 = Date.now();
    const manifestTimeoutMs = Math.min(3500, Math.max(20, Math.floor(totalBudgetMs * 0.35)));
    const manifest = await this.ensureManifestLoaded(baseUrl, manifestTimeoutMs);
    const toLoad = manifest
      ? BOOT_ESSENTIAL_MODEL_IDS.filter((id) => manifest.has(id))
      : BOOT_ESSENTIAL_MODEL_IDS;
    const total = toLoad.length;
    let loaded = 0;
    options?.onProgress?.(0, total);
    const remainingBudgetMs = Math.max(20, totalBudgetMs - (Date.now() - t0));
    await runWithConcurrency(
      toLoad,
      options?.concurrency ?? BOOT_PRELOAD_CONCURRENCY,
      async (id) => {
        if (this.disposed) return;
        await this.loadModel(id, baseUrl);
        loaded += 1;
        options?.onProgress?.(loaded, total);
      },
      remainingBudgetMs,
    );
  }

  public async ensureModelsLoaded(
    ids: readonly string[],
    baseUrl = '/assets/models',
    options?: { readonly concurrency?: number; readonly maxWaitMs?: number },
  ): Promise<boolean> {
    const budgetMs = options?.maxWaitMs ?? 3500;
    const manifest = await this.ensureManifestLoaded(
      baseUrl,
      Math.min(3500, Math.max(20, Math.floor(budgetMs * 0.35))),
    );
    const missing: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < ids.length; i += 1) {
      let id = ids[i]!;
      if (manifest && !manifest.has(id)) {
        const fb = resolveFallbackModelId(id);
        if (fb && manifest.has(fb)) id = fb;
        else continue;
      }
      if (seen.has(id)) continue;
      seen.add(id);
      if (!this.hasRealTemplate(id)) missing.push(id);
    }
    if (missing.length === 0) return false;
    await runWithConcurrency(
      missing,
      options?.concurrency ?? 6,
      async (id) => {
        if (this.disposed) return;
        await this.loadModel(id, baseUrl);
      },
      options?.maxWaitMs,
    );
    return true;
  }

  /**
   * Streams deferred `_t2.._t5` building tiers in tiny frame-friendly slices so cold-boot
   * opens ~2.5-3x faster while higher tiers populate without frame-time spikes.
   */
  public async streamRemainingModelsInBackground(
    baseUrl = '/assets/models',
    onBatchLoaded?: () => void,
  ): Promise<void> {
    const manifest = await this.ensureManifestLoaded(baseUrl);
    const deferred = HERO_SLICE_MODEL_IDS.filter(
      (id) =>
        !id.startsWith('tree_willow_') &&
        !RETIRED_UNUSED_MODEL_IDS.has(id) &&
        (!manifest || manifest.has(id)) &&
        !this.hasRealTemplate(id),
    );
    const batchSize = 4;
    for (let i = 0; i < deferred.length; i += batchSize) {
      if (this.disposed) return;
      const slice = deferred.slice(i, i + batchSize);
      await Promise.all(slice.map((id) => this.loadModel(id, baseUrl)));
      if (this.disposed) return;
      onBatchLoaded?.();
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 16);
      });
    }
  }

  public async loadModel(
    id: string,
    baseUrl = '/assets/models',
  ): Promise<LoadedAssetTemplate> {
    const existing = this.templates.get(id);
    if (existing && !existing.isFallback) return existing;

    const inFlight = this.loadingPromises.get(id);
    if (inFlight) return inFlight;

    if (this.manifestIds !== null && !this.manifestIds.has(id)) {
      const fb = resolveFallbackModelId(id);
      if (fb) {
        const cachedFb = this.templates.get(fb);
        if (cachedFb) {
          this.templates.set(id, cachedFb);
          return cachedFb;
        }
        if (this.manifestIds.has(fb)) {
          const loadedFb = await this.loadModel(fb, baseUrl);
          this.templates.set(id, loadedFb);
          return loadedFb;
        }
      }
      const proc = existing ?? this.buildProceduralFallback(id);
      this.templates.set(id, proc);
      return proc;
    }

    const url = `${baseUrl}/${id}.glb`;
    const task = (async () => {
      try {
        let gltf: { readonly scene: THREE.Group };
        if (typeof fetch === 'function') {
          let lastErr: unknown = null;
          let buffer: ArrayBuffer | null = null;
          for (let attempt = 0; attempt < 2; attempt += 1) {
            if (this.disposed) break;
            try {
              buffer = await fetchArrayBufferWithTimeout(url, MODEL_FETCH_TIMEOUT_MS);
              break;
            } catch (err) {
              lastErr = err;
              if (attempt === 0 && !this.disposed) {
                await new Promise<void>((r) => setTimeout(r, MODEL_FETCH_RETRY_DELAY_MS));
              }
            }
          }
          if (!buffer) {
            throw lastErr ?? new Error('Model fetch failed');
          }
          gltf = await this.loader.parseAsync(buffer, `${baseUrl}/`);
        } else {
          gltf = await this.loader.loadAsync(url);
        }
        if (this.disposed) {
          return existing ?? this.buildProceduralFallback(id);
        }
        const processed = this.processLoadedScene(id, gltf.scene);
        this.templates.set(id, processed);
        return processed;
      } catch (err) {
        console.warn(
          `[AssetRegistry] Missing or unreadable "${url}", using procedural fallback (${String(err)})`,
        );
        const fallback = existing ?? this.buildProceduralFallback(id);
        this.templates.set(id, fallback);
        return fallback;
      } finally {
        this.loadingPromises.delete(id);
      }
    })();

    this.loadingPromises.set(id, task);
    return task;
  }

  public hasTemplate(id: string): boolean {
    return this.templates.has(id);
  }

  public hasRealTemplate(id: string): boolean {
    const tpl = this.templates.get(id);
    if (tpl && !tpl.isFallback) return true;
    if (this.manifestIds !== null && !this.manifestIds.has(id)) {
      const fb = resolveFallbackModelId(id);
      if (fb) {
        const fbTpl = this.templates.get(fb);
        if (fbTpl && !fbTpl.isFallback) return true;
      }
    }
    return false;
  }

  public getTemplate(id: string): LoadedAssetTemplate {
    let tpl = this.templates.get(id);
    if (!tpl) {
      const fbId = resolveFallbackModelId(id);
      if (fbId && this.templates.has(fbId)) {
        return this.templates.get(fbId)!;
      }
      tpl = this.buildProceduralFallback(id);
      this.templates.set(id, tpl);
    }
    return tpl;
  }

  public getInstancedParts(id: string): readonly TemplateMeshPart[] {
    return this.getTemplate(id).instancedParts;
  }

  public instantiate(id: string): THREE.Group {
    return this.getTemplate(id).root.clone(true);
  }

  /**
   * Instantiates a model with cloned ShaderMaterials so callers can tint it
   * independently (e.g., green/crimson placement preview ghost).
   * Caller must dispose the cloned materials when removing the ghost.
   */
  public instantiateTintable(id: string): {
    readonly group: THREE.Group;
    readonly materials: THREE.ShaderMaterial[];
  } {
    const group = this.instantiate(id);
    const clonedMats: THREE.ShaderMaterial[] = [];
    const seen = new Map<THREE.Material, THREE.ShaderMaterial>();

    const cloneOne = (mat: THREE.Material): THREE.Material => {
      const existing = seen.get(mat);
      if (existing) return existing;
      if (mat instanceof THREE.ShaderMaterial) {
        const copy = mat.clone();
        for (const [k, u] of Object.entries(this.sharedUniforms)) {
          if (k in copy.uniforms) {
            copy.uniforms[k] = u;
          }
        }
        copy.uniforms.uOverlayTint = { value: new THREE.Vector4(0, 0, 0, 0) };
        seen.set(mat, copy);
        clonedMats.push(copy);
        return copy;
      }
      return mat;
    };

    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(cloneOne);
        } else if (mesh.material) {
          mesh.material = cloneOne(mesh.material);
        }
      }
    });

    return { group, materials: clonedMats };
  }

  public collectWorldLightSockets(
    id: string,
    worldMatrix: THREE.Matrix4,
    phaseSeed = 0,
    coalesceGroup?: string,
  ): RegisteredLightSocket[] {
    const tpl = this.templates.get(id);
    if (!tpl || tpl.sockets.length === 0) return [];

    const out: RegisteredLightSocket[] = [];
    const tmp = new THREE.Vector3();
    for (let i = 0; i < tpl.sockets.length; i += 1) {
      const s = tpl.sockets[i]!;
      tmp.copy(s.localPosition).applyMatrix4(worldMatrix);
      out.push({
        x: tmp.x,
        y: tmp.y,
        z: tmp.z,
        radius: s.radius,
        kind: s.kind,
        phase: phaseSeed + i * 1.73,
        coalesceGroup,
      });
    }
    return out;
  }

  private getSharedConsolidatedMaterial(
    kind: 'arch' | 'ground' | 'foliage' | 'road',
    side: THREE.Side,
    isGroundDecal: boolean,
    windStrength = 0,
    windHeightRef = 2.2,
  ): THREE.ShaderMaterial {
    const useGroundOffset = isGroundDecal || kind === 'road';
    const key = `${kind}_${side}_${useGroundOffset ? 1 : 0}_${windStrength.toFixed(4)}_${windHeightRef.toFixed(2)}`;
    let m = this.sharedConsolidationMats.get(key);
    if (!m) {
      m = createQuackMaterial({
        kind,
        sharedUniforms: this.sharedUniforms,
        baseColor: 0xffffff,
        vertexColors: true,
        windStrength,
        windHeightRef,
        side,
        polygonOffset: useGroundOffset,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: useGroundOffset ? -2 : 0,
      });
      this.sharedConsolidationMats.set(key, m);
      this.createdMaterials.push(m);
    }
    return m;
  }

  /**
   * Consolidates sibling vertex-colored primitives strictly within each named parent Object3D
   * (preserving `Stock_*`, `WheatPile_*`, `Quarry_*`, `Windmill_Sails`, `Sawmill_Wheel`,
   * `Sawmill_Saw`, `Sawmill_Blade`, `Sawmill_Carriage`, `Flame`, `Prop_*`, and 12-bone rigs!).
   */
  private consolidateNodePrimitives(parent: THREE.Object3D, isGroundDecal: boolean): void {
    if (isDynamicNodeName(parent.name)) return;
    for (const child of parent.children) {
      if (child.children.length > 0) {
        this.consolidateNodePrimitives(child, isGroundDecal);
      }
    }

    if (parent.children.length < 2) return;

    interface BucketEntry {
      readonly kind: 'arch' | 'ground' | 'foliage' | 'road';
      readonly side: THREE.Side;
      readonly castsShadow: boolean;
      readonly isFoliageShadow: boolean;
      readonly isBakedDirtPatch: boolean;
      readonly windStrength: number;
      readonly windHeightRef: number;
      readonly meshes: THREE.Mesh[];
    }

    const buckets = new Map<string, BucketEntry>();

    for (const child of parent.children) {
      const mesh = child as THREE.Mesh;
      if (
        !mesh.isMesh ||
        mesh.children.length > 0 ||
        Array.isArray(mesh.material) ||
        !(mesh.material instanceof THREE.ShaderMaterial) ||
        !isIdentityTransform(mesh) ||
        isDynamicNodeName(mesh.name)
      ) {
        continue;
      }

      const mat = mesh.material;
      const hasColor = Boolean(mesh.geometry.getAttribute('color'));
      const hasMap = Number(mat.uniforms.uHasMap?.value ?? 0) > 0.5;
      const baseCol = mat.uniforms.uBaseColorLinear?.value as THREE.Color | undefined;
      const isWhiteBase =
        !baseCol ||
        (Math.abs(baseCol.r - 1) < 1e-3 &&
          Math.abs(baseCol.g - 1) < 1e-3 &&
          Math.abs(baseCol.b - 1) < 1e-3);

      if (!hasColor || hasMap || !isWhiteBase) continue;

      const kindId = Number(mat.uniforms.uMaterialKind?.value ?? -1);
      // Both arch (0) and prop (2) execute the exact same studio shader branch!
      let targetKind: 'arch' | 'ground' | 'foliage' | 'road' | null = null;
      if (kindId === 0 || kindId === 2) targetKind = 'arch';
      else if (kindId === 3) targetKind = 'ground';
      else if (kindId === 1) targetKind = 'foliage';
      else if (kindId === 10) targetKind = 'road';
      if (!targetKind) continue;

      const windS = Number(mat.uniforms.uWindStrength?.value ?? 0);
      const windH = Number(mat.uniforms.uWindHeightRef?.value ?? 2.2);
      const castsShadow =
        mesh.layers.isEnabled(SHADOW_CASTER_LAYER) ||
        mesh.layers.isEnabled(FOLIAGE_SHADOW_LAYER);
      const isFolShad = mesh.layers.isEnabled(FOLIAGE_SHADOW_LAYER);
      const isDirtPatch = Boolean(mesh.userData?.isBakedDirtPatch);

      const bKey = `${targetKind}_${mat.side}_${castsShadow ? 1 : 0}_${isFolShad ? 1 : 0}_${isDirtPatch ? 1 : 0}_${windS.toFixed(4)}_${windH.toFixed(2)}`;
      let b = buckets.get(bKey);
      if (!b) {
        b = {
          kind: targetKind,
          side: mat.side,
          castsShadow,
          isFoliageShadow: isFolShad,
          isBakedDirtPatch: isDirtPatch,
          windStrength: windS,
          windHeightRef: windH,
          meshes: [],
        };
        buckets.set(bKey, b);
      }
      b.meshes.push(mesh);
    }

    for (const b of buckets.values()) {
      if (b.meshes.length < 2) continue;
      const mergedGeo = mergeCompatibleGeometries(b.meshes.map((m) => m.geometry));
      this.createdGeometries.push(mergedGeo);
      const sharedMat = this.getSharedConsolidatedMaterial(
        b.kind,
        b.side,
        isGroundDecal,
        b.windStrength,
        b.windHeightRef,
      );
      const mergedMesh = new THREE.Mesh(mergedGeo, sharedMat);
      mergedMesh.name = `${parent.name || 'Node'}_Merged_${b.kind}${b.isBakedDirtPatch ? '_DirtPatch' : ''}`;
      if (b.isBakedDirtPatch) {
        mergedMesh.userData.isBakedDirtPatch = true;
      }
      if (b.castsShadow) {
        mergedMesh.layers.enable(b.isFoliageShadow ? FOLIAGE_SHADOW_LAYER : SHADOW_CASTER_LAYER);
      }
      for (const oldMesh of b.meshes) {
        parent.remove(oldMesh);
      }
      parent.add(mergedMesh);
    }
  }

  private extractInstancedParts(root: THREE.Object3D): TemplateMeshPart[] {
    const parts: TemplateMeshPart[] = [];
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (
        !mesh.isMesh ||
        Array.isArray(mesh.material) ||
        !(mesh.material instanceof THREE.ShaderMaterial) ||
        hasDynamicAncestor(obj, root)
      ) {
        return;
      }
      const isFol = mesh.layers.isEnabled(FOLIAGE_SHADOW_LAYER);
      const isStaticShad = mesh.layers.isEnabled(SHADOW_CASTER_LAYER);
      parts.push({
        geometry: mesh.geometry,
        material: mesh.material,
        localMatrix: mesh.matrixWorld.clone(),
        castsShadow: isFol || isStaticShad,
        isFoliageShadow: isFol,
      });
    });
    return parts;
  }

  private processLoadedScene(
    id: string,
    sceneRoot: THREE.Group,
  ): LoadedAssetTemplate {
    sceneRoot.position.set(0, 0, 0);
    sceneRoot.rotation.set(0, 0, 0);
    sceneRoot.scale.set(1, 1, 1);
    sceneRoot.updateMatrixWorld(true);

    const sockets: LocalLightSocket[] = [];
    const matCache = new Map<string, THREE.ShaderMaterial>();
    const isGroundDecal =
      id === 'path_dirt' ||
      id === 'path_stone' ||
      id === 'stepping_stones' ||
      id === 'lily_pad' ||
      id === 'pond_lily_leaf';

    sceneRoot.traverse((obj) => {
      const lower = obj.name.toLowerCase();
      if (lower.startsWith('light_lantern')) {
        const pos = new THREE.Vector3();
        obj.getWorldPosition(pos);
        const radius = id === 'street_lamp' ? 7.8 : id === 'wood_torch' ? 5.8 : 5.8;
        sockets.push({ localPosition: pos, radius, kind: 'lantern' });
      } else if (lower.startsWith('light_window')) {
        const pos = new THREE.Vector3();
        obj.getWorldPosition(pos);
        sockets.push({ localPosition: pos, radius: 4.3, kind: 'window' });
      } else if (lower.startsWith('light_hearth')) {
        const pos = new THREE.Vector3();
        obj.getWorldPosition(pos);
        const radius = id === 'wood_torch' ? 5.8 : 5.4;
        sockets.push({ localPosition: pos, radius, kind: 'hearth' });
      }

      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const hasVertexColors = Boolean(mesh.geometry.getAttribute('color'));
        let anyCastsShadow = false;
        let anyWindyFoliage = false;
        let maxSheen = 0.0;
        let meshWindStrength = 0.0;
        let meshWindHeightRef = 2.2;

        const convertSingleMat = (srcMat: THREE.Material): THREE.ShaderMaterial => {
          const std = srcMat as THREE.MeshStandardMaterial;
          const cls = classifyMaterialName(srcMat.name || '', id);
          if (cls.sheen > maxSheen) maxSheen = cls.sheen;
          const resolvedWind = cls.windStrength ?? (cls.kind === 'foliage' ? 0.048 : 0.0);
          const resolvedHeightRef = cls.windHeightRef ?? 2.2;
          if (resolvedWind > meshWindStrength) {
            meshWindStrength = resolvedWind;
            meshWindHeightRef = resolvedHeightRef;
          }
          if (cls.castsShadow) {
            anyCastsShadow = true;
            if (resolvedWind > 0.0001) {
              anyWindyFoliage = true;
            }
          }

          const baseCol = std.color ? std.color.clone() : new THREE.Color(0xffffff);
          const mapTex = std.map ?? null;
          const cacheKey = `${srcMat.uuid}_${hasVertexColors ? 'vc1' : 'vc0'}_${cls.kind}_${cls.windStrength ?? -1}`;

          let qMat = matCache.get(cacheKey);
          if (!qMat) {
            const useGroundOffset = isGroundDecal || cls.kind === 'road';
            qMat = createQuackMaterial({
              kind: cls.kind,
              sharedUniforms: this.sharedUniforms,
              baseColorLinear: baseCol,
              vertexColors: hasVertexColors,
              windStrength: cls.windStrength,
              windHeightRef: cls.windHeightRef,
              map: mapTex,
              side: srcMat.side ?? THREE.FrontSide,
              polygonOffset: useGroundOffset,
              polygonOffsetFactor: 0,
              polygonOffsetUnits: useGroundOffset ? -2 : 0,
            });
            matCache.set(cacheKey, qMat);
            this.createdMaterials.push(qMat);
          }
          return qMat;
        };

        if (
          !Array.isArray(mesh.material) &&
          mesh.material &&
          (mesh.material.name || '').trim() === 'Mat_GroundNoOutline_Path' &&
          !hasDynamicAncestor(mesh, sceneRoot)
        ) {
          mesh.userData.isBakedDirtPatch = true;
        }

        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(convertSingleMat);
        } else if (mesh.material) {
          mesh.material = convertSingleMat(mesh.material);
        }

        attachMaterialPropsAttribute(
          mesh.geometry,
          maxSheen,
          meshWindStrength,
          meshWindHeightRef,
        );

        if (anyCastsShadow) {
          mesh.layers.enable(anyWindyFoliage ? FOLIAGE_SHADOW_LAYER : SHADOW_CASTER_LAYER);
        }
      }
    });

    // Consolidate static vertex-colored primitives per named node (drops 15-21 mats/building -> 2-4!)
    this.consolidateNodePrimitives(sceneRoot, isGroundDecal);

    if ((id === 'lantern_post' || id === 'wood_torch' || id === 'street_lamp') && sockets.length === 0) {
      sockets.push({
        localPosition: new THREE.Vector3(0, id === 'wood_torch' ? 0.65 : 1.75, 0),
        radius: id === 'wood_torch' ? 4.2 : 5.6,
        kind: 'lantern',
      });
    }

    const wrapper = new THREE.Group();
    wrapper.name = `Asset_${id}`;
    wrapper.add(sceneRoot);
    wrapper.updateMatrixWorld(true);

    const localBounds = new THREE.Box3().setFromObject(wrapper);
    const isBuildingOrScaffold = isBuildingModelId(id);
    const occupancy = isBuildingOrScaffold
      ? buildCoarseOccupancyGrid(wrapper, localBounds)
      : null;
    const instancedParts = this.extractInstancedParts(wrapper);

    return {
      id,
      root: wrapper,
      sockets,
      localBounds,
      occupancy,
      instancedParts,
      isFallback: false,
    };
  }

  // ---------------------------------------------------------------------------
  // Quack-Styled Procedural Fallbacks (Resilience when .glb files are building)
  // ---------------------------------------------------------------------------
  private makeMat(
    kind: QuackMaterialKind,
    hex: number,
    polygonOffset = false,
  ): THREE.ShaderMaterial {
    const useGroundOffset = polygonOffset || kind === 'road';
    const m = createQuackMaterial({
      kind,
      sharedUniforms: this.sharedUniforms,
      baseColor: hex,
      polygonOffset: useGroundOffset,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: useGroundOffset ? -2 : 0,
    });
    this.createdMaterials.push(m);
    return m;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.createdGeometries.push(geo);
    return geo;
  }

  private addShadowMesh(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    castsShadow = true,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    const windVal =
      mat instanceof THREE.ShaderMaterial
        ? Number(mat.uniforms.uWindStrength?.value ?? 0)
        : 0;
    const windH =
      mat instanceof THREE.ShaderMaterial
        ? Number(mat.uniforms.uWindHeightRef?.value ?? 2.2)
        : 2.2;
    if (windVal > 0.0001 && !geo.getAttribute('aMaterialProps')) {
      attachMaterialPropsAttribute(geo, 0.0, windVal, windH);
    }
    if (castsShadow) {
      mesh.layers.enable(windVal > 0.0001 ? FOLIAGE_SHADOW_LAYER : SHADOW_CASTER_LAYER);
    }
    parent.add(mesh);
    return mesh;
  }

  private buildProceduralFallback(id: string): LoadedAssetTemplate {
    const root = new THREE.Group();
    root.name = `Fallback_${id}`;
    const sockets: LocalLightSocket[] = [];

    if (id === 'town_well') {
      const bodyGroup = new THREE.Group();
      bodyGroup.name = 'TownWell_Body';
      const plinth = this.addShadowMesh(
        bodyGroup,
        this.trackGeo(new THREE.CylinderGeometry(0.86, 0.92, 0.14, 12)),
        this.makeMat('arch', 0x6c7574),
      );
      plinth.position.y = 0.07;
      const curb = this.addShadowMesh(
        bodyGroup,
        this.trackGeo(new THREE.CylinderGeometry(0.64, 0.70, 0.56, 12)),
        this.makeMat('arch', 0xa7a196),
      );
      curb.position.y = 0.42;
      const roofGeo = this.trackGeo(new THREE.ConeGeometry(0.92, 0.62, 4));
      roofGeo.rotateY(Math.PI * 0.25);
      const roof = this.addShadowMesh(bodyGroup, roofGeo, this.makeMat('arch', 0x8d4536));
      roof.position.y = 1.62;
      root.add(bodyGroup);

      const windlass = new THREE.Group();
      windlass.name = 'Well_Windlass';
      windlass.position.set(0, 1.06, 0);
      const rollerGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.92, 8));
      rollerGeo.rotateZ(Math.PI * 0.5);
      this.addShadowMesh(windlass, rollerGeo, this.makeMat('prop', 0x7a5131));
      root.add(windlass);
    } else if (isBuildingModelId(id) && !id.startsWith('scaffold_')) {
      const isTownHall = id.startsWith('town_hall_');
      const isLarge = isTownHall || id.startsWith('logging_camp_') || id.startsWith('stone_quarry_');
      const isMed = id.startsWith('wheat_farm_') || id.startsWith('sheep_pasture_') || id.startsWith('sawmill_') || id.startsWith('stonemason_');
      const tMatch = /_t(\d)$/.exec(id);
      const tier = tMatch ? Number(tMatch[1]) : 1;
      const w = isLarge ? 3.8 : isMed ? 3.1 : 2.35;
      const d = isLarge ? 3.5 : isMed ? 2.9 : 2.25;
      const wallH = isTownHall ? 1.55 + tier * 0.25 : 1.15 + tier * 0.2;
      const roofHex = tier >= 5 ? 0x344a63 : tier >= 3 ? 0x8d4536 : 0xa58447;
      const wallHex = tier >= 4 ? 0xd9cfc0 : 0xc5b8a5;

      const plinth = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.BoxGeometry(w + 0.22, 0.28, d + 0.22)),
        this.makeMat('arch', 0x626b68),
      );
      plinth.position.y = 0.14;

      const body = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.BoxGeometry(w, wallH, d)),
        this.makeMat('arch', wallHex),
      );
      body.position.y = 0.28 + wallH * 0.5;

      const roofGeo = this.trackGeo(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 1.35, 4));
      roofGeo.rotateY(Math.PI * 0.25);
      const roof = this.addShadowMesh(root, roofGeo, this.makeMat('arch', roofHex));
      roof.position.y = 0.28 + wallH + 0.65;

      const winMat = this.makeMat('emissive_window', 0xffffff);
      const win = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.BoxGeometry(0.45, 0.5, 0.08)),
        winMat,
        false,
      );
      win.position.set(w * 0.24, 0.95, d * 0.5 + 0.02);
      sockets.push({
        localPosition: new THREE.Vector3(w * 0.24, 0.95, d * 0.5 + 0.35),
        radius: 3.4,
        kind: 'window',
      });

      const lanternCore = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.BoxGeometry(0.18, 0.24, 0.18)),
        this.makeMat('emissive_lantern', 0xffffff),
        false,
      );
      lanternCore.position.set(-w * 0.32, 1.15, d * 0.5 + 0.22);
      sockets.push({
        localPosition: new THREE.Vector3(-w * 0.32, 1.15, d * 0.5 + 0.35),
        radius: 5.6,
        kind: 'lantern',
      });
      if (!isTownHall && !id.startsWith('cottage_')) {
        for (let k = 1; k <= 4; k += 1) {
          const sp = new THREE.Group();
          sp.name = `Stock_Primary_${k}`;
          this.addShadowMesh(
            sp,
            this.trackGeo(new THREE.BoxGeometry(0.32, 0.24, 0.32)),
            this.makeMat('prop', 0xb68d4a),
          ).position.set(0.35 + k * 0.14, 0.12, d * 0.32);
          root.add(sp);
        }
        if (id.includes('_storage_')) {
          for (let k = 1; k <= 4; k += 1) {
            const ss = new THREE.Group();
            ss.name = `Stock_Secondary_${k}`;
            this.addShadowMesh(
              ss,
              this.trackGeo(new THREE.BoxGeometry(0.28, 0.2, 0.28)),
              this.makeMat('prop', 0x96a3a8),
            ).position.set(-0.35 - k * 0.14, 0.1, d * 0.32);
            root.add(ss);
          }
        }
      }
      if (id.startsWith('sawmill_')) {
        const wheel = new THREE.Group();
        wheel.name = 'Sawmill_Wheel';
        this.addShadowMesh(
          wheel,
          this.trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.2, 8)),
          this.makeMat('prop', 0x6e472b),
        );
        wheel.position.set(0, 0.65, 0);
        root.add(wheel);
      }
    } else if (id.startsWith('tree_')) {
      const isPine = id.includes('pine');
      const isBirch = id.includes('birch');
      const isWillow = id.includes('willow');
      const scale = id.endsWith('sapling')
        ? 0.45
        : id.endsWith('young')
          ? 0.72
          : id.endsWith('ancient')
            ? 1.28
            : 1.0;

      const trunkHex = isBirch ? 0xc9c2b4 : 0x463228;
      const leafHex = isPine
        ? 0x456b4c
        : isBirch
          ? 0x8ea654
          : isWillow
            ? 0x678a6c
            : 0x6f8b4b;

      const trunkH = 1.55 * scale;
      const trunk = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.CylinderGeometry(0.15 * scale, 0.26 * scale, trunkH, 7)),
        this.makeMat('prop', trunkHex),
      );
      trunk.position.y = trunkH * 0.5;

      if (isPine) {
        for (let t = 0; t < 3; t += 1) {
          const r = (1.15 - t * 0.26) * scale;
          const cone = this.addShadowMesh(
            root,
            this.trackGeo(new THREE.ConeGeometry(r, 1.15 * scale, 8)),
            this.makeMat('foliage', leafHex),
          );
          cone.position.y = trunkH * 0.75 + t * 0.68 * scale;
        }
      } else {
        const crown = this.addShadowMesh(
          root,
          this.trackGeo(new THREE.IcosahedronGeometry(1.18 * scale, 1)),
          this.makeMat('foliage', leafHex),
        );
        crown.position.y = trunkH + 0.72 * scale;
      }
    } else if (id === 'wood_torch' || id === 'street_lamp' || id === 'lantern_post') {
      const post = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.CylinderGeometry(0.06, 0.08, id === 'wood_torch' ? 0.72 : 1.85, 6)),
        this.makeMat('prop', 0x3b2a21),
      );
      post.position.y = id === 'wood_torch' ? 0.36 : 0.925;
      if (id === 'wood_torch') {
        const flame = this.addShadowMesh(
          root,
          this.trackGeo(new THREE.ConeGeometry(0.08, 0.18, 6)),
          this.makeMat('emissive_flame', 0xffffff),
          false,
        );
        flame.name = 'Flame';
        flame.position.y = 0.78;
      } else {
        const lamp = this.addShadowMesh(
          root,
          this.trackGeo(new THREE.BoxGeometry(0.24, 0.28, 0.24)),
          this.makeMat('emissive_lantern', 0xffffff),
          false,
        );
        lamp.position.set(id === 'lantern_post' ? 0.16 : 0, 1.72, 0);
      }
      sockets.push({
        localPosition: new THREE.Vector3(id === 'lantern_post' ? 0.16 : 0, id === 'wood_torch' ? 0.72 : 1.72, 0),
        radius: id === 'wood_torch' ? 4.2 : 5.6,
        kind: 'lantern',
      });
    } else if (id === 'wildlife_sheep') {
      const body = new THREE.Group();
      body.name = 'Body';
      this.addShadowMesh(body, this.trackGeo(new THREE.SphereGeometry(0.22, 8, 6)), this.makeMat('prop', 0xf6f3e8)).position.y = 0.34;
      root.add(body);
      const head = new THREE.Group();
      head.name = 'Head';
      head.position.set(0, 0.40, 0.25);
      this.addShadowMesh(head, this.trackGeo(new THREE.SphereGeometry(0.11, 7, 5)), this.makeMat('prop', 0x3b3532));
      const earL = new THREE.Group();
      earL.name = 'Ear_L';
      head.add(earL);
      const earR = new THREE.Group();
      earR.name = 'Ear_R';
      head.add(earR);
      root.add(head);
      for (const ln of ['Leg_FL', 'Leg_FR', 'Leg_BL', 'Leg_BR'] as const) {
        const leg = new THREE.Group();
        leg.name = ln;
        this.addShadowMesh(leg, this.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 5)), this.makeMat('prop', 0x3b3532)).position.y = -0.11;
        root.add(leg);
      }
    } else if (id.startsWith('carry_')) {
      const crate = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.BoxGeometry(0.28, 0.2, 0.24)),
        this.makeMat('prop', 0xc99c58),
      );
      crate.position.y = 0.1;
    } else if (id.startsWith('obstacle_')) {
      const isRock = id.includes('stone') || id.includes('boulder');
      const m = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.DodecahedronGeometry(id.includes('boulder') || id.includes('shrub') ? 0.34 : 0.2, 0)),
        this.makeMat(isRock ? 'prop' : 'foliage', isRock ? 0x6f777a : 0x5c733d),
      );
      m.position.y = 0.16;
    } else if (id === 'stepping_stones') {
      for (const [ox, oz, rad, hex] of [
        [-0.2, -0.15, 0.24, 0xaf8b61],
        [0.2, 0.14, 0.21, 0x9c7b54],
        [-0.12, 0.24, 0.15, 0xb8966d],
      ] as const) {
        const stone = this.addShadowMesh(
          root,
          this.trackGeo(new THREE.CylinderGeometry(rad, rad * 1.08, 0.06, 7)),
          this.makeMat('ground', hex, true),
          false,
        );
        stone.position.set(ox, 0.025, oz);
      }
    } else if (id.startsWith('rock_slab')) {
      const slab = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.DodecahedronGeometry(0.75, 0)),
        this.makeMat('prop', 0x5a6366),
      );
      slab.scale.set(1.2, 0.78, 1.0);
      slab.position.y = 0.45;
      const moss = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.CylinderGeometry(0.55, 0.65, 0.16, 7)),
        this.makeMat('foliage', 0x6d8549),
      );
      moss.position.y = 0.78;
    } else if (id.startsWith('bush_')) {
      const bush = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.IcosahedronGeometry(0.42, 1)),
        this.makeMat('foliage', id === 'bush_berry' ? 0x58723b : 0x4d6b3c),
      );
      bush.scale.set(1.15, 0.72, 1.1);
      bush.position.y = 0.26;
    } else if (id === 'wildflower_clump') {
      for (const [ox, oz, hex] of [
        [-0.14, -0.08, 0xd98b6c],
        [0.12, 0.1, 0xe2be6b],
        [0.02, -0.15, 0x7a72a6],
      ] as const) {
        const bloom = this.addShadowMesh(
          root,
          this.trackGeo(new THREE.BoxGeometry(0.11, 0.14, 0.11)),
          this.makeMat('ground', hex),
          false,
        );
        bloom.position.set(ox, 0.1, oz);
      }
    } else if (id === 'reed_clump') {
      for (const [ox, oz, h] of [
        [-0.08, 0.0, 0.62],
        [0.07, 0.06, 0.54],
        [0.0, -0.08, 0.48],
      ] as const) {
        const stalk = this.addShadowMesh(
          root,
          this.trackGeo(new THREE.CylinderGeometry(0.025, 0.03, h, 5)),
          this.makeMat('ground', 0x51683a),
          false,
        );
        stalk.position.set(ox, h * 0.5, oz);
      }
    } else if (id === 'lily_pad' || id === 'pond_lily_leaf') {
      const pad = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.025, 8)),
        this.makeMat('ground', 0x5c733e, true),
        false,
      );
      pad.position.y = 0.012;
    } else if (id === 'pond_shore_rocks') {
      const rock = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.DodecahedronGeometry(0.28, 0)),
        this.makeMat('prop', 0x869297),
      );
      rock.scale.set(1.25, 0.65, 1.0);
      rock.position.y = 0.1;
    } else if (id === 'pond_driftwood') {
      const log = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 1.0, 6)),
        this.makeMat('prop', 0x8a7b69),
      );
      log.rotation.z = Math.PI * 0.5;
      log.position.y = 0.08;
    } else if (id.startsWith('wildlife_duck')) {
      const isMallard = id.endsWith('mallard');
      const body = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.SphereGeometry(0.17, 8, 6)),
        this.makeMat('prop', isMallard ? 0xc8c2b4 : 0x7c5a41),
      );
      body.scale.set(0.85, 0.68, 1.25);
      body.position.y = 0.08;
      const head = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.SphereGeometry(0.1, 7, 6)),
        this.makeMat('prop', isMallard ? 0x2c5e48 : 0x6e4e38),
      );
      head.position.set(0, 0.22, 0.14);
    } else if (id === 'wildlife_deer') {
      const torso = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.BoxGeometry(0.32, 0.36, 0.72)),
        this.makeMat('prop', 0x946846),
      );
      torso.position.set(0, 0.58, 0);
      const headGroup = new THREE.Group();
      headGroup.name = 'Head';
      headGroup.position.set(0, 0.78, 0.32);
      this.addShadowMesh(
        headGroup,
        this.trackGeo(new THREE.BoxGeometry(0.2, 0.22, 0.28)),
        this.makeMat('prop', 0x9e714d),
      );
      root.add(headGroup);
    } else if (id === 'merchant_wagon') {
      const bodyGroup = new THREE.Group();
      bodyGroup.name = 'Merchant_Wagon';
      const wagonBody = this.addShadowMesh(
        bodyGroup,
        this.trackGeo(new THREE.BoxGeometry(1.9, 1.15, 1.1)),
        this.makeMat('arch', 0xf0e4c8),
      );
      wagonBody.position.y = 0.85;
      const shaftsGroup = new THREE.Group();
      shaftsGroup.name = 'Prop_Hitch_Shafts';
      shaftsGroup.position.set(0.74, 0.37, 0);
      bodyGroup.add(shaftsGroup);
      root.add(bodyGroup);

      const wheelGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12));
      wheelGeo.rotateX(Math.PI * 0.5);
      const wheelMat = this.makeMat('prop', 0x6b4326);
      for (const [nodeName, wx] of [
        ['Rotor_Wheel_Rear', -0.64],
        ['Rotor_Wheel_Front', 0.42],
      ] as const) {
        const axleGroup = new THREE.Group();
        axleGroup.name = nodeName;
        axleGroup.position.set(wx, 0.28, 0);
        const wL = this.addShadowMesh(axleGroup, wheelGeo, wheelMat);
        wL.position.z = -0.54;
        const wR = this.addShadowMesh(axleGroup, wheelGeo, wheelMat);
        wR.position.z = 0.54;
        root.add(axleGroup);
      }

      const displayGroup = new THREE.Group();
      displayGroup.name = 'Prop_Stall_Display';
      displayGroup.position.set(-0.65, 0, 0.77);
      const barrel = this.addShadowMesh(
        displayGroup,
        this.trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.42, 8)),
        this.makeMat('prop', 0x8f5b33),
      );
      barrel.position.set(-0.21, 0.21, -0.01);
      root.add(displayGroup);
    } else if (id === 'forage_berries') {
      const bush = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.SphereGeometry(0.24, 7, 5)),
        this.makeMat('foliage', 0x4b9c40),
      );
      bush.position.y = 0.16;
    } else if (id === 'forage_branch') {
      const stick = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.BoxGeometry(0.62, 0.10, 0.14)),
        this.makeMat('prop', 0x8c5932),
      );
      stick.position.y = 0.06;
    } else if (id === 'forage_pebbles') {
      const rock = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.DodecahedronGeometry(0.16, 0)),
        this.makeMat('prop', 0xd8d8ce),
      );
      rock.position.y = 0.08;
    } else if (id === 'wildlife_rabbit') {
      const bun = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.SphereGeometry(0.14, 7, 6)),
        this.makeMat('prop', 0xa89884),
      );
      bun.position.y = 0.13;
    } else if (id === 'wildlife_bird') {
      const bird = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.ConeGeometry(0.08, 0.22, 5)),
        this.makeMat('prop', 0x6b8494),
      );
      bird.rotation.x = Math.PI * 0.5;
      bird.position.y = 0.08;
    } else if (id.startsWith('villager_')) {
      const tunicHex = id.endsWith('mayor')
        ? 0x7a3d34
        : id.endsWith('lumberjack')
          ? 0x4f6842
          : 0x5c6d7e;
      const trouserHex = 0x3d332c;
      const skinHex = 0xd6b08c;

      const makeLimb = (
        name: string,
        px: number,
        py: number,
        pz: number,
        w: number,
        h: number,
        d: number,
        offsetY: number,
        hex: number,
      ) => {
        const g = new THREE.Group();
        g.name = name;
        g.position.set(px, py, pz);
        const m = this.addShadowMesh(
          g,
          this.trackGeo(new THREE.BoxGeometry(w, h, d)),
          this.makeMat('prop', hex),
        );
        m.position.y = offsetY;
        root.add(g);
        return g;
      };

      const hips = new THREE.Group();
      hips.name = 'Hips';
      hips.position.set(0, 0.48, 0);
      root.add(hips);
      makeLimb('Leg_L', 0.09, 0.48, 0, 0.13, 0.48, 0.14, -0.24, trouserHex);
      makeLimb('Leg_R', -0.09, 0.48, 0, 0.13, 0.48, 0.14, -0.24, trouserHex);
      makeLimb('Body', 0, 0.48, 0, 0.34, 0.52, 0.22, 0.26, tunicHex);
      makeLimb('Head', 0, 1.04, 0, 0.28, 0.3, 0.28, 0.15, skinHex);
      makeLimb('Arm_L', 0.23, 0.94, 0, 0.11, 0.44, 0.12, -0.2, tunicHex);
      const armR = makeLimb('Arm_R', -0.23, 0.94, 0, 0.11, 0.44, 0.12, -0.2, tunicHex);
      const forearmR = new THREE.Group();
      forearmR.name = 'Forearm_R';
      forearmR.position.set(0, -0.18, 0);
      const toolSocket = new THREE.Group();
      toolSocket.name = 'Tool_Socket';
      toolSocket.position.set(0, -0.175, 0.02);
      if (id.includes('farmer')) {
        const pitchfork = new THREE.Group();
        pitchfork.name = 'Prop_Pitchfork';
        toolSocket.add(pitchfork);
      }
      forearmR.add(toolSocket);
      armR.add(forearmR);
    } else if (id === 'prop_water_barrel') {
      const barrelBody = new THREE.Group();
      barrelBody.name = 'Prop_WaterBarrel';
      const staves = this.addShadowMesh(
        barrelBody,
        this.trackGeo(new THREE.CylinderGeometry(0.23, 0.21, 0.46, 10)),
        this.makeMat('prop', 0x7c5433),
      );
      staves.position.y = 0.23;
      root.add(barrelBody);

      const waterFill = new THREE.Group();
      waterFill.name = 'Barrel_WaterFill';
      waterFill.position.set(0, 0.39, 0);
      this.addShadowMesh(
        waterFill,
        this.trackGeo(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 10)),
        this.makeMat('prop', 0x3ea8c4),
        false,
      );
      root.add(waterFill);
    } else if (id === 'tool_water_bucket') {
      const bucketBody = new THREE.Group();
      bucketBody.name = 'Tool_WaterBucket';
      const pail = this.addShadowMesh(
        bucketBody,
        this.trackGeo(new THREE.CylinderGeometry(0.11, 0.085, 0.22, 8)),
        this.makeMat('prop', 0x825836),
      );
      pail.position.y = -0.14;
      root.add(bucketBody);

      const waterFill = new THREE.Group();
      waterFill.name = 'Bucket_WaterFill';
      waterFill.position.set(0, -0.06, 0);
      this.addShadowMesh(
        waterFill,
        this.trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.02, 8)),
        this.makeMat('prop', 0x42b0cc),
        false,
      );
      root.add(waterFill);
    } else if (id.startsWith('tool_')) {
      const shaft = this.addShadowMesh(
        root,
        this.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 6)),
        this.makeMat('prop', 0x754e2f),
      );
      shaft.position.y = -0.14;
    }

    root.updateMatrixWorld(true);
    const localBounds = new THREE.Box3().setFromObject(root);
    if (localBounds.isEmpty()) {
      localBounds.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1.5, 0.5));
    }

    return {
      id,
      root,
      sockets,
      localBounds,
      occupancy: buildCoarseOccupancyGrid(root, localBounds),
      instancedParts: this.extractInstancedParts(root),
      isFallback: true,
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.loadingPromises.clear();
    for (const m of this.createdMaterials) {
      m.dispose();
    }
    for (const g of this.createdGeometries) {
      g.dispose();
    }
    this.sharedConsolidationMats.clear();
    this.templates.clear();
  }
}
