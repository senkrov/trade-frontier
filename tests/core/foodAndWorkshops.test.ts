import { describe, expect, it } from 'vitest';
import {
  WORKSHOP_RECIPES,
  applyDevFinishTimers,
  applyElapsedTrueTime,
  assignWorkers,
  calculateFoodDrainPerHour,
  calculateFoodUpkeepWorkers,
  cancelWorkshopRecipe,
  collectBuildingItem,
  confirmBuildPlacement,
  fishPond,
  generateInitialTownState,
  getItemCount,
  isTownHungry,
  plantFarmBed,
  queueWorkshopRecipe,
  setTownHallLevelDev,
  stockPantryWithItem,
  type EngineActionResult,
  type TownState,
} from '../../src/core';

function okState(res: EngineActionResult): TownState {
  if (!res.ok) throw new Error(`${res.code}: ${res.message}`);
  return res.newState;
}

describe('v1.0 Town Pantry Upkeep, 0-Ration Anti-Softlock Floor, Menu Collection & Unified 7-Workshop Queue', () => {
  it('exempts Bakers & Smokehouse Cooks from Ration drain, drains employed producers, and enforces the 0-Ration softlock floor', () => {
    const t0 = 1_750_000_000_000;
    let state: TownState = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 7070,
        populateWilderness: true,
        initialTrueTimestampMillis: t0,
      }),
      5,
    );
    state = {
      ...state,
      pantryRations: 300,
      inventory: {
        WOOD: 2_000,
        STONE: 2_000,
        WHEAT: 200,
        MILLED_LUMBER: 200,
        CUT_STONE: 200,
        FLOUR: 40,
        FISH: 20,
      },
      seedPouch: { SEED_WHEAT: 10, SEED_CARROT: 10 },
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
    };

    const placeAndFinish = (type: 'COTTAGE' | 'FARM_PLOT' | 'BAKERY' | 'SMOKEHOUSE', r: number, c: number) => {
      state = okState(confirmBuildPlacement(state, type, r, c));
      state = okState(applyDevFinishTimers(state, 'BUILDS'));
    };

    placeAndFinish('COTTAGE', 20, 20);
    placeAndFinish('COTTAGE', 20, 28);
    placeAndFinish('COTTAGE', 20, 36);
    placeAndFinish('FARM_PLOT', 40, 20);
    placeAndFinish('BAKERY', 40, 30);
    placeAndFinish('SMOKEHOUSE', 40, 40);
    const forestPlot = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
    state = okState(
      confirmBuildPlacement(state, 'LOGGING_CAMP', forestPlot.row * 10, forestPlot.col * 10),
    );
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = {
      ...state,
      ponds: [
        {
          id: 'p_fish',
          name: 'Small Pond',
          size: 'SMALL',
          cells: [{ row: 24, col: 44 }, { row: 24, col: 45 }],
          fillDurationSeconds: 60,
          clearingJob: null,
          fishAvailable: 5,
          fishRegenElapsedSeconds: 0,
          fishingCooldownRemainingSeconds: 0,
        },
      ],
    };

    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const smokeTile = state.tiles.find((t) => t.building?.type === 'SMOKEHOUSE')!;
    const campTile = state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!;

    state = okState(assignWorkers(state, bakTile.row, bakTile.col, 1));
    state = okState(assignWorkers(state, smokeTile.row, smokeTile.col, 1));
    expect(calculateFoodUpkeepWorkers(state)).toBe(0);
    expect(calculateFoodDrainPerHour(state)).toBe(0);

    state = okState(assignWorkers(state, farmTile.row, farmTile.col, 1));
    state = okState(assignWorkers(state, campTile.row, campTile.col, 1));
    // Unplanted Farm Plot has 0 passive worker drain; active Logging Camp counts as 1 active upkeep worker
    expect(calculateFoodUpkeepWorkers(state)).toBe(1);
    expect(calculateFoodDrainPerHour(state)).toBeGreaterThan(0);

    // Planting a crop while fed activates the Farmer's background hunger drain as well (2 active workers)
    const plantedWhileFed = okState(plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT'));
    expect(calculateFoodUpkeepWorkers(plantedWhileFed)).toBe(2);

    state = { ...state, pantryRations: 0 };
    expect(isTownHungry(state)).toBe(true);

    state = okState(queueWorkshopRecipe(state, bakTile.row, bakTile.col, 'BAKE_BREAD'));
    state = okState(queueWorkshopRecipe(state, smokeTile.row, smokeTile.col, 'SMOKE_FISH'));
    state = okState(plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT'));

    if (state.ponds.length > 0) {
      const fished = fishPond(state, state.ponds[0]!.id);
      expect(fished.ok).toBe(true);
    }

    const after20m = okState(applyElapsedTrueTime(state, t0 + 20 * 60_000));
    const bakAfter = after20m.tiles.find((t) => t.building?.type === 'BAKERY')!.building!;
    const smokeAfter = after20m.tiles.find((t) => t.building?.type === 'SMOKEHOUSE')!.building!;
    const farmAfter = after20m.tiles.find((t) => t.building?.type === 'FARM_PLOT')!.building!;
    const campAfter = after20m.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!.building!;

    expect(getItemCount(bakAfter.storedItems, 'BREAD')).toBeGreaterThan(0);
    expect(getItemCount(smokeAfter.storedItems, 'SMOKED_FISH')).toBeGreaterThan(0);
    expect(getItemCount(farmAfter.storedItems, 'WHEAT')).toBeGreaterThan(0);
    // At 0 Rations (Starving), Logging Camp also continues at 50% speed (zero deadlock!)
    expect(getItemCount(campAfter.storedItems, 'WOOD')).toBeGreaterThan(0);

    let recovered = okState(collectBuildingItem(after20m, bakTile.row, bakTile.col, 'BREAD'));
    expect(getItemCount(recovered.inventory, 'BREAD')).toBeGreaterThan(0);
    recovered = okState(stockPantryWithItem(recovered, 'BREAD', 1));
    expect(recovered.pantryRations).toBeGreaterThan(0);
    expect(isTownHungry(recovered)).toBe(false);

    const directRecovered = okState(
      collectBuildingItem(after20m, smokeTile.row, smokeTile.col, 'SMOKED_FISH', {
        feedPantry: true,
      }),
    );
    expect(directRecovered.pantryRations).toBeGreaterThan(0);
    expect(isTownHungry(directRecovered)).toBe(false);
  });

  it('enforces flat 100% unstarted / 0% active cancellation refunds across unified workshop queues', () => {
    const t0 = 1_750_000_000_000;
    let state: TownState = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 8080,
        populateWilderness: false,
        initialTrueTimestampMillis: t0,
      }),
      4,
    );
    state = {
      ...state,
      pantryRations: 300,
      inventory: { WOOD: 1_000, STONE: 800, WHEAT: 100, FLOUR: 60 },
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
    };

    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = okState(confirmBuildPlacement(state, 'SAWMILL', 40, 20));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));

    const sawTile = state.tiles.find((t) => t.building?.type === 'SAWMILL')!;
    state = okState(assignWorkers(state, sawTile.row, sawTile.col, 1));

    const recipe = WORKSHOP_RECIPES.SAW_MILLED_LUMBER;
    const woodCost = recipe.inputs.WOOD ?? 0;
    const woodStart = getItemCount(state.inventory, 'WOOD');

    state = okState(queueWorkshopRecipe(state, sawTile.row, sawTile.col, 'SAW_MILLED_LUMBER'));
    state = okState(queueWorkshopRecipe(state, sawTile.row, sawTile.col, 'SAW_MILLED_LUMBER'));
    expect(getItemCount(state.inventory, 'WOOD')).toBe(woodStart - woodCost * 2);

    state = okState(cancelWorkshopRecipe(state, sawTile.row, sawTile.col, 1));
    expect(getItemCount(state.inventory, 'WOOD')).toBe(woodStart - woodCost);

    state = okState(applyElapsedTrueTime(state, t0 + 10_000));
    state = okState(cancelWorkshopRecipe(state, sawTile.row, sawTile.col, 0));
    expect(getItemCount(state.inventory, 'WOOD')).toBe(woodStart - woodCost);
    expect(state.tiles.find((t) => t.building?.type === 'SAWMILL')!.building!.craftQueue?.length).toBe(0);
  });
});
