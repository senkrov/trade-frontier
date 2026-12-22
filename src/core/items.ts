/**
 * Trade Frontier v2.0 — Zero-Weight Pure Item Catalog, 7 Core Materials & Expanded RPG Inventory.
 * Zero DOM / Three.js / Node dependencies (shared by client and Cloudflare Worker).
 */

export type StorageDepotFamily = 'WOOD' | 'STONE' | 'GRANARY_BARN';

export type CoreMaterialId =
  | 'WOOD'
  | 'STONE'
  | 'WHEAT'
  | 'MILLED_LUMBER'
  | 'WOOL'
  | 'CUT_STONE'
  | 'WOVEN_CLOTH';

export const ALL_CORE_MATERIAL_IDS: readonly CoreMaterialId[] = [
  'WOOD',
  'STONE',
  'WHEAT',
  'MILLED_LUMBER',
  'WOOL',
  'CUT_STONE',
  'WOVEN_CLOTH',
];

export type CoreMaterialCaps = Readonly<Record<CoreMaterialId, number>>;

export type ItemCategory =
  | 'SEED'
  | 'RAW_MATERIAL'
  | 'REFINED_MATERIAL'
  | 'CROP'
  | 'FISH'
  | 'MILL_GOOD'
  | 'ANIMAL_GOOD'
  | 'DAIRY_GOOD'
  | 'BAKERY_GOOD'
  | 'SMOKEHOUSE_GOOD'
  | 'TEXTILE_GOOD';

export type RpgInventoryCategory = 'seeds' | 'ingredients' | 'meals';

export type SeedItemId =
  | 'SEED_WHEAT'
  | 'SEED_CARROT'
  | 'SEED_POTATO'
  | 'SEED_CORN'
  | 'SEED_CABBAGE'
  | 'SEED_PUMPKIN';

export type CropItemId =
  | 'WHEAT'
  | 'CARROT'
  | 'POTATO'
  | 'CORN'
  | 'CABBAGE'
  | 'PUMPKIN';

export type StorableItemId =
  // 7 Core Bottom-Bar Materials
  | CoreMaterialId
  // Specialty Crops & Fish (RPG Inventory — Ingredients)
  | 'CARROT'
  | 'POTATO'
  | 'CORN'
  | 'CABBAGE'
  | 'PUMPKIN'
  | 'FISH'
  // Mill Goods (RPG Inventory — Ingredients)
  | 'FLOUR'
  | 'ANIMAL_FEED'
  // Animal Goods (RPG Inventory — Ingredients)
  | 'EGG'
  | 'CHICKEN_MEAT'
  | 'MILK'
  | 'BEEF'
  | 'PORK'
  // Dairy (Butter = Ingredient; Cheese = Cooked/Edible Meal)
  | 'BUTTER'
  | 'CHEESE'
  // Bakery (RPG Inventory — Meals)
  | 'BREAD'
  | 'CARROT_CAKE'
  | 'CORNBREAD'
  | 'PUMPKIN_PIE'
  | 'GRAND_FEAST'
  // Smokehouse / Kitchen (RPG Inventory — Meals)
  | 'SMOKED_FISH'
  | 'ROAST_CHICKEN'
  | 'BEEF_STEW'
  | 'HEARTY_POT_PIE'
  | 'SMOKED_HAM';

export type ItemId = SeedItemId | StorableItemId;
export type TradableItemId = StorableItemId;

export type ItemBag = Readonly<Partial<Record<StorableItemId, number>>>;
export type SeedPouch = Readonly<Partial<Record<SeedItemId, number>>>;
export type MutableItemBag = Partial<Record<StorableItemId, number>>;
export type MutableSeedPouch = Partial<Record<SeedItemId, number>>;

/**
 * Legacy Artisan Craft items retired in saveVersion 6, mapped 1:1 to their base
 * core-material recipe inputs for lossless migration of live saves and D1 offers.
 */
export const RETIRED_ARTISAN_CRAFT_REFUNDS: Readonly<Record<string, ItemBag>> = {
  WOOD_CRATE: { MILLED_LUMBER: 1, WOOD: 2 },
  TIMBER_CHAIR: { MILLED_LUMBER: 2, WOOL: 1 },
  WAGON_WHEEL: { MILLED_LUMBER: 4 },
  MILLSTONE: { CUT_STONE: 2, STONE: 1 },
  GARDEN_STATUE: { CUT_STONE: 4, MILLED_LUMBER: 1 },
  WOOL_SWEATER: { WOVEN_CLOTH: 2 },
  FRONTIER_CLOAK: { WOVEN_CLOTH: 2, WOOL: 2 },
};

export function isRetiredArtisanCraftId(value: unknown): value is keyof typeof RETIRED_ARTISAN_CRAFT_REFUNDS {
  return typeof value === 'string' && Object.hasOwn(RETIRED_ARTISAN_CRAFT_REFUNDS, value);
}

export interface SeedDefinition {
  readonly id: SeedItemId;
  readonly displayName: string;
  readonly cropId: CropItemId;
  readonly unlockTownHallLevel: number;
  /** Pure barter points used by the daily Seed Wagon to price Seed Bundles. */
  readonly seedTradePoints: number;
  readonly growSeconds: number;
  readonly baseYieldPerBed: number;
  /** Deterministic probability `[0, 1]` of recovering 1 spare seed on harvest. */
  readonly seedReturnChance: number;
}

