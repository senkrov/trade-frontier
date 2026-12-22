import * as THREE from 'three';
import {
  CELL_WORLD_SIZE,
  ITEM_DEFINITIONS,
  buildingFootprintHeight,
  buildingFootprintWidth,
  doesWallConnectTo,
  getResolvedPathAt,
  isLivestockBuildingType,
  type BuildingType,
  type GroundObstacleKind,
  type LivestockAnimal,
  type LivestockSpecies,
  type LivestockStage,
  type MicroBounds,
  type PathType,
  type PlacedBuilding,
  type StorableItemId,
  type TownState,
} from '../core';
import {
  buildingModelIdFor,
  buildingTierForLevel,
  type AssetRegistry,
  type LocalLightSocket,
} from './assetRegistry';
import { deterministicUnit, evaluateTerrainElevation } from './islandBuilder';
import { DYNAMIC_SHADOW_LAYER, SHADOW_CASTER_LAYER } from './lightingSystem';
import {
  createQuackMaterial,
  type QuackMaterialKind,
  type QuackSharedUniforms,
} from './quackShader';

export interface AnimatedRotorSpec {
  readonly node: THREE.Object3D;
  readonly axis: 'x' | 'z';
  readonly speed: number;
}

export interface BuiltV2BuildingVisual {
  readonly group: THREE.Group;
  readonly baseModelId: string | null;
  readonly extraSockets: readonly LocalLightSocket[];
  readonly extraRotors: readonly AnimatedRotorSpec[];
}

export interface BuiltV2DecorVisual {
  readonly group: THREE.Group;
  readonly sockets: readonly LocalLightSocket[];
  readonly flameNode?: THREE.Object3D;
}

interface SheepRig {
  readonly root: THREE.Group;
  readonly head: THREE.Group;
  readonly legs: readonly THREE.Object3D[];
  readonly earL?: THREE.Object3D;
  readonly earR?: THREE.Object3D;
  readonly tail?: THREE.Object3D;
  readonly earBaseRotZ: number;
}

type SheepMode = 'GRAZE' | 'WALK' | 'IDLE' | 'BLEAT_LOOK';

export interface PenObstacleRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface SpeciesPenLayout {
  readonly halfSpan: number;
  readonly obstacles: readonly PenObstacleRect[];
  readonly troughApron: { readonly x: number; readonly z: number };
  readonly troughLookAt: { readonly x: number; readonly z: number };
}

interface SheepAgent {
  readonly rig: SheepRig;
  readonly pastureBuildingId: string;
  readonly animalId: string;
  readonly species: LivestockSpecies;
  stage: LivestockStage;
  readonly modelKey: string;
  readonly hasDedicatedModel: boolean;
  readonly slotIndex: number;
  readonly scaleJitter: number;
  readonly ownedMaterials: THREE.ShaderMaterial[];
  curScaleX: number;
  curScaleY: number;
  curScaleZ: number;
  targetScaleX: number;
  targetScaleY: number;
  targetScaleZ: number;
  pastureTier: number;
  troughFeed: number;
  atTrough: boolean;
  pastureCenterX: number;
  pastureCenterZ: number;
  rotated: boolean;
  baseElev: number;
  localX: number;
  localZ: number;
  worldX: number;
  worldZ: number;
  targetX: number;
  targetZ: number;
  facingY: number;
  speed: number;
  mode: SheepMode;
  modeTimer: number;
  modeElapsed: number;
  stridePhase: number;
  seed: number;
  bleatSide: 1 | -1;
  tendedTimer: number;
  tendedShepherdX: number;
  tendedShepherdZ: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  bodyBob: number;
  earWiggle: number;
  tailWag: number;
  tailPitch: number;
  readonly legRot: [number, number, number, number];
}

const OBSTACLE_MODEL_BY_KIND: Record<GroundObstacleKind, string> = {
  BRAMBLES: 'obstacle_brambles',
  DENSE_SHRUB: 'obstacle_dense_shrub',
  FIELD_STONE: 'obstacle_field_stone',
  MOSSY_BOULDER: 'obstacle_mossy_boulder',
};

export interface LivestockFallbackTint {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface LivestockVisualProfile {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly fallbackTint: LivestockFallbackTint | null;
  readonly speedMult: number;
  readonly hopHeight: number;
  readonly strideFreqMult: number;
  readonly separation: number;
}

export function livestockModelIdFor(species: LivestockSpecies, isBaby: boolean): string {
  switch (species) {
    case 'CHICKEN':
      return isBaby ? 'livestock_chick' : 'livestock_chicken';
    case 'SHEEP':
      return isBaby ? 'livestock_lamb' : 'wildlife_sheep';
    case 'COW':
      return isBaby ? 'livestock_calf' : 'livestock_cow';
    case 'PIG':
      return isBaby ? 'livestock_piglet' : 'livestock_pig';
  }
}

/**
 * Returns `true` strictly when the dedicated handcrafted GLB for `modelId` is loaded
 * (distinguishing real `livestock_*` assets from manifest-missing fallback aliases such as
 * `wildlife_sheep` / `wildlife_duck_hen`).
 */
export function hasDedicatedLivestockModel(
  assets: AssetRegistry | undefined,
  modelId: string,
): boolean {
  if (!assets || !assets.hasRealTemplate(modelId)) return false;
  const tpl = assets.getTemplate(modelId);
  return !tpl.isFallback && tpl.id === modelId;
}

/**
 * Computes natural proportions, subtle fallback silhouettes/tints (strictly disabled once
 * dedicated `livestock_*` GLBs land), gentle `READY_FOR_HARVEST` fullness, and lively
 * baby hop/stride cadence across all 4 livestock species.
 */
export function computeLivestockVisualProfile(
  species: LivestockSpecies,
  stage: LivestockStage,
  hasDedicatedModel: boolean,
): LivestockVisualProfile {
  const isBaby = stage === 'BABY';
  const isReady = stage === 'READY_FOR_HARVEST';

  let scaleX = 1.0;
  let scaleY = 1.0;
  let scaleZ = 1.0;
  let fallbackTint: LivestockFallbackTint | null = null;

  if (!hasDedicatedModel) {
    switch (species) {
      case 'CHICKEN':
        if (isBaby) {
          scaleX = 0.46;
          scaleY = 0.50;
          scaleZ = 0.46;
          fallbackTint = { r: 0.97, g: 0.86, b: 0.36, a: 0.52 };
        } else {
          scaleX = 0.80;
          scaleY = 0.88;
          scaleZ = 0.78;
          fallbackTint = { r: 0.84, g: 0.54, b: 0.30, a: 0.28 };
        }
        break;
      case 'SHEEP':
        if (isBaby) {
          scaleX = 0.58;
          scaleY = 0.56;
          scaleZ = 0.56;
          fallbackTint = { r: 0.99, g: 0.97, b: 0.91, a: 0.16 };
        }
        break;
      case 'COW':
        if (isBaby) {
          scaleX = 0.70;
          scaleY = 0.72;
          scaleZ = 0.74;
          fallbackTint = { r: 0.66, g: 0.47, b: 0.31, a: 0.38 };
        } else {
          scaleX = 1.24;
          scaleY = 1.32;
          scaleZ = 1.34;
          fallbackTint = { r: 0.48, g: 0.31, b: 0.20, a: 0.42 };
        }
        break;
      case 'PIG':
        if (isBaby) {
          scaleX = 0.54;
          scaleY = 0.46;
          scaleZ = 0.56;
          fallbackTint = { r: 0.97, g: 0.75, b: 0.72, a: 0.52 };
        } else {
          scaleX = 0.96;
          scaleY = 0.78;
          scaleZ = 0.98;
          fallbackTint = { r: 0.93, g: 0.66, b: 0.62, a: 0.48 };
        }
        break;
    }
  }

  // Gentle mature fullness for `READY_FOR_HARVEST` animals (never gaudy or neon)
  if (isReady) {
    scaleX *= 1.09;
    scaleY *= 1.05;
    scaleZ *= 1.09;
  }

  const baseSpeedMult =
    species === 'CHICKEN' ? 1.14 : species === 'COW' ? 0.78 : species === 'PIG' ? 0.88 : 1.0;
  const speedMult = isBaby
    ? baseSpeedMult * 1.24
    : isReady
      ? baseSpeedMult * 0.86
      : baseSpeedMult;

  const hopHeight = isBaby
    ? species === 'COW'
      ? 0.048
      : 0.058
    : species === 'CHICKEN'
      ? 0.044
      : isReady
        ? 0.028
        : 0.032;

  const baseStrideFreq =
    species === 'CHICKEN' ? 1.42 : species === 'COW' ? 0.80 : species === 'PIG' ? 1.08 : 1.0;
  const strideFreqMult = isBaby ? baseStrideFreq * 1.35 : baseStrideFreq;

  const separation = isBaby
    ? species === 'COW'
      ? 0.56
      : 0.46
    : species === 'CHICKEN'
      ? 0.48
      : species === 'COW'
        ? 0.82
        : 0.64;

  return {
    scaleX,
    scaleY,
    scaleZ,
    fallbackTint,
    speedMult,
    hopHeight,
    strideFreqMult,
    separation,
  };
}

const CARDINAL_ARM_DIRS: readonly [number, number, number][] = [
  [0, 1, 0],
  [0, -1, Math.PI],
  [1, 0, -Math.PI * 0.5],
  [-1, 0, Math.PI * 0.5],
];

/**
 * Instantiates v0.4 standalone 5-tier building GLBs, native 0.5u/1.0x0.5u borders,
 * torches, street lamps, clearable obstacles, 7 canonical 1:1 hauler carry loads,
 * and grazing pasture sheep from `AssetRegistry` (with minimal headless fallback rigs).
 */
export class V2InterimVisualKit {
  private readonly sharedUniforms: QuackSharedUniforms;
  private readonly matCache = new Map<string, THREE.ShaderMaterial>();
  private readonly geoCache = new Map<string, THREE.BufferGeometry>();

