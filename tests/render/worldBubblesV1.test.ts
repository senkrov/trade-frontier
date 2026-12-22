import { describe, expect, it } from 'vitest';
import {
  ITEM_DEFINITIONS,
  applyDevFinishTimers,
  assignWorkers,
  buildingMaxLocalUnits,
  canPlaceBuilding,
  computeMapMicroBounds,
  confirmBuildPlacement,
  createDevPresetTownState,
  expandFarmBedsForLevel,
  fillActiveProducersDev,
  generateInitialTownState,
  markJobWorkerArrived,
  plantFarmBed,
  setTownHallLevelDev,
  upgradeBuilding,
  type BuildingType,
  type PlacedBuilding,
  type TownState,
} from '../../src/core';
import { collectWorldActionBubbles } from '../../src/render/interactionOverlays';

function findAndPlaceOperationalBuilding(
  initialState: TownState,
  type: BuildingType,
): { readonly state: TownState; readonly building: PlacedBuilding } {
  const bounds = computeMapMicroBounds(initialState);
  let chosenRow = -1;
  let chosenCol = -1;

  if (type === 'LOGGING_CAMP') {
    const forestTile = initialState.tiles.find((t) => t.terrain === 'FOREST' && !t.building);
    expect(forestTile).toBeDefined();
    chosenRow = forestTile!.row * 10;
    chosenCol = forestTile!.col * 10;
  } else if (type === 'STONE_QUARRY') {
    const rockTile = initialState.tiles.find((t) => t.terrain === 'ROCK' && !t.building);
    expect(rockTile).toBeDefined();
    chosenRow = rockTile!.row * 10;
    chosenCol = rockTile!.col * 10;
  } else {
    outer: for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow - 8; r += 2) {
      for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol - 8; c += 2) {
        if (canPlaceBuilding(initialState, type, r, c, false).ok) {
          chosenRow = r;
          chosenCol = c;
          break outer;
        }
      }
    }
  }

  expect(chosenRow).toBeGreaterThanOrEqual(0);
  const placed = confirmBuildPlacement(initialState, type, chosenRow, chosenCol);
  expect(placed.ok, placed.message).toBe(true);
  if (!placed.ok) {
    throw new Error(placed.message);
  }
  const finished = applyDevFinishTimers(placed.newState, 'BUILDS');
  const nextState = finished.ok ? finished.newState : placed.newState;
  const tile = nextState.tiles.find(
    (t) =>
      t.building?.type === type &&
      t.building.microRow === chosenRow &&
      t.building.microCol === chosenCol,
  );
  expect(tile?.building).toBeDefined();
  return { state: nextState, building: tile!.building! };
}

function setBuildingStoredItems(
  state: TownState,
  buildingId: string,
  storedItems: PlacedBuilding['storedItems'],
): TownState {
  return {
    ...state,
    tiles: state.tiles.map((tile) =>
      tile.building?.id === buildingId
        ? {
            ...tile,
            building: {
              ...tile.building,
              storedItems,
            },
          }
        : tile,
    ),
  };
}

