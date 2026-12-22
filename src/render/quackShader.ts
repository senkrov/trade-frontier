import * as THREE from 'three';

export const MAX_LANTERN_LIGHTS = 64;
export const SHADOW_MAP_RESOLUTION = 2048;
export const SHADOW_CASTER_LAYER = 1;
export const FOLIAGE_SHADOW_LAYER = 2;
export const DYNAMIC_SHADOW_LAYER = 4;

/** Default atmospheric mist margins & fade widths `(northMargin, northFade, southMargin, southFade)` in world units. */
export const DEFAULT_FOG_NORTH_MARGIN = 0.85;
export const DEFAULT_FOG_NORTH_FADE_WIDTH = 5.2;
export const DEFAULT_FOG_SOUTH_MARGIN = 1.25;
export const DEFAULT_FOG_SOUTH_FADE_WIDTH = 7.8;

export type QuackMaterialKind =
  | 'arch'
  | 'foliage'
  | 'prop'
  | 'ground'
  | 'tuft'
  | 'cliff'
  | 'emissive_window'
  | 'emissive_lantern'
  | 'emissive_hearth'
  | 'emissive_flame'
  | 'road';

const KIND_TO_ID: Readonly<Record<QuackMaterialKind, number>> = {
  arch: 0,
  foliage: 1,
  prop: 2,
  ground: 3,
  tuft: 4,
  cliff: 5,
  emissive_window: 6,
  emissive_lantern: 7,
  emissive_hearth: 8,
  emissive_flame: 9,
  road: 10,
};

const DEFAULT_WIND_STRENGTH: Readonly<Record<QuackMaterialKind, number>> = {
  arch: 0.0,
  foliage: 0.048,
  prop: 0.0,
  ground: 0.0,
  tuft: 0.024,
  cliff: 0.0,
  emissive_window: 0.0,
  emissive_lantern: 0.0,
  emissive_hearth: 0.0,
  emissive_flame: 0.0,
  road: 0.0,
};

export interface QuackSharedUniforms {
  readonly uTime: THREE.IUniform<number>;
  readonly uLightDir: THREE.IUniform<THREE.Vector3>;
  readonly uKeyColor: THREE.IUniform<THREE.Color>;
  readonly uKeyColorSrgb: THREE.IUniform<THREE.Color>;
  readonly uKeyIntensity: THREE.IUniform<number>;
  readonly uSkyColor: THREE.IUniform<THREE.Color>;
  readonly uSkyColorSrgb: THREE.IUniform<THREE.Color>;
  readonly uGroundColor: THREE.IUniform<THREE.Color>;
  readonly uGroundColorSrgb: THREE.IUniform<THREE.Color>;
  readonly uGrassShadowColor: THREE.IUniform<THREE.Color>;
  readonly uGrassShadowColorSrgb: THREE.IUniform<THREE.Color>;
  readonly uArchShadowTint: THREE.IUniform<THREE.Color>;
  readonly uArchShadowTintSrgb: THREE.IUniform<THREE.Color>;
  readonly uDaylight: THREE.IUniform<number>;
  readonly uArtificialLight: THREE.IUniform<number>;
  readonly uWarmGlow: THREE.IUniform<number>;
  readonly uTwilightWarmth: THREE.IUniform<number>;
  readonly uShadowMap: THREE.IUniform<THREE.Texture | null>;
  readonly uShadowVPMatrix: THREE.IUniform<THREE.Matrix4>;
  readonly uShadowEnabled: THREE.IUniform<number>;
  readonly uShadowStrength: THREE.IUniform<number>;
  readonly uShadowMapRes: THREE.IUniform<number>;
  readonly uShadowTexelWorld: THREE.IUniform<number>;
  readonly uShadowQuality: THREE.IUniform<number>;
  readonly uLanternCount: THREE.IUniform<number>;
  readonly uLanternPosRadius: THREE.IUniform<THREE.Vector4[]>;
  readonly uLanternColorIntensity: THREE.IUniform<THREE.Vector4[]>;
  readonly uChopImpact: THREE.IUniform<THREE.Vector3>;
  /** Playable world-space rectangle `(minPlayX, maxPlayX, minPlayZ, maxPlayZ)` for atmospheric mist fade. */
  readonly uFogBounds: THREE.IUniform<THREE.Vector4>;
  /** Synchronized Day / Dawn / Dusk / Night atmospheric sky-mist color (Three.js linear RGB). */
  readonly uFogColor: THREE.IUniform<THREE.Color>;
  /** Pre-converted sRGB mirror of `uFogColor` avoiding per-pixel `pow()` in fragment shaders. */
  readonly uFogColorSrgb: THREE.IUniform<THREE.Color>;
  /** `(northMargin, northFadeWidth, southMargin, southFadeWidth)` controlling zero-geometry mist dissolve. */
  readonly uFogParams: THREE.IUniform<THREE.Vector4>;
}

function linearChannelToSrgb(lin: number): number {
  const c = Math.max(0, lin);
  return c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1.0 / 2.4) - 0.055;
}

/** Pre-converts a Three.js linear `Color` into IEC 61966-2-1 sRGB once per frame on CPU. */
export function syncLinearToSrgbColor(src: THREE.Color, dst: THREE.Color): THREE.Color {
  dst.r = linearChannelToSrgb(src.r);
  dst.g = linearChannelToSrgb(src.g);
  dst.b = linearChannelToSrgb(src.b);
  return dst;
}

/**
 * Pure TypeScript mirror of the shader's base analytical world-space mist factor `[0, 1]`.
 * - Strictly `0` inside the playable area + margins (single NW/NE rim row + unlocked meadow + survey stakes).
 * - Smoothly ramps with rounded L2 corners from `0 -> 1` across the fade bands into pure horizon mist.
 */
export function evaluateAtmosphericMistFactor(
  worldX: number,
  worldZ: number,
  fogBounds: { readonly x: number; readonly y: number; readonly z: number; readonly w: number },
  fogParams: { readonly x: number; readonly y: number; readonly z: number; readonly w: number } = {
    x: DEFAULT_FOG_NORTH_MARGIN,
    y: DEFAULT_FOG_NORTH_FADE_WIDTH,
    z: DEFAULT_FOG_SOUTH_MARGIN,
    w: DEFAULT_FOG_SOUTH_FADE_WIDTH,
  },
): number {
  const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
  const northFade = Math.max(0.01, fogParams.y);
  const southFade = Math.max(0.01, fogParams.w);

  const tNorthX = clamp((fogBounds.x - fogParams.x - worldX) / northFade, 0, 1.5);
  const tNorthZ = clamp((fogBounds.z - fogParams.x - worldZ) / northFade, 0, 1.5);
  const tSouthX = clamp((worldX - (fogBounds.y + fogParams.z)) / southFade, 0, 1.5);
  const tSouthZ = clamp((worldZ - (fogBounds.w + fogParams.z)) / southFade, 0, 1.5);

  const fx = Math.max(tNorthX, tSouthX);
  const fz = Math.max(tNorthZ, tSouthZ);
  const rawDist = Math.hypot(fx, fz);
  if (rawDist <= 1e-4) return 0;
  const t = clamp(rawDist, 0, 1);
  return t * t * (3 - 2 * t);
}

function hash12Ts(px: number, pz: number): number {
  const fract = (v: number) => v - Math.floor(v);
  let p3x = fract(px * 0.1031);
  let p3y = fract(pz * 0.1031);
  let p3z = fract(px * 0.1031);
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += d;
  p3y += d;
  p3z += d;
  return fract((p3x + p3y) * p3z);
}

