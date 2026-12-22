/**
 * Trade Frontier v1.0 — Pure Deterministic Homestead Simulation Engine.
 * Zero Three.js / DOM / Node dependencies (shared verbatim by Client & Cloudflare Worker).
 */

import {
  extractMerchantTownContext,
  rollNatureFindSpawn,
  stepCharterBoardForClock,
  stepTravelingMerchantForClock,
  sweepNatureFindsInRect,
} from './activePlay';
import type { JobArrivalKind, TileBatchOperation } from './apiTypes';
import {
  BUILD_COMPLETION_HUNGER_EFFORT_SECONDS,
  BUILDING_DEFINITIONS,
  CELL_WORLD_SIZE,
  CONTINUOUS_JOB_HUNGER_INTERVAL_SECONDS,
  DAY_DURATION_SECONDS,
  FARMER_WATER_SPEED_EMPTY,
  FARMER_WATER_SPEED_LADEN,
  FULL_DAY_NIGHT_CYCLE_SECONDS,
  GROUND_OBSTACLE_SPECS,
  HAULER_ACTION_PAUSE_SECONDS,
  HAULER_SPEED_EMPTY,
  HAULER_SPEED_LADEN,
  LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS,
  MAX_ACTIVE_NATURE_FINDS,
  MAX_TOWN_FOOD_RATIONS,
  MAX_WELL_FED_TOWN_FOOD_RATIONS,
  MIN_HAULER_LEG_SECONDS,
  NATURE_FIND_SPAWN_INTERVAL_SECONDS,
  OFFLINE_WINDOW_THRESHOLD_MS,
  PATH_DEFINITIONS,
  POND_FISH_REGEN_SECONDS,
  POND_MAX_FISH,
  POND_SIZE_SPECS,
  SUBDIVISIONS_PER_PLOT,
  TERRAIN_DISPLAY_NAMES,
  TREE_REGROWTH_INTERVAL_SECONDS,
  TREE_STAGE_SPECS,
  UPGRADE_COMPLETION_HUNGER_EFFORT_SECONDS,
  WATER_BARREL_POUR_PAUSE_SECONDS,
  WATER_WELL_FILL_PAUSE_SECONDS,
  barnInventorySlotBonusForLevel,
  buildCostFor,
  buildingProductionSpeedMultiplier,
  calculateResidentCapacity,
  cropHarvestEffortSeconds,
  cumulativeInvestmentForBuilding,
  depotFamilyForBuildingOutput,
  describeMealNourishmentForTown,
  describeTownAppetite,
  effectiveHungerEffortIntervalSeconds,
  effectiveMealAppetiteGain,
  effectiveTownStomachScale,
  halfRefundForTownCost,
  haulerCarryUnitsForBuilding,
  inferPondSize,
  initialConstructionSecondsFor,
  isCollectibleBuildingType,
  isLivestockBuildingType,
  isMacroPlotAlignedBuilding,
  isMovableBuildingType,
  isRawProducerType,
  isRotatableBuilding,
  isStorageBuildingType,
  isWorkshopBuildingType,
  maxAllowedBuildingsForType,
  maxLocalUnitCapacityForBuilding,
  maxWorkersForBuildingLevel,
  nextBuildingCapUnlock,
  pondFillRationCost,
  rimOutputPerCycleForLevel,
  rimProductionCycleSeconds,
  storageDepotForBuildingType,
  storageMaterialBonusForBuilding,
  townHallBaseMaterialCapsForLevel,
  unlockTownHallLevel,
  upgradeCostForTypeAndLevel,
  upgradeTimeSecondsFor,
  workshopCraftEffortSeconds,
} from './constants';
import {
  buildingFootprintHeight,
  buildingFootprintWidth,
  computeMapMicroBounds,
  footprintHeightFor,
  footprintWidthFor,
  pathKey,
} from './coords';
import {
  FARM_WATER_BUCKET_AMOUNT,
  createEmptyFarmBeds,
  expandFarmBedsForLevel,
  farmMaxWaterForLevel,
  farmPlotYieldPerBedForLevel,
  farmWaterRefillThreshold,
  rollHybridSeedReturn,
  seedWaterCost,
  type FarmBedState,
} from './farming';
import {
  ALL_CORE_MATERIAL_IDS,
  ALL_SEED_IDS,
  ITEM_DEFINITIONS,
  SEED_DEFINITIONS,
  SEED_POUCH_MAX_PER_VARIETY,
  SEED_SORT_RANK,
  STORABLE_ITEM_SORT_RANK,
  addCoreMaterialClamped,
  addItemToBagUnclamped,
  addItemsToBagUnclamped,
  addSeedToPouch,
  canAddItemBagWithinCaps,
  canAffordItemBag,
  computeBagUnitCount,
  countUsedRpgInventorySlots,
  getItemCount,
  getSeedCount,
  isCoreMaterialId,
  isRpgInventoryFoodItem,
  isSeedUnlockedForTownHall,
  isValidSeedItemId,
  isValidStorableItemId,
  maxAddableToRpgInventory,
  maxAddableWithUsedSlots,
  rpgInventorySlotCapForTownHall,
  rpgInventoryStackSizeFor,
  rpgSlotDeltaForQtyChange,
  subtractItemBag,
  subtractSeedFromPouch,
  type CoreMaterialCaps,
  type CoreMaterialId,
  type ItemBag,
  type MutableItemBag,
  type MutableSeedPouch,
  type SeedItemId,
  type SeedPouch,
  type StorableItemId,
  type StorageDepotFamily,
} from './items';
import {
  LIVESTOCK_SPECS,
  createInitialLivestockPen,
  createStarterLivestockPen,
  primaryYieldPerCycleForLevel,
  secondaryYieldPerTriggerForLevel,
} from './livestock';
import {
  TOWN_WELL_START_MICRO_COL,
  TOWN_WELL_START_MICRO_ROW,
  expandTownMapForLevel,
  isOuterRimCoord,
  rollOutskirtsNaturalRegrowth,
} from './mapGenerator';
import {
  buildWalkabilityGrid,
  canPlacePath,
  computeHaulerLegPlanWithGrid,
  computePathTravelSecondsInGrid,
  findBuildingPickupCoordInGrid,
  findMicroPathToGoalsInGrid,
  findMicroPathWithGrid,
  getBuildingAtMicro,
  getPathAt,
  getPondAtMicro,
  getResolvedPathAt,
  getTileAt,
  isCellOccupiedByBuilding,
  isCellOccupiedByWildObstacle,
  isTwoByOnePathType,
  isTwoByTwoPathType,
  isValidGridCoordInt,
  isWalkableInGrid,
  markWalkabilityGridRectBlocked,
  pathFootprintHeight,
  pathFootprintWidth,
  resolvePathRotation,
  snapRoadCoord,
  type ApproachCandidate,
  type WalkabilityGrid,
} from './pathfinding';
import {
  DEFAULT_STANDING_RECIPE_BY_WORKSHOP,
  WORKSHOP_RECIPES,
  getScaledWorkshopRecipe,
  isValidWorkshopRecipeId,
  workshopQueueCapacityForLevel,
  type WorkshopBuildingType,
  type WorkshopRecipeId,
} from './recipes';
import { advanceWorldClock, normalizeCycleSeconds } from './worldClock';
import type {
  ActionFailureCode,
  BuildingType,
  CraftQueueSlot,
  EngineActionFailure,
  EngineActionResult,
  EngineActionSuccess,
  GridCoord,
  GridTile,
  GroundObstacle,
  HaulerDropoffEvent,
  HaulerTripState,
  NaturalPond,
  NatureFind,
  ObstacleClearingJob,
  OfflineEarningsReport,
  PathType,
  PlacedBuilding,
  PlacementCellStatus,
  PlacementPreviewState,
  ProductionRatesPerHour,
  TownCost,
  TownState,
  TravelingMerchantState,
  WaterFetchTripState,
  WildTree,
} from './types';

function fail(code: ActionFailureCode, message: string): EngineActionFailure {
  return { ok: false, code, message };
}

function succeed(
  newState: TownState,
  message: string,
  extra?: {
    readonly offlineReport?: OfflineEarningsReport;
    readonly haulerDropoffs?: readonly HaulerDropoffEvent[];
  },
): EngineActionSuccess {
  return {
    ok: true,
    newState,
    message,
    ...(extra?.offlineReport ? { offlineReport: extra.offlineReport } : {}),
    ...(extra?.haulerDropoffs && extra.haulerDropoffs.length > 0
      ? { haulerDropoffs: extra.haulerDropoffs }
      : {}),
  };
}

export {
  MAX_WELL_FED_TOWN_FOOD_RATIONS,
  calculateResidentCapacity,
  describeMealNourishmentForTown,
  effectiveHungerEffortIntervalSeconds,
  effectiveMealAppetiteGain,
  effectiveTownStomachScale,
};

// ===========================================================================
// COST & CAPACITY QUERIES
// ===========================================================================

export function canAffordTownCost(state: TownState, cost: TownCost): boolean {
  return canAffordItemBag(state.inventory, cost.items);
}

export function deductTownCost(state: TownState, cost: TownCost): TownState {
  return {
    ...state,
    inventory: subtractItemBag(state.inventory, cost.items),
  };
}

export function getTownHallLevel(state: TownState): number {
  const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')?.building;
  return th ? th.level : 1;
}

export function buildingStageDisplayName(building: PlacedBuilding): string {
  if (building.type === 'TOWN_HALL') {
    return `Town Hall Lv.${building.level}`;
  }
  return building.customName.trim() || BUILDING_DEFINITIONS[building.type].displayName;
}

export function buildingMaxWorkers(
  building: Pick<PlacedBuilding, 'type' | 'level'>,
): number {
  return maxWorkersForBuildingLevel(building.type, building.level);
}

export function isBuildingOperational(
  building: Pick<PlacedBuilding, 'isUnderConstruction' | 'isUpgrading'>,
): boolean {
  return !building.isUnderConstruction;
}

export function buildingStoredUnits(building: Pick<PlacedBuilding, 'storedItems'>): number {
  return computeBagUnitCount(building.storedItems);
}

export function buildingMaxLocalUnits(building: Pick<PlacedBuilding, 'type' | 'level'>): number {
  return maxLocalUnitCapacityForBuilding(building.type, building.level);
}

export function isBuildingStorageFull(
  building: Pick<PlacedBuilding, 'type' | 'level' | 'storedItems'>,
): boolean {
  const cap = buildingMaxLocalUnits(building);
  if (cap <= 0) return false;
  return buildingStoredUnits(building) >= cap;
}

/**
 * Zero-loss safety helper: returns any carried `TO_DROPOFF` cargo (items and harvested seeds)
 * from a Storage Depot back to its source producer's crate (or directly into `state.inventory` /
 * `state.seedPouch` unclamped if the producer no longer exists) before clearing `haulerTrip`.
 */
function returnHaulerCargoSafely(
  state: TownState,
  storageBuilding: PlacedBuilding,
): TownState {
  const trip = storageBuilding.haulerTrip;
  if (!trip || trip.phase !== 'TO_DROPOFF') return state;
  const entries = Object.entries(trip.cargo).filter(
    ([k, v]) => isValidStorableItemId(k) && typeof v === 'number' && v > 0,
  ) as [StorableItemId, number][];
  const seedEntries = Object.entries(trip.seedCargo ?? {}).filter(
    ([k, v]) => isValidSeedItemId(k) && typeof v === 'number' && v > 0,
  ) as [SeedItemId, number][];
  if (entries.length === 0 && seedEntries.length === 0) return state;

  const sourceTile = state.tiles.find(
    (t) => t.building?.id === trip.targetBuildingId,
  );
  if (sourceTile?.building) {
    let nextStored = sourceTile.building.storedItems;
    for (const [k, v] of entries) {
      nextStored = addItemToBagUnclamped(nextStored, k, v);
    }
    let nextStoredSeeds = sourceTile.building.storedSeeds;
    for (const [k, v] of seedEntries) {
      nextStoredSeeds = addSeedToPouch(nextStoredSeeds, k, v);
    }
    const cleanStoredSeeds =
      nextStoredSeeds && Object.keys(nextStoredSeeds).length > 0
        ? nextStoredSeeds
        : undefined;
    return {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === sourceTile.building!.id
          ? {
              ...t,
              building: {
                ...t.building,
                storedItems: nextStored,
                storedSeeds: cleanStoredSeeds,
              },
            }
          : t,
      ),
    };
  }

  let nextInv = state.inventory;
  for (const [k, v] of entries) {
    nextInv = addItemToBagUnclamped(nextInv, k, v);
  }
  let nextSeeds = state.seedPouch;
  for (const [k, v] of seedEntries) {
    nextSeeds = addSeedToPouch(nextSeeds, k, v);
  }
  return { ...state, inventory: nextInv, seedPouch: nextSeeds };
}

export function buildingConstructionProgress(building: PlacedBuilding): number {
  if (building.constructionSecondsTotal <= 0) return 1;
  const raw =
    1 - building.constructionSecondsRemaining / building.constructionSecondsTotal;
  return Math.max(0, Math.min(1, raw));
}

export function formatDurationCompact(seconds: number): string {
  const totalSec = Math.max(0, Math.ceil(seconds));
  if (totalSec <= 59) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
}

