import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  DAY_DURATION_SECONDS,
  applyDevFinishTimers,
  assignWorkers,
  CELL_WORLD_SIZE,
  computeMapMicroBounds,
  confirmBuildPlacement,
  generateInitialTownState,
  placeTileItem,
  plantFarmBed,
  upgradeBuilding,
  type PlacedBuilding,
  type TownState,
  type TravelingMerchantState,
} from '../../src/core';
import {
  ALL_VILLAGER_MODEL_IDS,
  BOOT_ESSENTIAL_MODEL_IDS,
  HERO_SLICE_MODEL_IDS,
  VILLAGER_MODEL_IDS,
  VILLAGER_VARIANT_MODEL_IDS,
  resolveFallbackModelId,
  type AssetRegistry,
} from '../../src/render/assetRegistry';
import { createQuackSharedUniforms } from '../../src/render/quackShader';
import {
  LiveVillagerSystem,
  buildDeterministicResidentRoster,
} from '../../src/ai/villagerSystem';
import {
  computeSharedBenchSeatGeometry,
  createVillagerMemory,
  getMemoryNoveltyMultiplier,
  pickUtilityIdleGoal,
  recordVillagerMemory,
} from '../../src/ai/villagerBrain';
import {
  computeEquilateralCircleSpots,
  findSeatedBenchmate,
  resolveActiveCircleSpeakerId,
  resolveBenchChatCue,
  tryJoinExistingChatCircle,
  tryPairWalkAndTalkCompanions,
  type SocialAgentView,
} from '../../src/ai/villagerSocial';
import { VillagerSpatialGrid } from '../../src/ai/villagerSpatialGrid';

interface GlbJsonDocument {
  readonly scene?: number;
  readonly scenes?: readonly { readonly nodes?: readonly number[] }[];
  readonly nodes?: readonly {
    readonly name?: string;
    readonly children?: readonly number[];
    readonly rotation?: readonly [number, number, number, number];
  }[];
}

interface AssetManifestDocument {
  readonly list: readonly string[];
  readonly assets?: Readonly<Record<string, unknown>>;
}

const MODELS_DIR = resolve(process.cwd(), 'public/assets/models');

function readGlbJson(stem: string): GlbJsonDocument {
  const buf = readFileSync(resolve(MODELS_DIR, `${stem}.glb`));
  expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
  expect(buf.readUInt32LE(4)).toBe(2);
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as GlbJsonDocument;
}

function makeRigMesh(modelId: string): THREE.Group {
  const root = new THREE.Group();
  root.name = `Rig_${modelId}`;
  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.set(0, 0.52, 0);
  root.add(hips);
  const body = new THREE.Group();
  body.name = 'Body';
  body.position.set(0, 0.04, 0);
  hips.add(body);
  const carrySocket = new THREE.Group();
  carrySocket.name = 'Carry_Socket';
  body.add(carrySocket);
  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 0.45, 0);
  body.add(head);
  const armL = new THREE.Group();
  armL.name = 'Arm_L';
  body.add(armL);
  const forearmL = new THREE.Group();
  forearmL.name = 'Forearm_L';
  armL.add(forearmL);
  const armR = new THREE.Group();
  armR.name = 'Arm_R';
  body.add(armR);
  const forearmR = new THREE.Group();
  forearmR.name = 'Forearm_R';
  armR.add(forearmR);
  const toolSocket = new THREE.Group();
  toolSocket.name = 'Tool_Socket';
  forearmR.add(toolSocket);
  const legL = new THREE.Group();
  legL.name = 'Leg_L';
  hips.add(legL);
  const shinL = new THREE.Group();
  shinL.name = 'Shin_L';
  legL.add(shinL);
  const legR = new THREE.Group();
  legR.name = 'Leg_R';
  hips.add(legR);
  const shinR = new THREE.Group();
  shinR.name = 'Shin_R';
  legR.add(shinR);
  root.updateMatrixWorld(true);
  return root;
}

function createStreamingVariantAssets(loadedSet: Set<string>): AssetRegistry {
  return {
    hasTemplate: () => true,
    hasRealTemplate: (id: string) => loadedSet.has(id),
    instantiate: (id: string) => {
      if (id.startsWith('villager_')) return makeRigMesh(id);
      const g = new THREE.Group();
      g.name = id;
      return g;
    },
  } as unknown as AssetRegistry;
}

function placeBuildingAnywhere(state: TownState, type: 'FARM_PLOT'): TownState {
  const b = computeMapMicroBounds(state);
  for (let r = b.grassMinMicroRow; r <= b.grassMaxMicroRow - 8; r += 2) {
    for (let c = b.grassMinMicroCol; c <= b.grassMaxMicroCol - 8; c += 2) {
      const res = confirmBuildPlacement(state, type, r, c);
      if (res.ok) {
        const fin = applyDevFinishTimers(res.newState, 'BUILDS');
        return fin.ok ? fin.newState : res.newState;
      }
    }
  }
  throw new Error(`Could not find valid spot for ${type}`);
}

function makeRichV2Town(seed = 4242): TownState {
  let state = generateInitialTownState({
    worldSeed: seed,
    populateWilderness: false,
    initialTrueTimestampMillis: 1_000_000,
  });
  state = {
    ...state,
    mayorLevel: 50,
    pantryRations: 2500,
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
      WOVEN_CLOTH: 80_000,
      WOOD_CRATE: 10_000,
      WOOL_SWEATER: 10_000,
      FRONTIER_CLOAK: 10_000,
      MILLSTONE: 10_000,
      TIMBER_CHAIR: 10_000,
      WAGON_WHEEL: 10_000,
      GARDEN_STATUE: 10_000,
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
      SEED_WHEAT: 60,
      SEED_CARROT: 60,
      SEED_CORN: 60,
    },
  };
  const finishBuilds = (st: TownState): TownState => {
    const fin = applyDevFinishTimers(st, 'BUILDS');
    return fin.ok ? fin.newState : st;
  };
  for (let i = 0; i < 3; i += 1) {
    const res = confirmBuildPlacement(state, 'COTTAGE', 20, 20 + i * 10);
    if (res.ok) state = finishBuilds(res.newState);
  }
  for (let lv = 1; lv < 5; lv += 1) {
    for (const tile of state.tiles) {
      if (tile.building?.type === 'COTTAGE' && tile.building.level < lv) {
        const upC = upgradeBuilding(state, tile.row, tile.col);
        if (upC.ok) state = finishBuilds(upC.newState);
      }
    }
    const thTile = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!;
    const up = upgradeBuilding(state, thTile.row, thTile.col);
    if (up.ok) state = finishBuilds(up.newState);
  }
  return state;
}

