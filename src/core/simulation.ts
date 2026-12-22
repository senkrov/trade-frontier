/**
 * Trade Frontier v1.0 — Pure Deterministic Homestead Simulation Engine.
 * Zero Three.js / DOM / Node dependencies (shared verbatim by Client & Cloudflare Worker).
 */

import {
  extractMerchantTownContext,
  rollNatureFindSpawn,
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
  LIVESTOCK_BREEDING_GUARD_MIN_ADULTS,
  LIVESTOCK_SPECS,
  countBreedingAdults,
  createInitialLivestockPen,
  createLivestockAnimal,
  createStarterLivestockPen,
  penMaxAnimalsForLevel,
  penMaxTroughFeedForLevel,
  type LivestockAnimal,
  type LivestockPenState,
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
  ObstacleClearingJob,
  OfflineEarningsReport,
  PathType,
  PlacedBuilding,
  PlacementCellStatus,
  PlacementPreviewState,
  ProductionRatesPerHour,
  TownCost,
  TownState,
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

function computeActiveContinuousWorkRate(
  state: TownState,
  buildingTileIndices?: readonly number[],
): number {
  if (state.pantryRations <= 0) return 0;
  const hungerMult = hungerProductionMultiplier(state);
  let rate = 0;
  const count = buildingTileIndices ? buildingTileIndices.length : state.tiles.length;
  for (let i = 0; i < count; i += 1) {
    const tileIdx = buildingTileIndices ? buildingTileIndices[i]! : i;
    const b = state.tiles[tileIdx]!.building;
    if (
      !b ||
      !isBuildingOperational(b) ||
      b.assignedWorkers <= 0 ||
      b.workerArrived === false ||
      isBuildingStorageFull(b)
    ) {
      continue;
    }
    if (isRawProducerType(b.type)) {
      rate += buildingProductionSpeedMultiplier(b) * hungerMult;
      continue;
    }
    if (
      isWorkshopBuildingType(b.type) &&
      b.type !== 'BAKERY' &&
      b.type !== 'SMOKEHOUSE' &&
      (b.craftQueue?.length ?? 0) > 0
    ) {
      rate += 0.5 * buildingProductionSpeedMultiplier(b) * hungerMult;
    }
  }
  return rate;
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
      const pen = b.livestock;
      if (!pen || pen.troughFeed < spec.feedPerCycle) continue;
      const ongoingUnits =
        spec.ongoingYieldItem && spec.ongoingYieldQty > 0 ? spec.ongoingYieldQty : 0;
      const crateBlocksOngoing =
        ongoingUnits > 0
          ? computeBagUnitCount(b.storedItems) + ongoingUnits >
            buildingMaxLocalUnits(b)
          : isBuildingStorageFull(b);
      if (crateBlocksOngoing) continue;
      const activeAdults = pen.animals.filter((a) => a.stage === 'ADULT').length;
      if (activeAdults > 0) {
        rawDrainPerHour +=
          activeAdults *
          (LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS / intervalSec) *
          (3600 / (spec.cycleSeconds / hungerMult));
        activeUpkeepWorkers += b.assignedWorkers;
      }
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
    ...(isWorkshopBuildingType(type) ? { craftQueue: [] } : {}),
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
// LIVESTOCK HUSBANDRY: BUY, SELL, REFILL TROUGH, BREED & MANUAL HARVEST
// ===========================================================================

function getPenAndSpec(
  state: TownState,
  row: number,
  col: number,
):
  | { readonly ok: true; readonly building: PlacedBuilding; readonly pen: LivestockPenState }
  | { readonly ok: false; readonly err: EngineActionFailure } {
  const tile = getTileAt(state, row, col);
  const b = tile?.building;
  if (!b) return { ok: false, err: fail('NOT_FOUND', 'Building not found.') };
  if (!isLivestockBuildingType(b.type)) {
    return { ok: false, err: fail('NOT_A_LIVESTOCK_PEN', 'Not a livestock pen.') };
  }
  if (!isBuildingOperational(b)) {
    return {
      ok: false,
      err: fail('UNDER_CONSTRUCTION', 'Wait until construction finishes.'),
    };
  }
  const species = BUILDING_DEFINITIONS[b.type].blueprint.livestockSpecies!;
  const pen = b.livestock ?? createInitialLivestockPen(species);
  return { ok: true, building: b, pen };
}

export function buyLivestockAnimal(
  state: TownState,
  row: number,
  col: number,
): EngineActionResult {
  const check = getPenAndSpec(state, row, col);
  if (!check.ok) return check.err;
  const { building: b, pen } = check;
  const spec = LIVESTOCK_SPECS[pen.species];

  if (getTownHallLevel(state) < spec.unlockTownHallLevel) {
    return fail(
      'TOWN_HALL_LEVEL_REQUIRED',
      `${spec.displayName} unlocks at Town Hall Lv.${spec.unlockTownHallLevel}.`,
    );
  }
  const maxAnimals = penMaxAnimalsForLevel(b.level);
  if (pen.animals.length >= maxAnimals) {
    return fail('PEN_FULL', `This pen is full (${maxAnimals}/${maxAnimals}). Upgrade the pen for more slots.`);
  }
  if (!canAffordItemBag(state.inventory, spec.acquireCost)) {
    return fail(
      'INSUFFICIENT_RESOURCES',
      `Insufficient feed or materials to acquire a ${spec.displayName}.`,
    );
  }

  const serial = pen.nextAnimalSerial;
  const animal = createLivestockAnimal(pen.species, serial, 'ADULT');
  const nextPen: LivestockPenState = {
    ...pen,
    animals: [...pen.animals, animal],
    nextAnimalSerial: serial + 1,
  };

  return succeed(
    {
      ...state,
      inventory: subtractItemBag(state.inventory, spec.acquireCost),
      tiles: state.tiles.map((t) =>
        t.row === row && t.col === col && t.building
          ? { ...t, building: { ...t.building, livestock: nextPen } }
          : t,
      ),
    },
    `Added 1 ${spec.displayName} to your pen!`,
  );
}

export function sellLivestockAnimal(
  state: TownState,
  row: number,
  col: number,
  animalId: string,
): EngineActionResult {
  const check = getPenAndSpec(state, row, col);
  if (!check.ok) return check.err;
  const { pen } = check;
  const spec = LIVESTOCK_SPECS[pen.species];
  const animal = pen.animals.find((a) => a.id === animalId);
  if (!animal) return fail('NOT_FOUND', 'Animal not found in this pen.');
  if (animal.stage === 'BABY') {
    return fail('ANIMAL_NOT_READY', `Wait for this ${spec.babyName} to grow into an adult before rehoming.`);
  }

  const nextPen: LivestockPenState = {
    ...pen,
    animals: pen.animals.filter((a) => a.id !== animalId),
  };
  let nextInventory = state.inventory;
  for (const [k, v] of Object.entries(spec.rehomeReturn)) {
    if (!isValidStorableItemId(k) || !v || v <= 0) continue;
    nextInventory = addItemToBagUnclamped(nextInventory, k, v);
  }

  return succeed(
    {
      ...state,
      inventory: nextInventory,
      tiles: state.tiles.map((t) =>
        t.row === row && t.col === col && t.building
          ? { ...t, building: { ...t.building, livestock: nextPen } }
          : t,
      ),
    },
    `Rehomed 1 ${spec.displayName} (supplies returned).`,
  );
}

export function refillLivestockTrough(
  state: TownState,
  row: number,
  col: number,
  quantity: number,
): EngineActionResult {
  const qty = Math.floor(quantity);
  if (qty <= 0) return fail('INVALID_QUANTITY', 'Choose at least 1 Animal Feed.');
  const check = getPenAndSpec(state, row, col);
  if (!check.ok) return check.err;
  const { building: b, pen } = check;

  const maxTrough = penMaxTroughFeedForLevel(b.level);
  const room = Math.max(0, maxTrough - pen.troughFeed);
  if (room <= 0) {
    return fail('TROUGH_FULL', 'Feed trough is already full.');
  }

  const ownedFeed = getItemCount(state.inventory, 'ANIMAL_FEED');
  if (ownedFeed <= 0) {
    return fail(
      'INSUFFICIENT_RESOURCES',
      'No Animal Feed in Granary & Barn — mill some at your Windmill.',
    );
  }

  const toTransfer = Math.min(qty, room, ownedFeed);
  const nextPen: LivestockPenState = {
    ...pen,
    troughFeed: pen.troughFeed + toTransfer,
  };

  return succeed(
    {
      ...state,
      inventory: subtractItemBag(state.inventory, { ANIMAL_FEED: toTransfer }),
      tiles: state.tiles.map((t) =>
        t.row === row && t.col === col && t.building
          ? { ...t, building: { ...t.building, livestock: nextPen } }
          : t,
      ),
    },
    `Refilled trough with +${toTransfer} Animal Feed (${nextPen.troughFeed}/${maxTrough}).`,
  );
}

export function breedLivestockAnimal(
  state: TownState,
  row: number,
  col: number,
): EngineActionResult {
  const check = getPenAndSpec(state, row, col);
  if (!check.ok) return check.err;
  const { building: b, pen } = check;
  const spec = LIVESTOCK_SPECS[pen.species];

  if (b.assignedWorkers <= 0) {
    return fail('NO_WORKER_ASSIGNED', 'Assign a villager to this pen to breed animals.');
  }
  if (countBreedingAdults(pen) < LIVESTOCK_BREEDING_GUARD_MIN_ADULTS) {
    return fail(
      'BREED_REQUIREMENTS_NOT_MET',
      `Need at least ${LIVESTOCK_BREEDING_GUARD_MIN_ADULTS} adult ${spec.displayName}s to breed.`,
    );
  }
  const maxAnimals = penMaxAnimalsForLevel(b.level);
  if (pen.animals.length >= maxAnimals) {
    return fail('PEN_FULL', `Pen is full (${maxAnimals}/${maxAnimals}).`);
  }
  if (pen.breedCooldownRemainingSeconds > 0) {
    return fail(
      'BREED_ON_COOLDOWN',
      `Breeding resting (${formatDurationCompact(pen.breedCooldownRemainingSeconds)} left).`,
    );
  }

  // Consume Breed Feed from trough first, falling back to Inventory Animal Feed
  const needFeed = spec.breedFeedCost;
  const fromTrough = Math.min(pen.troughFeed, needFeed);
  const fromInventory = needFeed - fromTrough;
  if (fromInventory > getItemCount(state.inventory, 'ANIMAL_FEED')) {
    return fail(
      'INSUFFICIENT_RESOURCES',
      `Need ${needFeed} Animal Feed (trough or Granary & Barn) to breed a ${spec.babyName}.`,
    );
  }

  const serial = pen.nextAnimalSerial;
  const baby = createLivestockAnimal(pen.species, serial, 'BABY');
  const nextPen: LivestockPenState = {
    ...pen,
    troughFeed: pen.troughFeed - fromTrough,
    animals: [...pen.animals, baby],
    breedCooldownRemainingSeconds: spec.breedCooldownSeconds,
    nextAnimalSerial: serial + 1,
  };

  const nextInventory =
    fromInventory > 0
      ? subtractItemBag(state.inventory, { ANIMAL_FEED: fromInventory })
      : state.inventory;

  return succeed(
    {
      ...state,
      inventory: nextInventory,
      tiles: state.tiles.map((t) =>
        t.row === row && t.col === col && t.building
          ? { ...t, building: { ...t.building, livestock: nextPen } }
          : t,
      ),
    },
    `A baby ${spec.babyName} was born!`,
  );
}

export function harvestReadyAnimal(
  state: TownState,
  row: number,
  col: number,
  animalId: string,
): EngineActionResult {
  const check = getPenAndSpec(state, row, col);
  if (!check.ok) return check.err;
  const { building: b, pen } = check;
  const spec = LIVESTOCK_SPECS[pen.species];
  if (!spec.meatYieldItem || spec.meatYieldQty <= 0) {
    return fail('ANIMAL_NOT_READY', `${spec.displayName} does not yield meat.`);
  }
  const animal = pen.animals.find((a) => a.id === animalId);
  if (!animal) return fail('NOT_FOUND', 'Animal not found.');
  if (animal.stage !== 'READY_FOR_HARVEST') {
    return fail('ANIMAL_NOT_READY', 'This animal has not reached maturity for meat harvest yet.');
  }

  const nextStored = addItemToBagUnclamped(
    b.storedItems,
    spec.meatYieldItem,
    spec.meatYieldQty,
  );
  const nextPen: LivestockPenState = {
    ...pen,
    animals: pen.animals.filter((a) => a.id !== animalId),
  };

  return succeed(
    {
      ...state,
      pantryRations: Math.max(0, state.pantryRations - 1),
      tiles: state.tiles.map((t) =>
        t.row === row && t.col === col && t.building
          ? {
              ...t,
              building: {
                ...t.building,
                livestock: nextPen,
                storedItems: nextStored,
              },
            }
          : t,
      ),
    },
    `Harvested +${spec.meatYieldQty} ${ITEM_DEFINITIONS[spec.meatYieldItem].displayName} into pen crate.`,
  );
}

// ===========================================================================
// 7 UNIFIED RECIPE-QUEUE WORKSHOPS
// ===========================================================================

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
  /** Storage Depot building IDs whose Hauler is currently paused chatting with the player's cursor. */
  readonly pausedHaulerStorageIds?: ReadonlySet<string>;
  /** Farm Plot building IDs whose water-fetching Farmer is currently paused chatting with the player's cursor. */
  readonly pausedWaterFarmIds?: ReadonlySet<string>;
}

export type ApplyElapsedOptions = ElapsedTimeOptions;

const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>();

function freeRoomForHaulerItem(
  state: TownState,
  materialCaps: CoreMaterialCaps,
  rpgSlotCap: number,
  thLevel: number,
  itemId: StorableItemId,
  inventoryOverride?: ItemBag,
  seedPouchOverride?: SeedPouch,
): number {
  const inv = inventoryOverride ?? state.inventory;
  const seeds = seedPouchOverride ?? state.seedPouch;
  // Haulers never auto-haul completed edible meals (`pantryRations > 0`), leaving them
  // in the workshop crate for the player's Feed-Pantry vs Bag choice.
  if (isRpgInventoryFoodItem(itemId)) return 0;
  if (isCoreMaterialId(itemId)) {
    return Math.max(0, Math.floor(materialCaps[itemId] ?? 0) - getItemCount(inv, itemId));
  }
  // Barn Hauler deposits all non-edible GRANARY_BARN goods directly into Inventory until Bag is full.
  return maxAddableToRpgInventory(
    seeds,
    inv,
    thLevel,
    { kind: 'item', itemId },
    { explicitSlotCap: rpgSlotCap },
  );
}

function computeHaulableDepotUnits(
  state: TownState,
  bag: ItemBag | undefined,
  storedSeeds: SeedPouch | undefined,
  depot: StorageDepotFamily,
  materialCaps: CoreMaterialCaps,
  rpgSlotCap: number,
  baseUsedSlots: number,
): number {
  let total = 0;
  let simUsedSlots = baseUsedSlots;
  let simInv: MutableItemBag | null = null;
  let simSeeds: MutableSeedPouch | null = null;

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
        const stackSize = rpgInventoryStackSizeFor({ kind: 'seed', seedId: s.id });
        const curQty = getSeedCount(simSeeds ?? state.seedPouch, s.id);
        const room = maxAddableWithUsedSlots(simUsedSlots, curQty, stackSize, rpgSlotCap);
        if (room <= 0) continue;
        const fit = Math.min(s.qty, room);
        if (fit > 0) {
          total += fit;
          const nextQty = curQty + fit;
          simUsedSlots +=
            Math.ceil(nextQty / stackSize) - Math.ceil(curQty / stackSize);
          if (simSeeds === null) simSeeds = { ...state.seedPouch };
          simSeeds[s.id] = nextQty;
        }
      }
    }
  }

  if (bag) {
    let itemEntries: {
      id: StorableItemId;
      qty: number;
      isCore: number;
      tp: number;
      rank: number;
    }[] | null = null;
    for (const k in bag) {
      if (!Object.hasOwn(bag, k) || !isValidStorableItemId(k)) continue;
      const v = bag[k];
      if (!v || v <= 0) continue;
      const def = ITEM_DEFINITIONS[k];
      if (def.depot !== depot || def.pantryRations > 0) continue;
      if (itemEntries === null) itemEntries = [];
      itemEntries.push({
        id: k,
        qty: Math.floor(v),
        isCore: isCoreMaterialId(k) ? 1 : 0,
        tp: def.tradePoints,
        rank: STORABLE_ITEM_SORT_RANK[k],
      });
    }
    if (itemEntries !== null) {
      if (itemEntries.length > 1) {
        itemEntries.sort((a, b) => b.isCore - a.isCore || b.tp - a.tp || a.rank - b.rank);
      }
      for (let i = 0; i < itemEntries.length; i += 1) {
        const e = itemEntries[i]!;
        const inv = simInv ?? state.inventory;
        const curQty = getItemCount(inv, e.id);
        if (e.isCore === 1) {
          const cap = Math.floor(materialCaps[e.id as CoreMaterialId] ?? 0);
          const room = Math.max(0, cap - curQty);
          if (room <= 0) continue;
          const fit = Math.min(e.qty, room);
          if (fit > 0) {
            total += fit;
            if (simInv === null) simInv = { ...state.inventory };
            simInv[e.id] = curQty + fit;
          }
        } else {
          const stackSize = rpgInventoryStackSizeFor({ kind: 'item', itemId: e.id });
          const room = maxAddableWithUsedSlots(simUsedSlots, curQty, stackSize, rpgSlotCap);
          if (room <= 0) continue;
          const fit = Math.min(e.qty, room);
          if (fit > 0) {
            total += fit;
            const nextQty = curQty + fit;
            simUsedSlots +=
              Math.ceil(nextQty / stackSize) - Math.ceil(curQty / stackSize);
            if (simInv === null) simInv = { ...state.inventory };
            simInv[e.id] = nextQty;
          }
        }
      }
    }
  }

  return total;
}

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
        const stackSize = rpgInventoryStackSizeFor({ kind: 'seed', seedId: s.id });
        const curQty = getSeedCount(simSeeds ?? state.seedPouch, s.id);
        const room = maxAddableWithUsedSlots(ensureUsedSlots(), curQty, stackSize, rpgSlotCap);
        if (room <= 0) continue;
        const take = Math.min(s.qty, budget, room);
        if (take <= 0) continue;
        seedCargo[s.id] = take;
        carriedUnits += take;
        const nextQty = curQty + take;
        simUsedSlots +=
          Math.ceil(nextQty / stackSize) - Math.ceil(curQty / stackSize);
        if (simSeeds === null) simSeeds = { ...state.seedPouch };
        simSeeds[s.id] = nextQty;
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

