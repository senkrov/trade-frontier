import { describe, expect, it } from 'vitest';
import {
  ALL_BUILDING_TYPES,
  ALL_EDIBLE_ITEM_IDS,
  ALL_LIVESTOCK_SPECIES,
  ALL_PATH_TYPES,
  ALL_SEED_IDS,
  ALL_STORABLE_ITEM_IDS,
  ALL_WORKSHOP_RECIPE_IDS,
  BUILDING_CAPS_BY_TH_LEVEL,
  BUILDING_DEFINITIONS,
  HUNGRY_WHEAT_FARM_RATE_MULT,
  ITEM_DEFINITIONS,
  LIVESTOCK_SPECS,
  MAX_MERCHANT_BATCHES_PER_DAY,
  MERCHANT_MAX_OFFERS,
  PATH_DEFINITIONS,
  POND_FISHING_UNLOCK_TH_LEVEL,
  SEED_DEFINITIONS,
  TOWN_HALL_UPGRADE_COSTS,
  WORKSHOP_RECIPES,
  applyDevFinishTimers,
  applyElapsedTrueTime,
  assignWorkers,
  buildCostFor,
  collectBuildingItem,
  collectNatureFind,
  confirmBuildPlacement,
  executeMerchantTrade,
  farmPlotBedCountForLevel,
  farmPlotYieldPerBedForLevel,
  generateInitialTownState,
  generateTravelingMerchantVisit,
  getItemCount,
  getScaledWorkshopRecipe,
  getSeedCount,
  haulerCarryUnitsForBuilding,
  isCoreMaterialId,
  isMerchantDailyLimitReached,
  isRpgInventoryItem,
  isTownHungry,
  maxLocalUnitCapacityForBuilding,
  plantFarmBed,
  queueWorkshopRecipe,
  rpgInventorySlotCapForTownHall,
  rpgInventoryStackSizeFor,
  setTownHallLevelDev,
  stockPantryWithItem,
  storageMaterialBonusForBuilding,
  townHallBaseMaterialCapsForLevel,
  unlockedSeedsForTownHall,
  upgradeBuilding,
  upgradeCostForTypeAndLevel,
  workerFoodUpkeepPerHourForLevel,
  type BuildingType,
  type CoreMaterialCaps,
  type CoreMaterialId,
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

function bagTradePoints(items: ItemBag): number {
  let total = 0;
  for (const [k, qty] of Object.entries(items)) {
    if (!qty || qty <= 0) continue;
    total += ITEM_DEFINITIONS[k as StorableItemId].tradePoints * qty;
  }
  return total;
}

function maxMaterialCapsAtTH(th: number): CoreMaterialCaps {
  const base = townHallBaseMaterialCapsForLevel(th);
  const idx = th - 1;
  const woodYards = BUILDING_CAPS_BY_TH_LEVEL.WOOD_STORAGE[idx] ?? 0;
  const stoneYards = BUILDING_CAPS_BY_TH_LEVEL.STONE_STORAGE[idx] ?? 0;
  const barns = BUILDING_CAPS_BY_TH_LEVEL.GRANARY_BARN[idx] ?? 0;
  const woodBonus = storageMaterialBonusForBuilding('WOOD_STORAGE', th);
  const stoneBonus = storageMaterialBonusForBuilding('STONE_STORAGE', th);
  const barnBonus = storageMaterialBonusForBuilding('GRANARY_BARN', th);
  return {
    WOOD: base.WOOD + woodYards * (woodBonus.WOOD ?? 0),
    STONE: base.STONE + stoneYards * (stoneBonus.STONE ?? 0),
    WHEAT: base.WHEAT + barns * (barnBonus.WHEAT ?? 0),
    MILLED_LUMBER: base.MILLED_LUMBER + woodYards * (woodBonus.MILLED_LUMBER ?? 0),
    WOOL: base.WOOL + barns * (barnBonus.WOOL ?? 0),
    CUT_STONE: base.CUT_STONE + stoneYards * (stoneBonus.CUT_STONE ?? 0),
    WOVEN_CLOTH: base.WOVEN_CLOTH + barns * (barnBonus.WOVEN_CLOTH ?? 0),
  };
}

function computeProducibleItemsAtTH(th: number): Set<StorableItemId> {
  const producible = new Set<StorableItemId>(['WOOD', 'STONE']);
  if (
    th >= POND_FISHING_UNLOCK_TH_LEVEL &&
    th >= ITEM_DEFINITIONS.FISH.unlockTownHallLevel
  ) {
    producible.add('FISH');
  }
  if (
    BUILDING_CAPS_BY_TH_LEVEL.FARM_PLOT[th - 1]! > 0 &&
    th >= BUILDING_DEFINITIONS.FARM_PLOT.unlockTownHallLevel
  ) {
    for (const sid of ALL_SEED_IDS) {
      const s = SEED_DEFINITIONS[sid];
      if (th >= s.unlockTownHallLevel) producible.add(s.cropId);
    }
  }
  const livestockPens: readonly [BuildingType, keyof typeof LIVESTOCK_SPECS][] = [
    ['CHICKEN_COOP', 'CHICKEN'],
    ['SHEEP_PASTURE', 'SHEEP'],
    ['COW_PASTURE', 'COW'],
    ['PIG_PEN', 'PIG'],
  ];
  for (const [btype, species] of livestockPens) {
    if (
      BUILDING_CAPS_BY_TH_LEVEL[btype][th - 1]! > 0 &&
      th >= BUILDING_DEFINITIONS[btype].unlockTownHallLevel &&
      th >= LIVESTOCK_SPECS[species].unlockTownHallLevel
    ) {
      const spec = LIVESTOCK_SPECS[species];
      if (spec.ongoingYieldItem) producible.add(spec.ongoingYieldItem);
      if (spec.meatYieldItem) producible.add(spec.meatYieldItem);
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const rid of ALL_WORKSHOP_RECIPE_IDS) {
      const recipe = WORKSHOP_RECIPES[rid];
      const wDef = BUILDING_DEFINITIONS[recipe.workshop];
      if (
        BUILDING_CAPS_BY_TH_LEVEL[recipe.workshop][th - 1]! > 0 &&
        th >= wDef.unlockTownHallLevel &&
        th >= recipe.unlockTownHallLevel &&
        th >= recipe.unlockBuildingLevel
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
  return producible;
}

describe('Trade Frontier v1.0 — Gold-Free & XP-Free TH1 -> TH10 Progression & Balance Stress Audit', () => {
  it('1. guarantees zero Gold anywhere and strictly positive Barter Trade Point ROI across every seed, livestock species, and recipe', () => {
    for (const sid of ALL_SEED_IDS) {
      const seed = SEED_DEFINITIONS[sid];
      expect('buyGold' in seed).toBe(false);
      const crop = ITEM_DEFINITIONS[seed.cropId];
      const lv1GrossTp = crop.tradePoints * seed.baseYieldPerBed;
      const expectedLifetimeLv1Tp = lv1GrossTp / (1 - seed.seedReturnChance);
      if (sid === 'SEED_WHEAT') {
        // Plentiful staple Wheat: 5/bed at Lv.1 (2.0x single-harvest ROI) + 62% return (~5.26x lifetime ROI)
        expect(lv1GrossTp / seed.seedTradePoints, 'SEED_WHEAT Lv.1 single-harvest TP ROI').toBeCloseTo(2.0, 2);
        expect(expectedLifetimeLv1Tp / seed.seedTradePoints, 'SEED_WHEAT Lv.1 lifetime TP ROI').toBeGreaterThanOrEqual(5.0);
        expect(expectedLifetimeLv1Tp / seed.seedTradePoints, 'SEED_WHEAT Lv.1 lifetime TP ROI capped').toBeLessThanOrEqual(5.6);
      } else {
        // Specialty seeds: single Lv.1 harvest >= 1.15x, expected lifetime >= 2.0x..3.2x
        expect(lv1GrossTp / seed.seedTradePoints, `${sid} Lv.1 single-harvest TP ROI`).toBeGreaterThanOrEqual(1.15);
        expect(lv1GrossTp / seed.seedTradePoints, `${sid} Lv.1 single-harvest TP ROI capped`).toBeLessThanOrEqual(1.5);
        expect(expectedLifetimeLv1Tp / seed.seedTradePoints, `${sid} Lv.1 expected lifetime TP ROI`).toBeGreaterThanOrEqual(2.0);
        expect(expectedLifetimeLv1Tp / seed.seedTradePoints, `${sid} Lv.1 expected lifetime TP ROI capped`).toBeLessThanOrEqual(3.2);
      }
    }

    const feedTp = ITEM_DEFINITIONS.ANIMAL_FEED.tradePoints;
    for (const sp of ALL_LIVESTOCK_SPECIES) {
      const spec = LIVESTOCK_SPECS[sp];
      expect('buyGold' in spec).toBe(false);
      expect('sellAdultGold' in spec).toBe(false);

      const acquireTp = bagTradePoints(spec.acquireCost);
      const rehomeTp = bagTradePoints(spec.rehomeReturn);
      expect(rehomeTp, `${sp} zero acquire->rehome exploit`).toBeLessThan(acquireTp);

      const prod = computeProducibleItemsAtTH(spec.unlockTownHallLevel);
      for (const [itemId, qty] of Object.entries(spec.acquireCost)) {
        if (!qty || qty <= 0) continue;
        expect(
          prod.has(itemId as StorableItemId),
          `${sp} acquireCost ${itemId} must be producible at TH${spec.unlockTownHallLevel}`,
        ).toBe(true);
      }

      if (spec.lifespanCycles !== null) {
        const ongoingGrossTp =
          spec.ongoingYieldItem && spec.ongoingYieldQty > 0
            ? spec.lifespanCycles *
              spec.ongoingYieldQty *
              ITEM_DEFINITIONS[spec.ongoingYieldItem].tradePoints
            : 0;
        const meatGrossTp =
          spec.meatYieldItem && spec.meatYieldQty > 0
            ? spec.meatYieldQty * ITEM_DEFINITIONS[spec.meatYieldItem].tradePoints
            : 0;
        const bredRaiseNetTp =
          ongoingGrossTp +
          meatGrossTp -
          (spec.breedFeedCost + spec.lifespanCycles * spec.feedPerCycle) * feedTp;
        const rehomeNetTp = rehomeTp - spec.breedFeedCost * feedTp;
        expect(
          bredRaiseNetTp,
          `${sp} raised lifecycle net (${bredRaiseNetTp} TP) must beat rehome net (${rehomeNetTp} TP)`,
        ).toBeGreaterThan(rehomeNetTp);
      }
    }

    for (const rid of ALL_WORKSHOP_RECIPE_IDS) {
      const recipe = WORKSHOP_RECIPES[rid];
      const outTp = ITEM_DEFINITIONS[recipe.outputItem].tradePoints * recipe.baseOutputQty;
      const inTp = bagTradePoints(recipe.inputs);
      expect(outTp, `${rid} positive TP value-add`).toBeGreaterThan(inTp);
      expect(outTp / inTp, `${rid} TP ROI bounded`).toBeGreaterThanOrEqual(1.4);
      expect(outTp / inTp, `${rid} TP ROI bounded`).toBeLessThanOrEqual(2.0);
    }

    const fresh = generateInitialTownState({ populateWilderness: false });
    expect('gold' in fresh).toBe(false);
    expect('orders' in fresh).toBe(false);
    expect('mayorLevel' in fresh).toBe(false);
    expect('mayorXp' in fresh).toBe(false);
    for (const bt of ALL_BUILDING_TYPES) {
      expect('gold' in buildCostFor(bt)).toBe(false);
    }
    for (let th = 2; th <= 10; th += 1) {
      expect('gold' in TOWN_HALL_UPGRADE_COSTS[th]!).toBe(false);
    }
  });

  it('2. verifies Wheat competition balance: 2 Wheat -> 3 Animal Feed supports TH2 Chicken Coop & TH3 Sheep Pasture without starving Bakery Bread', () => {
    // At TH3: 2 Lv.3 Farm Plots (8 beds total) growing Wheat -> 8 * (3600 / 180) * 3 = 480 Wheat/hr capacity!
    const th = 3;
    const farmWheatHr =
      BUILDING_CAPS_BY_TH_LEVEL.FARM_PLOT[th - 1]! *
      farmPlotBedCountForLevel(th) *
      (3600 / SEED_DEFINITIONS.SEED_WHEAT.growSeconds) *
      farmPlotYieldPerBedForLevel(th, 'SEED_WHEAT');
    expect(farmWheatHr).toBeGreaterThanOrEqual(360);

    // 1 Chicken Coop (3 hens * 4 cycles/hr = 12 Feed/hr) + 1 Sheep Pasture (3 sheep * 2 cycles/hr = 6 Feed/hr) = 18 Feed/hr
    // At 2 Wheat -> 3 Animal Feed, 18 Feed/hr requires only 12 Wheat/hr (< 5% of TH3 farm capacity!)
    const feedRecipe = WORKSHOP_RECIPES.MILL_FEED_CARROT;
    expect(feedRecipe.inputs).toEqual({ WHEAT: 2 });
    expect(feedRecipe.baseOutputQty).toBe(3);
    const wheatForAllTh3LivestockHr = (18 / feedRecipe.baseOutputQty) * (feedRecipe.inputs.WHEAT ?? 0);
    expect(wheatForAllTh3LivestockHr).toBe(12);
    expect(wheatForAllTh3LivestockHr).toBeLessThan(farmWheatHr * 0.1);
  });

  it('3. verifies Town Pantry Food upkeep vs. production at TH1, TH4, TH7, TH10 AND full 0-Rations / 0-Seeds anti-softlock recovery', () => {
    for (const th of [1, 4, 7, 10] as const) {
      const idx = th - 1;
      let maxNonExemptWorkers = 0;
      for (const bt of ALL_BUILDING_TYPES) {
        const def = BUILDING_DEFINITIONS[bt];
        if (def.maxWorkers > 0 && def.consumesFoodUpkeep) {
          maxNonExemptWorkers += BUILDING_CAPS_BY_TH_LEVEL[bt][idx]!;
        }
      }
      const maxDrainHr = maxNonExemptWorkers * workerFoodUpkeepPerHourForLevel(th);

      const bread = getScaledWorkshopRecipe('BAKE_BREAD', th);
      const flour = getScaledWorkshopRecipe('MILL_FLOUR', th);
      const bakeryBreadHr = (3600 / bread.craftSeconds) * bread.outputQty;
      const windmillFlourHr = (3600 / flour.craftSeconds) * flour.outputQty;
      const farmWheatHr =
        BUILDING_CAPS_BY_TH_LEVEL.FARM_PLOT[idx]! *
        farmPlotBedCountForLevel(th) *
        (3600 / SEED_DEFINITIONS.SEED_WHEAT.growSeconds) *
        farmPlotYieldPerBedForLevel(th, 'SEED_WHEAT');

      const sustainableBreadHr = Math.min(
        bakeryBreadHr,
        windmillFlourHr / 2,
        farmWheatHr / 4,
      );
      const sustainableRationsHr = sustainableBreadHr * ITEM_DEFINITIONS.BREAD.pantryRations;

      expect(
        sustainableRationsHr,
        `TH${th} sustainable Bread rations/hr (${sustainableRationsHr}) >= 1.5x max drain (${maxDrainHr})`,
      ).toBeGreaterThanOrEqual(maxDrainHr * 1.5);
    }

    for (const id of ALL_EDIBLE_ITEM_IDS) {
      expect(ITEM_DEFINITIONS[id].pantryRations).toBeGreaterThan(0);
      expect(ITEM_DEFINITIONS[id].pantryRations).toBeLessThanOrEqual(100);
    }
    expect(ITEM_DEFINITIONS.GRAND_FEAST.pantryRations).toBe(100);
    expect(ITEM_DEFINITIONS.GRAND_FEAST.pantryRations).toBeGreaterThan(
      ITEM_DEFINITIONS.PUMPKIN_PIE.pantryRations,
    );

    // End-to-end 0-Rations & 0-Seeds Anti-Softlock Recovery Simulation at TH3 (where Animal Feed unlocks alongside Chicken Coop):
    const t0 = 1_760_000_000_000;
    let state = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 2026_1001,
        initialTrueTimestampMillis: t0,
        populateWilderness: false,
      }),
      3,
    );
    state = {
      ...state,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: { WOOD: 500, STONE: 500, WHEAT: 100 },
      seedPouch: {},
    };
    const build = (bt: BuildingType, r: number, c: number) => {
      state = okState(confirmBuildPlacement(state, bt, r, c, false));
      state = okState(applyDevFinishTimers(state, 'BUILDS'));
    };
    build('COTTAGE', 20, 20);
    build('COTTAGE', 20, 28);
    build('COTTAGE', 20, 36);
    build('FARM_PLOT', 40, 20);
    build('WINDMILL', 40, 30);
    build('BAKERY', 40, 40);

    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const millTile = state.tiles.find((t) => t.building?.type === 'WINDMILL')!;
    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    state = okState(assignWorkers(state, farmTile.row, farmTile.col, 1));
    state = okState(assignWorkers(state, millTile.row, millTile.col, 1));
    state = okState(assignWorkers(state, bakTile.row, bakTile.col, 1));

    state = {
      ...state,
      pantryRations: 0,
      inventory: { CARROT: 5 },
      seedPouch: {},
      natureFinds: [
        { id: 'nf_rescue_seeds', kind: 'WILD_SEEDS', microRow: 28, microCol: 24, variantSeed: 7 },
      ],
    };
    expect(isTownHungry(state)).toBe(true);

    // Step 1: Collect free 0-Ration Wild Grain Pouch (+Wheat Seeds)
    state = okState(collectNatureFind(state, 'nf_rescue_seeds'));
    expect(getSeedCount(state.seedPouch, 'SEED_WHEAT')).toBeGreaterThanOrEqual(2);

    // Step 2: Plant Wheat #1 -> 50% speed
    state = okState(plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT'));
    const tAfter3m = t0 + 180_000;
    state = okState(applyElapsedTrueTime(state, tAfter3m, { simulateVirtualHaulers: false }));
    const farmHalf = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    expect(farmHalf.cropBeds![0]!.seedId).toBe('SEED_WHEAT');
    expect(farmHalf.cropBeds![0]!.elapsedSeconds).toBeCloseTo(
      180 * HUNGRY_WHEAT_FARM_RATE_MULT,
      3,
    );

    const tAfter7m = t0 + 420_000;
    state = okState(applyElapsedTrueTime(state, tAfter7m, { simulateVirtualHaulers: false }));
    state = okState(collectBuildingItem(state, farmTile.row, farmTile.col, 'WHEAT'));
    expect(getItemCount(state.inventory, 'WHEAT')).toBe(5);

    // Plant Wheat #2 -> harvest another 5 Wheat (total 10 Wheat)
    state = okState(plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT'));
    const tAfter14m = t0 + 840_000;
    state = okState(applyElapsedTrueTime(state, tAfter14m, { simulateVirtualHaulers: false }));
    state = okState(collectBuildingItem(state, farmTile.row, farmTile.col, 'WHEAT'));
    expect(getItemCount(state.inventory, 'WHEAT')).toBe(10);

    // Step 3: Queue 2x MILL_FLOUR + 1x MILL_FEED_CARROT at Windmill (at 0 Rations — all recipes run at 50% speed!)
    state = okState(queueWorkshopRecipe(state, millTile.row, millTile.col, 'MILL_FLOUR'));
    state = okState(queueWorkshopRecipe(state, millTile.row, millTile.col, 'MILL_FLOUR'));
    state = okState(queueWorkshopRecipe(state, millTile.row, millTile.col, 'MILL_FEED_CARROT'));

    const tAfter28m = t0 + 1_680_000;
    state = okState(applyElapsedTrueTime(state, tAfter28m, { simulateVirtualHaulers: false }));
    const millAfter = state.tiles.find((t) => t.building?.type === 'WINDMILL')!.building!;
    expect(getItemCount(millAfter.storedItems, 'FLOUR')).toBe(2);
    expect(getItemCount(millAfter.storedItems, 'ANIMAL_FEED')).toBeGreaterThan(0);

    // Step 4: Collect 2 Flour -> Bake Bread at Bakery (240s / 0.5 = 480s = 8m at Starving) -> Feed Pantry directly!
    state = okState(collectBuildingItem(state, millTile.row, millTile.col, 'FLOUR'));
    state = okState(queueWorkshopRecipe(state, bakTile.row, bakTile.col, 'BAKE_BREAD'));
    const tAfter37m = t0 + 2_220_000;
    state = okState(applyElapsedTrueTime(state, tAfter37m, { simulateVirtualHaulers: false }));

    const directFed = okState(
      collectBuildingItem(state, bakTile.row, bakTile.col, 'BREAD', { feedPantry: true }),
    );
    expect(directFed.pantryRations).toBe(ITEM_DEFINITIONS.BREAD.pantryRations);
    expect(isTownHungry(directFed)).toBe(false);

    let barnRoute = okState(collectBuildingItem(state, bakTile.row, bakTile.col, 'BREAD'));
    barnRoute = okState(stockPantryWithItem(barnRoute, 'BREAD', 1));
    expect(barnRoute.pantryRations).toBe(ITEM_DEFINITIONS.BREAD.pantryRations);
    expect(isTownHungry(barnRoute)).toBe(false);
  });

  it('4. guarantees per-material unit caps, Hauler carry limits, and self-producible unlock dependencies across TH1..TH10', () => {
    for (let targetTH = 2; targetTH <= 10; targetTH += 1) {
      const prevTH = targetTH - 1;
      const cost = TOWN_HALL_UPGRADE_COSTS[targetTH]!;
      const maxCaps = maxMaterialCapsAtTH(prevTH);
      const baseCaps = townHallBaseMaterialCapsForLevel(prevTH);

      const producible = computeProducibleItemsAtTH(prevTH);
      for (const [itemId, qty] of Object.entries(cost.items)) {
        if (!qty || qty <= 0) continue;
        if (isCoreMaterialId(itemId)) {
          const cap = maxCaps[itemId as CoreMaterialId];
          expect(
            qty * 1.15,
            `TH${prevTH}->TH${targetTH} ${itemId} (${qty} * 1.15) <= max cap (${cap})`,
          ).toBeLessThanOrEqual(cap);
        } else {
          expect(
            isRpgInventoryItem(itemId as StorableItemId),
            `TH${prevTH}->TH${targetTH} Charter Good ${itemId} must be a valid RPG Bag item`,
          ).toBe(true);
          const stackCap = rpgInventoryStackSizeFor({
            kind: 'item',
            itemId: itemId as StorableItemId,
          });
          expect(
            qty,
            `TH${prevTH}->TH${targetTH} Charter Good ${itemId} (${qty}) <= 1 Bag stack (${stackCap}) & <= 20`,
          ).toBeLessThanOrEqual(Math.min(20, stackCap));
        }
        expect(
          producible.has(itemId as StorableItemId),
          `TH${prevTH}->TH${targetTH} requires ${qty} ${itemId}, which must be producible at TH${prevTH}`,
        ).toBe(true);
      }

      // From TH3 onward (when Wood Yard, Stone Yard & Granary Barn unlock), Town Hall upgrades
      // exceed Town Hall's base Wood/Stone/Wheat caps so Storage Yards are organically required.
      if (prevTH >= 3) {
        expect(cost.items.WOOD ?? 0).toBeGreaterThan(baseCaps.WOOD);
        expect(cost.items.STONE ?? 0).toBeGreaterThan(baseCaps.STONE);
        expect(cost.items.WHEAT ?? 0).toBeGreaterThan(baseCaps.WHEAT);
      }
    }

    for (const bt of ALL_BUILDING_TYPES) {
      const def = BUILDING_DEFINITIONS[bt];
      const uTH = def.unlockTownHallLevel;
      expect(BUILDING_CAPS_BY_TH_LEVEL[bt][uTH - 1]).toBeGreaterThanOrEqual(1);

      const buildCost = buildCostFor(bt);
      const buildCaps = maxMaterialCapsAtTH(uTH);
      const buildProd = computeProducibleItemsAtTH(uTH);
      for (const [k, qty] of Object.entries(buildCost.items)) {
        if (!qty || qty <= 0) continue;
        if (isCoreMaterialId(k)) {
          expect(qty, `Build ${bt} ${k} <= cap`).toBeLessThanOrEqual(buildCaps[k]);
        }
        expect(
          buildProd.has(k as StorableItemId),
          `Build ${bt} item ${k} producible at TH${uTH}`,
        ).toBe(true);
      }

      for (let curLv = 1; curLv < def.maxLevel; curLv += 1) {
        const nextLv = curLv + 1;
        const reqTh = Math.max(uTH, nextLv);
        const upCost = upgradeCostForTypeAndLevel(bt, curLv)!;
        const upCaps = maxMaterialCapsAtTH(bt === 'TOWN_HALL' ? curLv : reqTh);
        const upProd = computeProducibleItemsAtTH(bt === 'TOWN_HALL' ? curLv : reqTh);

        for (const [k, qty] of Object.entries(upCost.items)) {
          if (!qty || qty <= 0) continue;
          if (bt === 'TOWN_HALL' && !isCoreMaterialId(k)) {
            expect(isRpgInventoryItem(k as StorableItemId)).toBe(true);
            expect(qty).toBeLessThanOrEqual(
              Math.min(20, rpgInventoryStackSizeFor({ kind: 'item', itemId: k as StorableItemId })),
            );
          } else {
            expect(
              isCoreMaterialId(k),
              `Upgrade ${bt} Lv.${curLv}->${nextLv} item ${k} must be a Core Material`,
            ).toBe(true);
            expect(
              qty,
              `Upgrade ${bt} Lv.${curLv}->${nextLv} ${k} (${qty}) <= cap (${upCaps[k as CoreMaterialId]})`,
            ).toBeLessThanOrEqual(upCaps[k as CoreMaterialId]);
          }
          expect(
            upProd.has(k as StorableItemId),
            `Upgrade ${bt} Lv.${curLv}->${nextLv} item ${k} producible at TH${bt === 'TOWN_HALL' ? curLv : reqTh}`,
          ).toBe(true);
        }
      }
    }

    for (const pt of ALL_PATH_TYPES) {
      const def = PATH_DEFINITIONS[pt];
      const prod = computeProducibleItemsAtTH(def.unlockTownHallLevel);
      for (const [k, qty] of Object.entries(def.cost.items)) {
        if (!qty || qty <= 0) continue;
        expect(prod.has(k as StorableItemId), `Path ${pt} cost ${k} producible`).toBe(true);
      }
    }

    for (const itemId of ALL_STORABLE_ITEM_IDS) {
      const def = ITEM_DEFINITIONS[itemId];
      const prod = computeProducibleItemsAtTH(def.unlockTownHallLevel);
      expect(
        prod.has(itemId),
        `Item ${itemId} (unlockTownHallLevel=${def.unlockTownHallLevel}) must be producible at TH${def.unlockTownHallLevel}`,
      ).toBe(true);
    }

    expect(haulerCarryUnitsForBuilding('WOOD_STORAGE', 1)).toBeGreaterThanOrEqual(8);
    expect(haulerCarryUnitsForBuilding('STONE_STORAGE', 1)).toBeGreaterThanOrEqual(8);
    expect(haulerCarryUnitsForBuilding('GRANARY_BARN', 1)).toBeGreaterThanOrEqual(8);

    for (let lv = 1; lv <= 10; lv += 1) {
      for (const rid of ALL_WORKSHOP_RECIPE_IDS) {
        const sc = getScaledWorkshopRecipe(rid, lv);
        const localCap = maxLocalUnitCapacityForBuilding(sc.workshop, lv);
        expect(sc.outputQty, `${rid} Lv.${lv} batch units <= local crate cap`).toBeLessThanOrEqual(
          localCap,
        );
      }
    }
  });

  it('5. guarantees Daily 3-Offer × 3-Page Seed Wagon Circulation, Varied Resource Costs, Bag Fit & Early Departure on Day Sell-Out across 20 seeds', () => {
    expect(MERCHANT_MAX_OFFERS).toBe(3);
    expect(MAX_MERCHANT_BATCHES_PER_DAY).toBe(3);

    for (const thLv of [1, 4, 7, 10] as const) {
      const baseSlots = rpgInventorySlotCapForTownHall(thLv);
      const expectedSeeds = unlockedSeedsForTownHall(thLv);
      let midLateVisits = 0;

      for (let i = 0; i < 20; i += 1) {
        const seed = 2026_0001 + i * 7919;
        const visit = generateTravelingMerchantVisit(seed, i + 1, thLv, 0);
        expect(visit.offers).toHaveLength(MERCHANT_MAX_OFFERS);
        expect(visit.offers[0]!.receiveItem).toBe('SEED_WHEAT');

        let hasMidLate = false;
        const giveItemsSeen = new Set<StorableItemId>();

        for (const slot of visit.offers) {
          expect(slot.receiveIsSeed).toBe(true);
          const seedId = slot.receiveItem as SeedItemId;
          expect(expectedSeeds).toContain(seedId);
          expect(slot.receiveQty).toBeGreaterThanOrEqual(2);
          expect(slot.receiveQty).toBeLessThanOrEqual(12);

          const gDef = ITEM_DEFINITIONS[slot.giveItem];
          expect(slot.giveItem).not.toBe('ANIMAL_FEED');
          expect(slot.giveItem).not.toBe(SEED_DEFINITIONS[seedId].cropId);
          if (thLv <= 3) {
            expect(slot.giveItem).not.toBe('WHEAT');
          }
          expect(gDef.unlockTownHallLevel).toBeLessThanOrEqual(thLv);
          expect(slot.receiveQty).toBeLessThanOrEqual(
            baseSlots * rpgInventoryStackSizeFor({ kind: 'seed', seedId }),
          );

          const ratio =
            (slot.receiveQty * SEED_DEFINITIONS[seedId].seedTradePoints) /
            (slot.giveQty * gDef.tradePoints);
          expect(ratio).toBeGreaterThanOrEqual(1.0);
          expect(ratio).toBeLessThanOrEqual(1.7);

          giveItemsSeen.add(slot.giveItem);
          if (gDef.unlockTownHallLevel >= 4) {
            hasMidLate = true;
          }
        }

        // Unconstrained TH4+ has >= 3 unlocked non-self items -> all 3 slots ask for distinct resources!
        if (thLv >= 4) {
          expect(giveItemsSeen.size).toBe(3);
        } else {
          expect(giveItemsSeen.size).toBeGreaterThanOrEqual(2);
        }

        if (hasMidLate) midLateVisits += 1;
      }

      if (thLv >= 7) {
        expect(
          midLateVisits,
          `TH${thLv} Seed Wagon visits must consistently feature mid/late-tier unlocked resources`,
        ).toBe(20);
      }
    }

    let state = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 88_421,
        initialTrueTimestampMillis: 1_765_000_000_000,
        populateWilderness: false,
      }),
      7,
    );
    state = {
      ...state,
      travelingMerchant: generateTravelingMerchantVisit(88_421, 1, 7, 0),
    };
    const origGate = state.travelingMerchant!.gateSide;

    // 3 daily pages (9 seed bundles/day): completing Page 1 -> Page 2 -> Page 3, then departs immediately until Dawn!
    for (let batch = 0; batch < MAX_MERCHANT_BATCHES_PER_DAY; batch += 1) {
      expect(state.travelingMerchant).not.toBeNull();
      expect(state.travelingMerchant!.batchSerial).toBe(batch);
      expect(isMerchantDailyLimitReached(state.travelingMerchant)).toBe(false);
      const currentOffers = [...state.travelingMerchant!.offers];
      for (const offer of currentOffers) {
        state = {
          ...state,
          inventory: { [offer.giveItem]: offer.giveQty + 5 },
          seedPouch: {},
        };
        state = okState(executeMerchantTrade(state, offer.id));
      }
      if (batch + 1 < MAX_MERCHANT_BATCHES_PER_DAY) {
        expect(state.travelingMerchant).not.toBeNull();
        expect(state.travelingMerchant!.gateSide).toBe(origGate);
        expect(state.travelingMerchant!.batchSerial).toBe(batch + 1);
        expect(state.travelingMerchant!.offers).toHaveLength(3);
        expect(state.travelingMerchant!.offers.every((o) => !o.claimed && o.receiveIsSeed)).toBe(true);
      } else {
        expect(state.travelingMerchant).toBeNull();
      }
    }
  });

  it('6. strictly enforces the Zero Buffs / Zero Gold Copy invariants across all catalogs', () => {
    const forbiddenPattern = /\b(buff|buffs|boost|boosts|elixir|potion|temporary bonus|temp bonus|gold)\b/i;

    for (const bt of ALL_BUILDING_TYPES) {
      const def = BUILDING_DEFINITIONS[bt];
      expect(forbiddenPattern.test(def.displayName), `${bt} displayName`).toBe(false);
      expect(forbiddenPattern.test(def.description), `${bt} description`).toBe(false);
    }
    for (const id of ALL_STORABLE_ITEM_IDS) {
      const def = ITEM_DEFINITIONS[id];
      expect(forbiddenPattern.test(def.displayName), `${id} displayName`).toBe(false);
    }
    for (const sid of ALL_SEED_IDS) {
      const def = SEED_DEFINITIONS[sid];
      expect(forbiddenPattern.test(def.displayName), `${sid} displayName`).toBe(false);
    }
    for (const rid of ALL_WORKSHOP_RECIPE_IDS) {
      const def = WORKSHOP_RECIPES[rid];
      expect(forbiddenPattern.test(def.displayName), `${rid} displayName`).toBe(false);
    }
    for (const pt of ALL_PATH_TYPES) {
      const def = PATH_DEFINITIONS[pt];
      expect(forbiddenPattern.test(def.displayName), `${pt} displayName`).toBe(false);
    }
    for (const sp of ALL_LIVESTOCK_SPECIES) {
      const def = LIVESTOCK_SPECS[sp];
      expect(forbiddenPattern.test(def.displayName), `${sp} displayName`).toBe(false);
    }
  });

  it('7. validates v1.1.0 TH4–TH10 Charter Progression Spine, trimmed regular Wheat costs, 2x Grand Feast (220 TP), and profitable Pig breeding', () => {
    // 1. BAKE_GRAND_FEAST: 2x output, 220 TP each (divisible by 10, <= 264 Seed Wagon 4x SEED_PUMPKIN bundle, net positive TP & rations)
    const grandFeastRecipe = getScaledWorkshopRecipe('BAKE_GRAND_FEAST', 10);
    expect(WORKSHOP_RECIPES.BAKE_GRAND_FEAST.baseOutputQty).toBe(2);
    expect(ITEM_DEFINITIONS.GRAND_FEAST.tradePoints).toBe(220);
    expect(ITEM_DEFINITIONS.GRAND_FEAST.tradePoints % 10).toBe(0);
    expect(ITEM_DEFINITIONS.GRAND_FEAST.tradePoints).toBeLessThanOrEqual(
      4 * SEED_DEFINITIONS.SEED_PUMPKIN.seedTradePoints,
    );
    const feastInputTp = bagTradePoints(WORKSHOP_RECIPES.BAKE_GRAND_FEAST.inputs);
    expect(2 * ITEM_DEFINITIONS.GRAND_FEAST.tradePoints).toBeGreaterThan(feastInputTp);
    const feastInputRations = Object.entries(WORKSHOP_RECIPES.BAKE_GRAND_FEAST.inputs).reduce(
      (acc, [k, qty]) => acc + (qty ?? 0) * ITEM_DEFINITIONS[k as StorableItemId].pantryRations,
      0,
    );
    expect(2 * ITEM_DEFINITIONS.GRAND_FEAST.pantryRations).toBeGreaterThan(feastInputRations);
    expect(grandFeastRecipe.outputQty).toBeGreaterThanOrEqual(2);

    // 2. PIG balance: breedFeedCost 4, meatYieldQty 6 -> 6 * 40 = 240 TP > 8 * 18 = 144 TP total feed
    expect(LIVESTOCK_SPECS.PIG.breedFeedCost).toBe(4);
    expect(LIVESTOCK_SPECS.PIG.meatYieldQty).toBe(6);
    const pigTotalFeed = LIVESTOCK_SPECS.PIG.breedFeedCost + LIVESTOCK_SPECS.PIG.feedPerCycle * 4;
    expect(
      LIVESTOCK_SPECS.PIG.meatYieldQty * ITEM_DEFINITIONS.PORK.tradePoints,
    ).toBeGreaterThan(pigTotalFeed * ITEM_DEFINITIONS.ANIMAL_FEED.tradePoints);

    // 3. Exact TH2..TH10 Charter costs & trimmed Cottage Wheat upgrade bands
    expect(TOWN_HALL_UPGRADE_COSTS[4]?.items).toEqual({
      WOOD: 1_800,
      STONE: 1_550,
      WHEAT: 310,
      MILLED_LUMBER: 340,
      WOOL: 90,
    });
    expect(TOWN_HALL_UPGRADE_COSTS[5]?.items).toMatchObject({
      WHEAT: 360,
      EGG: 16,
      CARROT_CAKE: 6,
    });
    expect(TOWN_HALL_UPGRADE_COSTS[6]?.items).toMatchObject({
      WHEAT: 430,
      CHEESE: 10,
      SMOKED_FISH: 12,
    });
    expect(TOWN_HALL_UPGRADE_COSTS[7]?.items).toMatchObject({
      WHEAT: 500,
      BEEF_STEW: 10,
      PUMPKIN_PIE: 8,
    });
    expect(TOWN_HALL_UPGRADE_COSTS[8]?.items).toMatchObject({
      WHEAT: 600,
      SMOKED_HAM: 10,
      HEARTY_POT_PIE: 10,
    });
    expect(TOWN_HALL_UPGRADE_COSTS[9]?.items).toMatchObject({
      WHEAT: 700,
      GRAND_FEAST: 8,
      CHEESE: 16,
    });
    expect(TOWN_HALL_UPGRADE_COSTS[10]?.items).toMatchObject({
      WHEAT: 820,
      GRAND_FEAST: 14,
      SMOKED_HAM: 16,
    });

    const expectedRegularWheat = [20, 35, 55, 80, 110, 145, 185, 230, 280];
    for (let curLv = 1; curLv <= 9; curLv += 1) {
      expect(upgradeCostForTypeAndLevel('COTTAGE', curLv)?.items.WHEAT).toBe(
        expectedRegularWheat[curLv - 1],
      );
    }

    // Verify upgrading TH4 -> TH5 requires & deducts EGG + CARROT_CAKE from Bag cleanly
    let th4Town = setTownHallLevelDev(
      generateInitialTownState({ populateWilderness: false }),
      4,
    );
    const thTile = th4Town.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;
    th4Town = {
      ...th4Town,
      inventory: {
        WOOD: 3_000,
        STONE: 3_000,
        WHEAT: 400,
        MILLED_LUMBER: 700,
        CUT_STONE: 500,
        WOOL: 160,
        WOVEN_CLOTH: 80,
      },
    };
    expect(upgradeBuilding(th4Town, thTile.row, thTile.col).ok).toBe(false);
    const stockedCharter: TownState = {
      ...th4Town,
      inventory: { ...th4Town.inventory, EGG: 16, CARROT_CAKE: 6 },
    };
    const startedTh5 = okState(upgradeBuilding(stockedCharter, thTile.row, thTile.col));
    expect(getItemCount(startedTh5.inventory, 'EGG')).toBe(0);
    expect(getItemCount(startedTh5.inventory, 'CARROT_CAKE')).toBe(0);
  });
});
