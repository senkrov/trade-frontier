import { describe, expect, it } from 'vitest';
import {
  ALL_CORE_MATERIAL_IDS,
  ALL_DEV_PRESET_NAMES,
  BUILDING_DEFINITIONS,
  EXCHANGE_UNLOCK_TH_LEVEL,
  ITEM_DEFINITIONS,
  LIVESTOCK_SPECS,
  MAX_RPG_INVENTORY_SLOTS,
  MAX_TH_RPG_INVENTORY_SLOTS,
  PATH_DEFINITIONS,
  POND_FISHING_UNLOCK_TH_LEVEL,
  SEED_DEFINITIONS,
  STARTING_SEED_POUCH,
  SUBDIVISIONS_PER_PLOT,
  WORKSHOP_RECIPES,
  applyDevFinishTimers,
  applyElapsedTrueTime,
  assignWorkers,
  buildRpgInventorySlots,
  buildingFootprintHeight,
  buildingFootprintWidth,
  buildingStorageFillRatio,
  calculateCoreMaterialCaps,
  calculateRpgInventorySlotCap,
  computeTh1HomesteadGuide,
  confirmBuildPlacement,
  countUsedRpgInventorySlots,
  createDevPresetTownState,
  describeNextTownHallUnlocks,
  deserializeTownState,
  fillActiveProducersDev,
  getItemCount,
  getTownHallLevel,
  isBuildingOperational,
  isBuildingStorageFull,
  isCollectibleBuildingType,
  isItemUnlockedForTownHall,
  isSeedUnlockedForTownHall,
  nextRpgInventorySlotUnlockForTownHall,
  plantFarmBed,
  queueWorkshopRecipe,
  refreshTravelingMerchantDev,
  rpgInventorySlotCapForTownHall,
  serializeTownState,
  setTownHallLevelDev,
  type TownState,
} from '../../src/core';

function assertZeroBuildingOverlapsAndValidBounds(state: TownState, label: string): void {
  const occupied = new Map<string, string>();
  const pondCells = new Set<string>();
  for (const pond of state.ponds) {
    for (const c of pond.cells) {
      pondCells.add(`${c.row},${c.col}`);
    }
  }

  for (const tile of state.tiles) {
    const b = tile.building;
    if (!b) continue;
    const fw = buildingFootprintWidth(b);
    const fh = buildingFootprintHeight(b);
    for (let r = b.microRow; r < b.microRow + fh; r += 1) {
      for (let c = b.microCol; c < b.microCol + fw; c += 1) {
        const key = `${r},${c}`;
        expect(
          occupied.has(key),
          `${label}: building ${b.id} (${b.type}) overlaps ${occupied.get(key)} at (${r},${c})`,
        ).toBe(false);
        occupied.set(key, `${b.id}(${b.type})`);
        expect(
          pondCells.has(key),
          `${label}: building ${b.id} (${b.type}) overlaps pond at (${r},${c})`,
        ).toBe(false);
      }
    }
  }

  for (const tree of state.wildTrees) {
    for (let r = tree.microRow; r < tree.microRow + 2; r += 1) {
      for (let c = tree.microCol; c < tree.microCol + 2; c += 1) {
        expect(
          occupied.has(`${r},${c}`),
          `${label}: wildTree ${tree.id} overlaps building at (${r},${c})`,
        ).toBe(false);
      }
    }
  }
}

