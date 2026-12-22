/**
 * Trade Frontier v1.0 — Active Homestead & World Interactions (Pure TH1–TH10 Progression):
 * - Daily 3-Page Seed Wagon NPC (arrives every day Dawn -> Dusk at SE/SW South Gate:
 *   3 spacious TH-unlocked Seed Bundle offers per page across `MAX_MERCHANT_BATCHES_PER_DAY = 3` daily pages
 *   (9 bundles/day) traded for varied built-town resources; skipping a page permanently discards that page
 *   for today, and once all 3 pages are skipped or sold out the Seed Wagon departs until tomorrow's Dawn!)
 * - Instant 1-Tap Nature Finds (TH-scaled Wood / Stone + rare 1–2 Seed drops + Seed Drought Rescue when seeds + planted beds < 3)
 * - Manual Pond Fishing (`fishPond`: unlocks at TH3, regenerating fish school)
 * - Town Pantry Stocking (`stockPantryWithItem`)
 */

import {
  BUILDING_DEFINITIONS,
  CELL_WORLD_SIZE,
  CHARTER_GRAND_UNLOCK_TH_LEVEL,
  CHARTER_ROTATION_SECONDS,
  CHARTER_UNLOCK_TH_LEVEL,
  DAY_DURATION_SECONDS,
  GROUND_OBSTACLE_SPECS,
  MAX_ACTIVE_NATURE_FINDS,
  MAX_MERCHANT_BATCHES_PER_DAY,
  MAX_TOWN_FOOD_RATIONS,
  MAX_TOWN_HALL_LEVEL,
  MAX_WELL_FED_TOWN_FOOD_RATIONS,
  MERCHANT_DAILY_VISIT_CHANCE,
  MERCHANT_MAX_OFFERS,
  NATURE_FIND_KINDS,
  NATURE_FIND_SPECS,
  POND_FISH_CAST_COOLDOWN_SECONDS,
  POND_MAX_FISH,
  SOUTH_BORDER_GATE_AXIS_WORLD,
  STARTING_INVENTORY,
  SUBDIVISIONS_PER_PLOT,
  TOWN_HALL_UPGRADE_COSTS,
  describeTownAppetite,
  effectiveMealAppetiteGain,
  maxAllowedBuildingsForType,
  natureFindYieldForTownHall,
} from './constants';
import {
  buildingFootprintHeight,
  buildingFootprintWidth,
} from './coords';
import {
  ALL_SEED_IDS,
  ALL_STORABLE_ITEM_IDS,
  ITEM_DEFINITIONS,
  SEED_DEFINITIONS,
  addCoreMaterialClamped,
  addItemToBagUnclamped,
  addSeedToPouch,
  getItemCount,
  getSeedCount,
  isCoreMaterialId,
  isItemUnlockedForTownHall,
  isSeedUnlockedForTownHall,
  isValidSeedItemId,
  isValidStorableItemId,
  maxAddableToRpgInventory,
  rpgInventoryStackSizeFor,
  subtractItemBag,
  type ItemBag,
  type SeedItemId,
  type SeedPouch,
  type StorableItemId,
} from './items';
import { LIVESTOCK_SPECS } from './livestock';
import { deterministicHash32, deterministicUnit32 } from './mapGenerator';
import {
  isTwoByOnePathType,
  pathFootprintHeight,
  pathFootprintWidth,
} from './pathfinding';
import { ALL_WORKSHOP_RECIPE_IDS, WORKSHOP_RECIPES } from './recipes';
import {
  calculateCoreMaterialCaps,
  calculateRpgInventorySlotCap,
  getTownHallLevel,
} from './simulation';
import { normalizeCycleSeconds } from './worldClock';
import type {
  ActionFailureCode,
  BuildingType,
  CharterBoardState,
  CharterOrder,
  EngineActionResult,
  GridTile,
  MicroBounds,
  NatureFind,
  NatureFindKind,
  SouthGateSide,
  TownState,
  TravelingMerchantOffer,
  TravelingMerchantState,
} from './types';

function clampTownHall(th: number): number {
  return Math.max(1, Math.min(MAX_TOWN_HALL_LEVEL, Math.floor(th)));
}

function fail(code: ActionFailureCode, message: string): EngineActionResult {
  return { ok: false, code, message };
}

function succeed(newState: TownState, message: string): EngineActionResult {
  return {
    ok: true,
    newState,
    message,
  };
}

// ===========================================================================
// DAILY 3-TRADE TRAVELING CART NPC (SOUTH GATES, DAWN -> DUSK, MAX 3 BATCHES)
// ===========================================================================

const AVAILABLE_ITEMS_BY_TH_CACHE = new Map<number, Set<StorableItemId>>();

function computeAvailableItemsAtTownHall(thLevel: number): Set<StorableItemId> {
  const th = clampTownHall(thLevel);
  const cached = AVAILABLE_ITEMS_BY_TH_CACHE.get(th);
  if (cached) return cached;
  const available = new Set<StorableItemId>();

  if (
    maxAllowedBuildingsForType('LOGGING_CAMP', th) > 0 &&
    th >= BUILDING_DEFINITIONS.LOGGING_CAMP.unlockTownHallLevel
  ) {
    available.add('WOOD');
  }
  if (
    maxAllowedBuildingsForType('STONE_QUARRY', th) > 0 &&
    th >= BUILDING_DEFINITIONS.STONE_QUARRY.unlockTownHallLevel
  ) {
    available.add('STONE');
  }
  if (th >= ITEM_DEFINITIONS.FISH.unlockTownHallLevel) {
    available.add('FISH');
  }
  if (
    maxAllowedBuildingsForType('FARM_PLOT', th) > 0 &&
    th >= BUILDING_DEFINITIONS.FARM_PLOT.unlockTownHallLevel
  ) {
    for (const sid of ALL_SEED_IDS) {
      const s = SEED_DEFINITIONS[sid];
      if (th >= s.unlockTownHallLevel && th >= ITEM_DEFINITIONS[s.cropId].unlockTownHallLevel) {
        available.add(s.cropId);
      }
    }
  }

  const livestockPens: readonly [BuildingType, keyof typeof LIVESTOCK_SPECS][] = [
    ['CHICKEN_COOP', 'CHICKEN'],
    ['SHEEP_PASTURE', 'SHEEP'],
    ['COW_PASTURE', 'COW'],
    ['PIG_PEN', 'PIG'],
  ];
  for (const [btype, species] of livestockPens) {
    const def = BUILDING_DEFINITIONS[btype];
    const spec = LIVESTOCK_SPECS[species];
    if (
      maxAllowedBuildingsForType(btype, th) > 0 &&
      th >= def.unlockTownHallLevel &&
      th >= spec.unlockTownHallLevel
    ) {
      if (th >= ITEM_DEFINITIONS[spec.primaryYieldItem].unlockTownHallLevel) {
        available.add(spec.primaryYieldItem);
      }
      if (
        spec.secondaryYieldItem &&
        th >= ITEM_DEFINITIONS[spec.secondaryYieldItem].unlockTownHallLevel
      ) {
        available.add(spec.secondaryYieldItem);
      }
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const rid of ALL_WORKSHOP_RECIPE_IDS) {
      const recipe = WORKSHOP_RECIPES[rid];
      const wDef = BUILDING_DEFINITIONS[recipe.workshop];
      if (
        maxAllowedBuildingsForType(recipe.workshop, th) > 0 &&
        th >= wDef.unlockTownHallLevel &&
        th >= recipe.unlockBuildingLevel &&
        th >= recipe.unlockTownHallLevel &&
        th >= ITEM_DEFINITIONS[recipe.outputItem].unlockTownHallLevel
      ) {
        const inputsReady = Object.keys(recipe.inputs).every((id) =>
          available.has(id as StorableItemId),
        );
        if (inputsReady && !available.has(recipe.outputItem)) {
          available.add(recipe.outputItem);
          changed = true;
        }
      }
    }
  }

  AVAILABLE_ITEMS_BY_TH_CACHE.set(th, available);
  return available;
}

/**
 * Pure town-progress availability check: verifies `itemId` is unlocked AND producible
 * at `thLevel` (including its producing building & upstream recipe inputs).
 */
export function isItemAvailableAtTownProgress(
  itemId: StorableItemId,
  thLevel: number,
): boolean {
  if (!isValidStorableItemId(itemId)) return false;
  return computeAvailableItemsAtTownHall(thLevel).has(itemId);
}

export function unlockedMerchantItemsForTownHall(
  thLevel: number,
): readonly StorableItemId[] {
  const th = clampTownHall(thLevel);
  const available = computeAvailableItemsAtTownHall(th);
  return ALL_STORABLE_ITEM_IDS.filter((id) => available.has(id));
}

export function unlockedSeedsForTownHall(thLevel: number): readonly SeedItemId[] {
  const th = clampTownHall(thLevel);
  return ALL_SEED_IDS.filter((id) => SEED_DEFINITIONS[id].unlockTownHallLevel <= th);
}

/**
 * Returns `false` when `MAX_MERCHANT_BATCHES_PER_DAY` is unbounded (`Infinity`):
 * the daytime Seed Wagon supports unlimited seed-bundle loads from Dawn until Dusk.
 */
export function isMerchantDailyLimitReached(
  merchant: TravelingMerchantState | null | undefined,
): boolean {
  if (!merchant || !Number.isFinite(MAX_MERCHANT_BATCHES_PER_DAY)) return false;
  return (
    merchant.batchSerial >= MAX_MERCHANT_BATCHES_PER_DAY - 1 &&
    merchant.offers.length > 0 &&
    merchant.offers.every((o) => o.claimed)
  );
}

export interface MerchantTownContext {
  /** Operational built building types & their highest completed level in the player's town. */
  readonly builtBuildingMaxLevels?: Readonly<Partial<Record<BuildingType, number>>>;
  /** Current player inventory (used only to permit giving non-starter owned surplus). */
  readonly ownedItems?: ItemBag;
  /** Number of active natural ponds on the town map (for Fish producibility). */
  readonly pondCount?: number;
}

