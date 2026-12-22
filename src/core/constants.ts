import {
  ITEM_DEFINITIONS,
  isValidStorableItemId,
  type CoreMaterialCaps,
  type CoreMaterialId,
  type ItemBag,
  type SeedItemId,
  type SeedPouch,
  type StorableItemId,
  type StorageDepotFamily,
} from './items';
import type {
  BuildingDefinition,
  BuildingType,
  GroundObstacleKind,
  GroundObstacleSpec,
  MapSector,
  NatureFindKind,
  NatureFindSpec,
  PathDefinition,
  PathType,
  PondSize,
  PondSizeSpec,
  TerrainType,
  TownCost,
  TownState,
  TreeGrowthStage,
  TreeSpecies,
  TreeStageSpec,
} from './types';

export const SUBDIVISIONS_PER_PLOT = 10;
export const CELL_WORLD_SIZE = 0.5;
export const PLOT_WORLD_SIZE = SUBDIVISIONS_PER_PLOT * CELL_WORLD_SIZE;
export const TOWN_HALL_START_ROW = 3;
export const TOWN_HALL_START_COL = 3;
export const SOUTH_BORDER_GATE_AXIS_WORLD =
  (TOWN_HALL_START_ROW + 0.5) * PLOT_WORLD_SIZE;
export const MAX_TOWN_HALL_LEVEL = 10;
export const MAX_BUILDING_LEVEL = 10;
export const DEFAULT_WORLD_SEED = 2026_0501;

export const TOWN_HALL_STARTER_RESIDENTS = 2;

/** Universal `0..100` visible appetite meter ceiling across TH1..TH10 (rendered without raw numbers in UI). */
export const MAX_TOWN_FOOD_RATIONS = 100;
/** Internal `+10` Well-Fed cushion (`100..110`) preventing single-dish overfill waste while clamping `meterRatio` to `1.0`. */
export const MAX_WELL_FED_TOWN_FOOD_RATIONS = 110;

/**
 * Active worker effort-seconds per `-1` internal appetite point (`900s` = `15m` of 1 active worker's effort = `4 pts/hr`).
 * Shared across continuous camps/quarries, crop harvests, non-food workshops, livestock yields, and clearing.
 */
export const CONTINUOUS_JOB_HUNGER_INTERVAL_SECONDS = 900;
export const HUNGER_EFFORT_SECONDS_PER_POINT = CONTINUOUS_JOB_HUNGER_INTERVAL_SECONDS;
export const LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS = 225;
export const BUILD_COMPLETION_HUNGER_EFFORT_SECONDS = 900;
export const UPGRADE_COMPLETION_HUNGER_EFFORT_SECONDS = 1_800;

/**
 * Passive per-worker hourly drain is retired (`0/hr` on idle/paused workers);
 * appetite drains smoothly only from active job effort in the background.
 */
export const WORKER_FOOD_UPKEEP_BY_LEVEL: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
];

export function workerFoodUpkeepPerHourForLevel(_level: number): number {
  return 0;
}

export function cropHarvestEffortSeconds(
  _seedId: SeedItemId,
  growSeconds: number,
): number {
  if (!Number.isFinite(growSeconds) || growSeconds <= 0) return 0;
  return Math.min(
    HUNGER_EFFORT_SECONDS_PER_POINT,
    Math.max(45, Math.round(growSeconds * 0.35)),
  );
}

export function cropHarvestHungerPenalty(seedId: SeedItemId): number {
  switch (seedId) {
    case 'SEED_WHEAT':
      return 1;
    case 'SEED_CARROT':
    case 'SEED_CORN':
      return 2;
    case 'SEED_POTATO':
    case 'SEED_CABBAGE':
    case 'SEED_PUMPKIN':
      return 3;
  }
}

export function workshopCraftEffortSeconds(
  type: BuildingType,
  craftSeconds: number,
): number {
  if (type === 'BAKERY' || type === 'SMOKEHOUSE') {
    return 0;
  }
  if (!Number.isFinite(craftSeconds) || craftSeconds <= 0) return 0;
  switch (type) {
    case 'WINDMILL':
    case 'DAIRY':
    case 'LOOM':
    case 'SAWMILL':
    case 'STONEMASON':
      // Paired with 0.5x continuous work rate during active crafting (= 1.0x total worker effort/hr)
      return Math.max(0, Math.round(craftSeconds * 0.5));
    default:
      return 0;
  }
}

export function workshopCraftHungerPenalty(type: BuildingType): number {
  switch (type) {
    case 'BAKERY':
    case 'SMOKEHOUSE':
      return 0;
    case 'WINDMILL':
      return 1;
    case 'DAIRY':
    case 'LOOM':
    case 'SAWMILL':
    case 'STONEMASON':
      return 2;
    default:
      return 0;
  }
}

/**
 * Universal zero-deadlock depletion floor: at complete Town Food depletion (`Starving`),
 * all production runs at `50%` speed (`0.5x`, i.e., `50%` max penalty) and nothing ever stops.
 */
export const STARVING_PRODUCTION_RATE_MULT = 0.5;
export const HUNGRY_WHEAT_FARM_RATE_MULT = STARVING_PRODUCTION_RATE_MULT;

export type TownAppetiteTier =
  | 'STARVING'
  | 'HUNGRY'
  | 'PECKISH'
  | 'CONTENT'
  | 'SATISFIED';

export interface TownAppetiteStatus {
  readonly tier: TownAppetiteTier;
  readonly tierIndex: 0 | 1 | 2 | 3 | 4;
  readonly label: 'Starving' | 'Hungry' | 'Peckish' | 'Content' | 'Satisfied';
  /** Active production speed multiplier in `[0.5, 1.0]` (`0.5` = 50% max penalty when completely depleted). */
  readonly speedMultiplier: number;
  /** Production slowdown percentage (`0`, `10`, `25`, or `50`). */
  readonly penaltyPercent: 0 | 10 | 25 | 50;
  /** Continuous `[0, 1]` meter fill fraction for segmented appetite bars. */
  readonly meterRatio: number;
  readonly isFull: boolean;
  /** Number-free plain-English pace description for popovers and inspectors. */
  readonly summaryNote: string;
}

export function describeTownAppetite(pantryRations: number): TownAppetiteStatus {
  const clamped = Number.isFinite(pantryRations)
    ? Math.max(0, Math.min(MAX_WELL_FED_TOWN_FOOD_RATIONS, pantryRations))
    : 0;
  const meterRatio = Math.min(1, clamped / MAX_TOWN_FOOD_RATIONS);
  const isFull = clamped >= MAX_TOWN_FOOD_RATIONS;

  if (clamped <= 0) {
    return {
      tier: 'STARVING',
      tierIndex: 0,
      label: 'Starving',
      speedMultiplier: STARVING_PRODUCTION_RATE_MULT,
      penaltyPercent: 50,
      meterRatio: 0,
      isFull: false,
      summaryNote: 'Depleted — all production runs at half pace until fed.',
    };
  }
  if (clamped < 25) {
    return {
      tier: 'HUNGRY',
      tierIndex: 1,
      label: 'Hungry',
      speedMultiplier: 0.75,
      penaltyPercent: 25,
      meterRatio,
      isFull: false,
      summaryNote: 'Running low — villagers are working at a noticeably slower pace.',
    };
  }
  if (clamped < 50) {
    return {
      tier: 'PECKISH',
      tierIndex: 2,
      label: 'Peckish',
      speedMultiplier: 0.9,
      penaltyPercent: 10,
      meterRatio,
      isFull: false,
      summaryNote: 'Getting peckish — production has slowed slightly.',
    };
  }
  if (clamped < 75) {
    return {
      tier: 'CONTENT',
      tierIndex: 3,
      label: 'Content',
      speedMultiplier: 1.0,
      penaltyPercent: 0,
      meterRatio,
      isFull: false,
      summaryNote: 'Villagers are fed and working at full pace.',
    };
  }
  return {
    tier: 'SATISFIED',
    tierIndex: 4,
    label: 'Satisfied',
    speedMultiplier: 1.0,
    penaltyPercent: 0,
    meterRatio,
    isFull,
    summaryNote: isFull
      ? 'Everyone is completely satisfied and working at full pace.'
      : 'Villagers are well-fed and working at full pace.',
  };
}

export type MealNourishmentTier = 'LIGHT' | 'HEARTY' | 'RICH' | 'FEAST';

export interface MealNourishmentInfo {
  readonly tier: MealNourishmentTier;
  readonly label: 'Light Meal' | 'Hearty Meal' | 'Rich Meal' | 'Full Feast';
  readonly shortLabel: 'Light' | 'Hearty' | 'Rich' | 'Feast';
}

