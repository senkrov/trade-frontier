import { describe, expect, it } from 'vitest';
import {
  GROUND_OBSTACLE_SPECS,
  MAX_ISLAND_PONDS,
  POND_MAX_FISH,
  POND_SIZE_SPECS,
  POND_TOWN_HALL_CLEARANCE_CELLS,
  TREE_REGROWTH_INTERVAL_SECONDS,
  TREE_SPECIES_LIST,
  TREE_STAGE_SPECS,
  applyDevFinishTimers,
  applyElapsedTrueTime,
  canPlaceBuilding,
  confirmBuildPlacement,
  describePondClearing,
  evaluatePondNormalizedDist,
  generateBaseTilesForLevel,
  generateInitialTownState,
  generateProceduralPond,
  getItemCount,
  inferPondSize,
  isPondWithinInlandSafeBuffer,
  placeTileItem,
  pondFillRationCost,
  rollOutskirtsNaturalRegrowth,
  rollOutskirtsObstacleRegrowth,
  rollOutskirtsWildTreeRegrowth,
  rollWeightedPondSize,
  startObstacleClear,
  startPondFill,
  startTreeChop,
  upgradeBuilding,
  type EngineActionResult,
  type GroundObstacleKind,
  type NaturalPond,
  type PondSize,
  type TownState,
  type TreeGrowthStage,
} from '../../src/core';

function okState(res: EngineActionResult): TownState {
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(`${res.code}: ${res.message}`);
  return res.newState;
}