export function extractMerchantTownContext(
  state: Pick<TownState, 'tiles' | 'inventory' | 'ponds'>,
): MerchantTownContext {
  const builtBuildingMaxLevels: Partial<Record<BuildingType, number>> = {};
  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b || b.isUnderConstruction) continue;
    const prev = builtBuildingMaxLevels[b.type] ?? 0;
    if (b.level > prev) builtBuildingMaxLevels[b.type] = b.level;
  }
  const pondCount = state.ponds.filter((p) => p.clearingJob === null).length;
  return {
    builtBuildingMaxLevels,
    ownedItems: state.inventory,
    pondCount,
  };
}

/**
 * Computes items the player can realistically hand over (`giveItem`) based on their built
 * operational buildings (plus always-gatherable Wood/Stone and any surplus owned above starter stock).
 */
function computeMerchantGiveItemsForTown(
  thLevel: number,
  unlocked: readonly StorableItemId[],
  townContext?: MerchantTownContext,
): readonly StorableItemId[] {
  if (!townContext || !townContext.builtBuildingMaxLevels) {
    return unlocked;
  }

  const th = clampTownHall(thLevel);
  const unlockedSet = new Set<StorableItemId>(unlocked);
  const built = townContext.builtBuildingMaxLevels;
  const producible = new Set<StorableItemId>();

  // Wood and Stone are always gatherable from wild trees, rocks, nature finds & starter supplies.
  if (unlockedSet.has('WOOD')) producible.add('WOOD');
  if (unlockedSet.has('STONE')) producible.add('STONE');

  if ((townContext.pondCount ?? 0) > 0 && unlockedSet.has('FISH')) {
    producible.add('FISH');
  }

  if ((built.FARM_PLOT ?? 0) >= 1) {
    for (const sid of ALL_SEED_IDS) {
      const s = SEED_DEFINITIONS[sid];
      if (th >= s.unlockTownHallLevel && unlockedSet.has(s.cropId)) {
        producible.add(s.cropId);
      }
    }
  }

  const livestockPens: readonly [BuildingType, keyof typeof LIVESTOCK_SPECS][] = [
    ['CHICKEN_COOP', 'CHICKEN'],
    ['SHEEP_PASTURE', 'SHEEP'],
    ['COW_PASTURE', 'COW'],
    ['PIG_PEN', 'PIG'],
  ];
  for (const [btype, species] of livestockPens) {
    if ((built[btype] ?? 0) >= 1) {
      const spec = LIVESTOCK_SPECS[species];
      if (unlockedSet.has(spec.primaryYieldItem)) {
        producible.add(spec.primaryYieldItem);
      }
      if (spec.secondaryYieldItem && unlockedSet.has(spec.secondaryYieldItem)) {
        producible.add(spec.secondaryYieldItem);
      }
    }
  }

  // Also allow unlocked items the player actually holds above fresh starter supplies
  // (so gifted/bartered stock can be traded without forcing Bread/Flour on an unbuilt TH1 town).
  if (townContext.ownedItems) {
    for (const id of unlocked) {
      const owned = getItemCount(townContext.ownedItems, id);
      const starterFloor = STARTING_INVENTORY[id] ?? 0;
      if (owned > starterFloor) {
        producible.add(id);
      }
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const rid of ALL_WORKSHOP_RECIPE_IDS) {
      const recipe = WORKSHOP_RECIPES[rid];
      const builtLv = built[recipe.workshop] ?? 0;
      if (
        builtLv >= recipe.unlockBuildingLevel &&
        th >= recipe.unlockTownHallLevel &&
        unlockedSet.has(recipe.outputItem)
      ) {
        const inputsReady = Object.keys(recipe.inputs).every((id) =>
          producible.has(id as StorableItemId),
        );
        if (inputsReady && !producible.has(recipe.outputItem)) {
          producible.add(recipe.outputItem);
          changed = true;
        }
      }
    }
  }

  const filtered = unlocked.filter((id) => producible.has(id));
  return filtered.length > 0 ? filtered : unlocked;
}

const EVERGREEN_STAGE_STAPLES: ReadonlySet<StorableItemId> = new Set([
  'WOOD',
  'STONE',
  'MILLED_LUMBER',
  'CUT_STONE',
  'WOVEN_CLOTH',
]);

function stageFloorForTownHall(thLevel: number): number {
  const th = clampTownHall(thLevel);
  if (th <= 3) return 1;
  if (th === 4) return 2;
  if (th <= 6) return 3;
  return 4;
}

function isStageRelevantItem(itemId: StorableItemId, thLevel: number): boolean {
  const th = clampTownHall(thLevel);
  if (th <= 3) return true;
  const def = ITEM_DEFINITIONS[itemId];
  if (def.unlockTownHallLevel >= stageFloorForTownHall(th)) return true;
  if (EVERGREEN_STAGE_STAPLES.has(itemId)) {
    // At TH6+, favor refined construction staples over trivial raw Wood/Stone spam
    if (th >= 6 && (itemId === 'WOOD' || itemId === 'STONE')) return false;
    return true;
  }
  return false;
}

function maxMerchantGiveQtyForItem(
  itemId: StorableItemId,
  thLevel: number,
): number {
  if (thLevel <= 1) {
    switch (itemId) {
      case 'WHEAT':
        return 10;
      case 'WOOD':
        return 14;
      case 'STONE':
        return 10;
      case 'FLOUR':
        return 4;
      case 'BREAD':
        return 1;
      default:
        return 8;
    }
  }
  if (thLevel <= 3) {
    switch (itemId) {
      case 'WOOD':
      case 'STONE':
        return 22;
      case 'MILLED_LUMBER':
        return 10;
      case 'BREAD':
      case 'CORNBREAD':
      case 'CARROT_CAKE':
        return 4;
      case 'CHICKEN_MEAT':
      case 'FISH':
        return 6;
      default:
        return 12;
    }
  }

  switch (itemId) {
    case 'GRAND_FEAST':
    case 'BEEF_STEW':
    case 'HEARTY_POT_PIE':
    case 'PUMPKIN_PIE':
      return 2;
    case 'BREAD':
    case 'CORNBREAD':
    case 'CARROT_CAKE':
    case 'SMOKED_FISH':
    case 'ROAST_CHICKEN':
    case 'SMOKED_HAM':
    case 'CHEESE':
      return 5;
    case 'FISH':
    case 'CHICKEN_MEAT':
    case 'BEEF':
    case 'PORK':
      return 8;
    case 'CABBAGE':
    case 'PUMPKIN':
    case 'WOVEN_CLOTH':
    case 'BUTTER':
      return 12;
    case 'WOOD':
    case 'STONE':
      return 32;
    case 'MILLED_LUMBER':
    case 'CUT_STONE':
      return 18;
    default:
      return 14;
  }
}

/**
 * Generous Seed Bundle quantities per Seed Wagon slot (`3..12` seeds depending on `thLevel` & crop tier)
 * so staple Wheat and specialty crops stay plentiful and rewarding to trade for.
 */
function seedBundleQtyForSlot(
  thLevel: number,
  seedId: SeedItemId,
  seed: number,
  day: number,
  batch: number,
  slot: number,
): number {
  const th = clampTownHall(thLevel);
  const h = deterministicHash32(seed, day * 53 + batch * 19 + slot * 11, 0x53454544);
  switch (seedId) {
    case 'SEED_WHEAT': {
      if (th <= 1) return 5 + ((slot + (h % 4)) % 4); // 5, 6, 7, 8 across the 4 TH1 slots
      if (th === 2) return 6 + ((slot + h) % 3); // 6..8
      if (th <= 5) return 7 + ((slot + h) % 4); // 7..10
      return 9 + ((slot + h) % 4); // 9..12
    }
    case 'SEED_CORN':
    case 'SEED_CARROT': {
      if (th <= 3) return 4 + ((slot + h) % 2); // 4..5
      if (th <= 5) return 5 + ((slot + h) % 3); // 5..7
      return 6 + ((slot + h) % 3); // 6..8
    }
    case 'SEED_POTATO': {
      if (th <= 5) return 4 + ((slot + h) % 2); // 4..5
      return 5 + ((slot + h) % 3); // 5..7
    }
    case 'SEED_CABBAGE': {
      if (th <= 6) return 3 + ((slot + h) % 2); // 3..4
      return 4 + ((slot + h) % 3); // 4..6
    }
    case 'SEED_PUMPKIN':
      return 3 + ((slot + h) % 2); // 3..4
  }
}

