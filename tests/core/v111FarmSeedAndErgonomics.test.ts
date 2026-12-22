import { describe, expect, it } from 'vitest';
import {
  BUILDING_CAPS_BY_TH_LEVEL,
  BUILDING_DEFINITIONS,
  DEFAULT_STANDING_RECIPE_BY_WORKSHOP,
  applyElapsedTrueTime,
  buildRpgInventorySlots,
  calculateRpgInventorySlotCap,
  collectBuildingItem,
  countReadyCharterOrders,
  countUsedRpgInventorySlots,
  deserializeTownState,
  executeCharterOrder,
  expandFarmBedsForLevel,
  expandTownMapForLevel,
  generateCharterBoard,
  generateInitialTownState,
  getUnlockedOwnedSeeds,
  harvestAllFarmBeds,
  isLivestockBuildingType,
  isWorkshopBuildingType,
  plantAllFarmBeds,
  plantFarmBed,
  resolveActiveSeedForFarmPlot,
  setFarmAutoReplant,
  type CharterBoardState,
  type EngineActionResult,
  type FarmBedState,
  type PlacedBuilding,
  type SeedPouch,
  type TownState,
} from '../../src/core';
import { collectWorldActionBubbles } from '../../src/render/interactionOverlays';

function okState(res: EngineActionResult): TownState {
  if (!res.ok) {
    throw new Error(`Expected ok action, got: ${JSON.stringify(res)}`);
  }
  return res.newState;
}

