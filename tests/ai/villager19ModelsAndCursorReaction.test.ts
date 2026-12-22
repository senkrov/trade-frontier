import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BUILDING_DEFINITIONS,
  applyElapsedTrueTime,
  assignWorkers,
  calculateCoreMaterialCaps,
  calculateFoodDrainPerHour,
  calculateTotalResidents,
  computeMapMicroBounds,
  confirmBuildPlacement,
  createStarterLivestockPen,
  describeCoreMaterialCapacity,
  generateInitialTownState,
  getBuildingById,
  markJobWorkerArrived,
  type BuildingType,
  type CraftQueueSlot,
  type PlacedBuilding,
  type StorableItemId,
  type TownState,
} from '../../src/core';
import { collectWorldActionBubbles } from '../../src/render/interactionOverlays';
import {
  IDLE_TOWNSFOLK_MODEL_VARIANTS,
  LiveVillagerSystem,
  resolveIdleTownsfolkModelId,
  specialistVillagerModelForBuilding,
  type SwappableToolId,
} from '../../src/ai/villagerSystem';
import {
  applyPoseChannelsToRig,
  captureArticulatedRig,
  createPoseChannels,
  type PoseBlender,
} from '../../src/ai/poseBlender';
import {
  BOOT_ESSENTIAL_MODEL_IDS,
  HERO_SLICE_MODEL_IDS,
  VILLAGER_MODEL_IDS,
  VILLAGER_SWAPPABLE_TOOL_IDS,
  resolveFallbackModelId,
  type AssetRegistry,
  type VillagerModelId,
} from '../../src/render/assetRegistry';
import { createQuackSharedUniforms } from '../../src/render/quackShader';
import { formatCostRatio, formatCostTooltip } from '../../src/ui/modals';

interface GlbJsonNode {
  readonly name?: string;
  readonly children?: readonly number[];
  readonly translation?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number, number];
  readonly scale?: readonly [number, number, number];
  readonly mesh?: number;
}

interface GlbJsonDocument {
  readonly nodes?: readonly GlbJsonNode[];
  readonly scenes?: readonly { readonly nodes?: readonly number[] }[];
  readonly scene?: number;
}

const MODELS_DIR = path.resolve(__dirname, '../../public/assets/models');

const EXPECTED_PROP_BY_VILLAGER_MODEL: Readonly<Record<VillagerModelId, readonly string[]>> = {
  villager_baker: ['Prop_BakerPeel'],
  villager_builder: ['Prop_Hammer'],
  villager_cook: ['Prop_CookFork'],
  villager_dairyman: ['Prop_ChurnPaddle'],
  villager_farmer: ['Prop_Pitchfork'],
  villager_hauler: [],
  villager_idle: [],
  villager_lumberjack: ['Prop_FellingAxe'],
  villager_mayor: ['Prop_MayorScroll'],
  villager_miller: ['Prop_GrainScoop'],
  villager_miner: ['Prop_Pickaxe'],
  villager_rancher: ['Prop_FeedScoop'],
  villager_sawyer: ['Prop_Handsaw'],
  villager_shepherd: ['Prop_Crook'],
  villager_stonemason: ['Prop_Chisel', 'Prop_Mallet'],
  villager_townsfolk_b: [],
  villager_townsfolk_c: [],
  villager_townsfolk_d: [],
  villager_weaver: ['Prop_WeaverShuttle'],
};

function readGlbJsonFromDisk(modelId: string): GlbJsonDocument {
  const filePath = path.join(MODELS_DIR, `${modelId}.glb`);
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  expect(magic).toBe(0x46546c67); // 'glTF'
  expect(version).toBe(2);
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  expect(chunkType).toBe(0x4e4f534a); // 'JSON'
  const jsonText = buf.subarray(20, 20 + chunkLen).toString('utf8');
  return JSON.parse(jsonText) as GlbJsonDocument;
}

function reconstructThreeHierarchyFromGlb(doc: GlbJsonDocument, rootName: string): THREE.Group {
  const root = new THREE.Group();
  root.name = rootName;
  const nodes = doc.nodes ?? [];
  const objs = nodes.map((n, idx) => {
    const obj = n.mesh !== undefined ? new THREE.Mesh() : new THREE.Group();
    obj.name = n.name ?? `Node_${idx}`;
    if (n.translation) {
      obj.position.set(n.translation[0], n.translation[1], n.translation[2]);
    }
    if (n.rotation) {
      obj.quaternion.set(n.rotation[0], n.rotation[1], n.rotation[2], n.rotation[3]);
    }
    if (n.scale) {
      obj.scale.set(n.scale[0], n.scale[1], n.scale[2]);
    }
    return obj;
  });

  nodes.forEach((n, idx) => {
    for (const childIdx of n.children ?? []) {
      objs[idx]!.add(objs[childIdx]!);
    }
  });

  const sceneIdx = doc.scene ?? 0;
  const rootIndices = doc.scenes?.[sceneIdx]?.nodes ?? [];
  for (const rIdx of rootIndices) {
    root.add(objs[rIdx]!);
  }
  root.updateMatrixWorld(true);
  return root;
}

function createRealHierarchyTestAssets(): {
  readonly assets: AssetRegistry;
  readonly instantiatedIds: string[];
} {
  const glbCache = new Map<string, GlbJsonDocument>();
  for (const id of VILLAGER_MODEL_IDS) {
    glbCache.set(id, readGlbJsonFromDisk(id));
  }
  const instantiatedIds: string[] = [];
  const assets = {
    hasTemplate: () => true,
    instantiate: (id: string) => {
      instantiatedIds.push(id);
      const cached = glbCache.get(id);
      if (cached) {
        return reconstructThreeHierarchyFromGlb(cached, `Rig_${id}`);
      }
      const g = new THREE.Group();
      g.name = id;
      const mesh = new THREE.Mesh();
      mesh.name = `${id}_Mesh`;
      g.add(mesh);
      return g;
    },
  } as unknown as AssetRegistry;
  return { assets, instantiatedIds };
}

function makeDirectPlacedBuilding(params: {
  readonly id: string;
  readonly type: BuildingType;
  readonly microRow: number;
  readonly microCol: number;
  readonly level?: number;
  readonly assignedWorkers?: number;
  readonly isUnderConstruction?: boolean;
  readonly isUpgrading?: boolean;
  readonly storedItems?: Partial<Record<StorableItemId, number>>;
  readonly craftQueue?: PlacedBuilding['craftQueue'];
  readonly cropBeds?: PlacedBuilding['cropBeds'];
  readonly livestock?: PlacedBuilding['livestock'];
  readonly haulerTrip?: PlacedBuilding['haulerTrip'];
}): PlacedBuilding {
  const def = BUILDING_DEFINITIONS[params.type];
  const livestockSpecies =
    params.type === 'CHICKEN_COOP'
      ? 'CHICKEN'
      : params.type === 'SHEEP_PASTURE'
        ? 'SHEEP'
        : params.type === 'COW_PASTURE'
          ? 'COW'
          : params.type === 'PIG_PEN'
            ? 'PIG'
            : null;
  return {
    id: params.id,
    type: params.type,
    row: 0,
    col: 0,
    level: params.level ?? 1,
    assignedWorkers: params.assignedWorkers ?? 0,
    customName: def.displayName,
    productionProgress: 0,
    storedItems: params.storedItems ?? {},
    cycleSecondsElapsed: 0,
    microRow: params.microRow,
    microCol: params.microCol,
    rotated: false,
    isUnderConstruction: params.isUnderConstruction ?? false,
    constructionSecondsRemaining: params.isUnderConstruction ? 30 : 0,
    constructionSecondsTotal: params.isUnderConstruction ? 30 : 0,
    isUpgrading: params.isUpgrading ?? false,
    craftQueue: params.craftQueue,
    cropBeds:
      params.cropBeds ??
      (params.type === 'FARM_PLOT'
        ? [
            {
              bedIndex: 0,
              seedId: 'SEED_WHEAT',
              elapsedSeconds: 40,
              totalSeconds: 120,
            },
            {
              bedIndex: 1,
              seedId: null,
              elapsedSeconds: 0,
              totalSeconds: 0,
            },
          ]
        : undefined),
    livestock:
      params.livestock ??
      (livestockSpecies
        ? {
            ...createStarterLivestockPen(livestockSpecies),
            troughFeed: 20,
          }
        : undefined),
    haulerTrip:
      params.haulerTrip ??
      (def.blueprint.category === 'STORAGE' ? null : undefined),
  };
}