function findBestHaulerTarget(
  state: TownState,
  depot: StorageDepotFamily,
  reservedTargets: ReadonlySet<string>,
  materialCaps: CoreMaterialCaps,
  rpgSlotCap: number,
  _thLevel: number,
  precomputedUsedSlots?: number,
  collectibleTileIndices?: readonly number[],
): PlacedBuilding | null {
  let best: PlacedBuilding | null = null;
  let bestUnits = 0;
  let usedSlots = precomputedUsedSlots ?? -1;
  const count = collectibleTileIndices ? collectibleTileIndices.length : state.tiles.length;

  for (let i = 0; i < count; i += 1) {
    const tileIdx = collectibleTileIndices ? collectibleTileIndices[i]! : i;
    const b = state.tiles[tileIdx]!.building;
    if (!b || !isCollectibleBuildingType(b.type)) continue;
    if (depotFamilyForBuildingOutput(b.type) !== depot) continue;
    if (reservedTargets.has(b.id)) continue;
    if (usedSlots < 0 && depot === 'GRANARY_BARN') {
      usedSlots = countUsedRpgInventorySlots(state.seedPouch, state.inventory);
    }
    const units = computeHaulableDepotUnits(
      state,
      b.storedItems,
      b.storedSeeds,
      depot,
      materialCaps,
      rpgSlotCap,
      usedSlots >= 0 ? usedSlots : 0,
    );
    if (units > bestUnits) {
      bestUnits = units;
      best = b;
    }
  }
  return best;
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
  const autoArrive = options.autoCompleteArrivedClearing ?? totalElapsedSec >= 30;

  if (totalElapsedSec <= 0) {
    return succeed(
      { ...state, lastClockSource: clockSource, isNtpSynced },
      'Clock synced.',
    );
  }

  const needsAutoArrivePatch =
    autoArrive &&
    state.tiles.some((t) => {
      const b = t.building;
      return b !== null && (b.builderArrived === false || b.workerArrived === false);
    });
  let cur: TownState = {
    ...state,
    pantryRations: Math.max(
      0,
      Math.min(MAX_WELL_FED_TOWN_FOOD_RATIONS, state.pantryRations),
    ),
    lastTrueTimestampMillis: targetTrueTimestampMillis,
    lastClockSource: clockSource,
    isNtpSynced,
    ...(needsAutoArrivePatch
      ? {
          tiles: state.tiles.map((t) => {
            const b = t.building;
            if (!b || (b.builderArrived !== false && b.workerArrived !== false)) return t;
            return {
              ...t,
              building: {
                ...b,
                ...(b.builderArrived === false ? { builderArrived: true } : {}),
                ...(b.workerArrived === false ? { workerArrived: true } : {}),
              },
            };
          }),
        }
      : {}),
  };

  let remainingSec = totalElapsedSec;
  let totalRationsConsumed = 0;
  let earnedItems: ItemBag = {};
  const haulerDropoffs: HaulerDropoffEvent[] = [];

  // Consistent 300s max slice with event-aligned sub-slicing preserves exact 1s vs multi-day offline determinism
  const maxStep = 300;
  const minSplit = 1e-4;

  // Per-pass walkability-versioned leg-duration caches: within `applyElapsedTrueTime`, road/obstacle
  // walkability changes ONLY when a building finishes construction/TH expansion, a clearing job
  // completes, or an outskirts regrowth cell directly touches a cached path — eliminating thousands of
  // redundant A* searches across multi-hour offline catch-ups while staying 100% bit-for-bit identical.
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
  const ensureWalkGrid = (st: TownState): WalkabilityGrid => {
    if (walkGrid === null) walkGrid = buildWalkabilityGrid(st);
    return walkGrid;
  };
  const clearAllLegCaches = (): void => {
    if (haulerLegCache.size > 0) haulerLegCache = new Map();
    if (waterLegCache.size > 0) waterLegCache = new Map();
    walkGrid = null;
  };
  const invalidateLegCachesAtFootprint = (mr: number, mc: number, size: number): void => {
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

  const getCachedHaulerLegDuration = (
    st: TownState,
    sb: PlacedBuilding,
    tb: PlacedBuilding,
    laden: boolean,
  ): number => {
    const key = `${sb.id}:${tb.id}:${laden ? 1 : 0}`;
    let entry = haulerLegCache.get(key);
    if (entry === undefined) {
      const plan = computeHaulerLegPlanWithGrid(ensureWalkGrid(st), st, sb, tb, laden);
      entry = {
        durationSeconds: plan.durationSeconds,
        pathCells: buildPackedPathSet(plan.path),
      };
      haulerLegCache.set(key, entry);
    }
    return entry.durationSeconds;
  };

  const getCachedWaterLegDuration = (
    st: TownState,
    farm: PlacedBuilding,
    wellBld: PlacedBuilding,
    laden: boolean,
  ): number => {
    if (fastOffline) {
      const dist =
        Math.abs(farm.microRow - wellBld.microRow) +
        Math.abs(farm.microCol - wellBld.microCol);
      const speed = laden ? 1.9 : 2.3;
      return Math.max(MIN_HAULER_LEG_SECONDS, dist / speed);
    }
    const key = `${farm.id}:${wellBld.id}:${laden ? 1 : 0}`;
    let entry = waterLegCache.get(key);
    if (entry === undefined) {
      const plan = computeWaterFetchLegPlanWithGrid(ensureWalkGrid(st), st, farm, wellBld, laden);
      entry = {
        durationSeconds: plan.durationSeconds,
        pathCells: buildPackedPathSet(plan.waypoints),
      };
      waterLegCache.set(key, entry);
    }
    return entry.durationSeconds;
  };

  let cachedMaterialCaps = calculateCoreMaterialCaps(cur);
  let cachedRpgSlotCap = calculateRpgInventorySlotCap(cur);
  let cachedThLevel = getTownHallLevel(cur);
  let cachedHungerInterval = Math.max(1, effectiveHungerEffortIntervalSeconds(cur));
  const computeStorageDepotFlags = (tiles: readonly GridTile[]) => {
    let hasBarn = false;
    let hasWood = false;
    let hasStone = false;
    for (let i = 0; i < tiles.length; i += 1) {
      const sb = tiles[i]!.building;
      if (
        !sb ||
        !isStorageBuildingType(sb.type) ||
        !isBuildingOperational(sb) ||
        sb.assignedWorkers <= 0
      ) {
        continue;
      }
      if (sb.type === 'GRANARY_BARN') {
        hasBarn = true;
      } else if (
        sb.workerArrived !== false &&
        !options.pausedHaulerStorageIds?.has(sb.id)
      ) {
        if (sb.type === 'WOOD_STORAGE') hasWood = true;
        else if (sb.type === 'STONE_STORAGE') hasStone = true;
      }
    }
    return { hasBarn, hasWood, hasStone };
  };
  let depotFlags = computeStorageDepotFlags(cur.tiles);
  let cachedHasOperationalStaffedBarn = depotFlags.hasBarn;
  const tileIndexByBuildingId = new Map<string, number>();
  let buildingTileIndices: number[] = [];
  let collectibleTileIndices: number[] = [];
  let storageTileIndices: number[] = [];
  let rawProducerTileIndices: number[] = [];
  let wellTileIndex = -1;
  const rebuildBuildingTileIndex = (tiles: readonly GridTile[]): void => {
    tileIndexByBuildingId.clear();
    buildingTileIndices = [];
    collectibleTileIndices = [];
    storageTileIndices = [];
    rawProducerTileIndices = [];
    wellTileIndex = -1;
    for (let i = 0; i < tiles.length; i += 1) {
      const b = tiles[i]!.building;
      if (!b) continue;
      tileIndexByBuildingId.set(b.id, i);
      buildingTileIndices.push(i);
      if (isCollectibleBuildingType(b.type)) collectibleTileIndices.push(i);
      if (isStorageBuildingType(b.type)) storageTileIndices.push(i);
      if (isRawProducerType(b.type)) rawProducerTileIndices.push(i);
      if (b.type === 'TOWN_WELL') wellTileIndex = i;
    }
  };
  rebuildBuildingTileIndex(cur.tiles);
  let treeLoopDirty = true;
  let hasActiveTreeWork = true;
  let obsLoopDirty = true;
  let hasActiveObsWork = true;
  let pondLoopDirty = true;
  let hasActivePondWork = true;
  let regrowthAtCap = false;
  const fastActiveMaxStep = 7200;

  while (remainingSec > 1e-6) {
    const hasActiveWoodHaulerWithRoom =
      fastOffline &&
      depotFlags.hasWood &&
      getItemCount(cur.inventory, 'WOOD') < cachedMaterialCaps.WOOD;
    const hasActiveStoneHaulerWithRoom =
      fastOffline &&
      depotFlags.hasStone &&
      getItemCount(cur.inventory, 'STONE') < cachedMaterialCaps.STONE;

    let dt: number;
    if (!fastOffline) {
      dt = Math.min(remainingSec, maxStep);
    } else if (remainingSec > FULL_DAY_NIGHT_CYCLE_SECONDS + fastActiveMaxStep) {
      dt = remainingSec - FULL_DAY_NIGHT_CYCLE_SECONDS;
      if (hasActiveWoodHaulerWithRoom || hasActiveStoneHaulerWithRoom) {
        dt = Math.min(dt, fastActiveMaxStep);
      }
    } else {
      dt = Math.min(remainingSec, maxStep);
    }
    const proposeSplit = (candidate: number): void => {
      if (Number.isFinite(candidate) && candidate > minSplit && candidate < dt) {
        dt = candidate;
      }
    };

    // Sub-slice cleanly at discrete transition boundaries inside `(minSplit, dt)`
    if (!fastOffline || remainingSec <= FULL_DAY_NIGHT_CYCLE_SECONDS + maxStep) {
      const curWc = normalizeCycleSeconds(cur.worldClockSeconds);
      const toClockBoundary =
        curWc < DAY_DURATION_SECONDS
          ? DAY_DURATION_SECONDS - curWc
          : FULL_DAY_NIGHT_CYCLE_SECONDS - curWc;
      proposeSplit(toClockBoundary);
    }
    if (!fastOffline || !regrowthAtCap) {
      proposeSplit(TREE_REGROWTH_INTERVAL_SECONDS - cur.regrowthRemainderSeconds);
    }
    if (!fastOffline || (cur.natureFinds?.length ?? 0) < MAX_ACTIVE_NATURE_FINDS) {
      proposeSplit(
        NATURE_FIND_SPAWN_INTERVAL_SECONDS - (cur.natureFindRemainderSeconds ?? 0),
      );
    }

    const hungerMult = hungerProductionMultiplier(cur);
    const sliceHungerInterval = cachedHungerInterval;
    const canDrainHunger = cur.pantryRations > 0;
    const activeContinuousRate = canDrainHunger
      ? computeActiveContinuousWorkRate(cur, buildingTileIndices)
      : 0;
    if (canDrainHunger && activeContinuousRate > 0) {
      const toNextHungerSplit = fastOffline
        ? (cur.pantryRations * sliceHungerInterval -
            cur.foodConsumptionRemainderSeconds) /
          activeContinuousRate
        : (sliceHungerInterval - cur.foodConsumptionRemainderSeconds) /
          activeContinuousRate;
      proposeSplit(toNextHungerSplit);
    }

    const well = wellTileIndex >= 0 ? (cur.tiles[wellTileIndex]?.building ?? null) : null;

    for (let bi = 0; bi < buildingTileIndices.length; bi += 1) {
      const b = cur.tiles[buildingTileIndices[bi]!]!.building;
      if (!b) continue;

      if (b.isUnderConstruction) {
        if (b.builderArrived !== false) {
          proposeSplit(b.constructionSecondsRemaining);
        }
        continue;
      }

      if (b.assignedWorkers <= 0 || b.workerArrived === false) {
        continue;
      }

      if (isRawProducerType(b.type) && !isBuildingStorageFull(b)) {
        const cycle = rimProductionCycleSeconds();
        const effectiveSpeed = buildingProductionSpeedMultiplier(b) * hungerMult;
        if (effectiveSpeed > 0) {
          const continuouslyHauledInFastSlice =
            fastOffline &&
            ((b.type === 'LOGGING_CAMP' && hasActiveWoodHaulerWithRoom) ||
              (b.type === 'STONE_QUARRY' && hasActiveStoneHaulerWithRoom));
          if (!fastOffline) {
            proposeSplit((cycle - b.cycleSecondsElapsed) / effectiveSpeed);
          }
          if (!continuouslyHauledInFastSlice) {
            const perCycle = rimOutputPerCycleForLevel(b.level);
            const remUnits = Math.max(
              0,
              buildingMaxLocalUnits(b) - computeBagUnitCount(b.storedItems),
            );
            if (perCycle > 0 && remUnits > 0) {
              const cyclesToFull = Math.ceil(remUnits / perCycle);
              proposeSplit((cyclesToFull * cycle - b.cycleSecondsElapsed) / effectiveSpeed);
            }
          }
        }
        continue;
      }

      if (b.type === 'FARM_PLOT') {
        const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
        const waterMax = farmMaxWaterForLevel(b.level);
        const waterCur = Math.min(waterMax, Math.max(0, b.waterCurrent ?? waterMax));
        const threshold = farmWaterRefillThreshold(b.level);
        const waterPaused = options.pausedWaterFarmIds?.has(b.id) ?? false;
        const hasGrowingBeds = beds.some(
          (bed) =>
            bed.seedId !== null &&
            bed.totalSeconds > 0 &&
            bed.elapsedSeconds + 1e-7 < bed.totalSeconds,
        );

        if (b.assignedWorkers === 1) {
          if (b.waterTrip != null) {
            if (!waterPaused) {
              proposeSplit(b.waterTrip.legTotalSeconds - b.waterTrip.legElapsedSeconds);
            }
          } else if (hasGrowingBeds) {
            const rate = hungerMult;
            for (const bed of beds) {
              if (
                !bed.seedId ||
                bed.totalSeconds <= 0 ||
                bed.elapsedSeconds + 1e-7 >= bed.totalSeconds
              ) {
                continue;
              }
              proposeSplit((bed.totalSeconds - bed.elapsedSeconds) / rate);
            }
          } else if (
            !waterPaused &&
            waterCur <= threshold &&
            waterCur < waterMax &&
            well !== null
          ) {
            proposeSplit(getCachedWaterLegDuration(cur, b, well, false));
          }
        } else {
          const willStartWaterTrip =
            b.waterTrip == null &&
            !waterPaused &&
            waterCur <= threshold &&
            waterCur < waterMax &&
            well !== null;
          const hasActiveWaterTrip = b.waterTrip != null || willStartWaterTrip;
          if (!waterPaused) {
            if (b.waterTrip != null) {
              proposeSplit(b.waterTrip.legTotalSeconds - b.waterTrip.legElapsedSeconds);
            } else if (willStartWaterTrip && well !== null) {
              proposeSplit(getCachedWaterLegDuration(cur, b, well, false));
            }
          }
          if (hasGrowingBeds) {
            const baseRate = hasActiveWaterTrip ? 1.0 : buildingProductionSpeedMultiplier(b);
            const rate = baseRate * hungerMult;
            for (const bed of beds) {
              if (
                !bed.seedId ||
                bed.totalSeconds <= 0 ||
                bed.elapsedSeconds + 1e-7 >= bed.totalSeconds
              ) {
                continue;
              }
              proposeSplit((bed.totalSeconds - bed.elapsedSeconds) / rate);
            }
          }
        }
        continue;
      }

      if (isLivestockBuildingType(b.type) && b.livestock) {
        const species = BUILDING_DEFINITIONS[b.type].blueprint.livestockSpecies;
        if (species) {
          const spec = LIVESTOCK_SPECS[species];
          for (const a of b.livestock.animals) {
            if (a.stage === 'BABY') {
              proposeSplit((spec.babyGrowSeconds - a.cycleElapsedSeconds) / hungerMult);
            }
          }
          if (b.livestock.troughFeed >= spec.feedPerCycle) {
            const ongoingUnits =
              spec.ongoingYieldItem && spec.ongoingYieldQty > 0 ? spec.ongoingYieldQty : 0;
            const crateBlocksOngoing =
              ongoingUnits > 0 &&
              computeBagUnitCount(b.storedItems) + ongoingUnits > buildingMaxLocalUnits(b);
            if (!crateBlocksOngoing) {
              for (const a of b.livestock.animals) {
                if (a.stage === 'ADULT') {
                  proposeSplit((spec.cycleSeconds - a.cycleElapsedSeconds) / hungerMult);
                }
              }
            }
          }
        }
        continue;
      }

      if (isWorkshopBuildingType(b.type)) {
        const queue = b.craftQueue ?? [];
        if (queue.length > 0 && !isBuildingStorageFull(b)) {
          const head = queue[0]!;
          proposeSplit((head.totalSeconds - head.elapsedSeconds) / hungerMult);
        }
      }
    }

    // Pre-pass hauler splits & track which storage depots already had haulable cargo at slice start
    const preReadyHaulerDepots = new Set<string>();
    if (simulateHaulers && !fastOffline) {
      const preMaterialCaps = cachedMaterialCaps;
      const preRpgSlotCap = cachedRpgSlotCap;
      const preBarnUsedSlots = cachedHasOperationalStaffedBarn
        ? countUsedRpgInventorySlots(cur.seedPouch, cur.inventory)
        : 0;
      const preReserved = new Set<string>();
      for (let si = 0; si < storageTileIndices.length; si += 1) {
        const sb = cur.tiles[storageTileIndices[si]!]!.building;
        if (
          sb &&
          isBuildingOperational(sb) &&
          sb.assignedWorkers > 0 &&
          sb.haulerTrip?.targetBuildingId
        ) {
          preReserved.add(sb.haulerTrip.targetBuildingId);
        }
      }
      for (let si = 0; si < storageTileIndices.length; si += 1) {
        const sb = cur.tiles[storageTileIndices[si]!]!.building;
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
          proposeSplit(sb.haulerTrip.legTotalSeconds - sb.haulerTrip.legElapsedSeconds);
        } else {
          const depot = storageDepotForBuildingType(sb.type);
          if (!depot) continue;
          const target = findBestHaulerTarget(
            cur,
            depot,
            preReserved,
            preMaterialCaps,
            preRpgSlotCap,
            cachedThLevel,
            preBarnUsedSlots,
            collectibleTileIndices,
          );
          if (target) {
            preReserved.add(target.id);
            preReadyHaulerDepots.add(sb.id);
            proposeSplit(getCachedHaulerLegDuration(cur, sb, target, false));
          }
        }
      }
    }

    if (treeLoopDirty || hasActiveTreeWork) {
      for (const tree of cur.wildTrees) {
        if (tree.clearingJob && (tree.clearingJob.workerArrived || autoArrive)) {
          proposeSplit(tree.clearingJob.remainingSeconds / hungerMult);
        } else if (fastOffline && !tree.clearingJob) {
          const tSpec = TREE_STAGE_SPECS[tree.stage];
          if (tSpec.nextStage && tSpec.growthToNextSeconds) {
            proposeSplit(tSpec.growthToNextSeconds - tree.growthSecondsElapsed);
          }
        }
      }
    }
    if (obsLoopDirty || hasActiveObsWork) {
      for (const obs of cur.groundObstacles) {
        if (obs.clearingJob && (obs.clearingJob.workerArrived || autoArrive)) {
          proposeSplit(obs.clearingJob.remainingSeconds / hungerMult);
        }
      }
    }
    if (pondLoopDirty || hasActivePondWork) {
      for (const pond of cur.ponds) {
        if (pond.clearingJob && (pond.clearingJob.workerArrived || autoArrive)) {
          proposeSplit(pond.clearingJob.remainingSeconds / hungerMult);
        }
      }
    }

    remainingSec = Math.max(0, remainingSec - dt);

    // 1. Advance 45m Day/Night world clock (Merchant roll runs at end of slice after TH completions!)
    const rawClk = advanceWorldClock(cur.worldClockSeconds, cur.dayNumber, dt);
    let nextWc = rawClk.worldClockSeconds;
    let nextDay = rawClk.dayNumber;
    if (Math.abs(nextWc - DAY_DURATION_SECONDS) < 1e-6) {
      nextWc = DAY_DURATION_SECONDS;
    } else if (FULL_DAY_NIGHT_CYCLE_SECONDS - nextWc < 1e-6) {
      nextWc = 0;
      nextDay += 1;
    }
    cur = {
      ...cur,
      worldClockSeconds: nextWc,
      dayNumber: nextDay,
    };

    // 2. Smooth Effort-Based Appetite Accumulator (`slicePantry` clamped strictly to `[0, MAX_WELL_FED_TOWN_FOOD_RATIONS]`)
    let slicePantry = cur.pantryRations;
    let foodRem = slicePantry > 0 ? cur.foodConsumptionRemainderSeconds : 0;
    const applyHungerEffortSeconds = (effortSec: number): void => {
      if (effortSec <= 0 || slicePantry <= 0) return;
      foodRem += effortSec;
      const whole = Math.floor((foodRem + 1e-9) / sliceHungerInterval);
      if (whole > 0) {
        const deducted = Math.min(slicePantry, whole);
        slicePantry -= deducted;
        totalRationsConsumed += deducted;
        if (slicePantry <= 0) {
          foodRem = 0;
        } else {
          foodRem = Math.max(0, foodRem - whole * sliceHungerInterval);
          if (foodRem < 1e-9) foodRem = 0;
        }
      }
    };
    const applyRationPointCost = (points: number): void => {
      if (points <= 0) return;
      applyHungerEffortSeconds(points * CONTINUOUS_JOB_HUNGER_INTERVAL_SECONDS);
    };

    if (canDrainHunger && activeContinuousRate > 0) {
      applyHungerEffortSeconds(dt * activeContinuousRate);
    }

    let nextInventory = cur.inventory;
    let nextSeedPouch = cur.seedPouch;
    let harvestSerial = cur.harvestSerial ?? 0;
    let thExpandedTo: number | null = null;
    let anyBuildingCompletedInSlice = false;
    const hasOperationalStaffedBarn = cachedHasOperationalStaffedBarn;

    // 4. Step Buildings: Construction/Upgrades, Rim Camps/Quarries, Farm Plots (+ Water Trips), Livestock, Workshops
    let workingTiles: GridTile[] | null = null;
    const baseTiles = cur.tiles;
    const commitTile = (idx: number, next: GridTile): void => {
      if (next === baseTiles[idx]) return;
      if (workingTiles === null) workingTiles = baseTiles.slice();
      workingTiles[idx] = next;
    };
    for (let bi = 0; bi < buildingTileIndices.length; bi += 1) {
      const tileIdx = buildingTileIndices[bi]!;
      const tile = baseTiles[tileIdx]!;
      const b = tile.building;
      if (!b) continue;

      // 4A. Construction / Upgrade timer (continues even at 0 Food so towns can always build Farm/Bakery!)
      if (b.isUnderConstruction) {
        if (b.builderArrived === false) continue;
        const rem = b.constructionSecondsRemaining - dt;
        if (rem > 1e-7) {
          commitTile(tileIdx, {
            ...tile,
            building: { ...b, constructionSecondsRemaining: rem },
          });
          continue;
        }
        const wasUpgrading = b.isUpgrading;
        const completedLevel = wasUpgrading ? b.level + 1 : b.level;
        anyBuildingCompletedInSlice = true;
        clearAllLegCaches();
        if (b.type === 'TOWN_HALL' && wasUpgrading) {
          thExpandedTo = completedLevel;
        }
        applyHungerEffortSeconds(
          wasUpgrading
            ? UPGRADE_COMPLETION_HUNGER_EFFORT_SECONDS
            : BUILD_COMPLETION_HUNGER_EFFORT_SECONDS,
        );
        const updatedBeds =
          b.type === 'FARM_PLOT'
            ? expandFarmBedsForLevel(b.cropBeds, completedLevel)
            : b.cropBeds;
        const updatedWaterCurrent =
          b.type === 'FARM_PLOT'
            ? wasUpgrading
              ? Math.min(
                  farmMaxWaterForLevel(completedLevel),
                  (b.waterCurrent ?? farmMaxWaterForLevel(b.level)) +
                    Math.max(
                      0,
                      farmMaxWaterForLevel(completedLevel) - farmMaxWaterForLevel(b.level),
                    ),
                )
              : farmMaxWaterForLevel(completedLevel)
            : undefined;
        const penSpecies = BUILDING_DEFINITIONS[b.type].blueprint.livestockSpecies;
        const starterPen =
          !wasUpgrading && completedLevel === 1 && penSpecies
            ? createStarterLivestockPen(penSpecies)
            : undefined;
        commitTile(tileIdx, {
          ...tile,
          building: {
            ...b,
            level: completedLevel,
            customName:
              b.type === 'TOWN_HALL' ? `Town Hall Lv.${completedLevel}` : b.customName,
            isUnderConstruction: false,
            isUpgrading: false,
            builderArrived: undefined,
            ...(b.assignedWorkers > 0 ? { workerArrived: true } : {}),
            constructionSecondsRemaining: 0,
            constructionSecondsTotal: 0,
            ...(updatedBeds ? { cropBeds: updatedBeds } : {}),
            ...(updatedWaterCurrent !== undefined
              ? { waterCurrent: updatedWaterCurrent, waterTrip: null }
              : {}),
            ...(starterPen ? { livestock: starterPen } : {}),
          },
        });
        continue;
      }

      if (b.assignedWorkers <= 0 || b.workerArrived === false) {
        if (b.livestock && b.livestock.breedCooldownRemainingSeconds > 0) {
          commitTile(tileIdx, {
            ...tile,
            building: {
              ...b,
              livestock: {
                ...b.livestock,
                breedCooldownRemainingSeconds: Math.max(
                  0,
                  b.livestock.breedCooldownRemainingSeconds - dt,
                ),
              },
            },
          });
        }
        continue;
      }

      // 4B. Rim Continuous Raw Producers (`LOGGING_CAMP`, `STONE_QUARRY`)
      if (isRawProducerType(b.type)) {
        const continuouslyHauledInFastSlice =
          fastOffline &&
          ((b.type === 'LOGGING_CAMP' && hasActiveWoodHaulerWithRoom) ||
            (b.type === 'STONE_QUARRY' && hasActiveStoneHaulerWithRoom));
        if (!continuouslyHauledInFastSlice && isBuildingStorageFull(b)) continue;
        const item = BUILDING_DEFINITIONS[b.type].blueprint.producesItem!;
        const cycle = rimProductionCycleSeconds();
        const perCycle = rimOutputPerCycleForLevel(b.level);
        const effectiveSpeed = buildingProductionSpeedMultiplier(b) * hungerMult;
        const maxLocalUnits = buildingMaxLocalUnits(b);

        let elapsed = b.cycleSecondsElapsed + dt * effectiveSpeed;
        let stored = b.storedItems;
        let curUnits = computeBagUnitCount(stored);
        if (fastOffline) {
          const completedCycles = Math.floor((elapsed + 1e-7) / cycle);
          if (completedCycles > 0) {
            elapsed = Math.max(0, elapsed - completedCycles * cycle);
            const rawProduced = completedCycles * perCycle;
            const fit = continuouslyHauledInFastSlice
              ? rawProduced
              : Math.min(rawProduced, Math.max(0, maxLocalUnits - curUnits));
            if (fit > 0) {
              stored = addItemToBagUnclamped(stored, item, fit);
              earnedItems = addItemToBagUnclamped(earnedItems, item, fit);
              curUnits += fit;
            }
          }
          if (!continuouslyHauledInFastSlice && curUnits >= maxLocalUnits) {
            elapsed = 0;
          }
        } else {
          while (elapsed + 1e-7 >= cycle && curUnits < maxLocalUnits) {
            elapsed = Math.max(0, elapsed - cycle);
            const fit = Math.min(perCycle, maxLocalUnits - curUnits);
            if (fit <= 0) break;
            stored = addItemToBagUnclamped(stored, item, fit);
            earnedItems = addItemToBagUnclamped(earnedItems, item, fit);
            curUnits += fit;
          }
          if (curUnits >= maxLocalUnits) {
            elapsed = 0;
          }
        }
        commitTile(tileIdx, {
          ...tile,
          building: {
            ...b,
            storedItems: stored,
            cycleSecondsElapsed: elapsed,
            productionProgress: Math.min(1, elapsed / cycle),
          },
        });
        continue;
      }

      // 4C. Expanding Open-Air Multi-Bed `FARM_PLOT` + Local Water Supply (`waterCurrent` / `waterTrip`)
      if (b.type === 'FARM_PLOT') {
        let curBeds = expandFarmBedsForLevel(b.cropBeds, b.level);
        let stored = b.storedItems;
        let storedSeeds: SeedPouch | undefined = b.storedSeeds;
        const maxLocalUnits = buildingMaxLocalUnits(b);
        const rpgSlotCap = cachedRpgSlotCap;
        const thLv = cachedThLevel;
        const waterMax = farmMaxWaterForLevel(b.level);
        const threshold = farmWaterRefillThreshold(b.level);
        let waterCur = Math.min(waterMax, Math.max(0, b.waterCurrent ?? waterMax));
        let trip: WaterFetchTripState | null = b.waterTrip ?? null;
        const waterPaused = options.pausedWaterFarmIds?.has(b.id) ?? false;
        let changed = b.waterCurrent === undefined;

        const stepCropBeds = (cropDt: number, rate: number): void => {
          if (rate <= 0) return;
          curBeds = curBeds.map((bed) => {
            if (!bed.seedId || bed.totalSeconds <= 0) return bed;
            const seedDef = SEED_DEFINITIONS[bed.seedId];
            const curUnits = computeBagUnitCount(stored);
            const nextElapsed = bed.elapsedSeconds + cropDt * rate;
            if (nextElapsed + 1e-7 < bed.totalSeconds) {
              if (cropDt > 0) {
                changed = true;
                return { ...bed, elapsedSeconds: nextElapsed };
              }
              return bed;
            }
            if (curUnits >= maxLocalUnits) {
              if (bed.elapsedSeconds !== bed.totalSeconds) {
                changed = true;
                return { ...bed, elapsedSeconds: bed.totalSeconds };
              }
              return bed;
            }

            const yieldQty = farmPlotYieldPerBedForLevel(b.level, bed.seedId);
            stored = addItemToBagUnclamped(stored, seedDef.cropId, yieldQty);
            earnedItems = addItemToBagUnclamped(earnedItems, seedDef.cropId, yieldQty);
            applyHungerEffortSeconds(cropHarvestEffortSeconds(bed.seedId, bed.totalSeconds));

            harvestSerial += 1;
            if (rollHybridSeedReturn(cur.worldSeed, harvestSerial, bed.seedId)) {
              if (hasOperationalStaffedBarn) {
                storedSeeds = addSeedToPouch(storedSeeds, bed.seedId, 1);
              } else {
                const seedRoom = maxAddableToRpgInventory(
                  nextSeedPouch,
                  nextInventory,
                  thLv,
                  { kind: 'seed', seedId: bed.seedId },
                  { explicitSlotCap: rpgSlotCap },
                );
                if (seedRoom >= 1) {
                  nextSeedPouch = addSeedToPouch(nextSeedPouch, bed.seedId, 1);
                } else {
                  storedSeeds = addSeedToPouch(storedSeeds, bed.seedId, 1);
                }
              }
            }

            changed = true;
            return {
              bedIndex: bed.bedIndex,
              seedId: null,
              elapsedSeconds: 0,
              totalSeconds: 0,
            };
          });
        };

        if (b.assignedWorkers === 1) {
          if (trip && trip.workerSlotIndex !== 0) {
            trip = { ...trip, workerSlotIndex: 0 };
            changed = true;
          }
          let remDt = dt;
          for (let iter = 0; iter < 16; iter += 1) {
            if (trip !== null) {
              if (waterPaused || remDt <= 1e-7) break;
              if (!well) {
                trip = null;
                changed = true;
                continue;
              }
              const needed = Math.max(0, trip.legTotalSeconds - trip.legElapsedSeconds);
              if (remDt + 1e-7 < needed) {
                trip = { ...trip, legElapsedSeconds: trip.legElapsedSeconds + remDt };
                changed = true;
                remDt = 0;
                break;
              }
              remDt = Math.max(0, remDt - needed);
              changed = true;
              if (trip.phase === 'TO_WELL') {
                const returnDur = getCachedWaterLegDuration(cur, b, well, true);
                trip = {
                  phase: 'TO_FARM',
                  workerSlotIndex: 0,
                  wellBuildingId: well.id,
                  waterAmount: trip.waterAmount,
                  legElapsedSeconds: 0,
                  legTotalSeconds: returnDur,
                };
              } else {
                waterCur = Math.min(waterMax, waterCur + trip.waterAmount);
                trip = null;
              }
              continue;
            }

            const hasHarvestableRipeBed =
              computeBagUnitCount(stored) < maxLocalUnits &&
              curBeds.some(
                (bed) =>
                  bed.seedId !== null &&
                  bed.totalSeconds > 0 &&
                  bed.elapsedSeconds + 1e-7 >= bed.totalSeconds,
              );
            if (hasHarvestableRipeBed) {
              stepCropBeds(0, hungerMult);
            }

            const hasGrowingBeds = curBeds.some(
              (bed) =>
                bed.seedId !== null &&
                bed.totalSeconds > 0 &&
                bed.elapsedSeconds + 1e-7 < bed.totalSeconds,
            );

            if (hasGrowingBeds) {
              if (remDt <= 1e-7) break;
              const rate = hungerMult;
              let minBedRealSec = remDt;
              for (const bed of curBeds) {
                if (
                  !bed.seedId ||
                  bed.totalSeconds <= 0 ||
                  bed.elapsedSeconds + 1e-7 >= bed.totalSeconds
                ) {
                  continue;
                }
                const bedNeeded = (bed.totalSeconds - bed.elapsedSeconds) / rate;
                if (bedNeeded < minBedRealSec) {
                  minBedRealSec = bedNeeded;
                }
              }
              const stepSec = Math.max(0, Math.min(remDt, minBedRealSec));
              stepCropBeds(stepSec, rate);
              remDt = Math.max(0, remDt - stepSec);
              if (stepSec <= 1e-9) break;
              continue;
            }

            if (
              !waterPaused &&
              waterCur <= threshold &&
              waterCur < waterMax &&
              well !== null
            ) {
              const outDur = getCachedWaterLegDuration(cur, b, well, false);
              trip = {
                phase: 'TO_WELL',
                workerSlotIndex: 0,
                wellBuildingId: well.id,
                waterAmount: FARM_WATER_BUCKET_AMOUNT,
                legElapsedSeconds: 0,
                legTotalSeconds: outDur,
              };
              changed = true;
              if (remDt <= 1e-7) break;
              continue;
            }

            break;
          }
        } else {
          if (trip && trip.workerSlotIndex !== 1) {
            trip = { ...trip, workerSlotIndex: 1 };
            changed = true;
          }
          let remDt = dt;
          for (let iter = 0; iter < 16; iter += 1) {
            if (
              trip === null &&
              !waterPaused &&
              waterCur <= threshold &&
              waterCur < waterMax &&
              well !== null
            ) {
              const outDur = getCachedWaterLegDuration(cur, b, well, false);
              trip = {
                phase: 'TO_WELL',
                workerSlotIndex: 1,
                wellBuildingId: well.id,
                waterAmount: FARM_WATER_BUCKET_AMOUNT,
                legElapsedSeconds: 0,
                legTotalSeconds: outDur,
              };
              changed = true;
            }

            if (remDt <= 1e-7) {
              const hasHarvestableRipeBed =
                computeBagUnitCount(stored) < maxLocalUnits &&
                curBeds.some(
                  (bed) =>
                    bed.seedId !== null &&
                    bed.totalSeconds > 0 &&
                    bed.elapsedSeconds + 1e-7 >= bed.totalSeconds,
                );
              if (hasHarvestableRipeBed) {
                const baseRate = trip !== null ? 1.0 : buildingProductionSpeedMultiplier(b);
                stepCropBeds(0, baseRate * hungerMult);
              }
              break;
            }

            if (trip !== null && !well) {
              trip = null;
              changed = true;
            }

            const tripNeeded =
              trip !== null && !waterPaused
                ? Math.max(0, trip.legTotalSeconds - trip.legElapsedSeconds)
                : Number.POSITIVE_INFINITY;
            const stepSec = Math.min(remDt, tripNeeded);
            const baseCropRate = trip !== null ? 1.0 : buildingProductionSpeedMultiplier(b);
            const cropRate = baseCropRate * hungerMult;

            stepCropBeds(stepSec, cropRate);

            if (trip !== null && !waterPaused && well !== null) {
              changed = true;
              if (stepSec + 1e-7 >= tripNeeded) {
                if (trip.phase === 'TO_WELL') {
                  const returnDur = getCachedWaterLegDuration(cur, b, well, true);
                  trip = {
                    phase: 'TO_FARM',
                    workerSlotIndex: 1,
                    wellBuildingId: well.id,
                    waterAmount: trip.waterAmount,
                    legElapsedSeconds: 0,
                    legTotalSeconds: returnDur,
                  };
                } else {
                  waterCur = Math.min(waterMax, waterCur + trip.waterAmount);
                  trip = null;
                }
              } else {
                trip = { ...trip, legElapsedSeconds: trip.legElapsedSeconds + stepSec };
              }
            }

            remDt = Math.max(0, remDt - stepSec);
            if (stepSec <= 1e-9 && tripNeeded === Number.POSITIVE_INFINITY) break;
          }
        }

        if (!changed) continue;
        const cleanStoredSeeds =
          storedSeeds && Object.keys(storedSeeds).length > 0 ? storedSeeds : undefined;
        commitTile(tileIdx, {
          ...tile,
          building: {
            ...b,
            cropBeds: curBeds,
            storedItems: stored,
            storedSeeds: cleanStoredSeeds,
            waterCurrent: waterCur,
            waterTrip: trip,
          },
        });
        continue;
      }

      // 4D. 4-Species Livestock Pens (`CHICKEN_COOP`, `SHEEP_PASTURE`, `COW_PASTURE`, `PIG_PEN`)
      if (isLivestockBuildingType(b.type)) {
        const species = BUILDING_DEFINITIONS[b.type].blueprint.livestockSpecies!;
        const pen = b.livestock ?? createInitialLivestockPen(species);
        const spec = LIVESTOCK_SPECS[species];
        const breedCd = Math.max(0, pen.breedCooldownRemainingSeconds - dt);

        if (pen.animals.length === 0) {
          if (breedCd !== pen.breedCooldownRemainingSeconds) {
            commitTile(tileIdx, {
              ...tile,
              building: {
                ...b,
                livestock: { ...pen, breedCooldownRemainingSeconds: breedCd },
              },
            });
          }
          continue;
        }

        // Fast skip when trough is empty and no animal is growing or ready to harvest
        if (pen.troughFeed < spec.feedPerCycle) {
          let needsWork = false;
          for (let ai = 0; ai < pen.animals.length; ai += 1) {
            const st = pen.animals[ai]!.stage;
            if (st === 'BABY' || st === 'READY_FOR_HARVEST') {
              needsWork = true;
              break;
            }
          }
          if (!needsWork) {
            if (breedCd !== pen.breedCooldownRemainingSeconds) {
              commitTile(tileIdx, {
                ...tile,
                building: {
                  ...b,
                  livestock: { ...pen, breedCooldownRemainingSeconds: breedCd },
                },
              });
            }
            continue;
          }
        }

        let troughFeed = pen.troughFeed;
        let stored = b.storedItems;
        const maxLocalUnits = buildingMaxLocalUnits(b);
        const ongoingUnits =
          spec.ongoingYieldItem && spec.ongoingYieldQty > 0 ? spec.ongoingYieldQty : 0;
        const meatUnits =
          spec.meatYieldItem && spec.meatYieldQty > 0 ? spec.meatYieldQty : 0;
        let matureCount = countBreedingAdults(pen);

        interface WorkingAnimal {
          id: string;
          species: LivestockAnimal['species'];
          stage: LivestockAnimal['stage'];
          cycleElapsedSeconds: number;
          lifespanCyclesRemaining: number | null;
          removed: boolean;
        }

        const working: WorkingAnimal[] = pen.animals.map((a) => ({
          id: a.id,
          species: a.species,
          stage: a.stage,
          cycleElapsedSeconds: a.cycleElapsedSeconds,
          lifespanCyclesRemaining: a.lifespanCyclesRemaining,
          removed: false,
        }));

        for (const animal of working) {
          if (animal.stage === 'READY_FOR_HARVEST') {
            if (
              spec.meatYieldItem &&
              spec.meatYieldQty > 0 &&
              matureCount > LIVESTOCK_BREEDING_GUARD_MIN_ADULTS &&
              computeBagUnitCount(stored) + meatUnits <= maxLocalUnits
            ) {
              stored = addItemToBagUnclamped(
                stored,
                spec.meatYieldItem,
                spec.meatYieldQty,
              );
              earnedItems = addItemToBagUnclamped(
                earnedItems,
                spec.meatYieldItem,
                spec.meatYieldQty,
              );
              applyHungerEffortSeconds(LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS);
              matureCount -= 1;
              animal.removed = true;
            }
          } else if (animal.stage === 'BABY') {
            const elapsed = animal.cycleElapsedSeconds + dt * hungerMult;
            if (elapsed + 1e-7 >= spec.babyGrowSeconds) {
              matureCount += 1;
              animal.stage = 'ADULT';
              animal.cycleElapsedSeconds = 0;
              animal.lifespanCyclesRemaining = spec.lifespanCycles;
            } else {
              animal.cycleElapsedSeconds = elapsed;
            }
          }
        }

        let penRemDt = dt * hungerMult;
        const newlyMaturedIds = new Set<string>();
        for (let ai = 0; ai < pen.animals.length; ai += 1) {
          if (pen.animals[ai]!.stage === 'BABY' && working[ai]!.stage === 'ADULT') {
            newlyMaturedIds.add(pen.animals[ai]!.id);
          }
        }

        for (let guard = 0; guard < 128 && penRemDt > 1e-7; guard += 1) {
          if (troughFeed < spec.feedPerCycle) break;

          const activeAdults = working.filter(
            (a) => !a.removed && a.stage === 'ADULT' && !newlyMaturedIds.has(a.id),
          );
          if (activeAdults.length === 0) break;

          const crateBlocksOngoing =
            ongoingUnits > 0 && computeBagUnitCount(stored) + ongoingUnits > maxLocalUnits;

          let minStep = penRemDt;
          let anyCanComplete = false;
          for (const a of activeAdults) {
            if (crateBlocksOngoing && a.cycleElapsedSeconds >= spec.cycleSeconds - 1e-7) {
              continue;
            }
            const rem = Math.max(0, spec.cycleSeconds - a.cycleElapsedSeconds);
            if (rem <= minStep + 1e-7) {
              minStep = Math.min(minStep, rem);
              anyCanComplete = true;
            }
          }

          const advance = Math.max(0, Math.min(penRemDt, minStep));
          if (advance > 0) {
            for (const a of activeAdults) {
              if (crateBlocksOngoing && a.cycleElapsedSeconds >= spec.cycleSeconds - 1e-7) {
                a.cycleElapsedSeconds = spec.cycleSeconds;
                continue;
              }
              a.cycleElapsedSeconds += advance;
            }
            penRemDt = Math.max(0, penRemDt - advance);
          }

          if (!anyCanComplete) break;

          let firedAny = false;
          for (const a of activeAdults) {
            if (a.removed || a.stage !== 'ADULT') continue;
            if (a.cycleElapsedSeconds + 1e-7 < spec.cycleSeconds) continue;
            if (troughFeed < spec.feedPerCycle) break;

            if (ongoingUnits > 0 && computeBagUnitCount(stored) + ongoingUnits > maxLocalUnits) {
              a.cycleElapsedSeconds = spec.cycleSeconds;
              continue;
            }

            firedAny = true;
            a.cycleElapsedSeconds = Math.max(0, a.cycleElapsedSeconds - spec.cycleSeconds);
            troughFeed -= spec.feedPerCycle;

            if (spec.ongoingYieldItem && spec.ongoingYieldQty > 0) {
              stored = addItemToBagUnclamped(
                stored,
                spec.ongoingYieldItem,
                spec.ongoingYieldQty,
              );
              earnedItems = addItemToBagUnclamped(
                earnedItems,
                spec.ongoingYieldItem,
                spec.ongoingYieldQty,
              );
              applyHungerEffortSeconds(LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS);
            }

            if (a.lifespanCyclesRemaining !== null) {
              a.lifespanCyclesRemaining -= 1;
              if (a.lifespanCyclesRemaining <= 0) {
                if (
                  spec.meatYieldItem &&
                  spec.meatYieldQty > 0 &&
                  matureCount > LIVESTOCK_BREEDING_GUARD_MIN_ADULTS &&
                  computeBagUnitCount(stored) + meatUnits <= maxLocalUnits
                ) {
                  stored = addItemToBagUnclamped(
                    stored,
                    spec.meatYieldItem,
                    spec.meatYieldQty,
                  );
                  earnedItems = addItemToBagUnclamped(
                    earnedItems,
                    spec.meatYieldItem,
                    spec.meatYieldQty,
                  );
                  applyHungerEffortSeconds(LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS);
                  matureCount -= 1;
                  a.removed = true;
                } else {
                  a.stage = 'READY_FOR_HARVEST';
                  a.lifespanCyclesRemaining = 0;
                  a.cycleElapsedSeconds = 0;
                }
              }
            }
          }

          if (!firedAny) break;
        }

        const nextAnimals: LivestockAnimal[] = [];
        for (let ai = 0; ai < working.length; ai += 1) {
          const a = working[ai]!;
          if (a.removed) continue;
          nextAnimals.push({
            id: a.id,
            species: a.species,
            stage: a.stage,
            cycleElapsedSeconds: a.cycleElapsedSeconds,
            lifespanCyclesRemaining: a.lifespanCyclesRemaining,
          });
        }

        commitTile(tileIdx, {
          ...tile,
          building: {
            ...b,
            storedItems: stored,
            livestock: {
              ...pen,
              troughFeed,
              animals: nextAnimals,
              breedCooldownRemainingSeconds: breedCd,
            },
          },
        });
        continue;
      }

      // 4E. 7 Unified Recipe-Queue Workshops (all recipes stay active down to 50% pace when Starving)
      if (isWorkshopBuildingType(b.type)) {
        const queue = b.craftQueue ?? [];
        if (queue.length === 0) continue;

        const maxLocalUnits = buildingMaxLocalUnits(b);
        let stored = b.storedItems;
        let remDt = dt;
        const mutQueue: CraftQueueSlot[] = [...queue];

        while (remDt > 1e-7 && mutQueue.length > 0) {
          const head = mutQueue[0]!;
          if (computeBagUnitCount(stored) >= maxLocalUnits) {
            break;
          }
          const rate = hungerMult;
          const neededRealSec = Math.max(0, (head.totalSeconds - head.elapsedSeconds) / rate);
          if (remDt + 1e-7 >= neededRealSec) {
            remDt = Math.max(0, remDt - neededRealSec);
            mutQueue.shift();
            stored = addItemToBagUnclamped(stored, head.outputItem, head.outputQty);
            earnedItems = addItemToBagUnclamped(
              earnedItems,
              head.outputItem,
              head.outputQty,
            );
            applyHungerEffortSeconds(workshopCraftEffortSeconds(b.type, head.totalSeconds));
          } else {
            mutQueue[0] = { ...head, elapsedSeconds: head.elapsedSeconds + remDt * rate };
            remDt = 0;
          }
        }

        const prog =
          mutQueue.length > 0 && mutQueue[0]!.totalSeconds > 0
            ? Math.min(1, mutQueue[0]!.elapsedSeconds / mutQueue[0]!.totalSeconds)
            : 0;

        commitTile(tileIdx, {
          ...tile,
          building: {
            ...b,
            storedItems: stored,
            craftQueue: mutQueue,
            productionProgress: prog,
          },
        });
      }
    }

    if (
      workingTiles !== null ||
      nextInventory !== cur.inventory ||
      nextSeedPouch !== cur.seedPouch ||
      harvestSerial !== (cur.harvestSerial ?? 0)
    ) {
      cur = {
        ...cur,
        ...(workingTiles !== null ? { tiles: workingTiles } : {}),
        inventory: nextInventory,
        seedPouch: nextSeedPouch,
        harvestSerial,
      };
    }

    // Expand frontier island map if Town Hall upgrade finished in this slice
    if (thExpandedTo !== null) {
      cur = { ...cur, ...expandTownMapForLevel(cur, thExpandedTo) };
      clearAllLegCaches();
      rebuildBuildingTileIndex(cur.tiles);
      treeLoopDirty = true;
      obsLoopDirty = true;
      pondLoopDirty = true;
    }

    // Recompute direct material caps, RPG Inventory slot cap & TH level ONLY when a building/TH completed!
    if (anyBuildingCompletedInSlice || thExpandedTo !== null) {
      cachedMaterialCaps = calculateCoreMaterialCaps(cur);
      cachedRpgSlotCap = calculateRpgInventorySlotCap(cur);
      cachedThLevel = getTownHallLevel(cur);
      cachedHungerInterval = Math.max(1, effectiveHungerEffortIntervalSeconds(cur));
      depotFlags = computeStorageDepotFlags(cur.tiles);
      cachedHasOperationalStaffedBarn = depotFlags.hasBarn;
      regrowthAtCap = false;
    }
    const materialCaps = cachedMaterialCaps;
    const rpgSlotCap = cachedRpgSlotCap;

    // 5. Step Authoritative Unit-Based Smart Haulers (zero hunger cost & never paused by hunger)
    if (simulateHaulers && storageTileIndices.length > 0) {
      const storageIds: string[] = [];
      for (let si = 0; si < storageTileIndices.length; si += 1) {
        const b = cur.tiles[storageTileIndices[si]!]!.building;
        if (
          b &&
          isBuildingOperational(b) &&
          b.assignedWorkers > 0 &&
          b.workerArrived !== false &&
          !options.pausedHaulerStorageIds?.has(b.id)
        ) {
          storageIds.push(b.id);
        }
      }
      if (storageIds.length > 0) {
      let haulerTiles: GridTile[] | null = null;
      const ensureHaulerTiles = (): GridTile[] => {
        if (haulerTiles === null) {
          haulerTiles = cur.tiles.slice();
          cur = { ...cur, tiles: haulerTiles };
        }
        return haulerTiles;
      };
      const depositCargoSafely = (
        cargo: ItemBag,
        seedCargo: SeedPouch | undefined,
        targetBuildingId: string,
        storageBuilding: PlacedBuilding,
        recordDropoffEvent: boolean,
      ): void => {
        let depositedBag: ItemBag = {};
        let depositedSeeds: SeedPouch = {};
        let depositedUnits = 0;
        let inv = cur.inventory;
        let pouch = cur.seedPouch;
        const undeposited: MutableItemBag = {};
        const undepositedSeeds: MutableSeedPouch = {};
        let hasUndeposited = false;
        let hasUndepositedSeeds = false;

        if (seedCargo) {
          for (const [sk, sv] of Object.entries(seedCargo)) {
            if (!isValidSeedItemId(sk) || !sv || sv <= 0) continue;
            const want = Math.floor(sv);
            const room = maxAddableToRpgInventory(
              pouch,
              inv,
              cachedThLevel,
              { kind: 'seed', seedId: sk },
              { explicitSlotCap: rpgSlotCap },
            );
            const added = Math.min(want, room);
            if (added > 0) {
              pouch = addSeedToPouch(pouch, sk, added);
              if (recordDropoffEvent) {
                depositedSeeds = addSeedToPouch(depositedSeeds, sk, added);
                depositedUnits += added;
              }
            }
            const leftover = want - added;
            if (leftover > 0) {
              undepositedSeeds[sk] = (undepositedSeeds[sk] ?? 0) + leftover;
              hasUndepositedSeeds = true;
            }
          }
        }

        for (const [k, v] of Object.entries(cargo)) {
          if (!isValidStorableItemId(k) || !v || v <= 0) continue;
          const want = Math.floor(v);
          let added = 0;
          if (isCoreMaterialId(k)) {
            const res = addCoreMaterialClamped(inv, materialCaps, k, want);
            inv = res.inventory;
            added = res.added;
          } else {
            const room = freeRoomForHaulerItem(
              cur,
              materialCaps,
              rpgSlotCap,
              cachedThLevel,
              k,
              inv,
              pouch,
            );
            added = Math.min(want, room);
            if (added > 0) {
              inv = addItemToBagUnclamped(inv, k, added);
            }
          }
          if (added > 0 && recordDropoffEvent) {
            depositedBag = addItemToBagUnclamped(depositedBag, k, added);
            depositedUnits += added;
          }
          const leftover = want - added;
          if (leftover > 0) {
            undeposited[k] = (undeposited[k] ?? 0) + leftover;
            hasUndeposited = true;
          }
        }

        cur = { ...cur, inventory: inv, seedPouch: pouch };
        if (hasUndeposited || hasUndepositedSeeds) {
          // Return any undeposited overflow back to source producer (or deposit unclamped if producer demolished)
          const srcIdx = tileIndexByBuildingId.get(targetBuildingId);
          const sourceTile = srcIdx !== undefined ? cur.tiles[srcIdx] : undefined;
          if (sourceTile?.building && srcIdx !== undefined) {
            let nextSrcSeeds = sourceTile.building.storedSeeds;
            if (hasUndepositedSeeds) {
              for (const [sk, sq] of Object.entries(undepositedSeeds)) {
                if (isValidSeedItemId(sk) && sq && sq > 0) {
                  nextSrcSeeds = addSeedToPouch(nextSrcSeeds, sk, sq);
                }
              }
            }
            const cleanSrcSeeds =
              nextSrcSeeds && Object.keys(nextSrcSeeds).length > 0
                ? nextSrcSeeds
                : undefined;
            ensureHaulerTiles()[srcIdx] = {
              ...sourceTile,
              building: {
                ...sourceTile.building,
                storedItems: hasUndeposited
                  ? addItemsToBagUnclamped(sourceTile.building.storedItems, undeposited)
                  : sourceTile.building.storedItems,
                storedSeeds: cleanSrcSeeds,
              },
            };
          } else {
            let fallbackInv = cur.inventory;
            let fallbackSeeds = cur.seedPouch;
            if (hasUndeposited) {
              fallbackInv = addItemsToBagUnclamped(fallbackInv, undeposited);
              if (recordDropoffEvent) {
                for (const [k, qty] of Object.entries(undeposited)) {
                  if (!isValidStorableItemId(k) || !qty || qty <= 0) continue;
                  depositedBag = addItemToBagUnclamped(depositedBag, k, qty);
                  depositedUnits += qty;
                }
              }
            }
            if (hasUndepositedSeeds) {
              for (const [sk, sq] of Object.entries(undepositedSeeds)) {
                if (!isValidSeedItemId(sk) || !sq || sq <= 0) continue;
                fallbackSeeds = addSeedToPouch(fallbackSeeds, sk, sq);
                if (recordDropoffEvent) {
                  depositedSeeds = addSeedToPouch(depositedSeeds, sk, sq);
                  depositedUnits += sq;
                }
              }
            }
            cur = { ...cur, inventory: fallbackInv, seedPouch: fallbackSeeds };
          }
        }

        if (recordDropoffEvent && depositedUnits > 0) {
          const hasDepositedSeeds = Object.keys(depositedSeeds).length > 0;
          haulerDropoffs.push({
            storageId: storageBuilding.id,
            row: storageBuilding.row,
            col: storageBuilding.col,
            items: depositedBag,
            ...(hasDepositedSeeds ? { seeds: depositedSeeds } : {}),
            totalUnits: depositedUnits,
          });
        }
      };

      if (fastOffline) {
        let fastBarnUsedSlots = -1;
        for (const sid of storageIds) {
          const sTileIdx = tileIndexByBuildingId.get(sid);
          if (sTileIdx === undefined) continue;
          const sTile = cur.tiles[sTileIdx];
          const sb = sTile?.building;
          if (!sTile || !sb) continue;
          const depot = storageDepotForBuildingType(sb.type);
          if (!depot) continue;

          if (sb.haulerTrip != null) {
            if (sb.haulerTrip.phase === 'TO_DROPOFF') {
              depositCargoSafely(
                sb.haulerTrip.cargo,
                sb.haulerTrip.seedCargo,
                sb.haulerTrip.targetBuildingId,
                sb,
                false,
              );
              fastBarnUsedSlots = -1;
            }
            const curSTile = cur.tiles[sTileIdx]!;
            if (curSTile.building) {
              ensureHaulerTiles()[sTileIdx] = {
                ...curSTile,
                building: { ...curSTile.building, haulerTrip: null },
              };
            }
          }

          if (
            sb.type === 'WOOD_STORAGE' &&
            getItemCount(cur.inventory, 'WOOD') >= materialCaps.WOOD &&
            getItemCount(cur.inventory, 'MILLED_LUMBER') >= materialCaps.MILLED_LUMBER
          ) {
            continue;
          }
          if (
            sb.type === 'STONE_STORAGE' &&
            getItemCount(cur.inventory, 'STONE') >= materialCaps.STONE &&
            getItemCount(cur.inventory, 'CUT_STONE') >= materialCaps.CUT_STONE
          ) {
            continue;
          }

          const carryCap = haulerCarryUnitsForBuilding(sb.type, sb.level);
          let remainingBudget = Math.max(carryCap, Math.ceil((dt / 18) * carryCap));
          for (let iter = 0; iter < 32 && remainingBudget > 0; iter += 1) {
            if (depot === 'GRANARY_BARN' && fastBarnUsedSlots < 0) {
              fastBarnUsedSlots = countUsedRpgInventorySlots(cur.seedPouch, cur.inventory);
            }
            const target = findBestHaulerTarget(
              cur,
              depot,
              EMPTY_STRING_SET,
              materialCaps,
              rpgSlotCap,
              cachedThLevel,
              depot === 'GRANARY_BARN' ? fastBarnUsedSlots : 0,
              collectibleTileIndices,
            );
            if (!target) break;
            const tIdx = tileIndexByBuildingId.get(target.id);
            const targetTile = tIdx !== undefined ? cur.tiles[tIdx] : undefined;
            const tb = targetTile?.building;
            if (!targetTile || !tb || tIdx === undefined) break;

            const loaded = greedyLoadHaulerCargo(
              cur,
              tb.storedItems,
              tb.storedSeeds,
              depot,
              remainingBudget,
              materialCaps,
              rpgSlotCap,
              cachedThLevel,
            );
            if (loaded.totalUnits <= 0) break;
            ensureHaulerTiles()[tIdx] = {
              ...targetTile,
              building: {
                ...tb,
                storedItems: loaded.remainingStored,
                storedSeeds: loaded.remainingSeeds,
              },
            };
            depositCargoSafely(loaded.cargo, loaded.seedCargo, tb.id, sb, false);
            if (depot === 'GRANARY_BARN') fastBarnUsedSlots = -1;
            remainingBudget -= loaded.totalUnits;
          }
        }

        // Clamp any continuously-hauled raw producer crate back to `maxLocalUnits` if town storage
        // filled mid-slice so no producer crate ever exceeds its physical local capacity.
        if (hasActiveWoodHaulerWithRoom || hasActiveStoneHaulerWithRoom) {
          for (let ri = 0; ri < rawProducerTileIndices.length; ri += 1) {
            const i = rawProducerTileIndices[ri]!;
            const t = cur.tiles[i]!;
            const rb = t.building;
            if (!rb) continue;
            const maxUnits = buildingMaxLocalUnits(rb);
            const curUnits = computeBagUnitCount(rb.storedItems);
            if (curUnits >= maxUnits) {
              const item = BUILDING_DEFINITIONS[rb.type].blueprint.producesItem!;
              const excess = Math.max(0, curUnits - maxUnits);
              const clampedStored =
                excess > 0 ? { [item]: maxUnits } : rb.storedItems;
              if (excess > 0) {
                const prevEarned = getItemCount(earnedItems, item);
                const nextEarnedQty = Math.max(0, prevEarned - excess);
                const nextEarned: MutableItemBag = { ...earnedItems };
                if (nextEarnedQty > 0) nextEarned[item] = nextEarnedQty;
                else delete nextEarned[item];
                earnedItems = nextEarned;
              }
              if (excess > 0 || rb.cycleSecondsElapsed !== 0 || rb.productionProgress !== 0) {
                ensureHaulerTiles()[i] = {
                  ...t,
                  building: {
                    ...rb,
                    storedItems: clampedStored,
                    cycleSecondsElapsed: 0,
                    productionProgress: 0,
                  },
                };
              }
            }
          }
        }
      } else {
        const reservedTargets = new Set<string>();
        for (let si = 0; si < storageTileIndices.length; si += 1) {
          const b = cur.tiles[storageTileIndices[si]!]!.building;
          if (
            b &&
            isBuildingOperational(b) &&
            b.assignedWorkers > 0 &&
            b.haulerTrip?.targetBuildingId
          ) {
            reservedTargets.add(b.haulerTrip.targetBuildingId);
          }
        }
        let onlineBarnUsedSlots = -1;

        for (const sid of storageIds) {
          const sTileIdx = tileIndexByBuildingId.get(sid);
          if (sTileIdx === undefined) continue;
          const sTile = cur.tiles[sTileIdx];
          const sb = sTile?.building;
          if (!sTile || !sb) continue;
          const depot = storageDepotForBuildingType(sb.type);
          if (!depot) continue;
          const carryCap = haulerCarryUnitsForBuilding(sb.type, sb.level);

          let trip: HaulerTripState | null = sb.haulerTrip ?? null;
          let remDt = preReadyHaulerDepots.has(sid) ? dt : 0;

          for (let iter = 0; iter < 16; iter += 1) {
            if (!trip) {
              if (depot === 'GRANARY_BARN' && onlineBarnUsedSlots < 0) {
                onlineBarnUsedSlots = countUsedRpgInventorySlots(cur.seedPouch, cur.inventory);
              }
              const target = findBestHaulerTarget(
                cur,
                depot,
                reservedTargets,
                materialCaps,
                rpgSlotCap,
                cachedThLevel,
                depot === 'GRANARY_BARN' ? onlineBarnUsedSlots : 0,
                collectibleTileIndices,
              );
              if (!target) break;
              const outDur = getCachedHaulerLegDuration(cur, sb, target, false);
              reservedTargets.add(target.id);
              trip = {
                phase: 'TO_PRODUCER',
                targetBuildingId: target.id,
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
              const targetTile = tIdx !== undefined ? cur.tiles[tIdx] : undefined;
              const tb = targetTile?.building;
              if (!targetTile || !tb || tIdx === undefined) {
                reservedTargets.delete(trip.targetBuildingId);
                trip = null;
                continue;
              }
              const loaded = greedyLoadHaulerCargo(
                cur,
                tb.storedItems,
                tb.storedSeeds,
                depot,
                carryCap,
                materialCaps,
                rpgSlotCap,
                cachedThLevel,
              );
              if (loaded.totalUnits <= 0) {
                reservedTargets.delete(trip.targetBuildingId);
                trip = null;
                break;
              }
              ensureHaulerTiles()[tIdx] = {
                ...targetTile,
                building: {
                  ...tb,
                  storedItems: loaded.remainingStored,
                  storedSeeds: loaded.remainingSeeds,
                },
              };
              const returnDur = getCachedHaulerLegDuration(cur, sb, tb, true);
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
              depositCargoSafely(
                trip.cargo,
                trip.seedCargo,
                trip.targetBuildingId,
                sb,
                true,
              );
              onlineBarnUsedSlots = -1;
              reservedTargets.delete(trip.targetBuildingId);
              trip = null;
            }
          }

          const latestSTile = cur.tiles[sTileIdx]!;
          if (latestSTile.building && latestSTile.building.haulerTrip !== trip) {
            ensureHaulerTiles()[sTileIdx] = {
              ...latestSTile,
              building: { ...latestSTile.building, haulerTrip: trip },
            };
          }
        }
      }
      }
    }

    // 6. Step Wilderness Trees (Growth + Chopping), Ground Obstacles & Ponds (Fish Regen + Cooldown + Filling)
    // Structural sharing + dirty flags: skip full scans when no entity needs ticking.
    let nextTrees: WildTree[] | null = null;
    if (treeLoopDirty || hasActiveTreeWork) {
      let anyTreeWork = false;
      for (let i = 0; i < cur.wildTrees.length; i += 1) {
        const tree = cur.wildTrees[i]!;
        if (tree.clearingJob) {
          anyTreeWork = true;
          const arrived = tree.clearingJob.workerArrived || autoArrive;
          if (!arrived) {
            if (nextTrees !== null) nextTrees.push(tree);
            continue;
          }
          const rem = tree.clearingJob.remainingSeconds - dt * hungerMult;
          if (nextTrees === null) nextTrees = cur.wildTrees.slice(0, i);
          if (rem > 1e-7) {
            nextTrees.push({
              ...tree,
              clearingJob: { ...tree.clearingJob, workerArrived: true, remainingSeconds: rem },
            });
          } else {
            const spec = TREE_STAGE_SPECS[tree.stage];
            const res = addCoreMaterialClamped(
              cur.inventory,
              materialCaps,
              'WOOD',
              spec.woodYield,
            );
            cur = { ...cur, inventory: res.inventory };
            earnedItems = addItemToBagUnclamped(earnedItems, 'WOOD', res.added);
            applyRationPointCost(spec.pantryRationCost);
          }
          continue;
        }

        const spec = TREE_STAGE_SPECS[tree.stage];
        if (spec.nextStage && spec.growthToNextSeconds) {
          anyTreeWork = true;
          if (nextTrees === null) nextTrees = cur.wildTrees.slice(0, i);
          const g = tree.growthSecondsElapsed + dt;
          if (g >= spec.growthToNextSeconds) {
            nextTrees.push({
              ...tree,
              stage: spec.nextStage,
              growthSecondsElapsed: g - spec.growthToNextSeconds,
            });
          } else {
            nextTrees.push({ ...tree, growthSecondsElapsed: g });
          }
        } else if (nextTrees !== null) {
          nextTrees.push(tree);
        }
      }
      hasActiveTreeWork = anyTreeWork;
      treeLoopDirty = false;
    }

    let nextObstacles: GroundObstacle[] | null = null;
    if (obsLoopDirty || hasActiveObsWork) {
      let anyObsWork = false;
      for (let i = 0; i < cur.groundObstacles.length; i += 1) {
        const obs = cur.groundObstacles[i]!;
        if (!obs.clearingJob) {
          if (nextObstacles !== null) nextObstacles.push(obs);
          continue;
        }
        anyObsWork = true;
        const arrived = obs.clearingJob.workerArrived || autoArrive;
        if (!arrived) {
          if (nextObstacles !== null) nextObstacles.push(obs);
          continue;
        }
        if (nextObstacles === null) nextObstacles = cur.groundObstacles.slice(0, i);
        const rem = obs.clearingJob.remainingSeconds - dt * hungerMult;
        if (rem > 1e-7) {
          nextObstacles.push({
            ...obs,
            clearingJob: { ...obs.clearingJob, workerArrived: true, remainingSeconds: rem },
          });
        } else {
          const spec = GROUND_OBSTACLE_SPECS[obs.kind];
          const res = addCoreMaterialClamped(
            cur.inventory,
            materialCaps,
            spec.yieldItem,
            spec.yieldAmount,
          );
          cur = { ...cur, inventory: res.inventory };
          earnedItems = addItemToBagUnclamped(earnedItems, spec.yieldItem, res.added);
          applyRationPointCost(spec.pantryRationCost);
        }
      }
      hasActiveObsWork = anyObsWork;
      obsLoopDirty = false;
    }

    let nextPonds: NaturalPond[] | null = null;
    if (pondLoopDirty || hasActivePondWork) {
      let anyPondWork = false;
      for (let i = 0; i < cur.ponds.length; i += 1) {
        const pond = cur.ponds[i]!;
        if (pond.clearingJob) {
          anyPondWork = true;
          const arrived = pond.clearingJob.workerArrived || autoArrive;
          if (!arrived) {
            if (nextPonds !== null) nextPonds.push(pond);
            continue;
          }
          if (nextPonds === null) nextPonds = cur.ponds.slice(0, i);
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
          if (nextPonds === null) nextPonds = cur.ponds.slice(0, i);
          nextPonds.push({
            ...pond,
            fishAvailable: fish,
            fishRegenElapsedSeconds: regen,
            fishingCooldownRemainingSeconds: cd,
          });
        }
      }
      hasActivePondWork = anyPondWork;
      pondLoopDirty = false;
    }

    const finalTrees = nextTrees ?? cur.wildTrees;
    const finalObstacles = nextObstacles ?? cur.groundObstacles;
    const finalPonds = nextPonds ?? cur.ponds;
    if (
      finalTrees.length !== cur.wildTrees.length ||
      finalObstacles.length !== cur.groundObstacles.length ||
      finalPonds.length !== cur.ponds.length
    ) {
      clearAllLegCaches();
      regrowthAtCap = false;
    }

    cur = {
      ...cur,
      pantryRations: Math.max(0, Math.min(MAX_WELL_FED_TOWN_FOOD_RATIONS, slicePantry)),
      foodConsumptionRemainderSeconds: foodRem,
      ...(nextTrees !== null ? { wildTrees: finalTrees } : {}),
      ...(nextObstacles !== null ? { groundObstacles: finalObstacles } : {}),
      ...(nextPonds !== null ? { ponds: finalPonds } : {}),
    };

    // 7. Passive wilderness regrowth (Sapling trees + rocks/brush; ponds never respawn) & Nature Find spawns
    let regrowthRem = cur.regrowthRemainderSeconds + dt;
    let regrowthRolls = cur.regrowthRollCount;
    if (regrowthAtCap && regrowthRem >= TREE_REGROWTH_INTERVAL_SECONDS) {
      const skippedRegrowth = Math.floor(regrowthRem / TREE_REGROWTH_INTERVAL_SECONDS);
      regrowthRem -= skippedRegrowth * TREE_REGROWTH_INTERVAL_SECONDS;
      regrowthRolls += skippedRegrowth;
    }
    while (regrowthRem >= TREE_REGROWTH_INTERVAL_SECONDS) {
      regrowthRem -= TREE_REGROWTH_INTERVAL_SECONDS;
      if (regrowthAtCap) {
        regrowthRolls += 1;
        continue;
      }
      const regrown = rollOutskirtsNaturalRegrowth({
        ...cur,
        regrowthRollCount: regrowthRolls,
      });
      regrowthRolls += 1;
      if (!regrown) {
        regrowthAtCap = true;
      } else if (regrown.kind === 'tree') {
        cur = { ...cur, wildTrees: [...cur.wildTrees, regrown.tree] };
        treeLoopDirty = true;
        invalidateLegCachesAtFootprint(regrown.tree.microRow, regrown.tree.microCol, 3);
      } else if (regrown.kind === 'obstacle') {
        cur = { ...cur, groundObstacles: [...cur.groundObstacles, regrown.obstacle] };
        obsLoopDirty = true;
        invalidateLegCachesAtFootprint(
          regrown.obstacle.microRow,
          regrown.obstacle.microCol,
          GROUND_OBSTACLE_SPECS[regrown.obstacle.kind].footprintSize,
        );
      }
    }

    let nfRem = (cur.natureFindRemainderSeconds ?? 0) + dt;
    let nfRolls = cur.natureFindRollCount ?? 0;
    if (
      (cur.natureFinds?.length ?? 0) >= MAX_ACTIVE_NATURE_FINDS &&
      nfRem >= NATURE_FIND_SPAWN_INTERVAL_SECONDS
    ) {
      const skippedNf = Math.floor(nfRem / NATURE_FIND_SPAWN_INTERVAL_SECONDS);
      nfRem -= skippedNf * NATURE_FIND_SPAWN_INTERVAL_SECONDS;
      nfRolls += skippedNf;
    }
    while (nfRem >= NATURE_FIND_SPAWN_INTERVAL_SECONDS) {
      nfRem -= NATURE_FIND_SPAWN_INTERVAL_SECONDS;
      if ((cur.natureFinds?.length ?? 0) < MAX_ACTIVE_NATURE_FINDS) {
        const spawned = rollNatureFindSpawn({ ...cur, natureFindRollCount: nfRolls });
        if (spawned) {
          cur = { ...cur, natureFinds: [...(cur.natureFinds ?? []), spawned] };
        }
      }
      nfRolls += 1;
    }

    cur = {
      ...cur,
      regrowthRemainderSeconds: regrowthRem,
      regrowthRollCount: regrowthRolls,
      natureFindRemainderSeconds: nfRem,
      natureFindRollCount: nfRolls,
    };

    // 8. Step Traveling Merchant using up-to-date Town Hall Level & lazy Dawn/re-roll town context
    // When more than one full 45m day/night cycle still lies ahead, an upcoming nightfall is guaranteed
    // to clear today's Seed Wagon anyway — skip rolling throwaway intermediate days.
    if (remainingSec > FULL_DAY_NIGHT_CYCLE_SECONDS + 1) {
      cur = {
        ...cur,
        travelingMerchant: null,
        merchantLastRolledDay: Math.max(cur.merchantLastRolledDay ?? 0, cur.dayNumber),
      };
    } else {
      const curMerch = cur.travelingMerchant;
      const normWc = normalizeCycleSeconds(cur.worldClockSeconds);
      const needsMerchantTownCtx =
        normWc < DAY_DURATION_SECONDS &&
        ((!curMerch && (cur.merchantLastRolledDay ?? 0) < cur.dayNumber) ||
          (curMerch != null && curMerch.visitDayNumber !== cur.dayNumber) ||
          anyBuildingCompletedInSlice ||
          thExpandedTo !== null);
      const merch = stepTravelingMerchantForClock({
        currentMerchant: curMerch,
        lastRolledDay: cur.merchantLastRolledDay,
        worldSeed: cur.worldSeed,
        dayNumber: cur.dayNumber,
        worldClockSeconds: cur.worldClockSeconds,
        townHallLevel: cachedThLevel,
        ...(needsMerchantTownCtx ? { townContext: extractMerchantTownContext(cur) } : {}),
      });
      cur = {
        ...cur,
        travelingMerchant: merch.travelingMerchant,
        merchantLastRolledDay: merch.merchantLastRolledDay,
      };
    }
  }

  cur = { ...cur, totalTicks: cur.totalTicks + 1 };

  const offlineReport: OfflineEarningsReport | undefined =
    elapsedMillis >= OFFLINE_WINDOW_THRESHOLD_MS
      ? {
          offlineMillis: elapsedMillis,
          simulatedMillis: elapsedMillis,
          earnedItems,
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
        const spec = LIVESTOCK_SPECS[nextB.livestock.species];
        nextB = {
          ...nextB,
          livestock: {
            ...nextB.livestock,
            breedCooldownRemainingSeconds: 0,
            animals: nextB.livestock.animals.map((a) =>
              a.stage === 'BABY'
                ? {
                    ...a,
                    stage: 'ADULT' as const,
                    cycleElapsedSeconds: 0,
                    lifespanCyclesRemaining: spec.lifespanCycles,
                  }
                : a,
            ),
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