export function describeMealNourishment(pantryRationsGain: number): MealNourishmentInfo {
  if (pantryRationsGain >= 86) {
    return { tier: 'FEAST', label: 'Full Feast', shortLabel: 'Feast' };
  }
  if (pantryRationsGain >= 41) {
    return { tier: 'RICH', label: 'Rich Meal', shortLabel: 'Rich' };
  }
  if (pantryRationsGain >= 21) {
    return { tier: 'HEARTY', label: 'Hearty Meal', shortLabel: 'Hearty' };
  }
  return { tier: 'LIGHT', label: 'Light Meal', shortLabel: 'Light' };
}

/**
 * Total town resident capacity across operational / upgrading Town Hall & Cottages.
 */
export function calculateResidentCapacity(
  state: Pick<TownState, 'tiles'>,
): number {
  let total = 0;
  for (const tile of state.tiles) {
    const b = tile.building;
    if (
      b &&
      (b.type === 'COTTAGE' || b.type === 'TOWN_HALL') &&
      !(b.isUnderConstruction && !b.isUpgrading)
    ) {
      total += residentCapacityForBuilding(b.type, b.level);
    }
  }
  return total;
}

/**
 * Population-scaled town stomach multiplier (`1.0×` at starter `<= 5` residents;
 * `1 + (residents - 5) * 0.095` across larger `TH2..TH10` towns).
 */
export function effectiveTownStomachScale(
  state: Pick<TownState, 'tiles'>,
): number {
  const residents = calculateResidentCapacity(state);
  if (residents <= 5) return 1.0;
  return 1 + (residents - 5) * 0.095;
}

/**
 * Crowd-scaled `0..100` appetite meter restoration when feeding 1 unit of `itemId`
 * to `state`. Light single-serving foods dilute faster across a large town than
 * hearty tavern platters, cauldrons, and feasts.
 */
export function effectiveMealAppetiteGain(
  state: Pick<TownState, 'tiles'>,
  itemId: StorableItemId,
): number {
  if (!isValidStorableItemId(itemId)) return 0;
  const base = ITEM_DEFINITIONS[itemId].pantryRations;
  if (base <= 0) return 0;
  const s = effectiveTownStomachScale(state);
  const exp =
    base <= 20
      ? 0.85
      : base <= 45
        ? 0.55
        : base <= 80
          ? 0.35
          : 0.2;
  return Math.max(2, Math.min(100, Math.round(base / Math.pow(s, exp))));
}

/**
 * Context-aware `Light / Hearty / Rich / Feast` meal nourishment tag for the
 * player's current town population.
 */
export function describeMealNourishmentForTown(
  state: Pick<TownState, 'tiles'>,
  itemId: StorableItemId,
): MealNourishmentInfo {
  const gain = effectiveMealAppetiteGain(state, itemId);
  if (gain >= 55) {
    return { tier: 'FEAST', label: 'Full Feast', shortLabel: 'Feast' };
  }
  if (gain >= 30) {
    return { tier: 'RICH', label: 'Rich Meal', shortLabel: 'Rich' };
  }
  if (gain >= 14) {
    return { tier: 'HEARTY', label: 'Hearty Meal', shortLabel: 'Hearty' };
  }
  return { tier: 'LIGHT', label: 'Light Meal', shortLabel: 'Light' };
}

/**
 * Population-scaled effort-seconds per `-1` appetite meter point (`900s` at `<= 5` residents;
 * scales smoothly as population grows so a full `100` bar consistently lasts `~3–4.5 hours`
 * of active work across `TH4–TH10`).
 */
export function effectiveHungerEffortIntervalSeconds(
  state: Pick<TownState, 'tiles'>,
): number {
  return Math.round(
    CONTINUOUS_JOB_HUNGER_INTERVAL_SECONDS *
      Math.pow(effectiveTownStomachScale(state), 0.72),
  );
}

export const OFFLINE_WINDOW_THRESHOLD_MS = 600_000;

/** Physical Specialist Hauler walk speeds (world units / sec) & pickup/dropoff pause. */
export const HAULER_SPEED_EMPTY = 1.75;
export const HAULER_SPEED_LADEN = 1.58;
export const HAULER_ACTION_PAUSE_SECONDS = 0.55;
export const MIN_HAULER_LEG_SECONDS = 1.0;

/** Physical Farmer Town Well bucket-fetching walk speeds (world units / sec) & fill/pour pauses. */
export const FARMER_WATER_SPEED_EMPTY = 1.72;
export const FARMER_WATER_SPEED_LADEN = 1.48;
export const WATER_WELL_FILL_PAUSE_SECONDS = 1.6;
export const WATER_BARREL_POUR_PAUSE_SECONDS = 1.0;

/** Outskirts passive wilderness regrowth cadence (`45m` = 1 day/night cycle) & light density targets. */
export const TREE_REGROWTH_INTERVAL_SECONDS = 2_700;
export const TREE_REGROWTH_TARGET_DENSITY = 0.032;
export const OBSTACLE_REGROWTH_TARGET_DENSITY = 0.015;
export const TREE_REGROWTH_CLEARANCE_CELLS = 4;

/** Pond Fishing constants (unlocked at Town Hall Lv.3; zero buffs). */
export const POND_FISHING_UNLOCK_TH_LEVEL = 3;
export const POND_MAX_FISH = 10;
export const POND_FISH_REGEN_SECONDS = 180; // +1 fish every 3m per pond
export const POND_FISH_CAST_COOLDOWN_SECONDS = 5; // 5s tactile rhythm between casts

/** Frontier Caravan Charter Orders rotation & unlock thresholds (gold-free, XP-free, buff-free). */
export const CHARTER_ROTATION_SECONDS = 21_600; // 6 hours
export const CHARTER_UNLOCK_TH_LEVEL = 3;
export const CHARTER_GRAND_UNLOCK_TH_LEVEL = 4;

/** Daily Seed Wagon arrives every single day during daytime (`Dawn -> Dusk`) with 3 spacious Seed Bundle offers per page across 3 daily pages (9 bundles/day), departing once all 3 pages are skipped or sold out. */
export const MERCHANT_DAILY_VISIT_CHANCE = 1;
export const MERCHANT_MAX_OFFERS = 3;
export const MAX_MERCHANT_BATCHES_PER_DAY = 3;
export const MERCHANT_FAVORABILITY_MIN = 1.08;
export const MERCHANT_FAVORABILITY_MAX = 1.18;

/** Periodic tactile 1-tap Nature Find spawn cadence (`4 minutes`) and strict anti-clutter cap (`4`). */
export const NATURE_FIND_SPAWN_INTERVAL_SECONDS = 240;
export const MAX_ACTIVE_NATURE_FINDS = 4;

export const NATURE_FIND_KINDS: readonly NatureFindKind[] = [
  'WILD_SEEDS',
  'FALLEN_BRANCH',
  'LOOSE_PEBBLES',
];

export const NATURE_FIND_SPECS: Readonly<Record<NatureFindKind, NatureFindSpec>> = {
  WILD_SEEDS: {
    kind: 'WILD_SEEDS',
    displayName: 'Wild Grain Pouch',
    yieldItem: 'SEED_WHEAT',
    isSeed: true,
    baseYield: 1,
    perTownHallBonus: 1,
  },
  FALLEN_BRANCH: {
    kind: 'FALLEN_BRANCH',
    displayName: 'Fallen Timber',
    yieldItem: 'WOOD',
    isSeed: false,
    baseYield: 8,
    perTownHallBonus: 6,
  },
  LOOSE_PEBBLES: {
    kind: 'LOOSE_PEBBLES',
    displayName: 'Loose Fieldstone',
    yieldItem: 'STONE',
    isSeed: false,
    baseYield: 8,
    perTownHallBonus: 6,
  },
};

export function natureFindYieldForTownHall(
  kind: NatureFindKind,
  townHallLevel: number,
): number {
  const spec = NATURE_FIND_SPECS[kind];
  const th = Math.max(1, Math.min(MAX_TOWN_HALL_LEVEL, Math.floor(townHallLevel)));
  if (kind === 'WILD_SEEDS') {
    return th >= 5 ? 2 : 1;
  }
  return spec.baseYield + (th - 1) * spec.perTownHallBonus;
}

/** 45-minute continuous atmospheric Day/Night world clock (`30m` day / `15m` night). */
export const DAY_DURATION_SECONDS = 30 * 60;
export const NIGHT_DURATION_SECONDS = 15 * 60;
export const FULL_DAY_NIGHT_CYCLE_SECONDS =
  DAY_DURATION_SECONDS + NIGHT_DURATION_SECONDS;
export const DAWN_TRANSITION_SECONDS = 120;
export const DUSK_TRANSITION_SECONDS = 120;
export const DEFAULT_START_WORLD_CLOCK_SECONDS = 300;