function attachBuildingsToTown(
  base: TownState,
  buildings: readonly PlacedBuilding[],
): TownState {
  const nextTiles = base.tiles.map((t) => ({ ...t }));
  let usedIdx = 0;
  for (const b of buildings) {
    while (
      usedIdx < nextTiles.length &&
      (nextTiles[usedIdx]!.building !== null || nextTiles[usedIdx]!.terrain !== 'GRASS')
    ) {
      usedIdx += 1;
    }
    if (usedIdx < nextTiles.length) {
      nextTiles[usedIdx] = {
        ...nextTiles[usedIdx]!,
        building: b,
      };
      usedIdx += 1;
    } else {
      nextTiles.push({
        row: nextTiles.length,
        col: 0,
        terrain: 'GRASS',
        sector: 'CENTER_TOWN',
        building: b,
      });
      usedIdx = nextTiles.length;
    }
  }
  return {
    ...base,
    tiles: nextTiles,
  };
}

interface InternalAgentView {
  readonly id: string;
  readonly isMayor: boolean;
  readonly role: string;
  readonly modelId: string;
  readonly curX: number;
  readonly curZ: number;
  facingY: number;
  curSpeed: number;
  personalScale: number;
  readonly rig: ReturnType<typeof captureArticulatedRig>;
  readonly poseBlender: PoseBlender;
  readonly carryMesh: THREE.Group | null;
  readonly carryResource: StorableItemId | null;
  readonly equippedToolMesh: THREE.Group | null;
  readonly equippedToolId: SwappableToolId | null;
  readonly roleToolsVisible: boolean;
  readonly hasBuiltInProp: boolean;
  readonly hoverDwellSec: number;
  readonly hoverLingerSec: number;
  isSleepingSeated: boolean;
  readonly assignment: {
    readonly kind: string;
    readonly buildingId: string | null;
    readonly clearingTargetId: string | null;
    readonly clearingToolId: SwappableToolId | null;
  };
}

function getInternalAgents(sys: LiveVillagerSystem): InternalAgentView[] {
  return (sys as unknown as { agents: InternalAgentView[] }).agents;
}

function collectBuiltInProps(root: THREE.Object3D): THREE.Object3D[] {
  const props: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if (obj.name.startsWith('Prop_')) {
      props.push(obj);
    }
  });
  return props;
}