export interface StorableItemDefinition {
  readonly id: StorableItemId;
  readonly displayName: string;
  readonly category: ItemCategory;
  /** Storage building family responsible for hauling this item (and raising Core Material caps). */
  readonly depot: StorageDepotFamily;
  readonly unlockTownHallLevel: number;
  /** Fixed integer Barter Trade Points for 0%-variance Friends & Global item-for-item Exchange. */
  readonly tradePoints: number;
  /** Town Pantry Rations added when stocking 1 unit into the Town Pantry (`0` if not edible). */
  readonly pantryRations: number;
  /** Hauler 3D carry model ID from the Shared Asset Contract. */
  readonly carryModelId: string;
  /** Short usage hint shown in the Inventory Bag detail pane for ingredients. */
  readonly usageHint?: string;
}

export const SEED_DEFINITIONS: Readonly<Record<SeedItemId, SeedDefinition>> = {
  SEED_WHEAT: {
    id: 'SEED_WHEAT',
    displayName: 'Wheat Seeds',
    cropId: 'WHEAT',
    unlockTownHallLevel: 1,
    seedTradePoints: 5,
    growSeconds: 180, // 3m
    baseYieldPerBed: 5,
    seedReturnChance: 0.62,
  },
  SEED_CORN: {
    id: 'SEED_CORN',
    displayName: 'Corn Seeds',
    cropId: 'CORN',
    unlockTownHallLevel: 2,
    seedTradePoints: 14,
    growSeconds: 420, // 7m
    baseYieldPerBed: 3,
    seedReturnChance: 0.55,
  },
  SEED_CARROT: {
    id: 'SEED_CARROT',
    displayName: 'Carrot Seeds',
    cropId: 'CARROT',
    unlockTownHallLevel: 3,
    seedTradePoints: 16,
    growSeconds: 900, // 15m
    baseYieldPerBed: 3,
    seedReturnChance: 0.52,
  },
  SEED_POTATO: {
    id: 'SEED_POTATO',
    displayName: 'Potato Seeds',
    cropId: 'POTATO',
    unlockTownHallLevel: 4,
    seedTradePoints: 25,
    growSeconds: 2_100, // 35m
    baseYieldPerBed: 3,
    seedReturnChance: 0.5,
  },
  SEED_CABBAGE: {
    id: 'SEED_CABBAGE',
    displayName: 'Cabbage Seeds',
    cropId: 'CABBAGE',
    unlockTownHallLevel: 5,
    seedTradePoints: 36,
    growSeconds: 4_500, // 75m
    baseYieldPerBed: 3,
    seedReturnChance: 0.48,
  },
  SEED_PUMPKIN: {
    id: 'SEED_PUMPKIN',
    displayName: 'Pumpkin Seeds',
    cropId: 'PUMPKIN',
    unlockTownHallLevel: 6,
    seedTradePoints: 66,
    growSeconds: 10_800, // 3h
    baseYieldPerBed: 3,
    seedReturnChance: 0.45,
  },
};

export const ALL_SEED_IDS: readonly SeedItemId[] = [
  'SEED_WHEAT',
  'SEED_CORN',
  'SEED_CARROT',
  'SEED_POTATO',
  'SEED_CABBAGE',
  'SEED_PUMPKIN',
];

export const CROP_TO_SEED_ID: Readonly<Record<CropItemId, SeedItemId>> = {
  WHEAT: 'SEED_WHEAT',
  CARROT: 'SEED_CARROT',
  POTATO: 'SEED_POTATO',
  CORN: 'SEED_CORN',
  CABBAGE: 'SEED_CABBAGE',
  PUMPKIN: 'SEED_PUMPKIN',
};

export const ITEM_DEFINITIONS: Readonly<
  Record<StorableItemId, StorableItemDefinition>
