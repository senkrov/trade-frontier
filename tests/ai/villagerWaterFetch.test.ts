import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyDevFinishTimers,
  applyElapsedTrueTime,
  assignWorkers,
  computeMapMicroBounds,
  confirmBuildPlacement,
  farmMaxWaterForLevel,
  findTownWell,
  generateInitialTownState,
  moveBuilding,
  plantFarmBed,
  upgradeBuilding,
  type PlacedBuilding,
  type TownState,
} from '../../src/core';
import { isWorldPointInsideBuildingPlot } from '../../src/ai/buildingStations';
import {
  LiveVillagerSystem,
  type VillagerWorkVfxKind,
  type WorkerSubstate,
} from '../../src/ai/villagerSystem';
import type { PoseChannels } from '../../src/ai/poseBlender';
import type { AssetRegistry } from '../../src/render/assetRegistry';
import { createQuackSharedUniforms } from '../../src/render/quackShader';

function makeVillagerRigWithBucketSupport(modelId: string): THREE.Group {
  const root = new THREE.Group();
  root.name = `Rig_${modelId}`;

  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.set(0, 0.56, 0);
  root.add(hips);

  const body = new THREE.Group();
  body.name = 'Body';
  hips.add(body);

  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 0.47, 0);
  body.add(head);

  const carrySocket = new THREE.Group();
  carrySocket.name = 'Carry_Socket';
  carrySocket.position.set(0, 0.22, 0.24);
  body.add(carrySocket);

  const armL = new THREE.Group();
  armL.name = 'Arm_L';
  armL.position.set(0.215, 0.4, 0);
  body.add(armL);

  const forearmL = new THREE.Group();
  forearmL.name = 'Forearm_L';
  forearmL.position.set(0, -0.18, 0);
  armL.add(forearmL);

  const armR = new THREE.Group();
  armR.name = 'Arm_R';
  armR.position.set(-0.215, 0.4, 0);
  body.add(armR);

  const forearmR = new THREE.Group();
  forearmR.name = 'Forearm_R';
  forearmR.position.set(0, -0.18, 0);
  armR.add(forearmR);

  const toolSocket = new THREE.Group();
  toolSocket.name = 'Tool_Socket';
  toolSocket.position.set(0, -0.175, 0.02);
  forearmR.add(toolSocket);

  if (modelId.includes('farmer')) {
    const pitchfork = new THREE.Group();
    pitchfork.name = 'Prop_Pitchfork';
    toolSocket.add(pitchfork);
  }

  const legL = new THREE.Group();
  legL.name = 'Leg_L';
  legL.position.set(0.095, 0, 0);
  hips.add(legL);

  const shinL = new THREE.Group();
  shinL.name = 'Shin_L';
  shinL.position.set(0, -0.28, 0);
  legL.add(shinL);

  const legR = new THREE.Group();
  legR.name = 'Leg_R';
  legR.position.set(-0.095, 0, 0);
  hips.add(legR);

  const shinR = new THREE.Group();
  shinR.name = 'Shin_R';
  shinR.position.set(0, -0.28, 0);
  legR.add(shinR);

  root.updateMatrixWorld(true);
  return root;
}

function createWaterFetchTestAssets(): AssetRegistry {
  return {
    hasTemplate: () => true,
    hasRealTemplate: () => true,
    instantiate: (id: string) => {
      if (id.startsWith('villager_')) {
        return makeVillagerRigWithBucketSupport(id);
      }
      if (id === 'tool_water_bucket') {
        const g = new THREE.Group();
        g.name = 'tool_water_bucket';
        const body = new THREE.Group();
        body.name = 'Tool_WaterBucket';
        const fill = new THREE.Group();
        fill.name = 'Bucket_WaterFill';
        g.add(body, fill);
        return g;
      }
      const g = new THREE.Group();
      g.name = id;
      return g;
    },
  } as unknown as AssetRegistry;
}