export const POND_FILL_SECONDS_PER_CELL = 0.375;
export const MIN_POND_FILL_SECONDS = 10;

export const POND_SIZE_SPECS: Readonly<Record<PondSize, PondSizeSpec>> = {
  SMALL: {
    size: 'SMALL',
    displayName: 'Small Pond',
    spawnWeight: 0.58,
    minRadiusWorld: 1.4,
    maxRadiusWorld: 1.68,
    minCells: 18,
    maxCells: 42,
    pantryRationCost: 2,
    fillSeconds: 12,
    duckCount: 1,
    structureBufferCells: 3,
  },
  MEDIUM: {
    size: 'MEDIUM',
    displayName: 'Medium Pond',
    spawnWeight: 0.32,
    minRadiusWorld: 2.05,
    maxRadiusWorld: 2.45,
    minCells: 44,
    maxCells: 84,
    pantryRationCost: 3,
    fillSeconds: 22,
    duckCount: 2,
    structureBufferCells: 4,
  },
  LARGE: {
    size: 'LARGE',
    displayName: 'Large Pond',
    spawnWeight: 0.1,
    minRadiusWorld: 2.9,
    maxRadiusWorld: 3.42,
    minCells: 88,
    maxCells: 165,
    pantryRationCost: 4,
    fillSeconds: 36,
    duckCount: 3,
    structureBufferCells: 5,
  },
};

export const POND_SIZE_LIST: readonly PondSize[] = ['SMALL', 'MEDIUM', 'LARGE'];

export function inferPondSize(
  pond: { readonly size?: PondSize; readonly cells: readonly unknown[] },
): PondSize {
  if (pond.size && Object.hasOwn(POND_SIZE_SPECS, pond.size)) return pond.size;
  return inferPondSizeForCellCount(pond.cells.length);
}

export function inferPondSizeForCellCount(cellCount: number): PondSize {
  if (cellCount >= 86) return 'LARGE';
  if (cellCount >= 43) return 'MEDIUM';
  return 'SMALL';
}

export function pondFillRationCost(
  pond: { readonly size?: PondSize; readonly cells: readonly unknown[] },
): number {
  return POND_SIZE_SPECS[inferPondSize(pond)].pantryRationCost;
}

export function makeTownCost(items: ItemBag = {}): TownCost {
  return { items };
}

export const ZERO_TOWN_COST: TownCost = makeTownCost({});

export function halfRefundForTownCost(cost: TownCost): TownCost {
  const items: Partial<Record<StorableItemId, number>> = {};
  for (const [k, v] of Object.entries(cost.items)) {
    if (v && v > 0) {
      const half = Math.floor(v * 0.5);
      if (half > 0) items[k as StorableItemId] = half;
    }
  }
  return { items };
}

/** Day-1 Frontier Homestead starting supplies (`TH1`). */
export const STARTING_PANTRY_RATIONS = 100;
export const STARTING_INVENTORY: ItemBag = {
  WOOD: 100,
  STONE: 50,
  WHEAT: 18,
  FLOUR: 6,
  BREAD: 2,
};
export const STARTING_SEED_POUCH: SeedPouch = {
  SEED_WHEAT: 5,
};

export const TERRAIN_DISPLAY_NAMES: Readonly<Record<TerrainType, string>> = {
  GRASS: 'Clear Meadow',
  FOREST: 'Dense Forest',
  ROCK: 'Rocky Cliff',
};

export const SECTOR_DISPLAY_NAMES: Readonly<Record<MapSector, string>> = {
  CENTER_TOWN: 'Town Center',
  NORTHWEST_FOREST: 'Northwest Woods',
  NORTHEAST_FOREST: 'Northeast Woods',
  OUTSKIRTS: 'Town Outskirts',
};

// ===========================================================================
// WILD TREES & GROUND OBSTACLES
// ===========================================================================

export const TREE_SPECIES_LIST: readonly TreeSpecies[] = ['OAK', 'PINE', 'BIRCH'];

export const TREE_GROWTH_STAGE_ORDER: readonly TreeGrowthStage[] = [
  'SAPLING',
  'MATURE',
  'ANCIENT',
];

export const TREE_STAGE_SPECS: Readonly<Record<TreeGrowthStage, TreeStageSpec>> = {
  SAPLING: {
    stage: 'SAPLING',
    displayName: 'Sapling',
    nextStage: 'MATURE',
    growthToNextSeconds: 43_200, // 12 real-world hours
    chopSeconds: 5,
    woodYield: 6,
    pantryRationCost: 1,
  },
  MATURE: {
    stage: 'MATURE',
    displayName: 'Mature Tree',
    nextStage: 'ANCIENT',
    growthToNextSeconds: 129_600, // 36 real-world hours (1.5 days)
    chopSeconds: 12,
    woodYield: 16,
    pantryRationCost: 1,
  },
  ANCIENT: {
    stage: 'ANCIENT',
    displayName: 'Ancient Tree',
    nextStage: null,
    growthToNextSeconds: null,
    chopSeconds: 22,
    woodYield: 32,
    pantryRationCost: 2,
  },
};

export const GROUND_OBSTACLE_SPECS: Readonly<
  Record<GroundObstacleKind, GroundObstacleSpec>
> = {
  BRAMBLES: {
    kind: 'BRAMBLES',
    displayName: 'Low Brambles',
    category: 'BRUSH',
    footprintSize: 1,
    clearSeconds: 4,
    yieldItem: 'WOOD',
    yieldAmount: 6,
    pantryRationCost: 1,
  },
  DENSE_SHRUB: {
    kind: 'DENSE_SHRUB',
    displayName: 'Dense Shrub',
    category: 'BRUSH',
    footprintSize: 2,
    clearSeconds: 8,
    yieldItem: 'WOOD',
    yieldAmount: 14,
    pantryRationCost: 1,
  },
  FIELD_STONE: {
    kind: 'FIELD_STONE',
    displayName: 'Small Field Stone',
    category: 'STONE',
    footprintSize: 1,
    clearSeconds: 5,
    yieldItem: 'STONE',
    yieldAmount: 16,
    pantryRationCost: 1,
  },
  MOSSY_BOULDER: {
    kind: 'MOSSY_BOULDER',
    displayName: 'Mossy Boulder',
    category: 'STONE',
    footprintSize: 2,
    clearSeconds: 12,
    yieldItem: 'STONE',
    yieldAmount: 36,
    pantryRationCost: 1,
  },
};

// ===========================================================================
// EXACT 20 FUNCTIONAL BUILDINGS (v1.0 HOMESTEAD ECONOMY, PURE TH1–TH10)
// ===========================================================================

export const BUILDING_DEFINITIONS: Readonly<
  Record<BuildingType, BuildingDefinition>