function pickWeightedMerchantItem(
  pool: readonly StorableItemId[],
  seed: number,
  indexKey: number,
  salt: number,
  thLevel: number,
): StorableItemId {
  if (pool.length <= 1) return pool[0]!;
  const th = clampTownHall(thLevel);
  let totalWeight = 0;
  const weights: number[] = [];
  for (const id of pool) {
    const unlockTh = ITEM_DEFINITIONS[id].unlockTownHallLevel;
    let w: number;
    if (th <= 2) {
      w = unlockTh === th ? 18 : 12;
    } else {
      const dist = Math.max(0, th - unlockTh);
      const stageBoost = dist <= 1 ? 36 : dist === 2 ? 24 : dist === 3 ? 12 : 4;
      const stapleBoost =
        EVERGREEN_STAGE_STAPLES.has(id) && (th < 6 || (id !== 'WOOD' && id !== 'STONE'))
          ? 10
          : 0;
      w = Math.max(3, stageBoost + stapleBoost);
    }
    weights.push(w);
    totalWeight += w;
  }
  const target = deterministicHash32(seed, indexKey, salt) % totalWeight;
  let acc = 0;
  for (let i = 0; i < pool.length; i += 1) {
    acc += weights[i]!;
    if (target < acc) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}

/**
 * Selects all `3` (`MERCHANT_MAX_OFFERS`) Seed Bundle slots for a Seed Wagon page (`0..2`):
 * - Slot 0 is ALWAYS `SEED_WHEAT` so staple grain is guaranteed on every page (`TH1..TH10`).
 * - At `TH1..TH3` (`1..3` unlocked seeds), EVERY unlocked seed appears on EVERY single page (`maxLoadGap = 0`).
 * - At `TH4..TH5` (`4..5` unlocked seeds), Slots `1..2` pick 2 distinct specialty seeds via a sliding
 *   deterministic Fisher-Yates window so EVERY unlocked seed appears within ANY 2 consecutive pages (`maxLoadGap <= 1`).
 * - At `TH6..TH10` (`6` unlocked seeds), Slots `1..2` step by 2 across the 5 specialty seeds so ALL 6
 *   unlocked seeds appear EVERY SINGLE DAY across that day's 3 pages (`maxLoadGap <= 2`, `maxDayGap <= 3`)!
 */
function pickSeedSlotsForWagon(
  unlockedSeeds: readonly SeedItemId[],
  seed: number,
  day: number,
  batch: number,
): readonly SeedItemId[] {
  const n = unlockedSeeds.length;
  if (n <= 1) {
    const s0 = unlockedSeeds[0] ?? 'SEED_WHEAT';
    return [s0, s0, s0];
  }
  if (n === 2) {
    const third =
      (Math.max(0, day - 1) + Math.max(0, Math.floor(batch))) % 2 === 0
        ? unlockedSeeds[0]!
        : unlockedSeeds[1]!;
    return [unlockedSeeds[0]!, unlockedSeeds[1]!, third];
  }
  if (n === 3) {
    return [unlockedSeeds[0]!, unlockedSeeds[1]!, unlockedSeeds[2]!];
  }

  const specialty = unlockedSeeds.filter((id) => id !== 'SEED_WHEAT');
  const m = specialty.length; // 3 at TH4, 4 at TH5, 5 at TH6..10
  const perm = [...specialty];
  for (let i = perm.length - 1; i > 0; i -= 1) {
    const j =
      deterministicHash32(seed, i * 17 + m * 31, 0x5345504d) % (i + 1);
    const tmp = perm[i]!;
    perm[i] = perm[j]!;
    perm[j] = tmp;
  }

  const dayIdx = Math.max(0, day - 1);
  const b = Math.max(0, Math.floor(batch));
  const globalPage = dayIdx * MAX_MERCHANT_BATCHES_PER_DAY + b;
  const start =
    m === 3
      ? (dayIdx * 2 + b * 2) % 3
      : (globalPage * 2) % m;

  return [
    'SEED_WHEAT',
    perm[start % m]!,
    perm[(start + 1) % m]!,
  ];
}

const SEED_RATIO_MIN_CLAMP = 1.05;
const SEED_RATIO_MAX_CLAMP = 1.65;
const SEED_TARGET_PARITY_MIN = 1.22;
const SEED_TARGET_PARITY_MAX = 1.42;

const CONSTRUCTION_MATERIAL_STAPLES: ReadonlySet<StorableItemId> = new Set([
  'WOOD',
  'STONE',
  'MILLED_LUMBER',
  'CUT_STONE',
]);

function resolveSeedBundleForGiveItem(params: {
  readonly giveItem: StorableItemId;
  readonly seedId: SeedItemId;
  readonly desiredSeedQty: number;
  readonly thLevel: number;
  readonly targetParity: number;
}): {
  readonly giveQty: number;
  readonly receiveQty: number;
} | null {
  const giveTp = Math.max(1, ITEM_DEFINITIONS[params.giveItem].tradePoints);
  const seedTp = Math.max(1, SEED_DEFINITIONS[params.seedId].seedTradePoints);
  const giveCap = maxMerchantGiveQtyForItem(params.giveItem, params.thLevel);

  for (let q = params.desiredSeedQty; q >= 2; q -= 1) {
    const targetPts = q * seedTp;
    const minGive = Math.max(
      1,
      Math.ceil(targetPts / (SEED_RATIO_MAX_CLAMP * giveTp)),
    );
    const maxGive = Math.min(
      giveCap,
      Math.floor(targetPts / (SEED_RATIO_MIN_CLAMP * giveTp)),
    );
    if (minGive <= maxGive) {
      const ideal = Math.round(targetPts / (params.targetParity * giveTp));
      const giveQty = Math.max(minGive, Math.min(maxGive, ideal));
      return { giveQty, receiveQty: q };
    }
    // Only step bundle size down when giveCap * giveTp isn't large enough for q seeds;
    // if 1 unit of giveItem is already worth more than q seeds, stepping q down won't help.
    if (giveCap * giveTp * SEED_RATIO_MAX_CLAMP >= targetPts) {
      break;
    }
  }
  return null;
}

export function generateTravelingMerchantVisit(
  worldSeed: number,
  visitDayNumber: number,
  townHallLevel: number,
  batchSerial = 0,
  existingGateSide?: SouthGateSide,
  townContext?: MerchantTownContext,
): TravelingMerchantState {
  const seed = worldSeed >>> 0;
  const day = Math.max(1, Math.floor(visitDayNumber));
  const th = clampTownHall(townHallLevel);
  const batch = Math.max(0, Math.floor(batchSerial));
  const unlocked = unlockedMerchantItemsForTownHall(th);
  const unlockedSeeds = unlockedSeedsForTownHall(th);
  const rawBuiltGivePool = computeMerchantGiveItemsForTown(th, unlocked, townContext);
  // Protect early towns (`TH1–TH3`) from ever having to spend scarce Wheat to buy seeds.
  const nonWheatEarlyPool =
    th <= 3 ? rawBuiltGivePool.filter((id) => id !== 'WHEAT') : rawBuiltGivePool;
  const builtGivePool =
    nonWheatEarlyPool.length > 0 ? nonWheatEarlyPool : rawBuiltGivePool;

  const gateSide: SouthGateSide =
    existingGateSide ??
    (deterministicUnit32(seed, day, 0x47415445) < 0.5 ? 'SE' : 'SW');

  const slotSeeds = pickSeedSlotsForWagon(unlockedSeeds, seed, day, batch);
  const stageBuiltGivePool = builtGivePool.filter((id) => isStageRelevantItem(id, th));
  const midLateBuiltGivePool = builtGivePool.filter(
    (id) => ITEM_DEFINITIONS[id].unlockTownHallLevel >= 4,
  );
  const materialStaplePool = builtGivePool.filter((id) =>
    CONSTRUCTION_MATERIAL_STAPLES.has(id),
  );

  const giveUsageCount = new Map<StorableItemId, number>();
  const offers: TravelingMerchantOffer[] = [];

  for (let slot = 0; slot < MERCHANT_MAX_OFFERS; slot += 1) {
    const seedId = slotSeeds[slot]!;
    const seedDef = SEED_DEFINITIONS[seedId];
    const desiredSeedQty = seedBundleQtyForSlot(th, seedId, seed, day, batch, slot);
    const targetParity =
      SEED_TARGET_PARITY_MIN +
      deterministicUnit32(seed, day * 29 + batch * 13 + slot * 7, 0x46415652) *
        (SEED_TARGET_PARITY_MAX - SEED_TARGET_PARITY_MIN);

    const resolveFor = (itemId: StorableItemId) =>
      resolveSeedBundleForGiveItem({
        giveItem: itemId,
        seedId,
        desiredSeedQty,
        thLevel: th,
        targetParity,
      });

    const isNonSelf = (id: StorableItemId) =>
      id !== seedDef.cropId && (seedId !== 'SEED_WHEAT' || id !== 'WHEAT');

    // Slot 0 (`SEED_WHEAT`) favors accessible construction staples (`Wood`/`Stone`/`Lumber`/`Cut Stone`);
    // Slots 1..3 draw across the town's stage-relevant unlocked resources (`Wood`, `Stone`, `Lumber`,
    // `Cut Stone`, `Wool`, `Cloth`, `Fish`, `Flour`, `Eggs`, `Milk`, `Cheese`, `Meals`, non-self crops).
    let primaryPool: readonly StorableItemId[];
    if (slot === 0 && materialStaplePool.length > 0) {
      const stageMaterials = materialStaplePool.filter((id) =>
        isStageRelevantItem(id, th),
      );
      primaryPool =
        stageMaterials.length > 0 ? stageMaterials : materialStaplePool;
    } else if (th >= 7 && slot >= 1 && midLateBuiltGivePool.length > 0) {
      primaryPool = midLateBuiltGivePool;
    } else if (stageBuiltGivePool.length >= 2) {
      primaryPool = stageBuiltGivePool;
    } else {
      primaryPool = builtGivePool;
    }

    const filterLeastUsed = (candidates: readonly StorableItemId[]): readonly StorableItemId[] => {
      if (candidates.length <= 1) return candidates;
      let minUse = Number.POSITIVE_INFINITY;
      for (const id of candidates) {
        const u = giveUsageCount.get(id) ?? 0;
        if (u < minUse) minUse = u;
      }
      return candidates.filter((id) => (giveUsageCount.get(id) ?? 0) === minUse);
    };

    const exactPrimaryUnused = primaryPool.filter(
      (id) => isNonSelf(id) && (giveUsageCount.get(id) ?? 0) === 0 && resolveFor(id) !== null,
    );
    const exactBuiltUnused = builtGivePool.filter(
      (id) => isNonSelf(id) && (giveUsageCount.get(id) ?? 0) === 0 && resolveFor(id) !== null,
    );
    const exactPrimaryLeastUsed = filterLeastUsed(
      primaryPool.filter((id) => isNonSelf(id) && resolveFor(id) !== null),
    );
    const exactBuiltLeastUsed = filterLeastUsed(
      builtGivePool.filter((id) => isNonSelf(id) && resolveFor(id) !== null),
    );
    const exactAnyLeastUsed = filterLeastUsed(
      builtGivePool.filter((id) => resolveFor(id) !== null),
    );

    const candidatePool =
      exactPrimaryUnused.length > 0
        ? exactPrimaryUnused
        : exactBuiltUnused.length > 0
          ? exactBuiltUnused
          : exactPrimaryLeastUsed.length > 0
            ? exactPrimaryLeastUsed
            : exactBuiltLeastUsed.length > 0
              ? exactBuiltLeastUsed
              : exactAnyLeastUsed.length > 0
                ? exactAnyLeastUsed
                : filterLeastUsed(builtGivePool);

    const salt =
      (0x53474956 ^
        Math.imul(slot + 1, 7919) ^
        Math.imul(batch + 1, 1301)) >>>
      0;
    const giveItem = pickWeightedMerchantItem(
      candidatePool,
      seed,
      day * 41 + batch * 17 + slot * 23,
      salt,
      th,
    );

    const resolved = resolveFor(giveItem);
    const giveTp = Math.max(1, ITEM_DEFINITIONS[giveItem].tradePoints);
    const giveCap = maxMerchantGiveQtyForItem(giveItem, th);
    const receiveQty = resolved?.receiveQty ?? desiredSeedQty;
    const targetSeedPts = receiveQty * seedDef.seedTradePoints;
    const giveQty =
      resolved?.giveQty ??
      Math.max(
        1,
        Math.min(giveCap, Math.round(targetSeedPts / (targetParity * giveTp))),
      );

    giveUsageCount.set(giveItem, (giveUsageCount.get(giveItem) ?? 0) + 1);

    offers.push({
      id: `m_${day}_${batch}_${slot}`,
      giveItem,
      giveQty,
      receiveItem: seedId,
      receiveIsSeed: true,
      receiveQty,
      claimed: false,
    });
  }

  return {
    visitDayNumber: day,
    gateSide,
    batchSerial: batch,
    townHallLevel: th,
    offers,
  };
}

function hasLockedOrInvalidMerchantOffer(
  merchant: TravelingMerchantState,
  thLevel: number,
): boolean {
  const th = clampTownHall(thLevel);
  if (merchant.offers.length !== MERCHANT_MAX_OFFERS) return true;
  for (const offer of merchant.offers) {
    if (!offer.receiveIsSeed) return true;
    if (offer.claimed) continue;
    if (!isItemAvailableAtTownProgress(offer.giveItem, th)) return true;
    if (
      !isValidSeedItemId(offer.receiveItem) ||
      !isSeedUnlockedForTownHall(offer.receiveItem, th)
    ) {
      return true;
    }
  }
  return false;
}

export function stepTravelingMerchantForClock(params: {
  readonly currentMerchant: TravelingMerchantState | null | undefined;
  readonly lastRolledDay: number | undefined;
  readonly worldSeed: number;
  readonly dayNumber: number;
  readonly worldClockSeconds: number;
  readonly townHallLevel: number;
  readonly townContext?: MerchantTownContext;
}): {
  readonly travelingMerchant: TravelingMerchantState | null;
  readonly merchantLastRolledDay: number;
} {
  const day = Math.max(1, Math.floor(params.dayNumber));
  const th = clampTownHall(params.townHallLevel);
  const wc = normalizeCycleSeconds(params.worldClockSeconds);
  const isDaytime = wc < DAY_DURATION_SECONDS;
  let merchant = params.currentMerchant ?? null;
  let lastRolled = Math.max(0, Math.floor(params.lastRolledDay ?? 0));

  if (!isDaytime) {
    return {
      travelingMerchant: null,
      merchantLastRolledDay: Math.max(lastRolled, day),
    };
  }

  if (!merchant) {
    if (lastRolled < day) {
      const visitsToday =
        MERCHANT_DAILY_VISIT_CHANCE >= 1 ||
        deterministicUnit32(params.worldSeed >>> 0, day, 0x4d455243) <
          MERCHANT_DAILY_VISIT_CHANCE;
      merchant = visitsToday
        ? generateTravelingMerchantVisit(
            params.worldSeed,
            day,
            th,
            0,
            undefined,
            params.townContext,
          )
        : null;
      lastRolled = day;
    }
  } else if (merchant.visitDayNumber !== day) {
    const visitsToday =
      MERCHANT_DAILY_VISIT_CHANCE >= 1 ||
      deterministicUnit32(params.worldSeed >>> 0, day, 0x4d455243) <
        MERCHANT_DAILY_VISIT_CHANCE;
    merchant = visitsToday
      ? generateTravelingMerchantVisit(
          params.worldSeed,
          day,
          th,
          0,
          undefined,
          params.townContext,
        )
      : null;
    lastRolled = day;
  } else {
    if (lastRolled < day) {
      lastRolled = day;
    }
    const allDailyPagesSoldOut =
      merchant.batchSerial >= MAX_MERCHANT_BATCHES_PER_DAY - 1 &&
      merchant.offers.length > 0 &&
      merchant.offers.every((o) => o.claimed);
    if (allDailyPagesSoldOut) {
      merchant = null;
    } else {
      const isUntouchedDayBatch =
        merchant.batchSerial === 0 && merchant.offers.every((o) => !o.claimed);
      const thChangedWhileUntouched =
        isUntouchedDayBatch &&
        merchant.townHallLevel !== undefined &&
        merchant.townHallLevel !== th;
      const hasLockedOffer = hasLockedOrInvalidMerchantOffer(merchant, th);
      if (thChangedWhileUntouched || hasLockedOffer) {
        merchant = generateTravelingMerchantVisit(
          params.worldSeed,
          day,
          th,
          Math.min(MAX_MERCHANT_BATCHES_PER_DAY - 1, merchant.batchSerial),
          merchant.gateSide,
          params.townContext,
        );
      }
    }
  }

  return {
    travelingMerchant: merchant,
    merchantLastRolledDay: lastRolled,
  };
}

export function merchantRemainingDaylightSeconds(state: TownState): number {
  const m = state.travelingMerchant;
  if (!m || m.visitDayNumber !== state.dayNumber) return 0;
  const wc = normalizeCycleSeconds(state.worldClockSeconds);
  return Math.max(0, Math.min(DAY_DURATION_SECONDS, DAY_DURATION_SECONDS - wc));
}

export function getTravelingMerchantWorldPos(
  bounds: Pick<
    MicroBounds,
    'grassMinMicroCol' | 'grassMaxMicroCol' | 'grassMinMicroRow' | 'grassMaxMicroRow'
  >,
  gateSide: SouthGateSide,
): { readonly x: number; readonly z: number; readonly yaw: number } {
  const minX = bounds.grassMinMicroCol * CELL_WORLD_SIZE;
  const maxX = (bounds.grassMaxMicroCol + 1) * CELL_WORLD_SIZE;
  const minZ = bounds.grassMinMicroRow * CELL_WORLD_SIZE;
  const maxZ = (bounds.grassMaxMicroRow + 1) * CELL_WORLD_SIZE;

  if (gateSide === 'SE') {
    const gz = Math.max(minZ + 1.5, Math.min(maxZ - 1.5, SOUTH_BORDER_GATE_AXIS_WORLD));
    return { x: maxX + 2.35, z: gz, yaw: Math.PI * 0.5 };
  }
  const gx = Math.max(minX + 1.5, Math.min(maxX - 1.5, SOUTH_BORDER_GATE_AXIS_WORLD));
  return { x: gx, z: maxZ + 2.35, yaw: 0 };
}

export const MERCHANT_SKIP_PAGE_OFFER_ID = 'skip_page';
export const MERCHANT_REFRESH_OFFER_ID = MERCHANT_SKIP_PAGE_OFFER_ID;

export function executeMerchantTrade(
  state: TownState,
  offerId: string,
): EngineActionResult {
  const merchant = state.travelingMerchant;
  const wc = normalizeCycleSeconds(state.worldClockSeconds);
  if (
    !merchant ||
    merchant.visitDayNumber !== state.dayNumber ||
    wc >= DAY_DURATION_SECONDS
  ) {
    return fail(
      'MERCHANT_UNAVAILABLE',
      'The Seed Wagon has already departed for today.',
    );
  }

  const thLevel = getTownHallLevel(state);
  const nextRolledDay = Math.max(state.merchantLastRolledDay ?? 0, state.dayNumber);

  if (offerId === MERCHANT_SKIP_PAGE_OFFER_ID || offerId === 'refresh_batch') {
    const nextPageSerial = merchant.batchSerial + 1;
    if (nextPageSerial >= MAX_MERCHANT_BATCHES_PER_DAY) {
      return fail(
        'INVALID_QUANTITY',
        'Cannot skip the final Seed Wagon page for today.',
      );
    }
    const nextVisit = generateTravelingMerchantVisit(
      state.worldSeed,
      merchant.visitDayNumber,
      thLevel,
      nextPageSerial,
      merchant.gateSide,
      extractMerchantTownContext({
        tiles: state.tiles,
        inventory: state.inventory,
        ponds: state.ponds,
      }),
    );
    return succeed(
      {
        ...state,
        travelingMerchant: nextVisit,
        merchantLastRolledDay: nextRolledDay,
      },
      `Skipped Page ${merchant.batchSerial + 1} — showing Page ${nextPageSerial + 1} of ${MAX_MERCHANT_BATCHES_PER_DAY}.`,
    );
  }

  const offer = merchant.offers.find((o) => o.id === offerId);
  if (!offer) return fail('NOT_FOUND', 'That Seed Wagon bundle is no longer available.');
  if (offer.claimed) return fail('OFFER_ALREADY_CLAIMED', 'You already claimed that seed bundle.');

  const giveDef = ITEM_DEFINITIONS[offer.giveItem];
  if (getItemCount(state.inventory, offer.giveItem) < offer.giveQty) {
    return fail(
      'INSUFFICIENT_RESOURCES',
      `Need ${offer.giveQty} ${giveDef.displayName} for this trade.`,
    );
  }

  const afterDeduct = subtractItemBag(state.inventory, {
    [offer.giveItem]: offer.giveQty,
  });

  let nextInventory = afterDeduct;
  let nextSeedPouch = state.seedPouch;
  let recvLabel: string;

  const slotCap = calculateRpgInventorySlotCap(state);

  if (offer.receiveIsSeed) {
    const seedId = offer.receiveItem as SeedItemId;
    const rpgRoom = maxAddableToRpgInventory(
      state.seedPouch,
      afterDeduct,
      thLevel,
      { kind: 'seed', seedId },
      { explicitSlotCap: slotCap },
    );
    if (rpgRoom < offer.receiveQty) {
      return fail(
        'STORAGE_FULL',
        'Not enough free Inventory slots for this seed bundle.',
      );
    }
    nextSeedPouch = addSeedToPouch(state.seedPouch, seedId, offer.receiveQty);
    recvLabel = SEED_DEFINITIONS[seedId].displayName;
  } else {
    const recvId = offer.receiveItem as StorableItemId;
    const recvDef = ITEM_DEFINITIONS[recvId];
    if (isCoreMaterialId(recvId)) {
      const caps = calculateCoreMaterialCaps(state);
      const { inventory: credited, added } = addCoreMaterialClamped(
        afterDeduct,
        caps,
        recvId,
        offer.receiveQty,
      );
      if (added < offer.receiveQty) {
        return fail(
          'STORAGE_FULL',
          `Not enough ${recvDef.displayName} storage cap for ${offer.receiveQty}× ${recvDef.displayName}.`,
        );
      }
      nextInventory = credited;
    } else {
      const rpgRoom = maxAddableToRpgInventory(
        state.seedPouch,
        afterDeduct,
        thLevel,
        { kind: 'item', itemId: recvId },
        { explicitSlotCap: slotCap },
      );
      if (rpgRoom < offer.receiveQty) {
        return fail(
          'STORAGE_FULL',
          'Not enough free Inventory slots for this trade.',
        );
      }
      nextInventory = addItemToBagUnclamped(afterDeduct, recvId, offer.receiveQty);
    }
    recvLabel = recvDef.displayName;
  }

  const updatedOffers = merchant.offers.map((o) =>
    o.id === offerId ? { ...o, claimed: true } : o,
  );
  const allClaimed =
    updatedOffers.length > 0 && updatedOffers.every((o) => o.claimed);
  const hasMorePagesToday =
    merchant.batchSerial + 1 < MAX_MERCHANT_BATCHES_PER_DAY;

  const nextMerchant: TravelingMerchantState | null = !allClaimed
    ? {
        ...merchant,
        offers: updatedOffers,
      }
    : hasMorePagesToday
      ? generateTravelingMerchantVisit(
          state.worldSeed,
          merchant.visitDayNumber,
          thLevel,
          merchant.batchSerial + 1,
          merchant.gateSide,
          extractMerchantTownContext({
            tiles: state.tiles,
            inventory: nextInventory,
            ponds: state.ponds,
          }),
        )
      : null;

  const finalState: TownState = {
    ...state,
    inventory: nextInventory,
    seedPouch: nextSeedPouch,
    travelingMerchant: nextMerchant,
    merchantLastRolledDay: nextRolledDay,
  };

  const msg = !allClaimed
    ? `Traded ${offer.giveQty} ${giveDef.displayName} for +${offer.receiveQty} ${recvLabel}!`
    : hasMorePagesToday
      ? `Traded ${offer.giveQty} ${giveDef.displayName} for +${offer.receiveQty} ${recvLabel} — Page ${merchant.batchSerial + 2} of ${MAX_MERCHANT_BATCHES_PER_DAY} ready!`
      : `Traded ${offer.giveQty} ${giveDef.displayName} for +${offer.receiveQty} ${recvLabel} — all ${MAX_MERCHANT_BATCHES_PER_DAY} daily Seed Wagon pages complete until Dawn!`;

  return succeed(finalState, msg);
}

// ===========================================================================
// INSTANT 1-TAP NATURE FINDS (TH-SCALED SEED / WOOD / STONE + DROUGHT RESCUE)
// ===========================================================================

export function countTotalPlayerSeedsAndPlantedBeds(state: {
  readonly tiles: readonly GridTile[];
  readonly seedPouch?: SeedPouch;
}): number {
  let total = 0;
  if (state.seedPouch) {
    for (const sid of ALL_SEED_IDS) {
      total += getSeedCount(state.seedPouch, sid);
    }
  }
  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b || b.type !== 'FARM_PLOT' || !b.cropBeds) continue;
    for (const bed of b.cropBeds) {
      if (bed.seedId !== null) total += 1;
    }
  }
  return total;
}