function normalizeAngleDiff(rad: number): number {
  let d = ((rad + Math.PI) % (Math.PI * 2));
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

describe('Part 1 — Full 19-Model villager_*.glb Rig Audit, Role Mapping & Prop/Socket Hygiene', () => {
  it('audits all 19 real villager_*.glb and 7 tool_*.glb files on disk for 12-node zero-rest-rotation hierarchy, sockets, and Prop_* inventory', () => {
    expect(VILLAGER_MODEL_IDS).toHaveLength(19);
    expect(VILLAGER_SWAPPABLE_TOOL_IDS).toHaveLength(7);

    const manifestPath = path.join(MODELS_DIR, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      readonly list: readonly string[];
    };
    const manifestIds = new Set(manifest.list.map((f) => f.replace(/\.glb$/i, '')));

    for (const toolId of VILLAGER_SWAPPABLE_TOOL_IDS) {
      expect(HERO_SLICE_MODEL_IDS).toContain(toolId);
      expect(BOOT_ESSENTIAL_MODEL_IDS).toContain(toolId);
      expect(manifestIds.has(toolId), `manifest missing ${toolId}`).toBe(true);
      const toolDoc = readGlbJsonFromDisk(toolId);
      expect((toolDoc.nodes ?? []).length).toBeGreaterThan(0);
    }

    expect(resolveFallbackModelId('villager_mayor')).toBe('villager_idle');

    for (const modelId of VILLAGER_MODEL_IDS) {
      expect(HERO_SLICE_MODEL_IDS).toContain(modelId);
      expect(BOOT_ESSENTIAL_MODEL_IDS).toContain(modelId);
      expect(manifestIds.has(modelId), `manifest missing ${modelId}`).toBe(true);

      const doc = readGlbJsonFromDisk(modelId);
      const root = reconstructThreeHierarchyFromGlb(doc, modelId);
      const rig = captureArticulatedRig(root);

      expect(rig.hasFull12NodeRig, `${modelId} missing full 12-node rig`).toBe(true);
      expect(rig.hips).not.toBeNull();
      expect(rig.body).not.toBeNull();
      expect(rig.head).not.toBeNull();
      expect(rig.armL).not.toBeNull();
      expect(rig.forearmL).not.toBeNull();
      expect(rig.armR).not.toBeNull();
      expect(rig.forearmR).not.toBeNull();
      expect(rig.legL).not.toBeNull();
      expect(rig.shinL).not.toBeNull();
      expect(rig.legR).not.toBeNull();
      expect(rig.shinR).not.toBeNull();
      expect(rig.toolSocket, `${modelId} missing Tool_Socket`).not.toBeNull();
      expect(rig.carrySocket, `${modelId} missing Carry_Socket`).not.toBeNull();

      // Verify socket parenting & exact rest offsets from v1_villagers_overhaul.py
      expect(rig.carrySocket!.parent).toBe(rig.body!.obj);
      expect(rig.carrySocket!.position.x).toBeCloseTo(0, 4);
      expect(rig.carrySocket!.position.y).toBeCloseTo(0.24, 4);
      expect(rig.carrySocket!.position.z).toBeCloseTo(0.28, 4);

      expect(rig.toolSocket!.parent).toBe(rig.forearmR!.obj);
      expect(rig.toolSocket!.position.x).toBeCloseTo(0, 4);
      expect(rig.toolSocket!.position.y).toBeCloseTo(-0.175, 4);
      expect(rig.toolSocket!.position.z).toBeCloseTo(0.02, 4);

      // Verify zero rest-pose rotation on all 11 articulated bones and zero distortion on neutral apply
      const parts = [
        rig.hips!,
        rig.body!,
        rig.head!,
        rig.armL!,
        rig.forearmL!,
        rig.armR!,
        rig.forearmR!,
        rig.legL!,
        rig.shinL!,
        rig.legR!,
        rig.shinR!,
      ];
      for (const part of parts) {
        expect(part.restQuat.x).toBeCloseTo(0, 6);
        expect(part.restQuat.y).toBeCloseTo(0, 6);
        expect(part.restQuat.z).toBeCloseTo(0, 6);
        expect(part.restQuat.w).toBeCloseTo(1, 6);
      }

      applyPoseChannelsToRig(rig, createPoseChannels());
      for (const part of parts) {
        expect(part.obj.position.distanceTo(part.restPos)).toBeLessThan(1e-7);
        expect(part.obj.quaternion.angleTo(part.restQuat)).toBeLessThan(1e-7);
      }

      const foundProps = collectBuiltInProps(root)
        .map((o) => o.name)
        .sort();
      expect(foundProps, `${modelId} Prop_* mismatch`).toEqual(
        [...EXPECTED_PROP_BY_VILLAGER_MODEL[modelId]].sort(),
      );
    }
  });

  it('assigns all 19 specialist, builder, hauler, mayor, and 4 townsfolk models to their exact roles', () => {
    expect(specialistVillagerModelForBuilding('LOGGING_CAMP')).toBe('villager_lumberjack');
    expect(specialistVillagerModelForBuilding('STONE_QUARRY')).toBe('villager_miner');
    expect(specialistVillagerModelForBuilding('FARM_PLOT')).toBe('villager_farmer');
    expect(specialistVillagerModelForBuilding('WINDMILL')).toBe('villager_miller');
    expect(specialistVillagerModelForBuilding('BAKERY')).toBe('villager_baker');
    expect(specialistVillagerModelForBuilding('SAWMILL')).toBe('villager_sawyer');
    expect(specialistVillagerModelForBuilding('STONEMASON')).toBe('villager_stonemason');
    expect(specialistVillagerModelForBuilding('DAIRY')).toBe('villager_dairyman');
    expect(specialistVillagerModelForBuilding('SMOKEHOUSE')).toBe('villager_cook');
    expect(specialistVillagerModelForBuilding('LOOM')).toBe('villager_weaver');
    expect(specialistVillagerModelForBuilding('CHICKEN_COOP')).toBe('villager_shepherd');
    expect(specialistVillagerModelForBuilding('SHEEP_PASTURE')).toBe('villager_shepherd');
    expect(specialistVillagerModelForBuilding('COW_PASTURE')).toBe('villager_rancher');
    expect(specialistVillagerModelForBuilding('PIG_PEN')).toBe('villager_rancher');
    expect(specialistVillagerModelForBuilding('WOOD_STORAGE')).toBe('villager_hauler');
    expect(specialistVillagerModelForBuilding('STONE_STORAGE')).toBe('villager_hauler');
    expect(specialistVillagerModelForBuilding('GRANARY_BARN')).toBe('villager_hauler');
    expect(specialistVillagerModelForBuilding('TOWN_HALL')).toBe('villager_mayor');

    // Deterministic variety across all 4 townsfolk outfits
    const seenIdleVariants = new Set<string>();
    for (let seed = 1; seed <= 40; seed += 1) {
      seenIdleVariants.add(resolveIdleTownsfolkModelId(seed));
    }
    expect([...seenIdleVariants].sort()).toEqual([...IDLE_TOWNSFOLK_MODEL_VARIANTS].sort());

    // Build a full multi-tile town containing every specialist station + scaffold + haulers + idle pool
    let state = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 2_000_000,
    });
    // Expand grass grid so plenty of tile slots exist
    const thIdx = state.tiles.findIndex((t) => t.building?.type === 'TOWN_HALL');
    expect(thIdx).toBeGreaterThanOrEqual(0);
    const thTile = state.tiles[thIdx]!;
    const upgradedTiles = state.tiles.map((t, idx) =>
      idx === thIdx
        ? { ...t, building: { ...thTile.building!, level: 10 } }
        : { ...t, terrain: 'GRASS' as const },
    );
    state = {
      ...state,
      pantryRations: 1500,
      tiles: upgradedTiles,
    };

    const craftEntry: readonly CraftQueueSlot[] = [
      {
        recipeId: 'MILL_FLOUR',
        batchCount: 1,
        outputItem: 'MILLED_LUMBER',
        outputQty: 5,
        paidInputs: { WOOD: 5 },
        elapsedSeconds: 5,
        totalSeconds: 30,
      },
    ];

    const specialistSpecs: readonly {
      readonly id: string;
      readonly type: BuildingType;
      readonly row: number;
      readonly col: number;
      readonly expectedModel: VillagerModelId;
      readonly underConstruction?: boolean;
      readonly workers?: number;
      readonly craftQueue?: PlacedBuilding['craftQueue'];
    }[] = [
      // Extra cottages so totalResidents covers all 15 workers + 1 builder + 8 idle townsfolk
      { id: 'cot_1', type: 'COTTAGE', row: 2, col: 2, expectedModel: 'villager_idle', workers: 0, underConstruction: false },
      { id: 'cot_2', type: 'COTTAGE', row: 2, col: 6, expectedModel: 'villager_idle', workers: 0, underConstruction: false },
      { id: 'cot_3', type: 'COTTAGE', row: 2, col: 10, expectedModel: 'villager_idle', workers: 0, underConstruction: false },
      { id: 'cot_4', type: 'COTTAGE', row: 2, col: 14, expectedModel: 'villager_idle', workers: 0, underConstruction: false },
      { id: 'b_lumber', type: 'LOGGING_CAMP', row: 6, col: 2, expectedModel: 'villager_lumberjack', workers: 1 },
      { id: 'b_miner', type: 'STONE_QUARRY', row: 6, col: 7, expectedModel: 'villager_miner', workers: 1 },
      { id: 'b_farmer', type: 'FARM_PLOT', row: 6, col: 12, expectedModel: 'villager_farmer', workers: 1 },
      { id: 'b_miller', type: 'WINDMILL', row: 6, col: 17, expectedModel: 'villager_miller', workers: 1, craftQueue: craftEntry },
      { id: 'b_baker', type: 'BAKERY', row: 11, col: 2, expectedModel: 'villager_baker', workers: 1, craftQueue: craftEntry },
      { id: 'b_sawyer', type: 'SAWMILL', row: 11, col: 7, expectedModel: 'villager_sawyer', workers: 1, craftQueue: craftEntry },
      { id: 'b_mason', type: 'STONEMASON', row: 11, col: 12, expectedModel: 'villager_stonemason', workers: 1, craftQueue: craftEntry },
      { id: 'b_dairy', type: 'DAIRY', row: 11, col: 17, expectedModel: 'villager_dairyman', workers: 1, craftQueue: craftEntry },
      { id: 'b_cook', type: 'SMOKEHOUSE', row: 16, col: 2, expectedModel: 'villager_cook', workers: 1, craftQueue: craftEntry },
      { id: 'b_weaver', type: 'LOOM', row: 16, col: 7, expectedModel: 'villager_weaver', workers: 1, craftQueue: craftEntry },
      { id: 'b_chicken', type: 'CHICKEN_COOP', row: 16, col: 12, expectedModel: 'villager_shepherd', workers: 1 },
      { id: 'b_sheep', type: 'SHEEP_PASTURE', row: 16, col: 17, expectedModel: 'villager_shepherd', workers: 1 },
      { id: 'b_cow', type: 'COW_PASTURE', row: 21, col: 2, expectedModel: 'villager_rancher', workers: 1 },
      { id: 'b_pig', type: 'PIG_PEN', row: 21, col: 8, expectedModel: 'villager_rancher', workers: 1 },
      { id: 'b_haul', type: 'WOOD_STORAGE', row: 21, col: 14, expectedModel: 'villager_hauler', workers: 1 },
      { id: 'b_scaffold', type: 'COTTAGE', row: 21, col: 19, expectedModel: 'villager_builder', workers: 0, underConstruction: true },
    ];

    // Boost cottages to level 10 so resident pool easily covers everyone + 10+ idle townsfolk
    const placed = specialistSpecs.map((s) =>
      makeDirectPlacedBuilding({
        id: s.id,
        type: s.type,
        microRow: s.row,
        microCol: s.col,
        level: s.id.startsWith('cot_') ? 10 : 1,
        assignedWorkers: s.workers ?? 0,
        isUnderConstruction: s.underConstruction ?? false,
        craftQueue: s.craftQueue,
      }),
    );
    state = attachBuildingsToTown(state, placed);

    const { assets } = createRealHierarchyTestAssets();
    const sys = new LiveVillagerSystem(assets, createQuackSharedUniforms());
    sys.syncTownState(state, computeMapMicroBounds(state), true);
    sys.update(0.05, 1.0, state, false);

    const agents = getInternalAgents(sys);

    // Total 3D villagers strictly matches calculateTotalResidents(state) (1:1 HUD vs screen parity)
    expect(agents.length).toBe(calculateTotalResidents(state));

    // Every single building worker/builder/hauler must wear its exact specialist GLB
    for (const s of specialistSpecs) {
      if (s.id.startsWith('cot_')) continue;
      const ag = agents.find((a) => a.assignment.buildingId === s.id);
      expect(ag, `Missing agent for ${s.id} (${s.type})`).toBeDefined();
      expect(ag!.modelId, `Wrong model for ${s.type}`).toBe(s.expectedModel);
    }

    // Mayor is 1 villager inside the regular resident pool wearing villager_mayor (with Prop_MayorScroll while idle)
    const mayorAgents = agents.filter((a) => a.isMayor);
    expect(mayorAgents).toHaveLength(1);
    const mayor = mayorAgents[0]!;
    expect(mayor.modelId).toBe('villager_mayor');
    const mayorProps = collectBuiltInProps(mayor.rig.root);
    expect(mayorProps.map((p) => p.name)).toEqual(['Prop_MayorScroll']);
    expect(mayorProps[0]!.visible).toBe(true);

    // All 19 distinct villager model IDs are actively instantiated in this single town!
    const activeModels = new Set(agents.map((a) => a.modelId));
    for (const id of VILLAGER_MODEL_IDS) {
      expect(activeModels.has(id), `Expected ${id} to be active in live town`).toBe(true);
    }

    // Upgrading Town Hall keeps 1:1 resident count and assigns a builder without duplicating the Mayor
    const thUpgradingState: TownState = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? {
              ...t,
              building: {
                ...t.building,
                isUnderConstruction: true,
                isUpgrading: true,
                constructionSecondsRemaining: 60,
                constructionSecondsTotal: 60,
              },
            }
          : t,
      ),
    };
    sys.syncTownState(thUpgradingState);
    const afterThUpgradeAgents = getInternalAgents(sys);
    expect(afterThUpgradeAgents.length).toBe(calculateTotalResidents(thUpgradingState));
    expect(
      afterThUpgradeAgents.some((a) => a.isMayor && a.modelId === 'villager_mayor'),
    ).toBe(true);
    expect(
      afterThUpgradeAgents.some(
        (a) =>
          a.assignment.kind === 'BUILD_CONSTRUCTION' &&
          a.assignment.buildingId === thTile.building!.id,
      ),
    ).toBe(true);

    sys.dispose();

    // In a TH1 starter town, 2 residents start in Town Hall (Mayor + Starter Frontier Tour Guide) and perform regular town jobs!
    const starterState = generateInitialTownState({
      populateWilderness: true,
      initialTrueTimestampMillis: 4_000_000,
    });
    expect(calculateTotalResidents(starterState)).toBe(2);
    const starterSys = new LiveVillagerSystem(assets, createQuackSharedUniforms());
    starterSys.syncTownState(starterState, computeMapMicroBounds(starterState), true);
    const starterAgents = getInternalAgents(starterSys);
    expect(starterAgents).toHaveLength(2);
    const starterMayor = starterAgents.find((a) => a.isMayor)!;
    expect(starterMayor).toBeDefined();
    expect(starterMayor.modelId).toBe('villager_mayor');
    expect(starterMayor.assignment.kind).toBe('IDLE_ROAM');

    const firstTree = starterState.wildTrees[0]!;
    const choppingState: TownState = {
      ...starterState,
      wildTrees: starterState.wildTrees.map((tr, idx) =>
        idx === 0
          ? {
              ...tr,
              clearingJob: {
                kind: 'CHOP_TREE',
                targetId: tr.id,
                totalSeconds: 20,
                remainingSeconds: 20,
                workerArrived: false,
              },
            }
          : tr,
      ),
    };
    starterSys.syncTownState(choppingState);
    const choppingAgents = getInternalAgents(starterSys);
    expect(choppingAgents).toHaveLength(2);
    expect(choppingAgents.some((a) => a.isMayor && a.modelId === 'villager_mayor')).toBe(true);
    const chopper = choppingAgents.find((a) => a.assignment.kind === 'CHOP_TREE')!;
    expect(chopper).toBeDefined();
    expect(chopper.assignment.clearingTargetId).toBe(firstTree.id);
    expect(chopper.equippedToolId).toBe('tool_axe');
    starterSys.dispose();
  }, 15_000);

  it('enforces strict Prop_* / Tool_Socket / Carry_Socket non-overlap hygiene across dynamic tools and carried cargo', () => {
    let state = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 3_000_000,
    });
    state = attachBuildingsToTown(
      { ...state, pantryRations: 500 },
      [
        makeDirectPlacedBuilding({
          id: 'cot_hygiene',
          type: 'COTTAGE',
          microRow: 2,
          microCol: 2,
        }),
        makeDirectPlacedBuilding({
          id: 'mason_1',
          type: 'STONEMASON',
          microRow: 6,
          microCol: 6,
          assignedWorkers: 1,
          craftQueue: [
            {
              recipeId: 'MILL_FLOUR',
              batchCount: 1,
              outputItem: 'CUT_STONE',
              outputQty: 4,
              paidInputs: { STONE: 4 },
              elapsedSeconds: 5,
              totalSeconds: 30,
            },
          ],
        }),
      ],
    );

    const { assets } = createRealHierarchyTestAssets();
    const sys = new LiveVillagerSystem(assets, createQuackSharedUniforms());
    sys.syncTownState(state, computeMapMicroBounds(state), true);
    sys.update(0.05, 1.0, state, false);

    const internalSys = sys as unknown as {
      syncEquippedTool: (ag: InternalAgentView, toolId: SwappableToolId | null) => void;
      attachCarryLoad: (ag: InternalAgentView, item: StorableItemId) => void;
      clearCarryLoad: (ag: InternalAgentView) => void;
      setAgentRoleToolsVisible: (ag: InternalAgentView, visible: boolean) => void;
    };

    const mason = getInternalAgents(sys).find((a) => a.assignment.buildingId === 'mason_1')!;
    expect(mason).toBeDefined();
    expect(mason.modelId).toBe('villager_stonemason');

    // Stonemason has BOTH Prop_Mallet (under Tool_Socket) and Prop_Chisel (under Forearm_L)
    const builtInProps = collectBuiltInProps(mason.rig.root);
    expect(builtInProps.map((p) => p.name).sort()).toEqual(['Prop_Chisel', 'Prop_Mallet']);

    // 1. At active specialist station with no dynamic tool or crate: built-in props visible
    internalSys.setAgentRoleToolsVisible(mason, true);
    expect(builtInProps.every((p) => p.visible)).toBe(true);

    // 2. Equipping ANY dynamic Tool_Socket tool hides ALL built-in Prop_* meshes
    for (const toolId of VILLAGER_SWAPPABLE_TOOL_IDS) {
      internalSys.syncEquippedTool(mason, toolId);
      expect(mason.equippedToolMesh).not.toBeNull();
      expect(mason.equippedToolMesh!.visible).toBe(true);
      expect(
        builtInProps.every((p) => !p.visible),
        `Built-in Prop_* must hide while ${toolId} is mounted`,
      ).toBe(true);
    }

    // 3. Attaching a Carry_Socket load hides BOTH built-in Prop_* AND dynamic Tool_Socket mesh
    internalSys.attachCarryLoad(mason, 'CUT_STONE');
    expect(mason.carryMesh).not.toBeNull();
    expect(mason.carryMesh!.parent).toBe(mason.rig.carrySocket);
    expect(builtInProps.every((p) => !p.visible)).toBe(true);
    expect(mason.equippedToolMesh!.visible).toBe(false);

    // 4. Clearing Carry_Socket while dynamic tool is still mounted reveals ONLY the dynamic tool
    internalSys.clearCarryLoad(mason);
    expect(mason.carryMesh).toBeNull();
    expect(mason.equippedToolMesh!.visible).toBe(true);
    expect(builtInProps.every((p) => !p.visible)).toBe(true);

    // 5. Detaching dynamic tool restores specialist Prop_Mallet + Prop_Chisel automatically!
    internalSys.syncEquippedTool(mason, null);
    expect(mason.equippedToolMesh).toBeNull();
    expect(builtInProps.every((p) => p.visible)).toBe(true);

    sys.dispose();
  });
});

