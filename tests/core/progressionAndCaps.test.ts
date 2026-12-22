import { describe, expect, it } from 'vitest';
import {
  ALL_BUILDING_TYPES,
  BUILDING_CAPS_BY_TH_LEVEL,
  BUILDING_DEFINITIONS,
  ITEM_DEFINITIONS,
  MAX_BUILDING_LEVEL,
  MAX_TOWN_HALL_LEVEL,
  SOUTH_BORDER_GATE_AXIS_WORLD,
  STARTING_INVENTORY,
  STARTING_PANTRY_RATIONS,
  STARTING_SEED_POUCH,
  TOWN_HALL_STARTER_RESIDENTS,
  applyDevFinishTimers,
  calculateCoreMaterialCaps,
  calculateTotalResidents,
  computeMapMicroBounds,
  confirmBuildPlacement,
  demolishBuilding,
  generateBaseTilesForLevel,
  generateInitialTownState,
  getBuildingCapIncreasesAtTownHall,
  getItemCount,
  getTownHallLevel,
  grassSizeForLevel,
  isItemUnlockedForTownHall,
  maxAllowedBuildingsForType,
  nextBuildingCapUnlock,
  residentCapacityForCottageLevel,
  setTownHallLevelDev,
  unlockTownHallLevel,
  upgradeCostForTypeAndLevel,
  upgradeTimeSecondsFor,
  type StorableItemId,
} from '../../src/core';

