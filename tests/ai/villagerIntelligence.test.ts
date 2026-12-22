import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CELL_WORLD_SIZE,
  applyDevFinishTimers,
  assignWorkers,
  computeMapMicroBounds,
  confirmBuildPlacement,
  createStarterLivestockPen,
  generateInitialTownState,
  placeTileItem,
  plantFarmBed,
  queueWorkshopRecipe,
  upgradeBuilding,
  type PlacedBuilding,
  type StorableItemId,
  type TownState,
  type TravelingMerchantState,
} from '../../src/core';
import {
  IDLE_TOWNSFOLK_MODEL_VARIANTS,
  LiveVillagerSystem,
  classifyCarryHoldStyle,
  resolveIdleTownsfolkModelId,
  type IdleBehavior,
  type VillagerWorkVfxKind,
  type WorkerSubstate,
} from '../../src/ai/villagerSystem';
import {
  resolvePersonalizedDialogue,
  type DialogueTemperament,
} from '../../src/ai/villagerDialogue';
import type { PoseChannels } from '../../src/ai/poseBlender';
import type { AssetRegistry } from '../../src/render/assetRegistry';
import { createQuackSharedUniforms } from '../../src/render/quackShader';

interface MockRegistryOptions {
  readonly includeCarrySocket?: boolean;
  readonly builderHasBuiltInHammer?: boolean;
}