  constructor(sharedUniforms: QuackSharedUniforms) {
    this.sharedUniforms = sharedUniforms;
  }

  private mat(kind: QuackMaterialKind, hex: number): THREE.ShaderMaterial {
    const key = `${kind}_${hex.toString(16)}`;
    let m = this.matCache.get(key);
    if (!m) {
      m = createQuackMaterial({
        kind,
        sharedUniforms: this.sharedUniforms,
        baseColor: hex,
      });
      this.matCache.set(key, m);
    }
    return m;
  }

  private geo<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
    let g = this.geoCache.get(key);
    if (!g) {
      g = factory();
      this.geoCache.set(key, g);
    }
    return g as T;
  }

  public getBaseModelIdForBuilding(type: BuildingType, level: number): string {
    return buildingModelIdFor(type, level);
  }

  public buildBuildingVisual(
    type: BuildingType,
    level: number,
    assets: AssetRegistry,
  ): BuiltV2BuildingVisual {
    const group = new THREE.Group();
    const baseModelId = this.getBaseModelIdForBuilding(type, level);
    const model = assets.instantiate(baseModelId);
    group.add(model);

    // Procedural-fallback night window light sockets when native GLB `light_window_*` empties
    // are not yet loaded (native GLB sockets take precedence in `worldScene.ts` without duplication).
    const tier = buildingTierForLevel(level);
    const extraSockets: LocalLightSocket[] = [];
    if (type === 'WINDMILL' && tier >= 2) {
      if (tier === 2) {
        extraSockets.push({
          localPosition: new THREE.Vector3(-1.08, 1.38, -0.26),
          radius: 4.3,
          kind: 'window',
        });
      } else {
        extraSockets.push(
          {
            localPosition: new THREE.Vector3(-1.14, 1.54, -0.26),
            radius: 4.3,
            kind: 'window',
          },
          {
            localPosition: new THREE.Vector3(0.92, 1.18, 0.36),
            radius: 4.3,
            kind: 'window',
          },
        );
      }
    } else if (type === 'DAIRY' && tier >= 3) {
      extraSockets.push({
        localPosition: new THREE.Vector3(-0.62, 1.14, 0.24),
        radius: 4.3,
        kind: 'window',
      });
    } else if (type === 'LOOM' && tier >= 3) {
      extraSockets.push({
        localPosition: new THREE.Vector3(-0.88, 1.16, 0.48),
        radius: 4.3,
        kind: 'window',
      });
    }

    return {
      group,
      baseModelId,
      extraSockets,
      extraRotors: [],
    };
  }

  public buildClearableObstacle(
    kind: GroundObstacleKind,
    assets: AssetRegistry,
  ): THREE.Group {
    const g = new THREE.Group();
    g.add(assets.instantiate(OBSTACLE_MODEL_BY_KIND[kind]));
    return g;
  }

  public buildPathOrDecor(
    pathType: PathType,
    state: TownState,
    mr: number,
    mc: number,
    assets: AssetRegistry,
    rotated?: boolean,
  ): BuiltV2DecorVisual {
    const group = new THREE.Group();
    const sockets: LocalLightSocket[] = [];

    if (pathType === 'WOOD_GATE' || pathType === 'STONE_GATE' || pathType === 'STONE_ARCH_GATE') {
      const connN = doesWallConnectTo(state, mr - 1, mc);
      const connS = doesWallConnectTo(state, mr + 1, mc);
      const connE = doesWallConnectTo(state, mr, mc + 1);
      const connW = doesWallConnectTo(state, mr, mc - 1);
      const effectiveRotated =
        rotated ??
        getResolvedPathAt(state, mr, mc)?.rotated ??
        ((connN || connS) && !(connE || connW));
      const modelId =
        pathType === 'STONE_ARCH_GATE'
          ? 'stone_arch_gate'
          : pathType === 'STONE_GATE'
            ? 'stone_gate'
            : 'wood_gate';
      const gate = assets.instantiate(modelId);
      if (effectiveRotated) {
        gate.rotation.y = Math.PI * 0.5;
      }
      group.add(gate);
      return { group, sockets };
    }

    if (pathType === 'TRIMMED_HEDGE') {
      const core = assets.instantiate('trimmed_hedge');
      group.add(core);
      const armHeightStagger = ((mr + mc) & 1) * 0.002;
      for (const [dr, dc, rotY] of CARDINAL_ARM_DIRS) {
        if (getResolvedPathAt(state, mr + dr, mc + dc)?.type !== 'TRIMMED_HEDGE') continue;
        const arm = assets.instantiate('trimmed_hedge_arm');
        arm.rotation.y = rotY;
        arm.position.y = armHeightStagger;
        group.add(arm);
      }
      return { group, sockets };
    }

    if (pathType === 'WOOD_BENCH') {
      const effectiveRotated = rotated ?? getResolvedPathAt(state, mr, mc)?.rotated ?? false;
      const bench = assets.instantiate('wood_bench');
      if (effectiveRotated) {
        bench.rotation.y = Math.PI * 0.5;
      }
      group.add(bench);
      return { group, sockets };
    }

    if (pathType === 'WOOD_TORCH') {
      const torch = assets.instantiate('wood_torch');
      group.add(torch);
      const flameNode = torch.getObjectByName('Flame') ?? undefined;
      for (const s of assets.getTemplate('wood_torch').sockets) {
        sockets.push(s);
      }
      if (sockets.length === 0) {
        sockets.push({
          localPosition: new THREE.Vector3(0, 1.14, 0),
          radius: 5.8,
          kind: 'hearth',
        });
      }
      return { group, sockets, flameNode };
    }

    if (pathType === 'STREET_LAMP') {
      const lamp = assets.instantiate('street_lamp');
      group.add(lamp);
      for (const s of assets.getTemplate('street_lamp').sockets) {
        sockets.push(s);
      }
      if (sockets.length === 0) {
        sockets.push({
          localPosition: new THREE.Vector3(0, 1.885, 0),
          radius: 7.8,
          kind: 'lantern',
        });
      }
      return { group, sockets };
    }

    group.add(assets.instantiate('stepping_stones'));
    return { group, sockets };
  }

  public buildCarryLoad(item: StorableItemId, assets: AssetRegistry): THREE.Group {
    return assets.instantiate(ITEM_DEFINITIONS[item].carryModelId);
  }

