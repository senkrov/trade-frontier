import { describe, expect, it } from 'vitest';
import {
  ALL_TRADABLE_ITEMS,
  DAY_DURATION_SECONDS,
  EXCHANGE_UNLOCK_TH_LEVEL,
  FULL_DAY_NIGHT_CYCLE_SECONDS,
  ITEM_DEFINITIONS,
  MAX_OPEN_EXCHANGE_OFFERS,
  applyDevFinishTimers,
  applyElapsedTrueTime,
  assignWorkers,
  computeAuthorizedWantQty,
  confirmBuildPlacement,
  evaluateWorldClock,
  exchangeStepForPair,
  generateInitialTownState,
  getItemCount,
  maxOpenOffersForTownHall,
  tradePointsForItem,
  validateAcceptTradeOffer,
  validateCreateTradeOffer,
  type EngineActionResult,
  type TownState,
} from '../../src/core';

function okState(res: EngineActionResult): TownState {
  if (!res.ok) throw new Error(`${res.code}: ${res.message}`);
  return res.newState;
}

describe('v2.0 Authoritative 32-Good Barter Math, Unbounded Event-Stepped Clock & World Clock', () => {
  it('conserves exact integer Trade Points across all 31×30 distinct storable item pairs', () => {
    expect(ALL_TRADABLE_ITEMS.length).toBe(31);
    expect(tradePointsForItem('WOOD')).toBe(ITEM_DEFINITIONS.WOOD.tradePoints);
    expect(tradePointsForItem('STONE')).toBe(ITEM_DEFINITIONS.STONE.tradePoints);
    expect(tradePointsForItem('WHEAT')).toBe(ITEM_DEFINITIONS.WHEAT.tradePoints);

    for (const a of ALL_TRADABLE_ITEMS) {
      for (const b of ALL_TRADABLE_ITEMS) {
        if (a === b) continue;
        const { offerStep, wantStep } = exchangeStepForPair(a, b);
        expect(offerStep).toBeGreaterThan(0);
        expect(wantStep).toBeGreaterThan(0);
        expect(offerStep * tradePointsForItem(a)).toBe(wantStep * tradePointsForItem(b));
        expect(computeAuthorizedWantQty(a, b, offerStep * 3)).toBe(wantStep * 3);
      }
    }
  });

  it('enforces TH2+ Exchange unlock, Town Hall item unlock gating, 0%-variance ratios, and flat 5 open offers', () => {
    expect(EXCHANGE_UNLOCK_TH_LEVEL).toBe(2);
    expect(MAX_OPEN_EXCHANGE_OFFERS).toBe(5);
    expect(maxOpenOffersForTownHall(1)).toBe(0);
    expect(maxOpenOffersForTownHall(2)).toBe(5);
    expect(maxOpenOffersForTownHall(10)).toBe(5);

    // Locked at TH1 (unlocks at TH2)
    const locked = validateCreateTradeOffer({
      sellerTownHallLevel: 1,
      currentOpenOffers: 0,
      offerGood: 'WOOD',
      wantGood: 'STONE',
      offerQty: 10,
    });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.code).toBe('EXCHANGE_LOCKED');

    // Tier-gating: TH2 cannot offer or request Pumpkin Pie (TH6 Bakery item)
    const tierLocked = validateCreateTradeOffer({
      sellerTownHallLevel: 2,
      currentOpenOffers: 0,
      offerGood: 'WOOD',
      wantGood: 'PUMPKIN_PIE',
      offerQty: 40,
    });
    expect(tierLocked.ok).toBe(false);
    if (!tierLocked.ok) expect(tierLocked.code).toBe('GOOD_TIER_LOCKED');

    // Buyer tier-gating (WOVEN_CLOTH unlocks at TH4)
    const { offerStep, wantStep } = exchangeStepForPair('WOOD', 'WOVEN_CLOTH');
    const buyerLocked = validateAcceptTradeOffer({
      buyerTownHallLevel: 3,
      offerGood: 'WOOD',
      wantGood: 'WOVEN_CLOTH',
      offerQty: offerStep,
      wantQty: wantStep,
    });
    expect(buyerLocked.ok).toBe(false);
    if (!buyerLocked.ok) expect(buyerLocked.code).toBe('GOOD_TIER_LOCKED');

    // Non-authorized ratio rejected
    const badRatio = validateCreateTradeOffer({
      sellerTownHallLevel: 4,
      currentOpenOffers: 0,
      offerGood: 'WOOD',
      wantGood: 'STONE',
      offerQty: 20,
      wantQty: 19,
    });
    expect(badRatio.ok).toBe(false);
    if (!badRatio.ok) expect(badRatio.code).toBe('NON_AUTHORIZED_RATIO');

    // Open offer limit enforced at 5
    const sixth = validateCreateTradeOffer({
      sellerTownHallLevel: 5,
      currentOpenOffers: 5,
      offerGood: 'WOOD',
      wantGood: 'STONE',
      offerQty: 10,
    });
    expect(sixth.ok).toBe(false);
    if (!sixth.ok) expect(sixth.code).toBe('OPEN_OFFER_LIMIT_REACHED');

    // Valid barter at TH4+ succeeds with exact wantQty
    const valid = validateCreateTradeOffer({
      sellerTownHallLevel: 4,
      currentOpenOffers: 1,
      offerGood: 'WOOD',
      wantGood: 'WOVEN_CLOTH',
      offerQty: offerStep * 2,
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.wantQty).toBe(wantStep * 2);
    }
  });

  it('simulates unbounded multi-day catch-up (72h) deterministically and rejects backward clock skew', () => {
    const t0 = 10_000_000;
    let base: TownState = generateInitialTownState({
      worldSeed: 9001,
      populateWilderness: false,
      initialTrueTimestampMillis: t0,
    });
    base = {
      ...base,
      pantryRations: 200,
      inventory: { WOOD: 500, STONE: 500, WHEAT: 100, MILLED_LUMBER: 100 },
    };

    base = okState(confirmBuildPlacement(base, 'COTTAGE', 20, 20));
    base = okState(applyDevFinishTimers(base, 'BUILDS'));
    base = okState(confirmBuildPlacement(base, 'COTTAGE', 20, 28));
    base = okState(applyDevFinishTimers(base, 'BUILDS'));
    base = {
      ...base,
      tiles: base.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: 3 } }
          : t,
      ),
    };
    const forestPlot = base.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
    base = okState(
      confirmBuildPlacement(base, 'LOGGING_CAMP', forestPlot.row * 10, forestPlot.col * 10),
    );
    base = okState(applyDevFinishTimers(base, 'BUILDS'));
    base = okState(confirmBuildPlacement(base, 'WOOD_STORAGE', 40, 20));
    base = okState(applyDevFinishTimers(base, 'BUILDS'));

    for (const tile of base.tiles) {
      const b = tile.building;
      if (b && (b.type === 'LOGGING_CAMP' || b.type === 'WOOD_STORAGE')) {
        base = okState(assignWorkers(base, tile.row, tile.col, 1));
      }
    }
    base = { ...base, inventory: { WOOD: 0, STONE: 0 }, pantryRations: 200 };

    const skewed = applyElapsedTrueTime(base, t0 - 60_000, {
      clockSource: 'Server Clock',
      isNtpSynced: true,
      simulateVirtualHaulers: true,
    });
    expect(skewed.ok).toBe(false);
    if (!skewed.ok) expect(skewed.code).toBe('OUT_OF_BOUNDS');

    const jump72h = applyElapsedTrueTime(base, t0 + 72 * 3_600_000, {
      clockSource: 'Server Clock',
      isNtpSynced: true,
      simulateVirtualHaulers: true,
    });
    expect(jump72h.ok).toBe(true);
    if (!jump72h.ok) return;
    expect(jump72h.offlineReport?.simulatedMillis).toBe(72 * 3_600_000);
    expect(jump72h.newState.pantryRations).toBeLessThan(100);
    expect(getItemCount(jump72h.newState.inventory, 'WOOD')).toBeGreaterThan(0);

    let stepped = base;
    for (let h = 1; h <= 72; h += 1) {
      stepped = okState(
        applyElapsedTrueTime(stepped, t0 + h * 3_600_000, {
          clockSource: 'Server Clock',
          isNtpSynced: true,
          simulateVirtualHaulers: true,
        }),
      );
    }
    expect(stepped.inventory).toEqual(jump72h.newState.inventory);
    expect(stepped.pantryRations).toBe(jump72h.newState.pantryRations);
    expect(stepped.dayNumber).toBe(jump72h.newState.dayNumber);
    expect(stepped.regrowthRollCount).toBe(jump72h.newState.regrowthRollCount);
  }, 15_000);

  it('evaluates the 45-minute atmospheric Day/Night clock phases accurately', () => {
    expect(FULL_DAY_NIGHT_CYCLE_SECONDS).toBe(2_700);
    expect(DAY_DURATION_SECONDS).toBe(1_800);
    expect(evaluateWorldClock(60).phase).toBe('DAWN');
    expect(evaluateWorldClock(600).phase).toBe('DAY');
    expect(evaluateWorldClock(1_740).phase).toBe('DUSK');
    expect(evaluateWorldClock(2_100).phase).toBe('NIGHT');
    expect(evaluateWorldClock(2_100).artificialLightFactor).toBe(1);
  });
});