describe('Part 2 — pickVillagerAtCursor & Two-Stage Cursor-Reactive Villager Behavior + Contextual Dialogue', () => {
  it('hits visible villagers via 3D vertical capsule + 2D screen radius and rejects capsule/screen misses or hidden rigs', () => {
    let state = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 4_000_000,
    });
    state = attachBuildingsToTown(state, [
      makeDirectPlacedBuilding({
        id: 'cot_pick',
        type: 'COTTAGE',
        microRow: 2,
        microCol: 2,
      }),
    ]);
    const { assets } = createRealHierarchyTestAssets();
    const sys = new LiveVillagerSystem(assets, createQuackSharedUniforms());
    sys.syncTownState(state, computeMapMicroBounds(state), true);
    sys.update(0.05, 1.0, state, false);

    const agents = getInternalAgents(sys);
    expect(agents.length).toBeGreaterThanOrEqual(2);
    const target = agents[0]!;
    const other = agents[1]!;

    // Place target and other far apart so tests are isolated
    (target as { curX: number; curZ: number }).curX = 14.0;
    (target as { curX: number; curZ: number }).curZ = 14.0;
    target.rig.root.position.set(14.0, 0.0, 14.0);

    (other as { curX: number; curZ: number }).curX = 28.0;
    (other as { curX: number; curZ: number }).curZ = 28.0;
    other.rig.root.position.set(28.0, 0.0, 28.0);

    const projectToScreen = (wx: number, wy: number, wz: number) => ({
      x: 400 + (wx - 14.0) * 40,
      y: 300 - (wy - 0.9) * 40 + (wz - 14.0) * 20,
      visible: true,
    });

    // 1. Direct isometric ray through target's torso at (14, 0.85, 14) + cursor within 28px -> hits target.id
    const camOrigin = new THREE.Vector3(24.0, 10.85, 24.0);
    const hitDir = new THREE.Vector3(14.0 - 24.0, 0.85 - 10.85, 14.0 - 24.0).normalize();
    const torsoScreen = projectToScreen(14.0, 0.78 * target.personalScale, 14.0);

    expect(
      sys.pickVillagerAtCursor(
        camOrigin,
        hitDir,
        projectToScreen,
        torsoScreen.x + 9,
        torsoScreen.y - 6,
        28,
      ),
    ).toBe(target.id);

    // 2. Ray passes inside capsule, but cursor screen distance > maxRadiusPx (45px > 28px) -> null
    expect(
      sys.pickVillagerAtCursor(
        camOrigin,
        hitDir,
        projectToScreen,
        torsoScreen.x + 45,
        torsoScreen.y,
        28,
      ),
    ).toBeNull();

    // 3. Screen coords near anchor, but 3D ray misses vertical capsule laterally by 1.5u (> 0.62u) -> null
    const missDir = new THREE.Vector3(15.8 - 24.0, 0.85 - 10.85, 14.0 - 24.0).normalize();
    expect(
      sys.pickVillagerAtCursor(
        camOrigin,
        missDir,
        projectToScreen,
        torsoScreen.x,
        torsoScreen.y,
        28,
      ),
    ).toBeNull();

    // 4. Hidden root mesh is ignored -> null
    target.rig.root.visible = false;
    expect(
      sys.pickVillagerAtCursor(
        camOrigin,
        hitDir,
        projectToScreen,
        torsoScreen.x,
        torsoScreen.y,
        28,
      ),
    ).toBeNull();
    target.rig.root.visible = true;

    // 5. Sleeping villagers are ignored on cursor hover (default includeSleeping = false)
    //    and do not block hovering an awake villager in the same ray/screen region;
    //    explicit tap picking (`includeSleeping = true`) can still hit them.
    target.isSleepingSeated = true;
    expect(
      sys.pickVillagerAtCursor(
        camOrigin,
        hitDir,
        projectToScreen,
        torsoScreen.x,
        torsoScreen.y,
        28,
      ),
    ).toBeNull();
    expect(
      sys.pickVillagerAtCursor(
        camOrigin,
        hitDir,
        projectToScreen,
        torsoScreen.x,
        torsoScreen.y,
        28,
        true,
      ),
    ).toBe(target.id);

    // Place awake `other` right behind sleeping `target` and verify hover picks `other`
    (other as { curX: number; curZ: number }).curX = 14.0;
    (other as { curX: number; curZ: number }).curZ = 14.0;
    other.rig.root.position.set(14.0, 0.0, 14.0);
    expect(
      sys.pickVillagerAtCursor(
        camOrigin,
        hitDir,
        projectToScreen,
        torsoScreen.x,
        torsoScreen.y,
        28,
      ),
    ).toBe(other.id);
    target.isSleepingSeated = false;

    sys.dispose();
  });

  it('does not wake up or trigger hover reactions/dialogue for sleeping workers or idle sleeping haulers', () => {
    let state = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 4_500_000,
    });
    const emptyFarm = makeDirectPlacedBuilding({
      id: 'farm_sleep',
      type: 'FARM_PLOT',
      microRow: 6,
      microCol: 6,
      assignedWorkers: 1,
      cropBeds: [
        { bedIndex: 0, seedId: null, elapsedSeconds: 0, totalSeconds: 0 },
        { bedIndex: 1, seedId: null, elapsedSeconds: 0, totalSeconds: 0 },
      ],
    });
    const idleDepot = makeDirectPlacedBuilding({
      id: 'depot_sleep',
      type: 'WOOD_STORAGE',
      microRow: 12,
      microCol: 6,
      assignedWorkers: 1,
      haulerTrip: null,
    });
    const cot = makeDirectPlacedBuilding({
      id: 'cot_sleep',
      type: 'COTTAGE',
      microRow: 12,
      microCol: 12,
      level: 3,
    });
    state = attachBuildingsToTown(
      { ...state, pantryRations: 300, worldClockSeconds: 1900 },
      [emptyFarm, idleDepot, cot],
    );

    const { assets } = createRealHierarchyTestAssets();
    const sys = new LiveVillagerSystem(assets, createQuackSharedUniforms());
    sys.syncTownState(state, computeMapMicroBounds(state), true);

    const agents = getInternalAgents(sys);
    const sleepingFarmer = agents.find((a) => a.assignment.buildingId === 'farm_sleep')!;
    const sleepingHauler = agents.find((a) => a.assignment.buildingId === 'depot_sleep')!;
    expect(sleepingFarmer.isSleepingSeated).toBe(true);
    expect(sleepingHauler.isSleepingSeated).toBe(true);

    let t = 0;
    const step = (sec: number) => {
      const steps = Math.max(1, Math.round(sec / 0.05));
      for (let i = 0; i < steps; i += 1) {
        t += 0.05;
        sys.update(0.05, t, state, true);
      }
    };

    // Direct hover over the sleeping farmer must NOT wake them, open dialogue, look up, or emit greet SFX
    const camFarmer = new THREE.Vector3(sleepingFarmer.curX + 12, 22, sleepingFarmer.curZ + 12);
    sys.setCursorHover(sleepingFarmer.id, camFarmer);
    step(1.2);
    expect(sleepingFarmer.isSleepingSeated).toBe(true);
    expect(sleepingFarmer.hoverDwellSec).toBe(0);
    expect(sleepingFarmer.hoverLingerSec).toBe(0);
    expect(sys.getHoveredVillagerId()).toBeNull();
    expect(sys.getActiveVillagerDialogue()).toBeNull();
    expect(sys.consumePendingGreetAudioPos()).toBeNull();

    // Direct hover over the sleeping idle hauler must NOT wake them or flag depot distraction
    const camHauler = new THREE.Vector3(sleepingHauler.curX + 12, 22, sleepingHauler.curZ + 12);
    sys.setCursorHover(sleepingHauler.id, camHauler);
    step(1.2);
    expect(sleepingHauler.isSleepingSeated).toBe(true);
    expect(sleepingHauler.hoverDwellSec).toBe(0);
    expect(sys.getHoveredVillagerId()).toBeNull();
    expect(sys.getActiveVillagerDialogue()).toBeNull();
    expect(sys.getDistractedHaulerStorageIds().has('depot_sleep')).toBe(false);

    sys.dispose();
  });

  it('drives Stage 1 (0.2s look-up + turn) and Stage 2 (0.8s wave / left-arm tool wave / hauler cargo cradle + contextual dialogue, hungry override, 3.6s rotation & clean exit)', () => {
    let state = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 5_000_000,
    });

    const camp = makeDirectPlacedBuilding({
      id: 'camp_1',
      type: 'LOGGING_CAMP',
      microRow: 6,
      microCol: 6,
      assignedWorkers: 1,
    });
    const farmEmpty = makeDirectPlacedBuilding({
      id: 'farm_1',
      type: 'FARM_PLOT',
      microRow: 6,
      microCol: 12,
      assignedWorkers: 1,
      cropBeds: [
        { bedIndex: 0, seedId: null, elapsedSeconds: 0, totalSeconds: 0 },
        { bedIndex: 1, seedId: null, elapsedSeconds: 0, totalSeconds: 0 },
      ],
    });
    const depot = makeDirectPlacedBuilding({
      id: 'depot_1',
      type: 'WOOD_STORAGE',
      microRow: 12,
      microCol: 6,
      assignedWorkers: 1,
      haulerTrip: {
        phase: 'TO_DROPOFF',
        targetBuildingId: 'camp_1',
        cargo: { MILLED_LUMBER: 6 },
        carryUnits: 6,
        legElapsedSeconds: 1.2,
        legTotalSeconds: 4.5,
      },
    });
    const extraCottage = makeDirectPlacedBuilding({
      id: 'cot_extra',
      type: 'COTTAGE',
      microRow: 12,
      microCol: 12,
      level: 5,
    });

    state = attachBuildingsToTown({ ...state, pantryRations: 800 }, [
      camp,
      farmEmpty,
      depot,
      extraCottage,
    ]);

    const bounds = computeMapMicroBounds(state);
    const { assets } = createRealHierarchyTestAssets();
    const sys = new LiveVillagerSystem(assets, createQuackSharedUniforms());
    sys.syncTownState(state, bounds, true);
    sys.update(0.05, 0.05, state, false);

    const agents = getInternalAgents(sys);
    const idleVillager = agents.find((a) => a.assignment.kind === 'IDLE_ROAM' && !a.isMayor)!;
    const lumberjack = agents.find((a) => a.assignment.buildingId === 'camp_1')!;
    const farmer = agents.find((a) => a.assignment.buildingId === 'farm_1')!;
    const hauler = agents.find((a) => a.assignment.buildingId === 'depot_1')!;

    expect(idleVillager).toBeDefined();
    expect(lumberjack).toBeDefined();
    expect(farmer).toBeDefined();
    expect(hauler).toBeDefined();

    const stepHover = (seconds: number, night = false, raining = false) => {
      const steps = Math.max(1, Math.round(seconds / 0.05));
      const dt = seconds / steps;
      for (let i = 0; i < steps; i += 1) {
        tClock += dt;
        sys.update(dt, tClock, state, night, raining);
      }
    };
    let tClock = 0.05;

    // -------------------------------------------------------------------------
    // A. Unencumbered Villager: Stage 1 (0.2s) -> Stage 2 (0.8s) -> 3.6s Rotate -> Linger -> Exit
    // -------------------------------------------------------------------------
    const camForIdle = new THREE.Vector3(
      idleVillager.curX + 14,
      24,
      idleVillager.curZ + 14,
    );
    const expectedIdleCamYaw = Math.atan2(
      camForIdle.x - idleVillager.curX,
      camForIdle.z - idleVillager.curZ,
    );
    // Start facing away from camera and walking briskly
    idleVillager.facingY = normalizeAngleDiff(expectedIdleCamYaw + Math.PI * 0.85);
    idleVillager.curSpeed = 1.6;

    sys.setCursorHover(idleVillager.id, camForIdle);
    stepHover(0.20); // 0.20s Stage 1

    expect(idleVillager.curSpeed).toBeLessThan(0.5);
    expect(Math.abs(normalizeAngleDiff(expectedIdleCamYaw - idleVillager.facingY))).toBeLessThan(
      0.55,
    );
    expect(idleVillager.poseBlender.current.lookPitch).toBeLessThan(-0.35);
    expect(sys.getActiveVillagerDialogue()).toBeNull();

    // Advance to 0.80s total hover -> Stage 2 overhead RIGHT-arm wave + dialogue bubble
    stepHover(0.60);
    expect(idleVillager.poseBlender.current.lookPitch).toBeLessThan(-0.45);
    expect(idleVillager.poseBlender.current.armRPitch).toBeLessThan(-1.85);

    const bubble1 = sys.getActiveVillagerDialogue();
    expect(bubble1).not.toBeNull();
    expect(bubble1!.villagerId).toBe(idleVillager.id);
    expect(bubble1!.speakerTitle).toBe('Villager');
    expect(bubble1!.mood).toBe('cheerful');
    expect(bubble1!.text.length).toBeGreaterThan(8);
    expect(bubble1!.worldY).toBeGreaterThan(idleVillager.rig.root.position.y + 1.7);

    // Dusk/Night & Rain mood awareness on idle villager
    stepHover(0.05, true, false);
    expect(sys.getActiveVillagerDialogue()!.mood).toBe('evening');
    stepHover(0.05, false, true);
    expect(sys.getActiveVillagerDialogue()!.mood).toBe('evening');
    expect(sys.getActiveVillagerDialogue()!.text.toLowerCase()).toMatch(/rain|drizzle|pond|farm/);

    // Single dialogue box invariant: holding hover stays locked to ONE dialogue line (never rotates mid-hover!)
    stepHover(0.05, false, false);
    const singleHoverLine = sys.getActiveVillagerDialogue()!.text;
    stepHover(3.5, false, false); // total dwell ~ 4.45s (< 6.8s comfortable reading cap)
    expect(sys.getActiveVillagerDialogue()).not.toBeNull();
    expect(sys.getActiveVillagerDialogue()!.text).toBe(singleHoverLine);

    // Cursor slip (0.90s < 1.8s linger) keeps the single dialogue bubble alive so the player can finish reading
    sys.setCursorHover(null);
    stepHover(0.90);
    expect(sys.getActiveVillagerDialogue()).not.toBeNull();
    expect(sys.getActiveVillagerDialogue()!.text).toBe(singleHoverLine);

    // Stationary cursor returned over same villager -> after ~6.8s total hover, dialogue closes & villager resumes normal life!
    sys.setCursorHover(idleVillager.id, camForIdle, false);
    for (let i = 0; i < 65; i += 1) {
      sys.setCursorHover(idleVillager.id, camForIdle, false);
      stepHover(0.05, false, false);
    }
    expect(sys.getActiveVillagerDialogue()).toBeNull();
    expect(sys.getHoveredVillagerId()).toBeNull();
    expect(idleVillager.hoverDwellSec).toBe(0);
    expect(idleVillager.poseBlender.current.armRPitch).toBeGreaterThan(-0.85);
    expect(idleVillager.poseBlender.current.lookPitch).toBeGreaterThan(-0.25);

    // Even if another villager passes under the unmoved stationary cursor (`cursorMoved = false`), they do NOT pop dialogue
    sys.setCursorHover(lumberjack.id, camForIdle, false);
    stepHover(0.90);
    expect(sys.getActiveVillagerDialogue()).toBeNull();

    // Moving cursor off onto grass and back onto the villager greets freshly with their next line
    sys.setCursorHover(null, undefined, true);
    stepHover(0.10);
    sys.setCursorHover(idleVillager.id, camForIdle, true);
    stepHover(0.80);
    const revisitBubble = sys.getActiveVillagerDialogue();
    expect(revisitBubble).not.toBeNull();
    expect(revisitBubble!.text).not.toBe(singleHoverLine);

    // Full exit (> 1.8s linger) resets dialogue & lowers waving arm cleanly
    sys.setCursorHover(null, undefined, true);
    stepHover(1.95);
    expect(sys.getActiveVillagerDialogue()).toBeNull();
    expect(idleVillager.hoverDwellSec).toBe(0);
    expect(idleVillager.poseBlender.current.armRPitch).toBeGreaterThan(-0.85);
    expect(idleVillager.poseBlender.current.lookPitch).toBeGreaterThan(-0.25);

    // -------------------------------------------------------------------------
    // B. Right-Hand Tool Specialist (`villager_lumberjack` holding `Prop_FellingAxe`)
    // -------------------------------------------------------------------------
    const camBehindLumberjack = new THREE.Vector3(
      lumberjack.curX - Math.sin(lumberjack.facingY) * 14,
      24,
      lumberjack.curZ - Math.cos(lumberjack.facingY) * 14,
    );
    const expectedLumberCamYaw = Math.atan2(
      camBehindLumberjack.x - lumberjack.curX,
      camBehindLumberjack.z - lumberjack.curZ,
    );

    sys.setCursorHover(lumberjack.id, camBehindLumberjack);
    stepHover(0.20);
    expect(lumberjack.poseBlender.current.lookPitch).toBeLessThan(-0.35);

    stepHover(0.60); // 0.80s Stage 2
    // Camera was >75 deg behind shoulder -> root yaw rotated cleanly so neck never twists unnaturally
    expect(
      Math.abs(normalizeAngleDiff(expectedLumberCamYaw - lumberjack.facingY)),
    ).toBeLessThan(0.35);
    // Holds Prop_FellingAxe safely low in RIGHT hand while waving high overhead with FREE LEFT ARM!
    expect(lumberjack.roleToolsVisible).toBe(true);
    expect(lumberjack.poseBlender.current.armLPitch).toBeLessThan(-1.85);
    expect(lumberjack.poseBlender.current.armRPitch).toBeGreaterThan(-0.55);

    const lumberBubble = sys.getActiveVillagerDialogue();
    expect(lumberBubble).not.toBeNull();
    expect(lumberBubble!.speakerTitle).toBe('Lumberjack');
    expect(lumberBubble!.mood).toBe('busy');

    // Hungry town override (`pantryRations = 0`) switches dialogue to `'hungry'` mood
    const fedState = state;
    state = { ...state, pantryRations: 0 };
    stepHover(0.05);
    const hungryBubble = sys.getActiveVillagerDialogue()!;
    expect(hungryBubble.mood).toBe('hungry');
    expect(hungryBubble.text.toLowerCase()).toMatch(/pantry|empty|bread|stomach|rations/);
    state = fedState;

    sys.setCursorHover(null);
    stepHover(1.95);

    // -------------------------------------------------------------------------
    // C. Two-Handed Crate Hauler (`Carry_Socket` carrying Milled Lumber)
    // -------------------------------------------------------------------------
    const camForHauler = new THREE.Vector3(hauler.curX + 12, 22, hauler.curZ + 12);
    sys.setCursorHover(hauler.id, camForHauler);
    stepHover(0.80);

    expect(hauler.carryResource).toBe('MILLED_LUMBER');
    expect(hauler.curSpeed).toBeLessThan(0.25);
    expect(hauler.poseBlender.current.lookPitch).toBeLessThan(-0.45);
    // Both arms remain cradling the carried lumber load (never dropping crate to wave!)
    expect(hauler.poseBlender.current.armLPitch).toBeLessThan(-0.50);
    expect(hauler.poseBlender.current.armRPitch).toBeLessThan(-0.50);

    const haulerBubble = sys.getActiveVillagerDialogue()!;
    expect(haulerBubble.speakerTitle).toBe('Hauler');
    expect(haulerBubble.text).toContain('Milled Lumber');

    sys.setCursorHover(null);
    stepHover(1.95);

    // -------------------------------------------------------------------------
    // D. State-Aware Farmer Dialogue: Sleeping on Empty Soil vs Planted Growing Crops
    // -------------------------------------------------------------------------
    const camForFarmer = new THREE.Vector3(farmer.curX + 12, 22, farmer.curZ + 12);
    expect(farmer.isSleepingSeated).toBe(true);
    // Hovering a sleeping farmer must NOT wake them up or open a dialogue bubble
    sys.setCursorHover(farmer.id, camForFarmer);
    stepHover(0.80);
    expect(farmer.isSleepingSeated).toBe(true);
    expect(sys.getActiveVillagerDialogue()).toBeNull();

    // Explicit tap-to-greet can still wake the farmer and show empty-soil contextual dialogue
    expect(sys.triggerVillagerTapGreeting(farmer.id, camForFarmer, 1.2)).not.toBeNull();
    stepHover(0.05);
    const emptyFarmBubble = sys.getActiveVillagerDialogue()!;
    expect(emptyFarmBubble.speakerTitle).toBe('Farmer');
    expect(emptyFarmBubble.text.toLowerCase()).toMatch(/open soil|furrows|seed|loam/);
    sys.clearVillagerTapGreeting();
    sys.setCursorHover(null);
    stepHover(1.95);

    // Plant a growing crop bed on farm_1 so the farmer wakes to tend crops and responds to hover!
    state = {
      ...state,
      tiles: state.tiles.map((t) =>
        t.building?.id === 'farm_1'
          ? {
              ...t,
              building: {
                ...t.building,
                cropBeds: [
                  {
                    bedIndex: 0,
                    seedId: 'SEED_CARROT',
                    elapsedSeconds: 25,
                    totalSeconds: 120,
                  },
                ],
              },
            }
          : t,
      ),
    };
    stepHover(0.15);
    expect(farmer.isSleepingSeated).toBe(false);
    sys.setCursorHover(farmer.id, camForFarmer);
    stepHover(0.80);
    const growingFarmBubble = sys.getActiveVillagerDialogue()!;
    expect(growingFarmBubble.speakerTitle).toBe('Farmer');
    expect(growingFarmBubble.mood).toBe('busy');
    expect(growingFarmBubble.text).not.toBe(emptyFarmBubble.text);
    expect(growingFarmBubble.text.toLowerCase()).toMatch(/crops|rows|sprouts|beds/);

    // -------------------------------------------------------------------------
    // E. Mobile Touch Tap-to-Greet (instant Stage-2 wave + dialogue, repeat-tap line advance, & expiry)
    // -------------------------------------------------------------------------
    sys.setCursorHover(null);
    stepHover(1.95);
    expect(sys.getActiveVillagerDialogue()).toBeNull();

    const tapPos = sys.triggerVillagerTapGreeting(farmer.id, camForFarmer, 1.2);
    expect(tapPos).not.toBeNull();
    stepHover(0.05); // Immediately in Stage 2 without waiting 0.65s!
    const tapBubble1 = sys.getActiveVillagerDialogue();
    expect(tapBubble1).not.toBeNull();
    expect(tapBubble1!.villagerId).toBe(farmer.id);

    // Tapping the same villager again rotates immediately to their next contextual line!
    sys.triggerVillagerTapGreeting(farmer.id, camForFarmer, 1.2);
    stepHover(0.05);
    const tapBubble2 = sys.getActiveVillagerDialogue();
    expect(tapBubble2).not.toBeNull();
    expect(tapBubble2!.text).not.toBe(tapBubble1!.text);

    // Expires cleanly once hold + linger elapse
    stepHover(1.85);
    expect(sys.getActiveVillagerDialogue()).toBeNull();

    // Verify superseded legacy wheat_farm / wheat_storage / retired _t* aliases are pruned from BOOT_ESSENTIAL_MODEL_IDS while active farm_plot_lv1 preloads
    for (const prunedId of ['wheat_farm_t1', 'wheat_storage_t1', 'farm_plot_t1'] as const) {
      expect(HERO_SLICE_MODEL_IDS).toContain(prunedId);
      expect(BOOT_ESSENTIAL_MODEL_IDS).not.toContain(prunedId);
    }
    expect(BOOT_ESSENTIAL_MODEL_IDS).toContain('farm_plot_lv1');

    sys.dispose();
  });
});