> = {
  // ---------------- 7 CORE BOTTOM-BAR MATERIALS ----------------
  WOOD: {
    id: 'WOOD',
    displayName: 'Wood',
    category: 'RAW_MATERIAL',
    depot: 'WOOD',
    unlockTownHallLevel: 1,
    tradePoints: 3,
    pantryRations: 0,
    carryModelId: 'carry_wood',
  },
  STONE: {
    id: 'STONE',
    displayName: 'Stone',
    category: 'RAW_MATERIAL',
    depot: 'STONE',
    unlockTownHallLevel: 1,
    tradePoints: 3,
    pantryRations: 0,
    carryModelId: 'carry_stone',
  },
  WHEAT: {
    id: 'WHEAT',
    displayName: 'Wheat',
    category: 'CROP',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 1,
    tradePoints: 2,
    pantryRations: 0,
    carryModelId: 'carry_wheat',
  },
  MILLED_LUMBER: {
    id: 'MILLED_LUMBER',
    displayName: 'Milled Lumber',
    category: 'REFINED_MATERIAL',
    depot: 'WOOD',
    unlockTownHallLevel: 2,
    tradePoints: 15,
    pantryRations: 0,
    carryModelId: 'carry_milled_lumber',
  },
  WOOL: {
    id: 'WOOL',
    displayName: 'Wool',
    category: 'ANIMAL_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 3,
    tradePoints: 12,
    pantryRations: 0,
    carryModelId: 'carry_wool',
  },
  CUT_STONE: {
    id: 'CUT_STONE',
    displayName: 'Cut Stone',
    category: 'REFINED_MATERIAL',
    depot: 'STONE',
    unlockTownHallLevel: 4,
    tradePoints: 15,
    pantryRations: 0,
    carryModelId: 'carry_cut_stone',
  },
  WOVEN_CLOTH: {
    id: 'WOVEN_CLOTH',
    displayName: 'Cloth',
    category: 'TEXTILE_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 4,
    tradePoints: 40,
    pantryRations: 0,
    carryModelId: 'carry_cloth_bolt',
  },

  // ---------------- INVENTORY BAG: MILL GOODS ----------------
  FLOUR: {
    id: 'FLOUR',
    displayName: 'Flour',
    category: 'MILL_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 1,
    tradePoints: 6,
    pantryRations: 0,
    carryModelId: 'carry_flour_sack',
    usageHint: 'Used in Bakery & Smokehouse recipes',
  },
  ANIMAL_FEED: {
    id: 'ANIMAL_FEED',
    displayName: 'Animal Feed',
    category: 'MILL_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 3,
    tradePoints: 2,
    pantryRations: 0,
    carryModelId: 'carry_feed_sack',
    usageHint: 'Refills Livestock Troughs & breeding',
  },

  // ---------------- INVENTORY BAG: SPECIALTY CROPS & FISH ----------------
  CORN: {
    id: 'CORN',
    displayName: 'Corn',
    category: 'CROP',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 2,
    tradePoints: 6,
    pantryRations: 0,
    carryModelId: 'carry_crop_crate',
    usageHint: 'Used in Bakery (Cornbread) & Windmill Feed',
  },
  CARROT: {
    id: 'CARROT',
    displayName: 'Carrot',
    category: 'CROP',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 3,
    tradePoints: 7,
    pantryRations: 0,
    carryModelId: 'carry_crop_crate',
    usageHint: 'Used in Bakery (Carrot Cake) & Smokehouse',
  },
  POTATO: {
    id: 'POTATO',
    displayName: 'Potato',
    category: 'CROP',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 4,
    tradePoints: 11,
    pantryRations: 0,
    carryModelId: 'carry_crop_crate',
    usageHint: 'Used in Smokehouse (Hearty Beef Stew)',
  },
  CABBAGE: {
    id: 'CABBAGE',
    displayName: 'Cabbage',
    category: 'CROP',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 5,
    tradePoints: 16,
    pantryRations: 0,
    carryModelId: 'carry_crop_crate',
    usageHint: 'Used in Smokehouse (Pot Pie & Smoked Ham)',
  },
  PUMPKIN: {
    id: 'PUMPKIN',
    displayName: 'Pumpkin',
    category: 'CROP',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 6,
    tradePoints: 30,
    pantryRations: 0,
    carryModelId: 'carry_crop_crate',
    usageHint: 'Used in Bakery (Pumpkin Pie)',
  },
  FISH: {
    id: 'FISH',
    displayName: 'Fresh Fish',
    category: 'FISH',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 3,
    tradePoints: 9,
    pantryRations: 0,
    carryModelId: 'carry_fish_basket',
    usageHint: 'Used in Smokehouse (Smoked Fish)',
  },

  // ---------------- INVENTORY BAG: ANIMAL & DAIRY INGREDIENTS ----------------
  EGG: {
    id: 'EGG',
    displayName: 'Egg',
    category: 'ANIMAL_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 3,
    tradePoints: 6,
    pantryRations: 0,
    carryModelId: 'carry_eggs_basket',
    usageHint: 'Used in Bakery (Carrot Cake & Pumpkin Pie)',
  },
  CHICKEN_MEAT: {
    id: 'CHICKEN_MEAT',
    displayName: 'Chicken',
    category: 'ANIMAL_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 3,
    tradePoints: 20,
    pantryRations: 0,
    carryModelId: 'carry_meat_crate',
    usageHint: 'Used in Smokehouse (Roast Chicken & Pot Pie)',
  },
  MILK: {
    id: 'MILK',
    displayName: 'Milk',
    category: 'ANIMAL_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 5,
    tradePoints: 16,
    pantryRations: 0,
    carryModelId: 'carry_milk_churn',
    usageHint: 'Used in Dairy (Butter & Aged Cheese)',
  },
  BUTTER: {
    id: 'BUTTER',
    displayName: 'Butter',
    category: 'DAIRY_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 5,
    tradePoints: 25,
    pantryRations: 0,
    carryModelId: 'carry_dairy_crate',
    usageHint: 'Used in Bakery & Smokehouse recipes',
  },
  BEEF: {
    id: 'BEEF',
    displayName: 'Beef',
    category: 'ANIMAL_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 5,
    tradePoints: 35,
    pantryRations: 0,
    carryModelId: 'carry_meat_crate',
    usageHint: 'Used in Smokehouse (Hearty Beef Stew)',
  },
  PORK: {
    id: 'PORK',
    displayName: 'Pork',
    category: 'ANIMAL_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 7,
    tradePoints: 40,
    pantryRations: 0,
    carryModelId: 'carry_meat_crate',
    usageHint: 'Used in Smokehouse (Smoked Ham)',
  },

  // ---------------- INVENTORY BAG: COOKED MEALS & CHEESE (EDIBLE, 0..100 BAR) ----------------
  CHEESE: {
    id: 'CHEESE',
    displayName: 'Aged Cheese',
    category: 'DAIRY_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 5,
    tradePoints: 55,
    pantryRations: 25,
    carryModelId: 'carry_dairy_crate',
  },
  BREAD: {
    id: 'BREAD',
    displayName: 'Country Bread',
    category: 'BAKERY_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 1,
    tradePoints: 20,
    pantryRations: 15,
    carryModelId: 'carry_food',
  },
  CORNBREAD: {
    id: 'CORNBREAD',
    displayName: 'Cornbread',
    category: 'BAKERY_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 2,
    tradePoints: 45,
    pantryRations: 25,
    carryModelId: 'carry_food',
  },
  CARROT_CAKE: {
    id: 'CARROT_CAKE',
    displayName: 'Carrot Cake',
    category: 'BAKERY_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 3,
    tradePoints: 60,
    pantryRations: 40,
    carryModelId: 'carry_food',
  },
  PUMPKIN_PIE: {
    id: 'PUMPKIN_PIE',
    displayName: 'Pumpkin Pie',
    category: 'BAKERY_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 6,
    tradePoints: 130,
    pantryRations: 75,
    carryModelId: 'carry_food',
  },
  GRAND_FEAST: {
    id: 'GRAND_FEAST',
    displayName: 'Grand Feast',
    category: 'BAKERY_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 7,
    tradePoints: 220,
    pantryRations: 100,
    carryModelId: 'carry_food',
  },
  SMOKED_FISH: {
    id: 'SMOKED_FISH',
    displayName: 'Smoked Fish',
    category: 'SMOKEHOUSE_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 5,
    tradePoints: 25,
    pantryRations: 20,
    carryModelId: 'carry_fish_basket',
  },
  ROAST_CHICKEN: {
    id: 'ROAST_CHICKEN',
    displayName: 'Roast Chicken',
    category: 'SMOKEHOUSE_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 5,
    tradePoints: 55,
    pantryRations: 35,
    carryModelId: 'carry_meat_crate',
  },
  BEEF_STEW: {
    id: 'BEEF_STEW',
    displayName: 'Hearty Beef Stew',
    category: 'SMOKEHOUSE_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 5,
    tradePoints: 140,
    pantryRations: 60,
    carryModelId: 'carry_food',
  },
  HEARTY_POT_PIE: {
    id: 'HEARTY_POT_PIE',
    displayName: 'Hearty Pot Pie',
    category: 'SMOKEHOUSE_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 6,
    tradePoints: 130,
    pantryRations: 75,
    carryModelId: 'carry_food',
  },
  SMOKED_HAM: {
    id: 'SMOKED_HAM',
    displayName: 'Smoked Ham',
    category: 'SMOKEHOUSE_GOOD',
    depot: 'GRANARY_BARN',
    unlockTownHallLevel: 7,
    tradePoints: 110,
    pantryRations: 85,
    carryModelId: 'carry_meat_crate',
  },
};