export function formatCountdownMinutesSeconds(seconds: number): string {
  const totalSec = Math.max(0, Math.ceil(seconds));
  if (totalSec <= 59) return `${totalSec}s`;
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${secs}s`;
}

export function formatCountdownSeconds(seconds: number): string {
  if (!Number.isFinite(seconds)) return '0s';
  const totalSec = Math.max(0, Math.ceil(seconds));
  if (totalSec <= 59) return `${totalSec}s`;
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  return `${mins}m ${secs}s`;
}

export function calculateCoreMaterialCaps(state: TownState): CoreMaterialCaps {
  const base = townHallBaseMaterialCapsForLevel(getTownHallLevel(state));
  const caps: Record<CoreMaterialId, number> = {
    WOOD: base.WOOD,
    STONE: base.STONE,
    WHEAT: base.WHEAT,
    MILLED_LUMBER: base.MILLED_LUMBER,
    WOOL: base.WOOL,
    CUT_STONE: base.CUT_STONE,
    WOVEN_CLOTH: base.WOVEN_CLOTH,
  };

  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b || (b.isUnderConstruction && !b.isUpgrading)) continue;
    if (!isStorageBuildingType(b.type)) continue;
    const bonus = storageMaterialBonusForBuilding(b.type, b.level);
    for (const id of ALL_CORE_MATERIAL_IDS) {
      const add = bonus[id];
      if (add && add > 0) {
        caps[id] += add;
      }
    }
  }

  return caps;
}

export function calculateRpgInventorySlotCap(state: TownState): number {
  let cap = rpgInventorySlotCapForTownHall(getTownHallLevel(state));
  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b || (b.isUnderConstruction && !b.isUpgrading)) continue;
    if (b.type === 'GRANARY_BARN') {
      cap += barnInventorySlotBonusForLevel(b.level);
    }
  }
  return cap;
}

export function calculateTotalResidents(state: TownState): number {
  return calculateResidentCapacity(state);
}

export function calculateActiveClearingJobs(state: TownState): number {
  let count = 0;
  for (const tree of state.wildTrees) if (tree.clearingJob !== null) count += 1;
  for (const obs of state.groundObstacles) if (obs.clearingJob !== null) count += 1;
  for (const pond of state.ponds) if (pond.clearingJob !== null) count += 1;
  return count;
}

export function calculateActiveConstructionBuilders(state: TownState): number {
  let count = 0;
  for (const tile of state.tiles) {
    const b = tile.building;
    if (b && b.isUnderConstruction && b.assignedWorkers === 0) count += 1;
  }
  return count;
}

export function calculateAssignedWorkers(state: TownState): number {
  let total = 0;
  for (const tile of state.tiles) {
    if (tile.building) total += tile.building.assignedWorkers;
  }
  return (
    total +
    calculateActiveClearingJobs(state) +
    calculateActiveConstructionBuilders(state)
  );
}

export function calculateAvailableWorkers(state: TownState): number {
  return Math.max(0, calculateTotalResidents(state) - calculateAssignedWorkers(state));
}

export function hungerProductionMultiplier(state: TownState): number {
  return describeTownAppetite(state.pantryRations).speedMultiplier;
}

function analyzeActiveHungerDrain(state: TownState): {
  readonly rawDrainPerHour: number;
  readonly activeUpkeepWorkers: number;
} {
  if (state.pantryRations <= 0) {
    return { rawDrainPerHour: 0, activeUpkeepWorkers: 0 };
  }

  const hungerMult = hungerProductionMultiplier(state);
  const intervalSec = Math.max(1, effectiveHungerEffortIntervalSeconds(state));
  let rawDrainPerHour = 0;
  let activeUpkeepWorkers = 0;

  for (const tile of state.tiles) {
    const b = tile.building;
    if (
      !b ||
      !isBuildingOperational(b) ||
      b.assignedWorkers <= 0 ||
      b.workerArrived === false
    ) {
      continue;
    }

    if (isRawProducerType(b.type)) {
      if (!isBuildingStorageFull(b)) {
        const effectiveSpeed = buildingProductionSpeedMultiplier(b) * hungerMult;
        rawDrainPerHour += effectiveSpeed * (3600 / intervalSec);
        activeUpkeepWorkers += b.assignedWorkers;
      }
      continue;
    }

    if (b.type === 'FARM_PLOT') {
      if (b.assignedWorkers === 1 && b.waterTrip != null) {
        continue;
      }
      const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
      const curUnits = computeBagUnitCount(b.storedItems);
      const maxLocalUnits = buildingMaxLocalUnits(b);
      const baseRate =
        b.assignedWorkers >= 2 && b.waterTrip != null
          ? 1.0
          : buildingProductionSpeedMultiplier(b);
      const rate = baseRate * hungerMult;
      if (rate <= 0) continue;
      let hasActiveBed = false;
      for (const bed of beds) {
        if (!bed.seedId || bed.totalSeconds <= 0) continue;
        if (curUnits >= maxLocalUnits && bed.elapsedSeconds >= bed.totalSeconds - 1e-7) {
          continue;
        }
        hasActiveBed = true;
        const effortSec = cropHarvestEffortSeconds(bed.seedId, bed.totalSeconds);
        rawDrainPerHour +=
          (effortSec / intervalSec) * (3600 / (bed.totalSeconds / rate));
      }
      if (hasActiveBed) {
        activeUpkeepWorkers +=
          b.assignedWorkers >= 2 && b.waterTrip != null
            ? b.assignedWorkers - 1
            : b.assignedWorkers;
      }
      continue;
    }

    if (isWorkshopBuildingType(b.type)) {
      const queue = b.craftQueue ?? [];
      if (
        b.type !== 'BAKERY' &&
        b.type !== 'SMOKEHOUSE' &&
        queue.length > 0 &&
        queue[0]!.totalSeconds > 0 &&
        !isBuildingStorageFull(b)
      ) {
        const head = queue[0]!;
        const contRate = 0.5 * buildingProductionSpeedMultiplier(b) * hungerMult;
        const effortSec = workshopCraftEffortSeconds(b.type, head.totalSeconds);
        rawDrainPerHour +=
          contRate * (3600 / intervalSec) +
          (effortSec / intervalSec) * (3600 / (head.totalSeconds / hungerMult));
        activeUpkeepWorkers += b.assignedWorkers;
      }
      continue;
    }

    if (isLivestockBuildingType(b.type)) {
      const species = BUILDING_DEFINITIONS[b.type].blueprint.livestockSpecies!;
      const spec = LIVESTOCK_SPECS[species];
      const primaryUnits = primaryYieldPerCycleForLevel(species, b.level);
      if (computeBagUnitCount(b.storedItems) + primaryUnits > buildingMaxLocalUnits(b)) {
        continue;
      }
      rawDrainPerHour +=
        (LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS / intervalSec) *
        (3600 / (spec.cycleSeconds / hungerMult));
      activeUpkeepWorkers += b.assignedWorkers;
    }
  }

  return { rawDrainPerHour, activeUpkeepWorkers };
}

export function calculateFoodUpkeepWorkers(state: TownState): number {
  return analyzeActiveHungerDrain(state).activeUpkeepWorkers;
}

export function calculateFoodDrainPerHour(state: TownState): number {
  const { rawDrainPerHour } = analyzeActiveHungerDrain(state);
  return rawDrainPerHour > 0 ? Math.max(1, Math.round(rawDrainPerHour)) : 0;
}

export function isTownHungry(state: TownState): boolean {
  return state.pantryRations <= 0;
}

export function calculateFoodRunwaySeconds(state: TownState): number {
  if (state.pantryRations <= 0) return 0;
  const drainPerHour = calculateFoodDrainPerHour(state);
  if (drainPerHour <= 0) return Number.POSITIVE_INFINITY;
  const secPerRation = 3600 / drainPerHour;
  const intervalSec = Math.max(1, effectiveHungerEffortIntervalSeconds(state));
  const remContinuousFraction = Math.min(
    0.999,
    Math.max(0, state.foodConsumptionRemainderSeconds) / intervalSec,
  );
  const effectiveRations = Math.max(
    0,
    state.pantryRations - remContinuousFraction,
  );
  return Math.max(0, Math.ceil(effectiveRations * secPerRation));
}

export function calculateProductionRatesPerHour(
  state: TownState,
): ProductionRatesPerHour {
  let woodPerHour = 0;
  let stonePerHour = 0;
  const hungerMult = hungerProductionMultiplier(state);
  for (const tile of state.tiles) {
    const b = tile.building;
    if (
      !b ||
      !isBuildingOperational(b) ||
      b.assignedWorkers <= 0 ||
      b.workerArrived === false
    ) {
      continue;
    }
    if (b.type === 'LOGGING_CAMP') {
      woodPerHour += Math.round(
        rimOutputPerCycleForLevel(b.level) *
          60 *
          buildingProductionSpeedMultiplier(b) *
          hungerMult,
      );
    } else if (b.type === 'STONE_QUARRY') {
      stonePerHour += Math.round(
        rimOutputPerCycleForLevel(b.level) *
          60 *
          buildingProductionSpeedMultiplier(b) *
          hungerMult,
      );
    }
  }
  return {
    woodPerHour,
    stonePerHour,
    pantryDrainPerHour: calculateFoodDrainPerHour(state),
  };
}

export function reconcileExcessAssignedWorkers(state: TownState): TownState {
  const totalRes = calculateTotalResidents(state);
  const assigned = calculateAssignedWorkers(state);
  if (assigned <= totalRes) return state;

  let excess = assigned - totalRes;
  const candidates: PlacedBuilding[] = [];
  for (const t of state.tiles) {
    // Never strip workers from a building currently under construction (would spawn a phantom builder!)
    if (
      t.building &&
      !t.building.isUnderConstruction &&
      t.building.assignedWorkers > 0
    ) {
      candidates.push(t.building);
    }
  }
  // Unassign non-cooking buildings first so Bakery/Smokehouse stay staffed
  candidates.sort((a, b) => {
    const aCook = a.type === 'BAKERY' || a.type === 'SMOKEHOUSE' ? 1 : 0;
    const bCook = b.type === 'BAKERY' || b.type === 'SMOKEHOUSE' ? 1 : 0;
    if (aCook !== bCook) return aCook - bCook;
    return a.id.localeCompare(b.id);
  });

  const stripCounts = new Map<string, number>();
  let nextState = state;
  for (const b of candidates) {
    if (excess <= 0) break;
    const drop = Math.min(b.assignedWorkers, excess);
    stripCounts.set(b.id, drop);
    if (b.assignedWorkers - drop <= 0) {
      nextState = returnHaulerCargoSafely(nextState, b);
    }
    excess -= drop;
  }

  if (stripCounts.size === 0) return state;

  return {
    ...nextState,
    tiles: nextState.tiles.map((t) => {
      if (!t.building) return t;
      const drop = stripCounts.get(t.building.id);
      if (!drop) return t;
      const nextAssigned = Math.max(0, t.building.assignedWorkers - drop);
      const nextWaterTrip =
        t.building.type === 'FARM_PLOT'
          ? nextAssigned <= 0
            ? null
            : nextAssigned === 1 && t.building.waterTrip?.workerSlotIndex === 1
              ? { ...t.building.waterTrip, workerSlotIndex: 0 as const }
              : t.building.waterTrip
          : t.building.waterTrip;
      return {
        ...t,
        building: {
          ...t.building,
          assignedWorkers: nextAssigned,
          workerArrived: nextAssigned > 0 ? t.building.workerArrived : undefined,
          haulerTrip: nextAssigned > 0 ? t.building.haulerTrip : null,
          ...(t.building.type === 'FARM_PLOT' ? { waterTrip: nextWaterTrip } : {}),
        },
      };
    }),
  };
}

// ===========================================================================
// PLACEMENT, MOVE, EXPANDING UPGRADES & DEMOLISH
// ===========================================================================

export function countBuildingsOfType(state: TownState, type: BuildingType): number {
  let count = 0;
  for (const t of state.tiles) {
    if (t.building?.type === type) count += 1;
  }
  return count;
}

function isExcludedBuildingId(
  id: string,
  excludeBuildingId?: string | ReadonlySet<string>,
): boolean {
  if (excludeBuildingId === undefined) return false;
  return typeof excludeBuildingId === 'string'
    ? id === excludeBuildingId
    : excludeBuildingId.has(id);
}

export function checkBuildingPlacementCell(
  state: TownState,
  type: BuildingType,
  microRow: number,
  microCol: number,
  excludeBuildingId?: string | ReadonlySet<string>,
): PlacementCellStatus {
  const def = BUILDING_DEFINITIONS[type];
  const macroR = Math.floor(microRow / SUBDIVISIONS_PER_PLOT);
  const macroC = Math.floor(microCol / SUBDIVISIONS_PER_PLOT);
  const tile = getTileAt(state, macroR, macroC);
  if (!tile || tile.terrain !== def.allowedTerrain) {
    return 'BLOCKED_TERRAIN';
  }
  if (isCellOccupiedByBuilding(state, microRow, microCol, excludeBuildingId)) {
    return 'BLOCKED_BUILDING';
  }
  if (isCellOccupiedByWildObstacle(state, microRow, microCol)) {
    return 'BLOCKED_OBSTACLE';
  }
  const existingPath = getPathAt(state, microRow, microCol);
  if (existingPath) {
    return PATH_DEFINITIONS[existingPath].isRoad
      ? 'REFUND_ROAD'
      : 'BLOCKED_CONSTRUCT';
  }
  return 'OK';
}

export function canPlaceBuilding(
  state: TownState,
  type: BuildingType,
  microRow: number,
  microCol: number,
  rotated = false,
  excludeBuildingId?: string | ReadonlySet<string>,
  level = 1,
): { readonly ok: boolean; readonly code?: ActionFailureCode; readonly message?: string } {
  if (!isValidGridCoordInt(microRow) || !isValidGridCoordInt(microCol)) {
    return {
      ok: false,
      code: 'OUT_OF_BOUNDS',
      message: 'Placement coordinates are out of bounds.',
    };
  }
  const def = BUILDING_DEFINITIONS[type];
  const fw = footprintWidthFor(type, rotated, level);
  const fh = footprintHeightFor(type, rotated, level);

  if (isMacroPlotAlignedBuilding(type)) {
    if (
      microRow % SUBDIVISIONS_PER_PLOT !== 0 ||
      microCol % SUBDIVISIONS_PER_PLOT !== 0
    ) {
      return {
        ok: false,
        code: 'MACRO_ALIGNMENT_REQUIRED',
        message: `${def.displayName} must sit on a full outer rim plot.`,
      };
    }
    const mr = Math.floor(microRow / SUBDIVISIONS_PER_PLOT);
    const mc = Math.floor(microCol / SUBDIVISIONS_PER_PLOT);
    if (!isOuterRimCoord(mr, mc)) {
      return {
        ok: false,
        code: 'INVALID_TERRAIN',
        message: `${def.displayName} can only be built on an outer rim plot.`,
      };
    }
  }

  for (let r = microRow; r < microRow + fh; r += 1) {
    for (let c = microCol; c < microCol + fw; c += 1) {
      const cellStatus = checkBuildingPlacementCell(
        state,
        type,
        r,
        c,
        excludeBuildingId,
      );
      if (cellStatus === 'BLOCKED_TERRAIN') {
        return {
          ok: false,
          code: 'INVALID_TERRAIN',
          message: `Requires ${TERRAIN_DISPLAY_NAMES[def.allowedTerrain]} across entire footprint.`,
        };
      }
      if (
        cellStatus === 'BLOCKED_BUILDING' ||
        cellStatus === 'BLOCKED_OBSTACLE' ||
        cellStatus === 'BLOCKED_CONSTRUCT'
      ) {
        return {
          ok: false,
          code: 'FOOTPRINT_OBSTRUCTED',
          message: 'Footprint is blocked by an existing building, obstacle, or structure.',
        };
      }
    }
  }

  const hostTile = findFreeHostTileForFootprint(
    state,
    type,
    microRow,
    microCol,
    fw,
    fh,
    excludeBuildingId,
  );
  if (!hostTile) {
    return {
      ok: false,
      code: 'NO_HOST_TILE',
      message: 'All grass plots on this island tier are in use — upgrade Town Hall to expand.',
    };
  }

  return { ok: true };
}

function findFreeHostTileForFootprint(
  state: TownState,
  type: BuildingType,
  microRow: number,
  microCol: number,
  fw: number,
  fh: number,
  excludeBuildingId?: string | ReadonlySet<string>,
): GridTile | null {
  const allowedTerrain = BUILDING_DEFINITIONS[type].allowedTerrain;
  const minR = Math.floor(microRow / SUBDIVISIONS_PER_PLOT);
  const maxR = Math.floor((microRow + fh - 1) / SUBDIVISIONS_PER_PLOT);
  const minC = Math.floor(microCol / SUBDIVISIONS_PER_PLOT);
  const maxC = Math.floor((microCol + fw - 1) / SUBDIVISIONS_PER_PLOT);

  // 1. Prefer a free matching-terrain macro tile overlapping the building footprint.
  for (let r = minR; r <= maxR; r += 1) {
    for (let c = minC; c <= maxC; c += 1) {
      const tile = getTileAt(state, r, c);
      if (!tile || tile.terrain !== allowedTerrain) continue;
      if (!tile.building || isExcludedBuildingId(tile.building.id, excludeBuildingId)) {
        return tile;
      }
    }
  }

  // 2. Rim extractors stay strictly 1:1 on their exact rim macro plot.
  if (isMacroPlotAlignedBuilding(type) || allowedTerrain !== 'GRASS') {
    return null;
  }

  // 3. Free-placed grass buildings use exact micro-cell collision; if a neighbor
  // straddling a macro line already holds the overlapping tile slot, pick the
  // nearest free GRASS tile as the storage slot so open grass is never falsely blocked.
  const centerR = (microRow + fh * 0.5) / SUBDIVISIONS_PER_PLOT;
  const centerC = (microCol + fw * 0.5) / SUBDIVISIONS_PER_PLOT;
  let bestTile: GridTile | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const tile of state.tiles) {
    if (tile.terrain !== 'GRASS') continue;
    if (tile.building && !isExcludedBuildingId(tile.building.id, excludeBuildingId)) {
      continue;
    }
    const dSq =
      (tile.row + 0.5 - centerR) ** 2 + (tile.col + 0.5 - centerC) ** 2;
    if (
      dSq < bestDistSq ||
      (dSq === bestDistSq &&
        bestTile !== null &&
        (tile.row < bestTile.row ||
          (tile.row === bestTile.row && tile.col < bestTile.col)))
    ) {
      bestDistSq = dSq;
      bestTile = tile;
    }
  }
  return bestTile;
}

function clearAndRefundRoadsUnderRect(
  state: TownState,
  microRow: number,
  microCol: number,
  fw: number,
  fh: number,
): TownState {
  const nextPaths: Record<string, PathType> = { ...state.paths };
  const nextRots: Record<string, boolean> = { ...(state.pathRotations ?? {}) };
  let refundWood = 0;
  let refundStone = 0;
  let refundLumber = 0;
  const refundedAnchors = new Set<string>();

  for (let r = microRow; r < microRow + fh; r += 1) {
    for (let c = microCol; c < microCol + fw; c += 1) {
      const resolved = getResolvedPathAt(state, r, c);
      if (!resolved) continue;
      if (!PATH_DEFINITIONS[resolved.type].isRoad) continue;
      const ak = pathKey(resolved.anchorRow, resolved.anchorCol);
      if (refundedAnchors.has(ak)) continue;
      refundedAnchors.add(ak);
      delete nextPaths[ak];
      delete nextRots[ak];
      const cost = PATH_DEFINITIONS[resolved.type].cost.items;
      refundWood += Math.floor((cost.WOOD ?? 0) * 0.5);
      refundStone += Math.floor((cost.STONE ?? 0) * 0.5);
      refundLumber += Math.floor((cost.MILLED_LUMBER ?? 0) * 0.5);
    }
  }

  if (refundedAnchors.size === 0) return state;

  const caps = calculateCoreMaterialCaps(state);
  let nextInv = state.inventory;
  if (refundWood > 0) {
    nextInv = addCoreMaterialClamped(nextInv, caps, 'WOOD', refundWood).inventory;
  }
  if (refundStone > 0) {
    nextInv = addCoreMaterialClamped(nextInv, caps, 'STONE', refundStone).inventory;
  }
  if (refundLumber > 0) {
    nextInv = addCoreMaterialClamped(nextInv, caps, 'MILLED_LUMBER', refundLumber).inventory;
  }

  return {
    ...state,
    inventory: nextInv,
    paths: nextPaths,
    pathRotations: nextRots,
  };
}

export function beginBuildPreview(
  state: TownState,
  type: BuildingType,
  microRow: number,
  microCol: number,
  rotated = false,
): PlacementPreviewState {
  const rot = isRotatableBuilding(type) ? rotated : false;
  const check = canPlaceBuilding(state, type, microRow, microCol, rot, undefined, 1);
  return {
    type,
    microRow,
    microCol,
    rotated: rot,
    isValid: type !== 'TOWN_WELL' && check.ok,
    cost: buildCostFor(type),
  };
}

export function updateBuildPreview(
  state: TownState,
  preview: PlacementPreviewState,
  microRow: number,
  microCol: number,
  rotated = preview.rotated,
): PlacementPreviewState {
  return beginBuildPreview(state, preview.type, microRow, microCol, rotated);
}

export function findTownWell(state: TownState): PlacedBuilding | null {
  for (const tile of state.tiles) {
    if (tile.building?.type === 'TOWN_WELL') {
      return tile.building;
    }
  }
  return null;
}

export function computeWaterFetchLegPlanWithGrid(
  grid: WalkabilityGrid,
  state: TownState,
  farm: PlacedBuilding,
  well: PlacedBuilding,
  laden: boolean,
): { readonly waypoints: readonly GridCoord[]; readonly durationSeconds: number } {
  const wellFw = buildingFootprintWidth(well);
  const wellFh = buildingFootprintHeight(well);
  const wellCenter: GridCoord = {
    row: well.microRow + Math.floor(wellFh / 2),
    col: well.microCol + Math.floor(wellFw / 2),
  };
  const farmPickup = findBuildingPickupCoordInGrid(grid, state, farm, wellCenter);

  const wellMinR = well.microRow;
  const wellMaxR = well.microRow + wellFh;
  const wellMinC = well.microCol;
  const wellMaxC = well.microCol + wellFw;
  const wellCandidates: ApproachCandidate[] = [];
  for (let r = wellMinR - 1; r <= wellMaxR; r += 1) {
    for (let c = wellMinC - 1; c <= wellMaxC; c += 1) {
      if (r >= wellMinR && r < wellMaxR && c >= wellMinC && c < wellMaxC) continue;
      if (!isWalkableInGrid(grid, r, c)) continue;
      const isCorner =
        (r === wellMinR - 1 || r === wellMaxR) &&
        (c === wellMinC - 1 || c === wellMaxC);
      wellCandidates.push({
        row: r,
        col: c,
        tieBreakPenalty: isCorner ? 0.35 : 0,
      });
    }
  }
  const multi = findMicroPathToGoalsInGrid(
    grid,
    farmPickup,
    wellCandidates,
    wellMinR - 1,
    wellMaxR,
    wellMinC - 1,
    wellMaxC,
  );
  const wellApproach = multi
    ? multi.coord
    : findBuildingPickupCoordInGrid(grid, state, well, farmPickup);
  const waypoints = multi
    ? laden
      ? multi.path.slice().reverse()
      : multi.path
    : findMicroPathWithGrid(
        grid,
        state,
        laden ? wellApproach : farmPickup,
        laden ? farmPickup : wellApproach,
      );
  const startCoord = laden ? wellApproach : farmPickup;
  const destCoord = laden ? farmPickup : wellApproach;
  const baseSpeed = laden ? FARMER_WATER_SPEED_LADEN : FARMER_WATER_SPEED_EMPTY;
  const pauseSec = laden
    ? WATER_BARREL_POUR_PAUSE_SECONDS
    : WATER_WELL_FILL_PAUSE_SECONDS;
  const walkSec = computePathTravelSecondsInGrid(grid, waypoints, baseSpeed);
  const endCell = waypoints.length > 0 ? waypoints[waypoints.length - 1]! : startCoord;
  const unreachedDist =
    Math.hypot(destCoord.row - endCell.row, destCoord.col - endCell.col) *
    CELL_WORLD_SIZE;
  const unreachedPenalty = unreachedDist > 0 ? unreachedDist / (baseSpeed * 0.5) : 0;
  const durationSeconds = Math.max(
    MIN_HAULER_LEG_SECONDS,
    Math.round((walkSec + unreachedPenalty + pauseSec) * 100) / 100,
  );
  return {
    waypoints,
    durationSeconds,
  };
}

export function computeWaterFetchLegPlan(
  state: TownState,
  farm: PlacedBuilding,
  well: PlacedBuilding,
  laden: boolean,
): { readonly waypoints: readonly GridCoord[]; readonly durationSeconds: number } {
  const grid = buildWalkabilityGrid(state);
  return computeWaterFetchLegPlanWithGrid(grid, state, farm, well, laden);
}

function reconcileActiveWaterTripsAfterWellMove(state: TownState): TownState {
  const well = findTownWell(state);
  let grid: WalkabilityGrid | null = null;
  let changed = false;
  const nextTiles = state.tiles.map((t) => {
    const b = t.building;
    if (!b || b.type !== 'FARM_PLOT' || !b.waterTrip) return t;
    changed = true;
    if (!well) {
      return { ...t, building: { ...b, waterTrip: null } };
    }
    const trip = b.waterTrip;
    const oldTotal = Math.max(1e-6, trip.legTotalSeconds);
    const progress = Math.max(0, Math.min(1, trip.legElapsedSeconds / oldTotal));
    const laden = trip.phase === 'TO_FARM';
    grid ??= buildWalkabilityGrid(state);
    const newPlan = computeWaterFetchLegPlanWithGrid(grid, state, b, well, laden);
    const newTotal = newPlan.durationSeconds;
    const newElapsed = Math.min(newTotal, progress * newTotal);
    return {
      ...t,
      building: {
        ...b,
        waterTrip: {
          ...trip,
          wellBuildingId: well.id,
          legElapsedSeconds: newElapsed,
          legTotalSeconds: newTotal,
        },
      },
    };
  });
  return changed ? { ...state, tiles: nextTiles } : state;
}

export function ensureTownWellPresent(state: TownState): TownState {
  if (findTownWell(state) !== null) return state;

  const grassMacroSet = new Set<string>();
  for (const t of state.tiles) {
    if (t.terrain === 'GRASS') {
      grassMacroSet.add(`${t.row}_${t.col}`);
    }
  }
  if (grassMacroSet.size === 0) return state;

  const bounds = computeMapMicroBounds(state);
  const fw = BUILDING_DEFINITIONS.TOWN_WELL.blueprint.footprintWidth;
  const fh = BUILDING_DEFINITIONS.TOWN_WELL.blueprint.footprintHeight;

  const isGrassPatch = (r: number, c: number): boolean => {
    for (let dr = 0; dr < fh; dr += 1) {
      for (let dc = 0; dc < fw; dc += 1) {
        const mr = Math.floor((r + dr) / SUBDIVISIONS_PER_PLOT);
        const mc = Math.floor((c + dc) / SUBDIVISIONS_PER_PLOT);
        if (!grassMacroSet.has(`${mr}_${mc}`)) return false;
      }
    }
    return true;
  };

  const candidates: GridCoord[] = [];
  for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow - fh + 1; r += 1) {
    for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol - fw + 1; c += 1) {
      if (isGrassPatch(r, c)) {
        candidates.push({ row: r, col: c });
      }
    }
  }
  if (candidates.length === 0) return state;

  candidates.sort((a, b) => {
    const da =
      (a.row - TOWN_WELL_START_MICRO_ROW) ** 2 +
      (a.col - TOWN_WELL_START_MICRO_COL) ** 2;
    const db =
      (b.row - TOWN_WELL_START_MICRO_ROW) ** 2 +
      (b.col - TOWN_WELL_START_MICRO_COL) ** 2;
    return da - db || a.row - b.row || a.col - b.col;
  });

  const placeWellAt = (baseState: TownState, r: number, c: number): TownState | null => {
    const hostTile = findFreeHostTileForFootprint(
      baseState,
      'TOWN_WELL',
      r,
      c,
      fw,
      fh,
    );
    if (!hostTile) return null;
    const usedIds = new Set<string>();
    for (const t of baseState.tiles) {
      if (t.building) usedIds.add(t.building.id);
    }
    let serial = Math.max(1, Math.floor(baseState.nextBuildingSerial ?? 1));
    let wellId = 'b_town_well_2_4';
    if (usedIds.has(wellId)) {
      while (usedIds.has(`b_town_well_${serial}`)) serial += 1;
      wellId = `b_town_well_${serial}`;
      serial += 1;
    }
    const wellBuilding: PlacedBuilding = {
      id: wellId,
      type: 'TOWN_WELL',
      row: hostTile.row,
      col: hostTile.col,
      level: 1,
      assignedWorkers: 0,
      customName: 'Town Well',
      productionProgress: 0,
      storedItems: {},
      cycleSecondsElapsed: 0,
      microRow: r,
      microCol: c,
      rotated: false,
      isUnderConstruction: false,
      constructionSecondsRemaining: 0,
      constructionSecondsTotal: 0,
      isUpgrading: false,
    };
    const sweptFinds = sweepNatureFindsInRect(baseState.natureFinds, r, c, fw, fh);
    return {
      ...baseState,
      tiles: baseState.tiles.map((t) =>
        t.row === hostTile.row && t.col === hostTile.col
          ? { ...t, building: wellBuilding }
          : t,
      ),
      natureFinds: sweptFinds,
      nextBuildingSerial: serial,
    };
  };

  // Pass 1: Completely unobstructed grass with zero roads covered
  for (const pt of candidates) {
    let allOk = true;
    for (let dr = 0; dr < fh && allOk; dr += 1) {
      for (let dc = 0; dc < fw; dc += 1) {
        if (
          checkBuildingPlacementCell(state, 'TOWN_WELL', pt.row + dr, pt.col + dc) !==
          'OK'
        ) {
          allOk = false;
          break;
        }
      }
    }
    if (!allOk) continue;
    const placed = placeWellAt(state, pt.row, pt.col);
    if (placed) return placed;
  }

  // Pass 2: Grass cells allowing road refund
  for (const pt of candidates) {
    if (!canPlaceBuilding(state, 'TOWN_WELL', pt.row, pt.col, false).ok) continue;
    const afterRoadRefund = clearAndRefundRoadsUnderRect(state, pt.row, pt.col, fw, fh);
    const placed = placeWellAt(afterRoadRefund, pt.row, pt.col);
    if (placed) return placed;
  }

  // Pass 3: Grass cells clear of buildings & ponds (removing blocking trees, obstacles & non-road path props)
  for (const pt of candidates) {
    let clearOfBuildingsAndPonds = true;
    for (let dr = 0; dr < fh && clearOfBuildingsAndPonds; dr += 1) {
      for (let dc = 0; dc < fw; dc += 1) {
        const cr = pt.row + dr;
        const cc = pt.col + dc;
        if (
          isCellOccupiedByBuilding(state, cr, cc) ||
          getPondAtMicro(state, cr, cc) !== undefined
        ) {
          clearOfBuildingsAndPonds = false;
          break;
        }
      }
    }
    if (!clearOfBuildingsAndPonds) continue;

    let clearedState = clearAndRefundRoadsUnderRect(state, pt.row, pt.col, fw, fh);
    const maxR = pt.row + fh - 1;
    const maxC = pt.col + fw - 1;
    clearedState = {
      ...clearedState,
      wildTrees: clearedState.wildTrees.filter(
        (tree) =>
          tree.microRow + 1 < pt.row ||
          tree.microRow > maxR ||
          tree.microCol + 1 < pt.col ||
          tree.microCol > maxC,
      ),
      groundObstacles: clearedState.groundObstacles.filter((obs) => {
        const sz = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
        return (
          obs.microRow + sz - 1 < pt.row ||
          obs.microRow > maxR ||
          obs.microCol + sz - 1 < pt.col ||
          obs.microCol > maxC
        );
      }),
    };
    for (let dr = 0; dr < fh; dr += 1) {
      for (let dc = 0; dc < fw; dc += 1) {
        if (getResolvedPathAt(clearedState, pt.row + dr, pt.col + dc)) {
          const rem = removeTileItem(clearedState, pt.row + dr, pt.col + dc);
          if (rem.ok) clearedState = rem.newState;
        }
      }
    }
    const placed = placeWellAt(clearedState, pt.row, pt.col);
    if (placed) return placed;
  }

  return state;
}

export function confirmBuildPlacement(
  state: TownState,
  type: BuildingType,
  microRow: number,
  microCol: number,
  rotated = false,
  opts?: { readonly awaitPhysicalArrival?: boolean },
): EngineActionResult {
  if (type === 'TOWN_WELL') {
    return fail(
      'BUILDING_LIMIT_REACHED',
      'The Town Well comes with your land and cannot be built.',
    );
  }
  if (!isValidGridCoordInt(microRow) || !isValidGridCoordInt(microCol)) {
    return fail('OUT_OF_BOUNDS', 'Placement coordinates are out of bounds.');
  }
  const def = BUILDING_DEFINITIONS[type];
  const thLevel = getTownHallLevel(state);

  if (thLevel < unlockTownHallLevel(type)) {
    return fail(
      'BUILDING_LOCKED',
      `${def.displayName} unlocks at Town Hall Lv.${unlockTownHallLevel(type)}.`,
    );
  }

  const maxAllowed = maxAllowedBuildingsForType(type, thLevel);
  if (countBuildingsOfType(state, type) >= maxAllowed) {
    const nextUnlock = nextBuildingCapUnlock(type, thLevel);
    return fail(
      'BUILDING_LIMIT_REACHED',
      nextUnlock
        ? `${def.displayName} limit (${maxAllowed}) reached. Next slot unlocks at TH${nextUnlock.thLevel}.`
        : `${def.displayName} maximum limit (${maxAllowed}) reached.`,
    );
  }

  if (calculateAvailableWorkers(state) < 1) {
    return fail('NO_IDLE_VILLAGERS', 'Need 1 idle villager to construct this building.');
  }

  const rot = isRotatableBuilding(type) ? rotated : false;
  const check = canPlaceBuilding(state, type, microRow, microCol, rot, undefined, 1);
  if (!check.ok) {
    return fail(check.code ?? 'FOOTPRINT_OBSTRUCTED', check.message ?? 'Invalid placement.');
  }

  const cost = buildCostFor(type);
  if (!canAffordItemBag(state.inventory, cost.items)) {
    return fail('INSUFFICIENT_RESOURCES', `Insufficient materials to construct ${def.displayName}.`);
  }

  const fw = footprintWidthFor(type, rot, 1);
  const fh = footprintHeightFor(type, rot, 1);
  const hostTile = findFreeHostTileForFootprint(state, type, microRow, microCol, fw, fh);
  if (!hostTile) {
    return fail('NO_HOST_TILE', 'No free host plot available at this spot.');
  }

  const serial = Math.max(1, Math.floor(state.nextBuildingSerial ?? 1));
  const buildSec = initialConstructionSecondsFor(type);
  const species = def.blueprint.livestockSpecies;

  const newBuilding: PlacedBuilding = {
    id: `b_${type.toLowerCase()}_${serial}`,
    type,
    row: hostTile.row,
    col: hostTile.col,
    level: 1,
    assignedWorkers: 0,
    customName: '',
    productionProgress: 0,
    storedItems: {},
    cycleSecondsElapsed: 0,
    microRow,
    microCol,
    rotated: rot,
    isUnderConstruction: true,
    constructionSecondsRemaining: buildSec,
    constructionSecondsTotal: buildSec,
    isUpgrading: false,
    builderArrived: opts?.awaitPhysicalArrival ? false : true,
    ...(type === 'FARM_PLOT'
      ? {
          cropBeds: createEmptyFarmBeds(1),
          waterCurrent: farmMaxWaterForLevel(1),
          waterTrip: null,
        }
      : {}),
    ...(species ? { livestock: createInitialLivestockPen(species) } : {}),
    ...(isWorkshopBuildingType(type)
      ? {
          craftQueue: [],
          standingRecipeId: DEFAULT_STANDING_RECIPE_BY_WORKSHOP[type as WorkshopBuildingType] ?? null,
        }
      : {}),
    ...(isStorageBuildingType(type) ? { haulerTrip: null } : {}),
  };

  let nextState = deductTownCost(state, cost);
  nextState = clearAndRefundRoadsUnderRect(nextState, microRow, microCol, fw, fh);
  const sweptFinds = sweepNatureFindsInRect(
    nextState.natureFinds,
    microRow,
    microCol,
    fw,
    fh,
  );

  nextState = {
    ...nextState,
    tiles: nextState.tiles.map((t) =>
      t.row === hostTile.row && t.col === hostTile.col
        ? { ...t, building: newBuilding }
        : t,
    ),
    natureFinds: sweptFinds,
    nextBuildingSerial: serial + 1,
  };

  return succeed(nextState, `Started building ${def.displayName} (${formatDurationCompact(buildSec)}).`);
}

export function findExpandedOriginForBuilding(
  state: TownState,
  building: PlacedBuilding,
  targetLevel: number,
): { readonly microRow: number; readonly microCol: number } | null {
  const curW = footprintWidthFor(building.type, building.rotated, building.level);
  const curH = footprintHeightFor(building.type, building.rotated, building.level);
  const nextW = footprintWidthFor(building.type, building.rotated, targetLevel);
  const nextH = footprintHeightFor(building.type, building.rotated, targetLevel);
  if (nextW <= curW && nextH <= curH) {
    return { microRow: building.microRow, microCol: building.microCol };
  }
  // Strict downward expansion: check ONLY [dr = 0, dc = 0] — never shift into -microRow or -microCol!
  const check = canPlaceBuilding(
    state,
    building.type,
    building.microRow,
    building.microCol,
    building.rotated,
    building.id,
    targetLevel,
  );
  if (check.ok) {
    return { microRow: building.microRow, microCol: building.microCol };
  }
  return null;
}

export function upgradeBuilding(
  state: TownState,
  row: number,
  col: number,
  opts?: {
    readonly awaitPhysicalArrival?: boolean;
    readonly targetMicroRow?: number;
    readonly targetMicroCol?: number;
    readonly rotated?: boolean;
  },
): EngineActionResult {
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Building not found.');
  if (b.type === 'TOWN_WELL') {
    return fail('MAX_LEVEL_REACHED', 'The Town Well does not have levels.');
  }
  if (b.isUnderConstruction) {
    return fail('ALREADY_UNDER_CONSTRUCTION', 'Building is already under construction.');
  }

  const def = BUILDING_DEFINITIONS[b.type];
  if (b.level >= def.maxLevel) {
    return fail('MAX_LEVEL_REACHED', `${def.displayName} is already at maximum level.`);
  }

  const targetLevel = b.level + 1;
  const thLevel = getTownHallLevel(state);

  if (b.type !== 'TOWN_HALL' && targetLevel > thLevel) {
    return fail(
      'TOWN_HALL_LEVEL_REQUIRED',
      `Upgrade Town Hall to Lv.${targetLevel} first.`,
    );
  }

  if (b.assignedWorkers === 0 && calculateAvailableWorkers(state) < 1) {
    return fail('NO_IDLE_VILLAGERS', 'Need 1 idle villager as Builder to upgrade this building.');
  }

  const cost = upgradeCostForTypeAndLevel(b.type, b.level);
  if (!cost) return fail('MAX_LEVEL_REACHED', 'Already at max level.');
  if (!canAffordItemBag(state.inventory, cost.items)) {
    return fail('INSUFFICIENT_RESOURCES', `Insufficient materials to upgrade to Lv.${targetLevel}.`);
  }

  const hasRelocate =
    opts?.targetMicroRow !== undefined || opts?.targetMicroCol !== undefined;
  const curW = footprintWidthFor(b.type, b.rotated, b.level);
  const curH = footprintHeightFor(b.type, b.rotated, b.level);

  let nextMicroRow = b.microRow;
  let nextMicroCol = b.microCol;
  let nextRot = b.rotated;
  let hostTileRow = row;
  let hostTileCol = col;

  if (hasRelocate) {
    if (
      opts?.targetMicroRow === undefined ||
      opts?.targetMicroCol === undefined ||
      !isValidGridCoordInt(opts.targetMicroRow) ||
      !isValidGridCoordInt(opts.targetMicroCol)
    ) {
      return fail('OUT_OF_BOUNDS', 'Target upgrade coordinates are out of bounds.');
    }
    if (!isMovableBuildingType(b.type)) {
      return fail(
        'CANNOT_MOVE_BUILDING',
        `${def.displayName} is anchored to its rim plot.`,
      );
    }
    nextRot = isRotatableBuilding(b.type) ? (opts.rotated ?? b.rotated) : false;
    nextMicroRow = opts.targetMicroRow;
    nextMicroCol = opts.targetMicroCol;
    const nextW = footprintWidthFor(b.type, nextRot, targetLevel);
    const nextH = footprintHeightFor(b.type, nextRot, targetLevel);
    const check = canPlaceBuilding(
      state,
      b.type,
      nextMicroRow,
      nextMicroCol,
      nextRot,
      b.id,
      targetLevel,
    );
    if (!check.ok) {
      return fail(
        check.code ?? 'FOOTPRINT_OBSTRUCTED',
        check.message ?? 'Cannot relocate building here to upgrade.',
      );
    }
    const hostTile = findFreeHostTileForFootprint(
      state,
      b.type,
      nextMicroRow,
      nextMicroCol,
      nextW,
      nextH,
      b.id,
    );
    if (!hostTile) {
      return fail('NO_HOST_TILE', 'No free host plot available at this spot.');
    }
    hostTileRow = hostTile.row;
    hostTileCol = hostTile.col;
  } else {
    const nextW = footprintWidthFor(b.type, b.rotated, targetLevel);
    const nextH = footprintHeightFor(b.type, b.rotated, targetLevel);
    const expandsFootprint = nextW > curW || nextH > curH;
    if (expandsFootprint) {
      const expandedOrigin = findExpandedOriginForBuilding(state, b, targetLevel);
      if (!expandedOrigin) {
        return fail(
          'EXPANSION_NEEDS_SPACE',
          `${def.displayName} expands to ${nextW}×${nextH} at Lv.${targetLevel} — not enough room below (down, down-left & down-right). Place it in an open spot to begin upgrading.`,
        );
      }
      nextMicroRow = expandedOrigin.microRow;
      nextMicroCol = expandedOrigin.microCol;
    }
  }

  const nextW = footprintWidthFor(b.type, nextRot, targetLevel);
  const nextH = footprintHeightFor(b.type, nextRot, targetLevel);
  const expandsFootprint = nextW > curW || nextH > curH;
  const dur = upgradeTimeSecondsFor(b.type, targetLevel);
  let nextState = deductTownCost(state, cost);
  nextState = returnHaulerCargoSafely(nextState, b);

  if (hasRelocate || expandsFootprint) {
    nextState = clearAndRefundRoadsUnderRect(
      nextState,
      nextMicroRow,
      nextMicroCol,
      nextW,
      nextH,
    );
    const sweptFinds = sweepNatureFindsInRect(
      nextState.natureFinds,
      nextMicroRow,
      nextMicroCol,
      nextW,
      nextH,
    );
    nextState = { ...nextState, natureFinds: sweptFinds };
  }

  const refreshedB =
    nextState.tiles.find((t) => t.row === row && t.col === col)?.building ?? b;
  const upgradingBuilding: PlacedBuilding = {
    ...refreshedB,
    row: hostTileRow,
    col: hostTileCol,
    microRow: nextMicroRow,
    microCol: nextMicroCol,
    rotated: nextRot,
    isUnderConstruction: true,
    isUpgrading: true,
    builderArrived: opts?.awaitPhysicalArrival ? false : true,
    constructionSecondsRemaining: dur,
    constructionSecondsTotal: dur,
    haulerTrip: null,
    ...(refreshedB.type === 'FARM_PLOT' ? { waterTrip: null } : {}),
  };

  nextState = {
    ...nextState,
    tiles: nextState.tiles.map((t) => {
      if (t.row === hostTileRow && t.col === hostTileCol) {
        return { ...t, building: upgradingBuilding };
      }
      if (t.row === row && t.col === col) {
        return { ...t, building: null };
      }
      return t;
    }),
  };

  return succeed(
    nextState,
    `Upgrading ${def.displayName} to Lv.${targetLevel} (${formatDurationCompact(dur)}).`,
  );
}

export function canSwapBuildings(
  state: TownState,
  buildingAId: string,
  buildingBId: string,
  nextRotatedA?: boolean,
): EngineActionResult {
  const tileA = state.tiles.find((t) => t.building?.id === buildingAId);
  const tileB = state.tiles.find((t) => t.building?.id === buildingBId);
  const bA = tileA?.building;
  const bB = tileB?.building;
  if (!tileA || !bA || !tileB || !bB) {
    return fail('NOT_FOUND', 'Building not found.');
  }
  if (bA.id === bB.id || (tileA.row === tileB.row && tileA.col === tileB.col)) {
    return fail('CANNOT_MOVE_BUILDING', 'Cannot swap a building with itself.');
  }
  if (!isMovableBuildingType(bA.type) || !isMovableBuildingType(bB.type)) {
    return fail('CANNOT_MOVE_BUILDING', 'Rim buildings cannot be swapped.');
  }
  if (bA.isUnderConstruction || bB.isUnderConstruction) {
    return fail('UNDER_CONSTRUCTION', 'Cannot swap buildings while under construction.');
  }

  const rotA = isRotatableBuilding(bA.type) ? (nextRotatedA ?? bA.rotated) : false;
  const wA = footprintWidthFor(bA.type, rotA, bA.level);
  const hA = footprintHeightFor(bA.type, rotA, bA.level);
  const wB = buildingFootprintWidth(bB);
  const hB = buildingFootprintHeight(bB);
  if (wA !== wB || hA !== hB) {
    return fail(
      'FOOTPRINT_OBSTRUCTED',
      'Only buildings with the exact same footprint can swap places.',
    );
  }

  const excludeSet = new Set<string>([bA.id, bB.id]);
  const checkA = canPlaceBuilding(
    state,
    bA.type,
    bB.microRow,
    bB.microCol,
    rotA,
    excludeSet,
    bA.level,
  );
  if (!checkA.ok) {
    return fail(
      checkA.code ?? 'FOOTPRINT_OBSTRUCTED',
      checkA.message ?? 'Cannot place building at swap target.',
    );
  }
  const checkB = canPlaceBuilding(
    state,
    bB.type,
    bA.microRow,
    bA.microCol,
    bB.rotated,
    excludeSet,
    bB.level,
  );
  if (!checkB.ok) {
    return fail(
      checkB.code ?? 'FOOTPRINT_OBSTRUCTED',
      checkB.message ?? 'Cannot place swap target at original location.',
    );
  }

  return succeed(state, 'OK');
}

export function swapBuildings(
  state: TownState,
  buildingAId: string,
  buildingBId: string,
  opts?: { readonly rotated?: boolean; readonly awaitPhysicalArrival?: boolean },
): EngineActionResult {
  const valid = canSwapBuildings(state, buildingAId, buildingBId, opts?.rotated);
  if (!valid.ok) return valid;

  const tileA = state.tiles.find((t) => t.building?.id === buildingAId)!;
  const tileB = state.tiles.find((t) => t.building?.id === buildingBId)!;
  const bA = tileA.building!;
  const rotA = isRotatableBuilding(bA.type) ? (opts?.rotated ?? bA.rotated) : false;

  // Return Hauler cargo on BOTH buildings BEFORE taking refreshed snapshots so zero cargo is lost
  // even when one building is a Storage Depot hauling directly from the other!
  let nextState = returnHaulerCargoSafely(state, bA);
  const bBAfterA = nextState.tiles.find((t) => t.building?.id === buildingBId)!.building!;
  nextState = returnHaulerCargoSafely(nextState, bBAfterA);

  const refreshedA = nextState.tiles.find((t) => t.building?.id === buildingAId)!.building!;
  const refreshedB = nextState.tiles.find((t) => t.building?.id === buildingBId)!.building!;

  const movedDist = Math.hypot(
    refreshedB.microRow - refreshedA.microRow,
    refreshedB.microCol - refreshedA.microCol,
  );
  const needsReArrival = Boolean(opts?.awaitPhysicalArrival) && movedDist > 2;

  const swappedA: PlacedBuilding = {
    ...refreshedA,
    row: tileB.row,
    col: tileB.col,
    microRow: refreshedB.microRow,
    microCol: refreshedB.microCol,
    rotated: rotA,
    ...(refreshedA.assignedWorkers > 0 && needsReArrival
      ? { workerArrived: false }
      : {}),
    haulerTrip: null,
    ...(refreshedA.type === 'FARM_PLOT' ? { waterTrip: null } : {}),
  };

  const swappedB: PlacedBuilding = {
    ...refreshedB,
    row: tileA.row,
    col: tileA.col,
    microRow: refreshedA.microRow,
    microCol: refreshedA.microCol,
    rotated: refreshedB.rotated,
    ...(refreshedB.assignedWorkers > 0 && needsReArrival
      ? { workerArrived: false }
      : {}),
    haulerTrip: null,
    ...(refreshedB.type === 'FARM_PLOT' ? { waterTrip: null } : {}),
  };

  nextState = {
    ...nextState,
    tiles: nextState.tiles.map((t) => {
      if (t.row === tileA.row && t.col === tileA.col) {
        return { ...t, building: swappedB };
      }
      if (t.row === tileB.row && t.col === tileB.col) {
        return { ...t, building: swappedA };
      }
      return t;
    }),
  };

  if (swappedA.type === 'TOWN_WELL' || swappedB.type === 'TOWN_WELL') {
    nextState = reconcileActiveWaterTripsAfterWellMove(nextState);
  }

  return succeed(
    nextState,
    `Swapped ${BUILDING_DEFINITIONS[refreshedA.type].displayName} and ${BUILDING_DEFINITIONS[refreshedB.type].displayName}.`,
  );
}

export interface NearbyPlacementResult {
  readonly microRow: number;
  readonly microCol: number;
  readonly isValid: boolean;
  readonly swapBuildingId: string | null;
  readonly swapBuildingType: BuildingType | null;
}

const CARDINAL_NUDGE_OFFSETS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const DIAGONAL_NUDGE_OFFSETS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export function findNearbyValidPlacement(
  state: TownState,
  type: BuildingType,
  rawMicroRow: number,
  rawMicroCol: number,
  exactMicroRow: number,
  exactMicroCol: number,
  rotated: boolean,
  opts?: {
    readonly movingBuildingId?: string | null;
    readonly checkLevel?: number;
    readonly cursorMicroRow?: number;
    readonly cursorMicroCol?: number;
    readonly allowSwap?: boolean;
  },
): NearbyPlacementResult {
  const rot = isRotatableBuilding(type) ? rotated : false;
  const movingId = opts?.movingBuildingId ?? undefined;
  const checkLevel = opts?.checkLevel ?? 1;

  // 1. Direct exact cell check
  if (
    canPlaceBuilding(state, type, rawMicroRow, rawMicroCol, rot, movingId, checkLevel).ok
  ) {
    return {
      microRow: rawMicroRow,
      microCol: rawMicroCol,
      isValid: true,
      swapBuildingId: null,
      swapBuildingType: null,
    };
  }

  // 2. Magnetic same-footprint building swap when moving an existing building (never during expanding upgrades)
  if (movingId) {
    const movingB = state.tiles.find((t) => t.building?.id === movingId)?.building ?? null;
    const isExpandingUpgrade =
      movingB !== null &&
      opts?.checkLevel !== undefined &&
      opts.checkLevel !== movingB.level;
    const allowSwap = opts?.allowSwap ?? !isExpandingUpgrade;
    if (movingB && allowSwap && !movingB.isUnderConstruction) {
      const hasCursor =
        opts?.cursorMicroRow !== undefined &&
        opts?.cursorMicroCol !== undefined &&
        Number.isFinite(opts.cursorMicroRow) &&
        Number.isFinite(opts.cursorMicroCol);

      if (hasCursor) {
        const cursorCand = getBuildingAtMicro(
          state,
          Math.floor(opts!.cursorMicroRow!),
          Math.floor(opts!.cursorMicroCol!),
        );
        if (
          cursorCand &&
          cursorCand.id !== movingId &&
          canSwapBuildings(state, movingId, cursorCand.id, rot).ok
        ) {
          return {
            microRow: cursorCand.microRow,
            microCol: cursorCand.microCol,
            isValid: true,
            swapBuildingId: cursorCand.id,
            swapBuildingType: cursorCand.type,
          };
        }
      } else {
        const fw = footprintWidthFor(type, rot, checkLevel);
        const fh = footprintHeightFor(type, rot, checkLevel);
        const swappableOverlaps: PlacedBuilding[] = [];
        for (const tile of state.tiles) {
          const cand = tile.building;
          if (!cand || cand.id === movingId) continue;
          const cW = buildingFootprintWidth(cand);
          const cH = buildingFootprintHeight(cand);
          const overlaps =
            rawMicroRow < cand.microRow + cH &&
            rawMicroRow + fh > cand.microRow &&
            rawMicroCol < cand.microCol + cW &&
            rawMicroCol + fw > cand.microCol;
          if (!overlaps) continue;
          if (canSwapBuildings(state, movingId, cand.id, rot).ok) {
            swappableOverlaps.push(cand);
          }
        }
        if (swappableOverlaps.length === 1) {
          const target = swappableOverlaps[0]!;
          return {
            microRow: target.microRow,
            microCol: target.microCol,
            isValid: true,
            swapBuildingId: target.id,
            swapBuildingType: target.type,
          };
        }
      }
    }
  }

  // 3. Radius-1 auto-nudge: cardinal offsets first, then diagonal offsets
  for (const ring of [CARDINAL_NUDGE_OFFSETS, DIAGONAL_NUDGE_OFFSETS] as const) {
    let bestR = rawMicroRow;
    let bestC = rawMicroCol;
    let bestDistSq = Number.POSITIVE_INFINITY;
    let found = false;

    for (const [dr, dc] of ring) {
      const mr = rawMicroRow + dr;
      const mc = rawMicroCol + dc;
      if (!canPlaceBuilding(state, type, mr, mc, rot, movingId, checkLevel).ok) {
        continue;
      }
      const distSq = (mr - exactMicroRow) ** 2 + (mc - exactMicroCol) ** 2;
      if (!found || distSq < bestDistSq) {
        found = true;
        bestDistSq = distSq;
        bestR = mr;
        bestC = mc;
      }
    }

    if (found) {
      return {
        microRow: bestR,
        microCol: bestC,
        isValid: true,
        swapBuildingId: null,
        swapBuildingType: null,
      };
    }
  }

  // 4. No valid nearby spot
  return {
    microRow: rawMicroRow,
    microCol: rawMicroCol,
    isValid: false,
    swapBuildingId: null,
    swapBuildingType: null,
  };
}

export function moveBuilding(
  state: TownState,
  buildingId: string,
  newMicroRow: number,
  newMicroCol: number,
  rotated?: boolean,
  opts?: {
    readonly awaitPhysicalArrival?: boolean;
    readonly swapBuildingId?: string;
  },
): EngineActionResult {
  if (!isValidGridCoordInt(newMicroRow) || !isValidGridCoordInt(newMicroCol)) {
    return fail('OUT_OF_BOUNDS', 'Target coordinates are out of bounds.');
  }
  const sourceTile = state.tiles.find((t) => t.building?.id === buildingId);
  const b = sourceTile?.building;
  if (!sourceTile || !b) return fail('NOT_FOUND', 'Building not found.');
  if (!isMovableBuildingType(b.type)) {
    return fail('CANNOT_MOVE_BUILDING', `${BUILDING_DEFINITIONS[b.type].displayName} is anchored to its rim plot.`);
  }

  if (opts?.swapBuildingId) {
    const targetB = state.tiles.find((t) => t.building?.id === opts.swapBuildingId)?.building;
    if (
      !targetB ||
      targetB.microRow !== newMicroRow ||
      targetB.microCol !== newMicroCol
    ) {
      return fail(
        'SWAP_TARGET_MISMATCH',
        'Swap target building no longer matches that location.',
      );
    }
    return swapBuildings(state, buildingId, opts.swapBuildingId, {
      rotated,
      awaitPhysicalArrival: opts.awaitPhysicalArrival,
    });
  }

  const rot = isRotatableBuilding(b.type) ? (rotated ?? b.rotated) : false;
  const checkLevel = b.isUpgrading ? b.level + 1 : b.level;
  const check = canPlaceBuilding(
    state,
    b.type,
    newMicroRow,
    newMicroCol,
    rot,
    b.id,
    checkLevel,
  );
  if (!check.ok) {
    return fail(check.code ?? 'FOOTPRINT_OBSTRUCTED', check.message ?? 'Cannot move building here.');
  }

  const fw = footprintWidthFor(b.type, rot, checkLevel);
  const fh = footprintHeightFor(b.type, rot, checkLevel);
  const hostTile = findFreeHostTileForFootprint(
    state,
    b.type,
    newMicroRow,
    newMicroCol,
    fw,
    fh,
    b.id,
  );
  if (!hostTile) {
    return fail('NO_HOST_TILE', 'No free host plot available here.');
  }

  let nextState = returnHaulerCargoSafely(state, b);
  nextState = clearAndRefundRoadsUnderRect(nextState, newMicroRow, newMicroCol, fw, fh);
  const sweptFinds = sweepNatureFindsInRect(
    nextState.natureFinds,
    newMicroRow,
    newMicroCol,
    fw,
    fh,
  );
  const refreshedSource =
    nextState.tiles.find((t) => t.building?.id === buildingId)?.building ?? b;
  const movedDist = Math.hypot(
    newMicroRow - refreshedSource.microRow,
    newMicroCol - refreshedSource.microCol,
  );
  const needsReArrival = Boolean(opts?.awaitPhysicalArrival) && movedDist > 2;
  const movedBuilding: PlacedBuilding = {
    ...refreshedSource,
    row: hostTile.row,
    col: hostTile.col,
    microRow: newMicroRow,
    microCol: newMicroCol,
    rotated: rot,
    ...(refreshedSource.isUnderConstruction && needsReArrival
      ? { builderArrived: false }
      : {}),
    ...(!refreshedSource.isUnderConstruction &&
    refreshedSource.assignedWorkers > 0 &&
    needsReArrival
      ? { workerArrived: false }
      : {}),
    haulerTrip: null,
    ...(refreshedSource.type === 'FARM_PLOT' ? { waterTrip: null } : {}),
  };

  nextState = {
    ...nextState,
    natureFinds: sweptFinds,
    tiles: nextState.tiles.map((t) => {
      if (t.row === hostTile.row && t.col === hostTile.col) {
        return { ...t, building: movedBuilding };
      }
      if (t.row === sourceTile.row && t.col === sourceTile.col) {
        return { ...t, building: null };
      }
      return t;
    }),
  };

  if (b.type === 'TOWN_WELL') {
    nextState = reconcileActiveWaterTripsAfterWellMove(nextState);
  }

  return succeed(nextState, `Moved ${BUILDING_DEFINITIONS[b.type].displayName} cleanly.`);
}

export function demolishBuilding(
  state: TownState,
  row: number,
  col: number,
): EngineActionResult {
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Building not found.');
  if (b.type === 'TOWN_HALL') {
    return fail('CANNOT_DEMOLISH_TOWN_HALL', 'Your Town Hall cannot be demolished.');
  }
  if (b.type === 'TOWN_WELL') {
    return fail(
      'CANNOT_DEMOLISH_TOWN_WELL',
      'Your Town Well is a permanent landmark and cannot be demolished.',
    );
  }
  if (b.type === 'COTTAGE' && countBuildingsOfType(state, 'COTTAGE') <= 1) {
    const cotCost = buildCostFor('COTTAGE');
    if (!canAffordTownCost(state, cotCost)) {
      return fail(
        'LAST_COTTAGE_PROTECTED',
        'Cannot demolish your last Cottage without enough resources to rebuild one.',
      );
    }
  }

  const afterCargoReturn = returnHaulerCargoSafely(state, b);
  const invested = cumulativeInvestmentForBuilding(b.type, b.level, b.isUpgrading);
  const refund = halfRefundForTownCost(invested);

  const tilesAfterRemoval = afterCargoReturn.tiles.map((t) =>
    t.row === row && t.col === col ? { ...t, building: null } : t,
  );
  const remainingCaps = calculateCoreMaterialCaps({
    ...afterCargoReturn,
    tiles: tilesAfterRemoval,
  });
  let nextInv = afterCargoReturn.inventory;

  // Enforce stockpile caps when a Storage Yard is demolished so excess materials cannot bypass storage requirements.
  for (const matId of ALL_CORE_MATERIAL_IDS) {
    const curAmt = getItemCount(nextInv, matId);
    const maxAllowed = remainingCaps[matId];
    if (curAmt > maxAllowed) {
      nextInv = subtractItemBag(nextInv, { [matId]: curAmt - maxAllowed });
    }
  }

  for (const [k, v] of Object.entries(refund.items)) {
    if (!isValidStorableItemId(k) || !v || v <= 0) continue;
    if (isCoreMaterialId(k)) {
      nextInv = addCoreMaterialClamped(nextInv, remainingCaps, k, v).inventory;
    } else {
      nextInv = addItemToBagUnclamped(nextInv, k, v);
    }
  }

  let nextSeedPouch = afterCargoReturn.seedPouch;
  if (b.type === 'FARM_PLOT' && b.storedSeeds) {
    const remainingRpgCap = calculateRpgInventorySlotCap({
      ...afterCargoReturn,
      tiles: tilesAfterRemoval,
    });
    const thLv = getTownHallLevel(afterCargoReturn);
    for (const seedId of ALL_SEED_IDS) {
      const have = getSeedCount(b.storedSeeds, seedId);
      if (have <= 0) continue;
      const room = maxAddableToRpgInventory(
        nextSeedPouch,
        nextInv,
        thLv,
        { kind: 'seed', seedId },
        { explicitSlotCap: remainingRpgCap },
      );
      const fit = Math.min(have, room);
      if (fit > 0) {
        nextSeedPouch = addSeedToPouch(nextSeedPouch, seedId, fit);
      }
    }
  }

  const nextHungerInterval = Math.max(
    1,
    effectiveHungerEffortIntervalSeconds({ tiles: tilesAfterRemoval }),
  );
  let nextState: TownState = {
    ...afterCargoReturn,
    inventory: nextInv,
    seedPouch: nextSeedPouch,
    foodConsumptionRemainderSeconds:
      afterCargoReturn.foodConsumptionRemainderSeconds % nextHungerInterval,
    tiles: tilesAfterRemoval,
  };
  nextState = reconcileExcessAssignedWorkers(nextState);

  return succeed(
    nextState,
    `Demolished ${BUILDING_DEFINITIONS[b.type].displayName} (50% refund returned).`,
  );
}

// ===========================================================================
// WORKERS & MENU-BASED INDIVIDUAL ITEM COLLECTION
// ===========================================================================

export function assignWorkers(
  state: TownState,
  row: number,
  col: number,
  deltaWorkers: 1 | -1,
  opts?: { readonly awaitPhysicalArrival?: boolean },
): EngineActionResult {
  if (deltaWorkers !== 1 && deltaWorkers !== -1) {
    return fail('INVALID_WORKER_DELTA', 'Worker delta must be +1 or -1.');
  }
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Building not found.');
  if (b.isUnderConstruction) {
    return fail('UNDER_CONSTRUCTION', 'Cannot change staffing while under construction.');
  }
  const maxW = buildingMaxWorkers(b);
  if (maxW <= 0) {
    return fail('WORKERS_NOT_ACCEPTED', `${BUILDING_DEFINITIONS[b.type].displayName} does not accept workers.`);
  }
  if (deltaWorkers === -1) {
    if (b.assignedWorkers <= 0) {
      return fail('NO_WORKERS_TO_REMOVE', 'No worker assigned here.');
    }
    const nextAssigned = Math.max(0, b.assignedWorkers - 1);
    const safeState = nextAssigned <= 0 ? returnHaulerCargoSafely(state, b) : state;
    const nextWaterTrip =
      b.type === 'FARM_PLOT'
        ? nextAssigned <= 0
          ? null
          : nextAssigned === 1 && b.waterTrip?.workerSlotIndex === 1
            ? { ...b.waterTrip, workerSlotIndex: 0 as const }
            : b.waterTrip
        : b.waterTrip;
    const nextState: TownState = {
      ...safeState,
      tiles: safeState.tiles.map((t) =>
        t.row === row && t.col === col && t.building
          ? {
              ...t,
              building: {
                ...t.building,
                assignedWorkers: nextAssigned,
                workerArrived: nextAssigned > 0 ? t.building.workerArrived : undefined,
                haulerTrip: nextAssigned > 0 ? t.building.haulerTrip : null,
                ...(t.building.type === 'FARM_PLOT' ? { waterTrip: nextWaterTrip } : {}),
              },
            }
          : t,
      ),
    };
    return succeed(nextState, `Unassigned ${BUILDING_DEFINITIONS[b.type].workerRoleTitle}.`);
  }

  if (b.assignedWorkers >= maxW) {
    return fail(
      'WORKER_LIMIT_REACHED',
      maxW > 1
        ? 'All worker slots are already filled.'
        : 'Building already has a worker assigned.',
    );
  }
  if (calculateAvailableWorkers(state) < 1) {
    return fail('NO_IDLE_VILLAGERS', 'No idle villagers available — build or upgrade a Cottage.');
  }

  const nextState: TownState = {
    ...state,
    tiles: state.tiles.map((t) =>
      t.row === row && t.col === col && t.building
        ? {
            ...t,
            building: {
              ...t.building,
              assignedWorkers: t.building.assignedWorkers + 1,
              // Only gate production on physical arrival when going 0 -> 1 so adding a 2nd worker
              // never stalls an already-working 1st villager mid-cycle.
              workerArrived:
                t.building.assignedWorkers === 0
                  ? opts?.awaitPhysicalArrival
                    ? false
                    : true
                  : t.building.workerArrived,
            },
          }
        : t,
    ),
  };
  return succeed(nextState, `Assigned ${BUILDING_DEFINITIONS[b.type].workerRoleTitle}.`);
}

/**
 * Menu-based individual item collection:
 * - Default (`!opts?.feedPantry`): collects all available units of `itemId` from `building.storedItems`
 *   into its matching Storage depot up to remaining free weight capacity (keeping cooked dishes tradable).
 * - Direct Pantry (`opts?.feedPantry === true`): feeds edible dishes directly from the building crate
 *   into Town Pantry Rations in 1 step, leaving any overflow cleanly in the crate.
 */
export function collectBuildingItem(
  state: TownState,
  row: number,
  col: number,
  itemId: StorableItemId,
  opts?: {
    readonly feedPantry?: boolean;
    readonly quantity?: number;
    readonly allowOverfill?: boolean;
    readonly guardOverfillWaste?: boolean;
  },
): EngineActionResult {
  if (!isValidStorableItemId(itemId)) {
    return fail('NOT_FOUND', 'Unknown item.');
  }
  if (
    opts?.quantity !== undefined &&
    (!Number.isSafeInteger(opts.quantity) || opts.quantity <= 0)
  ) {
    return fail('INVALID_QUANTITY', 'Choose at least 1 unit.');
  }
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Building not found.');

  const storedQty = getItemCount(b.storedItems, itemId);
  if (storedQty <= 0) {
    return fail(
      'NOTHING_TO_COLLECT',
      `No ${ITEM_DEFINITIONS[itemId].displayName} stored in this building.`,
    );
  }

  const def = ITEM_DEFINITIONS[itemId];

  if (opts?.feedPantry === true) {
    if (def.pantryRations <= 0) {
      return fail(
        'ITEM_NOT_EDIBLE',
        `${def.displayName} cannot be fed to the town.`,
      );
    }
    if (state.pantryRations >= MAX_TOWN_FOOD_RATIONS) {
      return fail('PANTRY_FULL', 'Everyone in town is already Satisfied.');
    }
    const gainPerUnit = effectiveMealAppetiteGain(state, itemId);
    const shouldGuardWaste =
      opts.guardOverfillWaste === true || opts.allowOverfill === false;
    if (
      shouldGuardWaste &&
      MAX_TOWN_FOOD_RATIONS - state.pantryRations < Math.ceil(gainPerUnit * 0.55)
    ) {
      return fail(
        'PANTRY_NEARLY_FULL',
        `Town Food is nearly full — save ${def.displayName} in your Bag so it isn't wasted.`,
      );
    }
    const requestedQty = opts.quantity !== undefined ? opts.quantity : 1;
    const neededQty = Math.max(
      1,
      Math.ceil((MAX_TOWN_FOOD_RATIONS - state.pantryRations) / gainPerUnit),
    );
    const consumedQty = Math.min(storedQty, requestedQty, neededQty);
    const maxPantryCap =
      consumedQty === 1 ? MAX_WELL_FED_TOWN_FOOD_RATIONS : MAX_TOWN_FOOD_RATIONS;
    const nextPantry = Math.min(
      maxPantryCap,
      state.pantryRations + consumedQty * gainPerUnit,
    );
    const nextStored = subtractItemBag(b.storedItems, { [itemId]: consumedQty });
    const appetite = describeTownAppetite(nextPantry);
    const nextState: TownState = {
      ...state,
      pantryRations: nextPantry,
      tiles: state.tiles.map((t) =>
        t.row === row && t.col === col && t.building
          ? { ...t, building: { ...t.building, storedItems: nextStored } }
          : t,
      ),
    };
    return succeed(
      nextState,
      `Fed ${consumedQty}× ${def.displayName} (${appetite.label}).`,
    );
  }

  const targetCollectQty =
    opts?.quantity !== undefined ? Math.min(storedQty, opts.quantity) : storedQty;
  const thLevel = getTownHallLevel(state);
  const slotCap = calculateRpgInventorySlotCap(state);

  let nextInventory: ItemBag;
  let added = 0;

  if (isCoreMaterialId(itemId)) {
    const caps = calculateCoreMaterialCaps(state);
    const res = addCoreMaterialClamped(state.inventory, caps, itemId, targetCollectQty);
    nextInventory = res.inventory;
    added = res.added;
  } else {
    const rpgMaxAddable = maxAddableToRpgInventory(
      state.seedPouch,
      state.inventory,
      thLevel,
      { kind: 'item', itemId },
      { explicitSlotCap: slotCap },
    );
    if (rpgMaxAddable > 0) {
      added = Math.min(targetCollectQty, rpgMaxAddable);
      nextInventory = addItemToBagUnclamped(state.inventory, itemId, added);
    } else {
      nextInventory = state.inventory;
    }
  }

  let nextSeedPouch = state.seedPouch;
  let nextStoredSeeds = b.storedSeeds;
  let sweptSeedsCount = 0;
  if (b.type === 'FARM_PLOT' && b.storedSeeds) {
    let remPouch: SeedPouch = b.storedSeeds;
    for (const seedId of ALL_SEED_IDS) {
      const have = getSeedCount(remPouch, seedId);
      if (have <= 0) continue;
      const fit = maxAddableToRpgInventory(
        nextSeedPouch,
        nextInventory,
        thLevel,
        { kind: 'seed', seedId },
        { explicitSlotCap: slotCap },
      );
      const moveQty = Math.min(have, fit);
      if (moveQty > 0) {
        nextSeedPouch = addSeedToPouch(nextSeedPouch, seedId, moveQty);
        remPouch = subtractSeedFromPouch(remPouch, seedId, moveQty);
        sweptSeedsCount += moveQty;
      }
    }
    nextStoredSeeds = Object.keys(remPouch).length > 0 ? remPouch : undefined;
  }

  if (added <= 0 && sweptSeedsCount <= 0) {
    if (isCoreMaterialId(itemId)) {
      return fail(
        'STORAGE_FULL',
        `${def.displayName} storage is full — build or upgrade storage to hold more.`,
      );
    }
    return fail(
      'STORAGE_FULL',
      'Inventory slots full — craft, feed cooked dishes, or discard a stack first.',
    );
  }

  const nextStored =
    added > 0 ? subtractItemBag(b.storedItems, { [itemId]: added }) : b.storedItems;
  const nextState: TownState = {
    ...state,
    inventory: nextInventory,
    seedPouch: nextSeedPouch,
    tiles: state.tiles.map((t) =>
      t.row === row && t.col === col && t.building
        ? {
            ...t,
            building: {
              ...t.building,
              storedItems: nextStored,
              ...(b.type === 'FARM_PLOT' ? { storedSeeds: nextStoredSeeds } : {}),
            },
          }
        : t,
    ),
  };

  const msg =
    added > 0 && sweptSeedsCount > 0
      ? `Collected +${added} ${def.displayName} (+${sweptSeedsCount} Seed${sweptSeedsCount === 1 ? '' : 's'}).`
      : added > 0
        ? `Collected +${added} ${def.displayName}.`
        : `Collected +${sweptSeedsCount} Seed${sweptSeedsCount === 1 ? '' : 's'}.`;

  return succeed(nextState, msg);
}

