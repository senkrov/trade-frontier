/**
 * Trade Frontier v1.0 — Unified 7-Workshop Recipe Catalog & Lv.1–10 Scaling.
 * Zero buffs; every recipe yields 1.40×–2.00× value-add in pure Barter Trade Points.
 */

import type { ItemBag, StorableItemId } from './items';

export type WorkshopBuildingType =
  | 'WINDMILL'
  | 'BAKERY'
  | 'SMOKEHOUSE'
  | 'DAIRY'
  | 'LOOM'
  | 'SAWMILL'
  | 'STONEMASON';

export type WorkshopRecipeId =
  // Windmill (3)
  | 'MILL_FLOUR'
  | 'MILL_FEED_CARROT'
  | 'MILL_FEED_CORN'
  // Bakery (5)
  | 'BAKE_BREAD'
  | 'BAKE_CARROT_CAKE'
  | 'BAKE_CORNBREAD'
  | 'BAKE_PUMPKIN_PIE'
  | 'BAKE_GRAND_FEAST'
  // Smokehouse / Kitchen (5)
  | 'SMOKE_FISH'
  | 'COOK_ROAST_CHICKEN'
  | 'COOK_BEEF_STEW'
  | 'COOK_HEARTY_POT_PIE'
  | 'SMOKE_HAM'
  // Dairy / Creamery (2)
  | 'CHURN_BUTTER'
  | 'AGE_CHEESE'
  // Loom (1)
  | 'WEAVE_CLOTH'
  // Sawmill (1)
  | 'SAW_MILLED_LUMBER'
  // Stonemason (1)
  | 'CARVE_CUT_STONE';

export interface WorkshopRecipeDefinition {
  readonly id: WorkshopRecipeId;
  readonly workshop: WorkshopBuildingType;
  readonly displayName: string;
  readonly unlockTownHallLevel: number;
  readonly unlockBuildingLevel: number;
  readonly inputs: ItemBag;
  readonly outputItem: StorableItemId;
  readonly baseOutputQty: number;
  readonly craftSeconds: number;
  /** True for bulk raw-to-refined recipes (`Milled Lumber`, `Cut Stone`) that scale with refinery tables. */
  readonly usesRefineryScaling?: boolean;
}

export interface ScaledWorkshopRecipe {
  readonly id: WorkshopRecipeId;
  readonly workshop: WorkshopBuildingType;
  readonly displayName: string;
  readonly unlockTownHallLevel: number;
  readonly unlockBuildingLevel: number;
  readonly inputs: ItemBag;
  readonly outputItem: StorableItemId;
  readonly outputQty: number;
  readonly batchMultiplier: number;
  readonly craftSeconds: number;
}

export const WORKSHOP_RECIPES: Readonly<
  Record<WorkshopRecipeId, WorkshopRecipeDefinition>