function stampNatureFindBlockedGrid(
  state: Pick<
    TownState,
    'tiles' | 'paths' | 'pathRotations' | 'wildTrees' | 'groundObstacles' | 'ponds' | 'natureFinds'
  >,
  extraBlocked?: ReadonlySet<string>,
): {
  readonly blocked: Uint8Array;
  readonly minR: number;
  readonly minC: number;
  readonly stride: number;
  readonly rows: number;
} {
  let minMacroR = Number.POSITIVE_INFINITY;
  let maxMacroR = 0;
  let minMacroC = Number.POSITIVE_INFINITY;
  let maxMacroC = 0;
  for (let i = 0; i < state.tiles.length; i += 1) {
    const t = state.tiles[i]!;
    if (t.terrain !== 'GRASS') continue;
    if (t.row < minMacroR) minMacroR = t.row;
    if (t.row > maxMacroR) maxMacroR = t.row;
    if (t.col < minMacroC) minMacroC = t.col;
    if (t.col > maxMacroC) maxMacroC = t.col;
  }
  const minR = Number.isFinite(minMacroR) ? minMacroR * SUBDIVISIONS_PER_PLOT : 0;
  const maxR = (maxMacroR + 1) * SUBDIVISIONS_PER_PLOT - 1;
  const minC = Number.isFinite(minMacroC) ? minMacroC * SUBDIVISIONS_PER_PLOT : 0;
  const maxC = (maxMacroC + 1) * SUBDIVISIONS_PER_PLOT - 1;
  const stride = Math.max(1, maxC - minC + 1);
  const rows = Math.max(1, maxR - minR + 1);
  const blocked = new Uint8Array(rows * stride);

  const markCell = (r: number, c: number): void => {
    const gr = r - minR;
    const gc = c - minC;
    if (gr >= 0 && gr < rows && gc >= 0 && gc < stride) {
      blocked[gr * stride + gc] = 1;
    }
  };

  const markRect = (r0: number, c0: number, r1: number, c1: number): void => {
    const sr = Math.max(minR, r0);
    const er = Math.min(maxR, r1);
    const sc = Math.max(minC, c0);
    const ec = Math.min(maxC, c1);
    for (let r = sr; r <= er; r += 1) {
      const rowOff = (r - minR) * stride - minC;
      for (let c = sc; c <= ec; c += 1) {
        blocked[rowOff + c] = 1;
      }
    }
  };

  if (extraBlocked && extraBlocked.size > 0) {
    for (const k of extraBlocked) {
      const sep = k.indexOf('_');
      if (sep <= 0) continue;
      const r = Number(k.slice(0, sep));
      const c = Number(k.slice(sep + 1));
      if (Number.isInteger(r) && Number.isInteger(c)) markCell(r, c);
    }
  }

  for (let i = 0; i < state.tiles.length; i += 1) {
    const b = state.tiles[i]!.building;
    if (!b) continue;
    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    markRect(b.microRow - 2, b.microCol - 2, b.microRow + fh + 1, b.microCol + fw + 1);
  }

  for (let i = 0; i < state.ponds.length; i += 1) {
    const cells = state.ponds[i]!.cells;
    for (let j = 0; j < cells.length; j += 1) {
      const cell = cells[j]!;
      markRect(cell.row - 1, cell.col - 1, cell.row + 1, cell.col + 1);
    }
  }

  for (let i = 0; i < state.wildTrees.length; i += 1) {
    const tree = state.wildTrees[i]!;
    markRect(tree.microRow - 1, tree.microCol - 1, tree.microRow + 2, tree.microCol + 2);
  }

  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    const obs = state.groundObstacles[i]!;
    const sz = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
    markRect(obs.microRow - 1, obs.microCol - 1, obs.microRow + sz, obs.microCol + sz);
  }

  const finds = state.natureFinds;
  if (finds) {
    for (let i = 0; i < finds.length; i += 1) {
      const find = finds[i]!;
      markRect(find.microRow - 4, find.microCol - 4, find.microRow + 4, find.microCol + 4);
    }
  }

  const paths = state.paths;
  const pathRots = state.pathRotations;
  for (const key in paths) {
    if (!Object.hasOwn(paths, key)) continue;
    const pType = paths[key]!;
    const sep = key.indexOf('_');
    if (sep <= 0) continue;
    const r = Number(key.slice(0, sep));
    const c = Number(key.slice(sep + 1));
    if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
    const rotated = isTwoByOnePathType(pType) && Boolean(pathRots?.[key]);
    const pw = pathFootprintWidth(pType, rotated);
    const ph = pathFootprintHeight(pType, rotated);
    markRect(r, c, r + ph - 1, c + pw - 1);
  }

  return { blocked, minR, minC, stride, rows };
}