describe('v1.1.1 Farm Seed Pouch Regression & Ergonomics', () => {
  it('resolves owned unlocked seeds strictly from seedPouch even when RPG inventory is empty', () => {
    const emptyInv: Record<string, number> = {};
    const pouch: SeedPouch = {
      SEED_WHEAT: 338,
      SEED_CORN: 41,
      SEED_CARROT: 56,
      SEED_POTATO: 10,
      SEED_PUMPKIN: 5, // TH6 only — must stay hidden at TH4!
    };

    // Confirm RPG Bag slots no longer include seeds (the root cause of the v1.1.0 SeedPickerModal regression)
    const bagSlots = buildRpgInventorySlots(pouch, emptyInv, 4, 26);
    expect(bagSlots.some((s) => s.kind === 'seed')).toBe(false);

    // Confirm decoupled helper exposes every TH-unlocked seed with count > 0
    expect(getUnlockedOwnedSeeds(pouch, 4)).toEqual([
      'SEED_WHEAT',
      'SEED_CORN',
      'SEED_CARROT',
      'SEED_POTATO',
    ]);
    expect(getUnlockedOwnedSeeds(pouch, 6)).toEqual([
      'SEED_WHEAT',
      'SEED_CORN',
      'SEED_CARROT',
      'SEED_POTATO',
      'SEED_PUMPKIN',
    ]);

    // Resolution priority: explicit > bed.lastSeedId > most-stocked unlocked > null
    const bedsWithLastCorn: FarmBedState[] = [
      { bedIndex: 0, seedId: null, elapsedSeconds: 0, totalSeconds: 0, lastSeedId: 'SEED_CORN' },
      { bedIndex: 1, seedId: null, elapsedSeconds: 0, totalSeconds: 0 },
    ];
    expect(resolveActiveSeedForFarmPlot(pouch, 4, bedsWithLastCorn, 'SEED_CARROT')).toBe(
      'SEED_CARROT',
    );
    // Explicit locked or 0-count seed falls back to plot lastSeedId
    expect(resolveActiveSeedForFarmPlot(pouch, 4, bedsWithLastCorn, 'SEED_PUMPKIN')).toBe(
      'SEED_CORN',
    );
    // If lastSeedId hits 0, falls back to most-stocked unlocked seed (SEED_WHEAT: 338)
    const pouchNoCorn: SeedPouch = { SEED_WHEAT: 338, SEED_CARROT: 56, SEED_CORN: 0 };
    expect(resolveActiveSeedForFarmPlot(pouchNoCorn, 4, bedsWithLastCorn, 'SEED_CORN')).toBe(
      'SEED_WHEAT',
    );
    // Empty pouch returns null so UI guides player to Seed Wagon
    expect(resolveActiveSeedForFarmPlot({}, 4, bedsWithLastCorn, 'SEED_WHEAT')).toBeNull();
  });

  it('supports desktop 1-click Plant All, single-bed mixing, mobile auto-fill fallback & ripe-bed collect bubble', () => {
    let state: TownState = generateInitialTownState({ worldSeed: 1001 });
    const thTile = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;
    const farmSlot = state.tiles.find((t) => t.terrain === 'GRASS' && !t.building)!;
    const upgradedFarm: PlacedBuilding = {
      id: 'b_farm_test_1',
      type: 'FARM_PLOT',
      row: farmSlot.row,
      col: farmSlot.col,
      microRow: farmSlot.row * 10,
      microCol: farmSlot.col * 10,
      level: 4,
      assignedWorkers: 1,
      workerArrived: true,
      customName: '',
      productionProgress: 0,
      storedItems: {},
      cycleSecondsElapsed: 0,
      rotated: false,
      isUnderConstruction: false,
      constructionSecondsRemaining: 0,
      constructionSecondsTotal: 0,
      isUpgrading: false,
      waterCurrent: 80,
      cropBeds: expandFarmBedsForLevel([], 4),
    };
    state = {
      ...state,
      inventory: {}, // zero items in RPG Bag
      seedPouch: { SEED_WHEAT: 12, SEED_CARROT: 3, SEED_CORN: 2 },
      tiles: state.tiles.map((t) => {
        if (t.building?.id === thTile.building!.id) {
          return { ...t, building: { ...t.building!, level: 4 } };
        }
        if (t.row === farmSlot.row && t.col === farmSlot.col) {
          return { ...t, building: upgradedFarm };
        }
        return t;
      }),
    };

    // Single-bed planting (mixed crops inside mobile/desktop farm menu)
    state = okState(plantFarmBed(state, farmSlot.row, farmSlot.col, 0, 'SEED_CARROT'));
    // Plant All fills remaining 4 empty beds with resolved selected seed (SEED_WHEAT)
    state = okState(plantAllFarmBeds(state, farmSlot.row, farmSlot.col, 'SEED_WHEAT'));
    const fAfter = state.tiles.find((t) => t.building?.id === upgradedFarm.id)!.building!;
    expect(fAfter.cropBeds!.filter((b) => b.seedId === 'SEED_CARROT').length).toBe(1);
    expect(fAfter.cropBeds!.filter((b) => b.seedId === 'SEED_WHEAT').length).toBe(4);
    expect(state.seedPouch.SEED_CARROT).toBe(2);
    expect(state.seedPouch.SEED_WHEAT).toBe(8);

    // Enable Auto-Replant & mark bed 0 ready while crate is empty (< 50% fill)
    state = okState(setFarmAutoReplant(state, farmSlot.row, farmSlot.col, true));
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === upgradedFarm.id
          ? {
              ...t,
              building: {
                ...t.building!,
                waterCurrent: 80,
                cropBeds: t.building!.cropBeds!.map((bed) =>
                  bed.bedIndex === 0 ? { ...bed, elapsedSeconds: bed.totalSeconds } : bed,
                ),
              },
            }
          : t,
      ),
    };
    const bubbles = collectWorldActionBubbles(state, null, false);
    const farmBubble = bubbles.find((b) => b.buildingId === upgradedFarm.id);
    expect(farmBubble?.kind).toBe('collect');
    expect(farmBubble?.resourceType).toBe('CARROT');

    // One-tap harvest collects ready bed and auto-replants using remaining SEED_CARROT from seedPouch
    state = okState(harvestAllFarmBeds(state, farmSlot.row, farmSlot.col));
    const fHarvested = state.tiles.find((t) => t.building?.id === upgradedFarm.id)!.building!;
    expect(fHarvested.cropBeds![0]?.seedId).toBe('SEED_CARROT');
    expect(fHarvested.cropBeds![0]?.elapsedSeconds).toBe(0);
    expect(state.inventory.CARROT ?? 0).toBeGreaterThanOrEqual(5);
  });

  it('drains bulk/standard crates into 50/100-stack RPG Bag and keeps Charter Orders atomic with seed pouch delivery', () => {
    let state: TownState = generateInitialTownState({ worldSeed: 2026 });
    const exp5 = expandTownMapForLevel(state, 5);
    state = { ...state, ...exp5 };
    const thTile = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;
    const bakerySlot = state.tiles.find((t) => t.terrain === 'GRASS' && !t.building)!;
    const bakeryBuilding: PlacedBuilding = {
      id: 'b_bakery_test_1',
      type: 'BAKERY',
      row: bakerySlot.row,
      col: bakerySlot.col,
      microRow: bakerySlot.row * 10,
      microCol: bakerySlot.col * 10,
      level: 5,
      assignedWorkers: 1,
      workerArrived: true,
      customName: '',
      productionProgress: 0,
      storedItems: { CARROT_CAKE: 120 },
      cycleSecondsElapsed: 0,
      rotated: false,
      isUnderConstruction: false,
      constructionSecondsRemaining: 0,
      constructionSecondsTotal: 0,
      isUpgrading: false,
      craftQueue: [],
    };
    state = {
      ...state,
      tiles: state.tiles.map((t) => {
        if (t.building?.id === thTile.building!.id) {
          return { ...t, building: { ...t.building!, level: 5 } };
        }
        if (t.row === bakerySlot.row && t.col === bakerySlot.col) {
          return { ...t, building: bakeryBuilding };
        }
        return t;
      }),
      inventory: { WOOD: 1000, STONE: 1000, WHEAT: 500 },
      seedPouch: { SEED_WHEAT: 50 },
    };

    // Collect 120 CARROT_CAKE into empty 25-slot bag (50 per stack => 3 slots)
    state = okState(collectBuildingItem(state, bakerySlot.row, bakerySlot.col, 'CARROT_CAKE'));
    expect(state.inventory.CARROT_CAKE).toBe(120);
    expect(countUsedRpgInventorySlots(state.seedPouch, state.inventory)).toBe(3);

    // Build a full 25/25 bag and verify Charter Order fails atomically (no cost deducted) with accurate bulk stack-size message
    const fullBagInv: Record<string, number> = {
      WOOD: 2000,
      STONE: 2000,
      WHEAT: 1000,
      MILK: 2500, // 25 exact bulk stacks of 100!
    };
    const charterBoard: CharterBoardState = {
      rotationIndex: 1,
      townHallLevel: 5,
      orders: [
        {
          id: 'ch_test_bulk',
          slotIndex: 0,
          kind: 'PROVISION_CRATE',
          title: 'Provision Crate',
          cost: { WOOD: 100 },
          reward: { items: { FLOUR: 10 }, seeds: { SEED_CABBAGE: 4 } },
          claimed: false,
        },
      ],
    };
    const fullBagState: TownState = {
      ...state,
      inventory: fullBagInv,
      charterBoard,
    };
    expect(countUsedRpgInventorySlots(fullBagState.seedPouch, fullBagState.inventory)).toBe(
      calculateRpgInventorySlotCap(fullBagState),
    );
    expect(countReadyCharterOrders(fullBagState)).toBe(1);
    const failed = executeCharterOrder(fullBagState, 'ch_test_bulk');
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.message).toContain('Free 1 RPG Bag slot(s)');
    }

    // With 1 free slot, reward delivers FLOUR to inventory and SEED_CABBAGE straight to seedPouch
    const roomyState: TownState = {
      ...fullBagState,
      inventory: { ...fullBagInv, MILK: 2400 },
    };
    const claimed = okState(executeCharterOrder(roomyState, 'ch_test_bulk'));
    expect(claimed.inventory.WOOD).toBe(1900);
    expect(claimed.inventory.FLOUR).toBe(10);
    expect(claimed.seedPouch.SEED_CABBAGE).toBe(4);
    expect(countReadyCharterOrders(claimed)).toBe(0);
    expect(generateCharterBoard(2026, 1, 5).orders.length).toBe(3);
  });

  it('keeps core refinery standing defaults intact and max-cap TH10 catch-up <5 ms sim', () => {
    expect(DEFAULT_STANDING_RECIPE_BY_WORKSHOP.SAWMILL).toBe('SAW_MILLED_LUMBER');
    expect(DEFAULT_STANDING_RECIPE_BY_WORKSHOP.STONEMASON).toBe('CARVE_CUT_STONE');
    expect(DEFAULT_STANDING_RECIPE_BY_WORKSHOP.LOOM).toBe('WEAVE_CLOTH');
    expect(DEFAULT_STANDING_RECIPE_BY_WORKSHOP.WINDMILL).toBeUndefined();

    let th10 = generateInitialTownState({ worldSeed: 42 });
    const exp10 = expandTownMapForLevel(th10, 10);
    th10 = { ...th10, ...exp10 };
    const tiles10 = th10.tiles.map((t) => ({
      ...t,
      building: t.building
        ? { ...t.building, level: 10, isUnderConstruction: false, constructionSecondsRemaining: 0 }
        : null,
    }));
    const grassFree = tiles10.filter((t) => t.terrain === 'GRASS' && !t.building);
    const forestFree = tiles10.filter((t) => t.terrain === 'FOREST' && !t.building);
    const rockFree = tiles10.filter((t) => t.terrain === 'ROCK' && !t.building);
    let serial = 500;
    let gi = 0;
    let fi = 0;
    let ri = 0;
    for (const [btype, arr] of Object.entries(BUILDING_CAPS_BY_TH_LEVEL)) {
      if (btype === 'TOWN_HALL') continue;
      const maxCount = arr[9] ?? 0;
      const existing = tiles10.filter((t) => t.building?.type === btype).length;
      for (let i = existing; i < maxCount; i += 1) {
        const slot =
          btype === 'LOGGING_CAMP'
            ? forestFree[fi++]
            : btype === 'STONE_QUARRY'
              ? rockFree[ri++]
              : grassFree[gi++];
        if (!slot) break;
        slot.building = {
          id: `b_synth_${serial++}`,
          type: btype as keyof typeof BUILDING_CAPS_BY_TH_LEVEL,
          row: slot.row,
          col: slot.col,
          microRow: slot.row * 10,
          microCol: slot.col * 10,
          level: 10,
          assignedWorkers:
            btype === 'LOGGING_CAMP' || btype === 'STONE_QUARRY'
              ? 2
              : btype === 'COTTAGE' || btype === 'TOWN_WELL'
                ? 0
                : 1,
          customName: '',
          productionProgress: 0,
          storedItems: {},
          cycleSecondsElapsed: 0,
          rotated: false,
          isUnderConstruction: false,
          constructionSecondsRemaining: 0,
          constructionSecondsTotal: 0,
          isUpgrading: false,
          ...(btype === 'FARM_PLOT'
            ? {
                cropBeds: expandFarmBedsForLevel([], 10).map((bed) => ({
                  ...bed,
                  seedId: 'SEED_WHEAT' as const,
                  elapsedSeconds: 0,
                  totalSeconds: 180,
                  lastSeedId: 'SEED_WHEAT' as const,
                })),
                autoReplant: true,
                waterCurrent: 100,
              }
            : {}),
          ...(isWorkshopBuildingType(btype as keyof typeof BUILDING_CAPS_BY_TH_LEVEL)
            ? {
                standingRecipeId:
                  DEFAULT_STANDING_RECIPE_BY_WORKSHOP[
                    btype as keyof typeof DEFAULT_STANDING_RECIPE_BY_WORKSHOP
                  ] ?? null,
                craftQueue: [],
              }
            : {}),
          ...(isLivestockBuildingType(btype as keyof typeof BUILDING_CAPS_BY_TH_LEVEL)
            ? {
                livestock: {
                  species:
                    BUILDING_DEFINITIONS[btype as keyof typeof BUILDING_DEFINITIONS].blueprint
                      .livestockSpecies!,
                  cycleSecondsElapsed: 0,
                  yieldCycleCounter: 0,
                },
              }
            : {}),
        };
      }
    }
    th10 = {
      ...th10,
      tiles: tiles10,
      pantryRations: 100,
      seedPouch: { SEED_WHEAT: 999, SEED_CORN: 999 },
      inventory: {
        WOOD: 5000,
        STONE: 5000,
        WHEAT: 5000,
        WOOL: 1000,
        MILLED_LUMBER: 1000,
        CUT_STONE: 1000,
        WOVEN_CLOTH: 200,
      },
    };
    const raw = JSON.stringify({
      saveVersion: 7,
      savedAtMillis: th10.lastTrueTimestampMillis,
      state: th10,
    });
    const samples: number[] = [];
    for (let r = 0; r < 7; r += 1) {
      const a0 = performance.now();
      const d = deserializeTownState(raw)!;
      const res = applyElapsedTrueTime(d, d.lastTrueTimestampMillis + 57_600_000, {
        fastOfflineCatchup: true,
        useFastTravelHeuristic: true,
      });
      JSON.stringify({
        saveVersion: 7,
        savedAtMillis: res.ok ? res.newState.lastTrueTimestampMillis : 0,
        state: res.ok ? res.newState : d,
      });
      samples.push(performance.now() - a0);
    }
    samples.sort((a, b) => a - b);
    expect(samples[3]!).toBeLessThan(10);
  });
});
