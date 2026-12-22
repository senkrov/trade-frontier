import { generateTravelingMerchantVisit } from './activePlay';
import {
  BUILDING_DEFINITIONS,
  DAY_DURATION_SECONDS,
  DEFAULT_START_WORLD_CLOCK_SECONDS,
  DEFAULT_WORLD_SEED,
  GROUND_OBSTACLE_SPECS,
  MAX_MERCHANT_BATCHES_PER_DAY,
  MAX_TOWN_FOOD_RATIONS,
  MAX_TOWN_HALL_LEVEL,
  MAX_WELL_FED_TOWN_FOOD_RATIONS,
  MERCHANT_MAX_OFFERS,
  MIN_HAULER_LEG_SECONDS,
  NATURE_FIND_SPECS,
  PATH_DEFINITIONS,
  POND_MAX_FISH,
  STARTING_PANTRY_RATIONS,
  TREE_SPECIES_LIST,
  TREE_STAGE_SPECS,
  effectiveHungerEffortIntervalSeconds,
  isLivestockBuildingType,
  isRotatableBuilding,
  isStorageBuildingType,
  isWorkshopBuildingType,
  maxWorkersForBuildingLevel,
  residentCapacityForBuilding,
} from './constants';
import {
  FARM_WATER_BUCKET_AMOUNT,
  createEmptyFarmBeds,
  expandFarmBedsForLevel,
  farmMaxWaterForLevel,
  type FarmBedState,
} from './farming';
import {
  RETIRED_ARTISAN_CRAFT_REFUNDS,
  addItemToBagUnclamped,
  computeBagUnitCount,
  isRetiredArtisanCraftId,
  isValidSeedItemId,
  isValidStorableItemId,
  type ItemBag,
  type MutableItemBag,
  type MutableSeedPouch,
  type SeedItemId,
  type SeedPouch,
  type StorableItemId,
} from './items';
import { migrateLegacyStateToV5 } from './legacyMigration';
import {
  LIVESTOCK_SPECS,
  createInitialLivestockPen,
  type LivestockPenState,
} from './livestock';
import {
  DEFAULT_STANDING_RECIPE_BY_WORKSHOP,
  WORKSHOP_RECIPES,
  isValidWorkshopRecipeId,
  type WorkshopBuildingType,
  type WorkshopRecipeId,
} from './recipes';
import { ensureTownWellPresent, reconcileExcessAssignedWorkers } from './simulation';
import { normalizeCycleSeconds } from './worldClock';
import {
  CURRENT_SAVE_VERSION,
  type BuildingType,
  type CharterBoardState,
  type CharterOrder,
  type CharterOrderSlotKind,
  type CraftQueueSlot,
  type GridCoord,
  type GroundObstacleKind,
  type HaulerTripState,
  type NatureFind,
  type NatureFindKind,
  type PathType,
  type PlacedBuilding,
  type PondShapeProfile,
  type SouthGateSide,
  type TownState,
  type TravelingMerchantOffer,
  type TravelingMerchantState,
  type TreeGrowthStage,
  type TreeSpecies,
  type WaterFetchTripState,
} from './types';

export function serializeTownEnvelopeFromStateJson(
  stateJson: string,
  savedAtMillis = Date.now(),
): string {
  return `{"saveVersion":${CURRENT_SAVE_VERSION},"savedAtMillis":${savedAtMillis},"state":${stateJson}}`;
}

