import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyDevFinishTimers,
  assignWorkers,
  buyLivestockAnimal,
  computeMapMicroBounds,
  confirmBuildPlacement,
  demolishBuilding,
  generateInitialTownState,
  moveBuilding,
  placeTileItem,
  upgradeBuilding,
  type PlacedBuilding,
  type TownState,
} from '../../src/core';
import { LiveVillagerSystem } from '../../src/ai/villagerSystem';
import type { AssetRegistry } from '../../src/render/assetRegistry';
import { PondWaterSystem } from '../../src/render/pondWater';
import { createQuackSharedUniforms } from '../../src/render/quackShader';
import {
  SheepFlockController,
  V2InterimVisualKit,
} from '../../src/render/v2InterimKit';
import { WildlifeAndVillagersSystem } from '../../src/render/wildlifeAndVillagers';

function makeArticulatedGroup(partNames: readonly string[]): THREE.Group {
  const root = new THREE.Group();
  for (const name of partNames) {
    const g = new THREE.Group();
    g.name = name;
    root.add(g);
  }
  return root;
}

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
      if (id.startsWith('wildlife_duck_')) {
        return makeArticulatedGroup(['Body', 'Head', 'Wing_L', 'Wing_R']);
      }
      if (id === 'wildlife_deer') {
        return makeArticulatedGroup(['Body', 'HeadNeck', 'Leg_FL', 'Leg_FR', 'Leg_BL', 'Leg_BR']);
      }
      if (id === 'wildlife_rabbit') {
        return makeArticulatedGroup(['Body', 'Head', 'Ear_L', 'Ear_R']);
      }
      if (id === 'wildlife_bird') {
        return makeArticulatedGroup([
          'Head',
          'Tail',
          'Wing_L',
          'WingTip_L',
          'Wing_R',
          'WingTip_R',
        ]);
      }
      if (id.startsWith('villager_')) {
        return makeVillagerRig12();
      }
      return new THREE.Group();
    },
  } as unknown as AssetRegistry;
}