  /**
   * Clones `ShaderMaterial`s on a fallback livestock rig and applies a subtle warm storybook
   * `uOverlayTint` while keeping `sharedUniforms` live-linked. Caller owns & disposes returned clones.
   */
  public applyLivestockFallbackTint(
    root: THREE.Group,
    tint: LivestockFallbackTint,
  ): THREE.ShaderMaterial[] {
    const owned: THREE.ShaderMaterial[] = [];
    const seen = new Map<THREE.Material, THREE.ShaderMaterial>();

    const cloneOne = (mat: THREE.Material): THREE.Material => {
      const prev = seen.get(mat);
      if (prev) return prev;
      if (mat instanceof THREE.ShaderMaterial) {
        const copy = mat.clone();
        for (const [k, u] of Object.entries(this.sharedUniforms)) {
          if (k in copy.uniforms) {
            copy.uniforms[k] = u;
          }
        }
        copy.uniforms.uOverlayTint = {
          value: new THREE.Vector4(tint.r, tint.g, tint.b, tint.a),
        };
        seen.set(mat, copy);
        owned.push(copy);
        return copy;
      }
      return mat;
    };

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(cloneOne);
      } else if (mesh.material) {
        mesh.material = cloneOne(mesh.material);
      }
    });

    return owned;
  }

  public createLivestockRig(
    modelId: string,
    assets?: AssetRegistry,
  ): SheepRig {
    if (assets) {
      const root = assets.instantiate(modelId);
      root.rotation.order = 'YXZ';
      let head = root.getObjectByName('Head') as THREE.Group | undefined;
      if (!head) {
        head = new THREE.Group();
        root.add(head);
      }
      head.rotation.order = 'YXZ';
      const legFL = root.getObjectByName('Leg_FL') ?? root.getObjectByName('Leg_L') ?? new THREE.Group();
      const legFR = root.getObjectByName('Leg_FR') ?? root.getObjectByName('Leg_R') ?? new THREE.Group();
      const legBL = root.getObjectByName('Leg_BL') ?? new THREE.Group();
      const legBR = root.getObjectByName('Leg_BR') ?? new THREE.Group();
      const earL = root.getObjectByName('Ear_L') ?? root.getObjectByName('Wing_L') ?? undefined;
      const earR = root.getObjectByName('Ear_R') ?? root.getObjectByName('Wing_R') ?? undefined;
      const tail = root.getObjectByName('Tail') ?? undefined;
      if (tail) {
        tail.rotation.order = 'YXZ';
      }
      return {
        root,
        head,
        legs: [legFL, legFR, legBL, legBR],
        earL,
        earR,
        tail,
        earBaseRotZ: 0,
      };
    }
    return this.createSheepRig(undefined);
  }

  public createSheepRig(assets?: AssetRegistry): SheepRig {
    if (assets) {
      return this.createLivestockRig('wildlife_sheep', assets);
    }

    // Minimal headless fallback for unit tests constructed without AssetRegistry
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const woolMat = this.mat('prop', 0xf6f3e8);
    const faceMat = this.mat('prop', 0x3b3532);
    const torso = new THREE.Mesh(this.geo('s_body', () => new THREE.SphereGeometry(0.22, 8, 6)), woolMat);
    torso.position.y = 0.35;
    torso.layers.enable(SHADOW_CASTER_LAYER);
    root.add(torso);
    const head = new THREE.Group();
    head.rotation.order = 'YXZ';
    head.position.set(0, 0.42, 0.25);
    root.add(head);
    const snout = new THREE.Mesh(this.geo('s_head', () => new THREE.SphereGeometry(0.11, 7, 5)), faceMat);
    head.add(snout);
    const earGeo = this.geo('s_ear', () => new THREE.BoxGeometry(0.08, 0.04, 0.05));
    const earL = new THREE.Mesh(earGeo, faceMat);
    earL.position.set(0.1, 0.02, 0.04);
    earL.rotation.z = -0.35;
    head.add(earL);
    const earR = new THREE.Mesh(earGeo, faceMat);
    earR.position.set(-0.1, 0.02, 0.04);
    earR.rotation.z = 0.35;
    head.add(earR);
    const tail = new THREE.Group();
    tail.name = 'Tail';
    tail.rotation.order = 'YXZ';
    tail.position.set(0, 0.36, -0.22);
    const tailMesh = new THREE.Mesh(this.geo('s_tail', () => new THREE.SphereGeometry(0.05, 5, 4)), woolMat);
    tail.add(tailMesh);
    root.add(tail);
    const legGeo = this.geo('s_leg', () => new THREE.CylinderGeometry(0.032, 0.028, 0.22, 5));
    const legs: THREE.Object3D[] = [];
    for (const [lx, lz] of [[0.1, 0.16], [-0.1, 0.16], [0.1, -0.16], [-0.1, -0.16]] as const) {
      const p = new THREE.Group();
      p.position.set(lx, 0.22, lz);
      const lm = new THREE.Mesh(legGeo, faceMat);
      lm.position.y = -0.11;
      p.add(lm);
      root.add(p);
      legs.push(p);
    }
    return { root, head, legs, earL, earR, tail, earBaseRotZ: 0.35 };
  }

  public dispose(): void {
    for (const m of this.matCache.values()) m.dispose();
    for (const g of this.geoCache.values()) g.dispose();
    this.matCache.clear();
    this.geoCache.clear();
  }
}

const SHEEP_MIN_SEPARATION = 0.64;

