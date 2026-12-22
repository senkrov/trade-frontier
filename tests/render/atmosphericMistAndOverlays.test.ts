import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  CELL_WORLD_SIZE,
  applyDevFinishTimers,
  assignWorkers,
  canPlaceBuilding,
  canPlacePath,
  computeMapMicroBounds,
  confirmBuildPlacement,
  generateInitialTownState,
  markJobWorkerArrived,
  placeTileItem,
  startObstacleClear,
  startPondFill,
  startTreeChop,
  upgradeBuilding,
  type TownState,
} from '../../src/core';
import {
  AssetRegistry,
  buildingModelIdFor,
  buildingTierForLevel,
} from '../../src/render/assetRegistry';
import { collectWorldActionBubbles } from '../../src/render/interactionOverlays';
import { buildFloatingIslandSlice } from '../../src/render/islandBuilder';
import { LightingSystem } from '../../src/render/lightingSystem';
import { PondWaterSystem } from '../../src/render/pondWater';
import {
  DEFAULT_FOG_NORTH_FADE_WIDTH,
  DEFAULT_FOG_NORTH_MARGIN,
  DEFAULT_FOG_SOUTH_FADE_WIDTH,
  DEFAULT_FOG_SOUTH_MARGIN,
  DYNAMIC_SHADOW_LAYER,
  FOLIAGE_SHADOW_LAYER,
  SHADOW_CASTER_LAYER,
  createQuackMaterial,
  createQuackSharedUniforms,
  evaluateAtmosphericMistFactor,
} from '../../src/render/quackShader';
import {
  chimneyLocalOffsetFor,
  collectClearingProgressTargets,
  collectConstructionProgressTargets,
  collectDenseNorthForestBeltPlacements,
  computeDenseNorthForestBeltBounds,
  getSelectionWorldAnchor,
} from '../../src/render/worldScene';

function makeTestTown(populateWilderness = true): TownState {
  const state = generateInitialTownState({
    initialTrueTimestampMillis: 1_700_000_000_000,
    clockSource: 'Server Clock',
    isNtpSynced: true,
    populateWilderness,
    worldSeed: 1337,
  });
  return {
    ...state,
    pantryRations: 5_000,
    inventory: {
      WOOD: 50_000,
      STONE: 50_000,
      WHEAT: 50_000,
      WOOL: 50_000,
      MILLED_LUMBER: 50_000,
      CUT_STONE: 50_000,
    },
  };
}