function valueNoise2DTs(px: number, pz: number): number {
  const ix = Math.floor(px);
  const iz = Math.floor(pz);
  const fx = px - ix;
  const fz = pz - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash12Ts(ix, iz);
  const b = hash12Ts(ix + 1, iz);
  const c = hash12Ts(ix, iz + 1);
  const d = hash12Ts(ix + 1, iz + 1);
  const ab = a + (b - a) * ux;
  const cd = c + (d - c) * ux;
  return ab + (cd - ab) * uz;
}

/**
 * Pure TypeScript mirror of the shader's soft drifting daytime cloud cover `[0, 1]`.
 * - Slow NW->SE cumulus drift synchronized across meadows, buildings, foliage, ponds, and coastal water.
 * - Smoothly fades to `0` at Dusk/Night so twilight silhouettes & warm lantern pools stay crisp.
 */
export function evaluateCloudShadowCover(
  worldX: number,
  worldZ: number,
  timeSec: number,
  daylight: number,
  twilightWarmth = 0,
): number {
  const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
  const smooth = (e0: number, e1: number, x: number) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const dayMask = smooth(0.28, 0.85, daylight) * (1 - clamp(twilightWarmth, 0, 1) * 0.55);
  if (dayMask <= 0.002) return 0;
  const n1 = valueNoise2DTs(worldX * 0.052 - timeSec * 0.022, worldZ * 0.052 - timeSec * 0.016);
  const n2 = valueNoise2DTs(
    worldX * 0.098 - timeSec * 0.036 + 13.7,
    worldZ * 0.098 - timeSec * 0.025 - 8.3,
  );
  const combined = n1 * 0.64 + n2 * 0.36;
  return smooth(0.55, 0.84, combined) * dayMask;
}

export function createQuackSharedUniforms(): QuackSharedUniforms {
  const lanternPosRadius: THREE.Vector4[] = [];
  const lanternColorIntensity: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_LANTERN_LIGHTS; i += 1) {
    lanternPosRadius.push(new THREE.Vector4(0, -100, 0, 1));
    lanternColorIntensity.push(new THREE.Vector4(0.867, 0.745, 0.522, 0));
  }

  const keyColor = new THREE.Color().setRGB(1.0, 0.953, 0.839, THREE.SRGBColorSpace);
  const skyColor = new THREE.Color().setRGB(0.612, 0.753, 0.722, THREE.SRGBColorSpace);
  const groundColor = new THREE.Color().setRGB(0.216, 0.302, 0.227, THREE.SRGBColorSpace);
  const grassShadowColor = new THREE.Color().setRGB(0.165, 0.263, 0.192, THREE.SRGBColorSpace);
  const archShadowTint = new THREE.Color().setRGB(0.231, 0.275, 0.322, THREE.SRGBColorSpace);
  const fogColor = new THREE.Color(0xcce5ea);

  return {
    uTime: { value: 0 },
    uLightDir: { value: new THREE.Vector3(0.64, 0.88, -0.24).normalize() },
    uKeyColor: { value: keyColor },
    uKeyColorSrgb: { value: syncLinearToSrgbColor(keyColor, new THREE.Color()) },
    uKeyIntensity: { value: 1.0 },
    uSkyColor: { value: skyColor },
    uSkyColorSrgb: { value: syncLinearToSrgbColor(skyColor, new THREE.Color()) },
    uGroundColor: { value: groundColor },
    uGroundColorSrgb: { value: syncLinearToSrgbColor(groundColor, new THREE.Color()) },
    uGrassShadowColor: { value: grassShadowColor },
    uGrassShadowColorSrgb: { value: syncLinearToSrgbColor(grassShadowColor, new THREE.Color()) },
    uArchShadowTint: { value: archShadowTint },
    uArchShadowTintSrgb: { value: syncLinearToSrgbColor(archShadowTint, new THREE.Color()) },
    uDaylight: { value: 1.0 },
    uArtificialLight: { value: 0.0 },
    uWarmGlow: { value: 0.0 },
    uTwilightWarmth: { value: 0.0 },
    uShadowMap: { value: null },
    uShadowVPMatrix: { value: new THREE.Matrix4() },
    uShadowEnabled: { value: 0.0 },
    uShadowStrength: { value: 1.0 },
    uShadowMapRes: { value: SHADOW_MAP_RESOLUTION },
    uShadowTexelWorld: { value: 58 / SHADOW_MAP_RESOLUTION },
    uShadowQuality: { value: 1.0 },
    uLanternCount: { value: 0 },
    uLanternPosRadius: { value: lanternPosRadius },
    uLanternColorIntensity: { value: lanternColorIntensity },
    uChopImpact: { value: new THREE.Vector3(-999, -999, 0) },
    uFogBounds: { value: new THREE.Vector4(5.0, 40.0, 5.0, 40.0) },
    uFogColor: { value: fogColor },
    uFogColorSrgb: { value: syncLinearToSrgbColor(fogColor, new THREE.Color()) },
    uFogParams: {
      value: new THREE.Vector4(
        DEFAULT_FOG_NORTH_MARGIN,
        DEFAULT_FOG_NORTH_FADE_WIDTH,
        DEFAULT_FOG_SOUTH_MARGIN,
        DEFAULT_FOG_SOUTH_FADE_WIDTH,
      ),
    },
  };
}