> = {
  // ---------------- WINDMILL ----------------
  MILL_FLOUR: {
    id: 'MILL_FLOUR',
    workshop: 'WINDMILL',
    displayName: 'Mill Flour',
    unlockTownHallLevel: 1,
    unlockBuildingLevel: 1,
    inputs: { WHEAT: 2 },
    outputItem: 'FLOUR',
    baseOutputQty: 1,
    craftSeconds: 120, // 2m
  },
  MILL_FEED_CARROT: {
    id: 'MILL_FEED_CARROT',
    workshop: 'WINDMILL',
    displayName: 'Mill Animal Feed',
    unlockTownHallLevel: 3,
    unlockBuildingLevel: 1,
    inputs: { WHEAT: 2 },
    outputItem: 'ANIMAL_FEED',
    baseOutputQty: 3,
    craftSeconds: 150, // 2.5m — 2 Wheat -> 3 Animal Feed complements Bread baking
  },
  MILL_FEED_CORN: {
    id: 'MILL_FEED_CORN',
    workshop: 'WINDMILL',
    displayName: 'Corn Pasture Feed',
    unlockTownHallLevel: 4,
    unlockBuildingLevel: 2,
    inputs: { CORN: 1 },
    outputItem: 'ANIMAL_FEED',
    baseOutputQty: 6,
    craftSeconds: 180, // 3m
  },

  // ---------------- BAKERY ----------------
  BAKE_BREAD: {
    id: 'BAKE_BREAD',
    workshop: 'BAKERY',
    displayName: 'Country Bread',
    unlockTownHallLevel: 1,
    unlockBuildingLevel: 1,
    inputs: { FLOUR: 2 },
    outputItem: 'BREAD',
    baseOutputQty: 1,
    craftSeconds: 180, // 3m -> 1,100 Rat/h
  },
  BAKE_CORNBREAD: {
    id: 'BAKE_CORNBREAD',
    workshop: 'BAKERY',
    displayName: 'Cornbread',
    unlockTownHallLevel: 2,
    unlockBuildingLevel: 2,
    inputs: { FLOUR: 2, CORN: 2 },
    outputItem: 'CORNBREAD',
    baseOutputQty: 1,
    craftSeconds: 360, // 6m -> 1,450 Rat/h
  },
  BAKE_CARROT_CAKE: {
    id: 'BAKE_CARROT_CAKE',
    workshop: 'BAKERY',
    displayName: 'Carrot Cake',
    unlockTownHallLevel: 3,
    unlockBuildingLevel: 3,
    inputs: { FLOUR: 2, CARROT: 2, EGG: 2 },
    outputItem: 'CARROT_CAKE',
    baseOutputQty: 1,
    craftSeconds: 480, // 8m -> 1,950 Rat/h
  },
  BAKE_PUMPKIN_PIE: {
    id: 'BAKE_PUMPKIN_PIE',
    workshop: 'BAKERY',
    displayName: 'Pumpkin Pie',
    unlockTownHallLevel: 6,
    unlockBuildingLevel: 6,
    inputs: { FLOUR: 2, PUMPKIN: 1, EGG: 2, BUTTER: 1 },
    outputItem: 'PUMPKIN_PIE',
    baseOutputQty: 1,
    craftSeconds: 900, // 15m -> 2,500 Rat/h
  },
  BAKE_GRAND_FEAST: {
    id: 'BAKE_GRAND_FEAST',
    workshop: 'BAKERY',
    displayName: 'Grand Feast',
    unlockTownHallLevel: 7,
    unlockBuildingLevel: 7,
    inputs: { BREAD: 2, CHEESE: 1, ROAST_CHICKEN: 1, PUMPKIN_PIE: 1 },
    outputItem: 'GRAND_FEAST',
    baseOutputQty: 2,
    craftSeconds: 1_800, // 30m -> 2× Grand Feast
  },

  // ---------------- SMOKEHOUSE / KITCHEN ----------------
  SMOKE_FISH: {
    id: 'SMOKE_FISH',
    workshop: 'SMOKEHOUSE',
    displayName: 'Smoked Fish',
    unlockTownHallLevel: 5,
    unlockBuildingLevel: 1,
    inputs: { FISH: 1, WOOD: 2 },
    outputItem: 'SMOKED_FISH',
    baseOutputQty: 1,
    craftSeconds: 300, // 5m -> 1,140 Rat/h
  },
  COOK_ROAST_CHICKEN: {
    id: 'COOK_ROAST_CHICKEN',
    workshop: 'SMOKEHOUSE',
    displayName: 'Roast Chicken',
    unlockTownHallLevel: 5,
    unlockBuildingLevel: 2,
    inputs: { CHICKEN_MEAT: 1, CARROT: 2, WOOD: 1 },
    outputItem: 'ROAST_CHICKEN',
    baseOutputQty: 1,
    craftSeconds: 540, // 9m -> 1,400 Rat/h
  },
  COOK_BEEF_STEW: {
    id: 'COOK_BEEF_STEW',
    workshop: 'SMOKEHOUSE',
    displayName: 'Hearty Beef Stew',
    unlockTownHallLevel: 5,
    unlockBuildingLevel: 3,
    inputs: { BEEF: 1, POTATO: 2, BUTTER: 1 },
    outputItem: 'BEEF_STEW',
    baseOutputQty: 1,
    craftSeconds: 900, // 15m -> 1,800 Rat/h
  },
  COOK_HEARTY_POT_PIE: {
    id: 'COOK_HEARTY_POT_PIE',
    workshop: 'SMOKEHOUSE',
    displayName: 'Hearty Pot Pie',
    unlockTownHallLevel: 6,
    unlockBuildingLevel: 4,
    inputs: { CHICKEN_MEAT: 1, FLOUR: 2, BUTTER: 1, CABBAGE: 1 },
    outputItem: 'HEARTY_POT_PIE',
    baseOutputQty: 1,
    craftSeconds: 900, // 15m -> 2,240 Rat/h
  },
  SMOKE_HAM: {
    id: 'SMOKE_HAM',
    workshop: 'SMOKEHOUSE',
    displayName: 'Smoked Ham',
    unlockTownHallLevel: 7,
    unlockBuildingLevel: 5,
    inputs: { PORK: 1, CABBAGE: 1, WOOD: 2 },
    outputItem: 'SMOKED_HAM',
    baseOutputQty: 1,
    craftSeconds: 900, // 15m -> 2,720 Rat/h
  },

  // ---------------- DAIRY / CREAMERY ----------------
  CHURN_BUTTER: {
    id: 'CHURN_BUTTER',
    workshop: 'DAIRY',
    displayName: 'Churn Butter',
    unlockTownHallLevel: 5,
    unlockBuildingLevel: 1,
    inputs: { MILK: 1 },
    outputItem: 'BUTTER',
    baseOutputQty: 1,
    craftSeconds: 480, // 8m
  },
  AGE_CHEESE: {
    id: 'AGE_CHEESE',
    workshop: 'DAIRY',
    displayName: 'Age Cheese',
    unlockTownHallLevel: 5,
    unlockBuildingLevel: 2,
    inputs: { MILK: 2 },
    outputItem: 'CHEESE',
    baseOutputQty: 1,
    craftSeconds: 720, // 12m -> 725 Rat/h
  },

  // ---------------- LOOM ----------------
  WEAVE_CLOTH: {
    id: 'WEAVE_CLOTH',
    workshop: 'LOOM',
    displayName: 'Weave Cloth',
    unlockTownHallLevel: 4,
    unlockBuildingLevel: 1,
    inputs: { WOOL: 2 },
    outputItem: 'WOVEN_CLOTH',
    baseOutputQty: 1,
    craftSeconds: 300, // 5m per scaled batch
    usesRefineryScaling: true,
  },

  // ---------------- SAWMILL ----------------
  SAW_MILLED_LUMBER: {
    id: 'SAW_MILLED_LUMBER',
    workshop: 'SAWMILL',
    displayName: 'Milled Lumber',
    unlockTownHallLevel: 2,
    unlockBuildingLevel: 1,
    inputs: { WOOD: 9 },
    outputItem: 'MILLED_LUMBER',
    baseOutputQty: 3,
    craftSeconds: 180, // 3m per scaled batch
    usesRefineryScaling: true,
  },

  // ---------------- STONEMASON ----------------
  CARVE_CUT_STONE: {
    id: 'CARVE_CUT_STONE',
    workshop: 'STONEMASON',
    displayName: 'Cut Stone',
    unlockTownHallLevel: 4,
    unlockBuildingLevel: 1,
    inputs: { STONE: 9 },
    outputItem: 'CUT_STONE',
    baseOutputQty: 3,
    craftSeconds: 180, // 3m per scaled batch
    usesRefineryScaling: true,
  },
};

