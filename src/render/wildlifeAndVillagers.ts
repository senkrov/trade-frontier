import * as THREE from 'three';
import {
  CELL_WORLD_SIZE,
  GROUND_OBSTACLE_SPECS,
  POND_SIZE_SPECS,
  SUBDIVISIONS_PER_PLOT,
  buildingFootprintHeight,
  buildingFootprintWidth,
  computeMapMicroBounds,
  inferPondSize,
  isTwoByOnePathType,
  pathFootprintHeight,
  pathFootprintWidth,
  resolvePathRotation,
  type MicroBounds,
  type NaturalPond,
  type TownState,
} from '../core';
import type { AssetRegistry } from './assetRegistry';
import {
  deterministicUnit,
  evaluateAllPondsField,
  evaluatePondFieldForPond,
  evaluateTerrainElevation,
} from './islandBuilder';
import {
  DYNAMIC_SHADOW_LAYER,
  FOLIAGE_SHADOW_LAYER,
  SHADOW_CASTER_LAYER,
} from './lightingSystem';
import { WATER_SURFACE_Y, type PondWaterSystem } from './pondWater';
import { createQuackMaterial, type QuackSharedUniforms } from './quackShader';

/** Bit flags in `MeadowOccupancyGrid.flags` (`Uint8Array`, 1 byte per grass micro-cell). */
export const MEADOW_OCC_OPEN = 1;
export const MEADOW_OCC_SAFE_MEADOW = 2;
export const MEADOW_OCC_BIRD_OPEN = 4;

export interface MeadowOccupancyGrid {
  readonly minRow: number;
  readonly minCol: number;
  readonly rows: number;
  readonly cols: number;
  readonly flags: Uint8Array;
  readonly openMeadowCells: readonly { readonly row: number; readonly col: number }[];
  readonly birdOpenCells: readonly { readonly row: number; readonly col: number }[];
}

/**
 * O(N) flat `Uint8Array` builder computing exact meadow & bird-landing occupancy in a single pass
 * (replaces nested `O(N²)` `.find()` loops over `state.tiles` / trees / obstacles / ponds / paths).
 * Matches `isOpenMeadowCell(state, r, c, 0)` (`MEADOW_OCC_OPEN`) and clearance `1` (`MEADOW_OCC_BIRD_OPEN`)
 * identically while evaluating pond fields only within each pond's tight local AABB.
 */
export function buildMeadowOccupancyGrid(
  state: TownState,
  bounds: MicroBounds = computeMapMicroBounds(state),
): MeadowOccupancyGrid {
  const minRow = bounds.grassMinMicroRow;
  const minCol = bounds.grassMinMicroCol;
  const rows = Math.max(0, bounds.grassMaxMicroRow - minRow + 1);
  const cols = Math.max(0, bounds.grassMaxMicroCol - minCol + 1);
  const flags = new Uint8Array(rows * cols);

  if (rows === 0 || cols === 0) {
    return {
      minRow,
      minCol,
      rows,
      cols,
      flags,
      openMeadowCells: [],
      birdOpenCells: [],
    };
  }

  const maxRow = bounds.grassMaxMicroRow;
  const maxCol = bounds.grassMaxMicroCol;

  // 1. Stamp all valid GRASS macro plots as open (`MEADOW_OCC_OPEN`)
  for (let i = 0; i < state.tiles.length; i += 1) {
    const t = state.tiles[i]!;
    if (t.terrain !== 'GRASS') continue;
    const r0 = Math.max(minRow, t.row * SUBDIVISIONS_PER_PLOT);
    const r1 = Math.min(maxRow, (t.row + 1) * SUBDIVISIONS_PER_PLOT - 1);
    const c0 = Math.max(minCol, t.col * SUBDIVISIONS_PER_PLOT);
    const c1 = Math.min(maxCol, (t.col + 1) * SUBDIVISIONS_PER_PLOT - 1);
    for (let r = r0; r <= r1; r += 1) {
      const base = (r - minRow) * cols - minCol;
      for (let c = c0; c <= c1; c += 1) {
        flags[base + c] = MEADOW_OCC_OPEN;
      }
    }
  }

  const clearRect = (rStart: number, cStart: number, h: number, w: number): void => {
    const r0 = Math.max(minRow, rStart);
    const r1 = Math.min(maxRow, rStart + h - 1);
    const c0 = Math.max(minCol, cStart);
    const c1 = Math.min(maxCol, cStart + w - 1);
    for (let r = r0; r <= r1; r += 1) {
      const base = (r - minRow) * cols - minCol;
      for (let c = c0; c <= c1; c += 1) {
        flags[base + c] = 0;
      }
    }
  };

  // 2. Clear buildings, wild trees, ground obstacles, pond cells, and paths/constructs in O(footprint)
  for (let i = 0; i < state.tiles.length; i += 1) {
    const b = state.tiles[i]!.building;
    if (!b) continue;
    clearRect(b.microRow, b.microCol, buildingFootprintHeight(b), buildingFootprintWidth(b));
  }

  for (let i = 0; i < state.wildTrees.length; i += 1) {
    const tr = state.wildTrees[i]!;
    clearRect(tr.microRow, tr.microCol, 2, 2);
  }

  for (let i = 0; i < state.groundObstacles.length; i += 1) {
    const obs = state.groundObstacles[i]!;
    const fp = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize;
    clearRect(obs.microRow, obs.microCol, fp, fp);
  }

  for (let i = 0; i < state.ponds.length; i += 1) {
    const pond = state.ponds[i]!;
    for (let j = 0; j < pond.cells.length; j += 1) {
      const cell = pond.cells[j]!;
      if (cell.row >= minRow && cell.row <= maxRow && cell.col >= minCol && cell.col <= maxCol) {
        flags[(cell.row - minRow) * cols + (cell.col - minCol)] = 0;
      }
    }
  }

  const pathEntries = Object.entries(state.paths);
  for (let i = 0; i < pathEntries.length; i += 1) {
    const [key, pathType] = pathEntries[i]!;
    const sep = key.indexOf('_');
    if (sep <= 0) continue;
    const mr = Number(key.slice(0, sep));
    const mc = Number(key.slice(sep + 1));
    if (!Number.isFinite(mr) || !Number.isFinite(mc)) continue;
    const rot = isTwoByOnePathType(pathType)
      ? resolvePathRotation(state, mr, mc, pathType, state.pathRotations?.[key])
      : false;
    clearRect(mr, mc, pathFootprintHeight(pathType, rot), pathFootprintWidth(pathType, rot));
  }

  // 3. Single linear pass to populate safe meadow cells (`pondField < 0.15`) & 3x3-clear bird cells (`<= 0.06`)
  const openMeadowCells: { readonly row: number; readonly col: number }[] = [];
  const birdOpenCells: { readonly row: number; readonly col: number }[] = [];
  const hasPonds = state.ponds.length > 0;

  for (let lr = 0; lr < rows; lr += 1) {
    const r = minRow + lr;
    const wz = (r + 0.5) * CELL_WORLD_SIZE;
    const rowOff = lr * cols;
    const canBeBirdRow = lr > 0 && lr < rows - 1;
    for (let lc = 0; lc < cols; lc += 1) {
      const idx = rowOff + lc;
      if ((flags[idx]! & MEADOW_OCC_OPEN) === 0) continue;
      const c = minCol + lc;
      const pf = hasPonds
        ? evaluateAllPondsField(state.ponds, (c + 0.5) * CELL_WORLD_SIZE, wz)
        : 0;
      if (pf >= 0.15) continue;

      flags[idx] = flags[idx]! | MEADOW_OCC_SAFE_MEADOW;
      openMeadowCells.push({ row: r, col: c });

      if (canBeBirdRow && lc > 0 && lc < cols - 1 && pf <= 0.06) {
        const prevRow = rowOff - cols;
        const nextRow = rowOff + cols;
        if (
          (flags[prevRow + lc - 1]! & MEADOW_OCC_OPEN) !== 0 &&
          (flags[prevRow + lc]! & MEADOW_OCC_OPEN) !== 0 &&
          (flags[prevRow + lc + 1]! & MEADOW_OCC_OPEN) !== 0 &&
          (flags[rowOff + lc - 1]! & MEADOW_OCC_OPEN) !== 0 &&
          (flags[rowOff + lc + 1]! & MEADOW_OCC_OPEN) !== 0 &&
          (flags[nextRow + lc - 1]! & MEADOW_OCC_OPEN) !== 0 &&
          (flags[nextRow + lc]! & MEADOW_OCC_OPEN) !== 0 &&
          (flags[nextRow + lc + 1]! & MEADOW_OCC_OPEN) !== 0
        ) {
          flags[idx] = flags[idx]! | MEADOW_OCC_BIRD_OPEN;
          birdOpenCells.push({ row: r, col: c });
        }
      }
    }
  }

  return {
    minRow,
    minCol,
    rows,
    cols,
    flags,
    openMeadowCells,
    birdOpenCells,
  };
}

/** O(1) lookup against `MeadowOccupancyGrid` (`clearance = 0` checks open cell; `clearance = 1` checks 3×3 neighborhood). */
export function isCellOpenInOccupancyGrid(
  grid: MeadowOccupancyGrid | null,
  row: number,
  col: number,
  clearance: 0 | 1 = 0,
): boolean {
  if (!grid || grid.rows === 0 || grid.cols === 0) return false;
  const lr = row - grid.minRow;
  const lc = col - grid.minCol;
  if (lr < 0 || lr >= grid.rows || lc < 0 || lc >= grid.cols) return false;
  const idx = lr * grid.cols + lc;
  if (clearance === 0) {
    return (grid.flags[idx]! & MEADOW_OCC_OPEN) !== 0;
  }
  if (lr <= 0 || lr >= grid.rows - 1 || lc <= 0 || lc >= grid.cols - 1) return false;
  const cols = grid.cols;
  const prev = idx - cols;
  const next = idx + cols;
  return (
    (grid.flags[idx]! & MEADOW_OCC_OPEN) !== 0 &&
    (grid.flags[prev - 1]! & MEADOW_OCC_OPEN) !== 0 &&
    (grid.flags[prev]! & MEADOW_OCC_OPEN) !== 0 &&
    (grid.flags[prev + 1]! & MEADOW_OCC_OPEN) !== 0 &&
    (grid.flags[idx - 1]! & MEADOW_OCC_OPEN) !== 0 &&
    (grid.flags[idx + 1]! & MEADOW_OCC_OPEN) !== 0 &&
    (grid.flags[next - 1]! & MEADOW_OCC_OPEN) !== 0 &&
    (grid.flags[next]! & MEADOW_OCC_OPEN) !== 0 &&
    (grid.flags[next + 1]! & MEADOW_OCC_OPEN) !== 0
  );
}

function routeWildlifeMeshToDynamicShadow(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.layers.isEnabled(SHADOW_CASTER_LAYER)) {
      mesh.layers.disable(SHADOW_CASTER_LAYER);
      mesh.layers.enable(DYNAMIC_SHADOW_LAYER);
    }
  });
}

interface PartPose {
  readonly obj: THREE.Object3D;
  readonly restPos: THREE.Vector3;
  readonly restQuat: THREE.Quaternion;
}

export type DuckState = 'SWIM' | 'FLOAT_DRIFT' | 'DABBLE_DIP' | 'PREEN';

interface DuckRig {
  readonly body: PartPose | null;
  readonly head: PartPose | null;
  readonly wingL: PartPose | null;
  readonly wingR: PartPose | null;
}

interface DuckAgent {
  readonly key: string;
  readonly mesh: THREE.Group;
  readonly rig: DuckRig;
  pond: NaturalPond;
  safeX: number;
  safeZ: number;
  readonly seed: number;
  state: DuckState;
  stateTime: number;
  stateDuration: number;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  heading: number;
  yawRate: number;
  speed: number;
  baseCruiseSpeed: number;
  wakeTimer: number;
  dabbleRippleSpawned: boolean;
  dabbleSecondRippleSpawned: boolean;
  preenSide: 1 | -1;
  preenFlutterAt: number;
  driftLookTarget: number;
  driftLookTimer: number;
  // Smoothed animation channels
  pitch: number;
  roll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  wingRuffle: number;
  sinkOffset: number;
}

export type DeerState = 'GRAZE' | 'ALERT_LOOK' | 'SLOW_WALK' | 'STARTLE_TROT';

interface DeerRig {
  readonly body: PartPose | null;
  readonly headNeck: PartPose | null;
  readonly legFL: PartPose | null;
  readonly legFR: PartPose | null;
  readonly legBL: PartPose | null;
  readonly legBR: PartPose | null;
}

interface DeerAgent {
  readonly mesh: THREE.Group;
  readonly rig: DeerRig;
  readonly shadow: THREE.Mesh;
  readonly shadowMat: THREE.ShaderMaterial;
  homeX: number;
  homeZ: number;
  readonly seed: number;
  state: DeerState;
  stateTime: number;
  stateDuration: number;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  heading: number;
  speed: number;
  gaitPhase: number;
  scanYawTarget: number;
  scanTimer: number;
  lastThreatX: number;
  lastThreatZ: number;
  hasThreatMemory: boolean;
  startleCooldown: number;
  // Smoothed animation channels
  headPitch: number;
  headYaw: number;
  bodyPitch: number;
  bodyRoll: number;
  bodyBob: number;
  legFL: number;
  legFR: number;
  legBL: number;
  legBR: number;
}

export type RabbitState = 'NIBBLE' | 'PERK_LISTEN' | 'BOUND_HOP' | 'BUSH_BOLT';

interface RabbitRig {
  readonly body: PartPose | null;
  readonly head: PartPose | null;
  readonly earL: PartPose | null;
  readonly earR: PartPose | null;
}

interface RabbitAgent {
  readonly mesh: THREE.Group;
  readonly rig: RabbitRig;
  homeX: number;
  homeZ: number;
  readonly baseScale: number;
  readonly seed: number;
  state: RabbitState;
  stateTime: number;
  stateDuration: number;
  x: number;
  z: number;
  heading: number;
  goalX: number;
  goalZ: number;
  hopsRemaining: number;
  hopPhase: 'PAUSE' | 'AIR';
  hopTime: number;
  hopDuration: number;
  hopPauseDuration: number;
  hopFromX: number;
  hopFromZ: number;
  hopToX: number;
  hopToZ: number;
  hopPeak: number;
  startleCooldown: number;
  // Independent ear motion
  earLSwivelTarget: number;
  earRSwivelTarget: number;
  earLTimer: number;
  earRTimer: number;
  earLTwitch: number;
  earRTwitch: number;
  lookYawTarget: number;
  // Smoothed animation channels
  bodyPitch: number;
  headPitch: number;
  headYaw: number;
  earLPitch: number;
  earLYaw: number;
  earLRoll: number;
  earRPitch: number;
  earRYaw: number;
  earRRoll: number;
  scaleY: number;
  scaleXZ: number;
  hopArcY: number;
}

interface LeafParticle {
  x: number;
  y: number;
  z: number;
  originX: number;
  originY: number;
  originZ: number;
  readonly speed: number;
  phase: number;
  readonly scale: number;
}

function capturePart(root: THREE.Object3D, name: string): PartPose | null {
  let found: THREE.Object3D | null = null;
  const targetLower = name.toLowerCase();
  root.traverse((child) => {
    if (!found && child.name.toLowerCase() === targetLower) {
      found = child;
    }
  });
  if (!found) return null;
  const obj = found as THREE.Object3D;
  return {
    obj,
    restPos: obj.position.clone(),
    restQuat: obj.quaternion.clone(),
  };
}

const TMP_EULER = new THREE.Euler();
const TMP_QUAT = new THREE.Quaternion();
const TMP_MAT4 = new THREE.Matrix4();
const TMP_SCALE = new THREE.Vector3();
const TMP_POS = new THREE.Vector3();

function applyPartEulerOffset(
  part: PartPose | null,
  rx: number,
  ry: number,
  rz: number,
  dy = 0,
  order: THREE.EulerOrder = 'XYZ',
): void {
  if (!part) return;
  TMP_EULER.set(rx, ry, rz, order);
  TMP_QUAT.setFromEuler(TMP_EULER);
  part.obj.quaternion.copy(part.restQuat).multiply(TMP_QUAT);
  part.obj.position.set(
    part.restPos.x,
    part.restPos.y + dy,
    part.restPos.z,
  );
}

