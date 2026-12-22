import { describe, expect, it } from 'vitest';
import {
  CURRENT_SAVE_VERSION,
  applyDevFinishTimers,
  applyElapsedTrueTime,
  assignWorkers,
  buyLivestockAnimal,
  confirmBuildPlacement,
  describeBuildingUpgrade,
  describeCottageInspector,
  describeGroundObstacleClearing,
  describeNextTownHallUnlocks,
  describePondClearing,
  describeWildTreeClearing,
  deserializeTownState,
  formatCountdownSeconds,
  generateInitialTownState,
  isOpenMeadowCell,
  placeTileItem,
  plantFarmBed,
  queueWorkshopRecipe,
  serializeTownState,
  setTownHallLevelDev,
  upgradeBuilding,
  type EngineActionResult,
  type TownState,
} from '../../src/core';

function okState(res: EngineActionResult): TownState {
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(`${res.code}: ${res.message}`);
  return res.newState;
}

describe('v1.0 SaveEnvelope Persistence (saveVersion 5) & Side Inspector Helpers', () => {
  it('round-trips complete saveVersion: 5 state including farm beds, livestock, workshop queues, seeds, Traveling Cart & ponds', () => {
    let state: TownState = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 8888,
        populateWilderness: true,
        initialTrueTimestampMillis: 1_700_000_000_000,
      }),
      3,
    );
    state = {
      ...state,
      pantryRations: 85,
      inventory: {
        WOOD: 400,
        STONE: 400,
        WHEAT: 60,
        FLOUR: 40,
        ANIMAL_FEED: 40,
        MILLED_LUMBER: 80,
        CUT_STONE: 80,
      },
      seedPouch: { SEED_WHEAT: 12, SEED_CARROT: 6 },
      wildTrees: state.wildTrees.slice(0, 3),
      groundObstacles: state.groundObstacles.slice(0, 3),
    };

    const placeFree = (type: 'COTTAGE' | 'FARM_PLOT' | 'CHICKEN_COOP' | 'BAKERY') => {
      for (let r = 20; r <= 48; r += 2) {
        for (let c = 20; c <= 48; c += 2) {
          const res = confirmBuildPlacement(state, type, r, c);
          if (res.ok) {
            state = okState(applyDevFinishTimers(res.newState, 'BUILDS'));
            return;
          }
        }
      }
      throw new Error(`Could not place ${type}`);
    };

    placeFree('COTTAGE');
    placeFree('FARM_PLOT');
    placeFree('CHICKEN_COOP');
    placeFree('BAKERY');

    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const coopTile = state.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')!;
    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;

    expect(coopTile.building!.livestock!.animals.length).toBe(2);

    state = okState(assignWorkers(state, farmTile.row, farmTile.col, 1));
    state = okState(plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT'));
    state = okState(buyLivestockAnimal(state, coopTile.row, coopTile.col));
    state = okState(assignWorkers(state, bakTile.row, bakTile.col, 1));
    state = okState(queueWorkshopRecipe(state, bakTile.row, bakTile.col, 'BAKE_BREAD'));

    for (let r = 22; r <= 52; r += 1) {
      const gate = placeTileItem(state, r, 46, 'WOOD_GATE');
      if (gate.ok) {
        state = gate.newState;
        break;
      }
    }

    const raw = serializeTownState(state, 1_700_000_005_000);
    expect(JSON.parse(raw).saveVersion).toBe(CURRENT_SAVE_VERSION);
    expect(CURRENT_SAVE_VERSION).toBe(6);

    const restored = deserializeTownState(raw);
    expect(restored).not.toBeNull();
    expect('gold' in restored!).toBe(false);
    expect('orders' in restored!).toBe(false);
    expect('mayorLevel' in restored!).toBe(false);
    expect('mayorXp' in restored!).toBe(false);
    expect(restored!.worldSeed).toBe(8888);
    expect(restored!.pantryRations).toBe(85);
    expect(restored!.inventory).toEqual(state.inventory);
    expect(restored!.seedPouch).toEqual(state.seedPouch);
    expect(restored!.travelingMerchant).toEqual(state.travelingMerchant);
    expect(
      restored!.tiles.find((t) => t.building?.type === 'FARM_PLOT')?.building?.cropBeds?.[0]?.seedId,
    ).toBe('SEED_WHEAT');
    expect(
      restored!.tiles.find((t) => t.building?.type === 'CHICKEN_COOP')?.building?.livestock?.animals
        .length,
    ).toBe(3);
    expect(
      restored!.tiles.find((t) => t.building?.type === 'BAKERY')?.building?.craftQueue?.length,
    ).toBe(1);

    expect(deserializeTownState('not-json')).toBeNull();
    expect(deserializeTownState(JSON.stringify({ saveVersion: 1, state: {} }))).toBeNull();
  });

  it('computes accurate Side Inspector & Next TH Unlocks previews with zero Mayor Level or XP strings', () => {
    let state = generateInitialTownState({ worldSeed: 4040, populateWilderness: true });
    const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!;
    const thPreview = describeBuildingUpgrade(state, th);
    expect(thPreview.currentLevel).toBe(1);
    expect(thPreview.targetLevel).toBe(2);
    expect(thPreview.cost).not.toBeNull();
    expect(thPreview.statDeltas.length).toBeGreaterThan(0);
    expect(thPreview.blockMessage ?? '').not.toMatch(/mayor|xp/i);

    const nextUnlocks = describeNextTownHallUnlocks(1);
    expect(nextUnlocks.nextTownHallLevel).toBe(2);
    expect(nextUnlocks.buildings.length).toBeGreaterThan(0);
    expect(nextUnlocks.seedsAndLivestock.some((s) => s.includes('Corn'))).toBe(true);
    expect(nextUnlocks.recipesAndFeatures).toContain('Barter Exchange');
    expect(nextUnlocks.bagSlotsDelta).toBe('+2 Bag Slots (12 → 14)');
    expect(describeNextTownHallUnlocks(10).nextTownHallLevel).toBeNull();

    for (let r = 20; r <= 44; r += 2) {
      for (let c = 20; c <= 44; c += 2) {
        const res = confirmBuildPlacement(state, 'COTTAGE', r, c);
        if (res.ok) {
          state = okState(applyDevFinishTimers(res.newState, 'BUILDS'));
          break;
        }
      }
      if (state.tiles.some((t) => t.building?.type === 'COTTAGE')) break;
    }
    const cot = state.tiles.find((t) => t.building?.type === 'COTTAGE')!.building!;
    const cotSummary = describeCottageInspector(cot);
    expect(cotSummary.residents).toBe(1);
    expect(cotSummary.nextLevelResidents).toBe(2);

    if (state.wildTrees.length > 0) {
      const treeInfo = describeWildTreeClearing(state, state.wildTrees[0]!);
      expect(treeInfo.woodYield).toBeGreaterThan(0);
      expect(treeInfo.rationCost).toBeGreaterThan(0);
      expect('clearXp' in treeInfo).toBe(false);
    }
    if (state.groundObstacles.length > 0) {
      const obsInfo = describeGroundObstacleClearing(state, state.groundObstacles[0]!);
      expect(obsInfo.yieldAmount).toBeGreaterThan(0);
      expect(obsInfo.rationCost).toBeGreaterThan(0);
      expect('clearXp' in obsInfo).toBe(false);
    }
    if (state.ponds.length > 0) {
      const pondInfo = describePondClearing(state, state.ponds[0]!);
      expect(pondInfo.rationCost).toBeGreaterThan(0);
      expect(pondInfo.fishAvailable).toBeGreaterThan(0);
      expect(pondInfo.canFish).toBe(false);
      expect(pondInfo.fishDisabledReason).toBe('Unlocks at Town Hall Lv.3');
    }

    expect(isOpenMeadowCell(state, 34, 34, 0)).toBe(false);
  });

  it('formats live construction/upgrade countdowns with minutes and seconds every second', () => {
    expect(formatCountdownSeconds(0)).toBe('0s');
    expect(formatCountdownSeconds(-3)).toBe('0s');
    expect(formatCountdownSeconds(Number.NaN)).toBe('0s');
    expect(formatCountdownSeconds(1)).toBe('1s');
    expect(formatCountdownSeconds(59)).toBe('59s');
    expect(formatCountdownSeconds(60)).toBe('1m 0s');
    expect(formatCountdownSeconds(92)).toBe('1m 32s');
    expect(formatCountdownSeconds(91)).toBe('1m 31s');
    expect(formatCountdownSeconds(3599)).toBe('59m 59s');
    expect(formatCountdownSeconds(3600)).toBe('1h 0m 0s');
    expect(formatCountdownSeconds(5399)).toBe('1h 29m 59s');

    // Verify upgrading a Cottage ticks down 1s at a time cleanly under 1Hz elapsed ticks
    const t0 = 1_700_000_000_000;
    let state: TownState = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 5150,
        populateWilderness: false,
        initialTrueTimestampMillis: t0,
      }),
      2,
    );
    state = {
      ...state,
      inventory: { ...state.inventory, WOOD: 500, STONE: 500, WHEAT: 100, MILLED_LUMBER: 200 },
    };
    let placedRow = -1;
    let placedCol = -1;
    for (let r = 20; r <= 44; r += 2) {
      for (let c = 20; c <= 44; c += 2) {
        const res = confirmBuildPlacement(state, 'COTTAGE', r, c);
        if (res.ok) {
          state = okState(applyDevFinishTimers(res.newState, 'BUILDS'));
          const cotTile = state.tiles.find((t) => t.building?.type === 'COTTAGE')!;
          placedRow = cotTile.row;
          placedCol = cotTile.col;
          break;
        }
      }
      if (placedRow >= 0) break;
    }
    expect(placedRow).toBeGreaterThanOrEqual(0);

    state = okState(upgradeBuilding(state, placedRow, placedCol));
    // Mark builder arrived with 92s remaining
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.row === placedRow && t.col === placedCol && t.building
          ? {
              ...t,
              building: {
                ...t.building,
                builderArrived: true,
                constructionSecondsRemaining: 92,
              },
            }
          : t,
      ),
    };
    const getCot = (s: TownState) =>
      s.tiles.find((t) => t.row === placedRow && t.col === placedCol)!.building!;

    expect(getCot(state).isUpgrading).toBe(true);
    expect(getCot(state).level).toBe(1);
    expect(formatCountdownSeconds(Math.round(getCot(state).constructionSecondsRemaining))).toBe(
      '1m 32s',
    );

    state = okState(applyElapsedTrueTime(state, t0 + 1_000));
    expect(formatCountdownSeconds(Math.round(getCot(state).constructionSecondsRemaining))).toBe(
      '1m 31s',
    );

    state = okState(applyElapsedTrueTime(state, t0 + 2_000));
    expect(formatCountdownSeconds(Math.round(getCot(state).constructionSecondsRemaining))).toBe(
      '1m 30s',
    );
  });
});