describe('v1.0 3x3 Wild Trees, Outskirts Regrowth, 4 Ground Obstacles & Procedural Fishable Ponds', () => {
  it('spawns uncrowded OAK/PINE/BIRCH trees (5..8), 4 ground obstacles (2..4), and EXACTLY 1 fishable pond on every starter town', () => {
    const seeds = [
      101, 2026_0501, 424242, 999_999, 7777, 12345, 54321, 88888,
      1, 2, 3, 4, 5, 17, 42, 31415, 65537, 111111, 222222, 333333,
    ];

    for (const seed of seeds) {
      const state = generateInitialTownState({ worldSeed: seed, populateWilderness: true });

      // Strictly 1 starter pond on every seed!
      expect(state.ponds.length, `seed ${seed} must have exactly 1 starter pond`).toBe(1);

      // Decluttered starter wilderness: airy 5..8 wild trees (with >=1 Sapling) and 2..4 ground obstacles
      expect(state.wildTrees.length, `seed ${seed} wildTrees >= 5`).toBeGreaterThanOrEqual(5);
      expect(state.wildTrees.length, `seed ${seed} wildTrees <= 8`).toBeLessThanOrEqual(8);
      expect(state.wildTrees.some((t) => t.stage === 'SAPLING')).toBe(true);
      expect(state.groundObstacles.length, `seed ${seed} obstacles >= 2`).toBeGreaterThanOrEqual(2);
      expect(state.groundObstacles.length, `seed ${seed} obstacles <= 4`).toBeLessThanOrEqual(4);

      const isOnStarterGateLane = (r: number, c: number): boolean =>
        ((r === 34 || r === 35) && c >= 40 && c <= 49) ||
        ((c === 34 || c === 35) && r >= 40 && r <= 49);

      for (const pond of state.ponds) {
        const size = inferPondSize(pond);
        const spec = POND_SIZE_SPECS[size];
        expect(pond.size).toBe(size);
        expect(pond.name).toBe(spec.displayName);
        expect(pond.fishAvailable).toBe(POND_MAX_FISH);
        expect(pond.shape).toBeDefined();
        expect(pond.shape!.aspect).toBeGreaterThanOrEqual(0.87);
        expect(pond.shape!.aspect).toBeLessThanOrEqual(1.0);
        expect(pond.cells.length).toBeGreaterThanOrEqual(spec.minCells);
        expect(pond.cells.length).toBeLessThanOrEqual(spec.maxCells);
        expect(isPondWithinInlandSafeBuffer(pond.cells, state.tiles)).toBe(true);
        for (const cell of pond.cells) {
          expect(isOnStarterGateLane(cell.row, cell.col)).toBe(false);
          expect(Math.hypot(cell.row - 35, cell.col - 35)).toBeGreaterThanOrEqual(
            POND_TOWN_HALL_CLEARANCE_CELLS - 0.01,
          );
          expect(
            evaluatePondNormalizedDist(pond.shape!, (cell.col + 0.5) * 0.5, (cell.row + 0.5) * 0.5),
          ).toBeLessThanOrEqual(1.0001);
        }
      }

      for (const tree of state.wildTrees) {
        expect(TREE_SPECIES_LIST).toContain(tree.species);
        expect(['SAPLING', 'MATURE', 'ANCIENT']).toContain(tree.stage);
        for (let dr = 0; dr < 2; dr += 1) {
          for (let dc = 0; dc < 2; dc += 1) {
            expect(isOnStarterGateLane(tree.microRow + dr, tree.microCol + dc)).toBe(false);
          }
        }
      }

      for (const obs of state.groundObstacles) {
        expect(obs.kind in GROUND_OBSTACLE_SPECS).toBe(true);
        const sz = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
        for (let dr = 0; dr < sz; dr += 1) {
          for (let dc = 0; dc < sz; dc += 1) {
            expect(isOnStarterGateLane(obs.microRow + dr, obs.microCol + dc)).toBe(false);
          }
        }
      }
    }

    const a = generateInitialTownState({ worldSeed: 123456, populateWilderness: true });
    const b = generateInitialTownState({ worldSeed: 123456, populateWilderness: true });
    expect(a.ponds).toEqual(b.ponds);
    expect(a.wildTrees).toEqual(b.wildTrees);
    expect(a.groundObstacles).toEqual(b.groundObstacles);
  });

  it('grows wild trees across SAPLING -> MATURE -> ANCIENT and deducts Pantry Rations upfront when chopping/clearing/filling', () => {
    const t0 = 1_000_000;
    let state = generateInitialTownState({
      worldSeed: 555,
      populateWilderness: true,
      initialTrueTimestampMillis: t0,
    });

    const sapling = state.wildTrees.find((t) => t.stage === 'SAPLING') ?? state.wildTrees[0]!;
    const obs = state.groundObstacles[0]!;
    const pond = state.ponds[0]!;

    expect(canPlaceBuilding(state, 'COTTAGE', obs.microRow, obs.microCol).ok).toBe(false);

    if (sapling.stage === 'SAPLING') {
      const saplingToMatureMs = TREE_STAGE_SPECS.SAPLING.growthToNextSeconds! * 1_000;
      const matureToAncientMs = TREE_STAGE_SPECS.MATURE.growthToNextSeconds! * 1_000;
      expect(TREE_STAGE_SPECS.SAPLING.growthToNextSeconds!).toBeGreaterThanOrEqual(12 * 3_600);
      expect(TREE_STAGE_SPECS.MATURE.growthToNextSeconds!).toBeGreaterThan(24 * 3_600);

      // Still a sapling just under 12h, becomes MATURE at 12h
      const after11h = okState(applyElapsedTrueTime(state, t0 + 11 * 3_600_000));
      expect(after11h.wildTrees.find((t) => t.id === sapling.id)?.stage).toBe('SAPLING');
      const after12h = okState(applyElapsedTrueTime(after11h, t0 + saplingToMatureMs));
      expect(after12h.wildTrees.find((t) => t.id === sapling.id)?.stage).toBe('MATURE');

      // Still MATURE after 24h in MATURE stage, becomes ANCIENT after > 1 full day (36h)
      const afterPlus24h = okState(
        applyElapsedTrueTime(after12h, t0 + saplingToMatureMs + 24 * 3_600_000),
      );
      expect(afterPlus24h.wildTrees.find((t) => t.id === sapling.id)?.stage).toBe('MATURE');
      const afterAncient = okState(
        applyElapsedTrueTime(afterPlus24h, t0 + saplingToMatureMs + matureToAncientMs),
      );
      expect(afterAncient.wildTrees.find((t) => t.id === sapling.id)?.stage).toBe('ANCIENT');
    }

    // With 0 Rations (Starving), chopping, clearing, and filling STILL SUCCEED at 50% speed (zero deadlock!)
    const hungryState: TownState = { ...state, pantryRations: 0 };
    expect(startTreeChop(hungryState, sapling.id).ok).toBe(true);
    expect(startObstacleClear(hungryState, obs.id).ok).toBe(true);
    expect(startPondFill(hungryState, pond.id).ok).toBe(true);

    // Start with exact 100 Town Food & empty inventory to verify 0 upfront deduction & background completion penalties
    state = { ...state, pantryRations: 100, inventory: {} };

    // Chop wild tree -> 0 upfront deduction, deducts pantryRationCost on completion & yields exact Wood
    const treeSpec = TREE_STAGE_SPECS[sapling.stage];
    const chop = startTreeChop(state, sapling.id);
    expect(chop.ok).toBe(true);
    if (!chop.ok) return;
    expect(chop.newState.pantryRations).toBe(100);
    state = okState(
      applyElapsedTrueTime(chop.newState, t0 + treeSpec.chopSeconds * 1000, {
        autoCompleteArrivedClearing: true,
      }),
    );
    expect(state.pantryRations).toBe(100 - treeSpec.pantryRationCost);
    expect(state.wildTrees.some((t) => t.id === sapling.id)).toBe(false);
    expect(getItemCount(state.inventory, 'WOOD')).toBe(treeSpec.woodYield);

    // Clear ground obstacle -> 0 upfront deduction, deducts pantryRationCost on completion & yields exact Wood or Stone
    const obsSpec = GROUND_OBSTACLE_SPECS[obs.kind];
    const rationsBeforeObs = state.pantryRations;
    const clearObs = startObstacleClear(state, obs.id);
    expect(clearObs.ok).toBe(true);
    if (!clearObs.ok) return;
    expect(clearObs.newState.pantryRations).toBe(rationsBeforeObs);
    state = okState(
      applyElapsedTrueTime(
        clearObs.newState,
        state.lastTrueTimestampMillis + obsSpec.clearSeconds * 1000,
        { autoCompleteArrivedClearing: true },
      ),
    );
    expect(state.pantryRations).toBe(rationsBeforeObs - obsSpec.pantryRationCost);
    expect(state.groundObstacles.some((o) => o.id === obs.id)).toBe(false);
    if (obsSpec.yieldItem === 'WOOD') {
      expect(getItemCount(state.inventory, 'WOOD')).toBe(treeSpec.woodYield + obsSpec.yieldAmount);
    } else {
      expect(getItemCount(state.inventory, 'STONE')).toBe(obsSpec.yieldAmount);
    }

    // Fill procedural pond -> 0 upfront deduction, deducts tier-scaled Rations on completion & pond disappears
    const pondCost = pondFillRationCost(pond);
    const rationsBeforePond = state.pantryRations;
    const fill = startPondFill(state, pond.id);
    expect(fill.ok).toBe(true);
    if (!fill.ok) return;
    expect(fill.newState.pantryRations).toBe(rationsBeforePond);
    state = okState(
      applyElapsedTrueTime(
        fill.newState,
        state.lastTrueTimestampMillis + pond.fillDurationSeconds * 1000,
        { autoCompleteArrivedClearing: true },
      ),
    );
    expect(state.pantryRations).toBe(rationsBeforePond - pondCost);
    expect(state.ponds.some((p) => p.id === pond.id)).toBe(false);
  });

  it('allows dispatching clearing jobs even at 0 Food (50% speed) and deducts exact background completion costs when Food > 0', () => {
    const base = generateInitialTownState({ populateWilderness: false });

    const treeStages: readonly TreeGrowthStage[] = ['SAPLING', 'MATURE', 'ANCIENT'];
    for (const stage of treeStages) {
      const req = TREE_STAGE_SPECS[stage].pantryRationCost;
      const hungryState: TownState = {
        ...base,
        pantryRations: 0,
        wildTrees: [
          {
            id: `t_${stage}`,
            species: 'OAK',
            stage,
            microRow: 22,
            microCol: 22,
            growthSecondsElapsed: 0,
            variantSeed: 1,
            clearingJob: null,
          },
        ],
      };
      const atZero = startTreeChop(hungryState, `t_${stage}`);
      expect(atZero.ok).toBe(true);
      if (atZero.ok) {
        const doneAtZero = okState(
          applyElapsedTrueTime(
            atZero.newState,
            atZero.newState.lastTrueTimestampMillis + TREE_STAGE_SPECS[stage].chopSeconds * 2000,
            { autoCompleteArrivedClearing: true },
          ),
        );
        expect(doneAtZero.wildTrees).toHaveLength(0);
        expect(doneAtZero.pantryRations).toBe(0);
      }

      const atReq = startTreeChop({ ...hungryState, pantryRations: req }, `t_${stage}`);
      expect(atReq.ok).toBe(true);
      if (atReq.ok) {
        const done = okState(
          applyElapsedTrueTime(
            atReq.newState,
            atReq.newState.lastTrueTimestampMillis + TREE_STAGE_SPECS[stage].chopSeconds * 2000,
            { autoCompleteArrivedClearing: true },
          ),
        );
        expect(done.pantryRations).toBe(0);
      }
    }

    const obsKinds: readonly GroundObstacleKind[] = [
      'BRAMBLES',
      'FIELD_STONE',
      'DENSE_SHRUB',
      'MOSSY_BOULDER',
    ];
    for (const kind of obsKinds) {
      const req = GROUND_OBSTACLE_SPECS[kind].pantryRationCost;
      const hungryState: TownState = {
        ...base,
        pantryRations: 0,
        groundObstacles: [
          {
            id: `o_${kind}`,
            kind,
            microRow: 24,
            microCol: 24,
            variantSeed: 1,
            clearingJob: null,
          },
        ],
      };
      expect(startObstacleClear(hungryState, `o_${kind}`).ok).toBe(true);
      const atReq = startObstacleClear({ ...hungryState, pantryRations: req }, `o_${kind}`);
      expect(atReq.ok).toBe(true);
      if (atReq.ok) {
        expect(atReq.newState.pantryRations).toBe(req);
        const done = okState(
          applyElapsedTrueTime(
            atReq.newState,
            atReq.newState.lastTrueTimestampMillis + GROUND_OBSTACLE_SPECS[kind].clearSeconds * 2000,
            { autoCompleteArrivedClearing: true },
          ),
        );
        expect(done.pantryRations).toBe(0);
      }
    }

    for (const [tier, cellCount] of [
      ['SMALL', 28],
      ['MEDIUM', 62],
      ['LARGE', 120],
    ] as const satisfies readonly [PondSize, number][]) {
      const req = POND_SIZE_SPECS[tier].pantryRationCost;
      const cells = Array.from({ length: cellCount }, (_, idx) => ({
        row: 22 + Math.floor(idx / 12),
        col: 22 + (idx % 12),
      }));
      const pond: NaturalPond = {
        id: `p_${tier}`,
        name: POND_SIZE_SPECS[tier].displayName,
        size: tier,
        cells,
        fillDurationSeconds: POND_SIZE_SPECS[tier].fillSeconds,
        clearingJob: null,
        fishAvailable: POND_MAX_FISH,
        fishRegenElapsedSeconds: 0,
        fishingCooldownRemainingSeconds: 0,
      };
      const hungryState: TownState = {
        ...base,
        pantryRations: 0,
        ponds: [pond],
      };
      const insp = describePondClearing(hungryState, pond);
      expect(insp.size).toBe(tier);
      expect(insp.rationCost).toBe(req);
      expect(insp.canAffordRations).toBe(true);
      expect(startPondFill(hungryState, pond.id).ok).toBe(true);

      const ok = startPondFill({ ...hungryState, pantryRations: req }, pond.id);
      expect(ok.ok).toBe(true);
      if (ok.ok) {
        expect(ok.newState.pantryRations).toBe(req);
        const done = okState(
          applyElapsedTrueTime(
            ok.newState,
            ok.newState.lastTrueTimestampMillis + pond.fillDurationSeconds * 2000,
            { autoCompleteArrivedClearing: true },
          ),
        );
        expect(done.pantryRations).toBe(0);
      }
    }
  });

  it('passively regrows outskirts SAPLING trees (growing over time) AND rocks/brush obstacles while never respawning filled ponds', () => {
    const t0 = 1_000_000;
    let state = generateInitialTownState({
      worldSeed: 777,
      populateWilderness: false,
      initialTrueTimestampMillis: t0,
    });
    state = okState(placeTileItem(state, 24, 24, 'DIRT_PATH'));

    const sproutedSingle = rollOutskirtsWildTreeRegrowth(state);
    expect(sproutedSingle).not.toBeNull();
    expect(sproutedSingle?.stage).toBe('SAPLING');
    expect(sproutedSingle?.growthSecondsElapsed).toBe(0);

    const obsSingle = rollOutskirtsObstacleRegrowth(state);
    expect(obsSingle).not.toBeNull();
    expect(obsSingle!.kind in GROUND_OBSTACLE_SPECS).toBe(true);

    // Every direct tree result from rollOutskirtsNaturalRegrowth MUST spawn as SAPLING
    for (let r = 0; r < 12; r += 1) {
      const res = rollOutskirtsNaturalRegrowth({ ...state, regrowthRollCount: r });
      if (res?.kind === 'tree') {
        expect(res.tree.stage).toBe('SAPLING');
        expect(res.tree.growthSecondsElapsed).toBe(0);
      }
    }

    // Advance 20 passive regrowth ticks (15h): BOTH trees and obstacles passively spawn,
    // earlier saplings grow into MATURE after >= 12h if untouched, and 0 ponds ever passively spawn!
    const afterRegrowth = okState(
      applyElapsedTrueTime(state, t0 + 20 * TREE_REGROWTH_INTERVAL_SECONDS * 1000),
    );
    expect(afterRegrowth.wildTrees.length).toBeGreaterThanOrEqual(1);
    expect(afterRegrowth.groundObstacles.length).toBeGreaterThanOrEqual(1);
    expect(afterRegrowth.ponds.length).toBe(0);
    expect(afterRegrowth.regrowthRollCount).toBe(20);
    expect(afterRegrowth.wildTrees.some((t) => t.stage === 'MATURE' || t.stage === 'ANCIENT')).toBe(
      true,
    );

    for (const tree of afterRegrowth.wildTrees) {
      for (let tr = tree.microRow; tr <= tree.microRow + 1; tr += 1) {
        for (let tc = tree.microCol; tc <= tree.microCol + 1; tc += 1) {
          expect(Math.max(Math.abs(tr - 24), Math.abs(tc - 24))).toBeGreaterThanOrEqual(4);
        }
      }
    }
    for (const obs of afterRegrowth.groundObstacles) {
      const sz = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
      for (let or = obs.microRow; or < obs.microRow + sz; or += 1) {
        for (let oc = obs.microCol; oc < obs.microCol + sz; oc += 1) {
          expect(Math.max(Math.abs(or - 24), Math.abs(oc - 24))).toBeGreaterThanOrEqual(4);
        }
      }
    }

    // Filled starter pond stays permanently gone even after 12 passive regrowth ticks
    let withPond = generateInitialTownState({
      worldSeed: 9001,
      populateWilderness: true,
      initialTrueTimestampMillis: t0,
    });
    expect(withPond.ponds).toHaveLength(1);
    const starterPond = withPond.ponds[0]!;
    const filled = okState(startPondFill(withPond, starterPond.id));
    const afterFill = okState(
      applyElapsedTrueTime(filled, t0 + (starterPond.fillDurationSeconds + 10) * 1000, {
        autoCompleteArrivedClearing: true,
      }),
    );
    expect(afterFill.ponds).toHaveLength(0);
    const muchLater = okState(
      applyElapsedTrueTime(
        afterFill,
        afterFill.lastTrueTimestampMillis + 12 * TREE_REGROWTH_INTERVAL_SECONDS * 1000,
      ),
    );
    expect(muchLater.ponds).toHaveLength(0);
  });

  it('expands procedural ponds on TH upgrades while respecting MAX_ISLAND_PONDS (6) and safe buffers', () => {
    let state: TownState = generateInitialTownState({
      worldSeed: 314159,
      populateWilderness: true,
    });
    state = {
      ...state,
      pantryRations: 5_000,
      inventory: {
        WOOD: 500_000,
        STONE: 500_000,
        WHEAT: 200_000,
        MILLED_LUMBER: 200_000,
        CUT_STONE: 200_000,
        WOOL: 100_000,
        WOVEN_CLOTH: 100_000,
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
      wildTrees: [],
      groundObstacles: [],
    };

    const placeOneCottage = (): boolean => {
      for (let r = 20; r <= 130; r += 2) {
        for (let c = 20; c <= 130; c += 2) {
          const res = confirmBuildPlacement(state, 'COTTAGE', r, c);
          if (res.ok) {
            state = okState(applyDevFinishTimers(res.newState, 'BUILDS'));
            return true;
          }
        }
      }
      return false;
    };

    for (let i = 0; i < 4; i += 1) placeOneCottage();

    const startPonds = state.ponds.length;
    for (let lv = 1; lv < 10; lv += 1) {
      state = okState(upgradeBuilding(state, 3, 3));
      state = okState(applyDevFinishTimers(state, 'BUILDS'));
      if (lv + 1 === 2) placeOneCottage();
      for (const tile of state.tiles) {
        if (tile.building?.type === 'COTTAGE' && tile.building.level < lv + 1) {
          let curLv = tile.building.level;
          while (curLv < lv + 1) {
            const cu = upgradeBuilding(state, tile.row, tile.col);
            if (!cu.ok) break;
            state = okState(applyDevFinishTimers(cu.newState, 'BUILDS'));
            curLv += 1;
          }
        }
      }
    }

    expect(state.ponds.length).toBeGreaterThanOrEqual(startPonds);
    expect(state.ponds.length).toBeLessThanOrEqual(MAX_ISLAND_PONDS);
    for (const pond of state.ponds) {
      expect(isPondWithinInlandSafeBuffer(pond.cells, state.tiles)).toBe(true);
    }
  });

  it('weights pond rarity SMALL > MEDIUM > LARGE and spawns valid circular-organic shapes on open TH4 grass', () => {
    const counts: Record<PondSize, number> = { SMALL: 0, MEDIUM: 0, LARGE: 0 };
    for (let s = 1; s <= 200; s += 1) {
      counts[rollWeightedPondSize(s * 7919, 1)] += 1;
    }
    expect(counts.SMALL).toBeGreaterThan(counts.MEDIUM);
    expect(counts.MEDIUM).toBeGreaterThan(counts.LARGE);
    expect(counts.LARGE).toBeGreaterThanOrEqual(8);

    const tiles = generateBaseTilesForLevel(4, 2026);
    const grassTiles = tiles.filter((t) => t.terrain === 'GRASS');
    for (const [idx, tier] of (['SMALL', 'MEDIUM', 'LARGE'] as const).entries()) {
      const pond = generateProceduralPond({
        anchorRegionGrassTiles: grassTiles,
        allTiles: tiles,
        existingPonds: [],
        blockedCellSet: new Set<string>(),
        worldSeed: 9000 + idx * 131,
        pondSerial: idx + 1,
        preferredSize: tier,
      });
      expect(pond).not.toBeNull();
      expect(pond!.size).toBe(tier);
      expect(pond!.fishAvailable).toBe(POND_MAX_FISH);
    }
  });

  it('distributes TH1 starter ponds evenly across all four quadrants around Town Hall without touching South Gate lanes', () => {
    const counts = { NW: 0, NE: 0, SW: 0, SE: 0 };
    const isOnStarterGateLane = (r: number, c: number): boolean =>
      ((r === 34 || r === 35) && c >= 40 && c <= 49) ||
      ((c === 34 || c === 35) && r >= 40 && r <= 49);

    // 1. Full end-to-end generateInitialTownState check across 48 seeds
    for (let i = 1; i <= 48; i += 1) {
      const seed = (i * 2654435761) >>> 0;
      const state = generateInitialTownState({ worldSeed: seed, populateWilderness: true });
      expect(state.ponds).toHaveLength(1);
      const pond = state.ponds[0]!;
      expect(isPondWithinInlandSafeBuffer(pond.cells, state.tiles)).toBe(true);
      for (const cell of pond.cells) {
        expect(isOnStarterGateLane(cell.row, cell.col)).toBe(false);
      }
      const centerR = pond.shape!.centerZ / 0.5;
      const centerC = pond.shape!.centerX / 0.5;
      const key = `${centerR < 35 ? 'N' : 'S'}${centerC < 35 ? 'W' : 'E'}` as keyof typeof counts;
      counts[key] += 1;
    }
    expect(counts.NW).toBeGreaterThanOrEqual(5);
    expect(counts.NE).toBeGreaterThanOrEqual(5);
    expect(counts.SW).toBeGreaterThanOrEqual(5);
    expect(counts.SE).toBeGreaterThanOrEqual(5);

    // 2. Fast 200-seed direct starter pond quadrant distribution audit
    const baseTiles = generateBaseTilesForLevel(1, 1);
    const thCells = new Set<string>();
    for (let r = 30; r < 40; r += 1) {
      for (let c = 30; c < 40; c += 1) thCells.add(`${r}_${c}`);
    }
    const gateCells = new Set<string>();
    for (let x = 40; x <= 49; x += 1) {
      gateCells.add(`34_${x}`);
      gateCells.add(`35_${x}`);
      gateCells.add(`${x}_34`);
      gateCells.add(`${x}_35`);
    }
    const qCounts = { NW: 0, NE: 0, SW: 0, SE: 0 };
    for (let i = 1; i <= 200; i += 1) {
      const seed = (i * 2654435761) >>> 0;
      const pond = generateProceduralPond({
        anchorRegionGrassTiles: baseTiles,
        allTiles: baseTiles,
        existingPonds: [],
        blockedCellSet: thCells,
        noOverlapCellSet: gateCells,
        worldSeed: seed,
        pondSerial: 1,
        isExpansion: false,
      });
      expect(pond).not.toBeNull();
      const centerR = pond!.shape!.centerZ / 0.5;
      const centerC = pond!.shape!.centerX / 0.5;
      const key = `${centerR < 35 ? 'N' : 'S'}${centerC < 35 ? 'W' : 'E'}` as keyof typeof qCounts;
      qCounts[key] += 1;
    }

    // Balanced 4-quadrant spread (target ~50 per quadrant out of 200)
    expect(qCounts.NW).toBeGreaterThanOrEqual(30);
    expect(qCounts.NW).toBeLessThanOrEqual(75);
    expect(qCounts.NE).toBeGreaterThanOrEqual(30);
    expect(qCounts.NE).toBeLessThanOrEqual(75);
    expect(qCounts.SW).toBeGreaterThanOrEqual(30);
    expect(qCounts.SW).toBeLessThanOrEqual(75);
    expect(qCounts.SE).toBeGreaterThanOrEqual(30);
    expect(qCounts.SE).toBeLessThanOrEqual(75);
  });
});