export const ALL_WORKSHOP_RECIPE_IDS: readonly WorkshopRecipeId[] = Object.keys(
  WORKSHOP_RECIPES,
) as WorkshopRecipeId[];

export function isValidWorkshopRecipeId(value: unknown): value is WorkshopRecipeId {
  return typeof value === 'string' && Object.hasOwn(WORKSHOP_RECIPES, value);
}

export function getRecipesForWorkshop(
  workshop: WorkshopBuildingType,
): readonly WorkshopRecipeDefinition[] {
  return ALL_WORKSHOP_RECIPE_IDS.map((id) => WORKSHOP_RECIPES[id]).filter(
    (r) => r.workshop === workshop,
  );
}

/**
 * Queue slots across Lv.1..10 for all 7 unified Recipe-Queue Workshops.
 */
const WORKSHOP_QUEUE_CAP_TABLE: readonly number[] = [
  0, 4, 5, 6, 6, 7, 7, 8, 8, 9, 10,
];

/** Maximum simultaneous workshop queue slots unlocked at max building level (Lv.10 = 10). */
export const WORKSHOP_MAX_QUEUE_SLOTS: number =
  WORKSHOP_QUEUE_CAP_TABLE[WORKSHOP_QUEUE_CAP_TABLE.length - 1] ?? 10;