// ===========================================================================
// AGRICULTURE: MANUAL BED PLANTING (ASSIGNED FARMER REQUIRED)
// ===========================================================================

export function plantFarmBed(
  state: TownState,
  row: number,
  col: number,
  bedIndex: number,
  seedId: SeedItemId,
): EngineActionResult {
  if (!isValidSeedItemId(seedId)) {
    return fail('NOT_FOUND', 'Unknown seed type.');
  }
  if (!Number.isSafeInteger(bedIndex)) {
    return fail('INVALID_BED_INDEX', 'Invalid farm bed selected.');
  }
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Farm Plot not found.');
  if (b.type !== 'FARM_PLOT') return fail('NOT_A_FARM', 'Only Farm Plots can plant crops.');
  if (!isBuildingOperational(b)) {
    return fail('UNDER_CONSTRUCTION', 'Wait until Farm Plot construction finishes.');
  }
  if (b.assignedWorkers <= 0) {
    return fail('NO_WORKER_ASSIGNED', 'Assign a Farmer to this Farm Plot before planting seeds.');
  }
  if (!isSeedUnlockedForTownHall(seedId, getTownHallLevel(state))) {
    return fail(
      'SEED_LOCKED',
      `${SEED_DEFINITIONS[seedId].displayName} unlock at Town Hall Lv.${SEED_DEFINITIONS[seedId].unlockTownHallLevel}.`,
    );
  }
  if (getSeedCount(state.seedPouch, seedId) < 1) {
    return fail(
      'INSUFFICIENT_SEEDS',
      `No ${SEED_DEFINITIONS[seedId].displayName} in your Seed Pouch — trade at the Seed Wagon or gather Wild Grain Pouches.`,
    );
  }

  const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
  const targetBed = beds.find((bed) => bed.bedIndex === bedIndex);
  if (!targetBed) return fail('INVALID_BED_INDEX', 'Invalid farm bed selected.');
  if (targetBed.seedId !== null) {
    return fail('BED_ALREADY_PLANTED', 'This bed already has a crop growing.');
  }

  const maxWater = farmMaxWaterForLevel(b.level);
  const curWater = Math.max(0, Math.min(maxWater, b.waterCurrent ?? maxWater));
  const waterCost = seedWaterCost(seedId);
  if (curWater < waterCost) {
    return fail(
      'INSUFFICIENT_WATER',
      `Need ${waterCost} Water to plant ${SEED_DEFINITIONS[seedId].displayName} (${curWater}/${maxWater} available — your Farmer will fetch more from the Town Well).`,
    );
  }

  const seedDef = SEED_DEFINITIONS[seedId];
  const nextBeds: FarmBedState[] = beds.map((bed) =>
    bed.bedIndex === bedIndex
      ? {
          bedIndex,
          seedId,
          elapsedSeconds: 0,
          totalSeconds: seedDef.growSeconds,
          lastSeedId: seedId,
        }
      : bed,
  );

  const nextState: TownState = {
    ...state,
    seedPouch: subtractSeedFromPouch(state.seedPouch, seedId, 1),
    tiles: state.tiles.map((t) =>
      t.row === row && t.col === col && t.building
        ? {
            ...t,
            building: {
              ...t.building,
              cropBeds: nextBeds,
              waterCurrent: curWater - waterCost,
            },
          }
        : t,
    ),
  };

  return succeed(
    nextState,
    `Planted ${seedDef.displayName} in Bed #${bedIndex + 1} (${formatDurationCompact(seedDef.growSeconds)}).`,
  );
}

/**
 * Clears any growing crop bed back to empty soil (`0` seed refund, `0` XP).
 * Works even at `0` Pantry Rations and even with `0` assigned Farmers so towns
 * are never trapped in a non-Wheat starvation freeze.
 */
export function uprootFarmBed(
  state: TownState,
  row: number,
  col: number,
  bedIndex: number,
): EngineActionResult {
  if (!Number.isSafeInteger(row) || !Number.isSafeInteger(col)) {
    return fail('OUT_OF_BOUNDS', 'Invalid farm coordinates.');
  }
  if (!Number.isSafeInteger(bedIndex)) {
    return fail('INVALID_BED_INDEX', 'Invalid farm bed selected.');
  }
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Farm Plot not found.');
  if (b.type !== 'FARM_PLOT') return fail('NOT_A_FARM', 'Only Farm Plots have crop beds.');
  if (!isBuildingOperational(b)) {
    return fail('UNDER_CONSTRUCTION', 'Wait until Farm Plot construction finishes.');
  }

  const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
  const targetBed = beds.find((bed) => bed.bedIndex === bedIndex);
  if (!targetBed) return fail('INVALID_BED_INDEX', 'Invalid farm bed selected.');
  if (targetBed.seedId === null) {
    return fail('BED_EMPTY', 'This farm bed is already empty.');
  }

  const prevSeedName = SEED_DEFINITIONS[targetBed.seedId].displayName;
  const nextBeds: FarmBedState[] = beds.map((bed) =>
    bed.bedIndex === bedIndex
      ? {
          bedIndex,
          seedId: null,
          elapsedSeconds: 0,
          totalSeconds: 0,
          ...(bed.lastSeedId ? { lastSeedId: bed.lastSeedId } : {}),
        }
      : bed,
  );

  const nextState: TownState = {
    ...state,
    tiles: state.tiles.map((t) =>
      t.row === row && t.col === col && t.building
        ? { ...t, building: { ...t.building, cropBeds: nextBeds } }
        : t,
    ),
  };

  return succeed(
    nextState,
    `Uprooted ${prevSeedName} from Bed #${bedIndex + 1} (ready to replant).`,
  );
}

