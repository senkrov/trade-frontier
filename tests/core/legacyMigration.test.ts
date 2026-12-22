import { describe, expect, it } from 'vitest';
import {
  CURRENT_SAVE_VERSION,
  POND_MAX_FISH,
  applyElapsedTrueTime,
  deserializeTownState,
  generateBaseTilesForLevel,
  generateInitialTownState,
  getItemCount,
  getSeedCount,
  getTownHallLevel,
  migrateLegacyStateToV5,
  migrateLegacyV3StateToV4,
  serializeTownState,
} from '../../src/core';

describe('migrateLegacyStateToV5 (Lossless saveVersion 3 -> 5 & 4 -> 5 Migration + Legacy mayorLevel/mayorXp Tolerance)', () => {
  it('converts a legacy v0.6.2 saveVersion 3 payload into a valid gold-free saveVersion 5 town without losing layouts or resources', () => {
    const baseTiles = generateBaseTilesForLevel(3, 19991);
    const legacyTiles = baseTiles.map((t) => {
      if (t.row === 3 && t.col === 3) {
        return {
          ...t,
          building: {
            id: 'b_th',
            type: 'TOWN_HALL',
            level: 3,
            row: 3,
            col: 3,
            microRow: 30,
            microCol: 30,
            assignedWorkers: 0,
            customName: '',
            productionProgress: 0,
            storedResources: 0,
            cycleSecondsElapsed: 0,
            rotated: false,
            isUnderConstruction: false,
            constructionSecondsRemaining: 0,
            constructionSecondsTotal: 0,
            isUpgrading: false,
          },
        };
      }
      if (t.row === 2 && t.col === 2) {
        return {
          ...t,
          building: {
            id: 'b_wf',
            type: 'WHEAT_FARM',
            level: 3,
            row: 2,
            col: 2,
            microRow: 20,
            microCol: 20,
            assignedWorkers: 1,
            customName: '',
            productionProgress: 0,
            storedResources: 18,
            cycleSecondsElapsed: 0,
            rotated: false,
            isUnderConstruction: false,
            constructionSecondsRemaining: 0,
            constructionSecondsTotal: 0,
            isUpgrading: false,
          },
        };
      }
      if (t.row === 4 && t.col === 2) {
        return {
          ...t,
          building: {
            id: 'b_ws',
            type: 'WHEAT_STORAGE',
            level: 2,
            row: 4,
            col: 2,
            microRow: 40,
            microCol: 20,
            assignedWorkers: 1,
            customName: '',
            productionProgress: 0,
            storedResources: 0,
            cycleSecondsElapsed: 0,
            rotated: false,
            isUnderConstruction: false,
            constructionSecondsRemaining: 0,
            constructionSecondsTotal: 0,
            isUpgrading: false,
          },
        };
      }
      if (t.row === 4 && t.col === 4) {
        return {
          ...t,
          building: {
            id: 'b_sp',
            type: 'SHEEP_PASTURE',
            level: 1,
            row: 4,
            col: 4,
            microRow: 40,
            microCol: 40,
            assignedWorkers: 1,
            customName: '',
            productionProgress: 0,
            storedResources: 7,
            cycleSecondsElapsed: 0,
            rotated: false,
            isUnderConstruction: false,
            constructionSecondsRemaining: 0,
            constructionSecondsTotal: 0,
            isUpgrading: false,
          },
        };
      }
      return t;
    });

    const legacyV3Envelope = {
      saveVersion: 3,
      savedAtMillis: 1_750_000_000_000,
      state: {
        worldSeed: 19991,
        tiles: legacyTiles,
        resources: {
          wood: 320,
          stone: 210,
          wheat: 95,
          food: 185,
          wool: 44,
          milledLumber: 12,
          cutStone: 8,
        },
        lastTrueTimestampMillis: 1_750_000_000_000,
        lastClockSource: 'Server Clock',
        isNtpSynced: true,
        totalTicks: 500,
        paths: { '34_34': 'DIRT_PATH' },
        foodConsumptionRemainderSeconds: 0,
        regrowthRemainderSeconds: 0,
        regrowthRollCount: 0,
        worldClockSeconds: 300,
        dayNumber: 4,
        wildTrees: [],
        groundObstacles: [],
        ponds: [
          {
            id: 'pond_1',
            name: 'Natural Pond',
            cells: [
              { row: 46, col: 25 },
              { row: 46, col: 26 },
            ],
            fillDurationSeconds: 20,
            clearingJob: null,
          },
        ],
      },
    };

    const migrated = deserializeTownState(JSON.stringify(legacyV3Envelope));
    expect(migrated).not.toBeNull();
    if (!migrated) return;

    expect('gold' in migrated).toBe(false);
    expect('orders' in migrated).toBe(false);
    expect('mayorLevel' in migrated).toBe(false);
    expect('mayorXp' in migrated).toBe(false);
    expect(getTownHallLevel(migrated)).toBe(3);
    expect(getItemCount(migrated.inventory, 'WOOD')).toBe(320);
    expect(getItemCount(migrated.inventory, 'STONE')).toBe(210);
    expect(getItemCount(migrated.inventory, 'WHEAT')).toBe(95);
    expect(getItemCount(migrated.inventory, 'WOOL')).toBe(44);
    expect(getItemCount(migrated.inventory, 'MILLED_LUMBER')).toBe(12);
    expect(getItemCount(migrated.inventory, 'CUT_STONE')).toBe(8);
    expect(migrated.pantryRations).toBe(100);
    expect(migrated.tiles.some((t) => t.building?.type === 'TOWN_WELL')).toBe(true);
    expect(migrated.travelingMerchant).not.toBeNull();
    expect(migrated.travelingMerchant!.offers).toHaveLength(3);
    expect(migrated.travelingMerchant!.offers.every((o) => o.receiveIsSeed)).toBe(true);

    const farm = migrated.tiles.find((t) => t.building?.id === 'b_wf')?.building;
    expect(farm?.type).toBe('FARM_PLOT');
    expect(farm?.level).toBe(2);
    expect(farm?.cropBeds?.length).toBe(3);

    const barn = migrated.tiles.find((t) => t.building?.id === 'b_ws')?.building;
    expect(barn?.type).toBe('GRANARY_BARN');

    const pasture = migrated.tiles.find((t) => t.building?.id === 'b_sp')?.building;
    expect(pasture?.type).toBe('SHEEP_PASTURE');
    expect(pasture?.livestock?.animals.length).toBe(2);
    expect(pasture?.livestock?.troughFeed).toBeGreaterThan(0);

    expect(migrated.ponds[0]?.fishAvailable).toBe(POND_MAX_FISH);

    const rawV5 = serializeTownState(migrated);
    expect(JSON.parse(rawV5).saveVersion).toBe(CURRENT_SAVE_VERSION);
    expect(CURRENT_SAVE_VERSION).toBe(6);
    const ticked = applyElapsedTrueTime(migrated, migrated.lastTrueTimestampMillis + 3600_000);
    expect(ticked.ok).toBe(true);
  });

  it('losslessly upgrades saveVersion 4 & legacy saveVersion 5 payloads stripping gold/orders/mayorLevel/mayorXp while keeping all buildings, inventory, seeds & pantry', () => {
    const base = generateInitialTownState({ worldSeed: 424242, populateWilderness: false });
    const legacyV4State = {
      ...base,
      gold: 99_999,
      orders: {
        caravanOrders: [
          { id: 'ord_1', requesterName: 'Old Caravan', items: { WOOD: 5 }, rewardGold: 40, rewardXp: 25, cooldownRemainingSeconds: 0 },
        ],
        boatShipment: null,
        nextOrderSerial: 2,
      },
      mayorLevel: 18,
      mayorXp: 420,
      pantryRations: 315,
      inventory: {
        WOOD: 450,
        STONE: 275,
        MILLED_LUMBER: 42,
        CHEESE: 6,
      },
      seedPouch: {
        SEED_WHEAT: 9,
        SEED_CORN: 4,
        SEED_POTATO: 3,
      },
      paths: { '34_34': 'DIRT_PATH' },
      worldClockSeconds: 420,
      dayNumber: 7,
      travelingMerchant: {
        visitDayNumber: 7,
        gateSide: 'SW',
        offers: [
          { id: 'm_7_0', giveItem: 'WOOD', giveQty: 10, receiveItem: 'STONE', receiveQty: 14, claimed: false },
        ],
      },
    };

    const envelope = {
      saveVersion: 4,
      savedAtMillis: 1_760_000_000_000,
      state: legacyV4State,
    };

    const migrated = deserializeTownState(JSON.stringify(envelope));
    expect(migrated).not.toBeNull();
    if (!migrated) return;

    expect('gold' in migrated).toBe(false);
    expect('orders' in migrated).toBe(false);
    expect('mayorLevel' in migrated).toBe(false);
    expect('mayorXp' in migrated).toBe(false);
    expect(migrated.pantryRations).toBe(100);
    expect(getItemCount(migrated.inventory, 'WOOD')).toBe(450);
    expect(getItemCount(migrated.inventory, 'STONE')).toBe(275);
    expect(getItemCount(migrated.inventory, 'MILLED_LUMBER')).toBe(42);
    expect(getItemCount(migrated.inventory, 'CHEESE')).toBe(6);
    expect(getSeedCount(migrated.seedPouch, 'SEED_WHEAT')).toBe(9);
    expect(getSeedCount(migrated.seedPouch, 'SEED_CORN')).toBe(4);
    expect(getSeedCount(migrated.seedPouch, 'SEED_POTATO')).toBe(3);
    expect(migrated.paths['34_34']).toBe('DIRT_PATH');

    expect(migrated.travelingMerchant).not.toBeNull();
    expect(migrated.travelingMerchant!.gateSide).toBe('SW');
    expect(migrated.travelingMerchant!.batchSerial).toBe(0);
    expect(migrated.travelingMerchant!.offers).toHaveLength(3);
    expect(migrated.travelingMerchant!.offers.every((o) => o.receiveIsSeed)).toBe(true);
    expect('rewardXp' in migrated.travelingMerchant!.offers[0]!).toBe(false);

    // Also verify existing D1 saveVersion: 5 payloads carrying legacy mayorLevel/mayorXp deserialize seamlessly!
    const v5WithLegacyMayor = JSON.stringify({
      saveVersion: 5,
      savedAtMillis: 1_760_000_000_000,
      state: {
        ...base,
        mayorLevel: 24,
        mayorXp: 88_000,
      },
    });
    const restoredV5 = deserializeTownState(v5WithLegacyMayor);
    expect(restoredV5).not.toBeNull();
    expect('mayorLevel' in restoredV5!).toBe(false);
    expect('mayorXp' in restoredV5!).toBe(false);

    const directV4 = migrateLegacyStateToV5(legacyV4State as unknown as Record<string, unknown>, 4);
    expect(directV4).not.toBeNull();
    expect(directV4!.travelingMerchant).toEqual(migrated.travelingMerchant);

    const nightV4 = migrateLegacyStateToV5(
      { ...legacyV4State, worldClockSeconds: 2_100 } as unknown as Record<string, unknown>,
      4,
    );
    expect(nightV4).not.toBeNull();
    expect(nightV4!.travelingMerchant).toBeNull();
  });

  it('rejects malformed legacy payloads cleanly and leaves v5 towns untouched', () => {
    expect(migrateLegacyV3StateToV4({})).toBeNull();
    expect(migrateLegacyStateToV5({}, 4)).toBeNull();
    const fresh = generateInitialTownState({ worldSeed: 20260501 });
    const roundTrip = deserializeTownState(serializeTownState(fresh));
    expect(roundTrip).not.toBeNull();
    expect(roundTrip!.worldSeed).toBe(20260501);
    expect(roundTrip!.travelingMerchant).toEqual(fresh.travelingMerchant);
  });
});