function make12NodeVillagerRig(
  modelId: string,
  options?: MockRegistryOptions,
): THREE.Group {
  const withCarrySocket = options?.includeCarrySocket ?? true;
  const builderHasHammer = options?.builderHasBuiltInHammer ?? true;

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

  if (withCarrySocket) {
    const carrySocket = new THREE.Group();
    carrySocket.name = 'Carry_Socket';
    carrySocket.position.set(0, 0.22, 0.24);
    body.add(carrySocket);
  }

  const armL = new THREE.Group();
  armL.name = 'Arm_L';
  armL.position.set(0.215, 0.40, 0);
  body.add(armL);

  const forearmL = new THREE.Group();
  forearmL.name = 'Forearm_L';
  forearmL.position.set(0, -0.18, 0);
  armL.add(forearmL);

  const armR = new THREE.Group();
  armR.name = 'Arm_R';
  armR.position.set(-0.215, 0.40, 0);
  body.add(armR);

  const forearmR = new THREE.Group();
  forearmR.name = 'Forearm_R';
  forearmR.position.set(0, -0.18, 0);
  armR.add(forearmR);

  const toolSocket = new THREE.Group();
  toolSocket.name = 'Tool_Socket';
  toolSocket.position.set(0, -0.175, 0.02);
  forearmR.add(toolSocket);

  const propByModel: Record<string, string> = {
    villager_farmer: 'Prop_Pitchfork',
    villager_baker: 'Prop_BakerPeel',
    villager_lumberjack: 'Prop_FellingAxe',
    villager_miner: 'Prop_Pickaxe',
    villager_shepherd: 'Prop_Crook',
    villager_rancher: 'Prop_FeedScoop',
    villager_sawyer: 'Prop_Handsaw',
    villager_stonemason: 'Prop_Mallet',
    villager_miller: 'Prop_GrainScoop',
    villager_cook: 'Prop_CookFork',
    villager_dairyman: 'Prop_ChurnPaddle',
    villager_weaver: 'Prop_WeaverShuttle',
    villager_builder: builderHasHammer ? 'Prop_Hammer' : 'Prop_Handsaw',
  };

  const builtInPropName = propByModel[modelId];
  if (builtInPropName) {
    const prop = new THREE.Group();
    prop.name = builtInPropName;
    toolSocket.add(prop);
  }
  if (modelId === 'villager_stonemason') {
    const chisel = new THREE.Group();
    chisel.name = 'Prop_Chisel';
    forearmL.add(chisel);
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

function createIntelligenceTestAssets(options?: MockRegistryOptions): {
  readonly assets: AssetRegistry;
  readonly instantiatedIds: string[];
} {
  const instantiatedIds: string[] = [];
  const assets = {
    hasTemplate: () => true,
    instantiate: (id: string) => {
      instantiatedIds.push(id);
      if (id.startsWith('villager_')) {
        return make12NodeVillagerRig(id, options);
      }
      const g = new THREE.Group();
      g.name = id;
      return g;
    },
  } as unknown as AssetRegistry;
  return { assets, instantiatedIds };
}

function makeRichTestTown(thLevel = 4, extraCottages = 2): TownState {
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
      WOVEN_CLOTH: 80_000,
      WOOD_CRATE: 10_000,
      WOOL_SWEATER: 10_000,
      FRONTIER_CLOAK: 10_000,
      MILLSTONE: 10_000,
      TIMBER_CHAIR: 10_000,
      WAGON_WHEEL: 10_000,
      GARDEN_STATUE: 10_000,
      EGG: 10_000,
      CARROT_CAKE: 10_000,
      CHEESE: 10_000,
      SMOKED_FISH: 10_000,
      BEEF_STEW: 10_000,
      PUMPKIN_PIE: 10_000,
      SMOKED_HAM: 10_000,
      HEARTY_POT_PIE: 10_000,
      GRAND_FEAST: 10_000,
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

  for (let e = 0; e < extraCottages; e += 1) {
    const extra = confirmBuildPlacement(state, 'COTTAGE', 30, 50 + e * 10);
    if (extra.ok) {
      state = finishBuilds(extra.newState);
    }
  }

  return state;
}

function collectNamedProps(root: THREE.Object3D): { name: string; visible: boolean }[] {
  const out: { name: string; visible: boolean }[] = [];
  root.traverse((obj) => {
    if (obj.name.startsWith('Prop_')) {
      out.push({ name: obj.name, visible: obj.visible });
    }
  });
  return out;
}

interface DebugAgent {
  id: string;
  isMayor: boolean;
  role: string;
  modelId: string;
  personalScale: number;
  strideCadenceFactor: number;
  wanderSeed: number;
  curX: number;
  curZ: number;
  facingY: number;
  curSpeed: number;
  arrivedAtJob: boolean;
  insidePlotLocked: boolean;
  movingToStation: boolean;
  stationIndex: number;
  stationDwellTimer: number;
  workerSubstate: WorkerSubstate;
  roleToolsVisible: boolean;
  equippedToolId: string | null;
  equippedToolMesh: THREE.Group | null;
  carryResource: StorableItemId | null;
  carryMesh: THREE.Group | null;
  rig: {
    root: THREE.Group;
    carrySocket: THREE.Object3D | null;
    body: { obj: THREE.Object3D } | null;
  };
  poseBlender: {
    current: PoseChannels;
    target: PoseChannels;
  };
  assignment: {
    kind: string;
    buildingId: string | null;
  };
  idleBehavior: IdleBehavior;
  behaviorTimer: number;
  behaviorDuration: number;
  pendingIdleGoal: {
    kind: string;
    lookAtX?: number;
    lookAtZ?: number;
    watchBuildingId?: string;
  } | null;
  chatPartnerId: string | null;
  chatLead: boolean;
  chatCooldown: number;
  chatTurnDuration: number;
  chatSpotX: number;
  chatSpotZ: number;
  yieldTimer: number;
  yieldCooldown: number;
  yieldLookAgentId: string | null;
  yieldTargetX: number;
  yieldTargetZ: number;
  hasAttentionTarget: boolean;
  waypoints: { x: number; z: number }[];
  waypointCursor: number;
}

describe('Perceived-Intelligence Villager AI, Attention, Social Life & Choreography', () => {
  it('assigns diverse 4-variant townsfolk models, personal micro-variation, and dedicated villager_builder carpenter attire + hammer fallback', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets } = createIntelligenceTestAssets({ builderHasBuiltInHammer: true });
    const villagers = new LiveVillagerSystem(assets, uniforms, null);

    let state = makeRichTestTown(4, 3);
    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);

    const internal = villagers as unknown as { agents: DebugAgent[] };
    const mayorAgents = internal.agents.filter((a) => a.isMayor);
    expect(mayorAgents).toHaveLength(1);
    expect(mayorAgents[0]!.modelId).toBe('villager_mayor');

    const idleAgents = internal.agents.filter(
      (a) => a.assignment.kind === 'IDLE_ROAM' && !a.isMayor,
    );
    expect(idleAgents.length).toBeGreaterThanOrEqual(7);

    const seenVariants = new Set<string>();
    const seenScales = new Set<string>();
    const seenCadences = new Set<string>();

    for (const ag of idleAgents) {
      expect(IDLE_TOWNSFOLK_MODEL_VARIANTS).toContain(ag.modelId);
      expect(ag.modelId).toBe(resolveIdleTownsfolkModelId(ag.wanderSeed));
      seenVariants.add(ag.modelId);

      expect(ag.personalScale).toBeGreaterThanOrEqual(0.96);
      expect(ag.personalScale).toBeLessThanOrEqual(1.04);
      expect(ag.rig.root.scale.x).toBeCloseTo(ag.personalScale, 5);
      seenScales.add(ag.personalScale.toFixed(4));

      expect(ag.strideCadenceFactor).toBeGreaterThanOrEqual(0.94);
      expect(ag.strideCadenceFactor).toBeLessThanOrEqual(1.06);
      seenCadences.add(ag.strideCadenceFactor.toFixed(4));
    }

    // All 4 townsfolk variants appear across the village population
    expect(seenVariants.size).toBe(4);
    expect(seenScales.size).toBeGreaterThan(3);
    expect(seenCadences.size).toBeGreaterThan(3);

    // Move Mayor far from (46, 22) so a regular townsfolk adopts `villager_builder` with built-in Prop_Hammer
    mayorAgents[0]!.curX = 2.0;
    mayorAgents[0]!.curZ = 2.0;
    const buildRes = confirmBuildPlacement(state, 'BAKERY', 46, 22);
    expect(buildRes.ok).toBe(true);
    if (buildRes.ok) state = buildRes.newState;
    villagers.syncTownState(state, bounds, false);

    const builder = internal.agents.find((a) => a.assignment.kind === 'BUILD_CONSTRUCTION')!;
    expect(builder).toBeDefined();
    expect(builder.modelId).toBe('villager_builder');
    expect(builder.equippedToolId).toBeNull();
    expect(collectNamedProps(builder.rig.root)).toEqual([{ name: 'Prop_Hammer', visible: true }]);

    villagers.dispose();

    // Verify fallback rig (where villager_builder falls back to villager_sawyer with Prop_Handsaw):
    // hides Prop_Handsaw and equips swappable `tool_hammer`!
    const fallbackReg = createIntelligenceTestAssets({ builderHasBuiltInHammer: false });
    const fallbackVillagers = new LiveVillagerSystem(fallbackReg.assets, uniforms, null);
    fallbackVillagers.syncTownState(state, bounds, false);

    const fbInternal = fallbackVillagers as unknown as { agents: DebugAgent[] };
    const fbBuilder = fbInternal.agents.find((a) => a.assignment.kind === 'BUILD_CONSTRUCTION')!;
    expect(fbBuilder).toBeDefined();
    expect(fbBuilder.modelId).toBe('villager_builder');
    expect(fbBuilder.equippedToolId).toBe('tool_hammer');
    expect(fbBuilder.equippedToolMesh).not.toBeNull();
    expect(collectNamedProps(fbBuilder.rig.root)).toEqual([
      { name: 'Prop_Handsaw', visible: false },
    ]);

    fallbackVillagers.dispose();
  });

  it('parents carried loads to Carry_Socket at (0,0,0) when present vs Body (0, 0.25, 0.29) fallback and activates two-handed carry biomechanics', () => {
    expect(classifyCarryHoldStyle('WOOD')).toBe('log_shoulder');
    expect(classifyCarryHoldStyle('STONE')).toBe('log_shoulder');
    expect(classifyCarryHoldStyle('FLOUR')).toBe('sack');
    expect(classifyCarryHoldStyle('ANIMAL_FEED')).toBe('sack');
    expect(classifyCarryHoldStyle('WOOL')).toBe('sack');
    expect(classifyCarryHoldStyle('WHEAT')).toBe('sack');
    expect(classifyCarryHoldStyle('BREAD')).toBe('basket');
    expect(classifyCarryHoldStyle('EGG')).toBe('basket');
    expect(classifyCarryHoldStyle('CARROT')).toBe('basket');
    expect(classifyCarryHoldStyle('SMOKED_FISH')).toBe('basket');
    expect(classifyCarryHoldStyle('MILLED_LUMBER')).toBe('crate');
    expect(classifyCarryHoldStyle('CHEESE')).toBe('crate');
    expect(classifyCarryHoldStyle('WOVEN_CLOTH')).toBe('crate');

    let state = makeRichTestTown(4);
    const farmRes = confirmBuildPlacement(state, 'FARM_PLOT', 52, 20);
    expect(farmRes.ok).toBe(true);
    if (farmRes.ok) {
      const fin = applyDevFinishTimers(farmRes.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }
    const barnRes = confirmBuildPlacement(state, 'GRANARY_BARN', 52, 42);
    expect(barnRes.ok).toBe(true);
    if (barnRes.ok) {
      const fin = applyDevFinishTimers(barnRes.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }

    const barnTile = state.tiles.find((t) => t.building?.type === 'GRANARY_BARN')!;
    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const aw = assignWorkers(state, barnTile.row, barnTile.col, 1);
    expect(aw.ok).toBe(true);
    if (aw.ok) state = aw.newState;

    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === barnTile.building!.id
          ? {
              ...t,
              building: {
                ...t.building,
                haulerTrip: {
                  phase: 'TO_DROPOFF',
                  targetBuildingId: farmTile.building!.id,
                  cargo: { FLOUR: 4 },
                  carryUnits: 8,
                  legElapsedSeconds: 1.8,
                  legTotalSeconds: 9.0,
                } satisfies NonNullable<PlacedBuilding['haulerTrip']>,
              },
            }
          : t,
      ),
    };

    const bounds = computeMapMicroBounds(state);
    const uniforms = createQuackSharedUniforms();

    // 1. Modern rig WITH Carry_Socket -> parented to Carry_Socket at (0, 0, 0)
    const modernReg = createIntelligenceTestAssets({ includeCarrySocket: true });
    const modernVillagers = new LiveVillagerSystem(modernReg.assets, uniforms, null);
    modernVillagers.syncTownState(state, bounds, false);
    for (let f = 0; f < 25; f += 1) {
      modernVillagers.update(0.05, (f + 1) * 0.05, state, false);
    }

    const modernAgents = (modernVillagers as unknown as { agents: DebugAgent[] }).agents;
    const modernHauler = modernAgents.find((a) => a.assignment.kind === 'HAULER_STORAGE')!;
    expect(modernHauler.carryMesh).not.toBeNull();
    expect(modernHauler.rig.carrySocket).not.toBeNull();
    expect(modernHauler.carryMesh!.parent).toBe(modernHauler.rig.carrySocket);
    expect(modernHauler.carryMesh!.position.x).toBe(0);
    expect(modernHauler.carryMesh!.position.y).toBe(0);
    expect(modernHauler.carryMesh!.position.z).toBe(0);
    expect(modernHauler.poseBlender.target.armLPitch).toBeLessThan(-0.4);
    expect(modernHauler.poseBlender.target.armRPitch).toBeLessThan(-0.4);
    expect(modernHauler.poseBlender.current.armLPitch).toBeLessThan(-0.4);
    expect(modernHauler.poseBlender.current.armRPitch).toBeLessThan(-0.4);
    modernVillagers.dispose();

    // 2. Legacy rig WITHOUT Carry_Socket -> clean Body fallback at (0, 0.25, 0.29)
    const legacyReg = createIntelligenceTestAssets({ includeCarrySocket: false });
    const legacyVillagers = new LiveVillagerSystem(legacyReg.assets, uniforms, null);
    legacyVillagers.syncTownState(state, bounds, false);
    for (let f = 0; f < 25; f += 1) {
      legacyVillagers.update(0.05, (f + 1) * 0.05, state, false);
    }

    const legacyAgents = (legacyVillagers as unknown as { agents: DebugAgent[] }).agents;
    const legacyHauler = legacyAgents.find((a) => a.assignment.kind === 'HAULER_STORAGE')!;
    expect(legacyHauler.carryMesh).not.toBeNull();
    expect(legacyHauler.rig.carrySocket).toBeNull();
    expect(legacyHauler.carryMesh!.parent).toBe(legacyHauler.rig.body!.obj);
    expect(legacyHauler.carryMesh!.position.x).toBeCloseTo(0, 5);
    expect(legacyHauler.carryMesh!.position.y).toBeCloseTo(0.25, 5);
    expect(legacyHauler.carryMesh!.position.z).toBeCloseTo(0.29, 5);
    expect(legacyHauler.poseBlender.target.armLPitch).toBeLessThan(-0.4);
    expect(legacyHauler.poseBlender.target.armRPitch).toBeLessThan(-0.4);
    legacyVillagers.dispose();
  });

  it('equips tool_watering_can and hides Prop_Pitchfork during FARM_PLOT water_crops, then restores Prop_Pitchfork when switching to farm/harvest_crop', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets } = createIntelligenceTestAssets();
    const villagers = new LiveVillagerSystem(assets, uniforms, null);

    const impacts: VillagerWorkVfxKind[] = [];
    villagers.setCallbacks({
      onWorkImpact: (kind) => {
        impacts.push(kind);
      },
    });

    let state = makeRichTestTown(4);
    const wfPlace = confirmBuildPlacement(state, 'FARM_PLOT', 52, 20);
    expect(wfPlace.ok).toBe(true);
    if (wfPlace.ok) {
      const fin = applyDevFinishTimers(wfPlace.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }

    const wfTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const assignRes = assignWorkers(state, wfTile.row, wfTile.col, 1);
    expect(assignRes.ok).toBe(true);
    if (assignRes.ok) state = assignRes.newState;

    // Plant young wheat sprouts (elapsedSeconds = 0 -> progress = 0 < 0.36 -> 'water_crops')
    const plantRes = plantFarmBed(state, wfTile.row, wfTile.col, 0, 'SEED_WHEAT');
    expect(plantRes.ok).toBe(true);
    if (plantRes.ok) state = plantRes.newState;

    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);

    // Step into active GATHER_WORK on the young sprout bed
    for (let f = 0; f < 45; f += 1) {
      villagers.update(0.05, (f + 1) * 0.05, state, false);
    }

    const internal = villagers as unknown as { agents: DebugAgent[] };
    const farmer = internal.agents.find((a) => a.assignment.kind === 'WORK_BUILDING')!;
    expect(farmer).toBeDefined();
    expect(farmer.workerSubstate).toBe('GATHER_WORK');
    expect(farmer.equippedToolId).toBe('tool_watering_can');
    expect(farmer.equippedToolMesh).not.toBeNull();
    expect(farmer.roleToolsVisible).toBe(false);
    expect(collectNamedProps(farmer.rig.root)).toEqual([
      { name: 'Prop_Pitchfork', visible: false },
    ]);
    expect(impacts).toContain('water_splash');

    // Advance crop bed growth to mid-growth ('farm', progress = 0.55) -> unequip watering can & restore Prop_Pitchfork
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === wfTile.building!.id && t.building.cropBeds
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
    for (let f = 0; f < 10; f += 1) {
      villagers.update(0.05, 3.0 + f * 0.05, state, false);
    }

    expect(farmer.equippedToolId).toBeNull();
    expect(farmer.equippedToolMesh).toBeNull();
    expect(farmer.roleToolsVisible).toBe(true);
    expect(collectNamedProps(farmer.rig.root)).toEqual([
      { name: 'Prop_Pitchfork', visible: true },
    ]);

    // Advance crop bed growth to ripe ('harvest_crop', progress = 0.90) -> keeps watering can unequipped & emits harvest chaff
    impacts.length = 0;
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === wfTile.building!.id && t.building.cropBeds
          ? {
              ...t,
              building: {
                ...t.building,
                cropBeds: t.building.cropBeds.map((bed) =>
                  bed.bedIndex === 0
                    ? { ...bed, elapsedSeconds: bed.totalSeconds * 0.90 }
                    : bed,
                ),
              },
            }
          : t,
      ),
    };
    farmer.workPhaseClock = 0;
    farmer.lastImpactBeatIndex = -1;
    farmer.stationDwellTimer = 4.0;
    for (let f = 0; f < 40; f += 1) {
      villagers.update(0.05, 4.0 + f * 0.05, state, false);
    }
    expect(farmer.equippedToolId).toBeNull();
    expect(impacts).toContain('wheat_chaff');

    villagers.dispose();
  });

  it('cycles BUILD_CONSTRUCTION carpenter around multiple scaffold perimeter stations and plays the roof-framing inspection beat (lookPitch = -0.28)', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets } = createIntelligenceTestAssets({ builderHasBuiltInHammer: true });
    const villagers = new LiveVillagerSystem(assets, uniforms, null);

    const impacts: VillagerWorkVfxKind[] = [];
    villagers.setCallbacks({
      onWorkImpact: (kind) => {
        impacts.push(kind);
      },
    });

    let state = makeRichTestTown(4);
    // Place an under-construction Bakery in open meadow so all 4 perimeter sides are walkable
    const bakBuild = confirmBuildPlacement(state, 'BAKERY', 46, 26);
    expect(bakBuild.ok).toBe(true);
    if (bakBuild.ok) state = bakBuild.newState;

    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);

    const internal = villagers as unknown as { agents: DebugAgent[] };
    const builder = internal.agents.find((a) => a.assignment.kind === 'BUILD_CONSTRUCTION')!;
    expect(builder).toBeDefined();
    expect(builder.modelId).toBe('villager_builder');

    const visitedStations = new Set<number>();
    let sawRoofInspectionBeat = false;
    let sawMovingBetweenSides = false;

    // Step 16 seconds of construction (0.05s * 320 frames)
    for (let f = 0; f < 320; f += 1) {
      villagers.update(0.05, (f + 1) * 0.05, state, false);
      visitedStations.add(builder.stationIndex);
      if (builder.movingToStation) {
        sawMovingBetweenSides = true;
      }
      if (!builder.movingToStation && Math.abs(builder.poseBlender.target.lookPitch - -0.28) < 1e-4) {
        sawRoofInspectionBeat = true;
      }
    }

    expect(impacts).toContain('wood_chips');
    expect(sawRoofInspectionBeat).toBe(true);
    expect(sawMovingBetweenSides).toBe(true);
    expect(visitedStations.size).toBeGreaterThanOrEqual(2);

    villagers.dispose();
  });

  it('triggers courteous road yielding to approaching laden haulers, turn-taking Speaker/Listener CHAT poses, and daytime BROWSE_CART behavior', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets } = createIntelligenceTestAssets();
    const villagers = new LiveVillagerSystem(assets, uniforms, null);

    let state = makeRichTestTown(4, 2);
    const farmRes = confirmBuildPlacement(state, 'FARM_PLOT', 52, 20);
    expect(farmRes.ok).toBe(true);
    if (farmRes.ok) {
      const fin = applyDevFinishTimers(farmRes.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }
    const barnRes = confirmBuildPlacement(state, 'GRANARY_BARN', 52, 44);
    expect(barnRes.ok).toBe(true);
    if (barnRes.ok) {
      const fin = applyDevFinishTimers(barnRes.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }

    for (let col = 20; col <= 48; col += 2) {
      const pr = placeTileItem(state, 50, col, 'COBBLE_PATH');
      if (pr.ok) state = pr.newState;
    }

    const barnTile = state.tiles.find((t) => t.building?.type === 'GRANARY_BARN')!;
    const farmTile = state.tiles.find((t) => t.building?.type === 'FARM_PLOT')!;
    const aw = assignWorkers(state, barnTile.row, barnTile.col, 1);
    expect(aw.ok).toBe(true);
    if (aw.ok) state = aw.newState;

    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === barnTile.building!.id
          ? {
              ...t,
              building: {
                ...t.building,
                haulerTrip: {
                  phase: 'TO_DROPOFF',
                  targetBuildingId: farmTile.building!.id,
                  cargo: { WHEAT: 6 },
                  carryUnits: 6,
                  legElapsedSeconds: 2.0,
                  legTotalSeconds: 10.0,
                } satisfies NonNullable<PlacedBuilding['haulerTrip']>,
              },
            }
          : t,
      ),
    };

    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);
    villagers.update(0.05, 0.05, state, false);

    const internal = villagers as unknown as { agents: DebugAgent[] };
    const hauler = internal.agents.find((a) => a.assignment.kind === 'HAULER_STORAGE')!;
    const idleList = internal.agents.filter((a) => a.assignment.kind === 'IDLE_ROAM');
    expect(hauler).toBeDefined();
    expect(idleList.length).toBeGreaterThanOrEqual(4);

    // --- A. Courteous Road Right-of-Way Yielding ---
    // Step 2 frames so hauler has active velocity > 0.45 along road
    villagers.update(0.05, 0.10, state, false);
    villagers.update(0.05, 0.15, state, false);
    expect(hauler.curSpeed).toBeGreaterThan(0.45);

    const stroller = idleList[0]!;
    for (const otherIdle of idleList) {
      otherIdle.chatCooldown = 30;
    }

    const hDirX = Math.sin(hauler.facingY);
    const hDirZ = Math.cos(hauler.facingY);
    const startStrollX = hauler.curX + hDirX * 1.15;
    const startStrollZ = hauler.curZ + hDirZ * 1.15;

    stroller.idleBehavior = 'STROLL';
    stroller.curX = startStrollX;
    stroller.curZ = startStrollZ;
    stroller.facingY = Math.atan2(-hDirX, -hDirZ);
    stroller.curSpeed = 1.25;
    stroller.yieldTimer = 0;
    stroller.yieldCooldown = 0;
    stroller.waypoints = [{ x: hauler.curX - hDirX * 2.0, z: hauler.curZ - hDirZ * 2.0 }];
    stroller.waypointCursor = 0;

    villagers.update(0.05, 0.25, state, false);

    expect(stroller.yieldTimer).toBeGreaterThan(0.8);
    expect(stroller.yieldLookAgentId).toBe(hauler.id);
    // Lateral sidestep target is 0.18-0.26u perpendicular to hauler travel direction
    const lateralTargetOffset = Math.hypot(
      stroller.yieldTargetX - startStrollX,
      stroller.yieldTargetZ - startStrollZ,
    );
    expect(lateralTargetOffset).toBeGreaterThanOrEqual(0.17);
    expect(lateralTargetOffset).toBeLessThanOrEqual(0.27);

    for (let f = 0; f < 6; f += 1) {
      villagers.update(0.05, 0.30 + f * 0.05, state, false);
    }
    // Locomotion speed decayed & Head attention actively tracks passing hauler
    expect(stroller.curSpeed).toBeLessThan(0.35);
    expect(stroller.hasAttentionTarget).toBe(true);

    // --- B. Turn-Taking Speaker vs Listener CHAT Pose Differentiation ---
    const speakerA = idleList[1]!;
    const listenerB = idleList[2]!;
    speakerA.idleBehavior = 'CHAT';
    speakerA.chatPartnerId = listenerB.id;
    speakerA.chatLead = true;
    speakerA.chatTurnDuration = 3.0;
    speakerA.behaviorDuration = 8.0;
    speakerA.behaviorTimer = 7.4; // elapsedInChat = 0.6s -> turn 0 -> chatLead (speakerA) speaks
    speakerA.curX = 16.0;
    speakerA.curZ = 18.0;
    speakerA.chatSpotX = 16.0;
    speakerA.chatSpotZ = 18.0;

    listenerB.idleBehavior = 'CHAT';
    listenerB.chatPartnerId = speakerA.id;
    listenerB.chatLead = false;
    listenerB.chatTurnDuration = 3.0;
    listenerB.behaviorDuration = 8.0;
    listenerB.behaviorTimer = 7.4;
    listenerB.curX = 17.05;
    listenerB.curZ = 18.0;
    listenerB.chatSpotX = 17.05;
    listenerB.chatSpotZ = 18.0;

    villagers.update(0.05, 1.0, state, false);

    // Turn 0: speakerA gestures with raised hands & leans in; listenerB stays calm with curiosity head tilt
    expect(speakerA.poseBlender.target.armLPitch).toBeLessThan(-0.4);
    expect(speakerA.poseBlender.target.armRPitch).toBeLessThan(-0.4);
    expect(listenerB.poseBlender.target.armLPitch).toBeGreaterThan(-0.3);
    expect(Math.abs(listenerB.poseBlender.target.lookRoll)).toBeGreaterThan(0.08);
    expect(speakerA.poseBlender.target.bodyPitch).toBeGreaterThan(
      listenerB.poseBlender.target.bodyPitch,
    );

    // Advance into Turn 1 (elapsedInChat = 3.6s -> listenerB becomes Active Speaker!)
    speakerA.behaviorTimer = 4.4;
    listenerB.behaviorTimer = 4.4;
    villagers.update(0.05, 4.0, state, false);

    expect(listenerB.poseBlender.target.armLPitch).toBeLessThan(-0.4);
    expect(listenerB.poseBlender.target.armRPitch).toBeLessThan(-0.4);
    expect(speakerA.poseBlender.target.armLPitch).toBeGreaterThan(-0.3);
    expect(Math.abs(speakerA.poseBlender.target.lookRoll)).toBeGreaterThan(0.08);

    // Final 0.85s parting wave from both villagers
    speakerA.behaviorTimer = 0.5;
    listenerB.behaviorTimer = 0.5;
    villagers.update(0.05, 7.5, state, false);
    expect(speakerA.poseBlender.target.armRPitch).toBeLessThan(-1.3);
    expect(listenerB.poseBlender.target.armRPitch).toBeLessThan(-1.3);

    // --- C. Daytime BROWSE_CART Behavior & Smooth Dusk Departure ---
    const merchant: TravelingMerchantState = {
      visitDayNumber: state.dayNumber,
      gateSide: 'SW',
      arrivedAtClockSeconds: 0,
      offers: [],
    };
    const cartWorldAnchor = { x: 22.0, y: 0.95, z: 22.0 };
    let merchantPresent = true;
    villagers.setCallbacks({
      getMerchantWorldAnchor: () => (merchantPresent ? cartWorldAnchor : null),
    });

    const dayCartState: TownState = {
      ...state,
      worldClockSeconds: 120,
      travelingMerchant: merchant,
    };

    // Roll scenic goals across varied seeds to verify BROWSE_CART is chosen within 1.3-2.1u of cart
    const pickFn = villagers as unknown as {
      pickScenicIdleGoal: (
        st: TownState,
        b: typeof bounds,
        ag: DebugAgent,
        night: boolean,
      ) => {
        destCoord: { row: number; col: number };
        goal: { kind: string; lookAtX?: number; lookAtZ?: number };
      } | null;
    };

    let browseCartGoalPicked: {
      destCoord: { row: number; col: number };
      goal: { kind: string; lookAtX?: number; lookAtZ?: number };
    } | null = null;
    const browser = idleList[3]!;
    browser.idleBehavior = 'STROLL';
    browser.pendingIdleGoal = null;
    for (let step = 0; step < 40; step += 1) {
      (browser as unknown as { decisionStep: number }).decisionStep = step;
      const picked = pickFn.pickScenicIdleGoal(dayCartState, bounds, browser, false);
      if (picked?.goal.kind === 'BROWSE_CART') {
        browseCartGoalPicked = picked;
        break;
      }
    }
    expect(browseCartGoalPicked).not.toBeNull();
    const browseX = (browseCartGoalPicked!.destCoord.col + 0.5) * CELL_WORLD_SIZE;
    const browseZ = (browseCartGoalPicked!.destCoord.row + 0.5) * CELL_WORLD_SIZE;
    const distFromCart = Math.hypot(browseX - cartWorldAnchor.x, browseZ - cartWorldAnchor.z);
    expect(distFromCart).toBeGreaterThanOrEqual(1.3);
    expect(distFromCart).toBeLessThanOrEqual(2.75);

    // Place browser at the chosen spot, finish arrival into BROWSE_CART, and verify cart attention
    browser.curX = browseX;
    browser.curZ = browseZ;
    browser.pendingIdleGoal = browseCartGoalPicked!.goal;
    browser.waypoints = [{ x: browseX, z: browseZ }];
    browser.waypointCursor = 0;

    villagers.update(0.05, 9.0, dayCartState, false);
    expect(browser.idleBehavior).toBe('BROWSE_CART');
    villagers.update(0.05, 9.5, dayCartState, false);
    expect(browser.hasAttentionTarget).toBe(true);

    // Dusk arrives & cart departs (travelingMerchant === null) -> smoothly transitions back to STROLL
    merchantPresent = false;
    const duskNoCartState: TownState = {
      ...dayCartState,
      travelingMerchant: null,
    };
    villagers.update(0.05, 10.0, duskNoCartState, true);
    expect(browser.idleBehavior).toBe('STROLL');

    villagers.dispose();
  });

  it('executes dedicated craftsmanship animations across WINDMILL, SMOKEHOUSE, DAIRY, LOOM, and livestock feed_trough without errors', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets } = createIntelligenceTestAssets();
    const villagers = new LiveVillagerSystem(assets, uniforms, null);

    let state = makeRichTestTown(5);
    const placeCompleted = (
      type: 'WINDMILL' | 'SMOKEHOUSE' | 'DAIRY' | 'LOOM' | 'SHEEP_PASTURE',
      r: number,
      c: number,
    ) => {
      const res = confirmBuildPlacement(state, type, r, c);
      expect(res.ok).toBe(true);
      if (res.ok) {
        const fin = applyDevFinishTimers(res.newState, 'BUILDS');
        if (fin.ok) state = fin.newState;
      }
    };

    placeCompleted('WINDMILL', 44, 20);
    placeCompleted('SMOKEHOUSE', 44, 34);
    placeCompleted('DAIRY', 44, 48);
    placeCompleted('LOOM', 58, 20);
    placeCompleted('SHEEP_PASTURE', 58, 36);

    const queueAndAssign = (
      type: 'WINDMILL' | 'SMOKEHOUSE' | 'DAIRY' | 'LOOM',
      recipeId: 'MILL_FLOUR' | 'SMOKE_FISH' | 'CHURN_BUTTER' | 'WEAVE_CLOTH',
    ) => {
      const tile = state.tiles.find((t) => t.building?.type === type)!;
      const aw = assignWorkers(state, tile.row, tile.col, 1);
      expect(aw.ok).toBe(true);
      if (aw.ok) state = aw.newState;
      const qr = queueWorkshopRecipe(state, tile.row, tile.col, recipeId);
      expect(qr.ok).toBe(true);
      if (qr.ok) state = qr.newState;
    };

    queueAndAssign('WINDMILL', 'MILL_FLOUR');
    queueAndAssign('SMOKEHOUSE', 'SMOKE_FISH');
    queueAndAssign('DAIRY', 'CHURN_BUTTER');
    queueAndAssign('LOOM', 'WEAVE_CLOTH');

    const spTile = state.tiles.find((t) => t.building?.type === 'SHEEP_PASTURE')!;
    const spAw = assignWorkers(state, spTile.row, spTile.col, 1);
    expect(spAw.ok).toBe(true);
    if (spAw.ok) state = spAw.newState;
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === spTile.building!.id
          ? {
              ...t,
              building: {
                ...t.building,
                livestock: {
                  ...(t.building.livestock ?? createStarterLivestockPen('SHEEP')),
                  troughFeed: 8,
                },
              },
            }
          : t,
      ),
    };

    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);
    for (let f = 0; f < 50; f += 1) {
      villagers.update(0.05, (f + 1) * 0.05, state, false);
    }

    const internal = villagers as unknown as { agents: DebugAgent[] };
    const workers = internal.agents.filter((a) => a.assignment.kind === 'WORK_BUILDING');
    expect(workers.length).toBe(5);
    for (const w of workers) {
      expect(w.workerSubstate).toBe('GATHER_WORK');
      // Active arm articulation engaged for every craft
      expect(
        Math.abs(w.poseBlender.current.armRPitch) + Math.abs(w.poseBlender.current.armLPitch),
      ).toBeGreaterThan(0.5);
    }

    villagers.dispose();
  });

  it('produces varied villager-on-villager chat archetypes and ping-ponging text-free chat cues', () => {
    const uniforms = createQuackSharedUniforms();
    const { assets } = createIntelligenceTestAssets();
    const villagers = new LiveVillagerSystem(assets, uniforms, null);

    const state = makeRichTestTown(4, 3);
    const bounds = computeMapMicroBounds(state);
    villagers.syncTownState(state, bounds, false);

    type ChatDebugAgent = DebugAgent & {
      chatPartnerId: string | null;
      lastChatPartnerId: string | null;
      chatCooldown: number;
      chatLead: boolean;
      chatStyle: 'casual' | 'lively' | 'curious' | 'laugh' | 'quick';
      chatEncounterId: number;
      chatSpotX: number;
      chatSpotZ: number;
      chatTurnDuration: number;
      behaviorDuration: number;
      behaviorTimer: number;
    };

    const internal = villagers as unknown as { agents: ChatDebugAgent[] };
    const idle = internal.agents.filter((a) => a.assignment.kind === 'IDLE_ROAM');
    expect(idle.length).toBeGreaterThanOrEqual(4);

    // 1. Ping-ponging text-free chat cues on `curious` (Turn 0 `?` -> Turn 1 partner `dots`)
    const a = idle[0]!;
    const b = idle[1]!;
    a.idleBehavior = 'CHAT';
    a.chatPartnerId = b.id;
    a.chatLead = true;
    a.chatStyle = 'curious';
    a.chatEncounterId = 10;
    a.chatTurnDuration = 2.6;
    a.behaviorDuration = 7.2;
    a.behaviorTimer = 6.5; // elapsed = 0.7s (Turn 0 -> a speaks)
    a.curX = 16.0;
    a.curZ = 18.0;
    a.chatSpotX = 16.0;
    a.chatSpotZ = 18.0;

    b.idleBehavior = 'CHAT';
    b.chatPartnerId = a.id;
    b.chatLead = false;
    b.chatStyle = 'curious';
    b.chatEncounterId = 10;
    b.chatTurnDuration = 2.6;
    b.behaviorDuration = 7.2;
    b.behaviorTimer = 6.5;
    b.curX = 17.05;
    b.curZ = 18.0;
    b.chatSpotX = 17.05;
    b.chatSpotZ = 18.0;

    const turn0Cues = villagers.getActiveVillagerChatCues();
    expect(turn0Cues).toHaveLength(1);
    expect(turn0Cues[0]!.villagerId).toBe(a.id);
    expect(turn0Cues[0]!.kind).toBe('question');

    // Turn 1: cue ping-pongs cleanly to partner b!
    a.behaviorTimer = 3.8; // elapsed = 3.4s (Turn 1 -> b speaks)
    b.behaviorTimer = 3.8;
    const turn1Cues = villagers.getActiveVillagerChatCues();
    expect(turn1Cues).toHaveLength(1);
    expect(turn1Cues[0]!.villagerId).toBe(b.id);
    expect(turn1Cues[0]!.kind).toBe('dots');

    // Shared `laugh` beat shows cheerful cues on both partners
    a.chatStyle = 'laugh';
    b.chatStyle = 'laugh';
    a.behaviorTimer = 1.5;
    b.behaviorTimer = 1.5;
    const laughCues = villagers.getActiveVillagerChatCues();
    expect(laughCues).toHaveLength(2);
    expect(laughCues.every((c) => c.kind === 'heart' || c.kind === 'music')).toBe(true);

    // Final 0.85s parting wave hides ambient cues cleanly
    a.behaviorTimer = 0.5;
    b.behaviorTimer = 0.5;
    expect(villagers.getActiveVillagerChatCues()).toHaveLength(0);

    // Player tapping either partner suppresses ambient chat cues immediately
    a.behaviorTimer = 6.5;
    b.behaviorTimer = 6.5;
    a.chatStyle = 'casual';
    b.chatStyle = 'casual';
    villagers.triggerVillagerTapGreeting(a.id, undefined, 3.0);
    expect(villagers.getActiveVillagerChatCues()).toHaveLength(0);
    villagers.clearVillagerTapGreeting();
    a.hoverWasEngaged = false;
    a.hoverDwellSec = 0;
    a.hoverLingerSec = 0;

    // 2. Repeated encounters across villagers yield genuinely varied archetypes & remember lastChatPartnerId
    const seenStyles = new Set<string>();
    const seenDurations = new Set<string>();
    for (let trial = 0; trial < 24; trial += 1) {
      const p1 = idle[trial % 2]!;
      const p2 = idle[2 + (trial % 2)]!;
      for (const ag of idle) {
        ag.idleBehavior = 'STROLL';
        ag.chatPartnerId = null;
        ag.chatCooldown = 0;
        ag.lastChatPartnerId = null;
        ag.curX = 30.0;
        ag.curZ = 30.0;
      }
      p1.curX = 16.0;
      p1.curZ = 18.0;
      p2.curX = 17.2;
      p2.curZ = 18.0;
      villagers.update(0.4, 2.0 + trial * 1.7, state, false);
      if (p1.idleBehavior === 'CHAT' && p1.chatPartnerId === p2.id) {
        seenStyles.add(p1.chatStyle);
        seenDurations.add(p1.behaviorDuration.toFixed(2));
      }
    }
    expect(seenStyles.size).toBeGreaterThanOrEqual(3);
    expect(seenDurations.size).toBeGreaterThanOrEqual(3);

    villagers.dispose();
  });

  it('uses warm saveVersion: 6 Town Food / dinner table / hot meals copy with zero stale Pantry references across hungry & restock dialogues', () => {
    let state = makeRichTestTown(4);
    const bakPlace = confirmBuildPlacement(state, 'BAKERY', 44, 20);
    if (bakPlace.ok) {
      const fin = applyDevFinishTimers(bakPlace.newState, 'BUILDS');
      if (fin.ok) state = fin.newState;
    }
    const bakTile = state.tiles.find((t) => t.building?.type === 'BAKERY')!;
    const hungryState: TownState = { ...state, pantryRations: 0 };

    const temperaments: readonly DialogueTemperament[] = [
      'BRISK',
      'COZY',
      'CURIOUS',
      'NATURE_LOVER',
      'SOCIAL',
      'STEADFAST',
    ];

    for (const temp of temperaments) {
      const villagerHungry = resolvePersonalizedDialogue({
        state: hungryState,
        role: 'LUMBERJACK',
        assignmentKind: 'WORK_BUILDING',
        buildingId: null,
        clearingToolId: null,
        carryResource: null,
        isMayor: false,
        speakerName: 'Rowan',
        temperament: temp,
        traitLabel: 'Steady',
        idleBehavior: 'STROLL',
        isNightOrDusk: false,
        isRaining: false,
        partnerName: null,
        coworkerName: null,
        homeCottageLabel: null,
        activeEventKind: null,
        wildlifeKind: null,
        natureFindDisplayName: null,
        activeStandby: false,
      });
      expect(villagerHungry.mood).toBe('hungry');
      for (const line of villagerHungry.lines) {
        expect(line.toLowerCase()).not.toContain('pantry');
        expect(line.toLowerCase()).toMatch(/empty|bread|stomach|rations/);
      }
    }

    const bakerIdleHungry = resolvePersonalizedDialogue({
      state: hungryState,
      role: 'BAKER',
      assignmentKind: 'WORK_BUILDING',
      buildingId: bakTile.building!.id,
      clearingToolId: null,
      carryResource: null,
      isMayor: false,
      speakerName: 'Mabel',
      temperament: 'COZY',
      traitLabel: 'Warm-hearted',
      idleBehavior: 'STROLL',
      isNightOrDusk: false,
      isRaining: false,
      partnerName: null,
      coworkerName: null,
      homeCottageLabel: null,
      activeEventKind: null,
      wildlifeKind: null,
      natureFindDisplayName: null,
      activeStandby: false,
    });
    expect(bakerIdleHungry.mood).toBe('hungry');
    expect(bakerIdleHungry.lines.join(' ').toLowerCase()).not.toContain('pantry');
    expect(bakerIdleHungry.lines.join(' ').toLowerCase()).toMatch(/town food|dinner table|hot meal/);

    const restockEvt = resolvePersonalizedDialogue({
      state,
      role: 'FARMER',
      assignmentKind: 'IDLE_ROAM',
      buildingId: null,
      clearingToolId: null,
      carryResource: null,
      isMayor: false,
      speakerName: 'Clara',
      temperament: 'SOCIAL',
      traitLabel: 'Cheerful',
      idleBehavior: 'STROLL',
      isNightOrDusk: false,
      isRaining: false,
      partnerName: 'Pip',
      coworkerName: null,
      homeCottageLabel: null,
      activeEventKind: 'PANTRY_RESTOCKED',
      wildlifeKind: null,
      natureFindDisplayName: null,
      activeStandby: false,
    });
    expect(restockEvt.lines.join(' ').toLowerCase()).not.toContain('pantry');
    expect(restockEvt.lines.join(' ').toLowerCase()).toMatch(/town food|dinner table|hot meals/);
  });
});