function makeTestTown(thLevel = 1): TownState {
  let state = generateInitialTownState({
    populateWilderness: false,
    initialTrueTimestampMillis: 1_000_000,
  });
  state = {
    ...state,
    mayorLevel: 50,
    pantryRations: 2_500,
    inventory: {
      WOOD: 250_000,
      STONE: 250_000,
      WHEAT: 250_000,
      FLOUR: 120_000,
      ANIMAL_FEED: 120_000,
      WOOL: 120_000,
      MILK: 100_000,
      FISH: 100_000,
      MILLED_LUMBER: 120_000,
      CUT_STONE: 120_000,
      WOVEN_CLOTH: 100_000,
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
    seedPouch: {
      SEED_WHEAT: 80,
      SEED_CARROT: 80,
    },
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

function findBuildingInState(state: TownState, id: string): PlacedBuilding {
  for (const t of state.tiles) {
    if (t.building?.id === id) return t.building;
  }
  throw new Error(`Building ${id} not found`);
}

interface WaterDebugAgent {
  id: string;
  role: string;
  curX: number;
  curZ: number;
  arrivedAtJob: boolean;
  insidePlotLocked: boolean;
  workerSubstate: WorkerSubstate;
  equippedToolId: string | null;
  equippedToolMesh: THREE.Group | null;
  waterBucketFilled: boolean;
  poseBlender: { current: PoseChannels; target: PoseChannels };
  rig: { root: THREE.Group };
  assignment: {
    kind: string;
    buildingId: string | null;
    workerSlotIndex?: number;
  };
}

function getPropVisibility(root: THREE.Object3D): boolean[] {
  const out: boolean[] = [];
  root.traverse((obj) => {
    if (obj.name.startsWith('Prop_')) {
      out.push(obj.visible);
    }
  });
  return out;
}

describe('Farmer Town Well Water-Bucket Fetching AI (1-Worker & 2-Worker Farm Plots)', () => {
  it('1-worker Farmer equips tool_water_bucket, toggles Bucket_WaterFill, handles mid-trip Town Well move, and returns to crop tending with velocity strictly < 4.0 u/s', () => {
    const uniforms = createQuackSharedUniforms();
    const assets = createWaterFetchTestAssets();
    const impacts: { kind: VillagerWorkVfxKind; x: number; y: number; z: number }[] = [];
    const foleys: { kind: VillagerWorkVfxKind; x: number; z: number }[] = [];
    const villagers = new LiveVillagerSystem(assets, uniforms, null);
    villagers.setCallbacks({
      onWorkImpact: (kind, x, y, z) => {
        impacts.push({ kind, x, y, z });
      },
      onWorkFoley: (kind, x, z) => {
        foleys.push({ kind, x, z });
      },
    });

    let state = makeTestTown(1);
    const finishBuilds = (st: TownState): TownState => {
      const fin = applyDevFinishTimers(st, 'BUILDS');
      return fin.ok ? fin.newState : st;
    };

    // Place Farm Plot on open playable TH1 grass & resolve built-in starter Town Well
    const pFarm = confirmBuildPlacement(state, 'FARM_PLOT', 42, 20);
    expect(pFarm.ok).toBe(true);
    state = finishBuilds(pFarm.newState);
    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const farmId = farmTile.building!.id;

    const existingWell = findTownWell(state);
    expect(existingWell).toBeTruthy();
    const wellId = existingWell!.id;
    const movedStartWell = moveBuilding(state, wellId, 42, 34, false);
    if (movedStartWell.ok) {
      state = movedStartWell.newState;
    }

    // Assign 1 Farmer & plant Bed 0, then mark workerArrived: true
    const stAssigned = assignWorkers(state, farmTile.row, farmTile.col, 1);
    expect(stAssigned.ok).toBe(true);
    state = stAssigned.newState;
    const planted = plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT');
    expect(planted.ok).toBe(true);
    state = {
      ...planted.newState,
      tiles: planted.newState.tiles.map((t) =>
        t.building?.id === farmId
          ? { ...t, building: { ...t.building, workerArrived: true } }
          : t,
      ),
    };

    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);

    const internal = villagers as unknown as { agents: WaterDebugAgent[] };
    const getFarmer = (): WaterDebugAgent => {
      const f = internal.agents.find(
        (a) => a.assignment.kind === 'WORK_BUILDING' && a.assignment.buildingId === farmId,
      );
      expect(f).toBeTruthy();
      return f!;
    };

    let elapsed = 0;
    const dt = 0.05;
    let prevX = getFarmer().curX;
    let prevZ = getFarmer().curZ;

    // Settle inside plot tending crops first
    for (let s = 0; s < 10; s += 1) {
      elapsed += dt;
      villagers.update(dt, elapsed, state, false);
      const f = getFarmer();
      const speed = Math.hypot(f.curX - prevX, f.curZ - prevZ) / dt;
      expect(speed).toBeLessThan(4.0);
      prevX = f.curX;
      prevZ = f.curZ;
    }
    expect(getFarmer().insidePlotLocked).toBe(true);

    // Clear beds & deplete waterCurrent -> 0 so authoritative simulation triggers waterTrip!
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === farmId
          ? {
              ...t,
              building: {
                ...t.building,
                waterCurrent: 0,
                cropBeds: t.building.cropBeds?.map((bed) => ({
                  ...bed,
                  seedId: null,
                  elapsedSeconds: 0,
                  totalSeconds: 0,
                })),
              },
            }
          : t,
      ),
    };

    let sawEmptyBucketWalk = false;
    let sawFilledAtWell = false;
    let sawLadenReturnWalk = false;
    let sawFetchIntent = false;
    let sawCarryIntent = false;
    let movedWellMidTrip = false;
    let maxObservedSpeed = 0;
    let maxLadenBodyRoll = 0;

    // Step simulation & visual villagers in 50ms lockstep until waterTrip completes
    for (let step = 0; step < 600; step += 1) {
      const nextTs = state.lastTrueTimestampMillis + Math.round(dt * 1000);
      const tickRes = applyElapsedTrueTime(state, nextTs);
      expect(tickRes.ok).toBe(true);
      if (tickRes.ok) state = tickRes.newState;
      villagers.syncTownState(state, bounds, false);
      elapsed += dt;
      villagers.update(dt, elapsed, state, false);

      const f = getFarmer();
      const stepSpeed = Math.hypot(f.curX - prevX, f.curZ - prevZ) / dt;
      if (stepSpeed > maxObservedSpeed) maxObservedSpeed = stepSpeed;
      expect(stepSpeed).toBeLessThan(4.0);
      prevX = f.curX;
      prevZ = f.curZ;

      const curFarm = findBuildingInState(state, farmId);
      const trip = curFarm.waterTrip;
      if (trip) {
        expect(f.equippedToolId).toBe('tool_water_bucket');
        expect(f.equippedToolMesh).toBeTruthy();
        for (const vis of getPropVisibility(f.rig.root)) {
          expect(vis).toBe(false);
        }
        const fillNode = f.equippedToolMesh!.getObjectByName('Bucket_WaterFill')!;
        expect(fillNode).toBeTruthy();

        const summary = villagers.getVillagerLiveSummary(f.id);
        if (trip.phase === 'TO_WELL') {
          if (summary?.intentLabel === 'Fetching water from Town Well') {
            sawFetchIntent = true;
          }
          const rem = trip.legTotalSeconds - trip.legElapsedSeconds;
          if (rem > 1.8) {
            expect(fillNode.visible).toBe(false);
            sawEmptyBucketWalk = true;
          }
          if (!movedWellMidTrip && trip.legElapsedSeconds >= 0.9 && rem > 2.0) {
            const moved = moveBuilding(state, wellId, 44, 42, false);
            expect(moved.ok, moved.ok ? '' : moved.message).toBe(true);
            if (moved.ok) state = moved.newState;
            movedWellMidTrip = true;
          }
          if (fillNode.visible) {
            sawFilledAtWell = true;
          }
        } else if (trip.phase === 'TO_FARM') {
          if (summary?.intentLabel === 'Carrying water back to Farm Plot') {
            sawCarryIntent = true;
          }
          expect(fillNode.visible).toBe(true);
          if (trip.legTotalSeconds - trip.legElapsedSeconds > 1.2) {
            sawLadenReturnWalk = true;
            if (f.poseBlender.target.bodyRoll > maxLadenBodyRoll) {
              maxLadenBodyRoll = f.poseBlender.target.bodyRoll;
            }
            expect(f.poseBlender.target.bodyRoll).toBeGreaterThan(0.02);
          }
        }
      } else if (sawLadenReturnWalk && (curFarm.waterCurrent ?? 0) > 0) {
        // Trip finished! Plant wheat & set mid-growth so farmer transitions back to active pitchfork tending
        const replanted = plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT');
        expect(replanted.ok).toBe(true);
        state = {
          ...replanted.newState,
          tiles: replanted.newState.tiles.map((t) =>
            t.building?.id === farmId && t.building.cropBeds
              ? {
                  ...t,
                  building: {
                    ...t.building,
                    cropBeds: t.building.cropBeds.map((bed) =>
                      bed.bedIndex === 0
                        ? { ...bed, elapsedSeconds: bed.totalSeconds * 0.55 }
                        : bed,
                    ),
                  },
                }
              : t,
          ),
        };
        break;
      }
    }

    expect(sawEmptyBucketWalk).toBe(true);
    expect(movedWellMidTrip).toBe(true);
    expect(sawFilledAtWell).toBe(true);
    expect(sawLadenReturnWalk).toBe(true);
    expect(maxLadenBodyRoll).toBeGreaterThan(0.05);
    expect(sawFetchIntent).toBe(true);
    expect(sawCarryIntent).toBe(true);
    expect(impacts.filter((e) => e.kind === 'water_splash').length).toBeGreaterThanOrEqual(2);
    expect(foleys.filter((e) => e.kind === 'water_splash').length).toBeGreaterThanOrEqual(2);

    // Step 30 more frames as farmer resumes plot-locked crop tending — zero teleports & bucket unequipped!
    villagers.syncTownState(state, bounds, false);
    for (let s = 0; s < 30; s += 1) {
      elapsed += dt;
      villagers.update(dt, elapsed, state, false);
      const f = getFarmer();
      const stepSpeed = Math.hypot(f.curX - prevX, f.curZ - prevZ) / dt;
      expect(stepSpeed).toBeLessThan(4.0);
      prevX = f.curX;
      prevZ = f.curZ;
    }

    const finalFarmer = getFarmer();
    expect(finalFarmer.equippedToolId).not.toBe('tool_water_bucket');
    expect(finalFarmer.insidePlotLocked).toBe(true);
    expect(
      isWorldPointInsideBuildingPlot(
        findBuildingInState(state, farmId),
        finalFarmer.curX,
        finalFarmer.curZ,
        0.18,
      ),
    ).toBe(true);
    expect(getPropVisibility(finalFarmer.rig.root).some((v) => v)).toBe(true);
    expect(maxObservedSpeed).toBeLessThan(4.0);
    villagers.dispose();
  });

  it('2-worker Lv.5 Farm keeps Worker #0 inside plot tending crops (or standing by when empty) while Worker #1 fetches water & supports cursor-hover pause lockstep', () => {
    const uniforms = createQuackSharedUniforms();
    const assets = createWaterFetchTestAssets();
    const villagers = new LiveVillagerSystem(assets, uniforms, null);

    let state = makeTestTown(5);
    const finishBuilds = (st: TownState): TownState => {
      const fin = applyDevFinishTimers(st, 'BUILDS');
      return fin.ok ? fin.newState : st;
    };

    const pFarm = confirmBuildPlacement(state, 'FARM_PLOT', 52, 20);
    expect(pFarm.ok).toBe(true);
    state = finishBuilds(pFarm.newState);
    let farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const farmId = farmTile.building!.id;

    // Upgrade Farm Plot to Lv.5 (2 worker slots)
    for (let lv = 1; lv < 5; lv += 1) {
      farmTile = state.tiles.find((t) => t.building?.id === farmId)!;
      const up = upgradeBuilding(state, farmTile.row, farmTile.col);
      expect(up.ok).toBe(true);
      state = finishBuilds(up.newState);
    }

    const existingWell = findTownWell(state);
    expect(existingWell).toBeTruthy();
    const movedWell = moveBuilding(state, existingWell!.id, 52, 36, false);
    if (movedWell.ok) {
      state = movedWell.newState;
    }

    farmTile = state.tiles.find((t) => t.building?.id === farmId)!;
    const staffed1 = assignWorkers(state, farmTile.row, farmTile.col, 1);
    expect(staffed1.ok).toBe(true);
    const staffed2 = assignWorkers(staffed1.newState, farmTile.row, farmTile.col, 1);
    expect(staffed2.ok).toBe(true);
    state = staffed2.newState;

    const planted = plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_CARROT');
    expect(planted.ok).toBe(true);
    state = {
      ...planted.newState,
      tiles: planted.newState.tiles.map((t) =>
        t.building?.id === farmId
          ? {
              ...t,
              building: {
                ...t.building,
                workerArrived: true,
                waterCurrent: 10, // <= Lv.5 refill threshold (40) -> Worker #1 immediately starts waterTrip!
              },
            }
          : t,
      ),
    };

    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);

    const internal = villagers as unknown as { agents: WaterDebugAgent[] };
    const getWorker = (slot: number): WaterDebugAgent => {
      const w = internal.agents.find(
        (a) =>
          a.assignment.kind === 'WORK_BUILDING' &&
          a.assignment.buildingId === farmId &&
          (a.assignment.workerSlotIndex ?? 0) === slot,
      );
      expect(w).toBeTruthy();
      return w!;
    };

    const dt = 0.05;
    let elapsed = 0;
    let prevW0 = { x: getWorker(0).curX, z: getWorker(0).curZ };
    let prevW1 = { x: getWorker(1).curX, z: getWorker(1).curZ };

    for (let step = 0; step < 35; step += 1) {
      const nextTs = state.lastTrueTimestampMillis + Math.round(dt * 1000);
      const tickRes = applyElapsedTrueTime(state, nextTs);
      expect(tickRes.ok).toBe(true);
      if (tickRes.ok) state = tickRes.newState;
      villagers.syncTownState(state, bounds, false);
      elapsed += dt;
      villagers.update(dt, elapsed, state, false);

      const w0 = getWorker(0);
      const w1 = getWorker(1);
      expect(Math.hypot(w0.curX - prevW0.x, w0.curZ - prevW0.z) / dt).toBeLessThan(4.0);
      expect(Math.hypot(w1.curX - prevW1.x, w1.curZ - prevW1.z) / dt).toBeLessThan(4.0);
      prevW0 = { x: w0.curX, z: w0.curZ };
      prevW1 = { x: w1.curX, z: w1.curZ };
    }

    const curFarm = findBuildingInState(state, farmId);
    expect(curFarm.waterTrip).toBeTruthy();
    expect(curFarm.waterTrip?.workerSlotIndex).toBe(1);

    const w0Active = getWorker(0);
    const w1Active = getWorker(1);
    expect(w0Active.insidePlotLocked).toBe(true);
    expect(w0Active.equippedToolId).not.toBe('tool_water_bucket');
    expect(isWorldPointInsideBuildingPlot(curFarm, w0Active.curX, w0Active.curZ, 0.18)).toBe(
      true,
    );

    expect(w1Active.insidePlotLocked).toBe(false);
    expect(w1Active.equippedToolId).toBe('tool_water_bucket');

    // Cursor hover pause lockstep on Worker #1: reports distracted farm ID & keeps bucket equipped
    villagers.setCursorHover(w1Active.id, new THREE.Vector3(25, 22, 25), true);
    for (let h = 0; h < 8; h += 1) {
      elapsed += dt;
      villagers.update(dt, elapsed, state, false);
    }
    expect(villagers.getDistractedWaterFarmIds().has(farmId)).toBe(true);
    expect(w1Active.equippedToolId).toBe('tool_water_bucket');
    villagers.setCursorHover(null);
    elapsed += 0.5;
    villagers.update(0.5, elapsed, state, false);
    expect(villagers.getDistractedWaterFarmIds().has(farmId)).toBe(false);

    // Clear all planted beds while Worker #1 is still fetching water (and set pantryRations = 0):
    // Worker #1 keeps fetching water uninterrupted while Worker #0 enters peaceful STANDBY_PORCH!
    state = {
      ...state,
      pantryRations: 0,
      tiles: state.tiles.map((t) =>
        t.building?.id === farmId
          ? {
              ...t,
              building: {
                ...t.building,
                waterCurrent: Math.min(10, farmMaxWaterForLevel(5)),
                cropBeds: t.building.cropBeds?.map((bed) => ({
                  ...bed,
                  seedId: null,
                  elapsedSeconds: 0,
                  totalSeconds: 0,
                })),
              },
            }
          : t,
      ),
    };
    villagers.syncTownState(state, bounds, false);
    elapsed += dt;
    villagers.update(dt, elapsed, state, false);

    expect(getWorker(0).workerSubstate).toBe('STANDBY_PORCH');
    expect(getWorker(1).equippedToolId).toBe('tool_water_bucket');
    expect(villagers.getVillagerLiveSummary(getWorker(1).id)?.statusKind).toBe('WORKING');
    villagers.dispose();
  });
});
