/**
 * Trade Frontier v1.0 — Pure Deterministic Playtest Presets & Dev Fast-Track Helpers.
 * Zero Three.js / DOM / Node dependencies (shared verbatim by Client & Cloudflare Worker).
 */

import {
  extractMerchantTownContext,
  generateTravelingMerchantVisit,
} from './activePlay';
import {
  BUILDING_DEFINITIONS,
  DAY_DURATION_SECONDS,
  DEFAULT_START_WORLD_CLOCK_SECONDS,
  GROUND_OBSTACLE_SPECS,
  MAX_TOWN_FOOD_RATIONS,
  MAX_TOWN_HALL_LEVEL,
  SUBDIVISIONS_PER_PLOT,
  isCollectibleBuildingType,
  isLivestockBuildingType,
  isMacroPlotAlignedBuilding,
  isWorkshopBuildingType,
} from './constants';
import {
  computeMapMicroBounds,
  footprintHeightFor,
  footprintWidthFor,
} from './coords';
import { expandFarmBedsForLevel, farmMaxWaterForLevel } from './farming';
import {
  ITEM_DEFINITIONS,
  SEED_DEFINITIONS,
  addCoreMaterialClamped,
  addItemToBagUnclamped,
  addSeedToPouch,
  isCoreMaterialId,
  isItemUnlockedForTownHall,
  isRpgInventoryItem,
  isSeedUnlockedForTownHall,
  maxAddableToRpgInventory,
  type ItemBag,
  type SeedItemId,
  type SeedPouch,
  type StorableItemId,
} from './items';
import {
  createLivestockAnimal,
  penMaxAnimalsForLevel,
  penMaxTroughFeedForLevel,
} from './livestock';
import {
  expandTownMapForLevel,
  generateInitialTownState,
  isOuterRimCoord,
} from './mapGenerator';
import {
  ALL_WORKSHOP_RECIPE_IDS,
  WORKSHOP_RECIPES,
  type WorkshopBuildingType,
} from './recipes';
import {
  applyDevFinishTimers,
  assignWorkers,
  buildingMaxLocalUnits,
  calculateAvailableWorkers,
  calculateCoreMaterialCaps,
  calculateRpgInventorySlotCap,
  canPlaceBuilding,
  confirmBuildPlacement,
  ensureTownWellPresent,
  getTownHallLevel,
  isBuildingOperational,
  placeTileItem,
  upgradeBuilding,
} from './simulation';
import { normalizeCycleSeconds } from './worldClock';
import type {
  BuildingType,
  PathType,
  PlacedBuilding,
  TownState,
} from './types';

export type DevPresetName = 'fresh_th1' | 'homestead_th3' | 'artisan_th5';

export const ALL_DEV_PRESET_NAMES: readonly DevPresetName[] = [
  'fresh_th1',
  'homestead_th3',
  'artisan_th5',
];