describe('Pure TH1–TH10 Progression Authority, Next-TH Unlocks & Playtest Dev Presets', () => {
  it('verifies the approved TH1–TH10 unlock table, starter 5 Wheat Seeds, Exchange TH2, Fishing TH3 & RPG Bag checkpoints (8..25)', () => {
    expect(STARTING_SEED_POUCH).toEqual({ SEED_WHEAT: 5 });
    expect(EXCHANGE_UNLOCK_TH_LEVEL).toBe(2);
    expect(POND_FISHING_UNLOCK_TH_LEVEL).toBe(3);
    expect(ITEM_DEFINITIONS.FISH.unlockTownHallLevel).toBe(3);
    expect(MAX_TH_RPG_INVENTORY_SLOTS).toBe(30);
    expect(MAX_RPG_INVENTORY_SLOTS).toBe(54);

    // Buildings by Town Hall tier
    expect(BUILDING_DEFINITIONS.TOWN_HALL.unlockTownHallLevel).toBe(1);
    expect(BUILDING_DEFINITIONS.COTTAGE.unlockTownHallLevel).toBe(1);
    expect(BUILDING_DEFINITIONS.FARM_PLOT.unlockTownHallLevel).toBe(1);
    expect(BUILDING_DEFINITIONS.LOGGING_CAMP.unlockTownHallLevel).toBe(1);
    expect(BUILDING_DEFINITIONS.STONE_QUARRY.unlockTownHallLevel).toBe(1);
    expect(BUILDING_DEFINITIONS.WINDMILL.unlockTownHallLevel).toBe(1);
    expect(BUILDING_DEFINITIONS.BAKERY.unlockTownHallLevel).toBe(1);

    expect(BUILDING_DEFINITIONS.SAWMILL.unlockTownHallLevel).toBe(2);

    expect(BUILDING_DEFINITIONS.WOOD_STORAGE.unlockTownHallLevel).toBe(3);
    expect(BUILDING_DEFINITIONS.STONE_STORAGE.unlockTownHallLevel).toBe(3);
    expect(BUILDING_DEFINITIONS.GRANARY_BARN.unlockTownHallLevel).toBe(3);
    expect(BUILDING_DEFINITIONS.CHICKEN_COOP.unlockTownHallLevel).toBe(3);
    expect(BUILDING_DEFINITIONS.SHEEP_PASTURE.unlockTownHallLevel).toBe(3);

    expect(BUILDING_DEFINITIONS.STONEMASON.unlockTownHallLevel).toBe(4);
    expect(BUILDING_DEFINITIONS.LOOM.unlockTownHallLevel).toBe(4);
    expect(BUILDING_DEFINITIONS.COW_PASTURE.unlockTownHallLevel).toBe(5);
    expect(BUILDING_DEFINITIONS.DAIRY.unlockTownHallLevel).toBe(5);
    expect(BUILDING_DEFINITIONS.SMOKEHOUSE.unlockTownHallLevel).toBe(5);
    expect(BUILDING_DEFINITIONS.PIG_PEN.unlockTownHallLevel).toBe(7);

    // Paths & Decor by Town Hall tier
    expect(PATH_DEFINITIONS.DIRT_PATH.unlockTownHallLevel).toBe(1);
    expect(PATH_DEFINITIONS.WOOD_FENCE.unlockTownHallLevel).toBe(1);
    expect(PATH_DEFINITIONS.WOOD_GATE.unlockTownHallLevel).toBe(1);
    expect(PATH_DEFINITIONS.WOOD_TORCH.unlockTownHallLevel).toBe(2);
    expect(PATH_DEFINITIONS.TRIMMED_HEDGE.unlockTownHallLevel).toBe(3);
    expect(PATH_DEFINITIONS.STONE_WALL.unlockTownHallLevel).toBe(3);
    expect(PATH_DEFINITIONS.STONE_GATE.unlockTownHallLevel).toBe(3);
    expect(PATH_DEFINITIONS.COBBLE_PATH.unlockTownHallLevel).toBe(4);
    expect(PATH_DEFINITIONS.WOOD_BENCH.unlockTownHallLevel).toBe(5);
    expect(PATH_DEFINITIONS.STONE_ARCH_GATE.unlockTownHallLevel).toBe(5);
    expect(PATH_DEFINITIONS.STREET_LAMP.unlockTownHallLevel).toBe(6);

    // Seeds & Livestock by Town Hall tier
    expect(SEED_DEFINITIONS.SEED_WHEAT.unlockTownHallLevel).toBe(1);
    expect(SEED_DEFINITIONS.SEED_CORN.unlockTownHallLevel).toBe(2);
    expect(SEED_DEFINITIONS.SEED_CARROT.unlockTownHallLevel).toBe(3);
    expect(SEED_DEFINITIONS.SEED_POTATO.unlockTownHallLevel).toBe(4);
    expect(SEED_DEFINITIONS.SEED_CABBAGE.unlockTownHallLevel).toBe(5);
    expect(SEED_DEFINITIONS.SEED_PUMPKIN.unlockTownHallLevel).toBe(6);

    expect(LIVESTOCK_SPECS.CHICKEN.unlockTownHallLevel).toBe(3);
    expect(LIVESTOCK_SPECS.SHEEP.unlockTownHallLevel).toBe(3);
    expect(LIVESTOCK_SPECS.COW.unlockTownHallLevel).toBe(5);
    expect(LIVESTOCK_SPECS.PIG.unlockTownHallLevel).toBe(7);

    expect(isSeedUnlockedForTownHall('SEED_WHEAT', 1)).toBe(true);
    expect(isSeedUnlockedForTownHall('SEED_CORN', 1)).toBe(false);
    expect(isSeedUnlockedForTownHall('SEED_CORN', 2)).toBe(true);
    expect(isSeedUnlockedForTownHall('SEED_CARROT', 2)).toBe(false);
    expect(isSeedUnlockedForTownHall('SEED_CARROT', 3)).toBe(true);
    expect(isItemUnlockedForTownHall('MILLED_LUMBER', 1)).toBe(false);
    expect(isItemUnlockedForTownHall('MILLED_LUMBER', 2)).toBe(true);
    expect(isItemUnlockedForTownHall('WOOL', 2)).toBe(false);
    expect(isItemUnlockedForTownHall('WOOL', 3)).toBe(true);
    expect(isItemUnlockedForTownHall('FISH', 2)).toBe(false);
    expect(isItemUnlockedForTownHall('FISH', 3)).toBe(true);
    expect(isItemUnlockedForTownHall('CUT_STONE', 3)).toBe(false);
    expect(isItemUnlockedForTownHall('CUT_STONE', 4)).toBe(true);

    // Windmill feed conversion: 2 WHEAT -> 3 ANIMAL_FEED at TH3 (alongside Chicken Coop)
    expect(WORKSHOP_RECIPES.MILL_FEED_CARROT.unlockTownHallLevel).toBe(3);
    expect(WORKSHOP_RECIPES.MILL_FEED_CARROT.inputs).toEqual({ WHEAT: 2 });
    expect(WORKSHOP_RECIPES.MILL_FEED_CARROT.baseOutputQty).toBe(3);

    // RPG Bag Slot checkpoints: TH1=12..TH10=30 (+2 per TH)
    expect(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((th) => rpgInventorySlotCapForTownHall(th)),
    ).toEqual([12, 14, 16, 18, 20, 22, 24, 26, 28, 30]);
    expect(nextRpgInventorySlotUnlockForTownHall(5)).toMatchObject({
      townHallLevel: 6,
      slots: 22,
    });
    expect(nextRpgInventorySlotUnlockForTownHall(7)).toMatchObject({
      townHallLevel: 8,
      slots: 26,
    });
    expect(nextRpgInventorySlotUnlockForTownHall(9)).toMatchObject({
      townHallLevel: 10,
      slots: 30,
    });
    expect(nextRpgInventorySlotUnlockForTownHall(10)).toBeNull();

    const slotsTh3 = buildRpgInventorySlots({ BREAD: 5 }, { SEED_WHEAT: 8, SEED_POTATO: 4 }, 3);
    expect(slotsTh3).toHaveLength(30);
    expect(slotsTh3.filter((s) => s.kind !== 'locked')).toHaveLength(16);
    expect(slotsTh3[16]).toMatchObject({
      slotIndex: 16,
      kind: 'locked',
      unlockTownHallLevel: 4,
    });
    expect(slotsTh3[22]).toMatchObject({
      slotIndex: 22,
      kind: 'locked',
      unlockTownHallLevel: 7,
    });
    expect(slotsTh3[26]).toMatchObject({
      slotIndex: 26,
      kind: 'locked',
      unlockTownHallLevel: 9,
    });
    expect(slotsTh3[29]).toMatchObject({
      slotIndex: 29,
      kind: 'locked',
      unlockTownHallLevel: 10,
    });
  });

  it('produces rich Next Town Hall Unlock summaries via describeNextTownHallUnlocks(1..10)', () => {
    const th1To2 = describeNextTownHallUnlocks(1);
    expect(th1To2.nextTownHallLevel).toBe(2);
    expect(th1To2.buildings).toContain('Sawmill');
    expect(th1To2.buildings).not.toContain('Chicken Coop');
    expect(th1To2.buildings).not.toContain('Wood Yard');
    expect(th1To2.seedsAndLivestock.some((s) => s.includes('Corn'))).toBe(true);
    expect(th1To2.recipesAndFeatures).toContain('Barter Exchange');
    expect(th1To2.bagSlotsDelta).toBe('+2 Bag Slots (12 → 14)');

    const th2To3 = describeNextTownHallUnlocks(2);
    expect(th2To3.nextTownHallLevel).toBe(3);
    expect(th2To3.buildings).toContain('Chicken Coop');
    expect(th2To3.buildings).toContain('Wood Yard');
    expect(th2To3.buildings).toContain('Stone Yard');
    expect(th2To3.buildings).toContain('Granary & Barn');
    expect(th2To3.buildings).toContain('Sheep Pasture');
    expect(th2To3.recipesAndFeatures).toContain('Pond Fishing');
    expect(th2To3.bagSlotsDelta).toBe('+2 Bag Slots (14 → 16)');

    const th3To4 = describeNextTownHallUnlocks(3);
    expect(th3To4.nextTownHallLevel).toBe(4);
    expect(th3To4.buildings).toContain('Stonemason');
    expect(th3To4.buildings).toContain('Loom');

    const th6To7 = describeNextTownHallUnlocks(6);
    expect(th6To7.nextTownHallLevel).toBe(7);
    expect(th6To7.buildings).toContain('Pig Pen');
    expect(th6To7.bagSlotsDelta).toBe('+2 Bag Slots (22 → 24)');

    const th7To8 = describeNextTownHallUnlocks(7);
    expect(th7To8.nextTownHallLevel).toBe(8);
    expect(th7To8.bagSlotsDelta).toBe('+2 Bag Slots (24 → 26)');

    const th8To9 = describeNextTownHallUnlocks(8);
    expect(th8To9.nextTownHallLevel).toBe(9);
    expect(th8To9.bagSlotsDelta).toBe('+2 Bag Slots (26 → 28)');

    const th9To10 = describeNextTownHallUnlocks(9);
    expect(th9To10.nextTownHallLevel).toBe(10);
    expect(th9To10.bagSlotsDelta).toBe('+2 Bag Slots (28 → 30)');

    expect(describeNextTownHallUnlocks(10)).toEqual({
      nextTownHallLevel: null,
      buildings: [],
      seedsAndLivestock: [],
      recipesAndFeatures: [],
      bagSlotsDelta: null,
    });
  });

  it('builds fresh_th1, homestead_th3, and artisan_th5 presets with 0 building overlaps, valid caps, and lossless serialization', () => {
    const nowMs = 1_770_000_000_000;

    for (const preset of ALL_DEV_PRESET_NAMES) {
      for (const seed of [undefined, 11_111, 42_424, 98_765] as const) {
        const state = createDevPresetTownState(preset, nowMs, seed);
        const label = `${preset}(seed=${seed ?? 'default'})`;
        assertZeroBuildingOverlapsAndValidBounds(state, label);

        const expectedTh =
          preset === 'artisan_th5' ? 5 : preset === 'homestead_th3' ? 3 : 1;
        expect(getTownHallLevel(state), label).toBe(expectedTh);
        expect(state.travelingMerchant, label).not.toBeNull();
        expect(state.travelingMerchant!.offers).toHaveLength(3);
        expect(state.travelingMerchant!.offers.every((o) => o.receiveIsSeed)).toBe(true);

        // Verify RPG Bag slots & Core Material unit caps are respected
        expect(
          countUsedRpgInventorySlots(state.seedPouch, state.inventory),
          `${label} RPG bag slots`,
        ).toBeLessThanOrEqual(calculateRpgInventorySlotCap(state));

        const materialCaps = calculateCoreMaterialCaps(state);
        for (const matId of ALL_CORE_MATERIAL_IDS) {
          expect(
            getItemCount(state.inventory, matId),
            `${label} ${matId} <= cap`,
          ).toBeLessThanOrEqual(materialCaps[matId]);
        }

        if (preset === 'homestead_th3') {
          const types = new Set(
            state.tiles.filter((t) => t.building).map((t) => t.building!.type),
          );
          for (const req of [
            'TOWN_HALL',
            'COTTAGE',
            'LOGGING_CAMP',
            'STONE_QUARRY',
            'FARM_PLOT',
            'WINDMILL',
            'BAKERY',
            'CHICKEN_COOP',
            'SHEEP_PASTURE',
            'WOOD_STORAGE',
            'STONE_STORAGE',
            'GRANARY_BARN',
          ] as const) {
            expect(types.has(req), `${label} has ${req}`).toBe(true);
          }
          expect(types.has('STONEMASON'), `${label} has no TH4 STONEMASON`).toBe(false);
          const farms = state.tiles
            .filter((t) => t.building?.type === 'FARM_PLOT')
            .map((t) => t.building!);
          expect(farms.some((f) => f.cropBeds?.some((b) => b.seedId !== null))).toBe(true);
          expect(farms.some((f) => f.cropBeds?.some((b) => b.seedId === null))).toBe(true);
        }

        if (preset === 'artisan_th5') {
          const types = new Set(
            state.tiles.filter((t) => t.building).map((t) => t.building!.type),
          );
          for (const req of [
            'SAWMILL',
            'STONEMASON',
            'LOOM',
            'COW_PASTURE',
            'DAIRY',
            'SMOKEHOUSE',
          ] as const) {
            expect(types.has(req), `${label} has ${req}`).toBe(true);
          }
          expect(Object.values(state.paths)).toContain('COBBLE_PATH');
        }

        // Round-trip persistence & live simulation step
        const raw = serializeTownState(state, nowMs);
        const restored = deserializeTownState(raw);
        expect(restored, `${label} deserialize`).not.toBeNull();
        expect(getTownHallLevel(restored!)).toBe(expectedTh);

        const stepped = applyElapsedTrueTime(restored!, nowMs + 300_000);
        expect(stepped.ok, `${label} 5m simulation step`).toBe(true);
      }
    }
  }, 15_000);

  it('supports setTownHallLevelDev (1..10), refreshTravelingMerchantDev (night->day + fresh batch), and fillActiveProducersDev (50% / 75% / 100%)', () => {
    const base = createDevPresetTownState('homestead_th3', 1_770_000_000_000, 33_333);

    // 1. setTownHallLevelDev expands map cleanly from TH3 -> TH6 with 0 overlaps
    const atTh6 = setTownHallLevelDev(base, 6);
    expect(getTownHallLevel(atTh6)).toBe(6);
    assertZeroBuildingOverlapsAndValidBounds(atTh6, 'setTownHallLevelDev(3->6)');

    // 2. refreshTravelingMerchantDev wakes night clock to daytime and rolls consecutive fresh batches
    const nightState: TownState = {
      ...atTh6,
      worldClockSeconds: 2_100,
      travelingMerchant: null,
    };
    const refreshed1 = refreshTravelingMerchantDev(nightState);
    expect(refreshed1.worldClockSeconds).toBeLessThan(1_800);
    expect(refreshed1.travelingMerchant).not.toBeNull();
    const refreshed2 = refreshTravelingMerchantDev(refreshed1);
    expect(refreshed2.travelingMerchant!.batchSerial).toBe(
      refreshed1.travelingMerchant!.batchSerial + 1,
    );

    // 3. fillActiveProducersDev hits exact 50%, 75%, and 100% bubble thresholds across every operational producer in artisan_th5!
    const artisan = createDevPresetTownState('artisan_th5', 1_770_000_000_000, 55_555);
    const filled50 = fillActiveProducersDev(artisan, 0.5);
    const filled75 = fillActiveProducersDev(artisan, 0.75);
    const filled100 = fillActiveProducersDev(artisan, 1.0);
    const cleared0 = fillActiveProducersDev(filled100, 0);

    const producersOf = (st: TownState) =>
      st.tiles
        .map((t) => t.building)
        .filter(
          (b): b is NonNullable<typeof b> =>
            Boolean(b && isCollectibleBuildingType(b.type) && isBuildingOperational(b)),
        );

    expect(producersOf(artisan).length).toBeGreaterThanOrEqual(12);

    for (const b of producersOf(filled50)) {
      const ratio = buildingStorageFillRatio(b);
      expect(ratio, `${b.type} at 0.5`).toBeGreaterThanOrEqual(0.5);
      expect(ratio, `${b.type} at 0.5 < 0.75`).toBeLessThan(0.75);
    }
    for (const b of producersOf(filled75)) {
      const ratio = buildingStorageFillRatio(b);
      expect(ratio, `${b.type} at 0.75`).toBeGreaterThanOrEqual(0.75);
      expect(ratio, `${b.type} at 0.75 < 1.0`).toBeLessThan(1.0);
    }
    for (const b of producersOf(filled100)) {
      expect(isBuildingStorageFull(b), `${b.type} at 1.0 full`).toBe(true);
      expect(buildingStorageFillRatio(b), `${b.type} at 1.0 ratio`).toBe(1);
    }
    for (const b of producersOf(cleared0)) {
      expect(buildingStorageFillRatio(b), `${b.type} at 0`).toBe(0);
    }
  });

  it('guides a fresh TH1 town through all 7 Frontier Guide steps and retires permanently at TH2+', () => {
    let st = createDevPresetTownState('fresh_th1', 1_770_000_000_000, 12_345);
    st = {
      ...st,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      inventory: { ...st.inventory, WOOD: 2_000, STONE: 2_000, FLOUR: 10 },
    };

    const fin = (s: TownState): TownState => {
      const r = applyDevFinishTimers(s, 'BUILDS');
      return r.ok ? r.newState : s;
    };
    const placeFree = (
      s: TownState,
      type: 'COTTAGE' | 'FARM_PLOT' | 'WINDMILL' | 'BAKERY',
    ): TownState => {
      for (let r = 18; r <= 50; r += 2) {
        for (let c = 18; c <= 50; c += 2) {
          const res = confirmBuildPlacement(s, type, r, c);
          if (res.ok) return fin(res.newState);
        }
      }
      throw new Error(`Could not place ${type}`);
    };

    // Step 1/7: Build 1st Cottage -> Build Farm Plot -> Assign Farmer -> Plant Wheat Seeds
    let g = computeTh1HomesteadGuide(st)!;
    expect(g).not.toBeNull();
    expect(g.totalSteps).toBe(7);
    expect(g.stepNumber).toBe(1);
    expect(g.dialogue.length).toBeGreaterThan(10);
    expect(g.ctaLabel.length).toBeGreaterThan(2);
    if (!st.tiles.some((t) => t.building?.type === 'COTTAGE')) {
      expect(g.title).toContain('Build a Cottage');
      st = placeFree(st, 'COTTAGE');
      g = computeTh1HomesteadGuide(st)!;
    }
    if (!st.tiles.some((t) => t.building?.type === 'FARM_PLOT')) {
      expect(g.title).toContain('Build a Farm Plot');
      st = placeFree(st, 'FARM_PLOT');
      g = computeTh1HomesteadGuide(st)!;
    }

    const farmTile = st.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    if (farmTile.building!.assignedWorkers === 0) {
      expect(g.stepNumber).toBe(1);
      expect(g.title).toContain('Assign a Farmer');
      const awFarm = assignWorkers(st, farmTile.row, farmTile.col, 1);
      expect(awFarm.ok).toBe(true);
      if (awFarm.ok) st = awFarm.newState;
      g = computeTh1HomesteadGuide(st)!;
    }

    expect(g.stepNumber).toBe(1);
    expect(g.title).toContain('Plant Wheat Seeds');

    // Plant bed 0 -> advances to Step 2/7 (Build & Staff BOTH Logging Camp and Stone Quarry)
    const pl = plantFarmBed(st, farmTile.row, farmTile.col, 0, 'SEED_WHEAT');
    expect(pl.ok).toBe(true);
    if (pl.ok) st = pl.newState;

    g = computeTh1HomesteadGuide(st)!;
    expect(g.stepNumber).toBe(2);
    expect(g.title).toContain('Logging Camp');
    expect(g.action.kind).toBe('focus_rim_plot');
    if (g.action.kind === 'focus_rim_plot') {
      const rimAction = g.action;
      expect(rimAction.terrain).toBe('FOREST');
      const targetTile = st.tiles.find(
        (t) => t.row === rimAction.row && t.col === rimAction.col,
      );
      expect(targetTile?.terrain).toBe('FOREST');
      expect(targetTile?.building).toBeNull();
    }

    const forestRim = st.tiles.find(
      (t) =>
        t.terrain === 'FOREST' &&
        !t.building &&
        confirmBuildPlacement(
          st,
          'LOGGING_CAMP',
          t.row * SUBDIVISIONS_PER_PLOT,
          t.col * SUBDIVISIONS_PER_PLOT,
        ).ok,
    )!;
    expect(forestRim).toBeDefined();
    const lc = confirmBuildPlacement(
      st,
      'LOGGING_CAMP',
      forestRim.row * SUBDIVISIONS_PER_PLOT,
      forestRim.col * SUBDIVISIONS_PER_PLOT,
    );
    expect(lc.ok).toBe(true);
    if (lc.ok) st = fin(lc.newState);

    g = computeTh1HomesteadGuide(st)!;
    expect(g.stepNumber).toBe(2);
    expect(g.title).toContain('Stone Quarry');
    expect(g.action.kind).toBe('focus_rim_plot');
    if (g.action.kind === 'focus_rim_plot') {
      const rimAction = g.action;
      expect(rimAction.terrain).toBe('ROCK');
      const targetTile = st.tiles.find(
        (t) => t.row === rimAction.row && t.col === rimAction.col,
      );
      expect(targetTile?.terrain).toBe('ROCK');
      expect(targetTile?.building).toBeNull();
    }

    const rockRim = st.tiles.find(
      (t) =>
        t.terrain === 'ROCK' &&
        !t.building &&
        confirmBuildPlacement(
          st,
          'STONE_QUARRY',
          t.row * SUBDIVISIONS_PER_PLOT,
          t.col * SUBDIVISIONS_PER_PLOT,
        ).ok,
    )!;
    expect(rockRim).toBeDefined();
    const sq = confirmBuildPlacement(
      st,
      'STONE_QUARRY',
      rockRim.row * SUBDIVISIONS_PER_PLOT,
      rockRim.col * SUBDIVISIONS_PER_PLOT,
    );
    expect(sq.ok).toBe(true);
    if (sq.ok) st = fin(sq.newState);

    const awCamp = assignWorkers(st, forestRim.row, forestRim.col, 1);
    if (awCamp.ok) st = awCamp.newState;
    const awQuarry = assignWorkers(st, rockRim.row, rockRim.col, 1);
    if (awQuarry.ok) st = awQuarry.newState;

    // Step 3/7: Expand housing to 3/3 Cottages (grant enough materials & Wheat; guide prompts freeing 1 builder while all 3 villagers work)
    g = computeTh1HomesteadGuide(st)!;
    expect(g.stepNumber).toBe(3);
    st = {
      ...st,
      inventory: {
        ...st.inventory,
        WOOD: 200,
        STONE: 150,
        WHEAT: 60,
      },
    };
    const gNeedBuilder = computeTh1HomesteadGuide(st)!;
    expect(gNeedBuilder.stepNumber).toBe(3);
    expect(gNeedBuilder.title).toContain('Free 1 Idle Builder');
    expect(gNeedBuilder.action.kind).toBe('focus_building');
    const freeForCot2 = assignWorkers(st, rockRim.row, rockRim.col, -1);
    expect(freeForCot2.ok).toBe(true);
    if (freeForCot2.ok) st = freeForCot2.newState;
    st = placeFree(st, 'COTTAGE');
    const restaffQuarry = assignWorkers(st, rockRim.row, rockRim.col, 1);
    expect(restaffQuarry.ok).toBe(true);
    if (restaffQuarry.ok) st = restaffQuarry.newState;
    st = placeFree(st, 'COTTAGE');

    // Step 4/7: Build Windmill, staff Miller & queue Flour
    g = computeTh1HomesteadGuide(st)!;
    expect(g.stepNumber).toBe(4);
    expect(g.title).toContain('Windmill');
    st = placeFree(st, 'WINDMILL');
    const windmillTile = st.tiles.find((t) => t.building?.type === 'WINDMILL')!;
    const awMill = assignWorkers(st, windmillTile.row, windmillTile.col, 1);
    expect(awMill.ok).toBe(true);
    if (awMill.ok) st = awMill.newState;
    const qm = queueWorkshopRecipe(st, windmillTile.row, windmillTile.col, 'MILL_FLOUR');
    expect(qm.ok).toBe(true);
    if (qm.ok) st = qm.newState;

    // Step 5/7: Build Bakery, staff 5th villager & bake Country Bread
    g = computeTh1HomesteadGuide(st)!;
    expect(g.stepNumber).toBe(5);
    expect(g.title).toContain('Bakery');
    st = placeFree(st, 'BAKERY');
    const bakeryTile = st.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const awBakery = assignWorkers(st, bakeryTile.row, bakeryTile.col, 1);
    expect(awBakery.ok).toBe(true);
    if (awBakery.ok) st = awBakery.newState;
    const qb = queueWorkshopRecipe(st, bakeryTile.row, bakeryTile.col, 'BAKE_BREAD');
    expect(qb.ok).toBe(true);
    if (qb.ok) st = qb.newState;

    // Step 6/7: Daytime Traveling Cart (or Step 7/7 Stockpile / Free Builder / Upgrade TH Lv.2)
    g = computeTh1HomesteadGuide(st)!;
    expect(g.stepNumber).toBeGreaterThanOrEqual(6);

    // Clear starter Cart -> verify Step 7/7 Stockpile -> Free 1 Builder -> Upgrade TH Lv.2
    const noCart = { ...st, travelingMerchant: null };
    const gStock = computeTh1HomesteadGuide(noCart)!;
    expect(gStock.stepNumber).toBe(7);
    expect(gStock.title).toContain('Stockpile');

    const richAllBusy: TownState = {
      ...noCart,
      inventory: { ...noCart.inventory, WOOD: 400, STONE: 300, WHEAT: 100 },
    };
    const gFreeBuilder = computeTh1HomesteadGuide(richAllBusy)!;
    expect(gFreeBuilder.stepNumber).toBe(7);
    expect(gFreeBuilder.title).toContain('Free 1 Idle Builder');

    const freedRes = assignWorkers(richAllBusy, bakeryTile.row, bakeryTile.col, -1);
    expect(freedRes.ok).toBe(true);
    if (freedRes.ok) {
      const gReady = computeTh1HomesteadGuide(freedRes.newState)!;
      expect(gReady.stepNumber).toBe(7);
      expect(gReady.title).toContain('Upgrade Town Hall');
    }

    // Reaching TH2+ permanently retires the guide (`null`)
    const th2 = setTownHallLevelDev(st, 2);
    expect(computeTh1HomesteadGuide(th2)).toBeNull();
    expect(computeTh1HomesteadGuide(createDevPresetTownState('homestead_th3', 1_770_000_000_000))).toBeNull();
  });
});