const QUACK_VERTEX_SHADER = /* glsl */ `
attribute vec4 aMaterialProps;

uniform float uTime;
uniform float uWindStrength;
uniform float uWindHeightRef;
uniform int uMaterialKind;
uniform vec3 uChopImpact;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewNormal;
varying vec3 vColorLinear;
varying vec2 vUv;
varying float vLocalY;
varying vec2 vMatProps;

void main() {
  vec3 vtxColor = vec3(1.0);
  #if defined( USE_COLOR_ALPHA )
    vtxColor = color.rgb;
  #elif defined( USE_COLOR )
    vtxColor = color;
  #endif
  #ifdef USE_INSTANCING_COLOR
    vtxColor *= instanceColor;
  #endif
  vColorLinear = vtxColor;
  vUv = uv;
  vLocalY = position.y;
  vMatProps = aMaterialProps.xy;

  mat4 localToWorld = modelMatrix;
  #ifdef USE_INSTANCING
    localToWorld = modelMatrix * instanceMatrix;
  #endif

  vec4 worldPos4 = localToWorld * vec4(position, 1.0);

  // Exact cofactor normal transform (3 cross products, zero per-vertex matrix inverse/division!)
  vec3 m0 = localToWorld[0].xyz;
  vec3 m1 = localToWorld[1].xyz;
  vec3 m2 = localToWorld[2].xyz;
  vec3 c0 = cross(m1, m2);
  vec3 c1 = cross(m2, m0);
  vec3 c2 = cross(m0, m1);
  float detSign = dot(m0, c0) < 0.0 ? -1.0 : 1.0;
  vec3 rawWorldNormal = (c0 * normal.x + c1 * normal.y + c2 * normal.z) * detSign;
  float nLen = length(rawWorldNormal);
  vec3 worldNormal = nLen > 1e-6 ? rawWorldNormal / nLen : vec3(0.0, 1.0, 0.0);

  // Organic dancing flame tongue motion on frontier torches, campfires & oven hearths
  if (uMaterialKind == 9) {
    float flamePhase = worldPos4.x * 3.7 + worldPos4.z * 2.9;
    float tipMask = clamp(normal.y * 0.5 + 0.5, 0.15, 1.0);
    worldPos4.x += sin(uTime * 8.4 + flamePhase) * 0.016 * tipMask;
    worldPos4.z += cos(uTime * 7.1 + flamePhase * 1.3) * 0.014 * tipMask;
    worldPos4.y += sin(uTime * 11.2 + flamePhase * 0.8) * 0.014 * tipMask;
  }

  // Slow, calm, flowing woodland breeze: VBO aMaterialProps.zw guarantees 100% parity with shadow pass!
  float effWindStrength = aMaterialProps.z > 0.00001 ? aMaterialProps.z : uWindStrength;
  float effWindHeightRef = aMaterialProps.z > 0.00001 ? aMaterialProps.w : uWindHeightRef;
  if (effWindStrength > 0.0001) {
    float heightMask = smoothstep(0.04, max(0.30, effWindHeightRef), max(0.0, position.y));
    vec2 rootXZ = vec2(localToWorld[3].x, localToWorld[3].z);
    float treePhase = dot(rootXZ, vec2(0.37, 0.29));

    // Primary slow rolling valley wind wave (NW -> SE)
    float breezeWave = sin(dot(rootXZ, vec2(0.16, 0.13)) - uTime * 0.62);
    float secondarySway = sin(dot(worldPos4.xz, vec2(-0.24, 0.31)) - uTime * 0.94 + treePhase) * 0.35;

    // Gentle leaf-cluster elliptical breath stronger on outer bough tips
    float radialOut = clamp(length(position.xz) * 0.75, 0.0, 1.2);
    float leafDriftX = sin(uTime * 1.18 + worldPos4.x * 0.85 + worldPos4.y * 0.7) * 0.26 * radialOut;
    float leafDriftZ = cos(uTime * 1.05 + worldPos4.z * 0.85 - worldPos4.y * 0.6) * 0.22 * radialOut;
    float leafBobY   = sin(uTime * 0.88 + treePhase + radialOut * 2.2) * 0.12 * radialOut;

    float mainGust = (breezeWave * 0.72 + secondarySway) * effWindStrength * heightMask;
    worldPos4.x += mainGust * 0.78 + leafDriftX * effWindStrength * heightMask;
    worldPos4.z += mainGust * 0.62 + leafDriftZ * effWindStrength * heightMask;
    worldPos4.y += leafBobY * effWindStrength * heightMask;
  }

  // Subtle axe-impact tremor when Lumberjack strikes a nearby tree
  if (uChopImpact.z > 0.001 && position.y > 0.12) {
    float dChop = length(worldPos4.xz - uChopImpact.xy);
    if (dChop < 1.35) {
      float jolt = uChopImpact.z * (1.0 - dChop / 1.35) * clamp(position.y * 0.45, 0.0, 1.2);
      worldPos4.x += sin(uTime * 40.0) * jolt * 0.042;
      worldPos4.z += cos(uTime * 35.0) * jolt * 0.032;
    }
  }

  vWorldPos = worldPos4.xyz;
  vWorldNormal = worldNormal;
  vViewNormal = normalize((viewMatrix * vec4(worldNormal, 0.0)).xyz);

  gl_Position = projectionMatrix * viewMatrix * worldPos4;
}
`;

const QUACK_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outColor;

uniform float uTime;
uniform vec3 uLightDir;
uniform vec3 uKeyColorSrgb;
uniform float uKeyIntensity;
uniform vec3 uSkyColorSrgb;
uniform vec3 uGroundColorSrgb;
uniform vec3 uGrassShadowColorSrgb;
uniform vec3 uArchShadowTintSrgb;
uniform float uDaylight;
uniform float uArtificialLight;
uniform float uWarmGlow;
uniform float uTwilightWarmth;

uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowVPMatrix;
uniform float uShadowEnabled;
uniform float uShadowStrength;
uniform float uShadowMapRes;
uniform float uShadowTexelWorld;
uniform float uShadowQuality;

uniform int uLanternCount;
uniform vec4 uLanternPosRadius[${MAX_LANTERN_LIGHTS}];
uniform vec4 uLanternColorIntensity[${MAX_LANTERN_LIGHTS}];

uniform vec4 uFogBounds;
uniform vec3 uFogColor;
uniform vec3 uFogColorSrgb;
uniform vec4 uFogParams;

uniform vec3 uBaseColorLinear;
uniform int uMaterialKind;
uniform vec4 uOverlayTint;
uniform vec4 uRimGlow;
uniform sampler2D uMap;
uniform float uHasMap;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewNormal;
varying vec3 vColorLinear;
varying vec2 vUv;
varying float vLocalY;
varying vec2 vMatProps;