> = {
  TOWN_HALL: {
    type: 'TOWN_HALL',
    displayName: 'Town Hall',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 1,
    maxLevel: MAX_TOWN_HALL_LEVEL,
    maxWorkers: 0,
    consumesFoodUpkeep: false,
    description:
      'Civic heart of your frontier town. Expands land, unlocks new buildings & crops, raises building caps, and provides base stockpile & Bag capacity.',
    workerRoleTitle: 'Villager',
    blueprint: {
      category: 'CIVIC',
      footprintWidth: 10,
      footprintHeight: 10,
    },
  },
  TOWN_WELL: {
    type: 'TOWN_WELL',
    displayName: 'Town Well',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 1,
    maxLevel: 1,
    maxWorkers: 0,
    consumesFoodUpkeep: false,
    description:
      'Stone-lined frontier well supplying fresh water buckets for your Farm Plots. Move it freely anywhere on your meadow.',
    workerRoleTitle: 'Villager',
    blueprint: {
      category: 'CIVIC',
      footprintWidth: 4,
      footprintHeight: 4,
    },
  },
  COTTAGE: {
    type: 'COTTAGE',
    displayName: 'Cottage',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 1,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 0,
    consumesFoodUpkeep: false,
    description:
      'Cozy thatch cottage that houses villagers so more workshops, farms, and camps can run at once.',
    workerRoleTitle: 'Resident',
    blueprint: {
      category: 'HOUSING',
      footprintWidth: 6,
      footprintHeight: 6,
    },
  },
  FARM_PLOT: {
    type: 'FARM_PLOT',
    displayName: 'Farm Plot',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 1,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Open-air grassy farmland starting with 2 crop beds at Lv.1 and adding +1 new crop bed every upgrade (up to 11 beds at Lv.10). Plant Seeds manually and your Farmer tends & harvests them inside the plot.',
    workerRoleTitle: 'Farmer',
    blueprint: {
      category: 'AGRICULTURE',
      footprintWidth: 8,
      footprintHeight: 8,
    },
  },
  LOGGING_CAMP: {
    type: 'LOGGING_CAMP',
    displayName: 'Logging Camp',
    allowedTerrain: 'FOREST',
    unlockTownHallLevel: 1,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description: 'Continuously harvests raw timber logs from elevated forest rim plots.',
    workerRoleTitle: 'Lumberjack',
    blueprint: {
      category: 'RAW_PRODUCER',
      footprintWidth: 10,
      footprintHeight: 10,
      producesItem: 'WOOD',
    },
  },
  STONE_QUARRY: {
    type: 'STONE_QUARRY',
    displayName: 'Stone Quarry',
    allowedTerrain: 'ROCK',
    unlockTownHallLevel: 1,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description: 'Continuously excavates raw stone from granite cliff rim plots.',
    workerRoleTitle: 'Stone Miner',
    blueprint: {
      category: 'RAW_PRODUCER',
      footprintWidth: 10,
      footprintHeight: 10,
      producesItem: 'STONE',
    },
  },
  WOOD_STORAGE: {
    type: 'WOOD_STORAGE',
    displayName: 'Wood Yard',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 3,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Raises Wood & Milled Lumber storage caps and employs a Wood Hauler.',
    workerRoleTitle: 'Wood Hauler',
    blueprint: {
      category: 'STORAGE',
      footprintWidth: 6,
      footprintHeight: 6,
      storageDepot: 'WOOD',
    },
  },
  STONE_STORAGE: {
    type: 'STONE_STORAGE',
    displayName: 'Stone Yard',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 3,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Raises Stone & Cut Stone storage caps and employs a Stone Hauler.',
    workerRoleTitle: 'Stone Hauler',
    blueprint: {
      category: 'STORAGE',
      footprintWidth: 6,
      footprintHeight: 6,
      storageDepot: 'STONE',
    },
  },
  GRANARY_BARN: {
    type: 'GRANARY_BARN',
    displayName: 'Granary & Barn',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 3,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Raises Wheat, Wool & Cloth storage caps, expands Inventory Bag slots, and employs a Barn Hauler.',
    workerRoleTitle: 'Barn Hauler',
    blueprint: {
      category: 'STORAGE',
      footprintWidth: 6,
      footprintHeight: 6,
      storageDepot: 'GRANARY_BARN',
    },
  },
  CHICKEN_COOP: {
    type: 'CHICKEN_COOP',
    displayName: 'Chicken Coop',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 3,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Pasture-grazed flock of Chickens producing steady Eggs and periodic Chicken Meat. Upgrade to grow your flock.',
    workerRoleTitle: 'Rancher',
    blueprint: {
      category: 'LIVESTOCK',
      footprintWidth: 8,
      footprintHeight: 8,
      livestockSpecies: 'CHICKEN',
    },
  },
  SHEEP_PASTURE: {
    type: 'SHEEP_PASTURE',
    displayName: 'Sheep Pasture',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 3,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Open meadow pasture where grazing Sheep produce steady Wool. Upgrade to expand your flock and yield.',
    workerRoleTitle: 'Shepherd',
    blueprint: {
      category: 'LIVESTOCK',
      footprintWidth: 8,
      footprintHeight: 8,
      livestockSpecies: 'SHEEP',
    },
  },
  COW_PASTURE: {
    type: 'COW_PASTURE',
    displayName: 'Cow Pasture',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 5,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Pasture-grazed Dairy Cows producing steady Milk and periodic Beef. Upgrade to expand your herd.',
    workerRoleTitle: 'Rancher',
    blueprint: {
      category: 'LIVESTOCK',
      footprintWidth: 8,
      footprintHeight: 8,
      livestockSpecies: 'COW',
    },
  },
  PIG_PEN: {
    type: 'PIG_PEN',
    displayName: 'Pig Pen',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 7,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Free-grazing timber pen raising Pigs for steady ongoing Pork. Upgrade to expand your herd.',
    workerRoleTitle: 'Rancher',
    blueprint: {
      category: 'LIVESTOCK',
      footprintWidth: 8,
      footprintHeight: 8,
      livestockSpecies: 'PIG',
    },
  },
  WINDMILL: {
    type: 'WINDMILL',
    displayName: 'Windmill',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 1,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Grinds harvested Wheat into fine Flour for your Bakery and Smokehouse recipes.',
    workerRoleTitle: 'Miller',
    blueprint: {
      category: 'WORKSHOP',
      footprintWidth: 8,
      footprintHeight: 8,
    },
  },
  BAKERY: {
    type: 'BAKERY',
    displayName: 'Bakery',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 1,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: false, // Bakers are exempt!
    description:
      'Bakes Bread, Carrot Cake, Cornbread, Pumpkin Pie, and Grand Feasts to stock your Town Food or trade at the Seed Wagon and Barter Exchange.',
    workerRoleTitle: 'Baker',
    blueprint: {
      category: 'WORKSHOP',
      footprintWidth: 6,
      footprintHeight: 6,
    },
  },
  SMOKEHOUSE: {
    type: 'SMOKEHOUSE',
    displayName: 'Smokehouse',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 5,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: false, // Smokehouse Cooks are exempt!
    description:
      'Cooks Smoked Fish, Roast Chicken, Beef Stew, Hearty Pot Pies, and Smoked Ham for your Town Food or barter trade.',
    workerRoleTitle: 'Cook',
    blueprint: {
      category: 'WORKSHOP',
      footprintWidth: 6,
      footprintHeight: 6,
    },
  },
  DAIRY: {
    type: 'DAIRY',
    displayName: 'Dairy & Creamery',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 5,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description: 'Churns fresh Milk into rich Butter and Aged Cheese.',
    workerRoleTitle: 'Dairyman',
    blueprint: {
      category: 'WORKSHOP',
      footprintWidth: 6,
      footprintHeight: 6,
    },
  },
  LOOM: {
    type: 'LOOM',
    displayName: 'Loom',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 4,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Weaves Wool into Cloth for building upgrades and trade, scaling batch output by level.',
    workerRoleTitle: 'Weaver',
    blueprint: {
      category: 'WORKSHOP',
      footprintWidth: 8,
      footprintHeight: 8,
    },
  },
  SAWMILL: {
    type: 'SAWMILL',
    displayName: 'Sawmill',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 2,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Refines raw Wood into Milled Lumber for building upgrades and trade, scaling batch output by level.',
    workerRoleTitle: 'Sawyer',
    blueprint: {
      category: 'WORKSHOP',
      footprintWidth: 8,
      footprintHeight: 8,
    },
  },
  STONEMASON: {
    type: 'STONEMASON',
    displayName: 'Stonemason',
    allowedTerrain: 'GRASS',
    unlockTownHallLevel: 4,
    maxLevel: MAX_BUILDING_LEVEL,
    maxWorkers: 1,
    consumesFoodUpkeep: true,
    description:
      'Carves raw Stone into Cut Stone for building upgrades and trade, scaling batch output by level.',
    workerRoleTitle: 'Stonemason',
    blueprint: {
      category: 'WORKSHOP',
      footprintWidth: 8,
      footprintHeight: 8,
    },
  },
};

export const ALL_BUILDING_TYPES: readonly BuildingType[] = [
  'TOWN_HALL',
  'TOWN_WELL',
  'COTTAGE',
  'FARM_PLOT',
  'LOGGING_CAMP',
  'STONE_QUARRY',
  'WOOD_STORAGE',
  'STONE_STORAGE',
  'GRANARY_BARN',
  'CHICKEN_COOP',
  'SHEEP_PASTURE',
  'COW_PASTURE',
  'PIG_PEN',
  'WINDMILL',
  'BAKERY',
  'SMOKEHOUSE',
  'DAIRY',
  'LOOM',
  'SAWMILL',
  'STONEMASON',
];

/** Building level at which Farms & Camps unlock a 2nd employee slot (`+50%` speed when both are assigned). */
export const SECOND_WORKER_UNLOCK_LEVEL = 5;

/** Additional production speed multiplier granted by assigning a 2nd villager (`1.0×` -> `1.5×`). */
export const SECOND_WORKER_SPEED_BONUS = 0.5;

export function supportsSecondWorkerSlot(type: BuildingType): boolean {
  return (
    type === 'FARM_PLOT' ||
    type === 'LOGGING_CAMP' ||
    type === 'STONE_QUARRY'
  );
}

export function maxWorkersForBuildingLevel(
  type: BuildingType,
  level: number,
): number {
  const base = BUILDING_DEFINITIONS[type].maxWorkers;
  if (base <= 0) return 0;
  if (
    supportsSecondWorkerSlot(type) &&
    clampLevel(level) >= SECOND_WORKER_UNLOCK_LEVEL
  ) {
    return 2;
  }
  return base;
}

