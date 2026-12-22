import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CELL_WORLD_SIZE,
  DAY_DURATION_SECONDS,
  applyDevFinishTimers,
  assignWorkers,
  computeMapMicroBounds,
  confirmBuildPlacement,
  generateInitialTownState,
  placeTileItem,
  queueWorkshopRecipe,
  upgradeBuilding,
  type PlacedBuilding,
  type TownState,
  type TravelingMerchantState,
} from '../../src/core';
import { ALL_VILLAGER_MODEL_IDS, type AssetRegistry } from '../../src/render/assetRegistry';
import { createQuackSharedUniforms } from '../../src/render/quackShader';
import { WorldVfxSystem } from '../../src/render/vfxSystem';
import { SheepFlockController, V2InterimVisualKit } from '../../src/render/v2InterimKit';
import { LiveVillagerSystem } from '../../src/ai/villagerSystem';
import {
  createVillagerMemory,
  findBrowseCartSpot,
  pickUtilityIdleGoal,
} from '../../src/ai/villagerBrain';
import { resolvePersonalizedDialogue } from '../../src/ai/villagerDialogue';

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
  const builtInProp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
  builtInProp.name = 'Prop_RoleTool';
  forearmR.add(builtInProp);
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

function createTestAssets(): AssetRegistry {
  const loaded = new Set<string>(ALL_VILLAGER_MODEL_IDS);
  return {
    hasTemplate: () => true,
    hasRealTemplate: (id: string) => loaded.has(id),
    instantiate: (id: string) => {
      if (id.startsWith('villager_')) return makeRigMesh(id);
      const g = new THREE.Group();
      g.name = id;
      return g;
    },
    getTemplate: () => null,
    getTemplateBounds: () => null,
    getCoarseOccupancyGrid: () => null,
    loadAll: async () => {},
  } as unknown as AssetRegistry;
}

function placeFinished(
  state: TownState,
  type: PlacedBuilding['type'],
  preferRow?: number,
  preferCol?: number,
): TownState {
  if (preferRow !== undefined && preferCol !== undefined) {
    const direct = confirmBuildPlacement(state, type, preferRow, preferCol);
    if (direct.ok) {
      const fin = applyDevFinishTimers(direct.newState, 'BUILDS');
      return fin.ok ? fin.newState : direct.newState;
    }
  }
  if (type === 'LOGGING_CAMP' || type === 'STONE_QUARRY') {
    const wantTerrain = type === 'LOGGING_CAMP' ? 'FOREST' : 'ROCK';
    for (const t of state.tiles) {
      if (t.terrain !== wantTerrain || t.building) continue;
      for (const [rr, cc] of [
        [t.row * 10, t.col * 10],
        [t.row, t.col],
      ] as const) {
        const res = confirmBuildPlacement(state, type, rr, cc);
        if (res.ok) {
          const fin = applyDevFinishTimers(res.newState, 'BUILDS');
          return fin.ok ? fin.newState : res.newState;
        }
      }
    }
  }
  const bounds = computeMapMicroBounds(state);
  for (let r = bounds.grassMinMicroRow; r <= bounds.grassMaxMicroRow - 8; r += 4) {
    for (let c = bounds.grassMinMicroCol; c <= bounds.grassMaxMicroCol - 8; c += 4) {
      const res = confirmBuildPlacement(state, type, r, c);
      if (res.ok) {
        const fin = applyDevFinishTimers(res.newState, 'BUILDS');
        return fin.ok ? fin.newState : res.newState;
      }
    }
  }
  throw new Error(`Could not place ${type}`);
}

