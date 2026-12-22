import { describe, expect, it } from 'vitest';
import {
  BUILDING_DEFINITIONS,
  CONTINUOUS_JOB_HUNGER_INTERVAL_SECONDS,
  FARM_WATER_BUCKET_AMOUNT,
  GROUND_OBSTACLE_SPECS,
  HUNGER_EFFORT_SECONDS_PER_POINT,
  ITEM_DEFINITIONS,
  LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS,
  MAX_TOWN_FOOD_RATIONS,
  MAX_WELL_FED_TOWN_FOOD_RATIONS,
  POND_SIZE_SPECS,
  STARTING_PANTRY_RATIONS,
  STARVING_PRODUCTION_RATE_MULT,
  TOWN_WELL_START_MICRO_COL,
  TOWN_WELL_START_MICRO_ROW,
  TREE_STAGE_SPECS,
  applyDevFinishTimers,
  applyElapsedTrueTime,
  assignWorkers,
  calculateFoodDrainPerHour,
  calculateFoodUpkeepWorkers,
  calculateResidentCapacity,
  canPlaceBuilding,
  collectBuildingItem,
  computeHomesteadReminders,
  computeMapMicroBounds,
  computeWaterFetchLegPlan,
  confirmBuildPlacement,
  cropHarvestEffortSeconds,
  demolishBuilding,
  describeBuildingUpgrade,
  describeGroundObstacleClearing,
  describeMealNourishment,
  describeMealNourishmentForTown,
  describePondClearing,
  describeTownAppetite,
  describeWildTreeClearing,
  deserializeTownState,
  effectiveHungerEffortIntervalSeconds,
  effectiveMealAppetiteGain,
  effectiveTownStomachScale,
  ensureTownWellPresent,
  expandFarmBedsForLevel,
  farmMaxWaterForLevel,
  farmWaterRefillThreshold,
  findTownWell,
  generateInitialTownState,
  getItemCount,
  harvestReadyAnimal,
  hungerProductionMultiplier,
  isMovableBuildingType,
  isRotatableBuilding,
  migrateLegacyStateToV5,
  moveBuilding,
  placeTileItem,
  plantFarmBed,
  queueWorkshopRecipe,
  seedWaterCost,
  serializeTownState,
  setTownHallLevelDev,
  shortUpgradeBenefitLabel,
  startObstacleClear,
  startPondFill,
  startTreeChop,
  stockPantryWithItem,
  upgradeBuilding,
  upgradeCostForTypeAndLevel,
  uprootFarmBed,
  workshopCraftEffortSeconds,
  type PlacedBuilding,
  type TownState,
} from '../../src/core';

function createCleanMeadowTown(seed = 4242): TownState {
  const base = generateInitialTownState({
    worldSeed: seed,
    initialTrueTimestampMillis: 1_000_000,
    populateWilderness: false,
  });
  return {
    ...base,
    inventory: {
      WOOD: 5_000,
      STONE: 5_000,
      WHEAT: 5_000,
      FLOUR: 500,
      CORN: 500,
      CARROT: 500,
      POTATO: 500,
      CABBAGE: 500,
      PUMPKIN: 500,
      MILK: 500,
      WOOL: 500,
      MILLED_LUMBER: 2_000,
      CUT_STONE: 2_000,
      WOVEN_CLOTH: 1_000,
      ANIMAL_FEED: 500,
      BREAD: 10,
      GRAND_FEAST: 5,
    },
    seedPouch: {
      SEED_WHEAT: 40,
      SEED_CARROT: 20,
      SEED_CORN: 20,
      SEED_POTATO: 20,
      SEED_CABBAGE: 20,
      SEED_PUMPKIN: 20,
    },
  };
}

function findSpotForBuilding(
  state: TownState,
  type: PlacedBuilding['type'],
  preferredRow?: number,
  preferredCol?: number,
  targetLevel = 1,
): { readonly r: number; readonly c: number } {
  if (
    preferredRow !== undefined &&
    preferredCol !== undefined &&
    canPlaceBuilding(state, type, preferredRow, preferredCol, false, undefined, targetLevel).ok
  ) {
    return { r: preferredRow, c: preferredCol };
  }
  const def = BUILDING_DEFINITIONS[type];
  if (def.allowedTerrain !== 'GRASS') {
    const plot = state.tiles.find((t) => t.terrain === def.allowedTerrain && !t.building);
    if (!plot) throw new Error(`No open ${def.allowedTerrain} rim plot for ${type}`);
    return { r: plot.row * 10, c: plot.col * 10 };
  }
  const bounds = computeMapMicroBounds(state);
  for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow; r += 2) {
    for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol; c += 2) {
      if (canPlaceBuilding(state, type, r, c, false, undefined, targetLevel).ok) {
        return { r, c };
      }
    }
  }
  throw new Error(`No open grass spot found for ${type}`);
}

function addInstantBuilding(
  state: TownState,
  type: PlacedBuilding['type'],
  microRow?: number,
  microCol?: number,
  opts?: { readonly level?: number; readonly workers?: number },
): { readonly state: TownState; readonly building: PlacedBuilding } {
  const targetLevel = opts?.level ?? 1;
  const spot = findSpotForBuilding(state, type, microRow, microCol, targetLevel);
  const placed = confirmBuildPlacement(state, type, spot.r, spot.c, false);
  if (!placed.ok) {
    throw new Error(`Failed to place ${type} at (${spot.r},${spot.c}): ${placed.message}`);
  }
  const finished = applyDevFinishTimers(placed.newState, 'BUILDS');
  if (!finished.ok) throw new Error(finished.message);
  let cur = finished.newState;

  const builtTile = cur.tiles.find(
    (t) =>
      t.building?.type === type &&
      t.building.microRow === spot.r &&
      t.building.microCol === spot.c,
  )!;
  const buildingId = builtTile.building!.id;
  if (targetLevel > 1) {
    cur = {
      ...cur,
      tiles: cur.tiles.map((t) =>
        t.building?.id === buildingId
          ? {
              ...t,
              building: {
                ...t.building,
                level: targetLevel,
                ...(type === 'FARM_PLOT'
                  ? {
                      cropBeds: expandFarmBedsForLevel(t.building.cropBeds, targetLevel),
                      waterCurrent: farmMaxWaterForLevel(targetLevel),
                    }
                  : {}),
              },
            }
          : t,
      ),
    };
  }

  const workers = opts?.workers ?? 0;
  for (let i = 0; i < workers; i += 1) {
    const tile = cur.tiles.find((t) => t.building?.id === buildingId)!;
    const assigned = assignWorkers(cur, tile.row, tile.col, 1);
    if (!assigned.ok) throw new Error(`Failed to assign worker: ${assigned.message}`);
    cur = assigned.newState;
  }

  const finalBuilding = cur.tiles.find((t) => t.building?.id === buildingId)!.building!;
  return { state: cur, building: finalBuilding };
}

function buildExtraCottages(state: TownState, count: number, level = 3): TownState {
  let cur = state;
  const bounds = computeMapMicroBounds(cur);
  let built = 0;
  for (
    let r = bounds.grassMinMicroRow;
    r <= bounds.grassMaxMicroRow - 6 && built < count;
    r += 2
  ) {
    for (
      let c = bounds.grassMinMicroCol;
      c <= bounds.grassMaxMicroCol - 6 && built < count;
      c += 2
    ) {
      if (canPlaceBuilding(cur, 'COTTAGE', r, c, false).ok) {
        cur = addInstantBuilding(cur, 'COTTAGE', r, c, { level }).state;
        built += 1;
      }
    }
  }
  if (built < count) {
    throw new Error(`Could only place ${built}/${count} cottages`);
  }
  return cur;
}

