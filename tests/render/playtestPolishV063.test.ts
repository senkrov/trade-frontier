import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CELL_WORLD_SIZE,
  applyDevFinishTimers,
  assignWorkers,
  buildingFootprintHeight,
  buildingFootprintWidth,
  buildingMaxLocalUnits,
  confirmBuildPlacement,
  expandTownMapForLevel,
  generateInitialTownState,
  placeTileItem,
  type CraftQueueSlot,
  type PlacedBuilding,
  type TownState,
} from '../../src/core';
import {
  effectiveBuildingRotated,
  getBuildingYardStations,
  isWestRimExtractorBuilding,
} from '../../src/ai/buildingStations';
import { LiveVillagerSystem } from '../../src/ai/villagerSystem';
import {
  AssetRegistry,
  classifyGroundMaterialKind,
  isDynamicNodeName,
} from '../../src/render/assetRegistry';
import { createQuackSharedUniforms } from '../../src/render/quackShader';
import {
  ROAD_REACTIVE_APRON_BUILDINGS,
  RoadRibbonSystem,
  buildRoadRibbonMeshes,
  buildingAdjacentRoadKind,
  buildingContextualApronKind,
  buildingGroundRoadKind,
  createSharedRoadMaterial,
  shouldSuppressBakedDirtForBuilding,
  townHallGroundRoadKind,
} from '../../src/render/roadRibbonBuilder';
import { V2InterimVisualKit } from '../../src/render/v2InterimKit';
import {
  applyRimDirtTrailVisibility,
  computeAdditiveStockStage,
  computeRimPlotRotationY,
  computeWorldDirtyKeys,
  isSawmillActivelyProcessing,
  rimDirtTrailVariantFor,
} from '../../src/render/worldScene';

function makeVillagerRig12(): THREE.Group {
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.name = 'Hips';
  const body = new THREE.Group();
  body.name = 'Body';
  const head = new THREE.Group();
  head.name = 'Head';
  const armL = new THREE.Group();
  armL.name = 'Arm_L';
  const armR = new THREE.Group();
  armR.name = 'Arm_R';
  const forearmL = new THREE.Group();
  forearmL.name = 'Forearm_L';
  const forearmR = new THREE.Group();
  forearmR.name = 'Forearm_R';
  const toolSocket = new THREE.Group();
  toolSocket.name = 'Tool_Socket';
  const legL = new THREE.Group();
  legL.name = 'Leg_L';
  const legR = new THREE.Group();
  legR.name = 'Leg_R';
  const shinL = new THREE.Group();
  shinL.name = 'Shin_L';
  const shinR = new THREE.Group();
  shinR.name = 'Shin_R';

  armL.add(forearmL);
  armR.add(forearmR);
  forearmR.add(toolSocket);
  legL.add(shinL);
  legR.add(shinR);
  body.add(head, armL, armR);
  hips.add(body, legL, legR);
  root.add(hips);
  return root;
}

function createMockAssetRegistry(): AssetRegistry {
  return {
    hasTemplate: () => true,
    instantiate: (id: string) => {
      if (id.startsWith('villager_')) {
        return makeVillagerRig12();
      }
      const g = new THREE.Group();
      g.name = id;
      return g;
    },
  } as unknown as AssetRegistry;
}

function makeUnlockedTown(thLevel = 5): TownState {
  let state = generateInitialTownState({
    populateWilderness: false,
    initialTrueTimestampMillis: 1_000_000,
  });
  state = {
    ...state,
    pantryRations: 5_000,
    wildTrees: [],
    groundObstacles: [],
    ponds: [],
    inventory: {
      WOOD: 50_000,
      STONE: 50_000,
      WHEAT: 50_000,
      WOOL: 25_000,
      MILLED_LUMBER: 25_000,
      CUT_STONE: 25_000,
    },
    tiles: state.tiles.map((t) =>
      t.building?.type === 'TOWN_HALL'
        ? { ...t, building: { ...t.building, level: thLevel } }
        : t,
    ),
  };

  for (let i = 0; i < 2; i += 1) {
    const cot = confirmBuildPlacement(state, 'COTTAGE', 20, 20 + i * 10);
    if (cot.ok) {
      const fin = applyDevFinishTimers(cot.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }
  }
  return state;
}

function computeGroupWorldBounds(group: THREE.Object3D, namePrefix: string): THREE.Box3 {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.name.startsWith(namePrefix)) return;
    mesh.geometry.computeBoundingBox();
    if (mesh.geometry.boundingBox) {
      const childBox = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      box.union(childBox);
    }
  });
  return box;
}