export const ALL_STORABLE_ITEM_IDS: readonly StorableItemId[] = Object.keys(
  ITEM_DEFINITIONS,
) as StorableItemId[];

export const ALL_EDIBLE_ITEM_IDS: readonly StorableItemId[] =
  ALL_STORABLE_ITEM_IDS.filter((id) => ITEM_DEFINITIONS[id].pantryRations > 0);

const CORE_MATERIAL_SET = new Set<string>(ALL_CORE_MATERIAL_IDS);

export function isCoreMaterialId(value: unknown): value is CoreMaterialId {
  return typeof value === 'string' && CORE_MATERIAL_SET.has(value);
}

export function isValidSeedItemId(value: unknown): value is SeedItemId {
  return typeof value === 'string' && Object.hasOwn(SEED_DEFINITIONS, value);
}

export function isValidStorableItemId(value: unknown): value is StorableItemId {
  return typeof value === 'string' && Object.hasOwn(ITEM_DEFINITIONS, value);
}

export function itemDepotFor(id: StorableItemId): StorageDepotFamily {
  return ITEM_DEFINITIONS[id].depot;
}

export function isItemUnlockedForTownHall(
  id: StorableItemId,
  thLevel: number,
): boolean {
  return Math.floor(thLevel) >= ITEM_DEFINITIONS[id].unlockTownHallLevel;
}

export function isSeedUnlockedForTownHall(
  id: SeedItemId,
  thLevel: number,
): boolean {
  return Math.floor(thLevel) >= SEED_DEFINITIONS[id].unlockTownHallLevel;
}

// ===========================================================================
// PURE SPARSE ITEM BAG & SEED POUCH HELPERS (ZERO WEIGHT)
// ===========================================================================

export function getItemCount(bag: ItemBag | undefined, id: StorableItemId): number {
  if (!bag) return 0;
  const raw = bag[id];
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
    ? Math.floor(raw)
    : 0;
}

export function getSeedCount(pouch: SeedPouch | undefined, id: SeedItemId): number {
  if (!pouch) return 0;
  const raw = pouch[id];
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
    ? Math.floor(raw)
    : 0;
}

export function computeBagUnitCount(bag: ItemBag | undefined): number {
  if (!bag) return 0;
  let total = 0;
  for (const k in bag) {
    if (!Object.hasOwn(bag, k) || !isValidStorableItemId(k)) continue;
    const v = bag[k];
    if (v && v > 0) total += Math.floor(v);
  }
  return total;
}

export function canAffordItemBag(
  inventory: ItemBag | undefined,
  cost: ItemBag | undefined,
): boolean {
  if (!cost) return true;
  for (const [k, v] of Object.entries(cost)) {
    if (!isValidStorableItemId(k) || !v || v <= 0) continue;
    if (getItemCount(inventory, k) < Math.floor(v)) return false;
  }
  return true;
}

