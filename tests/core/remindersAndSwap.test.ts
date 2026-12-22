import { describe, expect, it } from 'vitest';
import {
  BUILDING_DEFINITIONS,
  HUNGRY_WHEAT_FARM_RATE_MULT,
  SEED_DEFINITIONS,
  applyDevFinishTimers,
  applyDevGrant,
  applyElapsedTrueTime,
  assignWorkers,
  batchTileItems,
  buildingFootprintWidth,
  buildingMaxLocalUnits,
  canSwapBuildings,
  computeHomesteadReminders,
  computeMapMicroBounds,
  confirmBuildPlacement,
  demolishBuilding,
  findNearbyValidPlacement,
  generateInitialTownState,
  getItemCount,
  getTownHallLevel,
  moveBuilding,
  placeTileItem,
  plantFarmBed,
  queueWorkshopRecipe,
  setTownHallLevelDev,
  swapBuildings,
  upgradeBuilding,
  upgradeCostForTypeAndLevel,
  type EngineActionResult,
  type TownState,
} from '../../src/core';

function okState(res: EngineActionResult): TownState {
  if (!res.ok) throw new Error(`Expected ok, got ${res.code}: ${res.message}`);
  return res.newState;
}

function failCode(res: EngineActionResult): string {
  if (res.ok) throw new Error(`Expected failure, got ok: ${res.message}`);
  return res.code;
}

function createCleanTown(thLevel = 4): TownState {
  const base = setTownHallLevelDev(
    generateInitialTownState({
      worldSeed: 2026_42,
      initialTrueTimestampMillis: 1_760_000_000_000,
      populateWilderness: false,
    }),
    thLevel,
  );
  let state: TownState = {
    ...base,
    wildTrees: [],
    groundObstacles: [],
    ponds: [],
    pantryRations: 500,
    inventory: {
      WOOD: 5_000,
      STONE: 5_000,
      WHEAT: 2_000,
      FLOUR: 200,
      MILLED_LUMBER: 1_000,
      CUT_STONE: 500,
      WOOL: 500,
    },
    seedPouch: {
      SEED_WHEAT: 20,
      SEED_CARROT: 20,
      SEED_CORN: 20,
    },
  };
  // Build and finish 2 starter Cottages (and upgrade one to Lv.2) so tests have plenty of idle villagers
  state = okState(confirmBuildPlacement(state, 'COTTAGE', 62, 62));
  state = okState(applyDevFinishTimers(state, 'BUILDS'));
  state = okState(confirmBuildPlacement(state, 'COTTAGE', 62, 54));
  state = okState(applyDevFinishTimers(state, 'BUILDS'));
  const firstCot = state.tiles.find((t) => t.building?.type === 'COTTAGE')!;
  state = okState(upgradeBuilding(state, firstCot.row, firstCot.col));
  state = okState(applyDevFinishTimers(state, 'BUILDS'));
  return state;
}