vec3 linearToSRGBVec3(vec3 lin) {
  vec3 c = max(lin, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Hardware WebGL2 sampler2DShadow PCF:
// - Eco (uShadowQuality < 0.5): 1 hardware 2x2 bilinear shadow fetch.
// - HD  (uShadowQuality >= 0.5): 5-tap rotated-grid studio penumbra (20 hardware-filtered subsamples in 5 fetches!).
float sampleSceneShadow(vec3 worldPos, vec3 worldNorm, float ndlRaw) {
  if (uShadowEnabled < 0.5 || uShadowStrength <= 0.001) return 1.0;

  float res = max(512.0, uShadowMapRes);
  float texel = 1.0 / res;
  float slopeFactor = 1.15 - 0.65 * clamp(ndlRaw, 0.0, 1.0);
  float normalBias = clamp(uShadowTexelWorld * 1.12, 0.0042, 0.028) * slopeFactor;

  vec3 offsetPos = worldPos + worldNorm * normalBias;
  vec4 shadowClip = uShadowVPMatrix * vec4(offsetPos, 1.0);
  vec3 shadowNdc = shadowClip.xyz / max(0.0001, shadowClip.w);
  vec2 shadowUv = shadowNdc.xy * 0.5 + 0.5;
  float refDepth = shadowNdc.z * 0.5 + 0.5;

  if (
    shadowUv.x <= 0.002 || shadowUv.x >= 0.998 ||
    shadowUv.y <= 0.002 || shadowUv.y >= 0.998 ||
    refDepth <= 0.0 || refDepth >= 1.0
  ) {
    return 1.0;
  }

  float depthBiasScale = clamp(uShadowTexelWorld * 38.0, 0.28, 1.15);
  float bias = max(0.00018, 0.00085 * (1.0 - max(0.0, ndlRaw))) * depthBiasScale;
  float cmpDepth = refDepth - bias;

  if (uShadowQuality < 0.5) {
    return texture(uShadowMap, vec3(shadowUv, cmpDepth));
  }

  float r = 1.05 * texel;
  float accum = texture(uShadowMap, vec3(shadowUv, cmpDepth)) * 0.28;
  accum += texture(uShadowMap, vec3(shadowUv + vec2( 0.8944,  0.4472) * r, cmpDepth)) * 0.18;
  accum += texture(uShadowMap, vec3(shadowUv + vec2(-0.4472,  0.8944) * r, cmpDepth)) * 0.18;
  accum += texture(uShadowMap, vec3(shadowUv + vec2(-0.8944, -0.4472) * r, cmpDepth)) * 0.18;
  accum += texture(uShadowMap, vec3(shadowUv + vec2( 0.4472, -0.8944) * r, cmpDepth)) * 0.18;
  return accum;
}

vec3 applyHighlightShoulder(vec3 col) {
  float peak = max(col.r, max(col.g, col.b));
  if (peak > 0.78) {
    float excess = peak - 0.78;
    float compressed = 0.78 + (0.182 * excess) / (excess + 0.182);
    col *= compressed / peak;
  }
  return col;
}

vec3 applySelectionGlow(vec3 col, vec3 nView) {
  if (uRimGlow.w <= 0.001) return col;
  float strength = min(uRimGlow.w, 0.65);
  vec3 rimSrgb = linearToSRGBVec3(uRimGlow.rgb);
  float facing = clamp(nView.z, 0.0, 1.0);
  float fresnel = pow(1.0 - facing, 3.0);
  return col * (1.0 + 0.16 * strength) + rimSrgb * (0.03 + fresnel * 0.42) * strength;
}

float computeAtmosphericMistFactor(vec3 worldPos) {
  float northMargin = uFogParams.x;
  float northFade   = max(0.01, uFogParams.y);
  float southMargin = uFogParams.z;
  float southFade   = max(0.01, uFogParams.w);

  float tNorthX = clamp((uFogBounds.x - northMargin - worldPos.x) / northFade, 0.0, 1.5);
  float tNorthZ = clamp((uFogBounds.z - northMargin - worldPos.z) / northFade, 0.0, 1.5);
  float tSouthX = clamp((worldPos.x - (uFogBounds.y + southMargin)) / southFade, 0.0, 1.5);
  float tSouthZ = clamp((worldPos.z - (uFogBounds.w + southMargin)) / southFade, 0.0, 1.5);

  float fx = max(tNorthX, tSouthX);
  float fz = max(tNorthZ, tSouthZ);
  float rawDist = length(vec2(fx, fz));
  if (rawDist <= 0.0001) return 0.0;
  if (rawDist >= 1.12) return 1.0;

  // Soft low-frequency atmospheric drift strictly inside the fade band
  float wisp = (valueNoise2D(worldPos.xz * 0.085 + vec2(uTime * 0.005, -uTime * 0.004)) - 0.5) * 0.14;
  float modulated = rawDist + wisp * smoothstep(0.02, 0.42, rawDist) * (1.0 - smoothstep(0.86, 1.12, rawDist));
  return smoothstep(0.0, 1.0, modulated);
}

vec3 blendMistPrecomputed(vec3 col, float mist) {
  if (mist <= 0.0001) return col;
  return mix(col, uFogColorSrgb, mist);
}

// Soft drifting NW->SE daytime cumulus cloud cover [0, 1] (zero extra draw calls / shadow-map cost)
float computeCloudShadowCover(vec2 worldXZ, float timeSec, float daylight, float twilightWarmth) {
  float dayMask = smoothstep(0.28, 0.85, daylight) * (1.0 - clamp(twilightWarmth, 0.0, 1.0) * 0.55);
  if (dayMask <= 0.002) return 0.0;
  vec2 p1 = worldXZ * 0.052 - vec2(timeSec * 0.022, timeSec * 0.016);
  vec2 p2 = worldXZ * 0.098 - vec2(timeSec * 0.036, timeSec * 0.025) + vec2(13.7, -8.3);
  float c = valueNoise2D(p1) * 0.64 + valueNoise2D(p2) * 0.36;
  return smoothstep(0.55, 0.84, c) * dayMask;
}

void main() {
  vec3 minFloor = vec3(18.0 / 255.0, 22.0 / 255.0, 23.0 / 255.0);
  vec3 maxCeil  = vec3(0.965, 0.960, 0.945);

  // Early-out under opaque atmospheric horizon mist: skips 100% of PCF, lighting, noise & lantern loops!
  float mist = computeAtmosphericMistFactor(vWorldPos);
  if (mist >= 0.992) {
    outColor = vec4(clamp(uFogColorSrgb, minFloor, maxCeil), 1.0);
    return;
  }

  vec3 nWorld = normalize(vWorldNormal);
  vec3 nView = normalize(vViewNormal);
  vec3 lightDir = normalize(uLightDir);
  vec3 viewDir = normalize(vec3(0.57735, 0.57735, 0.57735));

  float cavityAo = 1.0 - clamp(vMatProps.x, 0.0, 0.70);
  float surfaceSheen = clamp(vMatProps.y, 0.0, 1.0);

  vec3 texLinear = vec3(1.0);
  if (uHasMap > 0.5) {
    texLinear = texture(uMap, vUv).rgb;
  }

  vec3 baseSrgb = clamp(linearToSRGBVec3(uBaseColorLinear * vColorLinear * texLinear), 0.0, 1.0);

  vec3 keySrgb = uKeyColorSrgb;
  vec3 skySrgb = uSkyColorSrgb;
  vec3 groundSrgb = uGroundColorSrgb;
  vec3 grassShadowSrgb = uGrassShadowColorSrgb;
  vec3 archShadowSrgb = uArchShadowTintSrgb;

  // Dynamic Emissive Materials (Windows, Lantern Cores, Hearths & Frontier Flames)
  if (uMaterialKind == 6) {
    vec3 dayGlass = vec3(0.155, 0.224, 0.268);
    float skySheen = smoothstep(0.25, 0.78, fract((vWorldPos.x + vWorldPos.y * 1.15 - vWorldPos.z) * 0.65));
    dayGlass = mix(dayGlass, vec3(0.245, 0.328, 0.375), skySheen * 0.48);

    vec3 nightCore = vec3(0.945, 0.845, 0.675);
    vec3 warmSill  = vec3(0.895, 0.665, 0.345);
    float paneGrad = smoothstep(0.15, 0.85, fract(vWorldPos.y * 1.25));
    float breath = 0.96 + 0.04 * sin(uTime * 2.3 + vWorldPos.x * 1.9 + vWorldPos.z * 2.3);
    vec3 glowingPane = mix(warmSill, nightCore, paneGrad) * breath;

    vec3 winCol = mix(dayGlass, glowingPane, clamp(uWarmGlow * 1.14 + uTwilightWarmth * 0.22, 0.0, 1.0));
    winCol = mix(winCol, uOverlayTint.rgb, uOverlayTint.a);
    winCol = blendMistPrecomputed(applySelectionGlow(winCol, nView), mist);
    outColor = vec4(clamp(winCol, minFloor, maxCeil), 1.0);
    return;
  }

  if (uMaterialKind == 7) {
    vec3 dayGlass = vec3(0.875, 0.768, 0.535);
    float flicker = 0.965 + 0.035 * sin(uTime * 4.2 + vWorldPos.x * 2.1 + vWorldPos.z * 1.7);
    vec3 lanternCore = vec3(0.948, 0.852, 0.688) * flicker;
    vec3 col = mix(dayGlass, lanternCore, clamp(uWarmGlow * 1.18, 0.0, 1.0));
    col = mix(col, uOverlayTint.rgb, uOverlayTint.a);
    col = blendMistPrecomputed(applySelectionGlow(col, nView), mist);
    outColor = vec4(clamp(col, minFloor, maxCeil), 1.0);
    return;
  }

  if (uMaterialKind == 8) {
    float pulse = 0.5 + 0.5 * sin(uTime * 5.6 + vWorldPos.x * 3.2);
    vec3 emberLo = vec3(0.855, 0.515, 0.245);
    vec3 emberHi = vec3(0.948, 0.748, 0.445);
    vec3 hearthCol = mix(emberLo, emberHi, pulse) * mix(0.88, 1.05, uWarmGlow);
    hearthCol = mix(hearthCol, uOverlayTint.rgb, uOverlayTint.a);
    hearthCol = blendMistPrecomputed(applySelectionGlow(hearthCol, nView), mist);
    outColor = vec4(clamp(hearthCol, minFloor, maxCeil), 1.0);
    return;
  }

  if (uMaterialKind == 9) {
    float flicker = 0.5 + 0.5 * sin(uTime * 9.2 + vWorldPos.x * 4.1 + vWorldPos.z * 3.3);
    float tipHot = clamp(nWorld.y * 0.55 + 0.45, 0.0, 1.0);
    vec3 outerFlame = mix(baseSrgb, vec3(0.935, 0.525, 0.205), 0.48);
    vec3 innerHot   = vec3(0.958, 0.835, 0.485);
    vec3 flameCol   = mix(outerFlame, innerHot, clamp(tipHot * 0.62 + flicker * 0.34, 0.0, 1.0));
    flameCol *= mix(0.94, 1.08, uWarmGlow);
    flameCol = mix(flameCol, uOverlayTint.rgb, uOverlayTint.a);
    flameCol = blendMistPrecomputed(applySelectionGlow(flameCol, nView), mist);
    outColor = vec4(clamp(flameCol, minFloor, maxCeil), 1.0);
    return;
  }

  // Clean horizontal geological strata grain on Floating Earth Slab Skirt (ZERO vertical stripes!)
  if (uMaterialKind == 5) {
    float alongEdge = (vWorldPos.x + vWorldPos.z) * 0.45;
    float bedWave = sin(alongEdge * 1.4) * 0.12 + valueNoise2D(vec2(alongEdge * 0.85, vWorldPos.y * 1.3)) * 0.22;
    float strataLine = sin((vWorldPos.y + bedWave) * 5.2) * 0.5 + 0.5;
    float rockGrain = valueNoise2D(vec2(alongEdge * 2.6, vWorldPos.y * 4.0));
    float stoneMask = smoothstep(-0.75, -1.25, vWorldPos.y);
    float loamMask = smoothstep(-0.18, -0.45, vWorldPos.y) * (1.0 - stoneMask);

    baseSrgb *= 1.0 + (rockGrain - 0.5) * (loamMask * 0.12 + stoneMask * 0.14);
    baseSrgb = mix(baseSrgb, baseSrgb * (0.88 + 0.20 * strataLine), stoneMask * 0.65);
  }

  // Storybook painterly meadow brushwork on turf & biomes (zoom-adaptive micro-strokes, zero flicker!)
  if (uMaterialKind == 3) {
    float pxSpan = length(fwidth(vWorldPos.xz));
    float detailFade = 1.0 - smoothstep(0.055, 0.24, pxSpan);
    float macroSweep = valueNoise2D(vWorldPos.xz * 0.24);
    float cloverPatch = valueNoise2D(vWorldPos.xz * 0.92 + vec2(7.3, -4.1));
    float fineTurf = valueNoise2D(vWorldPos.xz * 2.95 + vec2(-1.7, 3.1));
    float bladeGrain = valueNoise2D(vec2((vWorldPos.x + vWorldPos.z) * 5.2, (vWorldPos.x - vWorldPos.z) * 8.6));
    float tuftHint = smoothstep(0.64, 0.90, fineTurf * 0.62 + bladeGrain * 0.38) * detailFade;
    float brushMod =
      0.955 +
      macroSweep * 0.052 +
      (cloverPatch - 0.5) * 0.044 +
      (fineTurf - 0.5) * 0.042 * detailFade +
      (bladeGrain - 0.5) * 0.046 * detailFade;
    float warmSunSlope = clamp(dot(nWorld, uLightDir) * 0.5 + 0.5, 0.0, 1.0) * smoothstep(0.32, 0.84, macroSweep) * uDaylight;
    vec3 painterTint = mix(vec3(0.975, 0.996, 1.012), vec3(1.032, 1.018, 0.945), warmSunSlope);
    baseSrgb = baseSrgb * brushMod * painterTint;
    // Gentle sunlit grass-tip lift strictly on lush meadow green (avoid brightening rocks/sand/mud)
    float greenDominance = smoothstep(0.03, 0.14, baseSrgb.g - max(baseSrgb.r * 0.94, baseSrgb.b));
    baseSrgb = mix(baseSrgb, baseSrgb * vec3(1.045, 1.07, 0.95), tuftHint * greenDominance * 0.42);
    baseSrgb = clamp(baseSrgb, vec3(0.02), vec3(0.95));
  }

  // Handcrafted mineral earth & weathered stone micro-grain on Dirt & Cobblestone Paths (zero green turf tint!)
  if (uMaterialKind == 10) {
    float pxSpan = length(fwidth(vWorldPos.xz));
    float detailFade = 1.0 - smoothstep(0.05, 0.22, pxSpan);
    float broadTone = valueNoise2D(vWorldPos.xz * 0.68 + vec2(3.1, -2.4));
    float earthGrain = valueNoise2D(vWorldPos.xz * 4.6 + vec2(-5.3, 8.7));
    float grit = valueNoise2D(vWorldPos.xz * 12.4 + vec2(11.2, 6.1));
    float pebbleFlecks = smoothstep(0.76, 0.93, grit * 0.65 + earthGrain * 0.35) * detailFade;
    float roadMod =
      0.968 +
      broadTone * 0.044 +
      (earthGrain - 0.5) * 0.048 * detailFade +
      (grit - 0.5) * 0.038 * detailFade;
    baseSrgb = baseSrgb * roadMod;
    baseSrgb = mix(baseSrgb, baseSrgb * vec3(1.07, 1.05, 1.01), pebbleFlecks * 0.36);
    baseSrgb = clamp(baseSrgb, vec3(0.02), vec3(0.95));
  }

  float ndlRaw = dot(nWorld, lightDir);
  float shadowVis = mix(1.0, sampleSceneShadow(vWorldPos, nWorld, ndlRaw), uShadowStrength);

  float hemiUp = clamp(nWorld.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 hemiTint = mix(groundSrgb, skySrgb, hemiUp);

  vec3 litColor = baseSrgb;

  if (uMaterialKind == 1) {
    // FOLIAGE: Crisp sunlit spring-emerald canopies + cool pine-teal shadow + warm golden SSS
    float wrapDiffuse = clamp((ndlRaw + 0.34) / 1.34, 0.0, 1.0);
    float rawLight = wrapDiffuse * mix(0.24, 1.0, shadowVis) * mix(0.82, 1.0, cavityAo);

    vec3 deepShadow = mix(
      baseSrgb * vec3(0.32, 0.54, 0.56),
      grassShadowSrgb * vec3(0.84, 0.98, 0.96),
      0.46
    );
    vec3 midShadow = mix(
      baseSrgb * vec3(0.56, 0.76, 0.72),
      grassShadowSrgb * 1.15,
      0.28
    );
    vec3 midLit = baseSrgb * mix(vec3(0.46, 0.62, 0.80), vec3(1.04, 1.03, 0.95), uDaylight);
    vec3 sunCrown = min(
      baseSrgb * mix(vec3(0.58, 0.75, 0.94), vec3(1.22, 1.18, 0.96), uDaylight),
      vec3(0.95, 0.95, 0.88)
    );

    vec3 twilightFoliage = baseSrgb * mix(vec3(1.18, 0.95, 0.75), keySrgb * vec3(1.24, 1.18, 1.10), 0.74);
    sunCrown = mix(sunCrown, min(twilightFoliage * 1.06, vec3(0.95, 0.95, 0.88)), uTwilightWarmth * 0.56);
    midLit = mix(midLit, twilightFoliage * 0.92, uTwilightWarmth * 0.42);
    sunCrown *= mix(vec3(1.0), clamp(keySrgb * 1.06, vec3(0.76), vec3(1.12)), uDaylight * 0.24);

    float t1 = smoothstep(0.06, 0.38, rawLight);
    float t2 = smoothstep(0.32, 0.66, rawLight);
    float t3 = smoothstep(0.60, 0.92, rawLight);
    litColor = mix(deepShadow, midShadow, t1);
    litColor = mix(litColor, midLit, t2);
    litColor = mix(litColor, sunCrown, t3);

    float rimGrazing = 1.0 - clamp(abs(dot(nWorld, viewDir)), 0.0, 1.0);
    float sunTrans = clamp(ndlRaw * 0.5 + 0.5, 0.0, 1.0) * shadowVis;
    float sssFactor = pow(rimGrazing, 1.65) * sunTrans * uDaylight * 0.28;
    vec3 sssWarm = mix(vec3(0.86, 0.95, 0.38), keySrgb * vec3(1.02, 0.94, 0.82), uTwilightWarmth);
    litColor = mix(litColor, min(vec3(0.95, 0.95, 0.82), litColor + sssWarm * 0.34), sssFactor);
    litColor = mix(litColor, litColor * (0.92 + 0.18 * hemiTint), 0.20);
  } else if (uMaterialKind == 10) {
    // PURE DIRT & COBBLESTONE ROADS: clean warm-slate shadows (zero green grass stain on stone/earth!)
    float sunTerm = clamp(ndlRaw * 0.82 + 0.18, 0.0, 1.0) * mix(0.26, 1.0, shadowVis);
    vec3 coolRoadShadow = mix(
      baseSrgb * vec3(0.49, 0.54, 0.65),
      baseSrgb * archShadowSrgb * 2.08,
      0.38
    );
    coolRoadShadow = mix(baseSrgb * vec3(0.31, 0.42, 0.58), coolRoadShadow, uDaylight);
    vec3 sunlitRoad = baseSrgb * mix(vec3(0.40, 0.53, 0.72), vec3(1.05, 1.04, 0.98), uDaylight);
    vec3 twilightRoad = baseSrgb * mix(vec3(1.10, 0.93, 0.75), keySrgb * vec3(1.16, 1.12, 1.06), 0.74);
    sunlitRoad = mix(sunlitRoad, twilightRoad, uTwilightWarmth * 0.52);
    sunlitRoad *= mix(vec3(1.0), clamp(keySrgb * 1.04, vec3(0.78), vec3(1.10)), uDaylight * 0.22);

    float smoothLit = smoothstep(0.14, 0.74, sunTerm);
    litColor = mix(coolRoadShadow, sunlitRoad, smoothLit);
    float bevelRelief = clamp((ndlRaw - 0.72) * 0.42, -0.14, 0.16) * shadowVis * uDaylight;
    litColor *= (1.0 + bevelRelief) * mix(0.84, 1.0, cavityAo);

    if (surfaceSheen > 0.01 && shadowVis > 0.05) {
      vec3 halfVec = normalize(lightDir + viewDir);
      float ndh = max(0.0, dot(nWorld, halfVec));
      float glint = pow(ndh, 22.0) * surfaceSheen * shadowVis * (0.28 + 0.72 * uDaylight);
      litColor += vec3(1.0, 0.96, 0.90) * glint * 0.14;
    }
  } else if (uMaterialKind == 3 || uMaterialKind == 4) {
    // MEADOW GROUND, HILLSIDE, PAVERS & WIND-SWAYING GRASS TUFTS
    float sunTerm = clamp(ndlRaw * 0.85 + 0.15, 0.0, 1.0) * mix(0.24, 1.0, shadowVis);

    vec3 coolShadow = mix(
      baseSrgb * vec3(0.42, 0.65, 0.64),
      grassShadowSrgb,
      (uMaterialKind == 4) ? 0.30 : 0.42
    );
    vec3 sunlitGround = baseSrgb * mix(vec3(0.37, 0.52, 0.72), vec3(1.07, 1.06, 0.96), uDaylight);
    vec3 twilightGround = baseSrgb * mix(vec3(1.08, 0.92, 0.76), keySrgb * vec3(1.16, 1.12, 1.06), 0.74);
    sunlitGround = mix(sunlitGround, twilightGround, uTwilightWarmth * 0.50);
    sunlitGround *= mix(vec3(1.0), clamp(keySrgb * 1.04, vec3(0.78), vec3(1.10)), uDaylight * 0.22);

    if (uMaterialKind == 4) {
      sunlitGround = min(sunlitGround, baseSrgb * 1.08);
    }

    float smoothLit = smoothstep(0.16, 0.76, sunTerm);
    litColor = mix(coolShadow, sunlitGround, smoothLit);
    float slopeLift = clamp(ndlRaw * 0.16, -0.10, 0.14) * shadowVis * uDaylight;
    litColor *= (1.0 + slopeLift) * mix(0.88, 1.0, cavityAo);
  } else {
    // STUDIO PAINTERLY ARCHITECTURE, PROPS, ROCKS, TRUNKS, VILLAGERS & SLAB CLIFF:
    // Continuous face-angle shading (preserving 1.3° shingle tilts & 45° stone bevels!),
    // offline BVH raytraced cavity AO (cavityAo), and roughness-guided bevel micro-sheen.
    float ndlClamped = clamp(ndlRaw, 0.0, 1.0);
    float wrapNdl = clamp(ndlRaw * 0.66 + 0.34, 0.0, 1.0);
    float directSun = ndlClamped * shadowVis;
    float diffuse = wrapNdl * mix(0.22, 1.0, shadowVis);

    vec3 shadowCol = mix(
      baseSrgb * vec3(0.44, 0.52, 0.67),
      baseSrgb * archShadowSrgb * 2.12,
      0.40
    );
    // Lifted cozy moonlit night floor so dark timber & slate roofs stay legible at night
    shadowCol = mix(baseSrgb * vec3(0.29, 0.41, 0.59), shadowCol, uDaylight);

    // Hue-shifted deep crevice pocket color driven by offline 24-ray BVH _AO
    vec3 deepCavityCol = shadowCol * vec3(0.56, 0.60, 0.68);
    vec3 occludedShadowCol = mix(deepCavityCol, shadowCol, smoothstep(0.32, 0.96, cavityAo));

    vec3 midCol = baseSrgb * mix(vec3(0.42, 0.54, 0.74), vec3(0.98, 0.97, 0.95), uDaylight);
    vec3 hiCol  = baseSrgb * mix(vec3(0.54, 0.66, 0.86), vec3(1.13, 1.10, 1.03), uDaylight);

    vec3 twilightKey = baseSrgb * mix(vec3(1.16, 0.92, 0.72), keySrgb * vec3(1.24, 1.16, 1.08), 0.76);
    midCol = mix(midCol, twilightKey * 0.92, uTwilightWarmth * 0.52);
    hiCol  = mix(hiCol, twilightKey * 1.03, uTwilightWarmth * 0.62);
    hiCol *= mix(vec3(1.0), clamp(keySrgb * 1.05, vec3(0.78), vec3(1.12)), uDaylight * 0.24);

    // Smooth shadow->mid transition + continuous linear directional top end (zero flat plateau!)
    float tShadow = smoothstep(0.14, 0.52, diffuse);
    float tSunContinuous = clamp((directSun - 0.08) / 0.92, 0.0, 1.0);
    // Tight crevices (mortar seams, under-shingle lips, timber joints) retain crisp depth even on sunlit walls
    float sunlitCreviceKeep = mix(0.62, 1.0, smoothstep(0.34, 0.84, cavityAo));

    litColor = mix(occludedShadowCol, midCol * sunlitCreviceKeep, tShadow);
    litColor = mix(litColor, hiCol * mix(0.74, 1.0, smoothstep(0.36, 0.88, cavityAo)), tSunContinuous);

    // Clean hemisphere sky/meadow bounce modulated by geometric sky visibility (cavityAo)
    vec3 bounceCol = litColor * (0.86 + 0.28 * hemiTint * cavityAo);
    litColor = mix(litColor, bounceCol, 0.26);

    // Subtle tabletop miniature bevel & metallic/water micro-sheen
    if (surfaceSheen > 0.01 && shadowVis > 0.05) {
      vec3 halfVec = normalize(lightDir + viewDir);
      float ndh = max(0.0, dot(nWorld, halfVec));
      float shininess = mix(14.0, 44.0, surfaceSheen);
      float glint = pow(ndh, shininess) * surfaceSheen * shadowVis * (0.35 + 0.65 * uDaylight);
      vec3 glintTint = mix(vec3(1.0, 0.96, 0.88), keySrgb, 0.45);
      litColor += glintTint * glint * 0.22;
    }

    // Soft analytical ground-contact AO grounding runtime boxes/trunks cleanly into grass
    if (uMaterialKind != 5) {
      float contactAo = mix(0.88, 1.0, smoothstep(0.0, 0.32, max(0.0, vLocalY)));
      litColor *= contactAo;
    }
  }

  // Soft drifting daytime cloud shadows (cool painter's sky-fill over sunlit surfaces, never double-darkening hard shadows)
  if (uMaterialKind != 5 && shadowVis > 0.05) {
    float cloudCover = computeCloudShadowCover(vWorldPos.xz, uTime, uDaylight, uTwilightWarmth);
    if (cloudCover > 0.002) {
      float cloudShade = cloudCover * 0.50 * smoothstep(0.05, 0.85, shadowVis);
      vec3 cloudCoolTint = (uMaterialKind == 3 || uMaterialKind == 4)
        ? vec3(0.72, 0.83, 0.92)
        : vec3(0.78, 0.86, 0.94);
      litColor = mix(litColor, litColor * cloudCoolTint, cloudShade);
    }
  }

  // True 3D Normal-Lit Dusk & Night Warm Lantern, Window & Hearth Sculpting
  if (uWarmGlow > 0.005 && uLanternCount > 0) {
    float groundPoolEnergy = 0.0;
    float direct3DEnergy = 0.0;
    vec3 weightedTint = vec3(0.0);
    float totalWeight = 0.0;

    for (int i = 0; i < ${MAX_LANTERN_LIGHTS}; i++) {
      if (i >= uLanternCount) break;
      vec4 lp = uLanternPosRadius[i];
      vec3 delta = lp.xyz - vWorldPos;
      // Fast AABB reject skips 85%+ of fragments in 2 float compares before sqrt
      if (abs(delta.x) > lp.w || abs(delta.z) > lp.w) continue;

      float distGround = length(vec3(delta.x, delta.y * 0.45, delta.z));
      float normD = clamp(1.0 - distGround / max(0.05, lp.w), 0.0, 1.0);
      if (normD <= 0.0) continue;

      vec4 lc = uLanternColorIntensity[i];
      // Warm focused core with graceful taper: genuinely lights roads & facades without washing out night contrast
      float falloff = normD * sqrt(normD) * (0.45 + 0.55 * normD) * lc.w;

      // True 3D point-light incidence for porch steps, timber posts, sills, eaves & cobble
      float dist3D = max(0.18, length(delta));
      vec3 dir3D = delta / dist3D;
      float ndlPoint = max(0.0, dot(nWorld, dir3D));
      // Soft upward bias so porch overhangs & roof eaves above a hanging lantern catch warm bounce!
      float eaveBounce = clamp(-nWorld.y * 0.38, 0.0, 0.30) * step(-0.32, -delta.y);
      float lambert3D = clamp(ndlPoint * 0.82 + 0.18 + eaveBounce, 0.0, 1.18);

      groundPoolEnergy += falloff * mix(0.62, 1.0, clamp(ndlPoint * 0.5 + 0.5, 0.0, 1.0));
      direct3DEnergy += falloff * lambert3D;

      float w = falloff * (0.45 + 0.55 * lambert3D);
      weightedTint += lc.rgb * w;
      totalWeight += w;
    }

    if (totalWeight > 0.003) {
      vec3 avgTint = weightedTint / max(0.0001, totalWeight);
      vec3 amberOuter = vec3(0.865, 0.640, 0.345);
      vec3 honeyInner = vec3(0.955, 0.825, 0.545);

      if (uMaterialKind == 3 || uMaterialKind == 4 || uMaterialKind == 10) {
        // Warm lantern pools on moonlit ground & roads: bright golden core over plazas & yards, cozy twilight contrast outside
        float softPool = (1.0 - exp(-groundPoolEnergy * 0.88)) * uWarmGlow;
        float poolBand = smoothstep(0.02, 0.94, softPool);
        vec3 targetWarm = mix(amberOuter, honeyInner, smoothstep(0.38, 0.90, poolBand)) * avgTint;
        vec3 warmGround =
          baseSrgb * mix(vec3(0.56, 0.62, 0.70), vec3(0.96, 0.82, 0.56) * avgTint, poolBand) +
          targetWarm * 0.14 * poolBand;
        litColor = mix(litColor, max(litColor, warmGround), poolBand * 0.86);
      } else {
        // Crisp 3D warm lantern illumination on lamp-facing walls, fences, trees & villagers vs cool moonlit shadow sides
        float soft3D = (1.0 - exp(-direct3DEnergy * 0.92)) * uWarmGlow * mix(0.76, 1.0, cavityAo);
        float bounceBand = smoothstep(0.015, 0.94, soft3D);
        vec3 targetWarm = mix(amberOuter, honeyInner, smoothstep(0.35, 0.88, bounceBand)) * avgTint;
        vec3 warmArch =
          baseSrgb * mix(vec3(0.56, 0.62, 0.72), vec3(1.14, 0.96, 0.68) * avgTint, bounceBand) +
          targetWarm * 0.16 * bounceBand;
        float archShare = (uMaterialKind == 1) ? 0.58 : 0.82;
        litColor = mix(litColor, max(litColor, warmArch), bounceBand * archShare);
      }
    }
  }

  // Optional placement preview / selection highlight tint
  if (uOverlayTint.a > 0.001) {
    litColor = mix(litColor, uOverlayTint.rgb, uOverlayTint.a);
  }

  // Clean vibrancy lift + hue-preserving AgX highlight shoulder (zero blown-out white plaster!)
  float luma = dot(litColor, vec3(0.299, 0.587, 0.114));
  litColor = mix(vec3(luma), litColor, 1.07);
  litColor = applyHighlightShoulder(litColor);

  // Selected-object emissive rim lift layered after grading
  litColor = applySelectionGlow(litColor, nView);

  // Zero-geometry smooth atmospheric mist fade outside playable bounds
  litColor = blendMistPrecomputed(litColor, mist);

  // Clamp strictly within safe non-clipping painterly dynamic range
  litColor = clamp(litColor, minFloor, maxCeil);

  outColor = vec4(litColor, 1.0);
}
`;

const SHADOW_DEPTH_VERTEX_SHADER = /* glsl */ `
attribute vec4 aMaterialProps;

uniform float uTime;
uniform float uWindStrength;
uniform float uWindHeightRef;
uniform vec3 uChopImpact;

void main() {
  mat4 localToWorld = modelMatrix;
  #ifdef USE_INSTANCING
    localToWorld = modelMatrix * instanceMatrix;
  #endif

  vec4 worldPos4 = localToWorld * vec4(position, 1.0);

  // Exact VBO wind parity with QUACK_VERTEX_SHADER across all static & foliage classes!
  float effWindStrength = aMaterialProps.z > 0.00001 ? aMaterialProps.z : uWindStrength;
  float effWindHeightRef = aMaterialProps.z > 0.00001 ? aMaterialProps.w : uWindHeightRef;
  if (effWindStrength > 0.0001) {
    float heightMask = smoothstep(0.04, max(0.30, effWindHeightRef), max(0.0, position.y));
    vec2 rootXZ = vec2(localToWorld[3].x, localToWorld[3].z);
    float treePhase = dot(rootXZ, vec2(0.37, 0.29));

    float breezeWave = sin(dot(rootXZ, vec2(0.16, 0.13)) - uTime * 0.62);
    float secondarySway = sin(dot(worldPos4.xz, vec2(-0.24, 0.31)) - uTime * 0.94 + treePhase) * 0.35;

    float radialOut = clamp(length(position.xz) * 0.75, 0.0, 1.2);
    float leafDriftX = sin(uTime * 1.18 + worldPos4.x * 0.85 + worldPos4.y * 0.7) * 0.26 * radialOut;
    float leafDriftZ = cos(uTime * 1.05 + worldPos4.z * 0.85 - worldPos4.y * 0.6) * 0.22 * radialOut;
    float leafBobY   = sin(uTime * 0.88 + treePhase + radialOut * 2.2) * 0.12 * radialOut;

    float mainGust = (breezeWave * 0.72 + secondarySway) * effWindStrength * heightMask;
    worldPos4.x += mainGust * 0.78 + leafDriftX * effWindStrength * heightMask;
    worldPos4.z += mainGust * 0.62 + leafDriftZ * effWindStrength * heightMask;
    worldPos4.y += leafBobY * effWindStrength * heightMask;
  }

  // Subtle axe-impact tremor when Lumberjack strikes a nearby tree (1:1 parity with main pass)
  if (uChopImpact.z > 0.001 && position.y > 0.12) {
    float dChop = length(worldPos4.xz - uChopImpact.xy);
    if (dChop < 1.35) {
      float jolt = uChopImpact.z * (1.0 - dChop / 1.35) * clamp(position.y * 0.45, 0.0, 1.2);
      worldPos4.x += sin(uTime * 40.0) * jolt * 0.042;
      worldPos4.z += cos(uTime * 35.0) * jolt * 0.032;
    }
  }

  gl_Position = projectionMatrix * viewMatrix * worldPos4;
}
`;

const SHADOW_DEPTH_FRAGMENT_SHADER = /* glsl */ `
layout(location = 0) out vec4 outDummy;

void main() {
  outDummy = vec4(1.0);
}
`;

export interface CreateQuackMaterialOptions {
  readonly kind: QuackMaterialKind;
  readonly sharedUniforms: QuackSharedUniforms;
  readonly baseColor?: THREE.ColorRepresentation;
  readonly baseColorLinear?: THREE.Color;
  readonly vertexColors?: boolean;
  readonly windStrength?: number;
  readonly windHeightRef?: number;
  readonly map?: THREE.Texture | null;
  readonly side?: THREE.Side;
  readonly polygonOffset?: boolean;
  readonly polygonOffsetFactor?: number;
  readonly polygonOffsetUnits?: number;
}

export function createQuackMaterial(options: CreateQuackMaterialOptions): THREE.ShaderMaterial {
  const baseLinear = options.baseColorLinear
    ? options.baseColorLinear.clone()
    : new THREE.Color(options.baseColor ?? 0xffffff);

  const windStrength = options.windStrength ?? DEFAULT_WIND_STRENGTH[options.kind];
  const windHeightRef =
    options.windHeightRef ?? (options.kind === 'tuft' ? 0.35 : 2.2);

  const s = options.sharedUniforms;

  return new THREE.ShaderMaterial({
    name: `Quack_${options.kind}`,
    glslVersion: THREE.GLSL3,
    vertexColors: options.vertexColors ?? false,
    side: options.side ?? THREE.FrontSide,
    polygonOffset: options.polygonOffset ?? false,
    polygonOffsetFactor: options.polygonOffsetFactor ?? 0,
    polygonOffsetUnits: options.polygonOffsetUnits ?? 0,
    uniforms: {
      uTime: s.uTime,
      uLightDir: s.uLightDir,
      uKeyColor: s.uKeyColor,
      uKeyColorSrgb: s.uKeyColorSrgb,
      uKeyIntensity: s.uKeyIntensity,
      uSkyColor: s.uSkyColor,
      uSkyColorSrgb: s.uSkyColorSrgb,
      uGroundColor: s.uGroundColor,
      uGroundColorSrgb: s.uGroundColorSrgb,
      uGrassShadowColor: s.uGrassShadowColor,
      uGrassShadowColorSrgb: s.uGrassShadowColorSrgb,
      uArchShadowTint: s.uArchShadowTint,
      uArchShadowTintSrgb: s.uArchShadowTintSrgb,
      uDaylight: s.uDaylight,
      uArtificialLight: s.uArtificialLight,
      uWarmGlow: s.uWarmGlow,
      uTwilightWarmth: s.uTwilightWarmth,
      uShadowMap: s.uShadowMap,
      uShadowVPMatrix: s.uShadowVPMatrix,
      uShadowEnabled: s.uShadowEnabled,
      uShadowStrength: s.uShadowStrength,
      uShadowMapRes: s.uShadowMapRes,
      uShadowTexelWorld: s.uShadowTexelWorld,
      uShadowQuality: s.uShadowQuality,
      uLanternCount: s.uLanternCount,
      uLanternPosRadius: s.uLanternPosRadius,
      uLanternColorIntensity: s.uLanternColorIntensity,
      uChopImpact: s.uChopImpact,
      uFogBounds: s.uFogBounds,
      uFogColor: s.uFogColor,
      uFogColorSrgb: s.uFogColorSrgb,
      uFogParams: s.uFogParams,

      // Per-material uniforms
      uBaseColorLinear: { value: baseLinear },
      uMaterialKind: { value: KIND_TO_ID[options.kind] },
      uWindStrength: { value: windStrength },
      uWindHeightRef: { value: windHeightRef },
      uOverlayTint: { value: new THREE.Vector4(0, 0, 0, 0) },
      uRimGlow: { value: new THREE.Vector4(0, 0, 0, 0) },
      uMap: { value: options.map ?? null },
      uHasMap: { value: options.map ? 1.0 : 0.0 },
    },
    vertexShader: QUACK_VERTEX_SHADER,
    fragmentShader: QUACK_FRAGMENT_SHADER,
  });
}

export function createQuackShadowDepthMaterial(
  sharedUniforms: QuackSharedUniforms,
  _enableWind = true,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'QuackShadowDepth_Unified',
    glslVersion: THREE.GLSL3,
    side: THREE.FrontSide,
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1.05,
    polygonOffsetUnits: 1.35,
    uniforms: {
      uTime: sharedUniforms.uTime,
      uWindStrength: { value: 0.0 },
      uWindHeightRef: { value: 2.2 },
      uChopImpact: sharedUniforms.uChopImpact,
    },
    vertexShader: SHADOW_DEPTH_VERTEX_SHADER,
    fragmentShader: SHADOW_DEPTH_FRAGMENT_SHADER,
  });
}

export function createShadowDepthMaterial(
  sharedUniforms: QuackSharedUniforms,
): THREE.ShaderMaterial {
  return createQuackShadowDepthMaterial(sharedUniforms, false);
}
