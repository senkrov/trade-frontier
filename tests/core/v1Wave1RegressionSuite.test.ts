import { describe, expect, it } from 'vitest';
import {
  ALL_BUILDING_TYPES,
  ALL_CORE_MATERIAL_IDS,
  ALL_STORABLE_ITEM_IDS,
  BUILDING_DEFINITIONS,
  DAY_DURATION_SECONDS,
  FULL_DAY_NIGHT_CYCLE_SECONDS,
  ITEM_DEFINITIONS,
  LIVESTOCK_SPECS,
  MAX_MERCHANT_BATCHES_PER_DAY,
  SEED_DEFINITIONS,
  TOWN_HALL_UPGRADE_COSTS,
  WORKSHOP_RECIPES,
  applyDevFinishTimers,
  applyDevGrant,
  applyElapsedTrueTime,
  assignWorkers,
  buildingFootprintHeight,
  buildingFootprintWidth,
  buildingMaxLocalUnits,
  buildingStoredUnits,
  calculateAssignedWorkers,
  calculateCoreMaterialCaps,
  calculateTotalResidents,
  canPlaceBuilding,
  canPlacePath,
  cancelWorkshopRecipe,
  collectBuildingItem,
  collectNatureFind,
  compostInventoryItem,
  confirmBuildPlacement,
  demolishBuilding,
  describeBuildingUpgrade,
  deserializeTownState,
  executeMerchantTrade,
  findExpandedOriginForBuilding,
  generateInitialTownState,
  generateTravelingMerchantVisit,
  getItemCount,
  getSeedCount,
  getTownHallLevel,
  isBuildingStorageFull,
  isItemAvailableAtTownProgress,
  isValidLivestockSpecies,
  isValidSeedItemId,
  isValidStorableItemId,
  isValidWorkshopRecipeId,
  merchantRemainingDaylightSeconds,
  migrateLegacyStateToV5,
  moveBuilding,
  parseV5TownStateRecord,
  placeTileItem,
  plantFarmBed,
  queueWorkshopRecipe,
  reconcileExcessAssignedWorkers,
  refillLivestockTrough,
  removeTileItem,
  sellLivestockAnimal,
  setTownHallLevelDev,
  stockPantryWithItem,
  unlockedMerchantItemsForTownHall,
  unlockedSeedsForTownHall,
  upgradeBuilding,
  upgradeCostForTypeAndLevel,
  uprootFarmBed,
  type EngineActionResult,
  type ItemBag,
  type SeedItemId,
  type StorableItemId,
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

function bagTp(bag: ItemBag): number {
  let total = 0;
  for (const [k, qty] of Object.entries(bag)) {
    if (!qty || qty <= 0) continue;
    total += ITEM_DEFINITIONS[k as StorableItemId].tradePoints * qty;
  }
  return total;
}

describe('Wave 1 Core Architecture & Balance Regression Suite (saveVersion: 5, Pure TH1–TH10)', () => {
  it('enforces Seed Wagon 3-page daily cap, free Skip Page burning, immediate departure until Dawn, Day-1 starter affordability, scarce-item caps & TH-gating', () => {
    expect(MAX_MERCHANT_BATCHES_PER_DAY).toBe(3);

    // 1. Day-1 TH1 affordability, starter caps & all-seed bundles across 30 seeds
    for (let s = 1; s <= 30; s += 1) {
      const visit = generateTravelingMerchantVisit(5000 + s * 37, s, 1, 0);
      expect(visit.offers).toHaveLength(3);
      for (const offer of visit.offers) {
        expect('rewardXp' in offer).toBe(false);
        expect(offer.receiveIsSeed).toBe(true);
        expect(offer.receiveItem).toBe('SEED_WHEAT');
        expect(offer.giveItem).not.toBe('WHEAT');
        if (offer.giveItem === 'WOOD') expect(offer.giveQty).toBeLessThanOrEqual(14);
        if (offer.giveItem === 'STONE') expect(offer.giveQty).toBeLessThanOrEqual(10);
        if (offer.giveItem === 'FLOUR') expect(offer.giveQty).toBeLessThanOrEqual(4);
        if (offer.giveItem === 'BREAD') expect(offer.giveQty).toBeLessThanOrEqual(1);
        const gTp = offer.giveQty * ITEM_DEFINITIONS[offer.giveItem].tradePoints;
        const rTp =
          offer.receiveQty * SEED_DEFINITIONS[offer.receiveItem as SeedItemId].seedTradePoints;
        expect(rTp / gTp).toBeGreaterThanOrEqual(1.0);
        expect(rTp / gTp).toBeLessThanOrEqual(1.7);
      }
    }

    // 2. Scarce-item giveQty ceilings across high Town Hall levels (TH9)
    for (let s = 1; s <= 40; s += 1) {
      const visit = generateTravelingMerchantVisit(90_000 + s * 101, s, 9, s % 3);
      for (const offer of visit.offers) {
        expect(offer.receiveIsSeed).toBe(true);
        if (['FISH', 'CHICKEN_MEAT', 'BEEF', 'PORK'].includes(offer.giveItem)) {
          expect(offer.giveQty).toBeLessThanOrEqual(8);
        }
        if (['CABBAGE', 'PUMPKIN', 'WOVEN_CLOTH', 'CHEESE', 'BUTTER'].includes(offer.giveItem)) {
          expect(offer.giveQty).toBeLessThanOrEqual(12);
        }
        if (['GRAND_FEAST', 'BEEF_STEW', 'HEARTY_POT_PIE', 'PUMPKIN_PIE'].includes(offer.giveItem)) {
          expect(offer.giveQty).toBeLessThanOrEqual(2);
        }
        if (
          ['BREAD', 'CORNBREAD', 'CARROT_CAKE', 'SMOKED_FISH', 'ROAST_CHICKEN', 'SMOKED_HAM'].includes(
            offer.giveItem,
          )
        ) {
          expect(offer.giveQty).toBeLessThanOrEqual(6);
        }
      }
    }

    // 3. TH-gating: TH3 unlocks Chicken Coop, Sheep Pasture (Wool) & Animal Feed, NEVER TH4+ goods (Cut Stone, Cloth, Milk, Beef)
    expect(isItemAvailableAtTownProgress('MILLED_LUMBER', 3)).toBe(true); // Sawmill unlocks at TH2
    expect(isItemAvailableAtTownProgress('EGG', 3)).toBe(true); // Chicken Coop unlocks at TH3
    expect(isItemAvailableAtTownProgress('EGG', 2)).toBe(false);
    expect(isItemAvailableAtTownProgress('WOOL', 2)).toBe(false);
    expect(isItemAvailableAtTownProgress('WOOL', 3)).toBe(true); // Sheep Pasture unlocks at TH3
    expect(isItemAvailableAtTownProgress('CUT_STONE', 3)).toBe(false);
    expect(isItemAvailableAtTownProgress('WOVEN_CLOTH', 3)).toBe(false);
    expect(isItemAvailableAtTownProgress('MILK', 3)).toBe(false);
    expect(isItemAvailableAtTownProgress('BEEF', 3)).toBe(false);
    const th3Pool = new Set(unlockedMerchantItemsForTownHall(3));
    const th3Seeds = new Set(unlockedSeedsForTownHall(3));
    expect(th3Pool.has('CUT_STONE')).toBe(false);
    expect(th3Pool.has('WOVEN_CLOTH')).toBe(false);
    for (let d = 1; d <= 20; d += 1) {
      const visit = generateTravelingMerchantVisit(7777, d, 3, 0);
      for (const offer of visit.offers) {
        expect(th3Pool.has(offer.giveItem)).toBe(true);
        expect(offer.receiveIsSeed).toBe(true);
        expect(th3Seeds.has(offer.receiveItem as SeedItemId)).toBe(true);
      }
    }

    // 4A. Selling out all 3 pages departs the Seed Wagon immediately for the rest of the day
    let state = generateInitialTownState({
      worldSeed: 1337,
      initialTrueTimestampMillis: 1_760_000_000_000,
      worldClockSeconds: 100,
      populateWilderness: false,
    });
    for (let b = 0; b < MAX_MERCHANT_BATCHES_PER_DAY; b += 1) {
      expect(state.travelingMerchant).not.toBeNull();
      expect(state.travelingMerchant!.batchSerial).toBe(b);
      for (const o of [...state.travelingMerchant!.offers]) {
        state = { ...state, inventory: { [o.giveItem]: o.giveQty + 10 }, seedPouch: {} };
        state = okState(executeMerchantTrade(state, o.id));
      }
    }
    expect(state.travelingMerchant).toBeNull();
    expect(failCode(executeMerchantTrade(state, 'skip_page'))).toBe('MERCHANT_UNAVAILABLE');

    // Advancing 10 minutes while still daytime keeps Seed Wagon departed (`null`)!
    const stillDaytime = okState(
      applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 600_000, {
        simulateVirtualHaulers: false,
      }),
    );
    expect(stillDaytime.dayNumber).toBe(1);
    expect(stillDaytime.travelingMerchant).toBeNull();

    // Advancing to next morning's Dawn spawns fresh Page 1/3 (`batchSerial === 0`)!
    const nextMorning = okState(
      applyElapsedTrueTime(
        stillDaytime,
        stillDaytime.lastTrueTimestampMillis + FULL_DAY_NIGHT_CYCLE_SECONDS * 1000,
        { simulateVirtualHaulers: false },
      ),
    );
    expect(nextMorning.dayNumber).toBe(2);
    expect(nextMorning.travelingMerchant).not.toBeNull();
    expect(nextMorning.travelingMerchant!.batchSerial).toBe(0);
    expect(nextMorning.travelingMerchant!.offers).toHaveLength(3);

    // 4B. Skipping pages (with 0 or partial claims) burns Pages 1 & 2, blocks skipping final Page 3/3, and departs once Page 3/3 sells out!
    let skipTown = nextMorning;
    // Skip Page 1 with 0 claims -> Page 2 (`batchSerial === 1`)
    skipTown = okState(executeMerchantTrade(skipTown, 'skip_page'));
    expect(skipTown.travelingMerchant).not.toBeNull();
    expect(skipTown.travelingMerchant!.batchSerial).toBe(1);
    // Trade 1 offer on Page 2, then skip Page 2 -> Page 3 (`batchSerial === 2`)
    const p2Offer = skipTown.travelingMerchant!.offers[0]!;
    skipTown = { ...skipTown, inventory: { [p2Offer.giveItem]: p2Offer.giveQty + 10 }, seedPouch: {} };
    skipTown = okState(executeMerchantTrade(skipTown, p2Offer.id));
    expect(skipTown.travelingMerchant!.batchSerial).toBe(1);
    skipTown = okState(executeMerchantTrade(skipTown, 'skip_page'));
    expect(skipTown.travelingMerchant).not.toBeNull();
    expect(skipTown.travelingMerchant!.batchSerial).toBe(2);
    // Final Page 3/3 cannot be skipped!
    expect(failCode(executeMerchantTrade(skipTown, 'skip_page'))).toBe('INVALID_QUANTITY');
    // Selling out all 3 offers on Page 3/3 departs until Day 3 Dawn!
    for (const o of [...skipTown.travelingMerchant!.offers]) {
      skipTown = {
        ...skipTown,
        inventory: { [o.giveItem]: o.giveQty + 10 },
        seedPouch: {},
      };
      skipTown = okState(executeMerchantTrade(skipTown, o.id));
    }
    expect(skipTown.travelingMerchant).toBeNull();

    // 5. merchantRemainingDaylightSeconds clamps negative & overflow worldClockSeconds cleanly
    const negClock: TownState = { ...nextMorning, worldClockSeconds: -500 };
    const overClock: TownState = {
      ...nextMorning,
      worldClockSeconds: FULL_DAY_NIGHT_CYCLE_SECONDS + 200,
    };
    expect(merchantRemainingDaylightSeconds(negClock)).toBeGreaterThanOrEqual(0);
    expect(merchantRemainingDaylightSeconds(negClock)).toBeLessThanOrEqual(DAY_DURATION_SECONDS);
    expect(merchantRemainingDaylightSeconds(overClock)).toBe(DAY_DURATION_SECONDS - 200);
  });

  it('eliminates seed droughts across all 3 daily Seed Wagon pages (100% daily seed coverage!) and supports unlocked-seed Wild Grain finds + hungry Wheat rescue', () => {
    for (const th of [2, 3, 4, 5, 6] as const) {
      const unlocked = unlockedSeedsForTownHall(th);
      for (let seedIdx = 0; seedIdx < 5; seedIdx += 1) {
        const wSeed = 2026_100 + seedIdx * 997;

        const lastSeenDay = new Map<SeedItemId, number>();
        for (const s of unlocked) lastSeenDay.set(s, 0);
        let maxDayGap = 0;
        for (let d = 1; d <= 100; d += 1) {
          const v = generateTravelingMerchantVisit(wSeed, d, th, 0);
          expect(v.offers[0]!.receiveItem).toBe('SEED_WHEAT');
          const daySeeds = new Set(v.offers.map((o) => o.receiveItem as SeedItemId));
          for (const sId of daySeeds) {
            const prev = lastSeenDay.get(sId) ?? 0;
            if (prev > 0) {
              maxDayGap = Math.max(maxDayGap, d - prev - 1);
            }
            lastSeenDay.set(sId, d);
          }
        }
        expect(maxDayGap, `TH${th} Page-1 maxDayGap`).toBeLessThanOrEqual(
          th <= 3 ? 0 : th <= 5 ? 1 : 3,
        );

        const lastSeenPage = new Map<SeedItemId, number>();
        let maxPageGap = 0;
        let pageNum = 0;
        for (let d = 1; d <= 30; d += 1) {
          const seenOnThisDay = new Set<SeedItemId>();
          for (let b = 0; b < MAX_MERCHANT_BATCHES_PER_DAY; b += 1) {
            pageNum += 1;
            const v = generateTravelingMerchantVisit(wSeed, d, th, b);
            const pageSeeds = new Set(v.offers.map((o) => o.receiveItem as SeedItemId));
            for (const sId of pageSeeds) {
              seenOnThisDay.add(sId);
              const prev = lastSeenPage.get(sId);
              if (prev !== undefined) {
                maxPageGap = Math.max(maxPageGap, pageNum - prev - 1);
              }
              lastSeenPage.set(sId, pageNum);
            }
          }
          // Every single day's 3 pages cover 100% of all unlocked seeds (`TH2..TH6`)!
          expect(seenOnThisDay.size, `TH${th} Day ${d} full 3-page coverage`).toBe(unlocked.length);
        }
        expect(maxPageGap, `TH${th} consecutive-page maxPageGap`).toBeLessThanOrEqual(
          th <= 3 ? 0 : th <= 5 ? 1 : 2,
        );
      }
    }

    // Hungry town at TH5 with 0 Wheat Seeds MUST always receive SEED_WHEAT from WILD_SEEDS Nature Find!
    const base = setTownHallLevelDev(
      generateInitialTownState({ worldSeed: 42, populateWilderness: false }),
      5,
    );
    const starving: TownState = {
      ...base,
      pantryRations: 0,
      seedPouch: {},
      natureFinds: [
        { id: 'nf_starve', kind: 'WILD_SEEDS', microRow: 24, microCol: 24, variantSeed: 999 },
      ],
    };
    const rescued = okState(collectNatureFind(starving, 'nf_starve'));
    expect(getSeedCount(rescued.seedPouch, 'SEED_WHEAT')).toBeGreaterThanOrEqual(2);
  });

  it('verifies economy overhaul: TH1 Windmill/Flour, ascending Smokehouse tiers, livestock math, 7 Core Material sinks & flexible partial workshop batches', () => {
    expect(BUILDING_DEFINITIONS.WINDMILL.unlockTownHallLevel).toBe(1);
    expect(ITEM_DEFINITIONS.FLOUR.unlockTownHallLevel).toBe(1);
    expect(WORKSHOP_RECIPES.MILL_FLOUR.unlockTownHallLevel).toBe(1);

    expect('weight' in ITEM_DEFINITIONS.ANIMAL_FEED).toBe(false);

    expect(LIVESTOCK_SPECS.SHEEP.ongoingYieldQty).toBe(2);
    const pigAcquireTp = bagTp(LIVESTOCK_SPECS.PIG.acquireCost);
    const pigNetYieldTp =
      LIVESTOCK_SPECS.PIG.meatYieldQty * ITEM_DEFINITIONS.PORK.tradePoints -
      (LIVESTOCK_SPECS.PIG.lifespanCycles ?? 0) * ITEM_DEFINITIONS.ANIMAL_FEED.tradePoints;
    expect(pigNetYieldTp).toBeGreaterThan(pigAcquireTp);

    expect(ITEM_DEFINITIONS.CHEESE.pantryRations).toBe(25);
    const bakeryOrder = [
      'BAKE_BREAD',
      'BAKE_CORNBREAD',
      'BAKE_CARROT_CAKE',
      'BAKE_PUMPKIN_PIE',
      'BAKE_GRAND_FEAST',
    ] as const;
    let prevRations = 0;
    for (const rid of bakeryOrder) {
      const r = WORKSHOP_RECIPES[rid];
      const def = ITEM_DEFINITIONS[r.outputItem];
      expect(def.pantryRations, `${rid} rations > prev`).toBeGreaterThan(prevRations);
      expect(def.pantryRations).toBeLessThanOrEqual(100);
      prevRations = def.pantryRations;
    }

    const smokeOrder = [
      'SMOKE_FISH',
      'COOK_ROAST_CHICKEN',
      'COOK_BEEF_STEW',
      'COOK_HEARTY_POT_PIE',
      'SMOKE_HAM',
    ] as const;
    prevRations = 0;
    for (const rid of smokeOrder) {
      const r = WORKSHOP_RECIPES[rid];
      const def = ITEM_DEFINITIONS[r.outputItem];
      expect(def.pantryRations, `${rid} rations > prev`).toBeGreaterThan(prevRations);
      expect(def.pantryRations).toBeLessThanOrEqual(100);
      prevRations = def.pantryRations;
    }

    // All upgrade sinks strictly use the 7 Core Materials (zero retired artisan crafts!)
    const allUpgradeSinkItems = new Set<StorableItemId>();
    for (let th = 2; th <= 10; th += 1) {
      for (const k of Object.keys(TOWN_HALL_UPGRADE_COSTS[th]!.items)) {
        allUpgradeSinkItems.add(k as StorableItemId);
      }
    }
    for (const bt of ALL_BUILDING_TYPES) {
      for (let lv = 1; lv < 10; lv += 1) {
        const up = upgradeCostForTypeAndLevel(bt, lv);
        if (!up) continue;
        for (const k of Object.keys(up.items)) {
          allUpgradeSinkItems.add(k as StorableItemId);
        }
      }
    }
    for (const mat of ALL_CORE_MATERIAL_IDS) {
      if (mat === 'WHEAT') continue;
      expect(allUpgradeSinkItems.has(mat), `${mat} has real upgrade sink`).toBe(true);
    }

    for (const iid of ALL_STORABLE_ITEM_IDS) {
      const tp = ITEM_DEFINITIONS[iid].tradePoints;
      if (tp >= 100) expect(tp % 10, `${iid} TP ${tp} % 10`).toBe(0);
      else if (tp >= 20) expect(tp % 5, `${iid} TP ${tp} % 5`).toBe(0);
    }

    // Flexible partial-batch workshop queueing: Lv.10 Windmill with only 10 Wheat left (after 10 Wheat Cottage build) queues a 5x batch instead of failing!
    let state = generateInitialTownState({ worldSeed: 707, populateWilderness: false });
    state = { ...state, inventory: { WOOD: 500, STONE: 500, WHEAT: 20 } };
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'WINDMILL', 40, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    const millTile = state.tiles.find((t) => t.building?.type === 'WINDMILL')!;
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.row === millTile.row && t.col === millTile.col && t.building
          ? { ...t, building: { ...t.building, level: 10 } }
          : t,
      ),
    };
    state = okState(assignWorkers(state, millTile.row, millTile.col, 1));
    const queued = okState(queueWorkshopRecipe(state, millTile.row, millTile.col, 'MILL_FLOUR'));
    const slot = queued.tiles.find((t) => t.building?.type === 'WINDMILL')!.building!.craftQueue![0]!;
    expect(slot.batchCount).toBe(5);
    expect(slot.outputQty).toBe(5);
    expect(slot.id).toBeTruthy();
    expect(getItemCount(queued.inventory, 'WHEAT')).toBe(0);
  });

  it('verifies exact 1x3600s === 3600x1s Rim producer parity and kills Lv.1 Logging Camp 448/450 time-banking', () => {
    const t0 = 1_760_000_000_000;
    let base = generateInitialTownState({
      worldSeed: 9123,
      initialTrueTimestampMillis: t0,
      populateWilderness: false,
    });
    base = { ...base, pantryRations: 500, inventory: { WOOD: 500, STONE: 500 } };
    const forest = base.tiles.find((t) => t.terrain === 'FOREST')!;
    base = okState(confirmBuildPlacement(base, 'LOGGING_CAMP', forest.row * 10, forest.col * 10));
    base = okState(applyDevFinishTimers(base, 'BUILDS'));
    base = okState(assignWorkers(base, forest.row, forest.col, 1));

    const lv2Base: TownState = {
      ...base,
      tiles: base.tiles.map((t) =>
        t.row === forest.row && t.col === forest.col && t.building
          ? { ...t, building: { ...t.building, level: 2 } }
          : t,
      ),
    };

    const oneShot = okState(
      applyElapsedTrueTime(lv2Base, t0 + 3_600_000, { simulateVirtualHaulers: false }),
    );
    let stepped = lv2Base;
    for (let s = 1; s <= 3600; s += 1) {
      stepped = okState(
        applyElapsedTrueTime(stepped, t0 + s * 1000, { simulateVirtualHaulers: false }),
      );
    }
    const oneShotWood = getItemCount(
      oneShot.tiles.find((t) => t.row === forest.row && t.col === forest.col)!.building!.storedItems,
      'WOOD',
    );
    const steppedWood = getItemCount(
      stepped.tiles.find((t) => t.row === forest.row && t.col === forest.col)!.building!.storedItems,
      'WOOD',
    );
    expect(oneShotWood).toBe(180);
    expect(steppedWood).toBe(180);

    // Lv.1 Logging Camp at full local unit cap (120 Wood) MUST be treated as full and NOT bank offline time!
    const campCapLv1 = buildingMaxLocalUnits({ type: 'LOGGING_CAMP', level: 1 });
    const nearFull: TownState = {
      ...base,
      inventory: { WOOD: 0, STONE: 0 },
      tiles: base.tiles.map((t) =>
        t.row === forest.row && t.col === forest.col && t.building
          ? {
              ...t,
              building: {
                ...t.building,
                storedItems: { WOOD: campCapLv1 },
                cycleSecondsElapsed: 0,
              },
            }
          : t,
      ),
    };
    const campB = nearFull.tiles.find((t) => t.row === forest.row && t.col === forest.col)!.building!;
    expect(isBuildingStorageFull(campB)).toBe(true);

    const after10h = okState(
      applyElapsedTrueTime(nearFull, t0 + 10 * 3_600_000, { simulateVirtualHaulers: false }),
    );
    const campAfter10h = after10h.tiles.find(
      (t) => t.row === forest.row && t.col === forest.col,
    )!.building!;
    expect(campAfter10h.cycleSecondsElapsed).toBe(0);
    const collected = okState(collectBuildingItem(after10h, forest.row, forest.col, 'WOOD'));
    const after2s = okState(
      applyElapsedTrueTime(collected, collected.lastTrueTimestampMillis + 2_000, {
        simulateVirtualHaulers: false,
      }),
    );
    const campAfter2s = after2s.tiles.find(
      (t) => t.row === forest.row && t.col === forest.col,
    )!.building!;
    expect(getItemCount(campAfter2s.storedItems, 'WOOD')).toBe(0);
  });

  it('implements UPROOT_FARM_BED and COMPOST_ITEM to eliminate 0-Ration non-Wheat & Full-Barn hard softlocks', () => {
    const t0 = 1_760_000_000_000;
    let state = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 3141,
        initialTrueTimestampMillis: t0,
        populateWilderness: false,
      }),
      2,
    );
    state = {
      ...state,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: { WOOD: 500, STONE: 500, WHEAT: 50 },
      seedPouch: { SEED_CORN: 2, SEED_WHEAT: 2 },
    };
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'FARM_PLOT', 40, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    state = okState(assignWorkers(state, farmTile.row, farmTile.col, 1));
    state = okState(plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_CORN'));

    state = okState(assignWorkers(state, farmTile.row, farmTile.col, -1));
    state = { ...state, pantryRations: 0 };
    const uprooted = okState(uprootFarmBed(state, farmTile.row, farmTile.col, 0));
    const farmAfter = uprooted.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    expect(farmAfter.cropBeds![0]!.seedId).toBeNull();
    expect(getSeedCount(uprooted.seedPouch, 'SEED_CORN')).toBe(1);
    expect(failCode(uprootFarmBed(uprooted, farmTile.row, farmTile.col, 0))).toBe('BED_EMPTY');

    const fullBag: TownState = {
      ...uprooted,
      inventory: { ANIMAL_FEED: 120 },
    };
    const composted = okState(compostInventoryItem(fullBag, 'ANIMAL_FEED', 50));
    expect(getItemCount(composted.inventory, 'ANIMAL_FEED')).toBe(70);
    expect(failCode(compostInventoryItem(composted, 'ANIMAL_FEED', 0))).toBe('INVALID_QUANTITY');
    expect(
      failCode(compostInventoryItem(composted, 'toString' as StorableItemId, 1)),
    ).toBe('NOT_FOUND');
  });

  it('reserves expanding 10x10 footprint immediately during upgrades, sweeps Nature Finds, and reports EXPANSION_NEEDS_SPACE in inspector', () => {
    let state = generateInitialTownState({ worldSeed: 5555, populateWilderness: false });
    state = okState(
      applyDevGrant(state, {
        items: { WOOD: 5_000, STONE: 5_000, WHEAT: 1_000, MILLED_LUMBER: 500 },
      }),
    );
    for (const [r, c] of [
      [20, 20],
      [20, 28],
      [20, 36],
    ] as const) {
      state = okState(confirmBuildPlacement(state, 'COTTAGE', r, c));
      state = okState(applyDevFinishTimers(state, 'BUILDS'));
    }
    state = okState(upgradeBuilding(state, 3, 3));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(upgradeBuilding(state, 3, 3));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = { ...state, wildTrees: [], groundObstacles: [], ponds: [] };

    state = okState(confirmBuildPlacement(state, 'FARM_PLOT', 52, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    let farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    state = okState(upgradeBuilding(state, farmTile.row, farmTile.col));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));

    state = {
      ...state,
      natureFinds: [
        { id: 'nf_margin', kind: 'FALLEN_BRANCH', microRow: 60, microCol: 20, variantSeed: 5 },
      ],
    };

    farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const upgrading = okState(upgradeBuilding(state, farmTile.row, farmTile.col));
    const upFarm = upgrading.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    expect(upFarm.isUpgrading).toBe(true);
    expect(buildingFootprintWidth(upFarm)).toBe(10);
    expect(buildingFootprintHeight(upFarm)).toBe(10);
    expect(upgrading.natureFinds?.some((f) => f.id === 'nf_margin')).toBe(false);
    expect(
      canPlacePath(upgrading, upFarm.microRow + 9, upFarm.microCol + 9, 'WOOD_FENCE'),
    ).toBe(false);

    let boxed = state;
    const bf = boxed.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    const fencePaths: Record<string, 'WOOD_FENCE'> = {};
    for (let r = bf.microRow - 1; r <= bf.microRow + 8; r += 1) {
      fencePaths[`${r}_${bf.microCol - 1}`] = 'WOOD_FENCE';
      fencePaths[`${r}_${bf.microCol + 8}`] = 'WOOD_FENCE';
    }
    for (let c = bf.microCol - 1; c <= bf.microCol + 8; c += 1) {
      fencePaths[`${bf.microRow - 1}_${c}`] = 'WOOD_FENCE';
      fencePaths[`${bf.microRow + 8}_${c}`] = 'WOOD_FENCE';
    }
    boxed = { ...boxed, paths: fencePaths };
    const preview = describeBuildingUpgrade(boxed, bf);
    expect(preview.blockReason).toBe('EXPANSION_NEEDS_SPACE');
    expect(preview.blockMessage).toContain('not enough room below');
    expect(failCode(upgradeBuilding(boxed, bf.row, bf.col))).toBe('EXPANSION_NEEDS_SPACE');

    // Strict downward-only expansion: blocking ONLY downward row (+8) while leaving upward rows wide open MUST return null!
    const downBlocked: TownState = {
      ...state,
      paths: { [`${bf.microRow + 8}_${bf.microCol}`]: 'WOOD_FENCE' },
    };
    expect(findExpandedOriginForBuilding(downBlocked, bf, 3)).toBeNull();
    expect(describeBuildingUpgrade(downBlocked, bf).blockReason).toBe('EXPANSION_NEEDS_SPACE');
    expect(failCode(upgradeBuilding(downBlocked, bf.row, bf.col))).toBe('EXPANSION_NEEDS_SPACE');

    // Insufficient materials MUST report INSUFFICIENT_RESOURCES before EXPANSION_NEEDS_SPACE!
    const brokeBlocked: TownState = { ...downBlocked, inventory: {} };
    expect(describeBuildingUpgrade(brokeBlocked, bf).blockReason).toBe('INSUFFICIENT_RESOURCES');

    // Atomic relocate-before-upgrade: moves boxed Farm Plot to open 10x10 spot (50, 50), refunds 50% road (clamped to cap) & sweeps Nature Find!
    let withTargetRoad = okState(placeTileItem(downBlocked, 50, 50, 'DIRT_PATH'));
    withTargetRoad = {
      ...withTargetRoad,
      inventory: {
        ...withTargetRoad.inventory,
        STONE: 400, // Keep below cap so the 50% Dirt Path refund (+2 Stone) is directly observable
      },
      natureFinds: [
        { id: 'nf_reloc', kind: 'LOOSE_PEBBLES', microRow: 54, microCol: 54, variantSeed: 11 },
      ],
    };
    const stoneBeforeReloc = getItemCount(withTargetRoad.inventory, 'STONE');
    const upCostStone = upgradeCostForTypeAndLevel('FARM_PLOT', 2)!.items.STONE ?? 0;
    const relocatedUp = okState(
      upgradeBuilding(withTargetRoad, bf.row, bf.col, {
        targetMicroRow: 50,
        targetMicroCol: 50,
      }),
    );
    const relocFarm = relocatedUp.tiles.find((t) => t.building?.id === bf.id)!.building!;
    expect(relocFarm.microRow).toBe(50);
    expect(relocFarm.microCol).toBe(50);
    expect(relocFarm.isUnderConstruction).toBe(true);
    expect(relocFarm.isUpgrading).toBe(true);
    expect(buildingFootprintWidth(relocFarm)).toBe(10);
    expect(relocatedUp.tiles.find((t) => t.row === bf.row && t.col === bf.col)!.building).toBeNull();
    expect(relocatedUp.natureFinds?.some((f) => f.id === 'nf_reloc')).toBe(false);
    expect(getItemCount(relocatedUp.inventory, 'STONE')).toBe(
      stoneBeforeReloc - upCostStone + 2, // +2 Stone (50% of 4-Stone DIRT_PATH)
    );
  });

  it('guarantees zero Hauler cargo loss across move, upgrade, demolish, unassign, reconcileExcessAssignedWorkers & full-depot TO_DROPOFF arrival', () => {
    const t0 = 1_760_000_000_000;
    let base = generateInitialTownState({
      worldSeed: 8080,
      initialTrueTimestampMillis: t0,
      populateWilderness: false,
    });
    base = okState(
      applyDevGrant(base, {
        pantryRations: 500,
        items: { WOOD: 5_000, STONE: 5_000, WHEAT: 1_000, MILLED_LUMBER: 500 },
      }),
    );
    for (const [r, c] of [
      [20, 20],
      [20, 28],
      [20, 36],
    ] as const) {
      base = okState(confirmBuildPlacement(base, 'COTTAGE', r, c));
      base = okState(applyDevFinishTimers(base, 'BUILDS'));
    }
    base = okState(upgradeBuilding(base, 3, 3));
    base = okState(applyDevFinishTimers(base, 'BUILDS'));
    base = okState(upgradeBuilding(base, 3, 3));
    base = okState(applyDevFinishTimers(base, 'BUILDS'));
    base = { ...base, wildTrees: [], groundObstacles: [], ponds: [] };

    const forest = base.tiles.find((t) => t.terrain === 'FOREST')!;
    base = okState(confirmBuildPlacement(base, 'LOGGING_CAMP', forest.row * 10, forest.col * 10));
    base = okState(confirmBuildPlacement(base, 'WOOD_STORAGE', 32, 42));
    base = okState(applyDevFinishTimers(base, 'BUILDS'));

    const camp = base.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!.building!;
    const yard = base.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')!.building!;
    base = okState(assignWorkers(base, yard.row, yard.col, 1));

    const midHaul: TownState = {
      ...base,
      tiles: base.tiles.map((t) =>
        t.building?.id === yard.id
          ? {
              ...t,
              building: {
                ...t.building,
                haulerTrip: {
                  phase: 'TO_DROPOFF',
                  targetBuildingId: camp.id,
                  cargo: { WOOD: 6 },
                  carryUnits: 6,
                  legElapsedSeconds: 1,
                  legTotalSeconds: 4,
                },
              },
            }
          : t,
      ),
    };

    const totalWoodOf = (s: TownState) =>
      getItemCount(s.inventory, 'WOOD') +
      getItemCount(
        s.tiles.find((t) => t.building?.id === camp.id)?.building?.storedItems,
        'WOOD',
      );
    const startWood = totalWoodOf(midHaul);

    const moved = okState(moveBuilding(midHaul, yard.id, 42, 42));
    expect(totalWoodOf(moved)).toBe(startWood + 6);

    const upCostWood = upgradeCostForTypeAndLevel('WOOD_STORAGE', 1)!.items.WOOD ?? 0;
    const upgraded = okState(upgradeBuilding(midHaul, yard.row, yard.col));
    expect(totalWoodOf(upgraded)).toBe(startWood - upCostWood + 6);

    const unassigned = okState(assignWorkers(midHaul, yard.row, yard.col, -1));
    expect(totalWoodOf(unassigned)).toBe(startWood + 6);

    const demolished = okState(demolishBuilding(midHaul, yard.row, yard.col));
    expect(
      getItemCount(
        demolished.tiles.find((t) => t.building?.id === camp.id)!.building!.storedItems,
        'WOOD',
      ),
    ).toBe(6);

    const caps = calculateCoreMaterialCaps(midHaul);
    const fullDepotMidHaul: TownState = {
      ...midHaul,
      inventory: { WOOD: caps.WOOD },
    };
    const woodBeforeArrival = totalWoodOf(fullDepotMidHaul);
    const arrived = okState(
      applyElapsedTrueTime(fullDepotMidHaul, t0 + 10_000, { simulateVirtualHaulers: true }),
    );
    expect(totalWoodOf(arrived)).toBe(woodBeforeArrival + 6);
  });

  it('blocks IEEE-754 coordinate overflow (1e308), prototype key injection (Object.hasOwn), and misaligned road upgrades', () => {
    const base = generateInitialTownState({ worldSeed: 1234, populateWilderness: false });
    const rich: TownState = {
      ...base,
      tiles: base.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: 4 } }
          : t,
      ),
      inventory: { WOOD: 500, STONE: 500, MILLED_LUMBER: 500 },
    };

    for (const bad of [1e308, Number.MAX_SAFE_INTEGER + 1, -1, 10_001, Number.NaN, 12.5]) {
      expect(canPlacePath(rich, bad, 20, 'DIRT_PATH')).toBe(false);
      expect(canPlaceBuilding(rich, 'COTTAGE', bad, 20).ok).toBe(false);
      expect(failCode(placeTileItem(rich, bad, 20, 'DIRT_PATH'))).toBe('OUT_OF_BOUNDS');
      expect(failCode(removeTileItem(rich, bad, 20))).toBe('OUT_OF_BOUNDS');
      expect(failCode(confirmBuildPlacement(rich, 'COTTAGE', bad, 20))).toBe('OUT_OF_BOUNDS');
    }

    for (const protoKey of ['toString', 'constructor', 'valueOf', '__proto__', 'hasOwnProperty']) {
      expect(isValidStorableItemId(protoKey)).toBe(false);
      expect(isValidSeedItemId(protoKey)).toBe(false);
      expect(isValidWorkshopRecipeId(protoKey)).toBe(false);
      expect(isValidLivestockSpecies(protoKey)).toBe(false);
      expect(stockPantryWithItem(rich, protoKey as StorableItemId, 1).ok).toBe(false);
      expect(compostInventoryItem(rich, protoKey as StorableItemId, 1).ok).toBe(false);
    }

    const withMisalignedDirt: TownState = {
      ...rich,
      paths: { '21_21': 'DIRT_PATH' },
    };
    expect(placeTileItem(withMisalignedDirt, 20, 20, 'COBBLE_PATH').ok).toBe(false);
  });

  it('feeds uncapped Town Food via STOCK_PANTRY & feedPantry without cap waste and enforces stable slotId + full refund conservation', () => {
    let state = setTownHallLevelDev(
      generateInitialTownState({ worldSeed: 404, populateWilderness: false }),
      4,
    );
    state = {
      ...state,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: { WOOD: 500, STONE: 500, WHEAT: 100, BREAD: 10, GRAND_FEAST: 5, FLOUR: 20 },
    };

    const midFoodState: TownState = { ...state, pantryRations: 75 };
    // Requesting 5 Bread (+15 each) at 75/100 consumes only 2 Bread -> 100/100 with zero wasted dishes
    const stocked = okState(stockPantryWithItem(midFoodState, 'BREAD', 5));
    expect(getItemCount(stocked.inventory, 'BREAD')).toBe(8);
    expect(stocked.pantryRations).toBe(100);

    const fullAttempt = stockPantryWithItem(stocked, 'GRAND_FEAST', 1);
    expect(fullAttempt.ok).toBe(false);
    if (!fullAttempt.ok) expect(fullAttempt.code).toBe('PANTRY_FULL');

    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'BAKERY', 40, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const bakWithFeast: TownState = {
      ...state,
      pantryRations: 0,
      tiles: state.tiles.map((t) =>
        t.row === bakTile.row && t.col === bakTile.col && t.building
          ? { ...t, building: { ...t.building, storedItems: { GRAND_FEAST: 1 } } }
          : t,
      ),
    };
    const fedDirect = okState(
      collectBuildingItem(bakWithFeast, bakTile.row, bakTile.col, 'GRAND_FEAST', {
        feedPantry: true,
      }),
    );
    expect(fedDirect.pantryRations).toBe(100);

    state = okState(assignWorkers(state, bakTile.row, bakTile.col, 1));
    state = okState(queueWorkshopRecipe(state, bakTile.row, bakTile.col, 'BAKE_BREAD'));
    state = okState(queueWorkshopRecipe(state, bakTile.row, bakTile.col, 'BAKE_BREAD'));
    state = okState(
      applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 60_000, {
        simulateVirtualHaulers: false,
      }),
    );
    const bak = state.tiles.find((t) => t.building?.type === 'BAKERY')!.building!;
    expect(bak.productionProgress).toBeGreaterThan(0);
    const slot0Id = bak.craftQueue![0]!.id!;
    const slot1Id = bak.craftQueue![1]!.id!;
    expect(slot0Id).not.toBe(slot1Id);

    const afterCancel1 = okState(cancelWorkshopRecipe(state, bak.row, bak.col, 0, slot0Id));
    const bakAfter1 = afterCancel1.tiles.find((t) => t.building?.type === 'BAKERY')!.building!;
    expect(bakAfter1.craftQueue).toHaveLength(1);
    expect(bakAfter1.craftQueue![0]!.id).toBe(slot1Id);
    expect(bakAfter1.productionProgress).toBe(0);

    expect(failCode(cancelWorkshopRecipe(afterCancel1, bak.row, bak.col, 0, slot0Id))).toBe(
      'NOT_FOUND',
    );

    const reQueued = okState(queueWorkshopRecipe(afterCancel1, bak.row, bak.col, 'BAKE_BREAD'));
    const wheatCap = calculateCoreMaterialCaps(reQueued).WHEAT;
    const stuffedWheat: TownState = {
      ...reQueued,
      inventory: { ...reQueued.inventory, WHEAT: wheatCap },
    };
    const flourBefore = getItemCount(stuffedWheat.inventory, 'FLOUR');
    const refunded = okState(cancelWorkshopRecipe(stuffedWheat, bak.row, bak.col, 1));
    expect(getItemCount(refunded.inventory, 'FLOUR')).toBe(flourBefore + 2);

    const withFullBarnCoop: TownState = {
      ...stuffedWheat,
      tiles: stuffedWheat.tiles.map((t) =>
        t.row === 2 && t.col === 4
          ? {
              ...t,
              building: {
                id: 'b_coop_refund',
                type: 'CHICKEN_COOP' as const,
                row: 2,
                col: 4,
                level: 1,
                assignedWorkers: 0,
                customName: '',
                productionProgress: 0,
                storedItems: {},
                cycleSecondsElapsed: 0,
                microRow: 20,
                microCol: 40,
                rotated: false,
                isUnderConstruction: false,
                constructionSecondsRemaining: 0,
                constructionSecondsTotal: 0,
                isUpgrading: false,
                livestock: {
                  species: 'CHICKEN' as const,
                  troughFeed: 0,
                  breedCooldownRemainingSeconds: 0,
                  nextAnimalSerial: 3,
                  animals: [
                    { id: 'ch_1', species: 'CHICKEN' as const, stage: 'ADULT' as const, cycleElapsedSeconds: 0, lifespanCyclesRemaining: 12 },
                  ],
                },
              },
            }
          : t,
      ),
    };
    const feedBeforeRehome = getItemCount(withFullBarnCoop.inventory, 'ANIMAL_FEED');
    const rehomedFull = okState(sellLivestockAnimal(withFullBarnCoop, 2, 4, 'ch_1'));
    expect(getItemCount(rehomedFull.inventory, 'ANIMAL_FEED')).toBe(
      feedBeforeRehome + (LIVESTOCK_SPECS.CHICKEN.rehomeReturn.ANIMAL_FEED ?? 0),
    );

    const woodCap = calculateCoreMaterialCaps(state).WOOD;
    const almostFullWood: TownState = {
      ...state,
      inventory: { WOOD: woodCap - 1 },
      natureFinds: [
        { id: 'nf_no_half_loss', kind: 'FALLEN_BRANCH', microRow: 26, microCol: 26, variantSeed: 3 },
      ],
    };
    expect(failCode(collectNatureFind(almostFullWood, 'nf_no_half_loss'))).toBe('STORAGE_FULL');
    expect(almostFullWood.natureFinds).toHaveLength(1);
  });

  it('prevents phantom builders in reconcileExcessAssignedWorkers, enforces PIG_PEN crate cap, and hardens v3 migration + parseV5TownStateRecord', () => {
    let state = generateInitialTownState({ worldSeed: 6060, populateWilderness: false });
    state = { ...state, inventory: { WOOD: 1_000, STONE: 1_000, WHEAT: 50 } };
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'BAKERY', 40, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const cotTile = state.tiles.find((t) => t.building?.type === 'COTTAGE')!;
    state = okState(assignWorkers(state, bakTile.row, bakTile.col, 1));
    const upgradingStaffed: TownState = {
      ...state,
      tiles: state.tiles.map((t) => {
        if (t.row === bakTile.row && t.col === bakTile.col && t.building) {
          return {
            ...t,
            building: { ...t.building, isUnderConstruction: true, isUpgrading: true },
          };
        }
        if (t.row === cotTile.row && t.col === cotTile.col) {
          return { ...t, building: null };
        }
        return t;
      }),
    };
    const reconciled = reconcileExcessAssignedWorkers(upgradingStaffed);
    expect(calculateAssignedWorkers(reconciled)).toBeLessThanOrEqual(
      calculateTotalResidents(reconciled),
    );
    expect(
      reconciled.tiles.find((t) => t.row === bakTile.row && t.col === bakTile.col)!.building!
        .assignedWorkers,
    ).toBe(1);

    const t0 = 1_760_000_000_000;
    let pigTown = generateInitialTownState({
      worldSeed: 7171,
      initialTrueTimestampMillis: t0,
      populateWilderness: false,
    });
    pigTown = {
      ...pigTown,
      pantryRations: 500,
      tiles: pigTown.tiles.map((t) => {
        if (t.row === 2 && t.col === 2) {
          return {
            ...t,
            building: {
              id: 'b_pig_test',
              type: 'PIG_PEN' as const,
              row: 2,
              col: 2,
              level: 1,
              assignedWorkers: 1,
              customName: '',
              productionProgress: 0,
              storedItems: { PORK: buildingMaxLocalUnits({ type: 'PIG_PEN', level: 1 }) },
              cycleSecondsElapsed: 0,
              microRow: 20,
              microCol: 20,
              rotated: false,
              isUnderConstruction: false,
              constructionSecondsRemaining: 0,
              constructionSecondsTotal: 0,
              isUpgrading: false,
              livestock: {
                species: 'PIG' as const,
                troughFeed: 10,
                breedCooldownRemainingSeconds: 0,
                nextAnimalSerial: 4,
                animals: [
                  { id: 'pig_1', species: 'PIG' as const, stage: 'ADULT' as const, cycleElapsedSeconds: 0, lifespanCyclesRemaining: 4 },
                  { id: 'pig_2', species: 'PIG' as const, stage: 'ADULT' as const, cycleElapsedSeconds: 0, lifespanCyclesRemaining: 4 },
                  { id: 'pig_3', species: 'PIG' as const, stage: 'ADULT' as const, cycleElapsedSeconds: 3550, lifespanCyclesRemaining: 1 },
                ],
              },
            },
          };
        }
        return t;
      }),
    };
    const afterPigTick = okState(
      applyElapsedTrueTime(pigTown, t0 + 120_000, { simulateVirtualHaulers: false }),
    );
    const pigPen = afterPigTick.tiles.find((t) => t.building?.id === 'b_pig_test')!.building!;
    expect(buildingStoredUnits(pigPen)).toBeLessThanOrEqual(buildingMaxLocalUnits(pigPen));
    expect(pigPen.livestock!.animals.find((a) => a.id === 'pig_3')?.stage).toBe('READY_FOR_HARVEST');

    const malformedV3: Record<string, unknown> = {
      worldSeed: 123,
      worldClockSeconds: 99_999,
      tiles: [
        {
          row: 3,
          col: 3,
          terrain: 'GRASS',
          sector: 'CENTER_TOWN',
          building: { id: 'th', type: 'TOWN_HALL', level: 5, assignedWorkers: 99, microRow: 30, microCol: 30 },
        },
        {
          row: 2,
          col: 2,
          terrain: 'GRASS',
          sector: 'CENTER_TOWN',
          building: { id: 'sp', type: 'SHEEP_PASTURE', level: 6, assignedWorkers: 5, microRow: 20, microCol: 20 },
        },
      ],
      paths: { '20_20': 'toString', '34_34': 'DIRT_PATH' },
      wildTrees: [
        { id: 't_old', species: 'OAK', stage: 'SPROUT', microRow: 22, microCol: 22 },
        null,
        { id: 't_bad', species: 'BANANA', stage: 'MATURE', microRow: 24, microCol: 24 },
      ],
      ponds: [null, 'corrupt', { id: 'p_empty', cells: [] }],
      resources: { wood: 100, stone: 100, food: 250 },
    };
    const migrated = migrateLegacyStateToV5(malformedV3, 3);
    expect(migrated).not.toBeNull();
    const mTh = migrated!.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!;
    const mSp = migrated!.tiles.find((t) => t.building?.type === 'SHEEP_PASTURE')!.building!;
    expect(mTh.assignedWorkers).toBe(0);
    expect(mSp.level).toBe(3);
    expect(mSp.assignedWorkers).toBe(1);
    expect(migrated!.paths['20_20']).toBeUndefined();
    expect(migrated!.paths['34_34']).toBe('DIRT_PATH');
    expect(migrated!.wildTrees).toHaveLength(1);
    expect(migrated!.wildTrees[0]!.stage).toBe('SAPLING');
    expect(migrated!.ponds).toHaveLength(0);
    expect(migrated!.worldClockSeconds).toBeLessThan(FULL_DAY_NIGHT_CYCLE_SECONDS);

    expect(parseV5TownStateRecord({ tiles: [] })).toBeNull();
    const fuzzedRaw: Record<string, unknown> = {
      worldSeed: 99,
      mayorLevel: 50,
      mayorXp: 12_345,
      tiles: [
        {
          row: 3,
          col: 3,
          terrain: 'GRASS',
          sector: 'CENTER_TOWN',
          building: {
            id: 'b_th_1',
            type: 'TOWN_HALL',
            level: 10,
            isUnderConstruction: true,
            isUpgrading: true,
            microRow: 30,
            microCol: 30,
          },
        },
        {
          row: 2,
          col: 2,
          terrain: 'GRASS',
          sector: 'CENTER_TOWN',
          building: {
            id: 'b_farm_2',
            type: 'FARM_PLOT',
            level: 1,
            isUnderConstruction: false,
            isUpgrading: true,
            microRow: 20,
            microCol: 20,
            cropBeds: [{ bedIndex: 0, seedId: 'SEED_WHEAT', elapsedSeconds: 0, totalSeconds: 0 }],
          },
        },
        {
          row: 2,
          col: 4,
          terrain: 'GRASS',
          sector: 'CENTER_TOWN',
          building: {
            id: 'b_coop_3',
            type: 'CHICKEN_COOP',
            level: 1,
            microRow: 20,
            microCol: 40,
            livestock: {
              species: 'PIG',
              troughFeed: 9999,
              nextAnimalSerial: 1,
              animals: [
                { id: 'chicken_42', species: 'PIG', stage: 'ADULT', cycleElapsedSeconds: 0, lifespanCyclesRemaining: null },
              ],
            },
          },
        },
        {
          row: 4,
          col: 2,
          terrain: 'GRASS',
          sector: 'CENTER_TOWN',
          building: {
            id: 'b_bak_4',
            type: 'BAKERY',
            level: 1,
            microRow: 40,
            microCol: 20,
            craftQueue: [
              { recipeId: 'SAW_MILLED_LUMBER', outputItem: 'MILLED_LUMBER', outputQty: 1, totalSeconds: 60 },
              { id: 'slot_b_bak_4_7', recipeId: 'BAKE_BREAD', outputItem: 'BREAD', outputQty: 1, totalSeconds: 180 },
            ],
          },
        },
        {
          row: 4,
          col: 4,
          terrain: 'GRASS',
          sector: 'CENTER_TOWN',
          building: {
            id: 'b_yard_5',
            type: 'WOOD_STORAGE',
            level: 1,
            microRow: 40,
            microCol: 40,
            haulerTrip: {
              phase: 'TO_DROPOFF',
              targetBuildingId: 'b_th_1',
              cargo: {},
              carryWeight: 10,
              legElapsedSeconds: 0,
              legTotalSeconds: 5,
            },
          },
        },
      ],
      ponds: [
        {
          id: 'p_nan',
          cells: [{ row: 25, col: 25 }],
          shape: { centerX: 1, centerZ: 1, baseRadius: -5, aspect: Number.NaN, rotation: 0, shapeSeed: 1 },
        },
      ],
    };
    const sanitized = parseV5TownStateRecord(fuzzedRaw);
    expect(sanitized).not.toBeNull();
    expect('mayorLevel' in sanitized!).toBe(false);
    expect('mayorXp' in sanitized!).toBe(false);
    expect(sanitized!.tiles[0]!.building!.isUpgrading).toBe(false);
    expect(sanitized!.tiles[1]!.building!.isUpgrading).toBe(false);
    expect(sanitized!.tiles[1]!.building!.cropBeds![0]!.seedId).toBeNull();
    const sCoop = sanitized!.tiles[2]!.building!.livestock!;
    expect(sCoop.species).toBe('CHICKEN');
    expect(sCoop.troughFeed).toBe(12);
    expect(sCoop.animals[0]!.lifespanCyclesRemaining).toBe(LIVESTOCK_SPECS.CHICKEN.lifespanCycles);
    expect(sCoop.nextAnimalSerial).toBeGreaterThanOrEqual(43);
    const sBak = sanitized!.tiles[3]!.building!;
    expect(sBak.craftQueue).toHaveLength(1);
    expect(sBak.craftQueue![0]!.recipeId).toBe('BAKE_BREAD');
    expect(sBak.craftQueue![0]!.id).toBe('slot_b_bak_4_7');
    expect(sanitized!.nextCraftSlotSerial).toBeGreaterThanOrEqual(8);
    expect(sanitized!.tiles[4]!.building!.haulerTrip).toBeNull();
    expect(sanitized!.ponds[0]!.shape).toBeUndefined();
    expect(deserializeTownState(JSON.stringify({ saveVersion: 5, state: { tiles: [] } }))).toBeNull();
  });

  it('maintains bit-identical determinism on mid-slice starvation, Dawn Cart TH-completion ordering & scarce trough depletion', () => {
    const t0 = 1_760_000_000_000;
    let base = generateInitialTownState({
      worldSeed: 2468,
      initialTrueTimestampMillis: t0,
      worldClockSeconds: FULL_DAY_NIGHT_CYCLE_SECONDS - 90, // 90s before Dawn!
      populateWilderness: false,
    });
    // Town Hall Lv.1 -> Lv.2 upgrade finishes in 40s BEFORE Dawn at 90s, so Dawn Cart rolls at TH2!
    base = {
      ...base,
      pantryRations: 2,
      inventory: { WOOD: 500, STONE: 500 },
      travelingMerchant: null,
      tiles: base.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? {
              ...t,
              building: {
                ...t.building,
                isUnderConstruction: true,
                isUpgrading: true,
                constructionSecondsRemaining: 40,
                constructionSecondsTotal: 180,
              },
            }
          : t,
      ),
    };

    const jump = okState(
      applyElapsedTrueTime(base, t0 + 180_000, { simulateVirtualHaulers: false }),
    );
    let step = base;
    for (let s = 1; s <= 180; s += 1) {
      step = okState(
        applyElapsedTrueTime(step, t0 + s * 1000, { simulateVirtualHaulers: false }),
      );
    }
    expect(getTownHallLevel(jump)).toBe(2);
    expect(getTownHallLevel(step)).toBe(2);
    expect(jump.travelingMerchant).toEqual(step.travelingMerchant);

    // Scarce trough feed depletion fairness: 1 Feed shared by 2 Chickens (one at 800s, one at 100s) over 300s
    let penTown = generateInitialTownState({
      worldSeed: 1357,
      initialTrueTimestampMillis: t0,
      populateWilderness: false,
    });
    penTown = {
      ...penTown,
      pantryRations: 500,
      inventory: { ANIMAL_FEED: 10 },
      tiles: penTown.tiles.map((t) =>
        t.row === 2 && t.col === 2
          ? {
              ...t,
              building: {
                id: 'b_coop_fair',
                type: 'CHICKEN_COOP' as const,
                row: 2,
                col: 2,
                level: 1,
                assignedWorkers: 1,
                customName: '',
                productionProgress: 0,
                storedItems: {},
                cycleSecondsElapsed: 0,
                microRow: 20,
                microCol: 20,
                rotated: false,
                isUnderConstruction: false,
                constructionSecondsRemaining: 0,
                constructionSecondsTotal: 0,
                isUpgrading: false,
                livestock: {
                  species: 'CHICKEN' as const,
                  troughFeed: 0,
                  breedCooldownRemainingSeconds: 0,
                  nextAnimalSerial: 3,
                  animals: [
                    { id: 'chicken_1', species: 'CHICKEN' as const, stage: 'ADULT' as const, cycleElapsedSeconds: 100, lifespanCyclesRemaining: 12 },
                    { id: 'chicken_2', species: 'CHICKEN' as const, stage: 'ADULT' as const, cycleElapsedSeconds: 800, lifespanCyclesRemaining: 12 },
                  ],
                },
              },
            }
          : t,
      ),
    };
    penTown = okState(refillLivestockTrough(penTown, 2, 2, 1));

    const penJump = okState(
      applyElapsedTrueTime(penTown, t0 + 300_000, { simulateVirtualHaulers: false }),
    );
    let penStep = penTown;
    for (let s = 1; s <= 300; s += 1) {
      penStep = okState(
        applyElapsedTrueTime(penStep, t0 + s * 1000, { simulateVirtualHaulers: false }),
      );
    }
    const jPen = penJump.tiles.find((t) => t.building?.id === 'b_coop_fair')!.building!;
    const sPen = penStep.tiles.find((t) => t.building?.id === 'b_coop_fair')!.building!;
    expect(jPen.storedItems).toEqual(sPen.storedItems);
    expect(jPen.livestock!.troughFeed).toBe(0);
    expect(jPen.livestock!.animals[1]!.lifespanCyclesRemaining).toBe(11);
    expect(jPen.livestock!.animals[0]!.lifespanCyclesRemaining).toBe(12);
    expect(jPen.livestock!.animals).toEqual(sPen.livestock!.animals);
  });
});