export function subtractItemBag(
  inventory: ItemBag | undefined,
  cost: ItemBag | undefined,
): ItemBag {
  const next: MutableItemBag = {};
  if (inventory) {
    for (const [k, v] of Object.entries(inventory)) {
      if (isValidStorableItemId(k) && v && v > 0) {
        next[k] = Math.floor(v);
      }
    }
  }
  if (cost) {
    for (const [k, v] of Object.entries(cost)) {
      if (!isValidStorableItemId(k) || !v || v <= 0) continue;
      const rem = (next[k] ?? 0) - Math.floor(v);
      if (rem > 0) next[k] = rem;
      else delete next[k];
    }
  }
  return next;
}

export function addItemToBagUnclamped(
  bag: ItemBag | undefined,
  id: StorableItemId,
  qty: number,
): ItemBag {
  const amt = Math.floor(qty);
  if (amt <= 0) return bag ?? {};
  const next: MutableItemBag = { ...(bag ?? {}) };
  next[id] = getItemCount(bag, id) + amt;
  return next;
}

export function addItemsToBagUnclamped(
  bag: ItemBag | undefined,
  delta: ItemBag | undefined,
): ItemBag {
  if (!delta) return bag ?? {};
  const next: MutableItemBag = { ...(bag ?? {}) };
  for (const [k, v] of Object.entries(delta)) {
    if (!isValidStorableItemId(k) || !v || v <= 0) continue;
    next[k] = (next[k] ?? 0) + Math.floor(v);
  }
  return next;
}

/**
 * Adds up to `qty` units of a Core Material (`WOOD`, `STONE`, `WHEAT`, `MILLED_LUMBER`,
 * `WOOL`, `CUT_STONE`, `WOVEN_CLOTH`) clamped strictly to its direct per-material unit cap.
 * Never truncates pre-existing overflow.
 */
export function addCoreMaterialClamped(
  inventory: ItemBag | undefined,
  materialCaps: CoreMaterialCaps,
  id: CoreMaterialId,
  qty: number,
): { readonly inventory: ItemBag; readonly added: number } {
  const want = Math.floor(qty);
  if (want <= 0) return { inventory: inventory ?? {}, added: 0 };
  const cur = getItemCount(inventory, id);
  const cap = Math.max(0, Math.floor(materialCaps[id] ?? 0));
  const freeUnits = Math.max(0, cap - cur);
  const added = Math.min(want, freeUnits);
  if (added <= 0) return { inventory: inventory ?? {}, added: 0 };
  return {
    inventory: addItemToBagUnclamped(inventory, id, added),
    added,
  };
}

export function addSeedToPouch(
  pouch: SeedPouch | undefined,
  id: SeedItemId,
  qty: number,
): SeedPouch {
  const amt = Math.floor(qty);
  if (amt <= 0) return pouch ?? {};
  const next: MutableSeedPouch = { ...(pouch ?? {}) };
  next[id] = getSeedCount(pouch, id) + amt;
  return next;
}

export function subtractSeedFromPouch(
  pouch: SeedPouch | undefined,
  id: SeedItemId,
  qty: number,
): SeedPouch {
  const amt = Math.floor(qty);
  if (amt <= 0) return pouch ?? {};
  const next: MutableSeedPouch = { ...(pouch ?? {}) };
  const rem = getSeedCount(pouch, id) - amt;
  if (rem > 0) next[id] = rem;
  else delete next[id];
  return next;
}

// ===========================================================================
// EXPANDED RPG SLOT GRID INVENTORY (SEEDS, FLOUR, COOKING MATERIALS & MEALS)
// ===========================================================================

export const RPG_INVENTORY_BULK_STACK_SIZE = 40;
export const RPG_INVENTORY_STANDARD_STACK_SIZE = 20;
/** Legacy default stack size constant (meals & meats = 20). */
export const RPG_INVENTORY_STACK_SIZE = RPG_INVENTORY_STANDARD_STACK_SIZE;
export const MAX_TH_RPG_INVENTORY_SLOTS = 30;
export const MAX_RPG_INVENTORY_SLOTS = 54;
export const RPG_INVENTORY_MAX_SLOTS = MAX_RPG_INVENTORY_SLOTS;

export const RPG_INVENTORY_SLOT_CHECKPOINTS = [
  { townHallLevel: 1, slots: 12 },
  { townHallLevel: 2, slots: 14 },
  { townHallLevel: 3, slots: 16 },
  { townHallLevel: 4, slots: 18 },
  { townHallLevel: 5, slots: 20 },
  { townHallLevel: 6, slots: 22 },
  { townHallLevel: 7, slots: 24 },
  { townHallLevel: 8, slots: 26 },
  { townHallLevel: 9, slots: 28 },
  { townHallLevel: 10, slots: 30 },
] as const;

const BULK_STACK_INGREDIENT_SET = new Set<StorableItemId>([
  'FLOUR',
  'ANIMAL_FEED',
  'CORN',
  'CARROT',
  'POTATO',
  'CABBAGE',
  'PUMPKIN',
  'EGG',
]);

export function rpgInventorySlotCapForTownHall(thLevel: number): number {
  const lv = Number.isFinite(thLevel) ? Math.max(1, Math.floor(thLevel)) : 1;
  let slots: number = RPG_INVENTORY_SLOT_CHECKPOINTS[0].slots;
  for (const cp of RPG_INVENTORY_SLOT_CHECKPOINTS) {
    if (lv >= cp.townHallLevel) {
      slots = cp.slots;
    } else {
      break;
    }
  }
  return slots;
}