/**
 * Plants every empty bed inside a Farm Plot in 1 tap using `seedId` from `seedPouch`,
 * bounded cleanly by available seeds and water barrel supply.
 */
export function plantAllFarmBeds(
  state: TownState,
  row: number,
  col: number,
  seedId: SeedItemId,
): EngineActionResult {
  if (!isValidSeedItemId(seedId)) {
    return fail('NOT_FOUND', 'Unknown seed type.');
  }
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Farm Plot not found.');
  if (b.type !== 'FARM_PLOT') return fail('NOT_A_FARM', 'Only Farm Plots can plant crops.');
  if (!isBuildingOperational(b)) {
    return fail('UNDER_CONSTRUCTION', 'Wait until Farm Plot construction finishes.');
  }
  if (b.assignedWorkers <= 0) {
    return fail('NO_WORKER_ASSIGNED', 'Assign a Farmer to this Farm Plot before planting seeds.');
  }
  if (!isSeedUnlockedForTownHall(seedId, getTownHallLevel(state))) {
    return fail(
      'SEED_LOCKED',
      `${SEED_DEFINITIONS[seedId].displayName} unlock at Town Hall Lv.${SEED_DEFINITIONS[seedId].unlockTownHallLevel}.`,
    );
  }
  const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
  const emptyCount = beds.filter((bed) => bed.seedId === null).length;
  if (emptyCount === 0) {
    return fail('BED_ALREADY_PLANTED', 'All beds in this Farm Plot are already planted.');
  }
  const ownedSeeds = getSeedCount(state.seedPouch, seedId);
  if (ownedSeeds < 1) {
    return fail(
      'INSUFFICIENT_SEEDS',
      `No ${SEED_DEFINITIONS[seedId].displayName} in your Seed Pouch.`,
    );
  }
  const maxWater = farmMaxWaterForLevel(b.level);
  let curWater = Math.max(0, Math.min(maxWater, b.waterCurrent ?? maxWater));
  const waterCost = seedWaterCost(seedId);
  if (curWater < waterCost) {
    return fail(
      'INSUFFICIENT_WATER',
      `Need ${waterCost} Water to plant ${SEED_DEFINITIONS[seedId].displayName} (${curWater}/${maxWater} available).`,
    );
  }

  const seedDef = SEED_DEFINITIONS[seedId];
  let seedsLeft = ownedSeeds;
  let plantedCount = 0;
  const nextBeds: FarmBedState[] = beds.map((bed) => {
    if (bed.seedId !== null || seedsLeft < 1 || curWater < waterCost) return bed;
    seedsLeft -= 1;
    curWater -= waterCost;
    plantedCount += 1;
    return {
      bedIndex: bed.bedIndex,
      seedId,
      elapsedSeconds: 0,
      totalSeconds: seedDef.growSeconds,
      lastSeedId: seedId,
    };
  });

  if (plantedCount === 0) {
    return fail('BED_ALREADY_PLANTED', 'No beds could be planted.');
  }

  const nextState: TownState = {
    ...state,
    seedPouch: subtractSeedFromPouch(state.seedPouch, seedId, plantedCount),
    tiles: state.tiles.map((t) =>
      t.row === row && t.col === col && t.building
        ? {
            ...t,
            building: {
              ...t.building,
              cropBeds: nextBeds,
              waterCurrent: curWater,
            },
          }
        : t,
    ),
  };

  return succeed(
    nextState,
    `Planted ${plantedCount} bed${plantedCount === 1 ? '' : 's'} with ${seedDef.displayName}.`,
  );
}

/**
 * Harvests all ripe beds on a Farm Plot (triggering Auto-Replant if enabled and seeds + water
 * allow) AND collects waiting crops/seeds from the plot's crate in 1 tap.
 */
export function harvestAllFarmBeds(
  state: TownState,
  row: number,
  col: number,
): EngineActionResult {
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Farm Plot not found.');
  if (b.type !== 'FARM_PLOT') return fail('NOT_A_FARM', 'Only Farm Plots can harvest crops.');
  if (!isBuildingOperational(b)) {
    return fail('UNDER_CONSTRUCTION', 'Wait until Farm Plot construction finishes.');
  }

  const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
  let stored: ItemBag = b.storedItems;
  let storedSeeds: SeedPouch | undefined = b.storedSeeds;
  let nextPouch = state.seedPouch;
  let harvestSerial = state.harvestSerial ?? 0;
  let pantryRations = state.pantryRations;
  let foodRem = state.foodConsumptionRemainderSeconds;
  const hungerInterval = Math.max(1, effectiveHungerEffortIntervalSeconds(state));
  const maxWater = farmMaxWaterForLevel(b.level);
  let curWater = Math.max(0, Math.min(maxWater, b.waterCurrent ?? maxWater));
  const autoReplant = Boolean(b.autoReplant);
  let harvestedBeds = 0;
  let replantedBeds = 0;

  const nextBeds: FarmBedState[] = beds.map((bed) => {
    if (!bed.seedId || bed.totalSeconds <= 0 || bed.elapsedSeconds + 1e-7 < bed.totalSeconds) {
      return bed;
    }
    const seedDef = SEED_DEFINITIONS[bed.seedId];
    const yieldQty = farmPlotYieldPerBedForLevel(b.level, bed.seedId);
    stored = addItemToBagUnclamped(stored, seedDef.cropId, yieldQty);
    harvestedBeds += 1;

    if (pantryRations > 0) {
      foodRem += cropHarvestEffortSeconds(bed.seedId, bed.totalSeconds);
      const whole = Math.floor((foodRem + 1e-9) / hungerInterval);
      if (whole > 0) {
        pantryRations = Math.max(0, pantryRations - whole);
        foodRem = pantryRations <= 0 ? 0 : Math.max(0, foodRem - whole * hungerInterval);
      }
    }

    harvestSerial += 1;
    if (rollHybridSeedReturn(state.worldSeed, harvestSerial, bed.seedId)) {
      const room = Math.max(0, SEED_POUCH_MAX_PER_VARIETY - getSeedCount(nextPouch, bed.seedId));
      if (room >= 1) nextPouch = addSeedToPouch(nextPouch, bed.seedId, 1);
      else storedSeeds = addSeedToPouch(storedSeeds, bed.seedId, 1);
    }

    const rememberSeed = bed.seedId;
    const waterCost = seedWaterCost(rememberSeed);
    if (
      autoReplant &&
      b.assignedWorkers > 0 &&
      getSeedCount(nextPouch, rememberSeed) >= 1 &&
      curWater >= waterCost
    ) {
      nextPouch = subtractSeedFromPouch(nextPouch, rememberSeed, 1);
      curWater -= waterCost;
      replantedBeds += 1;
      return {
        bedIndex: bed.bedIndex,
        seedId: rememberSeed,
        elapsedSeconds: 0,
        totalSeconds: seedDef.growSeconds,
        lastSeedId: rememberSeed,
      };
    }

    return {
      bedIndex: bed.bedIndex,
      seedId: null,
      elapsedSeconds: 0,
      totalSeconds: 0,
      lastSeedId: rememberSeed,
    };
  });

  // Also sweep any waiting crops/seeds from the crate straight into storage/Bag/Pouch
  let nextInventory = state.inventory;
  const matCaps = calculateCoreMaterialCaps(state);
  const slotCap = calculateRpgInventorySlotCap(state);
  const thLv = getTownHallLevel(state);
  let collectedUnits = 0;

  if (storedSeeds) {
    const remSeeds: MutableSeedPouch = { ...storedSeeds };
    for (const [sk, rawQty] of Object.entries(storedSeeds)) {
      if (!isValidSeedItemId(sk) || !rawQty || rawQty <= 0) continue;
      const room = Math.max(0, SEED_POUCH_MAX_PER_VARIETY - getSeedCount(nextPouch, sk));
      const take = Math.min(Math.floor(rawQty), room);
      if (take > 0) {
        nextPouch = addSeedToPouch(nextPouch, sk, take);
        collectedUnits += take;
        const left = Math.floor(rawQty) - take;
        if (left > 0) remSeeds[sk] = left;
        else delete remSeeds[sk];
      }
    }
    storedSeeds = Object.keys(remSeeds).length > 0 ? remSeeds : undefined;
  }

  const remStored: MutableItemBag = { ...stored };
  for (const [k, rawQty] of Object.entries(stored)) {
    if (!isValidStorableItemId(k) || !rawQty || rawQty <= 0) continue;
    const qty = Math.floor(rawQty);
    let take = 0;
    if (isCoreMaterialId(k)) {
      const res = addCoreMaterialClamped(nextInventory, matCaps, k, qty);
      nextInventory = res.inventory;
      take = res.added;
    } else {
      const room = maxAddableToRpgInventory(
        nextPouch,
        nextInventory,
        thLv,
        { kind: 'item', itemId: k },
        { explicitSlotCap: slotCap },
      );
      take = Math.min(qty, room);
      if (take > 0) {
        nextInventory = addItemToBagUnclamped(nextInventory, k, take);
      }
    }
    if (take > 0) {
      collectedUnits += take;
      const left = qty - take;
      if (left > 0) remStored[k] = left;
      else delete remStored[k];
    }
  }
  stored = remStored;

  if (harvestedBeds === 0 && collectedUnits === 0) {
    return fail('NOTHING_TO_COLLECT', 'No ready crops or stored harvest to collect.');
  }

  const cleanSeeds = storedSeeds && Object.keys(storedSeeds).length > 0 ? storedSeeds : undefined;
  const nextState: TownState = {
    ...state,
    inventory: nextInventory,
    seedPouch: nextPouch,
    pantryRations,
    foodConsumptionRemainderSeconds: foodRem,
    harvestSerial,
    tiles: state.tiles.map((t) =>
      t.row === row && t.col === col && t.building
        ? {
            ...t,
            building: {
              ...t.building,
              cropBeds: nextBeds,
              storedItems: stored,
              storedSeeds: cleanSeeds,
              waterCurrent: curWater,
            },
          }
        : t,
    ),
  };

  const parts: string[] = [];
  if (harvestedBeds > 0) parts.push(`Harvested ${harvestedBeds} bed${harvestedBeds === 1 ? '' : 's'}`);
  if (replantedBeds > 0) parts.push(`replanted ${replantedBeds}`);
  if (collectedUnits > 0) parts.push(`collected ${collectedUnits} item${collectedUnits === 1 ? '' : 's'}`);
  return succeed(nextState, `${parts.join(' · ')}.`);
}

/**
 * Toggles per-plot Auto-Replant (when enabled, harvested beds automatically re-sow
 * `lastSeedId` from `seedPouch` if seeds and water allow, pausing cleanly at `0` seeds).
 */
export function setFarmAutoReplant(
  state: TownState,
  row: number,
  col: number,
  enabled: boolean,
): EngineActionResult {
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Farm Plot not found.');
  if (b.type !== 'FARM_PLOT') return fail('NOT_A_FARM', 'Only Farm Plots support Auto-Replant.');
  if (!isBuildingOperational(b)) {
    return fail('UNDER_CONSTRUCTION', 'Wait until Farm Plot construction finishes.');
  }
  const nextState: TownState = {
    ...state,
    tiles: state.tiles.map((t) =>
      t.row === row && t.col === col && t.building
        ? { ...t, building: { ...t.building, autoReplant: Boolean(enabled) } }
        : t,
    ),
  };
  return succeed(
    nextState,
    enabled ? 'Auto-Replant enabled for this Farm Plot.' : 'Auto-Replant paused.',
  );
}

/**
 * Permanently composts `quantity` units of a storable inventory item (`0` XP, `0` refund)
 * to free depot weight space — eliminates Full-Barn softlocks cleanly.
 */
export function compostInventoryItem(
  state: TownState,
  itemId: StorableItemId,
  quantity: number,
): EngineActionResult {
  if (!isValidStorableItemId(itemId)) {
    return fail('NOT_FOUND', 'Unknown item.');
  }
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    return fail('INVALID_QUANTITY', 'Choose at least 1 unit to compost.');
  }
  const def = ITEM_DEFINITIONS[itemId];
  const owned = getItemCount(state.inventory, itemId);
  if (owned < quantity) {
    return fail('INSUFFICIENT_RESOURCES', `You only have ${owned} ${def.displayName}.`);
  }
  const nextInventory = subtractItemBag(state.inventory, { [itemId]: quantity });
  return succeed(
    {
      ...state,
      inventory: nextInventory,
    },
    `Composted ${quantity}× ${def.displayName} to free storage space.`,
  );
}

/**
 * Permanently discards `quantity` units of a seed from `state.seedPouch` (`0` XP, `0` refund)
 * to free RPG Inventory slots cleanly.
 */
export function discardSeedItem(
  state: TownState,
  seedId: SeedItemId,
  quantity: number,
): EngineActionResult {
  if (!isValidSeedItemId(seedId)) {
    return fail('NOT_FOUND', 'Unknown seed.');
  }
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    return fail('INVALID_QUANTITY', 'Choose at least 1 seed to discard.');
  }
  const def = SEED_DEFINITIONS[seedId];
  const owned = getSeedCount(state.seedPouch, seedId);
  if (owned < quantity) {
    return fail('INSUFFICIENT_SEEDS', `You only have ${owned} ${def.displayName}.`);
  }
  const nextSeedPouch = subtractSeedFromPouch(state.seedPouch, seedId, quantity);
  return succeed(
    {
      ...state,
      seedPouch: nextSeedPouch,
    },
    `Discarded ${quantity}× ${def.displayName}.`,
  );
}

// ===========================================================================
// 7 UNIFIED RECIPE-QUEUE WORKSHOPS (+ STANDING ORDERS / AUTO-MAINTAIN)
// ===========================================================================

/**
 * Sets or clears a workshop's Standing Order (`standingRecipeId`). Manual `craftQueue`
 * slots always execute first; once empty, a staffed workshop auto-initiates batches
 * up to Core Material cap (for refined staples) or 1 full RPG stack leaving 2 free slots.
 */
export function setWorkshopStandingOrder(
  state: TownState,
  row: number,
  col: number,
  recipeId: WorkshopRecipeId | null,
): EngineActionResult {
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Workshop not found.');
  if (!isWorkshopBuildingType(b.type)) {
    return fail('NOT_A_WORKSHOP', 'This building is not a crafting workshop.');
  }
  if (!isBuildingOperational(b)) {
    return fail('UNDER_CONSTRUCTION', 'Wait until construction finishes.');
  }
  if (recipeId !== null) {
    if (!isValidWorkshopRecipeId(recipeId)) {
      return fail('NOT_FOUND', 'Unknown workshop recipe.');
    }
    const baseRecipe = WORKSHOP_RECIPES[recipeId];
    if (baseRecipe.workshop !== (b.type as WorkshopBuildingType)) {
      return fail('NOT_A_WORKSHOP', 'That recipe does not belong to this workshop.');
    }
    const thLevel = getTownHallLevel(state);
    if (thLevel < baseRecipe.unlockTownHallLevel) {
      return fail(
        'RECIPE_LOCKED',
        `${baseRecipe.displayName} unlocks at Town Hall Lv.${baseRecipe.unlockTownHallLevel}.`,
      );
    }
    if (b.level < baseRecipe.unlockBuildingLevel) {
      return fail(
        'RECIPE_LOCKED',
        `${baseRecipe.displayName} requires ${BUILDING_DEFINITIONS[b.type].displayName} Lv.${baseRecipe.unlockBuildingLevel}.`,
      );
    }
  }
  const nextState: TownState = {
    ...state,
    tiles: state.tiles.map((t) =>
      t.row === row && t.col === col && t.building
        ? { ...t, building: { ...t.building, standingRecipeId: recipeId } }
        : t,
    ),
  };
  return succeed(
    nextState,
    recipeId === null
      ? `Auto-Maintain disabled on ${BUILDING_DEFINITIONS[b.type].displayName}.`
      : `Auto-Maintain set to ${WORKSHOP_RECIPES[recipeId].displayName}.`,
  );
}

export function queueWorkshopRecipe(
  state: TownState,
  row: number,
  col: number,
  recipeId: WorkshopRecipeId,
): EngineActionResult {
  if (!isValidWorkshopRecipeId(recipeId)) {
    return fail('NOT_FOUND', 'Unknown workshop recipe.');
  }
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Workshop not found.');
  if (!isWorkshopBuildingType(b.type)) {
    return fail('NOT_A_WORKSHOP', 'This building is not a crafting workshop.');
  }
  if (!isBuildingOperational(b)) {
    return fail('UNDER_CONSTRUCTION', 'Wait until construction finishes.');
  }
  if (b.assignedWorkers <= 0) {
    return fail('NO_WORKER_ASSIGNED', 'Assign a villager to operate this workshop.');
  }

  const baseRecipe = WORKSHOP_RECIPES[recipeId];
  if (!baseRecipe || baseRecipe.workshop !== (b.type as WorkshopBuildingType)) {
    return fail('NOT_A_WORKSHOP', 'That recipe does not belong to this workshop.');
  }
  const thLevel = getTownHallLevel(state);
  if (thLevel < baseRecipe.unlockTownHallLevel) {
    return fail(
      'RECIPE_LOCKED',
      `${baseRecipe.displayName} unlocks at Town Hall Lv.${baseRecipe.unlockTownHallLevel}.`,
    );
  }
  if (b.level < baseRecipe.unlockBuildingLevel) {
    return fail(
      'RECIPE_LOCKED',
      `${baseRecipe.displayName} requires ${BUILDING_DEFINITIONS[b.type].displayName} Lv.${baseRecipe.unlockBuildingLevel}.`,
    );
  }

  const queue = b.craftQueue ?? [];
  const cap = workshopQueueCapacityForLevel(b.level);
  if (queue.length >= cap) {
    return fail('RECIPE_QUEUE_FULL', `Queue is full (${cap}/${cap}).`);
  }

  const scaled = getScaledWorkshopRecipe(recipeId, b.level);
  const maxBatch = Math.max(1, scaled.batchMultiplier);

  // Flexible partial batching: queue up to `maxBatch`, scaling cleanly down to what the player can afford (>= 1x base unit)
  let maxAffordableBatch = maxBatch;
  for (const [k, baseQty] of Object.entries(baseRecipe.inputs)) {
    if (!isValidStorableItemId(k) || !baseQty || baseQty <= 0) continue;
    const owned = getItemCount(state.inventory, k);
    maxAffordableBatch = Math.min(maxAffordableBatch, Math.floor(owned / baseQty));
  }
  if (maxAffordableBatch < 1) {
    return fail('INSUFFICIENT_RESOURCES', `Insufficient ingredients for ${scaled.displayName}.`);
  }

  const actualBatch = Math.min(maxBatch, maxAffordableBatch);
  const actualInputs: MutableItemBag = {};
  for (const [k, baseQty] of Object.entries(baseRecipe.inputs)) {
    if (!isValidStorableItemId(k) || !baseQty || baseQty <= 0) continue;
    actualInputs[k] = Math.round(baseQty * actualBatch);
  }
  const actualOutputQty = Math.round(baseRecipe.baseOutputQty * actualBatch);
  const actualCraftSeconds =
    actualBatch === maxBatch
      ? scaled.craftSeconds
      : Math.max(1, Math.round((scaled.craftSeconds * actualBatch) / maxBatch));

  const nextSlotSerial = Math.max(1, Math.floor(state.nextCraftSlotSerial ?? 1));
  const slot: CraftQueueSlot = {
    id: `slot_${b.id}_${nextSlotSerial}`,
    recipeId,
    batchCount: actualBatch,
    outputItem: scaled.outputItem,
    outputQty: actualOutputQty,
    paidInputs: actualInputs,
    elapsedSeconds: 0,
    totalSeconds: actualCraftSeconds,
  };

  return succeed(
    {
      ...state,
      inventory: subtractItemBag(state.inventory, actualInputs),
      nextCraftSlotSerial: nextSlotSerial + 1,
      tiles: state.tiles.map((t) =>
        t.row === row && t.col === col && t.building
          ? { ...t, building: { ...t.building, craftQueue: [...queue, slot] } }
          : t,
      ),
    },
    `Queued ${actualOutputQty}× ${ITEM_DEFINITIONS[scaled.outputItem].displayName} (${formatDurationCompact(actualCraftSeconds)}).`,
  );
}

export function cancelWorkshopRecipe(
  state: TownState,
  row: number,
  col: number,
  queueIndex: number,
  slotId?: string,
): EngineActionResult {
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return fail('NOT_FOUND', 'Workshop not found.');
  if (!isWorkshopBuildingType(b.type)) return fail('NOT_A_WORKSHOP', 'Not a workshop.');

  const queue = b.craftQueue ?? [];
  let idx: number;
  if (typeof slotId === 'string' && slotId.length > 0) {
    idx = queue.findIndex((s) => s.id === slotId);
    if (idx < 0) {
      return fail('NOT_FOUND', 'That craft order is no longer in the queue.');
    }
  } else {
    if (!Number.isSafeInteger(queueIndex)) {
      return fail('INVALID_QUEUE_INDEX', 'Invalid queue slot.');
    }
    idx = queueIndex;
    if (idx < 0 || idx >= queue.length) {
      return fail('INVALID_QUEUE_INDEX', 'Invalid queue slot.');
    }
  }

  const targetSlot = queue[idx]!;
  const nextQueue = queue.filter((_, i) => i !== idx);
  let nextInventory = state.inventory;

  // Deterministic rule: unstarted slots (index > 0) refund 100% only when storage/Bag has room (anti-escrow exploit); active slot (index === 0) refunds 0%
  if (idx > 0) {
    const matCaps = calculateCoreMaterialCaps(state);
    const slotCap = calculateRpgInventorySlotCap(state);
    if (
      !canAddItemBagWithinCaps(
        state.inventory,
        state.seedPouch,
        matCaps,
        slotCap,
        targetSlot.paidInputs,
      )
    ) {
      return fail(
        'STORAGE_FULL',
        'Not enough material cap or Inventory slots to refund this queued order.',
      );
    }
    for (const [k, v] of Object.entries(targetSlot.paidInputs)) {
      if (!isValidStorableItemId(k) || !v || v <= 0) continue;
      nextInventory = addItemToBagUnclamped(nextInventory, k, v);
    }
  }

  const nextProg =
    idx === 0
      ? nextQueue.length > 0 && nextQueue[0]!.totalSeconds > 0
        ? Math.min(1, nextQueue[0]!.elapsedSeconds / nextQueue[0]!.totalSeconds)
        : 0
      : b.productionProgress;

  return succeed(
    {
      ...state,
      inventory: nextInventory,
      tiles: state.tiles.map((t) =>
        t.row === row && t.col === col && t.building
          ? {
              ...t,
              building: {
                ...t.building,
                craftQueue: nextQueue,
                productionProgress: nextProg,
              },
            }
          : t,
      ),
    },
    idx > 0
      ? 'Cancelled queued order (100% ingredients refunded).'
      : 'Cancelled active craft (active ingredients forfeited).',
  );
}

// ===========================================================================
// WILDERNESS CLEARING & PATHS / DECOR
// ===========================================================================

export function startTreeChop(state: TownState, treeId: string): EngineActionResult {
  const tree = state.wildTrees.find((t) => t.id === treeId);
  if (!tree) return fail('NOT_FOUND', 'Wild tree not found.');
  if (tree.clearingJob) return fail('ALREADY_CLEARING', 'Already being chopped.');
  if (calculateAvailableWorkers(state) < 1) {
    return fail('NO_IDLE_VILLAGERS', 'Need 1 idle villager to chop this tree.');
  }

  const spec = TREE_STAGE_SPECS[tree.stage];
  const job: ObstacleClearingJob = {
    kind: 'CHOP_TREE',
    targetId: treeId,
    totalSeconds: spec.chopSeconds,
    remainingSeconds: spec.chopSeconds,
    workerArrived: false,
  };

  return succeed(
    {
      ...state,
      wildTrees: state.wildTrees.map((t) =>
        t.id === treeId ? { ...t, clearingJob: job } : t,
      ),
    },
    `Dispatched villager to chop ${spec.displayName}.`,
  );
}

export function startObstacleClear(
  state: TownState,
  obstacleId: string,
): EngineActionResult {
  const obs = state.groundObstacles.find((o) => o.id === obstacleId);
  if (!obs) return fail('NOT_FOUND', 'Obstacle not found.');
  if (obs.clearingJob) return fail('ALREADY_CLEARING', 'Already being cleared.');
  if (calculateAvailableWorkers(state) < 1) {
    return fail('NO_IDLE_VILLAGERS', 'Need 1 idle villager to clear this obstacle.');
  }

  const spec = GROUND_OBSTACLE_SPECS[obs.kind];
  const job: ObstacleClearingJob = {
    kind: 'CLEAR_OBSTACLE',
    targetId: obstacleId,
    totalSeconds: spec.clearSeconds,
    remainingSeconds: spec.clearSeconds,
    workerArrived: false,
  };

  return succeed(
    {
      ...state,
      groundObstacles: state.groundObstacles.map((o) =>
        o.id === obstacleId ? { ...o, clearingJob: job } : o,
      ),
    },
    `Dispatched villager to clear ${spec.displayName}.`,
  );
}

export function startPondFill(state: TownState, pondId: string): EngineActionResult {
  const pond = state.ponds.find((p) => p.id === pondId);
  if (!pond) return fail('NOT_FOUND', 'Pond not found.');
  if (pond.clearingJob) return fail('ALREADY_CLEARING', 'Pond is already being filled.');
  if (calculateAvailableWorkers(state) < 1) {
    return fail('NO_IDLE_VILLAGERS', 'Need 1 idle villager to fill in this pond.');
  }

  const dur = pond.fillDurationSeconds || POND_SIZE_SPECS[inferPondSize(pond)].fillSeconds;
  const job: ObstacleClearingJob = {
    kind: 'FILL_POND',
    targetId: pondId,
    totalSeconds: dur,
    remainingSeconds: dur,
    workerArrived: false,
  };

  return succeed(
    {
      ...state,
      ponds: state.ponds.map((p) =>
        p.id === pondId ? { ...p, clearingJob: job } : p,
      ),
    },
    `Dispatched villager to fill in ${pond.name}.`,
  );
}

export function placeTileItem(
  state: TownState,
  microRow: number,
  microCol: number,
  pathType: PathType,
  rotated = false,
): EngineActionResult {
  if (!isValidGridCoordInt(microRow) || !isValidGridCoordInt(microCol)) {
    return fail('OUT_OF_BOUNDS', 'Tile item coordinates are out of bounds.');
  }
  const def = PATH_DEFINITIONS[pathType];
  const thLevel = getTownHallLevel(state);
  if (thLevel < def.unlockTownHallLevel) {
    return fail(
      'PATH_LOCKED',
      `${def.displayName} unlocks at Town Hall Lv.${def.unlockTownHallLevel}.`,
    );
  }

  const snapped = isTwoByTwoPathType(pathType)
    ? snapRoadCoord(microRow, microCol)
    : { row: microRow, col: microCol };
  if (!isValidGridCoordInt(snapped.row) || !isValidGridCoordInt(snapped.col)) {
    return fail('OUT_OF_BOUNDS', 'Tile item coordinates are out of bounds.');
  }
  const rot = def.rotatable
    ? resolvePathRotation(state, snapped.row, snapped.col, pathType, rotated)
    : false;

  const existing = getResolvedPathAt(state, snapped.row, snapped.col);
  if (existing && existing.type === pathType) {
    return fail('PATH_ALREADY_EXISTS', `${def.displayName} is already placed here.`);
  }

  const isRoadUpgrade =
    pathType === 'COBBLE_PATH' &&
    existing !== undefined &&
    existing.type === 'DIRT_PATH' &&
    existing.anchorRow === snapped.row &&
    existing.anchorCol === snapped.col;

  if (!isRoadUpgrade && !canPlacePath(state, snapped.row, snapped.col, pathType, rot)) {
    return fail('FOOTPRINT_OBSTRUCTED', `Cannot place ${def.displayName} here.`);
  }

  let effectiveCost = def.cost;
  const upgradeRefundItems: Partial<Record<StorableItemId, number>> = {};
  if (isRoadUpgrade) {
    const dirtItems = PATH_DEFINITIONS.DIRT_PATH.cost.items;
    const netCostItems: Partial<Record<StorableItemId, number>> = {};
    const keys = new Set<string>([
      ...Object.keys(def.cost.items),
      ...Object.keys(dirtItems),
    ]);
    for (const k of keys) {
      if (!isValidStorableItemId(k)) continue;
      const need = def.cost.items[k] ?? 0;
      const back = dirtItems[k] ?? 0;
      if (need > back) {
        netCostItems[k] = need - back;
      } else if (back > need) {
        upgradeRefundItems[k] = back - need;
      }
    }
    effectiveCost = { items: netCostItems };
  }

  if (!canAffordTownCost(state, effectiveCost)) {
    return fail('INSUFFICIENT_RESOURCES', `Insufficient resources for ${def.displayName}.`);
  }

  let nextState = deductTownCost(state, effectiveCost);
  if (isRoadUpgrade) {
    let nextInv = nextState.inventory;
    for (const [k, v] of Object.entries(upgradeRefundItems)) {
      if (isValidStorableItemId(k) && v && v > 0) {
        nextInv = addItemToBagUnclamped(nextInv, k, v);
      }
    }
    nextState = { ...nextState, inventory: nextInv };
  }

  const ak = pathKey(snapped.row, snapped.col);
  const nextPaths = { ...nextState.paths, [ak]: pathType };
  const nextRots = { ...(nextState.pathRotations ?? {}) };
  if (isTwoByOnePathType(pathType) && rot) nextRots[ak] = true;
  else delete nextRots[ak];

  const pw = pathFootprintWidth(pathType, rot);
  const ph = pathFootprintHeight(pathType, rot);
  const sweptFinds = sweepNatureFindsInRect(
    nextState.natureFinds,
    snapped.row,
    snapped.col,
    pw,
    ph,
  );

  return succeed(
    {
      ...nextState,
      paths: nextPaths,
      pathRotations: nextRots,
      natureFinds: sweptFinds,
    },
    `Placed ${def.displayName}.`,
  );
}