export function rollNatureFindSpawn(
  state: Pick<
    TownState,
    | 'worldSeed'
    | 'tiles'
    | 'paths'
    | 'pathRotations'
    | 'wildTrees'
    | 'groundObstacles'
    | 'ponds'
    | 'natureFinds'
    | 'natureFindRollCount'
  > & { readonly seedPouch?: SeedPouch },
  extraBlocked?: ReadonlySet<string>,
  opts?: { readonly fastProbe?: boolean },
): NatureFind | null {
  const existing = state.natureFinds ?? [];
  if (existing.length >= MAX_ACTIVE_NATURE_FINDS) return null;

  let grassCount = 0;
  for (let i = 0; i < state.tiles.length; i += 1) {
    if (state.tiles[i]!.terrain === 'GRASS') grassCount += 1;
  }
  if (grassCount === 0) return null;

  const rollIdx = Math.max(0, Math.floor(state.natureFindRollCount ?? 0));
  const seed = state.worldSeed >>> 0;

  // O(1) fast probe path used during Worker `fastOffline` catch-up
  if (opts?.fastProbe && !extraBlocked) {
    const grassTiles: GridTile[] = [];
    for (let i = 0; i < state.tiles.length; i += 1) {
      const t = state.tiles[i]!;
      if (t.terrain === 'GRASS' && !t.building) grassTiles.push(t);
    }
    for (let attempt = 0; attempt < 24 && grassTiles.length > 0; attempt += 1) {
      const gt = grassTiles[deterministicHash32(seed, rollIdx * 41 + attempt * 17, 0x4e465052) % grassTiles.length]!;
      const r = gt.row * SUBDIVISIONS_PER_PLOT + (deterministicHash32(seed, attempt * 13 + rollIdx, 0x4e465257) % SUBDIVISIONS_PER_PLOT);
      const c = gt.col * SUBDIVISIONS_PER_PLOT + (deterministicHash32(seed, attempt * 19 + rollIdx, 0x4e46434c) % SUBDIVISIONS_PER_PLOT);
      if (state.paths[`${r}_${c}`]) continue;
      let blocked = false;
      for (let i = 0; i < existing.length; i += 1) {
        if (Math.abs(existing[i]!.microRow - r) <= 4 && Math.abs(existing[i]!.microCol - c) <= 4) { blocked = true; break; }
      }
      if (blocked) continue;
      for (let i = 0; i < state.wildTrees.length; i += 1) {
        if (Math.abs(state.wildTrees[i]!.microRow - r) <= 2 && Math.abs(state.wildTrees[i]!.microCol - c) <= 2) { blocked = true; break; }
      }
      if (blocked) continue;
      for (let i = 0; i < state.groundObstacles.length; i += 1) {
        if (Math.abs(state.groundObstacles[i]!.microRow - r) <= 2 && Math.abs(state.groundObstacles[i]!.microCol - c) <= 2) { blocked = true; break; }
      }
      if (blocked) continue;
      for (let i = 0; i < state.ponds.length && !blocked; i += 1) {
        const cells = state.ponds[i]!.cells;
        for (let j = 0; j < cells.length; j += 1) {
          if (Math.abs(cells[j]!.row - r) <= 1 && Math.abs(cells[j]!.col - c) <= 1) { blocked = true; break; }
        }
      }
      if (blocked) continue;
      const needsSeedRescue =
        state.seedPouch !== undefined &&
        countTotalPlayerSeedsAndPlantedBeds(state) < 3 &&
        !existing.some((f) => f.kind === 'WILD_SEEDS');
      let kind: NatureFindKind;
      if (needsSeedRescue) kind = 'WILD_SEEDS';
      else {
        const kindRoll = deterministicUnit32(seed, rollIdx * 31 + 7, 0x4b494e44);
        kind = kindRoll < 0.18 ? 'WILD_SEEDS' : kindRoll < 0.59 ? 'FALLEN_BRANCH' : 'LOOSE_PEBBLES';
      }
      const variantSeed = deterministicHash32(r * 131 + rollIdx, c * 197, seed ^ 0x6f7261);
      return { id: `nf_${rollIdx}_${r}_${c}`, kind, microRow: r, microCol: c, variantSeed };
    }
    return null;
  }

  const { blocked, minR, minC, stride } = stampNatureFindBlockedGrid(state, extraBlocked);
  const candidates = new Int32Array(grassCount * SUBDIVISIONS_PER_PLOT * SUBDIVISIONS_PER_PLOT);
  let candidateCount = 0;

  for (let i = 0; i < state.tiles.length; i += 1) {
    const tile = state.tiles[i]!;
    if (tile.terrain !== 'GRASS') continue;
    const baseR = tile.row * SUBDIVISIONS_PER_PLOT;
    const baseC = tile.col * SUBDIVISIONS_PER_PLOT;
    for (let dr = 0; dr < SUBDIVISIONS_PER_PLOT; dr += 1) {
      const r = baseR + dr;
      const rowOff = (r - minR) * stride - minC;
      for (let dc = 0; dc < SUBDIVISIONS_PER_PLOT; dc += 1) {
        const c = baseC + dc;
        if (blocked[rowOff + c] !== 0) continue;
        candidates[candidateCount++] = (r << 16) | (c & 0xffff);
      }
    }
  }

  if (candidateCount === 0) return null;

  const pickIdx = deterministicHash32(seed, rollIdx, 0x464f5241) % candidateCount;
  const packed = candidates[pickIdx]!;
  const spot = { row: packed >> 16, col: packed & 0xffff };

  // Seed drought safeguard: when total player seeds + planted beds < 3 and no WILD_SEEDS find is active,
  // guarantee a WILD_SEEDS spawn on the very next Nature Find roll!
  const needsSeedRescue =
    state.seedPouch !== undefined &&
    countTotalPlayerSeedsAndPlantedBeds(state) < 3 &&
    !existing.some((f) => f.kind === 'WILD_SEEDS');

  let kind: NatureFindKind;
  if (needsSeedRescue) {
    kind = 'WILD_SEEDS';
  } else {
    const kindRoll = deterministicUnit32(seed, rollIdx * 31 + 7, 0x4b494e44);
    kind =
      kindRoll < 0.18
        ? 'WILD_SEEDS'
        : kindRoll < 0.59
          ? 'FALLEN_BRANCH'
          : 'LOOSE_PEBBLES';
    const sameKindCount = existing.filter((f) => f.kind === kind).length;
    if (sameKindCount >= 2) {
      kind = NATURE_FIND_KINDS[(NATURE_FIND_KINDS.indexOf(kind) + 1) % NATURE_FIND_KINDS.length]!;
    }
  }

  const variantSeed = deterministicHash32(
    spot.row * 131 + rollIdx,
    spot.col * 197,
    seed ^ 0x6f7261,
  );
  return {
    id: `nf_${rollIdx}_${spot.row}_${spot.col}`,
    kind,
    microRow: spot.row,
    microCol: spot.col,
    variantSeed,
  };
}

