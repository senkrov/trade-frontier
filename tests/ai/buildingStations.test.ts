import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ALL_BUILDING_TYPES,
  CELL_WORLD_SIZE,
  applyDevFinishTimers,
  assignWorkers,
  buildingFootprintHeight,
  buildingFootprintWidth,
  computeMapMicroBounds,
  confirmBuildPlacement,
  createStarterLivestockPen,
  findAdjacentWalkableCellForTree,
  findBuildingPickupCoord,
  generateInitialTownState,
  isLivestockBuildingType,
  isWalkableForVillager,
  placeTileItem,
  plantFarmBed,
  queueWorkshopRecipe,
  startTreeChop,
  upgradeBuilding,
  type FarmBedState,
  type PlacedBuilding,
  type StorableItemId,
  type TownState,
  type WildTree,
} from '../../src/core';
import {
  findNearestConstructionApproachStation,
  getBuildingInteriorStations,
  getBuildingSpectatorSpot,
  getBuildingYardStations,
  getConstructionPerimeterStations,
  getDynamicFarmStations,
  getDynamicLivestockStations,
  getFarmWaterBarrelWorldAnchor,
  isWorldPointInsideBuildingPlot,
  type StationWorkAction,
} from '../../src/ai/buildingStations';
import {
  LiveVillagerSystem,
  setBuiltInRoleToolsVisible,
  type WorkerSubstate,
} from '../../src/ai/villagerSystem';
import type { AssetRegistry } from '../../src/render/assetRegistry';
import { createQuackSharedUniforms } from '../../src/render/quackShader';
import { V2InterimVisualKit } from '../../src/render/v2InterimKit';

function mockBuilding(
  type: PlacedBuilding['type'],
  level: number,
  rotated: boolean,
): PlacedBuilding {
  return {
    id: `test_${type}_${level}_${rotated ? 1 : 0}`,
    type,
    row: 4,
    col: 4,
    level,
    assignedWorkers: 1,
    customName: type,
    productionProgress: 0,
    storedItems: {},
    cycleSecondsElapsed: 0,
    microRow: 20,
    microCol: 20,
    rotated,
    isUnderConstruction: false,
    constructionSecondsRemaining: 0,
    constructionSecondsTotal: 0,
    isUpgrading: false,
    craftQueue: [],
    haulerTrip: null,
  };
}