export function buildingProductionSpeedMultiplier(building: {
  readonly type: BuildingType;
  readonly assignedWorkers: number;
}): number {
  if (building.assignedWorkers <= 0) return 0;
  if (supportsSecondWorkerSlot(building.type) && building.assignedWorkers >= 2) {
    return 1 + SECOND_WORKER_SPEED_BONUS * (building.assignedWorkers - 1);
  }
  return 1;
}

export function isStorageBuildingType(type: BuildingType): boolean {
  return (
    type === 'WOOD_STORAGE' ||
    type === 'STONE_STORAGE' ||
    type === 'GRANARY_BARN'
  );
}

export function isRawProducerType(type: BuildingType): boolean {
  return type === 'LOGGING_CAMP' || type === 'STONE_QUARRY';
}

export function isLivestockBuildingType(type: BuildingType): boolean {
  return (
    type === 'CHICKEN_COOP' ||
    type === 'SHEEP_PASTURE' ||
    type === 'COW_PASTURE' ||
    type === 'PIG_PEN'
  );
}

export function isWorkshopBuildingType(type: BuildingType): boolean {
  return (
    type === 'WINDMILL' ||
    type === 'BAKERY' ||
    type === 'SMOKEHOUSE' ||
    type === 'DAIRY' ||
    type === 'LOOM' ||
    type === 'SAWMILL' ||
    type === 'STONEMASON'
  );
}

export function isCollectibleBuildingType(type: BuildingType): boolean {
  return (
    type === 'FARM_PLOT' ||
    isRawProducerType(type) ||
    isLivestockBuildingType(type) ||
    isWorkshopBuildingType(type)
  );
}

export function isRimBuildingType(type: BuildingType): boolean {
  return type === 'LOGGING_CAMP' || type === 'STONE_QUARRY';
}

export function isMacroPlotAlignedBuilding(type: BuildingType): boolean {
  return isRimBuildingType(type);
}

export function isMovableBuildingType(type: BuildingType): boolean {
  return !isRimBuildingType(type);
}

export function isRotatableBuilding(type: BuildingType): boolean {
  return !isMacroPlotAlignedBuilding(type);
}

export function storageDepotForBuildingType(
  type: BuildingType,
): StorageDepotFamily | null {
  return BUILDING_DEFINITIONS[type].blueprint.storageDepot ?? null;
}

export function depotFamilyForBuildingOutput(
  type: BuildingType,
): StorageDepotFamily | null {
  switch (type) {
    case 'LOGGING_CAMP':
    case 'SAWMILL':
      return 'WOOD';
    case 'STONE_QUARRY':
    case 'STONEMASON':
      return 'STONE';
    case 'FARM_PLOT':
    case 'CHICKEN_COOP':
    case 'SHEEP_PASTURE':
    case 'COW_PASTURE':
    case 'PIG_PEN':
    case 'WINDMILL':
    case 'BAKERY':
    case 'SMOKEHOUSE':
    case 'DAIRY':
    case 'LOOM':
      return 'GRANARY_BARN';
    default:
      return null;
  }
}

export function unlockTownHallLevel(type: BuildingType): number {
  return BUILDING_DEFINITIONS[type].unlockTownHallLevel;
}

/**
 * Progressive building count caps across Town Hall levels `TH1..TH10` (indexed `th - 1`).
 * TH1 starts with a tight 3-Cottage homestead (`5` villagers staffing all `5` starter buildings),
 * scaling smoothly so TH2+ max Cottage population always exceeds max jobs with idle Builders.
 */
export const BUILDING_CAPS_BY_TH_LEVEL: Readonly<
  Record<BuildingType, readonly number[]>
> = {
  TOWN_HALL: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  TOWN_WELL: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  COTTAGE: [3, 5, 6, 7, 7, 7, 7, 7, 7, 7],
  FARM_PLOT: [1, 2, 2, 3, 3, 4, 4, 5, 5, 6],
  LOGGING_CAMP: [1, 2, 3, 4, 4, 5, 5, 6, 7, 7],
  STONE_QUARRY: [1, 2, 3, 4, 4, 5, 5, 6, 7, 7],
  WOOD_STORAGE: [0, 0, 1, 1, 2, 2, 2, 3, 3, 3],
  STONE_STORAGE: [0, 0, 1, 1, 2, 2, 2, 3, 3, 3],
  GRANARY_BARN: [0, 0, 1, 1, 2, 2, 2, 3, 3, 3],
  CHICKEN_COOP: [0, 0, 1, 2, 2, 2, 2, 3, 3, 3],
  SHEEP_PASTURE: [0, 0, 1, 2, 2, 2, 3, 4, 4, 5],
  COW_PASTURE: [0, 0, 0, 0, 1, 2, 2, 2, 3, 3],
  PIG_PEN: [0, 0, 0, 0, 0, 0, 1, 2, 2, 3],
  WINDMILL: [1, 1, 1, 2, 2, 2, 2, 3, 3, 3],
  BAKERY: [1, 1, 1, 2, 2, 2, 2, 3, 3, 3],
  SMOKEHOUSE: [0, 0, 0, 0, 1, 2, 2, 2, 3, 3],
  DAIRY: [0, 0, 0, 0, 1, 1, 2, 2, 2, 3],
  LOOM: [0, 0, 0, 1, 2, 2, 3, 3, 3, 3],
  SAWMILL: [0, 1, 1, 1, 2, 2, 2, 3, 3, 3],
  STONEMASON: [0, 0, 0, 1, 2, 2, 2, 3, 3, 3],
};

function clampLevel(level: number, maxLv = MAX_BUILDING_LEVEL): number {
  return Math.max(1, Math.min(maxLv, Math.floor(level)));
}

export interface NextBuildingCapUnlock {
  readonly thLevel: number;
  readonly delta: number;
  readonly nextMax: number;
}

export interface BuildingCapIncrease {
  readonly type: BuildingType;
  readonly delta: number;
  readonly nextMax: number;
  readonly isNewUnlock: boolean;
}

export function maxAllowedBuildingsForType(
  type: BuildingType,
  townHallLevel = 1,
): number {
  const lv = clampLevel(townHallLevel, MAX_TOWN_HALL_LEVEL);
  return BUILDING_CAPS_BY_TH_LEVEL[type][lv - 1] ?? 0;
}

export function nextBuildingCapUnlock(
  type: BuildingType,
  townHallLevel: number,
): NextBuildingCapUnlock | null {
  const curLv = clampLevel(townHallLevel, MAX_TOWN_HALL_LEVEL);
  const curMax = maxAllowedBuildingsForType(type, curLv);
  for (let th = curLv + 1; th <= MAX_TOWN_HALL_LEVEL; th += 1) {
    const nextMax = maxAllowedBuildingsForType(type, th);
    if (nextMax > curMax) {
      return { thLevel: th, delta: nextMax - curMax, nextMax };
    }
  }
  return null;
}

export function getBuildingCapIncreasesAtTownHall(
  targetThLevel: number,
): readonly BuildingCapIncrease[] {
  const lv = Math.floor(targetThLevel);
  if (lv < 2 || lv > MAX_TOWN_HALL_LEVEL) return [];
  const increases: BuildingCapIncrease[] = [];
  for (const type of ALL_BUILDING_TYPES) {
    const prevMax = maxAllowedBuildingsForType(type, lv - 1);
    const nextMax = maxAllowedBuildingsForType(type, lv);
    if (nextMax > prevMax) {
      increases.push({
        type,
        delta: nextMax - prevMax,
        nextMax,
        isNewUnlock: prevMax === 0,
      });
    }
  }
  return increases;
}

// ===========================================================================
// PATHS, BORDERS, GATES, LIGHTING & FURNITURE (11 PLACEABLES)
// ===========================================================================

