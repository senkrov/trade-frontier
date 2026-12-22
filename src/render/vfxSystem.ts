import * as THREE from 'three';
import type { TreeSpecies } from '../core';
import type { QuackSharedUniforms } from './quackShader';

/** Maximum concurrent faceted debris/chip/leaf/spark instances (1 draw call). */
export const MAX_SHARD_PARTICLES = 220;
/** Maximum concurrent soft smoke/dust/wool billow instances (1 draw call). */
export const MAX_PUFF_PARTICLES = 140;

export type WorkVfxKind =
  | 'wood_chips'
  | 'stone_sparks'
  | 'wheat_chaff'
  | 'wool_tufts'
  | 'water_splash';

interface RgbSrgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function hexToSrgb(hex: number): RgbSrgb {
  return {
    r: ((hex >> 16) & 0xff) / 255,
    g: ((hex >> 8) & 0xff) / 255,
    b: (hex & 0xff) / 255,
  };
}

// Crisp sRGB-range palettes (passed directly into sRGB scene target without linear double-darkening)
const PALETTE_WOOD_CHIPS: readonly RgbSrgb[] = [
  hexToSrgb(0xc88e52),
  hexToSrgb(0xe2b676),
  hexToSrgb(0x8c5a30),
];
const PALETTE_STONE_SPARKS: readonly RgbSrgb[] = [
  hexToSrgb(0xfff1c2),
  hexToSrgb(0xdce6ec),
];
const PALETTE_STONE_DUST: readonly RgbSrgb[] = [
  hexToSrgb(0xe5e1d7),
  hexToSrgb(0xd3cfc5),
];
const PALETTE_WHEAT_CHAFF: readonly RgbSrgb[] = [
  hexToSrgb(0xf5cf58),
  hexToSrgb(0xe6b33c),
];
const PALETTE_WOOL_TUFTS: readonly RgbSrgb[] = [
  hexToSrgb(0xf6f2e6),
  hexToSrgb(0xece5d5),
];
const PALETTE_WATER_SPLASH: readonly RgbSrgb[] = [
  hexToSrgb(0x7ad4e6),
  hexToSrgb(0xd4f3fa),
];
const PALETTE_PLACEMENT_DUST: readonly RgbSrgb[] = [
  hexToSrgb(0xdfd2b5),
  hexToSrgb(0xcbb994),
];
const PALETTE_CELEBRATION_PUFFS: readonly RgbSrgb[] = [
  hexToSrgb(0xf6ecd6),
  hexToSrgb(0xefe1c2),
];
const PALETTE_SAWDUST_PUFFS: readonly RgbSrgb[] = [
  hexToSrgb(0xdcb989),
  hexToSrgb(0xc89e68),
];
const PALETTE_BOULDER_CHUNKS: readonly RgbSrgb[] = [
  hexToSrgb(0x7c868e),
  hexToSrgb(0x9aa3aa),
  hexToSrgb(0x5e6770),
  hexToSrgb(0xb2b9be),
];
const PALETTE_BOULDER_DUST: readonly RgbSrgb[] = [
  hexToSrgb(0xded9ce),
  hexToSrgb(0xcbc6ba),
];
const PALETTE_LEAVES_BY_SPECIES: Readonly<Record<TreeSpecies, readonly RgbSrgb[]>> = {
  OAK: [hexToSrgb(0x5fa944), hexToSrgb(0x8fd44e), hexToSrgb(0x3f803d)],
  PINE: [hexToSrgb(0x2f6d48), hexToSrgb(0x478858), hexToSrgb(0x25553d)],
  BIRCH: [hexToSrgb(0xdcc744), hexToSrgb(0x9bd64c), hexToSrgb(0xebd862)],
};
const PALETTE_FIREFLIES: readonly RgbSrgb[] = [
  hexToSrgb(0xeef77c),
  hexToSrgb(0xffe16e),
  hexToSrgb(0xd6f478),
];
const PALETTE_SEED_SOIL: readonly RgbSrgb[] = [
  hexToSrgb(0x8c5e38),
  hexToSrgb(0x6e4728),
  hexToSrgb(0xb07e4a),
];
const PALETTE_SPROUT_LEAVES: readonly RgbSrgb[] = [
  hexToSrgb(0x76bc46),
  hexToSrgb(0x9bd95a),
  hexToSrgb(0x559c3d),
];
const PALETTE_FISHING_SPRAY: readonly RgbSrgb[] = [
  hexToSrgb(0x6ad1e6),
  hexToSrgb(0xb2eef9),
  hexToSrgb(0xe8fbff),
];
const PALETTE_FISHING_MIST: readonly RgbSrgb[] = [
  hexToSrgb(0xc6f2fb),
  hexToSrgb(0xe6f9fd),
];
const PALETTE_POND_MIST: readonly RgbSrgb[] = [
  hexToSrgb(0xd8eef4),
  hexToSrgb(0xe6f4f7),
];
const PALETTE_MEADOW_WATER: readonly RgbSrgb[] = [
  hexToSrgb(0x6ccfe6),
  hexToSrgb(0xa3e7f7),
  hexToSrgb(0xdcf7fd),
];

const SMOKE_WARM_HEARTH: RgbSrgb = hexToSrgb(0xeee5d6);
const SMOKE_STORYBOOK_SLATE: RgbSrgb = hexToSrgb(0xdce2e6);

const TREE_FALL_DURATION = 0.62;
const TREE_SHRINK_DURATION = 0.95;
const TREE_TOTAL_DURATION = TREE_FALL_DURATION + TREE_SHRINK_DURATION;
const MAX_TREE_TILT_RAD = (82 * Math.PI) / 180;

// Reusable module-level scratch math objects (zero per-frame heap allocations)
const TMP_POS = new THREE.Vector3();
const TMP_SCALE = new THREE.Vector3();
const TMP_EULER = new THREE.Euler();
const TMP_QUAT = new THREE.Quaternion();
const TMP_MAT4 = new THREE.Matrix4();
const TMP_BOX3 = new THREE.Box3();

interface ShardParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  breezeX: number;
  breezeZ: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  sx: number;
  sy: number;
  sz: number;
  r: number;
  g: number;
  b: number;
  emissive: number;
  twinkleAmp: number;
  twinkleFreq: number;
  groundY: number;
  bounceFactor: number;
  age: number;
  maxAge: number;
}

interface PuffParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  accelY: number;
  drag: number;
  breezeX: number;
  breezeZ: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  rotY: number;
  vRotY: number;
  scaleStart: number;
  scaleEnd: number;
  squashY: number;
  r: number;
  g: number;
  b: number;
  baseAlpha: number;
  age: number;
  maxAge: number;
}

interface FallingTreeEntry {
  readonly pivot: THREE.Group;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly fallYaw: number;
  readonly canopyHeight: number;
  readonly species: TreeSpecies;
  age: number;
  impactEmitted: boolean;
}

function createEmptyShard(): ShardParticle {
  return {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    gravity: 8,
    drag: 1,
    breezeX: 0,
    breezeZ: 0,
    swayAmp: 0,
    swayFreq: 0,
    swayPhase: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    vrx: 0,
    vry: 0,
    vrz: 0,
    sx: 1,
    sy: 1,
    sz: 1,
    r: 1,
    g: 1,
    b: 1,
    emissive: 0,
    twinkleAmp: 0,
    twinkleFreq: 0,
    groundY: -999,
    bounceFactor: 0,
    age: 0,
    maxAge: 1,
  };
}

function createEmptyPuff(): PuffParticle {
  return {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    accelY: 0,
    drag: 0,
    breezeX: 0,
    breezeZ: 0,
    swayAmp: 0,
    swayFreq: 0,
    swayPhase: 0,
    rotY: 0,
    vRotY: 0,
    scaleStart: 0.5,
    scaleEnd: 1.2,
    squashY: 1,
    r: 1,
    g: 1,
    b: 1,
    baseAlpha: 0.5,
    age: 0,
    maxAge: 1,
  };
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Recomputes smooth radial sphere normals on an `IcosahedronGeometry` so the puff
 * Fresnel edge fade is seamlessly pillowy with zero faceted seams.
 */
function applySmoothRadialNormals(geo: THREE.BufferGeometry): void {
  const posAttr = geo.getAttribute('position');
  const normAttr = geo.getAttribute('normal');
  if (!posAttr || !normAttr) return;
  for (let i = 0; i < posAttr.count; i += 1) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    const len = Math.hypot(px, py, pz) || 1;
    normAttr.setXYZ(i, px / len, py / len, pz / len);
  }
  normAttr.needsUpdate = true;
}

function inferTreeSpecies(obj: THREE.Object3D): TreeSpecies {
  const udSpecies = obj.userData?.species;
  if (udSpecies === 'OAK' || udSpecies === 'PINE' || udSpecies === 'BIRCH') {
    return udSpecies;
  }
  const lower = obj.name.toLowerCase();
  if (lower.includes('pine')) return 'PINE';
  if (lower.includes('birch')) return 'BIRCH';
  return 'OAK';
}

// ---------------------------------------------------------------------------
// WebGL2 GLSL3 Shaders (matching Quack painterly sRGB scene target)
// ---------------------------------------------------------------------------

const SHARD_VERTEX_SHADER = /* glsl */ `
attribute vec3 aColor;
attribute float aEmissive;

varying vec3 vColor;
varying float vEmissive;
varying vec3 vWorldNormal;

void main() {
  vColor = aColor;
  vEmissive = aEmissive;

  mat4 localToWorld = modelMatrix;
  #ifdef USE_INSTANCING
    localToWorld = modelMatrix * instanceMatrix;
  #endif

  mat3 upper3 = mat3(localToWorld);
  float det3 = determinant(upper3);
  vec3 rawNorm = abs(det3) > 1e-6
    ? transpose(inverse(upper3)) * normal
    : upper3 * normal;
  float nLen = length(rawNorm);
  vWorldNormal = nLen > 1e-6 ? rawNorm / nLen : vec3(0.0, 1.0, 0.0);

  vec4 worldPos4 = localToWorld * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos4;
}
`;

const SHARD_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;

uniform vec3 uLightDir;
uniform vec3 uKeyColor;
uniform float uDaylight;
uniform float uTwilightWarmth;

varying vec3 vColor;
varying float vEmissive;
varying vec3 vWorldNormal;

