import { describe, expect, it } from 'vitest';
import {
  ALL_PATH_TYPES,
  MAX_BATCH_TILE_OPS,
  PATH_DEFINITIONS,
  applyDevFinishTimers,
  batchTileItems,
  beginBuildPreview,
  buildCostFor,
  canBranchPathFromTile,
  canPlaceBuilding,
  checkBuildingPlacementCell,
  confirmBuildPlacement,
  cumulativeInvestmentForBuilding,
  demolishBuilding,
  doesWallConnectTo,
  findMicroPath,
  generateInitialTownState,
  getItemCount,
  getPathAt,
  getResolvedPathAt,
  getWallConnectionKind,
  isDirectionalChainPathType,
  isMovableBuildingType,
  isRimBuildingType,
  isTwoByOnePathType,
  isTwoByTwoPathType,
  isWalkableForVillager,
  moveBuilding,
  pathSpeedMultiplierAt,
  placeTileItem,
  removeTileItem,
  snapRoadCoord,
  updateBuildPreview,
  upgradeBuilding,
  validDirectionalPathGhostCoords,
  type EngineActionResult,
  type TownState,
} from '../../src/core';

function okState(res: EngineActionResult): TownState {
  if (!res.ok) throw new Error(`${res.code}: ${res.message}`);
  return res.newState;
}

function townAtTh(thLevel: number): TownState {
  let state = generateInitialTownState({ populateWilderness: false });
  state = {
    ...state,
    pantryRations: 5_000,
    inventory: {
      WOOD: 200_000,
      STONE: 200_000,
      WHEAT: 200_000,
      WOOL: 100_000,
      MILLED_LUMBER: 100_000,
      CUT_STONE: 100_000,
      WOVEN_CLOTH: 50_000,
      EGG: 100,
      CARROT_CAKE: 100,
      CHEESE: 100,
      SMOKED_FISH: 100,
      BEEF_STEW: 100,
      PUMPKIN_PIE: 100,
      SMOKED_HAM: 100,
      HEARTY_POT_PIE: 100,
      GRAND_FEAST: 100,
    },
  };
  const placeCot = () => {
    for (let r = 20; r <= 90; r += 8) {
      for (let c = 20; c <= 90; c += 8) {
        const res = confirmBuildPlacement(state, 'COTTAGE', r, c);
        if (res.ok) {
          state = okState(applyDevFinishTimers(res.newState, 'BUILDS'));
          return true;
        }
      }
    }
    return false;
  };
  for (let i = 0; i < 3; i += 1) placeCot();
  for (let lv = 1; lv < thLevel; lv += 1) {
    // Place any newly unlocked Cottages and level all Cottages up before upgrading TH
    while (placeCot()) {
      // keep filling up to current cap
    }
    for (const tile of state.tiles) {
      if (tile.building?.type === 'COTTAGE' && tile.building.level < lv) {
        let curLv = tile.building.level;
        while (curLv < lv) {
          const cu = upgradeBuilding(state, tile.row, tile.col);
          if (!cu.ok) break;
          state = okState(applyDevFinishTimers(cu.newState, 'BUILDS'));
          curLv += 1;
        }
      }
    }
    state = okState(upgradeBuilding(state, 3, 3));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    state = { ...state, wildTrees: [], groundObstacles: [], ponds: [] };
  }
  return state;
}