export function spawnInitialNatureFinds(
  state: Pick<
    TownState,
    | 'worldSeed'
    | 'tiles'
    | 'paths'
    | 'pathRotations'
    | 'wildTrees'
    | 'groundObstacles'
    | 'ponds'
  >,
  extraBlocked?: ReadonlySet<string>,
): { readonly natureFinds: readonly NatureFind[]; readonly natureFindRollCount: number } {
  const targetCount = deterministicUnit32(state.worldSeed >>> 0, 1, 0x494e4954) < 0.55 ? 2 : 1;
  const finds: NatureFind[] = [];
  let rollCount = 0;

  for (let i = 0; i < targetCount; i += 1) {
    const next = rollNatureFindSpawn(
      {
        ...state,
        natureFinds: finds,
        natureFindRollCount: rollCount,
      },
      extraBlocked,
    );
    rollCount += 1;
    if (next) finds.push(next);
  }

  return { natureFinds: finds, natureFindRollCount: rollCount };
}

export function sweepNatureFindsInRect(
  finds: readonly NatureFind[] | undefined,
  microRow: number,
  microCol: number,
  width: number,
  height: number,
): readonly NatureFind[] | undefined {
  if (!finds || finds.length === 0) return finds;
  let removed = false;
  const next = finds.filter((f) => {
    const inside =
      f.microRow >= microRow &&
      f.microRow < microRow + height &&
      f.microCol >= microCol &&
      f.microCol < microCol + width;
    if (inside) removed = true;
    return !inside;
  });
  return removed ? next : finds;
}

function pickSeedForNatureFind(
  state: TownState,
  find: NatureFind,
): SeedItemId {
  const thLevel = getTownHallLevel(state);
  const unlocked = unlockedSeedsForTownHall(thLevel);
  if (unlocked.length <= 1) return 'SEED_WHEAT';
  // Anti-softlock starvation / drought rescue: when Pantry is empty or total seeds+planted < 3 and Wheat Seeds are low, prioritize Wheat Seeds!
  if (
    (state.pantryRations <= 0 && getSeedCount(state.seedPouch, 'SEED_WHEAT') < 2) ||
    (countTotalPlayerSeedsAndPlantedBeds(state) < 3 &&
      getSeedCount(state.seedPouch, 'SEED_WHEAT') === 0)
  ) {
    return 'SEED_WHEAT';
  }
  let minStock = Number.POSITIVE_INFINITY;
  for (const sid of unlocked) {
    const count = getSeedCount(state.seedPouch, sid);
    if (count < minStock) minStock = count;
  }
  const lowestSeeds = unlocked.filter(
    (sid) => getSeedCount(state.seedPouch, sid) === minStock,
  );
  const idx =
    deterministicHash32(state.worldSeed >>> 0, find.variantSeed, 0x57534544) %
    lowestSeeds.length;
  return lowestSeeds[idx] ?? 'SEED_WHEAT';
}

export function collectNatureFind(
  state: TownState,
  findId: string,
): EngineActionResult {
  const finds = state.natureFinds ?? [];
  const find = finds.find((f) => f.id === findId);
  if (!find) return fail('NOT_FOUND', 'That nature find has already been gathered.');

  const thLevel = getTownHallLevel(state);
  const spec = NATURE_FIND_SPECS[find.kind];
  const yieldAmount = natureFindYieldForTownHall(find.kind, thLevel);
  const nextFinds = finds.filter((f) => f.id !== findId);

  const slotCap = calculateRpgInventorySlotCap(state);

  if (spec.isSeed) {
    const seedId = pickSeedForNatureFind(state, find);
    const isEmergencyDrought =
      countTotalPlayerSeedsAndPlantedBeds(state) < 3 ||
      (state.pantryRations <= 0 && getSeedCount(state.seedPouch, 'SEED_WHEAT') < 2);
    const seedYield = isEmergencyDrought ? Math.max(2, yieldAmount) : yieldAmount;
    const maxAddable = maxAddableToRpgInventory(
      state.seedPouch,
      state.inventory,
      thLevel,
      { kind: 'seed', seedId },
      { explicitSlotCap: slotCap },
    );
    if (maxAddable <= 0) {
      return fail(
        'STORAGE_FULL',
        'Inventory slots full — plant seeds or free a slot first.',
      );
    }
    const qty = Math.min(seedYield, maxAddable);
    const nextPouch = addSeedToPouch(state.seedPouch, seedId, qty);
    return succeed(
      { ...state, seedPouch: nextPouch, natureFinds: nextFinds },
      `Found +${qty} ${SEED_DEFINITIONS[seedId].displayName}!`,
    );
  }

  const itemId = spec.yieldItem as StorableItemId;
  const itemDef = ITEM_DEFINITIONS[itemId];
  let qty = yieldAmount;
  let nextInventory: ItemBag;
  if (isCoreMaterialId(itemId)) {
    const caps = calculateCoreMaterialCaps(state);
    const res = addCoreMaterialClamped(state.inventory, caps, itemId, yieldAmount);
    if (res.added < yieldAmount) {
      return fail(
        'STORAGE_FULL',
        `${itemDef.displayName} storage is full — build or upgrade storage for more room.`,
      );
    }
    qty = res.added;
    nextInventory = res.inventory;
  } else {
    const maxAddable = maxAddableToRpgInventory(
      state.seedPouch,
      state.inventory,
      thLevel,
      { kind: 'item', itemId },
      { explicitSlotCap: slotCap },
    );
    if (maxAddable < yieldAmount) {
      return fail(
        'STORAGE_FULL',
        'Inventory slots full — free a slot first.',
      );
    }
    qty = yieldAmount;
    nextInventory = addItemToBagUnclamped(state.inventory, itemId, qty);
  }

  return succeed(
    { ...state, inventory: nextInventory, natureFinds: nextFinds },
    `Gathered +${qty} ${itemDef.displayName} from ${spec.displayName}!`,
  );
}