function makeRichTown(thLevel = 3): TownState {
  let state = generateInitialTownState({
    populateWilderness: false,
    initialTrueTimestampMillis: 1_000_000,
  });
  state = {
    ...state,
    pantryRations: 5_000,
    inventory: {
      WOOD: 200_000,
      STONE: 200_000,
      WHEAT: 200_000,
      ANIMAL_FEED: 500,
      WOOL: 100_000,
      MILLED_LUMBER: 100_000,
      CUT_STONE: 100_000,
      WOVEN_CLOTH: 50_000,
      MILLSTONE: 5_000,
      TIMBER_CHAIR: 5_000,
      WAGON_WHEEL: 5_000,
      GARDEN_STATUE: 5_000,
      WOOD_CRATE: 5_000,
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
  };

  const finish = (st: TownState): TownState => {
    const fin = applyDevFinishTimers(st, 'BUILDS');
    return fin.ok ? fin.newState : st;
  };
  const placeCot = (): boolean => {
    for (let r = 20; r <= 90; r += 8) {
      for (let c = 20; c <= 90; c += 8) {
        const res = confirmBuildPlacement(state, 'COTTAGE', r, c);
        if (res.ok) {
          state = finish(res.newState);
          return true;
        }
      }
    }
    return false;
  };
  for (let i = 0; i < 3; i += 1) placeCot();

  for (let lv = 1; lv < thLevel; lv += 1) {
    while (placeCot()) {
      // fill cottages up to cap
    }
    for (const tile of state.tiles) {
      if (tile.building?.type === 'COTTAGE' && tile.building.level < lv) {
        let curLv = tile.building.level;
        while (curLv < lv) {
          const u = upgradeBuilding(state, tile.row, tile.col);
          if (!u.ok) break;
          state = finish(u.newState);
          curLv += 1;
        }
      }
    }
    const up = upgradeBuilding(state, 3, 3);
    if (!up.ok) throw new Error(`Failed TH upgrade to ${lv + 1}: ${up.message}`);
    state = { ...finish(up.newState), wildTrees: [], groundObstacles: [], ponds: [] };
  }
  return state;
}

describe('Agent 1B — Anti-Teleport Sync for Sheep, Wildlife & Villagers', () => {
  it('SheepFlockController.syncTownState preserves sheep identities, localX/Z, and mode across paths, moves, upgrades, and only removes on demolish', () => {
    const uniforms = createQuackSharedUniforms();
    const kit = new V2InterimVisualKit(uniforms);
    const flocks = new SheepFlockController(kit);

    let state = makeRichTown(4);
    const pRes = confirmBuildPlacement(state, 'SHEEP_PASTURE', 52, 20);
    expect(pRes.ok).toBe(true);
    if (!pRes.ok) return;
    const pFin = applyDevFinishTimers(pRes.newState, 'BUILDS');
    if (pFin.ok) state = pFin.newState;

    const pastureTile0 = state.tiles.find((t) => t.building?.type === 'SHEEP_PASTURE')!;
    const pastureId = pastureTile0.building!.id;

    // Lv.1 Sheep Pasture starts with 2 starter adults (cap 3); acquire 1 more to fill all 3 slots
    const existingCount = pastureTile0.building!.livestock?.animals.length ?? 0;
    for (let i = existingCount; i < 3; i += 1) {
      const bought = buyLivestockAnimal(state, pastureTile0.row, pastureTile0.col);
      expect(bought.ok).toBe(true);
      if (bought.ok) state = bought.newState;
    }

    flocks.syncTownState(state, computeMapMicroBounds(state), false);
    flocks.update(0.05, 0.05, state);

    const internal = flocks as unknown as {
      sheep: {
        pastureBuildingId: string;
        slotIndex: number;
        localX: number;
        localZ: number;
        mode: string;
        rig: { root: THREE.Group };
      }[];
    };

    expect(internal.sheep.length).toBe(3);
    const initialRefs = [...internal.sheep];
    const initialSnapshot = initialRefs.map((s) => ({
      localX: s.localX,
      localZ: s.localZ,
      mode: s.mode,
      root: s.rig.root,
    }));

    // 1. Path addition + unrelated building move -> zero reset
    const roadRes = placeTileItem(state, 50, 20, 'DIRT_PATH');
    expect(roadRes.ok).toBe(true);
    if (roadRes.ok) state = roadRes.newState;
    const cotTile = state.tiles.find((t) => t.building?.type === 'COTTAGE')!;
    const moveRes = moveBuilding(state, cotTile.building!.id, 42, 42);
    expect(moveRes.ok).toBe(true);
    if (moveRes.ok) state = moveRes.newState;

    flocks.syncTownState(state, computeMapMicroBounds(state), false);
    expect(internal.sheep.length).toBe(3);
    for (let i = 0; i < 3; i += 1) {
      expect(internal.sheep[i]).toBe(initialRefs[i]);
      expect(internal.sheep[i]!.rig.root).toBe(initialSnapshot[i]!.root);
      expect(internal.sheep[i]!.localX).toBe(initialSnapshot[i]!.localX);
      expect(internal.sheep[i]!.localZ).toBe(initialSnapshot[i]!.localZ);
      expect(internal.sheep[i]!.mode).toBe(initialSnapshot[i]!.mode);
    }

    // 2. Direct tier promotion Lv.1 -> Lv.2 + buying 4th sheep -> preserves first 3 sheep in-place and appends only 4th
    const pastureTile = state.tiles.find((t) => t.building?.id === pastureId)!;
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === pastureId
          ? {
              ...t,
              building: {
                ...t.building,
                level: 2,
              },
            }
          : t,
      ),
    };
    const buy4 = buyLivestockAnimal(state, pastureTile.row, pastureTile.col);
    expect(buy4.ok).toBe(true);
    if (buy4.ok) state = buy4.newState;

    flocks.syncTownState(state, computeMapMicroBounds(state), false);
    expect(internal.sheep.length).toBe(4);
    for (let i = 0; i < 3; i += 1) {
      expect(internal.sheep[i]).toBe(initialRefs[i]);
      expect(internal.sheep[i]!.localX).toBe(initialSnapshot[i]!.localX);
      expect(internal.sheep[i]!.localZ).toBe(initialSnapshot[i]!.localZ);
      expect(internal.sheep[i]!.mode).toBe(initialSnapshot[i]!.mode);
    }
    expect(internal.sheep[3]!.slotIndex).toBe(3);

    // 3. Non-instant upgrade in progress (scaffolded under construction) -> hides sheep cleanly, then restores on completion
    const upStart = upgradeBuilding(state, pastureTile.row, pastureTile.col);
    expect(upStart.ok).toBe(true);
    if (upStart.ok) state = upStart.newState;
    flocks.syncTownState(state, computeMapMicroBounds(state), false);
    expect(internal.sheep.length).toBe(0);

    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === pastureId
          ? {
              ...t,
              building: {
                ...t.building,
                level: 3,
                isUnderConstruction: false,
                isUpgrading: false,
                constructionSecondsRemaining: 0,
              },
            }
          : t,
      ),
    };
    flocks.syncTownState(state, computeMapMicroBounds(state), false);
    expect(internal.sheep.length).toBe(4);

    // 4. Demolish pasture -> removes its sheep cleanly
    const demRes = demolishBuilding(state, pastureTile.row, pastureTile.col);
    expect(demRes.ok).toBe(true);
    if (demRes.ok) state = demRes.newState;
    flocks.syncTownState(state, computeMapMicroBounds(state), false);
    expect(internal.sheep.length).toBe(0);
    expect(flocks.group.children.length).toBe(0);

    flocks.dispose();
    kit.dispose();
  });

  it('WildlifeAndVillagersSystem.syncTownState preserves Duck/Deer/Rabbit/Bird identities and positions, updates Duck.pond in-place, and escapes built-over cells', () => {
    const uniforms = createQuackSharedUniforms();
    const assets = createMockAssetRegistry();
    const pondWater = new PondWaterSystem(uniforms);
    const wildlife = new WildlifeAndVillagersSystem(assets, pondWater, uniforms);

    let state = generateInitialTownState({
      populateWilderness: true,
      initialTrueTimestampMillis: 1_000_000,
    });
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
      },
      ponds: [
        ...(state.ponds.length > 0
          ? state.ponds
          : [
              {
                id: 'pond_primary_test',
                name: 'Meadow Pond',
                size: 'MEDIUM' as const,
                cells: [
                  { row: 22, col: 42 },
                  { row: 22, col: 43 },
                  { row: 23, col: 42 },
                  { row: 23, col: 43 },
                ],
                fillDurationSeconds: 22,
                clearingJob: null,
              },
            ]),
        {
          id: 'pond_extra_test',
          name: 'Silver Pond',
          size: 'MEDIUM' as const,
          cells: [
            { row: 42, col: 22 },
            { row: 42, col: 23 },
            { row: 43, col: 22 },
            { row: 43, col: 23 },
          ],
          fillDurationSeconds: 22,
          clearingJob: null,
        },
      ],
    };

    wildlife.syncTownState(state, false);
    wildlife.update(0.05, 0.05);

    const internal = wildlife as unknown as {
      ducks: { key: string; pond: TownState['ponds'][number]; x: number; z: number }[];
      deer: { x: number; z: number; homeX: number; homeZ: number; state: string }[];
      rabbits: { x: number; z: number; homeX: number; homeZ: number; state: string }[];
      birds: { pos: THREE.Vector3; state: string; landingCellKey: string; perched: boolean }[];
      leafMesh: THREE.InstancedMesh | null;
      leaves: { x: number; y: number; z: number; phase: number }[];
    };

    expect(internal.ducks.length).toBeGreaterThanOrEqual(3);
    expect(internal.deer.length).toBeGreaterThanOrEqual(2);
    expect(internal.rabbits.length).toBeGreaterThanOrEqual(3);
    expect(internal.birds.length).toBe(8);

    const prevDucks = [...internal.ducks];
    const prevDuckPos = prevDucks.map((d) => ({ x: d.x, z: d.z }));
    const prevDeer = [...internal.deer];
    const prevDeerPos = prevDeer.map((d) => ({ x: d.x, z: d.z }));
    const prevRabbits = [...internal.rabbits];
    const prevRabbitPos = prevRabbits.map((r) => ({ x: r.x, z: r.z }));
    const prevBirds = [...internal.birds];
    const prevBirdPos = prevBirds.map((b) => b.pos.clone());
    const prevLeafMesh = internal.leafMesh;
    const prevLeavesPos = internal.leaves.map((l) => ({ x: l.x, y: l.y, z: l.z, phase: l.phase }));

    // Layout edits: add road + start pond clearingJob on first pond
    const firstPondId = state.ponds[0]!.id;
    const roadRes = placeTileItem(state, 40, 34, 'DIRT_PATH');
    if (roadRes.ok) state = roadRes.newState;
    state = {
      ...state,
      ponds: state.ponds.map((p) =>
        p.id === firstPondId
          ? {
              ...p,
              clearingJob: {
                kind: 'FILL_POND',
                targetId: p.id,
                totalSeconds: 20,
                remainingSeconds: 18,
                workerArrived: true,
              },
            }
          : p,
      ),
    };

    wildlife.syncTownState(state, false);

    // Ducks, deer, rabbits, birds, leaves keep exact identities and positions
    expect(internal.ducks.length).toBe(prevDucks.length);
    for (let i = 0; i < prevDucks.length; i += 1) {
      expect(internal.ducks[i]).toBe(prevDucks[i]);
      expect(internal.ducks[i]!.x).toBe(prevDuckPos[i]!.x);
      expect(internal.ducks[i]!.z).toBe(prevDuckPos[i]!.z);
      if (internal.ducks[i]!.pond.id === firstPondId) {
        expect(internal.ducks[i]!.pond).toBe(state.ponds[0]);
        expect(internal.ducks[i]!.pond.clearingJob).not.toBeNull();
      }
    }

    for (let i = 0; i < prevDeer.length; i += 1) {
      expect(internal.deer[i]).toBe(prevDeer[i]);
      expect(internal.deer[i]!.x).toBe(prevDeerPos[i]!.x);
      expect(internal.deer[i]!.z).toBe(prevDeerPos[i]!.z);
    }
    for (let i = 0; i < prevRabbits.length; i += 1) {
      expect(internal.rabbits[i]).toBe(prevRabbits[i]);
      expect(internal.rabbits[i]!.x).toBe(prevRabbitPos[i]!.x);
      expect(internal.rabbits[i]!.z).toBe(prevRabbitPos[i]!.z);
    }
    for (let i = 0; i < prevBirds.length; i += 1) {
      expect(internal.birds[i]).toBe(prevBirds[i]);
      expect(internal.birds[i]!.pos.distanceTo(prevBirdPos[i]!)).toBe(0);
    }
    expect(internal.leafMesh).toBe(prevLeafMesh);
    expect(internal.leaves[0]!.x).toBe(prevLeavesPos[0]!.x);
    expect(internal.leaves[0]!.y).toBe(prevLeavesPos[0]!.y);
    expect(internal.leaves[0]!.phase).toBe(prevLeavesPos[0]!.phase);

    // Fill (remove) pond_extra_test -> removes ONLY its ducks, keeps pond 0 ducks intact
    const statePondRemoved: TownState = {
      ...state,
      ponds: state.ponds.filter((p) => p.id !== 'pond_extra_test'),
    };
    wildlife.syncTownState(statePondRemoved, false);
    expect(internal.ducks.every((d) => d.pond.id !== 'pond_extra_test')).toBe(true);
    expect(internal.ducks.length).toBe(
      prevDucks.filter((d) => d.pond.id !== 'pond_extra_test').length,
    );

    // Build a path/obstacle directly over deer[0] and rabbit[0] cells -> triggers startle/bolt & steps outward
    const d0 = internal.deer[0]!;
    const r0 = internal.rabbits[0]!;
    const dKey = `${Math.floor(d0.z / 0.5)}_${Math.floor(d0.x / 0.5)}`;
    const rKey = `${Math.floor(r0.z / 0.5)}_${Math.floor(r0.x / 0.5)}`;
    const dStartX = d0.x;
    const dStartZ = d0.z;
    const rStartX = r0.x;
    const rStartZ = r0.z;

    const stateBuiltOver: TownState = {
      ...statePondRemoved,
      paths: {
        ...statePondRemoved.paths,
        [dKey]: 'WOOD_FENCE',
        [rKey]: 'WOOD_FENCE',
      },
    };
    wildlife.syncTownState(stateBuiltOver, false);
    expect(d0.state).toBe('STARTLE_TROT');
    expect(r0.state).toBe('BUSH_BOLT');

    // Step simulation -> deer and rabbit actively move outward off the 0.5u unsafe cell
    for (let f = 0; f < 40; f += 1) {
      wildlife.update(0.05, 0.1 + f * 0.05);
    }
    expect(Math.hypot(d0.x - dStartX, d0.z - dStartZ)).toBeGreaterThan(0.3);
    expect(`${Math.floor(d0.z / 0.5)}_${Math.floor(d0.x / 0.5)}`).not.toBe(dKey);
    expect(Math.hypot(r0.x - rStartX, r0.z - rStartZ)).toBeGreaterThan(0.3);
    expect(`${Math.floor(r0.z / 0.5)}_${Math.floor(r0.x / 0.5)}`).not.toBe(rKey);

    // Songbird losing perch or ground cell smoothly takes off / soars from exact current pos
    wildlife.setPerchPoints([{ x: 12.5, y: 3.0, z: 12.5 }]);
    const bForage = internal.birds.find((b) => b.state === 'GROUND_FORAGE') ?? internal.birds[0]!;
    bForage.state = 'GROUND_FORAGE';
    bForage.perched = true;
    bForage.landingCellKey = 'perch_12.5_12.5';
    bForage.pos.set(12.5, 3.0, 12.5);
    const bBeforePos = bForage.pos.clone();
    wildlife.setPerchPoints([]);
    wildlife.syncTownState(stateBuiltOver, false);
    expect(bForage.state).toBe('TAKEOFF_CLIMB');
    expect(bForage.pos.distanceTo(bBeforePos)).toBe(0);

    wildlife.dispose();
    pondWater.dispose();
  });

  it('LiveVillagerSystem preserves IDLE_ROAM identities and prevents Hauler teleports across assignment, path upgrades, and timestamp bumps', () => {
    const uniforms = createQuackSharedUniforms();
    const assets = createMockAssetRegistry();
    const villagers = new LiveVillagerSystem(assets, uniforms, null);

    let state = makeRichTown(6);
    // Add Farm Plot, Granary & Barn, Bakery, and connecting road (Cottages already built in makeRichTown)
    for (const [type, r, c] of [
      ['FARM_PLOT', 56, 20],
      ['GRANARY_BARN', 56, 48],
      ['BAKERY', 44, 48],
    ] as const) {
      const res = confirmBuildPlacement(state, type, r, c);
      expect(res.ok).toBe(true);
      if (res.ok) {
        const fin = applyDevFinishTimers(res.newState, 'BUILDS');
        if (fin.ok) state = fin.newState;
      }
    }

    for (let col = 20; col <= 52; col += 2) {
      const pr = placeTileItem(state, 54, col, 'DIRT_PATH');
      if (pr.ok) state = pr.newState;
    }

    villagers.syncTownState(state);
    villagers.update(0.016, 0.016, state, false);

    type AgentView = {
      id: string;
      modelId: string;
      curX: number;
      curZ: number;
      arrivedAtJob: boolean;
      insidePlotLocked: boolean;
      movingToStation: boolean;
      haulerDistAlong: number;
      idleBehavior: string;
      assignment: { kind: string; buildingId: string | null };
    };
    const internal = villagers as unknown as {
      agents: AgentView[];
      lastPathLayoutHash: string;
    };

    const idleBefore = internal.agents.filter((a) => a.assignment.kind === 'IDLE_ROAM');
    expect(idleBefore.length).toBeGreaterThanOrEqual(4);
    const stableIdleIds = idleBefore.slice(0, 2).map((a) => ({
      ref: a,
      id: a.id,
      x: a.curX,
      z: a.curZ,
    }));

    // 1. Assign 1 Bakery worker -> remaining IDLE_ROAM villagers keep exact identities & positions
    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const assignBak = assignWorkers(state, bakTile.row, bakTile.col, 1);
    expect(assignBak.ok).toBe(true);
    if (assignBak.ok) state = assignBak.newState;

    villagers.syncTownState(state);
    for (const kept of stableIdleIds) {
      const match = internal.agents.find((a) => a.id === kept.id);
      expect(match).toBe(kept.ref);
      expect(match!.assignment.kind).toBe('IDLE_ROAM');
      expect(match!.curX).toBe(kept.x);
      expect(match!.curZ).toBe(kept.z);
    }

    // 2. Newly assigned Hauler (when storage already has mid-trip haulerTrip!) must walk to storage, NOT teleport
    const wsTile = state.tiles.find((t) => t.building?.type === 'GRANARY_BARN')!;
    const wfTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const assignWs = assignWorkers(state, wsTile.row, wsTile.col, 1);
    expect(assignWs.ok).toBe(true);
    if (assignWs.ok) state = assignWs.newState;

    const activeTripState: TownState = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === wsTile.building!.id
          ? {
              ...t,
              building: {
                ...t.building,
                haulerTrip: {
                  phase: 'TO_PRODUCER',
                  targetBuildingId: wfTile.building!.id,
                  cargo: {},
                  carryWeight: 0,
                  legElapsedSeconds: 4.0,
                  legTotalSeconds: 8.5,
                } satisfies NonNullable<PlacedBuilding['haulerTrip']>,
              },
            }
          : t,
      ),
    };

    villagers.syncTownState(activeTripState);
    const hauler = internal.agents.find((a) => a.assignment.kind === 'HAULER_STORAGE')!;
    expect(hauler).toBeDefined();
    expect(hauler.arrivedAtJob).toBe(false);

    // Step frames until Hauler arrives at storage & walks along trip -> NEVER single-frame teleport!
    let prevX = hauler.curX;
    let prevZ = hauler.curZ;
    let maxStepDist = 0;
    let sawArrived = false;
    for (let f = 0; f < 300; f += 1) {
      villagers.update(0.05, (f + 2) * 0.05, activeTripState, false);
      const stepDist = Math.hypot(hauler.curX - prevX, hauler.curZ - prevZ);
      if (stepDist > maxStepDist) maxStepDist = stepDist;
      prevX = hauler.curX;
      prevZ = hauler.curZ;
      if (hauler.arrivedAtJob) {
        sawArrived = true;
      }
    }
    expect(sawArrived).toBe(true);
    // Max speed <= ~5 u/s * 0.05s = 0.25u/frame; allow generous 0.45u ceiling (far below any teleport!)
    expect(maxStepDist).toBeLessThan(0.45);

    // 3. Path upgrade (DIRT_PATH -> COBBLE_PATH) + server timestamp bump mid-trip -> NO teleport!
    const prevHash = internal.lastPathLayoutHash;
    let bumpedState = activeTripState;
    const upgradePathRes = placeTileItem(bumpedState, 54, 36, 'COBBLE_PATH');
    expect(upgradePathRes.ok).toBe(true);
    if (upgradePathRes.ok) bumpedState = upgradePathRes.newState;
    bumpedState = {
      ...bumpedState,
      lastTrueTimestampMillis: bumpedState.lastTrueTimestampMillis + 2500,
      tiles: bumpedState.tiles.map((t) =>
        t.building?.id === wsTile.building!.id && t.building.haulerTrip
          ? {
              ...t,
              building: {
                ...t.building,
                haulerTrip: {
                  ...t.building.haulerTrip,
                  legElapsedSeconds: 6.5,
                },
              },
            }
          : t,
      ),
    };

    const beforeBumpX = hauler.curX;
    const beforeBumpZ = hauler.curZ;
    villagers.syncTownState(bumpedState);
    expect(internal.lastPathLayoutHash).not.toBe(prevHash);

    villagers.update(0.016, 20.0, bumpedState, false);
    const bumpStep = Math.hypot(hauler.curX - beforeBumpX, hauler.curZ - beforeBumpZ);
    expect(bumpStep).toBeLessThan(0.15);

    // 4. Bakery upgrade while worker is inside plot -> movingToStation = true, no snap
    const baker = internal.agents.find((a) => a.assignment.kind === 'WORK_BUILDING')!;
    // Advance until baker arrives inside plot
    for (let f = 0; f < 250 && !baker.insidePlotLocked; f += 1) {
      villagers.update(0.05, 25 + f * 0.05, bumpedState, false);
    }
    expect(baker.insidePlotLocked).toBe(true);
    const bakerBeforeUpX = baker.curX;
    const bakerBeforeUpZ = baker.curZ;

    const upBak = upgradeBuilding(bumpedState, bakTile.row, bakTile.col);
    expect(upBak.ok).toBe(true);
    if (upBak.ok) {
      const fin = applyDevFinishTimers(upBak.newState, 'BUILDS');
      if (fin.ok) bumpedState = fin.newState;
    }

    // Upgrade bumped Bakery to Lv.4 (next model tier -> changes plotPoseKey)
    bumpedState = {
      ...bumpedState,
      tiles: bumpedState.tiles.map((t) =>
        t.building?.id === bakTile.building!.id ? { ...t, building: { ...t.building, level: 4 } } : t,
      ),
    };
    villagers.syncTownState(bumpedState);
    expect(baker.curX).toBe(bakerBeforeUpX);
    expect(baker.curZ).toBe(bakerBeforeUpZ);
    expect(baker.movingToStation).toBe(true);

    // 5. Removing a WOOD_BENCH under a seated idle villager transitions smoothly to STROLL without snapping
    const benchPlace = placeTileItem(bumpedState, 52, 40, 'WOOD_BENCH');
    expect(benchPlace.ok).toBe(true);
    if (benchPlace.ok) bumpedState = benchPlace.newState;
    const idleSeated = internal.agents.find((a) => a.assignment.kind === 'IDLE_ROAM')!;
    const idleAny = idleSeated as unknown as {
      reservedBenchKey: string | null;
      idleBehavior: string;
      benchSubPhase: string;
      yieldTimer: number;
      yieldLookAgentId: string | null;
      pendingIdleGoal: {
        kind: string;
        benchKey: string;
        seatX: number;
        seatZ: number;
        seatFacingY: number;
        approachCoord: { row: number; col: number };
      } | null;
    };
    idleAny.reservedBenchKey = '52_40';
    idleAny.idleBehavior = 'SIT_BENCH';
    idleAny.benchSubPhase = 'SEATED';
    idleAny.yieldTimer = 0;
    idleAny.yieldLookAgentId = null;
    idleAny.pendingIdleGoal = {
      kind: 'BENCH',
      benchKey: '52_40',
      seatX: 20.5,
      seatZ: 26.25,
      seatFacingY: 0,
      approachCoord: { row: 53, col: 40 },
    };
    idleSeated.curX = 20.5;
    idleSeated.curZ = 26.25;

    // Demolish the bench
    const { ['52_40']: _removedBench, ...remainingPaths } = bumpedState.paths;
    const noBenchState: TownState = {
      ...bumpedState,
      paths: remainingPaths,
    };
    villagers.syncTownState(noBenchState);
    villagers.update(0.016, 40.0, noBenchState, false);
    expect(idleSeated.idleBehavior).toBe('STROLL');
    // Must not snap to approachCoord; single frame step is tiny
    expect(Math.hypot(idleSeated.curX - 20.5, idleSeated.curZ - 26.25)).toBeLessThan(0.1);

    villagers.dispose();
  });

  it('keeps Hauler and idle villager walk speeds smooth without stalls or waypoint spikes across 1Hz syncs and road transitions', () => {
    const t0 = 9_000_000;
    let state = makeRichTown(3);
    state = { ...state, lastTrueTimestampMillis: t0 };

    // Place a Logging Camp + Wood Storage connected by partial Dirt/Cobble roads
    const forestPlot = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
    const campRes = confirmBuildPlacement(
      state,
      'LOGGING_CAMP',
      forestPlot.row * 10,
      forestPlot.col * 10,
    );
    expect(campRes.ok).toBe(true);
    if (campRes.ok) {
      const fin = applyDevFinishTimers(campRes.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }
    const wsRes = confirmBuildPlacement(state, 'WOOD_STORAGE', 50, 34);
    expect(wsRes.ok).toBe(true);
    if (wsRes.ok) {
      const fin = applyDevFinishTimers(wsRes.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }

    const wsTile = state.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')!;
    const campTile = state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!;
    const aw = assignWorkers(state, wsTile.row, wsTile.col, 1);
    expect(aw.ok).toBe(true);
    if (aw.ok) state = aw.newState;

    // Place mixed dirt & cobble path cells along the way
    for (let r = 24; r <= 44; r += 2) {
      const pType = r < 34 ? 'DIRT_PATH' : 'COBBLE_PATH';
      const pr = placeTileItem(state, r, 34, pType);
      if (pr.ok) state = pr.newState;
    }

    // Start an authoritative Hauler trip (t=0 of 12s leg)
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === wsTile.building!.id
          ? {
              ...t,
              building: {
                ...t.building,
                haulerTrip: {
                  phase: 'TO_PRODUCER',
                  targetBuildingId: campTile.building!.id,
                  cargo: {},
                  carryWeight: 0,
                  legElapsedSeconds: 0.5,
                  legTotalSeconds: 12.0,
                },
              },
            }
          : t,
      ),
    };

    const villagers = new LiveVillagerSystem(
      createMockAssetRegistry(),
      createQuackSharedUniforms(),
    );
    villagers.syncTownState(state);

    const internal = villagers as unknown as {
      agents: Array<{
        assignment: { kind: string };
        curX: number;
        curZ: number;
        arrivedAtJob: boolean;
      }>;
    };
    const hauler = internal.agents.find((a) => a.assignment.kind === 'HAULER_STORAGE')!;
    expect(hauler).toBeDefined();

    // Prime initial frame (initial snap happens cleanly on frame 0)
    villagers.update(0.05, 0.05, state, false);

    let prevX = hauler.curX;
    let prevZ = hauler.curZ;
    let maxFrameSpeed = 0;
    let zeroSpeedStallsMidLeg = 0;

    // Simulate 160 frames (8s at 20fps) with 1Hz syncTownState timestamp bumps
    for (let f = 1; f <= 160; f += 1) {
      const dt = 0.05;
      if (f % 20 === 0) {
        const elapsedSim = 0.5 + f * dt;
        state = {
          ...state,
          lastTrueTimestampMillis: t0 + f * 50,
          tiles: state.tiles.map((t) =>
            t.building?.id === wsTile.building!.id && t.building.haulerTrip
              ? {
                  ...t,
                  building: {
                    ...t.building,
                    haulerTrip: {
                      ...t.building.haulerTrip,
                      legElapsedSeconds: elapsedSim,
                    },
                  },
                }
              : t,
          ),
        };
        villagers.syncTownState(state);
      }

      villagers.update(dt, (f + 1) * dt, state, false);
      const stepDist = Math.hypot(hauler.curX - prevX, hauler.curZ - prevZ);
      const instSpeed = stepDist / dt;
      if (instSpeed > maxFrameSpeed) maxFrameSpeed = instSpeed;
      // Mid-leg (0.5s .. 8.5s of 12s leg) Hauler should never freeze to 0 speed on 1Hz sub-tick resets!
      if (f >= 10 && f <= 140 && instSpeed < 0.05) {
        zeroSpeedStallsMidLeg += 1;
      }
      prevX = hauler.curX;
      prevZ = hauler.curZ;
    }

    // Smooth bounded walk speed: never spikes above 4.0 u/s and never stalls mid-leg on 1Hz syncs!
    expect(maxFrameSpeed).toBeLessThan(4.0);
    expect(zeroSpeedStallsMidLeg).toBe(0);

    villagers.dispose();
  });

  it('LiveVillagerSystem smoothly transitions a staffed worker into BUILD_CONSTRUCTION during upgrade and back to WORK_BUILDING on completion without swapping or teleporting', () => {
    const assets = createMockAssetRegistry();
    const villagers = new LiveVillagerSystem(assets, createQuackSharedUniforms());
    let state = makeRichTown(2);
    const forestPlot = state.tiles.find((t) => t.terrain === 'FOREST' && !t.building)!;
    const placeRes = confirmBuildPlacement(
      state,
      'LOGGING_CAMP',
      forestPlot.row * 10,
      forestPlot.col * 10,
    );
    expect(placeRes.ok).toBe(true);
    if (!placeRes.ok) return;
    const finC = applyDevFinishTimers(placeRes.newState, 'BUILDS');
    if (finC.ok) state = finC.newState;
    const staffRes = assignWorkers(state, forestPlot.row, forestPlot.col, 1);
    expect(staffRes.ok).toBe(true);
    if (!staffRes.ok) return;
    state = staffRes.newState;
    const campId = state.tiles.find((t) => t.row === forestPlot.row && t.col === forestPlot.col)!.building!.id;

    villagers.syncTownState(state);
    villagers.update(0.05, 0.05, state, false);

    const internal = villagers as unknown as {
      agents: Array<{
        id: string;
        role: string;
        assignment: { kind: string; buildingId?: string };
        curX: number;
        curZ: number;
      }>;
    };

    const workerBefore = internal.agents.find(
      (a) => a.assignment.kind === 'WORK_BUILDING' && a.assignment.buildingId === campId,
    )!;
    expect(workerBefore).toBeDefined();
    expect(workerBefore.role).toBe('LUMBERJACK');
    const beforeX = workerBefore.curX;
    const beforeZ = workerBefore.curZ;

    // Start upgrade -> same exact agent transitions in-place to BUILD_CONSTRUCTION (zero swap/teleport!)
    const upRes = upgradeBuilding(state, forestPlot.row, forestPlot.col);
    expect(upRes.ok).toBe(true);
    if (!upRes.ok) return;
    state = upRes.newState;
    villagers.syncTownState(state);

    const builderDuring = internal.agents.find(
      (a) => a.assignment.kind === 'BUILD_CONSTRUCTION' && a.assignment.buildingId === campId,
    )!;
    expect(builderDuring).toBe(workerBefore);
    expect(builderDuring.role).toBe('LUMBERJACK');
    expect(Math.hypot(builderDuring.curX - beforeX, builderDuring.curZ - beforeZ)).toBeLessThan(0.05);

    // Finish upgrade -> same exact agent transitions right back to WORK_BUILDING!
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === campId
          ? {
              ...t,
              building: {
                ...t.building,
                level: 2,
                isUnderConstruction: false,
                isUpgrading: false,
                constructionSecondsRemaining: 0,
              },
            }
          : t,
      ),
    };
    villagers.syncTownState(state);

    const workerAfter = internal.agents.find(
      (a) => a.assignment.kind === 'WORK_BUILDING' && a.assignment.buildingId === campId,
    )!;
    expect(workerAfter).toBe(workerBefore);
    expect(workerAfter.role).toBe('LUMBERJACK');

    villagers.dispose();
  });
});