describe('v1.0 Placement, Free Moves, 50% Demolish Refunds, 11 Paths & Walkable Gates', () => {
  it('never deducts materials during preview and deducts atomically on confirm', () => {
    const state = generateInitialTownState({ populateWilderness: false });
    const prev = beginBuildPreview(state, 'COTTAGE', 20, 20, false);
    expect(prev.isValid).toBe(true);
    expect(getItemCount(state.inventory, 'WOOD')).toBe(
      getItemCount(generateInitialTownState({ populateWilderness: false }).inventory, 'WOOD'),
    );

    const movedPrev = updateBuildPreview(state, prev, 40, 20, true);
    expect(movedPrev.isValid).toBe(true);
    expect(movedPrev.rotated).toBe(true);

    const confirmed = okState(
      confirmBuildPlacement(state, movedPrev.type, movedPrev.microRow, movedPrev.microCol, movedPrev.rotated),
    );
    const cost = buildCostFor('COTTAGE');
    expect('gold' in cost).toBe(false);
    expect(getItemCount(confirmed.inventory, 'WOOD')).toBe(
      getItemCount(state.inventory, 'WOOD') - (cost.items.WOOD ?? 0),
    );
  });

  it('moves buildings for free, refunds 50% of overwritten roads clamped to cap, and blocks moving rim buildings', () => {
    expect(isRimBuildingType('LOGGING_CAMP')).toBe(true);
    expect(isRimBuildingType('STONE_QUARRY')).toBe(true);
    expect(isMovableBuildingType('LOGGING_CAMP')).toBe(false);
    expect(isMovableBuildingType('COTTAGE')).toBe(true);
    expect(isMovableBuildingType('FARM_PLOT')).toBe(true);

    let state = townAtTh(4);
    state = { ...state, inventory: { WOOD: 300, STONE: 300, MILLED_LUMBER: 50, CUT_STONE: 50 } };
    state = okState(placeTileItem(state, 60, 60, 'DIRT_PATH'));
    state = okState(placeTileItem(state, 60, 62, 'COBBLE_PATH'));

    const cot = state.tiles.find((t) => t.building?.type === 'COTTAGE')!.building!;
    expect(checkBuildingPlacementCell(state, 'COTTAGE', 60, 60, cot.id)).toBe('REFUND_ROAD');

    const woodBefore = getItemCount(state.inventory, 'WOOD');
    const stoneBefore = getItemCount(state.inventory, 'STONE');
    const lumberBefore = getItemCount(state.inventory, 'MILLED_LUMBER');

    const moved = okState(moveBuilding(state, cot.id, 60, 60, false));
    expect(getItemCount(moved.inventory, 'WOOD')).toBe(
      woodBefore +
        Math.floor((PATH_DEFINITIONS.DIRT_PATH.cost.items.WOOD ?? 0) * 0.5) +
        Math.floor((PATH_DEFINITIONS.COBBLE_PATH.cost.items.WOOD ?? 0) * 0.5),
    );
    expect(getItemCount(moved.inventory, 'STONE')).toBe(
      stoneBefore +
        Math.floor((PATH_DEFINITIONS.DIRT_PATH.cost.items.STONE ?? 0) * 0.5) +
        Math.floor((PATH_DEFINITIONS.COBBLE_PATH.cost.items.STONE ?? 0) * 0.5),
    );
    expect(getItemCount(moved.inventory, 'MILLED_LUMBER')).toBe(
      lumberBefore +
        Math.floor((PATH_DEFINITIONS.COBBLE_PATH.cost.items.MILLED_LUMBER ?? 0) * 0.5),
    );
    expect(getPathAt(moved, 60, 60)).toBeUndefined();
    expect(getPathAt(moved, 60, 62)).toBeUndefined();
  });

  it('refunds 50% of cumulative materials on demolish and protects Town Hall and last Cottage', () => {
    let state = townAtTh(2);
    state = { ...state, inventory: { WOOD: 300, STONE: 300 } };
    const thTile = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;
    const failTh = demolishBuilding(state, thTile.row, thTile.col);
    expect(failTh.ok).toBe(false);
    if (!failTh.ok) expect(failTh.code).toBe('CANNOT_DEMOLISH_TOWN_HALL');

    // Place a Farm Plot and demolish it -> 50% item refund
    state = okState(confirmBuildPlacement(state, 'FARM_PLOT', 42, 42));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const invCost = cumulativeInvestmentForBuilding('FARM_PLOT', 1, false);
    const woodBefore = getItemCount(state.inventory, 'WOOD');
    const stoneBefore = getItemCount(state.inventory, 'STONE');

    state = okState(demolishBuilding(state, farmTile.row, farmTile.col));
    expect(getItemCount(state.inventory, 'WOOD')).toBe(
      woodBefore + Math.floor((invCost.items.WOOD ?? 0) * 0.5),
    );
    expect(getItemCount(state.inventory, 'STONE')).toBe(
      stoneBefore + Math.floor((invCost.items.STONE ?? 0) * 0.5),
    );

    // Demolish cottages down to the last 1 -> last Cottage is protected when unable to rebuild
    while (state.tiles.filter((t) => t.building?.type === 'COTTAGE').length > 1) {
      const ct = state.tiles.find((t) => t.building?.type === 'COTTAGE')!;
      state = okState(demolishBuilding(state, ct.row, ct.col));
    }
    const brokeState: TownState = { ...state, inventory: {} };
    const lastCot = brokeState.tiles.find((t) => t.building?.type === 'COTTAGE')!;
    const failLast = demolishBuilding(brokeState, lastCot.row, lastCot.col);
    expect(failLast.ok).toBe(false);
    if (!failLast.ok) expect(failLast.code).toBe('LAST_COTTAGE_PROTECTED');
  });

  it('supports all 11 paths/borders/gates/lights/furniture, directional chain arrows, walkable gates, and path speed multipliers', () => {
    expect(ALL_PATH_TYPES.length).toBe(11);
    expect(isTwoByTwoPathType('DIRT_PATH')).toBe(true);
    expect(isTwoByTwoPathType('COBBLE_PATH')).toBe(true);
    expect(isTwoByOnePathType('WOOD_BENCH')).toBe(true);
    expect(isDirectionalChainPathType('DIRT_PATH')).toBe(true);
    expect(isDirectionalChainPathType('WOOD_FENCE')).toBe(true);
    expect(canBranchPathFromTile('DIRT_PATH', 'DIRT_PATH')).toBe(true);
    expect(snapRoadCoord(41, 43)).toEqual({ row: 40, col: 42 });

    let state = townAtTh(6);

    // Place Dirt Path, then upgrade Dirt -> Cobble in place (refunds Dirt cost)
    const openRow = 74;
    const openCol = 74;
    state = okState(placeTileItem(state, openRow, openCol, 'DIRT_PATH'));
    expect(pathSpeedMultiplierAt(state, openRow, openCol)).toBe(PATH_DEFINITIONS.DIRT_PATH.speedMultiplier);
    state = okState(placeTileItem(state, openRow, openCol, 'COBBLE_PATH'));
    expect(getResolvedPathAt(state, openRow + 1, openCol + 1)?.type).toBe('COBBLE_PATH');
    expect(pathSpeedMultiplierAt(state, openRow, openCol)).toBe(PATH_DEFINITIONS.COBBLE_PATH.speedMultiplier);

    // Directional ghost arrows on open meadow
    const ghosts = validDirectionalPathGhostCoords(state, { row: openRow, col: openCol }, 'COBBLE_PATH');
    expect(ghosts.length).toBeGreaterThanOrEqual(2);

    // Wood Fence blocks movement while Wood Gate stays walkable and connects cleanly as a wall
    const fenceRow = 80;
    const fenceCol = 74;
    state = okState(placeTileItem(state, fenceRow, fenceCol, 'WOOD_FENCE'));
    state = okState(placeTileItem(state, fenceRow, fenceCol + 1, 'WOOD_GATE'));
    state = okState(placeTileItem(state, fenceRow, fenceCol + 3, 'WOOD_FENCE'));
    expect(isWalkableForVillager(state, fenceRow, fenceCol)).toBe(false);
    expect(isWalkableForVillager(state, fenceRow, fenceCol + 1)).toBe(true);
    expect(getWallConnectionKind(state, fenceRow, fenceCol + 1, undefined, undefined, 'WOOD_FENCE')).toBe('path');
    expect(doesWallConnectTo(state, fenceRow, fenceCol + 1, undefined, undefined, 'WOOD_FENCE')).toBe(true);

    // A* pathfinding routes cleanly through the open Wood Gate
    const route = findMicroPath(state, { row: fenceRow - 1, col: fenceCol + 1 }, { row: fenceRow + 1, col: fenceCol + 1 });
    expect(route.length).toBeGreaterThan(0);

    // Removing a tile refunds 100% of its cost
    state = { ...state, inventory: { WOOD: 300, STONE: 300 } };
    const woodBeforeRem = getItemCount(state.inventory, 'WOOD');
    state = okState(removeTileItem(state, fenceRow, fenceCol));
    expect(getPathAt(state, fenceRow, fenceCol)).toBeUndefined();
    expect(getItemCount(state.inventory, 'WOOD')).toBe(
      woodBeforeRem + Math.floor((PATH_DEFINITIONS.WOOD_FENCE.cost.items.WOOD ?? 0) * 0.5),
    );

    // Verify canPlaceBuilding rejects overlapping a fence construct
    expect(canPlaceBuilding(state, 'COTTAGE', fenceRow - 2, fenceCol + 3).ok).toBe(false);
  });

  it('uses Stone-only costs for Dirt Path (4 Stone) and Stone Path (20 Stone, 16 Stone net upgrade) and names all stone paths/decor Stone (never Cobblestone)', () => {
    expect(PATH_DEFINITIONS.DIRT_PATH.cost.items).toEqual({ STONE: 4 });
    expect(PATH_DEFINITIONS.COBBLE_PATH.cost.items).toEqual({ STONE: 20 });
    expect(PATH_DEFINITIONS.COBBLE_PATH.displayName).toBe('Stone Path');
    expect(PATH_DEFINITIONS.STONE_WALL.displayName).toBe('Stone Wall');
    expect(PATH_DEFINITIONS.STONE_GATE.displayName).toBe('Stone Gate');
    expect(PATH_DEFINITIONS.STONE_ARCH_GATE.displayName).toBe('Arched Stone Gate');

    for (const pt of ALL_PATH_TYPES) {
      expect(PATH_DEFINITIONS[pt].displayName.toLowerCase()).not.toContain('cobble');
    }

    // Upgrading an existing Dirt Path (4 Stone) in-place to Stone Path (20 Stone) only needs 16 net Stone
    let state = townAtTh(4);
    state = { ...state, inventory: { STONE: 20 } };
    state = okState(placeTileItem(state, 60, 60, 'DIRT_PATH'));
    expect(getItemCount(state.inventory, 'STONE')).toBe(16);

    // Exactly 16 Stone left -> upgrades cleanly in-place to Stone Path with 0 Stone remaining!
    state = okState(placeTileItem(state, 60, 60, 'COBBLE_PATH'));
    expect(getResolvedPathAt(state, 60, 60)?.type).toBe('COBBLE_PATH');
    expect(getItemCount(state.inventory, 'STONE')).toBe(0);

    // With only 15 Stone, upgrading Dirt -> Stone Path is rejected
    state = { ...state, inventory: { STONE: 19 } };
    state = okState(placeTileItem(state, 60, 62, 'DIRT_PATH'));
    expect(getItemCount(state.inventory, 'STONE')).toBe(15);
    const shortUpgrade = placeTileItem(state, 60, 62, 'COBBLE_PATH');
    expect(shortUpgrade.ok).toBe(false);
    if (!shortUpgrade.ok) expect(shortUpgrade.code).toBe('INSUFFICIENT_RESOURCES');
  });

  it('places and moves a 6x6 Cottage onto open grass inside a macro plot whose host slot is held by a straddling neighbor', () => {
    let state = generateInitialTownState({ populateWilderness: false });
    state = { ...state, inventory: { WOOD: 500, STONE: 500, WHEAT: 100 } };

    // Move Town Hall (10x10) to microRow 40, microCol 39 so it straddles macro plots (4,3) & (4,4)
    // and claims macro tile (4,3) as its host slot while leaving micro 42..47, 31..36 wide open.
    const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!;
    state = okState(moveBuilding(state, th.id, 40, 39, false));
    const movedTh = state.tiles.find((t) => t.building?.id === th.id)!.building!;
    expect(movedTh.row).toBe(4);
    expect(movedTh.col).toBe(3);

    // Placing a brand-new 6x6 Cottage strictly inside macro plot (4,3) on open grass must succeed.
    expect(canPlaceBuilding(state, 'COTTAGE', 42, 31, false).ok).toBe(true);
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 42, 31, false));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    const placedCot = state.tiles.find(
      (t) => t.building?.type === 'COTTAGE' && t.building.microRow === 42 && t.building.microCol === 31,
    );
    expect(placedCot).toBeDefined();
    expect(placedCot!.terrain).toBe('GRASS');

    // Moving another Cottage from center into a second open spot inside an occupied macro plot also succeeds.
    state = okState(confirmBuildPlacement(state, 'COTTAGE', 20, 20, false));
    state = okState(applyDevFinishTimers(state, 'BUILDS'));
    const cot2 = state.tiles.find(
      (t) => t.building?.type === 'COTTAGE' && t.building.microRow === 20 && t.building.microCol === 20,
    )!.building!;
    // Move cot1 away first, then move cot2 into (42, 31) while TH still owns host tile (4,3)
    state = okState(moveBuilding(state, placedCot!.building!.id, 20, 30, false));
    expect(canPlaceBuilding(state, 'COTTAGE', 42, 31, false, cot2.id).ok).toBe(true);
    state = okState(moveBuilding(state, cot2.id, 42, 31, false));
    const finalCot2Tile = state.tiles.find((t) => t.building?.id === cot2.id)!;
    expect(finalCot2Tile.terrain).toBe('GRASS');
    expect(finalCot2Tile.building!.microRow).toBe(42);
    expect(finalCot2Tile.building!.microCol).toBe(31);
  });

  it('applies atomic batchTileItems strokes up to MAX_BATCH_TILE_OPS (64) with benign partial skips and full refund on removals', () => {
    expect(MAX_BATCH_TILE_OPS).toBe(64);
    let state = townAtTh(4);
    // Dirt path costs 4 Stone each -> 12 Stone allows 3 roads, 4th trailing road fails benignly without rolling back the first 3!
    state = { ...state, inventory: { STONE: 12, WOOD: 20 } };

    // Empty & > 64 batches rejected
    expect(batchTileItems(state, []).ok).toBe(false);
    const tooBig = Array.from({ length: MAX_BATCH_TILE_OPS + 1 }, (_, i) => ({
      op: 'PLACE' as const,
      microRow: 60,
      microCol: 20 + i,
      pathType: 'WOOD_FENCE' as const,
    }));
    expect(batchTileItems(state, tooBig).ok).toBe(false);

    // Stroke with: 3 valid Dirt Paths + 1 duplicate (benign skip) + 1 trailing unaffordable Dirt Path (benign skip)
    const placedRes = batchTileItems(state, [
      { op: 'PLACE', microRow: 60, microCol: 60, pathType: 'DIRT_PATH' },
      { op: 'PLACE', microRow: 60, microCol: 60, pathType: 'DIRT_PATH' }, // duplicate
      { op: 'PLACE', microRow: 60, microCol: 62, pathType: 'DIRT_PATH' },
      { op: 'PLACE', microRow: 60, microCol: 64, pathType: 'DIRT_PATH' },
      { op: 'PLACE', microRow: 60, microCol: 66, pathType: 'DIRT_PATH' }, // unaffordable
    ]);
    expect(placedRes.ok).toBe(true);
    if (placedRes.ok) {
      expect(placedRes.message).toBe('Placed 3 tiles.');
      state = placedRes.newState;
    }
    expect(getPathAt(state, 60, 60)).toBe('DIRT_PATH');
    expect(getPathAt(state, 60, 62)).toBe('DIRT_PATH');
    expect(getPathAt(state, 60, 64)).toBe('DIRT_PATH');
    expect(getPathAt(state, 60, 66)).toBeUndefined();
    expect(getItemCount(state.inventory, 'STONE')).toBe(0);

    // All-skipped batch returns the first failure code
    const allDup = batchTileItems(state, [
      { op: 'PLACE', microRow: 60, microCol: 60, pathType: 'DIRT_PATH' },
      { op: 'PLACE', microRow: 60, microCol: 62, pathType: 'DIRT_PATH' },
    ]);
    expect(allDup.ok).toBe(false);
    if (!allDup.ok) expect(allDup.code).toBe('PATH_ALREADY_EXISTS');

    // Batch remove refunds 50% of Stone cleanly (clamped to cap — blocks ground-storage laundering)
    const remRes = batchTileItems(state, [
      { op: 'REMOVE', microRow: 60, microCol: 60 },
      { op: 'REMOVE', microRow: 60, microCol: 62 },
      { op: 'REMOVE', microRow: 60, microCol: 70 }, // empty cell benign skip
    ]);
    expect(remRes.ok).toBe(true);
    if (remRes.ok) {
      expect(remRes.message).toBe('Removed 2 tiles.');
      expect(getItemCount(remRes.newState.inventory, 'STONE')).toBe(4);
      expect(getPathAt(remRes.newState, 60, 60)).toBeUndefined();
      expect(getPathAt(remRes.newState, 60, 62)).toBeUndefined();
      expect(getPathAt(remRes.newState, 60, 64)).toBe('DIRT_PATH');
    }
  });
});