export function serializeTownState(
  state: TownState,
  savedAtMillis = Date.now(),
): string {
  return serializeTownEnvelopeFromStateJson(JSON.stringify(state), savedAtMillis);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNonNeg(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isFinitePos(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isValidBuildingType(value: unknown): value is BuildingType {
  return typeof value === 'string' && Object.hasOwn(BUILDING_DEFINITIONS, value);
}

function isValidPathType(value: unknown): value is PathType {
  return typeof value === 'string' && Object.hasOwn(PATH_DEFINITIONS, value);
}

function isValidTreeSpecies(value: unknown): value is TreeSpecies {
  return (
    typeof value === 'string' &&
    (TREE_SPECIES_LIST as readonly string[]).includes(value)
  );
}

function isValidTreeStage(value: unknown): value is TreeGrowthStage {
  return typeof value === 'string' && Object.hasOwn(TREE_STAGE_SPECS, value);
}

function isValidGroundObstacleKind(value: unknown): value is GroundObstacleKind {
  return typeof value === 'string' && Object.hasOwn(GROUND_OBSTACLE_SPECS, value);
}

function parseItemBag(raw: unknown): ItemBag {
  if (!isRecord(raw)) return {};
  const bag: MutableItemBag = {};
  for (const k in raw) {
    if (!Object.hasOwn(raw, k)) continue;
    const v = raw[k];
    if (!isFiniteNonNeg(v)) continue;
    const n = Math.floor(v);
    if (n <= 0) continue;
    if (isValidStorableItemId(k)) {
      bag[k] = (bag[k] ?? 0) + n;
    } else if (isRetiredArtisanCraftId(k)) {
      // Lossless v5->v6 & v6->v7 migration: convert retired items back into base materials
      const refund = RETIRED_ARTISAN_CRAFT_REFUNDS[k];
      if (refund) {
        for (const rk in refund) {
          if (!Object.hasOwn(refund, rk)) continue;
          const rq = refund[rk as StorableItemId];
          if (rq && rq > 0 && isValidStorableItemId(rk)) {
            bag[rk] = (bag[rk] ?? 0) + rq * n;
          }
        }
      }
    }
  }
  return bag;
}

function parseSeedPouch(raw: unknown): SeedPouch {
  if (!isRecord(raw)) return {};
  const pouch: MutableSeedPouch = {};
  for (const k in raw) {
    if (!Object.hasOwn(raw, k)) continue;
    const v = raw[k];
    if (isValidSeedItemId(k) && isFiniteNonNeg(v)) {
      const n = Math.floor(v);
      if (n > 0) pouch[k] = n;
    }
  }
  return pouch;
}

function parseFarmBeds(raw: unknown, level: number): readonly FarmBedState[] {
  if (!Array.isArray(raw)) return createEmptyFarmBeds(level);
  const parsed: FarmBedState[] = [];
  for (const item of raw) {
    if (!isRecord(item) || !isFiniteNonNeg(item.bedIndex)) continue;
    const rawSeedId = isValidSeedItemId(item.seedId) ? item.seedId : null;
    const rawTotal = rawSeedId && isFinitePos(item.totalSeconds) ? item.totalSeconds : 0;
    const seedId = rawSeedId && rawTotal > 0 ? rawSeedId : null;
    const totalSeconds = seedId ? rawTotal : 0;
    const elapsedSeconds =
      seedId && isFiniteNonNeg(item.elapsedSeconds)
        ? Math.min(totalSeconds, item.elapsedSeconds)
        : 0;
    const lastSeedId = isValidSeedItemId(item.lastSeedId)
      ? item.lastSeedId
      : seedId;
    parsed.push({
      bedIndex: Math.floor(item.bedIndex),
      seedId,
      elapsedSeconds,
      totalSeconds,
      ...(lastSeedId ? { lastSeedId } : {}),
    });
  }
  return expandFarmBedsForLevel(parsed, level);
}

function parseLivestockPen(
  raw: unknown,
  fallbackSpecies: LivestockPenState['species'],
): {
  readonly pen: LivestockPenState;
  readonly refundedWheat: number;
} {
  if (!isRecord(raw)) {
    return { pen: createInitialLivestockPen(fallbackSpecies), refundedWheat: 0 };
  }
  const species = fallbackSpecies;
  const spec = LIVESTOCK_SPECS[species];
  // Lossless v6 -> v7 migration: refund legacy manual troughFeed back into WHEAT (2 WHEAT / ANIMAL_FEED)
  const legacyTrough = isFiniteNonNeg(raw.troughFeed) ? Math.floor(raw.troughFeed) : 0;
  const refundedWheat = legacyTrough > 0 ? legacyTrough * 2 : 0;
  const hasNewTimer =
    typeof raw.yieldCycleCounter === 'number' ||
    typeof raw.cycleSecondsElapsed === 'number';
  const cycleSecondsElapsed =
    hasNewTimer && isFiniteNonNeg(raw.cycleSecondsElapsed)
      ? Math.min(spec.cycleSeconds, raw.cycleSecondsElapsed)
      : 0;
  const yieldCycleCounter =
    hasNewTimer && isFiniteNonNeg(raw.yieldCycleCounter)
      ? Math.floor(raw.yieldCycleCounter)
      : 0;
  return {
    pen: {
      species,
      cycleSecondsElapsed,
      yieldCycleCounter,
    },
    refundedWheat,
  };
}

function parseCharterBoard(raw: unknown): CharterBoardState | null {
  if (!isRecord(raw) || !Array.isArray(raw.orders)) return null;
  if (!isFiniteNonNeg(raw.rotationIndex) || !isFinitePos(raw.townHallLevel)) return null;
  const orders: CharterOrder[] = [];
  for (const ro of raw.orders) {
    if (!isRecord(ro) || typeof ro.id !== 'string' || !ro.id) continue;
    const slotIndex =
      ro.slotIndex === 0 || ro.slotIndex === 1 || ro.slotIndex === 2
        ? ro.slotIndex
        : null;
    const kind: CharterOrderSlotKind | null =
      ro.kind === 'SURPLUS_FREIGHT' ||
      ro.kind === 'PROVISION_CRATE' ||
      ro.kind === 'GRAND_CHARTER'
        ? ro.kind
        : null;
    if (slotIndex === null || kind === null) continue;
    const rewardRaw = isRecord(ro.reward) ? ro.reward : {};
    const rewardItems = parseItemBag(rewardRaw.items);
    const rewardSeeds = parseSeedPouch(rewardRaw.seeds);
    const charterSeals = isFiniteNonNeg(rewardRaw.charterSeals)
      ? Math.floor(rewardRaw.charterSeals)
      : 0;
    orders.push({
      id: ro.id,
      slotIndex,
      kind,
      title: typeof ro.title === 'string' && ro.title ? ro.title : 'Charter Order',
      cost: parseItemBag(ro.cost),
      reward: {
        ...(Object.keys(rewardItems).length > 0 ? { items: rewardItems } : {}),
        ...(Object.keys(rewardSeeds).length > 0 ? { seeds: rewardSeeds } : {}),
        ...(charterSeals > 0 ? { charterSeals } : {}),
      },
      claimed: Boolean(ro.claimed),
    });
  }
  return {
    rotationIndex: Math.floor(raw.rotationIndex),
    townHallLevel: Math.min(MAX_TOWN_HALL_LEVEL, Math.max(1, Math.floor(raw.townHallLevel))),
    orders,
  };
}

function parseCraftQueue(
  raw: unknown,
  buildingType: WorkshopBuildingType,
): {
  readonly slots: readonly CraftQueueSlot[];
  readonly maxSlotSerial: number;
  readonly refundedInputs: ItemBag;
} {
  if (!Array.isArray(raw)) {
    return { slots: [], maxSlotSerial: 0, refundedInputs: {} };
  }
  const slots: CraftQueueSlot[] = [];
  let maxSlotSerial = 0;
  let refundedInputs: ItemBag = {};

  for (const s of raw) {
    if (!isRecord(s)) continue;
    if (!isValidWorkshopRecipeId(s.recipeId)) {
      // Lossless v5 -> v6 migration: refund paid inputs for any retired artisan craft recipe
      const paid = parseItemBag(s.paidInputs);
      for (const [k, v] of Object.entries(paid)) {
        if (v && v > 0) {
          refundedInputs = addItemToBagUnclamped(refundedInputs, k as StorableItemId, v);
        }
      }
      continue;
    }
    const recipe = WORKSHOP_RECIPES[s.recipeId];
    if (recipe.workshop !== buildingType) continue;
    const outputItem = recipe.outputItem;
    const outputQty = isFinitePos(s.outputQty) ? Math.floor(s.outputQty) : 1;
    const totalSeconds = isFinitePos(s.totalSeconds) ? s.totalSeconds : recipe.craftSeconds;
    const id = typeof s.id === 'string' && s.id.length > 0 ? s.id : undefined;
    if (id) {
      const m = /_(\d+)$/.exec(id);
      if (m) maxSlotSerial = Math.max(maxSlotSerial, Number(m[1]));
    }
    slots.push({
      ...(id ? { id } : {}),
      recipeId: s.recipeId,
      batchCount: isFinitePos(s.batchCount) ? Math.floor(s.batchCount) : 1,
      outputItem,
      outputQty,
      paidInputs: parseItemBag(s.paidInputs),
      elapsedSeconds: isFiniteNonNeg(s.elapsedSeconds)
        ? Math.min(totalSeconds, s.elapsedSeconds)
        : 0,
      totalSeconds,
    });
  }
  return { slots, maxSlotSerial, refundedInputs };
}

function parseHaulerTrip(raw: unknown): HaulerTripState | null {
  if (!isRecord(raw)) return null;
  const phase = raw.phase;
  if (phase !== 'TO_PRODUCER' && phase !== 'TO_DROPOFF') return null;
  if (typeof raw.targetBuildingId !== 'string' || !raw.targetBuildingId) return null;
  const cargo = parseItemBag(raw.cargo);
  const seedCargo = parseSeedPouch(raw.seedCargo);
  let seedCargoUnits = 0;
  for (const v of Object.values(seedCargo)) {
    if (typeof v === 'number' && v > 0) seedCargoUnits += Math.floor(v);
  }
  const actualCargoUnits = computeBagUnitCount(cargo) + seedCargoUnits;
  if (phase === 'TO_DROPOFF' && actualCargoUnits <= 0) return null;
  const legTotalSeconds = isFiniteNonNeg(raw.legTotalSeconds)
    ? Math.max(MIN_HAULER_LEG_SECONDS, raw.legTotalSeconds)
    : MIN_HAULER_LEG_SECONDS;
  const legElapsedSeconds = isFiniteNonNeg(raw.legElapsedSeconds)
    ? Math.min(legTotalSeconds, raw.legElapsedSeconds)
    : 0;
  return {
    phase,
    targetBuildingId: raw.targetBuildingId,
    cargo: phase === 'TO_DROPOFF' ? cargo : {},
    ...(phase === 'TO_DROPOFF' && seedCargoUnits > 0 ? { seedCargo } : {}),
    carryUnits: phase === 'TO_DROPOFF' ? actualCargoUnits : 0,
    legElapsedSeconds,
    legTotalSeconds,
  };
}

function parseWaterFetchTrip(
  raw: unknown,
  assignedWorkers: number,
): WaterFetchTripState | null {
  if (!isRecord(raw) || assignedWorkers <= 0) return null;
  const phase = raw.phase;
  if (phase !== 'TO_WELL' && phase !== 'TO_FARM') return null;
  if (typeof raw.wellBuildingId !== 'string' || !raw.wellBuildingId) return null;
  const workerSlotIndex: 0 | 1 =
    assignedWorkers >= 2 && raw.workerSlotIndex === 1 ? 1 : 0;
  const waterAmount = isFinitePos(raw.waterAmount)
    ? Math.floor(raw.waterAmount)
    : FARM_WATER_BUCKET_AMOUNT;
  const legTotalSeconds = isFiniteNonNeg(raw.legTotalSeconds)
    ? Math.max(MIN_HAULER_LEG_SECONDS, raw.legTotalSeconds)
    : MIN_HAULER_LEG_SECONDS;
  const legElapsedSeconds = isFiniteNonNeg(raw.legElapsedSeconds)
    ? Math.min(legTotalSeconds, raw.legElapsedSeconds)
    : 0;
  return {
    phase,
    workerSlotIndex,
    wellBuildingId: raw.wellBuildingId,
    waterAmount,
    legElapsedSeconds,
    legTotalSeconds,
  };
}

function parsePondShape(raw: unknown): PondShapeProfile | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    typeof raw.centerX !== 'number' ||
    !Number.isFinite(raw.centerX) ||
    typeof raw.centerZ !== 'number' ||
    !Number.isFinite(raw.centerZ) ||
    !isFinitePos(raw.baseRadius) ||
    !isFinitePos(raw.aspect) ||
    typeof raw.rotation !== 'number' ||
    !Number.isFinite(raw.rotation) ||
    typeof raw.shapeSeed !== 'number' ||
    !Number.isFinite(raw.shapeSeed)
  ) {
    return undefined;
  }
  return {
    centerX: raw.centerX,
    centerZ: raw.centerZ,
    baseRadius: raw.baseRadius,
    aspect: raw.aspect,
    rotation: raw.rotation,
    shapeSeed: raw.shapeSeed,
  };
}

function parseTravelingMerchant(raw: unknown): TravelingMerchantState | null {
  if (!isRecord(raw)) return null;
  if (!isFiniteNonNeg(raw.visitDayNumber) || !Array.isArray(raw.offers)) return null;
  const gateSide: SouthGateSide = raw.gateSide === 'SW' ? 'SW' : 'SE';
  const batchSerial = isFiniteNonNeg(raw.batchSerial)
    ? Math.floor(raw.batchSerial)
    : 0;
  const offers: TravelingMerchantOffer[] = [];
  for (const o of raw.offers) {
    if (!isRecord(o) || typeof o.id !== 'string') continue;
    if (!isValidStorableItemId(o.giveItem)) continue;
    const receiveIsSeed = Boolean(o.receiveIsSeed);
    if (receiveIsSeed) {
      if (!isValidSeedItemId(o.receiveItem)) continue;
    } else if (!isValidStorableItemId(o.receiveItem)) {
      continue;
    }
    offers.push({
      id: o.id,
      giveItem: o.giveItem as StorableItemId,
      giveQty: isFiniteNonNeg(o.giveQty) ? Math.max(1, Math.floor(o.giveQty)) : 1,
      receiveItem: o.receiveItem as StorableItemId | SeedItemId,
      receiveIsSeed,
      receiveQty: isFiniteNonNeg(o.receiveQty) ? Math.max(1, Math.floor(o.receiveQty)) : 1,
      claimed: Boolean(o.claimed),
    });
  }
  const parsedTh =
    isFiniteNonNeg(raw.townHallLevel) && raw.townHallLevel >= 1
      ? Math.min(MAX_TOWN_HALL_LEVEL, Math.floor(raw.townHallLevel))
      : undefined;
  return offers.length > 0
    ? {
        visitDayNumber: Math.max(1, Math.floor(raw.visitDayNumber)),
        gateSide,
        batchSerial,
        ...(parsedTh !== undefined ? { townHallLevel: parsedTh } : {}),
        offers,
      }
    : null;
}

function parseNatureFinds(raw: unknown): readonly NatureFind[] {
  if (!Array.isArray(raw)) return [];
  const finds: NatureFind[] = [];
  for (const f of raw) {
    if (!isRecord(f) || typeof f.id !== 'string') continue;
    if (typeof f.kind !== 'string' || !Object.hasOwn(NATURE_FIND_SPECS, f.kind)) continue;
    if (!isFiniteNonNeg(f.microRow) || !isFiniteNonNeg(f.microCol)) continue;
    finds.push({
      id: f.id,
      kind: f.kind as NatureFindKind,
      microRow: Math.floor(f.microRow),
      microCol: Math.floor(f.microCol),
      variantSeed: isFiniteNonNeg(f.variantSeed) ? Math.floor(f.variantSeed) : 1,
    });
  }
  return finds;
}

/**
 * Parses and sanitizes a `saveVersion: 6` (or legacy `saveVersion: 4 / 5`) state record into a
 * clean weight-free v6 `TownState`. Any legacy `mayorLevel` / `mayorXp` properties or retired
 * artisan crafts in existing saved JSON are losslessly migrated so D1 saves hydrate seamlessly.
 */
export function parseV5TownStateRecord(
  rawState: Record<string, unknown>,
  opts?: {
    readonly isLegacyV4?: boolean;
    readonly isLegacyV5?: boolean;
    readonly isLegacyV6?: boolean;
  },
): TownState | null {
  if (!Array.isArray(rawState.tiles) || rawState.tiles.length === 0) return null;

  const worldSeed =
    (isFiniteNonNeg(rawState.worldSeed)
      ? Math.floor(rawState.worldSeed)
      : DEFAULT_WORLD_SEED) >>> 0;

  const tiles: TownState['tiles'][number][] = [];
  let maxSerial = 0;
  let maxCraftSlotSerial = 0;
  let thLevel = 1;
  let refundedQueueInputs: ItemBag = {};
  let refundedLegacyFeedWheat = 0;

  for (const rt of rawState.tiles) {
    if (!isRecord(rt) || !isFiniteNonNeg(rt.row) || !isFiniteNonNeg(rt.col)) continue;
    const terrain =
      rt.terrain === 'FOREST' || rt.terrain === 'ROCK' ? rt.terrain : 'GRASS';
    const sector =
      rt.sector === 'NORTHWEST_FOREST' ||
      rt.sector === 'NORTHEAST_FOREST' ||
      rt.sector === 'OUTSKIRTS'
        ? rt.sector
        : 'CENTER_TOWN';

    let building: PlacedBuilding | null = null;
    if (isRecord(rt.building) && isValidBuildingType(rt.building.type)) {
      const rb = rt.building;
      const type: BuildingType = rb.type as BuildingType;
      const maxLv = BUILDING_DEFINITIONS[type].maxLevel;
      const level = Math.max(
        1,
        Math.min(
          maxLv,
          Math.floor(isFiniteNonNeg(rb.level) ? rb.level : 1),
        ),
      );
      if (type === 'TOWN_HALL') thLevel = level;
      const id =
        typeof rb.id === 'string' && rb.id.length > 0
          ? rb.id
          : `b_${type.toLowerCase()}_${Math.floor(rt.row)}_${Math.floor(rt.col)}`;
      const m = /_(\d+)$/.exec(id);
      if (m) maxSerial = Math.max(maxSerial, Number(m[1]));

      const isUnderConstruction = Boolean(rb.isUnderConstruction);
      const isUpgrading =
        isUnderConstruction && level < maxLv ? Boolean(rb.isUpgrading) : false;

      const species = BUILDING_DEFINITIONS[type].blueprint.livestockSpecies;
      const parsedQueue = isWorkshopBuildingType(type)
        ? parseCraftQueue(rb.craftQueue, type as WorkshopBuildingType)
        : null;
      if (parsedQueue) {
        maxCraftSlotSerial = Math.max(maxCraftSlotSerial, parsedQueue.maxSlotSerial);
        for (const [rk, rv] of Object.entries(parsedQueue.refundedInputs)) {
          if (rv && rv > 0) {
            refundedQueueInputs = addItemToBagUnclamped(
              refundedQueueInputs,
              rk as StorableItemId,
              rv,
            );
          }
        }
      }

      const assignedWorkers = Math.max(
        0,
        Math.min(
          maxWorkersForBuildingLevel(type, level),
          Math.floor(isFiniteNonNeg(rb.assignedWorkers) ? rb.assignedWorkers : 0),
        ),
      );
      const farmWaterMax = type === 'FARM_PLOT' ? farmMaxWaterForLevel(level) : 0;
      const farmWaterCurrent =
        type === 'FARM_PLOT'
          ? typeof rb.waterCurrent === 'number' && Number.isFinite(rb.waterCurrent)
            ? Math.max(0, Math.min(farmWaterMax, Math.floor(rb.waterCurrent)))
            : farmWaterMax
          : undefined;

      const parsedStoredSeeds =
        type === 'FARM_PLOT' ? parseSeedPouch(rb.storedSeeds) : {};

      // Strip legacy ANIMAL_FEED from building crates (e.g. jammed Windmill crates) and refund
      // 2 WHEAT each directly into town inventory so crates unjam immediately on v6 -> v7 migration.
      let rawStoredItems: unknown = rb.storedItems;
      if (isRecord(rawStoredItems) && Object.hasOwn(rawStoredItems, 'ANIMAL_FEED')) {
        const legacyCrateFeed = isFiniteNonNeg(rawStoredItems.ANIMAL_FEED)
          ? Math.floor(rawStoredItems.ANIMAL_FEED)
          : 0;
        if (legacyCrateFeed > 0) {
          refundedLegacyFeedWheat += legacyCrateFeed * 2;
        }
        const stripped: Record<string, unknown> = { ...rawStoredItems };
        delete stripped.ANIMAL_FEED;
        rawStoredItems = stripped;
      }

      const parsedLivestock =
        isLivestockBuildingType(type) && species
          ? parseLivestockPen(rb.livestock, species)
          : null;
      if (parsedLivestock && parsedLivestock.refundedWheat > 0) {
        refundedLegacyFeedWheat += parsedLivestock.refundedWheat;
      }

      let standingRecipeId: WorkshopRecipeId | null | undefined;
      if (parsedQueue) {
        if (rb.standingRecipeId === null) {
          standingRecipeId = null;
        } else if (
          isValidWorkshopRecipeId(rb.standingRecipeId) &&
          WORKSHOP_RECIPES[rb.standingRecipeId].workshop === (type as WorkshopBuildingType)
        ) {
          standingRecipeId = rb.standingRecipeId;
        } else if (
          rb.standingRecipeId === undefined &&
          (opts?.isLegacyV6 || opts?.isLegacyV5 || opts?.isLegacyV4)
        ) {
          standingRecipeId = DEFAULT_STANDING_RECIPE_BY_WORKSHOP[type as WorkshopBuildingType] ?? null;
        } else {
          standingRecipeId = DEFAULT_STANDING_RECIPE_BY_WORKSHOP[type as WorkshopBuildingType] ?? null;
        }
      }

      building = {
        id,
        type,
        row: Math.floor(rt.row),
        col: Math.floor(rt.col),
        level,
        assignedWorkers,
        customName: typeof rb.customName === 'string' ? rb.customName : '',
        productionProgress: isFiniteNonNeg(rb.productionProgress)
          ? Math.min(1, rb.productionProgress)
          : 0,
        storedItems: parseItemBag(rawStoredItems),
        ...(Object.keys(parsedStoredSeeds).length > 0
          ? { storedSeeds: parsedStoredSeeds }
          : {}),
        cycleSecondsElapsed: isFiniteNonNeg(rb.cycleSecondsElapsed)
          ? rb.cycleSecondsElapsed
          : 0,
        microRow: isFiniteNonNeg(rb.microRow) ? Math.floor(rb.microRow) : Math.floor(rt.row) * 10,
        microCol: isFiniteNonNeg(rb.microCol) ? Math.floor(rb.microCol) : Math.floor(rt.col) * 10,
        rotated: isRotatableBuilding(type) ? Boolean(rb.rotated) : false,
        isUnderConstruction,
        constructionSecondsRemaining:
          isUnderConstruction && isFiniteNonNeg(rb.constructionSecondsRemaining)
            ? rb.constructionSecondsRemaining
            : 0,
        constructionSecondsTotal:
          isUnderConstruction && isFiniteNonNeg(rb.constructionSecondsTotal)
            ? rb.constructionSecondsTotal
            : 0,
        isUpgrading,
        ...(isUnderConstruction && typeof rb.builderArrived === 'boolean'
          ? { builderArrived: rb.builderArrived }
          : {}),
        ...(typeof rb.workerArrived === 'boolean'
          ? { workerArrived: rb.workerArrived }
          : {}),
        ...(type === 'FARM_PLOT'
          ? {
              cropBeds: parseFarmBeds(rb.cropBeds, level),
              ...(typeof rb.autoReplant === 'boolean' ? { autoReplant: rb.autoReplant } : {}),
              waterCurrent: farmWaterCurrent,
              waterTrip: parseWaterFetchTrip(rb.waterTrip, assignedWorkers),
            }
          : {}),
        ...(parsedLivestock ? { livestock: parsedLivestock.pen } : {}),
        ...(parsedQueue
          ? {
              craftQueue: parsedQueue.slots,
              ...(standingRecipeId !== undefined ? { standingRecipeId } : {}),
            }
          : {}),
        ...(isStorageBuildingType(type) ? { haulerTrip: parseHaulerTrip(rb.haulerTrip) } : {}),
      };
    }

    tiles.push({
      row: Math.floor(rt.row),
      col: Math.floor(rt.col),
      terrain,
      sector,
      building,
    });
  }

  if (tiles.length === 0) return null;

  const paths: Record<string, PathType> = {};
  if (isRecord(rawState.paths)) {
    for (const [k, v] of Object.entries(rawState.paths)) {
      if (isValidPathType(v)) paths[k] = v;
    }
  }
  const pathRotations: Record<string, boolean> = {};
  if (isRecord(rawState.pathRotations)) {
    for (const [k, v] of Object.entries(rawState.pathRotations)) {
      if (v === true && Object.hasOwn(paths, k)) pathRotations[k] = true;
    }
  }

  const wildTrees: TownState['wildTrees'][number][] = [];
  if (Array.isArray(rawState.wildTrees)) {
    for (const t of rawState.wildTrees) {
      if (
        !isRecord(t) ||
        typeof t.id !== 'string' ||
        !isValidTreeSpecies(t.species) ||
        !isValidTreeStage(t.stage) ||
        !isFiniteNonNeg(t.microRow) ||
        !isFiniteNonNeg(t.microCol)
      ) {
        continue;
      }
      wildTrees.push({
        id: t.id,
        species: t.species,
        stage: t.stage,
        microRow: Math.floor(t.microRow),
        microCol: Math.floor(t.microCol),
        growthSecondsElapsed: isFiniteNonNeg(t.growthSecondsElapsed) ? t.growthSecondsElapsed : 0,
        variantSeed: isFiniteNonNeg(t.variantSeed) ? Math.floor(t.variantSeed) : 1,
        clearingJob: isRecord(t.clearingJob)
          ? {
              kind: 'CHOP_TREE',
              targetId: t.id,
              totalSeconds: Math.max(1, isFiniteNonNeg(t.clearingJob.totalSeconds) ? t.clearingJob.totalSeconds : 10),
              remainingSeconds: isFiniteNonNeg(t.clearingJob.remainingSeconds) ? t.clearingJob.remainingSeconds : 0,
              workerArrived: Boolean(t.clearingJob.workerArrived),
            }
          : null,
      });
    }
  }

  const groundObstacles: TownState['groundObstacles'][number][] = [];
  if (Array.isArray(rawState.groundObstacles)) {
    for (const o of rawState.groundObstacles) {
      if (
        !isRecord(o) ||
        typeof o.id !== 'string' ||
        !isValidGroundObstacleKind(o.kind) ||
        !isFiniteNonNeg(o.microRow) ||
        !isFiniteNonNeg(o.microCol)
      ) {
        continue;
      }
      groundObstacles.push({
        id: o.id,
        kind: o.kind,
        microRow: Math.floor(o.microRow),
        microCol: Math.floor(o.microCol),
        variantSeed: isFiniteNonNeg(o.variantSeed) ? Math.floor(o.variantSeed) : 1,
        clearingJob: isRecord(o.clearingJob)
          ? {
              kind: 'CLEAR_OBSTACLE',
              targetId: o.id,
              totalSeconds: Math.max(1, isFiniteNonNeg(o.clearingJob.totalSeconds) ? o.clearingJob.totalSeconds : 5),
              remainingSeconds: isFiniteNonNeg(o.clearingJob.remainingSeconds) ? o.clearingJob.remainingSeconds : 0,
              workerArrived: Boolean(o.clearingJob.workerArrived),
            }
          : null,
      });
    }
  }

  const ponds: TownState['ponds'][number][] = [];
  if (Array.isArray(rawState.ponds)) {
    for (const p of rawState.ponds) {
      if (!isRecord(p) || typeof p.id !== 'string' || !Array.isArray(p.cells)) continue;
      const cells: GridCoord[] = [];
      for (const c of p.cells) {
        if (isRecord(c) && isFiniteNonNeg(c.row) && isFiniteNonNeg(c.col)) {
          cells.push({ row: Math.floor(c.row), col: Math.floor(c.col) });
        }
      }
      if (cells.length === 0) continue;
      const validatedShape = parsePondShape(p.shape);
      ponds.push({
        id: p.id,
        name: typeof p.name === 'string' && p.name ? p.name : 'Natural Pond',
        ...(p.size === 'SMALL' || p.size === 'MEDIUM' || p.size === 'LARGE'
          ? { size: p.size }
          : {}),
        ...(validatedShape ? { shape: validatedShape } : {}),
        cells,
        fillDurationSeconds: isFiniteNonNeg(p.fillDurationSeconds) ? Math.max(1, p.fillDurationSeconds) : 15,
        clearingJob: isRecord(p.clearingJob)
          ? {
              kind: 'FILL_POND',
              targetId: p.id,
              totalSeconds: Math.max(1, isFiniteNonNeg(p.clearingJob.totalSeconds) ? p.clearingJob.totalSeconds : 15),
              remainingSeconds: isFiniteNonNeg(p.clearingJob.remainingSeconds) ? p.clearingJob.remainingSeconds : 0,
              workerArrived: Boolean(p.clearingJob.workerArrived),
            }
          : null,
        fishAvailable: isFiniteNonNeg(p.fishAvailable)
          ? Math.min(POND_MAX_FISH, Math.floor(p.fishAvailable))
          : POND_MAX_FISH,
        fishRegenElapsedSeconds: isFiniteNonNeg(p.fishRegenElapsedSeconds)
          ? p.fishRegenElapsedSeconds
          : 0,
        fishingCooldownRemainingSeconds: isFiniteNonNeg(p.fishingCooldownRemainingSeconds)
          ? p.fishingCooldownRemainingSeconds
          : 0,
      });
    }
  }

  const nextSerial = Math.max(
    maxSerial + 1,
    isFiniteNonNeg(rawState.nextBuildingSerial)
      ? Math.floor(rawState.nextBuildingSerial)
      : 1,
  );
  const nextCraftSerial = Math.max(
    maxCraftSlotSerial + 1,
    isFiniteNonNeg(rawState.nextCraftSlotSerial)
      ? Math.floor(rawState.nextCraftSlotSerial)
      : 1,
  );

  const worldClockSeconds = normalizeCycleSeconds(
    isFiniteNonNeg(rawState.worldClockSeconds)
      ? rawState.worldClockSeconds
      : DEFAULT_START_WORLD_CLOCK_SECONDS,
  );
  const dayNumber = Math.max(
    1,
    Math.floor(isFiniteNonNeg(rawState.dayNumber) ? rawState.dayNumber : 1),
  );

  let travelingMerchant: TravelingMerchantState | null;
  if (opts?.isLegacyV4) {
    const prevGate: SouthGateSide | undefined =
      isRecord(rawState.travelingMerchant) &&
      (rawState.travelingMerchant.gateSide === 'SE' ||
        rawState.travelingMerchant.gateSide === 'SW')
        ? rawState.travelingMerchant.gateSide
        : undefined;
    travelingMerchant =
      worldClockSeconds < DAY_DURATION_SECONDS
        ? generateTravelingMerchantVisit(
            worldSeed,
            dayNumber,
            thLevel,
            0,
            prevGate,
          )
        : null;
  } else {
    travelingMerchant = parseTravelingMerchant(rawState.travelingMerchant);
    if (
      isRecord(rawState.travelingMerchant) &&
      worldClockSeconds < DAY_DURATION_SECONDS &&
      (!travelingMerchant ||
        travelingMerchant.offers.length !== MERCHANT_MAX_OFFERS ||
        travelingMerchant.offers.some((o) => !o.receiveIsSeed))
    ) {
      const prevGate: SouthGateSide | undefined =
        rawState.travelingMerchant.gateSide === 'SE' ||
        rawState.travelingMerchant.gateSide === 'SW'
          ? rawState.travelingMerchant.gateSide
          : undefined;
      travelingMerchant = generateTravelingMerchantVisit(
        worldSeed,
        dayNumber,
        thLevel,
        Math.min(MAX_MERCHANT_BATCHES_PER_DAY - 1, travelingMerchant?.batchSerial ?? 0),
        prevGate,
      );
    }
  }

  let parsedInventory = parseItemBag(rawState.inventory);
  for (const [rk, rv] of Object.entries(refundedQueueInputs)) {
    if (rv && rv > 0) {
      parsedInventory = addItemToBagUnclamped(parsedInventory, rk as StorableItemId, rv);
    }
  }
  if (refundedLegacyFeedWheat > 0) {
    parsedInventory = addItemToBagUnclamped(parsedInventory, 'WHEAT', refundedLegacyFeedWheat);
  }

  const parsedCharterBoard = parseCharterBoard(rawState.charterBoard);
  const parsedCharterSeals =
    isFiniteNonNeg(rawState.charterSeals) && Math.floor(rawState.charterSeals) > 0
      ? Math.floor(rawState.charterSeals)
      : 0;

  const hungerInterval = Math.max(
    1,
    effectiveHungerEffortIntervalSeconds({ tiles }),
  );

  const hydrated: TownState = {
    worldSeed,
    tiles,
    pantryRations:
      typeof rawState.pantryRations === 'number' && Number.isFinite(rawState.pantryRations)
        ? rawState.pantryRations > MAX_WELL_FED_TOWN_FOOD_RATIONS
          ? MAX_TOWN_FOOD_RATIONS
          : Math.max(0, Math.floor(rawState.pantryRations))
        : STARTING_PANTRY_RATIONS,
    inventory: parsedInventory,
    seedPouch: parseSeedPouch(rawState.seedPouch),
    lastTrueTimestampMillis: isFiniteNonNeg(rawState.lastTrueTimestampMillis)
      ? Math.floor(rawState.lastTrueTimestampMillis)
      : 0,
    lastClockSource:
      typeof rawState.lastClockSource === 'string'
        ? rawState.lastClockSource
        : 'Server Clock',
    isNtpSynced: Boolean(rawState.isNtpSynced),
    totalTicks: isFiniteNonNeg(rawState.totalTicks) ? Math.floor(rawState.totalTicks) : 0,
    paths,
    ...(Object.keys(pathRotations).length > 0 ? { pathRotations } : {}),
    foodConsumptionRemainderSeconds: isFiniteNonNeg(
      rawState.foodConsumptionRemainderSeconds,
    )
      ? rawState.foodConsumptionRemainderSeconds % hungerInterval
      : 0,
    regrowthRemainderSeconds: isFiniteNonNeg(rawState.regrowthRemainderSeconds)
      ? rawState.regrowthRemainderSeconds
      : 0,
    regrowthRollCount: isFiniteNonNeg(rawState.regrowthRollCount)
      ? Math.floor(rawState.regrowthRollCount)
      : 0,
    worldClockSeconds,
    dayNumber,
    wildTrees,
    groundObstacles,
    ponds,
    travelingMerchant,
    merchantLastRolledDay: Math.max(
      1,
      Math.floor(
        isFiniteNonNeg(rawState.merchantLastRolledDay)
          ? rawState.merchantLastRolledDay
          : dayNumber,
      ),
    ),
    ...(parsedCharterBoard ? { charterBoard: parsedCharterBoard } : {}),
    ...(parsedCharterSeals > 0 ? { charterSeals: parsedCharterSeals } : {}),
    natureFinds: parseNatureFinds(rawState.natureFinds),
    natureFindRemainderSeconds: isFiniteNonNeg(rawState.natureFindRemainderSeconds)
      ? rawState.natureFindRemainderSeconds
      : 0,
    natureFindRollCount: isFiniteNonNeg(rawState.natureFindRollCount)
      ? Math.floor(rawState.natureFindRollCount)
      : 0,
    nextBuildingSerial: nextSerial,
    ...(nextCraftSerial > 1 ? { nextCraftSlotSerial: nextCraftSerial } : {}),
    harvestSerial: isFiniteNonNeg(rawState.harvestSerial)
      ? Math.floor(rawState.harvestSerial)
      : 0,
  };

  return hydrated;
}

function finalizeHydratedTown(state: TownState): TownState {
  let hasWell = false;
  let totalRes = 0;
  let assigned = 0;
  for (let i = 0; i < state.tiles.length; i += 1) {
    const b = state.tiles[i]!.building;
    if (!b) continue;
    if (b.type === 'TOWN_WELL') hasWell = true;
    if (
      (b.type === 'COTTAGE' || b.type === 'TOWN_HALL') &&
      !(b.isUnderConstruction && !b.isUpgrading)
    ) {
      totalRes += residentCapacityForBuilding(b.type, b.level);
    }
    assigned += b.assignedWorkers;
    if (b.isUnderConstruction && b.assignedWorkers === 0) assigned += 1;
  }
  for (let i = 0; i < state.wildTrees.length; i += 1) {
    if (state.wildTrees[i]!.clearingJob !== null) assigned += 1;
  }
  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    if (state.groundObstacles[i]!.clearingJob !== null) assigned += 1;
  }
  for (let i = 0; i < state.ponds.length; i += 1) {
    if (state.ponds[i]!.clearingJob !== null) assigned += 1;
  }

  let cur = state;
  if (assigned > totalRes) {
    cur = reconcileExcessAssignedWorkers(cur);
  }
  if (!hasWell) {
    cur = ensureTownWellPresent(cur);
  }
  return cur;
}

export function deserializeTownState(rawJson: string): TownState | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;

  const version = parsed.saveVersion;
  const rawState = parsed.state;
  if (!isRecord(rawState)) return null;

  if (version === 3) {
    const migrated = migrateLegacyStateToV5(rawState, 3);
    return migrated ? finalizeHydratedTown(migrated) : null;
  }
  if (version === 4) {
    const migrated = migrateLegacyStateToV5(rawState, 4);
    return migrated ? finalizeHydratedTown(migrated) : null;
  }

  if (version === 5) {
    const hydrated = parseV5TownStateRecord(rawState, { isLegacyV5: true });
    return hydrated ? finalizeHydratedTown(hydrated) : null;
  }

  if (version === 6) {
    const hydrated = parseV5TownStateRecord(rawState, { isLegacyV6: true });
    return hydrated ? finalizeHydratedTown(hydrated) : null;
  }

  if (version !== CURRENT_SAVE_VERSION) return null;

  const hydrated = parseV5TownStateRecord(rawState, { isLegacyV4: false });
  return hydrated ? finalizeHydratedTown(hydrated) : null;
}