describe('Background Job-Based Integer Town Hunger (0-100) & Anti-Waste Restocking', () => {
  it('enforces the universal 0-100 cap, rebalanced dish restoration values, PANTRY_FULL, and anti-waste clamping', () => {
    expect(MAX_TOWN_FOOD_RATIONS).toBe(100);
    expect(STARTING_PANTRY_RATIONS).toBe(100);

    expect(ITEM_DEFINITIONS.BREAD.pantryRations).toBe(15);
    expect(ITEM_DEFINITIONS.SMOKED_FISH.pantryRations).toBe(20);
    expect(ITEM_DEFINITIONS.CORNBREAD.pantryRations).toBe(25);
    expect(ITEM_DEFINITIONS.CHEESE.pantryRations).toBe(25);
    expect(ITEM_DEFINITIONS.ROAST_CHICKEN.pantryRations).toBe(35);
    expect(ITEM_DEFINITIONS.CARROT_CAKE.pantryRations).toBe(40);
    expect(ITEM_DEFINITIONS.BEEF_STEW.pantryRations).toBe(60);
    expect(ITEM_DEFINITIONS.HEARTY_POT_PIE.pantryRations).toBe(75);
    expect(ITEM_DEFINITIONS.PUMPKIN_PIE.pantryRations).toBe(75);
    expect(ITEM_DEFINITIONS.SMOKED_HAM.pantryRations).toBe(85);
    expect(ITEM_DEFINITIONS.GRAND_FEAST.pantryRations).toBe(100);

    let state = createCleanMeadowTown();
    expect(state.pantryRations).toBe(100);

    // Reject restocking when already at 100/100
    const fullBagAttempt = stockPantryWithItem(state, 'BREAD', 1);
    expect(fullBagAttempt.ok).toBe(false);
    if (!fullBagAttempt.ok) expect(fullBagAttempt.code).toBe('PANTRY_FULL');

    // Anti-waste clamping from Inventory: at 80/100, requesting 5 Bread (+15 each) consumes only 2 Bread -> 100/100
    state = { ...state, pantryRations: 80, inventory: { ...state.inventory, BREAD: 5 } };
    const stocked = stockPantryWithItem(state, 'BREAD', 5);
    expect(stocked.ok).toBe(true);
    if (stocked.ok) {
      expect(stocked.newState.pantryRations).toBe(100);
      expect(getItemCount(stocked.newState.inventory, 'BREAD')).toBe(3);
    }

    // Anti-waste clamping from Bakery output crate (`collectBuildingItem` with `feedPantry: true` + `quantity`)
    const withBakery = addInstantBuilding(state, 'BAKERY', 42, 20);
    let bakeryState: TownState = {
      ...withBakery.state,
      pantryRations: 72,
      tiles: withBakery.state.tiles.map((t) =>
        t.building?.id === withBakery.building.id
          ? { ...t, building: { ...t.building, storedItems: { BREAD: 6 } } }
          : t,
      ),
    };
    const bakeryTile = bakeryState.tiles.find((t) => t.building?.id === withBakery.building.id)!;

    // Need 28 Food -> ceil(28 / 15) = 2 loaves consumed out of 6 requested!
    const fedFromCrate = collectBuildingItem(
      bakeryState,
      bakeryTile.row,
      bakeryTile.col,
      'BREAD',
      { feedPantry: true, quantity: 6 },
    );
    expect(fedFromCrate.ok).toBe(true);
    if (fedFromCrate.ok) {
      expect(fedFromCrate.newState.pantryRations).toBe(100);
      const updatedBakery = fedFromCrate.newState.tiles.find(
        (t) => t.building?.id === withBakery.building.id,
      )!.building!;
      expect(getItemCount(updatedBakery.storedItems, 'BREAD')).toBe(4);

      // Now at 100/100, feeding again rejects with PANTRY_FULL
      const secondFeed = collectBuildingItem(
        fedFromCrate.newState,
        bakeryTile.row,
        bakeryTile.col,
        'BREAD',
        { feedPantry: true, quantity: 1 },
      );
      expect(secondFeed.ok).toBe(false);
      if (!secondFeed.ok) expect(secondFeed.code).toBe('PANTRY_FULL');
    }

    // Save deserialization clamps legacy >100 and negative pantryRations into [0, 100]
    const overCapRaw = JSON.parse(serializeTownState(state)) as {
      saveVersion: number;
      savedAtMillis: number;
      state: Record<string, unknown>;
    };
    overCapRaw.state.pantryRations = 2400;
    const clampedHigh = deserializeTownState(JSON.stringify(overCapRaw))!;
    expect(clampedHigh.pantryRations).toBe(100);

    overCapRaw.state.pantryRations = -25;
    const clampedLow = deserializeTownState(JSON.stringify(overCapRaw))!;
    expect(clampedLow.pantryRations).toBe(0);
  });

  it('has zero passive hunger drain when workers are idle, paused, crate-full, or working in Bakery/Smokehouse', () => {
    let state = setTownHallLevelDev(createCleanMeadowTown(), 5);
    state = buildExtraCottages(state, 5, 3);

    // Idle Farm Plot (no planted beds), full Logging Camp, empty Sawmill, active Bakery, active Smokehouse
    const farm = addInstantBuilding(state, 'FARM_PLOT', 42, 22, { workers: 1 });
    state = farm.state;

    const forestPlot = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
    const camp = addInstantBuilding(
      state,
      'LOGGING_CAMP',
      forestPlot.row * 10,
      forestPlot.col * 10,
      { workers: 1 },
    );
    // Fill camp crate to max capacity so worker is paused
    state = {
      ...camp.state,
      tiles: camp.state.tiles.map((t) =>
        t.building?.id === camp.building.id
          ? { ...t, building: { ...t.building, storedItems: { WOOD: 999 } } }
          : t,
      ),
    };

    const sawmill = addInstantBuilding(state, 'SAWMILL', 42, 30, { workers: 1 });
    state = sawmill.state;

    const bakery = addInstantBuilding(state, 'BAKERY', 42, 38, { workers: 1 });
    const bakeryTile = bakery.state.tiles.find((t) => t.building?.id === bakery.building.id)!;
    const queuedBread = queueWorkshopRecipe(
      bakery.state,
      bakeryTile.row,
      bakeryTile.col,
      'BAKE_BREAD',
    );
    expect(queuedBread.ok).toBe(true);
    state = queuedBread.ok ? queuedBread.newState : bakery.state;

    expect(calculateFoodDrainPerHour(state)).toBe(0);
    expect(calculateFoodUpkeepWorkers(state)).toBe(0);

    const stepped = applyElapsedTrueTime(
      state,
      state.lastTrueTimestampMillis + 3_600_000,
    );
    expect(stepped.ok).toBe(true);
    if (stepped.ok) {
      expect(stepped.newState.pantryRations).toBe(100);
      expect(stepped.offlineReport?.rationsConsumed).toBe(0);
      const afterBakery = stepped.newState.tiles.find(
        (t) => t.building?.id === bakery.building.id,
      )!.building!;
      expect(getItemCount(afterBakery.storedItems, 'BREAD')).toBeGreaterThan(0);
    }
  });

  it('models 5 number-free appetite tiers (50% max depletion penalty), zero Hauler drain, and smooth effort-based background drain', () => {
    // Verify 5-tier Appetite Meter & Meal Nourishment tiers
    expect(CONTINUOUS_JOB_HUNGER_INTERVAL_SECONDS).toBe(900);
    expect(HUNGER_EFFORT_SECONDS_PER_POINT).toBe(900);
    expect(STARVING_PRODUCTION_RATE_MULT).toBe(0.5);

    expect(describeTownAppetite(0)).toMatchObject({
      tier: 'STARVING',
      label: 'Starving',
      speedMultiplier: 0.5,
      penaltyPercent: 50,
      meterRatio: 0,
      isFull: false,
    });
    expect(describeTownAppetite(12)).toMatchObject({
      tier: 'HUNGRY',
      label: 'Hungry',
      speedMultiplier: 0.75,
      penaltyPercent: 25,
    });
    expect(describeTownAppetite(35)).toMatchObject({
      tier: 'PECKISH',
      label: 'Peckish',
      speedMultiplier: 0.9,
      penaltyPercent: 10,
    });
    expect(describeTownAppetite(60)).toMatchObject({
      tier: 'CONTENT',
      label: 'Content',
      speedMultiplier: 1.0,
      penaltyPercent: 0,
    });
    expect(describeTownAppetite(100)).toMatchObject({
      tier: 'SATISFIED',
      label: 'Satisfied',
      speedMultiplier: 1.0,
      penaltyPercent: 0,
      meterRatio: 1,
      isFull: true,
    });

    expect(describeMealNourishment(ITEM_DEFINITIONS.BREAD.pantryRations).label).toBe('Light Meal');
    expect(describeMealNourishment(ITEM_DEFINITIONS.CARROT_CAKE.pantryRations).label).toBe('Hearty Meal');
    expect(describeMealNourishment(ITEM_DEFINITIONS.PUMPKIN_PIE.pantryRations).label).toBe('Rich Meal');
    expect(describeMealNourishment(ITEM_DEFINITIONS.GRAND_FEAST.pantryRations).label).toBe('Full Feast');

    expect(cropHarvestEffortSeconds('SEED_WHEAT', 180)).toBe(63);
    expect(cropHarvestEffortSeconds('SEED_PUMPKIN', 10_800)).toBe(900);
    expect(workshopCraftEffortSeconds('BAKERY', 240)).toBe(0);
    expect(workshopCraftEffortSeconds('SMOKEHOUSE', 240)).toBe(0);
    // Non-food workshops split 50% continuous work rate + 50% completion effort (= 1.0x total)
    expect(workshopCraftEffortSeconds('WINDMILL', 120)).toBe(60);
    expect(workshopCraftEffortSeconds('SAWMILL', 180)).toBe(90);
    expect(LIVESTOCK_YIELD_HUNGER_EFFORT_SECONDS).toBe(225);

    expect(TREE_STAGE_SPECS.SAPLING.pantryRationCost).toBe(1);
    expect(TREE_STAGE_SPECS.MATURE.pantryRationCost).toBe(1);
    expect(TREE_STAGE_SPECS.ANCIENT.pantryRationCost).toBe(2);
    expect(GROUND_OBSTACLE_SPECS.BRAMBLES.pantryRationCost).toBe(1);
    expect(GROUND_OBSTACLE_SPECS.FIELD_STONE.pantryRationCost).toBe(1);
    expect(GROUND_OBSTACLE_SPECS.DENSE_SHRUB.pantryRationCost).toBe(1);
    expect(GROUND_OBSTACLE_SPECS.MOSSY_BOULDER.pantryRationCost).toBe(1);
    expect(POND_SIZE_SPECS.SMALL.pantryRationCost).toBe(2);
    expect(POND_SIZE_SPECS.MEDIUM.pantryRationCost).toBe(3);
    expect(POND_SIZE_SPECS.LARGE.pantryRationCost).toBe(4);

    // 1. Starter village (<= 5 residents, 1.0x stomach) Continuous Logging Camp: -1 point per 900s (15m = 4 pts/hr) active work
    let state = buildExtraCottages(setTownHallLevelDev(createCleanMeadowTown(), 5), 3, 1);
    const forestTile = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
    const campRes = addInstantBuilding(
      state,
      'LOGGING_CAMP',
      forestTile.row * 10,
      forestTile.col * 10,
      { level: 5, workers: 1 },
    );
    state = { ...campRes.state, pantryRations: 100 };
    expect(calculateFoodUpkeepWorkers(state)).toBe(1);
    expect(calculateFoodDrainPerHour(state)).toBe(4);

    const after1800 = applyElapsedTrueTime(
      state,
      state.lastTrueTimestampMillis + 1_800_000,
      { simulateVirtualHaulers: false },
    );
    expect(after1800.ok).toBe(true);
    if (after1800.ok) {
      expect(after1800.newState.pantryRations).toBe(98); // 1800s / 900s = -2 points
    }

    // 2. Construction (-1) & Upgrade (-2), and Builders still finish at 0 Food!
    const buildState = createCleanMeadowTown();
    const placedCottage = confirmBuildPlacement(buildState, 'COTTAGE', 44, 24, false);
    expect(placedCottage.ok).toBe(true);
    if (placedCottage.ok) {
      const built = applyElapsedTrueTime(
        placedCottage.newState,
        placedCottage.newState.lastTrueTimestampMillis + 60_000,
      );
      expect(built.ok).toBe(true);
      if (built.ok) {
        expect(built.newState.pantryRations).toBe(99); // 100 - 1
        const cotTile = built.newState.tiles.find(
          (t) => t.building?.type === 'COTTAGE' && t.building.microRow === 44,
        )!;
        const th2 = setTownHallLevelDev(built.newState, 2);
        const upg = upgradeBuilding(th2, cotTile.row, cotTile.col);
        expect(upg.ok).toBe(true);
        if (upg.ok) {
          const upgraded = applyElapsedTrueTime(
            upg.newState,
            upg.newState.lastTrueTimestampMillis + 600_000,
          );
          expect(upgraded.ok).toBe(true);
          if (upgraded.ok) {
            expect(upgraded.newState.pantryRations).toBe(97); // 99 - 2
          }
        }
      }
    }

    // Builder at 0 Food still completes construction cleanly (clamping 0 -> 0)
    const hungryBuildStart = { ...createCleanMeadowTown(), pantryRations: 0 };
    const hungryPlaced = confirmBuildPlacement(hungryBuildStart, 'BAKERY', 44, 32, false);
    expect(hungryPlaced.ok).toBe(true);
    if (hungryPlaced.ok) {
      const hungryBuilt = applyElapsedTrueTime(
        hungryPlaced.newState,
        hungryPlaced.newState.lastTrueTimestampMillis + 120_000,
      );
      expect(hungryBuilt.ok).toBe(true);
      if (hungryBuilt.ok) {
        const b = hungryBuilt.newState.tiles.find(
          (t) => t.building?.type === 'BAKERY' && t.building.microRow === 44,
        )!.building!;
        expect(b.isUnderConstruction).toBe(false);
        expect(hungryBuilt.newState.pantryRations).toBe(0);
      }
    }

    // 3. Workshops accumulate smooth effortSeconds into foodConsumptionRemainderSeconds instead of rounding each short craft to -2!
    let wsState = buildExtraCottages(setTownHallLevelDev(createCleanMeadowTown(), 3), 3, 2);
    const wm = addInstantBuilding(wsState, 'WINDMILL', 42, 22, { workers: 1 });
    const sm = addInstantBuilding(wm.state, 'SAWMILL', 42, 30, { workers: 1 });
    wsState = { ...sm.state, pantryRations: 60 };
    const wmTile = wsState.tiles.find((t) => t.building?.id === wm.building.id)!;
    const smTile = wsState.tiles.find((t) => t.building?.id === sm.building.id)!;
    const q1 = queueWorkshopRecipe(wsState, wmTile.row, wmTile.col, 'MILL_FLOUR');
    expect(q1.ok).toBe(true);
    const q2 = queueWorkshopRecipe(q1.ok ? q1.newState : wsState, smTile.row, smTile.col, 'SAW_MILLED_LUMBER');
    expect(q2.ok).toBe(true);
    const wsStepped = applyElapsedTrueTime(
      q2.ok ? q2.newState : wsState,
      wsState.lastTrueTimestampMillis + 300_000,
    );
    expect(wsStepped.ok).toBe(true);
    if (wsStepped.ok) {
      // 120s Flour + 180s Sawmill = 300 effort-seconds (< 900s per point, so 0 whole points lost yet!)
      expect(wsStepped.newState.pantryRations).toBe(60);
      expect(wsStepped.newState.foodConsumptionRemainderSeconds).toBe(300);
    }

    // 4. Livestock ongoing yield accumulates 225 effort-seconds (4 animal yields = -1 point at <=5 residents), manual harvestReadyAnimal deducts -1
    let penState = buildExtraCottages(setTownHallLevelDev(createCleanMeadowTown(), 3), 2, 1);
    const sheep = addInstantBuilding(penState, 'SHEEP_PASTURE', 44, 24, { workers: 1 });
    penState = {
      ...sheep.state,
      pantryRations: 55,
      foodConsumptionRemainderSeconds: 675, // 675 + 225 = 900 -> exact -1 point!
      tiles: sheep.state.tiles.map((t) =>
        t.building?.id === sheep.building.id && t.building.livestock
          ? {
              ...t,
              building: {
                ...t.building,
                livestock: {
                  ...t.building.livestock,
                  troughFeed: 1,
                },
              },
            }
          : t,
      ),
    };
    const sheepStepped = applyElapsedTrueTime(
      penState,
      penState.lastTrueTimestampMillis + 1_900_000,
    );
    expect(sheepStepped.ok).toBe(true);
    if (sheepStepped.ok) {
      expect(sheepStepped.newState.pantryRations).toBe(54);
    }

    const coop = addInstantBuilding(penState, 'CHICKEN_COOP', 44, 36, { workers: 1 });
    const coopTile = coop.state.tiles.find((t) => t.building?.id === coop.building.id)!;
    const readyCoopState: TownState = {
      ...coop.state,
      pantryRations: 25,
      tiles: coop.state.tiles.map((t) =>
        t.building?.id === coop.building.id && t.building.livestock
          ? {
              ...t,
              building: {
                ...t.building,
                livestock: {
                  ...t.building.livestock,
                  animals: [
                    ...t.building.livestock.animals,
                    {
                      id: 'chicken_ready_99',
                      species: 'CHICKEN',
                      stage: 'READY_FOR_HARVEST',
                      cycleElapsedSeconds: 0,
                      lifespanCyclesRemaining: 0,
                    },
                  ],
                },
              },
            }
          : t,
      ),
    };
    const harvestedChicken = harvestReadyAnimal(
      readyCoopState,
      coopTile.row,
      coopTile.col,
      'chicken_ready_99',
    );
    expect(harvestedChicken.ok).toBe(true);
    if (harvestedChicken.ok) {
      expect(harvestedChicken.newState.pantryRations).toBe(24);
    }

    // 5. Specialist Haulers cost ZERO hunger and continue hauling even at 0 Food (Starving)!
    for (const startFood of [30, 0]) {
      let haulState = buildExtraCottages(setTownHallLevelDev(createCleanMeadowTown(), 3), 2, 2);
      const haulForest = haulState.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
      const haulCamp = addInstantBuilding(
        haulState,
        'LOGGING_CAMP',
        haulForest.row * 10,
        haulForest.col * 10,
        { workers: 0 },
      );
      const woodDepot = addInstantBuilding(haulCamp.state, 'WOOD_STORAGE', 20, 20, {
        workers: 1,
      });
      haulState = {
        ...woodDepot.state,
        pantryRations: startFood,
        inventory: { ...woodDepot.state.inventory, WOOD: 0 },
        tiles: woodDepot.state.tiles.map((t) =>
          t.building?.id === haulCamp.building.id
            ? { ...t, building: { ...t.building, storedItems: { WOOD: 5 } } }
            : t,
        ),
      };
      expect(calculateFoodDrainPerHour(haulState)).toBe(0);
      const hauled = applyElapsedTrueTime(
        haulState,
        haulState.lastTrueTimestampMillis + 120_000,
        { simulateVirtualHaulers: true },
      );
      expect(hauled.ok).toBe(true);
      if (hauled.ok) {
        expect(getItemCount(hauled.newState.inventory, 'WOOD')).toBe(5);
        expect(hauled.newState.pantryRations).toBe(startFood);
      }
    }
  });

  it('never freezes clearing, workshops, farms, or camps at 0 Food — all complete at 50% Starving pace', () => {
    const wildTown = setTownHallLevelDev(
      generateInitialTownState({
        worldSeed: 7777,
        initialTrueTimestampMillis: 2_000_000,
        populateWilderness: true,
      }),
      3,
    );
    let state = buildExtraCottages(
      {
        ...wildTown,
        inventory: { WOOD: 5_000, STONE: 5_000, WHEAT: 500, BREAD: 5 },
      },
      4,
      2,
    );
    state = {
      ...state,
      pantryRations: 1,
      inventory: { WOOD: 500, STONE: 500, WHEAT: 500, BREAD: 5 },
    };

    const trees = state.wildTrees.slice(0, 5);
    expect(trees.length).toBe(5);

    // Queue all 5 tree chops at 1 Food: 0 upfront deduction, and all 5 complete even after Food reaches 0!
    for (const tree of trees) {
      const res = startTreeChop(state, tree.id);
      expect(res.ok).toBe(true);
      if (res.ok) state = res.newState;
    }
    expect(state.pantryRations).toBe(1);

    const afterChops = applyElapsedTrueTime(
      state,
      state.lastTrueTimestampMillis + 120_000,
      { autoCompleteArrivedClearing: true },
    );
    expect(afterChops.ok).toBe(true);
    if (!afterChops.ok) return;

    expect(afterChops.newState.pantryRations).toBe(0);
    expect(hungerProductionMultiplier(afterChops.newState)).toBe(0.5);
    expect(
      afterChops.newState.wildTrees.filter((t) => t.clearingJob !== null).length,
    ).toBe(0);

    // Even at 0 Food (Starving), new tree, obstacle, and pond clearing jobs remain 100% dispatchable!
    const untouchedTree = afterChops.newState.wildTrees.find((t) => !t.clearingJob);
    if (untouchedTree) {
      expect(describeWildTreeClearing(afterChops.newState, untouchedTree).canDispatch).toBe(true);
      expect(startTreeChop(afterChops.newState, untouchedTree.id).ok).toBe(true);
    }
    if (afterChops.newState.groundObstacles[0]) {
      expect(
        describeGroundObstacleClearing(
          afterChops.newState,
          afterChops.newState.groundObstacles[0],
        ).canDispatch,
      ).toBe(true);
      expect(
        startObstacleClear(afterChops.newState, afterChops.newState.groundObstacles[0].id).ok,
      ).toBe(true);
    }
    if (afterChops.newState.ponds[0]) {
      expect(describePondClearing(afterChops.newState, afterChops.newState.ponds[0]).canDispatch).toBe(
        true,
      );
      expect(startPondFill(afterChops.newState, afterChops.newState.ponds[0].id).ok).toBe(true);
    }

    // Sawmill & non-Wheat crops (Corn) ALSO run at 50% speed at 0 Food instead of locking up!
    const smAdded = addInstantBuilding(afterChops.newState, 'SAWMILL', 42, 30, { workers: 1 });
    const farmAdded = addInstantBuilding(smAdded.state, 'FARM_PLOT', 34, 44, { workers: 1 });
    let starvingWorkState: TownState = {
      ...farmAdded.state,
      pantryRations: 0,
      seedPouch: { SEED_CORN: 2 },
    };
    const smTile = starvingWorkState.tiles.find((t) => t.building?.id === smAdded.building.id)!;
    const fTile = starvingWorkState.tiles.find((t) => t.building?.id === farmAdded.building.id)!;
    const queuedSaw = queueWorkshopRecipe(starvingWorkState, smTile.row, smTile.col, 'SAW_MILLED_LUMBER');
    expect(queuedSaw.ok).toBe(true);
    if (queuedSaw.ok) starvingWorkState = queuedSaw.newState;
    const plantedCorn = plantFarmBed(starvingWorkState, fTile.row, fTile.col, 0, 'SEED_CORN');
    expect(plantedCorn.ok).toBe(true);
    if (plantedCorn.ok) starvingWorkState = plantedCorn.newState;

    // Advance 900s (15m): Sawmill (180s / 0.5 = 360s) & Corn (420s / 0.5 = 840s) BOTH finish!
    const afterStarvingWork = applyElapsedTrueTime(
      starvingWorkState,
      starvingWorkState.lastTrueTimestampMillis + 900_000,
      { simulateVirtualHaulers: false },
    );
    expect(afterStarvingWork.ok).toBe(true);
    if (afterStarvingWork.ok) {
      const smAfter = afterStarvingWork.newState.tiles.find(
        (t) => t.building?.id === smAdded.building.id,
      )!.building!;
      const farmAfter = afterStarvingWork.newState.tiles.find(
        (t) => t.building?.id === farmAdded.building.id,
      )!.building!;
      expect(getItemCount(smAfter.storedItems, 'MILLED_LUMBER')).toBeGreaterThan(0);
      expect(getItemCount(farmAfter.storedItems, 'CORN')).toBeGreaterThan(0);
    }
  });

  it('recovers cleanly from a 0 Food + 0 Water worst-case state (Water Fetch -> Wheat -> Flour -> Bread -> Feed)', () => {
    let state = buildExtraCottages(createCleanMeadowTown(), 2, 1);
    const farm = addInstantBuilding(state, 'FARM_PLOT', 34, 44, { workers: 1 });
    const windmill = addInstantBuilding(farm.state, 'WINDMILL', 42, 44, { workers: 1 });
    const bakery = addInstantBuilding(windmill.state, 'BAKERY', 42, 34, { workers: 1 });

    // Force 0 Town Food, 0 Farm Water, 0 Wheat/Flour/Bread, only 2 SEED_WHEAT (enough for 2 Flour -> 1 Bread)
    state = {
      ...bakery.state,
      pantryRations: 0,
      inventory: {},
      seedPouch: { SEED_WHEAT: 2 },
      tiles: bakery.state.tiles.map((t) =>
        t.building?.id === farm.building.id
          ? { ...t, building: { ...t.building, waterCurrent: 0, waterTrip: null } }
          : t,
      ),
    };

    const farmTile0 = state.tiles.find((t) => t.building?.id === farm.building.id)!;
    // Planting fails with INSUFFICIENT_WATER at 0 water
    const dryPlant = plantFarmBed(state, farmTile0.row, farmTile0.col, 0, 'SEED_WHEAT');
    expect(dryPlant.ok).toBe(false);
    if (!dryPlant.ok) expect(dryPlant.code).toBe('INSUFFICIENT_WATER');

    // Step 1: Farmer fetches water from Town Well even at 0 Food (0 hunger cost!)
    const fetched = applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 45_000);
    expect(fetched.ok).toBe(true);
    if (!fetched.ok) return;
    state = fetched.newState;
    const hydratedFarm = state.tiles.find((t) => t.building?.id === farm.building.id)!.building!;
    expect(hydratedFarm.waterCurrent).toBeGreaterThanOrEqual(FARM_WATER_BUCKET_AMOUNT);
    expect(state.pantryRations).toBe(0);

    // Step 2: Plant & harvest 2 consecutive SEED_WHEAT crops at 50% Starving pace (-> 6 Wheat)
    for (let i = 0; i < 2; i += 1) {
      const planted = plantFarmBed(state, farmTile0.row, farmTile0.col, 0, 'SEED_WHEAT');
      expect(planted.ok).toBe(true);
      if (!planted.ok) return;
      const grown = applyElapsedTrueTime(
        planted.newState,
        planted.newState.lastTrueTimestampMillis + 450_000,
      );
      expect(grown.ok).toBe(true);
      if (!grown.ok) return;
      const collected = collectBuildingItem(
        grown.newState,
        farmTile0.row,
        farmTile0.col,
        'WHEAT',
      );
      expect(collected.ok).toBe(true);
      if (!collected.ok) return;
      state = collected.newState;
    }
    expect(getItemCount(state.inventory, 'WHEAT')).toBeGreaterThanOrEqual(4);

    // Step 3: Mill 2 Flour at 50% Starving pace
    const wmTile = state.tiles.find((t) => t.building?.id === windmill.building.id)!;
    const milledQ1 = queueWorkshopRecipe(state, wmTile.row, wmTile.col, 'MILL_FLOUR');
    expect(milledQ1.ok).toBe(true);
    if (!milledQ1.ok) return;
    const milledQ2 = queueWorkshopRecipe(
      milledQ1.newState,
      wmTile.row,
      wmTile.col,
      'MILL_FLOUR',
    );
    expect(milledQ2.ok).toBe(true);
    if (!milledQ2.ok) return;
    const milled = applyElapsedTrueTime(
      milledQ2.newState,
      milledQ2.newState.lastTrueTimestampMillis + 500_000,
    );
    expect(milled.ok).toBe(true);
    if (!milled.ok) return;
    const collectedFlour = collectBuildingItem(
      milled.newState,
      wmTile.row,
      wmTile.col,
      'FLOUR',
    );
    expect(collectedFlour.ok).toBe(true);
    if (!collectedFlour.ok) return;

    // Step 4: Bake Country Bread at 50% Starving pace (240s / 0.5 = 480s) & feed directly from Bakery crate!
    const bkTile = collectedFlour.newState.tiles.find(
      (t) => t.building?.id === bakery.building.id,
    )!;
    const bakedQ = queueWorkshopRecipe(
      collectedFlour.newState,
      bkTile.row,
      bkTile.col,
      'BAKE_BREAD',
    );
    expect(bakedQ.ok).toBe(true);
    if (!bakedQ.ok) return;
    const baked = applyElapsedTrueTime(
      bakedQ.newState,
      bakedQ.newState.lastTrueTimestampMillis + 500_000,
    );
    expect(baked.ok).toBe(true);
    if (!baked.ok) return;
    const fed = collectBuildingItem(baked.newState, bkTile.row, bkTile.col, 'BREAD', {
      feedPantry: true,
    });
    expect(fed.ok).toBe(true);
    if (fed.ok) {
      expect(fed.newState.pantryRations).toBe(15);
      expect(describeTownAppetite(fed.newState.pantryRations).label).toBe('Hungry');
      expect(hungerProductionMultiplier(fed.newState)).toBe(0.75);
    }
  });
});

