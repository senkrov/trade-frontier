import { describe, expect, it } from 'vitest';
import {
  ALL_LIVESTOCK_SPECIES,
  ALL_SEED_IDS,
  ALL_STORABLE_ITEM_IDS,
  ALL_WORKSHOP_RECIPE_IDS,
  BUILDING_CAPS_BY_TH_LEVEL,
  ITEM_DEFINITIONS,
  LIVESTOCK_SPECS,
  MAX_TOWN_HALL_LEVEL,
  SEED_DEFINITIONS,
  TOWN_HALL_STARTER_RESIDENTS,
  WORKSHOP_MAX_QUEUE_SLOTS,
  WORKSHOP_RECIPES,
  computeAuthorizedWantQty,
  exchangeStepForPair,
  getScaledWorkshopRecipe,
  haulerCarryUnitsForBuilding,
  isItemUnlockedForTownHall,
  residentCapacityForCottageLevel,
  rimOutputPerHourForLevel,
  sawmillRefineryBatchForLevel,
  stonemasonRefineryBatchForLevel,
  upgradeCostForTypeAndLevel,
  validateAcceptTradeOffer,
  validateCreateTradeOffer,
  workshopQueueCapacityForLevel,
  workshopQueueSlotUnlockLevel,
  type ItemBag,
  type StorableItemId,
} from '../../src/core';

function bagTradePoints(bag: ItemBag): number {
  let total = 0;
  for (const [k, qty] of Object.entries(bag)) {
    if (!qty || qty <= 0) continue;
    total += ITEM_DEFINITIONS[k as StorableItemId].tradePoints * qty;
  }
  return total;
}