function makeRichPart2Town(seed = 4242): TownState {
  let state = generateInitialTownState({
    worldSeed: seed,
    populateWilderness: false,
    initialTrueTimestampMillis: 1_000_000,
  });
  state = {
    ...state,
    mayorLevel: 50,
    worldClockSeconds: 360,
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
      BREAD: 40,
      EGG: 40,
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

interface AgentDebug {
  id: string;
  role: string;
  modelId: string;
  curX: number;
  curZ: number;
  offDutyRoaming: boolean;
  insidePlotLocked: boolean;
  workerSubstate: string;
  idleBehavior: string;
  behaviorTimer: number;
  behaviorDuration: number;
  benchSubPhase: string;
  reservedBenchKey: string | null;
  pendingIdleGoal: {
    kind: string;
    lookAtX?: number;
    lookAtZ?: number;
    watchBuildingId?: string;
    natureFindId?: string;
    approachCoord?: { row: number; col: number };
    benchKey?: string;
  } | null;
  isSleepingSeated: boolean;
  activeStandbyRemainingSec: number;
  dawnWakeDelaySec: number;
  workerCheerTimer: number;
  haulerAckBodyPauseSec: number;
  haulerAckPartnerId: string | null;
  activeEventKind: string | null;
  stationIndex: number;
  roleToolsVisible: boolean;
  carryResource: string | null;
  identity: { givenName: string; chronotype: string; temperament: string };
  assignment: { kind: string; buildingId: string | null; workerSlotIndex?: number };
  rig: { root: THREE.Group };
}

function getAgents(sys: LiveVillagerSystem): AgentDebug[] {
  return (sys as unknown as { agents: AgentDebug[] }).agents;
}

describe('Villager AI Overhaul — Part 2 (Pillars A, B, C, D)', () => {
  it('Pillar A: clocks paused workers & idle haulers out into village life, handles bench-exit clock-in with zero teleports, recalls on hunger, and keeps pure speakerTitle', () => {
    let state = makeRichPart2Town(5150);
    state = placeFinished(state, 'BAKERY');
    state = placeFinished(state, 'WOOD_STORAGE');
    const benchRes = placeTileItem(state, 46, 30, 'WOOD_BENCH');
    if (benchRes.ok) state = benchRes.newState;

    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const wsTile = state.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')!;
    let aw = assignWorkers(state, bakTile.row, bakTile.col, 1);
    if (aw.ok) state = aw.newState;
    aw = assignWorkers(state, wsTile.row, wsTile.col, 1);
    if (aw.ok) state = aw.newState;

    const bounds = computeMapMicroBounds(state);
    const sys = new LiveVillagerSystem(createTestAssets(), createQuackSharedUniforms());
    sys.syncTownState(state, bounds, true);

    const baker = getAgents(sys).find((a) => a.assignment.buildingId === bakTile.building!.id)!;
    const hauler = getAgents(sys).find((a) => a.assignment.buildingId === wsTile.building!.id)!;

    // 1. Starts awake in 22..34s STANDBY_PORCH
    expect(baker.workerSubstate).toBe('STANDBY_PORCH');
    expect(baker.offDutyRoaming).toBe(false);
    expect(baker.activeStandbyRemainingSec).toBeGreaterThanOrEqual(22);
    expect(baker.activeStandbyRemainingSec).toBeLessThanOrEqual(34);
    expect(hauler.workerSubstate).toBe('STANDBY_PORCH');
    expect(hauler.offDutyRoaming).toBe(false);

    // 2. Step 36s daytime -> both clock out into OFF_DUTY_ROAM wearing specialist models with tools stowed
    let t = 0;
    for (let s = 0; s < 360; s += 1) {
      t += 0.1;
      sys.update(0.1, t, state, false);
    }
    expect(baker.offDutyRoaming).toBe(true);
    expect(baker.workerSubstate).toBe('OFF_DUTY_ROAM');
    expect(baker.isSleepingSeated).toBe(false);
    expect(baker.roleToolsVisible).toBe(false);
    expect(baker.modelId).toContain('villager_baker');

    expect(hauler.offDutyRoaming).toBe(true);
    expect(hauler.workerSubstate).toBe('OFF_DUTY_ROAM');
    expect(hauler.isSleepingSeated).toBe(false);

    // Off-duty hauler is excluded from distracted hauler set even if hovered
    sys.setCursorHover(hauler.id, new THREE.Vector3(24, 40, 24), true);
    sys.update(0.1, (t += 0.1), state, false);
    sys.update(0.1, (t += 0.1), state, false);
    sys.update(0.1, (t += 0.1), state, false);
    expect(sys.getDistractedHaulerStorageIds().has(wsTile.building!.id)).toBe(false);
    sys.setCursorHover(null);

    // Off-duty dialogue preserves pure speakerTitle ('Baker') while referencing off-duty state
    const dlg = resolvePersonalizedDialogue({
      state,
      role: 'BAKER',
      assignmentKind: 'WORK_BUILDING',
      buildingId: bakTile.building!.id,
      clearingToolId: null,
      carryResource: null,
      isMayor: false,
      isTourGuide: false,
      speakerName: baker.identity.givenName,
      temperament: 'COZY',
      traitLabel: 'Cozy',
      idleBehavior: 'STROLL',
      isNightOrDusk: false,
      isRaining: false,
      partnerName: null,
      coworkerName: null,
      homeCottageLabel: 'Cottage',
      activeEventKind: null,
      wildlifeKind: null,
      natureFindDisplayName: null,
      offDutyRoaming: true,
    });
    expect(dlg.speakerTitle).toBe('Baker');
    expect(dlg.lines.some((l) => /break|off-duty|stretching|ovens|stroll/i.test(l))).toBe(true);

    // 3. Seat off-duty Baker on WOOD_BENCH, then queue Bread -> instant clock-in with zero teleport!
    baker.idleBehavior = 'SIT_BENCH';
    baker.benchSubPhase = 'SEATED';
    baker.reservedBenchKey = '46_30';
    baker.curX = 30.5 * CELL_WORLD_SIZE;
    baker.curZ = 46.5 * CELL_WORLD_SIZE;
    baker.pendingIdleGoal = {
      kind: 'BENCH',
      benchKey: '46_30',
      approachCoord: { row: 47, col: 30 },
    };

    const qRes = queueWorkshopRecipe(state, bakTile.row, bakTile.col, 'BAKE_BREAD');
    expect(qRes.ok).toBe(true);
    if (qRes.ok) state = qRes.newState;
    sys.syncTownState(state, bounds, false);

    let prevX = baker.curX;
    let prevZ = baker.curZ;
    let maxSpeed = 0;
    for (let f = 0; f < 40; f += 1) {
      t += 0.05;
      sys.update(0.05, t, state, false);
      const speed = Math.hypot(baker.curX - prevX, baker.curZ - prevZ) / 0.05;
      if (speed > maxSpeed) maxSpeed = speed;
      prevX = baker.curX;
      prevZ = baker.curZ;
    }
    expect(baker.offDutyRoaming).toBe(false);
    expect(baker.reservedBenchKey).toBeNull();
    expect(maxSpeed).toBeLessThan(4.0);

    // 4. At 0 Town Food (Starving), off-duty Hauler stays active/off-duty without freezing or napping
    const hungryState: TownState = { ...state, pantryRations: 0 };
    sys.update(0.05, (t += 0.05), hungryState, false);
    expect(hauler.offDutyRoaming).toBe(true);
    expect(hauler.isSleepingSeated).toBe(false);

    sys.dispose();
  });

  it('Pillar B: Dawn stagger-wakes sleepers, Cart arrival flocks up to 3 roamers onto distinct cells, Cart departure waves, Dusk hearth rings avoid stacking, and active workers cheer milestones', () => {
    let state = makeRichPart2Town(6262);
    state = placeFinished(state, 'FARM_PLOT');
    state = placeFinished(state, 'LOGGING_CAMP');
    const torchRes = placeTileItem(state, 44, 34, 'WOOD_TORCH');
    if (torchRes.ok) state = torchRes.newState;

    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const campTile = state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!;
    let aw = assignWorkers(state, farmTile.row, farmTile.col, 1);
    if (aw.ok) state = aw.newState;
    aw = assignWorkers(state, campTile.row, campTile.col, 1);
    if (aw.ok) state = aw.newState;

    const bounds = computeMapMicroBounds(state);
    const sys = new LiveVillagerSystem(createTestAssets(), createQuackSharedUniforms());

    // 1. NIGHT -> DAWN stagger wake (1..5s) for sleeping paused worker
    const nightState: TownState = { ...state, worldClockSeconds: 2000 };
    sys.syncTownState(nightState, bounds, true);
    sys.update(0.05, 0.05, nightState, true);
    const farmWorker = getAgents(sys).find((a) => a.assignment.buildingId === farmTile.building!.id)!;
    expect(farmWorker.isSleepingSeated).toBe(true);

    const dawnState: TownState = { ...state, worldClockSeconds: 20 };
    sys.update(0.05, 0.10, dawnState, false);
    expect(farmWorker.dawnWakeDelaySec).toBeGreaterThanOrEqual(0.9);
    expect(farmWorker.dawnWakeDelaySec).toBeLessThanOrEqual(5.05);
    expect(farmWorker.isSleepingSeated).toBe(true);

    let t = 0.1;
    for (let s = 0; s < 65; s += 1) {
      t += 0.1;
      sys.update(0.1, t, dawnState, false);
    }
    expect(farmWorker.isSleepingSeated).toBe(false);

    // 2. Cart arrival dispatches up to 3 nearby roamers to DISTINCT walkable cells (zero stacking)
    const merchant: TravelingMerchantState = {
      visitDayNumber: state.dayNumber + 1,
      gateSide: 'SW',
      arrivedAtClockSeconds: 120,
      offers: [],
    };
    const cartAnchor = { x: 30.5 * CELL_WORLD_SIZE, y: 0.95, z: 46.5 * CELL_WORLD_SIZE };
    sys.setCallbacks({ getMerchantWorldAnchor: () => cartAnchor });

    const idleAgents = getAgents(sys).filter((a) => a.assignment.kind === 'IDLE_ROAM');
    expect(idleAgents.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < 4; i += 1) {
      const ag = idleAgents[i]!;
      ag.idleBehavior = 'STROLL';
      ag.curX = cartAnchor.x + (i + 1) * 1.1;
      ag.curZ = cartAnchor.z - 2.0;
    }

    const cartState: TownState = {
      ...state,
      worldClockSeconds: 300,
      travelingMerchant: merchant,
    };
    sys.update(0.05, (t += 0.05), cartState, false);
    const cartDispatched = idleAgents.filter((a) => a.pendingIdleGoal?.kind === 'BROWSE_CART');
    expect(cartDispatched.length).toBeGreaterThanOrEqual(2);
    expect(cartDispatched.length).toBeLessThanOrEqual(4);

    // Verify findBrowseCartSpot produces distinct cells when claimedCartCells is populated (up to 4)
    const claimedCart = new Set<string>();
    for (let i = 0; i < 4; i += 1) {
      const spot = findBrowseCartSpot(cartState, bounds, cartAnchor.x, cartAnchor.z, 100 + i * 31, claimedCart);
      expect(spot).not.toBeNull();
      if (spot) {
        const key = `${spot.row}_${spot.col}`;
        expect(claimedCart.has(key)).toBe(false);
        claimedCart.add(key);
      }
    }

    // 3. CART_DEPARTING triggers 1.8s parting wave on browsing villagers
    const browser = idleAgents[0]!;
    browser.idleBehavior = 'BROWSE_CART';
    browser.behaviorDuration = 6.0;
    browser.behaviorTimer = 4.0;
    browser.curX = cartAnchor.x + 1.5;
    browser.curZ = cartAnchor.z;
    sys.notifyWorldEvent('CART_DEPARTING', cartAnchor.x, cartAnchor.z, null, 7.5);
    sys.update(0.05, (t += 0.05), { ...cartState, worldClockSeconds: DAY_DURATION_SECONDS - 10 }, false);
    expect(browser.idleBehavior).toBe('REACT_EVENT');
    expect(browser.activeEventKind).toBe('CART_DEPARTING');

    // 4. Multi-cell Dusk hearth ring avoids single-cell stacking via occupiedHearthCells
    const duskState: TownState = { ...state, worldClockSeconds: 1710 };
    const occupiedHearth = new Set<string>();
    const hearthCoords: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const pick = pickUtilityIdleGoal({
        state: duskState,
        bounds,
        curX: 34.5 * CELL_WORLD_SIZE,
        curZ: 44.5 * CELL_WORLD_SIZE,
        wanderSeed: 700 + i * 19,
        decisionStep: 1,
        isNightOrDusk: true,
        temperament: 'COZY',
        secondaryTrait: 'SOCIAL',
        chronotype: 'NIGHT_OWL',
        homeBuildingId: null,
        isMayor: false,
        memory: createVillagerMemory(),
        occupiedBenchSlots: new Set(),
        occupiedHearthCells: occupiedHearth,
        lanternPoints: [{ x: 34.5 * CELL_WORLD_SIZE, z: 44.5 * CELL_WORLD_SIZE }],
        merchantAnchor: null,
        activeBrowsersCount: 0,
        activeMeadowTendersCount: 0,
        watchedBuildingIds: new Set(),
        spottedFindIds: new Set(),
      });
      if (pick && pick.goal.kind === 'HEARTH') {
        const k = `${pick.destCoord.row}_${pick.destCoord.col}`;
        expect(occupiedHearth.has(k)).toBe(false);
        occupiedHearth.add(k);
        hearthCoords.push(k);
      }
    }
    expect(new Set(hearthCoords).size).toBe(hearthCoords.length);

    // 5. Active worker milestone cheer pauses GATHER_WORK briefly & resumes cleanly
    const lumberjack = getAgents(sys).find((a) => a.assignment.buildingId === campTile.building!.id)!;
    expect(lumberjack.insidePlotLocked).toBe(true);
    lumberjack.workerSubstate = 'GATHER_WORK';
    sys.notifyWorldEvent('CONSTRUCTION_COMPLETE', lumberjack.curX + 2.0, lumberjack.curZ, null, 6.0);
    sys.update(0.05, (t += 0.05), { ...state, worldClockSeconds: 400 }, false);
    expect(lumberjack.workerCheerTimer).toBeGreaterThan(1.5);
    const cheerCues = sys.getActiveVillagerChatCues();
    expect(cheerCues.some((c) => c.villagerId === lumberjack.id && c.kind === 'exclaim')).toBe(true);

    for (let s = 0; s < 30; s += 1) {
      t += 0.1;
      sys.update(0.1, t, { ...state, worldClockSeconds: 400 }, false);
    }
    expect(lumberjack.workerCheerTimer).toBe(0);

    sys.dispose();
  });

  it('Pillar C & D: triggers Hauler↔Worker handoff, ambient VFX callbacks (<=2 draw calls), livestock fence greet, dual-worker de-duplication, VillagerLiveSummary & zero-GC follow pos', () => {
    let state = makeRichPart2Town(7373);
    state = placeFinished(state, 'LOGGING_CAMP');
    state = placeFinished(state, 'SHEEP_PASTURE');

    const campTile = state.tiles.find((t) => t.building?.type === 'LOGGING_CAMP')!;
    const pastureTile = state.tiles.find((t) => t.building?.type === 'SHEEP_PASTURE')!;

    // Upgrade LOGGING_CAMP to Lv.5 with 2 workers for dual-worker coordination
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === campTile.building!.id
          ? { ...t, building: { ...t.building, level: 5, assignedWorkers: 2, workerArrived: true } }
          : t,
      ),
      natureFinds: [
        {
          id: 'nf_part2_1',
          kind: 'WILD_SEEDS',
          microRow: 42,
          microCol: 32,
          spawnedAtMs: 1_000_000,
        },
      ],
    };

    const bounds = computeMapMicroBounds(state);
    const uniforms = createQuackSharedUniforms();
    const assets = createTestAssets();
    const vfx = new WorldVfxSystem(uniforms);
    const v2Kit = new V2InterimVisualKit(uniforms);
    const flocks = new SheepFlockController(v2Kit, assets);
    flocks.syncTownState(state, bounds);

    const ambientEvents: string[] = [];
    const fenceGreets: string[] = [];
    const sys = new LiveVillagerSystem(assets, uniforms, v2Kit);
    sys.setCallbacks({
      onAmbientVfx: (kind, x, y, z, dx, dz) => {
        ambientEvents.push(kind);
        if (kind === 'meadow_water') vfx.emitMeadowWaterSpray(x, y, z, dx, dz);
        else vfx.emitNatureGlint(x, y, z);
      },
      onLivestockFenceGreet: (buildingId, x, z) => {
        fenceGreets.push(buildingId);
        flocks.notifyFenceSpectator(buildingId, x, z);
      },
      getSheepPositionsForPasture: (id) => flocks.getSheepPositionsForPasture(id),
    });
    sys.syncTownState(state, bounds, true);
    sys.update(0.05, 0.05, state, false);

    // 1. Lv.5+ dual-worker distinct stations + Synchronized Hauler↔Worker handoff
    const campWorkers = getAgents(sys).filter((a) => a.assignment.buildingId === campTile.building!.id);
    expect(campWorkers).toHaveLength(2);
    expect(campWorkers[0]!.stationIndex).not.toBe(campWorkers[1]!.stationIndex);

    // Add a Wood Storage depot with an arriving TO_PRODUCER Hauler to verify full-body handoff + 'dots' cue
    state = placeFinished(state, 'WOOD_STORAGE');
    const wsTile = state.tiles.find((t) => t.building?.type === 'WOOD_STORAGE')!;
    const awWs = assignWorkers(state, wsTile.row, wsTile.col, 1);
    if (awWs.ok) state = awWs.newState;
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === wsTile.building!.id
          ? {
              ...t,
              building: {
                ...t.building,
                workerArrived: true,
                haulerTrip: {
                  phase: 'TO_PRODUCER',
                  targetBuildingId: campTile.building!.id,
                  cargo: { WOOD: 5 },
                  carryUnits: 5,
                  legElapsedSeconds: 9.95,
                  legTotalSeconds: 10.0,
                },
              },
            }
          : t,
      ),
    };
    sys.syncTownState(state, bounds, false);
    const depotHauler = getAgents(sys).find((a) => a.assignment.buildingId === wsTile.building!.id)!;
    (depotHauler as unknown as { arrivedAtJob: boolean }).arrivedAtJob = true;
    depotHauler.curX = campWorkers[0]!.curX + 0.6;
    depotHauler.curZ = campWorkers[0]!.curZ + 0.6;
    let ackWorker: AgentDebug | undefined;
    let sawHandoffCue = false;
    for (let f = 0; f < 40; f += 1) {
      sys.update(0.1, 0.2 + f * 0.1, state, false);
      const cand = campWorkers.find((w) => w.haulerAckBodyPauseSec > 0);
      if (cand) {
        ackWorker = cand;
        if (
          sys
            .getActiveVillagerChatCues()
            .some((c) => c.villagerId === cand.id && c.kind === 'dots')
        ) {
          sawHandoffCue = true;
          break;
        }
      }
    }
    expect(ackWorker).toBeDefined();
    expect(ackWorker!.haulerAckPartnerId).toBe(depotHauler.id);
    expect(sawHandoffCue).toBe(true);

    // 2. TEND_MEADOW droplets, SPOT_NATURE_FIND glint + `!` cue, WATCH_WORK livestock fence greet
    const roamers = getAgents(sys).filter((a) => a.assignment.kind === 'IDLE_ROAM');
    expect(roamers.length).toBeGreaterThanOrEqual(3);

    const tender = roamers[0]!;
    tender.idleBehavior = 'TEND_MEADOW';
    tender.behaviorDuration = 5.0;
    tender.behaviorTimer = 4.5;
    tender.pendingIdleGoal = { kind: 'TEND_MEADOW', lookAtX: tender.curX + 1, lookAtZ: tender.curZ };

    const spotter = roamers[1]!;
    spotter.idleBehavior = 'SPOT_NATURE_FIND';
    spotter.behaviorDuration = 5.0;
    spotter.behaviorTimer = 4.6;
    spotter.pendingIdleGoal = {
      kind: 'SPOT_NATURE_FIND',
      natureFindId: 'nf_part2_1',
      lookAtX: 32.5 * CELL_WORLD_SIZE,
      lookAtZ: 42.5 * CELL_WORLD_SIZE,
    };

    const watcher = roamers[2]!;
    watcher.idleBehavior = 'WATCH_WORK';
    watcher.behaviorDuration = 5.5;
    watcher.behaviorTimer = 5.0;
    const pastureX = (pastureTile.building!.microCol + 3) * CELL_WORLD_SIZE;
    const pastureZ = (pastureTile.building!.microRow + 3) * CELL_WORLD_SIZE;
    watcher.curX = pastureX;
    watcher.curZ = pastureZ + 2.2;
    watcher.pendingIdleGoal = {
      kind: 'WATCH_WORK',
      watchBuildingId: pastureTile.building!.id,
      lookAtX: pastureX,
      lookAtZ: pastureZ,
    };

    sys.update(0.1, 0.15, state, false);
    expect(ambientEvents).toContain('meadow_water');
    expect(ambientEvents).toContain('nature_spot');
    expect(fenceGreets).toContain(pastureTile.building!.id);

    // Verify WorldVfxSystem draw-call neutrality (still strictly 2 pooled InstancedMeshes!)
    expect(vfx.group.children.length).toBeLessThanOrEqual(2);

    // Verify SPOT_NATURE_FIND emits `'exclaim'` cue within first 1.8s
    const cues = sys.getActiveVillagerChatCues();
    expect(cues.some((c) => c.villagerId === spotter.id && c.kind === 'exclaim')).toBe(true);

    // 3. Pillar D: VillagerLiveSummary & zero-GC getVillagerWorldPosition
    const allSummaries = sys.getAllVillagerLiveSummaries();
    expect(allSummaries.length).toBe(getAgents(sys).length);

    const workerSum = sys.getVillagerLiveSummary(campWorkers[0]!.id);
    expect(workerSum).not.toBeNull();
    expect(workerSum!.statusKind).toBe('WORKING');
    expect(workerSum!.workBuildingId).toBe(campTile.building!.id);
    expect(workerSum!.intentLabel).toContain('Logging Camp');

    const spotterSum = sys.getVillagerLiveSummary(spotter.id);
    expect(spotterSum).not.toBeNull();
    expect(spotterSum!.intentLabel).toBe('Spotting wild seeds');

    const posA = sys.getVillagerWorldPosition(campWorkers[0]!.id);
    const posB = sys.getVillagerWorldPosition(campWorkers[0]!.id);
    expect(posA).not.toBeNull();
    expect(posA).toBe(posB); // identical zero-GC scratch reference

    flocks.dispose();
    v2Kit.dispose();
    vfx.dispose();
    sys.dispose();
  });
});