function sheepExpAlpha(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function sheepWrapAngle(a: number): number {
  let x = (a + Math.PI) % (Math.PI * 2);
  if (x < 0) x += Math.PI * 2;
  return x - Math.PI;
}

function pastureHalfSpanForTierValue(tier: number): number {
  if (tier >= 4) return 2.22; // 6.0u x 6.0u pen (t4-t5, fence ±2.75u)
  if (tier === 3) return 1.78; // 5.0u x 5.0u pen (t3, fence ±2.25u)
  return 1.32; // 4.0u x 4.0u pen (t1-t2, fence ±1.75u)
}

function fenceHalfForTierValue(tier: number): number {
  if (tier >= 4) return 2.75;
  if (tier === 3) return 2.25;
  return 1.75;
}

/**
 * Exact per-species 3D shelter, trough, waterer, rubbing-post & SE stock-pallet collider
 * cutouts matching `tools/blender/v1_livestock.py` (`lx = +bx`, `lz = -by`).
 */
export function getSpeciesPenLayout(
  species: LivestockSpecies,
  rawTier: number,
): SpeciesPenLayout {
  const t = Math.max(1, Math.min(5, Math.floor(rawTier)));
  const halfSpan = pastureHalfSpanForTierValue(t);
  const fHalf = fenceHalfForTierValue(t);
  const outMin = -halfSpan - 0.12;
  const outMax = halfSpan + 0.12;

  // Shared South-East sheltered rain-hood & wooden stock pallet (`Stock_Primary_1..4`)
  const sePallet: PenObstacleRect = {
    minX: fHalf - 1.24,
    maxX: outMax,
    minZ: fHalf - 1.22,
    maxZ: outMax,
  };

  switch (species) {
    case 'CHICKEN': {
      // North-back (`-Z`) raised timber Hen-House (`0.38×0.54u` pop-holes + ramps + side hatch) + NW roosting ladder + West feeder
      const northHouseMaxZ =
        t === 1 ? -0.74 : t === 2 ? -0.68 : t === 3 ? -1.02 : t === 4 ? -1.44 : -1.38;
      const rampRect: PenObstacleRect =
        t <= 2
          ? { minX: -0.24, maxX: 0.40, minZ: outMin, maxZ: northHouseMaxZ + 0.58 }
          : t === 3
            ? { minX: -0.76, maxX: 1.12, minZ: outMin, maxZ: northHouseMaxZ + 0.58 }
            : { minX: -1.18, maxX: 1.52, minZ: outMin, maxZ: northHouseMaxZ + 0.58 };
      const nwRoostRect: PenObstacleRect =
        t <= 2
          ? { minX: outMin, maxX: -0.78, minZ: outMin, maxZ: -0.68 }
          : t === 3
            ? { minX: outMin, maxX: -1.22, minZ: outMin, maxZ: -1.18 }
            : { minX: outMin, maxX: -1.72, minZ: outMin, maxZ: -1.68 };
      const westFeederRect: PenObstacleRect = {
        minX: outMin,
        maxX: -fHalf + 0.82,
        minZ: t <= 2 ? -0.36 : -0.46,
        maxZ: Math.min(outMax, t <= 2 ? 1.14 : 1.26),
      };
      return {
        halfSpan,
        obstacles: [
          { minX: outMin, maxX: outMax, minZ: outMin, maxZ: northHouseMaxZ },
          rampRect,
          nwRoostRect,
          westFeederRect,
          sePallet,
        ],
        troughApron: { x: -fHalf + 1.04, z: 0.22 },
        troughLookAt: { x: -fHalf + 0.46, z: 0.22 },
      };
    }

    case 'COW': {
      // Deepened West-flank (`-X`) Open-Front Dairy Milking Byre (`1.36..1.56u` deep) + North Fodder Bunk + NE Round Stock-Tank
      const westByreRect: PenObstacleRect =
        t === 1
          ? { minX: outMin, maxX: -0.10, minZ: -0.66, maxZ: 0.98 }
          : t === 2
            ? { minX: outMin, maxX: -0.04, minZ: -0.74, maxZ: 1.06 }
            : t === 3
              ? { minX: outMin, maxX: -0.48, minZ: -1.06, maxZ: 1.26 }
              : t === 4
                ? { minX: outMin, maxX: -0.94, minZ: -1.34, maxZ: 1.50 }
                : { minX: outMin, maxX: -0.90, minZ: -1.44, maxZ: 1.60 };
      const fx = t <= 2 ? 0.14 : t === 3 ? 0.22 : 0.28;
      const northFodderBunk: PenObstacleRect =
        t <= 2
          ? { minX: -0.46, maxX: 0.74, minZ: outMin, maxZ: -0.96 }
          : t === 3
            ? { minX: -0.52, maxX: 0.96, minZ: outMin, maxZ: -1.46 }
            : { minX: -0.60, maxX: 1.16, minZ: outMin, maxZ: -1.96 };
      const neStockTank: PenObstacleRect =
        t <= 2
          ? { minX: 0.64, maxX: outMax, minZ: outMin, maxZ: -0.62 }
          : t === 3
            ? { minX: 1.08, maxX: outMax, minZ: outMin, maxZ: -1.06 }
            : { minX: 1.52, maxX: outMax, minZ: outMin, maxZ: -1.50 };
      return {
        halfSpan,
        obstacles: [westByreRect, northFodderBunk, neStockTank, sePallet],
        troughApron: { x: fx, z: -(fHalf - 1.10) },
        troughLookAt: { x: fx, z: -(fHalf - 0.44) },
      };
    }

    case 'PIG': {
      // North/NW Recessed Timber Hog-Arks (`T5` Stone-Plinth Farrowing Shelter + Companion Ark) + central rubbing post + West slop trough + East water tub
      const arkRect: PenObstacleRect =
        t === 1
          ? { minX: outMin, maxX: -0.18, minZ: outMin, maxZ: -0.24 }
          : t === 2
            ? { minX: outMin, maxX: -0.12, minZ: outMin, maxZ: -0.20 }
            : t === 3
              ? { minX: outMin, maxX: 1.16, minZ: outMin, maxZ: -0.68 }
              : t === 4
                ? { minX: outMin, maxX: 1.06, minZ: outMin, maxZ: -1.08 }
                : { minX: outMin, maxX: 1.34, minZ: outMin, maxZ: -0.86 };
      const rubbingPost: PenObstacleRect = {
        minX: 0.28 * fHalf - 0.26,
        maxX: 0.28 * fHalf + 0.28,
        minZ: -0.31,
        maxZ: 0.21,
      };
      const tl = t <= 2 ? 0.82 : t === 3 ? 1.02 : 1.20;
      const westSlopTrough: PenObstacleRect = {
        minX: outMin,
        maxX: -fHalf + 0.88,
        minZ: 0.32 * fHalf - tl * 0.5 - 0.20,
        maxZ: Math.min(outMax, 0.32 * fHalf + tl * 0.5 + 0.20),
      };
      const eastWaterTub: PenObstacleRect = {
        minX: fHalf - 0.96,
        maxX: outMax,
        minZ: -0.24 * fHalf - 0.44,
        maxZ: -0.24 * fHalf + 0.44,
      };
      const obstacles: PenObstacleRect[] = [
        arkRect,
        rubbingPost,
        westSlopTrough,
        eastWaterTub,
        sePallet,
      ];
      if (t >= 2) {
        obstacles.push({
          minX: outMin,
          maxX: -fHalf + 0.86,
          minZ: -0.32 * fHalf - 0.36,
          maxZ: -0.32 * fHalf + 0.36,
        });
      }
      return {
        halfSpan,
        obstacles,
        troughApron: { x: -fHalf + 1.09, z: 0.32 * fHalf },
        troughLookAt: { x: -fHalf + 0.48, z: 0.32 * fHalf },
      };
    }

    case 'SHEEP':
    default: {
      // NW Wattle Hurdle (`T1`) / Deepened NW Sheep-Fold Lean-To (`T2..T5`) + `T3..T5` Shearing Stand + East Water Trough & Salt-Lick
      const foldRect: PenObstacleRect =
        t === 1
          ? { minX: outMin, maxX: -0.20, minZ: outMin, maxZ: -0.14 }
          : t === 2
            ? { minX: outMin, maxX: -0.10, minZ: outMin, maxZ: -0.26 }
            : t === 3
              ? { minX: outMin, maxX: 0.48, minZ: outMin, maxZ: -0.68 }
              : t === 4
                ? { minX: outMin, maxX: 0.30, minZ: outMin, maxZ: -1.10 }
                : { minX: outMin, maxX: 0.60, minZ: outMin, maxZ: -1.04 };
      const eastWaterTrough: PenObstacleRect =
        t <= 2
          ? { minX: 1.00, maxX: outMax, minZ: -1.40, maxZ: -0.10 }
          : t === 3
            ? { minX: 1.50, maxX: outMax, minZ: -1.66, maxZ: -0.18 }
            : { minX: 2.00, maxX: outMax, minZ: -1.82, maxZ: -0.34 };
      const troughApron =
        t === 1
          ? { x: -0.46, z: 0.08 }
          : t === 2
            ? { x: -0.56, z: -0.04 }
            : t === 3
              ? { x: -0.90, z: -0.44 }
              : t === 4
                ? { x: -1.18, z: -0.86 }
                : { x: -0.98, z: -0.80 };
      const troughLookAt =
        t === 1
          ? { x: -0.83, z: -0.59 }
          : t === 2
            ? { x: -0.64, z: -0.71 }
            : t === 3
              ? { x: -0.93, z: -1.13 }
              : t === 4
                ? { x: -1.21, z: -1.57 }
                : { x: -1.01, z: -1.52 };
      return {
        halfSpan,
        obstacles: [foldRect, eastWaterTrough, sePallet],
        troughApron,
        troughLookAt,
      };
    }
  }
}

export function isInsideSpeciesOpenPen(
  x: number,
  z: number,
  tier: number,
  species: LivestockSpecies = 'SHEEP',
): boolean {
  const layout = getSpeciesPenLayout(species, tier);
  if (
    x < -layout.halfSpan ||
    x > layout.halfSpan ||
    z < -layout.halfSpan ||
    z > layout.halfSpan
  ) {
    return false;
  }
  for (let i = 0; i < layout.obstacles.length; i += 1) {
    const r = layout.obstacles[i]!;
    if (x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ) {
      return false;
    }
  }
  return true;
}

export function clampToSpeciesOpenPen(
  lx: number,
  lz: number,
  tier: number,
  species: LivestockSpecies = 'SHEEP',
): { readonly x: number; readonly z: number } {
  const layout = getSpeciesPenLayout(species, tier);
  const span = layout.halfSpan;
  let x = Math.max(-span, Math.min(span, lx));
  let z = Math.max(-span, Math.min(span, lz));

  for (let pass = 0; pass < 3; pass += 1) {
    let moved = false;
    for (let i = 0; i < layout.obstacles.length; i += 1) {
      const r = layout.obstacles[i]!;
      if (!(x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ)) continue;

      const candidates: { readonly nx: number; readonly nz: number; readonly dist: number }[] = [];
      if (r.minX >= -span) candidates.push({ nx: r.minX, nz: z, dist: x - r.minX });
      if (r.maxX <= span) candidates.push({ nx: r.maxX, nz: z, dist: r.maxX - x });
      if (r.minZ >= -span) candidates.push({ nx: x, nz: r.minZ, dist: z - r.minZ });
      if (r.maxZ <= span) candidates.push({ nx: x, nz: r.maxZ, dist: r.maxZ - z });

      let bestClean: { readonly nx: number; readonly nz: number; readonly dist: number } | null = null;
      let bestAny: { readonly nx: number; readonly nz: number; readonly dist: number } | null = null;
      for (let ci = 0; ci < candidates.length; ci += 1) {
        const c = candidates[ci]!;
        if (!bestAny || c.dist < bestAny.dist) bestAny = c;
        if (isInsideSpeciesOpenPen(c.nx, c.nz, tier, species)) {
          if (!bestClean || c.dist < bestClean.dist) bestClean = c;
        }
      }
      const chosen = bestClean ?? bestAny;
      if (chosen) {
        x = chosen.nx;
        z = chosen.nz;
        moved = true;
      }
    }
    if (!moved) break;
  }

  if (!isInsideSpeciesOpenPen(x, z, tier, species)) {
    return layout.troughApron;
  }
  return { x, z };
}

/**
 * Controls softly-animated woolly sheep grazing inside every `SHEEP_PASTURE` plot.
 * Uses `wildlife_sheep.glb` when `assets` is provided.
 */
export class SheepFlockController {
  public readonly group = new THREE.Group();
  private readonly kit: V2InterimVisualKit;
  private readonly assets?: AssetRegistry;
  private sheep: SheepAgent[] = [];
  private hiddenPastureIdA: string | null = null;
  private hiddenPastureIdB: string | null = null;

  constructor(kit: V2InterimVisualKit, assets?: AssetRegistry) {
    this.kit = kit;
    this.assets = assets;
    this.group.name = 'PastureSheepFlocks';
  }

  public setHiddenPastureIds(idA: string | null, idB: string | null = null): void {
    this.hiddenPastureIdA = idA;
    this.hiddenPastureIdB = idB;
    for (let i = 0; i < this.sheep.length; i += 1) {
      const s = this.sheep[i]!;
      s.rig.root.visible =
        s.pastureBuildingId !== idA && s.pastureBuildingId !== idB;
    }
  }

  public rebuildForTown(state: TownState, bounds: MicroBounds): void {
    this.syncTownState(state, bounds, true);
  }

  public hasPendingFallbackModels(): boolean {
    if (!this.assets) return false;
    for (let i = 0; i < this.sheep.length; i += 1) {
      const s = this.sheep[i]!;
      if (!s.hasDedicatedModel && hasDedicatedLivestockModel(this.assets, s.modelKey)) {
        return true;
      }
    }
    return false;
  }

  public syncTownState(state: TownState, bounds: MicroBounds, forceRebuild = false): void {
    if (forceRebuild) {
      this.clear();
    }

    const activePens = new Map<string, PlacedBuilding>();
    for (const tile of state.tiles) {
      const b = tile.building;
      if (!b || !isLivestockBuildingType(b.type)) continue;
      if (b.isUnderConstruction) continue;
      activePens.set(b.id, b);
    }

    const desiredKeys = new Set<string>();
    for (const b of activePens.values()) {
      const animals = b.livestock?.animals ?? [];
      for (const a of animals) {
        const modelKey = livestockModelIdFor(a.species, a.stage === 'BABY');
        const hasDedicated = hasDedicatedLivestockModel(this.assets, modelKey);
        desiredKeys.add(`${b.id}:${a.id}:${modelKey}:${hasDedicated ? 1 : 0}`);
      }
    }

    const keptByKey = new Map<string, SheepAgent>();
    // Preserve previous in-pen pose if an animal matures (BABY -> ADULT) or promotes to a newly streamed GLB
    const prevPoseByAnimal = new Map<
      string,
      { readonly localX: number; readonly localZ: number; readonly facingY: number }
    >();
    for (const s of this.sheep) {
      const fullKey = `${s.pastureBuildingId}:${s.animalId}:${s.modelKey}:${s.hasDedicatedModel ? 1 : 0}`;
      if (!desiredKeys.has(fullKey)) {
        prevPoseByAnimal.set(`${s.pastureBuildingId}:${s.animalId}`, {
          localX: s.localX,
          localZ: s.localZ,
          facingY: s.facingY,
        });
        this.group.remove(s.rig.root);
        this.disposeAgentMaterials(s);
        continue;
      }
      keptByKey.set(fullKey, s);
    }

    const nextSheep: SheepAgent[] = [];
    for (const b of activePens.values()) {
      const fw = buildingFootprintWidth(b);
      const fh = buildingFootprintHeight(b);
      const cx = (b.microCol + fw * 0.5) * CELL_WORLD_SIZE;
      const cz = (b.microRow + fh * 0.5) * CELL_WORLD_SIZE;
      const animals = b.livestock?.animals ?? [];
      const placedLocal: { x: number; z: number }[] = [];

      for (const a of animals) {
        const modelKey = livestockModelIdFor(a.species, a.stage === 'BABY');
        const hasDedicated = hasDedicatedLivestockModel(this.assets, modelKey);
        const existing = keptByKey.get(`${b.id}:${a.id}:${modelKey}:${hasDedicated ? 1 : 0}`);
        if (existing) {
          placedLocal.push({ x: existing.localX, z: existing.localZ });
        }
      }

      for (let i = 0; i < animals.length; i += 1) {
        const a = animals[i]!;
        const modelKey = livestockModelIdFor(a.species, a.stage === 'BABY');
        const hasDedicated = hasDedicatedLivestockModel(this.assets, modelKey);
        const existing = keptByKey.get(`${b.id}:${a.id}:${modelKey}:${hasDedicated ? 1 : 0}`);
        const tier = buildingTierForLevel(b.level);
        const troughFeed = b.livestock?.troughFeed ?? 0;
        if (existing) {
          existing.stage = a.stage;
          existing.troughFeed = troughFeed;
          if (troughFeed <= 0) {
            existing.atTrough = false;
          }
          const profile = computeLivestockVisualProfile(
            existing.species,
            a.stage,
            existing.hasDedicatedModel,
          );
          existing.targetScaleX = profile.scaleX * existing.scaleJitter;
          existing.targetScaleY = profile.scaleY * existing.scaleJitter;
          existing.targetScaleZ = profile.scaleZ * existing.scaleJitter;
          existing.pastureTier = tier;
          existing.pastureCenterX = cx;
          existing.pastureCenterZ = cz;
          existing.rotated = b.rotated;
          const clamped = this.clampToPasturePen(
            existing.localX,
            existing.localZ,
            tier,
            existing.species,
          );
          existing.localX = clamped.x;
          existing.localZ = clamped.z;
          const world = this.localToWorld(cx, cz, b.rotated, existing.localX, existing.localZ);
          existing.baseElev = evaluateTerrainElevation(state.ponds, world.x, world.z, bounds);
          existing.worldX = world.x;
          existing.worldZ = world.z;
          existing.rig.root.position.set(world.x, existing.baseElev + existing.bodyBob, world.z);
          nextSheep.push(existing);
        } else {
          const prevPose = prevPoseByAnimal.get(`${b.id}:${a.id}`);
          const spawned = this.spawnSingleAnimal(
            state,
            b,
            a,
            bounds,
            i,
            cx,
            cz,
            placedLocal,
            prevPose,
          );
          placedLocal.push({ x: spawned.localX, z: spawned.localZ });
          nextSheep.push(spawned);
        }
      }
    }

    this.sheep = nextSheep;
    if (this.hiddenPastureIdA !== null || this.hiddenPastureIdB !== null) {
      for (let i = 0; i < this.sheep.length; i += 1) {
        const s = this.sheep[i]!;
        s.rig.root.visible =
          s.pastureBuildingId !== this.hiddenPastureIdA &&
          s.pastureBuildingId !== this.hiddenPastureIdB;
      }
    }
  }

  private disposeAgentMaterials(agent: SheepAgent): void {
    for (let i = 0; i < agent.ownedMaterials.length; i += 1) {
      agent.ownedMaterials[i]!.dispose();
    }
    agent.ownedMaterials.length = 0;
  }

  public getSheepPositionsForPasture(
    buildingId: string,
  ): readonly { readonly x: number; readonly z: number }[] {
    const out: { readonly x: number; readonly z: number }[] = [];
    for (const s of this.sheep) {
      if (s.pastureBuildingId === buildingId) {
        out.push({ x: s.worldX, z: s.worldZ });
      }
    }
    return out;
  }

  public notifyShepherdTending(
    buildingId: string,
    shepherdX: number,
    shepherdZ: number,
  ): void {
    let best: SheepAgent | null = null;
    let bestDist = 1.4;
    for (const s of this.sheep) {
      if (s.pastureBuildingId !== buildingId) continue;
      const dist = Math.hypot(s.worldX - shepherdX, s.worldZ - shepherdZ);
      if (dist <= bestDist) {
        bestDist = dist;
        best = s;
      }
    }
    if (!best) return;
    best.tendedTimer = 1.2;
    best.tendedShepherdX = shepherdX;
    best.tendedShepherdZ = shepherdZ;
  }

  /**
   * Alerts the closest animal inside `buildingId`'s pen within `3.2u` of a fence-side villager
   * spectator so it turns curiously toward them with a gentle happy hop & ear wiggle without
   * disrupting its underlying grazing/walking mode.
   */
  public notifyFenceSpectator(
    buildingId: string,
    spectatorX: number,
    spectatorZ: number,
  ): void {
    if (!Number.isFinite(spectatorX) || !Number.isFinite(spectatorZ)) return;
    let best: SheepAgent | null = null;
    let bestDist = 3.2;
    for (const s of this.sheep) {
      if (s.pastureBuildingId !== buildingId) continue;
      const dist = Math.hypot(s.worldX - spectatorX, s.worldZ - spectatorZ);
      if (dist <= bestDist) {
        bestDist = dist;
        best = s;
      }
    }
    if (!best) return;
    best.tendedTimer = Math.max(best.tendedTimer, 1.8);
    best.tendedShepherdX = spectatorX;
    best.tendedShepherdZ = spectatorZ;
  }

  private spawnSingleAnimal(
    state: TownState,
    b: PlacedBuilding,
    animal: LivestockAnimal,
    bounds: MicroBounds,
    slotIndex: number,
    cx: number,
    cz: number,
    occupied: readonly { readonly x: number; readonly z: number }[],
    prevPose?: { readonly localX: number; readonly localZ: number; readonly facingY: number },
  ): SheepAgent {
    const i = slotIndex;
    const isBaby = animal.stage === 'BABY';
    const modelId = livestockModelIdFor(animal.species, isBaby);
    const hasDedicated = hasDedicatedLivestockModel(this.assets, modelId);
    const seed = b.microRow * 97 + b.microCol * 53 + i * 19;
    const rig = this.kit.createLivestockRig(modelId, this.assets);
    const profile = computeLivestockVisualProfile(animal.species, animal.stage, hasDedicated);
    const scaleJitter = hasDedicated
      ? 0.96 + deterministicUnit(seed, i, 17) * 0.08
      : 0.95 + deterministicUnit(seed, i, 17) * 0.10;
    const sx = profile.scaleX * scaleJitter;
    const sy = profile.scaleY * scaleJitter;
    const sz = profile.scaleZ * scaleJitter;
    rig.root.scale.set(sx, sy, sz);

    const ownedMaterials = profile.fallbackTint
      ? this.kit.applyLivestockFallbackTint(rig.root, profile.fallbackTint)
      : [];

    const tier = buildingTierForLevel(b.level);
    const troughFeed = b.livestock?.troughFeed ?? 0;
    const spot = prevPose
      ? this.clampToPasturePen(prevPose.localX, prevPose.localZ, tier, animal.species)
      : this.pickSeparatedPastureSpot(seed, occupied, tier, animal.species, profile.separation);
    const world = this.localToWorld(cx, cz, b.rotated, spot.x, spot.z);
    const groundY = evaluateTerrainElevation(state.ponds, world.x, world.z, bounds);
    rig.root.position.set(world.x, groundY, world.z);
    const yaw = prevPose ? prevPose.facingY : deterministicUnit(i, seed, 29) * Math.PI * 2;
    rig.root.rotation.y = yaw;
    rig.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.layers.isEnabled(SHADOW_CASTER_LAYER)) {
        mesh.layers.disable(SHADOW_CASTER_LAYER);
        mesh.layers.enable(DYNAMIC_SHADOW_LAYER);
      }
    });
    this.group.add(rig.root);

    const initMode: SheepMode =
      i % 4 === 0 ? 'WALK' : i % 4 === 3 ? 'BLEAT_LOOK' : 'GRAZE';
    const initTarget =
      initMode === 'WALK'
        ? this.pickSeparatedPastureSpot(
            seed + 31,
            [...occupied, spot],
            tier,
            animal.species,
            profile.separation,
          )
        : spot;

    return {
      rig,
      pastureBuildingId: b.id,
      animalId: animal.id,
      species: animal.species,
      stage: animal.stage,
      modelKey: modelId,
      hasDedicatedModel: hasDedicated,
      slotIndex,
      scaleJitter,
      ownedMaterials,
      curScaleX: sx,
      curScaleY: sy,
      curScaleZ: sz,
      targetScaleX: sx,
      targetScaleY: sy,
      targetScaleZ: sz,
      pastureTier: tier,
      troughFeed,
      atTrough: false,
      pastureCenterX: cx,
      pastureCenterZ: cz,
      rotated: b.rotated,
      baseElev: groundY,
      localX: spot.x,
      localZ: spot.z,
      worldX: world.x,
      worldZ: world.z,
      targetX: initTarget.x,
      targetZ: initTarget.z,
      facingY: yaw,
      speed: 0,
      mode: initMode,
      modeTimer:
        initMode === 'BLEAT_LOOK'
          ? 1.5 + deterministicUnit(seed, i, 37) * 0.6
          : 1.4 + deterministicUnit(seed, i, 41) * 3.8,
      modeElapsed: 0,
      stridePhase: i * 1.3,
      seed: seed + 7,
      bleatSide: i % 2 === 0 ? 1 : -1,
      tendedTimer: 0,
      tendedShepherdX: world.x,
      tendedShepherdZ: world.z,
      headPitch: initMode === 'GRAZE' ? 0.58 : 0.04,
      headYaw: 0,
      headRoll: 0,
      bodyBob: 0,
      earWiggle: 0,
      tailWag: 0,
      tailPitch: 0,
      legRot: [0, 0, 0, 0],
    };
  }

  private isInsidePastureOpenPen(
    x: number,
    z: number,
    tier: number,
    species: LivestockSpecies = 'SHEEP',
  ): boolean {
    return isInsideSpeciesOpenPen(x, z, tier, species);
  }

  private clampToPasturePen(
    lx: number,
    lz: number,
    tier: number,
    species: LivestockSpecies = 'SHEEP',
  ): { readonly x: number; readonly z: number } {
    return clampToSpeciesOpenPen(lx, lz, tier, species);
  }

  private pickSeparatedPastureSpot(
    seed: number,
    occupied: readonly { readonly x: number; readonly z: number }[],
    tier: number,
    species: LivestockSpecies = 'SHEEP',
    desiredSep = SHEEP_MIN_SEPARATION,
  ): { readonly x: number; readonly z: number } {
    const layout = getSpeciesPenLayout(species, tier);
    const span = layout.halfSpan;
    const width = span * 1.94;
    let bestX = layout.troughApron.x;
    let bestZ = layout.troughApron.z;
    let bestMinSep = -1;

    for (let attempt = 0; attempt < 40; attempt += 1) {
      const x = (deterministicUnit(seed + attempt * 13, attempt, 71) - 0.5) * width;
      const z = (deterministicUnit(attempt, seed + attempt * 19, 89) - 0.5) * width;
      if (!this.isInsidePastureOpenPen(x, z, tier, species)) continue;

      let minSep = Infinity;
      for (const p of occupied) {
        const d = Math.hypot(x - p.x, z - p.z);
        if (d < minSep) minSep = d;
      }
      if (minSep >= desiredSep + 0.06) {
        return { x, z };
      }
      if (minSep > bestMinSep) {
        bestMinSep = minSep;
        bestX = x;
        bestZ = z;
      }
    }
    if (bestMinSep < 0 && occupied.length > 0) {
      const angle = ((seed + occupied.length * 97) % 360) * (Math.PI / 180);
      const radius = 0.24 + (occupied.length % 3) * 0.16;
      return this.clampToPasturePen(
        layout.troughApron.x + Math.cos(angle) * radius,
        layout.troughApron.z + Math.sin(angle) * radius,
        tier,
        species,
      );
    }
    return { x: bestX, z: bestZ };
  }

  private pickPastureTargetForSheep(
    s: SheepAgent,
  ): { readonly x: number; readonly z: number; readonly atTrough: boolean } {
    const others: { x: number; z: number }[] = [];
    for (const o of this.sheep) {
      if (o === s || o.pastureBuildingId !== s.pastureBuildingId) continue;
      others.push({ x: o.localX, z: o.localZ });
    }
    const profile = computeLivestockVisualProfile(s.species, s.stage, s.hasDedicatedModel);

    // When feed is stocked in the trough, occasionally (~38%) guide animals to visit the feed trough apron
    if (s.troughFeed > 0) {
      const troughRoll = deterministicUnit(s.seed, s.slotIndex + 11, 193);
      if (troughRoll < 0.38) {
        const layout = getSpeciesPenLayout(s.species, s.pastureTier);
        for (let k = 0; k < 6; k += 1) {
          const jx = (deterministicUnit(s.seed + k * 7, k, 211) - 0.5) * 0.56;
          const jz = (deterministicUnit(k, s.seed + k * 11, 223) - 0.5) * 0.56;
          const tx = layout.troughApron.x + jx;
          const tz = layout.troughApron.z + jz;
          if (!this.isInsidePastureOpenPen(tx, tz, s.pastureTier, s.species)) continue;
          let minSep = Infinity;
          for (const p of others) {
            const d = Math.hypot(tx - p.x, tz - p.z);
            if (d < minSep) minSep = d;
          }
          if (minSep >= profile.separation * 0.9) {
            return { x: tx, z: tz, atTrough: true };
          }
        }
      }
    }

    const spot = this.pickSeparatedPastureSpot(
      s.seed,
      others,
      s.pastureTier,
      s.species,
      profile.separation,
    );
    return { x: spot.x, z: spot.z, atTrough: false };
  }

  private localToWorld(
    cx: number,
    cz: number,
    rotated: boolean,
    lx: number,
    lz: number,
  ): { readonly x: number; readonly z: number } {
    if (!rotated) return { x: cx + lx, z: cz + lz };
    return { x: cx + lz, z: cz - lx };
  }

  public update(dtSeconds: number, elapsedSec: number, state: TownState): void {
    const dt = Math.min(0.1, Math.max(0, dtSeconds));
    let troughFeedByPen: Map<string, number> | null = null;
    if (this.sheep.length > 0) {
      troughFeedByPen = new Map<string, number>();
      for (let i = 0; i < state.tiles.length; i += 1) {
        const b = state.tiles[i]!.building;
        if (b && b.livestock) {
          troughFeedByPen.set(b.id, b.livestock.troughFeed);
        }
      }
    }

    for (const s of this.sheep) {
      if (troughFeedByPen && troughFeedByPen.has(s.pastureBuildingId)) {
        s.troughFeed = troughFeedByPen.get(s.pastureBuildingId)!;
        if (s.troughFeed <= 0) s.atTrough = false;
      }
      const hasFeed = s.troughFeed > 0;
      const feedPaceMult = hasFeed ? 1.0 : 0.82;
      s.tendedTimer = Math.max(0, s.tendedTimer - dt);
      const isTended = s.tendedTimer > 0;
      const isBaby = s.stage === 'BABY';
      const profile = computeLivestockVisualProfile(s.species, s.stage, s.hasDedicatedModel);
      const minSep = profile.separation;

      let sepX = 0;
      let sepZ = 0;
      for (const other of this.sheep) {
        if (other === s || other.pastureBuildingId !== s.pastureBuildingId) continue;
        const dx = s.localX - other.localX;
        const dz = s.localZ - other.localZ;
        const dist = Math.hypot(dx, dz);
        if (dist < minSep) {
          const nx = dist > 1e-4 ? dx / dist : Math.cos(s.seed);
          const nz = dist > 1e-4 ? dz / dist : Math.sin(s.seed);
          const strength = (minSep - dist) / minSep;
          sepX += nx * strength;
          sepZ += nz * strength;
        }
      }

      let targetSpeed = 0;
      let targetHeadPitch = 0.04;
      let targetHeadYaw = 0;
      let targetHeadRoll = 0;
      let targetBodyBob = 0;
      let targetEarWiggle = 0;
      let targetTailWag = 0;
      let targetTailPitch = 0;
      let targetLeg0 = 0;
      let targetLeg1 = 0;
      let targetLeg2 = 0;
      let targetLeg3 = 0;

      if (isTended) {
        const toShX = s.tendedShepherdX - s.worldX;
        const toShZ = s.tendedShepherdZ - s.worldZ;
        if (toShX * toShX + toShZ * toShZ > 1e-4) {
          const desiredYaw = Math.atan2(toShX, toShZ);
          const relYaw = sheepWrapAngle(desiredYaw - s.facingY);
          s.facingY = sheepWrapAngle(s.facingY + relYaw * sheepExpAlpha(2.4, dt));
          const updatedRel = sheepWrapAngle(desiredYaw - s.facingY);
          targetHeadYaw = Math.max(-0.78, Math.min(0.78, updatedRel));
        }
        const happyBob = Math.sin(elapsedSec * (isBaby ? 7.6 : 5.8) + s.seed);
        targetHeadPitch = -0.17 + happyBob * 0.08;
        targetHeadRoll = Math.sin(elapsedSec * 2.9 + s.seed) * 0.09;
        targetBodyBob = Math.max(0, happyBob) * (isBaby ? 0.032 : 0.014);
        targetEarWiggle = (isBaby ? 0.24 : 0.16) * Math.sin(elapsedSec * 10.5 + s.seed);
        targetTailWag = (isBaby ? 0.34 : 0.24) * Math.sin(elapsedSec * 11.2 + s.seed);
        targetTailPitch = happyBob * 0.09;
      } else {
        s.modeTimer -= dt;
        s.modeElapsed += dt;

        if (s.mode === 'WALK') {
          const dx = s.targetX - s.localX;
          const dz = s.targetZ - s.localZ;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.1 || s.modeTimer <= 0) {
            const roll = deterministicUnit(s.seed, Math.floor(elapsedSec) + 5, 113);
            if (!s.atTrough && roll < (isBaby ? 0.30 : 0.22)) {
              s.mode = 'BLEAT_LOOK';
              s.modeTimer = 1.4 + deterministicUnit(s.seed, 9, 137) * 0.8;
              s.bleatSide = s.seed % 2 === 0 ? 1 : -1;
            } else {
              s.mode = 'GRAZE';
              s.modeTimer = (isBaby ? 1.9 : 2.6) + roll * (hasFeed ? 3.5 : 4.2);
            }
            s.modeElapsed = 0;
            s.seed += 11;
          } else {
            let dirX = dx / dist + sepX * 1.35;
            let dirZ = dz / dist + sepZ * 1.35;
            const dLen = Math.hypot(dirX, dirZ);
            if (dLen > 1e-4) {
              dirX /= dLen;
              dirZ /= dLen;
            }
            const maxSpeed = 0.54 * profile.speedMult * feedPaceMult;
            targetSpeed = dist < 0.45 ? maxSpeed * Math.max(0.35, dist / 0.45) : maxSpeed;

            const worldDx = s.rotated ? dirZ : dirX;
            const worldDz = s.rotated ? -dirX : dirZ;
            const desiredYaw = Math.atan2(worldDx, worldDz);
            const diff = sheepWrapAngle(desiredYaw - s.facingY);
            s.facingY = sheepWrapAngle(s.facingY + diff * sheepExpAlpha(isBaby ? 7.2 : 5.8, dt));

            const clamped = this.clampToPasturePen(
              s.localX + dirX * s.speed * dt,
              s.localZ + dirZ * s.speed * dt,
              s.pastureTier,
              s.species,
            );
            s.localX = clamped.x;
            s.localZ = clamped.z;

            s.stridePhase += dt * s.speed * 14.2 * profile.strideFreqMult;
            const speedFrac = Math.min(1, s.speed / Math.max(0.05, maxSpeed));
            targetBodyBob = Math.abs(Math.sin(s.stridePhase)) * profile.hopHeight * speedFrac;
            targetHeadPitch = 0.07 + Math.sin(s.stridePhase * 2) * (isBaby ? 0.055 : 0.035) * speedFrac;
            targetHeadYaw = Math.max(-0.32, Math.min(0.32, diff * 0.35));
            const swing = Math.sin(s.stridePhase) * (isBaby ? 0.50 : 0.42) * speedFrac;
            targetLeg0 = swing;
            targetLeg1 = -swing;
            targetLeg2 = -swing;
            targetLeg3 = swing;

            if (s.species === 'CHICKEN') {
              targetTailPitch = Math.sin(s.stridePhase * 2) * 0.14 * speedFrac;
              targetTailWag = Math.sin(s.stridePhase) * 0.12 * speedFrac;
            } else if (s.species === 'PIG') {
              targetTailWag = Math.sin(s.stridePhase * 1.8 + s.seed) * 0.30 * speedFrac;
              targetTailPitch = Math.abs(Math.cos(s.stridePhase)) * 0.10 * speedFrac;
            } else if (s.species === 'COW') {
              targetTailWag = Math.sin(s.stridePhase * 0.85 + s.seed) * 0.22 * speedFrac;
            } else {
              targetTailWag = Math.sin(s.stridePhase * 1.4 + s.seed) * 0.16 * speedFrac;
            }
          }
        } else {
          if (sepX * sepX + sepZ * sepZ > 0.002) {
            const clamped = this.clampToPasturePen(
              s.localX + sepX * 0.32 * dt,
              s.localZ + sepZ * 0.32 * dt,
              s.pastureTier,
              s.species,
            );
            s.localX = clamped.x;
            s.localZ = clamped.z;
          }

          if (s.modeTimer <= 0) {
            const roll = deterministicUnit(s.seed, Math.floor(elapsedSec) + 13, 131);
            if (s.mode === 'GRAZE' && roll < (isBaby ? 0.32 : 0.24)) {
              s.mode = 'BLEAT_LOOK';
              s.modeTimer = 1.35 + deterministicUnit(s.seed, 7, 149) * 0.85;
              s.bleatSide = s.seed % 2 === 0 ? 1 : -1;
            } else if (s.mode === 'GRAZE' && roll < (hasFeed ? 0.48 : 0.56)) {
              s.mode = 'IDLE';
              s.modeTimer = (isBaby ? 1.1 : 1.6) + deterministicUnit(s.seed, 3, 131) * (hasFeed ? 1.6 : 2.3);
            } else {
              const next = this.pickPastureTargetForSheep(s);
              s.targetX = next.x;
              s.targetZ = next.z;
              s.atTrough = next.atTrough;
              s.mode = 'WALK';
              s.modeTimer = 5.2;
            }
            s.modeElapsed = 0;
            s.seed += 17;
          }

          if (s.mode === 'GRAZE') {
            if (s.atTrough && hasFeed) {
              const layout = getSpeciesPenLayout(s.species, s.pastureTier);
              const tdx = layout.troughLookAt.x - s.localX;
              const tdz = layout.troughLookAt.z - s.localZ;
              if (tdx * tdx + tdz * tdz > 1e-4) {
                const wDx = s.rotated ? tdz : tdx;
                const wDz = s.rotated ? -tdx : tdz;
                const desiredYaw = Math.atan2(wDx, wDz);
                const diff = sheepWrapAngle(desiredYaw - s.facingY);
                s.facingY = sheepWrapAngle(s.facingY + diff * sheepExpAlpha(4.2, dt));
              }
            }
            const nibbleFreq = s.species === 'CHICKEN' ? 7.8 : isBaby ? 6.4 : 5.2;
            const nibble = Math.sin(elapsedSec * nibbleFreq + s.seed) * 0.085;
            targetHeadPitch = (s.atTrough && s.species !== 'CHICKEN' ? 0.44 : 0.62) + nibble;
            targetHeadYaw = Math.sin(elapsedSec * 0.9 + s.seed) * 0.1;

            if (s.species === 'CHICKEN') {
              targetTailPitch = -nibble * 1.15;
              targetTailWag = Math.sin(elapsedSec * 4.2 + s.seed) * 0.08;
            } else if (s.species === 'COW') {
              // Lazy pendulum fly-swish while grazing
              targetTailWag = Math.sin(elapsedSec * 2.6 + s.seed) * 0.26;
              targetTailPitch = -0.05 + Math.abs(Math.sin(elapsedSec * 2.6 + s.seed)) * 0.06;
            } else if (s.species === 'PIG') {
              // Happy rapid curly-tail wiggle while rooting/feeding
              targetTailWag = Math.sin(elapsedSec * (s.atTrough ? 10.4 : 7.8) + s.seed) * 0.28;
              targetTailPitch = Math.sin(elapsedSec * 5.2 + s.seed) * 0.08;
            } else {
              targetTailWag = Math.sin(elapsedSec * 6.0 + s.seed) * 0.18;
            }
          } else if (s.mode === 'BLEAT_LOOK') {
            const bleatPulse =
              s.modeElapsed > 0.25 && s.modeElapsed < 1.15
                ? Math.sin((s.modeElapsed - 0.25) * (isBaby ? 17.5 : 14.0)) * 0.085
                : 0;
            targetHeadPitch = -0.14 + bleatPulse;
            targetHeadYaw = s.bleatSide * 0.34 + Math.sin(elapsedSec * 2.2 + s.seed) * 0.08;
            targetHeadRoll = s.bleatSide * 0.16;
            // Babies give a joyful little hop during bleats/chirps!
            targetBodyBob = Math.max(0, bleatPulse) * (isBaby ? 0.38 : 0.16);
            const activeFlick = s.modeElapsed > 0.2 && s.modeElapsed < 1.2;
            targetEarWiggle = activeFlick
              ? Math.sin(s.modeElapsed * 18.0) * (isBaby ? 0.30 : 0.22)
              : 0;
            targetTailWag = activeFlick
              ? Math.sin(s.modeElapsed * (s.species === 'PIG' ? 20.0 : 15.0)) *
                (isBaby ? 0.36 : 0.26)
              : Math.sin(elapsedSec * 2.4 + s.seed) * 0.08;
            targetTailPitch = s.species === 'CHICKEN' ? bleatPulse * 1.1 : Math.abs(bleatPulse) * 0.6;
          } else {
            targetHeadPitch = 0.04 + Math.sin(elapsedSec * (isBaby ? 2.4 : 1.6) + s.seed) * 0.03;
            targetHeadYaw = Math.sin(elapsedSec * (isBaby ? 1.85 : 1.25) + s.seed) * 0.30;
            targetTailWag =
              s.species === 'COW'
                ? Math.sin(elapsedSec * 1.9 + s.seed) * 0.16
                : Math.sin(elapsedSec * 2.8 + s.seed) * 0.09;
            if (isBaby) {
              const playWave = Math.sin(elapsedSec * 6.8 + s.seed);
              targetBodyBob = playWave > 0.62 ? (playWave - 0.62) * 0.09 : 0;
              targetEarWiggle = Math.sin(elapsedSec * 8.4 + s.seed) * 0.12;
              targetTailWag += Math.sin(elapsedSec * 9.2 + s.seed) * 0.14;
            }
          }
        }
      }

      s.speed += (targetSpeed - s.speed) * sheepExpAlpha(targetSpeed > s.speed ? 4.8 : 6.2, dt);
      s.headPitch += (targetHeadPitch - s.headPitch) * sheepExpAlpha(7.5, dt);
      s.headYaw += (targetHeadYaw - s.headYaw) * sheepExpAlpha(7.0, dt);
      s.headRoll += (targetHeadRoll - s.headRoll) * sheepExpAlpha(7.5, dt);
      s.bodyBob += (targetBodyBob - s.bodyBob) * sheepExpAlpha(isBaby ? 14.0 : 11.0, dt);
      s.earWiggle += (targetEarWiggle - s.earWiggle) * sheepExpAlpha(14.0, dt);
      s.tailWag += (targetTailWag - s.tailWag) * sheepExpAlpha(12.5, dt);
      s.tailPitch += (targetTailPitch - s.tailPitch) * sheepExpAlpha(11.5, dt);

      // Smooth scale transition (e.g. ADULT -> READY_FOR_HARVEST subtle mature fullness)
      const scaleAlpha = sheepExpAlpha(4.5, dt);
      s.curScaleX += (s.targetScaleX - s.curScaleX) * scaleAlpha;
      s.curScaleY += (s.targetScaleY - s.curScaleY) * scaleAlpha;
      s.curScaleZ += (s.targetScaleZ - s.curScaleZ) * scaleAlpha;

      const legAlpha = sheepExpAlpha(12.0, dt);
      s.legRot[0] += (targetLeg0 - s.legRot[0]) * legAlpha;
      s.legRot[1] += (targetLeg1 - s.legRot[1]) * legAlpha;
      s.legRot[2] += (targetLeg2 - s.legRot[2]) * legAlpha;
      s.legRot[3] += (targetLeg3 - s.legRot[3]) * legAlpha;

      const world = this.localToWorld(
        s.pastureCenterX,
        s.pastureCenterZ,
        s.rotated,
        s.localX,
        s.localZ,
      );
      s.worldX = world.x;
      s.worldZ = world.z;

      s.rig.root.position.set(s.worldX, s.baseElev + s.bodyBob, s.worldZ);
      s.rig.root.scale.set(s.curScaleX, s.curScaleY, s.curScaleZ);
      s.rig.root.rotation.y = s.facingY;
      s.rig.head.rotation.set(s.headPitch, s.headYaw, s.headRoll);
      if (s.rig.earL) s.rig.earL.rotation.z = -s.rig.earBaseRotZ + s.earWiggle;
      if (s.rig.earR) s.rig.earR.rotation.z = s.rig.earBaseRotZ - s.earWiggle;
      if (s.rig.tail) s.rig.tail.rotation.set(s.tailPitch, s.tailWag * 0.45, s.tailWag);
      s.rig.legs[0]!.rotation.x = s.legRot[0];
      s.rig.legs[1]!.rotation.x = s.legRot[1];
      s.rig.legs[2]!.rotation.x = s.legRot[2];
      s.rig.legs[3]!.rotation.x = s.legRot[3];
    }
  }

  public clear(): void {
    for (let i = 0; i < this.sheep.length; i += 1) {
      this.disposeAgentMaterials(this.sheep[i]!);
    }
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]!);
    }
    this.sheep = [];
  }

  public dispose(): void {
    this.clear();
  }
}