export const PATH_DEFINITIONS: Readonly<Record<PathType, PathDefinition>> = {
  DIRT_PATH: {
    type: 'DIRT_PATH',
    displayName: 'Dirt Path',
    category: 'PATH',
    unlockTownHallLevel: 1,
    footprintWidth: 2,
    footprintHeight: 2,
    rotatable: false,
    blocksMovement: false,
    isRoad: true,
    connectsAsWall: false,
    emitsNightLight: false,
    speedMultiplier: 1.15,
    cost: makeTownCost({ STONE: 4 }),
  },
  WOOD_FENCE: {
    type: 'WOOD_FENCE',
    displayName: 'Wooden Fence',
    category: 'BORDER',
    unlockTownHallLevel: 1,
    footprintWidth: 1,
    footprintHeight: 1,
    rotatable: false,
    blocksMovement: true,
    isRoad: false,
    connectsAsWall: true,
    emitsNightLight: false,
    speedMultiplier: 1.0,
    cost: makeTownCost({ WOOD: 4 }),
  },
  WOOD_GATE: {
    type: 'WOOD_GATE',
    displayName: 'Wooden Gate',
    category: 'GATE',
    unlockTownHallLevel: 1,
    footprintWidth: 2,
    footprintHeight: 1,
    rotatable: true,
    blocksMovement: false,
    isRoad: false,
    connectsAsWall: true,
    emitsNightLight: false,
    speedMultiplier: 1.0,
    cost: makeTownCost({ WOOD: 12 }),
  },
  WOOD_TORCH: {
    type: 'WOOD_TORCH',
    displayName: 'Wooden Torch',
    category: 'LIGHTING',
    unlockTownHallLevel: 2,
    footprintWidth: 1,
    footprintHeight: 1,
    rotatable: false,
    blocksMovement: true,
    isRoad: false,
    connectsAsWall: false,
    emitsNightLight: true,
    speedMultiplier: 1.0,
    cost: makeTownCost({ WOOD: 16 }),
  },
  TRIMMED_HEDGE: {
    type: 'TRIMMED_HEDGE',
    displayName: 'Trimmed Hedge',
    category: 'BORDER',
    unlockTownHallLevel: 3,
    footprintWidth: 1,
    footprintHeight: 1,
    rotatable: false,
    blocksMovement: true,
    isRoad: false,
    connectsAsWall: true,
    emitsNightLight: false,
    speedMultiplier: 1.0,
    cost: makeTownCost({ WOOD: 4, WHEAT: 4 }),
  },
  STONE_WALL: {
    type: 'STONE_WALL',
    displayName: 'Stone Wall',
    category: 'BORDER',
    unlockTownHallLevel: 3,
    footprintWidth: 1,
    footprintHeight: 1,
    rotatable: false,
    blocksMovement: true,
    isRoad: false,
    connectsAsWall: true,
    emitsNightLight: false,
    speedMultiplier: 1.0,
    cost: makeTownCost({ STONE: 2 }),
  },
  STONE_GATE: {
    type: 'STONE_GATE',
    displayName: 'Stone Gate',
    category: 'GATE',
    unlockTownHallLevel: 3,
    footprintWidth: 2,
    footprintHeight: 1,
    rotatable: true,
    blocksMovement: false,
    isRoad: false,
    connectsAsWall: true,
    emitsNightLight: false,
    speedMultiplier: 1.0,
    cost: makeTownCost({ STONE: 8, WOOD: 8 }),
  },
  COBBLE_PATH: {
    type: 'COBBLE_PATH',
    displayName: 'Stone Path',
    category: 'PATH',
    unlockTownHallLevel: 4,
    footprintWidth: 2,
    footprintHeight: 2,
    rotatable: false,
    blocksMovement: false,
    isRoad: true,
    connectsAsWall: false,
    emitsNightLight: false,
    speedMultiplier: 1.25,
    cost: makeTownCost({ STONE: 20 }),
  },
  WOOD_BENCH: {
    type: 'WOOD_BENCH',
    displayName: 'Wooden Bench',
    category: 'FURNITURE',
    unlockTownHallLevel: 5,
    footprintWidth: 2,
    footprintHeight: 1,
    rotatable: true,
    blocksMovement: true,
    isRoad: false,
    connectsAsWall: false,
    emitsNightLight: false,
    speedMultiplier: 1.0,
    cost: makeTownCost({ MILLED_LUMBER: 4, WOOL: 2 }),
  },
  STONE_ARCH_GATE: {
    type: 'STONE_ARCH_GATE',
    displayName: 'Arched Stone Gate',
    category: 'GATE',
    unlockTownHallLevel: 5,
    footprintWidth: 2,
    footprintHeight: 1,
    rotatable: true,
    blocksMovement: false,
    isRoad: false,
    connectsAsWall: true,
    emitsNightLight: false,
    speedMultiplier: 1.0,
    cost: makeTownCost({ STONE: 12, WOOD: 8 }),
  },
  STREET_LAMP: {
    type: 'STREET_LAMP',
    displayName: 'Street Lamp',
    category: 'LIGHTING',
    unlockTownHallLevel: 6,
    footprintWidth: 1,
    footprintHeight: 1,
    rotatable: false,
    blocksMovement: true,
    isRoad: false,
    connectsAsWall: false,
    emitsNightLight: true,
    speedMultiplier: 1.0,
    cost: makeTownCost({ CUT_STONE: 4, MILLED_LUMBER: 4 }),
  },
};

export const ALL_PATH_TYPES: readonly PathType[] = [
  'DIRT_PATH',
  'WOOD_FENCE',
  'WOOD_GATE',
  'WOOD_TORCH',
  'TRIMMED_HEDGE',
  'STONE_WALL',
  'STONE_GATE',
  'COBBLE_PATH',
  'WOOD_BENCH',
  'STONE_ARCH_GATE',
  'STREET_LAMP',
];

// ===========================================================================
// COTTAGE RESIDENTS, DIRECT PER-MATERIAL UNIT CAPS & HAULER CARRY UNITS
// ===========================================================================

const COTTAGE_RESIDENTS_TABLE: readonly number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
];

export function residentCapacityForCottageLevel(level: number): number {
  return COTTAGE_RESIDENTS_TABLE[clampLevel(level)] ?? 10;
}

export function residentCapacityForBuilding(
  type: BuildingType,
  level: number,
): number {
  if (type === 'TOWN_HALL') return TOWN_HALL_STARTER_RESIDENTS;
  if (type === 'COTTAGE') return residentCapacityForCottageLevel(level);
  return 0;
}

/**
 * Town Hall base per-material unit caps (`TH1..TH10`, zero weight math).
 * Starter villages (`TH1–TH2`) derive their full stockpile cap here; at `TH3+`
 * Town Hall's base scales modestly so Wood Yards, Stone Yards & Granary Barns provide the bulk.
 */
const TH_BASE_MATERIAL_CAPS: Readonly<Record<CoreMaterialId, readonly number[]>> = {
  WOOD:          [0, 450, 850, 1_150, 1_500, 2_000, 2_600, 3_400, 4_300, 5_400, 6_600],
  STONE:         [0, 360, 700, 1_000, 1_350, 1_800, 2_300, 3_000, 3_800, 4_800, 5_900],
  WHEAT:         [0, 150, 260,   340,   420,   520,   650,   800,   980, 1_200, 1_450],
  MILLED_LUMBER: [0,  60, 160,   220,   300,   400,   520,   680,   860, 1_080, 1_350],
  WOOL:          [0,  20,  30,    55,    75,    95,   125,   160,   200,   250,   310],
  CUT_STONE:     [0,  40,  80,   160,   240,   320,   430,   560,   720,   900, 1_120],
  WOVEN_CLOTH:   [0,  15,  20,    35,    50,    65,    85,   110,   140,   175,   220],
};

/** Direct per-material unit cap bonuses contributed by Storage Buildings (`Lv.1..10`). */
const WOOD_YARD_BONUS_WOOD: readonly number[] = [
  0, 600, 1_150, 2_000, 3_400, 5_200, 8_600, 12_800, 18_400, 25_800, 34_000,
];
const WOOD_YARD_BONUS_LUMBER: readonly number[] = [
  0, 220, 420, 760, 1_350, 2_200, 3_450, 5_200, 7_500, 10_400, 14_000,
];
const STONE_YARD_BONUS_STONE: readonly number[] = [
  0, 550, 1_050, 1_850, 3_100, 4_700, 7_700, 11_400, 16_400, 23_000, 30_500,
];
const STONE_YARD_BONUS_CUT_STONE: readonly number[] = [
  0, 200, 380, 680, 1_200, 1_950, 3_150, 4_700, 6_800, 9_500, 12_800,
];
const BARN_BONUS_WHEAT: readonly number[] = [
  0, 240, 450, 780, 1_250, 1_900, 2_900, 4_200, 5_900, 8_100, 10_800,
];
const BARN_BONUS_WOOL: readonly number[] = [
  0, 65, 125, 220, 360, 560, 860, 1_280, 1_800, 2_500, 3_350,
];
const BARN_BONUS_CLOTH: readonly number[] = [
  0, 40, 75, 130, 210, 330, 510, 760, 1_080, 1_500, 2_000,
];
/** Extra RPG Inventory Bag slots granted per operational Granary & Barn (`Lv.1..10`). */
const BARN_BONUS_INVENTORY_SLOTS: readonly number[] = [
  0, 2, 3, 4, 4, 5, 5, 6, 6, 7, 8,
];

/** Unit-based Hauler carry capacity per trip (`Lv.1..10`). */
const HAULER_CARRY_UNITS_TABLE: readonly number[] = [
  0, 8, 12, 18, 26, 36, 48, 64, 82, 104, 130,
];