describe('Workstream B — 5-Tier Level Breakpoints, Atmospheric Mist Fog & World Progress/Selection Helpers', () => {
  it('maps Tier 1 strictly to Lv.1 and aligns chimney/hearth smoke emitters for Tier 1 tents vs Tier 2 cabins', () => {
    const expected: readonly [number, 1 | 2 | 3 | 4 | 5][] = [
      [1, 1],
      [2, 2],
      [3, 2],
      [4, 3],
      [5, 3],
      [6, 4],
      [7, 4],
      [8, 5],
      [9, 5],
      [10, 5],
    ];
    for (const [lv, tier] of expected) {
      expect(buildingTierForLevel(lv)).toBe(tier);
      expect(buildingModelIdFor('TOWN_HALL', lv)).toBe(`town_hall_lv${lv}`);
      expect(buildingModelIdFor('COTTAGE', lv)).toBe(`cottage_lv${lv}`);
      expect(buildingModelIdFor('WOOD_STORAGE', lv)).toBe(`wood_storage_t${tier}`);
    }

    // Lv.1 TOWN_HALL Founder's Pavilion emits low campfire-pit tripod smoke; Lv.2+ lodges/halls emit ascending rooftop chimney smoke
    const thLv1 = chimneyLocalOffsetFor('TOWN_HALL', 1);
    expect(thLv1).not.toBeNull();
    expect(thLv1!.y).toBeLessThan(1.3);
    expect(thLv1!.z).toBeGreaterThan(0.5);

    const thLv2 = chimneyLocalOffsetFor('TOWN_HALL', 2);
    const thLv3 = chimneyLocalOffsetFor('TOWN_HALL', 3);
    const thLv4 = chimneyLocalOffsetFor('TOWN_HALL', 4);
    expect(thLv2).not.toBeNull();
    expect(thLv2!.y).toBeGreaterThan(2.5);
    expect(thLv3).not.toBeNull();
    expect(thLv3!.y).toBeGreaterThan(thLv2!.y);
    expect(thLv4).not.toBeNull();
    expect(thLv4!.y).toBeGreaterThan(thLv3!.y);

    // Lv.1 COTTAGE Settler Tent-Hut has no chimney; Lv.2+ cottages have ascending rooftop chimneys
    expect(chimneyLocalOffsetFor('COTTAGE', 1)).toBeNull();
    const cotLv2 = chimneyLocalOffsetFor('COTTAGE', 2);
    const cotLv3 = chimneyLocalOffsetFor('COTTAGE', 3);
    expect(cotLv2).not.toBeNull();
    expect(cotLv2!.y).toBeGreaterThan(1.9);
    expect(cotLv3).not.toBeNull();
    expect(cotLv3!.y).toBeGreaterThan(cotLv2!.y);

    // Open-tarp GRANARY_BARN never emits chimney smoke at any level
    expect(chimneyLocalOffsetFor('GRANARY_BARN', 1)).toBeNull();
    expect(chimneyLocalOffsetFor('GRANARY_BARN', 5)).toBeNull();

    // BAKERY Lv.1..10 homestead oven flues ascend smoothly with building height
    const bakLv1 = chimneyLocalOffsetFor('BAKERY', 1);
    const bakLv2 = chimneyLocalOffsetFor('BAKERY', 2);
    const bakLv4 = chimneyLocalOffsetFor('BAKERY', 4);
    expect(bakLv1).not.toBeNull();
    expect(bakLv1!.y).toBeLessThan(1.2);
    expect(bakLv2).not.toBeNull();
    expect(bakLv2!.y).toBeGreaterThan(bakLv1!.y + 0.15);
    expect(bakLv4).not.toBeNull();
    expect(bakLv4!.y).toBeGreaterThan(bakLv2!.y + 0.3);
  });

  it('wires uFogBounds, uFogColor, uFogParams across QuackShader, PondWater/SeaWater, LightingSystem, and Layer-0 Mist Backdrop', () => {
    const shared = createQuackSharedUniforms();
    const lighting = new LightingSystem(shared);
    const state = makeTestTown(false);
    const th1Bounds = computeMapMicroBounds(state);

    lighting.setIslandBounds(th1Bounds);
    expect(shared.uFogBounds.value.x).toBeCloseTo(th1Bounds.minMicroCol * CELL_WORLD_SIZE, 5);
    expect(shared.uFogBounds.value.y).toBeCloseTo((th1Bounds.maxMicroCol + 1) * CELL_WORLD_SIZE, 5);
    expect(shared.uFogBounds.value.z).toBeCloseTo(th1Bounds.minMicroRow * CELL_WORLD_SIZE, 5);
    expect(shared.uFogBounds.value.w).toBeCloseTo((th1Bounds.maxMicroRow + 1) * CELL_WORLD_SIZE, 5);
    expect(shared.uFogParams.value.x).toBeCloseTo(DEFAULT_FOG_NORTH_MARGIN, 4);
    expect(shared.uFogParams.value.y).toBeCloseTo(DEFAULT_FOG_NORTH_FADE_WIDTH, 4);
    expect(shared.uFogParams.value.z).toBeCloseTo(DEFAULT_FOG_SOUTH_MARGIN, 4);
    expect(shared.uFogParams.value.w).toBeCloseTo(DEFAULT_FOG_SOUTH_FADE_WIDTH, 4);

    // Verify Day -> Dusk -> Night uFogColor smoothly transitions from bright sky-mist to cool slate-blue
    lighting.update(0, 900, 1); // Midday
    const dayLum = shared.uFogColor.value.r + shared.uFogColor.value.g + shared.uFogColor.value.b;
    lighting.update(0, 1750, 1); // Dusk
    const duskCol = shared.uFogColor.value.clone();
    lighting.update(0, 2250, 1); // Midnight
    const nightLum = shared.uFogColor.value.r + shared.uFogColor.value.g + shared.uFogColor.value.b;
    expect(dayLum).toBeGreaterThan(1.5);
    expect(nightLum).toBeLessThan(0.25);
    expect(duskCol.r).toBeGreaterThan(shared.uFogColor.value.r);
    // Dusk mist stays below bloom extraction threshold (no sky bloom glow)
    const duskSrgbR = Math.pow(duskCol.r, 1 / 2.2);
    expect(duskSrgbR).toBeLessThan(0.76);

    // QuackMaterial & PondWaterSystem (both pond & sea) share the exact live fog uniform references
    const quackMat = createQuackMaterial({ kind: 'ground', sharedUniforms: shared });
    expect(quackMat.uniforms.uFogBounds).toBe(shared.uFogBounds);
    expect(quackMat.uniforms.uFogColor).toBe(shared.uFogColor);
    expect(quackMat.uniforms.uFogParams).toBe(shared.uFogParams);
    quackMat.dispose();

    const pondWater = new PondWaterSystem(shared);
    const seaMesh = pondWater.group.getObjectByName('SeaWater_SE') as THREE.Mesh | undefined;
    expect(seaMesh).toBeDefined();
    const seaMat = seaMesh!.material as THREE.ShaderMaterial;
    expect(seaMat.uniforms.uFogBounds).toBe(shared.uFogBounds);
    expect(seaMat.uniforms.uFogColor).toBe(shared.uFogColor);
    expect(seaMat.uniforms.uFogParams).toBe(shared.uFogParams);
    pondWater.dispose();

    // Island bundle includes Layer-0-only AtmosphericMistBackdrop (invisible to shadow passes 1/2/4)
    const bundle = buildFloatingIslandSlice(state, shared);
    const backdrop = bundle.group.getObjectByName('AtmosphericMistBackdrop') as THREE.Mesh | undefined;
    expect(backdrop).toBeDefined();
    expect(backdrop!.layers.isEnabled(0)).toBe(true);
    expect(backdrop!.layers.isEnabled(SHADOW_CASTER_LAYER)).toBe(false);
    expect(backdrop!.layers.isEnabled(FOLIAGE_SHADOW_LAYER)).toBe(false);
    expect(backdrop!.layers.isEnabled(DYNAMIC_SHADOW_LAYER)).toBe(false);
    expect((backdrop!.material as THREE.ShaderMaterial).uniforms.uFogColor).toBe(shared.uFogColor);
    bundle.dispose();
  });

  it('keeps the entire playable rim + meadow + survey border 100% crisp while dissolving outer north forest and unexpanded SE/SW terrain into full mist', () => {
    const th1FogBounds = new THREE.Vector4(5.0, 40.0, 5.0, 40.0);

    // Playable Town Hall center, NW/NE rim Logging Camp & Quarry plots, and survey stakes stay 0% mist
    expect(evaluateAtmosphericMistFactor(22.5, 22.5, th1FogBounds)).toBe(0);
    expect(evaluateAtmosphericMistFactor(5.1, 20.0, th1FogBounds)).toBe(0);
    expect(evaluateAtmosphericMistFactor(20.0, 5.1, th1FogBounds)).toBe(0);
    expect(evaluateAtmosphericMistFactor(40.25, 25.0, th1FogBounds)).toBe(0);
    expect(evaluateAtmosphericMistFactor(25.0, 40.25, th1FogBounds)).toBe(0);

    // Extra deep northern forest right behind playable rim smoothly fades & reaches 100% mist
    const northMid = evaluateAtmosphericMistFactor(1.5, 20.0, th1FogBounds);
    const northFar = evaluateAtmosphericMistFactor(-2.5, 20.0, th1FogBounds);
    expect(northMid).toBeGreaterThan(0.15);
    expect(northMid).toBeLessThan(0.9);
    expect(northFar).toBe(1);

    // Locked unexpanded SE/SW expansion land & offshore sea dissolve to 100% mist at TH1...
    const seMid = evaluateAtmosphericMistFactor(45.0, 25.0, th1FogBounds);
    const seSea = evaluateAtmosphericMistFactor(74.0, 25.0, th1FogBounds);
    const swCanyon = evaluateAtmosphericMistFactor(25.0, 74.0, th1FogBounds);
    expect(seMid).toBeGreaterThan(0.15);
    expect(seMid).toBeLessThan(0.85);
    expect(seSea).toBe(1);
    expect(swCanyon).toBe(1);

    // ...and peel back cleanly once Town Hall expands to TH10 (maxPlay = 70.0u)
    const th10FogBounds = new THREE.Vector4(5.0, 70.0, 5.0, 70.0);
    expect(evaluateAtmosphericMistFactor(45.0, 25.0, th10FogBounds)).toBe(0);
    expect(evaluateAtmosphericMistFactor(68.0, 68.0, th10FogBounds)).toBe(0);
    expect(evaluateAtmosphericMistFactor(85.0, 40.0, th10FogBounds)).toBe(1);
  });

  it('populates a dense beyond-rim northern old-growth forest belt behind NW/NE rim and NW corner without invading playable plots', () => {
    const state = makeTestTown(false);
    const bounds = computeMapMicroBounds(state);
    const beltBounds = computeDenseNorthForestBeltBounds(bounds);
    const placements = collectDenseNorthForestBeltPlacements(state, bounds);

    const trees = placements.filter((p) => p.modelId.startsWith('tree_'));
    expect(trees.length).toBeGreaterThan(450);

    // Covers NW corner, NW outer flank, and NE outer flank densely right behind playMinX/playMinZ
    const nwCornerTrees = trees.filter((p) => p.x < beltBounds.playMinX - 0.35 && p.z < beltBounds.playMinZ - 0.35);
    const nwFlankTrees = trees.filter((p) => p.x < beltBounds.playMinX - 0.35 && p.z >= beltBounds.playMinZ);
    const neFlankTrees = trees.filter((p) => p.z < beltBounds.playMinZ - 0.35 && p.x >= beltBounds.playMinX);
    expect(nwCornerTrees.length).toBeGreaterThan(80);
    expect(nwFlankTrees.length).toBeGreaterThan(150);
    expect(neFlankTrees.length).toBeGreaterThan(150);

      // Every single placement stays strictly outside playable NW/NE bounds and well above sea level (-0.95u)
      for (const p of placements) {
        expect(p.x < beltBounds.playMinX - 0.35 || p.z < beltBounds.playMinZ - 0.35).toBe(true);
        expect(p.y).toBeGreaterThan(-0.25);
        if (p.modelId.startsWith('tree_')) {
          expect(p.sx).toBeGreaterThanOrEqual(1.24);
          expect(p.sx).toBeLessThanOrEqual(1.85);
        }
      }
  });

  it('collects clearing progress targets, construction progress targets, and selection world anchors cleanly', () => {
    let state = makeTestTown(true);

    // Place 3 completed Cottages first so the town has 4 idle villagers (1 TH + 3 Cottages):
    // 1 Builder for the constructing Cottage + 3 concurrent clearing jobs
    const bounds = computeMapMicroBounds(state);
    const findOpenCottageSpot = (st: TownState): { readonly row: number; readonly col: number } => {
      for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow - 6; r += 2) {
        for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol - 6; c += 2) {
          if (canPlaceBuilding(st, 'COTTAGE', r, c, false).ok) {
            return { row: r, col: c };
          }
        }
      }
      return { row: -1, col: -1 };
    };

    for (let i = 0; i < 3; i += 1) {
      const housingSpot = findOpenCottageSpot(state);
      expect(housingSpot.row).toBeGreaterThanOrEqual(0);
      const housingRes = confirmBuildPlacement(state, 'COTTAGE', housingSpot.row, housingSpot.col);
      expect(housingRes.ok).toBe(true);
      if (!housingRes.ok) return;
      const fin = applyDevFinishTimers(housingRes.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }

    // Upgrade Town Hall to Lv.2 to allow a 4th Cottage under construction
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: 2 } }
          : t,
      ),
    };
    const buildSpot = findOpenCottageSpot(state);
    expect(buildSpot.row).toBeGreaterThanOrEqual(0);
    const placed = confirmBuildPlacement(state, 'COTTAGE', buildSpot.row, buildSpot.col);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    state = placed.newState;

    // Also place a road on an open grass cell so we can test path selection anchor
    let pathRow = -1;
    let pathCol = -1;
    outerPath: for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow; r += 1) {
      for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol; c += 1) {
        if (canPlacePath(state, r, c, undefined, 'DIRT_PATH')) {
          pathRow = r;
          pathCol = c;
          break outerPath;
        }
      }
    }
    expect(pathRow).toBeGreaterThanOrEqual(0);
    const pathRes = placeTileItem(state, pathRow, pathCol, 'DIRT_PATH');
    expect(pathRes.ok).toBe(true);
    if (pathRes.ok) state = pathRes.newState;

    // Start clearing on a tree, an obstacle, and a pond
    const tree = state.wildTrees[0];
    const obs = state.groundObstacles[0];
    const pond = state.ponds[0];
    expect(tree).toBeDefined();
    expect(obs).toBeDefined();
    expect(pond).toBeDefined();

    if (tree) {
      const r = startTreeChop(state, tree.id);
      expect(r.ok).toBe(true);
      if (r.ok) state = r.newState;
    }
    if (obs) {
      const r = startObstacleClear(state, obs.id);
      expect(r.ok).toBe(true);
      if (r.ok) state = r.newState;
    }
    if (pond) {
      const r = startPondFill(state, pond.id);
      expect(r.ok).toBe(true);
      if (r.ok) state = r.newState;
    }

    // Half-advance remainingSeconds on tree clearing job & cottage construction to verify exact progress ratio
    state = {
      ...state,
      wildTrees: state.wildTrees.map((t) =>
        t.clearingJob
          ? {
              ...t,
              clearingJob: {
                ...t.clearingJob,
                remainingSeconds: t.clearingJob.totalSeconds * 0.4,
                workerArrived: true,
              },
            }
          : t,
      ),
      ponds: state.ponds.map((p) =>
        p.clearingJob
          ? {
              ...p,
              clearingJob: {
                ...p.clearingJob,
                workerArrived: false,
              },
            }
          : p,
      ),
      tiles: state.tiles.map((tile) =>
        tile.building && tile.building.isUnderConstruction
          ? {
              ...tile,
              building: {
                ...tile.building,
                constructionSecondsRemaining: tile.building.constructionSecondsTotal * 0.25,
              },
            }
          : tile,
      ),
    };

    const clearing = collectClearingProgressTargets(state);
    expect(clearing.length).toBe(3);

    const treeTarget = clearing.find((c) => c.kind === 'TREE')!;
    expect(treeTarget.id).toBe(tree!.id);
    expect(treeTarget.progress).toBeCloseTo(0.6, 4);
    expect(treeTarget.workerArrived).toBe(true);
    expect(treeTarget.worldY).toBeGreaterThan(1.0);

    const obsTarget = clearing.find((c) => c.kind === 'OBSTACLE')!;
    expect(obsTarget.id).toBe(obs!.id);
    expect(obsTarget.progress).toBeGreaterThanOrEqual(0);
    expect(obsTarget.progress).toBeLessThanOrEqual(1);
    expect(obsTarget.worldY).toBeGreaterThan(0.5);

    const pondTarget = clearing.find((c) => c.kind === 'POND')!;
    expect(pondTarget.id).toBe(pond!.id);
    expect(pondTarget.workerArrived).toBe(false);
    expect(pondTarget.worldY).toBeGreaterThan(0.5);

    // Construction progress target includes clamped [0, 1] progress alongside remainingSeconds
    const constructing = collectConstructionProgressTargets(state);
    expect(constructing.length).toBe(1);
    expect(constructing[0]!.buildingType).toBe('COTTAGE');
    expect(constructing[0]!.progress).toBeCloseTo(0.75, 4);
    expect(constructing[0]!.isUpgrade).toBe(false);
    expect(constructing[0]!.remainingSeconds).toBeGreaterThan(0);

    // Upgrading Town Hall emits isUpgrade = true
    const thUp = upgradeBuilding(state, 3, 3);
    if (thUp.ok) {
      const upTargets = collectConstructionProgressTargets(thUp.newState);
      const thConstruct = upTargets.find((c) => c.buildingType === 'TOWN_HALL');
      expect(thConstruct).toBeDefined();
      expect(thConstruct!.isUpgrade).toBe(true);
      expect(thConstruct!.progress).toBeGreaterThanOrEqual(0);
      expect(thConstruct!.progress).toBeLessThanOrEqual(1);
    }

    // Selection world anchors resolve cleanly for all 6 selectable entity kinds
    const thId = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!.id;
    const rimTile = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;

    const anchors = [
      getSelectionWorldAnchor(state, { kind: 'building', buildingId: thId }),
      getSelectionWorldAnchor(state, { kind: 'tree', treeId: tree!.id }),
      getSelectionWorldAnchor(state, { kind: 'obstacle', obstacleId: obs!.id }),
      getSelectionWorldAnchor(state, { kind: 'pond', pondId: pond!.id }),
      getSelectionWorldAnchor(state, { kind: 'rim_plot', row: rimTile.row, col: rimTile.col }),
      getSelectionWorldAnchor(state, { kind: 'path', microRow: pathRow, microCol: pathCol }),
    ];
    for (const a of anchors) {
      expect(a).not.toBeNull();
      expect(Number.isFinite(a!.worldX)).toBe(true);
      expect(Number.isFinite(a!.worldY)).toBe(true);
      expect(Number.isFinite(a!.worldZ)).toBe(true);
      expect(a!.topWorldY).toBeGreaterThan(a!.baseWorldY);
      expect(a!.footprintRadius).toBeGreaterThan(0);
    }
  });

  it('shows unassigned-worker world bubbles when idle villagers exist, hides them when 0 villagers are idle, and never emits plantable on unmanned farms', () => {
    let state = makeTestTown(false);
    state = {
      ...state,
      seedPouch: { SEED_WHEAT: 6 },
    };
    // TH1 gives 1 idle resident. Place 2 worker buildings (Logging Camp + Farm Plot).
    const forestPlot = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
    const campRes = confirmBuildPlacement(
      state,
      'LOGGING_CAMP',
      forestPlot.row * 10,
      forestPlot.col * 10,
    );
    expect(campRes.ok).toBe(true);
    if (!campRes.ok) return;
    const fin1 = applyDevFinishTimers(campRes.newState, 'BUILDS');
    if (fin1.ok) state = fin1.newState;

    const farmRes = confirmBuildPlacement(state, 'FARM_PLOT', 22, 22);
    expect(farmRes.ok).toBe(true);
    if (!farmRes.ok) return;
    const fin2 = applyDevFinishTimers(farmRes.newState, 'BUILDS');
    if (fin2.ok) state = fin2.newState;
    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const farmId = farmTile.building!.id;

    const bakRes = confirmBuildPlacement(state, 'BAKERY', 42, 22);
    expect(bakRes.ok).toBe(true);
    if (!bakRes.ok) return;
    const fin3 = applyDevFinishTimers(bakRes.newState, 'BUILDS');
    if (fin3.ok) state = fin3.newState;
    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;

    // With 2 idle starter villagers -> all 3 unstaffed buildings display actionable unassigned bubbles and ZERO plantable bubbles
    const allWithIdle = collectWorldActionBubbles(state, null);
    const bubblesWithIdle = allWithIdle.filter((b) => b.kind === 'unassigned');
    expect(bubblesWithIdle.length).toBe(3);
    expect(bubblesWithIdle.every((b) => b.hasIdleWorkers === true)).toBe(true);
    expect(allWithIdle.some((b) => b.kind === 'plantable')).toBe(false);

    // Assign both starter residents (Logging Camp + Bakery) -> 0 idle villagers left -> Farm Plot emits neither unassigned nor plantable!
    const staffed1 = assignWorkers(state, forestPlot.row, forestPlot.col, 1);
    expect(staffed1.ok).toBe(true);
    if (!staffed1.ok) return;
    const staffed = assignWorkers(staffed1.newState, bakTile.row, bakTile.col, 1);
    expect(staffed.ok).toBe(true);
    if (!staffed.ok) return;
    const allNoIdle = collectWorldActionBubbles(staffed.newState, null);
    expect(allNoIdle.filter((b) => b.kind === 'unassigned').length).toBe(0);
    expect(allNoIdle.find((b) => b.buildingId === farmId)).toBeUndefined();
    expect(allNoIdle.some((b) => b.kind === 'plantable')).toBe(false);

    // Reassign one resident to the Farm Plot and mark arrived -> now emits plantable!
    const freed = assignWorkers(staffed.newState, forestPlot.row, forestPlot.col, -1);
    expect(freed.ok).toBe(true);
    if (!freed.ok) return;
    const staffedFarm = assignWorkers(freed.newState, farmTile.row, farmTile.col, 1, {
      awaitPhysicalArrival: true,
    });
    expect(staffedFarm.ok).toBe(true);
    if (!staffedFarm.ok) return;
    const arrivedFarm = markJobWorkerArrived(staffedFarm.newState, 'WORKER', farmId);
    expect(arrivedFarm.ok).toBe(true);
    if (!arrivedFarm.ok) return;
    const farmBubble = collectWorldActionBubbles(arrivedFarm.newState, null).find(
      (b) => b.buildingId === farmId,
    );
    expect(farmBubble).toBeDefined();
    expect(farmBubble!.kind).toBe('plantable');
  });

  it('AssetRegistry.preloadBootEssentials enforces bounded concurrency and hard maxWaitMs failsafe on stalled fetches', async () => {
    const uniforms = createQuackSharedUniforms();
    const registry = new AssetRegistry(uniforms);
    let inFlight = 0;
    let peakInFlight = 0;

    // Simulate a permanently hanging network fetch (reproducing macOS Chrome reload stall)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          inFlight += 1;
          if (inFlight > peakInFlight) peakInFlight = inFlight;
          init?.signal?.addEventListener('abort', () => {
            inFlight -= 1;
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        }),
    );

    try {
      const t0 = Date.now();
      await registry.preloadBootEssentials('/assets/models', {
        concurrency: 6,
        maxWaitMs: 80,
      });
      const elapsed = Date.now() - t0;
      expect(elapsed).toBeLessThan(600);
      expect(peakInFlight).toBeLessThanOrEqual(6);
      expect(peakInFlight).toBeGreaterThan(0);
    } finally {
      registry.dispose();
      fetchSpy.mockRestore();
    }
  });
});