describe('v1.0 TH1–TH10 Progression Tables, 19 Buildings & Map Expansion', () => {
  it('initializes a fresh Day-1 TH1 town with gold-free v5 starter Pantry Rations, Inventory, 5 Wheat Seeds, Traveling Cart & centered Town Hall', () => {
    const state = generateInitialTownState({ populateWilderness: false });
    expect('gold' in state).toBe(false);
    expect('orders' in state).toBe(false);
    expect('mayorLevel' in state).toBe(false);
    expect('mayorXp' in state).toBe(false);
    expect(getTownHallLevel(state)).toBe(1);
    expect(state.pantryRations).toBe(STARTING_PANTRY_RATIONS);
    expect(state.inventory).toEqual(STARTING_INVENTORY);
    expect(STARTING_SEED_POUCH).toEqual({ SEED_WHEAT: 5 });
    expect(state.seedPouch).toEqual({ SEED_WHEAT: 5 });
    expect(state.travelingMerchant).not.toBeNull();
    expect(state.travelingMerchant!.offers).toHaveLength(3);
    expect(state.travelingMerchant!.offers.every((o) => o.receiveIsSeed)).toBe(true);
    expect(state.travelingMerchant!.batchSerial).toBe(0);

    const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')?.building;
    expect(th).toBeDefined();
    expect(th?.row).toBe(3);
    expect(th?.col).toBe(3);
    expect(th?.microRow).toBe(30);
    expect(th?.microCol).toBe(30);
    expect(SOUTH_BORDER_GATE_AXIS_WORLD).toBe(17.5);
    expect(TOWN_HALL_STARTER_RESIDENTS).toBe(2);
    expect(STARTING_PANTRY_RATIONS).toBe(100);
    expect(STARTING_INVENTORY).toEqual({
      WOOD: 100,
      STONE: 50,
      WHEAT: 18,
      FLOUR: 6,
      BREAD: 2,
    });
    expect(calculateTotalResidents(state)).toBe(TOWN_HALL_STARTER_RESIDENTS);

    const caps = calculateCoreMaterialCaps(state);
    expect(caps.WOOD).toBeGreaterThan(0);
    expect(caps.STONE).toBeGreaterThan(0);
    expect(caps.WHEAT).toBeGreaterThan(0);
  });

  it('produces exact TH1..TH10 macro grids (3×3->12×12), micro bounds, and FOREST/ROCK rim plot counts', () => {
    const expected: readonly [number, number, number, number, number, number][] = [
      [1, 3, 9, 4, 3, 49],
      [2, 4, 16, 5, 4, 59],
      [3, 5, 25, 7, 4, 69],
      [4, 6, 36, 8, 5, 79],
      [5, 7, 49, 9, 6, 89],
      [6, 8, 64, 10, 7, 99],
      [7, 9, 81, 11, 8, 109],
      [8, 10, 100, 13, 8, 119],
      [9, 11, 121, 14, 9, 129],
      [10, 12, 144, 15, 10, 139],
    ];

    for (const [th, gSize, gPlots, expForest, expRock, maxMicro] of expected) {
      expect(grassSizeForLevel(th)).toBe(gSize);
      const tiles = generateBaseTilesForLevel(th);
      const grassCount = tiles.filter((t) => t.terrain === 'GRASS').length;
      const forestCount = tiles.filter((t) => t.terrain === 'FOREST').length;
      const rockCount = tiles.filter((t) => t.terrain === 'ROCK').length;

      expect(grassCount).toBe(gPlots);
      expect(forestCount).toBe(expForest);
      expect(rockCount).toBe(expRock);
      expect(tiles.length).toBe(gPlots + expForest + expRock);

      const bounds = computeMapMicroBounds({
        ...generateInitialTownState({ populateWilderness: false }),
        tiles,
      });
      expect(bounds.grassMaxMicroRow).toBe(maxMicro);
      expect(bounds.grassMaxMicroCol).toBe(maxMicro);
    }
  });

  it('registers all 20 buildings (19 buildable + Town Well) with valid TH1–TH10 caps, self-producible upgrade costs, and resident/pantry scaling', () => {
    expect(ALL_BUILDING_TYPES.length).toBe(20);
    expect(MAX_TOWN_HALL_LEVEL).toBe(10);
    expect(MAX_BUILDING_LEVEL).toBe(10);

    for (const type of ALL_BUILDING_TYPES) {
      expect(BUILDING_DEFINITIONS[type]).toBeDefined();
      expect(BUILDING_CAPS_BY_TH_LEVEL[type].length).toBe(10);
      expect(unlockTownHallLevel(type)).toBeGreaterThanOrEqual(1);
      expect(unlockTownHallLevel(type)).toBeLessThanOrEqual(10);

      let prevCap = 0;
      for (let th = 1; th <= 10; th += 1) {
        const cap = maxAllowedBuildingsForType(type, th);
        expect(cap).toBeGreaterThanOrEqual(prevCap);
        if (th < unlockTownHallLevel(type)) {
          expect(cap).toBe(0);
        } else {
          expect(cap).toBeGreaterThanOrEqual(1);
        }
        prevCap = cap;
      }

      for (let curLv = 1; curLv < BUILDING_DEFINITIONS[type].maxLevel; curLv += 1) {
        const cost = upgradeCostForTypeAndLevel(type, curLv);
        expect(cost).not.toBeNull();
        if (cost) {
          expect('gold' in cost).toBe(false);
          expect(Object.keys(cost.items).length).toBeGreaterThan(0);
          // For Town Hall curLv -> curLv+1, every required item must be unlocked at <= curLv!
          if (type === 'TOWN_HALL') {
            for (const itemId of Object.keys(cost.items) as StorableItemId[]) {
              expect(
                isItemUnlockedForTownHall(itemId, curLv),
                `TH${curLv}->TH${curLv + 1} requires ${itemId} (unlocks TH${ITEM_DEFINITIONS[itemId].unlockTownHallLevel})`,
              ).toBe(true);
            }
          }
        }
        expect(upgradeTimeSecondsFor(type, curLv + 1)).toBeGreaterThan(0);
      }
    }

    for (let lv = 2; lv <= 10; lv += 1) {
      expect(residentCapacityForCottageLevel(lv)).toBeGreaterThanOrEqual(
        residentCapacityForCottageLevel(lv - 1),
      );
    }

    expect(getBuildingCapIncreasesAtTownHall(2).length).toBeGreaterThan(0);
    expect(nextBuildingCapUnlock('COTTAGE', 1)).not.toBeNull();
  });

  it('clamps stored Core Materials to remaining stockpile caps when a Storage Yard is demolished', () => {
    let st = setTownHallLevelDev(
      generateInitialTownState({ worldSeed: 777, populateWilderness: false }),
      3,
    );
    st = {
      ...st,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: { WOOD: 900, STONE: 700, WHEAT: 200, MILLED_LUMBER: 100 },
    };
    const placed = confirmBuildPlacement(st, 'WOOD_STORAGE', 20, 20);
    expect(placed.ok, placed.ok ? '' : placed.message).toBe(true);
    if (!placed.ok) return;
    const finished = applyDevFinishTimers(placed.newState, 'BUILDS');
    expect(finished.ok).toBe(true);
    if (!finished.ok) return;
    st = finished.newState;
    const wyTile = st.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')!;
    const capsWithYard = calculateCoreMaterialCaps(st);
    const overBaseWood = capsWithYard.WOOD - 50;
    st = { ...st, inventory: { ...st.inventory, WOOD: overBaseWood } };

    const demo = demolishBuilding(st, wyTile.row, wyTile.col);
    expect(demo.ok, demo.ok ? '' : demo.message).toBe(true);
    if (!demo.ok) return;
    const capsAfter = calculateCoreMaterialCaps(demo.newState);
    expect(getItemCount(demo.newState.inventory, 'WOOD')).toBeLessThanOrEqual(capsAfter.WOOD);
  });
});