export function isValidDevPresetName(value: unknown): value is DevPresetName {
  return (
    typeof value === 'string' &&
    (ALL_DEV_PRESET_NAMES as readonly string[]).includes(value)
  );
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function isDaytimeClockSeconds(worldClockSeconds: number): boolean {
  return normalizeCycleSeconds(worldClockSeconds) < DAY_DURATION_SECONDS;
}

/**
 * Ensures daytime clock if currently night and rolls a fresh unclaimed 3-offer
 * Traveling Cart batch calibrated to the town's current Town Hall level.
 */
export function refreshTravelingMerchantDev(state: TownState): TownState {
  const nextClock = isDaytimeClockSeconds(state.worldClockSeconds)
    ? state.worldClockSeconds
    : DEFAULT_START_WORLD_CLOCK_SECONDS;
  const thLevel = getTownHallLevel(state);
  const nextSerial = (state.travelingMerchant?.batchSerial ?? 0) + 1;
  const freshVisit = generateTravelingMerchantVisit(
    state.worldSeed,
    state.dayNumber,
    thLevel,
    nextSerial,
    state.travelingMerchant?.gateSide,
    extractMerchantTownContext(state),
  );
  return {
    ...state,
    worldClockSeconds: nextClock,
    travelingMerchant: freshVisit,
    merchantLastRolledDay: state.dayNumber,
  };
}

/**
 * Sets Town Hall level (`1..10`), stepping `expandTownMapForLevel` cleanly when
 * upgrading upward so meadow/rim plots expand without overlapping existing buildings.
 */
export function setTownHallLevelDev(
  state: TownState,
  targetThLevel: number,
): TownState {
  const target = clampInt(targetThLevel, 1, MAX_TOWN_HALL_LEVEL);
  const currentTh = getTownHallLevel(state);

  let cur: TownState = {
    ...state,
    tiles: state.tiles.map((t) =>
      t.building?.type === 'TOWN_HALL'
        ? {
            ...t,
            building: {
              ...t.building,
              level: target,
              customName: `Town Hall Lv.${target}`,
              isUnderConstruction: false,
              isUpgrading: false,
              constructionSecondsRemaining: 0,
              constructionSecondsTotal: 0,
            },
          }
        : t,
    ),
  };

  if (target > currentTh) {
    for (let lv = currentTh + 1; lv <= target; lv += 1) {
      cur = { ...cur, ...expandTownMapForLevel(cur, lv) };
    }
  }

  if (cur.travelingMerchant && isDaytimeClockSeconds(cur.worldClockSeconds)) {
    cur = {
      ...cur,
      travelingMerchant: generateTravelingMerchantVisit(
        cur.worldSeed,
        cur.dayNumber,
        target,
        cur.travelingMerchant.batchSerial,
        cur.travelingMerchant.gateSide,
        extractMerchantTownContext(cur),
      ),
    };
  }

  return cur;
}

function resolvePrimaryOutputItemForProducer(
  building: PlacedBuilding,
  thLevel: number,
): StorableItemId | null {
  const def = BUILDING_DEFINITIONS[building.type];
  if (def.blueprint.producesItem) {
    return def.blueprint.producesItem;
  }

  if (building.type === 'FARM_PLOT') {
    const plantedSeed = building.cropBeds?.find((bed) => bed.seedId !== null)?.seedId;
    if (plantedSeed) {
      return SEED_DEFINITIONS[plantedSeed].cropId;
    }
    const existingItem = Object.keys(building.storedItems)[0] as
      | StorableItemId
      | undefined;
    if (existingItem && ITEM_DEFINITIONS[existingItem]) {
      return existingItem;
    }
    return 'WHEAT';
  }

  if (isLivestockBuildingType(building.type)) {
    switch (building.type) {
      case 'CHICKEN_COOP':
        return 'EGG';
      case 'SHEEP_PASTURE':
        return 'WOOL';
      case 'COW_PASTURE':
        return 'MILK';
      case 'PIG_PEN':
        return 'PORK';
      default:
        return null;
    }
  }

  if (isWorkshopBuildingType(building.type)) {
    const activeHead = building.craftQueue?.[0]?.outputItem;
    if (activeHead) return activeHead;

    const workshopType = building.type as WorkshopBuildingType;
    const preferredByWorkshop: Record<WorkshopBuildingType, StorableItemId> = {
      WINDMILL: 'FLOUR',
      BAKERY: 'BREAD',
      SAWMILL: 'MILLED_LUMBER',
      STONEMASON: 'CUT_STONE',
      LOOM: 'WOVEN_CLOTH',
      DAIRY: 'BUTTER',
      SMOKEHOUSE: 'SMOKED_FISH',
    };
    const preferred = preferredByWorkshop[workshopType];
    if (preferred && isItemUnlockedForTownHall(preferred, thLevel)) {
      return preferred;
    }
    for (const rid of ALL_WORKSHOP_RECIPE_IDS) {
      const r = WORKSHOP_RECIPES[rid];
      if (
        r.workshop === workshopType &&
        r.unlockTownHallLevel <= thLevel &&
        r.unlockBuildingLevel <= building.level
      ) {
        return r.outputItem;
      }
    }
    return preferred ?? null;
  }

  return null;
}

/**
 * Fills every operational collectible producer (`LOGGING_CAMP`, `STONE_QUARRY`,
 * `FARM_PLOT`, livestock pens, and workshops) to `ratio` (`0..1`) of its local
 * crate capacity so `50%`, `75%`, and `100%` pop-up bubbles can be tested in 1 click.
 */
export function fillActiveProducersDev(
  state: TownState,
  ratio: number,
): TownState {
  const r = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  const thLevel = getTownHallLevel(state);

  return {
    ...state,
    tiles: state.tiles.map((t) => {
      const b = t.building;
      if (!b || !isCollectibleBuildingType(b.type) || !isBuildingOperational(b)) {
        return t;
      }
      if (r <= 0) {
        return {
          ...t,
          building: { ...b, storedItems: {}, storedSeeds: undefined },
        };
      }
      const capUnits = buildingMaxLocalUnits(b);
      const outItem = resolvePrimaryOutputItemForProducer(b, thLevel);
      if (capUnits <= 0 || !outItem) return t;

      let qty: number;
      if (r >= 1) {
        qty = Math.max(1, capUnits);
      } else {
        const rawTarget = Math.max(1, Math.ceil(capUnits * r - 1e-9));
        const maxSubFull = Math.max(1, capUnits - 1);
        qty = Math.min(rawTarget, maxSubFull);
      }

      return {
        ...t,
        building: {
          ...b,
          storedItems: { [outItem]: qty },
        },
      };
    }),
  };
}

// ===========================================================================
// DETERMINISTIC PLAYTEST PRESET BUILDER (`fresh_th1`, `homestead_th3`, `artisan_th5`)
// ===========================================================================

const CONSTRUCTION_SANDBOX_BAG: ItemBag = {
  WOOD: 50000,
  STONE: 50000,
  WHEAT: 50000,
  FLOUR: 50000,
  CARROT: 50000,
  POTATO: 50000,
  CORN: 50000,
  CABBAGE: 50000,
  PUMPKIN: 50000,
  ANIMAL_FEED: 50000,
  EGG: 50000,
  WOOL: 50000,
  MILK: 50000,
  MILLED_LUMBER: 50000,
  CUT_STONE: 50000,
  WOVEN_CLOTH: 50000,
};

function clearRemovableWildernessInRect(
  state: TownState,
  minRow: number,
  minCol: number,
  height: number,
  width: number,
): TownState {
  const maxRow = minRow + height - 1;
  const maxCol = minCol + width - 1;
  return {
    ...state,
    wildTrees: state.wildTrees.filter((tree) => {
      const trMax = tree.microRow + 1;
      const tcMax = tree.microCol + 1;
      return (
        trMax < minRow ||
        tree.microRow > maxRow ||
        tcMax < minCol ||
        tree.microCol > maxCol
      );
    }),
    groundObstacles: state.groundObstacles.filter((obs) => {
      const spec = GROUND_OBSTACLE_SPECS[obs.kind];
      const orMax = obs.microRow + spec.footprintSize - 1;
      const ocMax = obs.microCol + spec.footprintSize - 1;
      return (
        orMax < minRow ||
        obs.microRow > maxRow ||
        ocMax < minCol ||
        obs.microCol > maxCol
      );
    }),
  };
}

function finishAllBuildsOrThrow(state: TownState): TownState {
  const res = applyDevFinishTimers(state, 'BUILDS');
  return res.ok ? res.newState : state;
}

function findAndPlacePresetBuilding(
  initialState: TownState,
  opts: {
    readonly type: BuildingType;
    readonly targetLevel: number;
    readonly preferredAnchors?: readonly (readonly [number, number])[];
    readonly staffWorker: boolean;
  },
): { readonly state: TownState; readonly buildingId: string | null } {
  let state: TownState = {
    ...initialState,
    inventory: CONSTRUCTION_SANDBOX_BAG,
    pantryRations: MAX_TOWN_FOOD_RATIONS,
  };

  const { type, targetLevel, staffWorker } = opts;
  const fwMax = footprintWidthFor(type, false, targetLevel);
  const fhMax = footprintHeightFor(type, false, targetLevel);

  let chosenPos: { readonly r: number; readonly c: number; readonly cleared: TownState } | null =
    null;

  if (isMacroPlotAlignedBuilding(type)) {
    const allowedTerrain = BUILDING_DEFINITIONS[type].allowedTerrain;
    const rimCandidates = state.tiles
      .filter(
        (t) =>
          t.terrain === allowedTerrain &&
          !t.building &&
          isOuterRimCoord(t.row, t.col),
      )
      .sort((a, b) => a.row - b.row || a.col - b.col);

    for (const tile of rimCandidates) {
      const r = tile.row * SUBDIVISIONS_PER_PLOT;
      const c = tile.col * SUBDIVISIONS_PER_PLOT;
      const check = canPlaceBuilding(state, type, r, c, false, undefined, targetLevel);
      if (check.ok) {
        chosenPos = { r, c, cleared: state };
        break;
      }
    }
  } else {
    const bounds = computeMapMicroBounds(state);
    const minR = bounds.grassMinMicroRow + 2;
    const minC = bounds.grassMinMicroCol + 2;
    const maxR = bounds.grassMaxMicroRow - fhMax - 1;
    const maxC = bounds.grassMaxMicroCol - fwMax - 1;

    const candidates: [number, number][] = [];
    const seen = new Set<string>();
    const pushCandidate = (r: number, c: number): void => {
      if (r < minR || c < minC || r > maxR || c > maxC) return;
      const key = `${r},${c}`;
      if (seen.has(key)) return;
      seen.add(key);
      candidates.push([r, c]);
    };

    for (const [pr, pc] of opts.preferredAnchors ?? []) {
      pushCandidate(pr, pc);
      for (let rad = 2; rad <= 12; rad += 2) {
        for (let dr = -rad; dr <= rad; dr += 2) {
          for (let dc = -rad; dc <= rad; dc += 2) {
            if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
            pushCandidate(pr + dr, pc + dc);
          }
        }
      }
    }

    for (let r = minR; r <= maxR; r += 2) {
      for (let c = minC; c <= maxC; c += 2) {
        pushCandidate(r, c);
      }
    }

    const hasSpacingClearance = (st: TownState, r: number, c: number): boolean => {
      return (
        canPlaceBuilding(st, type, r, c, false, undefined, targetLevel).ok &&
        !st.tiles.some((t) => {
          const b = t.building;
          if (!b) return false;
          const bw = footprintWidthFor(b.type, b.rotated, b.level);
          const bh = footprintHeightFor(b.type, b.rotated, b.level);
          return !(
            b.microRow + bh + 1 <= r ||
            r + fhMax + 1 <= b.microRow ||
            b.microCol + bw + 1 <= c ||
            c + fwMax + 1 <= b.microCol
          );
        })
      );
    };

    // Pass 1: Naturally clear meadow spot with 1-cell breathing aisle around neighbors
    for (const [r, c] of candidates) {
      if (hasSpacingClearance(state, r, c)) {
        chosenPos = { r, c, cleared: state };
        break;
      }
    }
    // Pass 2: Clear removable wild trees/rocks under spot while preserving 1-cell aisle
    if (!chosenPos) {
      for (const [r, c] of candidates) {
        const cleared = clearRemovableWildernessInRect(
          state,
          r - 1,
          c - 1,
          fhMax + 2,
          fwMax + 2,
        );
        if (hasSpacingClearance(cleared, r, c)) {
          chosenPos = { r, c, cleared };
          break;
        }
      }
    }
    // Pass 3: Any valid non-overlapping spot after clearing removable trees/rocks
    if (!chosenPos) {
      for (const [r, c] of candidates) {
        const cleared = clearRemovableWildernessInRect(state, r, c, fhMax, fwMax);
        if (canPlaceBuilding(cleared, type, r, c, false, undefined, targetLevel).ok) {
          chosenPos = { r, c, cleared };
          break;
        }
      }
    }
  }

  if (!chosenPos) {
    return { state: initialState, buildingId: null };
  }

  state = chosenPos.cleared;
  const placed = confirmBuildPlacement(state, type, chosenPos.r, chosenPos.c, false);
  if (!placed.ok) {
    return { state: initialState, buildingId: null };
  }
  state = finishAllBuildsOrThrow(placed.newState);

  const builtTile = state.tiles.find(
    (t) =>
      t.building?.type === type &&
      t.building.microRow === chosenPos!.r &&
      t.building.microCol === chosenPos!.c,
  );
  const buildingId = builtTile?.building?.id ?? null;
  if (!buildingId) {
    return { state, buildingId: null };
  }

  for (let lv = 1; lv < targetLevel; lv += 1) {
    const curTile = state.tiles.find((t) => t.building?.id === buildingId);
    if (!curTile?.building) break;
    state = { ...state, inventory: CONSTRUCTION_SANDBOX_BAG };
    const up = upgradeBuilding(state, curTile.row, curTile.col);
    if (!up.ok) break;
    state = finishAllBuildsOrThrow(up.newState);
  }

  if (staffWorker && BUILDING_DEFINITIONS[type].maxWorkers > 0) {
    const curTile = state.tiles.find((t) => t.building?.id === buildingId);
    if (curTile?.building && calculateAvailableWorkers(state) >= 1) {
      const assigned = assignWorkers(state, curTile.row, curTile.col, 1);
      if (assigned.ok) {
        state = assigned.newState;
      }
    }
  }

  return { state, buildingId };
}

function buildCleanPresetInventoryAndSeeds(
  state: TownState,
  desiredItems: ItemBag,
  desiredSeeds: Partial<Record<SeedItemId, number>>,
): { readonly inventory: ItemBag; readonly seedPouch: SeedPouch } {
  const thLevel = getTownHallLevel(state);
  const materialCaps = calculateCoreMaterialCaps(state);
  const slotCap = calculateRpgInventorySlotCap(state);

  let pouch: SeedPouch = {};
  for (const [rawSeed, qty] of Object.entries(desiredSeeds)) {
    const seedId = rawSeed as SeedItemId;
    if (!qty || qty <= 0 || !isSeedUnlockedForTownHall(seedId, thLevel)) continue;
    const allowed = maxAddableToRpgInventory(
      pouch,
      {},
      thLevel,
      { kind: 'seed', seedId },
      { explicitSlotCap: slotCap },
    );
    const add = Math.min(Math.floor(qty), allowed);
    if (add > 0) {
      pouch = addSeedToPouch(pouch, seedId, add);
    }
  }

  let inv: ItemBag = {};
  for (const [rawItem, qty] of Object.entries(desiredItems)) {
    const itemId = rawItem as StorableItemId;
    if (!qty || qty <= 0 || !isItemUnlockedForTownHall(itemId, thLevel)) continue;
    const maxWant = Math.floor(qty);
    if (isCoreMaterialId(itemId)) {
      inv = addCoreMaterialClamped(inv, materialCaps, itemId, maxWant).inventory;
      continue;
    }
    if (isRpgInventoryItem(itemId)) {
      const allowed = maxAddableToRpgInventory(
        pouch,
        inv,
        thLevel,
        { kind: 'item', itemId },
        { explicitSlotCap: slotCap },
      );
      const add = Math.min(maxWant, allowed);
      if (add > 0) {
        inv = addItemToBagUnclamped(inv, itemId, add);
      }
    }
  }

  return { inventory: inv, seedPouch: pouch };
}

function populatePresetFarmsAndPens(
  state: TownState,
  seedCycle: readonly SeedItemId[],
): TownState {
  let farmIdx = 0;
  return {
    ...state,
    tiles: state.tiles.map((t) => {
      const b = t.building;
      if (!b) return t;

      if (b.type === 'FARM_PLOT') {
        const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
        const myFarmIdx = farmIdx;
        farmIdx += 1;
        const nextBeds = beds.map((bed, idx) => {
          // Leave half the beds open so planting & harvesting can both be tested right away
          if (idx % 2 === 1) {
            return {
              bedIndex: bed.bedIndex,
              seedId: null,
              elapsedSeconds: 0,
              totalSeconds: 0,
            };
          }
          const seedId = seedCycle[(myFarmIdx + idx) % seedCycle.length] ?? 'SEED_WHEAT';
          const def = SEED_DEFINITIONS[seedId];
          return {
            bedIndex: bed.bedIndex,
            seedId,
            elapsedSeconds: Math.round(def.growSeconds * (idx === 0 ? 0.8 : 0.45)),
            totalSeconds: def.growSeconds,
          };
        });
        return {
          ...t,
          building: {
            ...b,
            cropBeds: nextBeds,
            storedItems: { WHEAT: 6 },
            waterCurrent: farmMaxWaterForLevel(b.level),
            waterTrip: null,
          },
        };
      }

      if (isLivestockBuildingType(b.type) && b.livestock) {
        const maxAnimals = penMaxAnimalsForLevel(b.level);
        const targetCount = Math.min(maxAnimals, 3);
        const animals = [...b.livestock.animals];
        let serial = b.livestock.nextAnimalSerial;
        while (animals.length < targetCount) {
          animals.push(createLivestockAnimal(b.livestock.species, serial, 'ADULT'));
          serial += 1;
        }
        return {
          ...t,
          building: {
            ...b,
            livestock: {
              ...b.livestock,
              troughFeed: Math.min(
                penMaxTroughFeedForLevel(b.level),
                Math.max(12, Math.round(penMaxTroughFeedForLevel(b.level) * 0.65)),
              ),
              animals,
              nextAnimalSerial: serial,
            },
          },
        };
      }

      return t;
    }),
  };
}

function layPresetRoadRingAroundTownHall(
  initialState: TownState,
  roadType: 'DIRT_PATH' | 'COBBLE_PATH',
  decorType: PathType | null,
): TownState {
  const th = initialState.tiles.find((t) => t.building?.type === 'TOWN_HALL')?.building;
  if (!th) return initialState;

  let state: TownState = {
    ...initialState,
    inventory: CONSTRUCTION_SANDBOX_BAG,
  };

  const thW = footprintWidthFor('TOWN_HALL', th.rotated, th.level);
  const thH = footprintHeightFor('TOWN_HALL', th.rotated, th.level);
  const minR = th.microRow - 2;
  const maxR = th.microRow + thH;
  const minC = th.microCol - 2;
  const maxC = th.microCol + thW;

  for (let r = minR; r <= maxR; r += 2) {
    for (let c = minC; c <= maxC; c += 2) {
      const onPerimeter = r === minR || r === maxR || c === minC || c === maxC;
      if (!onPerimeter) continue;
      const res = placeTileItem(state, r, c, roadType, false);
      if (res.ok) state = res.newState;
    }
  }

  // Extend south & east main avenues slightly for realistic hauler routing
  for (let step = 2; step <= 8; step += 2) {
    const southRes = placeTileItem(state, maxR + step, th.microCol + 2, roadType, false);
    if (southRes.ok) state = southRes.newState;
    const eastRes = placeTileItem(state, th.microRow + 2, maxC + step, roadType, false);
    if (eastRes.ok) state = eastRes.newState;
  }

  if (decorType) {
    const cornerSpots: readonly [number, number][] = [
      [minR - 1, minC - 1],
      [minR - 1, maxC + 2],
      [maxR + 2, minC - 1],
      [maxR + 2, maxC + 2],
    ];
    for (const [dr, dc] of cornerSpots) {
      const res = placeTileItem(state, dr, dc, decorType, false);
      if (res.ok) state = res.newState;
    }
  }

  return state;
}

/**
 * Creates a deterministic, zero-overlap playtest `TownState` for `'fresh_th1'`,
 * `'homestead_th3'`, or `'artisan_th5'`.
 */
export function createDevPresetTownState(
  preset: DevPresetName,
  nowMs: number,
  worldSeed?: number,
): TownState {
  const safeNowMs = Number.isFinite(nowMs) ? Math.floor(nowMs) : Date.now();
  const resolvedSeed =
    typeof worldSeed === 'number' && Number.isFinite(worldSeed)
      ? Math.max(1, Math.floor(worldSeed))
      : preset === 'artisan_th5'
        ? 50505
        : preset === 'homestead_th3'
          ? 30303
          : 10101;

  const base = generateInitialTownState({
    worldSeed: resolvedSeed,
    initialTrueTimestampMillis: safeNowMs,
    clockSource: 'Server Clock',
    isNtpSynced: true,
    populateWilderness: true,
  });

  if (preset === 'fresh_th1') {
    return ensureTownWellPresent(base);
  }

  if (preset === 'homestead_th3') {
    let state = setTownHallLevelDev(base, 3);
    const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!;
    const tr = th.microRow;
    const tc = th.microCol;

    // Clear immediate village square around Town Hall (keeping natural ponds untouched)
    state = clearRemovableWildernessInRect(state, tr - 14, tc - 14, 34, 34);

    // 1. Build & upgrade 6 Cottages FIRST so plenty of residents are available for every building + idle villagers
    const cottageAnchors: readonly [number, number][] = [
      [tr - 8, tc - 6],
      [tr - 8, tc],
      [tr - 8, tc + 6],
      [tr - 8, tc + 12],
      [tr - 2, tc - 8],
      [tr + 4, tc - 8],
    ];
    for (const anchor of cottageAnchors) {
      state = findAndPlacePresetBuilding(state, {
        type: 'COTTAGE',
        targetLevel: 3,
        preferredAnchors: [anchor],
        staffWorker: false,
      }).state;
    }

    // 2. Rim extractors (`LOGGING_CAMP`, `STONE_QUARRY`)
    state = findAndPlacePresetBuilding(state, {
      type: 'LOGGING_CAMP',
      targetLevel: 2,
      staffWorker: true,
    }).state;
    state = findAndPlacePresetBuilding(state, {
      type: 'STONE_QUARRY',
      targetLevel: 2,
      staffWorker: true,
    }).state;

    // 3. Storage depots (`WOOD_STORAGE`, `STONE_STORAGE`, `GRANARY_BARN`)
    const storageSpecs: readonly { type: BuildingType; anchor: readonly [number, number] }[] = [
      { type: 'WOOD_STORAGE', anchor: [tr - 2, tc + 10] },
      { type: 'STONE_STORAGE', anchor: [tr + 5, tc + 10] },
      { type: 'GRANARY_BARN', anchor: [tr + 10, tc + 2] },
    ];
    for (const s of storageSpecs) {
      state = findAndPlacePresetBuilding(state, {
        type: s.type,
        targetLevel: 2,
        preferredAnchors: [s.anchor],
        staffWorker: true,
      }).state;
    }

    // 4. Farms, Windmill, Bakery, Sawmill, Chicken Coop & Sheep Pasture (TH3 unlocked!)
    const homesteadSpecs: readonly {
      type: BuildingType;
      level: number;
      anchor: readonly [number, number];
    }[] = [
      { type: 'FARM_PLOT', level: 2, anchor: [tr + 10, tc - 6] },
      { type: 'FARM_PLOT', level: 2, anchor: [tr + 10, tc - 13] },
      { type: 'WINDMILL', level: 2, anchor: [tr + 10, tc + 10] },
      { type: 'BAKERY', level: 3, anchor: [tr + 3, tc + 16] },
      { type: 'SAWMILL', level: 2, anchor: [tr - 4, tc + 16] },
      { type: 'CHICKEN_COOP', level: 2, anchor: [tr + 16, tc - 5] },
      { type: 'SHEEP_PASTURE', level: 2, anchor: [tr + 16, tc + 3] },
    ];
    for (const spec of homesteadSpecs) {
      state = findAndPlacePresetBuilding(state, {
        type: spec.type,
        targetLevel: spec.level,
        preferredAnchors: [spec.anchor],
        staffWorker: true,
      }).state;
    }

    state = layPresetRoadRingAroundTownHall(state, 'DIRT_PATH', 'WOOD_TORCH');
    state = populatePresetFarmsAndPens(state, [
      'SEED_WHEAT',
      'SEED_CORN',
      'SEED_CARROT',
    ]);

    const { inventory, seedPouch } = buildCleanPresetInventoryAndSeeds(
      state,
      {
        WOOD: 280,
        STONE: 220,
        MILLED_LUMBER: 45,
        WHEAT: 60,
        WOOL: 18,
        FLOUR: 36,
        CORN: 28,
        CARROT: 20,
        ANIMAL_FEED: 40,
        EGG: 24,
        FISH: 8,
        BREAD: 10,
        CORNBREAD: 6,
        CARROT_CAKE: 4,
      },
      {
        SEED_WHEAT: 8,
        SEED_CORN: 6,
        SEED_CARROT: 5,
      },
    );

    const th3Ready: TownState = ensureTownWellPresent({
      ...state,
      inventory,
      seedPouch,
      pantryRations: MAX_TOWN_FOOD_RATIONS,
      worldClockSeconds: DEFAULT_START_WORLD_CLOCK_SECONDS,
      dayNumber: 3,
      lastTrueTimestampMillis: safeNowMs,
      merchantLastRolledDay: 3,
    });
    return {
      ...th3Ready,
      travelingMerchant: generateTravelingMerchantVisit(
        resolvedSeed,
        3,
        3,
        0,
        undefined,
        extractMerchantTownContext(th3Ready),
      ),
    };
  }

  // `'artisan_th5'`: Thriving TH5 artisan village
  let state = setTownHallLevelDev(base, 5);
  const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!;
  const tr = th.microRow;
  const tc = th.microCol;

  state = clearRemovableWildernessInRect(state, tr - 20, tc - 20, 46, 46);

  // 1. Build & upgrade 7 Cottages (Lv.4 -> 29 residents!) so all staffed buildings work with idle villagers to spare
  const cottageAnchors: readonly [number, number][] = [
    [tr - 10, tc - 12],
    [tr - 10, tc - 6],
    [tr - 10, tc],
    [tr - 10, tc + 6],
    [tr - 10, tc + 12],
    [tr - 4, tc - 12],
    [tr + 2, tc - 12],
  ];
  for (const anchor of cottageAnchors) {
    state = findAndPlacePresetBuilding(state, {
      type: 'COTTAGE',
      targetLevel: 4,
      preferredAnchors: [anchor],
      staffWorker: false,
    }).state;
  }

  // 2. Rim extractors (2 Logging Camps + 2 Stone Quarries)
  for (let i = 0; i < 2; i += 1) {
    state = findAndPlacePresetBuilding(state, {
      type: 'LOGGING_CAMP',
      targetLevel: 3,
      staffWorker: true,
    }).state;
    state = findAndPlacePresetBuilding(state, {
      type: 'STONE_QUARRY',
      targetLevel: 3,
      staffWorker: true,
    }).state;
  }

  // 3. Storage depots (Lv.3)
  const storageSpecs: readonly { type: BuildingType; anchor: readonly [number, number] }[] = [
    { type: 'WOOD_STORAGE', anchor: [tr - 4, tc + 10] },
    { type: 'STONE_STORAGE', anchor: [tr + 3, tc + 10] },
    { type: 'GRANARY_BARN', anchor: [tr + 10, tc + 2] },
  ];
  for (const s of storageSpecs) {
    state = findAndPlacePresetBuilding(state, {
      type: s.type,
      targetLevel: 3,
      preferredAnchors: [s.anchor],
      staffWorker: true,
    }).state;
  }

  // 4. Farms, Livestock (Chicken, Sheep, Cow), and Artisan Workshops (Windmill, Bakery, Sawmill, Stonemason, Loom, Dairy, Smokehouse)
  const artisanSpecs: readonly {
    type: BuildingType;
    level: number;
    anchor: readonly [number, number];
  }[] = [
    { type: 'FARM_PLOT', level: 3, anchor: [tr + 10, tc - 6] },
    { type: 'FARM_PLOT', level: 3, anchor: [tr + 10, tc - 14] },
    { type: 'FARM_PLOT', level: 3, anchor: [tr + 18, tc - 10] },
    { type: 'WINDMILL', level: 3, anchor: [tr + 10, tc + 10] },
    { type: 'BAKERY', level: 3, anchor: [tr + 10, tc + 17] },
    { type: 'SAWMILL', level: 3, anchor: [tr - 4, tc + 18] },
    { type: 'STONEMASON', level: 2, anchor: [tr + 3, tc + 18] },
    { type: 'LOOM', level: 2, anchor: [tr - 10, tc + 18] },
    { type: 'DAIRY', level: 2, anchor: [tr + 18, tc + 10] },
    { type: 'SMOKEHOUSE', level: 2, anchor: [tr + 18, tc + 17] },
    { type: 'CHICKEN_COOP', level: 3, anchor: [tr + 18, tc - 2] },
    { type: 'SHEEP_PASTURE', level: 3, anchor: [tr + 18, tc + 4] },
    { type: 'COW_PASTURE', level: 2, anchor: [tr + 25, tc + 2] },
  ];
  for (const spec of artisanSpecs) {
    state = findAndPlacePresetBuilding(state, {
      type: spec.type,
      targetLevel: spec.level,
      preferredAnchors: [spec.anchor],
      staffWorker: true,
    }).state;
  }

  state = layPresetRoadRingAroundTownHall(state, 'COBBLE_PATH', 'WOOD_BENCH');
  state = populatePresetFarmsAndPens(state, [
    'SEED_WHEAT',
    'SEED_CORN',
    'SEED_CARROT',
    'SEED_POTATO',
    'SEED_CABBAGE',
  ]);

  const { inventory, seedPouch } = buildCleanPresetInventoryAndSeeds(
    state,
    {
      WOOD: 450,
      STONE: 380,
      MILLED_LUMBER: 110,
      CUT_STONE: 75,
      WHEAT: 90,
      FLOUR: 55,
      CORN: 36,
      CARROT: 34,
      POTATO: 30,
      CABBAGE: 24,
      ANIMAL_FEED: 70,
      EGG: 30,
      WOOL: 28,
      WOVEN_CLOTH: 18,
      MILK: 22,
      FISH: 12,
      BREAD: 12,
      CORNBREAD: 8,
      BUTTER: 8,
      CHEESE: 6,
      SMOKED_FISH: 6,
    },
    {
      SEED_WHEAT: 10,
      SEED_CORN: 8,
      SEED_CARROT: 7,
      SEED_POTATO: 6,
      SEED_CABBAGE: 5,
    },
  );

  const th5Ready: TownState = ensureTownWellPresent({
    ...state,
    inventory,
    seedPouch,
    pantryRations: MAX_TOWN_FOOD_RATIONS,
    worldClockSeconds: DEFAULT_START_WORLD_CLOCK_SECONDS,
    dayNumber: 6,
    lastTrueTimestampMillis: safeNowMs,
    merchantLastRolledDay: 6,
  });
  return {
    ...th5Ready,
    travelingMerchant: generateTravelingMerchantVisit(
      resolvedSeed,
      6,
      5,
      0,
      undefined,
      extractMerchantTownContext(th5Ready),
    ),
  };
}

const LANDING_SHOWCASE_WORLD_SEED = 30303;
const LANDING_SHOWCASE_CLOCK_SECONDS = 660; // Bright golden late-morning sunlight

/**
 * Creates a picturesque, living TH3 homestead specifically for the animated
 * 3D backdrop behind the Trade Frontier title screen & login/register menu.
 * - Pure & deterministic (never persisted or leaked into a player's live town).
 * - Fills all farm beds with lush crops and queues active craft orders on
 *   Windmill, Bakery & Sawmill so sails turn, wheels spin, and smoke rises immediately.
 */
export function createLandingShowcaseTownState(nowMs: number): TownState {
  const base = createDevPresetTownState(
    'homestead_th3',
    nowMs,
    LANDING_SHOWCASE_WORLD_SEED,
  );
  const seedCycle: readonly SeedItemId[] = ['SEED_WHEAT', 'SEED_CORN', 'SEED_CARROT'];
  let farmIdx = 0;

  return {
    ...base,
    worldClockSeconds: LANDING_SHOWCASE_CLOCK_SECONDS,
    tiles: base.tiles.map((tile) => {
      const b = tile.building;
      if (!b) return tile;

      if (b.type === 'FARM_PLOT') {
        const beds = expandFarmBedsForLevel(b.cropBeds, b.level);
        const myFarmIdx = farmIdx;
        farmIdx += 1;
        const lushBeds = beds.map((bed, idx) => {
          const seedId = seedCycle[(myFarmIdx + idx) % seedCycle.length] ?? 'SEED_WHEAT';
          const def = SEED_DEFINITIONS[seedId];
          const ratio = idx % 2 === 0 ? 0.92 : 0.68;
          return {
            bedIndex: bed.bedIndex,
            seedId,
            elapsedSeconds: Math.round(def.growSeconds * ratio),
            totalSeconds: def.growSeconds,
          };
        });
        return {
          ...tile,
          building: {
            ...b,
            cropBeds: lushBeds,
            waterCurrent: farmMaxWaterForLevel(b.level),
            waterTrip: null,
          },
        };
      }

      if (b.type === 'WINDMILL' || b.type === 'BAKERY' || b.type === 'SAWMILL') {
        const recipeId =
          b.type === 'WINDMILL'
            ? 'MILL_FLOUR'
            : b.type === 'BAKERY'
              ? 'BAKE_BREAD'
              : 'SAW_MILLED_LUMBER';
        const recipe = WORKSHOP_RECIPES[recipeId];
        return {
          ...tile,
          building: {
            ...b,
            craftQueue: [
              {
                id: `showcase_${b.id}_1`,
                recipeId,
                batchCount: 1,
                outputItem: recipe.outputItem,
                outputQty: recipe.baseOutputQty,
                paidInputs: recipe.inputs,
                elapsedSeconds: Math.round(recipe.craftSeconds * 0.25),
                totalSeconds: recipe.craftSeconds,
              },
            ],
          },
        };
      }

      return tile;
    }),
  };
}
