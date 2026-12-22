import { describe, expect, it } from 'vitest';
import {
  ALL_BUILDING_TYPES,
  ALL_CORE_MATERIAL_IDS,
  ALL_EDIBLE_ITEM_IDS,
  ALL_STORABLE_ITEM_IDS,
  BUILDING_DEFINITIONS,
  ITEM_DEFINITIONS,
  MAX_RPG_INVENTORY_SLOTS,
  MAX_TH_RPG_INVENTORY_SLOTS,
  RPG_INVENTORY_BULK_STACK_SIZE,
  RPG_INVENTORY_MAX_SLOTS,
  RPG_INVENTORY_SLOT_CHECKPOINTS,
  RPG_INVENTORY_STACK_SIZE,
  applyDevFinishTimers,
  applyElapsedTrueTime,
  assignWorkers,
  buildRpgInventorySlots,
  calculateRpgInventorySlotCap,
  canPlaceBuilding,
  collectBuildingItem,
  collectNatureFind,
  confirmBuildPlacement,
  countUsedRpgInventorySlots,
  demolishBuilding,
  describeBuildingUpgrade,
  deserializeTownState,
  discardSeedItem,
  executeMerchantTrade,
  expandTownMapForLevel,
  generateInitialTownState,
  getItemCount,
  getSeedCount,
  isCoreMaterialId,
  isRpgInventoryFoodItem,
  isRpgInventoryItem,
  maxAddableToRpgInventory,
  nextRpgInventorySlotUnlockForTownHall,
  plantFarmBed,
  rpgInventorySlotCapForTownHall,
  serializeTownState,
  setTownHallLevelDev,
  shortUpgradeBenefitLabel,
  unlockTownHallLevelForRpgSlotIndex,
  upgradeBuilding,
  type EngineActionResult,
  type ItemBag,
  type PlacedBuilding,
  type SeedItemId,
  type SeedPouch,
  type TownState,
  type TravelingMerchantOffer,
} from '../../src/core';

function okState(res: EngineActionResult): TownState {
  if (!res.ok) throw new Error(`Expected ok, got ${res.code}: ${res.message}`);
  return res.newState;
}