describe('Opt-In Local Notification Reminder Planner (computeHomesteadReminders)', () => {
  it('returns empty list when idle, schedules build/upgrade slot 1001 with 120s grouping and <15s suppression', () => {
    const nowMs = 1_760_000_000_000;
    let state = createCleanTown(3);
    expect(computeHomesteadReminders(state, nowMs)).toEqual([]);

    // Place a Cottage (initial build)
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    const cotTile = state.tiles.find(
      (t) => t.building?.type === 'COTTAGE' && t.building.isUnderConstruction,
    )!;
    const cotShort: TownState = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.row === cotTile.row && t.col === cotTile.col && t.building
          ? { ...t, building: { ...t.building, constructionSecondsRemaining: 10 } }
          : t,
      ),
    };
    // < 15s lead time is suppressed!
    expect(computeHomesteadReminders(cotShort, nowMs)).toEqual([]);

    // 45s build -> Construction Complete
    const cot45: TownState = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.row === cotTile.row && t.col === cotTile.col && t.building
          ? { ...t, building: { ...t.building, constructionSecondsRemaining: 45 } }
          : t,
      ),
    };
    const rem1 = computeHomesteadReminders(cot45, nowMs);
    expect(rem1).toHaveLength(1);
    expect(rem1[0]).toEqual({
      id: 1001,
      kind: 'build',
      triggerAtMs: nowMs + 45_000,
      title: 'Construction Complete',
      body: 'Cottage construction finished!',
    });

    // Finish cottage, place 2 more buildings, and start Town Hall upgrade + 2 other builds:
    // Town Hall Lv.3 -> Lv.4 finishing in 60s, Cottage finishing in 150s (+90s <= 120s -> grouped),
    // Bakery finishing in 240s (+180s > 120s -> NOT grouped)
    let multi = okState(applyDevFinishTimers(state, 'BUILDS'));
    multi = okState(confirmBuildPlacement(multi, 'WOOD_STORAGE', 20, 28));
    multi = okState(confirmBuildPlacement(multi, 'BAKERY', 20, 36));
    multi = okState(upgradeBuilding(multi, 3, 3));
    multi = {
      ...multi,
      tiles: multi.tiles.map((t) => {
        if (!t.building) return t;
        if (t.building.type === 'TOWN_HALL') {
          return {
            ...t,
            building: { ...t.building, constructionSecondsRemaining: 60 },
          };
        }
        if (t.building.type === 'WOOD_STORAGE' && t.building.isUnderConstruction) {
          return {
            ...t,
            building: { ...t.building, constructionSecondsRemaining: 150 },
          };
        }
        if (t.building.type === 'BAKERY') {
          return {
            ...t,
            building: { ...t.building, constructionSecondsRemaining: 240 },
          };
        }
        return t;
      }),
    };

    const remMulti = computeHomesteadReminders(multi, nowMs);
    expect(remMulti).toHaveLength(1);
    expect(remMulti[0]).toEqual({
      id: 1001,
      kind: 'build',
      triggerAtMs: nowMs + 60_000,
      title: 'Upgrade Complete',
      body: 'Town Hall Lv.4 is ready! (+1 more soon)',
    });
  });

  it('schedules staffed farm harvest slot 1002 respecting 2-worker speed, hungry wheat rule, crate weight cap, 120s grouping, and max 2 items', () => {
    const nowMs = 1_760_000_000_000;
    let state = createCleanTown(4);
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 28));
    state = okState(confirmBuildPlacement(state, 'FARM_PLOT', 50, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));

    // Promote Farm Plot to Lv.5 (4 beds, accepts 2 Farmers -> 1.5x speed!)
    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.row === farmTile.row && t.col === farmTile.col && t.building
          ? { ...t, building: { ...t.building, level: 5, waterCurrent: 60 } }
          : t,
      ),
    };
    state = okState(assignWorkers(state, farmTile.row, farmTile.col, 1));
    state = okState(plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT'));

    // 1. Unstaffed farm produces zero harvest reminders
    const unstaffed = okState(assignWorkers(state, farmTile.row, farmTile.col, -1));
    expect(computeHomesteadReminders(unstaffed, nowMs)).toEqual([]);

    // 2. 1-worker Wheat bed (full growSeconds)
    const wheatGrowSec = SEED_DEFINITIONS.SEED_WHEAT.growSeconds;
    const rem1W = computeHomesteadReminders(state, nowMs);
    expect(rem1W).toHaveLength(1);
    expect(rem1W[0]).toEqual({
      id: 1002,
      kind: 'harvest',
      triggerAtMs: nowMs + wheatGrowSec * 1000,
      title: 'Crops Ready to Harvest',
      body: 'Your Wheat harvest is ready to gather!',
    });

    // 3. 2-worker Farm Plot applies exact 1.5x production speed multiplier!
    const twoWorkers = okState(assignWorkers(state, farmTile.row, farmTile.col, 1));
    const rem2W = computeHomesteadReminders(twoWorkers, nowMs);
    expect(rem2W).toHaveLength(1);
    expect(rem2W[0]!.triggerAtMs).toBe(Math.round(nowMs + (wheatGrowSec / 1.5) * 1000));

    // 4. Hungry state (0 Pantry Rations): skips Carrot bed, applies HUNGRY_WHEAT_FARM_RATE_MULT to Wheat!
    let mixedCrops = okState(plantFarmBed(state, farmTile.row, farmTile.col, 1, 'SEED_CARROT'));
    // Make Carrot nearly ripe (30s left) while Wheat has 120s left
    mixedCrops = {
      ...mixedCrops,
      pantryRations: 0,
      tiles: mixedCrops.tiles.map((t) =>
        t.row === farmTile.row && t.col === farmTile.col && t.building
          ? {
              ...t,
              building: {
                ...t.building,
                cropBeds: t.building.cropBeds!.map((bed) =>
                  bed.bedIndex === 0
                    ? { ...bed, elapsedSeconds: bed.totalSeconds - 120 }
                    : bed.bedIndex === 1
                      ? { ...bed, elapsedSeconds: bed.totalSeconds - 30 }
                      : bed,
                ),
              },
            }
          : t,
      ),
    };
    const remHungry = computeHomesteadReminders(mixedCrops, nowMs);
    expect(remHungry).toHaveLength(1);
    // At 0 Rations (Starving), ALL crops progress at 50% speed (Carrot has 30s/0.5 = 60s left; Wheat has 120s/0.5 = 240s left)
    expect(remHungry[0]!.body).toBe('Your Carrot harvest is ready to gather!');
    expect(remHungry[0]!.triggerAtMs).toBe(
      Math.round(nowMs + (30 / HUNGRY_WHEAT_FARM_RATE_MULT) * 1000),
    );

    // 5. Full local crate suppresses harvest reminder cleanly
    const farmB = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    const maxUnits = buildingMaxLocalUnits(farmB);
    const fullCrate: TownState = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.row === farmTile.row && t.col === farmTile.col && t.building
          ? {
              ...t,
              building: {
                ...t.building,
                storedItems: { WHEAT: maxUnits },
              },
            }
          : t,
      ),
    };
    expect(computeHomesteadReminders(fullCrate, nowMs)).toEqual([]);

    // 6. Grouping 3 beds within 120s + 1 construction -> max 2 reminders [1001, 1002]
    let grouped = okState(plantFarmBed(state, farmTile.row, farmTile.col, 1, 'SEED_WHEAT'));
    grouped = okState(plantFarmBed(grouped, farmTile.row, farmTile.col, 2, 'SEED_CARROT'));
    grouped = okState(plantFarmBed(grouped, farmTile.row, farmTile.col, 3, 'SEED_CORN'));
    grouped = okState(confirmBuildPlacement(grouped, 'BAKERY', 20, 40));
    grouped = {
      ...grouped,
      tiles: grouped.tiles.map((t) => {
        if (t.building?.type === 'BAKERY') {
          return { ...t, building: { ...t.building, constructionSecondsRemaining: 90 } };
        }
        if (t.row === farmTile.row && t.col === farmTile.col && t.building) {
          return {
            ...t,
            building: {
              ...t.building,
              cropBeds: [
                { bedIndex: 0, seedId: 'SEED_WHEAT', elapsedSeconds: 200, totalSeconds: 240 }, // 40s
                { bedIndex: 1, seedId: 'SEED_WHEAT', elapsedSeconds: 140, totalSeconds: 240 }, // 100s (+60 <= 120)
                { bedIndex: 2, seedId: 'SEED_CARROT', elapsedSeconds: 140, totalSeconds: 300 }, // 160s (+120 <= 120)
                { bedIndex: 3, seedId: 'SEED_CORN', elapsedSeconds: 10, totalSeconds: 400 }, // 390s (+350 > 120)
              ],
            },
          };
        }
        return t;
      }),
    };

    const both = computeHomesteadReminders(grouped, nowMs);
    expect(both).toHaveLength(2);
    expect(both[0]!.id).toBe(1001);
    expect(both[0]!.kind).toBe('build');
    expect(both[1]!.id).toBe(1002);
    expect(both[1]!.kind).toBe('harvest');
    expect(both[1]!.triggerAtMs).toBe(nowMs + 40_000);
    expect(both[1]!.body).toBe('3 crop beds are ready to harvest!');
  });
});