export function townHallBaseMaterialCapsForLevel(level: number): CoreMaterialCaps {
  const lv = clampLevel(level, MAX_TOWN_HALL_LEVEL);
  return {
    WOOD: TH_BASE_MATERIAL_CAPS.WOOD[lv] ?? 3_100,
    STONE: TH_BASE_MATERIAL_CAPS.STONE[lv] ?? 2_900,
    WHEAT: TH_BASE_MATERIAL_CAPS.WHEAT[lv] ?? 900,
    MILLED_LUMBER: TH_BASE_MATERIAL_CAPS.MILLED_LUMBER[lv] ?? 700,
    WOOL: TH_BASE_MATERIAL_CAPS.WOOL[lv] ?? 175,
    CUT_STONE: TH_BASE_MATERIAL_CAPS.CUT_STONE[lv] ?? 620,
    WOVEN_CLOTH: TH_BASE_MATERIAL_CAPS.WOVEN_CLOTH[lv] ?? 130,
  };
}

export function storageMaterialBonusForBuilding(
  type: BuildingType,
  level: number,
): Readonly<Partial<CoreMaterialCaps>> {
  const lv = clampLevel(level);
  if (type === 'WOOD_STORAGE') {
    return {
      WOOD: WOOD_YARD_BONUS_WOOD[lv] ?? 20_500,
      MILLED_LUMBER: WOOD_YARD_BONUS_LUMBER[lv] ?? 8_400,
    };
  }
  if (type === 'STONE_STORAGE') {
    return {
      STONE: STONE_YARD_BONUS_STONE[lv] ?? 18_500,
      CUT_STONE: STONE_YARD_BONUS_CUT_STONE[lv] ?? 7_700,
    };
  }
  if (type === 'GRANARY_BARN') {
    return {
      WHEAT: BARN_BONUS_WHEAT[lv] ?? 6_700,
      WOOL: BARN_BONUS_WOOL[lv] ?? 2_050,
      WOVEN_CLOTH: BARN_BONUS_CLOTH[lv] ?? 1_200,
    };
  }
  return {};
}

export function barnInventorySlotBonusForLevel(level: number): number {
  return BARN_BONUS_INVENTORY_SLOTS[clampLevel(level)] ?? 8;
}

export function haulerCarryUnitsForBuilding(
  type: BuildingType,
  level: number,
): number {
  if (!isStorageBuildingType(type)) return 0;
  return HAULER_CARRY_UNITS_TABLE[clampLevel(level)] ?? 130;
}

// ===========================================================================
// RIM RAW PRODUCERS (`LOGGING_CAMP` & `STONE_QUARRY`) & BUILDING LOCAL UNIT CAPS
// ===========================================================================

const RIM_CYCLE_OUTPUT_TABLE: readonly number[] = [
  0, 2, 3, 4, 6, 8, 11, 15, 20, 26, 34,
];

/** Local output crate unit cap on Rim Raw Producers (`LOGGING_CAMP`, `STONE_QUARRY`, `Lv.1..10`). */
const BUILDING_LOCAL_UNIT_CAP_RAW: readonly number[] = [
  0, 120, 210, 340, 520, 760, 1_080, 1_500, 2_050, 2_750, 3_600,
];

/** Local output crate unit cap on Homestead Farms, Livestock & Workshops (`Lv.1..10`). */
const BUILDING_LOCAL_UNIT_CAP_HOMESTEAD: readonly number[] = [
  0, 90, 130, 180, 240, 310, 390, 480, 580, 690, 820,
];

export function rimProductionCycleSeconds(): number {
  return 60;
}

export function rimOutputPerCycleForLevel(level: number): number {
  return RIM_CYCLE_OUTPUT_TABLE[clampLevel(level)] ?? 34;
}

export function rimOutputPerHourForLevel(level: number): number {
  return rimOutputPerCycleForLevel(level) * 60;
}

export function maxLocalUnitCapacityForBuilding(
  type: BuildingType,
  level: number,
): number {
  if (!isCollectibleBuildingType(type)) return 0;
  const lv = clampLevel(level);
  if (isRawProducerType(type)) {
    return BUILDING_LOCAL_UNIT_CAP_RAW[lv] ?? 3_600;
  }
  return BUILDING_LOCAL_UNIT_CAP_HOMESTEAD[lv] ?? 760;
}

export function itemDisplayName(id: StorableItemId): string {
  return ITEM_DEFINITIONS[id].displayName;
}

// ===========================================================================
// INITIAL BUILD COSTS, TH1–TH10 UPGRADE COSTS & REGULAR UPGRADE CURVES
// ===========================================================================

export const INITIAL_BUILD_COSTS: Readonly<Record<BuildingType, TownCost>> = {
  TOWN_HALL: makeTownCost({ WOOD: 360, STONE: 260, WHEAT: 90 }),
  TOWN_WELL: ZERO_TOWN_COST,
  // TH1 Starters
  COTTAGE: makeTownCost({ WOOD: 20, STONE: 5, WHEAT: 10 }),
  FARM_PLOT: makeTownCost({ WOOD: 15, STONE: 5 }),
  LOGGING_CAMP: makeTownCost({ WOOD: 25, STONE: 10 }),
  STONE_QUARRY: makeTownCost({ WOOD: 20, STONE: 20 }),
  WINDMILL: makeTownCost({ WOOD: 25, STONE: 15 }),
  BAKERY: makeTownCost({ WOOD: 20, STONE: 15 }),
  // TH2
  SAWMILL: makeTownCost({ WOOD: 140, STONE: 90 }),
  // TH3
  CHICKEN_COOP: makeTownCost({ WOOD: 200, STONE: 110, WHEAT: 25, MILLED_LUMBER: 15 }),
  STONE_STORAGE: makeTownCost({ WOOD: 210, STONE: 150, MILLED_LUMBER: 20 }),
  GRANARY_BARN: makeTownCost({ WOOD: 220, STONE: 130, WHEAT: 30, MILLED_LUMBER: 20 }),
  WOOD_STORAGE: makeTownCost({ WOOD: 240, STONE: 120, MILLED_LUMBER: 20 }),
  SHEEP_PASTURE: makeTownCost({ WOOD: 260, STONE: 150, WHEAT: 40, MILLED_LUMBER: 25 }),
  // TH4
  LOOM: makeTownCost({ WOOD: 450, STONE: 320, MILLED_LUMBER: 60, WOOL: 16 }),
  STONEMASON: makeTownCost({ WOOD: 500, STONE: 580, MILLED_LUMBER: 80 }),
  // TH5
  SMOKEHOUSE: makeTownCost({ WOOD: 850, STONE: 700, MILLED_LUMBER: 140, CUT_STONE: 90 }),
  DAIRY: makeTownCost({ WOOD: 900, STONE: 780, MILLED_LUMBER: 150, CUT_STONE: 110 }),
  COW_PASTURE: makeTownCost({ WOOD: 950, STONE: 720, WHEAT: 80, MILLED_LUMBER: 160, WOOL: 18 }),
  // TH7
  PIG_PEN: makeTownCost({ WOOD: 2_200, STONE: 1_800, WHEAT: 160, MILLED_LUMBER: 420, CUT_STONE: 320 }),
};

export function buildCostFor(type: BuildingType): TownCost {
  return INITIAL_BUILD_COSTS[type];
}

export const TOWN_HALL_UPGRADE_COSTS: Readonly<Record<number, TownCost>> = {
  2: makeTownCost({ WOOD: 360, STONE: 260, WHEAT: 90 }),
  3: makeTownCost({ WOOD: 700, STONE: 560, WHEAT: 180, MILLED_LUMBER: 90 }),
  4: makeTownCost({
    WOOD: 1_800,
    STONE: 1_550,
    WHEAT: 310,
    MILLED_LUMBER: 340,
    WOOL: 90,
  }),
  5: makeTownCost({
    WOOD: 2_800,
    STONE: 2_400,
    WHEAT: 360,
    MILLED_LUMBER: 650,
    CUT_STONE: 480,
    WOOL: 140,
    WOVEN_CLOTH: 50,
    EGG: 16,
    CARROT_CAKE: 4,
  }),
  6: makeTownCost({
    WOOD: 5_200,
    STONE: 4_600,
    WHEAT: 430,
    MILLED_LUMBER: 1_400,
    CUT_STONE: 1_150,
    WOOL: 260,
    WOVEN_CLOTH: 120,
    CHEESE: 6,
    SMOKED_FISH: 8,
  }),
  7: makeTownCost({
    WOOD: 8_500,
    STONE: 7_500,
    WHEAT: 500,
    MILLED_LUMBER: 2_400,
    CUT_STONE: 2_000,
    WOOL: 420,
    WOVEN_CLOTH: 210,
    BEEF_STEW: 7,
    PUMPKIN_PIE: 5,
  }),
  8: makeTownCost({
    WOOD: 13_000,
    STONE: 11_500,
    WHEAT: 600,
    MILLED_LUMBER: 3_800,
    CUT_STONE: 3_200,
    WOOL: 650,
    WOVEN_CLOTH: 340,
    SMOKED_HAM: 6,
    HEARTY_POT_PIE: 7,
  }),
  9: makeTownCost({
    WOOD: 19_500,
    STONE: 17_000,
    WHEAT: 700,
    MILLED_LUMBER: 5_800,
    CUT_STONE: 5_000,
    WOOL: 980,
    WOVEN_CLOTH: 700,
    GRAND_FEAST: 8,
    CHEESE: 16,
  }),
  10: makeTownCost({
    WOOD: 28_000,
    STONE: 24_500,
    WHEAT: 820,
    MILLED_LUMBER: 8_500,
    CUT_STONE: 7_500,
    WOOL: 1_400,
    WOVEN_CLOTH: 1_050,
    GRAND_FEAST: 14,
    SMOKED_HAM: 16,
  }),
};