interface InternalAgentView {
  id: string;
  isMayor: boolean;
  identity: {
    givenName: string;
    slotKey: string;
    homeBuildingId: string | null;
    temperament: string;
    traitDisplayLabel: string;
    greetPitchSemitones: number;
  };
  modelId: string;
  preferredModelId: string;
  curX: number;
  curZ: number;
  facingY: number;
  curSpeed: number;
  wanderSeed: number;
  idleBehavior: string;
  fidgetKind: string;
  behaviorTimer: number;
  behaviorDuration: number;
  benchSubPhase: string;
  reservedBenchKey: string | null;
  reservedBenchSlotKey: string | null;
  chatPartnerId: string | null;
  chatThirdPartnerId: string | null;
  chatGroupIndex: 0 | 1 | 2;
  chatLead: boolean;
  chatStyle: string;
  chatEncounterId: number;
  chatSpotX: number;
  chatSpotZ: number;
  chatTurnDuration: number;
  chatCooldown: number;
  walkCompanionId: string | null;
  walkCompanionTimer: number;
  walkCompanionLaneSign: 1 | -1;
  greetingKind: string;
  greetingTimer: number;
  greetingCooldown: number;
  yieldTimer: number;
  yieldCooldown: number;
  hasAttentionTarget: boolean;
  wildlifeAdmireCooldown: number;
  wildlifeAdmireKind: string | null;
  activeEventKind: string | null;
  lastReactedEventId: number;
  workerSubstate: string;
  isSleepingSeated: boolean;
  activeStandbyRemainingSec: number;
  hadActiveWorkSinceSpawn: boolean;
  insidePlotLocked: boolean;
  assignment: {
    kind: string;
    buildingId: string | null;
    workerSlotIndex?: number;
  };
  pendingIdleGoal: {
    kind: string;
    natureFindId?: string;
    benchKey?: string;
    benchSlotKey?: string;
  } | null;
  rig: { root: THREE.Group };
}

function getAgents(sys: LiveVillagerSystem): InternalAgentView[] {
  return (sys as unknown as { agents: InternalAgentView[] }).agents;
}