function makeVillagerRigWithBuiltInTool(modelId: string): THREE.Group {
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

  const propNameByModel: Record<string, string> = {
    villager_baker: 'Prop_BakerPeel',
    villager_farmer: 'Prop_Pitchfork',
    villager_lumberjack: 'Prop_FellingAxe',
    villager_miner: 'Prop_Pickaxe',
    villager_shepherd: 'Prop_Crook',
    villager_sawyer: 'Prop_Handsaw',
    villager_stonemason: 'Prop_Mallet',
  };
  const propName = propNameByModel[modelId];
  if (propName) {
    const prop = new THREE.Group();
    prop.name = propName;
    toolSocket.add(prop);
  }
  if (modelId === 'villager_stonemason') {
    const chisel = new THREE.Group();
    chisel.name = 'Prop_Chisel';
    forearmL.add(chisel);
  }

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

function createTestAssetRegistry(): {
  readonly assets: AssetRegistry;
  readonly instantiatedIds: string[];
} {
  const instantiatedIds: string[] = [];
  const assets = {
    hasTemplate: () => true,
    instantiate: (id: string) => {
      instantiatedIds.push(id);
      if (id.startsWith('villager_')) {
        return makeVillagerRigWithBuiltInTool(id);
      }
      const g = new THREE.Group();
      g.name = id;
      return g;
    },
  } as unknown as AssetRegistry;
  return { assets, instantiatedIds };
}

function makeRichTestTown(thLevel = 4): TownState {
  let state = generateInitialTownState({
    populateWilderness: false,
    initialTrueTimestampMillis: 1_000_000,
  });
  state = {
    ...state,
    mayorLevel: 50,
    pantryRations: 2_000,
    inventory: {
      WOOD: 200_000,
      STONE: 200_000,
      WHEAT: 200_000,
      FLOUR: 100_000,
      WOOL: 100_000,
      MILLED_LUMBER: 100_000,
      CUT_STONE: 100_000,
      WOVEN_CLOTH: 50_000,
      MILLSTONE: 5_000,
      TIMBER_CHAIR: 5_000,
      WAGON_WHEEL: 5_000,
      GARDEN_STATUE: 5_000,
      EGG: 500,
      CARROT_CAKE: 500,
      CHEESE: 500,
      SMOKED_FISH: 500,
      BEEF_STEW: 500,
      PUMPKIN_PIE: 500,
      SMOKED_HAM: 500,
      HEARTY_POT_PIE: 500,
      GRAND_FEAST: 500,
    },
    seedPouch: { SEED_WHEAT: 50, SEED_CARROT: 50 },
  };

  const finishBuilds = (st: TownState): TownState => {
    const fin = applyDevFinishTimers(st, 'BUILDS');
    return fin.ok ? fin.newState : st;
  };
  let cottagesPlaced = 0;
  for (let i = 0; i < 3; i += 1) {
    const r = confirmBuildPlacement(state, 'COTTAGE', 20, 20 + cottagesPlaced * 10);
    if (r.ok) {
      state = finishBuilds(r.newState);
      cottagesPlaced += 1;
    }
  }
  for (let lv = 1; lv < thLevel; lv += 1) {
    for (const tile of state.tiles) {
      if (tile.building?.type === 'COTTAGE' && tile.building.level < lv) {
        let curLv = tile.building.level;
        while (curLv < lv) {
          const u = upgradeBuilding(state, tile.row, tile.col);
          if (!u.ok) break;
          state = finishBuilds(u.newState);
          curLv += 1;
        }
      }
    }
    const up = upgradeBuilding(state, 3, 3);
    if (!up.ok) throw new Error(`Failed TH upgrade to ${lv + 1}: ${up.message}`);
    state = { ...finishBuilds(up.newState), wildTrees: [], groundObstacles: [], ponds: [] };
    const extra = confirmBuildPlacement(state, 'COTTAGE', 20, 20 + cottagesPlaced * 10);
    if (extra.ok) {
      state = finishBuilds(extra.newState);
      cottagesPlaced += 1;
    }
  }
  return state;
}

function collectPropVisibility(root: THREE.Object3D): boolean[] {
  const vis: boolean[] = [];
  root.traverse((obj) => {
    if (obj.name.startsWith('Prop_')) {
      vis.push(obj.visible);
    }
  });
  return vis;
}

type AgentDebugView = {
  id: string;
  role: string;
  curX: number;
  curZ: number;
  facingY: number;
  curSpeed: number;
  arrivedAtJob: boolean;
  insidePlotLocked: boolean;
  workerSubstate: WorkerSubstate;
  roleToolsVisible: boolean;
  isSleepingSeated: boolean;
  poseBlender: { current: { hipsY: number; legLPitch: number; shinLPitch: number; headPitch: number } };
  carryResource: StorableItemId | null;
  carryMesh: THREE.Group | null;
  greetingKind: string;
  greetingTimer: number;
  greetingCooldown: number;
  rig: { root: THREE.Group };
  assignment: { kind: string; buildingId: string | null };
};

describe('Strict Plot-Interior Building Work Stations (All 20 Buildings, Lv.1..10, Both Rotations)', () => {
  it('places every curated source, pile, and standbyPorch station strictly inside its building footprint across all 20 types, levels 1..10, and both rotations', () => {
    expect(ALL_BUILDING_TYPES.length).toBe(20);
    for (const type of ALL_BUILDING_TYPES) {
      for (let level = 1; level <= 10; level += 1) {
        for (const rotated of [false, true]) {
          const b = mockBuilding(type, level, rotated);
          const stations = getBuildingInteriorStations(b);
          const yard = getBuildingYardStations(b);

          expect(stations.length).toBeGreaterThanOrEqual(1);
          expect(yard.sources.length).toBeGreaterThanOrEqual(1);
          for (const st of [...stations, ...yard.sources, yard.pile, yard.standbyPorch]) {
            expect(isWorldPointInsideBuildingPlot(b, st.x, st.z, 0.30)).toBe(true);
          }
        }
      }
    }

    // Verify Farm Water Barrel SE entrance & standing pour anchors across Lv.1..10 and both rotations
    for (let level = 1; level <= 10; level += 1) {
      for (const rotated of [false, true]) {
        const farm = mockBuilding('FARM_PLOT', level, rotated);
        const anchor = getFarmWaterBarrelWorldAnchor(farm);
        expect(isWorldPointInsideBuildingPlot(farm, anchor.barrelX, anchor.barrelZ, 0.20)).toBe(
          true,
        );
        expect(isWorldPointInsideBuildingPlot(farm, anchor.standX, anchor.standZ, 0.30)).toBe(
          true,
        );
        expect(
          Math.hypot(anchor.barrelX - anchor.standX, anchor.barrelZ - anchor.standZ),
        ).toBeCloseTo(
          level <= 2
            ? Math.hypot(0.44, 0.04)
            : level <= 5
              ? Math.hypot(0.44, 0.08)
              : Math.hypot(0.44, 0.10),
          3,
        );
      }
    }
  });

  it('assigns dedicated tier-accurate craftsmanship actions and tight plot bounds for WINDMILL, SMOKEHOUSE, DAIRY, and LOOM across Lv.1..10', () => {
    const workshopSpecs: readonly {
      readonly type: PlacedBuilding['type'];
      readonly expectedAction: StationWorkAction;
      readonly maxLocalOffset: number;
    }[] = [
      { type: 'WINDMILL', expectedAction: 'mill', maxLocalOffset: 0.86 },
      { type: 'SMOKEHOUSE', expectedAction: 'smoke_cook', maxLocalOffset: 0.88 },
      { type: 'DAIRY', expectedAction: 'churn', maxLocalOffset: 1.15 },
      { type: 'LOOM', expectedAction: 'weave', maxLocalOffset: 1.15 },
    ];

    for (const spec of workshopSpecs) {
      const seenTierCoordinates = new Set<string>();
      for (let level = 1; level <= 10; level += 1) {
        for (const rotated of [false, true]) {
          const b = mockBuilding(spec.type, level, rotated);
          const fw = buildingFootprintWidth(b);
          const fh = buildingFootprintHeight(b);
          const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
          const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
          const yard = getBuildingYardStations(b);

          expect(yard.sources.length).toBeGreaterThanOrEqual(2);
          for (const src of yard.sources) {
            expect(src.action).toBe(spec.expectedAction);
          }
          expect(yard.pile.action).toBe('inspect');
          expect(yard.standbyPorch.action).toBe('inspect');

          for (const st of [...yard.sources, yard.pile, yard.standbyPorch]) {
            expect(Math.abs(st.x - cx)).toBeLessThanOrEqual(spec.maxLocalOffset + 1e-6);
            expect(Math.abs(st.z - cz)).toBeLessThanOrEqual(spec.maxLocalOffset + 1e-6);
            expect(isWorldPointInsideBuildingPlot(b, st.x, st.z, 0.32)).toBe(true);
          }
          if (!rotated) {
            seenTierCoordinates.add(
              yard.sources.map((s) => `${s.x.toFixed(2)}_${s.z.toFixed(2)}`).join('|'),
            );
          }
        }
      }
      // Distinct tier-aware layouts across T1, T2, and T3..T5
      expect(seenTierCoordinates.size).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('Smart Dynamic Farm, Livestock, Scaffold Perimeter & Spectator Planners', () => {
  it('maps getDynamicFarmStations growth progress to water_crops, farm, and harvest_crop across 1, 4, and 6 beds (Lv.1, Lv.3, Lv.6) while staying strictly inside plot bounds', () => {
    // 1. Unplanted farm falls back gracefully to curated yard sources
    for (const level of [1, 2, 3, 6, 10]) {
      for (const rotated of [false, true]) {
        const emptyFarm = mockBuilding('FARM_PLOT', level, rotated);
        const fallback = getDynamicFarmStations(emptyFarm);
        expect(fallback).toEqual(getBuildingYardStations(emptyFarm).sources);
        for (const st of fallback) {
          expect(isWorldPointInsideBuildingPlot(emptyFarm, st.x, st.z, 0.28)).toBe(true);
        }
      }
    }

    // 2. Lv.1 (1 bed, 8x8): exact growth thresholds (< 0.36, 0.36..0.82, >= 0.82)
    const lv1Thresholds: readonly {
      readonly elapsed: number;
      readonly expected: StationWorkAction;
    }[] = [
      { elapsed: 10, expected: 'water_crops' },
      { elapsed: 35, expected: 'water_crops' },
      { elapsed: 36, expected: 'farm' },
      { elapsed: 65, expected: 'farm' },
      { elapsed: 82, expected: 'harvest_crop' },
      { elapsed: 100, expected: 'harvest_crop' },
    ];
    for (const { elapsed, expected } of lv1Thresholds) {
      for (const rotated of [false, true]) {
        const farmLv1: PlacedBuilding = {
          ...mockBuilding('FARM_PLOT', 1, rotated),
          cropBeds: [
            {
              bedIndex: 0,
              seedId: 'SEED_WHEAT',
              elapsedSeconds: elapsed,
              totalSeconds: 100,
            },
          ],
        };
        const stations = getDynamicFarmStations(farmLv1);
        expect(stations).toHaveLength(1);
        expect(stations[0]!.action).toBe(expected);
        expect(isWorldPointInsideBuildingPlot(farmLv1, stations[0]!.x, stations[0]!.z, 0.28)).toBe(
          true,
        );
        expect(
          isWorldPointInsideBuildingPlot(farmLv1, stations[0]!.lookX, stations[0]!.lookZ, 0.25),
        ).toBe(true);
      }
    }

    // 3. Lv.3 (4 beds, 10x10): mixed planted beds prioritize harvest_crop -> water_crops -> farm
    const bedsLv3: readonly FarmBedState[] = [
      { bedIndex: 0, seedId: 'SEED_WHEAT', elapsedSeconds: 50, totalSeconds: 100 }, // 0.50 -> farm
      { bedIndex: 1, seedId: 'SEED_CARROT', elapsedSeconds: 20, totalSeconds: 100 }, // 0.20 -> water_crops
      { bedIndex: 2, seedId: null, elapsedSeconds: 0, totalSeconds: 0 }, // unplanted
      { bedIndex: 3, seedId: 'SEED_WHEAT', elapsedSeconds: 90, totalSeconds: 100 }, // 0.90 -> harvest_crop
    ];
    for (const rotated of [false, true]) {
      const farmLv3: PlacedBuilding = {
        ...mockBuilding('FARM_PLOT', 3, rotated),
        cropBeds: bedsLv3,
      };
      const stations = getDynamicFarmStations(farmLv3);
      expect(stations).toHaveLength(3);
      expect(stations.map((s) => s.action)).toEqual([
        'harvest_crop',
        'water_crops',
        'farm',
      ]);
      const uniqueSpots = new Set(stations.map((s) => `${s.x.toFixed(2)}_${s.z.toFixed(2)}`));
      expect(uniqueSpots.size).toBe(3);
      for (const st of stations) {
        expect(isWorldPointInsideBuildingPlot(farmLv3, st.x, st.z, 0.28)).toBe(true);
        expect(isWorldPointInsideBuildingPlot(farmLv3, st.lookX, st.lookZ, 0.25)).toBe(true);
      }
    }

    // 4. Lv.6 (6 beds, 12x12): all 6 beds planted across all 3 growth states
    const bedsLv6: readonly FarmBedState[] = [
      { bedIndex: 0, seedId: 'SEED_WHEAT', elapsedSeconds: 45, totalSeconds: 100 }, // farm
      { bedIndex: 1, seedId: 'SEED_CARROT', elapsedSeconds: 15, totalSeconds: 100 }, // water_crops (younger)
      { bedIndex: 2, seedId: 'SEED_CORN', elapsedSeconds: 85, totalSeconds: 100 }, // harvest_crop
      { bedIndex: 3, seedId: 'SEED_POTATO', elapsedSeconds: 70, totalSeconds: 100 }, // farm
      { bedIndex: 4, seedId: 'SEED_CABBAGE', elapsedSeconds: 96, totalSeconds: 100 }, // harvest_crop (riper)
      { bedIndex: 5, seedId: 'SEED_PUMPKIN', elapsedSeconds: 30, totalSeconds: 100 }, // water_crops
    ];
    for (const rotated of [false, true]) {
      const farmLv6: PlacedBuilding = {
        ...mockBuilding('FARM_PLOT', 6, rotated),
        cropBeds: bedsLv6,
      };
      const stations = getDynamicFarmStations(farmLv6);
      expect(stations).toHaveLength(6);
      expect(stations.map((s) => s.action)).toEqual([
        'harvest_crop',
        'harvest_crop',
        'water_crops',
        'water_crops',
        'farm',
        'farm',
      ]);
      const uniqueSpots = new Set(stations.map((s) => `${s.x.toFixed(2)}_${s.z.toFixed(2)}`));
      expect(uniqueSpots.size).toBe(6);
      for (const st of stations) {
        expect(isWorldPointInsideBuildingPlot(farmLv6, st.x, st.z, 0.28)).toBe(true);
        expect(isWorldPointInsideBuildingPlot(farmLv6, st.lookX, st.lookZ, 0.25)).toBe(true);
      }
    }
  });

  it('scales getDynamicLivestockStations across 8x8, 10x10, and 12x12 pens and adds feed_trough whenever troughFeed > 0', () => {
    const livestockTypes = ALL_BUILDING_TYPES.filter((t) => isLivestockBuildingType(t));
    expect(livestockTypes).toHaveLength(4);

    for (const type of livestockTypes) {
      const troughOffsetsByFootprint = new Map<number, number>();
      for (let level = 1; level <= 10; level += 1) {
        for (const rotated of [false, true]) {
          const basePen = mockBuilding(type, level, rotated);

          // Empty trough -> 2 paddock 'tend' stations only
          const emptyStations = getDynamicLivestockStations({
            ...basePen,
            livestock: { ...createStarterLivestockPen('SHEEP'), troughFeed: 0 },
          });
          expect(emptyStations).toHaveLength(2);
          expect(emptyStations.every((s) => s.action === 'tend')).toBe(true);
          for (const st of emptyStations) {
            expect(isWorldPointInsideBuildingPlot(basePen, st.x, st.z, 0.30)).toBe(true);
          }

          // Stocked trough -> species-accurate 'feed_trough' facing each pen's real 3D Trough_Feed mesh + 2 paddock 'tend' stations
          const fedPen: PlacedBuilding = {
            ...basePen,
            livestock: { ...createStarterLivestockPen('SHEEP'), troughFeed: 6 },
          };
          const fedStations = getDynamicLivestockStations(fedPen);
          expect(fedStations).toHaveLength(3);
          expect(fedStations.filter((s) => s.action === 'feed_trough')).toHaveLength(1);
          expect(fedStations.filter((s) => s.action === 'tend')).toHaveLength(2);

          const troughSt = fedStations.find((s) => s.action === 'feed_trough')!;
          const fw = buildingFootprintWidth(fedPen);
          const fh = buildingFootprintHeight(fedPen);
          const cx = (fedPen.microCol + fw * 0.5) * CELL_WORLD_SIZE;
          const cz = (fedPen.microRow + fh * 0.5) * CELL_WORLD_SIZE;
          if (!rotated) {
            if (type === 'CHICKEN_COOP' || type === 'PIG_PEN') {
              // West grain feeder / slop trough (-X)
              expect(troughSt.lookX).toBeLessThan(troughSt.x - 0.4);
            } else {
              // North fodder bunk / NW hay-manger (-Z)
              expect(troughSt.lookZ).toBeLessThan(troughSt.z - 0.4);
            }
            troughOffsetsByFootprint.set(
              fw,
              Math.hypot(troughSt.lookX - cx, troughSt.lookZ - cz),
            );
          } else {
            // Rotated +90° maps local (lx, lz) -> (+lz, -lx)
            if (type === 'CHICKEN_COOP' || type === 'PIG_PEN') {
              expect(troughSt.lookZ).toBeGreaterThan(troughSt.z + 0.4);
            } else {
              expect(troughSt.lookX).toBeLessThan(troughSt.x - 0.4);
            }
          }

          for (const st of fedStations) {
            expect(isWorldPointInsideBuildingPlot(fedPen, st.x, st.z, 0.30)).toBe(true);
          }
        }
      }
      // Verify trough station scales outward cleanly across 8x8 (Lv.1-3) -> 10x10 (Lv.4-5) -> 12x12 (Lv.6-10)
      expect(troughOffsetsByFootprint.get(8)).toBeDefined();
      expect(troughOffsetsByFootprint.get(10)).toBeGreaterThan(troughOffsetsByFootprint.get(8)!);
      expect(troughOffsetsByFootprint.get(12)).toBeGreaterThan(troughOffsetsByFootprint.get(10)!);
    }
  });

  it('computes walkable, non-overlapping getConstructionPerimeterStations and getBuildingSpectatorSpot coordinates facing the target building', () => {
    let state = makeRichTestTown(4);
    state = { ...state, wildTrees: [], groundObstacles: [], ponds: [] };

    const placeTestBuilding = (
      type: PlacedBuilding['type'],
      mr: number,
      mc: number,
      rotated = false,
      finish = true,
    ): PlacedBuilding => {
      const res = confirmBuildPlacement(state, type, mr, mc, rotated);
      if (!res.ok) throw new Error(`${type} at (${mr}, ${mc}): ${res.message}`);
      state = res.newState;
      if (finish) {
        const fin = applyDevFinishTimers(state, 'BUILDS');
        if (fin.ok) state = fin.newState;
      }
      const found = state.tiles.find(
        (t) => t.building && t.building.microRow === mr && t.building.microCol === mc,
      )?.building;
      expect(found).toBeDefined();
      return found!;
    };

    const neForestTile = state.tiles.find(
      (t) => t.row === 1 && t.col >= 2 && t.terrain === 'FOREST' && !t.building,
    )!;
    const nwRockTile = state.tiles.find(
      (t) => t.col === 1 && t.row >= 2 && t.terrain === 'ROCK' && !t.building,
    )!;
    expect(neForestTile).toBeDefined();
    expect(nwRockTile).toBeDefined();

    const windmillRot = placeTestBuilding('WINDMILL', 50, 42, true, true);
    const farmActive = placeTestBuilding('FARM_PLOT', 50, 22, false, true);
    const neLogging = placeTestBuilding(
      'LOGGING_CAMP',
      neForestTile.row * 10,
      neForestTile.col * 10,
      false,
      true,
    );
    const nwQuarry = placeTestBuilding(
      'STONE_QUARRY',
      nwRockTile.row * 10,
      nwRockTile.col * 10,
      false,
      true,
    );
    const bakeryScaffold = placeTestBuilding('BAKERY', 34, 22, false, false);

    // 1. Inland buildings (both unrotated scaffold & rotated active workshops/farms) get 4 distinct walkable perimeter stations 0.32-0.42u outside
    for (const b of [bakeryScaffold, windmillRot, farmActive]) {
      const fw = buildingFootprintWidth(b);
      const fh = buildingFootprintHeight(b);
      const x0 = b.microCol * CELL_WORLD_SIZE;
      const x1 = (b.microCol + fw) * CELL_WORLD_SIZE;
      const z0 = b.microRow * CELL_WORLD_SIZE;
      const z1 = (b.microRow + fh) * CELL_WORLD_SIZE;
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;

      const perim = getConstructionPerimeterStations(state, b);
      expect(perim).toHaveLength(4);

      for (let i = 0; i < perim.length; i += 1) {
        const st = perim[i]!;
        expect(st.action).toBe('construct');
        const mr = Math.floor(st.z / CELL_WORLD_SIZE);
        const mc = Math.floor(st.x / CELL_WORLD_SIZE);
        expect(isWalkableForVillager(state, mr, mc)).toBe(true);
        expect(isWorldPointInsideBuildingPlot(b, st.x, st.z, 0)).toBe(false);

        const dxOut = Math.max(0, x0 - st.x, st.x - x1);
        const dzOut = Math.max(0, z0 - st.z, st.z - z1);
        const distOutside = Math.hypot(dxOut, dzOut);
        expect(distOutside).toBeGreaterThanOrEqual(0.32 - 1e-6);
        expect(distOutside).toBeLessThanOrEqual(0.42 + 1e-6);

        // Aimed inward at the scaffold timber frame
        expect(isWorldPointInsideBuildingPlot(b, st.lookX, st.lookZ, 0.30)).toBe(true);
        const inwardDot = (st.lookX - st.x) * (cx - st.x) + (st.lookZ - st.z) * (cz - st.z);
        expect(inwardDot).toBeGreaterThan(0);

        for (let j = i + 1; j < perim.length; j += 1) {
          const other = perim[j]!;
          expect(Math.hypot(st.x - other.x, st.z - other.z)).toBeGreaterThanOrEqual(0.80);
        }
      }
    }

    // 2. NE and NW rim extractors also get walkable meadow perimeter stations (and boxed-in buildings still return >= 1 fallback)
    for (const rimB of [neLogging, nwQuarry]) {
      const perim = getConstructionPerimeterStations(state, rimB);
      expect(perim.length).toBeGreaterThanOrEqual(1);
      expect(perim.length).toBeLessThanOrEqual(4);
      for (const st of perim) {
        expect(st.action).toBe('construct');
        const mr = Math.floor(st.z / CELL_WORLD_SIZE);
        const mc = Math.floor(st.x / CELL_WORLD_SIZE);
        expect(isWalkableForVillager(state, mr, mc)).toBe(true);
      }
    }

    // 3. Spectator vantage points across inland & rim buildings: walkable, 1-2 micro-cells outside, clear of doorway pickup & builders, facing target
    for (const b of [bakeryScaffold, windmillRot, farmActive, neLogging, nwQuarry]) {
      const spot = getBuildingSpectatorSpot(state, b);
      expect(spot).not.toBeNull();
      const s = spot!;

      const mr = Math.floor(s.z / CELL_WORLD_SIZE);
      const mc = Math.floor(s.x / CELL_WORLD_SIZE);
      expect(isWalkableForVillager(state, mr, mc)).toBe(true);
      expect(isWorldPointInsideBuildingPlot(b, s.x, s.z, 0)).toBe(false);

      const fw = buildingFootprintWidth(b);
      const fh = buildingFootprintHeight(b);
      const minR = b.microRow;
      const maxR = minR + fh - 1;
      const minC = b.microCol;
      const maxC = minC + fw - 1;
      const outR = mr < minR ? minR - mr : mr > maxR ? mr - maxR : 0;
      const outC = mc < minC ? minC - mc : mc > maxC ? mc - maxC : 0;
      const ringDist = Math.max(outR, outC);
      expect(ringDist).toBeGreaterThanOrEqual(1);
      expect(ringDist).toBeLessThanOrEqual(2);

      // Strictly clear of hauler doorway pickup cell
      const pickup = findBuildingPickupCoord(state, b);
      expect(mr === pickup.row && mc === pickup.col).toBe(false);

      // Non-overlapping with active construction perimeter stations
      for (const pst of getConstructionPerimeterStations(state, b)) {
        expect(Math.hypot(s.x - pst.x, s.z - pst.z)).toBeGreaterThanOrEqual(0.65);
      }

      // Facing inward toward building yard/scaffold
      expect(isWorldPointInsideBuildingPlot(b, s.lookX, s.lookZ, 0.25)).toBe(true);
      const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
      const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
      const inwardDot = (s.lookX - s.x) * (cx - s.x) + (s.lookZ - s.z) * (cz - s.z);
      expect(inwardDot).toBeGreaterThan(0);
    }

    // 3b. Dual-worker buildings (FARM_PLOT, LOGGING_CAMP, STONE_QUARRY) all expose >= 2 well-spaced interior work stations
    for (const dualB of [farmActive, neLogging, nwQuarry]) {
      const yard = getBuildingYardStations(dualB);
      expect(yard.sources.length, `${dualB.type} must have >= 2 work stations`).toBeGreaterThanOrEqual(2);
      const d = Math.hypot(
        yard.sources[0]!.x - yard.sources[1]!.x,
        yard.sources[0]!.z - yard.sources[1]!.z,
      );
      expect(d, `${dualB.type} work stations must be spaced >= 0.5u apart`).toBeGreaterThanOrEqual(0.5);
      for (const st of yard.sources) {
        expect(isWorldPointInsideBuildingPlot(dualB, st.x, st.z, 0.25)).toBe(true);
      }
    }

    // 4. Completely boxed-in building returns >= 1 fallback construction station and null spectator spot
    let boxedState = state;
    const minR = bakeryScaffold.microRow;
    const maxR = minR + buildingFootprintHeight(bakeryScaffold) - 1;
    const minC = bakeryScaffold.microCol;
    const maxC = minC + buildingFootprintWidth(bakeryScaffold) - 1;
    const blockedPaths = { ...boxedState.paths };
    for (let r = minR - 2; r <= maxR + 2; r += 1) {
      for (let c = minC - 2; c <= maxC + 2; c += 1) {
        if (r >= minR && r <= maxR && c >= minC && c <= maxC) continue;
        blockedPaths[`${r}_${c}`] = 'STONE_WALL';
      }
    }
    boxedState = { ...boxedState, paths: blockedPaths };
    const fallbackPerim = getConstructionPerimeterStations(boxedState, bakeryScaffold);
    expect(fallbackPerim.length).toBeGreaterThanOrEqual(1);
    expect(fallbackPerim[0]!.action).toBe('construct');
    expect(getBuildingSpectatorSpot(boxedState, bakeryScaffold)).toBeNull();
  });
});

describe('Phase 4A — Intelligent Villager Routines', () => {
  it('preserves villager (x, z) on live 0 -> 1 assignment, commutes along A* roads with tools hidden, and cleanly unassigns 1 -> 0 without teleporting', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets } = createTestAssetRegistry();
    const v2Kit = new V2InterimVisualKit(uniforms);
    const villagers = new LiveVillagerSystem(assets, uniforms, v2Kit);

    let state = makeRichTestTown(4);
    const wfRes = confirmBuildPlacement(state, 'FARM_PLOT', 52, 20);
    expect(wfRes.ok).toBe(true);
    if (wfRes.ok) {
      const fin = applyDevFinishTimers(wfRes.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }
    for (let col = 20; col <= 48; col += 2) {
      const pr = placeTileItem(state, 50, col, 'COBBLE_PATH');
      if (pr.ok) state = pr.newState;
    }

    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);
    villagers.update(0.016, 0.016, state, false);

    const internal = villagers as unknown as { agents: AgentDebugView[] };
    const idleBefore = internal.agents.filter((a) => a.assignment.kind === 'IDLE_ROAM');
    expect(idleBefore.length).toBeGreaterThanOrEqual(3);

    // Snapshot every idle villager's current position before assigning 0 -> 1
    const prevPositions = new Map(idleBefore.map((a) => [a.id, { x: a.curX, z: a.curZ }]));

    const wfTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const assignRes = assignWorkers(state, wfTile.row, wfTile.col, 1);
    expect(assignRes.ok).toBe(true);
    if (assignRes.ok) state = assignRes.newState;
    const plantRes = plantFarmBed(state, wfTile.row, wfTile.col, 0, 'SEED_WHEAT');
    expect(plantRes.ok).toBe(true);
    if (plantRes.ok) state = plantRes.newState;

    villagers.syncTownState(state, bounds, false);

    const worker = internal.agents.find((a) => a.assignment.kind === 'WORK_BUILDING')!;
    expect(worker).toBeDefined();
    const prevPos = prevPositions.get(worker.id)!;
    expect(prevPos).toBeDefined();

    // Zero teleport on 0 -> 1 assignment: exact (curX, curZ) preserved!
    expect(worker.curX).toBe(prevPos.x);
    expect(worker.curZ).toBe(prevPos.z);
    expect(worker.insidePlotLocked).toBe(false);
    expect(worker.workerSubstate).toBe('COMMUTING_TO_POST');
    expect(worker.roleToolsVisible).toBe(false);
    expect(collectPropVisibility(worker.rig.root)).toEqual([false]);

    // Step frames until commuter arrives inside plot -> tools become visible and work begins
    let prevX = worker.curX;
    let prevZ = worker.curZ;
    let maxFrameStep = 0;
    for (let f = 0; f < 600 && !worker.insidePlotLocked; f += 1) {
      villagers.update(0.05, (f + 2) * 0.05, state, false);
      const d = Math.hypot(worker.curX - prevX, worker.curZ - prevZ);
      if (d > maxFrameStep) maxFrameStep = d;
      prevX = worker.curX;
      prevZ = worker.curZ;
      if (!worker.insidePlotLocked) {
        expect(worker.workerSubstate).toBe('COMMUTING_TO_POST');
        expect(collectPropVisibility(worker.rig.root)).toEqual([false]);
      }
    }
    expect(worker.insidePlotLocked).toBe(true);
    expect(maxFrameStep).toBeLessThan(0.35);
    expect(collectPropVisibility(worker.rig.root)).toEqual([true]);

    // Live 1 -> 0 unassignment keeps current (x, z) and returns cleanly to IDLE_ROAM
    const beforeUnassignX = worker.curX;
    const beforeUnassignZ = worker.curZ;
    const unassignRes = assignWorkers(state, wfTile.row, wfTile.col, -1);
    expect(unassignRes.ok).toBe(true);
    if (unassignRes.ok) state = unassignRes.newState;

    villagers.syncTownState(state, bounds, false);
    expect(worker.assignment.kind).toBe('IDLE_ROAM');
    expect(worker.curX).toBe(beforeUnassignX);
    expect(worker.curZ).toBe(beforeUnassignZ);
    expect(worker.insidePlotLocked).toBe(false);
    expect(collectPropVisibility(worker.rig.root)).toEqual([]);

    villagers.dispose();
    v2Kit.dispose();
  });

  it('transitions paused / buffer-full / empty-queue workers to STANDBY_PORCH with built-in role tools stowed', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets } = createTestAssetRegistry();
    const v2Kit = new V2InterimVisualKit(uniforms);
    const villagers = new LiveVillagerSystem(assets, uniforms, v2Kit);

    let state = makeRichTestTown(3);
    const placeNow = (type: 'BAKERY' | 'FARM_PLOT' | 'WOOD_STORAGE', r: number, c: number) => {
      const res = confirmBuildPlacement(state, type, r, c);
      expect(res.ok).toBe(true);
      if (res.ok) {
        const fin = applyDevFinishTimers(res.newState, 'BUILDS');
        if (fin.ok) state = fin.newState;
      }
    };
    placeNow('BAKERY', 32, 20);
    placeNow('FARM_PLOT', 52, 20);
    placeNow('WOOD_STORAGE', 42, 30);

    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const wfTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const wsTile = state.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')!;
    let res = assignWorkers(state, bakTile.row, bakTile.col, 1);
    if (res.ok) state = res.newState;
    res = assignWorkers(state, wfTile.row, wfTile.col, 1);
    if (res.ok) state = res.newState;
    res = assignWorkers(state, wsTile.row, wsTile.col, 1);
    if (res.ok) state = res.newState;

    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === wfTile.building!.id
          ? { ...t, building: { ...t.building, storedItems: { WHEAT: 99_999 } } }
          : t,
      ),
    };

    const zzzEvents: { x: number; y: number; z: number; beat: number }[] = [];
    villagers.setCallbacks({
      onSleepZzzEmit: (x, y, z, beat) => {
        zzzEvents.push({ x, y, z, beat });
      },
    });

    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);
    for (let f = 0; f < 20; f += 1) {
      villagers.update(0.05, f * 0.05, state, false);
    }

    const internal = villagers as unknown as { agents: AgentDebugView[] };
    const workers = internal.agents.filter((a) => a.assignment.kind === 'WORK_BUILDING');
    const hauler = internal.agents.find((a) => a.assignment.kind === 'HAULER_STORAGE')!;
    expect(workers.length).toBe(2);
    expect(hauler).toBeDefined();

    // During daytime, paused workers & idle hauler stay awake in active STANDBY_PORCH with tools stowed (no daytime narcolepsy)
    for (const w of [...workers, hauler]) {
      expect(w.workerSubstate).toBe('STANDBY_PORCH');
      expect(w.isSleepingSeated).toBe(false);
      expect(w.carryResource).toBeNull();
    }
    for (const w of workers) {
      expect(w.roleToolsVisible).toBe(false);
      expect(collectPropVisibility(w.rig.root)).toEqual([false]);
    }

    // Once dusk/night arrives, paused workers & idle hauler walk to their rest spot, sit down & emit rising zZz
    for (let f = 0; f < 80; f += 1) {
      villagers.update(0.05, 1.0 + f * 0.05, state, true);
    }

    for (const w of [...workers, hauler]) {
      expect(w.workerSubstate).toBe('STANDBY_PORCH');
      expect(w.isSleepingSeated).toBe(true);
      expect(w.carryResource).toBeNull();
      // Seated on the ground with knees propped up and head drooped forward in sleep
      expect(w.poseBlender.current.hipsY).toBeLessThan(-0.35);
      expect(w.poseBlender.current.legLPitch).toBeLessThan(-1.5);
      expect(w.poseBlender.current.shinLPitch).toBeGreaterThan(1.0);
      expect(w.poseBlender.current.headPitch).toBeGreaterThan(0.35);
    }
    for (const w of workers) {
      expect(w.roleToolsVisible).toBe(false);
      expect(collectPropVisibility(w.rig.root)).toEqual([false]);
    }
    // Sleeping assigned workers emit rising zZz events strictly inside their plots
    expect(zzzEvents.length).toBeGreaterThanOrEqual(3);
    expect(isWorldPointInsideBuildingPlot(wfTile.building!, workers.find((w) => w.assignment.buildingId === wfTile.building!.id)!.curX, workers.find((w) => w.assignment.buildingId === wfTile.building!.id)!.curZ, 0.5)).toBe(true);

    // Queueing Bread wakes the Baker up smoothly (exits seated sleep and restores tools)
    const qRes = queueWorkshopRecipe(state, bakTile.row, bakTile.col, 'BAKE_BREAD');
    expect(qRes.ok).toBe(true);
    if (qRes.ok) state = qRes.newState;
    villagers.syncTownState(state, bounds, false);
    for (let f = 0; f < 40; f += 1) {
      villagers.update(0.05, 5.0 + f * 0.05, state, true);
    }
    const baker = workers.find((w) => w.assignment.buildingId === bakTile.building!.id)!;
    expect(baker.isSleepingSeated).toBe(false);
    expect(baker.workerSubstate).not.toBe('STANDBY_PORCH');
    expect(baker.poseBlender.current.hipsY).toBeGreaterThan(-0.2);

    // Also verify direct helper toggles left & right hand props (including Stonemason chisel)
    const masonRig = makeVillagerRigWithBuiltInTool('villager_stonemason');
    expect(collectPropVisibility(masonRig)).toEqual([true, true]);
    setBuiltInRoleToolsVisible(
      {
        root: masonRig,
        hips: null,
        body: null,
        head: null,
        armL: null,
        forearmL: null,
        armR: null,
        forearmR: null,
        legL: null,
        shinL: null,
        legR: null,
        shinR: null,
        toolSocket: null,
        hasFull12NodeRig: true,
      },
      false,
    );
    expect(collectPropVisibility(masonRig)).toEqual([false, false]);

    villagers.dispose();
    v2Kit.dispose();
  });

  it('cycles active Baker through TO_SOURCE -> GATHER_WORK -> PICKUP_CROUCH -> CARRY_TO_PILE (using BREAD carry load) -> STACK_ON_PILE -> INSPECT_WIPE_BROW without throwing', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets, instantiatedIds } = createTestAssetRegistry();
    const v2Kit = new V2InterimVisualKit(uniforms);
    const villagers = new LiveVillagerSystem(assets, uniforms, v2Kit);

    let state = makeRichTestTown(3);
    const bakPlace = confirmBuildPlacement(state, 'BAKERY', 32, 20);
    expect(bakPlace.ok).toBe(true);
    if (bakPlace.ok) {
      const fin = applyDevFinishTimers(bakPlace.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }

    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const assignRes = assignWorkers(state, bakTile.row, bakTile.col, 1);
    expect(assignRes.ok).toBe(true);
    if (assignRes.ok) state = assignRes.newState;

    const queueRes = queueWorkshopRecipe(state, bakTile.row, bakTile.col, 'BAKE_BREAD');
    expect(queueRes.ok).toBe(true);
    if (queueRes.ok) state = queueRes.newState;

    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);

    const internal = villagers as unknown as { agents: AgentDebugView[] };
    const baker = internal.agents.find((a) => a.assignment.kind === 'WORK_BUILDING')!;
    expect(baker).toBeDefined();

    const observedSubstates = new Set<WorkerSubstate>();
    let sawFoodCarryInPileWalk = false;
    let sawToolsHiddenDuringCarry = false;

    // Step ~18 seconds, delivering a freshly baked Bread loaf at f=30 to observe full real-output 6-beat cycle
    for (let f = 0; f < 360; f += 1) {
      if (f === 30) {
        state = {
          ...state,
          tiles: state.tiles.map((t) =>
            t.building?.id === bakTile.building!.id
              ? { ...t, building: { ...t.building, storedItems: { BREAD: 1 } } }
              : t,
          ),
        };
        villagers.syncTownState(state, bounds, false);
      }
      villagers.update(0.05, f * 0.05, state, false);
      observedSubstates.add(baker.workerSubstate);
      if (baker.workerSubstate === 'CARRY_TO_PILE') {
        expect(baker.carryResource).toBe('BREAD');
        expect(baker.carryMesh).not.toBeNull();
        expect(collectPropVisibility(baker.rig.root)).toEqual([false]);
        sawFoodCarryInPileWalk = true;
        sawToolsHiddenDuringCarry = true;
      }
    }

    expect(observedSubstates.has('GATHER_WORK')).toBe(true);
    expect(observedSubstates.has('PICKUP_CROUCH')).toBe(true);
    expect(observedSubstates.has('CARRY_TO_PILE')).toBe(true);
    expect(observedSubstates.has('STACK_ON_PILE')).toBe(true);
    expect(observedSubstates.has('INSPECT_WIPE_BROW')).toBe(true);
    expect(observedSubstates.has('TO_SOURCE')).toBe(true);
    expect(sawFoodCarryInPileWalk).toBe(true);
    expect(sawToolsHiddenDuringCarry).toBe(true);
    expect(instantiatedIds.some((id) => id === 'carry_food' || id === 'carry_bread')).toBe(true);

    villagers.dispose();
    v2Kit.dispose();
  });

  it('triggers passing villager micro-greetings (WAVE/NOD) within ~1.4u facing toward each other with ~18s cooldown and zero blocking', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets } = createTestAssetRegistry();
    const villagers = new LiveVillagerSystem(assets, uniforms, null);

    const state = makeRichTestTown(3);
    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);

    const internal = villagers as unknown as { agents: AgentDebugView[] };
    const idle = internal.agents.filter((a) => a.assignment.kind === 'IDLE_ROAM');
    expect(idle.length).toBeGreaterThanOrEqual(2);

    const a = idle[0]!;
    const aHome = (a as unknown as { identity?: { homeBuildingId: string } }).identity
      ?.homeBuildingId;
    const b =
      idle.find(
        (x) =>
          x.id !== a.id &&
          (x as unknown as { identity?: { homeBuildingId: string } }).identity?.homeBuildingId !==
            aHome,
      ) ?? idle[1]!;
    // Prevent chat pairing so we specifically test walking micro-greeting overlay
    (a as unknown as { chatCooldown: number }).chatCooldown = 30;
    (b as unknown as { chatCooldown: number }).chatCooldown = 30;

    // Position two walking villagers 1.1u apart facing toward each other along X
    a.curX = 12.0;
    a.curZ = 15.0;
    a.facingY = Math.PI * 0.5;
    a.curSpeed = 1.5;
    a.greetingCooldown = 0;
    a.greetingTimer = 0;

    b.curX = 13.1;
    b.curZ = 15.0;
    b.facingY = -Math.PI * 0.5;
    b.curSpeed = 1.5;
    b.greetingCooldown = 0;
    b.greetingTimer = 0;

    villagers.update(0.05, 1.0, state, false);

    expect(['WAVE', 'NOD']).toContain(a.greetingKind);
    expect(['WAVE', 'NOD']).toContain(b.greetingKind);
    expect(a.greetingTimer).toBeGreaterThan(0);
    expect(a.greetingCooldown).toBeGreaterThan(15);
    expect(b.greetingCooldown).toBeGreaterThan(15);

    villagers.dispose();
  });

  it('approaches construction/upgrade sites and wild trees from whichever reachable side is closest (N/S/E/W) and routes smartly around obstacles', () => {
    let state = makeRichTestTown(4);
    state = { ...state, wildTrees: [], groundObstacles: [], ponds: [] };

    // Place a Cottage under construction in the open meadow at micro (44, 44) -> cells 44..49 x 44..49 (world 22.0..25.0)
    const buildRes = confirmBuildPlacement(state, 'COTTAGE', 44, 44, false);
    expect(buildRes.ok).toBe(true);
    if (!buildRes.ok) return;
    state = buildRes.newState;
    const cot = state.tiles.find(
      (t) => t.building?.microRow === 44 && t.building?.microCol === 44,
    )!.building!;

    const x0 = 44 * CELL_WORLD_SIZE;
    const x1 = 50 * CELL_WORLD_SIZE;
    const z0 = 44 * CELL_WORLD_SIZE;
    const z1 = 50 * CELL_WORLD_SIZE;

    // Approaching from North, South, East, and West should pick that exact facing edge!
    const fromNorth = findNearestConstructionApproachStation(state, cot, 23.5, z0 - 2.5);
    expect(fromNorth.z).toBeLessThan(z0);
    expect(fromNorth.lookZ).toBeGreaterThan(fromNorth.z);

    const fromSouth = findNearestConstructionApproachStation(state, cot, 23.5, z1 + 2.5);
    expect(fromSouth.z).toBeGreaterThan(z1);
    expect(fromSouth.lookZ).toBeLessThan(fromSouth.z);

    const fromWest = findNearestConstructionApproachStation(state, cot, x0 - 2.5, 23.5);
    expect(fromWest.x).toBeLessThan(x0);
    expect(fromWest.lookX).toBeGreaterThan(fromWest.x);

    const fromEast = findNearestConstructionApproachStation(state, cot, x1 + 2.5, 23.5);
    expect(fromEast.x).toBeGreaterThan(x1);
    expect(fromEast.lookX).toBeLessThan(fromEast.x);

    // Block the North edge completely with a wooden fence -> builder approaching from North-East picks East edge (not far South!)
    const fencedPaths = { ...state.paths };
    for (let c = 43; c <= 50; c += 1) {
      fencedPaths[`43_${c}`] = 'WOOD_FENCE';
    }
    const fencedState: TownState = { ...state, paths: fencedPaths };
    const fromNorthEastBlocked = findNearestConstructionApproachStation(
      fencedState,
      cot,
      x1 + 1.0,
      z0 - 1.5,
    );
    expect(fromNorthEastBlocked.x).toBeGreaterThan(x1);

    // Tree chopping: Town Hall is at (30..39, 30..39); place a 2x2 tree at (52, 52) and approach from SE (far side from Town Hall!)
    const tree: WildTree = {
      id: 'tree_far_side',
      species: 'OAK',
      stage: 'MATURE',
      microRow: 52,
      microCol: 52,
      stageAgeSeconds: 0,
      variantSeed: 42,
      clearingJob: null,
    };
    const treeState: TownState = { ...state, wildTrees: [tree] };
    const standFromSE = findAdjacentWalkableCellForTree(treeState, tree, { row: 56, col: 55 });
    expect(standFromSE).not.toBeNull();
    // Must stay on the South or East face (row >= 53 or col >= 53), NOT loop around to North-West (row 51, col 51)!
    expect(standFromSE!.row >= 53 || standFromSE!.col >= 53).toBe(true);

    // Verify LiveVillagerSystem dispatches the villager to their own nearest side and preserves it across subsequent 1 Hz syncs
    const uniforms = createQuackSharedUniforms();
    const { assets } = createTestAssetRegistry();
    const villagers = new LiveVillagerSystem(assets, uniforms, null);
    const bounds = computeMapMicroBounds(treeState);
    villagers.syncTownState(treeState, bounds, false);

    // Place all idle villagers on the South-East side of the tree (far from Town Hall at 30..39!)
    const internal = villagers as unknown as {
      agents: Array<{
        curX: number;
        curZ: number;
        assignment: { kind: string; targetCoord: { row: number; col: number } | null };
      }>;
    };
    for (const ag of internal.agents) {
      if (ag.assignment.kind === 'IDLE_ROAM') {
        ag.curX = 56.5 * CELL_WORLD_SIZE;
        ag.curZ = 56.5 * CELL_WORLD_SIZE;
      }
    }

    const chopRes = startTreeChop(treeState, tree.id);
    expect(chopRes.ok).toBe(true);
    if (!chopRes.ok) return;
    villagers.syncTownState(chopRes.newState, bounds, false);

    const chopper = internal.agents.find((a) => a.assignment.kind === 'CHOP_TREE')!;
    expect(chopper).toBeDefined();
    expect(chopper.assignment.targetCoord).not.toBeNull();
    const firstTarget = chopper.assignment.targetCoord!;
    expect(firstTarget.row >= 53 || firstTarget.col >= 53).toBe(true);

    // A subsequent 1 Hz sync must preserve the chosen approach side instead of overwriting it back to Town Hall's side
    villagers.syncTownState(chopRes.newState, bounds, false);
    expect(chopper.assignment.targetCoord).toEqual(firstTarget);

    villagers.dispose();
  });
});