function expAlpha(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

// ---------------------------------------------------------------------------
// Natural songbird AI: SOAR_GLIDE -> LANDING_SWOOP -> GROUND_FORAGE -> TAKEOFF_CLIMB
// ---------------------------------------------------------------------------

export interface BirdPerchPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type BirdState = 'SOAR_GLIDE' | 'LANDING_SWOOP' | 'GROUND_FORAGE' | 'TAKEOFF_CLIMB';
type ForageAction = 'IDLE' | 'HOP' | 'PECK' | 'LOOK';

interface BirdRig {
  readonly wingL: PartPose | null;
  readonly wingR: PartPose | null;
  readonly tipL: PartPose | null;
  readonly tipR: PartPose | null;
  readonly head: PartPose | null;
  readonly tail: PartPose | null;
}

interface BirdAgent {
  readonly mesh: THREE.Group;
  readonly rig: BirdRig;
  readonly shadow: THREE.Mesh;
  readonly shadowMat: THREE.ShaderMaterial;
  readonly seed: number;
  state: BirdState;
  stateTime: number;

  // Flight kinematics
  readonly pos: THREE.Vector3;
  heading: number;
  yawRate: number;
  speed: number;
  cruiseAlt: number;
  readonly waypoint: THREE.Vector2;
  soarDuration: number;

  // Wingbeat pattern (bursts of 3–5 brisk beats, then calm open-wing glides)
  wingPhase: number;
  flapHz: number;
  flapAmp: number;
  beatsLeft: number;
  glideTimer: number;

  // Landing swoop (cubic Bézier flare)
  readonly bez: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  swoopDuration: number;
  perched: boolean;
  landingCellKey: string;

  // Ground foraging micro-actions
  forageDuration: number;
  action: ForageAction;
  actionTime: number;
  actionDuration: number;
  hopsLeft: number;
  readonly hopFrom: THREE.Vector2;
  readonly hopTo: THREE.Vector2;
  pecksLeft: number;
  headYaw: number;
  headYawTarget: number;
  tailFlick: number;

  // Takeoff
  startled: boolean;
  climbVy: number;

  // Smoothed pose channels
  fold: number;
  pitch: number;
  roll: number;
  lastHeading: number;
}

const BIRD_COUNT = 8;
const BIRD_SCALE = 1.6;
const BIRD_STARTLE_RADIUS = 2.5;
const BIRD_CHOP_STARTLE_RADIUS = 4.5;

const BIRD_SHADOW_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BIRD_SHADOW_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec2 d = (vUv - 0.5) * 2.0;
  float r = length(vec2(d.x * 0.82, d.y));
  float a = (1.0 - smoothstep(0.25, 1.0, r)) * uOpacity;
  outColor = vec4(0.07, 0.12, 0.10, a);
}
`;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapAngle(a: number): number {
  let x = (a + Math.PI) % (Math.PI * 2);
  if (x < 0) x += Math.PI * 2;
  return x - Math.PI;
}

function smoothstep01(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function cubicBezier(
  out: THREE.Vector3,
  p: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3],
  t: number,
): THREE.Vector3 {
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return out.set(
    p[0].x * b0 + p[1].x * b1 + p[2].x * b2 + p[3].x * b3,
    p[0].y * b0 + p[1].y * b1 + p[2].y * b2 + p[3].y * b3,
    p[0].z * b0 + p[1].z * b1 + p[2].z * b2 + p[3].z * b3,
  );
}

function cubicBezierTangent(
  out: THREE.Vector3,
  p: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3],
  t: number,
): THREE.Vector3 {
  const u = 1 - t;
  const a = 3 * u * u;
  const b = 6 * u * t;
  const c = 3 * t * t;
  return out.set(
    (p[1].x - p[0].x) * a + (p[2].x - p[1].x) * b + (p[3].x - p[2].x) * c,
    (p[1].y - p[0].y) * a + (p[2].y - p[1].y) * b + (p[3].y - p[2].y) * c,
    (p[1].z - p[0].z) * a + (p[2].z - p[1].z) * b + (p[3].z - p[2].z) * c,
  );
}

const TMP_BEZ_TAN = new THREE.Vector3();
const TMP_SHADOW_UP = new THREE.Vector3(0, 1, 0);
const TMP_SHADOW_NORM = new THREE.Vector3();
const TMP_SHADOW_TILT_QUAT = new THREE.Quaternion();
const TMP_SHADOW_YAW_QUAT = new THREE.Quaternion();

export class WildlifeAndVillagersSystem {
  public readonly group = new THREE.Group();

  private readonly assets: AssetRegistry;
  private readonly pondWater: PondWaterSystem;
  private readonly sharedUniforms: QuackSharedUniforms;

  private ducks: DuckAgent[] = [];
  private deer: DeerAgent[] = [];
  private rabbits: RabbitAgent[] = [];
  private birds: BirdAgent[] = [];
  private perchPoints: readonly BirdPerchPoint[] = [];
  private villagerPositions: readonly { readonly x: number; readonly z: number }[] = [];
  private openCells: readonly { readonly row: number; readonly col: number }[] = [];
  private openMeadowCells: readonly { readonly row: number; readonly col: number }[] = [];
  private occupancyGrid: MeadowOccupancyGrid | null = null;
  private lastLayoutSig = '';
  private lastPathsRef: TownState['paths'] | null = null;
  private lastPathRotationsRef: TownState['pathRotations'] | null = null;
  private cachedPathsSig = '';
  private townState: TownState | null = null;
  private townBounds: MicroBounds | null = null;
  private birdShadowGeo: THREE.PlaneGeometry | null = null;
  private deerShadowGeo: THREE.PlaneGeometry | null = null;
  private hasInitializedOnce = false;
  private wildlifeModelMask = -1;
  private birdRng = mulberry32(0x5eed_b1d5);
  private wildlifeRng = mulberry32(0x7a1e_f00d);
  private flightMinX = 6;
  private flightMaxX = 39;
  private flightMinZ = 6;
  private flightMaxZ = 39;

  private leafMesh: THREE.InstancedMesh | null = null;
  private leafGeo: THREE.BufferGeometry | null = null;
  private leafMat: THREE.ShaderMaterial | null = null;
  private leaves: LeafParticle[] = [];

  constructor(
    assets: AssetRegistry,
    pondWater: PondWaterSystem,
    sharedUniforms: QuackSharedUniforms,
  ) {
    this.assets = assets;
    this.pondWater = pondWater;
    this.sharedUniforms = sharedUniforms;
    this.group.name = 'PeacefulWildlife';
  }

  public rebuildForTown(state: TownState): void {
    this.syncTownState(state, true);
  }

  private computePathsSig(state: TownState): string {
    if (
      state.paths === this.lastPathsRef &&
      (state.pathRotations ?? null) === this.lastPathRotationsRef
    ) {
      return this.cachedPathsSig;
    }
    this.lastPathsRef = state.paths;
    this.lastPathRotationsRef = state.pathRotations ?? null;
    const keys = Object.keys(state.paths);
    let h = 2166136261;
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i]!;
      const v = state.paths[k]!;
      const rot = state.pathRotations?.[k] ? 1 : 0;
      for (let j = 0; j < k.length; j += 1) {
        h = Math.imul(h ^ k.charCodeAt(j), 16777619);
      }
      h = Math.imul(h ^ v.length ^ (rot << 8), 16777619);
      for (let j = 0; j < v.length; j += 1) {
        h = Math.imul(h ^ v.charCodeAt(j), 16777619);
      }
    }
    this.cachedPathsSig = `${keys.length}:${h >>> 0}`;
    return this.cachedPathsSig;
  }

  private computeWildlifeLayoutSignature(state: TownState): string {
    const parts: string[] = [
      `T:${state.tiles.length}`,
      `P:${this.computePathsSig(state)}`,
    ];
    for (let i = 0; i < state.tiles.length; i += 1) {
      const b = state.tiles[i]!.building;
      if (b) {
        parts.push(
          `B:${b.id}:${b.microRow}:${b.microCol}:${buildingFootprintWidth(b)}x${buildingFootprintHeight(b)}`,
        );
      }
    }
    for (let i = 0; i < state.wildTrees.length; i += 1) {
      const tr = state.wildTrees[i]!;
      parts.push(`W:${tr.id}:${tr.stage}`);
    }
    for (let i = 0; i < state.groundObstacles.length; i += 1) {
      const obs = state.groundObstacles[i]!;
      parts.push(`O:${obs.id}:${obs.kind}`);
    }
    for (let i = 0; i < state.ponds.length; i += 1) {
      const p = state.ponds[i]!;
      parts.push(`N:${p.id}:${p.cells.length}`);
    }
    return parts.join('|');
  }

  private computeWildlifeModelMask(): number {
    const fn = (this.assets as { hasRealTemplate?: (id: string) => boolean }).hasRealTemplate;
    if (typeof fn !== 'function') return 31;
    return (
      (fn.call(this.assets, 'wildlife_duck_mallard') ? 1 : 0) |
      (fn.call(this.assets, 'wildlife_duck_hen') ? 2 : 0) |
      (fn.call(this.assets, 'wildlife_deer') ? 4 : 0) |
      (fn.call(this.assets, 'wildlife_rabbit') ? 8 : 0) |
      (fn.call(this.assets, 'wildlife_bird') ? 16 : 0)
    );
  }

  /**
   * Rebuilds wildlife agents if any wildlife `.glb` transitioned from a procedural
   * fallback primitive to its real streamed model after cold boot.
   */
  public refreshFallbackModels(): boolean {
    if (!this.hasInitializedOnce || !this.townState) return false;
    const nextMask = this.computeWildlifeModelMask();
    if (nextMask === this.wildlifeModelMask) return false;
    this.syncTownState(this.townState, true);
    return true;
  }

  public syncTownState(state: TownState, forceRebuild = false): void {
    const nextMask = this.computeWildlifeModelMask();
    if (!forceRebuild && this.hasInitializedOnce && nextMask === this.wildlifeModelMask) {
      const layoutSig = this.computeWildlifeLayoutSignature(state);
      if (layoutSig === this.lastLayoutSig) {
        this.townState = state;
        // Refresh each duck's pond snapshot so FILL_POND clearingJob updates react immediately
        if (this.ducks.length > 0 && state.ponds.length > 0) {
          for (let i = 0; i < this.ducks.length; i += 1) {
            const d = this.ducks[i]!;
            for (let j = 0; j < state.ponds.length; j += 1) {
              const p = state.ponds[j]!;
              if (p.id === d.pond.id) {
                d.pond = p;
                break;
              }
            }
          }
        }
        return;
      }
      this.lastLayoutSig = layoutSig;
      const bounds = computeMapMicroBounds(state);
      this.townState = state;
      this.townBounds = bounds;
      this.rebuildOccupancyGrid(state, bounds);

      this.syncDucks(state);
      this.syncDeer(state, bounds);
      this.syncRabbits(state, bounds);
      this.syncBirds(state);
      this.syncDriftingLeaves(state);
      return;
    }

    const bounds = computeMapMicroBounds(state);
    this.clearAll();
    this.birdRng = mulberry32(0x5eed_b1d5);
    this.wildlifeRng = mulberry32(0x7a1e_f00d);
    this.hasInitializedOnce = true;

    this.townState = state;
    this.townBounds = bounds;
    this.wildlifeModelMask = nextMask;
    this.lastLayoutSig = this.computeWildlifeLayoutSignature(state);
    this.rebuildOccupancyGrid(state, bounds);

    // 1. Freeform Swimming / Dabbling / Preening Ducks on every active NaturalPond
    this.buildDucks(state);

    // 2. Dynamic-glade Woodland Deer (GRAZE / ALERT_LOOK / SLOW_WALK / STARTLE_TROT)
    this.buildDeer(state, bounds);

    // 3. Dynamic-glade Meadow Rabbits (NIBBLE / PERK_LISTEN / BOUND_HOP / BUSH_BOLT)
    this.buildRabbits(state, bounds);

    // 4. Natural songbird flock (soaring, swooping, foraging & startling)
    this.buildBirds(state);

    // 5. Slow-Drifting Canopy Leaves (InstancedMesh)
    this.buildDriftingLeaves(state);

    this.update(0.016, 0);
  }

  private rebuildOccupancyGrid(state: TownState, bounds: MicroBounds): void {
    this.flightMinX = bounds.minMicroCol * CELL_WORLD_SIZE + 1.5;
    this.flightMaxX = (bounds.maxMicroCol + 1) * CELL_WORLD_SIZE - 1.5;
    this.flightMinZ = bounds.minMicroRow * CELL_WORLD_SIZE + 1.5;
    this.flightMaxZ = (bounds.maxMicroRow + 1) * CELL_WORLD_SIZE - 1.5;

    const grid = buildMeadowOccupancyGrid(state, bounds);
    this.occupancyGrid = grid;
    this.openMeadowCells = grid.openMeadowCells;
    this.openCells = grid.birdOpenCells;
  }

  private hasSafeMeadowFlag(row: number, col: number): boolean {
    const grid = this.occupancyGrid;
    if (!grid) return false;
    const lr = row - grid.minRow;
    const lc = col - grid.minCol;
    if (lr < 0 || lr >= grid.rows || lc < 0 || lc >= grid.cols) return false;
    return (grid.flags[lr * grid.cols + lc]! & MEADOW_OCC_SAFE_MEADOW) !== 0;
  }

  private hasBirdOpenFlag(row: number, col: number): boolean {
    const grid = this.occupancyGrid;
    if (!grid) return false;
    const lr = row - grid.minRow;
    const lc = col - grid.minCol;
    if (lr < 0 || lr >= grid.rows || lc < 0 || lc >= grid.cols) return false;
    return (grid.flags[lr * grid.cols + lc]! & MEADOW_OCC_BIRD_OPEN) !== 0;
  }

  private countOpenNeighbors(row: number, col: number): number {
    const grid = this.occupancyGrid;
    if (!grid) return 0;
    let count = 0;
    for (let dr = -1; dr <= 1; dr += 1) {
      const lr = row + dr - grid.minRow;
      if (lr < 0 || lr >= grid.rows) continue;
      const rowOff = lr * grid.cols;
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dr === 0 && dc === 0) continue;
        const lc = col + dc - grid.minCol;
        if (lc < 0 || lc >= grid.cols) continue;
        if ((grid.flags[rowOff + lc]! & MEADOW_OCC_SAFE_MEADOW) !== 0) count += 1;
      }
    }
    return count;
  }

  private isMeadowPointSafe(x: number, z: number): boolean {
    const st = this.townState;
    if (!st) return false;
    const col = Math.floor(x / CELL_WORLD_SIZE);
    const row = Math.floor(z / CELL_WORLD_SIZE);
    if (!this.hasSafeMeadowFlag(row, col)) return false;
    if (st.ponds.length > 0 && evaluateAllPondsField(st.ponds, x, z) >= 0.15) return false;
    return true;
  }

  private isMeadowSegmentSafe(x0: number, z0: number, x1: number, z1: number): boolean {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(2, Math.ceil(dist / 0.25));
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const sx = x0 + (x1 - x0) * t;
      const sz = z0 + (z1 - z0) * t;
      if (!this.isMeadowPointSafe(sx, sz)) return false;
    }
    return true;
  }

  private findNearestSafeMeadowPoint(
    x: number,
    z: number,
    minDist = 0,
  ): { x: number; z: number } | null {
    const minDistSq = minDist > 0 ? minDist * minDist : 0;
    let best: { x: number; z: number } | null = null;
    let bestDistSq = Infinity;
    for (const cell of this.openMeadowCells) {
      const cx = (cell.col + 0.5) * CELL_WORLD_SIZE;
      const cz = (cell.row + 0.5) * CELL_WORLD_SIZE;
      if (!this.isMeadowPointSafe(cx, cz)) continue;
      const dSq = (cx - x) * (cx - x) + (cz - z) * (cz - z);
      if (dSq < minDistSq) continue;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { x: cx, z: cz };
      }
    }
    return best;
  }

  private computeLeafOrigin(
    i: number,
    matureTrees: readonly TownState['wildTrees'][number][],
  ): { readonly ox: number; readonly oy: number; readonly oz: number } {
    let ox: number;
    let oz: number;
    if (matureTrees.length > 0 && i < matureTrees.length * 2) {
      const tree = matureTrees[i % matureTrees.length]!;
      ox = (tree.microCol + 1.0) * CELL_WORLD_SIZE + (deterministicUnit(i, 11, 71) - 0.5) * 1.4;
      oz = (tree.microRow + 1.0) * CELL_WORLD_SIZE + (deterministicUnit(i, 23, 71) - 0.5) * 1.4;
    } else {
      ox = this.flightMinX + deterministicUnit(i, 3, 97) * (this.flightMaxX - this.flightMinX);
      oz = this.flightMinZ + deterministicUnit(i, 7, 97) * (this.flightMaxZ - this.flightMinZ);
    }
    const oy = 2.8 + deterministicUnit(i, 19, 97) * 1.9;
    return { ox, oy, oz };
  }

  private syncDriftingLeaves(state: TownState): void {
    if (!this.leafMesh || this.leaves.length === 0) {
      this.buildDriftingLeaves(state);
      return;
    }
    const matureTrees = state.wildTrees.filter(
      (t) => t.stage === 'MATURE' || t.stage === 'ANCIENT',
    );
    for (let i = 0; i < this.leaves.length; i += 1) {
      const lf = this.leaves[i]!;
      const { ox, oy, oz } = this.computeLeafOrigin(i, matureTrees);
      lf.originX = ox;
      lf.originY = oy;
      lf.originZ = oz;
    }
  }

  private buildDriftingLeaves(state: TownState): void {
    const leafCount = 44;
    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      0.0, 0.0, -0.06,
      0.045, 0.01, 0.0,
      0.0, 0.0, 0.06,
      -0.045, -0.01, 0.0,
    ]);
    const norms = new Float32Array([
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
    ]);
    const uvs = new Float32Array([0.5, 0, 1, 0.5, 0.5, 1, 0, 0.5]);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norms, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);

    const mat = createQuackMaterial({
      kind: 'tuft',
      sharedUniforms: this.sharedUniforms,
      windStrength: 0.0,
      side: THREE.DoubleSide,
    });

    const inst = new THREE.InstancedMesh(geo, mat, leafCount);
    inst.name = 'DriftingCanopyLeaves';
    inst.frustumCulled = false;

    const palette = [
      new THREE.Color(0x92d44e),
      new THREE.Color(0xb6e35b),
      new THREE.Color(0x52ab4b),
      new THREE.Color(0xf0c24d),
    ];

    const matureTrees = state.wildTrees.filter(
      (t) => t.stage === 'MATURE' || t.stage === 'ANCIENT',
    );

    for (let i = 0; i < leafCount; i += 1) {
      const { ox, oy, oz } = this.computeLeafOrigin(i, matureTrees);
      const startFrac = deterministicUnit(i, 41, 97);
      this.leaves.push({
        x: ox + startFrac * 2.2,
        y: oy - startFrac * (oy - 0.15),
        z: oz + startFrac * 1.8,
        originX: ox,
        originY: oy,
        originZ: oz,
        speed: 0.24 + deterministicUnit(i, 53, 97) * 0.14,
        phase: deterministicUnit(i, 67, 97) * Math.PI * 2,
        scale: 0.85 + deterministicUnit(i, 79, 97) * 0.45,
      });
      inst.setColorAt(i, palette[i % palette.length]!);
    }

    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.leafGeo = geo;
    this.leafMat = mat;
    this.leafMesh = inst;
    this.group.add(inst);
  }

  public update(dtSeconds: number, elapsedSec: number): void {
    const dt = Math.min(0.1, Math.max(0, dtSeconds));

    this.updateDucks(dt, elapsedSec);
    this.updateDeer(dt, elapsedSec);
    this.updateRabbits(dt, elapsedSec);
    this.updateBirds(dt, elapsedSec);

    if (this.leafMesh) {
      for (let i = 0; i < this.leaves.length; i += 1) {
        const lf = this.leaves[i]!;
        lf.phase += dt * 1.9;
        lf.y -= dt * lf.speed;
        lf.x += dt * (0.34 + Math.sin(lf.phase) * 0.16);
        lf.z += dt * (0.26 + Math.cos(lf.phase * 0.85) * 0.14);

        if (lf.y <= 0.06) {
          lf.x = lf.originX;
          lf.y = lf.originY;
          lf.z = lf.originZ;
        }

        const fadeScale =
          lf.scale * Math.min(1, Math.max(0.01, (lf.y - 0.05) / 0.35));
        TMP_POS.set(lf.x, lf.y, lf.z);
        TMP_EULER.set(
          Math.sin(lf.phase * 1.3) * 0.55,
          lf.phase * 0.7,
          Math.cos(lf.phase) * 0.48,
        );
        TMP_QUAT.setFromEuler(TMP_EULER);
        TMP_SCALE.setScalar(fadeScale);
        TMP_MAT4.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
        this.leafMesh.setMatrixAt(i, TMP_MAT4);
      }
      this.leafMesh.instanceMatrix.needsUpdate = true;
    }
  }

  // -------------------------------------------------------------------------
  // Pond Ducks: SWIM -> FLOAT_DRIFT -> DABBLE_DIP -> PREEN -> SWIM
  // -------------------------------------------------------------------------

  public getDuckStates(): DuckState[] {
    return this.ducks.map((d) => d.state);
  }

  private findDeepestPondPoint(pond: NaturalPond): { x: number; z: number } {
    if (pond.shape) {
      return { x: pond.shape.centerX, z: pond.shape.centerZ };
    }
    let bestX = (pond.cells[0]!.col + 0.5) * CELL_WORLD_SIZE;
    let bestZ = (pond.cells[0]!.row + 0.5) * CELL_WORLD_SIZE;
    let bestF = -1;
    for (const c of pond.cells) {
      const cx = (c.col + 0.5) * CELL_WORLD_SIZE;
      const cz = (c.row + 0.5) * CELL_WORLD_SIZE;
      const f = evaluatePondFieldForPond(pond, cx, cz);
      if (f > bestF) {
        bestF = f;
        bestX = cx;
        bestZ = cz;
      }
    }
    return { x: bestX, z: bestZ };
  }

  private samplePondInteriorPoint(
    pond: NaturalPond,
    avoidFrom: { x: number; z: number } | null,
    excludeDuck: DuckAgent | null,
    fallbackX: number,
    fallbackZ: number,
    minDistFromCurrent = 0.55,
  ): { x: number; z: number } {
    const rng = this.wildlifeRng;
    let bestX = fallbackX;
    let bestZ = fallbackZ;
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < 28; attempt += 1) {
      const cell = pond.cells[Math.floor(rng() * pond.cells.length)]!;
      const tx = (cell.col + 0.18 + rng() * 0.64) * CELL_WORLD_SIZE;
      const tz = (cell.row + 0.18 + rng() * 0.64) * CELL_WORLD_SIZE;
      const field = evaluatePondFieldForPond(pond, tx, tz);
      if (field < 0.6) continue;

      if (excludeDuck) {
        const travel = Math.hypot(tx - excludeDuck.x, tz - excludeDuck.z);
        if (travel < minDistFromCurrent && attempt < 18) continue;
        // Verify segment stays inside the pond basin (>= 0.56)
        const steps = Math.max(2, Math.ceil(travel / 0.45));
        let segOk = true;
        for (let s = 1; s < steps; s += 1) {
          const frac = s / steps;
          if (
            evaluatePondFieldForPond(
              pond,
              excludeDuck.x + (tx - excludeDuck.x) * frac,
              excludeDuck.z + (tz - excludeDuck.z) * frac,
            ) < 0.56
          ) {
            segOk = false;
            break;
          }
        }
        if (!segOk) continue;
      }

      let score = Math.min(field, 1.35) * 0.6 + rng() * 0.45;
      // Sibling spacing preference
      for (const other of this.ducks) {
        if (other === excludeDuck || other.pond.id !== pond.id) continue;
        const sep = Math.hypot(tx - other.x, tz - other.z);
        if (sep < 0.72) score -= (0.72 - sep) * 4.5;
      }
      // Prefer far side from nearby shoreline villager / pond filler
      if (avoidFrom) {
        score += Math.hypot(tx - avoidFrom.x, tz - avoidFrom.z) * 1.4;
      } else {
        const nearV = this.isNearVillager(tx, tz, 2.2);
        if (nearV) score -= (2.2 - Math.hypot(tx - nearV.x, tz - nearV.z)) * 2.0;
      }

      if (score > bestScore) {
        bestScore = score;
        bestX = tx;
        bestZ = tz;
      }
    }

    return { x: bestX, z: bestZ };
  }

  private spawnDuckForSlot(
    pond: NaturalPond,
    pIdx: number,
    slotIndex: number,
    safe: { readonly x: number; readonly z: number },
  ): DuckAgent {
    const rng = this.wildlifeRng;
    const isMallard = slotIndex % 2 === 0;
    const mesh = this.assets.instantiate(
      isMallard ? 'wildlife_duck_mallard' : 'wildlife_duck_hen',
    );
    mesh.rotation.order = 'YXZ';
    routeWildlifeMeshToDynamicShadow(mesh);
    this.group.add(mesh);

    const spawn = this.samplePondInteriorPoint(pond, null, null, safe.x, safe.z, 0);
    const heading = rng() * Math.PI * 2;
    const initialState: DuckState =
      slotIndex === 0 ? 'SWIM' : slotIndex === 1 ? 'FLOAT_DRIFT' : 'PREEN';
    const agent: DuckAgent = {
      key: `${pond.id}:${slotIndex}`,
      mesh,
      rig: {
        body: capturePart(mesh, 'Body'),
        head: capturePart(mesh, 'Head'),
        wingL: capturePart(mesh, 'Wing_L'),
        wingR: capturePart(mesh, 'Wing_R'),
      },
      pond,
      safeX: safe.x,
      safeZ: safe.z,
      seed: rng() * 100 + pIdx * 13 + slotIndex * 7,
      state: initialState,
      stateTime: 0,
      stateDuration:
        initialState === 'SWIM'
          ? 4.0 + rng() * 3.5
          : initialState === 'FLOAT_DRIFT'
            ? 1.8 + rng() * 2.0
            : 1.8 + rng() * 1.0,
      x: spawn.x,
      z: spawn.z,
      targetX: spawn.x,
      targetZ: spawn.z,
      heading,
      yawRate: 0,
      speed: initialState === 'SWIM' ? 0.36 : 0.04,
      baseCruiseSpeed: 0.44 + rng() * 0.14,
      wakeTimer: rng() * 0.7,
      dabbleRippleSpawned: false,
      dabbleSecondRippleSpawned: false,
      preenSide: rng() < 0.5 ? 1 : -1,
      preenFlutterAt: 0.65 + rng() * 0.8,
      driftLookTarget: 0,
      driftLookTimer: 0.8 + rng() * 1.2,
      pitch: 0,
      roll: 0,
      headPitch: 0,
      headYaw: 0,
      headRoll: 0,
      wingRuffle: 0,
      sinkOffset: 0,
    };

    const firstGoal = this.samplePondInteriorPoint(pond, null, agent, safe.x, safe.z, 0.55);
    agent.targetX = firstGoal.x;
    agent.targetZ = firstGoal.z;
    mesh.position.set(agent.x, WATER_SURFACE_Y - 0.004, agent.z);
    mesh.rotation.set(0, agent.heading, 0);
    return agent;
  }

  private buildDucks(state: TownState): void {
    for (let pIdx = 0; pIdx < state.ponds.length; pIdx += 1) {
      const pond = state.ponds[pIdx]!;
      if (pond.cells.length === 0) continue;

      const safe = this.findDeepestPondPoint(pond);
      const duckCount = POND_SIZE_SPECS[inferPondSize(pond)].duckCount;
      for (let d = 0; d < duckCount; d += 1) {
        this.ducks.push(this.spawnDuckForSlot(pond, pIdx, d, safe));
      }
    }
  }

  private syncDucks(state: TownState): void {
    const activePondsById = new Map<string, NaturalPond>();
    for (const pond of state.ponds) {
      if (pond.cells.length > 0) {
        activePondsById.set(pond.id, pond);
      }
    }

    const keptByKey = new Map<string, DuckAgent>();
    for (const d of this.ducks) {
      const latestPond = activePondsById.get(d.pond.id);
      if (!latestPond) {
        this.group.remove(d.mesh);
        continue;
      }
      d.pond = latestPond;
      if (evaluatePondFieldForPond(latestPond, d.safeX, d.safeZ) < 0.6) {
        const safe = this.findDeepestPondPoint(latestPond);
        d.safeX = safe.x;
        d.safeZ = safe.z;
      }
      keptByKey.set(d.key, d);
    }

    const nextDucks: DuckAgent[] = [];
    for (let pIdx = 0; pIdx < state.ponds.length; pIdx += 1) {
      const pond = state.ponds[pIdx]!;
      if (pond.cells.length === 0) continue;
      const duckCount = POND_SIZE_SPECS[inferPondSize(pond)].duckCount;
      let safe: { readonly x: number; readonly z: number } | null = null;
      for (let d = 0; d < duckCount; d += 1) {
        const key = `${pond.id}:${d}`;
        const existing = keptByKey.get(key);
        if (existing) {
          nextDucks.push(existing);
        } else {
          if (!safe) safe = this.findDeepestPondPoint(pond);
          nextDucks.push(this.spawnDuckForSlot(pond, pIdx, d, safe));
        }
      }
    }

    this.ducks = nextDucks;
  }

  private enterDuckSwim(d: DuckAgent, avoidFrom: { x: number; z: number } | null): void {
    const rng = this.wildlifeRng;
    const goal = this.samplePondInteriorPoint(
      d.pond,
      avoidFrom,
      d,
      d.safeX,
      d.safeZ,
      avoidFrom ? 0.8 : 0.55,
    );
    d.state = 'SWIM';
    d.stateTime = 0;
    d.stateDuration = 3.5 + rng() * 4.5;
    d.targetX = goal.x;
    d.targetZ = goal.z;
  }

  private enterDuckDrift(d: DuckAgent): void {
    const rng = this.wildlifeRng;
    d.state = 'FLOAT_DRIFT';
    d.stateTime = 0;
    d.stateDuration = 1.8 + rng() * 2.2;
    d.driftLookTarget = (rng() - 0.5) * 0.7;
    d.driftLookTimer = 0.7 + rng() * 1.1;
  }

  private enterDuckDabble(d: DuckAgent): void {
    const rng = this.wildlifeRng;
    d.state = 'DABBLE_DIP';
    d.stateTime = 0;
    // Hold dipped 0.9-1.5s; recovery + head shake adds 0.65s after stateDuration
    d.stateDuration = 0.9 + rng() * 0.6;
    d.dabbleRippleSpawned = false;
    d.dabbleSecondRippleSpawned = false;
  }

  private enterDuckPreen(d: DuckAgent): void {
    const rng = this.wildlifeRng;
    d.state = 'PREEN';
    d.stateTime = 0;
    d.stateDuration = 1.6 + rng() * 1.2;
    d.preenSide = rng() < 0.5 ? 1 : -1;
    d.preenFlutterAt = 0.55 + rng() * Math.max(0.35, d.stateDuration - 1.0);
  }

  private updateDucks(dt: number, elapsedSec: number): void {
    const rng = this.wildlifeRng;
    const duckShadowList: { x: number; z: number }[] = [];

    for (const d of this.ducks) {
      d.stateTime += dt;

      const pondBeingFilled = d.pond.clearingJob !== null;
      const avoidRadius = pondBeingFilled ? 2.5 : 2.0;
      const nearVillager = this.isNearVillager(d.x, d.z, avoidRadius);

      // Calmly paddle away if a villager steps close to the bank or fills the pond
      if (nearVillager && d.state !== 'SWIM') {
        const distV = Math.hypot(d.x - nearVillager.x, d.z - nearVillager.z);
        if (distV < (pondBeingFilled ? 2.3 : 1.75)) {
          this.enterDuckSwim(d, nearVillager);
        }
      }

      let targetSpeed = 0;
      let targetPitch = 0;
      let targetRoll = 0;
      let targetHeadPitch = 0;
      let targetHeadYaw = 0;
      let targetHeadRoll = 0;
      let targetWingRuffle = 0;
      let targetSink = 0;
      let steeringX = 0;
      let steeringZ = 0;
      let wantsSteer = false;

      if (d.state === 'SWIM') {
        if (
          nearVillager &&
          Math.hypot(d.targetX - nearVillager.x, d.targetZ - nearVillager.z) < avoidRadius
        ) {
          const farGoal = this.samplePondInteriorPoint(
            d.pond,
            nearVillager,
            d,
            d.safeX,
            d.safeZ,
            0.55,
          );
          d.targetX = farGoal.x;
          d.targetZ = farGoal.z;
        }
        const toGoalX = d.targetX - d.x;
        const toGoalZ = d.targetZ - d.z;
        const distGoal = Math.hypot(toGoalX, toGoalZ);

        if (distGoal < 0.28 || d.stateTime >= d.stateDuration) {
          if (nearVillager) {
            this.enterDuckSwim(d, nearVillager);
          } else {
            const roll = rng();
            if (roll < 0.52) this.enterDuckDrift(d);
            else if (roll < 0.8) this.enterDuckDabble(d);
            else this.enterDuckPreen(d);
          }
        } else {
          wantsSteer = true;
          steeringX = toGoalX / distGoal;
          steeringZ = toGoalZ / distGoal;
          targetSpeed = nearVillager ? d.baseCruiseSpeed * 1.42 : d.baseCruiseSpeed;
          // Gentle arrival slowdown
          if (distGoal < 0.75) {
            targetSpeed *= Math.max(0.35, distGoal / 0.75);
          }

          // Smooth sibling duck separation (minSep ~ 0.62u)
          for (const other of this.ducks) {
            if (other === d || other.pond.id !== d.pond.id) continue;
            const sdx = d.x - other.x;
            const sdz = d.z - other.z;
            const sDist = Math.hypot(sdx, sdz);
            if (sDist > 1e-4 && sDist < 0.62) {
              const push = ((0.62 - sDist) / 0.62) * 1.55;
              steeringX += (sdx / sDist) * push;
              steeringZ += (sdz / sDist) * push;
            }
          }

          // Calm avoidance of shoreline villagers / pond-filling workers
          if (nearVillager) {
            const vdx = d.x - nearVillager.x;
            const vdz = d.z - nearVillager.z;
            const vDist = Math.max(0.05, Math.hypot(vdx, vdz));
            const away = ((avoidRadius - vDist) / avoidRadius) * 2.1;
            steeringX += (vdx / vDist) * away;
            steeringZ += (vdz / vDist) * away;
          }

          // Lookahead pond-bank avoidance using pond field gradient
          const lookX = d.x + Math.sin(d.heading) * 0.52;
          const lookZ = d.z + Math.cos(d.heading) * 0.52;
          if (evaluatePondFieldForPond(d.pond, lookX, lookZ) < 0.6) {
            const eps = 0.24;
            const gx =
              evaluatePondFieldForPond(d.pond, d.x + eps, d.z) -
              evaluatePondFieldForPond(d.pond, d.x - eps, d.z);
            const gz =
              evaluatePondFieldForPond(d.pond, d.x, d.z + eps) -
              evaluatePondFieldForPond(d.pond, d.x, d.z - eps);
            const gLen = Math.hypot(gx, gz);
            if (gLen > 1e-4) {
              steeringX += (gx / gLen) * 1.9;
              steeringZ += (gz / gLen) * 1.9;
            } else {
              steeringX += d.safeX - d.x;
              steeringZ += d.safeZ - d.z;
            }
          }

          targetPitch = Math.sin(elapsedSec * 4.4 + d.seed) * 0.03;
          targetRoll =
            Math.sin(elapsedSec * 5.2 + d.seed) * 0.032 -
            Math.max(-0.14, Math.min(0.14, d.yawRate * 0.08));
          targetHeadPitch = Math.sin(elapsedSec * 5.2 + d.seed) * 0.05;
          targetHeadYaw = Math.max(-0.35, Math.min(0.35, d.yawRate * 0.22));
        }
      } else if (d.state === 'FLOAT_DRIFT') {
        targetSpeed = 0.025;
        d.driftLookTimer -= dt;
        if (d.driftLookTimer <= 0) {
          d.driftLookTarget = (rng() - 0.5) * 1.05;
          d.driftLookTimer = 0.75 + rng() * 1.25;
        }
        targetHeadYaw = d.driftLookTarget;
        targetHeadPitch = Math.sin(elapsedSec * 1.8 + d.seed) * 0.05;
        targetRoll = Math.sin(elapsedSec * 2.1 + d.seed) * 0.028;

        if (d.stateTime >= d.stateDuration) {
          const roll = rng();
          if (roll < 0.36) this.enterDuckDabble(d);
          else if (roll < 0.62) this.enterDuckPreen(d);
          else this.enterDuckSwim(d, nearVillager);
        }
      } else if (d.state === 'DABBLE_DIP') {
        targetSpeed = 0;
        const holdDur = d.stateDuration;
        const recoveryDur = 0.65;

        if (d.stateTime < holdDur) {
          // Smoothly tip body forward (+0.58..+0.62 rad) & dip articulated Head into water
          const dipWave = Math.sin(d.stateTime * 11.5 + d.seed);
          targetPitch = (d.rig.head ? 0.57 : 0.62) + dipWave * 0.045;
          targetHeadPitch = 0.62 + dipWave * 0.09;
          targetRoll = Math.sin(d.stateTime * 7.5 + d.seed) * 0.05;
          targetSink = -0.022;

          if (!d.dabbleRippleSpawned && d.stateTime >= 0.16) {
            d.dabbleRippleSpawned = true;
            const billX = d.x + Math.sin(d.heading) * 0.24;
            const billZ = d.z + Math.cos(d.heading) * 0.24;
            this.pondWater.spawnWake(billX, billZ, 0.45, 1.4);
          }
          if (!d.dabbleSecondRippleSpawned && d.stateTime >= holdDur * 0.62) {
            d.dabbleSecondRippleSpawned = true;
            const billX = d.x + Math.sin(d.heading) * 0.22;
            const billZ = d.z + Math.cos(d.heading) * 0.22;
            this.pondWater.spawnWake(billX, billZ, 0.42, 1.3);
          }
        } else {
          // Pop smoothly upright with a brisk little water-shedding head shake!
          const tRec = d.stateTime - holdDur;
          targetPitch = -0.04 * Math.max(0, 1 - tRec / 0.35);
          targetHeadPitch = -0.06 * Math.max(0, 1 - tRec / 0.4);
          if (tRec > 0.14 && tRec < 0.56) {
            const sFrac = (tRec - 0.14) / 0.42;
            const shakeEnv = Math.sin(sFrac * Math.PI);
            targetHeadYaw = Math.sin(sFrac * Math.PI * 5.0) * 0.44 * shakeEnv;
            targetHeadRoll = Math.cos(sFrac * Math.PI * 5.0) * 0.24 * shakeEnv;
            targetWingRuffle = 0.22 * shakeEnv;
          }
          if (tRec >= recoveryDur) {
            if (rng() < 0.38) this.enterDuckPreen(d);
            else if (rng() < 0.65) this.enterDuckDrift(d);
            else this.enterDuckSwim(d, nearVillager);
          }
        }
      } else {
        // PREEN: turn head back toward shoulder with quick feather tucks + wing flutter
        targetSpeed = 0;
        const tuck = Math.sin(d.stateTime * 8.6 + d.seed);
        targetHeadYaw = d.preenSide * (1.08 + tuck * 0.12);
        targetHeadPitch = 0.35 + Math.max(0, tuck) * 0.16;
        targetHeadRoll = -d.preenSide * 0.14;
        targetRoll = -d.preenSide * 0.065 + tuck * 0.02;
        if (!d.rig.head) {
          targetPitch = 0.06 + tuck * 0.04;
        }

        const dtFlutter = d.stateTime - d.preenFlutterAt;
        if (dtFlutter >= 0 && dtFlutter <= 0.42) {
          const fFrac = dtFlutter / 0.42;
          targetWingRuffle =
            Math.abs(Math.sin(fFrac * Math.PI * 3.0)) * Math.sin(fFrac * Math.PI);
        }

        if (d.stateTime >= d.stateDuration) {
          if (rng() < 0.68) this.enterDuckSwim(d, nearVillager);
          else this.enterDuckDrift(d);
        }
      }

      // Smooth heading & speed kinematics
      if (wantsSteer && steeringX * steeringX + steeringZ * steeringZ > 1e-6) {
        const desiredHeading = Math.atan2(steeringX, steeringZ);
        const diff = wrapAngle(desiredHeading - d.heading);
        const targetYawRate = Math.max(-2.1, Math.min(2.1, diff * 2.6));
        d.yawRate += (targetYawRate - d.yawRate) * expAlpha(5.2, dt);
        d.heading = wrapAngle(d.heading + d.yawRate * dt);
      } else {
        d.yawRate += (0 - d.yawRate) * expAlpha(4.5, dt);
        d.heading = wrapAngle(d.heading + d.yawRate * dt * 0.35);
      }

      const speedRate = targetSpeed > d.speed ? 2.8 : 2.1;
      d.speed += (targetSpeed - d.speed) * expAlpha(speedRate, dt);

      // Gentle sibling separation drift even while idling if overlapping
      let sepVx = 0;
      let sepVz = 0;
      for (const other of this.ducks) {
        if (other === d || other.pond.id !== d.pond.id) continue;
        const sdx = d.x - other.x;
        const sdz = d.z - other.z;
        const sDist = Math.hypot(sdx, sdz);
        if (sDist > 1e-4 && sDist < 0.56) {
          const push = ((0.56 - sDist) / 0.56) * 0.25;
          sepVx += (sdx / sDist) * push;
          sepVz += (sdz / sDist) * push;
        }
      }

      const nextX = d.x + (Math.sin(d.heading) * d.speed + sepVx) * dt;
      const nextZ = d.z + (Math.cos(d.heading) * d.speed + sepVz) * dt;
      const curField = evaluatePondFieldForPond(d.pond, d.x, d.z);
      const nextField = evaluatePondFieldForPond(d.pond, nextX, nextZ);

      if (nextField >= 0.58 || nextField >= curField) {
        d.x = nextX;
        d.z = nextZ;
      } else {
        // Gently slide back inward if approaching the pond rim
        const inX = d.safeX - d.x;
        const inZ = d.safeZ - d.z;
        const inLen = Math.max(1e-4, Math.hypot(inX, inZ));
        d.x += (inX / inLen) * Math.max(0.06, d.speed * 0.45) * dt;
        d.z += (inZ / inLen) * Math.max(0.06, d.speed * 0.45) * dt;
        if (d.state === 'SWIM') {
          const fresh = this.samplePondInteriorPoint(
            d.pond,
            nearVillager,
            d,
            d.safeX,
            d.safeZ,
            0.45,
          );
          d.targetX = fresh.x;
          d.targetZ = fresh.z;
        }
      }

      // Exponentially smooth ALL duck animation channels (zero 1-frame snaps)
      d.pitch += (targetPitch - d.pitch) * expAlpha(7.5, dt);
      d.roll += (targetRoll - d.roll) * expAlpha(7.0, dt);
      d.headPitch += (targetHeadPitch - d.headPitch) * expAlpha(10.5, dt);
      d.headYaw += (targetHeadYaw - d.headYaw) * expAlpha(9.5, dt);
      d.headRoll += (targetHeadRoll - d.headRoll) * expAlpha(11.0, dt);
      d.wingRuffle += (targetWingRuffle - d.wingRuffle) * expAlpha(14.0, dt);
      d.sinkOffset += (targetSink - d.sinkOffset) * expAlpha(8.0, dt);

      const buoyancyBob =
        Math.sin(elapsedSec * 2.8 + d.seed) * (0.009 + Math.min(0.006, d.speed * 0.012));
      d.mesh.position.set(d.x, WATER_SURFACE_Y - 0.004 + buoyancyBob + d.sinkOffset, d.z);
      d.mesh.rotation.set(d.pitch, d.heading, d.roll);

      applyPartEulerOffset(d.rig.head, d.headPitch, d.headYaw, d.headRoll, 0, 'YXZ');
      const ruff = d.wingRuffle;
      const preenBoostL = d.state === 'PREEN' && d.preenSide === 1 ? 1.25 : 1.0;
      const preenBoostR = d.state === 'PREEN' && d.preenSide === -1 ? 1.25 : 1.0;
      applyPartEulerOffset(
        d.rig.wingL,
        0.22 * ruff * preenBoostL,
        -0.24 * ruff * preenBoostL,
        0.28 * ruff * preenBoostL,
      );
      applyPartEulerOffset(
        d.rig.wingR,
        0.22 * ruff * preenBoostR,
        0.24 * ruff * preenBoostR,
        -0.28 * ruff * preenBoostR,
      );

      duckShadowList.push({ x: d.x, z: d.z });

      // Spawn trailing swim wakes ONLY while moving (speed > 0.14)
      if (d.speed > 0.14) {
        d.wakeTimer += dt * (0.75 + d.speed * 0.9);
        if (d.wakeTimer >= 1.0) {
          d.wakeTimer = 0;
          const tailX = d.x - Math.sin(d.heading) * 0.18;
          const tailZ = d.z - Math.cos(d.heading) * 0.18;
          this.pondWater.spawnWake(tailX, tailZ, 0.72, 2.0);
        }
      } else {
        d.wakeTimer = Math.min(d.wakeTimer, 0.55);
      }
    }
    this.pondWater.setDuckPositions(duckShadowList);
  }

  // -------------------------------------------------------------------------
  // Woodland Deer: GRAZE -> ALERT_LOOK -> SLOW_WALK -> STARTLE_TROT
  // -------------------------------------------------------------------------

  public getDeerStates(): DeerState[] {
    return this.deer.map((d) => d.state);
  }

  private pickDeerGladeSpots(
    state: TownState,
    bounds: MicroBounds,
    neededCount: number,
    existingHomes: readonly { readonly x: number; readonly z: number }[],
  ): { x: number; z: number }[] {
    if (neededCount <= 0 || this.openMeadowCells.length === 0) return [];

    // Score open meadow glade candidates near wild trees and forest-rim borders
    const scored: { row: number; col: number; score: number }[] = [];
    for (const cell of this.openMeadowCells) {
      const openNeighbors = this.countOpenNeighbors(cell.row, cell.col);
      if (openNeighbors < 3) continue;

      const cx = (cell.col + 0.5) * CELL_WORLD_SIZE;
      const cz = (cell.row + 0.5) * CELL_WORLD_SIZE;
      let score = (openNeighbors / 8) * 1.4;

      // Scenic proximity to NW/NE forest rim border (0.5-4.0u inside the clearing)
      const distFromNorthRim = (cell.row - bounds.grassMinMicroRow) * CELL_WORLD_SIZE;
      const distFromWestRim = (cell.col - bounds.grassMinMicroCol) * CELL_WORLD_SIZE;
      const rimDist = Math.min(distFromNorthRim, distFromWestRim);
      if (rimDist >= 0.5 && rimDist <= 4.0) {
        score += 2.35;
      } else if (rimDist < 0.5) {
        score += 1.2;
      }

      // Scenic proximity to wild tree groves (2×2 = 1.0u center)
      let nearTrees = 0;
      for (const tree of state.wildTrees) {
        const d = Math.hypot(
          (tree.microCol + 1.0) * CELL_WORLD_SIZE - cx,
          (tree.microRow + 1.0) * CELL_WORLD_SIZE - cz,
        );
        if (d >= 1.6 && d <= 5.5) nearTrees += 1;
      }
      score += Math.min(3, nearTrees) * 1.65;

      // Prefer calm glades slightly away from dense town buildings
      let minBldDist = 12;
      for (const tile of state.tiles) {
        const b = tile.building;
        if (!b) continue;
        const bx = (b.microCol + buildingFootprintWidth(b) * 0.5) * CELL_WORLD_SIZE;
        const bz = (b.microRow + buildingFootprintHeight(b) * 0.5) * CELL_WORLD_SIZE;
        const bd = Math.hypot(bx - cx, bz - cz);
        if (bd < minBldDist) minBldDist = bd;
      }
      if (minBldDist >= 4.0) score += 0.9;
      else if (minBldDist < 2.2) score -= 1.2;

      score += deterministicUnit(cell.col, cell.row, 733) * 0.65;
      scored.push({ row: cell.row, col: cell.col, score });
    }

    scored.sort((a, b) => b.score - a.score);

    const chosen: { x: number; z: number }[] = [];
    const minSpacing = 7.0;
    const isTooClose = (x: number, z: number): boolean =>
      existingHomes.some((p) => Math.hypot(p.x - x, p.z - z) < minSpacing) ||
      chosen.some((p) => Math.hypot(p.x - x, p.z - z) < minSpacing);

    for (const cand of scored) {
      if (chosen.length >= neededCount) break;
      const x = (cand.col + 0.5) * CELL_WORLD_SIZE;
      const z = (cand.row + 0.5) * CELL_WORLD_SIZE;
      if (isTooClose(x, z)) continue;
      chosen.push({ x, z });
    }

    // Fallback if meadow is heavily developed and fewer than neededCount had >= 3 neighbors
    if (chosen.length < neededCount) {
      for (const cell of this.openMeadowCells) {
        if (chosen.length >= neededCount) break;
        const x = (cell.col + 0.5) * CELL_WORLD_SIZE;
        const z = (cell.row + 0.5) * CELL_WORLD_SIZE;
        if (isTooClose(x, z)) continue;
        chosen.push({ x, z });
      }
    }
    return chosen;
  }

  private spawnDeerAtSlot(
    state: TownState,
    bounds: MicroBounds,
    spot: { readonly x: number; readonly z: number },
    slotIndex: number,
  ): DeerAgent {
    if (!this.deerShadowGeo) {
      this.deerShadowGeo = new THREE.PlaneGeometry(0.95, 1.25);
      this.deerShadowGeo.rotateX(-Math.PI * 0.5);
    }
    const rng = this.wildlifeRng;
    const wy = evaluateTerrainElevation(state.ponds, spot.x, spot.z, bounds);
    const mesh = this.assets.instantiate('wildlife_deer');
    mesh.rotation.order = 'YXZ';
    routeWildlifeMeshToDynamicShadow(mesh);
    const heading =
      deterministicUnit(Math.floor(spot.x), Math.floor(spot.z), 743 + slotIndex) * Math.PI * 2;
    mesh.position.set(spot.x, wy, spot.z);
    mesh.rotation.set(0, heading, 0);
    this.group.add(mesh);

    const shadowMat = new THREE.ShaderMaterial({
      name: 'DeerSoftShadow',
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: { uOpacity: { value: 0.32 } },
      vertexShader: BIRD_SHADOW_VERTEX_SHADER,
      fragmentShader: BIRD_SHADOW_FRAGMENT_SHADER,
    });
    const shadow = new THREE.Mesh(this.deerShadowGeo, shadowMat);
    shadow.renderOrder = 4;
    shadow.frustumCulled = false;
    shadow.position.set(spot.x, wy + 0.022, spot.z);
    this.group.add(shadow);

    const initialState: DeerState = slotIndex % 2 === 0 ? 'GRAZE' : 'ALERT_LOOK';
    return {
      mesh,
      rig: {
        body: capturePart(mesh, 'Body'),
        headNeck: capturePart(mesh, 'HeadNeck') ?? capturePart(mesh, 'Head'),
        legFL: capturePart(mesh, 'Leg_FL'),
        legFR: capturePart(mesh, 'Leg_FR'),
        legBL: capturePart(mesh, 'Leg_BL'),
        legBR: capturePart(mesh, 'Leg_BR'),
      },
      shadow,
      shadowMat,
      homeX: spot.x,
      homeZ: spot.z,
      seed: rng() * 100 + slotIndex * 19,
      state: initialState,
      stateTime: rng() * 1.4,
      stateDuration: initialState === 'GRAZE' ? 3.5 + rng() * 3.0 : 2.0 + rng() * 1.5,
      x: spot.x,
      z: spot.z,
      targetX: spot.x,
      targetZ: spot.z,
      heading,
      speed: 0,
      gaitPhase: rng() * Math.PI * 2,
      scanYawTarget: 0,
      scanTimer: 0.8 + rng() * 0.8,
      lastThreatX: spot.x,
      lastThreatZ: spot.z,
      hasThreatMemory: false,
      startleCooldown: 0,
      headPitch: initialState === 'GRAZE' ? 0.65 : -0.04,
      headYaw: 0,
      bodyPitch: 0,
      bodyRoll: 0,
      bodyBob: 0,
      legFL: 0,
      legFR: 0,
      legBL: 0,
      legBR: 0,
    };
  }

  private buildDeer(state: TownState, bounds: MicroBounds): void {
    if (this.openMeadowCells.length === 0) return;

    const grassWorldSpan = (bounds.grassMaxMicroCol - bounds.grassMinMicroCol + 1) * CELL_WORLD_SIZE;
    const desiredCount = grassWorldSpan >= 35 ? 3 : 2;
    const chosen = this.pickDeerGladeSpots(state, bounds, desiredCount, []);
    for (let i = 0; i < chosen.length; i += 1) {
      this.deer.push(this.spawnDeerAtSlot(state, bounds, chosen[i]!, i));
    }
  }

  private syncDeer(state: TownState, bounds: MicroBounds): void {
    const grassWorldSpan = (bounds.grassMaxMicroCol - bounds.grassMinMicroCol + 1) * CELL_WORLD_SIZE;
    const desiredCount = grassWorldSpan >= 35 ? 3 : 2;

    while (this.deer.length > desiredCount) {
      const removed = this.deer.pop()!;
      this.group.remove(removed.mesh);
      this.group.remove(removed.shadow);
      removed.shadowMat.dispose();
    }

    for (const d of this.deer) {
      if (!this.isMeadowPointSafe(d.homeX, d.homeZ)) {
        const safeHome = this.findNearestSafeMeadowPoint(d.homeX, d.homeZ);
        if (safeHome) {
          d.homeX = safeHome.x;
          d.homeZ = safeHome.z;
        }
      }
      if (!this.isMeadowPointSafe(d.x, d.z)) {
        this.enterDeerStartle(d, { x: d.x, z: d.z });
      }
    }

    const missing = desiredCount - this.deer.length;
    if (missing > 0 && this.openMeadowCells.length > 0) {
      const existingHomes = this.deer.map((d) => ({ x: d.homeX, z: d.homeZ }));
      const spots = this.pickDeerGladeSpots(state, bounds, missing, existingHomes);
      for (let k = 0; k < spots.length; k += 1) {
        this.deer.push(this.spawnDeerAtSlot(state, bounds, spots[k]!, this.deer.length));
      }
    }
  }

  private pickDeerWalkTarget(
    d: DeerAgent,
    minDist: number,
    maxDist: number,
    fleeFrom: { x: number; z: number } | null,
  ): { x: number; z: number } | null {
    const rng = this.wildlifeRng;
    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < 28; attempt += 1) {
      let angle: number;
      if (fleeFrom) {
        const awayAngle = Math.atan2(d.x - fleeFrom.x, d.z - fleeFrom.z);
        angle = awayAngle + (rng() - 0.5) * 1.65;
      } else {
        // Gently bias back toward home glade if deer drifted far
        const homeDist = Math.hypot(d.homeX - d.x, d.homeZ - d.z);
        if (homeDist > 7.5 && attempt < 12) {
          angle = Math.atan2(d.homeX - d.x, d.homeZ - d.z) + (rng() - 0.5) * 1.4;
        } else {
          angle = rng() * Math.PI * 2;
        }
      }

      const dist = minDist + rng() * (maxDist - minDist);
      const tx = d.x + Math.sin(angle) * dist;
      const tz = d.z + Math.cos(angle) * dist;
      if (!this.isMeadowSegmentSafe(d.x, d.z, tx, tz)) continue;

      let score = rng() * 0.6;
      if (fleeFrom) {
        score += Math.hypot(tx - fleeFrom.x, tz - fleeFrom.z) * 1.6;
      } else {
        score -= Math.hypot(tx - d.homeX, tz - d.homeZ) * 0.14;
      }

      // Avoid crowding other deer
      for (const other of this.deer) {
        if (other === d) continue;
        const sep = Math.hypot(tx - other.x, tz - other.z);
        if (sep < 2.2) score -= (2.2 - sep) * 3.0;
      }

      // Avoid picking a spot right on top of a villager
      const nearV = this.isNearVillager(tx, tz, 3.0);
      if (nearV) score -= 4.0;

      if (score > bestScore) {
        bestScore = score;
        best = { x: tx, z: tz };
      }
    }
    return best;
  }

  private enterDeerGraze(d: DeerAgent): void {
    const rng = this.wildlifeRng;
    d.state = 'GRAZE';
    d.stateTime = 0;
    d.stateDuration = 3.5 + rng() * 3.0;
  }

  private enterDeerAlert(d: DeerAgent, threat: { x: number; z: number } | null): void {
    const rng = this.wildlifeRng;
    d.state = 'ALERT_LOOK';
    d.stateTime = 0;
    d.stateDuration = 2.0 + rng() * 1.5;
    d.scanTimer = 0.7 + rng() * 0.9;
    if (threat) {
      d.lastThreatX = threat.x;
      d.lastThreatZ = threat.z;
      d.hasThreatMemory = true;
    } else {
      d.scanYawTarget = (rng() < 0.5 ? -1 : 1) * (0.32 + rng() * 0.32);
    }
  }

  private enterDeerWalk(d: DeerAgent): boolean {
    const target = this.pickDeerWalkTarget(d, 2.2, 5.5, null);
    if (!target) return false;
    d.state = 'SLOW_WALK';
    d.stateTime = 0;
    d.stateDuration = 7.5;
    d.targetX = target.x;
    d.targetZ = target.z;
    d.hasThreatMemory = false;
    return true;
  }

  private enterDeerStartle(d: DeerAgent, threat: { x: number; z: number }): void {
    d.lastThreatX = threat.x;
    d.lastThreatZ = threat.z;
    d.hasThreatMemory = true;
    if (!this.isMeadowPointSafe(d.x, d.z)) {
      const safeEscape =
        this.findNearestSafeMeadowPoint(d.x, d.z, 0.9) ??
        this.findNearestSafeMeadowPoint(d.x, d.z);
      if (safeEscape) {
        d.state = 'STARTLE_TROT';
        d.stateTime = 0;
        const dist = Math.hypot(safeEscape.x - d.x, safeEscape.z - d.z);
        d.stateDuration = Math.max(2.8, dist / 1.8 + 1.0);
        d.targetX = safeEscape.x;
        d.targetZ = safeEscape.z;
        d.startleCooldown = 0.6;
        return;
      }
    }
    const retreat =
      this.pickDeerWalkTarget(d, 4.0, 7.2, threat) ??
      this.pickDeerWalkTarget(d, 2.0, 4.0, threat);
    if (!retreat) {
      this.enterDeerAlert(d, threat);
      return;
    }
    d.state = 'STARTLE_TROT';
    d.stateTime = 0;
    d.stateDuration = 2.8;
    d.targetX = retreat.x;
    d.targetZ = retreat.z;
    d.startleCooldown = 0.6;
  }

  private updateDeer(dt: number, elapsedSec: number): void {
    if (this.deer.length === 0) return;
    const rng = this.wildlifeRng;
    const st = this.townState;
    const tb = this.townBounds ?? undefined;
    const chop = this.sharedUniforms.uChopImpact.value;
    const L = this.sharedUniforms.uLightDir.value;
    const daylight = this.sharedUniforms.uDaylight.value;

    for (const d of this.deer) {
      d.stateTime += dt;
      d.startleCooldown = Math.max(0, d.startleCooldown - dt);

      const currentlySafe = this.isMeadowPointSafe(d.x, d.z);
      const closeVillager = this.isNearVillager(d.x, d.z, 2.6);
      const alertVillager = closeVillager ?? this.isNearVillager(d.x, d.z, 5.5);
      const chopNear =
        chop.z > 0.05 && Math.hypot(chop.x - d.x, chop.y - d.z) < 5.0;

      if (!currentlySafe && d.state !== 'STARTLE_TROT') {
        this.enterDeerStartle(d, { x: d.x, z: d.z });
      } else if (d.state !== 'STARTLE_TROT' && d.startleCooldown <= 0 && (closeVillager || chopNear)) {
        this.enterDeerStartle(d, closeVillager ?? { x: chop.x, z: chop.y });
      }

      let targetSpeed = 0;
      let targetHeadPitch = 0;
      let targetHeadYaw = 0;
      let targetBodyPitchExtra = 0;
      let targetBodyRoll = 0;
      let targetBodyBob = 0;
      let targetLegFL = 0;
      let targetLegFR = 0;
      let targetLegBL = 0;
      let targetLegBR = 0;

      if (d.state === 'GRAZE') {
        const nibble = Math.sin(elapsedSec * 4.6 + d.seed) * 0.055;
        targetHeadPitch = 0.68 + nibble;
        targetHeadYaw = Math.sin(elapsedSec * 0.85 + d.seed) * 0.14;
        targetBodyBob = Math.sin(elapsedSec * 1.6 + d.seed) * 0.005;
        if (!d.rig.headNeck) {
          targetBodyPitchExtra = 0.14 + nibble * 0.25;
        }

        if (alertVillager && d.stateTime > 0.8) {
          this.enterDeerAlert(d, alertVillager);
        } else if (d.stateTime >= d.stateDuration) {
          if (rng() < 0.6 || !this.enterDeerWalk(d)) {
            this.enterDeerAlert(d, null);
          }
        }
      } else if (d.state === 'ALERT_LOOK') {
        targetHeadPitch = -0.06 + Math.sin(elapsedSec * 2.1 + d.seed) * 0.015;
        if (alertVillager) {
          const toV = Math.atan2(alertVillager.x - d.x, alertVillager.z - d.z);
          const rel = wrapAngle(toV - d.heading);
          targetHeadYaw = Math.max(-1.05, Math.min(1.05, rel));
        } else if (d.hasThreatMemory && d.stateTime < 1.35) {
          const toT = Math.atan2(d.lastThreatX - d.x, d.lastThreatZ - d.z);
          const rel = wrapAngle(toT - d.heading);
          targetHeadYaw = Math.max(-1.05, Math.min(1.05, rel));
        } else {
          d.scanTimer -= dt;
          if (d.scanTimer <= 0) {
            d.scanTimer = 0.75 + rng() * 0.85;
            d.scanYawTarget =
              Math.abs(d.scanYawTarget) > 0.25
                ? (rng() < 0.45 ? 0 : -Math.sign(d.scanYawTarget) * (0.38 + rng() * 0.26))
                : (rng() < 0.5 ? -1 : 1) * (0.38 + rng() * 0.28);
          }
          targetHeadYaw = d.scanYawTarget;
        }

        if (d.stateTime >= d.stateDuration) {
          d.hasThreatMemory = false;
          if (rng() < 0.52) {
            this.enterDeerGraze(d);
          } else if (!this.enterDeerWalk(d)) {
            this.enterDeerGraze(d);
          }
        }
      } else {
        // SLOW_WALK or STARTLE_TROT
        const isTrot = d.state === 'STARTLE_TROT';
        const dx = d.targetX - d.x;
        const dz = d.targetZ - d.z;
        const dist = Math.hypot(dx, dz);
        const arriveDist = isTrot ? 0.35 : 0.22;

        if (dist < arriveDist || d.stateTime >= d.stateDuration) {
          if (isTrot) {
            d.startleCooldown = 0.55;
            this.enterDeerAlert(
              d,
              d.hasThreatMemory ? { x: d.lastThreatX, z: d.lastThreatZ } : null,
            );
          } else if (rng() < 0.65) {
            this.enterDeerGraze(d);
          } else {
            this.enterDeerAlert(d, alertVillager);
          }
        } else {
          const desiredHeading = Math.atan2(dx, dz);
          const turnRate = isTrot ? 7.2 : 3.4;
          d.heading = lerpAngle(d.heading, desiredHeading, expAlpha(turnRate, dt));

          const maxSpeed = isTrot ? 2.75 : 1.05;
          const slowDown = dist < 0.85 ? Math.max(0.35, dist / 0.85) : 1.0;
          targetSpeed = maxSpeed * slowDown;

          const swingAmp = isTrot ? 0.74 : 0.46;
          const speedRatio = Math.min(1.2, d.speed / Math.max(0.25, maxSpeed));
          const swing = Math.sin(d.gaitPhase) * swingAmp * speedRatio;
          // Diagonal 4-leg gait: FL+BR paired opposite FR+BL
          targetLegFL = swing;
          targetLegBR = swing * 0.94;
          targetLegFR = -swing;
          targetLegBL = -swing * 0.94;

          targetBodyBob =
            Math.abs(Math.sin(d.gaitPhase)) * (isTrot ? 0.092 : 0.03) * speedRatio;
          if (isTrot) {
            targetHeadPitch = -0.14 + Math.cos(d.gaitPhase) * 0.05;
            targetBodyPitchExtra = Math.cos(d.gaitPhase) * 0.075 * speedRatio;
          } else {
            targetHeadPitch = 0.04 + Math.sin(d.gaitPhase * 2) * 0.045;
            targetHeadYaw = Math.max(-0.35, Math.min(0.35, wrapAngle(desiredHeading - d.heading)));
          }
          if (!d.rig.legFL) {
            targetBodyRoll = Math.sin(d.gaitPhase) * (isTrot ? 0.065 : 0.032) * speedRatio;
          }
        }
      }

      // Smooth forward motion with strict meadow safety check
      const accelRate = d.state === 'STARTLE_TROT' ? 8.5 : targetSpeed > d.speed ? 4.2 : 5.5;
      d.speed += (targetSpeed - d.speed) * expAlpha(accelRate, dt);
      if (d.speed > 0.015) {
        const nextX = d.x + Math.sin(d.heading) * d.speed * dt;
        const nextZ = d.z + Math.cos(d.heading) * d.speed * dt;
        if (this.isMeadowPointSafe(nextX, nextZ) || !currentlySafe) {
          d.x = nextX;
          d.z = nextZ;
          d.gaitPhase += dt * d.speed * (d.state === 'STARTLE_TROT' ? 4.2 : 4.5);
        } else {
          d.speed = 0;
          if (d.state === 'SLOW_WALK' || d.state === 'STARTLE_TROT') {
            this.enterDeerAlert(d, alertVillager);
          }
        }
      }

      // Grounding + subtle forward terrain slope pitch
      const gy = st ? evaluateTerrainElevation(st.ponds, d.x, d.z, tb) : 0;
      let terrainPitch = 0;
      if (st) {
        const fwdX = Math.sin(d.heading) * 0.42;
        const fwdZ = Math.cos(d.heading) * 0.42;
        const hAhead = evaluateTerrainElevation(st.ponds, d.x + fwdX, d.z + fwdZ, tb);
        const hBehind = evaluateTerrainElevation(st.ponds, d.x - fwdX, d.z - fwdZ, tb);
        terrainPitch = Math.max(-0.24, Math.min(0.24, -Math.atan2(hAhead - hBehind, 0.84) * 0.7));
      }

      // Exponentially damped spring channels
      d.headPitch += (targetHeadPitch - d.headPitch) * expAlpha(6.8, dt);
      d.headYaw += (targetHeadYaw - d.headYaw) * expAlpha(6.5, dt);
      d.bodyPitch += (terrainPitch + targetBodyPitchExtra - d.bodyPitch) * expAlpha(8.0, dt);
      d.bodyRoll += (targetBodyRoll - d.bodyRoll) * expAlpha(8.5, dt);
      d.bodyBob += (targetBodyBob - d.bodyBob) * expAlpha(12.0, dt);
      d.legFL += (targetLegFL - d.legFL) * expAlpha(14.0, dt);
      d.legFR += (targetLegFR - d.legFR) * expAlpha(14.0, dt);
      d.legBL += (targetLegBL - d.legBL) * expAlpha(14.0, dt);
      d.legBR += (targetLegBR - d.legBR) * expAlpha(14.0, dt);

      d.mesh.position.set(d.x, gy + d.bodyBob, d.z);
      d.mesh.rotation.set(d.bodyPitch, d.heading, d.bodyRoll);

      applyPartEulerOffset(d.rig.headNeck, d.headPitch, d.headYaw, 0, 0, 'YXZ');
      applyPartEulerOffset(d.rig.legFL, d.legFL, 0, 0);
      applyPartEulerOffset(d.rig.legFR, d.legFR, 0, 0);
      applyPartEulerOffset(d.rig.legBL, d.legBL, 0, 0);
      applyPartEulerOffset(d.rig.legBR, d.legBR, 0, 0);

      // Update soft ground contact shadow disc (contoured to terrain slope)
      const sx = d.x - L.x * 0.08;
      const sz = d.z - L.z * 0.08;
      const eps = 0.28;
      const dHx = (this.groundY(sx + eps, sz) - this.groundY(sx - eps, sz)) / (2 * eps);
      const dHz = (this.groundY(sx, sz + eps) - this.groundY(sx, sz - eps)) / (2 * eps);
      const slope = Math.hypot(dHx, dHz);
      const sy = this.groundY(sx, sz) + 0.022 + Math.min(0.05, slope * 0.08);
      d.shadow.position.set(sx, sy, sz);
      TMP_SHADOW_NORM.set(-dHx, 1, -dHz).normalize();
      TMP_SHADOW_TILT_QUAT.setFromUnitVectors(TMP_SHADOW_UP, TMP_SHADOW_NORM);
      TMP_SHADOW_YAW_QUAT.setFromAxisAngle(TMP_SHADOW_UP, d.heading);
      d.shadow.quaternion.copy(TMP_SHADOW_TILT_QUAT).multiply(TMP_SHADOW_YAW_QUAT);
      const boundSpread = 1 + d.bodyBob * 1.1;
      d.shadow.scale.set(boundSpread, 1, boundSpread);

      const slopeFade = 1 - smoothstep01(0.24, 0.72, slope);
      const pondField = st ? evaluateAllPondsField(st.ponds, sx, sz) : 0;
      const pondFade = 1 - smoothstep01(0.24, 0.52, pondField);
      let boundsFade = 1;
      if (this.townBounds) {
        const margin = Math.min(
          sx - this.townBounds.minMicroCol * CELL_WORLD_SIZE,
          (this.townBounds.maxMicroCol + 1) * CELL_WORLD_SIZE - sx,
          sz - this.townBounds.minMicroRow * CELL_WORLD_SIZE,
          (this.townBounds.maxMicroRow + 1) * CELL_WORLD_SIZE - sz,
        );
        boundsFade = smoothstep01(-0.2, 0.6, margin);
      }
      const shadowOpacity =
        Math.max(0, 0.34 - d.bodyBob * 0.65) *
        (0.35 + 0.65 * daylight) *
        slopeFade *
        pondFade *
        boundsFade;
      d.shadowMat.uniforms.uOpacity!.value = shadowOpacity;
      d.shadow.visible = shadowOpacity > 0.008;
    }
  }

  // -------------------------------------------------------------------------
  // Meadow Rabbits: NIBBLE -> PERK_LISTEN -> BOUND_HOP -> BUSH_BOLT
  // -------------------------------------------------------------------------

  public getRabbitStates(): RabbitState[] {
    return this.rabbits.map((r) => r.state);
  }

  private pickRabbitGladeSpots(
    state: TownState,
    bounds: MicroBounds,
    neededCount: number,
    existingHomes: readonly { readonly x: number; readonly z: number }[],
  ): { x: number; z: number }[] {
    if (neededCount <= 0 || this.openMeadowCells.length === 0) return [];

    const scored: { row: number; col: number; score: number }[] = [];
    for (const cell of this.openMeadowCells) {
      const openNeighbors = this.countOpenNeighbors(cell.row, cell.col);
      if (openNeighbors < 2) continue;

      const cx = (cell.col + 0.5) * CELL_WORLD_SIZE;
      const cz = (cell.row + 0.5) * CELL_WORLD_SIZE;
      let score = (openNeighbors / 8) * 1.2;

      // Near wild shrubs / brambles
      let nearShrub = 0;
      for (const obs of state.groundObstacles) {
        if (obs.kind !== 'BRAMBLES' && obs.kind !== 'DENSE_SHRUB') continue;
        const half = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize * 0.5;
        const d = Math.hypot(
          (obs.microCol + half) * CELL_WORLD_SIZE - cx,
          (obs.microRow + half) * CELL_WORLD_SIZE - cz,
        );
        if (d >= 1.2 && d <= 4.2) nearShrub += 1;
      }
      score += Math.min(2, nearShrub) * 2.1;

      // Near wild trees / woodland drifts (2×2 = 1.0u center)
      let nearTrees = 0;
      for (const tree of state.wildTrees) {
        const d = Math.hypot(
          (tree.microCol + 1.0) * CELL_WORLD_SIZE - cx,
          (tree.microRow + 1.0) * CELL_WORLD_SIZE - cz,
        );
        if (d >= 1.4 && d <= 4.6) nearTrees += 1;
      }
      score += Math.min(2, nearTrees) * 1.4;

      // Sunny outer meadow / wildflower border edges
      const edgeDist =
        Math.min(
          cell.row - bounds.grassMinMicroRow,
          bounds.grassMaxMicroRow - cell.row,
          cell.col - bounds.grassMinMicroCol,
          bounds.grassMaxMicroCol - cell.col,
        ) * CELL_WORLD_SIZE;
      if (edgeDist >= 0.5 && edgeDist <= 4.0) score += 1.35;

      // Spread out cleanly from deer spots
      if (this.deer.every((deer) => Math.hypot(deer.homeX - cx, deer.homeZ - cz) >= 3.2)) {
        score += 0.75;
      }

      score += deterministicUnit(cell.col, cell.row, 857) * 0.75;
      scored.push({ row: cell.row, col: cell.col, score });
    }

    scored.sort((a, b) => b.score - a.score);

    const chosen: { x: number; z: number }[] = [];
    const minSpacing = 4.5;
    const isTooClose = (x: number, z: number): boolean =>
      existingHomes.some((p) => Math.hypot(p.x - x, p.z - z) < minSpacing) ||
      chosen.some((p) => Math.hypot(p.x - x, p.z - z) < minSpacing);

    for (const cand of scored) {
      if (chosen.length >= neededCount) break;
      const x = (cand.col + 0.5) * CELL_WORLD_SIZE;
      const z = (cand.row + 0.5) * CELL_WORLD_SIZE;
      if (isTooClose(x, z)) continue;
      chosen.push({ x, z });
    }
    if (chosen.length < neededCount) {
      for (const cell of this.openMeadowCells) {
        if (chosen.length >= neededCount) break;
        const x = (cell.col + 0.5) * CELL_WORLD_SIZE;
        const z = (cell.row + 0.5) * CELL_WORLD_SIZE;
        if (isTooClose(x, z)) continue;
        chosen.push({ x, z });
      }
    }
    return chosen;
  }

  private spawnRabbitAtSlot(
    state: TownState,
    bounds: MicroBounds,
    spot: { readonly x: number; readonly z: number },
    slotIndex: number,
  ): RabbitAgent {
    const rng = this.wildlifeRng;
    const wy = evaluateTerrainElevation(state.ponds, spot.x, spot.z, bounds);
    const mesh = this.assets.instantiate('wildlife_rabbit');
    mesh.rotation.order = 'YXZ';
    routeWildlifeMeshToDynamicShadow(mesh);
    const baseScale = 0.94 + deterministicUnit(slotIndex, Math.floor(spot.x), 881) * 0.14;
    const heading = rng() * Math.PI * 2;
    mesh.position.set(spot.x, wy, spot.z);
    mesh.rotation.set(0, heading, 0);
    mesh.scale.setScalar(baseScale);
    this.group.add(mesh);

    const initialState: RabbitState = slotIndex % 2 === 0 ? 'NIBBLE' : 'PERK_LISTEN';
    return {
      mesh,
      rig: {
        body: capturePart(mesh, 'Body'),
        head: capturePart(mesh, 'Head'),
        earL: capturePart(mesh, 'Ear_L'),
        earR: capturePart(mesh, 'Ear_R'),
      },
      homeX: spot.x,
      homeZ: spot.z,
      baseScale,
      seed: rng() * 100 + slotIndex * 23,
      state: initialState,
      stateTime: rng() * 1.1,
      stateDuration: initialState === 'NIBBLE' ? 2.0 + rng() * 2.2 : 1.4 + rng() * 1.2,
      x: spot.x,
      z: spot.z,
      heading,
      goalX: spot.x,
      goalZ: spot.z,
      hopsRemaining: 0,
      hopPhase: 'PAUSE',
      hopTime: 0,
      hopDuration: 0.36,
      hopPauseDuration: 0.14,
      hopFromX: spot.x,
      hopFromZ: spot.z,
      hopToX: spot.x,
      hopToZ: spot.z,
      hopPeak: 0.24,
      startleCooldown: 0,
      earLSwivelTarget: 0,
      earRSwivelTarget: 0,
      earLTimer: 0.4 + rng() * 0.6,
      earRTimer: 0.5 + rng() * 0.6,
      earLTwitch: 0,
      earRTwitch: 0,
      lookYawTarget: 0,
      bodyPitch: 0,
      headPitch: initialState === 'NIBBLE' ? 0.26 : -0.06,
      headYaw: 0,
      earLPitch: initialState === 'NIBBLE' ? -0.3 : 0.1,
      earLYaw: 0,
      earLRoll: -0.1,
      earRPitch: initialState === 'NIBBLE' ? -0.3 : 0.1,
      earRYaw: 0,
      earRRoll: 0.1,
      scaleY: 1,
      scaleXZ: 1,
      hopArcY: 0,
    };
  }

  private buildRabbits(state: TownState, bounds: MicroBounds): void {
    if (this.openMeadowCells.length === 0) return;

    const grassWorldSpan = (bounds.grassMaxMicroCol - bounds.grassMinMicroCol + 1) * CELL_WORLD_SIZE;
    const desiredCount = grassWorldSpan >= 35 ? 4 : 3;
    const chosen = this.pickRabbitGladeSpots(state, bounds, desiredCount, []);
    for (let i = 0; i < chosen.length; i += 1) {
      this.rabbits.push(this.spawnRabbitAtSlot(state, bounds, chosen[i]!, i));
    }
  }

  private syncRabbits(state: TownState, bounds: MicroBounds): void {
    const grassWorldSpan = (bounds.grassMaxMicroCol - bounds.grassMinMicroCol + 1) * CELL_WORLD_SIZE;
    const desiredCount = grassWorldSpan >= 35 ? 4 : 3;

    while (this.rabbits.length > desiredCount) {
      const removed = this.rabbits.pop()!;
      this.group.remove(removed.mesh);
    }

    for (const r of this.rabbits) {
      if (!this.isMeadowPointSafe(r.homeX, r.homeZ)) {
        const safeHome = this.findNearestSafeMeadowPoint(r.homeX, r.homeZ);
        if (safeHome) {
          r.homeX = safeHome.x;
          r.homeZ = safeHome.z;
        }
      }
      if (!this.isMeadowPointSafe(r.x, r.z)) {
        this.enterRabbitBushBolt(r, { x: r.x, z: r.z });
      }
    }

    const missing = desiredCount - this.rabbits.length;
    if (missing > 0 && this.openMeadowCells.length > 0) {
      const existingHomes = this.rabbits.map((r) => ({ x: r.homeX, z: r.homeZ }));
      const spots = this.pickRabbitGladeSpots(state, bounds, missing, existingHomes);
      for (let k = 0; k < spots.length; k += 1) {
        this.rabbits.push(this.spawnRabbitAtSlot(state, bounds, spots[k]!, this.rabbits.length));
      }
    }
  }

  private enterRabbitNibble(r: RabbitAgent): void {
    const rng = this.wildlifeRng;
    r.state = 'NIBBLE';
    r.stateTime = 0;
    r.stateDuration = 2.0 + rng() * 2.2;
  }

  private enterRabbitPerk(r: RabbitAgent, soundFrom: { x: number; z: number } | null): void {
    const rng = this.wildlifeRng;
    r.state = 'PERK_LISTEN';
    r.stateTime = 0;
    r.stateDuration = 1.4 + rng() * 1.2;
    if (soundFrom) {
      const rel = wrapAngle(Math.atan2(soundFrom.x - r.x, soundFrom.z - r.z) - r.heading);
      r.lookYawTarget = Math.max(-0.85, Math.min(0.85, rel));
    } else {
      r.lookYawTarget = (rng() - 0.5) * 0.9;
    }
    r.earLTimer = 0.15 + rng() * 0.35;
    r.earRTimer = 0.22 + rng() * 0.4;
  }

  private planNextRabbitHop(r: RabbitAgent, isBolt: boolean): boolean {
    const rng = this.wildlifeRng;
    const dx = r.goalX - r.x;
    const dz = r.goalZ - r.z;
    const remDist = Math.hypot(dx, dz);
    if (remDist < 0.2) return false;

    const baseStep = isBolt ? 0.92 + rng() * 0.26 : 0.72 + rng() * 0.28;
    const stepLen = Math.min(remDist, baseStep);
    const baseAngle = Math.atan2(dx, dz);
    const currentlyUnsafe = !this.isMeadowPointSafe(r.x, r.z);

    // Try direct hop first, then slight organic angular deviations
    const offsets = isBolt ? [0, 0.26, -0.26, 0.52, -0.52] : [0, 0.2, -0.2, 0.48, -0.48];
    for (const off of offsets) {
      const ang = baseAngle + off + (rng() - 0.5) * 0.14;
      const nx = r.x + Math.sin(ang) * stepLen;
      const nz = r.z + Math.cos(ang) * stepLen;
      const segSafe = this.isMeadowSegmentSafe(r.x, r.z, nx, nz);
      const insideBounds =
        !this.townBounds ||
        (nx >= this.townBounds.grassMinMicroCol * CELL_WORLD_SIZE &&
          nx <= (this.townBounds.grassMaxMicroCol + 1) * CELL_WORLD_SIZE &&
          nz >= this.townBounds.grassMinMicroRow * CELL_WORLD_SIZE &&
          nz <= (this.townBounds.grassMaxMicroRow + 1) * CELL_WORLD_SIZE);
      if (!segSafe && !(currentlyUnsafe && insideBounds)) continue;

      r.hopFromX = r.x;
      r.hopFromZ = r.z;
      r.hopToX = nx;
      r.hopToZ = nz;
      r.hopPhase = isBolt ? 'AIR' : 'PAUSE';
      r.hopTime = 0;
      r.hopPauseDuration = isBolt ? 0.035 : 0.11 + rng() * 0.07;
      // Bolt speed ~2.8 u/s => duration = stepLen / 2.8
      r.hopDuration = isBolt
        ? Math.max(0.24, stepLen / 2.8)
        : 0.33 + rng() * 0.08;
      r.hopPeak = isBolt ? 0.27 : 0.24;
      return true;
    }
    return false;
  }

  private enterRabbitBoundHop(r: RabbitAgent): boolean {
    const rng = this.wildlifeRng;
    // Pick a nearby open meadow spot within 2.5-4.0u of home glade
    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const ang = rng() * Math.PI * 2;
      const rad = 0.8 + rng() * 3.1;
      const tx = r.homeX + Math.sin(ang) * rad;
      const tz = r.homeZ + Math.cos(ang) * rad;
      const travel = Math.hypot(tx - r.x, tz - r.z);
      if (travel < 1.3 || travel > 4.2) continue;
      if (!this.isMeadowSegmentSafe(r.x, r.z, tx, tz)) continue;

      let score = rng() * 0.5 + (travel >= 2.2 && travel <= 3.8 ? 0.8 : 0);
      if (this.isNearVillager(tx, tz, 3.0)) score -= 3.5;
      if (score > bestScore) {
        bestScore = score;
        best = { x: tx, z: tz };
      }
    }
    if (!best) return false;

    r.state = 'BOUND_HOP';
    r.stateTime = 0;
    r.goalX = best.x;
    r.goalZ = best.z;
    r.hopsRemaining = 2 + Math.floor(rng() * 3); // 2-4 discrete hops
    if (!this.planNextRabbitHop(r, false)) return false;
    return true;
  }

  private enterRabbitBushBolt(r: RabbitAgent, threat: { x: number; z: number }): void {
    const rng = this.wildlifeRng;
    const st = this.townState;
    const tb = this.townBounds;

    if (!this.isMeadowPointSafe(r.x, r.z)) {
      const safeEscape = this.findNearestSafeMeadowPoint(r.x, r.z);
      if (safeEscape) {
        r.state = 'BUSH_BOLT';
        r.stateTime = 0;
        r.goalX = safeEscape.x;
        r.goalZ = safeEscape.z;
        const dist = Math.hypot(safeEscape.x - r.x, safeEscape.z - r.z);
        r.hopsRemaining = Math.max(3, Math.ceil(dist / 0.85) + 1);
        r.startleCooldown = 0.65;
        if (this.planNextRabbitHop(r, true)) return;
      }
    }

    const awayAngle = Math.atan2(r.x - threat.x, r.z - threat.z);
    const awayDirX = Math.sin(awayAngle);
    const awayDirZ = Math.cos(awayAngle);

    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;

    // 1. Prefer safe open cells adjacent to wild trees or brush shrubs away from threat
    if (st) {
      const shelters: { x: number; z: number; bonus: number }[] = [];
      for (const obs of st.groundObstacles) {
        if (obs.kind === 'BRAMBLES' || obs.kind === 'DENSE_SHRUB') {
          const half = GROUND_OBSTACLE_SPECS[obs.kind].footprintSize * 0.5;
          shelters.push({
            x: (obs.microCol + half) * CELL_WORLD_SIZE,
            z: (obs.microRow + half) * CELL_WORLD_SIZE,
            bonus: 1.5,
          });
        }
      }
      for (const tree of st.wildTrees) {
        shelters.push({
          x: (tree.microCol + 1.0) * CELL_WORLD_SIZE,
          z: (tree.microRow + 1.0) * CELL_WORLD_SIZE,
          bonus: 1.2,
        });
      }
      for (const sh of shelters) {
        const dx = sh.x - r.x;
        const dz = sh.z - r.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 2.2 || dist > 6.8) continue;
        const dot = (dx * awayDirX + dz * awayDirZ) / dist;
        if (dot < 0.1) continue;
        // Stop 1.0u short of the shelter trunk/bush on an open meadow cell
        const stopX = sh.x - (dx / dist) * 1.05;
        const stopZ = sh.z - (dz / dist) * 1.05;
        if (!this.isMeadowSegmentSafe(r.x, r.z, stopX, stopZ)) continue;
        const score = sh.bonus + dot * 2.2 + Math.hypot(stopX - threat.x, stopZ - threat.z) * 0.45;
        if (score > bestScore) {
          bestScore = score;
          best = { x: stopX, z: stopZ };
        }
      }
    }

    // 2. Also sample quiet meadow edge / open escape cells away from threat
    for (let attempt = 0; attempt < 22; attempt += 1) {
      const ang = awayAngle + (rng() - 0.5) * 1.35;
      const dist = 3.0 + rng() * 2.6;
      const tx = r.x + Math.sin(ang) * dist;
      const tz = r.z + Math.cos(ang) * dist;
      if (!this.isMeadowSegmentSafe(r.x, r.z, tx, tz)) continue;

      let score = Math.hypot(tx - threat.x, tz - threat.z) * 0.75 + rng() * 0.4;
      if (tb) {
        const edgeDist = Math.min(
          tx - tb.grassMinMicroCol * CELL_WORLD_SIZE,
          (tb.grassMaxMicroCol + 1) * CELL_WORLD_SIZE - tx,
          tz - tb.grassMinMicroRow * CELL_WORLD_SIZE,
          (tb.grassMaxMicroRow + 1) * CELL_WORLD_SIZE - tz,
        );
        if (edgeDist < 3.5) score += 0.9;
      }
      if (score > bestScore) {
        bestScore = score;
        best = { x: tx, z: tz };
      }
    }

    if (!best) {
      this.enterRabbitPerk(r, threat);
      return;
    }

    r.state = 'BUSH_BOLT';
    r.stateTime = 0;
    r.goalX = best.x;
    r.goalZ = best.z;
    r.hopsRemaining = 3 + Math.floor(rng() * 3); // 3-5 rapid longer bounds
    r.startleCooldown = 0.65;
    if (!this.planNextRabbitHop(r, true)) {
      this.enterRabbitPerk(r, threat);
    }
  }

  private updateRabbits(dt: number, elapsedSec: number): void {
    if (this.rabbits.length === 0) return;
    const rng = this.wildlifeRng;
    const st = this.townState;
    const tb = this.townBounds ?? undefined;
    const chop = this.sharedUniforms.uChopImpact.value;

    for (const r of this.rabbits) {
      r.stateTime += dt;
      r.startleCooldown = Math.max(0, r.startleCooldown - dt);

      const currentlySafe = this.isMeadowPointSafe(r.x, r.z);
      const closeVillager = this.isNearVillager(r.x, r.z, 2.7);
      const alertVillager = closeVillager ?? this.isNearVillager(r.x, r.z, 5.2);
      const chopNear =
        chop.z > 0.05 && Math.hypot(chop.x - r.x, chop.y - r.z) < 4.5;

      if (!currentlySafe && r.state !== 'BUSH_BOLT' && r.hopArcY < 0.04) {
        this.enterRabbitBushBolt(r, { x: r.x, z: r.z });
      } else if (
        r.state !== 'BUSH_BOLT' &&
        r.startleCooldown <= 0 &&
        r.hopArcY < 0.04 &&
        (closeVillager || chopNear)
      ) {
        this.enterRabbitBushBolt(r, closeVillager ?? { x: chop.x, z: chop.y });
      }

      let targetBodyPitch = 0;
      let targetHeadPitch = 0;
      let targetHeadYaw = 0;
      let targetEarLPitch = 0;
      let targetEarRPitch = 0;
      let targetEarLYaw = 0;
      let targetEarRYaw = 0;
      let targetEarLRoll = -0.08;
      let targetEarRRoll = 0.08;
      let targetScaleY = 1.0;
      let targetScaleXZ = 1.0;
      let targetHopArcY = 0;

      // Decay crisp ear twitches
      r.earLTwitch = Math.max(0, r.earLTwitch - dt * 5.2);
      r.earRTwitch = Math.max(0, r.earRTwitch - dt * 5.2);

      if (r.state === 'NIBBLE') {
        // Quick tiny nibble bursts with nose dipped gently & ears relaxed back
        const chewBurst = Math.sin(elapsedSec * 1.9 + r.seed) > -0.35 ? 1 : 0.25;
        const nibbleBob = Math.sin(elapsedSec * 14.5 + r.seed) * 0.085 * chewBurst;
        targetBodyPitch = r.rig.head ? 0.05 : 0.14 + nibbleBob * 0.5;
        targetHeadPitch = 0.28 + nibbleBob;
        targetHeadYaw = Math.sin(elapsedSec * 1.1 + r.seed) * 0.12;

        // Occasional relaxed ear twitch while munching
        r.earLTimer -= dt;
        if (r.earLTimer <= 0) {
          r.earLTimer = 1.4 + rng() * 1.6;
          r.earLTwitch = 0.45;
        }
        r.earRTimer -= dt;
        if (r.earRTimer <= 0) {
          r.earRTimer = 1.7 + rng() * 1.8;
          r.earRTwitch = 0.4;
        }
        targetEarLPitch = -0.34 + r.earLTwitch * 0.22;
        targetEarRPitch = -0.34 + r.earRTwitch * 0.22;
        targetEarLRoll = -0.16 - r.earLTwitch * 0.08;
        targetEarRRoll = 0.16 + r.earRTwitch * 0.08;

        if (
          alertVillager &&
          Math.hypot(r.x - alertVillager.x, r.z - alertVillager.z) < 4.2 &&
          r.stateTime > 0.6
        ) {
          this.enterRabbitPerk(r, alertVillager);
        } else if (r.stateTime >= r.stateDuration) {
          if (rng() < 0.5 || !this.enterRabbitBoundHop(r)) {
            this.enterRabbitPerk(r, alertVillager);
          }
        }
      } else if (r.state === 'PERK_LISTEN') {
        // Sit up alertly with slight vertical stretch & independent ear swivel/twitch
        targetBodyPitch = -0.14;
        targetScaleY = 1.07;
        targetScaleXZ = 0.96;
        targetHeadPitch = -0.1;

        if (alertVillager) {
          const rel = wrapAngle(
            Math.atan2(alertVillager.x - r.x, alertVillager.z - r.z) - r.heading,
          );
          r.lookYawTarget = Math.max(-0.85, Math.min(0.85, rel));
        }
        targetHeadYaw = r.lookYawTarget;

        r.earLTimer -= dt;
        if (r.earLTimer <= 0) {
          r.earLTimer = 0.32 + rng() * 0.58;
          r.earLSwivelTarget = r.lookYawTarget * 0.35 + (rng() - 0.5) * 0.65;
          r.earLTwitch = 0.75 + rng() * 0.35;
        }
        r.earRTimer -= dt;
        if (r.earRTimer <= 0) {
          r.earRTimer = 0.35 + rng() * 0.62;
          r.earRSwivelTarget = r.lookYawTarget * 0.35 + (rng() - 0.5) * 0.65;
          r.earRTwitch = 0.75 + rng() * 0.35;
        }

        targetEarLPitch = 0.14 + r.earLTwitch * 0.18;
        targetEarRPitch = 0.14 + r.earRTwitch * 0.18;
        targetEarLYaw = r.earLSwivelTarget;
        targetEarRYaw = r.earRSwivelTarget;
        targetEarLRoll = -0.05 - r.earLTwitch * 0.12;
        targetEarRRoll = 0.05 + r.earRTwitch * 0.12;

        if (r.stateTime >= r.stateDuration) {
          if (rng() < 0.52) {
            this.enterRabbitNibble(r);
          } else if (!this.enterRabbitBoundHop(r)) {
            this.enterRabbitNibble(r);
          }
        }
      } else {
        // BOUND_HOP (2-4 discrete hops) or BUSH_BOLT (3-5 rapid longer bounds)
        const isBolt = r.state === 'BUSH_BOLT';
        r.hopTime += dt;

        const hopDir = Math.atan2(r.hopToX - r.hopFromX, r.hopToZ - r.hopFromZ);
        r.heading = lerpAngle(r.heading, hopDir, expAlpha(isBolt ? 20 : 13, dt));

        if (r.hopPhase === 'PAUSE') {
          // Ground landing settle / pre-takeoff crouch squash
          const pFrac = Math.min(1, r.hopTime / Math.max(0.02, r.hopPauseDuration));
          const crouch = Math.sin(pFrac * Math.PI);
          targetScaleY = 1.0 - crouch * 0.12;
          targetScaleXZ = 1.0 + crouch * 0.07;
          targetBodyPitch = 0.11 * crouch;
          targetEarLPitch = -0.22;
          targetEarRPitch = -0.22;

          if (r.hopTime >= r.hopPauseDuration) {
            r.hopPhase = 'AIR';
            r.hopTime = 0;
          }
        } else {
          // Parabolic bound through the air with organic takeoff/landing squash-and-stretch
          const t = Math.min(1, r.hopTime / Math.max(0.08, r.hopDuration));
          r.x = r.hopFromX + (r.hopToX - r.hopFromX) * t;
          r.z = r.hopFromZ + (r.hopToZ - r.hopFromZ) * t;
          targetHopArcY = Math.sin(t * Math.PI) * r.hopPeak;

          // Forward lunge: pitch up on launch, nose down toward landing
          targetBodyPitch = -Math.cos(t * Math.PI) * (isBolt ? 0.34 : 0.27);
          targetHeadPitch = -targetBodyPitch * 0.35;

          // Organic squash-and-stretch along hop curve
          if (t < 0.3) {
            const stretch = Math.sin((t / 0.3) * Math.PI * 0.5) * (isBolt ? 0.16 : 0.11);
            targetScaleY = 1.0 + stretch;
            targetScaleXZ = 1.0 - stretch * 0.52;
          } else if (t > 0.82) {
            const compress = ((t - 0.82) / 0.18) * (isBolt ? 0.15 : 0.12);
            targetScaleY = 1.0 - compress;
            targetScaleXZ = 1.0 + compress * 0.58;
          } else {
            targetScaleY = isBolt ? 1.08 : 1.04;
            targetScaleXZ = isBolt ? 0.95 : 0.98;
          }

          targetEarLPitch = isBolt ? -0.52 : -0.34;
          targetEarRPitch = isBolt ? -0.52 : -0.34;
          targetEarLRoll = -0.14;
          targetEarRRoll = 0.14;

          if (t >= 1) {
            r.x = r.hopToX;
            r.z = r.hopToZ;
            r.hopsRemaining -= 1;
            const moreHops = r.hopsRemaining > 0 && this.planNextRabbitHop(r, isBolt);
            if (!moreHops) {
              if (isBolt) {
                r.startleCooldown = 0.55;
                this.enterRabbitPerk(r, alertVillager);
              } else if (rng() < 0.45) {
                this.enterRabbitPerk(r, alertVillager);
              } else {
                this.enterRabbitNibble(r);
              }
            } else if (isBolt) {
              // Crisp brief ground touch between rapid bolt bounds
              r.hopPhase = 'PAUSE';
              r.hopTime = 0;
            }
          }
        }
      }

      // Exponentially smooth rabbit pose & squash-and-stretch channels
      r.bodyPitch += (targetBodyPitch - r.bodyPitch) * expAlpha(13.0, dt);
      r.headPitch += (targetHeadPitch - r.headPitch) * expAlpha(14.0, dt);
      r.headYaw += (targetHeadYaw - r.headYaw) * expAlpha(10.0, dt);
      r.earLPitch += (targetEarLPitch - r.earLPitch) * expAlpha(15.0, dt);
      r.earRPitch += (targetEarRPitch - r.earRPitch) * expAlpha(15.0, dt);
      r.earLYaw += (targetEarLYaw - r.earLYaw) * expAlpha(12.0, dt);
      r.earRYaw += (targetEarRYaw - r.earRYaw) * expAlpha(12.0, dt);
      r.earLRoll += (targetEarLRoll - r.earLRoll) * expAlpha(12.0, dt);
      r.earRRoll += (targetEarRRoll - r.earRRoll) * expAlpha(12.0, dt);
      r.scaleY += (targetScaleY - r.scaleY) * expAlpha(16.0, dt);
      r.scaleXZ += (targetScaleXZ - r.scaleXZ) * expAlpha(16.0, dt);
      // Direct parabolic arc while airborne, smooth settle to 0 on landing
      r.hopArcY = targetHopArcY > 0.001 ? targetHopArcY : r.hopArcY * Math.exp(-dt * 24);

      const gy = st ? evaluateTerrainElevation(st.ponds, r.x, r.z, tb) : 0;
      r.mesh.position.set(r.x, gy + r.hopArcY, r.z);
      r.mesh.rotation.set(r.bodyPitch, r.heading, 0);
      r.mesh.scale.set(
        r.baseScale * r.scaleXZ,
        r.baseScale * r.scaleY,
        r.baseScale * r.scaleXZ,
      );

      applyPartEulerOffset(r.rig.head, r.headPitch, r.headYaw, 0, 0, 'YXZ');
      applyPartEulerOffset(r.rig.earL, r.earLPitch, r.earLYaw, r.earLRoll, 0, 'YXZ');
      applyPartEulerOffset(r.rig.earR, r.earRPitch, r.earRYaw, r.earRRoll, 0, 'YXZ');
    }
  }

  // -------------------------------------------------------------------------
  // Songbirds
  // -------------------------------------------------------------------------

  public setPerchPoints(points: readonly BirdPerchPoint[]): void {
    this.perchPoints = points;
    if (this.townState && this.birds.length > 0) {
      this.validateBirdTargets(this.townState);
    }
  }

  private readonly birdSnapshotScratch: { x: number; y: number; z: number; state: BirdState }[] =
    [];

  /** Zero-GC live wildlife perception snapshot consumed each frame by `LiveVillagerSystem`. */
  public getWildlifePerceptionSnapshot(): {
    readonly ducks: readonly { readonly x: number; readonly z: number; readonly state: DuckState }[];
    readonly deer: readonly { readonly x: number; readonly z: number; readonly state: DeerState }[];
    readonly rabbits: readonly {
      readonly x: number;
      readonly z: number;
      readonly state: RabbitState;
    }[];
    readonly birds: readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly state: BirdState;
    }[];
  } {
    const n = this.birds.length;
    while (this.birdSnapshotScratch.length < n) {
      this.birdSnapshotScratch.push({ x: 0, y: 0, z: 0, state: 'SOAR_GLIDE' });
    }
    this.birdSnapshotScratch.length = n;
    for (let i = 0; i < n; i += 1) {
      const b = this.birds[i]!;
      const slot = this.birdSnapshotScratch[i]!;
      slot.x = b.pos.x;
      slot.y = b.pos.y;
      slot.z = b.pos.z;
      slot.state = b.state;
    }
    return {
      ducks: this.ducks,
      deer: this.deer,
      rabbits: this.rabbits,
      birds: this.birdSnapshotScratch,
    };
  }

  public setVillagerPositions(points: readonly { readonly x: number; readonly z: number }[]): void {
    this.villagerPositions = points;
  }

  /** World position of bird `i` (QA camera focus). */
  public getBirdPosition(i: number): { x: number; y: number; z: number } | null {
    const b = this.birds[i];
    return b ? { x: b.pos.x, y: b.pos.y, z: b.pos.z } : null;
  }

  /** Snapshot of each bird's behaviour state (QA hooks & debugging). */
  public getBirdStates(): BirdState[] {
    return this.birds.map((b) => b.state);
  }

  /** QA helper: forces every bird into the given behaviour state immediately. */
  public forceBirdState(state: BirdState): void {
    for (const b of this.birds) {
      if (state === 'GROUND_FORAGE') {
        const cell = this.pickLandingCell(b, true);
        if (!cell) continue;
        b.pos.set(cell.x, this.groundY(cell.x, cell.z), cell.z);
        b.landingCellKey = cell.key;
        b.perched = false;
        this.enterForage(b);
        b.fold = 1;
      } else if (state === 'SOAR_GLIDE') {
        b.pos.y = Math.max(b.pos.y, b.cruiseAlt);
        this.enterSoar(b);
        b.fold = 0;
      } else if (state === 'LANDING_SWOOP') {
        if (b.state !== 'SOAR_GLIDE') {
          b.pos.y = b.cruiseAlt;
          this.enterSoar(b);
          b.fold = 0;
        }
        this.tryBeginLanding(b, true);
      } else {
        this.enterTakeoff(b, null);
      }
    }
  }

  private validateBirdTargets(_state: TownState): void {
    const activePerchKeys = new Set(
      this.perchPoints.map((p) => `perch_${p.x.toFixed(1)}_${p.z.toFixed(1)}`),
    );
    for (const b of this.birds) {
      if (b.state !== 'GROUND_FORAGE' && b.state !== 'LANDING_SWOOP') continue;
      let valid: boolean;
      if (b.perched) {
        valid = activePerchKeys.has(b.landingCellKey);
      } else {
        const sep = b.landingCellKey.indexOf('_');
        const lr = sep > 0 ? Number(b.landingCellKey.slice(0, sep)) : Number.NaN;
        const lc = sep > 0 ? Number(b.landingCellKey.slice(sep + 1)) : Number.NaN;
        valid =
          Number.isFinite(lr) &&
          Number.isFinite(lc) &&
          this.hasBirdOpenFlag(lr, lc) &&
          (b.state !== 'GROUND_FORAGE' ||
            isCellOpenInOccupancyGrid(
              this.occupancyGrid,
              Math.floor(b.pos.z / CELL_WORLD_SIZE),
              Math.floor(b.pos.x / CELL_WORLD_SIZE),
              0,
            ));
      }
      if (!valid) {
        if (b.state === 'GROUND_FORAGE' || b.pos.y < b.cruiseAlt - 1.2) {
          this.enterTakeoff(b, null);
        } else {
          this.enterSoar(b);
        }
      }
    }
  }

  private syncBirds(state: TownState): void {
    if (this.birds.length === 0) {
      this.buildBirds(state);
      return;
    }
    this.validateBirdTargets(state);
  }

  private buildBirds(state: TownState): void {
    if (this.openCells.length === 0 && !this.townBounds) {
      const bounds = computeMapMicroBounds(state);
      this.rebuildOccupancyGrid(state, bounds);
    }

    if (!this.birdShadowGeo) {
      this.birdShadowGeo = new THREE.PlaneGeometry(0.42, 0.34);
      this.birdShadowGeo.rotateX(-Math.PI * 0.5);
    }

    const rng = this.birdRng;
    for (let i = 0; i < BIRD_COUNT; i += 1) {
      const mesh = this.assets.instantiate('wildlife_bird');
      mesh.rotation.order = 'YXZ';
      mesh.scale.setScalar(BIRD_SCALE);
      mesh.traverse((o) => {
        o.layers.disable(SHADOW_CASTER_LAYER);
        o.layers.disable(FOLIAGE_SHADOW_LAYER);
      });
      this.group.add(mesh);

      const shadowMat = new THREE.ShaderMaterial({
        name: 'BirdSoftShadow',
        glslVersion: THREE.GLSL3,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: { uOpacity: { value: 0.3 } },
        vertexShader: BIRD_SHADOW_VERTEX_SHADER,
        fragmentShader: BIRD_SHADOW_FRAGMENT_SHADER,
      });
      const shadow = new THREE.Mesh(this.birdShadowGeo, shadowMat);
      shadow.renderOrder = 4;
      shadow.frustumCulled = false;
      this.group.add(shadow);

      const pos = new THREE.Vector3(
        this.flightMinX + rng() * (this.flightMaxX - this.flightMinX),
        4.6 + rng() * 2.0,
        this.flightMinZ + rng() * (this.flightMaxZ - this.flightMinZ),
      );
      const agent: BirdAgent = {
        mesh,
        rig: {
          wingL: capturePart(mesh, 'Wing_L'),
          wingR: capturePart(mesh, 'Wing_R'),
          tipL: capturePart(mesh, 'WingTip_L'),
          tipR: capturePart(mesh, 'WingTip_R'),
          head: capturePart(mesh, 'Head'),
          tail: capturePart(mesh, 'Tail'),
        },
        shadow,
        shadowMat,
        seed: rng() * 100,
        state: 'SOAR_GLIDE',
        stateTime: 0,
        pos,
        heading: rng() * Math.PI * 2,
        yawRate: 0,
        speed: 2.5,
        cruiseAlt: 4.4 + rng() * 2.2,
        waypoint: new THREE.Vector2(),
        soarDuration: 6 + rng() * 14,
        wingPhase: rng() * Math.PI * 2,
        flapHz: 7,
        flapAmp: 0.8,
        beatsLeft: 0,
        glideTimer: rng() * 2,
        bez: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
        swoopDuration: 3,
        perched: false,
        landingCellKey: '',
        forageDuration: 8,
        action: 'IDLE',
        actionTime: 0,
        actionDuration: 0.8,
        hopsLeft: 0,
        hopFrom: new THREE.Vector2(),
        hopTo: new THREE.Vector2(),
        pecksLeft: 0,
        headYaw: 0,
        headYawTarget: 0,
        tailFlick: 0,
        startled: false,
        climbVy: 0,
        fold: 0,
        pitch: 0,
        roll: 0,
        lastHeading: 0,
      };
      agent.lastHeading = agent.heading;
      this.pickWaypoint(agent);
      this.birds.push(agent);

      // Stagger: ~3 birds start already foraging in the meadow
      if (i % 3 === 1) {
        const cell = this.pickLandingCell(agent, true);
        if (cell) {
          agent.pos.set(cell.x, this.groundY(cell.x, cell.z), cell.z);
          agent.landingCellKey = cell.key;
          this.enterForage(agent);
          agent.fold = 1;
          agent.stateTime = rng() * 3;
        }
      }
    }
  }

  private groundY(x: number, z: number): number {
    const st = this.townState;
    if (!st) return 0;
    return Math.max(
      WATER_SURFACE_Y,
      evaluateTerrainElevation(st.ponds, x, z, this.townBounds ?? undefined),
    );
  }

  private pickWaypoint(b: BirdAgent): void {
    const rng = this.birdRng;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const x = this.flightMinX + rng() * (this.flightMaxX - this.flightMinX);
      const z = this.flightMinZ + rng() * (this.flightMaxZ - this.flightMinZ);
      if (Math.hypot(x - b.pos.x, z - b.pos.z) > 7 || attempt === 7) {
        b.waypoint.set(x, z);
        return;
      }
    }
  }

  private pickLandingCell(
    b: BirdAgent,
    anywhere = false,
  ): { x: number; z: number; key: string } | null {
    if (this.openCells.length === 0) return null;
    const rng = this.birdRng;
    const fwdX = Math.sin(b.heading);
    const fwdZ = Math.cos(b.heading);
    const taken = new Set(this.birds.map((o) => o.landingCellKey));
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const cell = this.openCells[Math.floor(rng() * this.openCells.length)]!;
      const key = `${cell.row}_${cell.col}`;
      if (taken.has(key)) continue;
      const x = (cell.col + 0.25 + rng() * 0.5) * CELL_WORLD_SIZE;
      const z = (cell.row + 0.25 + rng() * 0.5) * CELL_WORLD_SIZE;
      if (this.isNearVillager(x, z, 3.0)) continue;
      if (!anywhere) {
        const dx = x - b.pos.x;
        const dz = z - b.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 4.5 || d > 18) continue;
        if ((dx * fwdX + dz * fwdZ) / d < -0.25) continue;
      }
      return { x, z, key };
    }
    return null;
  }

  private isNearVillager(x: number, z: number, radius: number): { x: number; z: number } | null {
    for (const v of this.villagerPositions) {
      if (Math.hypot(v.x - x, v.z - z) < radius) return v;
    }
    return null;
  }

  private enterSoar(b: BirdAgent): void {
    b.state = 'SOAR_GLIDE';
    b.stateTime = 0;
    b.soarDuration = 8 + this.birdRng() * 14;
    b.perched = false;
    b.landingCellKey = '';
    b.beatsLeft = 2;
    b.flapHz = 7.2;
    b.flapAmp = 0.8;
    this.pickWaypoint(b);
  }

  private tryBeginLanding(b: BirdAgent, force = false): boolean {
    const rng = this.birdRng;
    const wantPerch = this.perchPoints.length > 0 && rng() < 0.28;
    let target: { x: number; y: number; z: number; key: string } | null = null;
    if (wantPerch) {
      const taken = new Set(this.birds.map((o) => o.landingCellKey));
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const p = this.perchPoints[Math.floor(rng() * this.perchPoints.length)]!;
        const key = `perch_${p.x.toFixed(1)}_${p.z.toFixed(1)}`;
        if (taken.has(key)) continue;
        if (Math.hypot(p.x - b.pos.x, p.z - b.pos.z) < 3.5) continue;
        target = { ...p, key };
        break;
      }
    }
    if (!target) {
      const cell = this.pickLandingCell(b, force);
      if (cell) target = { x: cell.x, y: this.groundY(cell.x, cell.z), z: cell.z, key: cell.key };
    }
    if (!target) return false;

    b.perched = target.key.startsWith('perch_');
    b.landingCellKey = target.key;
    const fwdX = Math.sin(b.heading);
    const fwdZ = Math.cos(b.heading);
    const dx = target.x - b.pos.x;
    const dz = target.z - b.pos.z;
    const d = Math.max(0.5, Math.hypot(dx, dz));
    const ax = dx / d;
    const az = dz / d;
    b.bez[0].copy(b.pos);
    b.bez[1].set(b.pos.x + fwdX * d * 0.42, b.pos.y - 0.25, b.pos.z + fwdZ * d * 0.42);
    b.bez[2].set(target.x - ax * 1.25, target.y + 0.85, target.z - az * 1.25);
    b.bez[3].set(target.x, target.y, target.z);
    const approxLen =
      b.bez[0].distanceTo(b.bez[1]) + b.bez[1].distanceTo(b.bez[2]) + b.bez[2].distanceTo(b.bez[3]);
    b.swoopDuration = Math.max(2.2, Math.min(5.2, approxLen / 2.5));
    b.state = 'LANDING_SWOOP';
    b.stateTime = 0;
    return true;
  }

  private enterForage(b: BirdAgent): void {
    b.state = 'GROUND_FORAGE';
    b.stateTime = 0;
    b.forageDuration = b.perched ? 4 + this.birdRng() * 5 : 5 + this.birdRng() * 7;
    b.speed = 0;
    b.yawRate = 0;
    b.startled = false;
    this.nextForageAction(b);
  }

  private nextForageAction(b: BirdAgent): void {
    const rng = this.birdRng;
    const roll = rng();
    b.actionTime = 0;
    if (!b.perched && roll < 0.32) {
      b.action = 'HOP';
      b.hopsLeft = 2 + Math.floor(rng() * 2);
      b.actionDuration = 0.25;
      this.planHop(b);
    } else if (!b.perched && roll < 0.6) {
      b.action = 'PECK';
      b.pecksLeft = 1 + Math.floor(rng() * 3);
      b.actionDuration = 0.26;
    } else if (roll < 0.8) {
      b.action = 'LOOK';
      b.headYawTarget = (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.55);
      b.actionDuration = 0.6 + rng() * 0.5;
    } else {
      b.action = 'IDLE';
      b.headYawTarget = (rng() - 0.5) * 0.4;
      b.actionDuration = 0.5 + rng() * 0.8;
      if (rng() < 0.5) b.tailFlick = 1;
    }
  }

  private planHop(b: BirdAgent): void {
    const occ = this.occupancyGrid;
    const rng = this.birdRng;
    let dir = b.heading + (rng() - 0.5) * 2.0;
    const len = 0.12 + rng() * 0.1;
    let tx = b.pos.x + Math.sin(dir) * len;
    let tz = b.pos.z + Math.cos(dir) * len;
    if (
      occ &&
      !isCellOpenInOccupancyGrid(
        occ,
        Math.floor(tz / CELL_WORLD_SIZE),
        Math.floor(tx / CELL_WORLD_SIZE),
        0,
      )
    ) {
      dir += Math.PI;
      tx = b.pos.x + Math.sin(dir) * len;
      tz = b.pos.z + Math.cos(dir) * len;
    }
    b.hopFrom.set(b.pos.x, b.pos.z);
    b.hopTo.set(tx, tz);
  }

  private enterTakeoff(b: BirdAgent, startleFrom: { x: number; z: number } | null): void {
    const rng = this.birdRng;
    b.state = 'TAKEOFF_CLIMB';
    b.stateTime = 0;
    b.startled = startleFrom !== null;
    if (startleFrom) {
      b.heading = Math.atan2(b.pos.x - startleFrom.x, b.pos.z - startleFrom.z) + (rng() - 0.5) * 0.9;
    } else {
      b.heading += (rng() - 0.5) * 1.6;
    }
    b.lastHeading = b.heading;
    b.speed = 0.4;
    b.climbVy = b.startled ? 3.2 : 2.6;
    b.flapHz = b.startled ? 12.5 : 10.5;
    b.flapAmp = 0.95;
    b.landingCellKey = '';
    b.yawRate = 0;
  }

  private updateBirds(dt: number, elapsedSec: number): void {
    if (this.birds.length === 0) return;
    const chop = this.sharedUniforms.uChopImpact.value;
    const L = this.sharedUniforms.uLightDir.value;
    const daylight = this.sharedUniforms.uDaylight.value;

    for (const b of this.birds) {
      b.stateTime += dt;
      let targetFold = 0;
      let targetPitch = 0;
      let flap = 0;
      let tipFlap = 0;
      let headPitch = 0;
      let bodyBob = 0;
      let bodyPitchExtra = 0;
      let gliding = false;

      if (b.state === 'SOAR_GLIDE') {
        // Smooth curved steering toward a wandering waypoint (never straight back-and-forth)
        const desired = Math.atan2(b.waypoint.x - b.pos.x, b.waypoint.y - b.pos.z);
        const diff = wrapAngle(desired - b.heading);
        const targetYawRate = Math.max(-1.05, Math.min(1.05, diff * 1.25));
        b.yawRate += (targetYawRate - b.yawRate) * (1 - Math.exp(-dt * 2.2));
        b.heading = wrapAngle(b.heading + b.yawRate * dt);
        if (Math.hypot(b.waypoint.x - b.pos.x, b.waypoint.y - b.pos.z) < 2.4) this.pickWaypoint(b);

        // Wingbeat bursts vs. calm open-wing glides
        if (b.beatsLeft > 0) {
          const prevPhase = b.wingPhase;
          b.wingPhase += dt * b.flapHz * Math.PI * 2;
          if (Math.floor(b.wingPhase / (Math.PI * 2)) > Math.floor(prevPhase / (Math.PI * 2))) {
            b.beatsLeft -= 1;
            if (b.beatsLeft <= 0) b.glideTimer = 1.1 + this.birdRng() * 1.9;
          }
          flap = Math.sin(b.wingPhase) * b.flapAmp + 0.12;
          tipFlap = Math.sin(b.wingPhase - 0.75) * b.flapAmp * 0.55;
          b.speed += (2.95 - b.speed) * (1 - Math.exp(-dt * 1.6));
          bodyBob = Math.sin(b.wingPhase) * 0.035;
        } else {
          gliding = true;
          b.glideTimer -= dt;
          flap = 0.14 + Math.sin(elapsedSec * 1.7 + b.seed) * 0.04;
          tipFlap = 0.06;
          b.speed += (2.3 - b.speed) * (1 - Math.exp(-dt * 0.6));
          if (b.glideTimer <= 0) {
            b.beatsLeft = 3 + Math.floor(this.birdRng() * 3);
            b.flapHz = 6.4 + this.birdRng() * 1.8;
            b.flapAmp = 0.72 + this.birdRng() * 0.16;
          }
        }

        b.pos.x += Math.sin(b.heading) * b.speed * dt;
        b.pos.z += Math.cos(b.heading) * b.speed * dt;
        const altTarget = b.cruiseAlt + Math.sin(elapsedSec * 0.37 + b.seed) * 0.45 - (gliding ? 0.2 : 0);
        const prevY = b.pos.y;
        b.pos.y += (altTarget - b.pos.y) * (1 - Math.exp(-dt * 0.7));
        targetPitch = Math.max(-0.25, Math.min(0.2, -((b.pos.y - prevY) / Math.max(dt, 1e-3)) * 0.18));

        if (b.stateTime > b.soarDuration && !this.tryBeginLanding(b)) {
          b.soarDuration += 3;
        }
      } else if (b.state === 'LANDING_SWOOP') {
        const tau = Math.min(1, b.stateTime / b.swoopDuration);
        const s = 1 - (1 - tau) * (1 - tau); // decelerating approach
        cubicBezier(b.pos, b.bez, s);
        cubicBezierTangent(TMP_BEZ_TAN, b.bez, Math.min(0.995, s));
        const horiz = Math.hypot(TMP_BEZ_TAN.x, TMP_BEZ_TAN.z);
        if (horiz > 1e-4) {
          const nextHeading = Math.atan2(TMP_BEZ_TAN.x, TMP_BEZ_TAN.z);
          b.yawRate = wrapAngle(nextHeading - b.heading) / Math.max(dt, 1e-3);
          b.heading = nextHeading;
        }
        const descent = Math.atan2(-TMP_BEZ_TAN.y, Math.max(horiz, 1e-3));
        const flare = smoothstep01(0.72, 1.0, tau);
        targetPitch = descent * 0.55 * (1 - flare) - 0.62 * flare;
        if (tau < 0.55) {
          gliding = true;
          flap = 0.18;
          tipFlap = -0.12; // slightly swept, descending glide
        } else {
          // Rapid braking wingbeats on the flare
          b.wingPhase += dt * 11.5 * Math.PI * 2;
          const amp = 0.95 * (1 - smoothstep01(0.94, 1.0, tau) * 0.6);
          flap = Math.sin(b.wingPhase) * amp + 0.2;
          tipFlap = Math.sin(b.wingPhase - 0.6) * amp * 0.5;
        }
        targetFold = smoothstep01(0.96, 1.0, tau);
        if (tau >= 1) {
          b.pos.copy(b.bez[3]);
          this.enterForage(b);
        }
      } else if (b.state === 'GROUND_FORAGE') {
        targetFold = 1;
        b.actionTime += dt;

        if (b.action === 'HOP') {
          const hopDur = 0.17;
          const t = Math.min(1, b.actionTime / hopDur);
          const hx = b.hopFrom.x + (b.hopTo.x - b.hopFrom.x) * t;
          const hz = b.hopFrom.y + (b.hopTo.y - b.hopFrom.y) * t;
          const hopDir = Math.atan2(b.hopTo.x - b.hopFrom.x, b.hopTo.y - b.hopFrom.y);
          b.heading = wrapAngle(b.heading + wrapAngle(hopDir - b.heading) * Math.min(1, dt * 22));
          b.pos.x = hx;
          b.pos.z = hz;
          bodyBob = Math.sin(t * Math.PI) * 0.06;
          bodyPitchExtra = -Math.sin(t * Math.PI) * 0.18;
          if (b.actionTime >= hopDur + 0.09) {
            b.hopsLeft -= 1;
            b.actionTime = 0;
            if (b.hopsLeft > 0) this.planHop(b);
            else this.nextForageAction(b);
          }
        } else if (b.action === 'PECK') {
          const t = Math.min(1, b.actionTime / b.actionDuration);
          const dip = Math.sin(t * Math.PI);
          headPitch = dip * 0.95;
          bodyPitchExtra = dip * 0.34;
          if (t >= 1) {
            b.pecksLeft -= 1;
            b.actionTime = 0;
            if (b.pecksLeft <= 0) this.nextForageAction(b);
          }
        } else {
          if (b.actionTime >= b.actionDuration) {
            b.headYawTarget = 0;
            this.nextForageAction(b);
          }
        }

        if (!b.perched) b.pos.y = this.groundY(b.pos.x, b.pos.z);

        // Startle: villager walking close, or a tree being chopped nearby
        const near = this.isNearVillager(b.pos.x, b.pos.z, BIRD_STARTLE_RADIUS);
        const chopNear =
          chop.z > 0.02 && Math.hypot(chop.x - b.pos.x, chop.y - b.pos.z) < BIRD_CHOP_STARTLE_RADIUS;
        if (near || chopNear) {
          this.enterTakeoff(b, near ?? { x: chop.x, z: chop.y });
        } else if (b.stateTime > b.forageDuration) {
          this.enterTakeoff(b, null);
        }
      } else {
        // TAKEOFF_CLIMB: steep flapping climb back up to cruising altitude
        const t = b.stateTime;
        b.speed = 0.4 + 2.5 * smoothstep01(0, 1.3, t);
        b.pos.x += Math.sin(b.heading) * b.speed * dt;
        b.pos.z += Math.cos(b.heading) * b.speed * dt;
        b.pos.y += b.climbVy * Math.exp(-t * 0.55) * dt;
        targetPitch = -0.55 * Math.exp(-t * 1.1);
        b.flapHz += (8.2 - b.flapHz) * (1 - Math.exp(-dt * 0.9));
        b.wingPhase += dt * b.flapHz * Math.PI * 2;
        flap = Math.sin(b.wingPhase) * b.flapAmp + 0.15;
        tipFlap = Math.sin(b.wingPhase - 0.7) * b.flapAmp * 0.55;
        bodyBob = Math.sin(b.wingPhase) * 0.03;
        if (b.pos.y >= b.cruiseAlt - 0.6 || t > 3.6) {
          this.enterSoar(b);
          b.wingPhase = 0;
        }
      }

      // Keep flyers over the island (gentle push back toward the flight box)
      if (b.state === 'SOAR_GLIDE' || b.state === 'TAKEOFF_CLIMB') {
        if (
          b.pos.x < this.flightMinX - 3 ||
          b.pos.x > this.flightMaxX + 3 ||
          b.pos.z < this.flightMinZ - 3 ||
          b.pos.z > this.flightMaxZ + 3
        ) {
          b.waypoint.set(
            (this.flightMinX + this.flightMaxX) * 0.5,
            (this.flightMinZ + this.flightMaxZ) * 0.5,
          );
        }
      }

      // Smoothed pose channels
      const foldRate = targetFold > b.fold ? 9 : 14;
      b.fold += (targetFold - b.fold) * (1 - Math.exp(-dt * foldRate));
      b.pitch += (targetPitch + bodyPitchExtra - b.pitch) * (1 - Math.exp(-dt * 10));
      const bank = b.state === 'GROUND_FORAGE' ? 0 : Math.max(-0.62, Math.min(0.62, -b.yawRate * 0.5));
      b.roll += (bank - b.roll) * (1 - Math.exp(-dt * 4));
      b.headYaw += (b.headYawTarget - b.headYaw) * (1 - Math.exp(-dt * 12));
      b.tailFlick = Math.max(0, b.tailFlick - dt * 4);

      b.mesh.position.set(b.pos.x, b.pos.y + bodyBob, b.pos.z);
      b.mesh.rotation.set(b.pitch, b.heading, b.roll);

      // Wings: open/flap (rz) blended against folded-back perched pose (ry sweep + droop)
      const open = 1 - b.fold;
      for (const side of [1, -1] as const) {
        const wing = side === 1 ? b.rig.wingL : b.rig.wingR;
        const tip = side === 1 ? b.rig.tipL : b.rig.tipR;
        applyPartEulerOffset(wing, 0, side * 1.38 * b.fold, side * (flap * open - 0.22 * b.fold));
        applyPartEulerOffset(tip, 0, side * (0.14 * b.fold + (gliding ? 0.08 : 0) * open), side * tipFlap * open);
      }
      applyPartEulerOffset(b.rig.head, headPitch - b.pitch * 0.35 * (1 - b.fold), b.headYaw, 0);
      const tailLift = b.state === 'GROUND_FORAGE' ? 0.12 + b.tailFlick * 0.45 : -0.1 + flap * 0.12;
      applyPartEulerOffset(b.rig.tail, tailLift, 0, 0);

      // Soft projected ground shadow (gently tilted to terrain slope & faded on steep hillsides/ponds)
      const gy = this.groundY(b.pos.x, b.pos.z);
      const alt = Math.max(0, b.pos.y - gy);
      let sx = b.pos.x;
      let sz = b.pos.z;
      if (L.y > 0.2 && alt > 0.05) {
        sx -= (L.x / L.y) * alt;
        sz -= (L.z / L.y) * alt;
      }
      const eps = 0.28;
      const dHx = (this.groundY(sx + eps, sz) - this.groundY(sx - eps, sz)) / (2 * eps);
      const dHz = (this.groundY(sx, sz + eps) - this.groundY(sx, sz - eps)) / (2 * eps);
      const slope = Math.hypot(dHx, dHz);

      const sy = this.groundY(sx, sz) + 0.025 + Math.min(0.06, slope * 0.08);
      b.shadow.position.set(sx, sy, sz);
      TMP_SHADOW_NORM.set(-dHx, 1, -dHz).normalize();
      TMP_SHADOW_TILT_QUAT.setFromUnitVectors(TMP_SHADOW_UP, TMP_SHADOW_NORM);
      TMP_SHADOW_YAW_QUAT.setFromAxisAngle(TMP_SHADOW_UP, b.heading);
      b.shadow.quaternion.copy(TMP_SHADOW_TILT_QUAT).multiply(TMP_SHADOW_YAW_QUAT);

      const spread = 1 + Math.min(alt, 8) * 0.16;
      b.shadow.scale.set(spread * (0.75 + 0.25 * open), 1, spread);

      const slopeFade = 1 - smoothstep01(0.22, 0.72, slope);
      const pondField = this.townState ? evaluateAllPondsField(this.townState.ponds, sx, sz) : 0;
      const pondFade = 1 - smoothstep01(0.28, 0.58, pondField);
      let boundsFade = 1;
      if (this.townBounds) {
        const margin = Math.min(
          sx - this.townBounds.minMicroCol * CELL_WORLD_SIZE,
          (this.townBounds.maxMicroCol + 1) * CELL_WORLD_SIZE - sx,
          sz - this.townBounds.minMicroRow * CELL_WORLD_SIZE,
          (this.townBounds.maxMicroRow + 1) * CELL_WORLD_SIZE - sz,
        );
        boundsFade = smoothstep01(-0.2, 0.6, margin);
      }
      const shadowOpacity =
        Math.max(0, 0.36 - Math.min(alt, 9) * 0.026) *
        (0.35 + 0.65 * daylight) *
        slopeFade *
        pondFade *
        boundsFade;
      b.shadowMat.uniforms.uOpacity!.value = shadowOpacity;
      b.shadow.visible = shadowOpacity > 0.008;
    }
  }

  private clearAll(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]!);
    }
    if (this.leafGeo) {
      this.leafGeo.dispose();
      this.leafGeo = null;
    }
    if (this.leafMat) {
      this.leafMat.dispose();
      this.leafMat = null;
    }
    this.leafMesh = null;
    this.leaves = [];
    this.ducks = [];
    for (const d of this.deer) d.shadowMat.dispose();
    this.deer = [];
    this.rabbits = [];
    for (const b of this.birds) b.shadowMat.dispose();
    this.birds = [];
    this.openCells = [];
    this.openMeadowCells = [];
    this.occupancyGrid = null;
    this.lastLayoutSig = '';
    this.lastPathsRef = null;
    this.lastPathRotationsRef = null;
    this.cachedPathsSig = '';
    this.hasInitializedOnce = false;
  }

  public dispose(): void {
    this.clearAll();
    this.birdShadowGeo?.dispose();
    this.birdShadowGeo = null;
    this.deerShadowGeo?.dispose();
    this.deerShadowGeo = null;
  }
}
