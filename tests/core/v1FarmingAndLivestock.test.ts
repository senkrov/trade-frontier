import { describe, expect, it } from 'vitest';
import {
  LIVESTOCK_SPECS,
  SECOND_WORKER_UNLOCK_LEVEL,
  applyDevFinishTimers,
  applyDevGrant,
  applyElapsedTrueTime,
  assignWorkers,
  breedLivestockAnimal,
  buildingFootprintWidth,
  buildingMaxWorkers,
  buildingProductionSpeedMultiplier,
  buyLivestockAnimal,
  calculateFoodDrainPerHour,
  calculateProductionRatesPerHour,
  collectBuildingItem,
  confirmBuildPlacement,
  demolishBuilding,
  describeBuildingUpgrade,
  deserializeTownState,
  effectiveHungerEffortIntervalSeconds,
  farmPlotBedCountForLevel,
  generateInitialTownState,
  getItemCount,
  getSeedCount,
  harvestReadyAnimal,
  maxWorkersForBuildingLevel,
  plantFarmBed,
  refillLivestockTrough,
  rimOutputPerCycleForLevel,
  sellLivestockAnimal,
  serializeTownState,
  setTownHallLevelDev,
  shortUpgradeBenefitLabel,
  upgradeBuilding,
  type TownState,
} from '../../src/core';

function fastTown(): TownState {
  let state = generateInitialTownState({
    worldSeed: 4242,
    initialTrueTimestampMillis: 1_000_000,
    populateWilderness: false,
  });
  const grant = applyDevGrant(state, {
    pantryRations: 500,
    items: {
      WOOD: 12_000,
      STONE: 12_000,
      WHEAT: 500,
      ANIMAL_FEED: 200,
      MILLED_LUMBER: 2_000,
      CUT_STONE: 1_500,
      WOOL: 500,
      WOVEN_CLOTH: 400,
    },
    seeds: { SEED_WHEAT: 20, SEED_CARROT: 20 },
  });
  expect(grant.ok).toBe(true);
  state = grant.ok ? grant.newState : state;
  return state;
}