vec3 linearToSRGBVec3(vec3 lin) {
  vec3 c = max(lin, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
  vec3 nWorld = normalize(vWorldNormal);
  vec3 lightDir = normalize(uLightDir);
  float ndl = dot(nWorld, lightDir) * 0.5 + 0.5;

  // Crisp painterly facet shading
  float shade = mix(0.74, 1.14, smoothstep(0.18, 0.86, ndl));

  // Soft Day/Dusk/Night modulation without linear-to-sRGB double-darkening
  vec3 keySrgb = linearToSRGBVec3(uKeyColor);
  float dayFactor = mix(0.48, 1.0, uDaylight);
  vec3 keyTint = mix(
    vec3(1.0),
    clamp(keySrgb * 1.05, vec3(0.68), vec3(1.12)),
    0.34 + uTwilightWarmth * 0.26
  );

  vec3 litCol = vColor * shade * dayFactor * keyTint;

  // Golden sparkles & mineral glints stay warmly glowing at Dusk & Night
  vec3 glowCol = vColor * (1.02 + 0.14 * ndl);
  vec3 finalCol = mix(litCol, glowCol, clamp(vEmissive, 0.0, 1.0));

  vec3 minFloor = vec3(18.0 / 255.0, 22.0 / 255.0, 23.0 / 255.0);
  vec3 maxCeil  = vec3(0.965, 0.960, 0.945);
  outColor = vec4(clamp(finalCol, minFloor, maxCeil), 1.0);
}
`;

const PUFF_VERTEX_SHADER = /* glsl */ `
attribute vec3 aColor;
attribute float aAlpha;

varying vec3 vColor;
varying float vAlpha;
varying vec3 vWorldNormal;
varying vec3 vViewNormal;

void main() {
  vColor = aColor;
  vAlpha = aAlpha;

  mat4 localToWorld = modelMatrix;
  #ifdef USE_INSTANCING
    localToWorld = modelMatrix * instanceMatrix;
  #endif

  mat3 upper3 = mat3(localToWorld);
  float det3 = determinant(upper3);
  vec3 rawNorm = abs(det3) > 1e-6
    ? transpose(inverse(upper3)) * normal
    : upper3 * normal;
  float nLen = length(rawNorm);
  vec3 worldNormal = nLen > 1e-6 ? rawNorm / nLen : vec3(0.0, 1.0, 0.0);

  vWorldNormal = worldNormal;
  vViewNormal = normalize((viewMatrix * vec4(worldNormal, 0.0)).xyz);

  vec4 worldPos4 = localToWorld * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos4;
}
`;

const PUFF_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;

uniform vec3 uLightDir;
uniform vec3 uKeyColor;
uniform float uDaylight;
uniform float uTwilightWarmth;

varying vec3 vColor;
varying float vAlpha;
varying vec3 vWorldNormal;
varying vec3 vViewNormal;

vec3 linearToSRGBVec3(vec3 lin) {
  vec3 c = max(lin, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
  vec3 nView = normalize(vViewNormal);
  float facing = clamp(nView.z, 0.0, 1.0);

  // Smooth storybook Fresnel soft-edge feathering
  float softRim = smoothstep(0.06, 0.76, facing);
  float alpha = clamp(vAlpha * pow(softRim, 1.35), 0.0, 0.90);
  if (alpha < 0.004) discard;

  vec3 nWorld = normalize(vWorldNormal);
  vec3 lightDir = normalize(uLightDir);
  float ndl = dot(nWorld, lightDir) * 0.5 + 0.5;
  float crownShade = mix(0.84, 1.09, smoothstep(0.14, 0.86, ndl));

  vec3 keySrgb = linearToSRGBVec3(uKeyColor);
  float dayFactor = mix(0.48, 1.0, uDaylight);
  vec3 keyTint = mix(
    vec3(1.0),
    clamp(keySrgb * 1.04, vec3(0.70), vec3(1.10)),
    0.34 + uTwilightWarmth * 0.28
  );

  // Gentle moonlit sky lift so chimney curls remain subtly legible at night
  vec3 nightSkyFill = vec3(0.14, 0.22, 0.34) * (1.0 - uDaylight) * 0.32;
  vec3 col = vColor * crownShade * dayFactor * keyTint + nightSkyFill;

  vec3 minFloor = vec3(18.0 / 255.0, 22.0 / 255.0, 23.0 / 255.0);
  vec3 maxCeil  = vec3(0.965, 0.960, 0.945);
  outColor = vec4(clamp(col, minFloor, maxCeil), alpha);
}
`;

/**
 * Pooled GPU World VFX system locked to at most 2 instanced draw calls:
 *  1. Faceted shard/debris/spark pool (`MAX_SHARD_PARTICLES = 220`)
 *  2. Soft Fresnel-feathered billow/smoke/dust pool (`MAX_PUFF_PARTICLES = 140`)
 * Plus lightweight lifecycle ownership for felled falling trees.
 *
 * Strictly stays on default render layer 0 (never pollutes shadow maps) and performs
 * zero per-frame allocations inside `update()`.
 */
export class WorldVfxSystem {
  public readonly group = new THREE.Group();

  private readonly shardGeometry: THREE.OctahedronGeometry;
  private readonly shardMaterial: THREE.ShaderMaterial;
  private readonly shardMesh: THREE.InstancedMesh;
  private readonly shardColors: Float32Array;
  private readonly shardEmissives: Float32Array;
  private readonly shardColorAttr: THREE.InstancedBufferAttribute;
  private readonly shardEmissiveAttr: THREE.InstancedBufferAttribute;
  private readonly shards: ShardParticle[];
  private shardCount = 0;

  private readonly puffGeometry: THREE.IcosahedronGeometry;
  private readonly puffMaterial: THREE.ShaderMaterial;
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly puffColors: Float32Array;
  private readonly puffAlphas: Float32Array;
  private readonly puffColorAttr: THREE.InstancedBufferAttribute;
  private readonly puffAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly puffs: PuffParticle[];
  private puffCount = 0;

  private readonly fallingTrees: FallingTreeEntry[] = [];
  private maxActiveShards = MAX_SHARD_PARTICLES;
  private maxActivePuffs = MAX_PUFF_PARTICLES;
  private rngState = 0x9e3779b9;

  constructor(sharedUniforms: QuackSharedUniforms) {
    this.group.name = 'WorldVfxPool';

    // 1. Faceted Crumb / Debris / Spark Pool
    this.shardGeometry = new THREE.OctahedronGeometry(0.065, 0);
    this.shardColors = new Float32Array(MAX_SHARD_PARTICLES * 3);
    this.shardEmissives = new Float32Array(MAX_SHARD_PARTICLES);
    this.shardColorAttr = new THREE.InstancedBufferAttribute(this.shardColors, 3);
    this.shardColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.shardEmissiveAttr = new THREE.InstancedBufferAttribute(this.shardEmissives, 1);
    this.shardEmissiveAttr.setUsage(THREE.DynamicDrawUsage);
    this.shardGeometry.setAttribute('aColor', this.shardColorAttr);
    this.shardGeometry.setAttribute('aEmissive', this.shardEmissiveAttr);

    this.shardMaterial = new THREE.ShaderMaterial({
      name: 'WorldVfxShards',
      glslVersion: THREE.GLSL3,
      transparent: false,
      depthTest: true,
      depthWrite: true,
      side: THREE.FrontSide,
      uniforms: {
        uLightDir: sharedUniforms.uLightDir,
        uKeyColor: sharedUniforms.uKeyColor,
        uDaylight: sharedUniforms.uDaylight,
        uTwilightWarmth: sharedUniforms.uTwilightWarmth,
      },
      vertexShader: SHARD_VERTEX_SHADER,
      fragmentShader: SHARD_FRAGMENT_SHADER,
    });

    this.shardMesh = new THREE.InstancedMesh(
      this.shardGeometry,
      this.shardMaterial,
      MAX_SHARD_PARTICLES,
    );
    this.shardMesh.name = 'VfxShardPool';
    this.shardMesh.count = 0;
    this.shardMesh.frustumCulled = false;
    this.shardMesh.castShadow = false;
    this.shardMesh.receiveShadow = false;
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.shardMesh);

    this.shards = new Array<ShardParticle>(MAX_SHARD_PARTICLES);
    for (let i = 0; i < MAX_SHARD_PARTICLES; i += 1) {
      this.shards[i] = createEmptyShard();
    }

    // 2. Soft Billow / Smoke / Dust Pool
    this.puffGeometry = new THREE.IcosahedronGeometry(0.20, 1);
    applySmoothRadialNormals(this.puffGeometry);
    this.puffColors = new Float32Array(MAX_PUFF_PARTICLES * 3);
    this.puffAlphas = new Float32Array(MAX_PUFF_PARTICLES);
    this.puffColorAttr = new THREE.InstancedBufferAttribute(this.puffColors, 3);
    this.puffColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.puffAlphaAttr = new THREE.InstancedBufferAttribute(this.puffAlphas, 1);
    this.puffAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.puffGeometry.setAttribute('aColor', this.puffColorAttr);
    this.puffGeometry.setAttribute('aAlpha', this.puffAlphaAttr);

    this.puffMaterial = new THREE.ShaderMaterial({
      name: 'WorldVfxPuffs',
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uLightDir: sharedUniforms.uLightDir,
        uKeyColor: sharedUniforms.uKeyColor,
        uDaylight: sharedUniforms.uDaylight,
        uTwilightWarmth: sharedUniforms.uTwilightWarmth,
      },
      vertexShader: PUFF_VERTEX_SHADER,
      fragmentShader: PUFF_FRAGMENT_SHADER,
    });

    this.puffMesh = new THREE.InstancedMesh(
      this.puffGeometry,
      this.puffMaterial,
      MAX_PUFF_PARTICLES,
    );
    this.puffMesh.name = 'VfxPuffPool';
    this.puffMesh.count = 0;
    this.puffMesh.frustumCulled = false;
    this.puffMesh.castShadow = false;
    this.puffMesh.receiveShadow = false;
    this.puffMesh.renderOrder = 6;
    this.puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.puffMesh);

    this.puffs = new Array<PuffParticle>(MAX_PUFF_PARTICLES);
    for (let i = 0; i < MAX_PUFF_PARTICLES; i += 1) {
      this.puffs[i] = createEmptyPuff();
    }
  }

  public get activeShardCount(): number {
    return this.shardCount;
  }

  public get activePuffCount(): number {
    return this.puffCount;
  }

  public get activeFallingTreeCount(): number {
    return this.fallingTrees.length;
  }

  private rand(): number {
    let s = this.rngState | 0;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.rngState = s;
    return (s >>> 0) / 4294967296;
  }

  private randRange(min: number, max: number): number {
    return min + (max - min) * this.rand();
  }

  private randInt(min: number, max: number): number {
    return min + Math.floor(this.rand() * (max - min + 1));
  }

  private pickPalette(palette: readonly RgbSrgb[]): RgbSrgb {
    const idx = Math.floor(this.rand() * palette.length);
    return palette[idx] ?? palette[0]!;
  }

  public setBudgetScale(scale: number): void {
    const s = Math.max(0.25, Math.min(1.0, scale));
    this.maxActiveShards = Math.max(24, Math.round(MAX_SHARD_PARTICLES * s));
    this.maxActivePuffs = Math.max(20, Math.round(MAX_PUFF_PARTICLES * s));
    if (this.shardCount > this.maxActiveShards) {
      this.shardCount = this.maxActiveShards;
      this.shardMesh.count = this.shardCount;
    }
    if (this.puffCount > this.maxActivePuffs) {
      this.puffCount = this.maxActivePuffs;
      this.puffMesh.count = this.puffCount;
    }
  }

  private acquireShard(): ShardParticle {
    const cap = this.maxActiveShards;
    if (this.shardCount < cap) {
      const slot = this.shards[this.shardCount]!;
      this.shardCount += 1;
      return slot;
    }
    // Pool full: recycle the oldest particle (highest age/maxAge ratio) with zero allocation
    let oldestIdx = 0;
    let oldestRatio = -1;
    for (let i = 0; i < cap; i += 1) {
      const p = this.shards[i]!;
      const ratio = p.age / Math.max(0.001, p.maxAge);
      if (ratio > oldestRatio) {
        oldestRatio = ratio;
        oldestIdx = i;
      }
    }
    return this.shards[oldestIdx]!;
  }

  private acquirePuff(): PuffParticle {
    const cap = this.maxActivePuffs;
    if (this.puffCount < cap) {
      const slot = this.puffs[this.puffCount]!;
      this.puffCount += 1;
      return slot;
    }
    let oldestIdx = 0;
    let oldestRatio = -1;
    for (let i = 0; i < cap; i += 1) {
      const p = this.puffs[i]!;
      const ratio = p.age / Math.max(0.001, p.maxAge);
      if (ratio > oldestRatio) {
        oldestRatio = ratio;
        oldestIdx = i;
      }
    }
    return this.puffs[oldestIdx]!;
  }

  /**
   * Emits a localized burst matching a villager work strike or harvest action.
   */
  public emitWorkImpact(
    kind: WorkVfxKind,
    x: number,
    y: number,
    z: number,
    dirX = 0,
    dirZ = 0,
  ): void {
    const dirLen = Math.hypot(dirX, dirZ);
    const hasDir = dirLen > 1e-4;
    const baseAngle = hasDir ? Math.atan2(dirZ, dirX) : 0;

    switch (kind) {
      case 'wood_chips': {
        const count = this.randInt(4, 6);
        for (let i = 0; i < count; i += 1) {
          const p = this.acquireShard();
          const col = this.pickPalette(PALETTE_WOOD_CHIPS);
          const angle = hasDir
            ? baseAngle + this.randRange(-1.15, 1.15)
            : this.randRange(0, Math.PI * 2);
          const speed = this.randRange(1.05, 2.25);
          const scale = this.randRange(0.85, 1.30);

          p.x = x + this.randRange(-0.10, 0.10);
          p.y = y + this.randRange(-0.04, 0.14);
          p.z = z + this.randRange(-0.10, 0.10);
          p.vx = Math.cos(angle) * speed;
          p.vy = this.randRange(1.55, 2.75);
          p.vz = Math.sin(angle) * speed;
          p.gravity = 8.4;
          p.drag = 0.8;
          p.breezeX = 0;
          p.breezeZ = 0;
          p.swayAmp = 0;
          p.swayFreq = 0;
          p.swayPhase = 0;
          p.rx = this.randRange(0, Math.PI * 2);
          p.ry = this.randRange(0, Math.PI * 2);
          p.rz = this.randRange(0, Math.PI * 2);
          p.vrx = this.randRange(-11, 11);
          p.vry = this.randRange(-9, 9);
          p.vrz = this.randRange(-11, 11);
          p.sx = 1.48 * scale;
          p.sy = 0.42 * scale;
          p.sz = 0.72 * scale;
          p.r = col.r;
          p.g = col.g;
          p.b = col.b;
          p.emissive = 0.0;
          p.twinkleAmp = 0;
          p.twinkleFreq = 0;
          p.groundY = Math.max(-0.22, y - 0.52);
          p.bounceFactor = 0.26;
          p.age = 0;
          p.maxAge = this.randRange(0.46, 0.72);
        }
        break;
      }

      case 'stone_sparks': {
        const sparkCount = this.randInt(3, 5);
        for (let i = 0; i < sparkCount; i += 1) {
          const p = this.acquireShard();
          const col = this.pickPalette(PALETTE_STONE_SPARKS);
          const angle = hasDir
            ? baseAngle + this.randRange(-1.1, 1.1)
            : this.randRange(0, Math.PI * 2);
          const speed = this.randRange(1.45, 2.65);
          const scale = this.randRange(0.65, 0.98);

          p.x = x + this.randRange(-0.08, 0.08);
          p.y = y + this.randRange(-0.02, 0.12);
          p.z = z + this.randRange(-0.08, 0.08);
          p.vx = Math.cos(angle) * speed;
          p.vy = this.randRange(1.50, 2.55);
          p.vz = Math.sin(angle) * speed;
          p.gravity = 7.4;
          p.drag = 1.2;
          p.breezeX = 0;
          p.breezeZ = 0;
          p.swayAmp = 0;
          p.swayFreq = 0;
          p.swayPhase = 0;
          p.rx = this.randRange(0, Math.PI * 2);
          p.ry = this.randRange(0, Math.PI * 2);
          p.rz = this.randRange(0, Math.PI * 2);
          p.vrx = this.randRange(-14, 14);
          p.vry = this.randRange(-14, 14);
          p.vrz = this.randRange(-14, 14);
          p.sx = 0.85 * scale;
          p.sy = 1.10 * scale;
          p.sz = 0.85 * scale;
          p.r = col.r;
          p.g = col.g;
          p.b = col.b;
          p.emissive = 0.75;
          p.twinkleAmp = 0.18;
          p.twinkleFreq = this.randRange(24, 34);
          p.groundY = Math.max(-0.22, y - 0.50);
          p.bounceFactor = 0.22;
          p.age = 0;
          p.maxAge = this.randRange(0.30, 0.48);
        }

        // 2 tiny pale limestone dust puffs
        for (let i = 0; i < 2; i += 1) {
          const puff = this.acquirePuff();
          const col = this.pickPalette(PALETTE_STONE_DUST);
          const angle = hasDir
            ? baseAngle + this.randRange(-1.2, 1.2)
            : this.randRange(0, Math.PI * 2);
          const speed = this.randRange(0.35, 0.78);

          puff.x = x + this.randRange(-0.10, 0.10);
          puff.y = y + this.randRange(0.02, 0.12);
          puff.z = z + this.randRange(-0.10, 0.10);
          puff.vx = Math.cos(angle) * speed;
          puff.vy = this.randRange(0.28, 0.52);
          puff.vz = Math.sin(angle) * speed;
          puff.accelY = -0.15;
          puff.drag = 2.6;
          puff.breezeX = 0.10;
          puff.breezeZ = 0.07;
          puff.swayAmp = 0.08;
          puff.swayFreq = 2.4;
          puff.swayPhase = this.randRange(0, Math.PI * 2);
          puff.rotY = this.randRange(0, Math.PI * 2);
          puff.vRotY = this.randRange(-1.2, 1.2);
          puff.scaleStart = this.randRange(0.22, 0.30);
          puff.scaleEnd = this.randRange(0.56, 0.74);
          puff.squashY = 0.85;
          puff.r = col.r;
          puff.g = col.g;
          puff.b = col.b;
          puff.baseAlpha = 0.52;
          puff.age = 0;
          puff.maxAge = this.randRange(0.48, 0.70);
        }
        break;
      }

      case 'wheat_chaff': {
        const count = this.randInt(4, 6);
        for (let i = 0; i < count; i += 1) {
          const p = this.acquireShard();
          const col = this.pickPalette(PALETTE_WHEAT_CHAFF);
          const angle = hasDir
            ? baseAngle + this.randRange(-1.4, 1.4)
            : this.randRange(0, Math.PI * 2);
          const speed = this.randRange(0.45, 1.15);
          const scale = this.randRange(0.75, 1.15);

          p.x = x + this.randRange(-0.16, 0.16);
          p.y = y + this.randRange(0.02, 0.22);
          p.z = z + this.randRange(-0.16, 0.16);
          p.vx = Math.cos(angle) * speed;
          p.vy = this.randRange(0.70, 1.35);
          p.vz = Math.sin(angle) * speed;
          p.gravity = 1.25;
          p.drag = 2.6;
          p.breezeX = 0.22;
          p.breezeZ = 0.15;
          p.swayAmp = 0.42;
          p.swayFreq = this.randRange(3.6, 5.4);
          p.swayPhase = this.randRange(0, Math.PI * 2);
          p.rx = this.randRange(0, Math.PI * 2);
          p.ry = this.randRange(0, Math.PI * 2);
          p.rz = this.randRange(0, Math.PI * 2);
          p.vrx = this.randRange(-5.5, 5.5);
          p.vry = this.randRange(-4.5, 4.5);
          p.vrz = this.randRange(-5.5, 5.5);
          p.sx = 1.38 * scale;
          p.sy = 0.34 * scale;
          p.sz = 0.56 * scale;
          p.r = col.r;
          p.g = col.g;
          p.b = col.b;
          p.emissive = 0.08;
          p.twinkleAmp = 0;
          p.twinkleFreq = 0;
          p.groundY = Math.max(-0.22, y - 0.35);
          p.bounceFactor = 0.05;
          p.age = 0;
          p.maxAge = this.randRange(0.75, 1.18);
        }
        break;
      }

      case 'wool_tufts': {
        const count = this.randInt(2, 3);
        for (let i = 0; i < count; i += 1) {
          const puff = this.acquirePuff();
          const col = this.pickPalette(PALETTE_WOOL_TUFTS);
          const angle = hasDir
            ? baseAngle + this.randRange(-1.5, 1.5)
            : this.randRange(0, Math.PI * 2);
          const speed = this.randRange(0.24, 0.56);

          puff.x = x + this.randRange(-0.14, 0.14);
          puff.y = y + this.randRange(0.05, 0.22);
          puff.z = z + this.randRange(-0.14, 0.14);
          puff.vx = Math.cos(angle) * speed;
          puff.vy = this.randRange(0.34, 0.62);
          puff.vz = Math.sin(angle) * speed;
          puff.accelY = -0.18;
          puff.drag = 1.8;
          puff.breezeX = 0.16;
          puff.breezeZ = 0.11;
          puff.swayAmp = 0.24;
          puff.swayFreq = this.randRange(2.2, 3.4);
          puff.swayPhase = this.randRange(0, Math.PI * 2);
          puff.rotY = this.randRange(0, Math.PI * 2);
          puff.vRotY = this.randRange(-1.0, 1.0);
          puff.scaleStart = this.randRange(0.28, 0.36);
          puff.scaleEnd = this.randRange(0.62, 0.80);
          puff.squashY = 0.94;
          puff.r = col.r;
          puff.g = col.g;
          puff.b = col.b;
          puff.baseAlpha = 0.74;
          puff.age = 0;
          puff.maxAge = this.randRange(0.95, 1.42);
        }
        break;
      }

      case 'water_splash': {
        const count = this.randInt(5, 7);
        for (let i = 0; i < count; i += 1) {
          const p = this.acquireShard();
          const col = this.pickPalette(PALETTE_WATER_SPLASH);
          const angle = hasDir
            ? baseAngle + this.randRange(-1.35, 1.35)
            : this.randRange(0, Math.PI * 2);
          const speed = this.randRange(0.92, 1.95);
          const scale = this.randRange(0.72, 1.16);

          p.x = x + this.randRange(-0.12, 0.12);
          p.y = y + this.randRange(0.0, 0.08);
          p.z = z + this.randRange(-0.12, 0.12);
          p.vx = Math.cos(angle) * speed;
          p.vy = this.randRange(1.90, 3.10);
          p.vz = Math.sin(angle) * speed;
          p.gravity = 10.4;
          p.drag = 0.45;
          p.breezeX = 0;
          p.breezeZ = 0;
          p.swayAmp = 0;
          p.swayFreq = 0;
          p.swayPhase = 0;
          p.rx = this.randRange(0, Math.PI * 2);
          p.ry = this.randRange(0, Math.PI * 2);
          p.rz = this.randRange(0, Math.PI * 2);
          p.vrx = this.randRange(-8, 8);
          p.vry = this.randRange(-6, 6);
          p.vrz = this.randRange(-8, 8);
          p.sx = 0.76 * scale;
          p.sy = 1.32 * scale;
          p.sz = 0.76 * scale;
          p.r = col.r;
          p.g = col.g;
          p.b = col.b;
          p.emissive = 0.16;
          p.twinkleAmp = 0;
          p.twinkleFreq = 0;
          p.groundY = y - 0.18;
          p.bounceFactor = 0.12;
          p.age = 0;
          p.maxAge = this.randRange(0.42, 0.66);
        }
        break;
      }
    }
  }

  /**
   * Emits a soft curling chimney or bakery oven smoke puff drifting gently with the island breeze.
   */
  public emitSmokePuff(x: number, y: number, z: number, warmHearth = false): void {
    const puff = this.acquirePuff();
    const base = warmHearth ? SMOKE_WARM_HEARTH : SMOKE_STORYBOOK_SLATE;
    const toneJitter = this.randRange(-0.025, 0.025);

    puff.x = x + this.randRange(-0.06, 0.06);
    puff.y = y + this.randRange(-0.02, 0.04);
    puff.z = z + this.randRange(-0.06, 0.06);
    puff.vx = this.randRange(-0.05, 0.05);
    puff.vy = this.randRange(0.42, 0.62);
    puff.vz = this.randRange(-0.05, 0.05);
    puff.accelY = -0.04;
    puff.drag = 0.45;
    puff.breezeX = 0.18;
    puff.breezeZ = 0.12;
    puff.swayAmp = 0.16;
    puff.swayFreq = this.randRange(1.4, 2.0);
    puff.swayPhase = this.randRange(0, Math.PI * 2);
    puff.rotY = this.randRange(0, Math.PI * 2);
    puff.vRotY = this.randRange(-0.55, 0.55);
    puff.scaleStart = this.randRange(0.42, 0.48);
    puff.scaleEnd = this.randRange(1.38, 1.52);
    puff.squashY = 0.96;
    puff.r = clamp01(base.r + toneJitter);
    puff.g = clamp01(base.g + toneJitter);
    puff.b = clamp01(base.b + toneJitter);
    puff.baseAlpha = warmHearth ? 0.56 : 0.50;
    puff.age = 0;
    puff.maxAge = this.randRange(2.4, 3.2);
  }

  /**
   * Emits an expanding ring of warm sunlit meadow dust puffs around a newly placed building footprint.
   */
  public emitPlacementDust(
    x: number,
    y: number,
    z: number,
    footprintRadius = 1.6,
  ): void {
    const count = this.randInt(10, 14);
    const radius = Math.max(0.45, footprintRadius);
    const step = (Math.PI * 2) / count;
    const phaseOffset = this.randRange(0, Math.PI * 2);

    for (let i = 0; i < count; i += 1) {
      const puff = this.acquirePuff();
      const col = this.pickPalette(PALETTE_PLACEMENT_DUST);
      const angle = phaseOffset + i * step + this.randRange(-step * 0.25, step * 0.25);
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const spawnR = radius * this.randRange(0.68, 0.96);
      const outSpeed = this.randRange(1.15, 2.05);

      puff.x = x + ca * spawnR;
      puff.y = y + this.randRange(0.08, 0.20);
      puff.z = z + sa * spawnR;
      puff.vx = ca * outSpeed;
      puff.vy = this.randRange(0.32, 0.62);
      puff.vz = sa * outSpeed;
      puff.accelY = -0.30;
      puff.drag = 3.1;
      puff.breezeX = 0.08;
      puff.breezeZ = 0.05;
      puff.swayAmp = 0.06;
      puff.swayFreq = 2.0;
      puff.swayPhase = this.randRange(0, Math.PI * 2);
      puff.rotY = this.randRange(0, Math.PI * 2);
      puff.vRotY = this.randRange(-1.1, 1.1);
      puff.scaleStart = this.randRange(0.50, 0.66);
      puff.scaleEnd = this.randRange(1.18, 1.50);
      puff.squashY = 0.72;
      puff.r = col.r;
      puff.g = col.g;
      puff.b = col.b;
      puff.baseAlpha = 0.62;
      puff.age = 0;
      puff.maxAge = this.randRange(0.55, 0.85);
    }
  }

  /**
   * Emits a single subtle, pale-gold ambient twinkle above an active 1-tap Nature Find
   * so berries, branches & pebbles catch the eye organically without floating UI clutter.
   */
  public emitNatureGlint(x: number, y: number, z: number): void {
    const p = this.acquireShard();
    const angle = this.randRange(0, Math.PI * 2);
    const radius = this.randRange(0.04, 0.24);
    p.x = x + Math.cos(angle) * radius;
    p.y = y + this.randRange(0.14, 0.30);
    p.z = z + Math.sin(angle) * radius;
    p.vx = Math.cos(angle) * 0.06;
    p.vy = this.randRange(0.28, 0.44);
    p.vz = Math.sin(angle) * 0.06;
    p.gravity = 0.0;
    p.drag = 0.85;
    p.breezeX = 0.04;
    p.breezeZ = 0.03;
    p.swayAmp = 0.14;
    p.swayFreq = this.randRange(3.2, 4.8);
    p.swayPhase = this.randRange(0, Math.PI * 2);
    p.rx = this.randRange(0, Math.PI * 2);
    p.ry = this.randRange(0, Math.PI * 2);
    p.rz = this.randRange(0, Math.PI * 2);
    p.vrx = this.randRange(-2.0, 2.0);
    p.vry = this.randRange(-3.2, 3.2);
    p.vrz = this.randRange(-2.0, 2.0);
    p.sx = 0.56;
    p.sy = 0.92;
    p.sz = 0.56;
    p.r = 1.0;
    p.g = 0.94;
    p.b = 0.68;
    p.emissive = 1.0;
    p.twinkleAmp = 0.34;
    p.twinkleFreq = 14.0;
    p.groundY = -999;
    p.bounceFactor = 0;
    p.age = 0;
    p.maxAge = this.randRange(0.75, 1.05);
  }

  /**
   * Emits 3–4 lightweight soft cerulean-aqua droplets arching gently downward from a villager's
   * watering can spout `(x, y, z)` in direction `(dirX, dirZ)`.
   * Reuses `VfxShardPool` (zero new draw calls) and respects pool headroom so ambient watering
   * never starves gameplay bursts.
   */
  public emitMeadowWaterSpray(
    x: number,
    y: number,
    z: number,
    dirX = 0,
    dirZ = 1,
  ): void {
    const headroomCap = Math.max(16, this.maxActiveShards - 28);
    if (this.shardCount >= headroomCap) {
      return;
    }

    const dirLen = Math.hypot(dirX, dirZ);
    const nx = dirLen > 1e-4 ? dirX / dirLen : 0;
    const nz = dirLen > 1e-4 ? dirZ / dirLen : 1;
    const px = -nz;
    const pz = nx;

    const count = this.randInt(3, 4);
    for (let i = 0; i < count; i += 1) {
      if (this.shardCount >= headroomCap) break;
      const p = this.acquireShard();
      const col = this.pickPalette(PALETTE_MEADOW_WATER);
      const fwdSpeed = this.randRange(0.46, 0.88);
      const spreadSpeed = this.randRange(-0.22, 0.22);
      const scale = this.randRange(0.46, 0.68);
      const jitterPerp = this.randRange(-0.035, 0.035);

      p.x = x + px * jitterPerp + nx * this.randRange(0.0, 0.04);
      p.y = y + this.randRange(-0.025, 0.025);
      p.z = z + pz * jitterPerp + nz * this.randRange(0.0, 0.04);
      p.vx = nx * fwdSpeed + px * spreadSpeed;
      p.vy = this.randRange(0.10, 0.36);
      p.vz = nz * fwdSpeed + pz * spreadSpeed;
      p.gravity = 6.8;
      p.drag = 0.45;
      p.breezeX = 0;
      p.breezeZ = 0;
      p.swayAmp = 0;
      p.swayFreq = 0;
      p.swayPhase = 0;
      p.rx = this.randRange(0, Math.PI * 2);
      p.ry = this.randRange(0, Math.PI * 2);
      p.rz = this.randRange(0, Math.PI * 2);
      p.vrx = this.randRange(-4.5, 4.5);
      p.vry = this.randRange(-3.5, 3.5);
      p.vrz = this.randRange(-4.5, 4.5);
      p.sx = 0.62 * scale;
      p.sy = 1.24 * scale;
      p.sz = 0.62 * scale;
      p.r = col.r;
      p.g = col.g;
      p.b = col.b;
      p.emissive = 0.18;
      p.twinkleAmp = 0.12;
      p.twinkleFreq = this.randRange(12, 18);
      p.groundY = Math.max(-0.22, y - 0.62);
      p.bounceFactor = 0.12;
      p.age = 0;
      p.maxAge = this.randRange(0.36, 0.52);
    }
  }

  /**
   * Emits a single zero-bloat dusk/night firefly mote using the existing pooled `VfxShardPool`
   * (zero extra draw calls, zero heap allocations). Yields headroom when pool is busy.
   */
  public emitFirefly(x: number, y: number, z: number): boolean {
    if (this.shardCount >= Math.max(16, this.maxActiveShards - 28)) {
      return false;
    }
    const p = this.acquireShard();
    const col = this.pickPalette(PALETTE_FIREFLIES);
    const angle = this.randRange(0, Math.PI * 2);
    const driftSpeed = this.randRange(0.06, 0.16);
    const scale = this.randRange(1.25, 1.68);

    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = Math.cos(angle) * driftSpeed;
    p.vy = this.randRange(0.02, 0.08);
    p.vz = Math.sin(angle) * driftSpeed;
    p.gravity = 0.0;
    p.drag = 0.35;
    p.breezeX = 0.05;
    p.breezeZ = 0.035;
    p.swayAmp = this.randRange(0.24, 0.42);
    p.swayFreq = this.randRange(1.15, 1.95);
    p.swayPhase = this.randRange(0, Math.PI * 2);
    p.rx = this.randRange(0, Math.PI * 2);
    p.ry = this.randRange(0, Math.PI * 2);
    p.rz = this.randRange(0, Math.PI * 2);
    p.vrx = this.randRange(-0.8, 0.8);
    p.vry = this.randRange(-1.2, 1.2);
    p.vrz = this.randRange(-0.8, 0.8);
    p.sx = 1.0 * scale;
    p.sy = 1.12 * scale;
    p.sz = 1.0 * scale;
    p.r = col.r;
    p.g = col.g;
    p.b = col.b;
    p.emissive = 1.0;
    p.twinkleAmp = 0.46;
    p.twinkleFreq = this.randRange(3.1, 4.9);
    p.groundY = -999;
    p.bounceFactor = 0;
    p.age = 0;
    p.maxAge = this.randRange(3.6, 6.0);
    return true;
  }

  /**
   * Emits a warm rising celebration burst of glowing sparkles + subtle cream puffs for
   * build/upgrade completions, manual collects, or Hauler dropoffs.
   */
  public emitCelebrationBurst(
    x: number,
    y: number,
    z: number,
    colorHex = 0xf7d060,
    count = 12,
  ): void {
    const safeCount = Math.max(0, Math.min(36, Math.round(count)));
    const baseR = ((colorHex >> 16) & 0xff) / 255;
    const baseG = ((colorHex >> 8) & 0xff) / 255;
    const baseB = (colorHex & 0xff) / 255;

    for (let i = 0; i < safeCount; i += 1) {
      const p = this.acquireShard();
      const angle = (i / Math.max(1, safeCount)) * Math.PI * 2 + this.randRange(-0.28, 0.28);
      const speed = this.randRange(0.55, 1.65);
      const scale = this.randRange(0.90, 1.42);
      const highlightMix = this.rand() < 0.35 ? 0.42 : 0.0;

      p.x = x + Math.cos(angle) * this.randRange(0.05, 0.35);
      p.y = y + this.randRange(0.0, 0.30);
      p.z = z + Math.sin(angle) * this.randRange(0.05, 0.35);
      p.vx = Math.cos(angle) * speed;
      p.vy = this.randRange(1.45, 2.55);
      p.vz = Math.sin(angle) * speed;
      p.gravity = 1.45;
      p.drag = 1.85;
      p.breezeX = 0.08;
      p.breezeZ = 0.06;
      p.swayAmp = 0.22;
      p.swayFreq = this.randRange(4.0, 6.2);
      p.swayPhase = this.randRange(0, Math.PI * 2);
      p.rx = this.randRange(0, Math.PI * 2);
      p.ry = this.randRange(0, Math.PI * 2);
      p.rz = this.randRange(0, Math.PI * 2);
      p.vrx = this.randRange(-5.5, 5.5);
      p.vry = this.randRange(-7.5, 7.5);
      p.vrz = this.randRange(-5.5, 5.5);
      p.sx = 0.86 * scale;
      p.sy = 1.38 * scale;
      p.sz = 0.86 * scale;
      p.r = baseR + (1.0 - baseR) * highlightMix;
      p.g = baseG + (0.97 - baseG) * highlightMix;
      p.b = baseB + (0.85 - baseB) * highlightMix;
      p.emissive = 0.9;
      p.twinkleAmp = 0.24;
      p.twinkleFreq = this.randRange(16, 26);
      p.groundY = -999;
      p.bounceFactor = 0;
      p.age = 0;
      p.maxAge = this.randRange(0.75, 1.22);
    }

    // 3 subtle warm cream puffs
    for (let i = 0; i < 3; i += 1) {
      const puff = this.acquirePuff();
      const col = this.pickPalette(PALETTE_CELEBRATION_PUFFS);
      const angle = (i / 3) * Math.PI * 2 + this.randRange(-0.4, 0.4);
      const speed = this.randRange(0.32, 0.68);

      puff.x = x + Math.cos(angle) * 0.22;
      puff.y = y + this.randRange(0.05, 0.25);
      puff.z = z + Math.sin(angle) * 0.22;
      puff.vx = Math.cos(angle) * speed;
      puff.vy = this.randRange(0.46, 0.76);
      puff.vz = Math.sin(angle) * speed;
      puff.accelY = -0.18;
      puff.drag = 2.0;
      puff.breezeX = 0.10;
      puff.breezeZ = 0.08;
      puff.swayAmp = 0.10;
      puff.swayFreq = 2.2;
      puff.swayPhase = this.randRange(0, Math.PI * 2);
      puff.rotY = this.randRange(0, Math.PI * 2);
      puff.vRotY = this.randRange(-0.9, 0.9);
      puff.scaleStart = this.randRange(0.38, 0.48);
      puff.scaleEnd = this.randRange(1.05, 1.28);
      puff.squashY = 0.92;
      puff.r = col.r;
      puff.g = col.g;
      puff.b = col.b;
      puff.baseAlpha = 0.44;
      puff.age = 0;
      puff.maxAge = this.randRange(0.65, 0.95);
    }
  }

  /**
   * Emits a warm gold + creamy-ivory double celebration burst at `roofY` plus a crisp
   * expanding dust ring at `groundY` (boosted on visual tier evolution, strictly within the
   * existing 2-draw-call `VfxShardPool` + `VfxPuffPool`).
   */
  public emitUpgradeCelebration(
    x: number,
    roofY: number,
    z: number,
    groundY: number,
    radius: number,
    isTierEvolve: boolean,
  ): void {
    const primaryCount = isTierEvolve ? 18 : 12;
    const secondaryCount = isTierEvolve ? 12 : 7;
    this.emitCelebrationBurst(x, roofY, z, 0xf7d060, primaryCount);
    this.emitCelebrationBurst(
      x,
      roofY + (isTierEvolve ? 0.36 : 0.22),
      z,
      0xfff4d6,
      secondaryCount,
    );
    this.emitPlacementDust(
      x,
      groundY,
      z,
      Math.max(0.65, radius * (isTierEvolve ? 1.12 : 0.92)),
    );

    if (isTierEvolve) {
      const eaveR = Math.max(0.45, radius * 0.55);
      for (let i = 0; i < 4; i += 1) {
        const p = this.acquireShard();
        const angle = (i / 4) * Math.PI * 2 + this.randRange(-0.25, 0.25);
        const speed = this.randRange(0.42, 0.88);
        const scale = this.randRange(1.05, 1.38);

        p.x = x + Math.cos(angle) * eaveR;
        p.y = roofY + this.randRange(0.10, 0.32);
        p.z = z + Math.sin(angle) * eaveR;
        p.vx = Math.cos(angle) * speed;
        p.vy = this.randRange(2.05, 3.05);
        p.vz = Math.sin(angle) * speed;
        p.gravity = 1.25;
        p.drag = 1.65;
        p.breezeX = 0.08;
        p.breezeZ = 0.06;
        p.swayAmp = 0.26;
        p.swayFreq = this.randRange(4.2, 6.0);
        p.swayPhase = this.randRange(0, Math.PI * 2);
        p.rx = this.randRange(0, Math.PI * 2);
        p.ry = this.randRange(0, Math.PI * 2);
        p.rz = this.randRange(0, Math.PI * 2);
        p.vrx = this.randRange(-5.0, 5.0);
        p.vry = this.randRange(-7.0, 7.0);
        p.vrz = this.randRange(-5.0, 5.0);
        p.sx = 0.92 * scale;
        p.sy = 1.48 * scale;
        p.sz = 0.92 * scale;
        p.r = 1.0;
        p.g = 0.89;
        p.b = 0.48;
        p.emissive = 0.96;
        p.twinkleAmp = 0.30;
        p.twinkleFreq = this.randRange(16, 24);
        p.groundY = -999;
        p.bounceFactor = 0;
        p.age = 0;
        p.maxAge = this.randRange(0.95, 1.42);
      }
    }
  }

  /**
   * Emits an ultra-gentle, slow-drifting low-alpha (`0.14`) mist puff skimming above dusk/night
   * ponds using `VfxPuffPool` (yields headroom when the puff pool is busy).
   */
  public emitPondMistWisp(x: number, y: number, z: number): void {
    if (this.puffCount >= Math.max(12, this.maxActivePuffs - 18)) {
      return;
    }
    const puff = this.acquirePuff();
    const col = this.pickPalette(PALETTE_POND_MIST);

    puff.x = x + this.randRange(-0.18, 0.18);
    puff.y = y + this.randRange(0.06, 0.16);
    puff.z = z + this.randRange(-0.18, 0.18);
    puff.vx = this.randRange(-0.04, 0.04);
    puff.vy = this.randRange(0.05, 0.11);
    puff.vz = this.randRange(-0.04, 0.04);
    puff.accelY = -0.008;
    puff.drag = 0.55;
    puff.breezeX = 0.11;
    puff.breezeZ = 0.075;
    puff.swayAmp = 0.10;
    puff.swayFreq = this.randRange(0.7, 1.15);
    puff.swayPhase = this.randRange(0, Math.PI * 2);
    puff.rotY = this.randRange(0, Math.PI * 2);
    puff.vRotY = this.randRange(-0.22, 0.22);
    puff.scaleStart = this.randRange(0.85, 1.10);
    puff.scaleEnd = this.randRange(1.85, 2.35);
    puff.squashY = 0.36;
    puff.r = col.r;
    puff.g = col.g;
    puff.b = col.b;
    puff.baseAlpha = 0.14;
    puff.age = 0;
    puff.maxAge = this.randRange(3.6, 5.2);
  }

  /**
   * Emits warm garden loam crumbs, tiny fresh sprout-green leaf flecks & soft sunlit soil puffs
   * when planting seeds in a Farm Plot.
   */
  public emitSeedPlantPuff(x: number, y: number, z: number): void {
    const soilCount = this.randInt(5, 7);
    for (let i = 0; i < soilCount; i += 1) {
      const p = this.acquireShard();
      const col = this.pickPalette(PALETTE_SEED_SOIL);
      const angle = (i / soilCount) * Math.PI * 2 + this.randRange(-0.4, 0.4);
      const speed = this.randRange(0.65, 1.45);
      const scale = this.randRange(0.68, 1.08);

      p.x = x + Math.cos(angle) * this.randRange(0.08, 0.45);
      p.y = y + this.randRange(0.02, 0.16);
      p.z = z + Math.sin(angle) * this.randRange(0.08, 0.45);
      p.vx = Math.cos(angle) * speed;
      p.vy = this.randRange(1.25, 2.25);
      p.vz = Math.sin(angle) * speed;
      p.gravity = 7.8;
      p.drag = 1.1;
      p.breezeX = 0;
      p.breezeZ = 0;
      p.swayAmp = 0;
      p.swayFreq = 0;
      p.swayPhase = 0;
      p.rx = this.randRange(0, Math.PI * 2);
      p.ry = this.randRange(0, Math.PI * 2);
      p.rz = this.randRange(0, Math.PI * 2);
      p.vrx = this.randRange(-9, 9);
      p.vry = this.randRange(-8, 8);
      p.vrz = this.randRange(-9, 9);
      p.sx = 1.05 * scale;
      p.sy = 0.78 * scale;
      p.sz = 0.92 * scale;
      p.r = col.r;
      p.g = col.g;
      p.b = col.b;
      p.emissive = 0;
      p.twinkleAmp = 0;
      p.twinkleFreq = 0;
      p.groundY = Math.max(-0.22, y - 0.28);
      p.bounceFactor = 0.18;
      p.age = 0;
      p.maxAge = this.randRange(0.45, 0.72);
    }

    const leafCount = this.randInt(4, 6);
    for (let i = 0; i < leafCount; i += 1) {
      const p = this.acquireShard();
      const col = this.pickPalette(PALETTE_SPROUT_LEAVES);
      const angle = (i / leafCount) * Math.PI * 2 + this.randRange(-0.35, 0.35);
      const speed = this.randRange(0.42, 0.98);
      const scale = this.randRange(0.82, 1.18);

      p.x = x + Math.cos(angle) * this.randRange(0.06, 0.36);
      p.y = y + this.randRange(0.10, 0.28);
      p.z = z + Math.sin(angle) * this.randRange(0.06, 0.36);
      p.vx = Math.cos(angle) * speed;
      p.vy = this.randRange(1.05, 1.80);
      p.vz = Math.sin(angle) * speed;
      p.gravity = 1.35;
      p.drag = 2.4;
      p.breezeX = 0.18;
      p.breezeZ = 0.12;
      p.swayAmp = 0.40;
      p.swayFreq = this.randRange(3.4, 5.2);
      p.swayPhase = this.randRange(0, Math.PI * 2);
      p.rx = this.randRange(0, Math.PI * 2);
      p.ry = this.randRange(0, Math.PI * 2);
      p.rz = this.randRange(0, Math.PI * 2);
      p.vrx = this.randRange(-5.5, 5.5);
      p.vry = this.randRange(-4.5, 4.5);
      p.vrz = this.randRange(-5.5, 5.5);
      p.sx = 1.36 * scale;
      p.sy = 0.28 * scale;
      p.sz = 0.92 * scale;
      p.r = col.r;
      p.g = col.g;
      p.b = col.b;
      p.emissive = 0.08;
      p.twinkleAmp = 0;
      p.twinkleFreq = 0;
      p.groundY = Math.max(-0.22, y - 0.25);
      p.bounceFactor = 0.05;
      p.age = 0;
      p.maxAge = this.randRange(0.85, 1.25);
    }

    for (let i = 0; i < 4; i += 1) {
      const puff = this.acquirePuff();
      const col = this.pickPalette(PALETTE_PLACEMENT_DUST);
      const angle = (i / 4) * Math.PI * 2 + this.randRange(-0.4, 0.4);
      const speed = this.randRange(0.45, 0.92);

      puff.x = x + Math.cos(angle) * 0.28;
      puff.y = y + this.randRange(0.05, 0.18);
      puff.z = z + Math.sin(angle) * 0.28;
      puff.vx = Math.cos(angle) * speed;
      puff.vy = this.randRange(0.28, 0.56);
      puff.vz = Math.sin(angle) * speed;
      puff.accelY = -0.18;
      puff.drag = 2.6;
      puff.breezeX = 0.10;
      puff.breezeZ = 0.06;
      puff.swayAmp = 0.08;
      puff.swayFreq = 2.0;
      puff.swayPhase = this.randRange(0, Math.PI * 2);
      puff.rotY = this.randRange(0, Math.PI * 2);
      puff.vRotY = this.randRange(-1.0, 1.0);
      puff.scaleStart = this.randRange(0.32, 0.44);
      puff.scaleEnd = this.randRange(0.86, 1.12);
      puff.squashY = 0.78;
      puff.r = col.r;
      puff.g = col.g;
      puff.b = col.b;
      puff.baseAlpha = 0.50;
      puff.age = 0;
      puff.maxAge = this.randRange(0.55, 0.85);
    }
  }

  /**
   * Emits cozy golden straw/grain dust puffs & chaff flecks when refilling a livestock feed trough.
   */
  public emitLivestockFeedPuff(x: number, y: number, z: number): void {
    this.emitWorkImpact('wheat_chaff', x, y + 0.16, z);
    const chaffCount = this.randInt(4, 5);
    for (let i = 0; i < chaffCount; i += 1) {
      const p = this.acquireShard();
      const col = this.pickPalette(PALETTE_WHEAT_CHAFF);
      const angle = (i / chaffCount) * Math.PI * 2 + this.randRange(-0.4, 0.4);
      const speed = this.randRange(0.55, 1.25);
      const scale = this.randRange(0.85, 1.22);

      p.x = x + Math.cos(angle) * 0.22;
      p.y = y + this.randRange(0.08, 0.24);
      p.z = z + Math.sin(angle) * 0.22;
      p.vx = Math.cos(angle) * speed;
      p.vy = this.randRange(0.85, 1.55);
      p.vz = Math.sin(angle) * speed;
      p.gravity = 1.65;
      p.drag = 2.4;
      p.breezeX = 0.18;
      p.breezeZ = 0.12;
      p.swayAmp = 0.36;
      p.swayFreq = this.randRange(3.4, 5.0);
      p.swayPhase = this.randRange(0, Math.PI * 2);
      p.rx = this.randRange(0, Math.PI * 2);
      p.ry = this.randRange(0, Math.PI * 2);
      p.rz = this.randRange(0, Math.PI * 2);
      p.vrx = this.randRange(-5, 5);
      p.vry = this.randRange(-4, 4);
      p.vrz = this.randRange(-5, 5);
      p.sx = 1.44 * scale;
      p.sy = 0.34 * scale;
      p.sz = 0.56 * scale;
      p.r = col.r;
      p.g = col.g;
      p.b = col.b;
      p.emissive = 0.10;
      p.twinkleAmp = 0;
      p.twinkleFreq = 0;
      p.groundY = Math.max(-0.22, y - 0.32);
      p.bounceFactor = 0.06;
      p.age = 0;
      p.maxAge = this.randRange(0.72, 1.12);
    }

    for (let i = 0; i < 3; i += 1) {
      const puff = this.acquirePuff();
      const col = this.pickPalette(PALETTE_SAWDUST_PUFFS);
      const angle = (i / 3) * Math.PI * 2 + this.randRange(-0.5, 0.5);
      const speed = this.randRange(0.35, 0.72);

      puff.x = x + Math.cos(angle) * 0.22;
      puff.y = y + this.randRange(0.06, 0.20);
      puff.z = z + Math.sin(angle) * 0.22;
      puff.vx = Math.cos(angle) * speed;
      puff.vy = this.randRange(0.30, 0.58);
      puff.vz = Math.sin(angle) * speed;
      puff.accelY = -0.15;
      puff.drag = 2.2;
      puff.breezeX = 0.12;
      puff.breezeZ = 0.08;
      puff.swayAmp = 0.10;
      puff.swayFreq = 2.2;
      puff.swayPhase = this.randRange(0, Math.PI * 2);
      puff.rotY = this.randRange(0, Math.PI * 2);
      puff.vRotY = this.randRange(-0.9, 0.9);
      puff.scaleStart = this.randRange(0.34, 0.44);
      puff.scaleEnd = this.randRange(0.88, 1.14);
      puff.squashY = 0.84;
      puff.r = col.r;
      puff.g = col.g;
      puff.b = col.b;
      puff.baseAlpha = 0.46;
      puff.age = 0;
      puff.maxAge = this.randRange(0.62, 0.94);
    }
  }

  /**
   * Emits a lively cerulean water droplet burst + crisp mist spray on a pond during manual fishing.
   */
  public emitFishingSplash(x: number, y: number, z: number): void {
    const dropCount = this.randInt(10, 14);
    for (let i = 0; i < dropCount; i += 1) {
      const p = this.acquireShard();
      const col = this.pickPalette(PALETTE_FISHING_SPRAY);
      const angle = (i / dropCount) * Math.PI * 2 + this.randRange(-0.32, 0.32);
      const speed = this.randRange(0.85, 2.05);
      const scale = this.randRange(0.75, 1.24);

      p.x = x + Math.cos(angle) * this.randRange(0.04, 0.22);
      p.y = y + this.randRange(0.0, 0.10);
      p.z = z + Math.sin(angle) * this.randRange(0.04, 0.22);
      p.vx = Math.cos(angle) * speed;
      p.vy = this.randRange(2.15, 3.65);
      p.vz = Math.sin(angle) * speed;
      p.gravity = 10.6;
      p.drag = 0.42;
      p.breezeX = 0;
      p.breezeZ = 0;
      p.swayAmp = 0;
      p.swayFreq = 0;
      p.swayPhase = 0;
      p.rx = this.randRange(0, Math.PI * 2);
      p.ry = this.randRange(0, Math.PI * 2);
      p.rz = this.randRange(0, Math.PI * 2);
      p.vrx = this.randRange(-8, 8);
      p.vry = this.randRange(-6, 6);
      p.vrz = this.randRange(-8, 8);
      p.sx = 0.78 * scale;
      p.sy = 1.38 * scale;
      p.sz = 0.78 * scale;
      p.r = col.r;
      p.g = col.g;
      p.b = col.b;
      p.emissive = 0.24;
      p.twinkleAmp = 0.12;
      p.twinkleFreq = this.randRange(14, 22);
      p.groundY = y - 0.18;
      p.bounceFactor = 0.14;
      p.age = 0;
      p.maxAge = this.randRange(0.46, 0.74);
    }

    for (let i = 0; i < 4; i += 1) {
      const puff = this.acquirePuff();
      const col = this.pickPalette(PALETTE_FISHING_MIST);
      const angle = (i / 4) * Math.PI * 2 + this.randRange(-0.4, 0.4);
      const speed = this.randRange(0.42, 0.88);

      puff.x = x + Math.cos(angle) * 0.16;
      puff.y = y + this.randRange(0.04, 0.16);
      puff.z = z + Math.sin(angle) * 0.16;
      puff.vx = Math.cos(angle) * speed;
      puff.vy = this.randRange(0.42, 0.78);
      puff.vz = Math.sin(angle) * speed;
      puff.accelY = -0.35;
      puff.drag = 2.4;
      puff.breezeX = 0.08;
      puff.breezeZ = 0.05;
      puff.swayAmp = 0.08;
      puff.swayFreq = 2.4;
      puff.swayPhase = this.randRange(0, Math.PI * 2);
      puff.rotY = this.randRange(0, Math.PI * 2);
      puff.vRotY = this.randRange(-1.0, 1.0);
      puff.scaleStart = this.randRange(0.28, 0.38);
      puff.scaleEnd = this.randRange(0.76, 1.02);
      puff.squashY = 0.80;
      puff.r = col.r;
      puff.g = col.g;
      puff.b = col.b;
      puff.baseAlpha = 0.48;
      puff.age = 0;
      puff.maxAge = this.randRange(0.48, 0.76);
    }
  }

  /**
   * Emits species-matched drifting leaves + trunk sawdust puffs when a wild tree is felled.
   */
  public emitTreeFallBurst(
    x: number,
    y: number,
    z: number,
    species: TreeSpecies,
  ): void {
    const leafPalette = PALETTE_LEAVES_BY_SPECIES[species] ?? PALETTE_LEAVES_BY_SPECIES.OAK;
    const leafCount = this.randInt(10, 14);
    this.emitCanopyLeaves(x, y + 1.05, z, leafPalette, leafCount, 0.68);

    // 4 warm trunk sawdust puffs near the stump
    for (let i = 0; i < 4; i += 1) {
      const puff = this.acquirePuff();
      const col = this.pickPalette(PALETTE_SAWDUST_PUFFS);
      const angle = (i / 4) * Math.PI * 2 + this.randRange(-0.45, 0.45);
      const speed = this.randRange(0.55, 1.10);

      puff.x = x + Math.cos(angle) * 0.18;
      puff.y = y + this.randRange(0.12, 0.38);
      puff.z = z + Math.sin(angle) * 0.18;
      puff.vx = Math.cos(angle) * speed;
      puff.vy = this.randRange(0.32, 0.62);
      puff.vz = Math.sin(angle) * speed;
      puff.accelY = -0.25;
      puff.drag = 2.6;
      puff.breezeX = 0.14;
      puff.breezeZ = 0.09;
      puff.swayAmp = 0.10;
      puff.swayFreq = 2.1;
      puff.swayPhase = this.randRange(0, Math.PI * 2);
      puff.rotY = this.randRange(0, Math.PI * 2);
      puff.vRotY = this.randRange(-1.3, 1.3);
      puff.scaleStart = this.randRange(0.32, 0.42);
      puff.scaleEnd = this.randRange(0.82, 1.04);
      puff.squashY = 0.80;
      puff.r = col.r;
      puff.g = col.g;
      puff.b = col.b;
      puff.baseAlpha = 0.56;
      puff.age = 0;
      puff.maxAge = this.randRange(0.60, 0.92);
    }
  }

  private emitCanopyLeaves(
    x: number,
    y: number,
    z: number,
    palette: readonly RgbSrgb[],
    count: number,
    spreadRadius: number,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const p = this.acquireShard();
      const col = this.pickPalette(palette);
      const angle = this.randRange(0, Math.PI * 2);
      const rOff = this.randRange(0.08, spreadRadius);
      const outSpeed = this.randRange(0.55, 1.55);
      const scale = this.randRange(0.95, 1.42);

      p.x = x + Math.cos(angle) * rOff;
      p.y = y + this.randRange(-0.32, 0.55);
      p.z = z + Math.sin(angle) * rOff;
      p.vx = Math.cos(angle) * outSpeed;
      p.vy = this.randRange(0.45, 1.45);
      p.vz = Math.sin(angle) * outSpeed;
      p.gravity = 1.15;
      p.drag = 2.35;
      p.breezeX = 0.28;
      p.breezeZ = 0.18;
      p.swayAmp = 0.62;
      p.swayFreq = this.randRange(3.2, 5.0);
      p.swayPhase = this.randRange(0, Math.PI * 2);
      p.rx = this.randRange(0, Math.PI * 2);
      p.ry = this.randRange(0, Math.PI * 2);
      p.rz = this.randRange(0, Math.PI * 2);
      p.vrx = this.randRange(-5.5, 5.5);
      p.vry = this.randRange(-4.5, 4.5);
      p.vrz = this.randRange(-5.5, 5.5);
      p.sx = 1.52 * scale;
      p.sy = 0.28 * scale;
      p.sz = 1.06 * scale;
      p.r = col.r;
      p.g = col.g;
      p.b = col.b;
      p.emissive = 0.0;
      p.twinkleAmp = 0;
      p.twinkleFreq = 0;
      p.groundY = Math.max(-0.22, y - 1.0);
      p.bounceFactor = 0.04;
      p.age = 0;
      p.maxAge = this.randRange(1.05, 1.65);
    }
  }

  /**
   * Emits chunky slate-grey stone debris + pale expanding dust puffs when clearing a boulder.
   */
  public emitBoulderCrumble(x: number, y: number, z: number): void {
    const chunkCount = this.randInt(8, 10);
    for (let i = 0; i < chunkCount; i += 1) {
      const p = this.acquireShard();
      const col = this.pickPalette(PALETTE_BOULDER_CHUNKS);
      const angle = (i / chunkCount) * Math.PI * 2 + this.randRange(-0.35, 0.35);
      const speed = this.randRange(0.95, 2.15);
      const scale = this.randRange(0.88, 1.38);

      p.x = x + Math.cos(angle) * this.randRange(0.04, 0.26);
      p.y = y + this.randRange(0.10, 0.36);
      p.z = z + Math.sin(angle) * this.randRange(0.04, 0.26);
      p.vx = Math.cos(angle) * speed;
      p.vy = this.randRange(1.45, 2.85);
      p.vz = Math.sin(angle) * speed;
      p.gravity = 9.4;
      p.drag = 0.55;
      p.breezeX = 0;
      p.breezeZ = 0;
      p.swayAmp = 0;
      p.swayFreq = 0;
      p.swayPhase = 0;
      p.rx = this.randRange(0, Math.PI * 2);
      p.ry = this.randRange(0, Math.PI * 2);
      p.rz = this.randRange(0, Math.PI * 2);
      p.vrx = this.randRange(-10, 10);
      p.vry = this.randRange(-9, 9);
      p.vrz = this.randRange(-10, 10);
      p.sx = 1.44 * scale;
      p.sy = 1.12 * scale;
      p.sz = 1.24 * scale;
      p.r = col.r;
      p.g = col.g;
      p.b = col.b;
      p.emissive = 0.0;
      p.twinkleAmp = 0;
      p.twinkleFreq = 0;
      p.groundY = y + 0.05;
      p.bounceFactor = 0.30;
      p.age = 0;
      p.maxAge = this.randRange(0.55, 0.90);
    }

    // 5 pale stone dust puffs
    for (let i = 0; i < 5; i += 1) {
      const puff = this.acquirePuff();
      const col = this.pickPalette(PALETTE_BOULDER_DUST);
      const angle = (i / 5) * Math.PI * 2 + this.randRange(-0.35, 0.35);
      const speed = this.randRange(0.65, 1.35);

      puff.x = x + Math.cos(angle) * 0.24;
      puff.y = y + this.randRange(0.10, 0.26);
      puff.z = z + Math.sin(angle) * 0.24;
      puff.vx = Math.cos(angle) * speed;
      puff.vy = this.randRange(0.32, 0.65);
      puff.vz = Math.sin(angle) * speed;
      puff.accelY = -0.25;
      puff.drag = 2.8;
      puff.breezeX = 0.12;
      puff.breezeZ = 0.08;
      puff.swayAmp = 0.08;
      puff.swayFreq = 2.0;
      puff.swayPhase = this.randRange(0, Math.PI * 2);
      puff.rotY = this.randRange(0, Math.PI * 2);
      puff.vRotY = this.randRange(-1.1, 1.1);
      puff.scaleStart = this.randRange(0.40, 0.52);
      puff.scaleEnd = this.randRange(1.08, 1.36);
      puff.squashY = 0.74;
      puff.r = col.r;
      puff.g = col.g;
      puff.b = col.b;
      puff.baseAlpha = 0.60;
      puff.age = 0;
      puff.maxAge = this.randRange(0.65, 1.05);
    }
  }

  /**
   * Takes ownership of an orphaned felled tree `Object3D`, smoothly tips it over (`0 -> 82°`)
   * with accelerating gravity + tiny ground bounce + canopy impact leaf burst, then smoothly
   * shrinks it away over `0.95s` before cleanly removing it from `this.group`.
   */
  public spawnFallingTree(
    treeGroup: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    fallYaw: number,
  ): void {
    const species = inferTreeSpecies(treeGroup);
    const origRotY = treeGroup.rotation.y;

    treeGroup.removeFromParent();
    treeGroup.position.set(0, 0, 0);
    treeGroup.rotation.set(0, origRotY - fallYaw, 0);
    if (treeGroup.userData && 'pick' in treeGroup.userData) {
      delete treeGroup.userData.pick;
    }
    treeGroup.updateMatrixWorld(true);
    TMP_BOX3.setFromObject(treeGroup);
    const measuredH = Number.isFinite(TMP_BOX3.max.y - TMP_BOX3.min.y)
      ? TMP_BOX3.max.y - TMP_BOX3.min.y
      : 1.6;
    const canopyHeight = Math.max(0.85, Math.min(3.4, measuredH));

    const pivot = new THREE.Group();
    pivot.name = 'FallingTreePivot';
    pivot.rotation.order = 'YXZ';
    pivot.position.set(x, y, z);
    pivot.rotation.set(0, fallYaw, 0);
    pivot.add(treeGroup);
    this.group.add(pivot);

    this.fallingTrees.push({
      pivot,
      x,
      y,
      z,
      fallYaw,
      canopyHeight,
      species,
      age: 0,
      impactEmitted: false,
    });
  }

  /**
   * Steps all active falling trees & pooled particles with zero per-frame JS allocations.
   */
  public update(dtSeconds: number, elapsedSec: number): void {
    const dt = Math.min(0.1, Math.max(0, dtSeconds));

    // 1. Update falling felled trees first so canopy ground-impact bursts upload this frame
    for (let i = this.fallingTrees.length - 1; i >= 0; i -= 1) {
      const entry = this.fallingTrees[i]!;
      entry.age += dt;

      if (entry.age >= TREE_TOTAL_DURATION) {
        this.group.remove(entry.pivot);
        entry.pivot.clear();
        const lastIdx = this.fallingTrees.length - 1;
        if (i !== lastIdx) {
          this.fallingTrees[i] = this.fallingTrees[lastIdx]!;
        }
        this.fallingTrees.pop();
        continue;
      }

      if (entry.age < TREE_FALL_DURATION) {
        // Accelerating gravity tip (0 -> 82 deg)
        const u = entry.age / TREE_FALL_DURATION;
        const accel = u * u * (0.28 + 0.72 * u);
        entry.pivot.rotation.x = MAX_TREE_TILT_RAD * accel;
      } else {
        if (!entry.impactEmitted) {
          entry.impactEmitted = true;
          this.emitCanopyImpactPuff(entry);
        }

        const postAge = entry.age - TREE_FALL_DURATION;
        // Tiny damped ground bounce on impact (~5.5 deg rebound settling cleanly back to 82 deg)
        const bounceDuration = 0.24;
        let tilt = MAX_TREE_TILT_RAD;
        if (postAge < bounceDuration) {
          const bt = postAge / bounceDuration;
          const rebound = Math.sin(bt * Math.PI) * (1.0 - bt) * 0.11;
          tilt = MAX_TREE_TILT_RAD - rebound;
        }
        entry.pivot.rotation.x = tilt;

        // Smoothly shrink & settle away over 0.95s
        const shrinkT = clamp01(postAge / TREE_SHRINK_DURATION);
        const holdShrink = smoothstep(0.16, 1.0, shrinkT);
        const scale = Math.max(0.001, 1.0 - holdShrink * holdShrink);
        entry.pivot.scale.setScalar(scale);
        entry.pivot.position.y = entry.y - holdShrink * 0.14;
      }
    }

    // 2. Update faceted shard pool (dense swap-remove)
    const prevShards = this.shardCount;
    let si = 0;
    while (si < this.shardCount) {
      const p = this.shards[si]!;
      p.age += dt;
      if (p.age >= p.maxAge) {
        const lastIdx = this.shardCount - 1;
        if (si !== lastIdx) {
          this.shards[si] = this.shards[lastIdx]!;
          this.shards[lastIdx] = p;
        }
        this.shardCount = lastIdx;
        continue;
      }

      const damp = p.drag > 0 ? Math.exp(-p.drag * dt) : 1;
      p.vx *= damp;
      p.vz *= damp;
      p.vy -= p.gravity * dt;
      if (p.drag > 1.8) {
        p.vy *= Math.exp(-p.drag * 0.45 * dt);
      }

      let sxDrift = p.breezeX;
      let syDrift = 0;
      let szDrift = p.breezeZ;
      if (p.swayAmp > 0) {
        const wave = elapsedSec * p.swayFreq + p.swayPhase;
        sxDrift += Math.sin(wave) * p.swayAmp;
        szDrift += Math.cos(wave * 0.85) * p.swayAmp * 0.78;
        if (p.gravity === 0 && p.emissive >= 0.95 && p.maxAge >= 2.5) {
          syDrift = Math.sin(wave * 0.72 + p.swayPhase * 0.5) * p.swayAmp * 0.52;
        }
      }

      p.x += (p.vx + sxDrift) * dt;
      p.y += (p.vy + syDrift) * dt;
      p.z += (p.vz + szDrift) * dt;

      if (p.y < p.groundY && p.vy < 0) {
        p.y = p.groundY;
        p.vy = -p.vy * p.bounceFactor;
        p.vx *= 0.55;
        p.vz *= 0.55;
        p.vrx *= 0.5;
        p.vry *= 0.5;
        p.vrz *= 0.5;
      }

      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      p.rz += p.vrz * dt;

      const t = p.age / p.maxAge;
      const popIn = smoothstep(0.0, 0.08, t);
      const shrinkOut = 1.0 - smoothstep(0.68, 1.0, t);
      let env = popIn * shrinkOut;
      let emissive = p.emissive;

      if (p.twinkleAmp > 0) {
        const rawTw = 0.5 + 0.5 * Math.sin(elapsedSec * p.twinkleFreq + p.swayPhase);
        if (p.gravity === 0 && p.emissive >= 0.95 && p.maxAge >= 2.5) {
          const blink = 0.35 + 0.65 * rawTw * rawTw;
          env *= 0.62 + 0.48 * blink;
          emissive = clamp01(p.emissive * blink);
        } else {
          env *= 1.0 - p.twinkleAmp * 0.5 + rawTw * p.twinkleAmp;
          emissive = clamp01(p.emissive * (0.82 + 0.24 * rawTw));
        }
      }

      TMP_POS.set(p.x, p.y, p.z);
      TMP_EULER.set(p.rx, p.ry, p.rz, 'XYZ');
      TMP_QUAT.setFromEuler(TMP_EULER);
      TMP_SCALE.set(p.sx * env, p.sy * env, p.sz * env);
      TMP_MAT4.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
      this.shardMesh.setMatrixAt(si, TMP_MAT4);

      const cIdx = si * 3;
      this.shardColors[cIdx] = p.r;
      this.shardColors[cIdx + 1] = p.g;
      this.shardColors[cIdx + 2] = p.b;
      this.shardEmissives[si] = emissive;

      si += 1;
    }

    if (this.shardCount !== prevShards || this.shardCount > 0) {
      this.shardMesh.count = this.shardCount;
      if (this.shardCount > 0) {
        this.shardMesh.instanceMatrix.needsUpdate = true;
        this.shardColorAttr.needsUpdate = true;
        this.shardEmissiveAttr.needsUpdate = true;
      }
    }

    // 3. Update soft puff/smoke/dust pool (dense swap-remove)
    const prevPuffs = this.puffCount;
    let pi = 0;
    while (pi < this.puffCount) {
      const p = this.puffs[pi]!;
      p.age += dt;
      if (p.age >= p.maxAge) {
        const lastIdx = this.puffCount - 1;
        if (pi !== lastIdx) {
          this.puffs[pi] = this.puffs[lastIdx]!;
          this.puffs[lastIdx] = p;
        }
        this.puffCount = lastIdx;
        continue;
      }

      const damp = p.drag > 0 ? Math.exp(-p.drag * dt) : 1;
      p.vx *= damp;
      p.vz *= damp;
      p.vy += p.accelY * dt;

      let pxDrift = p.breezeX;
      let pzDrift = p.breezeZ;
      if (p.swayAmp > 0) {
        const wave = elapsedSec * p.swayFreq + p.swayPhase;
        pxDrift += Math.sin(wave) * p.swayAmp;
        pzDrift += Math.cos(wave * 0.82) * p.swayAmp * 0.80;
      }

      p.x += (p.vx + pxDrift) * dt;
      p.y += p.vy * dt;
      p.z += (p.vz + pzDrift) * dt;
      p.rotY += p.vRotY * dt;

      const t = p.age / p.maxAge;
      const growthT = 1.0 - (1.0 - t) * (1.0 - t); // easeOutQuad
      const radScale = p.scaleStart + (p.scaleEnd - p.scaleStart) * growthT;

      const fadeIn = smoothstep(0.0, 0.16, t);
      const fadeOut = 1.0 - smoothstep(0.28, 1.0, t);
      const alpha = p.baseAlpha * fadeIn * fadeOut;

      TMP_POS.set(p.x, p.y, p.z);
      TMP_EULER.set(0, p.rotY, 0, 'XYZ');
      TMP_QUAT.setFromEuler(TMP_EULER);
      TMP_SCALE.set(radScale, radScale * p.squashY, radScale);
      TMP_MAT4.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
      this.puffMesh.setMatrixAt(pi, TMP_MAT4);

      const cIdx = pi * 3;
      this.puffColors[cIdx] = p.r;
      this.puffColors[cIdx + 1] = p.g;
      this.puffColors[cIdx + 2] = p.b;
      this.puffAlphas[pi] = alpha;

      pi += 1;
    }

    if (this.puffCount !== prevPuffs || this.puffCount > 0) {
      this.puffMesh.count = this.puffCount;
      if (this.puffCount > 0) {
        this.puffMesh.instanceMatrix.needsUpdate = true;
        this.puffColorAttr.needsUpdate = true;
        this.puffAlphaAttr.needsUpdate = true;
      }
    }
  }

  private emitCanopyImpactPuff(entry: FallingTreeEntry): void {
    const impactDist = entry.canopyHeight * 0.66 * Math.sin(MAX_TREE_TILT_RAD);
    const ix = entry.x + Math.sin(entry.fallYaw) * impactDist;
    const iz = entry.z + Math.cos(entry.fallYaw) * impactDist;
    const iy = entry.y + 0.20;

    const leafPalette =
      PALETTE_LEAVES_BY_SPECIES[entry.species] ?? PALETTE_LEAVES_BY_SPECIES.OAK;
    this.emitCanopyLeaves(ix, iy + 0.22, iz, leafPalette, 9, 0.72);

    // 4 soft impact dust/foliage puffs when the crown strikes the meadow
    for (let i = 0; i < 4; i += 1) {
      const puff = this.acquirePuff();
      const col = this.pickPalette(PALETTE_PLACEMENT_DUST);
      const angle = (i / 4) * Math.PI * 2 + this.randRange(-0.4, 0.4);
      const speed = this.randRange(0.75, 1.45);

      puff.x = ix + Math.cos(angle) * 0.28;
      puff.y = iy;
      puff.z = iz + Math.sin(angle) * 0.28;
      puff.vx = Math.cos(angle) * speed;
      puff.vy = this.randRange(0.30, 0.58);
      puff.vz = Math.sin(angle) * speed;
      puff.accelY = -0.25;
      puff.drag = 2.9;
      puff.breezeX = 0.14;
      puff.breezeZ = 0.10;
      puff.swayAmp = 0.08;
      puff.swayFreq = 2.0;
      puff.swayPhase = this.randRange(0, Math.PI * 2);
      puff.rotY = this.randRange(0, Math.PI * 2);
      puff.vRotY = this.randRange(-1.0, 1.0);
      puff.scaleStart = this.randRange(0.42, 0.56);
      puff.scaleEnd = this.randRange(1.05, 1.38);
      puff.squashY = 0.74;
      puff.r = col.r;
      puff.g = col.g;
      puff.b = col.b;
      puff.baseAlpha = 0.54;
      puff.age = 0;
      puff.maxAge = this.randRange(0.55, 0.85);
    }
  }

  /**
   * Immediately clears all active particles and falling trees without disposing GPU pools.
   */
  public clear(): void {
    this.shardCount = 0;
    this.puffCount = 0;
    this.shardMesh.count = 0;
    this.puffMesh.count = 0;

    for (let i = 0; i < this.fallingTrees.length; i += 1) {
      const entry = this.fallingTrees[i]!;
      this.group.remove(entry.pivot);
      entry.pivot.clear();
    }
    this.fallingTrees.length = 0;
  }

  /**
   * Clears active state and releases all owned GPU geometries, materials, and instanced buffers.
   */
  public dispose(): void {
    this.clear();
    this.group.remove(this.shardMesh);
    this.group.remove(this.puffMesh);
    this.shardGeometry.dispose();
    this.shardMaterial.dispose();
    this.shardMesh.dispose();
    this.puffGeometry.dispose();
    this.puffMaterial.dispose();
    this.puffMesh.dispose();
  }
}