describe('Same-Footprint Building Swap & Nearby Placement Auto-Nudge', () => {
  it('swaps two same-footprint buildings preserving full state and returning Hauler cargo safely with zero loss', () => {
    let state = createCleanTown(4);
    state = okState(confirmBuildPlacement(state, 'BAKERY', 20, 30));
    state = okState(confirmBuildPlacement(state, 'GRANARY_BARN', 20, 40));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));

    const bakeryTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const barnTile = state.tiles.find((t) => t.building?.type === 'GRANARY_BARN')!;

    state = okState(assignWorkers(state, bakeryTile.row, bakeryTile.col, 1));
    state = okState(assignWorkers(state, barnTile.row, barnTile.col, 1));
    state = okState(queueWorkshopRecipe(state, bakeryTile.row, bakeryTile.col, 'BAKE_BREAD'));

    // Give Bakery local stored items & customName, and put Granary & Barn (6x6) mid-haul FROM Bakery (6x6)!
    const bakeryId = bakeryTile.building!.id;
    const barnId = barnTile.building!.id;
    state = {
      ...state,
      tiles: state.tiles.map((t) => {
        if (t.building?.id === bakeryId) {
          return {
            ...t,
            building: {
              ...t.building,
              level: 2,
              customName: 'Hearth Oven',
              storedItems: { FLOUR: 4 },
              productionProgress: 0.42,
              cycleSecondsElapsed: 17,
            },
          };
        }
        if (t.building?.id === barnId) {
          return {
            ...t,
            building: {
              ...t.building,
              level: 3,
              customName: 'South Barn',
              haulerTrip: {
                phase: 'TO_DROPOFF',
                targetBuildingId: bakeryId,
                cargo: { FLOUR: 9 },
                carryUnits: 9,
                legElapsedSeconds: 2,
                legTotalSeconds: 6,
              },
            },
          };
        }
        return t;
      }),
    };

    expect(canSwapBuildings(state, barnId, bakeryId).ok).toBe(true);
    const swapped = okState(
      swapBuildings(state, barnId, bakeryId, { rotated: true, awaitPhysicalArrival: true }),
    );

    const newBarn = swapped.tiles.find((t) => t.building?.id === barnId)!.building!;
    const newBakery = swapped.tiles.find((t) => t.building?.id === bakeryId)!.building!;

    // Coordinates & host tiles exchanged
    expect(newBarn.microRow).toBe(20);
    expect(newBarn.microCol).toBe(30);
    expect(newBarn.row).toBe(bakeryTile.row);
    expect(newBarn.col).toBe(bakeryTile.col);
    expect(newBarn.rotated).toBe(true);
    expect(newBarn.haulerTrip).toBeNull();
    expect(newBarn.workerArrived).toBe(false);
    expect(newBarn.level).toBe(3);
    expect(newBarn.customName).toBe('South Barn');

    expect(newBakery.microRow).toBe(20);
    expect(newBakery.microCol).toBe(40);
    expect(newBakery.row).toBe(barnTile.row);
    expect(newBakery.col).toBe(barnTile.col);
    expect(newBakery.workerArrived).toBe(false);
    expect(newBakery.level).toBe(2);
    expect(newBakery.customName).toBe('Hearth Oven');
    expect(newBakery.productionProgress).toBe(0.42);
    expect(newBakery.cycleSecondsElapsed).toBe(17);
    expect(newBakery.craftQueue).toHaveLength(1);
    // All 9 carried FLOUR returned safely to Bakery's crate (4 + 9 = 13)!
    expect(getItemCount(newBakery.storedItems, 'FLOUR')).toBe(13);

    // moveBuilding with swapBuildingId works cleanly & rejects stale coordinates with SWAP_TARGET_MISMATCH
    const stale = moveBuilding(swapped, barnId, 20, 30, false, { swapBuildingId: bakeryId });
    expect(failCode(stale)).toBe('SWAP_TARGET_MISMATCH');

    const swapBack = okState(
      moveBuilding(swapped, barnId, newBakery.microRow, newBakery.microCol, false, {
        swapBuildingId: bakeryId,
      }),
    );
    expect(swapBack.tiles.find((t) => t.building?.id === barnId)!.building!.microCol).toBe(40);
    expect(swapBack.tiles.find((t) => t.building?.id === bakeryId)!.building!.microCol).toBe(30);
  });

  it('rejects swaps across mismatched footprints, under-construction buildings, and rim buildings', () => {
    let state = createCleanTown(4);
    state = okState(confirmBuildPlacement(state, 'FARM_PLOT', 50, 20));
    state = okState(confirmBuildPlacement(state, 'CHICKEN_COOP', 50, 32));
    const forestTile = state.tiles.find((t) => t.terrain === 'FOREST')!;
    state = okState(
      confirmBuildPlacement(state, 'LOGGING_CAMP', forestTile.row * 10, forestTile.col * 10),
    );
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'BAKERY', 20, 30)); // stays under construction

    const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!;
    const cot = state.tiles.find((t) => t.building?.type === 'COTTAGE')!.building!;
    const bak = state.tiles.find((t) => t.building?.type === 'BAKERY')!.building!;
    const farm = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    const coop = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!.building!;
    const camp = state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!.building!;

    // 8x8 Farm Plot Lv.1 <-> 8x8 Chicken Coop Lv.1 succeeds!
    expect(canSwapBuildings(state, farm.id, coop.id).ok).toBe(true);

    // 6x6 Cottage <-> 10x10 Town Hall rejected
    expect(failCode(canSwapBuildings(state, cot.id, th.id))).toBe('FOOTPRINT_OBSTRUCTED');
    // Under-construction Bakery rejected
    expect(failCode(canSwapBuildings(state, cot.id, bak.id))).toBe('UNDER_CONSTRUCTION');
    // Rim building rejected
    expect(failCode(canSwapBuildings(state, cot.id, camp.id))).toBe('CANNOT_MOVE_BUILDING');
    // Self swap rejected
    expect(failCode(canSwapBuildings(state, cot.id, cot.id))).toBe('CANNOT_MOVE_BUILDING');
  });

  it('supports magnetic same-footprint swap and radius-1 cardinal/diagonal auto-nudge in findNearbyValidPlacement', () => {
    let state = createCleanTown(4);
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(confirmBuildPlacement(state, 'BAKERY', 20, 32));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));

    const cot = state.tiles.find((t) => t.building?.type === 'COTTAGE')!.building!;
    const bak = state.tiles.find((t) => t.building?.type === 'BAKERY')!.building!;

    // 1. Direct valid placement -> exact spot, no swap
    const direct = findNearbyValidPlacement(state, 'COTTAGE', 44, 44, 44.2, 44.1, false);
    expect(direct).toEqual({
      microRow: 44,
      microCol: 44,
      isValid: true,
      swapBuildingId: null,
      swapBuildingType: null,
    });

    // 2. Magnetic swap when moving Cottage with cursor inside Bakery (20..25, 32..37)
    const magSwap = findNearbyValidPlacement(state, 'COTTAGE', 20, 31, 20.4, 31.6, false, {
      movingBuildingId: cot.id,
      checkLevel: cot.level,
      cursorMicroRow: 23,
      cursorMicroCol: 34,
    });
    expect(magSwap).toEqual({
      microRow: bak.microRow,
      microCol: bak.microCol,
      isValid: true,
      swapBuildingId: bak.id,
      swapBuildingType: 'BAKERY',
    });

    // 3. Magnetic swap disabled when allowSwap=false OR expanding upgrade (checkLevel !== level)
    const noSwap = findNearbyValidPlacement(state, 'COTTAGE', 20, 31, 20.1, 31.1, false, {
      movingBuildingId: cot.id,
      checkLevel: cot.level,
      cursorMicroRow: 23,
      cursorMicroCol: 34,
      allowSwap: false,
    });
    expect(noSwap.swapBuildingId).toBeNull();

    // 4. Cursor on open grass grazing Bakery by 1 cell (rawCol=27 -> 27..32 grazes Bakery col 32) -> nudges cardinally to col=26!
    const nudgeLeft = findNearbyValidPlacement(state, 'COTTAGE', 20, 27, 20.1, 26.8, false, {
      movingBuildingId: cot.id,
      checkLevel: cot.level,
      cursorMicroRow: 23,
      cursorMicroCol: 30,
    });
    expect(nudgeLeft).toEqual({
      microRow: 20,
      microCol: 26,
      isValid: true,
      swapBuildingId: null,
      swapBuildingType: null,
    });

    // 5. Diagonal fallback when all 4 cardinal offsets are blocked by an inside corner of fences
    // Place fences along row 45 (cols 45..54) and col 45 (rows 45..54), then ask to place a 6x6 Cottage at (45, 45):
    // Cardinals: (44,45) hits col 45, (46,45) hits col 45, (45,44) hits row 45, (45,46) hits row 45 -> ALL 4 cardinals blocked!
    // Diagonal (46, 46) -> rows 46..51, cols 46..51 -> completely clear!
    let corner = state;
    for (let i = 0; i < 10; i += 1) {
      corner = okState(placeTileItem(corner, 45, 45 + i, 'WOOD_FENCE'));
      if (i > 0) corner = okState(placeTileItem(corner, 45 + i, 45, 'WOOD_FENCE'));
    }
    const diag = findNearbyValidPlacement(corner, 'COTTAGE', 45, 45, 45.4, 45.4, false);
    expect(diag).toEqual({
      microRow: 46,
      microCol: 46,
      isValid: true,
      swapBuildingId: null,
      swapBuildingType: null,
    });

    // Verify building definitions remain consistent
    expect(BUILDING_DEFINITIONS.COTTAGE.blueprint.footprintWidth).toBe(6);
  });

  it('rejects upgrade relocation when resources are insufficient even if boxed in', () => {
    let state = createCleanTown(3);
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(confirmBuildPlacement(state, 'FARM_PLOT', 52, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    let farm = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    state = okState(upgradeBuilding(state, farm.row, farm.col));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    farm = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    state = okState(placeTileItem(state, farm.building!.microRow + 8, farm.building!.microCol, 'WOOD_FENCE'));

    // Empty inventory -> INSUFFICIENT_RESOURCES takes precedence over EXPANSION_NEEDS_SPACE
    const broke: TownState = { ...state, inventory: {} };
    expect(failCode(upgradeBuilding(broke, farm.row, farm.col))).toBe('INSUFFICIENT_RESOURCES');

    // Grant resources -> now EXPANSION_NEEDS_SPACE fires!
    const funded = okState(
      applyDevGrant(broke, { items: { WOOD: 500, STONE: 500, WHEAT: 100, MILLED_LUMBER: 100 } }),
    );
    expect(failCode(upgradeBuilding(funded, farm.row, farm.col))).toBe('EXPANSION_NEEDS_SPACE');
  });

  it('preserves 3rd-party Hauler cargo across swapped buildings, expands off-center swapped Town Hall, refunds roads on relocate-upgrade, and conserves batch tile items', () => {
    let state = createCleanTown(4);
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'FARM_PLOT', 48, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    let farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    state = okState(upgradeBuilding(state, farmTile.row, farmTile.col));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    state = okState(upgradeBuilding(state, farmTile.row, farmTile.col));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const thTile0 = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;

    // 1. Swapping 10x10 TOWN_HALL with 10x10 FARM_PLOT Lv.3 still upgrades & expands island cleanly off (3,3)
    let thSwapped = okState(swapBuildings(state, thTile0.building!.id, farmTile.building!.id));
    const movedThTile = thSwapped.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;
    expect(movedThTile.row).not.toBe(3);
    const th5Cost = upgradeCostForTypeAndLevel('TOWN_HALL', 4)!;
    thSwapped = okState(applyDevGrant(thSwapped, { items: th5Cost.items }));
    thSwapped = okState(upgradeBuilding(thSwapped, movedThTile.row, movedThTile.col));
    const steppedTh5 = okState(
      applyElapsedTrueTime(thSwapped, state.lastTrueTimestampMillis + 86_400 * 1000),
    );
    expect(getTownHallLevel(steppedTh5)).toBe(5);
    expect(computeMapMicroBounds(steppedTh5).grassMaxMicroRow).toBe(89);

    // 2. 3rd-party Barn Hauler mid-dropoff from Bakery preserves 100% of cargo when Bakery swaps with Cottage
    state = okState(confirmBuildPlacement(state, 'BAKERY', 20, 28));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'GRANARY_BARN', 20, 36));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const cotTile = state.tiles.find((t) => t.building?.type === 'COTTAGE')!;
    const barnTile = state.tiles.find((t) => t.building?.type === 'GRANARY_BARN')!;
    state = okState(assignWorkers(state, barnTile.row, barnTile.col, 1));
    const flourBefore = getItemCount(state.inventory, 'FLOUR') + 12 + 8;
    let haulState: TownState = {
      ...state,
      tiles: state.tiles.map((t) => {
        if (t.building?.id === bakTile.building!.id) {
          return { ...t, building: { ...t.building, storedItems: { FLOUR: 12 } } };
        }
        if (t.building?.id === barnTile.building!.id) {
          return {
            ...t,
            building: {
              ...t.building,
              haulerTrip: {
                phase: 'TO_DROPOFF',
                targetBuildingId: bakTile.building!.id,
                cargo: { FLOUR: 8 },
                carryUnits: 8,
                legElapsedSeconds: 2,
                legTotalSeconds: 5,
              },
            },
          };
        }
        return t;
      }),
    };
    haulState = okState(swapBuildings(haulState, bakTile.building!.id, cotTile.building!.id));
    haulState = okState(applyElapsedTrueTime(haulState, state.lastTrueTimestampMillis + 10_000));
    const bakAfter = haulState.tiles.find((t) => t.building?.id === bakTile.building!.id)!.building!;
    const barnAfter = haulState.tiles.find((t) => t.building?.id === barnTile.building!.id)!.building!;
    expect(
      getItemCount(haulState.inventory, 'FLOUR') +
        getItemCount(bakAfter.storedItems, 'FLOUR') +
        getItemCount(barnAfter.haulerTrip?.cargo ?? {}, 'FLOUR'),
    ).toBe(flourBefore);

    // 3. Relocate-upgrade onto DIRT_PATH refunds road 100%, reserves target footprint, and demolishes with 50% mid-upgrade refund
    let relState = okState(confirmBuildPlacement(state, 'CHICKEN_COOP', 48, 34));
    relState = okState(applyDevFinishTimers(relState, 'BUILDS'));
    let coopTile = relState.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    relState = okState(upgradeBuilding(relState, coopTile.row, coopTile.col));
    relState = okState(applyDevFinishTimers(relState, 'BUILDS'));
    coopTile = relState.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    relState = okState(upgradeBuilding(relState, coopTile.row, coopTile.col));
    relState = okState(applyDevFinishTimers(relState, 'BUILDS'));
    coopTile = relState.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    const woodBeforeRoad = getItemCount(relState.inventory, 'WOOD');
    relState = okState(placeTileItem(relState, 48, 46, 'DIRT_PATH'));
    const upgCost4 = upgradeCostForTypeAndLevel('CHICKEN_COOP', 3)!;
    relState = okState(
      upgradeBuilding(relState, coopTile.row, coopTile.col, {
        targetMicroRow: 48,
        targetMicroCol: 46,
      }),
    );
    expect(getItemCount(relState.inventory, 'WOOD')).toBe(
      woodBeforeRoad - (upgCost4.items.WOOD ?? 0),
    );
    const relocatedCoop = relState.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!.building!;
    expect(buildingFootprintWidth(relocatedCoop)).toBe(10);
    expect(demolishBuilding(relState, relocatedCoop.row, relocatedCoop.col).ok).toBe(true);

    // 4. BATCH_TILE_ITEMS place -> upgrade -> remove enforces 50% cap-clamped refund (Exploit #1 guard)
    const underCapState: TownState = {
      ...state,
      inventory: { ...state.inventory, STONE: 200 },
    };
    const batchRes = okState(
      batchTileItems(underCapState, [
        { op: 'PLACE', microRow: 40, microCol: 40, pathType: 'DIRT_PATH' },
        { op: 'PLACE', microRow: 40, microCol: 41, pathType: 'DIRT_PATH' },
        { op: 'PLACE', microRow: 40, microCol: 40, pathType: 'COBBLE_PATH' },
        { op: 'REMOVE', microRow: 41, microCol: 41 },
      ]),
    );
    // 20 Stone spent for Stone Path -> 50% (10 Stone) refunded on remove -> net 190 Stone
    expect(getItemCount(batchRes.inventory, 'STONE')).toBe(190);
  });
});