describe('v1.0 Gold-Free Homestead Economy — Mathematical Balance & Exploit Invariants', () => {
  it('verifies every workshop recipe has healthy 1.40x..2.00x value-add in pure Barter Trade Points and 2 Wheat -> 3 Animal Feed', () => {
    expect(WORKSHOP_RECIPES.MILL_FEED_CARROT.inputs).toEqual({ WHEAT: 2 });
    expect(WORKSHOP_RECIPES.MILL_FEED_CARROT.outputItem).toBe('ANIMAL_FEED');
    expect(WORKSHOP_RECIPES.MILL_FEED_CARROT.baseOutputQty).toBe(3);

    for (const id of ALL_WORKSHOP_RECIPE_IDS) {
      const recipe = WORKSHOP_RECIPES[id];
      const outDef = ITEM_DEFINITIONS[recipe.outputItem];
      const inTp = bagTradePoints(recipe.inputs);
      const outTp = outDef.tradePoints * recipe.baseOutputQty;
      expect(outTp / inTp, `${id} Trade Points multiplier`).toBeGreaterThanOrEqual(1.4);
      expect(outTp / inTp, `${id} Trade Points multiplier`).toBeLessThanOrEqual(2.0);
    }
  });

  it('verifies all 6 seeds yield strictly positive Trade Point ROI, generous 45-62% return, and zero Gold fields', () => {
    for (const sid of ALL_SEED_IDS) {
      const seed = SEED_DEFINITIONS[sid];
      expect('buyGold' in seed).toBe(false);
      expect(seed.seedTradePoints).toBeGreaterThan(0);
      expect(seed.seedReturnChance).toBeGreaterThanOrEqual(0.45);
      expect(seed.seedReturnChance).toBeLessThanOrEqual(0.62);

      const crop = ITEM_DEFINITIONS[seed.cropId];
      const grossTp = crop.tradePoints * seed.baseYieldPerBed;
      expect(grossTp, `${sid} crop trade points must beat seedTradePoints`).toBeGreaterThan(
        seed.seedTradePoints,
      );
      expect('weight' in crop).toBe(false);
    }
    for (const iid of ALL_STORABLE_ITEM_IDS) {
      const item = ITEM_DEFINITIONS[iid];
      expect('sellGold' in item).toBe(false);
      expect('weight' in item).toBe(false);
      expect(item.tradePoints).toBeGreaterThan(0);
    }
  });

  it('verifies all 4 livestock species use zero-Gold material acquisition, zero acquire->rehome exploit, and positive bred lifecycle Trade Points', () => {
    const feedTp = ITEM_DEFINITIONS.ANIMAL_FEED.tradePoints;
    for (const sp of ALL_LIVESTOCK_SPECIES) {
      const spec = LIVESTOCK_SPECS[sp];
      expect('buyGold' in spec).toBe(false);
      expect('sellAdultGold' in spec).toBe(false);

      const acquireTp = bagTradePoints(spec.acquireCost);
      const rehomeTp = bagTradePoints(spec.rehomeReturn);
      expect(acquireTp, `${sp} acquireCost must be positive`).toBeGreaterThan(0);
      expect(rehomeTp, `${sp} rehomeReturn must be positive`).toBeGreaterThan(0);
      expect(rehomeTp, `${sp} zero acquire->rehome exploit`).toBeLessThan(acquireTp);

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
        const totalFeedTp =
          (spec.breedFeedCost + spec.lifespanCycles * spec.feedPerCycle) * feedTp;
        expect(ongoingGrossTp + meatGrossTp, `${sp} bred lifecycle gross TP`).toBeGreaterThan(
          totalFeedTp,
        );
      }
    }
  });

  it('verifies Sawmill and Stonemason Lv.4..10 scaling eliminates the old raw/refined cliff', () => {
    for (let th = 4; th <= 10; th += 1) {
      const idx = th - 1;
      const woodHr = BUILDING_CAPS_BY_TH_LEVEL.LOGGING_CAMP[idx]! * rimOutputPerHourForLevel(th);
      const sawWoodNeedHr =
        BUILDING_CAPS_BY_TH_LEVEL.SAWMILL[idx]! * sawmillRefineryBatchForLevel(th) * 60 * 3;
      const woodRatio = sawWoodNeedHr / woodHr;
      expect(woodRatio, `TH${th} Sawmill wood consumption ratio`).toBeGreaterThanOrEqual(0.45);
      expect(woodRatio, `TH${th} Sawmill wood consumption ratio`).toBeLessThanOrEqual(0.98);

      const stoneHr =
        BUILDING_CAPS_BY_TH_LEVEL.STONE_QUARRY[idx]! * rimOutputPerHourForLevel(th);
      const masStoneNeedHr =
        BUILDING_CAPS_BY_TH_LEVEL.STONEMASON[idx]! *
        stonemasonRefineryBatchForLevel(th) *
        60 *
        3;
      const stoneRatio = masStoneNeedHr / stoneHr;
      expect(stoneRatio, `TH${th} Stonemason stone consumption ratio`).toBeGreaterThanOrEqual(0.45);
      expect(stoneRatio, `TH${th} Stonemason stone consumption ratio`).toBeLessThanOrEqual(0.95);
    }
  });

  it('verifies TH1 5-villager parity (Mayor + Frontier Guide + 3 cottages = 5 pop for 5 jobs) and idle Builder headroom across TH2..TH10', () => {
    expect(BUILDING_CAPS_BY_TH_LEVEL.COTTAGE[0]).toBe(3);
    expect(TOWN_HALL_STARTER_RESIDENTS).toBe(2);
    for (let th = 1; th <= 10; th += 1) {
      const idx = th - 1;
      const maxPop =
        TOWN_HALL_STARTER_RESIDENTS +
        BUILDING_CAPS_BY_TH_LEVEL.COTTAGE[idx]! * residentCapacityForCottageLevel(th);
      let maxJobs = 0;
      for (const [btype, arr] of Object.entries(BUILDING_CAPS_BY_TH_LEVEL)) {
        if (btype === 'TOWN_HALL' || btype === 'TOWN_WELL' || btype === 'COTTAGE') continue;
        maxJobs += arr[idx]!;
      }
      if (th === 1) {
        expect(maxPop).toBe(5);
        expect(maxJobs).toBe(5);
      } else {
        expect(maxPop, `TH${th} pop >= jobs + 2 idle`).toBeGreaterThanOrEqual(maxJobs + 2);
      }
    }
  });

  it('verifies Town Hall Lv.2..Lv.10 upgrade curve strictly requires only materials unlocked at <= current TH level', () => {
    let prevCostTp = 0;
    for (let curTh = 1; curTh < MAX_TOWN_HALL_LEVEL; curTh += 1) {
      const cost = upgradeCostForTypeAndLevel('TOWN_HALL', curTh);
      expect(cost).not.toBeNull();
      const costTp = bagTradePoints(cost!.items);
      expect(costTp).toBeGreaterThan(prevCostTp);
      prevCostTp = costTp;

      for (const itemId of Object.keys(cost!.items) as StorableItemId[]) {
        expect(
          isItemUnlockedForTownHall(itemId, curTh),
          `TH${curTh}->TH${curTh + 1} cost item ${itemId}`,
        ).toBe(true);
      }
    }
  });

  it('verifies pure item-for-item Barter Exchange enforces 0% variance and TH2+ tier-gating', () => {
    const locked = validateCreateTradeOffer({
      sellerTownHallLevel: 1,
      currentOpenOffers: 0,
      offerGood: 'WOOD',
      wantGood: 'STONE',
      offerQty: 10,
    });
    expect(locked.ok).toBe(false);

    const step = exchangeStepForPair('BREAD', 'WOOD'); // 20 tp vs 3 tp -> offer 3 Bread = 20 Wood
    expect(step).toEqual({ offerStep: 3, wantStep: 20 });
    expect(computeAuthorizedWantQty('BREAD', 'WOOD', 6)).toBe(40);

    const valid = validateCreateTradeOffer({
      sellerTownHallLevel: 2,
      currentOpenOffers: 0,
      offerGood: 'BREAD',
      wantGood: 'WOOD',
      offerQty: 6,
      wantQty: 40,
    });
    expect(valid.ok).toBe(true);

    const tierBlocked = validateAcceptTradeOffer({
      buyerTownHallLevel: 3,
      offerGood: 'CUT_STONE', // unlocks TH4
      wantGood: 'WOOD',
      offerQty: 3,
      wantQty: 15,
    });
    expect(tierBlocked.ok).toBe(false);

    expect(getScaledWorkshopRecipe('SAW_MILLED_LUMBER', 5).outputQty).toBe(15);
    expect(getScaledWorkshopRecipe('SAW_MILLED_LUMBER', 5).craftSeconds).toBe(180);
    expect(haulerCarryUnitsForBuilding('WOOD_STORAGE', 10)).toBe(130);

    // Fixed workshop queue slot grid matches max Lv.10 simultaneous slots and exact unlock levels
    expect(WORKSHOP_MAX_QUEUE_SLOTS).toBe(workshopQueueCapacityForLevel(10));
    expect(WORKSHOP_MAX_QUEUE_SLOTS).toBe(10);
    expect(
      Array.from({ length: WORKSHOP_MAX_QUEUE_SLOTS }, (_, idx) => workshopQueueSlotUnlockLevel(idx)),
    ).toEqual([1, 1, 1, 1, 2, 3, 5, 7, 9, 10]);
  });
});