/**
 * Returns the minimum building level (`1..10`) required to unlock 0-based queue `slotIndex`.
 */
export function workshopQueueSlotUnlockLevel(slotIndex: number): number {
  const neededCap = Math.max(1, Math.floor(slotIndex) + 1);
  for (let lv = 1; lv < WORKSHOP_QUEUE_CAP_TABLE.length; lv += 1) {
    if ((WORKSHOP_QUEUE_CAP_TABLE[lv] ?? 0) >= neededCap) return lv;
  }
  return WORKSHOP_QUEUE_CAP_TABLE.length - 1;
}

/**
 * Batch multiplier for standard Artisan Workshop recipes (`Lv.1..10`).
 */
const ARTISAN_BATCH_MULT_TABLE: readonly number[] = [
  0, 1, 1, 2, 2, 3, 3, 4, 5, 6, 7,
];

/**
 * Matched Refinery batch multiplier (`Lv.1..10`, applied to `3m` 3-unit base slots = exact same hourly rate):
 * Keeps maxed Sawmills & Stonemasons consuming ~50–76% of maxed rim Wood/Stone!
 */
const SAWMILL_REFINERY_BATCH_TABLE: readonly number[] = [
  0, 1, 2, 3, 4, 5, 7, 9, 12, 15, 18,
];

const STONEMASON_REFINERY_BATCH_TABLE: readonly number[] = [
  0, 1, 2, 3, 4, 5, 7, 9, 11, 14, 17,
];

const LOOM_REFINERY_BATCH_TABLE: readonly number[] = [
  0, 1, 2, 3, 4, 5, 7, 9, 11, 14, 17,
];

function clampLv(level: number): number {
  return Math.max(1, Math.min(10, Math.floor(level)));
}

export function workshopQueueCapacityForLevel(level: number): number {
  return WORKSHOP_QUEUE_CAP_TABLE[clampLv(level)] ?? 10;
}

export function sawmillRefineryBatchForLevel(level: number): number {
  return SAWMILL_REFINERY_BATCH_TABLE[clampLv(level)] ?? 18;
}

export function stonemasonRefineryBatchForLevel(level: number): number {
  return STONEMASON_REFINERY_BATCH_TABLE[clampLv(level)] ?? 17;
}

export function loomRefineryBatchForLevel(level: number): number {
  return LOOM_REFINERY_BATCH_TABLE[clampLv(level)] ?? 17;
}

export function artisanBatchMultiplierForLevel(level: number): number {
  return ARTISAN_BATCH_MULT_TABLE[clampLv(level)] ?? 7;
}

/**
 * Computes exact integer input & output quantities for queueing 1 slot of `recipeId`
 * at a workshop of `buildingLevel`. Duration stays fixed while higher building levels
 * craft larger batches cleanly!
 */
export function getScaledWorkshopRecipe(
  recipeId: WorkshopRecipeId,
  buildingLevel: number,
): ScaledWorkshopRecipe {
  const base = WORKSHOP_RECIPES[recipeId];
  const lv = clampLv(buildingLevel);
  const mult = base.usesRefineryScaling
    ? base.workshop === 'SAWMILL'
      ? sawmillRefineryBatchForLevel(lv)
      : base.workshop === 'LOOM'
        ? loomRefineryBatchForLevel(lv)
        : stonemasonRefineryBatchForLevel(lv)
    : artisanBatchMultiplierForLevel(lv);

  const scaledInputs: Partial<Record<StorableItemId, number>> = {};
  for (const [k, v] of Object.entries(base.inputs)) {
    if (v && v > 0) {
      scaledInputs[k as StorableItemId] = Math.round(v * mult);
    }
  }

  return {
    id: base.id,
    workshop: base.workshop,
    displayName: base.displayName,
    unlockTownHallLevel: base.unlockTownHallLevel,
    unlockBuildingLevel: base.unlockBuildingLevel,
    inputs: scaledInputs,
    outputItem: base.outputItem,
    outputQty: Math.round(base.baseOutputQty * mult),
    batchMultiplier: mult,
    craftSeconds: base.craftSeconds,
  };
}