export function removeTileItem(
  state: TownState,
  microRow: number,
  microCol: number,
): EngineActionResult {
  if (!isValidGridCoordInt(microRow) || !isValidGridCoordInt(microCol)) {
    return fail('OUT_OF_BOUNDS', 'Tile item coordinates are out of bounds.');
  }
  const resolved = getResolvedPathAt(state, microRow, microCol);
  if (!resolved) return fail('NOT_FOUND', 'No path or decor here.');

  const ak = pathKey(resolved.anchorRow, resolved.anchorCol);
  const def = PATH_DEFINITIONS[resolved.type];
  const nextPaths = { ...state.paths };
  const nextRots = { ...(state.pathRotations ?? {}) };
  delete nextPaths[ak];
  delete nextRots[ak];

  const materialCaps = calculateCoreMaterialCaps(state);
  const slotCap = calculateRpgInventorySlotCap(state);
  const refundCost = halfRefundForTownCost(def.cost);
  let nextInv = state.inventory;
  for (const [k, v] of Object.entries(refundCost.items)) {
    if (!isValidStorableItemId(k) || !v || v <= 0) continue;
    if (isCoreMaterialId(k)) {
      nextInv = addCoreMaterialClamped(nextInv, materialCaps, k, v).inventory;
    } else {
      const fit = Math.min(
        v,
        maxAddableToRpgInventory(state.seedPouch, nextInv, 1, { kind: 'item', itemId: k }, { explicitSlotCap: slotCap }),
      );
      if (fit > 0) nextInv = addItemToBagUnclamped(nextInv, k, fit);
    }
  }

  return succeed(
    {
      ...state,
      inventory: nextInv,
      paths: nextPaths,
      pathRotations: nextRots,
    },
    `Removed ${def.displayName} (50% refund returned).`,
  );
}

export const MAX_BATCH_TILE_OPS = 64;

export function batchTileItems(
  state: TownState,
  operations: readonly TileBatchOperation[],
): EngineActionResult {
  if (
    !Array.isArray(operations) ||
    operations.length < 1 ||
    operations.length > MAX_BATCH_TILE_OPS
  ) {
    return fail(
      'INVALID_QUANTITY',
      `Batch tile operation count must be between 1 and ${MAX_BATCH_TILE_OPS}.`,
    );
  }

  // Build one flat placeable-grass mask (grass minus buildings, trees, obstacles, ponds)
  // and mutate single cloned `paths`/`pathRotations`/`inventory` objects for the entire batch.
  let maxMacroR = 0;
  let maxMacroC = 0;
  for (let i = 0; i < state.tiles.length; i += 1) {
    const t = state.tiles[i]!;
    if (t.row > maxMacroR) maxMacroR = t.row;
    if (t.col > maxMacroC) maxMacroC = t.col;
  }
  const gRows = (maxMacroR + 1) * SUBDIVISIONS_PER_PLOT;
  const gCols = (maxMacroC + 1) * SUBDIVISIONS_PER_PLOT;
  const baseOpen = new Uint8Array(gRows * gCols);
  for (let i = 0; i < state.tiles.length; i += 1) {
    const t = state.tiles[i]!;
    if (t.terrain !== 'GRASS') continue;
    const r0 = t.row * SUBDIVISIONS_PER_PLOT;
    const c0 = t.col * SUBDIVISIONS_PER_PLOT;
    for (let r = r0; r < r0 + SUBDIVISIONS_PER_PLOT; r += 1) {
      const rowOff = r * gCols;
      for (let c = c0; c < c0 + SUBDIVISIONS_PER_PLOT; c += 1) {
        baseOpen[rowOff + c] = 1;
      }
    }
  }
  for (let i = 0; i < state.tiles.length; i += 1) {
    const b = state.tiles[i]!.building;
    if (!b) continue;
    const fh = buildingFootprintHeight(b);
    const fw = buildingFootprintWidth(b);
    for (let r = b.microRow; r < b.microRow + fh; r += 1) {
      if (r < 0 || r >= gRows) continue;
      const rowOff = r * gCols;
      for (let c = b.microCol; c < b.microCol + fw; c += 1) {
        if (c >= 0 && c < gCols) baseOpen[rowOff + c] = 0;
      }
    }
  }
  for (let i = 0; i < state.wildTrees.length; i += 1) {
    const tr = state.wildTrees[i]!;
    for (let r = tr.microRow; r < tr.microRow + 2; r += 1) {
      if (r < 0 || r >= gRows) continue;
      const rowOff = r * gCols;
      for (let c = tr.microCol; c < tr.microCol + 2; c += 1) {
        if (c >= 0 && c < gCols) baseOpen[rowOff + c] = 0;
      }
    }
  }
  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    const obs = state.groundObstacles[i]!;
    const sz = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
    for (let r = obs.microRow; r < obs.microRow + sz; r += 1) {
      if (r < 0 || r >= gRows) continue;
      const rowOff = r * gCols;
      for (let c = obs.microCol; c < obs.microCol + sz; c += 1) {
        if (c >= 0 && c < gCols) baseOpen[rowOff + c] = 0;
      }
    }
  }
  for (let i = 0; i < state.ponds.length; i += 1) {
    const cells = state.ponds[i]!.cells;
    for (let j = 0; j < cells.length; j += 1) {
      const cell = cells[j]!;
      if (cell.row >= 0 && cell.row < gRows && cell.col >= 0 && cell.col < gCols) {
        baseOpen[cell.row * gCols + cell.col] = 0;
      }
    }
  }

  const thLevel = getTownHallLevel(state);
  const materialCaps = calculateCoreMaterialCaps(state);
  const slotCap = calculateRpgInventorySlotCap(state);
  const workPaths: Record<string, PathType> = { ...state.paths };
  const workRots: Record<string, boolean> = { ...(state.pathRotations ?? {}) };
  let workInv: ItemBag = state.inventory;
  let workFinds = state.natureFinds;
  const workView: TownState = {
    ...state,
    paths: workPaths,
    pathRotations: workRots,
  };

  let appliedCount = 0;
  let placedCount = 0;
  let removedCount = 0;
  let firstFail: EngineActionFailure | null = null;
  const dirtItems = PATH_DEFINITIONS.DIRT_PATH.cost.items;

  for (let i = 0; i < operations.length; i += 1) {
    const op = operations[i]!;
    if (op.op === 'PLACE') {
      if (!isValidGridCoordInt(op.microRow) || !isValidGridCoordInt(op.microCol)) {
        if (!firstFail) firstFail = fail('OUT_OF_BOUNDS', 'Tile item coordinates are out of bounds.');
        continue;
      }
      if (
        typeof op.pathType !== 'string' ||
        !Object.hasOwn(PATH_DEFINITIONS, op.pathType)
      ) {
        if (!firstFail) firstFail = fail('NOT_FOUND', 'Unsupported path type.');
        continue;
      }
      const pType = op.pathType as PathType;
      const def = PATH_DEFINITIONS[pType];
      if (thLevel < def.unlockTownHallLevel) {
        if (!firstFail) {
          firstFail = fail(
            'PATH_LOCKED',
            `${def.displayName} unlocks at Town Hall Lv.${def.unlockTownHallLevel}.`,
          );
        }
        continue;
      }
      const isRoad2x2 = isTwoByTwoPathType(pType);
      const snappedRow = isRoad2x2 ? Math.floor(op.microRow / 2) * 2 : op.microRow;
      const snappedCol = isRoad2x2 ? Math.floor(op.microCol / 2) * 2 : op.microCol;
      if (!isValidGridCoordInt(snappedRow) || !isValidGridCoordInt(snappedCol)) {
        if (!firstFail) firstFail = fail('OUT_OF_BOUNDS', 'Tile item coordinates are out of bounds.');
        continue;
      }
      const rot = def.rotatable
        ? resolvePathRotation(workView, snappedRow, snappedCol, pType, op.rotated)
        : false;
      const existing = getResolvedPathAt(workView, snappedRow, snappedCol);
      if (existing && existing.type === pType) {
        if (!firstFail) firstFail = fail('PATH_ALREADY_EXISTS', `${def.displayName} is already placed here.`);
        continue;
      }
      const isRoadUpgrade =
        pType === 'COBBLE_PATH' &&
        existing !== undefined &&
        existing.type === 'DIRT_PATH' &&
        existing.anchorRow === snappedRow &&
        existing.anchorCol === snappedCol;

      const pw = pathFootprintWidth(pType, rot);
      const ph = pathFootprintHeight(pType, rot);
      if (!isRoadUpgrade) {
        let canPlace = true;
        for (let r = snappedRow; r < snappedRow + ph && canPlace; r += 1) {
          if (r < 0 || r >= gRows) {
            canPlace = false;
            break;
          }
          const rowOff = r * gCols;
          for (let c = snappedCol; c < snappedCol + pw; c += 1) {
            if (c < 0 || c >= gCols || baseOpen[rowOff + c] !== 1) {
              canPlace = false;
              break;
            }
            const res = getResolvedPathAt(workView, r, c);
            if (
              res !== undefined &&
              !(
                isRoad2x2 &&
                pType === 'COBBLE_PATH' &&
                res.type === 'DIRT_PATH' &&
                res.anchorRow === snappedRow &&
                res.anchorCol === snappedCol
              )
            ) {
              canPlace = false;
              break;
            }
          }
        }
        if (!canPlace) {
          if (!firstFail) firstFail = fail('FOOTPRINT_OBSTRUCTED', `Cannot place ${def.displayName} here.`);
          continue;
        }
      }

      let effectiveCostItems = def.cost.items;
      const upgradeRefundItems: Partial<Record<StorableItemId, number>> = {};
      if (isRoadUpgrade) {
        const netCostItems: Partial<Record<StorableItemId, number>> = {};
        const keys = new Set<string>([...Object.keys(def.cost.items), ...Object.keys(dirtItems)]);
        for (const k of keys) {
          if (!isValidStorableItemId(k)) continue;
          const need = def.cost.items[k] ?? 0;
          const back = dirtItems[k] ?? 0;
          if (need > back) netCostItems[k] = need - back;
          else if (back > need) upgradeRefundItems[k] = back - need;
        }
        effectiveCostItems = netCostItems;
      }

      if (!canAffordItemBag(workInv, effectiveCostItems)) {
        if (!firstFail) firstFail = fail('INSUFFICIENT_RESOURCES', `Insufficient resources for ${def.displayName}.`);
        continue;
      }

      workInv = subtractItemBag(workInv, effectiveCostItems);
      if (isRoadUpgrade) {
        for (const [k, v] of Object.entries(upgradeRefundItems)) {
          if (isValidStorableItemId(k) && v && v > 0) {
            workInv = addItemToBagUnclamped(workInv, k, v);
          }
        }
      }

      const ak = pathKey(snappedRow, snappedCol);
      workPaths[ak] = pType;
      if (isTwoByOnePathType(pType) && rot) workRots[ak] = true;
      else delete workRots[ak];
      workFinds = sweepNatureFindsInRect(workFinds, snappedRow, snappedCol, pw, ph);
      appliedCount += 1;
      placedCount += 1;
    } else if (op.op === 'REMOVE') {
      if (!isValidGridCoordInt(op.microRow) || !isValidGridCoordInt(op.microCol)) {
        if (!firstFail) firstFail = fail('OUT_OF_BOUNDS', 'Tile item coordinates are out of bounds.');
        continue;
      }
      const resolved = getResolvedPathAt(workView, op.microRow, op.microCol);
      if (!resolved) {
        if (!firstFail) firstFail = fail('NOT_FOUND', 'No path or decor here.');
        continue;
      }
      const ak = pathKey(resolved.anchorRow, resolved.anchorCol);
      const def = PATH_DEFINITIONS[resolved.type];
      delete workPaths[ak];
      delete workRots[ak];

      const refundCost = halfRefundForTownCost(def.cost);
      for (const [k, v] of Object.entries(refundCost.items)) {
        if (!isValidStorableItemId(k) || !v || v <= 0) continue;
        if (isCoreMaterialId(k)) {
          workInv = addCoreMaterialClamped(workInv, materialCaps, k, v).inventory;
        } else {
          const fit = Math.min(
            v,
            maxAddableToRpgInventory(state.seedPouch, workInv, 1, { kind: 'item', itemId: k }, { explicitSlotCap: slotCap }),
          );
          if (fit > 0) workInv = addItemToBagUnclamped(workInv, k, fit);
        }
      }
      appliedCount += 1;
      removedCount += 1;
    } else if (!firstFail) {
      firstFail = fail('NOT_FOUND', 'Unsupported tile batch operation.');
    }
  }

  if (appliedCount === 0) {
    return firstFail ?? fail('NO_TILE_CHANGES', 'No path changes applied.');
  }

  const nextState: TownState = {
    ...state,
    inventory: workInv,
    paths: workPaths,
    pathRotations: workRots,
    natureFinds: workFinds,
  };

  let message: string;
  if (placedCount > 0 && removedCount === 0) {
    message = `Placed ${placedCount} tile${placedCount === 1 ? '' : 's'}.`;
  } else if (removedCount > 0 && placedCount === 0) {
    message = `Removed ${removedCount} tile${removedCount === 1 ? '' : 's'}.`;
  } else {
    message = `Updated ${appliedCount} tile${appliedCount === 1 ? '' : 's'}.`;
  }

  return succeed(nextState, message);
}

// ===========================================================================
// UNBOUNDED DETERMINISTIC TIME SIMULATION (`applyElapsedTrueTime`)
// ===========================================================================

export interface ElapsedTimeOptions {
  readonly clockSource?: string;
  readonly isNtpSynced?: boolean;
  readonly simulateVirtualHaulers?: boolean;
  readonly autoCompleteArrivedClearing?: boolean;
  /**
   * Server-side multi-hour offline catch-up optimization (`offlineElapsedSeconds >= 600`):
   * skips per-footstep Hauler A* sub-slicing (`~8-18s` walk legs) and per-single-cycle raw
   * producer splits while sweeping haulable producer crates per slice (`<= 300s`) using
   * conservative round-trip throughput budgets, keeping 15h-7d Worker catch-ups under 5ms CPU.
   */
  readonly fastOfflineCatchup?: boolean;
  /**
   * Skips 140×140 micro-grid A* pathfinding for hauler & water-fetch leg durations,
   * using a fast deterministic Manhattan / speed heuristic. Always enabled by the
   * Cloudflare Worker (`loadAndStepTown`) so even short `<180s` heartbeats stay `<5 ms` CPU.
   */
  readonly useFastTravelHeuristic?: boolean;
  /** Storage Depot building IDs whose Hauler is currently paused chatting with the player's cursor. */
  readonly pausedHaulerStorageIds?: ReadonlySet<string>;
  /** Farm Plot building IDs whose water-fetching Farmer is currently paused chatting with the player's cursor. */
  readonly pausedWaterFarmIds?: ReadonlySet<string>;
}

export type ApplyElapsedOptions = ElapsedTimeOptions;

function greedyLoadHaulerCargo(
  state: TownState,
  storedItems: ItemBag,
  storedSeeds: SeedPouch | undefined,
  depot: StorageDepotFamily,
  carryUnitsCap: number,
  materialCaps: CoreMaterialCaps,
  rpgSlotCap: number,
  _thLevel: number,
): {
  readonly cargo: ItemBag;
  readonly seedCargo: SeedPouch;
  readonly remainingStored: ItemBag;
  readonly remainingSeeds: SeedPouch | undefined;
  readonly totalUnits: number;
} {
  const cleanSeedOut =
    storedSeeds && Object.keys(storedSeeds).length > 0 ? storedSeeds : undefined;
  if (carryUnitsCap <= 0) {
    return {
      cargo: {},
      seedCargo: {},
      remainingStored: storedItems,
      remainingSeeds: cleanSeedOut,
      totalUnits: 0,
    };
  }

  const cargo: MutableItemBag = {};
  const seedCargo: MutableSeedPouch = {};
  const remaining: MutableItemBag = { ...storedItems };
  const remainingSeedsMut: MutableSeedPouch = { ...(storedSeeds ?? {}) };
  let simInv: MutableItemBag | null = null;
  let simSeeds: MutableSeedPouch | null = null;
  let simUsedSlots = -1;
  const ensureUsedSlots = (): number => {
    if (simUsedSlots < 0) {
      simUsedSlots = countUsedRpgInventorySlots(state.seedPouch, state.inventory);
    }
    return simUsedSlots;
  };
  let carriedUnits = 0;

  // 1. Granary & Barn Haulers sweep harvested bonus seeds first (1 seed = 1 carry unit)
  if (depot === 'GRANARY_BARN' && storedSeeds) {
    let seedEntries: { id: SeedItemId; qty: number; tp: number; rank: number }[] | null = null;
    for (const k in storedSeeds) {
      if (!Object.hasOwn(storedSeeds, k) || !isValidSeedItemId(k)) continue;
      const v = storedSeeds[k];
      if (!v || v <= 0) continue;
      if (seedEntries === null) seedEntries = [];
      seedEntries.push({
        id: k,
        qty: Math.floor(v),
        tp: SEED_DEFINITIONS[k].seedTradePoints,
        rank: SEED_SORT_RANK[k],
      });
    }
    if (seedEntries !== null) {
      if (seedEntries.length > 1) {
        seedEntries.sort((a, b) => b.tp - a.tp || a.rank - b.rank);
      }
      for (let i = 0; i < seedEntries.length; i += 1) {
        const s = seedEntries[i]!;
        const budget = carryUnitsCap - carriedUnits;
        if (budget <= 0) break;
        const curQty = getSeedCount(simSeeds ?? state.seedPouch, s.id);
        const room = Math.max(0, SEED_POUCH_MAX_PER_VARIETY - curQty);
        if (room <= 0) continue;
        const take = Math.min(s.qty, budget, room);
        if (take <= 0) continue;
        seedCargo[s.id] = take;
        carriedUnits += take;
        if (simSeeds === null) simSeeds = { ...state.seedPouch };
        simSeeds[s.id] = curQty + take;
        const left = s.qty - take;
        if (left > 0) remainingSeedsMut[s.id] = left;
        else delete remainingSeedsMut[s.id];
      }
    }
  }

  // 2. Deterministic order: Core Materials first, then higher-value ingredients alphabetically
  let entries: {
    id: StorableItemId;
    qty: number;
    isCore: number;
    tp: number;
    rank: number;
  }[] | null = null;
  for (const k in storedItems) {
    if (!Object.hasOwn(storedItems, k) || !isValidStorableItemId(k)) continue;
    const v = storedItems[k];
    if (!v || v <= 0) continue;
    const def = ITEM_DEFINITIONS[k];
    if (def.depot !== depot || def.pantryRations > 0) continue;
    if (entries === null) entries = [];
    entries.push({
      id: k,
      qty: Math.floor(v),
      isCore: isCoreMaterialId(k) ? 1 : 0,
      tp: def.tradePoints,
      rank: STORABLE_ITEM_SORT_RANK[k],
    });
  }
  if (entries !== null) {
    if (entries.length > 1) {
      entries.sort((a, b) => b.isCore - a.isCore || b.tp - a.tp || a.rank - b.rank);
    }
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i]!;
      const budget = carryUnitsCap - carriedUnits;
      if (budget <= 0) break;
      const curQty = getItemCount(simInv ?? state.inventory, e.id);
      let take: number;
      if (e.isCore === 1) {
        const cap = Math.floor(materialCaps[e.id as CoreMaterialId] ?? 0);
        const room = Math.max(0, cap - curQty);
        if (room <= 0) continue;
        take = Math.min(e.qty, budget, room);
        if (take <= 0) continue;
        if (simInv === null) simInv = { ...state.inventory };
        simInv[e.id] = curQty + take;
      } else {
        const stackSize = rpgInventoryStackSizeFor({ kind: 'item', itemId: e.id });
        const room = maxAddableWithUsedSlots(ensureUsedSlots(), curQty, stackSize, rpgSlotCap);
        if (room <= 0) continue;
        take = Math.min(e.qty, budget, room);
        if (take <= 0) continue;
        const nextQty = curQty + take;
        simUsedSlots +=
          Math.ceil(nextQty / stackSize) - Math.ceil(curQty / stackSize);
        if (simInv === null) simInv = { ...state.inventory };
        simInv[e.id] = nextQty;
      }
      cargo[e.id] = take;
      carriedUnits += take;
      const left = e.qty - take;
      if (left > 0) remaining[e.id] = left;
      else delete remaining[e.id];
    }
  }

  const remainingSeeds =
    Object.keys(remainingSeedsMut).length > 0 ? remainingSeedsMut : undefined;

  return {
    cargo,
    seedCargo,
    remainingStored: remaining,
    remainingSeeds,
    totalUnits: carriedUnits,
  };
}

function computeHaulableDepotUnitsFast(
  inv: ItemBag,
  bag: ItemBag | undefined,
  storedSeeds: SeedPouch | undefined,
  depot: StorageDepotFamily,
  materialCaps: CoreMaterialCaps,
  rpgSlotCap: number,
  baseUsedSlots: number,
  seedPouch: SeedPouch,
): number {
  let total = 0;
  if (depot === 'GRANARY_BARN' && storedSeeds) {
    for (const k in storedSeeds) {
      if (!Object.hasOwn(storedSeeds, k) || !isValidSeedItemId(k)) continue;
      const v = storedSeeds[k];
      if (!v || v <= 0) continue;
      const room = Math.max(0, SEED_POUCH_MAX_PER_VARIETY - getSeedCount(seedPouch, k));
      total += Math.min(Math.floor(v), room);
    }
  }
  if (bag) {
    let simUsedSlots = baseUsedSlots;
    let simInv: MutableItemBag | null = null;
    for (const k in bag) {
      if (!Object.hasOwn(bag, k) || !isValidStorableItemId(k)) continue;
      const v = bag[k];
      if (!v || v <= 0) continue;
      const def = ITEM_DEFINITIONS[k];
      if (def.depot !== depot || def.pantryRations > 0) continue;
      const qty = Math.floor(v);
      const curQty = getItemCount(simInv ?? inv, k);
      if (isCoreMaterialId(k)) {
        const cap = Math.floor(materialCaps[k] ?? 0);
        const room = Math.max(0, cap - curQty);
        if (room > 0) {
          const fit = Math.min(qty, room);
          total += fit;
          if (simInv === null) simInv = { ...inv };
          simInv[k] = curQty + fit;
        }
      } else {
        const stackSize = rpgInventoryStackSizeFor({ kind: 'item', itemId: k });
        const room = maxAddableWithUsedSlots(simUsedSlots, curQty, stackSize, rpgSlotCap);
        if (room > 0) {
          const fit = Math.min(qty, room);
          total += fit;
          const nextQty = curQty + fit;
          simUsedSlots += Math.ceil(nextQty / stackSize) - Math.ceil(curQty / stackSize);
          if (simInv === null) simInv = { ...inv };
          simInv[k] = nextQty;
        }
      }
    }
  }
  return total;
}

function fastManhattanLegSeconds(
  fromB: Pick<PlacedBuilding, 'microRow' | 'microCol'>,
  toB: Pick<PlacedBuilding, 'microRow' | 'microCol'>,
  laden: boolean,
  isWaterFetch: boolean,
): number {
  const microDist =
    Math.abs(fromB.microRow - toB.microRow) + Math.abs(fromB.microCol - toB.microCol);
  const worldDist = microDist * CELL_WORLD_SIZE;
  const speed = isWaterFetch
    ? laden
      ? FARMER_WATER_SPEED_LADEN
      : FARMER_WATER_SPEED_EMPTY
    : laden
      ? HAULER_SPEED_LADEN
      : HAULER_SPEED_EMPTY;
  const pause = isWaterFetch
    ? laden
      ? WATER_BARREL_POUR_PAUSE_SECONDS
      : WATER_WELL_FILL_PAUSE_SECONDS
    : HAULER_ACTION_PAUSE_SECONDS;
  return Math.max(MIN_HAULER_LEG_SECONDS, worldDist / speed + pause);
}

/**
 * Determines how many base units (`1..maxBatch`) of a workshop's `standingRecipeId`
 * can safely auto-start right now (respecting input stock, Core Material caps OR
 * RPG Bag `1 full stack` + `>= 2 free slots` guard, and local crate capacity).
 */
function computeStandingOrderMaxBatch(
  workInv: ItemBag,
  buildingStored: ItemBag,
  buildingUnits: number,
  maxLocalUnits: number,
  b: PlacedBuilding,
  recipeId: WorkshopRecipeId,
  thLevel: number,
  materialCaps: CoreMaterialCaps,
  rpgSlotCap: number,
  usedRpgSlots: number,
): number {
  const baseRecipe = WORKSHOP_RECIPES[recipeId];
  if (!baseRecipe || baseRecipe.workshop !== (b.type as WorkshopBuildingType)) return 0;
  if (thLevel < baseRecipe.unlockTownHallLevel) return 0;
  if (b.level < baseRecipe.unlockBuildingLevel) return 0;
  const outQtyBase = Math.max(1, baseRecipe.baseOutputQty);
  const crateRoom = maxLocalUnits - buildingUnits;
  if (crateRoom < outQtyBase) return 0;

  const scaled = getScaledWorkshopRecipe(recipeId, b.level);
  const maxBatch = Math.max(1, scaled.batchMultiplier);
  let limit = Math.min(maxBatch, Math.floor(crateRoom / outQtyBase));

  // Output cap guard (Core Material cap vs RPG Bag 1-stack + 2-free-slot guard)
  const outItem = baseRecipe.outputItem;
  if (isCoreMaterialId(outItem)) {
    const ownedAndCrated = getItemCount(workInv, outItem) + getItemCount(buildingStored, outItem);
    const matRoom = Math.max(0, Math.floor(materialCaps[outItem] ?? 0) - ownedAndCrated);
    limit = Math.min(limit, Math.floor(matRoom / outQtyBase));
  } else {
    const stackSize = rpgInventoryStackSizeFor({ kind: 'item', itemId: outItem });
    const ownedAndCrated = getItemCount(workInv, outItem) + getItemCount(buildingStored, outItem);
    const targetRoom = Math.max(0, stackSize - ownedAndCrated);
    if (targetRoom < outQtyBase) return 0;
    const curInvQty = getItemCount(workInv, outItem);
    const curSlotsForItem = curInvQty > 0 ? Math.ceil(curInvQty / stackSize) : 0;
    const maxBatchForOneStack = Math.floor(targetRoom / outQtyBase);
    // Reserve >= 2 free RPG Bag slots if starting this batch would consume a new slot
    const projectedSlots = Math.ceil((curInvQty + maxBatchForOneStack * outQtyBase) / stackSize);
    if (projectedSlots > curSlotsForItem && rpgSlotCap - usedRpgSlots < 2) {
      return 0;
    }
    limit = Math.min(limit, maxBatchForOneStack);
  }
  if (limit < 1) return 0;

  // Input stock limit
  for (const k in baseRecipe.inputs) {
    if (!Object.hasOwn(baseRecipe.inputs, k) || !isValidStorableItemId(k)) continue;
    const need = baseRecipe.inputs[k];
    if (!need || need <= 0) continue;
    const have = getItemCount(workInv, k);
    limit = Math.min(limit, Math.floor(have / need));
    if (limit < 1) return 0;
  }

  return limit;
}