export function nextRpgInventorySlotUnlockForTownHall(
  thLevel: number,
): {
  readonly townHallLevel: number;
  readonly slots: number;
  readonly addSlots: number;
} | null {
  const lv = Number.isFinite(thLevel) ? Math.max(1, Math.floor(thLevel)) : 1;
  const curSlots = rpgInventorySlotCapForTownHall(lv);
  for (const cp of RPG_INVENTORY_SLOT_CHECKPOINTS) {
    if (cp.townHallLevel > lv && cp.slots > curSlots) {
      return {
        townHallLevel: cp.townHallLevel,
        slots: cp.slots,
        addSlots: cp.slots - curSlots,
      };
    }
  }
  return null;
}

export function unlockTownHallLevelForRpgSlotIndex(slotIndex: number): number {
  const idx = Number.isFinite(slotIndex) ? Math.max(0, Math.floor(slotIndex)) : 0;
  for (const cp of RPG_INVENTORY_SLOT_CHECKPOINTS) {
    if (idx < cp.slots) {
      return cp.townHallLevel;
    }
  }
  return (
    RPG_INVENTORY_SLOT_CHECKPOINTS[RPG_INVENTORY_SLOT_CHECKPOINTS.length - 1]
      ?.townHallLevel ?? 10
  );
}

/** True for edible cooked meals / aged cheese stored in the RPG Inventory Bag. */
export function isRpgInventoryFoodItem(itemId: StorableItemId): boolean {
  return isValidStorableItemId(itemId) && ITEM_DEFINITIONS[itemId].pantryRations > 0;
}

/** True for non-core cooking & mill ingredients stored in the RPG Inventory Bag. */
export function isRpgInventoryIngredientItem(itemId: StorableItemId): boolean {
  return (
    isValidStorableItemId(itemId) &&
    !isCoreMaterialId(itemId) &&
    ITEM_DEFINITIONS[itemId].pantryRations <= 0
  );
}

/** True for ANY storable item stored in the RPG Inventory Bag (all non-Core-Material items). */
export function isRpgInventoryItem(itemId: StorableItemId): boolean {
  return isValidStorableItemId(itemId) && !isCoreMaterialId(itemId);
}

export const ALL_RPG_INVENTORY_INGREDIENT_IDS: readonly StorableItemId[] =
  ALL_STORABLE_ITEM_IDS.filter((id) => isRpgInventoryIngredientItem(id));

export const ALL_RPG_INVENTORY_STORABLE_IDS: readonly StorableItemId[] =
  ALL_STORABLE_ITEM_IDS.filter((id) => isRpgInventoryItem(id));

/** Precomputed `localeCompare` sort rank maps for zero-allocation deterministic sorting. */
export const STORABLE_ITEM_SORT_RANK: Readonly<Record<StorableItemId, number>> = (() => {
  const sorted = [...ALL_STORABLE_ITEM_IDS].sort((a, b) => a.localeCompare(b));
  const out: Partial<Record<StorableItemId, number>> = {};
  for (let i = 0; i < sorted.length; i += 1) {
    out[sorted[i]!] = i;
  }
  return out as Record<StorableItemId, number>;
})();

export const SEED_SORT_RANK: Readonly<Record<SeedItemId, number>> = (() => {
  const sorted = [...ALL_SEED_IDS].sort((a, b) => a.localeCompare(b));
  const out: Partial<Record<SeedItemId, number>> = {};
  for (let i = 0; i < sorted.length; i += 1) {
    out[sorted[i]!] = i;
  }
  return out as Record<SeedItemId, number>;
})();

/**
 * O(1) incremental equivalent of `maxAddableToRpgInventory` when the caller already
 * tracks `usedSlots` from `countUsedRpgInventorySlots`.
 */
export function maxAddableWithUsedSlots(
  usedSlots: number,
  currentQty: number,
  stackSize: number,
  slotCap: number,
): number {
  const cap = Math.max(1, Math.floor(slotCap));
  if (usedSlots > cap) return 0;
  const rem = currentQty % stackSize;
  const partialRemainderRoom = rem > 0 ? stackSize - rem : 0;
  const freeEmptySlots = cap - usedSlots;
  return partialRemainderRoom + freeEmptySlots * stackSize;
}

export function rpgInventoryStackSizeFor(
  target:
    | { readonly kind: 'seed'; readonly seedId: SeedItemId }
    | { readonly kind: 'item' | 'ingredient' | 'food'; readonly itemId: StorableItemId },
): number {
  if (target.kind === 'seed') return RPG_INVENTORY_BULK_STACK_SIZE;
  return BULK_STACK_INGREDIENT_SET.has(target.itemId)
    ? RPG_INVENTORY_BULK_STACK_SIZE
    : RPG_INVENTORY_STANDARD_STACK_SIZE;
}

export function rpgInventoryCategoryForItem(itemId: StorableItemId): RpgInventoryCategory {
  return isRpgInventoryFoodItem(itemId) ? 'meals' : 'ingredients';
}

export type RpgInventoryFilledSlot =
  | {
      readonly slotIndex: number;
      readonly kind: 'seed';
      readonly seedId: SeedItemId;
      readonly quantity: number;
      readonly maxStack: number;
    }
  | {
      readonly slotIndex: number;
      readonly kind: 'ingredient';
      readonly itemId: StorableItemId;
      readonly quantity: number;
      readonly maxStack: number;
    }
  | {
      readonly slotIndex: number;
      readonly kind: 'food';
      readonly itemId: StorableItemId;
      readonly quantity: number;
      readonly maxStack: number;
    };