describe('v0.6.3 Playtest Polish Regression Suite', () => {
  it('rotates West/NW rim plots (col === 1 && row > 1) and legacy unrotated extractors +90deg (+X) toward the town meadow', () => {
    // North/NE rim & NW corner face +Z (0 rad); West/NW rim (col === 1, row > 1) faces +X (+PI/2 rad)
    expect(computeRimPlotRotationY(1, 3)).toBe(0);
    expect(computeRimPlotRotationY(1, 1)).toBe(0);
    expect(computeRimPlotRotationY(3, 1)).toBeCloseTo(Math.PI * 0.5, 6);

    const baseCamp: PlacedBuilding = {
      id: 'b_logging_camp_west',
      type: 'LOGGING_CAMP',
      row: 3,
      col: 1,
      level: 1,
      assignedWorkers: 1,
      customName: '',
      productionProgress: 0,
      storedItems: {},
      cycleSecondsElapsed: 0,
      microRow: 30,
      microCol: 10,
      // Simulate a legacy save before auto-rotation existed (`rotated: false`)
      rotated: false,
      isUnderConstruction: false,
      constructionSecondsRemaining: 0,
      constructionSecondsTotal: 0,
      isUpgrading: false,
      craftQueue: [],
    };

    expect(isWestRimExtractorBuilding(baseCamp)).toBe(true);
    expect(effectiveBuildingRotated(baseCamp)).toBe(true);

    const cxWest =
      (baseCamp.microCol + buildingFootprintWidth(baseCamp) * 0.5) * CELL_WORLD_SIZE;
    const yardWest = getBuildingYardStations(baseCamp);
    expect(yardWest.standbyPorch.x).toBeGreaterThan(cxWest + 1.0);

    // North-rim extractor at (row=1, col=3) keeps unrotated +Z front yard
    const northCamp: PlacedBuilding = {
      ...baseCamp,
      id: 'b_logging_camp_north',
      row: 1,
      col: 3,
      microRow: 10,
      microCol: 30,
    };
    expect(isWestRimExtractorBuilding(northCamp)).toBe(false);
    expect(effectiveBuildingRotated(northCamp)).toBe(false);
    const czNorth =
      (northCamp.microRow + buildingFootprintHeight(northCamp) * 0.5) * CELL_WORLD_SIZE;
    const yardNorth = getBuildingYardStations(northCamp);
    expect(yardNorth.standbyPorch.z).toBeGreaterThan(czNorth + 1.0);
  });

  it('halts Sawmill machinery completely whenever unstaffed, lacking a craftQueue, full, hungry, or under initial construction', () => {
    let state = makeUnlockedTown(5);
    const placed = confirmBuildPlacement(state, 'SAWMILL', 40, 20);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const fin = applyDevFinishTimers(placed.newState, 'BUILDS');
    if (fin.ok) state = fin.newState;

    const sawmillTile = state.tiles.find((t) => t.building?.type === 'SAWMILL')!;
    const baseSawmill = sawmillTile.building!;
    const maxLocal = buildingMaxLocalUnits(baseSawmill);
    const activeSlot: CraftQueueSlot = {
      recipeId: 'SAW_MILLED_LUMBER',
      batchCount: 1,
      outputItem: 'MILLED_LUMBER',
      outputQty: 4,
      paidInputs: { WOOD: 12 },
      elapsedSeconds: 4,
      totalSeconds: 60,
    };

    // 1. Unstaffed (assignedWorkers = 0), even if craftQueue is present -> false
    expect(
      isSawmillActivelyProcessing(state, {
        ...baseSawmill,
        assignedWorkers: 0,
        craftQueue: [activeSlot],
      }),
    ).toBe(false);

    // 2. Staffed, but craftQueue empty (Sawyer asleep!) -> false
    expect(
      isSawmillActivelyProcessing(state, {
        ...baseSawmill,
        assignedWorkers: 1,
        craftQueue: [],
      }),
    ).toBe(false);

    // 3. Local weight buffer full -> false
    expect(
      isSawmillActivelyProcessing(state, {
        ...baseSawmill,
        assignedWorkers: 1,
        craftQueue: [activeSlot],
        storedItems: { MILLED_LUMBER: maxLocal },
      }),
    ).toBe(false);

    // 4. Town starving (0 Pantry Rations) -> stays true (runs at 50% pace, never halts!)
    const hungryState: TownState = {
      ...state,
      pantryRations: 0,
    };
    expect(
      isSawmillActivelyProcessing(hungryState, {
        ...baseSawmill,
        assignedWorkers: 1,
        craftQueue: [activeSlot],
      }),
    ).toBe(true);

    // 5. Initial construction (isUnderConstruction && !isUpgrading) -> false
    expect(
      isSawmillActivelyProcessing(state, {
        ...baseSawmill,
        assignedWorkers: 1,
        craftQueue: [activeSlot],
        isUnderConstruction: true,
        isUpgrading: false,
      }),
    ).toBe(false);

    // 6. Staffed, operational, fed, under cap & running craftQueue -> true (upgrading pauses while Sawyer acts as Builder -> false)
    expect(
      isSawmillActivelyProcessing(state, {
        ...baseSawmill,
        assignedWorkers: 1,
        craftQueue: [activeSlot],
        storedItems: {},
      }),
    ).toBe(true);
    expect(
      isSawmillActivelyProcessing(state, {
        ...baseSawmill,
        assignedWorkers: 1,
        craftQueue: [activeSlot],
        isUnderConstruction: true,
        isUpgrading: true,
      }),
    ).toBe(false);
  });

  it('guarantees > 0 collection-point prop visibility across Lv.1..10 buffers and syncs visual pile stages with physical worker carry-to-pile handoff', () => {
    expect(computeAdditiveStockStage(1 / 3400, 1)).toBe(1);
    let baseState = makeUnlockedTown(5);
    const smRes = confirmBuildPlacement(baseState, 'STONEMASON', 40, 32);
    expect(smRes.ok).toBe(true);
    if (!smRes.ok) return;
    const fin = applyDevFinishTimers(smRes.newState, 'BUILDS');
    if (fin.ok) baseState = fin.newState;
    const smTile = baseState.tiles.find((t) => t.building?.type === 'STONEMASON')!;
    for (let lv = 1; lv <= 10; lv += 1) {
      const maxBuf = buildingMaxLocalUnits({ ...smTile.building!, level: lv });
      expect(computeAdditiveStockStage(0 / maxBuf, 0)).toBe(0);
      expect(computeAdditiveStockStage(1 / maxBuf, 1)).toBe(1);
    }

    const assignRes = assignWorkers(baseState, smTile.row, smTile.col, 1);
    expect(assignRes.ok).toBe(true);
    if (!assignRes.ok) return;
    baseState = assignRes.newState;

    const smId = smTile.building!.id;
    const activeSlot: CraftQueueSlot = {
      recipeId: 'CUT_STONE_BLOCKS',
      batchCount: 1,
      outputItem: 'CUT_STONE',
      outputQty: 4,
      paidInputs: { STONE: 12 },
      elapsedSeconds: 2,
      totalSeconds: 60,
    };

    const withStonemasonPatch = (
      src: TownState,
      patch: Partial<PlacedBuilding>,
    ): TownState => ({
      ...src,
      tiles: src.tiles.map((t) =>
        t.building?.id === smId ? { ...t, building: { ...t.building, ...patch } } : t,
      ),
    });

    // 1. Pre-existing storedItems on initial syncTownState -> immediately visible (adjustment === 0)
    const preloadedVillagers = new LiveVillagerSystem(
      createMockAssetRegistry(),
      createQuackSharedUniforms(),
    );
    const preloadedState = withStonemasonPatch(baseState, {
      storedItems: { CUT_STONE: 3 },
      craftQueue: [activeSlot],
    });
    preloadedVillagers.syncTownState(preloadedState);
    expect(preloadedVillagers.getVisualPileAdjustment(smId)).toBe(0);
    preloadedVillagers.dispose();

    // 2. Live production 0 -> 1 holds visual pile at < 0 until Stonemason finishes STACK_ON_PILE
    const liveVillagers = new LiveVillagerSystem(
      createMockAssetRegistry(),
      createQuackSharedUniforms(),
    );
    const state0 = withStonemasonPatch(baseState, {
      storedItems: {},
      craftQueue: [activeSlot],
    });
    liveVillagers.syncTownState(state0);
    expect(liveVillagers.getVisualPileAdjustment(smId)).toBe(0);

    // Advance 0.6s into GATHER_WORK (>= 0.45s swing threshold for clean immediate delivery handoff)
    let elapsed = 0;
    for (let i = 0; i < 12; i += 1) {
      elapsed += 0.05;
      liveVillagers.update(0.05, elapsed, state0, false);
    }
    liveVillagers.consumeVisualPileDirtyFlag();

    // Subsequent syncTownState increments storedItems 0 -> 1
    const state1 = withStonemasonPatch(state0, {
      storedItems: { CUT_STONE: 1 },
      craftQueue: [{ ...activeSlot, elapsedSeconds: 0 }],
    });
    liveVillagers.syncTownState(state1);
    expect(liveVillagers.getVisualPileAdjustment(smId)).toBeLessThan(0);
    expect(liveVillagers.consumeVisualPileDirtyFlag()).toBe(true);
    expect(liveVillagers.consumeVisualPileDirtyFlag()).toBe(false);

    // Step through PICKUP_CROUCH -> CARRY_TO_PILE -> STACK_ON_PILE
    let sawCarryHoldDuringWalk = false;
    let releasedAfterStack = false;
    for (let step = 0; step < 120; step += 1) {
      elapsed += 0.05;
      liveVillagers.update(0.05, elapsed, state1, false);
      const adj = liveVillagers.getVisualPileAdjustment(smId);
      if (step < 6 && adj < 0) {
        sawCarryHoldDuringWalk = true;
      }
      if (adj === 0) {
        releasedAfterStack = true;
        break;
      }
    }

    expect(sawCarryHoldDuringWalk).toBe(true);
    expect(releasedAfterStack).toBe(true);
    expect(liveVillagers.getVisualPileAdjustment(smId)).toBe(0);
    expect(liveVillagers.consumeVisualPileDirtyFlag()).toBe(true);

    liveVillagers.dispose();
  });

  it('paves Town Hall full 10x10 bounds with DIRT_PATH (Lv.1-5) and Voronoi COBBLE_PATH (Lv.6-10), merging seamlessly into adjacent roads', () => {
    for (let lv = 1; lv <= 5; lv += 1) {
      expect(townHallGroundRoadKind(lv)).toBe(1);
    }
    for (let lv = 6; lv <= 10; lv += 1) {
      expect(townHallGroundRoadKind(lv)).toBe(2);
    }

    const uniforms = createQuackSharedUniforms();
    const freshState = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 1_000_000,
    });
    expect(Object.keys(freshState.paths).length).toBe(0);

    const th = freshState.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!;
    const thMinX = th.microCol * CELL_WORLD_SIZE;
    const thMaxX = (th.microCol + 10) * CELL_WORLD_SIZE;
    const thMinZ = th.microRow * CELL_WORLD_SIZE;
    const thMaxZ = (th.microRow + 10) * CELL_WORLD_SIZE;
    expect(thMaxX - thMinX).toBeCloseTo(5.0, 5);
    expect(thMaxZ - thMinZ).toBeCloseTo(5.0, 5);

    // 1. Fresh Town Hall Lv.1 with empty state.paths produces full-bounds RoadRibbon_Dirt (±2.50u)
    const lv1Bundle = buildRoadRibbonMeshes(freshState, uniforms);
    const dirtMesh = lv1Bundle.group.getObjectByName('RoadRibbon_Dirt') as THREE.Mesh | undefined;
    const cobbleMeshLv1 = lv1Bundle.group.getObjectByName('RoadRibbon_Cobble');
    expect(dirtMesh).toBeDefined();
    expect(cobbleMeshLv1).toBeUndefined();

    const lv1DirtBox = computeGroupWorldBounds(lv1Bundle.group, 'RoadRibbon_Dirt');
    expect(lv1DirtBox.min.x).toBeLessThanOrEqual(thMinX + 1e-4);
    expect(lv1DirtBox.max.x).toBeGreaterThanOrEqual(thMaxX - 1e-4);
    expect(lv1DirtBox.min.z).toBeLessThanOrEqual(thMinZ + 1e-4);
    expect(lv1DirtBox.max.z).toBeGreaterThanOrEqual(thMaxZ - 1e-4);
    lv1Bundle.dispose();

    // 2. RoadRibbonSystem incremental sector sync: Lv.1 Dirt -> Lv.6 Cobble -> Lv.10 Cobble + adjacent COBBLE_PATH merge
    const roadSystem = new RoadRibbonSystem(uniforms);
    roadSystem.sync(freshState);
    expect(
      roadSystem.group.children.some((c) => c.name.startsWith('RoadRibbon_Dirt_')),
    ).toBe(true);
    expect(
      roadSystem.group.children.some((c) => c.name.startsWith('RoadRibbon_Cobble_')),
    ).toBe(false);

    const stateLv6: TownState = {
      ...freshState,
      inventory: {
        WOOD: 1_000,
        STONE: 1_000,
        WHEAT: 1_000,
        WOOL: 500,
        MILLED_LUMBER: 500,
        CUT_STONE: 500,
      },
      tiles: freshState.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: 6 } }
          : t,
      ),
    };
    roadSystem.sync(stateLv6);
    expect(roadSystem.rebuiltSectorCount).toBeGreaterThan(0);
    expect(
      roadSystem.group.children.some((c) => c.name.startsWith('RoadRibbon_Dirt_')),
    ).toBe(false);
    expect(
      roadSystem.group.children.some((c) => c.name.startsWith('RoadRibbon_Cobble_')),
    ).toBe(true);

    const lv6CobbleBox = computeGroupWorldBounds(roadSystem.group, 'RoadRibbon_Cobble_');
    expect(lv6CobbleBox.min.x).toBeLessThanOrEqual(thMinX + 1e-4);
    expect(lv6CobbleBox.max.x).toBeGreaterThanOrEqual(thMaxX - 1e-4);
    expect(lv6CobbleBox.min.z).toBeLessThanOrEqual(thMinZ + 1e-4);
    expect(lv6CobbleBox.max.z).toBeGreaterThanOrEqual(thMaxZ - 1e-4);

    // 3. Upgrade Town Hall to Lv.10 and place an adjacent COBBLE_PATH right against the front-south edge (z = thMaxZ)
    const adjRoadRow = th.microRow + 10;
    const adjRoadCol = th.microCol + 4;
    const roadPlaced = placeTileItem(stateLv6, adjRoadRow, adjRoadCol, 'COBBLE_PATH');
    expect(roadPlaced.ok).toBe(true);
    if (!roadPlaced.ok) {
      roadSystem.dispose();
      return;
    }
    const stateLv10WithRoad: TownState = {
      ...roadPlaced.newState,
      tiles: roadPlaced.newState.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: 10 } }
          : t,
      ),
    };

    roadSystem.sync(stateLv10WithRoad);
    const mergedSysBox = computeGroupWorldBounds(roadSystem.group, 'RoadRibbon_Cobble_');
    expect(mergedSysBox.max.z).toBeGreaterThanOrEqual((adjRoadRow + 2) * CELL_WORLD_SIZE - 1e-4);

    // Verify continuous Voronoi flagstones straddle the z = thMaxZ boundary without clipping at thMaxZ - 0.005
    const mergedBundle = buildRoadRibbonMeshes(stateLv10WithRoad, uniforms);
    const mergedCobble = mergedBundle.group.getObjectByName('RoadRibbon_Cobble') as THREE.Mesh;
    expect(mergedCobble).toBeDefined();
    const pos = mergedCobble.geometry.getAttribute('position') as THREE.BufferAttribute;
    const idx = mergedCobble.geometry.getIndex()!;
    const seamX0 = adjRoadCol * CELL_WORLD_SIZE;
    const seamX1 = (adjRoadCol + 2) * CELL_WORLD_SIZE;
    let straddlingStoneTris = 0;
    for (let t = 0; t < idx.count; t += 3) {
      const i0 = idx.getX(t);
      const i1 = idx.getX(t + 1);
      const i2 = idx.getX(t + 2);
      // Extruded Voronoi flagstone top faces sit at y > 0.018 (above COBBLE_BASE_Y = 0.0155)
      if (pos.getY(i0) > 0.018 && pos.getY(i1) > 0.018 && pos.getY(i2) > 0.018) {
        const cx = (pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3;
        if (cx >= seamX0 && cx <= seamX1) {
          const minZ = Math.min(pos.getZ(i0), pos.getZ(i1), pos.getZ(i2));
          const maxZ = Math.max(pos.getZ(i0), pos.getZ(i1), pos.getZ(i2));
          if (minZ < thMaxZ - 0.002 && maxZ > thMaxZ + 0.002) {
            straddlingStoneTris += 1;
          }
        }
      }
    }
    expect(straddlingStoneTris).toBeGreaterThan(0);

    mergedBundle.dispose();
    roadSystem.dispose();
  });

  it('meshes adjacent Farm Plots, Livestock Pens, Storage Yards, and connected paths seamlessly into continuous RoadRibbon geometry', () => {
    // 1. buildingGroundRoadKind covers full-ground dirt/stone plots and keeps meadow-grass/rim buildings (including grassy FARM_PLOT) null
    expect(buildingGroundRoadKind('FARM_PLOT', 1)).toBeNull();
    expect(buildingGroundRoadKind('FARM_PLOT', 10)).toBeNull();
    expect(buildingGroundRoadKind('CHICKEN_COOP', 1)).toBe(1);
    expect(buildingGroundRoadKind('PIG_PEN', 5)).toBe(1);
    expect(buildingGroundRoadKind('WOOD_STORAGE', 1)).toBe(1);
    expect(buildingGroundRoadKind('WOOD_STORAGE', 7)).toBe(1);
    expect(buildingGroundRoadKind('WOOD_STORAGE', 8)).toBe(2);
    expect(buildingGroundRoadKind('STONE_STORAGE', 10)).toBe(2);
    expect(buildingGroundRoadKind('GRANARY_BARN', 7)).toBe(1);
    expect(buildingGroundRoadKind('GRANARY_BARN', 8)).toBe(2);
    expect(buildingGroundRoadKind('COTTAGE', 1)).toBeNull();
    expect(buildingGroundRoadKind('BAKERY', 1)).toBeNull();
    expect(buildingGroundRoadKind('WINDMILL', 1)).toBeNull();
    expect(buildingGroundRoadKind('SHEEP_PASTURE', 1)).toBeNull();
    expect(buildingGroundRoadKind('COW_PASTURE', 1)).toBeNull();
    expect(buildingGroundRoadKind('LOGGING_CAMP', 1)).toBeNull();
    expect(buildingGroundRoadKind('STONE_QUARRY', 1)).toBeNull();

    // 2. Ground material shader classification unifies earth/stone surfaces onto 'road' while preserving organic greenery
    for (const matName of [
      'Mat_GroundNoOutline_Path',
      'Mat_GroundNoOutline_DirtPath',
      'Mat_GroundNoOutline_Cobble',
      'Mat_GroundNoOutline_StonePath',
      'Mat_GroundNoOutline_Stone',
      'Mat_GroundNoOutline_Sandstone',
      'Mat_GroundNoOutline_Soil',
      'Mat_GroundNoOutline_Ash',
    ]) {
      expect(classifyGroundMaterialKind(matName), matName).toBe('road');
    }
    for (const matName of [
      'Mat_GroundNoOutline_Clover',
      'Mat_GroundNoOutline_ForestFloor',
      'Mat_GroundNoOutline_LilyPad',
      'Mat_GroundNoOutline_Reed',
      'Mat_GroundNoOutline_Wildflower',
    ]) {
      expect(classifyGroundMaterialKind(matName), matName).toBe('ground');
    }

    // 3. Build a TH4 open-meadow town mirroring side-by-side Farm Plots + touching North Dirt Path + Storage Yard + perimeter & pocket fences
    const uniforms = createQuackSharedUniforms();
    let state = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 1_000_000,
    });
    for (let lv = 2; lv <= 4; lv += 1) {
      const exp = expandTownMapForLevel(state, lv, false);
      state = {
        ...state,
        tiles: exp.tiles.map((t) =>
          t.building?.type === 'TOWN_HALL'
            ? { ...t, building: { ...t.building, level: lv } }
            : t,
        ),
        wildTrees: [],
        groundObstacles: [],
        ponds: [],
      };
    }
    state = {
      ...state,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      pantryRations: 5_000,
      inventory: {
        WOOD: 5_000,
        STONE: 5_000,
        WHEAT: 5_000,
        WOOL: 5_000,
        MILLED_LUMBER: 5_000,
        CUT_STONE: 5_000,
      },
    };

    // Place a Cottage first so builders are available
    const cotA = confirmBuildPlacement(state, 'COTTAGE', 20, 20);
    expect(cotA.ok).toBe(true);
    if (!cotA.ok) return;
    state = applyDevFinishTimers(cotA.newState, 'BUILDS').newState;

    // Place two adjacent 8x8 CHICKEN_COOPs side-by-side at (44, 22) and (44, 30) (touching at col 30 -> world x = 15.0)
    const f1 = confirmBuildPlacement(state, 'CHICKEN_COOP', 44, 22);
    expect(f1.ok).toBe(true);
    if (!f1.ok) return;
    const keysUnderConstruction = computeWorldDirtyKeys(f1.newState);
    state = applyDevFinishTimers(f1.newState, 'BUILDS').newState;
    const keysOperational = computeWorldDirtyKeys(state);
    // Completing dirt-ground plot updates flatRoadsKey so RoadRibbonSystem lays its continuous ground pad
    expect(keysOperational.flatRoadsKey).not.toBe(keysUnderConstruction.flatRoadsKey);

    const f2 = confirmBuildPlacement(state, 'CHICKEN_COOP', 44, 30);
    expect(f2.ok).toBe(true);
    if (!f2.ok) return;
    state = applyDevFinishTimers(f2.newState, 'BUILDS').newState;

    // Connect a 2x2 DIRT_PATH flush along the North edge of both farms and past Farm 2's corner (rows 42..43, cols 22..39)
    for (let c = 22; c <= 38; c += 2) {
      const rp = placeTileItem(state, 42, c, 'DIRT_PATH');
      expect(rp.ok).toBe(true);
      if (rp.ok) state = rp.newState;
    }

    // Place a corner-pocket WOOD_FENCE at (44, 38) bounded on North by Dirt Path (43, 38) and West by Farm 2 (44, 37),
    // plus an outer-edge fence South of Farm 1 at (52, 24) (paved only on North).
    const pocketFence = placeTileItem(state, 44, 38, 'WOOD_FENCE');
    expect(pocketFence.ok).toBe(true);
    if (pocketFence.ok) state = pocketFence.newState;
    const outerFence = placeTileItem(state, 52, 24, 'WOOD_FENCE');
    expect(outerFence.ok).toBe(true);
    if (outerFence.ok) state = outerFence.newState;

    const bundle = buildRoadRibbonMeshes(state, uniforms);
    const dirtMesh = bundle.group.getObjectByName('RoadRibbon_Dirt') as THREE.Mesh | undefined;
    expect(dirtMesh).toBeDefined();
    if (!dirtMesh) return;

    // Constant zoom-independent depth offset prevents zoomed-out z-fighting over FARM_PLOT soil beds
    const sharedRoadMat = createSharedRoadMaterial(uniforms);
    expect(sharedRoadMat.polygonOffset).toBe(true);
    expect(sharedRoadMat.polygonOffsetFactor).toBe(0);
    expect(sharedRoadMat.polygonOffsetUnits).toBeLessThan(0);
    sharedRoadMat.dispose();

    const dirtMat = dirtMesh.material as THREE.ShaderMaterial;
    expect(dirtMat.polygonOffset).toBe(true);
    expect(dirtMat.polygonOffsetFactor).toBe(0);
    expect(dirtMat.polygonOffsetUnits).toBeLessThan(0);

    const pos = dirtMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = dirtMesh.geometry.getAttribute('color') as THREE.BufferAttribute;

    // 1. ZERO downward bevel/seam dip along the touching seam between Farm 1 & Farm 2 (x = 15.0, z in [22.2, 25.8])
    let farmToFarmSeamVerts = 0;
    let farmToRoadSeamVerts = 0;
    let pocketFenceVerts = 0;
    let outerFenceVerts = 0;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      // Zero green verge anywhere on RoadRibbon_Dirt
      expect(colAttr.getY(i) - colAttr.getX(i)).toBeLessThan(0.02);

      if (Math.abs(x - 15.0) < 1e-4 && z > 22.2 && z < 25.8) {
        farmToFarmSeamVerts += 1;
        expect(y).toBeCloseTo(0.0145, 4);
      }
      if (Math.abs(z - 22.0) < 1e-4 && x > 11.2 && x < 18.8) {
        farmToRoadSeamVerts += 1;
        expect(y).toBeCloseTo(0.0145, 4);
      }
      // Pocket fence at (row 44, col 38) -> x in [19.0, 19.5], z in [22.0, 22.5] MUST be paved!
      if (x > 19.05 && x < 19.45 && z > 22.05 && z < 22.45) {
        pocketFenceVerts += 1;
      }
      // Outer perimeter fence at (row 52, col 24) -> x in [12.0, 12.5], z in [26.0, 26.5] must NOT be paved past meld overlap (26.06)!
      if (x > 12.05 && x < 12.45 && z > 26.15 && z < 26.45) {
        outerFenceVerts += 1;
      }
    }
    expect(farmToFarmSeamVerts).toBeGreaterThan(20);
    expect(farmToRoadSeamVerts).toBeGreaterThan(20);
    expect(pocketFenceVerts).toBeGreaterThan(0);
    expect(outerFenceVerts).toBe(0);

    // 4. Verify T4 -> T5 Wood Storage shifts seamlessly from Dirt (1) to Cobble (2)
    const ws = confirmBuildPlacement(state, 'WOOD_STORAGE', 20, 32);
    expect(ws.ok).toBe(true);
    if (!ws.ok) {
      bundle.dispose();
      return;
    }
    const stateWsT1 = applyDevFinishTimers(ws.newState, 'BUILDS').newState;
    const roadSys = new RoadRibbonSystem(uniforms);
    roadSys.sync(stateWsT1, true);
    expect(roadSys.group.children.some((c) => c.name.startsWith('RoadRibbon_Cobble_'))).toBe(false);

    const stateWsT5: TownState = {
      ...stateWsT1,
      tiles: stateWsT1.tiles.map((t) =>
        t.building?.type === 'WOOD_STORAGE'
          ? { ...t, building: { ...t.building, level: 8 } }
          : t,
      ),
    };
    expect(computeWorldDirtyKeys(stateWsT5).flatRoadsKey).not.toBe(
      computeWorldDirtyKeys(stateWsT1).flatRoadsKey,
    );
    roadSys.sync(stateWsT5, false);
    expect(roadSys.rebuiltSectorCount).toBeGreaterThan(0);
    expect(roadSys.group.children.some((c) => c.name.startsWith('RoadRibbon_Cobble_'))).toBe(true);

    roadSys.dispose();
    bundle.dispose();
  });

  it('selects and toggles smooth rim camp DirtTrail variants cleanly while marking DirtTrail_* nodes dynamic', () => {
    expect(rimDirtTrailVariantFor(1, 1)).toBe('Corner');
    expect(rimDirtTrailVariantFor(1, 3)).toBe('NE');
    expect(rimDirtTrailVariantFor(3, 1)).toBe('NW');

    expect(isDynamicNodeName('DirtTrail_NE')).toBe(true);
    expect(isDynamicNodeName('DirtTrail_NW')).toBe(true);
    expect(isDynamicNodeName('DirtTrail_Corner')).toBe(true);

    const rimCamp = new THREE.Group();
    const trailNe = new THREE.Mesh(new THREE.BoxGeometry(1, 0.02, 1));
    trailNe.name = 'DirtTrail_NE';
    const trailNw = new THREE.Mesh(new THREE.BoxGeometry(1, 0.02, 1));
    trailNw.name = 'DirtTrail_NW';
    const trailCorner = new THREE.Mesh(new THREE.BoxGeometry(1, 0.02, 1));
    trailCorner.name = 'DirtTrail_Corner';
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
    cabin.name = 'Camp_Cabin';
    rimCamp.add(trailNe, trailNw, trailCorner, cabin);

    applyRimDirtTrailVisibility(rimCamp, rimDirtTrailVariantFor(1, 3));
    expect(trailNe.visible).toBe(true);
    expect(trailNw.visible).toBe(false);
    expect(trailCorner.visible).toBe(false);
    expect(cabin.visible).toBe(true);

    applyRimDirtTrailVisibility(rimCamp, rimDirtTrailVariantFor(3, 1));
    expect(trailNe.visible).toBe(false);
    expect(trailNw.visible).toBe(true);
    expect(trailCorner.visible).toBe(false);

    applyRimDirtTrailVisibility(rimCamp, rimDirtTrailVariantFor(1, 1));
    expect(trailNe.visible).toBe(false);
    expect(trailNw.visible).toBe(false);
    expect(trailCorner.visible).toBe(true);

    // Safe no-op on models without DirtTrail_* children
    const plainGroup = new THREE.Group();
    plainGroup.add(cabin.clone());
    expect(() => applyRimDirtTrailVisibility(plainGroup, 'NE')).not.toThrow();
  });

  it('Contextual Pass C upgrades Lv.1-5 Town Hall to Stone on COBBLE_PATH contact and gives road-adjacent Cottages/Workshops seamless Dirt & Stone aprons', () => {
    const uniforms = createQuackSharedUniforms();
    let state = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 1_000_000,
    });
    for (let lv = 2; lv <= 5; lv += 1) {
      const exp = expandTownMapForLevel(state, lv, false);
      state = {
        ...state,
        tiles: exp.tiles.map((t) =>
          t.building?.type === 'TOWN_HALL'
            ? { ...t, building: { ...t.building, level: lv } }
            : t,
        ),
        wildTrees: [],
        groundObstacles: [],
        ponds: [],
      };
    }
    state = {
      ...state,
      wildTrees: [],
      groundObstacles: [],
      ponds: [],
      pantryRations: 5_000,
      inventory: {
        WOOD: 5_000,
        STONE: 5_000,
        WHEAT: 5_000,
        WOOL: 5_000,
        MILLED_LUMBER: 5_000,
        CUT_STONE: 5_000,
      },
    };

    const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!;
    expect(th.level).toBe(5);
    expect(buildingGroundRoadKind('TOWN_HALL', 5)).toBe(1);
    expect(buildingContextualApronKind(state, th)).toBeNull();

    // Standalone Town Hall Lv.5 renders Dirt only, zero Cobble
    const roadSys = new RoadRibbonSystem(uniforms);
    roadSys.sync(state, true);
    expect(roadSys.group.children.some((c) => c.name.startsWith('RoadRibbon_Dirt_'))).toBe(true);
    expect(roadSys.group.children.some((c) => c.name.startsWith('RoadRibbon_Cobble_'))).toBe(false);

    // Place a Cottage, Bakery, Sawmill, and Windmill on clear grass away from roads
    for (const [bType, r, c] of [
      ['COTTAGE', 20, 20],
      ['BAKERY', 20, 30],
      ['SAWMILL', 44, 20],
      ['WINDMILL', 44, 34],
    ] as const) {
      const placed = confirmBuildPlacement(state, bType, r, c);
      expect(placed.ok, bType).toBe(true);
      if (!placed.ok) {
        roadSys.dispose();
        return;
      }
      state = applyDevFinishTimers(placed.newState, 'BUILDS').newState;
    }

    const findB = (st: TownState, type: PlacedBuilding['type']): PlacedBuilding =>
      st.tiles.find((t) => t.building?.type === type)!.building!;

    for (const bType of ['COTTAGE', 'BAKERY', 'SAWMILL', 'WINDMILL'] as const) {
      const bld = findB(state, bType);
      expect(ROAD_REACTIVE_APRON_BUILDINGS.has(bType)).toBe(true);
      expect(buildingGroundRoadKind(bType, bld.level)).toBeNull();
      expect(buildingAdjacentRoadKind(state, bld)).toBeNull();
      expect(buildingContextualApronKind(state, bld)).toBeNull();
      expect(shouldSuppressBakedDirtForBuilding(state, bld)).toBe(false);
    }

    // 1. Touch Town Hall Lv.5 south edge with a COBBLE_PATH -> upgrades full 10x10 civic square to Stone (2)!
    const thCobble = placeTileItem(state, th.microRow + 10, th.microCol + 4, 'COBBLE_PATH');
    expect(thCobble.ok).toBe(true);
    if (!thCobble.ok) {
      roadSys.dispose();
      return;
    }
    state = thCobble.newState;
    expect(buildingAdjacentRoadKind(state, th)).toBe(2);
    expect(buildingContextualApronKind(state, th)).toBe(2);

    roadSys.sync(state, false);
    expect(roadSys.group.children.some((c) => c.name.startsWith('RoadRibbon_Dirt_'))).toBe(false);
    expect(roadSys.group.children.some((c) => c.name.startsWith('RoadRibbon_Cobble_'))).toBe(true);
    const thCobbleBox = computeGroupWorldBounds(roadSys.group, 'RoadRibbon_Cobble_');
    expect(thCobbleBox.min.x).toBeLessThanOrEqual(th.microCol * CELL_WORLD_SIZE + 1e-4);
    expect(thCobbleBox.max.x).toBeGreaterThanOrEqual((th.microCol + 10) * CELL_WORLD_SIZE - 1e-4);
    expect(thCobbleBox.min.z).toBeLessThanOrEqual(th.microRow * CELL_WORLD_SIZE + 1e-4);

    // 2. Touch Cottage with DIRT_PATH -> seamless Dirt (1) apron & baked dirt suppression;
    //    touch Bakery with BOTH DIRT_PATH & COBBLE_PATH -> Stone (2) wins ties!
    const cottage = findB(state, 'COTTAGE');
    const bakery = findB(state, 'BAKERY');
    const sawmill = findB(state, 'SAWMILL');
    const windmill = findB(state, 'WINDMILL');

    const cotDirt = placeTileItem(
      state,
      cottage.microRow + buildingFootprintHeight(cottage),
      cottage.microCol,
      'DIRT_PATH',
    );
    expect(cotDirt.ok).toBe(true);
    if (cotDirt.ok) state = cotDirt.newState;

    const bakDirt = placeTileItem(
      state,
      bakery.microRow + buildingFootprintHeight(bakery),
      bakery.microCol,
      'DIRT_PATH',
    );
    expect(bakDirt.ok).toBe(true);
    if (bakDirt.ok) state = bakDirt.newState;
    const bakCobble = placeTileItem(
      state,
      bakery.microRow + buildingFootprintHeight(bakery),
      bakery.microCol + 2,
      'COBBLE_PATH',
    );
    expect(bakCobble.ok).toBe(true);
    if (bakCobble.ok) state = bakCobble.newState;

    // Touch Sawmill with DIRT_PATH and Windmill with COBBLE_PATH
    const sawDirt = placeTileItem(state, sawmill.microRow - 2, sawmill.microCol, 'DIRT_PATH');
    expect(sawDirt.ok).toBe(true);
    if (sawDirt.ok) state = sawDirt.newState;
    const wmCobble = placeTileItem(state, windmill.microRow - 2, windmill.microCol, 'COBBLE_PATH');
    expect(wmCobble.ok).toBe(true);
    if (wmCobble.ok) state = wmCobble.newState;

    expect(buildingContextualApronKind(state, cottage)).toBe(1);
    expect(shouldSuppressBakedDirtForBuilding(state, cottage)).toBe(true);
    expect(buildingContextualApronKind(state, bakery)).toBe(2);
    expect(shouldSuppressBakedDirtForBuilding(state, bakery)).toBe(true);
    expect(buildingContextualApronKind(state, sawmill)).toBe(1);
    expect(shouldSuppressBakedDirtForBuilding(state, sawmill)).toBe(true);
    expect(buildingContextualApronKind(state, windmill)).toBe(2);
    expect(shouldSuppressBakedDirtForBuilding(state, windmill)).toBe(true);

    // Verify string-keyed baseRoadMap argument compatibility on buildingAdjacentRoadKind
    const customMap = new Map<string, 1 | 2>([[`${cottage.microRow - 1}_${cottage.microCol}`, 2]]);
    expect(buildingAdjacentRoadKind(state, cottage, customMap)).toBe(2);

    // Verify Cottage's full footprint is present in RoadRibbon_Dirt and Bakery's full footprint in RoadRibbon_Cobble
    const bundle = buildRoadRibbonMeshes(state, uniforms);
    const dirtMesh = bundle.group.getObjectByName('RoadRibbon_Dirt') as THREE.Mesh;
    const cobbleMesh = bundle.group.getObjectByName('RoadRibbon_Cobble') as THREE.Mesh;
    expect(dirtMesh).toBeDefined();
    expect(cobbleMesh).toBeDefined();

    const hasVertsInFootprint = (mesh: THREE.Mesh, bld: PlacedBuilding): boolean => {
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const x0 = bld.microCol * CELL_WORLD_SIZE + 0.1;
      const x1 = (bld.microCol + buildingFootprintWidth(bld)) * CELL_WORLD_SIZE - 0.1;
      const z0 = bld.microRow * CELL_WORLD_SIZE + 0.1;
      const z1 = (bld.microRow + buildingFootprintHeight(bld)) * CELL_WORLD_SIZE - 0.1;
      for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
      }
      return false;
    };

    expect(hasVertsInFootprint(dirtMesh, cottage)).toBe(true);
    expect(hasVertsInFootprint(dirtMesh, sawmill)).toBe(true);
    expect(hasVertsInFootprint(cobbleMesh, bakery)).toBe(true);
    expect(hasVertsInFootprint(cobbleMesh, windmill)).toBe(true);

    bundle.dispose();
    roadSys.dispose();
  });

  it('injects cozy night window light sockets for Windmill T2+, Dairy T3+, and Loom T3+ workshops', () => {
    const uniforms = createQuackSharedUniforms();
    const kit = new V2InterimVisualKit(uniforms);
    const fakeAssets = {
      instantiate: () => new THREE.Group(),
    } as unknown as AssetRegistry;

    expect(kit.buildBuildingVisual('WINDMILL', 1, fakeAssets).extraSockets.length).toBe(0);
    const wmT2 = kit.buildBuildingVisual('WINDMILL', 2, fakeAssets).extraSockets;
    expect(wmT2.length).toBe(1);
    expect(wmT2[0]!.kind).toBe('window');
    const wmT3 = kit.buildBuildingVisual('WINDMILL', 4, fakeAssets).extraSockets;
    expect(wmT3.length).toBe(2);
    expect(wmT3.every((s) => s.kind === 'window')).toBe(true);

    expect(kit.buildBuildingVisual('DAIRY', 2, fakeAssets).extraSockets.length).toBe(0);
    const dairyT3 = kit.buildBuildingVisual('DAIRY', 4, fakeAssets).extraSockets;
    expect(dairyT3.length).toBe(1);
    expect(dairyT3[0]!.kind).toBe('window');

    expect(kit.buildBuildingVisual('LOOM', 3, fakeAssets).extraSockets.length).toBe(0);
    const loomT3 = kit.buildBuildingVisual('LOOM', 5, fakeAssets).extraSockets;
    expect(loomT3.length).toBe(1);
    expect(loomT3[0]!.kind).toBe('window');

    kit.dispose();
  });

  it('isolates Mat_GroundNoOutline_Path into an isBakedDirtPatch consolidation bucket without touching Sandstone/Cobble/Soil or DirtTrail_*', () => {
    const uniforms = createQuackSharedUniforms();
    const registry = new AssetRegistry(uniforms);

    const makeColoredQuad = (matName: string): THREE.Mesh => {
      const geo = new THREE.PlaneGeometry(1, 1);
      const count = geo.getAttribute('position').count;
      const colors = new Float32Array(count * 3).fill(0.8);
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
      mat.name = matName;
      return new THREE.Mesh(geo, mat);
    };

    const sceneRoot = new THREE.Group();
    const bodyNode = new THREE.Group();
    bodyNode.name = 'Sawmill_T2_Body';
    bodyNode.add(
      makeColoredQuad('Mat_GroundNoOutline_Path'),
      makeColoredQuad('Mat_GroundNoOutline_Path'),
      makeColoredQuad('Mat_GroundNoOutline_Sandstone'),
      makeColoredQuad('Mat_GroundNoOutline_Soil'),
    );
    const dynamicTrail = new THREE.Group();
    dynamicTrail.name = 'DirtTrail_NE';
    dynamicTrail.add(makeColoredQuad('Mat_GroundNoOutline_Path'));
    sceneRoot.add(bodyNode, dynamicTrail);

    const tpl = (
      registry as unknown as {
        processLoadedScene: (id: string, root: THREE.Group) => { readonly root: THREE.Group };
      }
    ).processLoadedScene('sawmill_t2', sceneRoot);

    const dirtPatchMeshes: THREE.Mesh[] = [];
    const regularRoadMeshes: THREE.Mesh[] = [];
    const trailMeshes: THREE.Mesh[] = [];
    tpl.root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      if (obj.parent?.name === 'DirtTrail_NE') {
        trailMeshes.push(m);
      } else if (m.userData?.isBakedDirtPatch === true) {
        dirtPatchMeshes.push(m);
      } else {
        regularRoadMeshes.push(m);
      }
    });

    // The 2 Mat_GroundNoOutline_Path quads consolidated together into 1 tagged isBakedDirtPatch mesh
    expect(dirtPatchMeshes.length).toBe(1);
    const dirtMat = dirtPatchMeshes[0]!.material as THREE.ShaderMaterial;
    expect(dirtMat.uniforms.uMaterialKind?.value).toBe(10);
    expect(dirtMat.polygonOffset).toBe(true);
    expect(dirtMat.polygonOffsetFactor).toBe(0);
    expect(dirtMat.polygonOffsetUnits).toBe(-2);

    // Sandstone & Soil consolidated together into their own untagged road mesh
    expect(regularRoadMeshes.length).toBe(1);
    expect(regularRoadMeshes[0]!.userData?.isBakedDirtPatch).toBeUndefined();

    // Dynamic DirtTrail_NE mesh is NEVER tagged as isBakedDirtPatch
    expect(trailMeshes.length).toBe(1);
    expect(trailMeshes[0]!.userData?.isBakedDirtPatch).toBeUndefined();

    // Cloning via instantiate preserves userData.isBakedDirtPatch = true
    const clone = tpl.root.clone(true);
    let clonedTagged = 0;
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.userData?.isBakedDirtPatch === true) {
        clonedTagged += 1;
      }
    });
    expect(clonedTagged).toBe(1);

    registry.dispose();
  });
});