// ===========================================================================
// MANUAL POND FISHING (UNLOCKS AT TOWN HALL LV.3, ZERO BUFFS)
// ===========================================================================

export function fishPond(
  state: TownState,
  pondId: string,
): EngineActionResult {
  const fishDef = ITEM_DEFINITIONS.FISH;
  const thLevel = getTownHallLevel(state);
  if (thLevel < fishDef.unlockTownHallLevel) {
    return fail(
      'TOWN_HALL_LEVEL_REQUIRED',
      `Pond Fishing unlocks at Town Hall Lv.${fishDef.unlockTownHallLevel}.`,
    );
  }

  const pond = state.ponds.find((p) => p.id === pondId);
  if (!pond) return fail('NOT_FOUND', 'That pond does not exist.');
  if (pond.clearingJob !== null) {
    return fail('ALREADY_CLEARING', 'Cannot fish while this pond is being filled in.');
  }

  const avail = pond.fishAvailable ?? POND_MAX_FISH;
  if (avail <= 0) {
    return fail('POND_NO_FISH', 'No fish biting right now — wait a few minutes for the school to return.');
  }

  const cd = pond.fishingCooldownRemainingSeconds ?? 0;
  if (cd > 0) {
    return fail('POND_COOLDOWN', `Line resetting (${Math.ceil(cd)}s).`);
  }

  const slotCap = calculateRpgInventorySlotCap(state);
  const fishRoom = maxAddableToRpgInventory(
    state.seedPouch,
    state.inventory,
    thLevel,
    { kind: 'item', itemId: 'FISH' },
    { explicitSlotCap: slotCap },
  );
  if (fishRoom < 1) {
    return fail('STORAGE_FULL', 'Inventory slots full — free a slot before fishing.');
  }
  const nextInventory = addItemToBagUnclamped(state.inventory, 'FISH', 1);

  const nextPonds = state.ponds.map((p) =>
    p.id === pondId
      ? {
          ...p,
          fishAvailable: Math.max(0, avail - 1),
          fishingCooldownRemainingSeconds: POND_FISH_CAST_COOLDOWN_SECONDS,
        }
      : p,
  );

  return succeed(
    { ...state, inventory: nextInventory, ponds: nextPonds },
    `Caught +1 ${fishDef.displayName}!`,
  );
}

// ===========================================================================
// TOWN PANTRY STOCKING (CONVERT REAL COOKED DISHES INTO PANTRY RATIONS)
// ===========================================================================

export function stockPantryWithItem(
  state: TownState,
  itemId: StorableItemId,
  quantity: number,
  opts?: {
    readonly allowOverfill?: boolean;
    readonly guardOverfillWaste?: boolean;
  },
): EngineActionResult {
  if (!isValidStorableItemId(itemId)) {
    return fail('NOT_FOUND', 'Unknown item.');
  }
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    return fail('INVALID_QUANTITY', 'Choose at least 1 dish to stock.');
  }
  const qty = quantity;

  const def = ITEM_DEFINITIONS[itemId];
  if (def.pantryRations <= 0) {
    return fail('ITEM_NOT_EDIBLE', `${def.displayName} cannot be fed into Town Food.`);
  }
  if (state.pantryRations >= MAX_TOWN_FOOD_RATIONS) {
    return fail('PANTRY_FULL', 'Everyone in town is already Satisfied.');
  }

  const owned = getItemCount(state.inventory, itemId);
  if (owned < qty) {
    return fail('INSUFFICIENT_RESOURCES', `You only have ${owned} ${def.displayName}.`);
  }

  const gainPerUnit = effectiveMealAppetiteGain(state, itemId);
  const shouldGuardWaste =
    opts?.guardOverfillWaste === true || opts?.allowOverfill === false;
  if (
    shouldGuardWaste &&
    MAX_TOWN_FOOD_RATIONS - state.pantryRations < Math.ceil(gainPerUnit * 0.55)
  ) {
    return fail(
      'PANTRY_NEARLY_FULL',
      `Town Food is nearly full — save ${def.displayName} for later so it isn't wasted.`,
    );
  }

  const neededQty = Math.max(
    1,
    Math.ceil((MAX_TOWN_FOOD_RATIONS - state.pantryRations) / gainPerUnit),
  );
  const consumedQty = Math.min(qty, neededQty);
  const maxPantryCap =
    consumedQty === 1 ? MAX_WELL_FED_TOWN_FOOD_RATIONS : MAX_TOWN_FOOD_RATIONS;
  const nextPantry = Math.min(
    maxPantryCap,
    state.pantryRations + consumedQty * gainPerUnit,
  );
  const appetite = describeTownAppetite(nextPantry);
  const nextInventory = subtractItemBag(state.inventory, { [itemId]: consumedQty });
  return succeed(
    {
      ...state,
      inventory: nextInventory,
      pantryRations: nextPantry,
    },
    `Fed ${consumedQty}× ${def.displayName} (${appetite.label}).`,
  );
}

/** Utility exposed for tests/UI to verify storage headroom for any item (Core Material or Bag item). */
export function hasFreeStorageForItem(
  state: TownState,
  itemId: StorableItemId,
  quantity: number,
): boolean {
  if (!isValidStorableItemId(itemId)) return false;
  const qty = Math.max(0, Math.floor(quantity));
  if (qty <= 0) return true;
  if (isCoreMaterialId(itemId)) {
    const caps = calculateCoreMaterialCaps(state);
    return getItemCount(state.inventory, itemId) + qty <= caps[itemId];
  }
  const slotCap = calculateRpgInventorySlotCap(state);
  const room = maxAddableToRpgInventory(
    state.seedPouch,
    state.inventory,
    getTownHallLevel(state),
    { kind: 'item', itemId },
    { explicitSlotCap: slotCap },
  );
  return room >= qty;
}

export function isItemUnlockableForMerchant(
  itemId: StorableItemId,
  thLevel: number,
): boolean {
  if (!isValidStorableItemId(itemId)) return false;
  return (
    isItemUnlockedForTownHall(itemId, thLevel) &&
    isItemAvailableAtTownProgress(itemId, thLevel)
  );
}

// ===========================================================================
// FRONTIER CARAVAN CHARTER ORDERS (6H ROTATION, GOLD-FREE / XP-FREE / BUFF-FREE)
// ===========================================================================

export function computeCharterRotationIndex(trueTimestampMillis: number): number {
  if (!Number.isFinite(trueTimestampMillis) || trueTimestampMillis <= 0) return 0;
  return Math.floor(trueTimestampMillis / (CHARTER_ROTATION_SECONDS * 1000));
}

export function charterRemainingSeconds(trueTimestampMillis: number): number {
  const safeMs = Number.isFinite(trueTimestampMillis) && trueTimestampMillis > 0
    ? trueTimestampMillis
    : 0;
  const periodMs = CHARTER_ROTATION_SECONDS * 1000;
  const remMs = periodMs - (safeMs % periodMs);
  return Math.max(0, Math.ceil(remMs / 1000));
}

const CHARTER_REFINED_OUTPUTS: readonly StorableItemId[] = [
  'MILLED_LUMBER',
  'CUT_STONE',
  'WOVEN_CLOTH',
];

const CHARTER_PROVISION_GIVE_POOL: readonly StorableItemId[] = [
  'FLOUR',
  'BREAD',
  'CORNBREAD',
  'CARROT',
  'CORN',
  'EGG',
  'MILK',
  'POTATO',
  'CABBAGE',
  'BUTTER',
];

const CHARTER_BOTTLENECK_PRIORITY: readonly StorableItemId[] = [
  'SMOKED_HAM',
  'GRAND_FEAST',
  'PUMPKIN_PIE',
  'HEARTY_POT_PIE',
  'BEEF_STEW',
  'CHEESE',
  'SMOKED_FISH',
  'CARROT_CAKE',
  'ROAST_CHICKEN',
  'WOVEN_CLOTH',
  'CUT_STONE',
  'MILLED_LUMBER',
];

function pickNextThBottleneckReward(
  th: number,
  seed: number,
  rotationIndex: number,
): { readonly itemId: StorableItemId; readonly qty: number } {
  const nextCost = TOWN_HALL_UPGRADE_COSTS[Math.min(MAX_TOWN_HALL_LEVEL, th + 1)];
  const candidates: { itemId: StorableItemId; qty: number }[] = [];
  if (nextCost) {
    for (const id of CHARTER_BOTTLENECK_PRIORITY) {
      const need = nextCost.items[id] ?? 0;
      if (need <= 0) continue;
      if (id === 'MILLED_LUMBER' || id === 'CUT_STONE' || id === 'WOVEN_CLOTH') continue;
      const qty = Math.max(1, Math.min(3, Math.ceil(need * 0.25)));
      candidates.push({ itemId: id, qty });
    }
  }
  if (candidates.length > 0) {
    const idx = deterministicHash32(seed, rotationIndex * 17 + 3, 0x43484254) % candidates.length;
    return candidates[idx]!;
  }
  if (th >= 4) {
    return { itemId: 'WOVEN_CLOTH', qty: Math.max(4, th * 2) };
  }
  return { itemId: 'MILLED_LUMBER', qty: Math.max(10, th * 6) };
}