export type RpgInventoryEmptySlot = {
  readonly slotIndex: number;
  readonly kind: 'empty';
  readonly quantity: 0;
  readonly maxStack: number;
};

export type RpgInventoryLockedSlot = {
  readonly slotIndex: number;
  readonly kind: 'locked';
  readonly unlockTownHallLevel: number;
  readonly quantity: 0;
  readonly maxStack: number;
};

export type RpgInventorySlot =
  | RpgInventoryFilledSlot
  | RpgInventoryEmptySlot
  | RpgInventoryLockedSlot;

function splitInventoryAndSeeds(
  a: Readonly<Record<string, number | undefined>> | undefined,
  b: Readonly<Record<string, number | undefined>> | undefined,
): { readonly inventory: ItemBag; readonly seedPouch: SeedPouch } {
  const inv: MutableItemBag = {};
  const seeds: MutableSeedPouch = {};
  for (const src of [a, b]) {
    if (!src) continue;
    for (const [k, v] of Object.entries(src)) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
      if (isValidSeedItemId(k)) {
        seeds[k] = (seeds[k] ?? 0) + Math.floor(v);
      } else if (isValidStorableItemId(k)) {
        inv[k] = (inv[k] ?? 0) + Math.floor(v);
      }
    }
  }
  return { inventory: inv, seedPouch: seeds };
}

/**
 * Builds deterministic auto-stacked RPG Inventory slots (`Seeds` → `Ingredients` → `Meals`).
 * Pass `slotCapOverride` when Granary & Barn bonus slots expand capacity beyond base TH slots.
 */
export function buildRpgInventorySlots(
  inventory: ItemBag | undefined,
  seedPouch: SeedPouch | undefined,
  thLevel: number,
  slotCapOverride?: number,
): readonly RpgInventorySlot[];
export function buildRpgInventorySlots(
  seedPouch: SeedPouch | undefined,
  inventory: ItemBag | undefined,
  thLevel?: number,
  slotCapOverride?: number,
): readonly RpgInventorySlot[];
export function buildRpgInventorySlots(
  first: ItemBag | SeedPouch | undefined,
  second: SeedPouch | ItemBag | undefined,
  thLevel?: number,
  slotCapOverride?: number,
): readonly RpgInventorySlot[] {
  const { inventory, seedPouch } = splitInventoryAndSeeds(
    first as Readonly<Record<string, number | undefined>> | undefined,
    second as Readonly<Record<string, number | undefined>> | undefined,
  );

  const filled: RpgInventoryFilledSlot[] = [];
  let slotIndex = 0;

  // 1. Seeds
  for (const seedId of ALL_SEED_IDS) {
    let rem = getSeedCount(seedPouch, seedId);
    const maxStack = rpgInventoryStackSizeFor({ kind: 'seed', seedId });
    while (rem > 0) {
      const qty = Math.min(maxStack, rem);
      filled.push({
        slotIndex: slotIndex++,
        kind: 'seed',
        seedId,
        quantity: qty,
        maxStack,
      });
      rem -= qty;
    }
  }

  // 2. Cooking & Mill Ingredients (Flour, Animal Feed, Specialty Crops, Fish, Animal/Dairy)
  for (const itemId of ALL_RPG_INVENTORY_INGREDIENT_IDS) {
    let rem = getItemCount(inventory, itemId);
    const maxStack = rpgInventoryStackSizeFor({ kind: 'ingredient', itemId });
    while (rem > 0) {
      const qty = Math.min(maxStack, rem);
      filled.push({
        slotIndex: slotIndex++,
        kind: 'ingredient',
        itemId,
        quantity: qty,
        maxStack,
      });
      rem -= qty;
    }
  }

  // 3. Cooked Meals & Aged Cheese
  for (const itemId of ALL_EDIBLE_ITEM_IDS) {
    let rem = getItemCount(inventory, itemId);
    const maxStack = rpgInventoryStackSizeFor({ kind: 'food', itemId });
    while (rem > 0) {
      const qty = Math.min(maxStack, rem);
      filled.push({
        slotIndex: slotIndex++,
        kind: 'food',
        itemId,
        quantity: qty,
        maxStack,
      });
      rem -= qty;
    }
  }

  if (thLevel === undefined && slotCapOverride === undefined) {
    return filled;
  }

  const baseThCap = rpgInventorySlotCapForTownHall(thLevel ?? 1);
  const cap = Math.max(
    baseThCap,
    typeof slotCapOverride === 'number' && Number.isFinite(slotCapOverride)
      ? Math.floor(slotCapOverride)
      : baseThCap,
  );
  // Display unlocked slots + upcoming TH locked slots (at least MAX_TH_RPG_INVENTORY_SLOTS total)
  const lockedUpcoming = Math.max(0, MAX_TH_RPG_INVENTORY_SLOTS - baseThCap);
  const totalGridSlots = Math.max(cap + lockedUpcoming, filled.length);
  const slots: RpgInventorySlot[] = [...filled];

  for (let i = filled.length; i < totalGridSlots; i += 1) {
    if (i < cap) {
      slots.push({
        slotIndex: i,
        kind: 'empty',
        quantity: 0,
        maxStack: RPG_INVENTORY_STANDARD_STACK_SIZE,
      });
    } else {
      const lockedIndexInBase = baseThCap + (i - cap);
      slots.push({
        slotIndex: i,
        kind: 'locked',
        unlockTownHallLevel: unlockTownHallLevelForRpgSlotIndex(lockedIndexInBase),
        quantity: 0,
        maxStack: RPG_INVENTORY_STANDARD_STACK_SIZE,
      });
    }
  }

  return slots;
}