describe('Expandable RPG Slot Grid Inventory (TH1–TH10 Checkpoints + Barn Slots), DISCARD_SEED, Barn Hauler Guard & Short Upgrade Benefit Labels', () => {
  it('computes Town Hall RPG Inventory slot caps (12..30), next checkpoints, and locked slot unlockTownHallLevel', () => {
    expect(RPG_INVENTORY_STACK_SIZE).toBe(50);
    expect(RPG_INVENTORY_BULK_STACK_SIZE).toBe(100);
    expect(MAX_TH_RPG_INVENTORY_SLOTS).toBe(36);
    expect(RPG_INVENTORY_MAX_SLOTS).toBe(60);
    expect(MAX_RPG_INVENTORY_SLOTS).toBe(60);
    expect(RPG_INVENTORY_SLOT_CHECKPOINTS).toEqual([
      { townHallLevel: 1, slots: 16 },
      { townHallLevel: 2, slots: 18 },
      { townHallLevel: 3, slots: 20 },
      { townHallLevel: 4, slots: 22 },
      { townHallLevel: 5, slots: 25 },
      { townHallLevel: 6, slots: 27 },
      { townHallLevel: 7, slots: 29 },
      { townHallLevel: 8, slots: 32 },
      { townHallLevel: 9, slots: 34 },
      { townHallLevel: 10, slots: 36 },
    ]);

    for (const [th, expected] of [
      [1, 16],
      [2, 18],
      [3, 20],
      [4, 22],
      [5, 25],
      [6, 27],
      [7, 29],
      [8, 32],
      [9, 34],
      [10, 36],
    ] as const) {
      expect(rpgInventorySlotCapForTownHall(th), `TH${th} cap`).toBe(expected);
    }

    expect(nextRpgInventorySlotUnlockForTownHall(1)).toMatchObject({
      townHallLevel: 2,
      slots: 18,
      addSlots: 2,
    });
    expect(nextRpgInventorySlotUnlockForTownHall(2)).toMatchObject({
      townHallLevel: 3,
      slots: 20,
      addSlots: 2,
    });
    expect(nextRpgInventorySlotUnlockForTownHall(6)).toMatchObject({
      townHallLevel: 7,
      slots: 29,
      addSlots: 2,
    });
    expect(nextRpgInventorySlotUnlockForTownHall(7)).toMatchObject({
      townHallLevel: 8,
      slots: 32,
      addSlots: 3,
    });
    expect(nextRpgInventorySlotUnlockForTownHall(8)).toMatchObject({
      townHallLevel: 9,
      slots: 34,
      addSlots: 2,
    });
    expect(nextRpgInventorySlotUnlockForTownHall(9)).toMatchObject({
      townHallLevel: 10,
      slots: 36,
      addSlots: 2,
    });
    expect(nextRpgInventorySlotUnlockForTownHall(10)).toBeNull();

    expect(unlockTownHallLevelForRpgSlotIndex(0)).toBe(1);
    expect(unlockTownHallLevelForRpgSlotIndex(15)).toBe(1);
    expect(unlockTownHallLevelForRpgSlotIndex(16)).toBe(2);
    expect(unlockTownHallLevelForRpgSlotIndex(18)).toBe(3);
    expect(unlockTownHallLevelForRpgSlotIndex(35)).toBe(10);

    // Seeds are decoupled from RPG Bag slots (0 bag slots consumed)
    const gridAtTh2 = buildRpgInventorySlots({ BREAD: 3, FLOUR: 12 }, { SEED_WHEAT: 8 }, 2);
    expect(gridAtTh2).toHaveLength(36);
    expect(gridAtTh2[0]).toEqual({
      slotIndex: 0,
      kind: 'ingredient',
      itemId: 'FLOUR',
      quantity: 12,
      maxStack: 100,
    });
    expect(gridAtTh2[1]).toEqual({
      slotIndex: 1,
      kind: 'food',
      itemId: 'BREAD',
      quantity: 3,
      maxStack: 50,
    });
    expect(gridAtTh2[17]).toEqual({
      slotIndex: 17,
      kind: 'empty',
      quantity: 0,
      maxStack: 50,
    });
    expect(gridAtTh2[18]).toEqual({
      slotIndex: 18,
      kind: 'locked',
      quantity: 0,
      maxStack: 50,
      unlockTownHallLevel: 3,
    });
    expect(gridAtTh2[35]).toEqual({
      slotIndex: 35,
      kind: 'locked',
      quantity: 0,
      maxStack: 50,
      unlockTownHallLevel: 10,
    });
  });

  it('chunks Cooking Ingredients (100/50) & Meals (50) into RPG slots while excluding Seeds & all 7 Core Materials', () => {
    for (const id of ALL_STORABLE_ITEM_IDS) {
      expect(isRpgInventoryFoodItem(id)).toBe(ITEM_DEFINITIONS[id].pantryRations > 0);
      expect(isRpgInventoryItem(id)).toBe(!isCoreMaterialId(id));
    }

    for (const coreMat of ALL_CORE_MATERIAL_IDS) {
      expect(isRpgInventoryItem(coreMat), `${coreMat} lives on bottom bar, excluded from Bag`).toBe(
        false,
      );
      expect(isRpgInventoryFoodItem(coreMat), `${coreMat} not food`).toBe(false);
    }
    for (const edible of ALL_EDIBLE_ITEM_IDS) {
      expect(isRpgInventoryFoodItem(edible), `${edible} included`).toBe(true);
      expect(isRpgInventoryItem(edible), `${edible} in RPG bag`).toBe(true);
    }

    const seedPouch: SeedPouch = {
      SEED_CARROT: 5,
      SEED_WHEAT: 45,
    };
    const inventory: ItemBag = {
      WOOD: 999,
      STONE: 999,
      WHEAT: 250,
      MILLED_LUMBER: 100,
      WOOL: 80,
      CUT_STONE: 60,
      WOVEN_CLOTH: 50,
      FLOUR: 110,
      BUTTER: 55,
      BREAD: 51,
      CHEESE: 14,
    };

    const slots = buildRpgInventorySlots(seedPouch, inventory);
    expect(slots).toEqual([
      { slotIndex: 0, kind: 'ingredient', itemId: 'FLOUR', quantity: 100, maxStack: 100 },
      { slotIndex: 1, kind: 'ingredient', itemId: 'FLOUR', quantity: 10, maxStack: 100 },
      { slotIndex: 2, kind: 'ingredient', itemId: 'BUTTER', quantity: 50, maxStack: 50 },
      { slotIndex: 3, kind: 'ingredient', itemId: 'BUTTER', quantity: 5, maxStack: 50 },
      { slotIndex: 4, kind: 'food', itemId: 'CHEESE', quantity: 14, maxStack: 50 },
      { slotIndex: 5, kind: 'food', itemId: 'BREAD', quantity: 50, maxStack: 50 },
      { slotIndex: 6, kind: 'food', itemId: 'BREAD', quantity: 1, maxStack: 50 },
    ]);
    expect(countUsedRpgInventorySlots(seedPouch, inventory)).toBe(7);

    expect(
      maxAddableToRpgInventory(seedPouch, inventory, 1, {
        kind: 'seed',
        seedId: 'SEED_WHEAT',
      }),
    ).toBe(954);
    expect(
      maxAddableToRpgInventory(seedPouch, inventory, 1, {
        kind: 'food',
        itemId: 'CHEESE',
      }),
    ).toBe(36 + 9 * 50);
    expect(
      maxAddableToRpgInventory(seedPouch, inventory, 1, {
        kind: 'ingredient',
        itemId: 'FLOUR',
      }),
    ).toBe(90 + 9 * 100);
    expect(
      maxAddableToRpgInventory(seedPouch, inventory, 1, {
        kind: 'food',
        itemId: 'CORNBREAD',
      }),
    ).toBe(9 * 50);

    const full16Inventory: ItemBag = { ...inventory, CORNBREAD: 362, FISH: 5 }; // 7 + 8 + 1 = 16/16 used!
    expect(countUsedRpgInventorySlots(seedPouch, full16Inventory)).toBe(16);
    expect(
      maxAddableToRpgInventory(seedPouch, full16Inventory, 1, {
        kind: 'food',
        itemId: 'CORNBREAD',
      }),
    ).toBe(38);
    expect(
      maxAddableToRpgInventory(seedPouch, full16Inventory, 1, {
        kind: 'seed',
        seedId: 'SEED_CORN',
      }),
    ).toBe(999);

    const overCapInventory: ItemBag = { ...full16Inventory, SMOKED_FISH: 3 };
    expect(countUsedRpgInventorySlots(seedPouch, overCapInventory)).toBe(17);
    expect(
      maxAddableToRpgInventory(seedPouch, overCapInventory, 1, {
        kind: 'food',
        itemId: 'SMOKED_FISH',
      }),
    ).toBe(0);
  });

  it('implements discardSeedItem cleanly (0 refund, strict validation)', () => {
    const base = generateInitialTownState({ worldSeed: 101, populateWilderness: false });
    const state: TownState = {
      ...base,
      seedPouch: { SEED_WHEAT: 14, SEED_CARROT: 3 },
    };

    const ok = discardSeedItem(state, 'SEED_WHEAT', 10);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(getSeedCount(ok.newState.seedPouch, 'SEED_WHEAT')).toBe(4);
      expect(getSeedCount(ok.newState.seedPouch, 'SEED_CARROT')).toBe(3);
    }

    const clearCarrot = okState(discardSeedItem(state, 'SEED_CARROT', 3));
    expect(getSeedCount(clearCarrot.seedPouch, 'SEED_CARROT')).toBe(0);
    expect('SEED_CARROT' in clearCarrot.seedPouch).toBe(false);

    const tooMany = discardSeedItem(state, 'SEED_CARROT', 4);
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.code).toBe('INSUFFICIENT_SEEDS');

    for (const badQty of [0, -2, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const bad = discardSeedItem(state, 'SEED_WHEAT', badQty);
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.code).toBe('INVALID_QUANTITY');
    }

    const badId = discardSeedItem(state, 'toString' as SeedItemId, 1);
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.code).toBe('NOT_FOUND');
  });

  it('enforces RPG slot caps on collectBuildingItem(feedPantry:false) while allowing feedPantry:true direct-to-Pantry and stockpile goods', () => {
    let state = generateInitialTownState({ worldSeed: 303, populateWilderness: false });
    state = { ...state, pantryRations: 50, inventory: { WOOD: 500, STONE: 500, WHEAT: 100 } };
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'BAKERY', 40, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'WINDMILL', 40, 30));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));

    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const millTile = state.tiles.find((t) => t.building?.type === 'WINDMILL')!;

    // Fill 16/16 TH1 slots with full 100-unit CORN stacks (seeds decoupled = 0 slots!)
    const fullSlots: TownState = {
      ...state,
      seedPouch: { SEED_WHEAT: 50 },
      inventory: { WOOD: 100, STONE: 100, CORN: 1600 },
      tiles: state.tiles.map((t) => {
        if (t.row === bakTile.row && t.col === bakTile.col && t.building) {
          return { ...t, building: { ...t.building, storedItems: { BREAD: 4 } } };
        }
        if (t.row === millTile.row && t.col === millTile.col && t.building) {
          return { ...t, building: { ...t.building, storedItems: { FLOUR: 6, WHEAT: 5 } } };
        }
        return t;
      }),
    };

    const bagBlocked = collectBuildingItem(fullSlots, bakTile.row, bakTile.col, 'BREAD', {
      feedPantry: false,
    });
    expect(bagBlocked.ok).toBe(false);
    if (!bagBlocked.ok) {
      expect(bagBlocked.code).toBe('STORAGE_FULL');
      expect(bagBlocked.message).toContain('Inventory slots full');
    }

    // Flour is now an Inventory Bag ingredient — also gated by Bag slots when 12/12 full!
    const flourBlocked = collectBuildingItem(fullSlots, millTile.row, millTile.col, 'FLOUR');
    expect(flourBlocked.ok).toBe(false);
    if (!flourBlocked.ok) expect(flourBlocked.code).toBe('STORAGE_FULL');

    // Core Material (Wheat) still collects freely to bottom bar even when Bag is 12/12 full!
    const wheatCollected = okState(
      collectBuildingItem(fullSlots, millTile.row, millTile.col, 'WHEAT'),
    );
    expect(getItemCount(wheatCollected.inventory, 'WHEAT')).toBe(5);

    const fedDirect = okState(
      collectBuildingItem(
        { ...fullSlots, pantryRations: 40 },
        bakTile.row,
        bakTile.col,
        'BREAD',
        { feedPantry: true, quantity: 4 },
      ),
    );
    expect(fedDirect.pantryRations).toBe(40 + 4 * ITEM_DEFINITIONS.BREAD.pantryRations);
    expect(
      getItemCount(
        fedDirect.tiles.find((t) => t.row === bakTile.row && t.col === bakTile.col)!.building!
          .storedItems,
        'BREAD',
      ),
    ).toBe(0);

    // Partial stack room (15 full 100-stacks of CORN + 47/50 BREAD = 16/16 slots, 3 room left in BREAD stack)
    const partialRoom: TownState = {
      ...fullSlots,
      seedPouch: { SEED_WHEAT: 20 },
      inventory: { CORN: 1500, BREAD: 47 },
      tiles: fullSlots.tiles.map((t) =>
        t.row === bakTile.row && t.col === bakTile.col && t.building
          ? { ...t, building: { ...t.building, storedItems: { BREAD: 5 } } }
          : t,
      ),
    };
    const partialCollected = okState(
      collectBuildingItem(partialRoom, bakTile.row, bakTile.col, 'BREAD'),
    );
    expect(getItemCount(partialCollected.inventory, 'BREAD')).toBe(50);
    expect(
      getItemCount(
        partialCollected.tiles.find((t) => t.row === bakTile.row && t.col === bakTile.col)!
          .building!.storedItems,
        'BREAD',
      ),
    ).toBe(2);
  });

  it('enforces RPG slot caps on executeMerchantTrade (accounting for freed giveItem slot) and collectNatureFind', () => {
    const base = generateInitialTownState({
      worldSeed: 505,
      initialTrueTimestampMillis: 1_760_000_000_000,
      worldClockSeconds: 200,
      populateWilderness: false,
    });

    const seedOfferWoodPay: TravelingMerchantOffer = {
      id: 'm_1_0_0',
      giveItem: 'WOOD',
      giveQty: 10,
      receiveItem: 'SEED_CARROT',
      receiveIsSeed: true,
      receiveQty: 6,
      claimed: false,
    };
    const seedOfferBreadPay: TravelingMerchantOffer = {
      id: 'm_1_0_1',
      giveItem: 'BREAD',
      giveQty: 3,
      receiveItem: 'SEED_CARROT',
      receiveIsSeed: true,
      receiveQty: 6,
      claimed: false,
    };
    const stockpileOffer: TravelingMerchantOffer = {
      id: 'm_1_0_2',
      giveItem: 'WOOD',
      giveQty: 10,
      receiveItem: 'STONE',
      receiveIsSeed: false,
      receiveQty: 11,
      claimed: false,
    };

    // TH1 (12 RPG slots): 11 full 40-stacks of SEED_WHEAT (440) + 1 stack of 3 BREAD = 12/12 slots used
    const packedTown: TownState = {
      ...base,
      seedPouch: { SEED_WHEAT: 20, SEED_CARROT: 999 },
      inventory: { WOOD: 100, BREAD: 3, CORN: 1500 },
      travelingMerchant: {
        visitDayNumber: base.dayNumber,
        gateSide: 'SE',
        batchSerial: 0,
        offers: [seedOfferWoodPay, seedOfferBreadPay, stockpileOffer],
      },
      natureFinds: [
        { id: 'nf_seeds', kind: 'WILD_SEEDS', microRow: 24, microCol: 24, variantSeed: 12 },
        { id: 'nf_wood', kind: 'FALLEN_BRANCH', microRow: 26, microCol: 24, variantSeed: 13 },
      ],
    };

    // Paying with Wood cannot fit +6 Carrot seeds when Seed Pouch already holds 999/999 Carrot seeds
    const blockedCart = executeMerchantTrade(packedTown, seedOfferWoodPay.id);
    expect(blockedCart.ok).toBe(false);
    if (!blockedCart.ok) expect(blockedCart.code).toBe('STORAGE_FULL');

    const okStockpile = okState(executeMerchantTrade(packedTown, stockpileOffer.id));
    expect(getItemCount(okStockpile.inventory, 'STONE')).toBe(11);

    const breadSwapTown: TownState = {
      ...packedTown,
      seedPouch: { SEED_WHEAT: 20 },
    };
    const okFreedSlot = okState(executeMerchantTrade(breadSwapTown, seedOfferBreadPay.id));
    expect(getItemCount(okFreedSlot.inventory, 'BREAD')).toBe(0);
    expect(getSeedCount(okFreedSlot.seedPouch, 'SEED_CARROT')).toBe(6);
    expect(countUsedRpgInventorySlots(okFreedSlot.seedPouch, okFreedSlot.inventory)).toBe(15);

    const woodFindOk = okState(collectNatureFind(packedTown, 'nf_wood'));
    expect(getItemCount(woodFindOk.inventory, 'WOOD')).toBeGreaterThan(100);

    // collectNatureFind WILD_SEEDS caps cleanly at 999 per variety in decoupled Seed Pouch
    const partialSeedRoom: TownState = {
      ...setTownHallLevelDev(packedTown, 5),
      seedPouch: {
        SEED_WHEAT: 999,
        SEED_CORN: 999,
        SEED_CARROT: 999,
        SEED_POTATO: 999,
        SEED_CABBAGE: 998,
      },
      inventory: {},
    };
    const clampedSeedFind = okState(collectNatureFind(partialSeedRoom, 'nf_seeds'));
    expect(getSeedCount(clampedSeedFind.seedPouch, 'SEED_CABBAGE')).toBe(999);
    expect(clampedSeedFind.natureFinds?.some((f) => f.id === 'nf_seeds')).toBe(false);
  });

  it('hauls non-edible GRANARY_BARN goods (Flour, Butter, Crops) into empty unlocked Bag slots until full while keeping cooked meals & Cheese in output crates', () => {
    const t0 = 1_760_000_000_000;
    let state = generateInitialTownState({
      worldSeed: 909,
      initialTrueTimestampMillis: t0,
      populateWilderness: false,
    });
    const expanded = expandTownMapForLevel(state, 5);
    state = {
      ...state,
      ...expanded,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      pantryRations: 100,
      inventory: { WOOD: 5_000, STONE: 5_000, WHEAT: 500, MILLED_LUMBER: 1_000, CUT_STONE: 500, WOOL: 50 },
      tiles: expanded.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: 5 } }
          : t,
      ),
    };

    const placeFree = (type: Parameters<typeof confirmBuildPlacement>[1]) => {
      for (let r = 20; r <= 78; r += 2) {
        for (let c = 20; c <= 78; c += 2) {
          if (canPlaceBuilding(state, type, r, c, false).ok) {
            state = okState(confirmBuildPlacement(state, type, r, c, false));
            state = okState(applyDevFinishTimers(state, 'BUILDS'));
            return state.tiles.find(
              (t) => t.building?.type === type && t.building.microRow === r && t.building.microCol === c,
            )!;
          }
        }
      }
      throw new Error(`Could not find free spot for ${type}`);
    };

    placeFree('COTTAGE');
    placeFree('COTTAGE');
    placeFree('COTTAGE');

    const barnTile = placeFree('GRANARY_BARN');
    const farmTile = placeFree('FARM_PLOT');
    const millTile = placeFree('WINDMILL');
    const sheepTile = placeFree('SHEEP_PASTURE');
    const dairyTile = placeFree('DAIRY');
    const bakTile = placeFree('BAKERY');
    const smokeTile = placeFree('SMOKEHOUSE');

    state = okState(assignWorkers(state, barnTile.row, barnTile.col, 1));
    // Give town an existing partial FLOUR stack (2/40) and ZERO BUTTER — Barn Hauler tops up FLOUR AND claims an unlocked Bag slot for BUTTER, while skipping cooked meals & Cheese!
    state = {
      ...state,
      inventory: { FLOUR: 2 },
      seedPouch: {},
      tiles: state.tiles.map((t) => {
        if (!t.building) return t;
        switch (t.building.type) {
          case 'FARM_PLOT':
            return { ...t, building: { ...t.building, storedItems: { WHEAT: 6, CORN: 5 } } };
          case 'WINDMILL':
            return { ...t, building: { ...t.building, storedItems: { FLOUR: 5 } } };
          case 'SHEEP_PASTURE':
            return { ...t, building: { ...t.building, storedItems: { WOOL: 4 } } };
          case 'DAIRY':
            return { ...t, building: { ...t.building, storedItems: { BUTTER: 3, CHEESE: 2 } } };
          case 'BAKERY':
            return {
              ...t,
              building: { ...t.building, storedItems: { BREAD: 4, CORNBREAD: 2 } },
            };
          case 'SMOKEHOUSE':
            return { ...t, building: { ...t.building, storedItems: { SMOKED_FISH: 3 } } };
          default:
            return t;
        }
      }),
    };

    const afterHaul = okState(
      applyElapsedTrueTime(state, t0 + 600_000, { simulateVirtualHaulers: true }),
    );

    // Core Materials + non-edible Bag goods (CORN, FLOUR, BUTTER) hauled directly into Inventory;
    // cooked meals, CHEESE, and Option A livestock pens (WOOL) stay untouched in crates for player collection!
    expect(getItemCount(afterHaul.inventory, 'WHEAT')).toBe(6);
    expect(getItemCount(afterHaul.inventory, 'CORN')).toBe(5);
    expect(getItemCount(afterHaul.inventory, 'FLOUR')).toBe(7);
    expect(getItemCount(afterHaul.inventory, 'WOOL')).toBe(0);
    expect(getItemCount(afterHaul.inventory, 'BUTTER')).toBe(3);

    expect(getItemCount(afterHaul.inventory, 'BREAD')).toBe(0);
    expect(getItemCount(afterHaul.inventory, 'CORNBREAD')).toBe(0);
    expect(getItemCount(afterHaul.inventory, 'SMOKED_FISH')).toBe(0);
    expect(getItemCount(afterHaul.inventory, 'CHEESE')).toBe(0);
    expect(countUsedRpgInventorySlots(afterHaul.seedPouch, afterHaul.inventory)).toBe(3);

    const afterDairy = afterHaul.tiles.find((t) => t.building?.id === dairyTile.building!.id)!.building!;
    const afterBak = afterHaul.tiles.find((t) => t.building?.id === bakTile.building!.id)!.building!;
    const afterSmoke = afterHaul.tiles.find((t) => t.building?.id === smokeTile.building!.id)!.building!;
    const afterSheep = afterHaul.tiles.find((t) => t.building?.id === sheepTile.building!.id)!.building!;
    expect(afterDairy.storedItems).toEqual({ CHEESE: 2 });
    expect(afterBak.storedItems).toEqual({ BREAD: 4, CORNBREAD: 2 });
    expect(afterSmoke.storedItems).toEqual({ SMOKED_FISH: 3 });
    expect(afterSheep.storedItems).toEqual({ WOOL: 4 });
    expect(farmTile.building).toBeDefined();
    expect(millTile.building).toBeDefined();
    expect(sheepTile.building).toBeDefined();
  });

  it('produces concise <= 32-char shortUpgradeBenefitLabel summaries with zero wt and zero XP across all 19 buildings & Lv.1..10', () => {
    const state = generateInitialTownState({ worldSeed: 707, populateWilderness: false });

    const makeDummyBuilding = (type: (typeof ALL_BUILDING_TYPES)[number], level: number): PlacedBuilding => ({
      id: `b_${type.toLowerCase()}_test`,
      type,
      row: 3,
      col: 3,
      level,
      assignedWorkers: 0,
      customName: '',
      productionProgress: 0,
      storedItems: {},
      cycleSecondsElapsed: 0,
      microRow: 30,
      microCol: 30,
      rotated: false,
      isUnderConstruction: false,
      constructionSecondsRemaining: 0,
      constructionSecondsTotal: 0,
      isUpgrading: false,
    });

    for (const type of ALL_BUILDING_TYPES) {
      const maxLv = BUILDING_DEFINITIONS[type].maxLevel;
      for (let lv = 1; lv <= maxLv; lv += 1) {
        const b = makeDummyBuilding(type, lv);
        const preview = describeBuildingUpgrade(state, b);
        const label = shortUpgradeBenefitLabel(state, b, preview);
        expect(label.length, `${type} Lv.${lv} "${label}" > 0`).toBeGreaterThan(0);
        expect(label.length, `${type} Lv.${lv} "${label}" <= 32`).toBeLessThanOrEqual(32);
        expect(/\bwt\b/i.test(label), `${type} Lv.${lv} "${label}" has no wt`).toBe(false);
        expect(/\bxp\b/i.test(label), `${type} Lv.${lv} "${label}" has no XP`).toBe(false);
        expect(shortUpgradeBenefitLabel(state, b, null)).toBe(label);
      }
    }

    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('TOWN_HALL', 1), null)).toBe(
      '3×3 → 4×4 Land · +Storage',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('COTTAGE', 1), null)).toBe(
      '+1 Villager',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('FARM_PLOT', 1), null)).toBe(
      '+1 Crop Bed',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('FARM_PLOT', 2), null)).toBe(
      '10×10 Plot · +1 Bed',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('FARM_PLOT', 6), null)).toBe(
      '+1 Crop Bed',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('CHICKEN_COOP', 1), null)).toBe(
      '+1 Herd · +Yield',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('CHICKEN_COOP', 3), null)).toBe(
      '+Yield / Cycle',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('CHICKEN_COOP', 4), null)).toBe(
      '10×10 Pen · +1 Herd',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('LOGGING_CAMP', 1), null)).toBe(
      '+60 Wood/hr',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('STONE_QUARRY', 1), null)).toBe(
      '+60 Stone/hr',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('GRANARY_BARN', 1), null)).toBe(
      '+1 Bag Slot · +Caps',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('BAKERY', 1), null)).toBe(
      'Unlocks Cornbread',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('BAKERY', 2), null)).toBe(
      '+1 Queue · Carrot Cake',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('BAKERY', 5), null)).toBe(
      '+1 Queue · Pumpkin Pie',
    );
    expect(shortUpgradeBenefitLabel(state, makeDummyBuilding('BAKERY', 10), null)).toBe(
      'Max Level',
    );
  });

  it('preserves zero-loss harvested seeds in FARM_PLOT.storedSeeds, sweeps on manual collect, and hauls seedCargo via BARN_HAULER with 1x3600s === 3600x1s parity', () => {
    const t0 = 1_770_000_000_000;
    let base = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 1234,
        initialTrueTimestampMillis: t0,
        populateWilderness: false,
      }),
      3,
    );
    base = {
      ...base,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: { WOOD: 2_000, STONE: 2_000, WHEAT: 100, MILLED_LUMBER: 400 },
      seedPouch: { SEED_WHEAT: 6, SEED_CORN: 4 },
    };

    const place = (s: TownState, type: Parameters<typeof confirmBuildPlacement>[1]): TownState => {
      for (let r = 20; r <= 68; r += 2) {
        for (let c = 20; c <= 68; c += 2) {
          if (canPlaceBuilding(s, type, r, c, false).ok) {
            const built = okState(confirmBuildPlacement(s, type, r, c, false));
            return okState(applyDevFinishTimers(built, 'BUILDS'));
          }
        }
      }
      throw new Error(`Could not place ${type}`);
    };

    base = place(base, 'COTTAGE');
    base = place(base, 'COTTAGE');
    base = place(base, 'FARM_PLOT');
    const farmTileLv1 = base.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    base = okState(
      applyDevFinishTimers(
        okState(upgradeBuilding(base, farmTileLv1.row, farmTileLv1.col)),
        'BUILDS',
      ),
    );
    const farmTile0 = base.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    base = okState(assignWorkers(base, farmTile0.row, farmTile0.col, 1));

    // Seeds go straight to decoupled Seed Pouch even when RPG Bag is full!
    let noBarn = okState(plantFarmBed(base, farmTile0.row, farmTile0.col, 0, 'SEED_WHEAT'));
    const slotCapNoBarn = calculateRpgInventorySlotCap(noBarn);
    noBarn = {
      ...noBarn,
      seedPouch: {},
      inventory: { WOOD: 500, STONE: 500, WHEAT: 20, FLOUR: slotCapNoBarn * 100 },
    };
    expect(countUsedRpgInventorySlots(noBarn.seedPouch, noBarn.inventory)).toBe(slotCapNoBarn);
    let storedWheatSeeds = 0;
    let curT = t0;
    for (let attempt = 0; attempt < 4 && storedWheatSeeds === 0; attempt += 1) {
      if (attempt > 0) {
        const ft = noBarn.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
        noBarn = { ...noBarn, seedPouch: { SEED_WHEAT: 2 }, inventory: { WOOD: 500, FLOUR: (slotCapNoBarn - 1) * 100 } };
        noBarn = okState(plantFarmBed(noBarn, ft.row, ft.col, 0, 'SEED_WHEAT'));
        noBarn = okState(plantFarmBed(noBarn, ft.row, ft.col, 1, 'SEED_WHEAT'));
        noBarn = { ...noBarn, seedPouch: {}, inventory: { WOOD: 500, FLOUR: slotCapNoBarn * 100 } };
      }
      curT += 200_000;
      noBarn = okState(applyElapsedTrueTime(noBarn, curT, { simulateVirtualHaulers: true }));
      storedWheatSeeds = getSeedCount(noBarn.seedPouch, 'SEED_WHEAT');
    }
    expect(storedWheatSeeds).toBeGreaterThanOrEqual(1);

    // Part B: With operational staffed GRANARY_BARN, harvested seeds land in `storedSeeds` and Barn Hauler
    // physically hauls `seedCargo` + crops into `seedPouch` & `inventory`, with exact 1x3600s === 3600x1s parity!
    let withBarn = place(base, 'GRANARY_BARN');
    const barnTile = withBarn.tiles.find((t) => t.building?.type === 'GRANARY_BARN')!;
    withBarn = okState(assignWorkers(withBarn, barnTile.row, barnTile.col, 1));
    const ftBarn = withBarn.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    withBarn = okState(plantFarmBed(withBarn, ftBarn.row, ftBarn.col, 0, 'SEED_WHEAT'));
    withBarn = okState(plantFarmBed(withBarn, ftBarn.row, ftBarn.col, 1, 'SEED_CORN'));
    // Pre-seed 2 harvested carrot seeds on the Farm Plot too so Barn Hauler loads multi-seed + crop cargo
    withBarn = {
      ...withBarn,
      inventory: { WOOD: 500, STONE: 500, WHEAT: 10 },
      seedPouch: { SEED_WHEAT: 1 },
      tiles: withBarn.tiles.map((t) =>
        t.building?.id === ftBarn.building!.id
          ? {
              ...t,
              building: {
                ...t.building!,
                storedItems: { CORN: 3 },
                storedSeeds: { SEED_CARROT: 2 },
              },
            }
          : t,
      ),
    };

    // Check mid-trip `TO_DROPOFF` serialization & safe cargo return on unassign
    const midStep = applyElapsedTrueTime(withBarn, t0 + 18_000, { simulateVirtualHaulers: true });
    expect(midStep.ok).toBe(true);
    if (midStep.ok) {
      const midBarn = midStep.newState.tiles.find((t) => t.building?.type === 'GRANARY_BARN')!.building!;
      if (midBarn.haulerTrip?.phase === 'TO_DROPOFF') {
        expect(getSeedCount(midBarn.haulerTrip.seedCargo, 'SEED_CARROT')).toBe(2);
        const rtMid = deserializeTownState(serializeTownState(midStep.newState, t0 + 18_000))!;
        const rtMidBarn = rtMid.tiles.find((t) => t.building?.type === 'GRANARY_BARN')!.building!;
        expect(rtMidBarn.haulerTrip?.seedCargo).toEqual({ SEED_CARROT: 2 });

        // Unassigning mid-flight returns `seedCargo` back to `FARM_PLOT.storedSeeds` (zero seed loss!)
        const unassigned = okState(assignWorkers(rtMid, barnTile.row, barnTile.col, -1));
        const farmReturned = unassigned.tiles.find((t) => t.building?.id === ftBarn.building!.id)!.building!;
        expect(getSeedCount(farmReturned.storedSeeds, 'SEED_CARROT')).toBe(2);
      }
    }

    // Verify HaulerDropoffEvent emits `seeds` and deposits into `seedPouch`
    const shortHaul = applyElapsedTrueTime(withBarn, t0 + 60_000, { simulateVirtualHaulers: true });
    expect(shortHaul.ok).toBe(true);
    if (shortHaul.ok) {
      expect(getSeedCount(shortHaul.newState.seedPouch, 'SEED_CARROT')).toBe(2);
      expect(getItemCount(shortHaul.newState.inventory, 'CORN')).toBe(3);
      expect(
        (shortHaul.haulerDropoffs ?? []).some((ev) => getSeedCount(ev.seeds, 'SEED_CARROT') === 2),
      ).toBe(true);
    }

    // Verify 1 x 3600s === 3600 x 1s bit-for-bit parity with `storedSeeds` & `seedCargo`
    const oneHour = okState(
      applyElapsedTrueTime(withBarn, t0 + 3_600_000, { simulateVirtualHaulers: true }),
    );
    let tickState = withBarn;
    for (let s = 1; s <= 3_600; s += 1) {
      tickState = okState(
        applyElapsedTrueTime(tickState, t0 + s * 1_000, { simulateVirtualHaulers: true }),
      );
    }
    expect(oneHour.seedPouch).toEqual(tickState.seedPouch);
    expect(oneHour.inventory).toEqual(tickState.inventory);
    const farmOne = oneHour.tiles.find((t) => t.building?.id === ftBarn.building!.id)!.building!;
    const farmTick = tickState.tiles.find((t) => t.building?.id === ftBarn.building!.id)!.building!;
    expect(farmOne.storedSeeds).toEqual(farmTick.storedSeeds);
    expect(farmOne.storedItems).toEqual(farmTick.storedItems);

    // Also verify fastOffline (>= 10m window) hauls `storedSeeds` cleanly
    const offlineStart: TownState = {
      ...withBarn,
      tiles: withBarn.tiles.map((t) =>
        t.building?.id === ftBarn.building!.id
          ? {
              ...t,
              building: {
                ...t.building!,
                cropBeds: [],
                storedItems: { CORN: 6 },
                storedSeeds: { SEED_CARROT: 3, SEED_WHEAT: 2 },
              },
            }
          : t,
      ),
    };
    const afterOffline = okState(
      applyElapsedTrueTime(offlineStart, t0 + 1_200_000, { simulateVirtualHaulers: true }),
    );
    expect(getSeedCount(afterOffline.seedPouch, 'SEED_CARROT')).toBe(3);
    expect(getSeedCount(afterOffline.seedPouch, 'SEED_WHEAT')).toBe(3);
    expect(getItemCount(afterOffline.inventory, 'CORN')).toBe(6);

    // Demolishing a Farm Plot with leftover `storedSeeds` sweeps fit seeds into `seedPouch`
    const farmWithLeftover: TownState = {
      ...afterOffline,
      tiles: afterOffline.tiles.map((t) =>
        t.building?.id === ftBarn.building!.id
          ? { ...t, building: { ...t.building!, storedSeeds: { SEED_CORN: 4 } } }
          : t,
      ),
    };
    const afterDemolish = okState(demolishBuilding(farmWithLeftover, ftBarn.row, ftBarn.col));
    expect(getSeedCount(afterDemolish.seedPouch, 'SEED_CORN')).toBe(4);
  }, 20_000);
});