export function applyElapsedTrueTime(
  state: TownState,
  targetTrueTimestampMillis: number,
  options: ElapsedTimeOptions = {},
): EngineActionResult {
  const prevMs = state.lastTrueTimestampMillis;
  if (!Number.isFinite(targetTrueTimestampMillis) || targetTrueTimestampMillis < prevMs) {
    return fail('OUT_OF_BOUNDS', 'Target timestamp cannot move backward.');
  }

  const elapsedMillis = Math.max(0, targetTrueTimestampMillis - prevMs);
  const totalElapsedSec = elapsedMillis / 1000;
  const clockSource = options.clockSource ?? state.lastClockSource;
  const isNtpSynced = options.isNtpSynced ?? state.isNtpSynced;
  const simulateHaulers = options.simulateVirtualHaulers ?? true;
  const fastOffline = Boolean(options.fastOfflineCatchup) && simulateHaulers;
  const fastTravel = Boolean(options.useFastTravelHeuristic) || fastOffline;
  const autoArrive = options.autoCompleteArrivedClearing ?? totalElapsedSec >= 30;

  if (totalElapsedSec <= 0) {
    return succeed(
      { ...state, lastClockSource: clockSource, isNtpSynced },
      'Clock synced.',
    );
  }

  // Single mutable working state allocated once per call — eliminates O(slices * tiles) cloning.
  let workTiles: GridTile[] = state.tiles.slice();
  let clonedBuildingFlags = new Uint8Array(workTiles.length);
  const workInv: MutableItemBag = { ...state.inventory };
  const workSeedPouch: MutableSeedPouch = { ...state.seedPouch };
  const workEarned: MutableItemBag = {};
  const haulerDropoffs: HaulerDropoffEvent[] = [];

  type MutPlacedBuilding = { -readonly [K in keyof PlacedBuilding]: PlacedBuilding[K] };
  type MutLivestockPen = { species: PlacedBuilding['livestock'] extends infer P ? (P extends { species: infer S } ? S : never) : never; cycleSecondsElapsed: number; yieldCycleCounter: number };

  const getMutBuilding = (tileIdx: number): MutPlacedBuilding => {
    const tile = workTiles[tileIdx]!;
    if (clonedBuildingFlags[tileIdx] === 1) {
      return tile.building as MutPlacedBuilding;
    }
    const orig = tile.building!;
    const cloned: MutPlacedBuilding = {
      ...orig,
      storedItems: { ...orig.storedItems },
      ...(orig.storedSeeds ? { storedSeeds: { ...orig.storedSeeds } } : {}),
      ...(orig.cropBeds ? { cropBeds: orig.cropBeds.map((bed) => ({ ...bed })) } : {}),
      ...(orig.craftQueue ? { craftQueue: orig.craftQueue.map((s) => ({ ...s })) } : {}),
      ...(orig.livestock
        ? {
            livestock: {
              species: orig.livestock.species,
              cycleSecondsElapsed: orig.livestock.cycleSecondsElapsed,
              yieldCycleCounter: orig.livestock.yieldCycleCounter,
            },
          }
        : {}),
    };
    workTiles[tileIdx] = { ...tile, building: cloned };
    clonedBuildingFlags[tileIdx] = 1;
    return cloned;
  };

  // Pre-seed per-building unit counts & tile indices
  let buildingUnits = new Int32Array(workTiles.length);
  const tileIndexByBuildingId = new Map<string, number>();
  let buildingTileIndices: number[] = [];
  let collectibleTileIndices: number[] = [];
  let storageTileIndices: number[] = [];
  let rawProducerTileIndices: number[] = [];
  let wellTileIndex = -1;

  const rebuildBuildingTileIndex = (): void => {
    tileIndexByBuildingId.clear();
    buildingTileIndices = [];
    collectibleTileIndices = [];
    storageTileIndices = [];
    rawProducerTileIndices = [];
    wellTileIndex = -1;
    if (buildingUnits.length !== workTiles.length) {
      buildingUnits = new Int32Array(workTiles.length);
    }
    for (let i = 0; i < workTiles.length; i += 1) {
      const b = workTiles[i]!.building;
      if (!b) continue;
      if (autoArrive && (b.builderArrived === false || b.workerArrived === false)) {
        const mb = getMutBuilding(i);
        if (mb.builderArrived === false) mb.builderArrived = true;
        if (mb.workerArrived === false) mb.workerArrived = true;
      }
      const curB = workTiles[i]!.building!;
      tileIndexByBuildingId.set(curB.id, i);
      buildingTileIndices.push(i);
      if (isCollectibleBuildingType(curB.type)) {
        collectibleTileIndices.push(i);
        buildingUnits[i] = computeBagUnitCount(curB.storedItems);
      }
      if (isStorageBuildingType(curB.type)) storageTileIndices.push(i);
      if (isRawProducerType(curB.type)) rawProducerTileIndices.push(i);
      if (curB.type === 'TOWN_WELL') wellTileIndex = i;
    }
  };
  rebuildBuildingTileIndex();

  let usedRpgSlots = countUsedRpgInventorySlots(workSeedPouch, workInv);

  const invAdd = (id: StorableItemId, qty: number): void => {
    const n = Math.floor(qty);
    if (n <= 0) return;
    const prev = workInv[id] ?? 0;
    const next = prev + n;
    workInv[id] = next;
    if (!isCoreMaterialId(id)) {
      usedRpgSlots += rpgSlotDeltaForQtyChange(id, prev, next);
    }
  };
  const invSub = (id: StorableItemId, qty: number): void => {
    const n = Math.floor(qty);
    if (n <= 0) return;
    const prev = workInv[id] ?? 0;
    const next = Math.max(0, prev - n);
    if (next > 0) workInv[id] = next;
    else delete workInv[id];
    if (!isCoreMaterialId(id)) {
      usedRpgSlots += rpgSlotDeltaForQtyChange(id, prev, next);
    }
  };
  const earnedAdd = (id: StorableItemId, qty: number): void => {
    const n = Math.floor(qty);
    if (n <= 0) return;
    workEarned[id] = (workEarned[id] ?? 0) + n;
  };
  const crateAdd = (tileIdx: number, mb: MutPlacedBuilding, id: StorableItemId, qty: number): void => {
    const n = Math.floor(qty);
    if (n <= 0) return;
    const s = mb.storedItems as MutableItemBag;
    s[id] = (s[id] ?? 0) + n;
    buildingUnits[tileIdx] = (buildingUnits[tileIdx] ?? 0) + n;
  };
  const crateSeedAdd = (mb: MutPlacedBuilding, seedId: SeedItemId, qty: number): void => {
    const n = Math.floor(qty);
    if (n <= 0) return;
    if (!mb.storedSeeds) mb.storedSeeds = {};
    (mb.storedSeeds as MutableSeedPouch)[seedId] =
      ((mb.storedSeeds as MutableSeedPouch)[seedId] ?? 0) + n;
  };
  const pouchAdd = (seedId: SeedItemId, qty: number): number => {
    const n = Math.floor(qty);
    if (n <= 0) return 0;
    const curQ = workSeedPouch[seedId] ?? 0;
    const fit = Math.min(n, Math.max(0, SEED_POUCH_MAX_PER_VARIETY - curQ));
    if (fit > 0) workSeedPouch[seedId] = curQ + fit;
    return fit;
  };
  const pouchSub = (seedId: SeedItemId, qty: number): void => {
    const n = Math.floor(qty);
    if (n <= 0) return;
    const rem = (workSeedPouch[seedId] ?? 0) - n;
    if (rem > 0) workSeedPouch[seedId] = rem;
    else delete workSeedPouch[seedId];
  };

  let curTrees: WildTree[] = state.wildTrees as WildTree[];
  let curObstacles: GroundObstacle[] = state.groundObstacles as GroundObstacle[];
  let curPonds: NaturalPond[] = state.ponds as NaturalPond[];
  let curNatureFinds: NatureFind[] = (state.natureFinds ?? []) as NatureFind[];
  let pantryRations = Math.max(
    0,
    Math.min(MAX_WELL_FED_TOWN_FOOD_RATIONS, state.pantryRations),
  );
  let foodRem = pantryRations > 0 ? state.foodConsumptionRemainderSeconds : 0;
  let worldClockSeconds = state.worldClockSeconds;
  let dayNumber = state.dayNumber;
  let regrowthRem = state.regrowthRemainderSeconds;
  let regrowthRolls = state.regrowthRollCount;
  let nfRem = state.natureFindRemainderSeconds ?? 0;
  let nfRolls = state.natureFindRollCount ?? 0;
  let harvestSerial = state.harvestSerial ?? 0;
  let nextCraftSlotSerial = Math.max(1, Math.floor(state.nextCraftSlotSerial ?? 1));
  let curMerchant: TravelingMerchantState | null | undefined = state.travelingMerchant;
  let merchantLastRolledDay = state.merchantLastRolledDay ?? 0;

  let remainingSec = totalElapsedSec;
  let totalRationsConsumed = 0;

  const maxStep = 300;
  const minSplit = 1e-4;

  // Walkability-versioned leg cache used ONLY when `!fastTravel` (interactive client ticks).
  interface CachedLegEntry {
    readonly durationSeconds: number;
    readonly pathCells: Set<number>;
  }
  const packMicroCell = (r: number, c: number): number => ((r & 0xfff) << 12) | (c & 0xfff);
  const buildPackedPathSet = (pts: readonly GridCoord[]): Set<number> => {
    const s = new Set<number>();
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i]!;
      s.add(packMicroCell(p.row, p.col));
    }
    return s;
  };
  let haulerLegCache = new Map<string, CachedLegEntry>();
  let waterLegCache = new Map<string, CachedLegEntry>();
  let walkGrid: WalkabilityGrid | null = null;
  const buildSnapshotView = (): TownState => ({
    ...state,
    tiles: workTiles,
    inventory: workInv,
    seedPouch: workSeedPouch,
    pantryRations,
    foodConsumptionRemainderSeconds: foodRem,
    worldClockSeconds,
    dayNumber,
    regrowthRemainderSeconds: regrowthRem,
    regrowthRollCount: regrowthRolls,
    natureFinds: curNatureFinds,
    natureFindRemainderSeconds: nfRem,
    natureFindRollCount: nfRolls,
    wildTrees: curTrees,
    groundObstacles: curObstacles,
    ponds: curPonds,
    harvestSerial,
    nextCraftSlotSerial,
    travelingMerchant: curMerchant,
    merchantLastRolledDay,
    lastTrueTimestampMillis: targetTrueTimestampMillis,
    lastClockSource: clockSource,
    isNtpSynced,
  });
  const ensureWalkGrid = (): WalkabilityGrid => {
    if (walkGrid === null) walkGrid = buildWalkabilityGrid(buildSnapshotView());
    return walkGrid;
  };
  const clearAllLegCaches = (): void => {
    if (fastTravel) return;
    if (haulerLegCache.size > 0) haulerLegCache = new Map();
    if (waterLegCache.size > 0) waterLegCache = new Map();
    walkGrid = null;
  };
  const invalidateLegCachesAtFootprint = (mr: number, mc: number, size: number): void => {
    if (fastTravel) return;
    if (walkGrid !== null) {
      markWalkabilityGridRectBlocked(walkGrid, mr, mc, size);
    }
    for (let dr = -1; dr <= size; dr += 1) {
      for (let dc = -1; dc <= size; dc += 1) {
        const packed = packMicroCell(mr + dr, mc + dc);
        for (const [k, entry] of haulerLegCache) {
          if (entry.pathCells.has(packed)) haulerLegCache.delete(k);
        }
        for (const [k, entry] of waterLegCache) {
          if (entry.pathCells.has(packed)) waterLegCache.delete(k);
        }
      }
    }
  };

  const getLegDurationHauler = (
    sb: PlacedBuilding,
    tb: PlacedBuilding,
    laden: boolean,
  ): number => {
    if (fastTravel) {
      return fastManhattanLegSeconds(sb, tb, laden, false);
    }
    const key = `${sb.id}:${tb.id}:${laden ? 1 : 0}`;
    let entry = haulerLegCache.get(key);
    if (entry === undefined) {
      const plan = computeHaulerLegPlanWithGrid(
        ensureWalkGrid(),
        buildSnapshotView(),
        sb,
        tb,
        laden,
      );
      entry = {
        durationSeconds: plan.durationSeconds,
        pathCells: buildPackedPathSet(plan.path),
      };
      haulerLegCache.set(key, entry);
    }
    return entry.durationSeconds;
  };

  const getLegDurationWater = (
    farm: PlacedBuilding,
    wellBld: PlacedBuilding,
    laden: boolean,
  ): number => {
    if (fastTravel) {
      return fastManhattanLegSeconds(farm, wellBld, laden, true);
    }
    const key = `${farm.id}:${wellBld.id}:${laden ? 1 : 0}`;
    let entry = waterLegCache.get(key);
    if (entry === undefined) {
      const plan = computeWaterFetchLegPlanWithGrid(
        ensureWalkGrid(),
        buildSnapshotView(),
        farm,
        wellBld,
        laden,
      );
      entry = {
        durationSeconds: plan.durationSeconds,
        pathCells: buildPackedPathSet(plan.waypoints),
      };
      waterLegCache.set(key, entry);
    }
    return entry.durationSeconds;
  };

  const calcCapsView = (): TownState => ({ ...state, tiles: workTiles });
  let cachedMaterialCaps = calculateCoreMaterialCaps(calcCapsView());
  let cachedRpgSlotCap = calculateRpgInventorySlotCap(calcCapsView());
  let cachedThLevel = getTownHallLevel(calcCapsView());
  let cachedHungerInterval = Math.max(1, effectiveHungerEffortIntervalSeconds({ tiles: workTiles }));

  const computeDepotFlags = () => {
    let hasBarn = false;
    let hasWood = false;
    let hasStone = false;
    for (let i = 0; i < storageTileIndices.length; i += 1) {
      const sb = workTiles[storageTileIndices[i]!]!.building;
      if (!sb || !isBuildingOperational(sb) || sb.assignedWorkers <= 0) continue;
      if (sb.type === 'GRANARY_BARN') {
        hasBarn = true;
      } else if (sb.workerArrived !== false && !options.pausedHaulerStorageIds?.has(sb.id)) {
        if (sb.type === 'WOOD_STORAGE') hasWood = true;
        else if (sb.type === 'STONE_STORAGE') hasStone = true;
      }
    }
    return { hasBarn, hasWood, hasStone };
  };
  let depotFlags = computeDepotFlags();

  const findBestTargetFast = (
    depot: StorageDepotFamily,
    reservedTargets: ReadonlySet<string>,
  ): { readonly tileIdx: number; readonly building: PlacedBuilding } | null => {
    let bestIdx = -1;
    let bestB: PlacedBuilding | null = null;
    let bestUnits = 0;
    for (let i = 0; i < collectibleTileIndices.length; i += 1) {
      const tIdx = collectibleTileIndices[i]!;
      const b = workTiles[tIdx]!.building;
      if (!b || (buildingUnits[tIdx] ?? 0) <= 0 && !b.storedSeeds) continue;
      if (depotFamilyForBuildingOutput(b.type) !== depot) continue;
      if (reservedTargets.has(b.id)) continue;
      const units = computeHaulableDepotUnitsFast(
        workInv,
        b.storedItems,
        b.storedSeeds,
        depot,
        cachedMaterialCaps,
        cachedRpgSlotCap,
        usedRpgSlots,
        workSeedPouch,
      );
      if (units > bestUnits) {
        bestUnits = units;
        bestIdx = tIdx;
        bestB = b;
      }
    }
    return bestB ? { tileIdx: bestIdx, building: bestB } : null;
  };

  let treeLoopDirty = true;
  let hasActiveTreeWork = true;
  let obsLoopDirty = true;
  let hasActiveObsWork = true;
  let pondLoopDirty = true;
  let hasActivePondWork = true;
  let regrowthAtCap = false;
  let anyBuildingCompletedEver = false;
  const fastActiveMaxStep = 28_800;

  while (remainingSec > 1e-6) {
    const hungerMult = describeTownAppetite(pantryRations).speedMultiplier;
    const sliceHungerInterval = cachedHungerInterval;
    const canDrainHunger = pantryRations > 0;

    let activeContinuousRate = 0;
    if (canDrainHunger) {
      for (let bi = 0; bi < buildingTileIndices.length; bi += 1) {
        const ti = buildingTileIndices[bi]!;
        const b = workTiles[ti]!.building;
        if (!b || !isBuildingOperational(b) || b.assignedWorkers <= 0 || b.workerArrived === false) {
          continue;
        }
        if (isRawProducerType(b.type)) {
          if ((buildingUnits[ti] ?? 0) < buildingMaxLocalUnits(b)) {
            activeContinuousRate += buildingProductionSpeedMultiplier(b) * hungerMult;
          }
        } else if (
          isWorkshopBuildingType(b.type) &&
          b.type !== 'BAKERY' &&
          b.type !== 'SMOKEHOUSE' &&
          (b.craftQueue?.length ?? 0) > 0 &&
          (buildingUnits[ti] ?? 0) < buildingMaxLocalUnits(b)
        ) {
          activeContinuousRate += 0.5 * buildingProductionSpeedMultiplier(b) * hungerMult;
        }
      }
    }

    const hasActiveWoodHaulerWithRoom =
      fastOffline &&
      depotFlags.hasWood &&
      getItemCount(workInv, 'WOOD') < cachedMaterialCaps.WOOD;
    const hasActiveStoneHaulerWithRoom =
      fastOffline &&
      depotFlags.hasStone &&
      getItemCount(workInv, 'STONE') < cachedMaterialCaps.STONE;

    let dt: number;
    if (!fastOffline) {
      dt = Math.min(remainingSec, maxStep);
    } else if (remainingSec > fastActiveMaxStep) {
      dt =
        hasActiveWoodHaulerWithRoom || hasActiveStoneHaulerWithRoom
          ? fastActiveMaxStep
          : remainingSec;
    } else {
      dt = remainingSec;
    }

    const proposeSplit = (candidate: number): void => {
      if (Number.isFinite(candidate) && candidate > minSplit && candidate < dt) {
        dt = candidate;
      }
    };

    // Only split on fine-grained boundaries during interactive (`!fastOffline`) ticks
    if (!fastOffline) {
      const curWc = normalizeCycleSeconds(worldClockSeconds);
      proposeSplit(
        curWc < DAY_DURATION_SECONDS
          ? DAY_DURATION_SECONDS - curWc
          : FULL_DAY_NIGHT_CYCLE_SECONDS - curWc,
      );
      proposeSplit(TREE_REGROWTH_INTERVAL_SECONDS - regrowthRem);
      proposeSplit(NATURE_FIND_SPAWN_INTERVAL_SECONDS - nfRem);
    }

    if (canDrainHunger && activeContinuousRate > 0) {
      const toNextHungerSplit = fastOffline
        ? (pantryRations * sliceHungerInterval - foodRem) / activeContinuousRate
        : (sliceHungerInterval - foodRem) / activeContinuousRate;
      proposeSplit(toNextHungerSplit);
    }

    const well = wellTileIndex >= 0 ? (workTiles[wellTileIndex]?.building ?? null) : null;

    // Split ONLY on construction completion (and Town Food depletion) when `fastOffline || fastTravel`!
    // Every raw producer, bed, pen, and workshop already advances accurately across arbitrary `dt` in Sections 3B–3E.
    for (let bi = 0; bi < buildingTileIndices.length; bi += 1) {
      const tileIdx = buildingTileIndices[bi]!;
      const b = workTiles[tileIdx]!.building;
      if (!b) continue;
      if (b.isUnderConstruction) {
        if (b.builderArrived !== false) {
          proposeSplit(b.constructionSecondsRemaining);
        }
        continue;
      }
      if (fastOffline || fastTravel || b.assignedWorkers <= 0 || b.workerArrived === false) continue;

      if (isRawProducerType(b.type) && (buildingUnits[tileIdx] ?? 0) < buildingMaxLocalUnits(b)) {
        const cycle = rimProductionCycleSeconds();
        const effSpeed = buildingProductionSpeedMultiplier(b) * hungerMult;
        if (effSpeed > 0) {
          proposeSplit((cycle - b.cycleSecondsElapsed) / effSpeed);
        }
      } else if (b.type === 'FARM_PLOT') {
        const beds = b.cropBeds ?? [];
        const waterPaused = options.pausedWaterFarmIds?.has(b.id) ?? false;
        const rate =
          b.assignedWorkers >= 2 && b.waterTrip == null
            ? buildingProductionSpeedMultiplier(b) * hungerMult
            : hungerMult;
        if (b.waterTrip != null && !waterPaused) {
          proposeSplit(b.waterTrip.legTotalSeconds - b.waterTrip.legElapsedSeconds);
        }
        if (b.assignedWorkers >= 2 || b.waterTrip == null) {
          for (let j = 0; j < beds.length; j += 1) {
            const bed = beds[j]!;
            if (bed.seedId && bed.totalSeconds > 0 && bed.elapsedSeconds + 1e-7 < bed.totalSeconds) {
              proposeSplit((bed.totalSeconds - bed.elapsedSeconds) / rate);
            }
          }
        }
      } else if (isLivestockBuildingType(b.type) && b.livestock) {
        const species = BUILDING_DEFINITIONS[b.type].blueprint.livestockSpecies!;
        const spec = LIVESTOCK_SPECS[species];
        const primaryUnits = primaryYieldPerCycleForLevel(species, b.level);
        if ((buildingUnits[tileIdx] ?? 0) + primaryUnits <= buildingMaxLocalUnits(b)) {
          proposeSplit((spec.cycleSeconds - b.livestock.cycleSecondsElapsed) / hungerMult);
        }
      } else if (isWorkshopBuildingType(b.type)) {
        const q = b.craftQueue;
        if (q && q.length > 0 && (buildingUnits[tileIdx] ?? 0) < buildingMaxLocalUnits(b)) {
          const head = q[0]!;
          proposeSplit((head.totalSeconds - head.elapsedSeconds) / hungerMult);
        }
      }
    }

    const preReadyHaulerDepots = new Set<string>();
    if (simulateHaulers && !fastOffline) {
      const preReserved = new Set<string>();
      let anyCrateNonEmpty = false;
      for (let i = 0; i < collectibleTileIndices.length; i += 1) {
        const ti = collectibleTileIndices[i]!;
        if ((buildingUnits[ti] ?? 0) > 0 || workTiles[ti]!.building?.storedSeeds) {
          anyCrateNonEmpty = true;
          break;
        }
      }
      for (let si = 0; si < storageTileIndices.length; si += 1) {
        const sb = workTiles[storageTileIndices[si]!]!.building;
        if (sb && isBuildingOperational(sb) && sb.assignedWorkers > 0 && sb.haulerTrip?.targetBuildingId) {
          preReserved.add(sb.haulerTrip.targetBuildingId);
        }
      }
      for (let si = 0; si < storageTileIndices.length; si += 1) {
        const sb = workTiles[storageTileIndices[si]!]!.building;
        if (
          !sb ||
          !isBuildingOperational(sb) ||
          sb.assignedWorkers <= 0 ||
          sb.workerArrived === false ||
          options.pausedHaulerStorageIds?.has(sb.id)
        ) {
          continue;
        }
        if (sb.haulerTrip != null) {
          preReadyHaulerDepots.add(sb.id);
          if (!fastTravel) proposeSplit(sb.haulerTrip.legTotalSeconds - sb.haulerTrip.legElapsedSeconds);
        } else if (anyCrateNonEmpty) {
          const depot = storageDepotForBuildingType(sb.type);
          if (!depot) continue;
          const target = findBestTargetFast(depot, preReserved);
          if (target) {
            preReserved.add(target.building.id);
            preReadyHaulerDepots.add(sb.id);
            if (!fastTravel) proposeSplit(getLegDurationHauler(sb, target.building, false));
          }
        }
      }
    }

    if (!fastOffline && !fastTravel) {
      if (treeLoopDirty || hasActiveTreeWork) {
        for (let i = 0; i < curTrees.length; i += 1) {
          const tree = curTrees[i]!;
          if (tree.clearingJob && (tree.clearingJob.workerArrived || autoArrive)) {
            proposeSplit(tree.clearingJob.remainingSeconds / hungerMult);
          }
        }
      }
      if (obsLoopDirty || hasActiveObsWork) {
        for (let i = 0; i < curObstacles.length; i += 1) {
          const obs = curObstacles[i]!;
          if (obs.clearingJob && (obs.clearingJob.workerArrived || autoArrive)) {
            proposeSplit(obs.clearingJob.remainingSeconds / hungerMult);
          }
        }
      }
      if (pondLoopDirty || hasActivePondWork) {
        for (let i = 0; i < curPonds.length; i += 1) {
          const pond = curPonds[i]!;
          if (pond.clearingJob && (pond.clearingJob.workerArrived || autoArrive)) {
            proposeSplit(pond.clearingJob.remainingSeconds / hungerMult);
          }
        }
      }
    }

    remainingSec = Math.max(0, remainingSec - dt);

    // 1. Advance 45m Day/Night world clock
    const rawClk = advanceWorldClock(worldClockSeconds, dayNumber, dt);
    worldClockSeconds = rawClk.worldClockSeconds;
    dayNumber = rawClk.dayNumber;
    if (Math.abs(worldClockSeconds - DAY_DURATION_SECONDS) < 1e-6) {
      worldClockSeconds = DAY_DURATION_SECONDS;
    } else if (FULL_DAY_NIGHT_CYCLE_SECONDS - worldClockSeconds < 1e-6) {
      worldClockSeconds = 0;
      dayNumber += 1;
    }

    // 2. Smooth Effort-Based Appetite Accumulator
    const applyHungerEffortSeconds = (effortSec: number): void => {
      if (effortSec <= 0 || pantryRations <= 0) return;
      foodRem += effortSec;
      const whole = Math.floor((foodRem + 1e-9) / sliceHungerInterval);
      if (whole > 0) {
        const deducted = Math.min(pantryRations, whole);
        pantryRations -= deducted;
        totalRationsConsumed += deducted;
        foodRem = pantryRations <= 0 ? 0 : Math.max(0, foodRem - whole * sliceHungerInterval);
        if (foodRem < 1e-9) foodRem = 0;
      }
    };
    const applyRationPointCost = (points: number): void => {
      if (points <= 0) return;
      applyHungerEffortSeconds(points * CONTINUOUS_JOB_HUNGER_INTERVAL_SECONDS);
    };

    if (canDrainHunger && activeContinuousRate > 0) {
      applyHungerEffortSeconds(dt * activeContinuousRate);
    }

    let thExpandedTo: number | null = null;
    let anyBuildingCompletedInSlice = false;

    // 3. Step Buildings in place on mutable working clones
    for (let bi = 0; bi < buildingTileIndices.length; bi += 1) {
      const tileIdx = buildingTileIndices[bi]!;
      const b = workTiles[tileIdx]!.building;
      if (!b) continue;

      // 3A. Construction / Upgrade timer
      if (b.isUnderConstruction) {
        if (b.builderArrived === false) continue;
        const mb = getMutBuilding(tileIdx);
        const rem = mb.constructionSecondsRemaining - dt;
        if (rem > 1e-7) {
          mb.constructionSecondsRemaining = rem;
          continue;
        }
        const wasUpgrading = mb.isUpgrading;
        const completedLevel = wasUpgrading ? mb.level + 1 : mb.level;
        anyBuildingCompletedInSlice = true;
        anyBuildingCompletedEver = true;
        clearAllLegCaches();
        if (mb.type === 'TOWN_HALL' && wasUpgrading) thExpandedTo = completedLevel;
        applyHungerEffortSeconds(
          wasUpgrading
            ? UPGRADE_COMPLETION_HUNGER_EFFORT_SECONDS
            : BUILD_COMPLETION_HUNGER_EFFORT_SECONDS,
        );
        const oldLv = mb.level;
        mb.level = completedLevel;
        if (mb.type === 'TOWN_HALL') mb.customName = `Town Hall Lv.${completedLevel}`;
        mb.isUnderConstruction = false;
        mb.isUpgrading = false;
        delete (mb as { builderArrived?: boolean }).builderArrived;
        if (mb.assignedWorkers > 0) mb.workerArrived = true;
        mb.constructionSecondsRemaining = 0;
        mb.constructionSecondsTotal = 0;
        if (mb.type === 'FARM_PLOT') {
          mb.cropBeds = expandFarmBedsForLevel(mb.cropBeds, completedLevel).map((bed) => ({ ...bed }));
          mb.waterCurrent = wasUpgrading
            ? Math.min(
                farmMaxWaterForLevel(completedLevel),
                (mb.waterCurrent ?? farmMaxWaterForLevel(oldLv)) +
                  Math.max(0, farmMaxWaterForLevel(completedLevel) - farmMaxWaterForLevel(oldLv)),
              )
            : farmMaxWaterForLevel(completedLevel);
          mb.waterTrip = null;
        }
        const penSpecies = BUILDING_DEFINITIONS[mb.type].blueprint.livestockSpecies;
        if (!wasUpgrading && completedLevel === 1 && penSpecies) {
          mb.livestock = createStarterLivestockPen(penSpecies);
        }
        continue;
      }

      if (b.assignedWorkers <= 0 || b.workerArrived === false) continue;

      // 3B. Rim Continuous Raw Producers (`LOGGING_CAMP`, `STONE_QUARRY`)
      if (isRawProducerType(b.type)) {
        const continuouslyHauled =
          fastOffline &&
          ((b.type === 'LOGGING_CAMP' && hasActiveWoodHaulerWithRoom) ||
            (b.type === 'STONE_QUARRY' && hasActiveStoneHaulerWithRoom));
        const maxLocalUnits = buildingMaxLocalUnits(b);
        if (!continuouslyHauled && (buildingUnits[tileIdx] ?? 0) >= maxLocalUnits) continue;
        const mb = getMutBuilding(tileIdx);
        const item = BUILDING_DEFINITIONS[mb.type].blueprint.producesItem!;
        const cycle = rimProductionCycleSeconds();
        const perCycle = rimOutputPerCycleForLevel(mb.level);
        const effectiveSpeed = buildingProductionSpeedMultiplier(mb) * hungerMult;
        let elapsed = mb.cycleSecondsElapsed + dt * effectiveSpeed;
        const completedCycles = Math.floor((elapsed + 1e-7) / cycle);
        if (completedCycles > 0) {
          elapsed = Math.max(0, elapsed - completedCycles * cycle);
          const rawProduced = completedCycles * perCycle;
          const fit = continuouslyHauled
            ? rawProduced
            : Math.min(rawProduced, Math.max(0, maxLocalUnits - (buildingUnits[tileIdx] ?? 0)));
          if (fit > 0) {
            crateAdd(tileIdx, mb, item, fit);
            earnedAdd(item, fit);
          }
        }
        if (!continuouslyHauled && (buildingUnits[tileIdx] ?? 0) >= maxLocalUnits) {
          elapsed = 0;
        }
        mb.cycleSecondsElapsed = elapsed;
        mb.productionProgress = Math.min(1, elapsed / cycle);
        continue;
      }

      // 3C. Farm Plots (+ Water Trips + 1-Tap Auto-Replant!)
      if (b.type === 'FARM_PLOT') {
        const mb = getMutBuilding(tileIdx);
        const beds = mb.cropBeds as { bedIndex: number; seedId: SeedItemId | null; elapsedSeconds: number; totalSeconds: number; lastSeedId?: SeedItemId | null }[];
        const maxLocalUnits = buildingMaxLocalUnits(mb);
        const waterMax = farmMaxWaterForLevel(mb.level);
        const threshold = farmWaterRefillThreshold(mb.level);
        let waterCur = Math.min(waterMax, Math.max(0, mb.waterCurrent ?? waterMax));
        let trip: WaterFetchTripState | null = mb.waterTrip ?? null;
        const waterPaused = options.pausedWaterFarmIds?.has(mb.id) ?? false;
        const autoReplant = Boolean(mb.autoReplant);

        const harvestBedIfReady = (bed: (typeof beds)[number]): boolean => {
          if (!bed.seedId || bed.totalSeconds <= 0) return false;
          if ((buildingUnits[tileIdx] ?? 0) >= maxLocalUnits) {
            bed.elapsedSeconds = bed.totalSeconds;
            return false;
          }
          const seedDef = SEED_DEFINITIONS[bed.seedId];
          const yieldQty = farmPlotYieldPerBedForLevel(mb.level, bed.seedId);
          crateAdd(tileIdx, mb, seedDef.cropId, yieldQty);
          earnedAdd(seedDef.cropId, yieldQty);
          applyHungerEffortSeconds(cropHarvestEffortSeconds(bed.seedId, bed.totalSeconds));
          harvestSerial += 1;
          if (rollHybridSeedReturn(state.worldSeed, harvestSerial, bed.seedId)) {
            if (depotFlags.hasBarn) {
              crateSeedAdd(mb, bed.seedId, 1);
            } else {
              const fit = pouchAdd(bed.seedId, 1);
              if (fit < 1) crateSeedAdd(mb, bed.seedId, 1);
            }
          }
          const prevSeed = bed.seedId;
          bed.lastSeedId = prevSeed;
          const wCost = seedWaterCost(prevSeed);
          if (autoReplant && (workSeedPouch[prevSeed] ?? 0) >= 1 && waterCur >= wCost) {
            pouchSub(prevSeed, 1);
            waterCur -= wCost;
            bed.seedId = prevSeed;
            bed.elapsedSeconds = 0;
            bed.totalSeconds = seedDef.growSeconds;
          } else {
            bed.seedId = null;
            bed.elapsedSeconds = 0;
            bed.totalSeconds = 0;
          }
          return true;
        };

        if (fastOffline) {
          // O(1) closed-form multi-cycle farm advancement with optional Auto-Replant & auto well refill
          if (trip && well) {
            waterCur = Math.min(waterMax, waterCur + trip.waterAmount);
            trip = null;
          }
          const baseRate = buildingProductionSpeedMultiplier(mb) * hungerMult;
          if (baseRate > 0) {
            for (let i = 0; i < beds.length; i += 1) {
              const bed = beds[i]!;
              if (!bed.seedId || bed.totalSeconds <= 0) continue;
              const bedRem = dt * baseRate;
              const needFirst = Math.max(0, bed.totalSeconds - bed.elapsedSeconds);
              if (bedRem + 1e-7 < needFirst) {
                bed.elapsedSeconds += bedRem;
                continue;
              }
              bed.elapsedSeconds = bed.totalSeconds;
              if (!harvestBedIfReady(bed)) continue;
              if (autoReplant && bed.seedId && bed.totalSeconds > 0) {
                const remAfterFirst = Math.max(0, bedRem - needFirst);
                const fullExtra = Math.floor((remAfterFirst + 1e-7) / bed.totalSeconds);
                if (fullExtra > 0) {
                  const seedDef = SEED_DEFINITIONS[bed.seedId];
                  const yieldQty = farmPlotYieldPerBedForLevel(mb.level, bed.seedId);
                  const crateFree = Math.max(0, maxLocalUnits - (buildingUnits[tileIdx] ?? 0));
                  const maxByCrate = Math.floor(crateFree / Math.max(1, yieldQty));
                  const maxBySeeds = workSeedPouch[bed.seedId] ?? 0;
                  const batchCycles = Math.min(fullExtra, maxByCrate, maxBySeeds);
                  if (batchCycles > 0) {
                    const totYield = batchCycles * yieldQty;
                    crateAdd(tileIdx, mb, seedDef.cropId, totYield);
                    earnedAdd(seedDef.cropId, totYield);
                    applyHungerEffortSeconds(
                      cropHarvestEffortSeconds(bed.seedId, bed.totalSeconds) * batchCycles,
                    );
                    pouchSub(bed.seedId, batchCycles);
                    harvestSerial += batchCycles;
                    // Deterministic expected hybrid seed recovery in O(1) for bulk catch-up
                    const estReturn = Math.floor(batchCycles * seedDef.seedReturnChance);
                    if (estReturn > 0) {
                      if (depotFlags.hasBarn) crateSeedAdd(mb, bed.seedId, estReturn);
                      else {
                        const fit = pouchAdd(bed.seedId, estReturn);
                        if (fit < estReturn) crateSeedAdd(mb, bed.seedId, estReturn - fit);
                      }
                    }
                    const leftover = Math.max(0, remAfterFirst - batchCycles * bed.totalSeconds);
                    if (batchCycles < fullExtra || (buildingUnits[tileIdx] ?? 0) >= maxLocalUnits) {
                      bed.elapsedSeconds = Math.min(bed.totalSeconds, leftover);
                    } else {
                      bed.elapsedSeconds = Math.min(bed.totalSeconds, leftover);
                    }
                  } else {
                    bed.elapsedSeconds = Math.min(bed.totalSeconds, remAfterFirst);
                  }
                } else {
                  bed.elapsedSeconds = Math.min(bed.totalSeconds, remAfterFirst);
                }
                if (well && waterCur <= threshold) waterCur = waterMax;
              }
            }
          }
          if (waterCur <= threshold && well && !waterPaused) {
            waterCur = Math.min(waterMax, waterCur + FARM_WATER_BUCKET_AMOUNT);
          }
        } else {
          // Interactive accurate water-trip + growth stepping (zero A* when `fastTravel`)
          const stepBeds = (cropDt: number, rate: number): void => {
            if (rate <= 0) return;
            for (let i = 0; i < beds.length; i += 1) {
              const bed = beds[i]!;
              if (!bed.seedId || bed.totalSeconds <= 0) continue;
              const nextEl = bed.elapsedSeconds + cropDt * rate;
              if (nextEl + 1e-7 < bed.totalSeconds) {
                bed.elapsedSeconds = nextEl;
              } else {
                harvestBedIfReady(bed);
              }
            }
          };

          let remDt = dt;
          if (mb.assignedWorkers === 1) {
            if (trip && trip.workerSlotIndex !== 0) {
              trip = { ...trip, workerSlotIndex: 0 };
            }
            for (let iter = 0; iter < 8; iter += 1) {
              if (trip !== null) {
                if (waterPaused || remDt <= 1e-7) break;
                if (!well) {
                  trip = null;
                  continue;
                }
                const needed = Math.max(0, trip.legTotalSeconds - trip.legElapsedSeconds);
                if (remDt + 1e-7 < needed) {
                  trip = { ...trip, legElapsedSeconds: trip.legElapsedSeconds + remDt };
                  remDt = 0;
                  break;
                }
                remDt = Math.max(0, remDt - needed);
                if (trip.phase === 'TO_WELL') {
                  trip = {
                    phase: 'TO_FARM',
                    workerSlotIndex: 0,
                    wellBuildingId: well.id,
                    waterAmount: trip.waterAmount,
                    legElapsedSeconds: 0,
                    legTotalSeconds: getLegDurationWater(mb, well, true),
                  };
                } else {
                  waterCur = Math.min(waterMax, waterCur + trip.waterAmount);
                  trip = null;
                }
                continue;
              }
              let hasGrowing = false;
              let minBedSec = remDt;
              for (let i = 0; i < beds.length; i += 1) {
                const bed = beds[i]!;
                if (!bed.seedId || bed.totalSeconds <= 0) continue;
                if (bed.elapsedSeconds + 1e-7 >= bed.totalSeconds) {
                  harvestBedIfReady(bed);
                  continue;
                }
                hasGrowing = true;
                const bn = (bed.totalSeconds - bed.elapsedSeconds) / hungerMult;
                if (bn < minBedSec) minBedSec = bn;
              }
              if (hasGrowing) {
                if (remDt <= 1e-7) break;
                const step = Math.max(0, Math.min(remDt, minBedSec));
                stepBeds(step, hungerMult);
                remDt = Math.max(0, remDt - step);
                if (step <= 1e-9) break;
                continue;
              }
              if (!waterPaused && waterCur <= threshold && waterCur < waterMax && well) {
                trip = {
                  phase: 'TO_WELL',
                  workerSlotIndex: 0,
                  wellBuildingId: well.id,
                  waterAmount: FARM_WATER_BUCKET_AMOUNT,
                  legElapsedSeconds: 0,
                  legTotalSeconds: getLegDurationWater(mb, well, false),
                };
                if (remDt <= 1e-7) break;
                continue;
              }
              break;
            }
          } else {
            if (trip && trip.workerSlotIndex !== 1) {
              trip = { ...trip, workerSlotIndex: 1 };
            }
            for (let iter = 0; iter < 8; iter += 1) {
              if (!trip && !waterPaused && waterCur <= threshold && waterCur < waterMax && well) {
                trip = {
                  phase: 'TO_WELL',
                  workerSlotIndex: 1,
                  wellBuildingId: well.id,
                  waterAmount: FARM_WATER_BUCKET_AMOUNT,
                  legElapsedSeconds: 0,
                  legTotalSeconds: getLegDurationWater(mb, well, false),
                };
              }
              const tripNeeded =
                trip && !waterPaused
                  ? Math.max(0, trip.legTotalSeconds - trip.legElapsedSeconds)
                  : Number.POSITIVE_INFINITY;
              const step = Math.min(remDt, tripNeeded);
              const rate = (trip ? 1.0 : buildingProductionSpeedMultiplier(mb)) * hungerMult;
              stepBeds(step, rate);
              if (trip && !waterPaused && well) {
                if (step + 1e-7 >= tripNeeded) {
                  if (trip.phase === 'TO_WELL') {
                    trip = {
                      phase: 'TO_FARM',
                      workerSlotIndex: 1,
                      wellBuildingId: well.id,
                      waterAmount: trip.waterAmount,
                      legElapsedSeconds: 0,
                      legTotalSeconds: getLegDurationWater(mb, well, true),
                    };
                  } else {
                    waterCur = Math.min(waterMax, waterCur + trip.waterAmount);
                    trip = null;
                  }
                } else {
                  trip = { ...trip, legElapsedSeconds: trip.legElapsedSeconds + step };
                }
              }
              remDt = Math.max(0, remDt - step);
              if (remDt <= 1e-7) break;
              if (step <= 1e-9 && tripNeeded === Number.POSITIVE_INFINITY) break;
            }
          }
        }
        mb.waterCurrent = waterCur;
        mb.waterTrip = trip;
        continue;
      }

      // 3D. Breeding-Free, Zero-Trough Livestock Pens (O(1) single pen-level timer + dual outputs!)
      if (isLivestockBuildingType(b.type)) {
        const mb = getMutBuilding(tileIdx);
        const species = BUILDING_DEFINITIONS[mb.type].blueprint.livestockSpecies!;
        const spec = LIVESTOCK_SPECS[species];
        if (!mb.livestock) mb.livestock = createInitialLivestockPen(species);
        const pen = mb.livestock as MutLivestockPen;
        const maxLocalUnits = buildingMaxLocalUnits(mb);
        const primaryQty = primaryYieldPerCycleForLevel(species, mb.level);
        const secEvery = spec.secondaryEveryCycles;
        const secItem = spec.secondaryYieldItem;
        const secQty = secItem && secEvery > 0 ? secondaryYieldPerTriggerForLevel(species, mb.level) : 0;

        let elapsed = pen.cycleSecondsElapsed + dt * hungerMult;
        let cycleCounter = pen.yieldCycleCounter;
        const potentialCycles = Math.floor((elapsed + 1e-7) / spec.cycleSeconds);

        if (potentialCycles > 0) {
          let cyclesLeft = potentialCycles;
          let completed = 0;

          // Batch full `secondaryEveryCycles` blocks in O(1) when crate has plenty of headroom
          const freeUnitsStart = maxLocalUnits - (buildingUnits[tileIdx] ?? 0);
          if (freeUnitsStart >= primaryQty) {
            if (secItem && secEvery > 0 && secQty > 0) {
              const blockCycles = secEvery;
              const blockUnits = blockCycles * primaryQty + secQty;
              const align = cycleCounter % blockCycles;
              if (align === 0 && cyclesLeft >= blockCycles && freeUnitsStart >= blockUnits) {
                const fullBlocks = Math.min(
                  Math.floor(cyclesLeft / blockCycles),
                  Math.floor(freeUnitsStart / blockUnits),
                );
                if (fullBlocks > 0) {
                  const pTot = fullBlocks * blockCycles * primaryQty;
                  const sTot = fullBlocks * secQty;
                  crateAdd(tileIdx, mb, spec.primaryYieldItem, pTot);
                  earnedAdd(spec.primaryYieldItem, pTot);
                  crateAdd(tileIdx, mb, secItem, sTot);
                  earnedAdd(secItem, sTot);
                  cycleCounter += fullBlocks * blockCycles;
                  cyclesLeft -= fullBlocks * blockCycles;
                  completed += fullBlocks * blockCycles;
                }
              }
              // Step remaining tail cycles (<= blockCycles or near crate cap)
              while (cyclesLeft > 0) {
                const nextCount = cycleCounter + 1;
                const firesSec = nextCount % secEvery === 0;
                const needUnits = primaryQty + (firesSec ? secQty : 0);
                if ((buildingUnits[tileIdx] ?? 0) + needUnits > maxLocalUnits) {
                  if ((buildingUnits[tileIdx] ?? 0) + primaryQty > maxLocalUnits) break;
                  // Crate can hold primary but not combined secondary yet — wait cleanly at full progress
                  break;
                }
                crateAdd(tileIdx, mb, spec.primaryYieldItem, primaryQty);
                earnedAdd(spec.primaryYieldItem, primaryQty);
                if (firesSec) {
                  crateAdd(tileIdx, mb, secItem, secQty);
                  earnedAdd(secItem, secQty);
                }
                cycleCounter = nextCount;
                cyclesLeft -= 1;
                completed += 1;
              }
            } else {
              const fitCycles = Math.min(cyclesLeft, Math.floor(freeUnitsStart / primaryQty));
              if (fitCycles > 0) {
                const pTot = fitCycles * primaryQty;
                crateAdd(tileIdx, mb, spec.primaryYieldItem, pTot);
                earnedAdd(spec.primaryYieldItem, pTot);
                cycleCounter += fitCycles;
                cyclesLeft -= fitCycles;
                completed += fitCycles;
              }
            }
          }

          if (completed > 0) {
            applyHungerEffortSeconds(completed * LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS);
            elapsed = Math.max(0, elapsed - completed * spec.cycleSeconds);
          }
          if (cyclesLeft > 0) {
            // Crate full — hold cleanly at 100% ready
            elapsed = spec.cycleSeconds;
          }
        }
        pen.cycleSecondsElapsed = elapsed;
        pen.yieldCycleCounter = cycleCounter;
        mb.productionProgress = Math.min(1, elapsed / spec.cycleSeconds);
        continue;
      }

      // 3E. 7 Unified Recipe-Queue Workshops (+ Standing Orders with O(1) fastOffline batching!)
      if (isWorkshopBuildingType(b.type)) {
        const mb = getMutBuilding(tileIdx);
        const queue = (mb.craftQueue ?? []) as {
          id?: string;
          recipeId: WorkshopRecipeId;
          batchCount: number;
          outputItem: StorableItemId;
          outputQty: number;
          paidInputs: ItemBag;
          elapsedSeconds: number;
          totalSeconds: number;
        }[];
        const standing = mb.standingRecipeId ?? null;
        if (queue.length === 0 && !standing) continue;

        const maxLocalUnits = buildingMaxLocalUnits(mb);
        let remDt = dt;

        while (remDt > 1e-7) {
          if ((buildingUnits[tileIdx] ?? 0) >= maxLocalUnits) break;

          // First drain any manual/in-progress queue slots
          if (queue.length > 0) {
            const head = queue[0]!;
            const neededRealSec = Math.max(0, (head.totalSeconds - head.elapsedSeconds) / hungerMult);
            if (remDt + 1e-7 >= neededRealSec) {
              remDt = Math.max(0, remDt - neededRealSec);
              queue.shift();
              crateAdd(tileIdx, mb, head.outputItem, head.outputQty);
              earnedAdd(head.outputItem, head.outputQty);
              applyHungerEffortSeconds(workshopCraftEffortSeconds(mb.type, head.totalSeconds));
              continue;
            }
            head.elapsedSeconds += remDt * hungerMult;
            remDt = 0;
            break;
          }

          // Queue empty -> evaluate Standing Order (auto-maintain)
          if (!standing) break;
          const batchUnits = computeStandingOrderMaxBatch(
            workInv,
            mb.storedItems,
            buildingUnits[tileIdx] ?? 0,
            maxLocalUnits,
            mb,
            standing,
            cachedThLevel,
            cachedMaterialCaps,
            cachedRpgSlotCap,
            usedRpgSlots,
          );
          if (batchUnits < 1) break;

          const baseRecipe = WORKSHOP_RECIPES[standing];
          const scaled = getScaledWorkshopRecipe(standing, mb.level);
          const maxBatch = Math.max(1, scaled.batchMultiplier);
          const batchDur =
            batchUnits === maxBatch
              ? scaled.craftSeconds
              : Math.max(1, Math.round((scaled.craftSeconds * batchUnits) / maxBatch));
          const neededRealSec = batchDur / hungerMult;

          // O(1) multi-batch fast-forward when `fastOffline` and multiple identical batches fit
          if (fastOffline && batchUnits === maxBatch && remDt >= neededRealSec) {
            let maxCount = Math.floor((remDt + 1e-7) / neededRealSec);
            maxCount = Math.min(
              maxCount,
              Math.floor((maxLocalUnits - (buildingUnits[tileIdx] ?? 0)) / scaled.outputQty),
            );
            for (const k in baseRecipe.inputs) {
              if (!Object.hasOwn(baseRecipe.inputs, k) || !isValidStorableItemId(k)) continue;
              const perBatch = Math.round((baseRecipe.inputs[k] ?? 0) * maxBatch);
              if (perBatch > 0) {
                maxCount = Math.min(maxCount, Math.floor(getItemCount(workInv, k) / perBatch));
              }
            }
            if (isCoreMaterialId(scaled.outputItem)) {
              const curOut =
                getItemCount(workInv, scaled.outputItem) +
                getItemCount(mb.storedItems, scaled.outputItem);
              const matRoom = Math.max(0, Math.floor(cachedMaterialCaps[scaled.outputItem] ?? 0) - curOut);
              maxCount = Math.min(maxCount, Math.floor(matRoom / scaled.outputQty));
            } else {
              const stackSize = rpgInventoryStackSizeFor({ kind: 'item', itemId: scaled.outputItem });
              const curOut =
                getItemCount(workInv, scaled.outputItem) +
                getItemCount(mb.storedItems, scaled.outputItem);
              maxCount = Math.min(maxCount, Math.floor(Math.max(0, stackSize - curOut) / scaled.outputQty));
            }
            if (maxCount >= 1) {
              for (const k in baseRecipe.inputs) {
                if (!Object.hasOwn(baseRecipe.inputs, k) || !isValidStorableItemId(k)) continue;
                const perBatch = Math.round((baseRecipe.inputs[k] ?? 0) * maxBatch);
                if (perBatch > 0) invSub(k, perBatch * maxCount);
              }
              const totOut = scaled.outputQty * maxCount;
              crateAdd(tileIdx, mb, scaled.outputItem, totOut);
              earnedAdd(scaled.outputItem, totOut);
              applyHungerEffortSeconds(workshopCraftEffortSeconds(mb.type, scaled.craftSeconds) * maxCount);
              remDt = Math.max(0, remDt - maxCount * neededRealSec);
              continue;
            }
          }

          // Deduct inputs & start 1 standing-order slot in `queue`
          const paidInputs: MutableItemBag = {};
          for (const k in baseRecipe.inputs) {
            if (!Object.hasOwn(baseRecipe.inputs, k) || !isValidStorableItemId(k)) continue;
            const need = Math.round((baseRecipe.inputs[k] ?? 0) * batchUnits);
            if (need > 0) {
              invSub(k, need);
              paidInputs[k] = need;
            }
          }
          const outQty = Math.round(baseRecipe.baseOutputQty * batchUnits);
          if (remDt + 1e-7 >= neededRealSec) {
            remDt = Math.max(0, remDt - neededRealSec);
            crateAdd(tileIdx, mb, baseRecipe.outputItem, outQty);
            earnedAdd(baseRecipe.outputItem, outQty);
            applyHungerEffortSeconds(workshopCraftEffortSeconds(mb.type, batchDur));
          } else {
            queue.push({
              id: `slot_${mb.id}_${nextCraftSlotSerial}`,
              recipeId: standing,
              batchCount: batchUnits,
              outputItem: baseRecipe.outputItem,
              outputQty: outQty,
              paidInputs,
              elapsedSeconds: remDt * hungerMult,
              totalSeconds: batchDur,
            });
            nextCraftSlotSerial += 1;
            remDt = 0;
            break;
          }
        }

        mb.craftQueue = queue;
        mb.productionProgress =
          queue.length > 0 && queue[0]!.totalSeconds > 0
            ? Math.min(1, queue[0]!.elapsedSeconds / queue[0]!.totalSeconds)
            : 0;
      }
    }

    // Expand frontier island map if Town Hall upgrade finished in this slice
    if (thExpandedTo !== null) {
      const expanded = expandTownMapForLevel(buildSnapshotView(), thExpandedTo);
      workTiles = expanded.tiles.slice();
      clonedBuildingFlags = new Uint8Array(workTiles.length);
      curTrees = expanded.wildTrees as WildTree[];
      curObstacles = expanded.groundObstacles as GroundObstacle[];
      curPonds = expanded.ponds as NaturalPond[];
      clearAllLegCaches();
      rebuildBuildingTileIndex();
      treeLoopDirty = true;
      obsLoopDirty = true;
      pondLoopDirty = true;
    }

    if (anyBuildingCompletedInSlice || thExpandedTo !== null) {
      const cv = calcCapsView();
      cachedMaterialCaps = calculateCoreMaterialCaps(cv);
      cachedRpgSlotCap = calculateRpgInventorySlotCap(cv);
      cachedThLevel = getTownHallLevel(cv);
      cachedHungerInterval = Math.max(1, effectiveHungerEffortIntervalSeconds({ tiles: workTiles }));
      depotFlags = computeDepotFlags();
      regrowthAtCap = false;
    }

    // 4. Step Authoritative Smart Haulers (zero hunger cost & never paused by hunger)
    if (simulateHaulers && storageTileIndices.length > 0) {
      const activeStorageIds: { id: string; tileIdx: number }[] = [];
      for (let si = 0; si < storageTileIndices.length; si += 1) {
        const sIdx = storageTileIndices[si]!;
        const b = workTiles[sIdx]!.building;
        if (
          b &&
          isBuildingOperational(b) &&
          b.assignedWorkers > 0 &&
          b.workerArrived !== false &&
          !options.pausedHaulerStorageIds?.has(b.id)
        ) {
          activeStorageIds.push({ id: b.id, tileIdx: sIdx });
        }
      }

      const depositCargo = (
        cargo: ItemBag,
        seedCargo: SeedPouch | undefined,
        targetBuildingId: string,
        storageBuilding: PlacedBuilding,
        recordEvent: boolean,
      ): void => {
        let depositedBag: MutableItemBag | null = null;
        let depositedSeeds: MutableSeedPouch | null = null;
        let depositedUnits = 0;
        let undeposited: MutableItemBag | null = null;
        let undepositedSeeds: MutableSeedPouch | null = null;

        if (seedCargo) {
          for (const sk in seedCargo) {
            if (!Object.hasOwn(seedCargo, sk) || !isValidSeedItemId(sk)) continue;
            const raw = seedCargo[sk];
            if (!raw || raw <= 0) continue;
            const want = Math.floor(raw);
            const added = pouchAdd(sk, want);
            if (added > 0 && recordEvent) {
              if (!depositedSeeds) depositedSeeds = {};
              depositedSeeds[sk] = (depositedSeeds[sk] ?? 0) + added;
              depositedUnits += added;
            }
            const leftover = want - added;
            if (leftover > 0) {
              if (!undepositedSeeds) undepositedSeeds = {};
              undepositedSeeds[sk] = (undepositedSeeds[sk] ?? 0) + leftover;
            }
          }
        }

        for (const k in cargo) {
          if (!Object.hasOwn(cargo, k) || !isValidStorableItemId(k)) continue;
          const raw = cargo[k];
          if (!raw || raw <= 0) continue;
          const want = Math.floor(raw);
          let added = 0;
          if (isCoreMaterialId(k)) {
            const curQ = workInv[k] ?? 0;
            const room = Math.max(0, Math.floor(cachedMaterialCaps[k] ?? 0) - curQ);
            added = Math.min(want, room);
            if (added > 0) invAdd(k, added);
          } else if (!isRpgInventoryFoodItem(k)) {
            const stackSize = rpgInventoryStackSizeFor({ kind: 'item', itemId: k });
            const room = maxAddableWithUsedSlots(usedRpgSlots, workInv[k] ?? 0, stackSize, cachedRpgSlotCap);
            added = Math.min(want, room);
            if (added > 0) invAdd(k, added);
          }
          if (added > 0 && recordEvent) {
            if (!depositedBag) depositedBag = {};
            depositedBag[k] = (depositedBag[k] ?? 0) + added;
            depositedUnits += added;
          }
          const leftover = want - added;
          if (leftover > 0) {
            if (!undeposited) undeposited = {};
            undeposited[k] = (undeposited[k] ?? 0) + leftover;
          }
        }

        if (undeposited || undepositedSeeds) {
          const srcIdx = tileIndexByBuildingId.get(targetBuildingId);
          if (srcIdx !== undefined && workTiles[srcIdx]?.building) {
            const srcMb = getMutBuilding(srcIdx);
            if (undeposited) {
              for (const k in undeposited) {
                if (Object.hasOwn(undeposited, k) && isValidStorableItemId(k)) {
                  const q = undeposited[k];
                  if (q && q > 0) crateAdd(srcIdx, srcMb, k, q);
                }
              }
            }
            if (undepositedSeeds) {
              for (const sk in undepositedSeeds) {
                if (Object.hasOwn(undepositedSeeds, sk) && isValidSeedItemId(sk)) {
                  const q = undepositedSeeds[sk];
                  if (q && q > 0) crateSeedAdd(srcMb, sk, q);
                }
              }
            }
          } else {
            if (undeposited) {
              for (const k in undeposited) {
                if (Object.hasOwn(undeposited, k) && isValidStorableItemId(k)) {
                  const q = undeposited[k];
                  if (q && q > 0) {
                    invAdd(k, q);
                    if (recordEvent) {
                      if (!depositedBag) depositedBag = {};
                      depositedBag[k] = (depositedBag[k] ?? 0) + q;
                      depositedUnits += q;
                    }
                  }
                }
              }
            }
            if (undepositedSeeds) {
              for (const sk in undepositedSeeds) {
                if (Object.hasOwn(undepositedSeeds, sk) && isValidSeedItemId(sk)) {
                  const q = undepositedSeeds[sk];
                  if (q && q > 0) {
                    pouchAdd(sk, q);
                    if (recordEvent) {
                      if (!depositedSeeds) depositedSeeds = {};
                      depositedSeeds[sk] = (depositedSeeds[sk] ?? 0) + q;
                      depositedUnits += q;
                    }
                  }
                }
              }
            }
          }
        }

        if (recordEvent && depositedUnits > 0) {
          haulerDropoffs.push({
            storageId: storageBuilding.id,
            row: storageBuilding.row,
            col: storageBuilding.col,
            items: depositedBag ?? {},
            ...(depositedSeeds ? { seeds: depositedSeeds } : {}),
            totalUnits: depositedUnits,
          });
        }
      };

      if (fastOffline) {
        // Pre-bucket non-empty collectible indices per depot ONCE per slice (avoids 288 full scans!)
        const depotBuckets: Record<StorageDepotFamily, number[]> = {
          WOOD: [],
          STONE: [],
          GRANARY_BARN: [],
        };
        for (let i = 0; i < collectibleTileIndices.length; i += 1) {
          const tIdx = collectibleTileIndices[i]!;
          const b = workTiles[tIdx]!.building;
          if (!b || ((buildingUnits[tIdx] ?? 0) <= 0 && !b.storedSeeds)) continue;
          const d = depotFamilyForBuildingOutput(b.type);
          if (d) depotBuckets[d].push(tIdx);
        }

        const fastSnapshotForLoad: TownState = {
          ...state,
          tiles: workTiles,
          inventory: workInv,
          seedPouch: workSeedPouch,
        };

        for (let ai = 0; ai < activeStorageIds.length; ai += 1) {
          const { tileIdx: sTileIdx } = activeStorageIds[ai]!;
          const sb = workTiles[sTileIdx]!.building!;
          const depot = storageDepotForBuildingType(sb.type);
          if (!depot) continue;

          if (sb.haulerTrip != null) {
            if (sb.haulerTrip.phase === 'TO_DROPOFF') {
              depositCargo(
                sb.haulerTrip.cargo,
                sb.haulerTrip.seedCargo,
                sb.haulerTrip.targetBuildingId,
                sb,
                false,
              );
            }
            getMutBuilding(sTileIdx).haulerTrip = null;
          }

          const bucket = depotBuckets[depot];
          if (bucket.length === 0) continue;

          if (
            sb.type === 'WOOD_STORAGE' &&
            (workInv.WOOD ?? 0) >= cachedMaterialCaps.WOOD &&
            (workInv.MILLED_LUMBER ?? 0) >= cachedMaterialCaps.MILLED_LUMBER
          ) {
            continue;
          }
          if (
            sb.type === 'STONE_STORAGE' &&
            (workInv.STONE ?? 0) >= cachedMaterialCaps.STONE &&
            (workInv.CUT_STONE ?? 0) >= cachedMaterialCaps.CUT_STONE
          ) {
            continue;
          }

          const carryCap = haulerCarryUnitsForBuilding(sb.type, sb.level);
          let remainingBudget = Math.max(carryCap, Math.ceil((dt / 18) * carryCap));
          for (let iter = 0; iter < bucket.length && remainingBudget > 0; iter += 1) {
            const tIdx = bucket[iter]!;
            const tb = workTiles[tIdx]!.building;
            if (!tb || ((buildingUnits[tIdx] ?? 0) <= 0 && !tb.storedSeeds)) continue;
            const loaded = greedyLoadHaulerCargo(
              fastSnapshotForLoad,
              tb.storedItems,
              tb.storedSeeds,
              depot,
              remainingBudget,
              cachedMaterialCaps,
              cachedRpgSlotCap,
              cachedThLevel,
            );
            if (loaded.totalUnits <= 0) continue;
            const tMb = getMutBuilding(tIdx);
            tMb.storedItems = { ...loaded.remainingStored };
            if (loaded.remainingSeeds) tMb.storedSeeds = { ...loaded.remainingSeeds };
            else delete (tMb as { storedSeeds?: SeedPouch }).storedSeeds;
            let seedUnits = 0;
            for (const sk in loaded.seedCargo) {
              if (Object.hasOwn(loaded.seedCargo, sk)) {
                seedUnits += (loaded.seedCargo as Record<string, number>)[sk] ?? 0;
              }
            }
            buildingUnits[tIdx] = Math.max(0, (buildingUnits[tIdx] ?? 0) - (loaded.totalUnits - seedUnits));
            depositCargo(loaded.cargo, loaded.seedCargo, tb.id, sb, false);
            remainingBudget -= loaded.totalUnits;
          }
        }

        // Clamp continuously hauled raw producer crates back to maxLocalUnits if town storage filled mid-slice
        if (hasActiveWoodHaulerWithRoom || hasActiveStoneHaulerWithRoom) {
          for (let ri = 0; ri < rawProducerTileIndices.length; ri += 1) {
            const i = rawProducerTileIndices[ri]!;
            const rb = workTiles[i]!.building;
            if (!rb) continue;
            const maxUnits = buildingMaxLocalUnits(rb);
            const curUnits = buildingUnits[i] ?? 0;
            if (curUnits >= maxUnits) {
              const item = BUILDING_DEFINITIONS[rb.type].blueprint.producesItem!;
              const excess = Math.max(0, curUnits - maxUnits);
              if (excess > 0 || rb.cycleSecondsElapsed !== 0 || rb.productionProgress !== 0) {
                const mb = getMutBuilding(i);
                if (excess > 0) {
                  mb.storedItems = { [item]: maxUnits };
                  buildingUnits[i] = maxUnits;
                  const prevE = workEarned[item] ?? 0;
                  if (prevE - excess > 0) workEarned[item] = prevE - excess;
                  else delete workEarned[item];
                }
                mb.cycleSecondsElapsed = 0;
                mb.productionProgress = 0;
              }
            }
          }
        }
      } else {
        const reservedTargets = new Set<string>();
        for (let si = 0; si < storageTileIndices.length; si += 1) {
          const b = workTiles[storageTileIndices[si]!]!.building;
          if (b && isBuildingOperational(b) && b.assignedWorkers > 0 && b.haulerTrip?.targetBuildingId) {
            reservedTargets.add(b.haulerTrip.targetBuildingId);
          }
        }
        for (let ai = 0; ai < activeStorageIds.length; ai += 1) {
          const { id: sid, tileIdx: sTileIdx } = activeStorageIds[ai]!;
          const sb = workTiles[sTileIdx]!.building!;
          const depot = storageDepotForBuildingType(sb.type);
          if (!depot) continue;
          const carryCap = haulerCarryUnitsForBuilding(sb.type, sb.level);
          let trip: HaulerTripState | null = sb.haulerTrip ?? null;
          let remDt = preReadyHaulerDepots.has(sid) ? dt : 0;

          for (let iter = 0; iter < 16; iter += 1) {
            if (!trip) {
              const target = findBestTargetFast(depot, reservedTargets);
              if (!target) break;
              const outDur = getLegDurationHauler(sb, target.building, false);
              reservedTargets.add(target.building.id);
              trip = {
                phase: 'TO_PRODUCER',
                targetBuildingId: target.building.id,
                cargo: {},
                carryUnits: 0,
                legElapsedSeconds: 0,
                legTotalSeconds: outDur,
              };
              if (remDt <= 1e-7) break;
            }
            if (remDt <= 1e-7) break;
            const needed = Math.max(0, trip.legTotalSeconds - trip.legElapsedSeconds);
            if (remDt + 1e-7 < needed) {
              trip = { ...trip, legElapsedSeconds: trip.legElapsedSeconds + remDt };
              remDt = 0;
              break;
            }
            remDt = Math.max(0, remDt - needed);
            if (trip.phase === 'TO_PRODUCER') {
              const tIdx = tileIndexByBuildingId.get(trip.targetBuildingId);
              const tb = tIdx !== undefined ? workTiles[tIdx]?.building : undefined;
              if (!tb || tIdx === undefined) {
                reservedTargets.delete(trip.targetBuildingId);
                trip = null;
                continue;
              }
              const loaded = greedyLoadHaulerCargo(
                { ...state, inventory: workInv, seedPouch: workSeedPouch },
                tb.storedItems,
                tb.storedSeeds,
                depot,
                carryCap,
                cachedMaterialCaps,
                cachedRpgSlotCap,
                cachedThLevel,
              );
              if (loaded.totalUnits <= 0) {
                reservedTargets.delete(trip.targetBuildingId);
                trip = null;
                break;
              }
              const tMb = getMutBuilding(tIdx);
              tMb.storedItems = { ...loaded.remainingStored };
              if (loaded.remainingSeeds) tMb.storedSeeds = { ...loaded.remainingSeeds };
              else delete (tMb as { storedSeeds?: SeedPouch }).storedSeeds;
              buildingUnits[tIdx] = Math.max(
                0,
                (buildingUnits[tIdx] ?? 0) - loaded.totalUnits + Object.values(loaded.seedCargo).reduce((a, b) => a + (b ?? 0), 0),
              );
              const returnDur = getLegDurationHauler(sb, tb, true);
              const hasSeedCargo = Object.keys(loaded.seedCargo).length > 0;
              trip = {
                phase: 'TO_DROPOFF',
                targetBuildingId: tb.id,
                cargo: loaded.cargo,
                ...(hasSeedCargo ? { seedCargo: loaded.seedCargo } : {}),
                carryUnits: loaded.totalUnits,
                legElapsedSeconds: 0,
                legTotalSeconds: returnDur,
              };
            } else {
              depositCargo(trip.cargo, trip.seedCargo, trip.targetBuildingId, sb, true);
              reservedTargets.delete(trip.targetBuildingId);
              trip = null;
            }
          }
          if (workTiles[sTileIdx]!.building!.haulerTrip !== trip) {
            getMutBuilding(sTileIdx).haulerTrip = trip;
          }
        }
      }
    }

    // 5. Step Wilderness Trees, Ground Obstacles & Ponds (in `fastOffline`, run once after loop!)
    if (!fastOffline) {
    const prevTreeLen = curTrees.length;
    const prevObsLen = curObstacles.length;
    const prevPondLen = curPonds.length;
    if (treeLoopDirty || hasActiveTreeWork) {
      let nextTrees: WildTree[] | null = null;
      let anyTreeWork = false;
      for (let i = 0; i < curTrees.length; i += 1) {
        const tree = curTrees[i]!;
        if (tree.clearingJob) {
          anyTreeWork = true;
          const arrived = tree.clearingJob.workerArrived || autoArrive;
          if (!arrived) {
            if (nextTrees !== null) nextTrees.push(tree);
            continue;
          }
          const rem = tree.clearingJob.remainingSeconds - dt * hungerMult;
          if (nextTrees === null) nextTrees = curTrees.slice(0, i);
          if (rem > 1e-7) {
            nextTrees.push({
              ...tree,
              clearingJob: { ...tree.clearingJob, workerArrived: true, remainingSeconds: rem },
            });
          } else {
            const spec = TREE_STAGE_SPECS[tree.stage];
            const added = Math.min(
              spec.woodYield,
              Math.max(0, cachedMaterialCaps.WOOD - (workInv.WOOD ?? 0)),
            );
            if (added > 0) {
              invAdd('WOOD', added);
              earnedAdd('WOOD', added);
            }
            applyRationPointCost(spec.pantryRationCost);
          }
          continue;
        }
        const spec = TREE_STAGE_SPECS[tree.stage];
        if (spec.nextStage && spec.growthToNextSeconds) {
          anyTreeWork = true;
          if (nextTrees === null) nextTrees = curTrees.slice(0, i);
          let stage = tree.stage;
          let g = tree.growthSecondsElapsed + dt;
          let curSpec = spec;
          while (curSpec.nextStage && curSpec.growthToNextSeconds && g >= curSpec.growthToNextSeconds) {
            g -= curSpec.growthToNextSeconds;
            stage = curSpec.nextStage;
            curSpec = TREE_STAGE_SPECS[stage];
          }
          nextTrees.push({
            ...tree,
            stage,
            growthSecondsElapsed: curSpec.nextStage ? g : 0,
          });
        } else if (nextTrees !== null) {
          nextTrees.push(tree);
        }
      }
      if (nextTrees !== null) curTrees = nextTrees;
      hasActiveTreeWork = anyTreeWork;
      treeLoopDirty = false;
    }

    if (obsLoopDirty || hasActiveObsWork) {
      let nextObs: GroundObstacle[] | null = null;
      let anyObsWork = false;
      for (let i = 0; i < curObstacles.length; i += 1) {
        const obs = curObstacles[i]!;
        if (!obs.clearingJob) {
          if (nextObs !== null) nextObs.push(obs);
          continue;
        }
        anyObsWork = true;
        const arrived = obs.clearingJob.workerArrived || autoArrive;
        if (!arrived) {
          if (nextObs !== null) nextObs.push(obs);
          continue;
        }
        if (nextObs === null) nextObs = curObstacles.slice(0, i);
        const rem = obs.clearingJob.remainingSeconds - dt * hungerMult;
        if (rem > 1e-7) {
          nextObs.push({
            ...obs,
            clearingJob: { ...obs.clearingJob, workerArrived: true, remainingSeconds: rem },
          });
        } else {
          const spec = GROUND_OBSTACLE_SPECS[obs.kind];
          const added = Math.min(
            spec.yieldAmount,
            Math.max(0, cachedMaterialCaps[spec.yieldItem] - (workInv[spec.yieldItem] ?? 0)),
          );
          if (added > 0) {
            invAdd(spec.yieldItem, added);
            earnedAdd(spec.yieldItem, added);
          }
          applyRationPointCost(spec.pantryRationCost);
        }
      }
      if (nextObs !== null) curObstacles = nextObs;
      hasActiveObsWork = anyObsWork;
      obsLoopDirty = false;
    }

    if (pondLoopDirty || hasActivePondWork) {
      let nextPonds: NaturalPond[] | null = null;
      let anyPondWork = false;
      for (let i = 0; i < curPonds.length; i += 1) {
        const pond = curPonds[i]!;
        if (pond.clearingJob) {
          anyPondWork = true;
          const arrived = pond.clearingJob.workerArrived || autoArrive;
          if (!arrived) {
            if (nextPonds !== null) nextPonds.push(pond);
            continue;
          }
          if (nextPonds === null) nextPonds = curPonds.slice(0, i);
          const rem = pond.clearingJob.remainingSeconds - dt * hungerMult;
          if (rem > 1e-7) {
            nextPonds.push({
              ...pond,
              clearingJob: { ...pond.clearingJob, workerArrived: true, remainingSeconds: rem },
            });
          } else {
            applyRationPointCost(pondFillRationCost(pond));
          }
          continue;
        }
        const prevFish = pond.fishAvailable ?? POND_MAX_FISH;
        const prevRegen = pond.fishRegenElapsedSeconds ?? 0;
        const prevCd = pond.fishingCooldownRemainingSeconds ?? 0;
        let fish = prevFish;
        let regen = prevRegen;
        if (fish < POND_MAX_FISH) {
          regen += dt;
          const gained = Math.floor(regen / POND_FISH_REGEN_SECONDS);
          if (gained > 0) {
            fish = Math.min(POND_MAX_FISH, fish + gained);
            regen = fish >= POND_MAX_FISH ? 0 : regen - gained * POND_FISH_REGEN_SECONDS;
          }
        } else {
          regen = 0;
        }
        const cd = prevCd > 0 ? Math.max(0, prevCd - dt) : 0;
        if (fish < POND_MAX_FISH || cd > 0) anyPondWork = true;
        if (fish === prevFish && regen === prevRegen && cd === prevCd) {
          if (nextPonds !== null) nextPonds.push(pond);
        } else {
          if (nextPonds === null) nextPonds = curPonds.slice(0, i);
          nextPonds.push({
            ...pond,
            fishAvailable: fish,
            fishRegenElapsedSeconds: regen,
            fishingCooldownRemainingSeconds: cd,
          });
        }
      }
      if (nextPonds !== null) curPonds = nextPonds;
      hasActivePondWork = anyPondWork;
      pondLoopDirty = false;
    }

    if (
      curTrees.length !== prevTreeLen ||
      curObstacles.length !== prevObsLen ||
      curPonds.length !== prevPondLen
    ) {
      clearAllLegCaches();
      regrowthAtCap = false;
    }
    }

    // 6. Passive wilderness regrowth & Nature Find spawns (run per-slice only in interactive mode;
    // in `fastOffline`, run once after the loop to avoid scanning 140×140 grids on every slice!)
    if (!fastOffline) {
      regrowthRem += dt;
      if (regrowthAtCap && regrowthRem >= TREE_REGROWTH_INTERVAL_SECONDS) {
        const skipped = Math.floor(regrowthRem / TREE_REGROWTH_INTERVAL_SECONDS);
        regrowthRem -= skipped * TREE_REGROWTH_INTERVAL_SECONDS;
        regrowthRolls += skipped;
      }
      while (regrowthRem >= TREE_REGROWTH_INTERVAL_SECONDS) {
        regrowthRem -= TREE_REGROWTH_INTERVAL_SECONDS;
        if (regrowthAtCap) {
          regrowthRolls += 1;
          continue;
        }
        const regrown = rollOutskirtsNaturalRegrowth({
          ...buildSnapshotView(),
          regrowthRollCount: regrowthRolls,
        });
        regrowthRolls += 1;
        if (!regrown) {
          regrowthAtCap = true;
        } else if (regrown.kind === 'tree') {
          curTrees = [...curTrees, regrown.tree];
          treeLoopDirty = true;
          invalidateLegCachesAtFootprint(regrown.tree.microRow, regrown.tree.microCol, 3);
        } else if (regrown.kind === 'obstacle') {
          curObstacles = [...curObstacles, regrown.obstacle];
          obsLoopDirty = true;
          invalidateLegCachesAtFootprint(
            regrown.obstacle.microRow,
            regrown.obstacle.microCol,
            GROUND_OBSTACLE_SPECS[regrown.obstacle.kind].footprintSize,
          );
        }
      }

      nfRem += dt;
      if (curNatureFinds.length >= MAX_ACTIVE_NATURE_FINDS && nfRem >= NATURE_FIND_SPAWN_INTERVAL_SECONDS) {
        const skippedNf = Math.floor(nfRem / NATURE_FIND_SPAWN_INTERVAL_SECONDS);
        nfRem -= skippedNf * NATURE_FIND_SPAWN_INTERVAL_SECONDS;
        nfRolls += skippedNf;
      }
      while (nfRem >= NATURE_FIND_SPAWN_INTERVAL_SECONDS) {
        nfRem -= NATURE_FIND_SPAWN_INTERVAL_SECONDS;
        if (curNatureFinds.length < MAX_ACTIVE_NATURE_FINDS) {
          const spawned = rollNatureFindSpawn({
            ...buildSnapshotView(),
            natureFindRollCount: nfRolls,
          });
          if (spawned) {
            curNatureFinds = [...curNatureFinds, spawned];
          }
        }
        nfRolls += 1;
      }
    }
  }

  // In `fastOffline`, step trees, obstacles, ponds, regrowth & nature-finds ONCE for totalElapsedSec!
  if (fastOffline) {
    const finalHungerMult = describeTownAppetite(pantryRations).speedMultiplier;
    const applyFinalRationCost = (points: number): void => {
      if (points <= 0 || pantryRations <= 0) return;
      foodRem += points * CONTINUOUS_JOB_HUNGER_INTERVAL_SECONDS;
      const whole = Math.floor((foodRem + 1e-9) / cachedHungerInterval);
      if (whole > 0) {
        const ded = Math.min(pantryRations, whole);
        pantryRations -= ded;
        totalRationsConsumed += ded;
        foodRem = pantryRations <= 0 ? 0 : Math.max(0, foodRem - whole * cachedHungerInterval);
      }
    };

    let nextTrees: WildTree[] | null = null;
    for (let i = 0; i < curTrees.length; i += 1) {
      const tree = curTrees[i]!;
      if (tree.clearingJob) {
        const rem = tree.clearingJob.remainingSeconds - totalElapsedSec * finalHungerMult;
        if (nextTrees === null) nextTrees = curTrees.slice(0, i);
        if (rem > 1e-7) {
          nextTrees.push({ ...tree, clearingJob: { ...tree.clearingJob, workerArrived: true, remainingSeconds: rem } });
        } else {
          const spec = TREE_STAGE_SPECS[tree.stage];
          const added = Math.min(spec.woodYield, Math.max(0, cachedMaterialCaps.WOOD - (workInv.WOOD ?? 0)));
          if (added > 0) { invAdd('WOOD', added); earnedAdd('WOOD', added); }
          applyFinalRationCost(spec.pantryRationCost);
        }
        continue;
      }
      const spec = TREE_STAGE_SPECS[tree.stage];
      if (spec.nextStage && spec.growthToNextSeconds) {
        let stage = tree.stage;
        let g = tree.growthSecondsElapsed + totalElapsedSec;
        let curSpec = spec;
        while (curSpec.nextStage && curSpec.growthToNextSeconds && g >= curSpec.growthToNextSeconds) {
          g -= curSpec.growthToNextSeconds;
          stage = curSpec.nextStage;
          curSpec = TREE_STAGE_SPECS[stage];
        }
        if (nextTrees === null) nextTrees = curTrees.slice(0, i);
        nextTrees.push({ ...tree, stage, growthSecondsElapsed: curSpec.nextStage ? g : 0 });
      } else if (nextTrees !== null) {
        nextTrees.push(tree);
      }
    }
    if (nextTrees !== null) curTrees = nextTrees;

    let nextObs: GroundObstacle[] | null = null;
    for (let i = 0; i < curObstacles.length; i += 1) {
      const obs = curObstacles[i]!;
      if (!obs.clearingJob) { if (nextObs !== null) nextObs.push(obs); continue; }
      if (nextObs === null) nextObs = curObstacles.slice(0, i);
      const rem = obs.clearingJob.remainingSeconds - totalElapsedSec * finalHungerMult;
      if (rem > 1e-7) {
        nextObs.push({ ...obs, clearingJob: { ...obs.clearingJob, workerArrived: true, remainingSeconds: rem } });
      } else {
        const spec = GROUND_OBSTACLE_SPECS[obs.kind];
        const added = Math.min(spec.yieldAmount, Math.max(0, cachedMaterialCaps[spec.yieldItem] - (workInv[spec.yieldItem] ?? 0)));
        if (added > 0) { invAdd(spec.yieldItem, added); earnedAdd(spec.yieldItem, added); }
        applyFinalRationCost(spec.pantryRationCost);
      }
    }
    if (nextObs !== null) curObstacles = nextObs;

    let nextPonds: NaturalPond[] | null = null;
    for (let i = 0; i < curPonds.length; i += 1) {
      const pond = curPonds[i]!;
      if (pond.clearingJob) {
        if (nextPonds === null) nextPonds = curPonds.slice(0, i);
        const rem = pond.clearingJob.remainingSeconds - totalElapsedSec * finalHungerMult;
        if (rem > 1e-7) {
          nextPonds.push({ ...pond, clearingJob: { ...pond.clearingJob, workerArrived: true, remainingSeconds: rem } });
        } else {
          applyFinalRationCost(pondFillRationCost(pond));
        }
        continue;
      }
      const prevFish = pond.fishAvailable ?? POND_MAX_FISH;
      const prevRegen = pond.fishRegenElapsedSeconds ?? 0;
      const prevCd = pond.fishingCooldownRemainingSeconds ?? 0;
      let fish = prevFish;
      let regen = prevRegen;
      if (fish < POND_MAX_FISH) {
        regen += totalElapsedSec;
        const gained = Math.floor(regen / POND_FISH_REGEN_SECONDS);
        if (gained > 0) {
          fish = Math.min(POND_MAX_FISH, fish + gained);
          regen = fish >= POND_MAX_FISH ? 0 : regen - gained * POND_FISH_REGEN_SECONDS;
        }
      } else regen = 0;
      const cd = prevCd > 0 ? Math.max(0, prevCd - totalElapsedSec) : 0;
      if (fish === prevFish && regen === prevRegen && cd === prevCd) {
        if (nextPonds !== null) nextPonds.push(pond);
      } else {
        if (nextPonds === null) nextPonds = curPonds.slice(0, i);
        nextPonds.push({ ...pond, fishAvailable: fish, fishRegenElapsedSeconds: regen, fishingCooldownRemainingSeconds: cd });
      }
    }
    if (nextPonds !== null) curPonds = nextPonds;

    regrowthRem += totalElapsedSec;
    if (regrowthRem >= TREE_REGROWTH_INTERVAL_SECONDS) {
      const skipped = Math.floor(regrowthRem / TREE_REGROWTH_INTERVAL_SECONDS);
      regrowthRem -= skipped * TREE_REGROWTH_INTERVAL_SECONDS;
      if (!regrowthAtCap) {
        const regrown = rollOutskirtsNaturalRegrowth(
          { ...buildSnapshotView(), regrowthRollCount: regrowthRolls },
          { fastProbe: true },
        );
        if (regrown?.kind === 'tree') curTrees = [...curTrees, regrown.tree];
        else if (regrown?.kind === 'obstacle') curObstacles = [...curObstacles, regrown.obstacle];
      }
      regrowthRolls += skipped;
    }

    nfRem += totalElapsedSec;
    if (nfRem >= NATURE_FIND_SPAWN_INTERVAL_SECONDS) {
      const nfCount = Math.floor(nfRem / NATURE_FIND_SPAWN_INTERVAL_SECONDS);
      nfRem -= nfCount * NATURE_FIND_SPAWN_INTERVAL_SECONDS;
      if (curNatureFinds.length < MAX_ACTIVE_NATURE_FINDS) {
        const spawned = rollNatureFindSpawn(
          { ...buildSnapshotView(), natureFindRollCount: nfRolls },
          undefined,
          { fastProbe: true },
        );
        if (spawned) {
          curNatureFinds = [...curNatureFinds, spawned];
        }
      }
      nfRolls += nfCount;
    }
  }

  // 7. Step Traveling Merchant & 6h Frontier Caravan Charter Board once at final timestamp
  const normWc = normalizeCycleSeconds(worldClockSeconds);
  const needsMerchantTownCtx =
    normWc < DAY_DURATION_SECONDS &&
    ((!curMerchant && merchantLastRolledDay < dayNumber) ||
      (curMerchant != null && curMerchant.visitDayNumber !== dayNumber) ||
      anyBuildingCompletedEver);
  const finalSnap = buildSnapshotView();
  const merch = stepTravelingMerchantForClock({
    currentMerchant: curMerchant,
    lastRolledDay: merchantLastRolledDay,
    worldSeed: state.worldSeed,
    dayNumber,
    worldClockSeconds,
    townHallLevel: cachedThLevel,
    ...(needsMerchantTownCtx ? { townContext: extractMerchantTownContext(finalSnap) } : {}),
  });
  curMerchant = merch.travelingMerchant;
  merchantLastRolledDay = merch.merchantLastRolledDay;

  const charterBoard = stepCharterBoardForClock(
    state.charterBoard,
    state.worldSeed,
    targetTrueTimestampMillis,
    cachedThLevel,
  );

  const cur: TownState = {
    ...finalSnap,
    travelingMerchant: curMerchant,
    merchantLastRolledDay,
    ...(charterBoard ? { charterBoard } : {}),
    totalTicks: state.totalTicks + 1,
  };

  const offlineReport: OfflineEarningsReport | undefined =
    elapsedMillis >= OFFLINE_WINDOW_THRESHOLD_MS
      ? {
          offlineMillis: elapsedMillis,
          simulatedMillis: elapsedMillis,
          earnedItems: workEarned,
          rationsConsumed: totalRationsConsumed,
          activeWorkersCount: calculateAssignedWorkers(cur),
          clockSource,
        }
      : undefined;

  return succeed(cur, 'Simulation updated.', {
    offlineReport,
    haulerDropoffs,
  });
}