describe('Part 3 — Core Material Unit-Cap Parity, Physical Arrival Gating & Mouse-Distraction Job Delay', () => {
  it('reports exact direct per-material unit counts and /cap limits without shared weight coupling', () => {
    const base = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 5_000_000,
    });
    // TH2 direct material caps: Wood 850, Stone 700, Wheat 240, Milled Lumber 220
    const state: TownState = {
      ...base,
      tiles: base.tiles.map((t) =>
        t.building?.type === 'TOWN_HALL'
          ? { ...t, building: { ...t.building, level: 2 } }
          : t,
      ),
      inventory: {
        WOOD: 520,
        STONE: 440,
        WHEAT: 120,
      },
    };
    const caps = calculateCoreMaterialCaps(state);
    const wood = describeCoreMaterialCapacity(state.inventory, caps, 'WOOD');
    const stone = describeCoreMaterialCapacity(state.inventory, caps, 'STONE');
    const wheat = describeCoreMaterialCapacity(state.inventory, caps, 'WHEAT');

    expect(wood.stored).toBe(520);
    expect(wood.cap).toBe(850);
    expect(wood.freeUnits).toBe(330);
    expect(wood.isFull).toBe(false);

    expect(stone.stored).toBe(440);
    expect(stone.cap).toBe(700);
    expect(stone.freeUnits).toBe(260);
    expect(stone.isFull).toBe(false);

    expect(wheat.stored).toBe(120);
    expect(wheat.cap).toBe(260);
    expect(wheat.freeUnits).toBe(140);
    expect(wheat.isFull).toBe(false);

    // Adding Milled Lumber NEVER shrinks or touches Wood's independent unit cap
    const mixedWood = describeCoreMaterialCapacity(
      { ...state.inventory, MILLED_LUMBER: 10 },
      caps,
      'WOOD',
    );
    const mixedLumber = describeCoreMaterialCapacity(
      { ...state.inventory, MILLED_LUMBER: 10 },
      caps,
      'MILLED_LUMBER',
    );
    expect(mixedWood.stored).toBe(520);
    expect(mixedWood.cap).toBe(850);
    expect(mixedWood.freeUnits).toBe(330);
    expect(mixedLumber.stored).toBe(10);
    expect(mixedLumber.cap).toBe(160);
    expect(mixedLumber.freeUnits).toBe(150);

    // Surplus regression: exceeding hard cap NEVER inflates cap
    const th1Caps = calculateCoreMaterialCaps(base);
    const th1SurplusInv = { WOOD: 520, STONE: 420, WHEAT: 220 };
    const th1Wood = describeCoreMaterialCapacity(th1SurplusInv, th1Caps, 'WOOD');
    const th1Stone = describeCoreMaterialCapacity(th1SurplusInv, th1Caps, 'STONE');
    const th1Wheat = describeCoreMaterialCapacity(th1SurplusInv, th1Caps, 'WHEAT');

    expect(th1Wood).toMatchObject({
      stored: 520,
      cap: 450,
      freeUnits: 0,
      isFull: true,
      fillRatio: 1,
    });
    expect(th1Stone).toMatchObject({
      stored: 420,
      cap: 360,
      freeUnits: 0,
      isFull: true,
      fillRatio: 1,
    });
    expect(th1Wheat).toMatchObject({
      stored: 220,
      cap: 150,
      freeUnits: 0,
      isFull: true,
      fillRatio: 1,
    });
  });

  it('formats unified Needed / Owned cost ratios and tooltips consistently in compact and spaced modes', () => {
    expect(formatCostRatio(50, 120)).toBe('50/120');
    expect(formatCostRatio(50, 120, false)).toBe('50/120');
    expect(formatCostRatio(50, 120, true)).toBe('50 / 120');
    expect(formatCostRatio(200, 15, true)).toBe('200 / 15');
    expect(formatCostRatio(1_500, 12_400, true)).toBe('1,500 / 12.4k');
    expect(formatCostTooltip('Wood', 50, 120)).toBe('Wood: 50 / 120');
    expect(formatCostTooltip('Cut Stone', 200, 15)).toBe('Cut Stone: 200 / 15');
  });

  it('gates construction and worker production on physical arrival and delays job start when distracted by mouse hover', () => {
    const runBuilderCommuteScenario = (distractWithMouse: boolean): {
      readonly arrivalTimeSec: number;
      readonly remainingDuringWalk: number;
      readonly remainingAfterArrivalTick: number;
    } => {
      let state = generateInitialTownState({
        populateWilderness: false,
        initialTrueTimestampMillis: 10_000_000,
      });
      state = {
        ...state,
        pantryRations: 400,
        inventory: { ...state.inventory, WOOD: 300, STONE: 300, WHEAT: 100 },
      };

      // Place a new Cottage far from Town Hall with awaitPhysicalArrival: true
      const bounds = computeMapMicroBounds(state);
      const farRow = bounds.grassMinMicroRow;
      const farCol = bounds.grassMinMicroCol;
      const placed = confirmBuildPlacement(state, 'COTTAGE', farRow, farCol, false, {
        awaitPhysicalArrival: true,
      });
      expect(placed.ok).toBe(true);
      if (!placed.ok) throw new Error(placed.message);
      state = placed.newState;

      const cottage = state.tiles.find((t) => t.building?.type === 'COTTAGE')!.building!;
      expect(cottage.builderArrived).toBe(false);
      const initialBuildTotal = cottage.constructionSecondsRemaining;

      // Floating world bubble reports "constructing" with workerArrived: false ("En route", 0% progress)
      const enrouteBubble = collectWorldActionBubbles(state, null).find(
        (wb) => wb.buildingId === cottage.id,
      );
      expect(enrouteBubble).toBeDefined();
      expect(enrouteBubble!.kind).toBe('constructing');
      expect(enrouteBubble!.workerArrived).toBe(false);
      expect(enrouteBubble!.progressRatio).toBe(0);

      const { assets } = createRealHierarchyTestAssets();
      const sys = new LiveVillagerSystem(assets, createQuackSharedUniforms());
      let builderArrivedAtSec = -1;
      let tSec = 0;

      sys.setCallbacks({
        onBuilderArrived: (bId) => {
          if (bId === cottage.id && builderArrivedAtSec < 0) {
            builderArrivedAtSec = tSec;
            const arrivedRes = markJobWorkerArrived(state, 'BUILDER', bId);
            if (arrivedRes.ok) state = arrivedRes.newState;
          }
        },
      });
      sys.syncTownState(state, bounds, true);

      const builder = getInternalAgents(sys).find(
        (a) => a.assignment.kind === 'BUILD_CONSTRUCTION',
      )!;
      expect(builder).toBeDefined();

      // Step 0.5s so builder starts walking, then optionally hover mouse cursor for 2.5s to distract them!
      let remainingDuringWalk = initialBuildTotal;
      for (let step = 1; step <= 400; step += 1) {
        const dt = 0.05;
        tSec = Number((step * dt).toFixed(4));

        if (distractWithMouse && tSec >= 0.5 && tSec <= 3.0) {
          sys.setCursorHover(
            builder.id,
            new THREE.Vector3(builder.curX + 10, 20, builder.curZ + 10),
          );
        } else {
          sys.setCursorHover(null);
        }

        sys.update(dt, tSec, state, false);

        // Advance authoritative local simulation every 1.0s with autoCompleteArrivedClearing: false
        if (step % 20 === 0) {
          const tickRes = applyElapsedTrueTime(
            state,
            state.lastTrueTimestampMillis + 1000,
            {
              autoCompleteArrivedClearing: false,
            },
          );
          expect(tickRes.ok).toBe(true);
          if (tickRes.ok) state = tickRes.newState;

          const curCot = getBuildingById(state, cottage.id)!;
          if (builderArrivedAtSec < 0) {
            // Must NOT tick down a single millisecond while builder is still en route!
            remainingDuringWalk = curCot.constructionSecondsRemaining;
            expect(remainingDuringWalk).toBe(initialBuildTotal);
          }
        }

        if (builderArrivedAtSec > 0 && tSec >= builderArrivedAtSec + 1.1) {
          break;
        }
      }

      expect(builderArrivedAtSec).toBeGreaterThan(0.5);
      // Step 2 full seconds after arrival and verify construction timer IS now counting down!
      const afterTick = applyElapsedTrueTime(state, state.lastTrueTimestampMillis + 2000, {
        autoCompleteArrivedClearing: false,
      });
      expect(afterTick.ok).toBe(true);
      if (afterTick.ok) state = afterTick.newState;
      const afterCot = getBuildingById(state, cottage.id)!;
      sys.dispose();

      return {
        arrivalTimeSec: builderArrivedAtSec,
        remainingDuringWalk,
        remainingAfterArrivalTick: afterCot.constructionSecondsRemaining,
      };
    };

    const undistracted = runBuilderCommuteScenario(false);
    const distracted = runBuilderCommuteScenario(true);

    //Distracting the builder with the mouse cursor physically delays arrival & job start by ~2.5s!
    expect(distracted.arrivalTimeSec).toBeGreaterThan(undistracted.arrivalTimeSec + 2.0);
    expect(undistracted.remainingAfterArrivalTick).toBeLessThan(undistracted.remainingDuringWalk);
    expect(distracted.remainingAfterArrivalTick).toBeLessThan(distracted.remainingDuringWalk);

    // Verify worker assignment (`awaitPhysicalArrival: true`) suppresses world en-route badges (reserved strictly for construction & clearing), holds 0 food drain & 0 production until arrival, and pauses Hauler trips on hover
    let farmState = generateInitialTownState({
      populateWilderness: false,
      initialTrueTimestampMillis: 20_000_000,
    });
    const campPlaced = makeDirectPlacedBuilding({
      id: 'camp_arrival',
      type: 'LOGGING_CAMP',
      microRow: 2,
      microCol: 2,
      assignedWorkers: 0,
    });
    const depotPlaced = makeDirectPlacedBuilding({
      id: 'depot_pause',
      type: 'WOOD_STORAGE',
      microRow: 8,
      microCol: 8,
      assignedWorkers: 1,
      haulerTrip: {
        phase: 'TO_DROPOFF',
        targetBuildingId: 'camp_arrival',
        cargo: { WOOD: 10 },
        carryUnits: 40,
        legElapsedSeconds: 1.0,
        legTotalSeconds: 8.0,
      },
    });
    const cotPlaced = makeDirectPlacedBuilding({
      id: 'cot_arrival',
      type: 'COTTAGE',
      microRow: 8,
      microCol: 2,
      level: 3,
    });
    farmState = attachBuildingsToTown({ ...farmState, pantryRations: 300 }, [
      campPlaced,
      depotPlaced,
      cotPlaced,
    ]);
    const campTile = farmState.tiles.find((t) => t.building?.id === 'camp_arrival')!;
    const assignRes = assignWorkers(farmState, campTile.row, campTile.col, 1, {
      awaitPhysicalArrival: true,
    });
    expect(assignRes.ok).toBe(true);
    if (!assignRes.ok) return;
    farmState = assignRes.newState;

    const campBeforeArrive = getBuildingById(farmState, 'camp_arrival')!;
    expect(campBeforeArrive.workerArrived).toBe(false);
    // Only the already-arrived depot worker drains food; the en-route lumberjack does not drain food or produce wood yet!
    const drainBeforeArrive = calculateFoodDrainPerHour(farmState);
    const campBubble = collectWorldActionBubbles(farmState, null).find(
      (wb) => wb.buildingId === 'camp_arrival',
    );
    // Operational worker assignment shows only the transient `+1 Worker` pop (no persistent en-route world badge)
    expect(campBubble).toBeUndefined();

    // Hovering the active Hauler pauses its legElapsedSeconds in applyElapsedTrueTime!
    const { assets } = createRealHierarchyTestAssets();
    const sys = new LiveVillagerSystem(assets, createQuackSharedUniforms());
    sys.syncTownState(farmState, computeMapMicroBounds(farmState), true);
    const haulerAg = getInternalAgents(sys).find((a) => a.assignment.buildingId === 'depot_pause')!;
    sys.setCursorHover(
      haulerAg.id,
      new THREE.Vector3(haulerAg.curX + 10, 20, haulerAg.curZ + 10),
    );
    for (let i = 0; i < 10; i += 1) {
      sys.update(0.05, (i + 1) * 0.05, farmState, false);
    }
    const distractedIds = sys.getDistractedHaulerStorageIds();
    expect(distractedIds.has('depot_pause')).toBe(true);

    const pausedTick = applyElapsedTrueTime(
      farmState,
      farmState.lastTrueTimestampMillis + 5000,
      {
        autoCompleteArrivedClearing: false,
        pausedHaulerStorageIds: distractedIds,
      },
    );
    expect(pausedTick.ok).toBe(true);
    if (!pausedTick.ok) return;
    // Unarrived lumberjack produced 0 Wood, and distracted Hauler stayed paused at 1.0s!
    expect(getBuildingById(pausedTick.newState, 'camp_arrival')!.cycleSecondsElapsed).toBe(0);
    expect(
      getBuildingById(pausedTick.newState, 'depot_pause')!.haulerTrip?.legElapsedSeconds,
    ).toBe(1.0);

    // Once MARK_JOB_ARRIVED ('WORKER') fires and cursor leaves Hauler, both production/food-drain and hauling advance!
    const arrivedCamp = markJobWorkerArrived(pausedTick.newState, 'WORKER', 'camp_arrival');
    expect(arrivedCamp.ok).toBe(true);
    if (!arrivedCamp.ok) return;
    expect(calculateFoodDrainPerHour(arrivedCamp.newState)).toBeGreaterThan(drainBeforeArrive);
    const resumedTick = applyElapsedTrueTime(
      arrivedCamp.newState,
      arrivedCamp.newState.lastTrueTimestampMillis + 3000,
      {
        autoCompleteArrivedClearing: false,
      },
    );
    expect(resumedTick.ok).toBe(true);
    if (!resumedTick.ok) return;
    expect(
      getBuildingById(resumedTick.newState, 'camp_arrival')!.cycleSecondsElapsed,
    ).toBeGreaterThan(0);
    expect(
      getBuildingById(resumedTick.newState, 'depot_pause')!.haulerTrip?.legElapsedSeconds,
    ).toBe(4.0);
    sys.dispose();
  });
});