describe('v1.0 Expanding Multi-Bed Farm Plots & Zero-Gold 4-Species Livestock Lifecycle', () => {
  it('enforces assigned Farmer for manual planting, harvests into crate, rolls hybrid seeds, and expands 8x8 -> 10x10', () => {
    let state = fastTown();

    for (const [r, c] of [[20, 20], [20, 28], [20, 36]] as const) {
      const res = confirmBuildPlacement(state, 'COTTAGE', r, c, false);
      expect(res.ok).toBe(true);
      state = res.ok ? res.newState : state;
      const fin = applyDevFinishTimers(state, 'BUILDS');
      state = fin.ok ? fin.newState : state;
    }

    // Upgrade Town Hall to TH3 (pure material + 1 idle builder requirement!) so Farm can upgrade Lv.1 -> Lv.2 -> Lv.3
    for (const target of [2, 3]) {
      const thTile = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;
      const upTh = upgradeBuilding(state, thTile.row, thTile.col);
      expect(upTh.ok, `TH->${target}: ${upTh.ok ? '' : upTh.message}`).toBe(true);
      state = upTh.ok ? upTh.newState : state;
      const fin = applyDevFinishTimers(state, 'BUILDS');
      state = fin.ok ? fin.newState : state;
    }

    state = { ...state, wildTrees: [], groundObstacles: [], ponds: [] };

    const placeFarm = confirmBuildPlacement(state, 'FARM_PLOT', 52, 20, false);
    expect(placeFarm.ok, placeFarm.ok ? '' : placeFarm.message).toBe(true);
    state = placeFarm.ok ? placeFarm.newState : state;
    state = (applyDevFinishTimers(state, 'BUILDS') as { ok: true; newState: TownState }).newState;

    let farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    expect(farmTile.building!.cropBeds?.length).toBe(2);
    expect(buildingFootprintWidth(farmTile.building!)).toBe(8);

    const unstaffedPlant = plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT');
    expect(unstaffedPlant.ok).toBe(false);
    if (!unstaffedPlant.ok) expect(unstaffedPlant.code).toBe('NO_WORKER_ASSIGNED');

    state = (assignWorkers(state, farmTile.row, farmTile.col, 1) as { ok: true; newState: TownState }).newState;
    const seedsBefore = getSeedCount(state.seedPouch, 'SEED_WHEAT');
    const planted = plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT');
    expect(planted.ok).toBe(true);
    state = planted.ok ? planted.newState : state;
    expect(getSeedCount(state.seedPouch, 'SEED_WHEAT')).toBe(seedsBefore - 1);

    const ticked = applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 185_000, {
      simulateVirtualHaulers: false,
    });
    expect(ticked.ok).toBe(true);
    state = ticked.ok ? ticked.newState : state;
    farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    expect(farmTile.building!.cropBeds![0]!.seedId).toBeNull();
    expect(getItemCount(farmTile.building!.storedItems, 'WHEAT')).toBe(5);

    const wheatBefore = getItemCount(state.inventory, 'WHEAT');
    const collected = collectBuildingItem(state, farmTile.row, farmTile.col, 'WHEAT');
    expect(collected.ok).toBe(true);
    state = collected.ok ? collected.newState : state;
    expect(getItemCount(state.inventory, 'WHEAT')).toBe(wheatBefore + 5);

    const up2 = upgradeBuilding(state, farmTile.row, farmTile.col);
    expect(up2.ok).toBe(true);
    state = (applyDevFinishTimers(up2.ok ? up2.newState : state, 'BUILDS') as { ok: true; newState: TownState }).newState;
    farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    expect(buildingFootprintWidth(farmTile.building!)).toBe(8);
    expect(farmTile.building!.cropBeds?.length).toBe(3);

    const up3 = upgradeBuilding(state, farmTile.row, farmTile.col);
    expect(up3.ok, up3.ok ? '' : up3.message).toBe(true);
    state = (applyDevFinishTimers(up3.ok ? up3.newState : state, 'BUILDS') as { ok: true; newState: TownState }).newState;
    farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    expect(buildingFootprintWidth(farmTile.building!)).toBe(10);
    expect(farmTile.building!.cropBeds?.length).toBe(4);

    // Every level Lv.1..10 adds +1 new crop bed (2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8 -> 9 -> 10 -> 11)
    for (let lv = 1; lv <= 10; lv += 1) {
      expect(farmPlotBedCountForLevel(lv)).toBe(lv + 1);
    }
  });

  it('starts every newly constructed Livestock Pen with 2 starter adults (both real-time and dev finish), acquires extras via feed+materials, and rehomes for supplies', () => {
    let state = fastTown();
    for (const [r, c] of [[20, 20], [20, 28], [20, 36]] as const) {
      state = (confirmBuildPlacement(state, 'COTTAGE', r, c, false) as { ok: true; newState: TownState }).newState;
      state = (applyDevFinishTimers(state, 'BUILDS') as { ok: true; newState: TownState }).newState;
    }
    const thTile = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;
    // Upgrade TH1 -> TH2 -> TH3 so Chicken Coop unlocks
    state = (upgradeBuilding(state, thTile.row, thTile.col) as { ok: true; newState: TownState }).newState;
    state = (applyDevFinishTimers(state, 'BUILDS') as { ok: true; newState: TownState }).newState;
    state = (upgradeBuilding(state, thTile.row, thTile.col) as { ok: true; newState: TownState }).newState;
    state = (applyDevFinishTimers(state, 'BUILDS') as { ok: true; newState: TownState }).newState;
    state = { ...state, wildTrees: [], groundObstacles: [], ponds: [] };

    const placed = confirmBuildPlacement(state, 'CHICKEN_COOP', 42, 30, false);
    expect(placed.ok, placed.ok ? '' : placed.message).toBe(true);
    state = placed.ok ? placed.newState : state;
    let coop = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    expect(coop.building!.livestock!.animals.length).toBe(0);

    const finishedReal = applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 65_000, {
      simulateVirtualHaulers: false,
    });
    expect(finishedReal.ok).toBe(true);
    state = finishedReal.ok ? finishedReal.newState : state;
    coop = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    expect(coop.building!.isUnderConstruction).toBe(false);
    expect(coop.building!.livestock!.animals.length).toBe(2);
    expect(coop.building!.livestock!.animals.every((a) => a.stage === 'ADULT')).toBe(true);

    state = (assignWorkers(state, coop.row, coop.col, 1) as { ok: true; newState: TownState }).newState;

    state = (refillLivestockTrough(state, coop.row, coop.col, 12) as { ok: true; newState: TownState }).newState;
    const bred = breedLivestockAnimal(state, coop.row, coop.col);
    expect(bred.ok, bred.ok ? '' : bred.message).toBe(true);
    state = bred.ok ? bred.newState : state;

    coop = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    expect(coop.building!.livestock!.animals.length).toBe(3);
    expect(coop.building!.livestock!.animals[2]!.stage).toBe('BABY');

    for (let h = 0; h < 4; h += 1) {
      state = (applyDevGrant(state, { pantryRations: 200, items: { ANIMAL_FEED: 40 } }) as { ok: true; newState: TownState }).newState;
      const ref = refillLivestockTrough(state, coop.row, coop.col, 12);
      if (ref.ok) state = ref.newState;
      const tick = applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 3_600_000, {
        simulateVirtualHaulers: false,
      });
      expect(tick.ok).toBe(true);
      state = tick.ok ? tick.newState : state;
    }

    coop = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    expect(getItemCount(coop.building!.storedItems, 'EGG')).toBeGreaterThan(20);
    expect(getItemCount(coop.building!.storedItems, 'CHICKEN_MEAT')).toBeGreaterThanOrEqual(1);
    expect(coop.building!.livestock!.animals.length).toBe(2);

    const readyOne = coop.building!.livestock!.animals.find(
      (a) => a.stage === 'READY_FOR_HARVEST',
    );
    expect(readyOne).toBeDefined();
    const manualHarvest = harvestReadyAnimal(state, coop.row, coop.col, readyOne!.id);
    expect(manualHarvest.ok).toBe(true);
    state = manualHarvest.ok ? manualHarvest.newState : state;

    const spec = LIVESTOCK_SPECS.CHICKEN;
    expect(LIVESTOCK_SPECS.PIG.breedFeedCost).toBe(4);
    expect(LIVESTOCK_SPECS.PIG.meatYieldQty).toBe(6);
    const brokeAcq = buyLivestockAnimal({ ...state, inventory: {} }, coop.row, coop.col);
    expect(brokeAcq.ok).toBe(false);
    if (!brokeAcq.ok) expect(brokeAcq.code).toBe('INSUFFICIENT_RESOURCES');

    state = { ...state, inventory: { WOOD: 100, WHEAT: 100, ANIMAL_FEED: 50 } };
    const feedBefore = getItemCount(state.inventory, 'ANIMAL_FEED');
    const wheatBefore = getItemCount(state.inventory, 'WHEAT');
    const woodBefore = getItemCount(state.inventory, 'WOOD');
    const acq = buyLivestockAnimal(state, coop.row, coop.col);
    expect(acq.ok, acq.ok ? '' : acq.message).toBe(true);
    state = acq.ok ? acq.newState : state;
    expect(getItemCount(state.inventory, 'ANIMAL_FEED')).toBe(
      feedBefore - (spec.acquireCost.ANIMAL_FEED ?? 0),
    );
    expect(getItemCount(state.inventory, 'WHEAT')).toBe(
      wheatBefore - (spec.acquireCost.WHEAT ?? 0),
    );
    expect(getItemCount(state.inventory, 'WOOD')).toBe(
      woodBefore - (spec.acquireCost.WOOD ?? 0),
    );

    // Rehoming a spare adult returns `rehomeReturn` materials cleanly (zero Gold, zero XP)!
    coop = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    const rehomeId = coop.building!.livestock!.animals[0]!.id;
    const feedBeforeRehome = getItemCount(state.inventory, 'ANIMAL_FEED');
    const wheatBeforeRehome = getItemCount(state.inventory, 'WHEAT');
    const rehomed = sellLivestockAnimal(state, coop.row, coop.col, rehomeId);
    expect(rehomed.ok).toBe(true);
    if (rehomed.ok) {
      expect('xpGained' in rehomed).toBe(false);
      expect(getItemCount(rehomed.newState.inventory, 'ANIMAL_FEED')).toBe(
        feedBeforeRehome + (spec.rehomeReturn.ANIMAL_FEED ?? 0),
      );
      expect(getItemCount(rehomed.newState.inventory, 'WHEAT')).toBe(
        wheatBeforeRehome + (spec.rehomeReturn.WHEAT ?? 0),
      );
    }
  });

  it('unlocks a 2nd employee slot at Lv.5 on Farm Plots, Logging Camps, and Stone Quarries for +50% speed with persistence, non-stalling arrival, and clean excess reconciliation', () => {
    expect(SECOND_WORKER_UNLOCK_LEVEL).toBe(5);
    for (const type of ['FARM_PLOT', 'LOGGING_CAMP', 'STONE_QUARRY'] as const) {
      expect(maxWorkersForBuildingLevel(type, 1)).toBe(1);
      expect(maxWorkersForBuildingLevel(type, 4)).toBe(1);
      expect(maxWorkersForBuildingLevel(type, 5)).toBe(2);
      expect(maxWorkersForBuildingLevel(type, 10)).toBe(2);
    }
    for (const singleType of ['BAKERY', 'WINDMILL', 'CHICKEN_COOP', 'WOOD_STORAGE'] as const) {
      expect(maxWorkersForBuildingLevel(singleType, 5)).toBe(1);
      expect(maxWorkersForBuildingLevel(singleType, 10)).toBe(1);
    }

    let state = generateInitialTownState({
      worldSeed: 5555,
      initialTrueTimestampMillis: 2_000_000,
      populateWilderness: false,
    });
    state = setTownHallLevelDev(state, 5);
    state = (
      applyDevGrant(state, {
        pantryRations: 2_000,
        items: {
          WOOD: 40_000,
          STONE: 40_000,
          WHEAT: 10_000,
          MILLED_LUMBER: 10_000,
          CUT_STONE: 10_000,
          WOOL: 10_000,
          WOVEN_CLOTH: 500,
        },
        seeds: { SEED_WHEAT: 20 },
      }) as { ok: true; newState: TownState }
    ).newState;
    state = { ...state, wildTrees: [], groundObstacles: [], ponds: [] };

    // Build 3 Lv.5 Cottages so we have plenty of villagers (16 total)
    for (const [r, c] of [[20, 20], [20, 28], [20, 36]] as const) {
      state = (confirmBuildPlacement(state, 'COTTAGE', r, c) as { ok: true; newState: TownState }).newState;
      state = (applyDevFinishTimers(state, 'BUILDS') as { ok: true; newState: TownState }).newState;
      const cot = state.tiles.find(
        (t) => t.building?.type === 'COTTAGE' && t.building.microRow === r && t.building.microCol === c,
      )!;
      for (let lv = 1; lv < 5; lv += 1) {
        state = (upgradeBuilding(state, cot.row, cot.col) as { ok: true; newState: TownState }).newState;
        state = (applyDevFinishTimers(state, 'BUILDS') as { ok: true; newState: TownState }).newState;
      }
    }

    // Build Farm Plot, Logging Camp, and Stone Quarry
    state = (confirmBuildPlacement(state, 'FARM_PLOT', 52, 20) as { ok: true; newState: TownState }).newState;
    state = (applyDevFinishTimers(state, 'BUILDS') as { ok: true; newState: TownState }).newState;
    const forestPlot = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
    const rockPlot = state.tiles.find((t) => t.terrain === 'ROCK' && !t.building)!;
    state = (
      confirmBuildPlacement(state, 'LOGGING_CAMP', forestPlot.row * 10, forestPlot.col * 10) as {
        ok: true;
        newState: TownState;
      }
    ).newState;
    state = (
      confirmBuildPlacement(state, 'STONE_QUARRY', rockPlot.row * 10, rockPlot.col * 10) as {
        ok: true;
        newState: TownState;
      }
    ).newState;
    state = (applyDevFinishTimers(state, 'BUILDS') as { ok: true; newState: TownState }).newState;

    const upgradeTo = (type: 'FARM_PLOT' | 'LOGGING_CAMP' | 'STONE_QUARRY', target: number): void => {
      for (;;) {
        const tile = state.tiles.find((t) => t.building?.type === type)!;
        if (tile.building!.level >= target) break;
        state = (upgradeBuilding(state, tile.row, tile.col) as { ok: true; newState: TownState }).newState;
        state = (applyDevFinishTimers(state, 'BUILDS') as { ok: true; newState: TownState }).newState;
      }
    };

    // Upgrade to Lv.4 -> strictly 1 worker cap, preview shows Lv.4->5 unlocks 2 workers (+50% speed)
    upgradeTo('FARM_PLOT', 4);
    upgradeTo('LOGGING_CAMP', 4);
    upgradeTo('STONE_QUARRY', 4);

    const farmLv4 = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const campLv4 = state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!;
    expect(buildingMaxWorkers(farmLv4.building!)).toBe(1);
    const farmUpgPreview = describeBuildingUpgrade(state, farmLv4.building!);
    expect(farmUpgPreview.statDeltas.some((d) => d.label === 'Workers' && d.to.includes('2'))).toBe(true);
    expect(shortUpgradeBenefitLabel(state, farmLv4.building!, farmUpgPreview)).toBe('+1 Farmer · +50% Speed');
    expect(shortUpgradeBenefitLabel(state, campLv4.building!, null)).toBe('+1 Worker · +50% Speed');

    state = (assignWorkers(state, farmLv4.row, farmLv4.col, 1) as { ok: true; newState: TownState }).newState;
    const blockedSecondAtLv4 = assignWorkers(state, farmLv4.row, farmLv4.col, 1);
    expect(blockedSecondAtLv4.ok).toBe(false);
    if (!blockedSecondAtLv4.ok) expect(blockedSecondAtLv4.code).toBe('WORKER_LIMIT_REACHED');

    // Upgrade all three to Lv.5 -> 2nd worker slot opens!
    upgradeTo('FARM_PLOT', 5);
    upgradeTo('LOGGING_CAMP', 5);
    upgradeTo('STONE_QUARRY', 5);

    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const campTile = state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!;
    const quarryTile = state.tiles.find((t) => t.building?.type === 'STONE_QUARRY')!;
    expect(buildingMaxWorkers(farmTile.building!)).toBe(2);
    expect(buildingMaxWorkers(campTile.building!)).toBe(2);
    expect(buildingMaxWorkers(quarryTile.building!)).toBe(2);

    // Assigning 2nd farmer with awaitPhysicalArrival preserves workerArrived: true so 1st farmer is NOT paused!
    state = (
      assignWorkers(state, farmTile.row, farmTile.col, 1, { awaitPhysicalArrival: true }) as {
        ok: true;
        newState: TownState;
      }
    ).newState;
    const farmWithTwo = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    expect(farmWithTwo.assignedWorkers).toBe(2);
    expect(farmWithTwo.workerArrived).toBe(true);
    expect(buildingProductionSpeedMultiplier(farmWithTwo)).toBe(1.5);

    // Staff Logging Camp with 2 workers & Stone Quarry with 1 worker to compare exact +50% hourly rates & output
    state = (assignWorkers(state, campTile.row, campTile.col, 1) as { ok: true; newState: TownState }).newState;
    state = (assignWorkers(state, campTile.row, campTile.col, 1) as { ok: true; newState: TownState }).newState;
    state = (assignWorkers(state, quarryTile.row, quarryTile.col, 1) as { ok: true; newState: TownState }).newState;

    const rates = calculateProductionRatesPerHour(state);
    const baseLv5PerHr = rimOutputPerCycleForLevel(5) * 60;
    expect(rates.woodPerHour).toBe(Math.round(baseLv5PerHr * 1.5));
    expect(rates.stonePerHour).toBe(baseLv5PerHr);

    // Background hunger drain reflects active continuous camp (1.5x) + quarry (1.0x) = 2.5x work rate
    // scaled by population-scaled effectiveHungerEffortIntervalSeconds(state) (idle unplanted farm = 0/hr)
    expect(calculateFoodDrainPerHour(state)).toBe(
      Math.round((2.5 * 3600) / effectiveHungerEffortIntervalSeconds(state)),
    );

    // Persistence round-trip keeps assignedWorkers: 2 intact (never clamped back to 1!)
    const roundTripped = deserializeTownState(serializeTownState(state, state.lastTrueTimestampMillis));
    expect(roundTripped).not.toBeNull();
    expect(
      roundTripped!.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!.assignedWorkers,
    ).toBe(2);
    expect(
      roundTripped!.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!.building!.assignedWorkers,
    ).toBe(2);

    // Plant Wheat (180s base): with 2 farmers (1.5x speed), completes in 120s (not ripe at 115s, harvested by 122s!)
    state = (plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT') as { ok: true; newState: TownState }).newState;
    state = (
      applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 115_000, {
        simulateVirtualHaulers: false,
      }) as { ok: true; newState: TownState }
    ).newState;
    expect(
      state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!.cropBeds![0]!.seedId,
    ).toBe('SEED_WHEAT');

    state = (
      applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 7_000, {
        simulateVirtualHaulers: false,
      }) as { ok: true; newState: TownState }
    ).newState;
    const farmAfterHarvest = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    expect(farmAfterHarvest.cropBeds![0]!.seedId).toBeNull();
    expect(getItemCount(farmAfterHarvest.storedItems, 'WHEAT')).toBeGreaterThanOrEqual(5);

    // Over 122s (2.03m), Logging Camp (2 workers = 1.5x -> 183s effective = 3 cycles) outproduces 1-worker Quarry (2 cycles) by +50%!
    const campStored = getItemCount(
      state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!.building!.storedItems,
      'WOOD',
    );
    const quarryStored = getItemCount(
      state.tiles.find((t) => t.building?.type === 'STONE_QUARRY')!.building!.storedItems,
      'STONE',
    );
    expect(campStored).toBe(rimOutputPerCycleForLevel(5) * 3);
    expect(quarryStored).toBe(rimOutputPerCycleForLevel(5) * 2);

    // Excess-worker reconciliation strips only the needed worker count instead of wiping a 2-worker building straight to 0
    let slim = state;
    const cottages = slim.tiles.filter((t) => t.building?.type === 'COTTAGE');
    slim = (demolishBuilding(slim, cottages[0]!.row, cottages[0]!.col) as { ok: true; newState: TownState }).newState;
    slim = (demolishBuilding(slim, cottages[1]!.row, cottages[1]!.col) as { ok: true; newState: TownState }).newState;
    slim = (confirmBuildPlacement(slim, 'COTTAGE', 20, 20) as { ok: true; newState: TownState }).newState;
    slim = (applyDevFinishTimers(slim, 'BUILDS') as { ok: true; newState: TownState }).newState;
    slim = (assignWorkers(slim, quarryTile.row, quarryTile.col, 1) as { ok: true; newState: TownState }).newState;
    slim = (confirmBuildPlacement(slim, 'BAKERY', 40, 20) as { ok: true; newState: TownState }).newState;
    slim = (applyDevFinishTimers(slim, 'BUILDS') as { ok: true; newState: TownState }).newState;
    const bak = slim.tiles.find((t) => t.building?.type === 'BAKERY')!;
    slim = (assignWorkers(slim, bak.row, bak.col, 1) as { ok: true; newState: TownState }).newState;
    const lv1Cot = slim.tiles.find((t) => t.building?.type === 'COTTAGE' && t.building.level === 1)!;
    slim = (demolishBuilding(slim, lv1Cot.row, lv1Cot.col) as { ok: true; newState: TownState }).newState;
    const staffedAfter = slim.tiles
      .filter((t) => t.building && buildingMaxWorkers(t.building) > 0)
      .map((t) => t.building!.assignedWorkers);
    expect(staffedAfter.reduce((a, b) => a + b, 0)).toBe(7);
    expect(staffedAfter.every((n) => n >= 1)).toBe(true);
  });
});