interface RegularUpgradeBand {
  readonly wood: number;
  readonly stone: number;
  readonly wheat: number;
  readonly lumber: number;
  readonly cutStone: number;
  readonly wool: number;
  readonly cloth: number;
}

const REGULAR_UPGRADE_BANDS: Readonly<Record<number, RegularUpgradeBand>> = {
  2: { wood: 140, stone: 95, wheat: 20, lumber: 0, cutStone: 0, wool: 0, cloth: 0 },
  3: { wood: 340, stone: 250, wheat: 35, lumber: 35, cutStone: 0, wool: 0, cloth: 0 },
  4: { wood: 680, stone: 540, wheat: 55, lumber: 90, cutStone: 0, wool: 14, cloth: 0 },
  5: { wood: 1_150, stone: 980, wheat: 80, lumber: 160, cutStone: 110, wool: 22, cloth: 8 },
  6: { wood: 1_850, stone: 1_600, wheat: 110, lumber: 320, cutStone: 260, wool: 34, cloth: 14 },
  7: { wood: 2_800, stone: 2_450, wheat: 145, lumber: 560, cutStone: 480, wool: 52, cloth: 24 },
  8: { wood: 4_200, stone: 3_700, wheat: 185, lumber: 920, cutStone: 820, wool: 76, cloth: 36 },
  9: { wood: 6_200, stone: 5_500, wheat: 230, lumber: 1_450, cutStone: 1_300, wool: 110, cloth: 56 },
  10: { wood: 9_000, stone: 8_000, wheat: 280, lumber: 2_200, cutStone: 2_000, wool: 160, cloth: 85 },
};

export function upgradeCostForTypeAndLevel(
  type: BuildingType,
  currentLevel: number,
): TownCost | null {
  if (type === 'TOWN_WELL') return null;
  const maxLv = BUILDING_DEFINITIONS[type].maxLevel;
  if (currentLevel >= maxLv) return null;
  const targetLevel = currentLevel + 1;
  if (type === 'TOWN_HALL') {
    return TOWN_HALL_UPGRADE_COSTS[targetLevel] ?? null;
  }
  const b = REGULAR_UPGRADE_BANDS[targetLevel];
  if (!b) return null;

  // Theme-weighted multipliers keeping every building affordable and varied on the 7 Core Materials
  let wMult = 1.0;
  let sMult = 1.0;
  let whMult = 0.0;
  let lMult = 1.0;
  let cMult = 1.0;
  let woolMult = 1.0;
  let clothMult = 1.0;
  if (type === 'LOGGING_CAMP' || type === 'WOOD_STORAGE' || type === 'SAWMILL') {
    wMult = 1.18;
    sMult = 0.82;
    lMult = 1.2;
    cMult = 0.8;
    woolMult = 0.6;
    clothMult = 0.5;
  } else if (type === 'STONE_QUARRY' || type === 'STONE_STORAGE') {
    wMult = 1.18;
    sMult = 0.82;
    woolMult = 0.6;
    clothMult = 0.5;
  } else if (type === 'STONEMASON') {
    wMult = 0.82;
    sMult = 1.2;
    lMult = 0.8;
    cMult = 1.2;
    woolMult = 0.6;
    clothMult = 0.5;
  } else if (type === 'COTTAGE') {
    whMult = 1.0;
    woolMult = 1.3;
    clothMult = 1.35;
  } else if (isLivestockBuildingType(type)) {
    whMult = 1.0;
    if (type === 'SHEEP_PASTURE') {
      woolMult = 1.3;
      clothMult = 1.35;
    }
  } else if (type === 'LOOM') {
    woolMult = 1.3;
    clothMult = 1.35;
  }

  const items: Partial<Record<StorableItemId, number>> = {
    WOOD: Math.round((b.wood * wMult) / 5) * 5,
    STONE: Math.round((b.stone * sMult) / 5) * 5,
  };
  if (b.wheat > 0 && whMult > 0) {
    items.WHEAT = Math.max(5, Math.round((b.wheat * whMult) / 5) * 5);
  }
  if (b.lumber > 0) items.MILLED_LUMBER = Math.round((b.lumber * lMult) / 5) * 5;
  if (b.cutStone > 0) items.CUT_STONE = Math.round((b.cutStone * cMult) / 5) * 5;
  if (b.wool > 0) items.WOOL = Math.max(4, Math.round((b.wool * woolMult) / 2) * 2);
  if (b.cloth > 0) items.WOVEN_CLOTH = Math.max(2, Math.round(b.cloth * clothMult));

  return makeTownCost(items);
}

/** Total cumulative materials invested into a building (for 50% demolish refund). */
export function cumulativeInvestmentForBuilding(
  type: BuildingType,
  level: number,
  isUpgrading = false,
): TownCost {
  const base = buildCostFor(type);
  const items: Partial<Record<StorableItemId, number>> = { ...base.items };

  const lastPaidLevel = isUpgrading ? level + 1 : level;
  for (let lv = 1; lv < lastPaidLevel; lv += 1) {
    const up = upgradeCostForTypeAndLevel(type, lv);
    if (!up) break;
    for (const [k, v] of Object.entries(up.items)) {
      if (v && v > 0) {
        const id = k as StorableItemId;
        items[id] = (items[id] ?? 0) + v;
      }
    }
  }
  return { items };
}

// ===========================================================================
// CONSTRUCTION & UPGRADE TIMERS
// ===========================================================================

export function initialConstructionSecondsFor(type: BuildingType): number {
  switch (type) {
    case 'COTTAGE':
    case 'FARM_PLOT':
    case 'LOGGING_CAMP':
      return 15;
    case 'STONE_QUARRY':
    case 'BAKERY':
    case 'WINDMILL':
      return 20;
    case 'WOOD_STORAGE':
    case 'STONE_STORAGE':
    case 'GRANARY_BARN':
      return 45;
    case 'CHICKEN_COOP':
      return 60;
    case 'SAWMILL':
    case 'SHEEP_PASTURE':
      return 120;
    case 'STONEMASON':
    case 'LOOM':
      return 240;
    case 'SMOKEHOUSE':
    case 'COW_PASTURE':
    case 'DAIRY':
      return 360;
    case 'PIG_PEN':
      return 480;
    case 'TOWN_HALL':
      return 600;
    case 'TOWN_WELL':
      return 0;
  }
}

const TH_UPGRADE_SECONDS: Readonly<Record<number, number>> = {
  2: 360, // 6m
  3: 1_800, // 30m
  4: 5_400, // 1h 30m
  5: 10_800, // 3h
  6: 16_200, // 4h 30m
  7: 21_600, // 6h
  8: 28_800, // 8h
  9: 36_000, // 10h
  10: 43_200, // 12h
};

const PRODUCER_COTTAGE_UPGRADE_SECONDS: Readonly<Record<number, number>> = {
  2: 300,
  3: 1_200,
  4: 2_700,
  5: 5_400,
  6: 9_000,
  7: 12_600,
  8: 16_200,
  9: 21_600,
  10: 28_800,
};

const STORAGE_WORKSHOP_UPGRADE_SECONDS: Readonly<Record<number, number>> = {
  2: 600,
  3: 2_100,
  4: 4_500,
  5: 7_200,
  6: 11_700,
  7: 16_200,
  8: 21_600,
  9: 27_000,
  10: 36_000,
};

export function upgradeTimeSecondsFor(
  type: BuildingType,
  targetLevel: number,
): number {
  const lv = clampLevel(targetLevel, MAX_TOWN_HALL_LEVEL);
  if (type === 'TOWN_HALL') {
    return TH_UPGRADE_SECONDS[lv] ?? 43_200;
  }
  if (isStorageBuildingType(type) || isWorkshopBuildingType(type)) {
    return STORAGE_WORKSHOP_UPGRADE_SECONDS[lv] ?? 36_000;
  }
  return PRODUCER_COTTAGE_UPGRADE_SECONDS[lv] ?? 28_800;
}