describe('Persistent Movable TOWN_WELL & Local FARM_PLOT Water Supply', () => {
  it('spawns TOWN_WELL at (26, 44) on new maps, migrates legacy saves via ensureTownWellPresent, and enforces build/upgrade/demolish/move rules', () => {
    const initial = generateInitialTownState({
      worldSeed: 2026,
      initialTrueTimestampMillis: 1_000_000,
      populateWilderness: true,
    });
    const well = findTownWell(initial);
    expect(well).not.toBeNull();
    expect(well?.microRow).toBe(TOWN_WELL_START_MICRO_ROW);
    expect(well?.microCol).toBe(TOWN_WELL_START_MICRO_COL);
    expect(TOWN_WELL_START_MICRO_ROW).toBe(26);
    expect(TOWN_WELL_START_MICRO_COL).toBe(44);
    expect(BUILDING_DEFINITIONS.TOWN_WELL.blueprint.footprintWidth).toBe(4);
    expect(BUILDING_DEFINITIONS.TOWN_WELL.blueprint.footprintHeight).toBe(4);

    // Starter wilderness never overlaps the 4x4 Town Well patch (26..29, 44..47)
    for (const tree of initial.wildTrees) {
      const overlaps =
        tree.microRow + 1 >= 26 &&
        tree.microRow <= 29 &&
        tree.microCol + 1 >= 44 &&
        tree.microCol <= 47;
      expect(overlaps).toBe(false);
    }
    for (const pond of initial.ponds) {
      for (const cell of pond.cells) {
        const overlaps =
          cell.row >= 26 && cell.row <= 29 && cell.col >= 44 && cell.col <= 47;
        expect(overlaps).toBe(false);
      }
    }

    // Cannot build a second Town Well, cannot upgrade, cannot demolish
    const buildAttempt = confirmBuildPlacement(initial, 'TOWN_WELL', 20, 20, false);
    expect(buildAttempt.ok).toBe(false);
    if (!buildAttempt.ok) expect(buildAttempt.code).toBe('BUILDING_LIMIT_REACHED');

    expect(upgradeCostForTypeAndLevel('TOWN_WELL', 1)).toBeNull();
    const wellTile = initial.tiles.find((t) => t.building?.type === 'TOWN_WELL')!;
    const upgAttempt = upgradeBuilding(initial, wellTile.row, wellTile.col);
    expect(upgAttempt.ok).toBe(false);
    if (!upgAttempt.ok) expect(upgAttempt.code).toBe('MAX_LEVEL_REACHED');

    expect(describeBuildingUpgrade(initial, well!).blockReason).toBe('MAX_LEVEL');
    expect(shortUpgradeBenefitLabel(initial, well!, null)).toBe('Max Level');

    const demAttempt = demolishBuilding(initial, wellTile.row, wellTile.col);
    expect(demAttempt.ok).toBe(false);
    if (!demAttempt.ok) expect(demAttempt.code).toBe('CANNOT_DEMOLISH_TOWN_WELL');

    // Movable & rotatable
    expect(isMovableBuildingType('TOWN_WELL')).toBe(true);
    expect(isRotatableBuilding('TOWN_WELL')).toBe(true);
    const clean = createCleanMeadowTown();
    const cleanWell = findTownWell(clean)!;
    const moved = moveBuilding(clean, cleanWell.id, 20, 20, true);
    expect(moved.ok).toBe(true);
    if (moved.ok) {
      const afterWell = findTownWell(moved.newState)!;
      expect(afterWell.microRow).toBe(20);
      expect(afterWell.microCol).toBe(20);
      expect(afterWell.rotated).toBe(true);
    }

    // Legacy save without TOWN_WELL auto-places one cleanly (even if roads or obstacles sit at (26, 44))
    let withoutWell: TownState = {
      ...clean,
      tiles: clean.tiles.map((t) =>
        t.building?.type === 'TOWN_WELL' ? { ...t, building: null } : t,
      ),
    };
    const roadAtDefault = placeTileItem(withoutWell, 26, 44, 'DIRT_PATH', false);
    if (roadAtDefault.ok) withoutWell = roadAtDefault.newState;
    const hydratedLegacy = deserializeTownState(serializeTownState(withoutWell))!;
    expect(findTownWell(hydratedLegacy)).not.toBeNull();

    // Pass 3 fallback: if all grass tiles are covered by wild trees, ensureTownWellPresent clears one 4x4 patch
    const denseTrees = [];
    let tid = 1;
    for (let r = 10; r < 68; r += 2) {
      for (let c = 10; c < 68; c += 2) {
        const onTh = r >= 32 && r <= 39 && c >= 32 && c <= 39;
        if (!onTh) {
          denseTrees.push({
            id: `dense_${tid++}`,
            species: 'OAK' as const,
            stage: 'MATURE' as const,
            microRow: r,
            microCol: c,
            growthSecondsElapsed: 0,
            variantSeed: 1,
            clearingJob: null,
          });
        }
      }
    }
    const migratedDense = ensureTownWellPresent({
      ...withoutWell,
      paths: {},
      wildTrees: denseTrees,
    });
    expect(findTownWell(migratedDense)).not.toBeNull();

    // Also verify v3 legacy migration injects TOWN_WELL and clamps pantryRations <= 100
    const rawV3 = {
      worldSeed: 111,
      tiles: withoutWell.tiles,
      resources: { wood: 100, stone: 100, wheat: 20, food: 950 },
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
    };
    const fromV3 = migrateLegacyStateToV5(rawV3, 3)!;
    expect(fromV3.pantryRations).toBe(100);
    expect(findTownWell(fromV3)).not.toBeNull();
  });

  it('deducts seedWaterCost on planting, refunds 0 water on uproot, prioritizes tending crops over fetching on 1-worker farms, and scales mid-trip well moves proportionally', () => {
    expect(farmMaxWaterForLevel(1)).toBe(40);
    expect(farmMaxWaterForLevel(2)).toBe(50);
    expect(farmMaxWaterForLevel(3)).toBe(65);
    expect(farmMaxWaterForLevel(4)).toBe(80);
    expect(farmMaxWaterForLevel(5)).toBe(95);
    expect(farmMaxWaterForLevel(6)).toBe(110);
    expect(farmMaxWaterForLevel(7)).toBe(125);
    expect(farmMaxWaterForLevel(8)).toBe(140);
    expect(farmMaxWaterForLevel(9)).toBe(155);
    expect(farmMaxWaterForLevel(10)).toBe(170);
    expect(farmWaterRefillThreshold(1)).toBe(20);
    expect(farmWaterRefillThreshold(3)).toBe(45);
    expect(farmWaterRefillThreshold(6)).toBe(90);
    expect(farmWaterRefillThreshold(10)).toBe(150);

    expect(seedWaterCost('SEED_WHEAT')).toBe(10);
    expect(seedWaterCost('SEED_CARROT')).toBe(10);
    expect(seedWaterCost('SEED_CORN')).toBe(12);
    expect(seedWaterCost('SEED_POTATO')).toBe(12);
    expect(seedWaterCost('SEED_CABBAGE')).toBe(15);
    expect(seedWaterCost('SEED_PUMPKIN')).toBe(15);

    let state = buildExtraCottages(setTownHallLevelDev(createCleanMeadowTown(), 3), 2, 2);
    const placedFarm = addInstantBuilding(state, 'FARM_PLOT', 34, 44, {
      level: 2,
      workers: 1,
    });
    state = placedFarm.state;
    const farmTile = state.tiles.find((t) => t.building?.id === placedFarm.building.id)!;
    expect(farmTile.building?.waterCurrent).toBe(50);

    // Plant Bed 0 (-10 -> 40) & Bed 1 (-10 -> 30); uproot Bed 1 (0 water refunded -> stays 30 <= threshold 30!)
    const p0 = plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT');
    expect(p0.ok).toBe(true);
    if (!p0.ok) return;
    const p1 = plantFarmBed(p0.newState, farmTile.row, farmTile.col, 1, 'SEED_WHEAT');
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;
    const uprooted = uprootFarmBed(p1.newState, farmTile.row, farmTile.col, 1);
    expect(uprooted.ok).toBe(true);
    if (!uprooted.ok) return;

    const farmAfterUproot = uprooted.newState.tiles.find(
      (t) => t.building?.id === placedFarm.building.id,
    )!.building!;
    expect(farmAfterUproot.waterCurrent).toBe(30); // 0 water refunded, <= threshold (30)

    // 1-worker priority: Bed 0 is growing (180s), so Farmer stays on plot tending Bed 0 (waterTrip === null!)
    const midCrop = applyElapsedTrueTime(
      uprooted.newState,
      uprooted.newState.lastTrueTimestampMillis + 60_000,
    );
    expect(midCrop.ok).toBe(true);
    if (!midCrop.ok) return;
    const midFarm = midCrop.newState.tiles.find(
      (t) => t.building?.id === placedFarm.building.id,
    )!.building!;
    expect(midFarm.waterTrip).toBeNull();
    expect(midFarm.cropBeds?.[0]?.elapsedSeconds).toBeCloseTo(60, 3);

    // Once Bed 0 finishes at t=180s, Farmer automatically starts TO_WELL trip!
    const atHarvest = applyElapsedTrueTime(
      midCrop.newState,
      midCrop.newState.lastTrueTimestampMillis + 121_000,
    );
    expect(atHarvest.ok).toBe(true);
    if (!atHarvest.ok) return;
    const fetchingFarm = atHarvest.newState.tiles.find(
      (t) => t.building?.id === placedFarm.building.id,
    )!.building!;
    expect(fetchingFarm.waterTrip).not.toBeNull();
    expect(fetchingFarm.waterTrip?.workerSlotIndex).toBe(0);

    // Plant Bed 0 while Farmer is mid-waterTrip: crop does NOT grow until Farmer returns with the bucket!
    const midTripPlanted = plantFarmBed(
      atHarvest.newState,
      farmTile.row,
      farmTile.col,
      0,
      'SEED_WHEAT',
    );
    expect(midTripPlanted.ok).toBe(true);
    if (!midTripPlanted.ok) return;

    // Move TOWN_WELL farther away mid-trip -> legTotalSeconds & legElapsedSeconds scale proportionally!
    const beforeMoveFarm = midTripPlanted.newState.tiles.find(
      (t) => t.building?.id === placedFarm.building.id,
    )!.building!;
    const beforeRatio =
      beforeMoveFarm.waterTrip!.legElapsedSeconds /
      beforeMoveFarm.waterTrip!.legTotalSeconds;
    const well = findTownWell(midTripPlanted.newState)!;
    const midBounds = computeMapMicroBounds(midTripPlanted.newState);
    let farWellSpot = { r: well.microRow, c: well.microCol };
    let bestDist = -1;
    for (let r = midBounds.grassMinMicroRow; r <= midBounds.grassMaxMicroRow - 4; r += 2) {
      for (let c = midBounds.grassMinMicroCol; c <= midBounds.grassMaxMicroCol - 4; c += 2) {
        if (
          canPlaceBuilding(midTripPlanted.newState, 'TOWN_WELL', r, c, false, well.id).ok
        ) {
          const dist = Math.hypot(
            r - placedFarm.building.microRow,
            c - placedFarm.building.microCol,
          );
          if (dist > bestDist) {
            bestDist = dist;
            farWellSpot = { r, c };
          }
        }
      }
    }
    const movedWell = moveBuilding(
      midTripPlanted.newState,
      well.id,
      farWellSpot.r,
      farWellSpot.c,
      false,
    );
    expect(movedWell.ok).toBe(true);
    if (!movedWell.ok) return;
    const afterMoveFarm = movedWell.newState.tiles.find(
      (t) => t.building?.id === placedFarm.building.id,
    )!.building!;
    expect(afterMoveFarm.waterTrip).not.toBeNull();
    expect(afterMoveFarm.waterTrip!.legTotalSeconds).toBeGreaterThan(
      beforeMoveFarm.waterTrip!.legTotalSeconds,
    );
    const afterRatio =
      afterMoveFarm.waterTrip!.legElapsedSeconds /
      afterMoveFarm.waterTrip!.legTotalSeconds;
    expect(afterRatio).toBeCloseTo(beforeRatio, 4);

    // Advance 2s while still mid-trip: Bed 0 elapsedSeconds stays 0!
    const stillWalking = applyElapsedTrueTime(
      movedWell.newState,
      movedWell.newState.lastTrueTimestampMillis + 2_000,
    );
    expect(stillWalking.ok).toBe(true);
    if (!stillWalking.ok) return;
    const walkingFarm = stillWalking.newState.tiles.find(
      (t) => t.building?.id === placedFarm.building.id,
    )!.building!;
    if (walkingFarm.waterTrip !== null) {
      expect(walkingFarm.cropBeds?.[0]?.elapsedSeconds).toBe(0);
    }

    // Reminder planner accounts for remaining waterTrip duration
    const reminders = computeHomesteadReminders(stillWalking.newState, 5_000_000, 0);
    const harvestRem = reminders.find((r) => r.kind === 'harvest');
    expect(harvestRem).toBeDefined();
    expect(harvestRem!.triggerAtMs).toBeGreaterThan(5_000_000 + 180_000);
  });

  it('runs 2-worker Farm Plots in parallel (1.0x crops while Slot #1 fetches water, 1.5x once topped up) and promotes workerSlotIndex 1 -> 0 on unassign', () => {
    let state = buildExtraCottages(setTownHallLevelDev(createCleanMeadowTown(), 5), 4, 3);
    // Place well far from farm so waterTrip takes ~20s+ total
    const well = findTownWell(state)!;
    const farSpot = findSpotForBuilding(state, 'TOWN_WELL', 20, 80);
    const movedWell = moveBuilding(state, well.id, farSpot.r, farSpot.c, false);
    if (movedWell.ok) state = movedWell.newState;

    const farmRes = addInstantBuilding(state, 'FARM_PLOT', 54, 54, {
      level: 5,
      workers: 2,
    });
    state = farmRes.state;
    const farmTile = state.tiles.find((t) => t.building?.id === farmRes.building.id)!;

    // Drain water to 30/60 (<= threshold 40) and plant 1 Wheat bed (-10 -> 20/60)
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === farmRes.building.id
          ? { ...t, building: { ...t.building, waterCurrent: 30 } }
          : t,
      ),
    };
    const planted = plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT');
    expect(planted.ok).toBe(true);
    if (!planted.ok) return;

    // Advance 3s: Slot #1 is away fetching water (`workerSlotIndex: 1`), while Slot #0 grows Bed 0 at 1.0x (3.0s)!
    const step3s = applyElapsedTrueTime(
      planted.newState,
      planted.newState.lastTrueTimestampMillis + 3_000,
    );
    expect(step3s.ok).toBe(true);
    if (!step3s.ok) return;
    const f3 = step3s.newState.tiles.find((t) => t.building?.id === farmRes.building.id)!.building!;
    expect(f3.waterTrip).not.toBeNull();
    expect(f3.waterTrip?.workerSlotIndex).toBe(1);
    expect(f3.cropBeds?.[0]?.elapsedSeconds).toBeCloseTo(3.0, 3);

    // Unassign 1 worker (2 -> 1) mid-trip: promotes waterTrip.workerSlotIndex from 1 -> 0!
    const unassignedOne = assignWorkers(step3s.newState, farmTile.row, farmTile.col, -1);
    expect(unassignedOne.ok).toBe(true);
    if (unassignedOne.ok) {
      const fPromoted = unassignedOne.newState.tiles.find(
        (t) => t.building?.id === farmRes.building.id,
      )!.building!;
      expect(fPromoted.assignedWorkers).toBe(1);
      expect(fPromoted.waterTrip?.workerSlotIndex).toBe(0);
    }

    // Back on the 2-worker state, advance 90s: Slot #1 completes 2 trips (20 -> 40 -> 60/60) and rejoins Slot #0 at 1.5x!
    const step90s = applyElapsedTrueTime(
      step3s.newState,
      step3s.newState.lastTrueTimestampMillis + 90_000,
    );
    expect(step90s.ok).toBe(true);
    if (!step90s.ok) return;
    const f93 = step90s.newState.tiles.find(
      (t) => t.building?.id === farmRes.building.id,
    )!.building!;
    expect(f93.waterCurrent).toBe(80);
    expect(f93.waterTrip).toBeNull();
    // Elapsed crop progress must strictly exceed 1.0x (93s) because both farmers teamed up at 1.5x after water refill!
    expect(f93.cropBeds?.[0]?.elapsedSeconds).toBeGreaterThan(96);

    // Moving a FARM_PLOT clears any active waterTrip cleanly
    const newFarmSpot = findSpotForBuilding(step3s.newState, 'FARM_PLOT', undefined, undefined, 5);
    const movedFarm = moveBuilding(
      step3s.newState,
      farmRes.building.id,
      newFarmSpot.r,
      newFarmSpot.c,
      false,
    );
    expect(movedFarm.ok).toBe(true);
    if (movedFarm.ok) {
      const relocated = movedFarm.newState.tiles.find(
        (t) => t.building?.id === farmRes.building.id,
      )!.building!;
      expect(relocated.waterTrip).toBeNull();
    }

    // computeWaterFetchLegPlan honors road speedups
    const finalWell = findTownWell(state)!;
    const grassPlan = computeWaterFetchLegPlan(state, farmRes.building, finalWell, false);
    expect(grassPlan.durationSeconds).toBeGreaterThan(0);
  });

  it('maintains exact 1 x 3600s === 3600 x 1s determinism across hunger, camps, haulers, 1w/2w farms, water trips, workshops, livestock & clearing', () => {
    let state = buildExtraCottages(setTownHallLevelDev(createCleanMeadowTown(9090), 5), 7, 4);

    // 1. Active Logging Camp + Wood Storage Hauler
    const forestPlot = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
    const camp = addInstantBuilding(
      state,
      'LOGGING_CAMP',
      forestPlot.row * 10,
      forestPlot.col * 10,
      { level: 2, workers: 1 },
    );
    const woodStorage = addInstantBuilding(camp.state, 'WOOD_STORAGE', 22, 24, {
      level: 2,
      workers: 1,
    });
    state = woodStorage.state;

    // 2. 1-worker Farm Plot (low water + growing Carrot bed -> triggers harvest then water fetch!)
    const farm1 = addInstantBuilding(state, 'FARM_PLOT', 34, 44, { level: 2, workers: 1 });
    state = {
      ...farm1.state,
      tiles: farm1.state.tiles.map((t) =>
        t.building?.id === farm1.building.id
          ? { ...t, building: { ...t.building, waterCurrent: 22 } }
          : t,
      ),
    };
    const f1Tile = state.tiles.find((t) => t.building?.id === farm1.building.id)!;
    const pF1 = plantFarmBed(state, f1Tile.row, f1Tile.col, 0, 'SEED_CARROT');
    if (!pF1.ok) throw new Error(pF1.message);
    state = pF1.newState;

    // 3. 2-worker Farm Plot (low water + 2 growing Corn/Potato beds -> parallel water fetch + 1.0x -> 1.5x transition!)
    const farm2 = addInstantBuilding(state, 'FARM_PLOT', 46, 44, { level: 5, workers: 2 });
    state = {
      ...farm2.state,
      tiles: farm2.state.tiles.map((t) =>
        t.building?.id === farm2.building.id
          ? { ...t, building: { ...t.building, waterCurrent: 44 } }
          : t,
      ),
    };
    const f2Tile = state.tiles.find((t) => t.building?.id === farm2.building.id)!;
    const pF2a = plantFarmBed(state, f2Tile.row, f2Tile.col, 0, 'SEED_CORN');
    if (!pF2a.ok) throw new Error(pF2a.message);
    const pF2b = plantFarmBed(pF2a.newState, f2Tile.row, f2Tile.col, 1, 'SEED_POTATO');
    if (!pF2b.ok) throw new Error(pF2b.message);
    state = pF2b.newState;

    // 4. Sawmill & Bakery queues + Sheep Pasture + Under-construction Stonemason + Wild Tree Chop
    const sawmill = addInstantBuilding(state, 'SAWMILL', 46, 24, { level: 2, workers: 1 });
    const smTile = sawmill.state.tiles.find((t) => t.building?.id === sawmill.building.id)!;
    const qSm = queueWorkshopRecipe(sawmill.state, smTile.row, smTile.col, 'SAW_MILLED_LUMBER');
    if (!qSm.ok) throw new Error(qSm.message);

    const sheep = addInstantBuilding(qSm.newState, 'SHEEP_PASTURE', 54, 24, {
      level: 2,
      workers: 1,
    });
    state = {
      ...sheep.state,
      tiles: sheep.state.tiles.map((t) =>
        t.building?.id === sheep.building.id && t.building.livestock
          ? {
              ...t,
              building: {
                ...t.building,
                livestock: { ...t.building.livestock, troughFeed: 10 },
              },
            }
          : t,
      ),
    };

    const masonSpot = findSpotForBuilding(state, 'STONEMASON');
    const placedMason = confirmBuildPlacement(
      state,
      'STONEMASON',
      masonSpot.r,
      masonSpot.c,
      false,
    );
    if (!placedMason.ok) throw new Error(placedMason.message);
    state = {
      ...placedMason.newState,
      pantryRations: 65,
      inventory: { ...placedMason.newState.inventory, WOOD: 100 },
      wildTrees: [
        {
          id: 'parity_tree_1',
          species: 'OAK',
          stage: 'MATURE',
          microRow: 60,
          microCol: 60,
          growthSecondsElapsed: 0,
          variantSeed: 3,
          clearingJob: {
            kind: 'CHOP_TREE',
            targetId: 'parity_tree_1',
            totalSeconds: 25,
            remainingSeconds: 25,
            workerArrived: true,
          },
        },
      ],
    };

    // Run 1 x 3600s
    const startMs = state.lastTrueTimestampMillis;
    const oneShotRes = applyElapsedTrueTime(state, startMs + 3_600_000, {
      simulateVirtualHaulers: true,
      autoCompleteArrivedClearing: false,
    });
    expect(oneShotRes.ok).toBe(true);
    if (!oneShotRes.ok) return;

    // Run 3600 x 1s
    let tickCur = state;
    for (let s = 1; s <= 3_600; s += 1) {
      const step = applyElapsedTrueTime(tickCur, startMs + s * 1_000, {
        simulateVirtualHaulers: true,
        autoCompleteArrivedClearing: false,
      });
      if (!step.ok) throw new Error(`Tick ${s} failed: ${step.message}`);
      tickCur = step.newState;
    }

    const oneShot = oneShotRes.newState;
    expect(oneShot.pantryRations).toBe(tickCur.pantryRations);
    expect(oneShot.foodConsumptionRemainderSeconds).toBeCloseTo(
      tickCur.foodConsumptionRemainderSeconds,
      5,
    );
    expect(oneShot.inventory).toEqual(tickCur.inventory);
    expect(oneShot.seedPouch).toEqual(tickCur.seedPouch);
    expect(oneShot.wildTrees.length).toBe(tickCur.wildTrees.length);

    for (const id of [
      camp.building.id,
      woodStorage.building.id,
      farm1.building.id,
      farm2.building.id,
      sawmill.building.id,
      sheep.building.id,
    ]) {
      const bOne = oneShot.tiles.find((t) => t.building?.id === id)!.building!;
      const bTick = tickCur.tiles.find((t) => t.building?.id === id)!.building!;
      expect(bOne.storedItems).toEqual(bTick.storedItems);
      expect(bOne.waterCurrent).toBe(bTick.waterCurrent);
      expect(bOne.waterTrip?.phase ?? null).toBe(bTick.waterTrip?.phase ?? null);
      if (bOne.waterTrip && bTick.waterTrip) {
        expect(bOne.waterTrip.legElapsedSeconds).toBeCloseTo(
          bTick.waterTrip.legElapsedSeconds,
          4,
        );
      }
      expect(bOne.haulerTrip?.phase ?? null).toBe(bTick.haulerTrip?.phase ?? null);
      if (bOne.haulerTrip && bTick.haulerTrip) {
        expect(bOne.haulerTrip.legElapsedSeconds).toBeCloseTo(
          bTick.haulerTrip.legElapsedSeconds,
          4,
        );
      }
    }
  }, 20_000);

  it('scales v1.1.0 town stomach, meal appetite gains, effort drain, +10 Well-Fed cushion, PANTRY_NEARLY_FULL guard, and 4-bed Lv.3 Cabbage/Pumpkin water capacity', () => {
    expect(MAX_WELL_FED_TOWN_FOOD_RATIONS).toBe(110);

    // 1. Starter town (<= 5 residents) keeps 1.0x stomach & 900s interval
    const th1Starter = buildExtraCottages(createCleanMeadowTown(5150), 3, 1);
    expect(calculateResidentCapacity(th1Starter)).toBe(5);
    expect(effectiveTownStomachScale(th1Starter)).toBe(1.0);
    expect(effectiveHungerEffortIntervalSeconds(th1Starter)).toBe(900);
    expect(effectiveMealAppetiteGain(th1Starter, 'BREAD')).toBe(15);
    expect(effectiveMealAppetiteGain(th1Starter, 'CARROT_CAKE')).toBe(40);
    expect(effectiveMealAppetiteGain(th1Starter, 'GRAND_FEAST')).toBe(100);

    // 2. Population scaling across TH4 (25 res -> 2.90x), TH5 (~3.4x), TH7 (45 res -> 4.80x), TH10 (65 res -> 6.70x)
    const makeTownWithResidents = (targetResidents: number, thLv: number): TownState => {
      let s = setTownHallLevelDev(createCleanMeadowTown(targetResidents * 17), thLv);
      // Town Hall provides 2 residents; add Cottages to reach exact `targetResidents`
      let rem = targetResidents - 2;
      const bounds = computeMapMicroBounds(s);
      for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow - 6 && rem > 0; r += 6) {
        for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol - 6 && rem > 0; c += 6) {
          if (!canPlaceBuilding(s, 'COTTAGE', r, c, false).ok) continue;
          const lvToPlace = Math.min(thLv, rem); // residentCapacityForCottageLevel(lv) === lv for Lv.1..10
          s = addInstantBuilding(s, 'COTTAGE', r, c, { level: lvToPlace }).state;
          rem -= lvToPlace;
        }
      }
      expect(calculateResidentCapacity(s)).toBe(targetResidents);
      return s;
    };

    const town15 = makeTownWithResidents(15, 4);
    expect(effectiveTownStomachScale(town15)).toBeCloseTo(1.95, 5);

    const town25 = makeTownWithResidents(25, 4);
    expect(effectiveTownStomachScale(town25)).toBeCloseTo(2.9, 5);
    // Light Bread dilutes fast (`exp=0.85` -> +6 Light), Carrot Cake stays substantial (`exp=0.55` -> +22 Hearty)
    expect(effectiveMealAppetiteGain(town25, 'BREAD')).toBe(6);
    expect(describeMealNourishmentForTown(town25, 'BREAD').shortLabel).toBe('Light');
    expect(effectiveMealAppetiteGain(town25, 'CARROT_CAKE')).toBe(22);
    expect(describeMealNourishmentForTown(town25, 'CARROT_CAKE').shortLabel).toBe('Hearty');

    const town30 = makeTownWithResidents(30, 5); // s = 3.375 (~3.4)
    expect(effectiveMealAppetiteGain(town30, 'PUMPKIN_PIE')).toBe(49);
    expect(describeMealNourishmentForTown(town30, 'PUMPKIN_PIE').shortLabel).toBe('Rich');

    const town45 = makeTownWithResidents(45, 7);
    expect(effectiveTownStomachScale(town45)).toBeCloseTo(4.8, 5);
    expect(effectiveMealAppetiteGain(town45, 'GRAND_FEAST')).toBe(73);
    expect(describeMealNourishmentForTown(town45, 'GRAND_FEAST').shortLabel).toBe('Feast');

    const town65 = makeTownWithResidents(65, 10);
    expect(effectiveTownStomachScale(town65)).toBeCloseTo(6.7, 5);
    // Interval scales smoothly so typical full-town active work rates (14 units at TH4, 25 units at TH10) last ~3.5-4.5 hours across a 100 bar
    const interval25 = effectiveHungerEffortIntervalSeconds(town25);
    const fullBarHoursAtTh4 = (100 * interval25) / (14 * 3600);
    expect(fullBarHoursAtTh4).toBeGreaterThanOrEqual(3.0);
    expect(fullBarHoursAtTh4).toBeLessThanOrEqual(4.5);

    const interval65 = effectiveHungerEffortIntervalSeconds(town65);
    expect(interval65).toBeGreaterThan(3_000);
    const fullBarHoursAtTh10 = (100 * interval65) / (25 * 3600);
    expect(fullBarHoursAtTh10).toBeGreaterThanOrEqual(3.0);
    expect(fullBarHoursAtTh10).toBeLessThanOrEqual(4.5);

    // 3. Active non-food workshops contribute 0.5x continuous work rate while actively crafting & non-full
    const wsActive = addInstantBuilding(
      setTownHallLevelDev(th1Starter, 2),
      'SAWMILL',
      44,
      34,
      { workers: 1 },
    );
    const wsTile = wsActive.state.tiles.find((t) => t.building?.id === wsActive.building.id)!;
    const wsQueued = queueWorkshopRecipe(
      { ...wsActive.state, inventory: { ...wsActive.state.inventory, WOOD: 200 } },
      wsTile.row,
      wsTile.col,
      'SAW_MILLED_LUMBER',
    );
    expect(wsQueued.ok).toBe(true);
    if (wsQueued.ok) {
      // 0.5x continuous rate (2/hr) + 0.5x completion effort (2/hr) = 4 pts/hr total at 900s interval,
      // and stepping 90s mid-craft (before 180s completion) drains 45 continuous effort-seconds immediately!
      expect(calculateFoodDrainPerHour(wsQueued.newState)).toBe(4);
      const midSaw = applyElapsedTrueTime(
        wsQueued.newState,
        wsQueued.newState.lastTrueTimestampMillis + 90_000,
        { simulateVirtualHaulers: false },
      );
      expect(midSaw.ok).toBe(true);
      if (midSaw.ok) {
        expect(midSaw.newState.foodConsumptionRemainderSeconds).toBe(45);
      }
    }

    // 4. +10 Well-Fed Cushion (100..110) & Overfill Waste Guard (`guardOverfillWaste` / `allowOverfill: false`)
    let cushionTown: TownState = {
      ...th1Starter,
      pantryRations: 92,
      inventory: { ...th1Starter.inventory, BREAD: 3, CARROT_CAKE: 2 },
    };
    // Guarded feed rejects with PANTRY_NEARLY_FULL when 100 - 92 = 8 < ceil(15 * 0.55) = 9
    const guardedBag = stockPantryWithItem(cushionTown, 'BREAD', 1, {
      guardOverfillWaste: true,
    });
    expect(guardedBag.ok).toBe(false);
    if (!guardedBag.ok) expect(guardedBag.code).toBe('PANTRY_NEARLY_FULL');

    const disallowOverfillBag = stockPantryWithItem(cushionTown, 'BREAD', 1, {
      allowOverfill: false,
    });
    expect(disallowOverfillBag.ok).toBe(false);
    if (!disallowOverfillBag.ok) expect(disallowOverfillBag.code).toBe('PANTRY_NEARLY_FULL');

    // Permissive default single-dish feed cushions cleanly up to 107 (<= 110 MAX_WELL_FED_TOWN_FOOD_RATIONS)!
    const cushioned = stockPantryWithItem(cushionTown, 'BREAD', 1);
    expect(cushioned.ok).toBe(true);
    if (cushioned.ok) {
      expect(cushioned.newState.pantryRations).toBe(107);
      const app107 = describeTownAppetite(cushioned.newState.pantryRations);
      expect(app107.meterRatio).toBe(1);
      expect(app107.isFull).toBe(true);
      expect(app107.tier).toBe('SATISFIED');

      // Save/load preserves Well-Fed cushion (100..110) losslessly while rejecting extra feeds with PANTRY_FULL
      const roundTripped = deserializeTownState(serializeTownState(cushioned.newState))!;
      expect(roundTripped.pantryRations).toBe(107);
      const feedWhileWellFed = stockPantryWithItem(roundTripped, 'BREAD', 1);
      expect(feedWhileWellFed.ok).toBe(false);
      if (!feedWhileWellFed.ok) expect(feedWhileWellFed.code).toBe('PANTRY_FULL');
    }

    // Same PANTRY_NEARLY_FULL guard & Well-Fed cushion on `collectBuildingItem(..., { feedPantry: true })`
    const bakAdded = addInstantBuilding(th1Starter, 'BAKERY', 44, 44);
    const bakState: TownState = {
      ...bakAdded.state,
      pantryRations: 90,
      tiles: bakAdded.state.tiles.map((t) =>
        t.building?.id === bakAdded.building.id
          ? { ...t, building: { ...t.building, storedItems: { CARROT_CAKE: 2 } } }
          : t,
      ),
    };
    const bakT = bakState.tiles.find((t) => t.building?.id === bakAdded.building.id)!;
    // Carrot Cake gain = 40; 100 - 90 = 10 < ceil(40 * 0.55) = 22 -> guarded world-bubble tap returns PANTRY_NEARLY_FULL!
    const bubbleGuarded = collectBuildingItem(bakState, bakT.row, bakT.col, 'CARROT_CAKE', {
      feedPantry: true,
      quantity: 1,
      guardOverfillWaste: true,
    });
    expect(bubbleGuarded.ok).toBe(false);
    if (!bubbleGuarded.ok) expect(bubbleGuarded.code).toBe('PANTRY_NEARLY_FULL');

    const explicitPermissive = collectBuildingItem(bakState, bakT.row, bakT.col, 'CARROT_CAKE', {
      feedPantry: true,
      quantity: 1,
    });
    expect(explicitPermissive.ok).toBe(true);
    if (explicitPermissive.ok) {
      expect(explicitPermissive.newState.pantryRations).toBe(110);
    }

    // 5. Lv.3 4-bed Farm Plot holds 60 water (>= 4 x 15), allowing all 4 beds to be planted with Cabbage or Pumpkin!
    let th6FarmTown = buildExtraCottages(setTownHallLevelDev(createCleanMeadowTown(6060), 6), 2, 1);
    const lv3Farm = addInstantBuilding(th6FarmTown, 'FARM_PLOT', 32, 42, {
      level: 3,
      workers: 1,
    });
    th6FarmTown = {
      ...lv3Farm.state,
      seedPouch: { SEED_CABBAGE: 2, SEED_PUMPKIN: 2 },
    };
    const lv3Tile = th6FarmTown.tiles.find((t) => t.building?.id === lv3Farm.building.id)!;
    expect(lv3Tile.building?.waterCurrent).toBe(65);
    for (const [bedIdx, seedId] of [
      [0, 'SEED_CABBAGE'],
      [1, 'SEED_CABBAGE'],
      [2, 'SEED_PUMPKIN'],
      [3, 'SEED_PUMPKIN'],
    ] as const) {
      const planted = plantFarmBed(th6FarmTown, lv3Tile.row, lv3Tile.col, bedIdx, seedId);
      expect(planted.ok).toBe(true);
      if (planted.ok) th6FarmTown = planted.newState;
    }
    const afterFourBeds = th6FarmTown.tiles.find((t) => t.building?.id === lv3Farm.building.id)!.building!;
    expect(afterFourBeds.waterCurrent).toBe(5);
  });
});