// ===========================================================================
// MARK CLEARING WORKER ARRIVAL (CLIENT LIVE AI BRIDGE)
// ===========================================================================

export function markClearingWorkerArrived(
  state: TownState,
  targetId: string,
): TownState {
  return {
    ...state,
    wildTrees: state.wildTrees.map((t) =>
      t.id === targetId && t.clearingJob
        ? { ...t, clearingJob: { ...t.clearingJob, workerArrived: true } }
        : t,
    ),
    groundObstacles: state.groundObstacles.map((o) =>
      o.id === targetId && o.clearingJob
        ? { ...o, clearingJob: { ...o.clearingJob, workerArrived: true } }
        : o,
    ),
    ponds: state.ponds.map((p) =>
      p.id === targetId && p.clearingJob
        ? { ...p, clearingJob: { ...p.clearingJob, workerArrived: true } }
        : p,
    ),
  };
}

export function markJobWorkerArrived(
  state: TownState,
  kind: JobArrivalKind,
  targetId: string,
): EngineActionResult {
  if (!targetId) {
    return fail('NOT_FOUND', 'Target identifier is required.');
  }
  if (kind === 'CLEARING') {
    return succeed(markClearingWorkerArrived(state, targetId), 'Clearer arrived at job.');
  }
  if (kind === 'BUILDER') {
    const nextState: TownState = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === targetId && t.building.isUnderConstruction
          ? { ...t, building: { ...t.building, builderArrived: true } }
          : t,
      ),
    };
    return succeed(nextState, 'Builder arrived at scaffold.');
  }
  if (kind === 'WORKER') {
    const nextState: TownState = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === targetId && t.building.assignedWorkers > 0
          ? { ...t, building: { ...t.building, workerArrived: true } }
          : t,
      ),
    };
    return succeed(nextState, 'Worker arrived at post.');
  }
  return fail('NOT_FOUND', 'Unsupported job arrival kind.');
}