export function generateCharterBoard(
  worldSeed: number,
  rotationIndex: number,
  townHallLevel: number,
): CharterBoardState {
  const th = clampTownHall(townHallLevel);
  const seed = worldSeed >>> 0;
  const rot = Math.max(0, Math.floor(rotationIndex));
  if (th < CHARTER_UNLOCK_TH_LEVEL) {
    return { rotationIndex: rot, townHallLevel: th, orders: [] };
  }

  const orders: CharterOrder[] = [];

  // Slot 0 — Surplus Material Freight: raw surplus -> refined material + guaranteed specialty seed bundle
  const rawPool: readonly StorableItemId[] = ['WOOD', 'STONE', 'WHEAT', 'WOOL'];
  const rawGive = rawPool[deterministicHash32(seed, rot * 31 + 1, 0x43485330) % rawPool.length]!;
  const rawGiveQty =
    rawGive === 'WOOL'
      ? Math.max(12, th * 8)
      : rawGive === 'WHEAT'
        ? Math.max(40, th * 24)
        : Math.max(120, th * 95);
  const refinedCandidates = CHARTER_REFINED_OUTPUTS.filter((id) =>
    isItemUnlockedForTownHall(id, th),
  );
  const freightRefined =
    refinedCandidates[
      deterministicHash32(seed, rot * 19 + 5, 0x43485230) % Math.max(1, refinedCandidates.length)
    ] ?? 'MILLED_LUMBER';
  const freightRefinedQty =
    freightRefined === 'WOVEN_CLOTH'
      ? Math.max(4, Math.round(th * 2.5))
      : Math.max(14, th * 9);
  const specialtySeeds = unlockedSeedsForTownHall(th).filter((sid) => sid !== 'SEED_WHEAT');
  const rewardSeed =
    specialtySeeds.length > 0
      ? specialtySeeds[
          deterministicHash32(seed, rot * 23 + 9, 0x43485344) % specialtySeeds.length
        ]!
      : 'SEED_WHEAT';
  const rewardSeedQty = rewardSeed === 'SEED_PUMPKIN' ? 3 : rewardSeed === 'SEED_CABBAGE' ? 4 : 6;

  orders.push({
    id: `ch_${rot}_0`,
    slotIndex: 0,
    kind: 'SURPLUS_FREIGHT',
    title: 'Surplus Freight',
    cost: { [rawGive]: rawGiveQty },
    reward: {
      items: { [freightRefined]: freightRefinedQty },
      seeds: { [rewardSeed]: rewardSeedQty },
    },
    claimed: false,
  });

  // Slot 1 — Homestead Provision Crate: farm/mill/cooked surplus -> targeted next-TH bottleneck good
  const provPool = CHARTER_PROVISION_GIVE_POOL.filter((id) =>
    isItemUnlockedForTownHall(id, th),
  );
  const provGive =
    provPool[
      deterministicHash32(seed, rot * 37 + 11, 0x43485031) % Math.max(1, provPool.length)
    ] ?? 'FLOUR';
  const provGiveQty =
    provGive === 'BREAD' || provGive === 'CORNBREAD' || provGive === 'BUTTER'
      ? Math.max(3, Math.min(8, Math.floor(th * 0.9) + 1))
      : Math.max(10, Math.min(28, th * 4));
  const bottleneck = pickNextThBottleneckReward(th, seed, rot);

  orders.push({
    id: `ch_${rot}_1`,
    slotIndex: 1,
    kind: 'PROVISION_CRATE',
    title: 'Provision Crate',
    cost: { [provGive]: provGiveQty },
    reward: {
      items: { [bottleneck.itemId]: bottleneck.qty },
    },
    claimed: false,
  });

  // Slot 2 — Mayor's Grand Charter (TH4+): mixed bundle -> generous refined crate + 1 Charter Seal
  if (th >= CHARTER_GRAND_UNLOCK_TH_LEVEL) {
    const grandRaw: StorableItemId =
      deterministicHash32(seed, rot * 43 + 7, 0x43484732) % 2 === 0 ? 'WOOD' : 'STONE';
    const grandMealPool: readonly StorableItemId[] = (
      ['BREAD', 'CORNBREAD', 'CARROT_CAKE', 'CHEESE', 'SMOKED_FISH'] as const
    ).filter((id) => isItemUnlockedForTownHall(id, th));
    const grandMeal =
      grandMealPool[
        deterministicHash32(seed, rot * 29 + 13, 0x43484d32) % Math.max(1, grandMealPool.length)
      ] ?? 'BREAD';
    const grandRawQty = Math.max(180, th * 110);
    const grandMealQty = Math.max(2, Math.min(5, Math.floor(th * 0.6) + 1));

    const grandRewardItems: Partial<Record<StorableItemId, number>> = {
      MILLED_LUMBER: Math.max(18, th * 10),
      CUT_STONE: Math.max(14, th * 8),
    };
    if (th >= 4) {
      grandRewardItems.WOVEN_CLOTH = Math.max(5, Math.round(th * 2.5));
    }

    orders.push({
      id: `ch_${rot}_2`,
      slotIndex: 2,
      kind: 'GRAND_CHARTER',
      title: 'Grand Charter',
      cost: {
        [grandRaw]: grandRawQty,
        [grandMeal]: grandMealQty,
      },
      reward: {
        items: grandRewardItems,
        charterSeals: 1,
      },
      claimed: false,
    });
  }

  return { rotationIndex: rot, townHallLevel: th, orders };
}

export function stepCharterBoardForClock(
  currentBoard: CharterBoardState | null | undefined,
  worldSeed: number,
  trueTimestampMillis: number,
  townHallLevel: number,
): CharterBoardState | null {
  const th = clampTownHall(townHallLevel);
  if (th < CHARTER_UNLOCK_TH_LEVEL) {
    return null;
  }
  const rotIdx = computeCharterRotationIndex(trueTimestampMillis);
  if (
    currentBoard &&
    currentBoard.rotationIndex === rotIdx &&
    currentBoard.townHallLevel === th
  ) {
    return currentBoard;
  }
  if (
    currentBoard &&
    currentBoard.rotationIndex === rotIdx &&
    currentBoard.townHallLevel < th &&
    currentBoard.orders.some((o) => o.claimed)
  ) {
    // Keep claimed progress intact within the same 6h window if upgraded TH mid-rotation
    return currentBoard;
  }
  return generateCharterBoard(worldSeed, rotIdx, th);
}

export function canFulfillCharterOrder(
  state: TownState,
  order: CharterOrder,
): boolean {
  if (order.claimed) return false;
  for (const [k, qty] of Object.entries(order.cost)) {
    if (!isValidStorableItemId(k) || !qty || qty <= 0) continue;
    if (getItemCount(state.inventory, k) < Math.floor(qty)) return false;
  }
  return true;
}

export function countReadyCharterOrders(state: TownState): number {
  const board = state.charterBoard;
  if (!board || board.orders.length === 0) return 0;
  let ready = 0;
  for (const o of board.orders) {
    if (canFulfillCharterOrder(state, o)) ready += 1;
  }
  return ready;
}

export function executeCharterOrder(
  state: TownState,
  orderId: string,
): EngineActionResult {
  const thLevel = getTownHallLevel(state);
  if (thLevel < CHARTER_UNLOCK_TH_LEVEL) {
    return fail(
      'TOWN_HALL_LEVEL_REQUIRED',
      `Frontier Caravan Charters unlock at Town Hall Lv.${CHARTER_UNLOCK_TH_LEVEL}.`,
    );
  }
  const board =
    state.charterBoard ??
    generateCharterBoard(
      state.worldSeed,
      computeCharterRotationIndex(state.lastTrueTimestampMillis),
      thLevel,
    );
  const order = board.orders.find((o) => o.id === orderId);
  if (!order) return fail('NOT_FOUND', 'That Charter Order has rotated out.');
  if (order.claimed) return fail('OFFER_ALREADY_CLAIMED', 'That Charter Order is already fulfilled.');

  for (const [k, qty] of Object.entries(order.cost)) {
    if (!isValidStorableItemId(k) || !qty || qty <= 0) continue;
    const need = Math.floor(qty);
    if (getItemCount(state.inventory, k) < need) {
      return fail(
        'INSUFFICIENT_RESOURCES',
        `Need ${need} ${ITEM_DEFINITIONS[k].displayName} to fulfill ${order.title}.`,
      );
    }
  }

  let nextInventory = subtractItemBag(state.inventory, order.cost);
  let nextSeedPouch = state.seedPouch;
  const rewardParts: string[] = [];

  if (order.reward.items) {
    const slotCap = calculateRpgInventorySlotCap(state);
    for (const [k, rawQty] of Object.entries(order.reward.items)) {
      if (!isValidStorableItemId(k) || !rawQty || rawQty <= 0) continue;
      const qty = Math.floor(rawQty);
      const def = ITEM_DEFINITIONS[k];
      if (isCoreMaterialId(k)) {
        // Unclamped so fulfilling Surplus Freight never deadlocks or loses paid rewards when yards are near cap
        nextInventory = addItemToBagUnclamped(nextInventory, k, qty);
      } else {
        const room = maxAddableToRpgInventory(
          nextSeedPouch,
          nextInventory,
          thLevel,
          { kind: 'item', itemId: k },
          { explicitSlotCap: slotCap },
        );
        if (room < qty) {
          const stackSize = rpgInventoryStackSizeFor({ kind: 'item', itemId: k });
          return fail(
            'STORAGE_FULL',
            `Free ${Math.ceil((qty - room) / stackSize)} RPG Bag slot(s) to claim ${qty}× ${def.displayName}.`,
          );
        }
        nextInventory = addItemToBagUnclamped(nextInventory, k, qty);
      }
      rewardParts.push(`+${qty} ${def.displayName}`);
    }
  }

  if (order.reward.seeds) {
    for (const [sk, rawQty] of Object.entries(order.reward.seeds)) {
      if (!isValidSeedItemId(sk) || !rawQty || rawQty <= 0) continue;
      const qty = Math.floor(rawQty);
      const room = maxAddableToRpgInventory(
        nextSeedPouch,
        nextInventory,
        thLevel,
        { kind: 'seed', seedId: sk },
      );
      if (room < qty) {
        return fail('STORAGE_FULL', `Seed Pouch full for ${SEED_DEFINITIONS[sk].displayName}.`);
      }
      nextSeedPouch = addSeedToPouch(nextSeedPouch, sk, qty);
      rewardParts.push(`+${qty} ${SEED_DEFINITIONS[sk].displayName}`);
    }
  }

  const sealsAdded = Math.max(0, Math.floor(order.reward.charterSeals ?? 0));
  const nextSeals = (state.charterSeals ?? 0) + sealsAdded;
  if (sealsAdded > 0) {
    rewardParts.push(`+${sealsAdded} Charter Seal`);
  }

  const nextBoard: CharterBoardState = {
    ...board,
    orders: board.orders.map((o) => (o.id === orderId ? { ...o, claimed: true } : o)),
  };

  return succeed(
    {
      ...state,
      inventory: nextInventory,
      seedPouch: nextSeedPouch,
      charterBoard: nextBoard,
      charterSeals: nextSeals,
    },
    `Fulfilled ${order.title}: ${rewardParts.join(', ')}!`,
  );
}