describe('v1.0 World Action Bubbles — 50% / 75% / 100% Collect Tiers & Empty Farm Bed Sprout Cue', () => {
  it('suppresses collect bubbles below 50% crate fill and transitions cleanly across 50% (ready), 75% (urgent), and 100% (full)', () => {
    let state = createDevPresetTownState('artisan_th5', 1_700_000_000_000, 7711);
    // Start all collectible crates empty so we test exact thresholds deterministically
    state = {
      ...state,
      pantryRations: 5_000,
      tiles: state.tiles.map((t) =>
        t.building
          ? {
              ...t,
              building: {
                ...t.building,
                storedItems: {},
              },
            }
          : t,
      ),
    };

    const camp = state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')?.building;
    const farm = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')?.building;
    const bakery = state.tiles.find((t) => t.building?.type === 'BAKERY')?.building;
    const coopOrPen = state.tiles.find(
      (t) => t.building?.type === 'CHICKEN_COOP' || t.building?.type === 'SHEEP_PASTURE',
    )?.building;

    expect(camp).toBeDefined();
    expect(farm).toBeDefined();
    expect(bakery).toBeDefined();
    expect(coopOrPen).toBeDefined();

    // 1. Empty (0%) and <50% (e.g. 45%..48%) emit ZERO collect bubbles across all 4 building categories
    const campCap = buildingMaxLocalUnits(camp!);
    const below50Wood = Math.max(1, Math.floor(campCap * 0.48));
    const farmCap = buildingMaxLocalUnits(farm!);
    const below50Wheat = Math.max(1, Math.floor(farmCap * 0.48));
    const bakeryCap = buildingMaxLocalUnits(bakery!);
    const below50Bread = Math.max(1, Math.floor(bakeryCap * 0.45));
    const penCap = buildingMaxLocalUnits(coopOrPen!);
    const penItem = coopOrPen!.type === 'CHICKEN_COOP' ? 'EGG' : 'WOOL';
    const below50Pen = Math.max(1, Math.floor(penCap * 0.45));

    let sub50 = setBuildingStoredItems(state, camp!.id, { WOOD: below50Wood });
    sub50 = setBuildingStoredItems(sub50, farm!.id, { WHEAT: below50Wheat });
    sub50 = setBuildingStoredItems(sub50, bakery!.id, { BREAD: below50Bread });
    sub50 = setBuildingStoredItems(sub50, coopOrPen!.id, { [penItem]: below50Pen });

    // Non-livestock buildings suppress collect bubbles below 50%; Option A livestock pens ALWAYS emit a collect bubble for any waiting batch
    expect(
      collectWorldActionBubbles(sub50, null).filter((b) => b.kind === 'collect'),
    ).toHaveLength(1);
    expect(
      collectWorldActionBubbles(sub50, null).find((b) => b.kind === 'collect')?.buildingId,
    ).toBe(coopOrPen!.id);

    // 2. 50%..74% crate fill -> collectTier: 'ready', isFull: false
    const filled50 = fillActiveProducersDev(state, 0.5);
    const readyBubbles = collectWorldActionBubbles(filled50, null).filter(
      (b) => b.kind === 'collect',
    );
    expect(readyBubbles.length).toBeGreaterThanOrEqual(4);
    for (const b of readyBubbles) {
      expect(b.collectTier).toBe('ready');
      expect(b.isFull).toBe(false);
      expect(b.fillRatio).toBeGreaterThanOrEqual(0.5);
      expect(b.fillRatio).toBeLessThan(0.75);
      expect(b.storedAmount).toBeGreaterThanOrEqual(1);
      expect(b.resourceType).toBeDefined();
    }

    // 3. 75%..99% crate fill -> collectTier: 'urgent', isFull: false
    const filled75 = fillActiveProducersDev(state, 0.78);
    const urgentBubbles = collectWorldActionBubbles(filled75, null).filter(
      (b) => b.kind === 'collect',
    );
    expect(urgentBubbles.length).toBeGreaterThanOrEqual(4);
    for (const b of urgentBubbles) {
      expect(b.collectTier).toBe('urgent');
      expect(b.isFull).toBe(false);
      expect(b.fillRatio).toBeGreaterThanOrEqual(0.75);
      expect(b.fillRatio).toBeLessThan(1);
    }

    // 4. 100% crate fill (including Logging Camp strict unit stop & exact crate caps) -> collectTier: 'full', isFull: true
    const filled100 = fillActiveProducersDev(state, 1.0);
    const fullBubbles = collectWorldActionBubbles(filled100, null).filter(
      (b) => b.kind === 'collect',
    );
    expect(fullBubbles.length).toBeGreaterThanOrEqual(4);
    for (const b of fullBubbles) {
      expect(b.collectTier).toBe('full');
      expect(b.isFull).toBe(true);
      expect(b.fillRatio).toBe(1);
    }

    // 5. Read-only visiting mode emits zero world action bubbles
    expect(collectWorldActionBubbles(filled100, null, true)).toEqual([]);
  });

  it('emits Empty Farm Bed Sprout Cue only when unselected, <50% crate full, openBeds >= 1, and player owns >= 1 unlocked seed', () => {
    let state = generateInitialTownState({
      worldSeed: 5510,
      populateWilderness: false,
      initialTrueTimestampMillis: 1_700_000_000_000,
    });
    // Upgrade TH to Lv.2 so we can upgrade Farm Plot to Lv.2 (2 crop beds) while keeping TH6+ seeds locked
    state = setTownHallLevelDev(state, 2);
    state = {
      ...state,
      pantryRations: 500,
      inventory: { WOOD: 5_000, STONE: 5_000, MILLED_LUMBER: 500, CUT_STONE: 500 },
      seedPouch: { SEED_WHEAT: 6 },
    };

    const placedFarm = findAndPlaceOperationalBuilding(state, 'FARM_PLOT');
    state = placedFarm.state;
    let farmTile = state.tiles.find((t) => t.building?.id === placedFarm.building.id)!;

    // Upgrade Farm Plot to Lv.2 so it has >= 2 crop beds for partial-planting verification
    const upg = upgradeBuilding(state, farmTile.row, farmTile.col);
    expect(upg.ok, upg.message).toBe(true);
    if (!upg.ok) return;
    const finUpg = applyDevFinishTimers(upg.newState, 'BUILDS');
    state = finUpg.ok ? finUpg.newState : upg.newState;
    farmTile = state.tiles.find((t) => t.building?.id === placedFarm.building.id)!;

    // Staff the Farm Plot so Priority 4 (unassigned) doesn't mask Priority 5 (plantable)
    const staffed = assignWorkers(state, farmTile.row, farmTile.col, 1);
    expect(staffed.ok).toBe(true);
    if (!staffed.ok) return;
    state = staffed.newState;
    const farmBuilding = state.tiles.find((t) => t.building?.id === placedFarm.building.id)!
      .building!;

    const totalBeds = expandFarmBedsForLevel(farmBuilding.cropBeds, farmBuilding.level).length;
    expect(totalBeds).toBeGreaterThanOrEqual(2);

    // A. Unselected Farm Plot with all empty beds + unlocked SEED_WHEAT -> emits plantable cue!
    const bubblesOpen = collectWorldActionBubbles(state, null);
    const sprout = bubblesOpen.find((b) => b.buildingId === farmBuilding.id);
    expect(sprout).toBeDefined();
    expect(sprout!.kind).toBe('plantable');
    expect(sprout!.isPlantableCue).toBe(true);
    expect(sprout!.openBeds).toBe(totalBeds);
    expect(sprout!.firstEmptyBedIndex).toBe(0);

    // B. Selecting the Farm Plot hides the floating plantable cue (SideInspector takes over)
    const bubblesSelected = collectWorldActionBubbles(state, null, false, {
      selectedBuildingId: farmBuilding.id,
    });
    expect(bubblesSelected.find((b) => b.buildingId === farmBuilding.id)).toBeUndefined();

    // C. Owning 0 unlocked seeds (empty pouch OR only TH-locked SEED_PUMPKIN at TH2) hides the sprout cue!
    const noSeedsState: TownState = { ...state, seedPouch: {} };
    expect(
      collectWorldActionBubbles(noSeedsState, null).find(
        (b) => b.buildingId === farmBuilding.id,
      ),
    ).toBeUndefined();

    const onlyLockedSeedsState: TownState = {
      ...state,
      seedPouch: { SEED_PUMPKIN: 10 },
    };
    expect(
      collectWorldActionBubbles(onlyLockedSeedsState, null).find(
        (b) => b.buildingId === farmBuilding.id,
      ),
    ).toBeUndefined();

    // D. Planting bed 0 updates openBeds & firstEmptyBedIndex; planting ALL beds hides the sprout cue
    const plant0 = plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT');
    expect(plant0.ok).toBe(true);
    if (!plant0.ok) return;
    const afterOnePlanted = collectWorldActionBubbles(plant0.newState, null).find(
      (b) => b.buildingId === farmBuilding.id,
    );
    expect(afterOnePlanted).toBeDefined();
    expect(afterOnePlanted!.kind).toBe('plantable');
    expect(afterOnePlanted!.openBeds).toBe(totalBeds - 1);
    expect(afterOnePlanted!.firstEmptyBedIndex).toBe(1);

    let allPlantedState = plant0.newState;
    for (let bi = 1; bi < totalBeds; bi += 1) {
      const pr = plantFarmBed(allPlantedState, farmTile.row, farmTile.col, bi, 'SEED_WHEAT');
      expect(pr.ok).toBe(true);
      if (pr.ok) allPlantedState = pr.newState;
    }
    expect(
      collectWorldActionBubbles(allPlantedState, null).find(
        (b) => b.buildingId === farmBuilding.id,
      ),
    ).toBeUndefined();

    // E. When crate reaches >= 50% full, Priority 2 `collect` supersedes Priority 5 `plantable`
    const halfCrateWheat = Math.ceil(buildingMaxLocalUnits(farmBuilding) * 0.55);
    const crateHalfFull = setBuildingStoredItems(state, farmBuilding.id, {
      WHEAT: halfCrateWheat,
    });
    const collectSupersedes = collectWorldActionBubbles(crateHalfFull, null).find(
      (b) => b.buildingId === farmBuilding.id,
    );
    expect(collectSupersedes).toBeDefined();
    expect(collectSupersedes!.kind).toBe('collect');
    expect(collectSupersedes!.collectTier).toBe('ready');
  });

  it('never emits a plantable sprout bubble for an unmanned Farm Plot (with or without idle villagers) until a Farmer is assigned and arrived', () => {
    let state = generateInitialTownState({
      worldSeed: 5520,
      populateWilderness: false,
      initialTrueTimestampMillis: 1_700_000_000_000,
    });
    state = {
      ...state,
      pantryRations: 500,
      inventory: { WOOD: 1_000, STONE: 1_000 },
      seedPouch: { SEED_WHEAT: 6 },
    };

    // Place a Logging Camp + Bakery + Farm Plot while TH1 has 2 starter residents
    const placedCamp = findAndPlaceOperationalBuilding(state, 'LOGGING_CAMP');
    state = placedCamp.state;
    const placedBakery = findAndPlaceOperationalBuilding(state, 'BAKERY');
    state = placedBakery.state;
    const placedFarm = findAndPlaceOperationalBuilding(state, 'FARM_PLOT');
    state = placedFarm.state;

    const campTile = state.tiles.find((t) => t.building?.id === placedCamp.building.id)!;
    const bakTile = state.tiles.find((t) => t.building?.id === placedBakery.building.id)!;
    const farmTile = state.tiles.find((t) => t.building?.id === placedFarm.building.id)!;

    // 1. With idle starter villagers & 0 assigned on Farm Plot -> emits `unassigned`, NEVER `plantable`
    const idleBubbles = collectWorldActionBubbles(state, null);
    const farmWithIdle = idleBubbles.find((b) => b.buildingId === placedFarm.building.id);
    expect(farmWithIdle).toBeDefined();
    expect(farmWithIdle!.kind).toBe('unassigned');
    expect(idleBubbles.some((b) => b.kind === 'plantable')).toBe(false);

    // 2. Assign both starter villagers (Logging Camp + Bakery) -> 0 idle villagers left -> unmanned Farm Plot emits NO bubble (zero `plantable`)
    const staffed1 = assignWorkers(state, campTile.row, campTile.col, 1);
    expect(staffed1.ok).toBe(true);
    if (!staffed1.ok) return;
    const staffedCamp = assignWorkers(staffed1.newState, bakTile.row, bakTile.col, 1);
    expect(staffedCamp.ok).toBe(true);
    if (!staffedCamp.ok) return;
    const noIdleBubbles = collectWorldActionBubbles(staffedCamp.newState, null);
    expect(noIdleBubbles.find((b) => b.buildingId === placedFarm.building.id)).toBeUndefined();
    expect(noIdleBubbles.some((b) => b.kind === 'plantable')).toBe(false);

    // 3. Reassign one villager to the Farm Plot with physical arrival gating -> suppressed while en route, emits `plantable` once arrived!
    const unstaffedCamp = assignWorkers(staffedCamp.newState, campTile.row, campTile.col, -1);
    expect(unstaffedCamp.ok).toBe(true);
    if (!unstaffedCamp.ok) return;
    const enRouteFarm = assignWorkers(unstaffedCamp.newState, farmTile.row, farmTile.col, 1, {
      awaitPhysicalArrival: true,
    });
    expect(enRouteFarm.ok).toBe(true);
    if (!enRouteFarm.ok) return;
    expect(
      collectWorldActionBubbles(enRouteFarm.newState, null).find(
        (b) => b.buildingId === placedFarm.building.id,
      ),
    ).toBeUndefined();

    const arrived = markJobWorkerArrived(enRouteFarm.newState, 'WORKER', placedFarm.building.id);
    expect(arrived.ok).toBe(true);
    if (!arrived.ok) return;
    const farmArrivedBubble = collectWorldActionBubbles(arrived.newState, null).find(
      (b) => b.buildingId === placedFarm.building.id,
    );
    expect(farmArrivedBubble).toBeDefined();
    expect(farmArrivedBubble!.kind).toBe('plantable');
  });
});