// ===========================================================================
// DEV FAST-TRACK HELPERS (MAYOR NEV ONLY — AUTHORITATIVELY GATED ON SERVER)
// ===========================================================================

export function applyDevGrant(
  state: TownState,
  params: {
    readonly pantryRations?: number;
    readonly items?: ItemBag;
    readonly seeds?: Partial<Record<SeedItemId, number>>;
  },
): EngineActionResult {
  let next: TownState = {
    ...state,
    pantryRations: Math.max(
      0,
      Math.min(
        MAX_TOWN_FOOD_RATIONS,
        state.pantryRations + Math.floor(params.pantryRations ?? 0),
      ),
    ),
    inventory: addItemsToBagUnclamped(state.inventory, params.items),
  };
  if (params.seeds) {
    let pouch = next.seedPouch;
    for (const [k, v] of Object.entries(params.seeds)) {
      if (v && v > 0 && isValidSeedItemId(k)) {
        pouch = addSeedToPouch(pouch, k, v);
      }
    }
    next = { ...next, seedPouch: pouch };
  }
  return succeed(next, 'Dev resources granted.');
}

export function applyDevFinishTimers(
  state: TownState,
  scope: 'BUILDS' | 'HARVESTS' | 'ALL',
): EngineActionResult {
  let thExpandedTo: number | null = null;

  const nextTiles = state.tiles.map((t) => {
    const b = t.building;
    if (!b) return t;
    let nextB = b;

    if ((scope === 'BUILDS' || scope === 'ALL') && b.isUnderConstruction) {
      const lv = b.isUpgrading ? b.level + 1 : b.level;
      if (b.type === 'TOWN_HALL' && b.isUpgrading) thExpandedTo = lv;
      const penSpecies = BUILDING_DEFINITIONS[b.type].blueprint.livestockSpecies;
      const starterPen =
        !b.isUpgrading && lv === 1 && penSpecies
          ? createStarterLivestockPen(penSpecies)
          : undefined;
      nextB = {
        ...nextB,
        level: lv,
        customName: b.type === 'TOWN_HALL' ? `Town Hall Lv.${lv}` : b.customName,
        isUnderConstruction: false,
        isUpgrading: false,
        builderArrived: undefined,
        ...(b.assignedWorkers > 0 ? { workerArrived: true } : {}),
        constructionSecondsRemaining: 0,
        constructionSecondsTotal: 0,
        ...(b.type === 'FARM_PLOT'
          ? {
              cropBeds: expandFarmBedsForLevel(b.cropBeds, lv),
              waterCurrent: b.isUpgrading
                ? Math.min(
                    farmMaxWaterForLevel(lv),
                    (b.waterCurrent ?? farmMaxWaterForLevel(b.level)) +
                      Math.max(0, farmMaxWaterForLevel(lv) - farmMaxWaterForLevel(b.level)),
                  )
                : farmMaxWaterForLevel(lv),
              waterTrip: null,
            }
          : {}),
        ...(starterPen ? { livestock: starterPen } : {}),
      };
    }

    if (scope === 'HARVESTS' || scope === 'ALL') {
      if (nextB.type === 'FARM_PLOT') {
        nextB = {
          ...nextB,
          waterCurrent: farmMaxWaterForLevel(nextB.level),
          waterTrip: null,
          ...(nextB.cropBeds
            ? {
                cropBeds: nextB.cropBeds.map((bed) =>
                  bed.seedId ? { ...bed, elapsedSeconds: bed.totalSeconds } : bed,
                ),
              }
            : {}),
        };
      } else if (nextB.cropBeds) {
        nextB = {
          ...nextB,
          cropBeds: nextB.cropBeds.map((bed) =>
            bed.seedId ? { ...bed, elapsedSeconds: bed.totalSeconds } : bed,
          ),
        };
      }
    }

    if (scope === 'ALL') {
      if (nextB.craftQueue && nextB.craftQueue.length > 0) {
        let stored = nextB.storedItems;
        for (const slot of nextB.craftQueue) {
          stored = addItemToBagUnclamped(stored, slot.outputItem, slot.outputQty);
        }
        nextB = { ...nextB, storedItems: stored, craftQueue: [], productionProgress: 0 };
      }
      if (nextB.livestock) {
        nextB = {
          ...nextB,
          livestock: {
            species: nextB.livestock.species,
            cycleSecondsElapsed: 0,
            yieldCycleCounter: nextB.livestock.yieldCycleCounter,
          },
        };
      }
    }

    return { ...t, building: nextB };
  });

  let nextState: TownState = { ...state, tiles: nextTiles };
  if (thExpandedTo !== null) {
    nextState = { ...nextState, ...expandTownMapForLevel(nextState, thExpandedTo) };
    const merch = stepTravelingMerchantForClock({
      currentMerchant: nextState.travelingMerchant,
      lastRolledDay: nextState.merchantLastRolledDay,
      worldSeed: nextState.worldSeed,
      dayNumber: nextState.dayNumber,
      worldClockSeconds: nextState.worldClockSeconds,
      townHallLevel: getTownHallLevel(nextState),
      townContext: extractMerchantTownContext(nextState),
    });
    nextState = {
      ...nextState,
      travelingMerchant: merch.travelingMerchant,
      merchantLastRolledDay: merch.merchantLastRolledDay,
    };
  }

  if (scope === 'ALL') {
    const materialCaps = calculateCoreMaterialCaps(nextState);
    let inv = nextState.inventory;
    const remainingTrees: WildTree[] = [];
    for (const tree of nextState.wildTrees) {
      if (tree.clearingJob) {
        const res = addCoreMaterialClamped(
          inv,
          materialCaps,
          'WOOD',
          TREE_STAGE_SPECS[tree.stage].woodYield,
        );
        inv = res.inventory;
      } else {
        remainingTrees.push(tree);
      }
    }
    const remainingObstacles: GroundObstacle[] = [];
    for (const obs of nextState.groundObstacles) {
      if (obs.clearingJob) {
        const spec = GROUND_OBSTACLE_SPECS[obs.kind];
        const res = addCoreMaterialClamped(
          inv,
          materialCaps,
          spec.yieldItem,
          spec.yieldAmount,
        );
        inv = res.inventory;
      } else {
        remainingObstacles.push(obs);
      }
    }
    const remainingPonds = nextState.ponds.filter((p) => !p.clearingJob);
    nextState = {
      ...nextState,
      inventory: inv,
      wildTrees: remainingTrees,
      groundObstacles: remainingObstacles,
      ponds: remainingPonds,
    };
  }

  const label =
    scope === 'ALL' ? 'all timers' : scope === 'HARVESTS' ? 'harvests and water' : 'constructions';
  return succeed(nextState, `Finished ${label}.`);
}