export function countUsedRpgInventorySlots(
  seedPouch: SeedPouch | undefined,
  inventory: ItemBag | undefined,
): number {
  let used = 0;
  for (const seedId of ALL_SEED_IDS) {
    const qty = getSeedCount(seedPouch, seedId);
    if (qty > 0) {
      used += Math.ceil(qty / rpgInventoryStackSizeFor({ kind: 'seed', seedId }));
    }
  }
  for (const itemId of ALL_RPG_INVENTORY_STORABLE_IDS) {
    const qty = getItemCount(inventory, itemId);
    if (qty > 0) {
      used += Math.ceil(qty / rpgInventoryStackSizeFor({ kind: 'item', itemId }));
    }
  }
  return used;
}

/**
 * Returns the exact maximum units of `target` that can be added to the RPG Inventory Bag
 * without exceeding `effectiveSlotCap` (pass either `thLevel` or explicit `slotCap`).
 * If `partialStackOnly` is true (used by Barn Hauler), only fills remaining space in an
 * existing partial stack and never consumes an empty slot.
 */
export function maxAddableToRpgInventory(
  seedPouch: SeedPouch | undefined,
  inventory: ItemBag | undefined,
  thLevelOrSlotCap: number,
  target:
    | { readonly kind: 'seed'; readonly seedId: SeedItemId }
    | { readonly kind: 'food' | 'ingredient' | 'item'; readonly itemId: StorableItemId },
  opts?: { readonly explicitSlotCap?: number; readonly partialStackOnly?: boolean },
): number {
  if (target.kind === 'seed') {
    if (!isValidSeedItemId(target.seedId)) return 0;
  } else {
    if (!isValidStorableItemId(target.itemId)) return 0;
    if (!isRpgInventoryItem(target.itemId)) return Number.MAX_SAFE_INTEGER;
  }

  const stackSize = rpgInventoryStackSizeFor(target);
  const curQty =
    target.kind === 'seed'
      ? getSeedCount(seedPouch, target.seedId)
      : getItemCount(inventory, target.itemId);
  const rem = curQty % stackSize;
  const partialRemainderRoom = rem > 0 ? stackSize - rem : 0;
  if (opts?.partialStackOnly && partialRemainderRoom === 0) {
    return 0;
  }

  const cap =
    opts?.explicitSlotCap !== undefined
      ? Math.max(1, Math.floor(opts.explicitSlotCap))
      : rpgInventorySlotCapForTownHall(thLevelOrSlotCap);
  const used = countUsedRpgInventorySlots(seedPouch, inventory);
  if (used > cap) {
    return 0;
  }
  if (opts?.partialStackOnly) {
    return partialRemainderRoom;
  }
  const freeEmptySlots = cap - used;
  return partialRemainderRoom + freeEmptySlots * stackSize;
}

/**
 * Checks whether an entire multi-item `delta` (e.g. workshop recipe refund) fits cleanly
 * into `coreMaterialCaps` + `rpgSlotCap` without overflowing either bucket.
 */
export function canAddItemBagWithinCaps(
  inventory: ItemBag | undefined,
  seedPouch: SeedPouch | undefined,
  coreMaterialCaps: CoreMaterialCaps,
  rpgSlotCap: number,
  delta: ItemBag | undefined,
): boolean {
  if (!delta) return true;
  let simInv: ItemBag = inventory ?? {};
  for (const [k, v] of Object.entries(delta)) {
    if (!isValidStorableItemId(k) || !v || v <= 0) continue;
    const qty = Math.floor(v);
    if (isCoreMaterialId(k)) {
      const cur = getItemCount(simInv, k);
      if (cur + qty > Math.max(0, Math.floor(coreMaterialCaps[k] ?? 0))) {
        return false;
      }
      simInv = addItemToBagUnclamped(simInv, k, qty);
    } else {
      const room = maxAddableToRpgInventory(
        seedPouch,
        simInv,
        1,
        { kind: 'item', itemId: k },
        { explicitSlotCap: rpgSlotCap },
      );
      if (room < qty) return false;
      simInv = addItemToBagUnclamped(simInv, k, qty);
    }
  }
  return true;
}

export interface CoreMaterialCapacitySummary {
  readonly id: CoreMaterialId;
  readonly stored: number;
  readonly cap: number;
  readonly freeUnits: number;
  readonly fillRatio: number;
  readonly isFull: boolean;
}

export function describeCoreMaterialCapacity(
  inventory: ItemBag | undefined,
  caps: CoreMaterialCaps,
  id: CoreMaterialId,
): CoreMaterialCapacitySummary {
  const stored = getItemCount(inventory, id);
  const cap = Math.max(0, Math.floor(caps[id] ?? 0));
  const freeUnits = Math.max(0, cap - stored);
  const isFull = cap > 0 && freeUnits <= 0;
  const fillRatio = cap > 0 ? Math.min(1, stored / cap) : 0;
  return {
    id,
    stored,
    cap,
    freeUnits,
    fillRatio: isFull ? 1 : fillRatio,
    isFull,
  };
}