describe('Villager AI & 3D Cast Overhaul (v2)', () => {
  it('audits all 22 new handcrafted variant GLBs on disk, manifest parity, zero cold-boot bloat, and seamless refreshFallbackModels promotion', () => {
    expect(VILLAGER_MODEL_IDS).toHaveLength(19);
    expect(VILLAGER_VARIANT_MODEL_IDS).toHaveLength(22);
    expect(ALL_VILLAGER_MODEL_IDS).toHaveLength(41);

    const manifest = JSON.parse(
      readFileSync(resolve(MODELS_DIR, 'manifest.json'), 'utf8'),
    ) as AssetManifestDocument;
    const manifestIds = new Set(manifest.list.map((f) => f.replace(/\.glb$/i, '')));
    const bootSet = new Set<string>(BOOT_ESSENTIAL_MODEL_IDS);
    const heroSet = new Set<string>(HERO_SLICE_MODEL_IDS);

    const requiredNodes = [
      'Hips',
      'Body',
      'Head',
      'Arm_L',
      'Forearm_L',
      'Arm_R',
      'Forearm_R',
      'Leg_L',
      'Shin_L',
      'Leg_R',
      'Shin_R',
      'Tool_Socket',
      'Carry_Socket',
    ];

    for (const id of VILLAGER_VARIANT_MODEL_IDS) {
      expect(manifestIds.has(id), `${id} missing from manifest.json`).toBe(true);
      expect(heroSet.has(id), `${id} missing from HERO_SLICE_MODEL_IDS`).toBe(true);
      expect(bootSet.has(id), `${id} should be deferred out of BOOT_ESSENTIAL_MODEL_IDS`).toBe(false);

      const fallback = resolveFallbackModelId(id);
      if (id.startsWith('villager_townsfolk_')) {
        expect(fallback).toBe('villager_idle');
      } else {
        expect(fallback).toBe(id.replace(/_[bc]$/, ''));
      }

      const doc = readGlbJson(id);
      const nodeNames = new Set((doc.nodes ?? []).map((n) => n.name ?? ''));
      for (const req of requiredNodes) {
        expect(nodeNames.has(req), `${id} missing node ${req}`).toBe(true);
      }
    }

    // Verify seamless streaming promotion: spawn with only base 19 loaded -> promote to variants with 0 teleport!
    const loadedSet = new Set<string>(VILLAGER_MODEL_IDS);
    const assets = createStreamingVariantAssets(loadedSet);
    const sys = new LiveVillagerSystem(assets, createQuackSharedUniforms());
    const state = makeRichV2Town(909);
    const bounds = computeMapMicroBounds(state);
    sys.syncTownState(state, bounds, true);

    const agentsBefore = getAgents(sys);
    const beforePos = new Map(agentsBefore.map((a) => [a.id, { x: a.curX, z: a.curZ }]));
    for (const ag of agentsBefore) {
      expect(VILLAGER_MODEL_IDS).toContain(ag.modelId);
    }

    // Stream all 22 variants into the registry and promote in-place
    for (const id of VILLAGER_VARIANT_MODEL_IDS) loadedSet.add(id);
    const upgraded = sys.refreshFallbackModels();
    expect(upgraded).toBeGreaterThan(0);

    let sawVariantActive = false;
    for (const ag of getAgents(sys)) {
      const prev = beforePos.get(ag.id)!;
      expect(ag.curX).toBe(prev.x);
      expect(ag.curZ).toBe(prev.z);
      if (ag.modelId === ag.preferredModelId && VILLAGER_VARIANT_MODEL_IDS.includes(ag.modelId as (typeof VILLAGER_VARIANT_MODEL_IDS)[number])) {
        sawVariantActive = true;
      }
    }
    expect(sawVariantActive).toBe(true);
  });

  it('produces deterministic unique resident identities, persists across Cottage upgrades/moves, honors custom Mayor name, and prevents twins on Lv.5+ dual-worker plots', () => {
    let state = makeRichV2Town(7777);
    const rosterA = buildDeterministicResidentRoster(state, 'Alden');
    const rosterB = buildDeterministicResidentRoster(state, 'Alden');
    expect(rosterA).toEqual(rosterB);

    const names = rosterA.map((r) => r.givenName);
    expect(new Set(names).size).toBe(names.length);
    expect(rosterA[0]!.isMayor).toBe(true);
    expect(rosterA[0]!.givenName).toBe('Alden');

    // Upgrade first Cottage and confirm every earlier resident keeps their exact name & temperament
    const cotTile = state.tiles.find((t) => t.building?.type === 'COTTAGE')!;
    const prevHomeSlots = rosterA.filter((r) => r.homeBuildingId === cotTile.building!.id);
    const upRes = upgradeBuilding(state, cotTile.row, cotTile.col);
    expect(upRes.ok).toBe(true);
    if (upRes.ok) {
      const fin = applyDevFinishTimers(upRes.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }
    const rosterAfterUpgrade = buildDeterministicResidentRoster(state, 'Alden');
    for (const prev of prevHomeSlots) {
      const matching = rosterAfterUpgrade.find((r) => r.slotKey === prev.slotKey);
      expect(matching).toBeDefined();
      expect(matching!.givenName).toBe(prev.givenName);
      expect(matching!.temperament).toBe(prev.temperament);
    }

    // Build a Lv.5 LOGGING_CAMP with 2 workers and verify anti-twin distinct models when all 41 GLBs are loaded
    const campRes = confirmBuildPlacement(state, 'LOGGING_CAMP', 38, 22);
    let campState = state;
    if (campRes.ok) {
      const fin = applyDevFinishTimers(campRes.newState, 'BUILDS');
      if (fin.ok) campState = fin.newState;
    } else {
      campState = placeBuildingAnywhere(state, 'FARM_PLOT');
    }
    const campTile =
      campState.tiles.find((t) => t.building?.type === 'LOGGING_CAMP') ??
      campState.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const dualWorkerState: TownState = {
      ...campState,
      tiles: campState.tiles.map((t) =>
        t.building?.id === campTile.building!.id
          ? { ...t, building: { ...t.building, level: 5, assignedWorkers: 2, workerArrived: true } }
          : t,
      ),
    };

    const allLoaded = new Set<string>(ALL_VILLAGER_MODEL_IDS);
    const sys = new LiveVillagerSystem(createStreamingVariantAssets(allLoaded), createQuackSharedUniforms());
    sys.setMayorDisplayName('Alden');
    sys.syncTownState(dualWorkerState, computeMapMicroBounds(dualWorkerState), true);

    const dualWorkers = getAgents(sys).filter((a) => a.assignment.buildingId === campTile.building!.id);
    expect(dualWorkers).toHaveLength(2);
    expect(dualWorkers[0]!.modelId).not.toBe(dualWorkers[1]!.modelId);

    const mayor = getAgents(sys).find((a) => a.isMayor)!;
    expect(mayor.identity.givenName).toBe('Alden');
    sys.setMayorDisplayName('Rowan');
    expect(mayor.identity.givenName).toBe('Rowan');
  });

  it('applies 4-slot memory novelty decay, lets villagers spot Nature Finds without auto-collecting, admire wildlife at >= 3.0u, and cheer world events', () => {
    // 1. 4-slot memory anti-ping-pong
    const mem = createVillagerMemory();
    expect(getMemoryNoveltyMultiplier(mem, 'POND:p1')).toBe(1.0);
    recordVillagerMemory(mem, 'POND:p1', 'Watching the pond');
    expect(getMemoryNoveltyMultiplier(mem, 'POND:p1')).toBeLessThan(0.25);
    recordVillagerMemory(mem, 'BENCH:1', 'Resting');
    recordVillagerMemory(mem, 'HEARTH:2', 'Warming');
    recordVillagerMemory(mem, 'SCENIC:3', 'Strolling');
    recordVillagerMemory(mem, 'SCENIC:4', 'Strolling');
    // Evicted after 4 newer stops -> novelty restored to 1.0!
    expect(getMemoryNoveltyMultiplier(mem, 'POND:p1')).toBe(1.0);

    // 2. SPOT_NATURE_FIND never auto-collects state.natureFinds
    let state = makeRichV2Town(3141);
    const bounds = computeMapMicroBounds(state);
    state = {
      ...state,
      natureFinds: [
        {
          id: 'nf_test_1',
          kind: 'WILD_HERBS',
          microRow: 28,
          microCol: 26,
          spawnedAtMs: 1_000_000,
        },
      ],
    };
    const pickedFind = pickUtilityIdleGoal({
      state,
      bounds,
      curX: 25 * CELL_WORLD_SIZE,
      curZ: 28 * CELL_WORLD_SIZE,
      wanderSeed: 101,
      decisionStep: 1,
      isNightOrDusk: false,
      temperament: 'CURIOUS',
      secondaryTrait: 'NATURE_LOVER',
      chronotype: 'DAYLIGHT',
      homeBuildingId: null,
      isMayor: false,
      memory: createVillagerMemory(),
      occupiedBenchSlots: new Set(),
      lanternPoints: [],
      merchantAnchor: null,
      activeBrowsersCount: 0,
      activeMeadowTendersCount: 0,
      watchedBuildingIds: new Set(),
      spottedFindIds: new Set(),
    });
    expect(pickedFind).not.toBeNull();
    // state.natureFinds remains completely untouched (read-only!)
    expect(state.natureFinds).toHaveLength(1);
    expect(state.natureFinds![0]!.id).toBe('nf_test_1');

    // 3. ADMIRE_WILDLIFE keeps respectful >= 3.0u distance & REACT_EVENT applauds CONSTRUCTION_COMPLETE + PANTRY_RESTOCKED
    const allLoaded = new Set<string>(ALL_VILLAGER_MODEL_IDS);
    const sys = new LiveVillagerSystem(createStreamingVariantAssets(allLoaded), createQuackSharedUniforms());
    sys.syncTownState(state, bounds, true);
    const idleAg = getAgents(sys).find((a) => a.assignment.kind === 'IDLE_ROAM' && !a.isMayor)!;
    idleAg.identity = { ...idleAg.identity, temperament: 'NATURE_LOVER' };
    idleAg.idleBehavior = 'STROLL';
    idleAg.wildlifeAdmireCooldown = 0;
    idleAg.reservedBenchKey = null;
    idleAg.walkCompanionId = null;

    // Place a calm deer 3.9u away (strictly outside deer 3.0u startle zone!)
    const deerX = idleAg.curX + 3.9;
    const deerZ = idleAg.curZ;
    sys.setWildlifeSnapshot([], [{ x: deerX, z: deerZ, state: 'GRAZE' }], [], []);
    sys.update(0.05, 1.0, state, false);
    expect(idleAg.idleBehavior).toBe('ADMIRE_WILDLIFE');
    expect(Math.hypot(deerX - idleAg.curX, deerZ - idleAg.curZ)).toBeGreaterThanOrEqual(3.0);

    // Emit CONSTRUCTION_COMPLETE nearby and verify idle villager switches to REACT_EVENT applause
    idleAg.idleBehavior = 'STROLL';
    sys.notifyWorldEvent('CONSTRUCTION_COMPLETE', idleAg.curX + 2.0, idleAg.curZ + 1.0, 'b_new', 6.5);
    sys.update(0.05, 1.1, state, false);
    expect(idleAg.idleBehavior).toBe('REACT_EVENT');
    expect(idleAg.activeEventKind).toBe('CONSTRUCTION_COMPLETE');

    // Pantry recovery 0 -> 80 auto-emits PANTRY_RESTOCKED event pulse
    const hungryState = { ...state, pantryRations: 0 };
    sys.update(0.05, 1.2, hungryState, false);
    idleAg.idleBehavior = 'STROLL';
    const th = state.tiles.find((t) => t.building?.type === 'TOWN_HALL')!.building!;
    idleAg.curX = (th.microCol + 2) * CELL_WORLD_SIZE;
    idleAg.curZ = (th.microRow + 4) * CELL_WORLD_SIZE;
    const restockedState = { ...state, pantryRations: 80 };
    sys.update(0.05, 1.3, restockedState, false);
    expect(idleAg.idleBehavior).toBe('REACT_EVENT');
    expect(idleAg.activeEventKind).toBe('PANTRY_RESTOCKED');
  });

  it('supports 3-villager social circles, 2-seat shared WOOD_BENCH occupancy + cues, and Walk-and-Talk companion pairing', () => {
    let state = makeRichV2Town(5555);
    const benchRes = placeTileItem(state, 46, 32, 'WOOD_BENCH');
    expect(benchRes.ok).toBe(true);
    if (benchRes.ok) state = benchRes.newState;

    // 1. 2-seat bench geometry produces two distinct side-by-side seats ~0.44u apart
    const seat0 = computeSharedBenchSeatGeometry(state, 46, 32, false, 0);
    const seat1 = computeSharedBenchSeatGeometry(state, 46, 32, false, 1);
    expect(seat0.approachCoord).not.toBeNull();
    expect(seat1.approachCoord).not.toBeNull();
    expect(Math.hypot(seat0.seatX - seat1.seatX, seat0.seatZ - seat1.seatZ)).toBeCloseTo(0.44, 2);

    // 2. Shared benchmate detection & calm alternating bench cues
    const makeView = (overrides: Partial<SocialAgentView>): SocialAgentView => ({
      id: 'v_1',
      wanderSeed: 11,
      homeBuildingId: 'cot_a',
      temperament: 'SOCIAL',
      assignmentKind: 'IDLE_ROAM',
      curX: 22,
      curZ: 22,
      facingY: 0,
      curSpeed: 0,
      idleBehavior: 'STROLL',
      behaviorTimer: 6,
      behaviorDuration: 8,
      chatPartnerId: null,
      chatThirdPartnerId: null,
      chatGroupIndex: 0,
      lastChatPartnerId: null,
      chatCooldown: 0,
      chatLead: false,
      chatStyle: 'casual',
      chatEncounterId: 1,
      chatSpotX: 22,
      chatSpotZ: 22,
      chatHopPhase: 0,
      chatTurnDuration: 2.0,
      walkCompanionId: null,
      walkCompanionTimer: 0,
      walkCompanionLaneSign: 1,
      reservedBenchKey: null,
      benchSubPhase: 'STEP_ON',
      yieldTimer: 0,
      hoverWasEngaged: false,
      visible: true,
      rootY: 0,
      personalScale: 1,
      ...overrides,
    });

    const b0 = makeView({
      id: 'v_bench_0',
      idleBehavior: 'SIT_BENCH',
      benchSubPhase: 'SEATED',
      reservedBenchKey: '28_28',
    });
    const b1 = makeView({
      id: 'v_bench_1',
      wanderSeed: 29,
      idleBehavior: 'SIT_BENCH',
      benchSubPhase: 'SEATED',
      reservedBenchKey: '28_28',
    });
    expect(findSeatedBenchmate(b0, [b0, b1])?.id).toBe('v_bench_1');
    let sawBenchCue = false;
    for (let t = 0; t < 20; t += 0.4) {
      if (resolveBenchChatCue(b0, b1, t) || resolveBenchChatCue(b1, b0, t)) {
        sawBenchCue = true;
        break;
      }
    }
    expect(sawBenchCue).toBe(true);

    // 3. 3-villager equilateral chat circle + 0 -> 1 -> 2 speaker turn rotation
    const openX = 36 * CELL_WORLD_SIZE;
    const openZ = 46 * CELL_WORLD_SIZE;
    const spots = computeEquilateralCircleSpots(
      state,
      openX,
      openZ,
      openX + 1.0,
      openZ,
      openX + 0.5,
      openZ + 0.9,
    );
    expect(spots).not.toBeNull();

    const c0 = makeView({
      id: 'v_c0',
      curX: openX,
      curZ: openZ,
      idleBehavior: 'CHAT',
      chatPartnerId: 'v_c1',
      chatLead: true,
      chatGroupIndex: 0,
      behaviorDuration: 8.0,
      behaviorTimer: 6.0,
      chatTurnDuration: 2.0,
    });
    const c1 = makeView({
      id: 'v_c1',
      wanderSeed: 23,
      curX: openX + 1.0,
      curZ: openZ,
      idleBehavior: 'CHAT',
      chatPartnerId: 'v_c0',
      chatLead: false,
      chatGroupIndex: 1,
      behaviorDuration: 8.0,
      behaviorTimer: 6.0,
      chatTurnDuration: 2.0,
    });
    const c2 = makeView({
      id: 'v_c2',
      wanderSeed: 37,
      curX: openX + 0.5,
      curZ: openZ + 1.0,
      idleBehavior: 'STROLL',
    });
    const joined = tryJoinExistingChatCircle(state, c2, [c0, c1, c2], null, null);
    expect(joined).toBe(true);
    expect(c0.chatThirdPartnerId).toBe('v_c2');
    expect(c1.chatThirdPartnerId).toBe('v_c2');
    expect(c2.idleBehavior).toBe('CHAT');
    expect(c2.chatGroupIndex).toBe(2);

    // Turn rotation cycles 0 -> 1 -> 2 across 2s turns
    c0.behaviorTimer = c0.behaviorDuration - 0.5;
    expect(resolveActiveCircleSpeakerId(c0, c1, c2).activeSpeakerId).toBe('v_c0');
    c0.behaviorTimer = c0.behaviorDuration - 2.5;
    expect(resolveActiveCircleSpeakerId(c0, c1, c2).activeSpeakerId).toBe('v_c1');
    c0.behaviorTimer = c0.behaviorDuration - 4.5;
    expect(resolveActiveCircleSpeakerId(c0, c1, c2).activeSpeakerId).toBe('v_c2');

    // 4. Walk-and-Talk companion pairing
    const w0 = makeView({ id: 'v_w0', curX: 20, curZ: 20, facingY: 0.4, curSpeed: 1.2 });
    const w1 = makeView({
      id: 'v_w1',
      wanderSeed: 41,
      curX: 20.6,
      curZ: 20.1,
      facingY: 0.45,
      curSpeed: 1.2,
    });
    let paired = false;
    for (let sec = 1; sec <= 25 && !paired; sec += 1) {
      tryPairWalkAndTalkCompanions([w0, w1], null, null, sec);
      if (w0.walkCompanionId === 'v_w1' && w1.walkCompanionId === 'v_w0') {
        paired = true;
      }
    }
    expect(paired).toBe(true);
    expect(w0.walkCompanionLaneSign).toBe(-w1.walkCompanionLaneSign);
  });

  it('keeps daytime workers awake in STANDBY_PORCH tidy mode on initial load and after pausing, preserves night/hungry sleep, and renders personalized <Name> · <Role> + trait dialogue bubbles with varied voice pitch', () => {
    let state = makeRichV2Town(8080);
    const bounds = computeMapMicroBounds(state);
    state = placeBuildingAnywhere(state, 'FARM_PLOT');
    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const assignRes = assignWorkers(state, farmTile.row, farmTile.col, 1);
    expect(assignRes.ok).toBe(true);
    if (assignRes.ok) state = assignRes.newState;

    const allLoaded = new Set<string>(ALL_VILLAGER_MODEL_IDS);
    const sys = new LiveVillagerSystem(createStreamingVariantAssets(allLoaded), createQuackSharedUniforms());

    // 1. Daytime initial load starts empty-plot farmer awake in STANDBY_PORCH active standby (zero daytime narcolepsy!)
    sys.syncTownState(state, bounds, true);
    const farmer = getAgents(sys).find((a) => a.assignment.buildingId === farmTile.building!.id)!;
    expect(farmer.workerSubstate).toBe('STANDBY_PORCH');
    expect(farmer.isSleepingSeated).toBe(false);
    expect(farmer.activeStandbyRemainingSec).toBeGreaterThanOrEqual(22);
    expect(farmer.activeStandbyRemainingSec).toBeLessThanOrEqual(34);

    // Nighttime initial load puts dormant farmer directly to sleep cleanly
    const nightSys = new LiveVillagerSystem(
      createStreamingVariantAssets(allLoaded),
      createQuackSharedUniforms(),
    );
    nightSys.syncTownState({ ...state, worldClockSeconds: 1900 }, bounds, true);
    const nightFarmer = getAgents(nightSys).find(
      (a) => a.assignment.buildingId === farmTile.building!.id,
    )!;
    expect(nightFarmer.isSleepingSeated).toBe(true);
    nightSys.dispose();

    // 2. Plant wheat so farmer does active daytime work, then pause them -> stays awake in daytime Active Standby!
    const plantRes = plantFarmBed(state, farmTile.row, farmTile.col, 0, 'SEED_WHEAT');
    expect(plantRes.ok).toBe(true);
    if (plantRes.ok) state = plantRes.newState;
    sys.syncTownState(state, bounds, false);
    sys.update(0.1, 1.0, state, false);
    expect(farmer.isSleepingSeated).toBe(false);
    expect(farmer.hadActiveWorkSinceSpawn).toBe(true);

    // Pause by emptying all farm cropBeds during daytime (after active work) -> stays awake in Active Standby!
    const pausedFarmState: TownState = {
      ...state,
      tiles: state.tiles.map((t) => {
        if (t.building?.id !== farmTile.building!.id) return t;
        const b: PlacedBuilding = {
          ...t.building,
          cropBeds: (t.building.cropBeds ?? []).map((bed) => ({
            ...bed,
            seedId: null,
            elapsedSeconds: 0,
            totalSeconds: 0,
          })),
        };
        return { ...t, building: b };
      }),
    };
    sys.update(0.1, 1.2, pausedFarmState, false);
    expect(farmer.workerSubstate).toBe('STANDBY_PORCH');
    expect(farmer.isSleepingSeated).toBe(false);
    expect(farmer.activeStandbyRemainingSec).toBeGreaterThan(20);

    // 3. Tap greeting returns varied voice pitchMultiplier and personalized <Name> · <Role> + trait dialogue
    const greet = sys.triggerVillagerTapGreeting(farmer.id, new THREE.Vector3(24, 30, 24), 4.0);
    expect(greet).not.toBeNull();
    expect(greet!.pitchMultiplier).toBeGreaterThanOrEqual(0.84);
    expect(greet!.pitchMultiplier).toBeLessThanOrEqual(1.2);
    sys.update(0.05, 1.3, pausedFarmState, false);

    const bubble = sys.getActiveVillagerDialogue();
    expect(bubble).not.toBeNull();
    expect(bubble!.speakerName.length).toBeGreaterThan(1);
    expect(bubble!.speakerTitle).toBe('Farmer');
    expect(bubble!.traitLabel.length).toBeGreaterThan(1);
    expect(bubble!.text.length).toBeGreaterThan(6);

    // 4. SpatialGrid zero-GC sanity check
    const grid = new VillagerSpatialGrid(2.5);
    grid.beginFrame(0.016, 0, 50, 0, 50, 2);
    grid.insertAgent(0, 10, 10);
    grid.insertAgent(1, 11, 10);
    const out: number[] = [];
    expect(grid.queryNearbyAgents(10, 10, 2.0, out, 0)).toBe(1);
    expect(out[0]).toBe(1);

    // 5. Starter TH1 roster includes Mayor (slot 0) + Frontier Tour Guide NPC (slot 1) with Rowan/Barnaby collision guard
    const freshTh1 = generateInitialTownState({ worldSeed: 4242, populateWilderness: false });
    const starterRoster = buildDeterministicResidentRoster(freshTh1, 'Alex');
    expect(starterRoster).toHaveLength(2);
    expect(starterRoster[0]!.isMayor).toBe(true);
    expect(starterRoster[0]!.isTourGuide).toBe(false);
    expect(starterRoster[1]!.isMayor).toBe(false);
    expect(starterRoster[1]!.isTourGuide).toBe(true);
    expect(starterRoster[1]!.givenName).toBe('Rowan');

    const rowanMayorRoster = buildDeterministicResidentRoster(freshTh1, 'Rowan');
    expect(rowanMayorRoster[1]!.isTourGuide).toBe(true);
    expect(rowanMayorRoster[1]!.givenName).toBe('Barnaby');
  });

  it('prevents stuck music bubbles on assigned workers & sleeping agents across seeds, removes solo whistle bubbles, and enforces town-wide cue caps (<= 2 total, <= 1 music)', () => {
    const allLoaded = new Set<string>(ALL_VILLAGER_MODEL_IDS);

    // 1. Across multiple seeds, assigned workers (WORK_BUILDING, HAULER_STORAGE, BUILD_CONSTRUCTION, CHOP_TREE)
    //    and sleeping agents NEVER initialize in FIDGET/HAPPY_WHISTLE_SWAY or emit chat cues.
    for (const seed of [101, 202, 303, 404, 505]) {
      let state = makeRichV2Town(seed);
      const bounds = computeMapMicroBounds(state);

      // Add completed FARM_PLOT (worker), WOOD_STORAGE (hauler), under-construction BAKERY (builder), and active CHOP_TREE
      state = placeBuildingAnywhere(state, 'FARM_PLOT');
      const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
      const awFarm = assignWorkers(state, farmTile.row, farmTile.col, 1);
      if (awFarm.ok) state = awFarm.newState;

      // Place WOOD_STORAGE & assign Hauler
      let placedDepot = false;
      for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow - 8 && !placedDepot; r += 4) {
        for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol - 8 && !placedDepot; c += 4) {
          const res = confirmBuildPlacement(state, 'WOOD_STORAGE', r, c);
          if (res.ok) {
            const fin = applyDevFinishTimers(res.newState, 'BUILDS');
            state = fin.ok ? fin.newState : res.newState;
            placedDepot = true;
          }
        }
      }
      expect(placedDepot).toBe(true);
      const depotTile = state.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')!;
      const awDepot = assignWorkers(state, depotTile.row, depotTile.col, 1);
      if (awDepot.ok) state = awDepot.newState;

      // Place under-construction BAKERY (not finished!) so BUILD_CONSTRUCTION worker spawns
      let placedScaffold = false;
      for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow - 8 && !placedScaffold; r += 4) {
        for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol - 8 && !placedScaffold; c += 4) {
          const res = confirmBuildPlacement(state, 'BAKERY', r, c);
          if (res.ok) {
            state = res.newState;
            placedScaffold = true;
          }
        }
      }
      expect(placedScaffold).toBe(true);

      // Inject a wild tree with an active CHOP_TREE clearingJob so a clearer worker spawns
      state = {
        ...state,
        wildTrees: [
          {
            id: `wt_chop_${seed}`,
            species: 'OAK',
            stage: 2,
            microRow: bounds.grassMaxMicroRow - 5,
            microCol: bounds.grassMaxMicroCol - 5,
            growthSecondsElapsed: 0,
            clearingJob: {
              kind: 'CHOP_TREE',
              targetId: `wt_chop_${seed}`,
              totalSeconds: 18,
              remainingSeconds: 14,
              workerArrived: true,
            },
          },
        ],
      };

      const sys = new LiveVillagerSystem(createStreamingVariantAssets(allLoaded), createQuackSharedUniforms());
      sys.syncTownState(state, bounds, true);

      const agents = getAgents(sys);
      const nonIdle = agents.filter((a) => a.assignment.kind !== 'IDLE_ROAM');
      expect(nonIdle.some((a) => a.assignment.kind === 'WORK_BUILDING')).toBe(true);
      expect(nonIdle.some((a) => a.assignment.kind === 'HAULER_STORAGE')).toBe(true);
      expect(nonIdle.some((a) => a.assignment.kind === 'BUILD_CONSTRUCTION')).toBe(true);
      expect(nonIdle.some((a) => a.assignment.kind === 'CHOP_TREE')).toBe(true);

      for (const worker of nonIdle) {
        expect(worker.idleBehavior).toBe('STROLL');
        expect(worker.behaviorTimer).toBe(0);
        expect(worker.behaviorDuration).toBe(0);
        expect(worker.fidgetKind).toBe('LOOK_AROUND');
      }

      // Even after stepping and forcing stale HAPPY_WHISTLE_SWAY / CHAT onto non-idle workers, ZERO cues leak!
      sys.update(0.05, 1.0, state, false);
      for (const worker of nonIdle) {
        worker.idleBehavior = 'FIDGET';
        worker.fidgetKind = 'HAPPY_WHISTLE_SWAY';
        worker.behaviorTimer = 3.0;
        worker.behaviorDuration = 4.0;
      }
      const cuesAfterPollute = sys.getActiveVillagerChatCues();
      const nonIdleIds = new Set(nonIdle.map((w) => w.id));
      expect(cuesAfterPollute.some((c) => nonIdleIds.has(c.villagerId))).toBe(false);

      // Sleeping agents never emit cues either
      const idleAll = agents.filter((a) => a.assignment.kind === 'IDLE_ROAM');
      for (const ag of idleAll) {
        ag.isSleepingSeated = true;
      }
      expect(sys.getActiveVillagerChatCues()).toHaveLength(0);

      sys.dispose();
    }

    // 2. Solo IDLE_ROAM villagers in HAPPY_WHISTLE_SWAY emit ZERO floating music bubbles,
    //    while simultaneous real chats + shared bench + walk-and-talk respect <= 2 total & <= 1 music cap.
    let socialState = makeRichV2Town(6161);
    const benchRes = placeTileItem(socialState, 46, 32, 'WOOD_BENCH');
    if (benchRes.ok) socialState = benchRes.newState;
    const bounds = computeMapMicroBounds(socialState);
    const sys = new LiveVillagerSystem(createStreamingVariantAssets(allLoaded), createQuackSharedUniforms());
    sys.syncTownState(socialState, bounds, true);
    sys.update(0.05, 5.0, socialState, false);

    const idle = getAgents(sys).filter((a) => a.assignment.kind === 'IDLE_ROAM');
    expect(idle.length).toBeGreaterThanOrEqual(8);

    // All idle villagers whistling solo -> 0 floating speech cues
    for (const ag of idle) {
      ag.idleBehavior = 'FIDGET';
      ag.fidgetKind = 'HAPPY_WHISTLE_SWAY';
      ag.behaviorTimer = 2.4;
      ag.behaviorDuration = 3.2;
      ag.chatPartnerId = null;
      ag.chatThirdPartnerId = null;
      ag.walkCompanionId = null;
      ag.reservedBenchKey = null;
    }
    expect(sys.getActiveVillagerChatCues()).toHaveLength(0);

    // Pair A+B in odd-id `laugh` CHAT (both produce `music`), C+D in second `curious` CHAT,
    // E+F sharing a bench, and G+H walking-and-talking simultaneously
    const [a, b, c, d, e, f, g, h] = idle as [
      InternalAgentView,
      InternalAgentView,
      InternalAgentView,
      InternalAgentView,
      InternalAgentView,
      InternalAgentView,
      InternalAgentView,
      InternalAgentView,
    ];
    for (const [p1, p2, encId, style, rem] of [
      [a, b, 11, 'laugh', 1.5],
      [c, d, 12, 'curious', 6.5],
    ] as const) {
      p1.idleBehavior = 'CHAT';
      p1.chatPartnerId = p2.id;
      p1.chatLead = true;
      p1.chatGroupIndex = 0;
      p1.chatStyle = style;
      p1.chatEncounterId = encId;
      p1.chatTurnDuration = 2.6;
      p1.behaviorDuration = 7.2;
      p1.behaviorTimer = rem;
      p1.chatSpotX = p1.curX;
      p1.chatSpotZ = p1.curZ;

      p2.idleBehavior = 'CHAT';
      p2.chatPartnerId = p1.id;
      p2.chatLead = false;
      p2.chatGroupIndex = 1;
      p2.chatStyle = style;
      p2.chatEncounterId = encId;
      p2.chatTurnDuration = 2.6;
      p2.behaviorDuration = 7.2;
      p2.behaviorTimer = rem;
      p2.chatSpotX = p2.curX;
      p2.chatSpotZ = p2.curZ;
    }

    e.idleBehavior = 'SIT_BENCH';
    e.benchSubPhase = 'SEATED';
    e.reservedBenchKey = '46_32';
    e.behaviorDuration = 10;
    e.behaviorTimer = 6;
    f.idleBehavior = 'SIT_BENCH';
    f.benchSubPhase = 'SEATED';
    f.reservedBenchKey = '46_32';
    f.behaviorDuration = 10;
    f.behaviorTimer = 6;

    g.idleBehavior = 'STROLL';
    g.walkCompanionId = h.id;
    g.walkCompanionTimer = 5.0;
    h.idleBehavior = 'STROLL';
    h.walkCompanionId = g.id;
    h.walkCompanionTimer = 5.0;

    const cappedCues = sys.getActiveVillagerChatCues();
    expect(cappedCues.length).toBeLessThanOrEqual(2);
    expect(cappedCues.length).toBe(2);
    // Standing CHATs are prioritized over bench and walk-and-talk
    expect(cappedCues.every((cue) => [a.id, b.id, c.id, d.id].includes(cue.villagerId))).toBe(true);
    // At most 1 'music' cue town-wide; the 2nd 'music' cue from odd-id laugh pair downgrades to 'dots'
    const musicCues = cappedCues.filter((cue) => cue.kind === 'music');
    expect(musicCues.length).toBeLessThanOrEqual(1);
    expect(cappedCues.map((cue) => cue.kind)).toEqual(['music', 'dots']);

    sys.dispose();
  });

  it('eliminates daytime narcolepsy on initial load for paused workers & idle Haulers, preserves dusk/night/hungry sleep, wires spatialGrid.queryNearbyAgents, and emits CART_DEPARTING before dusk', () => {
    const allLoaded = new Set<string>(ALL_VILLAGER_MODEL_IDS);
    let state = makeRichV2Town(9292);
    const bounds = computeMapMicroBounds(state);
    state = placeBuildingAnywhere(state, 'FARM_PLOT');
    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const awFarm = assignWorkers(state, farmTile.row, farmTile.col, 1);
    if (awFarm.ok) state = awFarm.newState;

    // Place WOOD_STORAGE with an idle Hauler (`haulerTrip === null`)
    let placedDepot = false;
    for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow - 8 && !placedDepot; r += 4) {
      for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol - 8 && !placedDepot; c += 4) {
        const res = confirmBuildPlacement(state, 'WOOD_STORAGE', r, c);
        if (res.ok) {
          const fin = applyDevFinishTimers(res.newState, 'BUILDS');
          state = fin.ok ? fin.newState : res.newState;
          placedDepot = true;
        }
      }
    }
    expect(placedDepot).toBe(true);
    const depotTile = state.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')!;
    const awDepot = assignWorkers(state, depotTile.row, depotTile.col, 1);
    if (awDepot.ok) state = awDepot.newState;

    // 1. Daytime initial load (worldClockSeconds = 300 -> DAY): BOTH empty-plot farmer & idle Hauler start AWAKE!
    const dayState: TownState = { ...state, worldClockSeconds: 300, pantryRations: 500 };
    const daySys = new LiveVillagerSystem(createStreamingVariantAssets(allLoaded), createQuackSharedUniforms());
    const zzzDay: number[] = [];
    daySys.setCallbacks({
      onSleepZzzEmit: () => {
        zzzDay.push(1);
      },
    });
    daySys.syncTownState(dayState, bounds, true);
    const dayFarmer = getAgents(daySys).find((a) => a.assignment.buildingId === farmTile.building!.id)!;
    const dayHauler = getAgents(daySys).find((a) => a.assignment.buildingId === depotTile.building!.id)!;

    expect(dayFarmer.workerSubstate).toBe('STANDBY_PORCH');
    expect(dayFarmer.isSleepingSeated).toBe(false);
    expect(dayFarmer.activeStandbyRemainingSec).toBeGreaterThanOrEqual(22);
    expect(dayFarmer.activeStandbyRemainingSec).toBeLessThanOrEqual(34);

    expect(dayHauler.workerSubstate).toBe('STANDBY_PORCH');
    expect(dayHauler.isSleepingSeated).toBe(false);
    expect(dayHauler.activeStandbyRemainingSec).toBeGreaterThanOrEqual(22);
    expect(dayHauler.activeStandbyRemainingSec).toBeLessThanOrEqual(34);

    // Step 10 seconds of daytime: STILL awake in standby, ZERO zZz!
    let t = 0;
    for (let s = 0; s < 100; s += 1) {
      t += 0.1;
      daySys.update(0.1, t, dayState, false);
    }
    expect(dayFarmer.isSleepingSeated).toBe(false);
    expect(dayHauler.isSleepingSeated).toBe(false);
    expect(zzzDay).toHaveLength(0);

    // Advance past 36s of continued idle daytime -> standby clocks out into village life (`OFF_DUTY_ROAM`, still zero daytime zZz!)
    for (let s = 0; s < 320; s += 1) {
      t += 0.1;
      daySys.update(0.1, t, dayState, false);
    }
    expect(dayFarmer.workerSubstate).toBe('OFF_DUTY_ROAM');
    expect(dayFarmer.isSleepingSeated).toBe(false);
    expect(dayHauler.workerSubstate).toBe('OFF_DUTY_ROAM');
    expect(dayHauler.isSleepingSeated).toBe(false);
    expect(zzzDay).toHaveLength(0);

    // 2. Dusk (1720s) and Night (1900s) initial loads start ASLEEP, whereas Starving daytime (pantryRations = 0) stays AWAKE!
    for (const [label, patch] of [
      ['dusk', { worldClockSeconds: 1720, pantryRations: 100 }],
      ['night', { worldClockSeconds: 1900, pantryRations: 100 }],
    ] as const) {
      const sSys = new LiveVillagerSystem(createStreamingVariantAssets(allLoaded), createQuackSharedUniforms());
      sSys.syncTownState({ ...state, ...patch }, bounds, true);
      const sFarmer = getAgents(sSys).find((a) => a.assignment.buildingId === farmTile.building!.id)!;
      const sHauler = getAgents(sSys).find((a) => a.assignment.buildingId === depotTile.building!.id)!;
      expect(sFarmer.isSleepingSeated, `${label} farmer should sleep`).toBe(true);
      expect(sHauler.isSleepingSeated, `${label} hauler should sleep`).toBe(true);
      sSys.dispose();
    }

    const starvingDaySys = new LiveVillagerSystem(createStreamingVariantAssets(allLoaded), createQuackSharedUniforms());
    starvingDaySys.syncTownState({ ...state, worldClockSeconds: 300, pantryRations: 0 }, bounds, true);
    const starvingFarmer = getAgents(starvingDaySys).find((a) => a.assignment.buildingId === farmTile.building!.id)!;
    const starvingHauler = getAgents(starvingDaySys).find((a) => a.assignment.buildingId === depotTile.building!.id)!;
    expect(starvingFarmer.isSleepingSeated, 'starving daytime farmer stays awake').toBe(false);
    expect(starvingHauler.isSleepingSeated, 'starving daytime hauler stays awake').toBe(false);
    starvingDaySys.dispose();

    // 3. SpatialGrid.queryNearbyAgents() actively powers neighbor interactions during update()
    const grid = (daySys as unknown as { spatialGrid: VillagerSpatialGrid }).spatialGrid;
    const querySpy = vi.spyOn(grid, 'queryNearbyAgents');
    const idleRoamers = getAgents(daySys).filter((a) => a.assignment.kind === 'IDLE_ROAM');
    expect(idleRoamers.length).toBeGreaterThanOrEqual(2);
    const r0 = idleRoamers[0]!;
    const r1 = idleRoamers[1]!;
    r0.idleBehavior = 'STROLL';
    r1.idleBehavior = 'STROLL';
    r0.curX = 20.0;
    r0.curZ = 20.0;
    r0.facingY = Math.PI * 0.5;
    r0.curSpeed = 1.1;
    r0.greetingCooldown = 0;
    r0.greetingTimer = 0;
    r1.curX = 20.9;
    r1.curZ = 20.0;
    r1.facingY = -Math.PI * 0.5;
    r1.curSpeed = 1.1;
    r1.greetingCooldown = 0;
    r1.greetingTimer = 0;

    daySys.update(0.05, t + 0.05, dayState, false);
    expect(querySpy).toHaveBeenCalled();
    expect(r0.greetingTimer).toBeGreaterThan(0);
    expect(r1.greetingTimer).toBeGreaterThan(0);
    querySpy.mockRestore();

    // 4. CART_DEPARTING world event pulse fires once ~40s before dusk (DAY_DURATION_SECONDS)
    const merchant: TravelingMerchantState = {
      visitDayNumber: dayState.dayNumber,
      gateSide: 'SW',
      arrivedAtClockSeconds: 0,
      offers: [],
    };
    const cartAnchor = { x: 24.0, y: 0.95, z: 24.0 };
    daySys.setCallbacks({
      getMerchantWorldAnchor: () => cartAnchor,
    });
    const watcher = idleRoamers[0]!;
    watcher.idleBehavior = 'STROLL';
    watcher.activeEventKind = null;
    watcher.curX = cartAnchor.x + 2.5;
    watcher.curZ = cartAnchor.z;
    watcher.yieldTimer = 0;

    const preDuskCartState: TownState = {
      ...dayState,
      worldClockSeconds: DAY_DURATION_SECONDS - 38,
      travelingMerchant: merchant,
    };
    daySys.update(0.05, t + 0.10, preDuskCartState, true);
    expect(watcher.idleBehavior).toBe('REACT_EVENT');
    expect(watcher.activeEventKind).toBe('CART_DEPARTING');

    daySys.dispose();
  });
});
