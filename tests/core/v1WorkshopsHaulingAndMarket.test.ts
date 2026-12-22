import { describe, expect, it } from 'vitest';
import {
  CURRENT_SAVE_VERSION,
  ITEM_DEFINITIONS,
  applyDevFinishTimers,
  applyDevGrant,
  applyElapsedTrueTime,
  assignWorkers,
  cancelWorkshopRecipe,
  collectBuildingItem,
  confirmBuildPlacement,
  deserializeTownState,
  executeMerchantTrade,
  fishPond,
  generateInitialTownState,
  getItemCount,
  getSeedCount,
  queueWorkshopRecipe,
  serializeTownState,
  setTownHallLevelDev,
  stockPantryWithItem,
  upgradeBuilding,
  type SeedItemId,
  type TownState,
} from '../../src/core';

describe('v1.0 Workshops, Dual-Route Collect, Weight Haulers, Pond Fishing (TH3) & Traveling Cart', () => {
  it('runs unified recipe queues, deterministic cancel refunds, dual collect (Barn vs Direct Pantry), and TH3-gated Pond Fishing', () => {
    let state = generateInitialTownState({
      worldSeed: 9001,
      initialTrueTimestampMillis: 2_000_000,
      populateWilderness: true,
    });
    state = (applyDevGrant(state, { items: { WHEAT: 20, WOOD: 300, STONE: 300 } }) as { ok: true; newState: TownState }).newState;

    expect(state.ponds.length).toBeGreaterThanOrEqual(1);
    const pondId = state.ponds[0]!.id;

    // Pond Fishing is gated behind TH3
    const lockedFish = fishPond(state, pondId);
    expect(lockedFish.ok).toBe(false);
    if (!lockedFish.ok) expect(lockedFish.code).toBe('TOWN_HALL_LEVEL_REQUIRED');

    // Elevate to TH3 -> Pond Fishing succeeds immediately
    state = setTownHallLevelDev(state, 3);
    const fished = fishPond(state, pondId);
    expect(fished.ok, fished.ok ? '' : fished.message).toBe(true);
    state = fished.ok ? fished.newState : state;
    expect(getItemCount(state.inventory, 'FISH')).toBe(1);

    // Cooldown prevents instant spam cast, clears after 6s
    const spamCast = fishPond(state, pondId);
    expect(spamCast.ok).toBe(false);
    state = (applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 7_000, { simulateVirtualHaulers: false }) as { ok: true; newState: TownState }).newState;
    const cast2 = fishPond(state, pondId);
    expect(cast2.ok).toBe(true);
    state = cast2.ok ? cast2.newState : state;
    expect(getItemCount(state.inventory, 'FISH')).toBe(2);

    // Place a Cottage + Bakery in clear slots via empty-wilderness helper for deterministic coordinates
    let clean = generateInitialTownState({
      worldSeed: 777,
      initialTrueTimestampMillis: 5_000_000,
      populateWilderness: false,
    });
    clean = (applyDevGrant(clean, { items: { WOOD: 500, STONE: 500, FLOUR: 12 } }) as { ok: true; newState: TownState }).newState;
    clean = (confirmBuildPlacement(clean, 'COTTAGE', 20, 20, false) as { ok: true; newState: TownState }).newState;
    clean = (applyDevFinishTimers(clean, 'BUILDS') as { ok: true; newState: TownState }).newState;
    clean = (confirmBuildPlacement(clean, 'BAKERY', 20, 28, false) as { ok: true; newState: TownState }).newState;
    clean = (applyDevFinishTimers(clean, 'BUILDS') as { ok: true; newState: TownState }).newState;
    const bakeryTile = clean.tiles.find((t) => t.building?.type === 'BAKERY')!;
    clean = (assignWorkers(clean, bakeryTile.row, bakeryTile.col, 1) as { ok: true; newState: TownState }).newState;

    const flourStart = getItemCount(clean.inventory, 'FLOUR');
    clean = (queueWorkshopRecipe(clean, bakeryTile.row, bakeryTile.col, 'BAKE_BREAD') as { ok: true; newState: TownState }).newState;
    clean = (queueWorkshopRecipe(clean, bakeryTile.row, bakeryTile.col, 'BAKE_BREAD') as { ok: true; newState: TownState }).newState;
    clean = (queueWorkshopRecipe(clean, bakeryTile.row, bakeryTile.col, 'BAKE_BREAD') as { ok: true; newState: TownState }).newState;
    expect(getItemCount(clean.inventory, 'FLOUR')).toBe(flourStart - 6);
    clean = (cancelWorkshopRecipe(clean, bakeryTile.row, bakeryTile.col, 2) as { ok: true; newState: TownState }).newState;
    expect(getItemCount(clean.inventory, 'FLOUR')).toBe(flourStart - 4);

    clean = (applyElapsedTrueTime(clean, clean.lastTrueTimestampMillis + 365_000, { simulateVirtualHaulers: false }) as { ok: true; newState: TownState }).newState;
    const bakWith2 = clean.tiles.find((t) => t.building?.type === 'BAKERY')!.building!;
    expect(getItemCount(bakWith2.storedItems, 'BREAD')).toBe(2);

    // Direct Feed adds stored Bread straight into 0-100 Town Food with quantity support
    const midFoodState: TownState = { ...clean, pantryRations: 50 };
    const fedDirect = collectBuildingItem(midFoodState, bakeryTile.row, bakeryTile.col, 'BREAD', {
      feedPantry: true,
      quantity: 2,
    });
    expect(fedDirect.ok, fedDirect.ok ? '' : fedDirect.message).toBe(true);
    if (fedDirect.ok) {
      expect(fedDirect.newState.pantryRations).toBe(
        50 + 2 * ITEM_DEFINITIONS.BREAD.pantryRations,
      );
      const remBread = getItemCount(
        fedDirect.newState.tiles.find((t) => t.building?.type === 'BAKERY')!.building!.storedItems,
        'BREAD',
      );
      expect(remBread).toBe(0);
    }

    // Bag Collect keeps cooked meals in RPG Inventory Bag, where stockPantryWithItem feeds 0-100 Town Food
    const breadInBagBefore = getItemCount(clean.inventory, 'BREAD');
    const storedToBag = collectBuildingItem(clean, bakeryTile.row, bakeryTile.col, 'BREAD');
    expect(storedToBag.ok).toBe(true);
    if (storedToBag.ok) {
      expect(getItemCount(storedToBag.newState.inventory, 'BREAD')).toBe(breadInBagBefore + 2);
      const lowFood: TownState = { ...storedToBag.newState, pantryRations: 60 };
      const manualStock = stockPantryWithItem(lowFood, 'BREAD', 1);
      expect(manualStock.ok).toBe(true);
      if (manualStock.ok) {
        expect(manualStock.newState.pantryRations).toBe(60 + ITEM_DEFINITIONS.BREAD.pantryRations);
      }
    }

    const withNonEdible: TownState = {
      ...clean,
      pantryRations: 50,
      tiles: clean.tiles.map((t) =>
        t.row === bakeryTile.row && t.col === bakeryTile.col && t.building
          ? { ...t, building: { ...t.building, storedItems: { WOOD: 3 } } }
          : t,
      ),
    };
    const badEdible = collectBuildingItem(withNonEdible, bakeryTile.row, bakeryTile.col, 'WOOD', {
      feedPantry: true,
    });
    expect(badEdible.ok).toBe(false);
    if (!badEdible.ok) expect(badEdible.code).toBe('ITEM_NOT_EDIBLE');
  });

  it('runs Daily Traveling Cart Seed+Barter trades, Weight-Based Hauling, and saveVersion 5 persistence', () => {
    let state = generateInitialTownState({
      worldSeed: 12345,
      initialTrueTimestampMillis: 10_000_000,
      populateWilderness: false,
    });

    expect(state.travelingMerchant).not.toBeNull();
    const seedOffer = state.travelingMerchant!.offers[0]!;
    expect(seedOffer.receiveIsSeed).toBe(true);
    const seedId = seedOffer.receiveItem as SeedItemId;
    const seedsBefore = getSeedCount(state.seedPouch, seedId);
    state = (applyDevGrant(state, { items: { [seedOffer.giveItem]: seedOffer.giveQty } }) as { ok: true; newState: TownState }).newState;
    const tradedSeed = executeMerchantTrade(state, seedOffer.id);
    expect(tradedSeed.ok, tradedSeed.ok ? '' : tradedSeed.message).toBe(true);
    state = tradedSeed.ok ? tradedSeed.newState : state;
    expect(getSeedCount(state.seedPouch, seedId)).toBe(seedsBefore + seedOffer.receiveQty);

    let haulTown = generateInitialTownState({
      worldSeed: 555,
      initialTrueTimestampMillis: 50_000_000,
      populateWilderness: false,
    });
    haulTown = (
      applyDevGrant(haulTown, {
        items: { WOOD: 2_500, STONE: 2_000, WHEAT: 400, MILLED_LUMBER: 200 },
      }) as { ok: true; newState: TownState }
    ).newState;
    for (const [r, c] of [[20, 20], [20, 28], [20, 36]] as const) {
      haulTown = (confirmBuildPlacement(haulTown, 'COTTAGE', r, c, false) as { ok: true; newState: TownState }).newState;
      haulTown = (applyDevFinishTimers(haulTown, 'BUILDS') as { ok: true; newState: TownState }).newState;
    }
    const thTile = haulTown.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;
    // Upgrade TH1 -> TH2 -> TH3 so Wood Yard unlocks
    haulTown = (upgradeBuilding(haulTown, thTile.row, thTile.col) as { ok: true; newState: TownState }).newState;
    haulTown = (applyDevFinishTimers(haulTown, 'BUILDS') as { ok: true; newState: TownState }).newState;
    haulTown = (upgradeBuilding(haulTown, thTile.row, thTile.col) as { ok: true; newState: TownState }).newState;
    haulTown = (applyDevFinishTimers(haulTown, 'BUILDS') as { ok: true; newState: TownState }).newState;

    haulTown = { ...haulTown, wildTrees: [], groundObstacles: [], ponds: [] };
    const forestTile = haulTown.tiles.find((t) => t.terrain === 'FOREST')!;
    const pCamp = confirmBuildPlacement(haulTown, 'LOGGING_CAMP', forestTile.row * 10, forestTile.col * 10, false);
    expect(pCamp.ok, pCamp.ok ? '' : pCamp.message).toBe(true);
    haulTown = pCamp.ok ? pCamp.newState : haulTown;
    const pYard = confirmBuildPlacement(haulTown, 'WOOD_STORAGE', 32, 42, false);
    expect(pYard.ok, pYard.ok ? '' : pYard.message).toBe(true);
    haulTown = pYard.ok ? pYard.newState : haulTown;
    haulTown = (applyDevFinishTimers(haulTown, 'BUILDS') as { ok: true; newState: TownState }).newState;

    const camp = haulTown.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!;
    const yard = haulTown.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')!;
    haulTown = (assignWorkers(haulTown, camp.row, camp.col, 1) as { ok: true; newState: TownState }).newState;
    haulTown = (assignWorkers(haulTown, yard.row, yard.col, 1) as { ok: true; newState: TownState }).newState;

    const woodStart = getItemCount(haulTown.inventory, 'WOOD');
    const hauled = applyElapsedTrueTime(haulTown, haulTown.lastTrueTimestampMillis + 600_000, {
      simulateVirtualHaulers: true,
    });
    expect(hauled.ok).toBe(true);
    if (hauled.ok) {
      expect(getItemCount(hauled.newState.inventory, 'WOOD')).toBeGreaterThan(woodStart);
      expect((hauled.haulerDropoffs?.length ?? 0)).toBeGreaterThan(0);
    }

    const raw = serializeTownState(state, 12_345_678);
    expect(JSON.parse(raw).saveVersion).toBe(CURRENT_SAVE_VERSION);
    const restored = deserializeTownState(raw);
    expect(restored).not.toBeNull();
    expect('mayorLevel' in restored!).toBe(false);
    expect(restored!.seedPouch).toEqual(state.seedPouch);
    expect(restored!.travelingMerchant).toEqual(state.travelingMerchant);
  });
});
